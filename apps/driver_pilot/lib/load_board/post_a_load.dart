// Post a load (Load Board phase 1, 4 Nov 2026): a shipper whose route search found nothing posts the load, and
// carriers going that way can add a trip for it. It opens from the search, which fills in the places and weight.
// No price shows here: the price comes only in the booking, once a carrier has added a trip.
// Each problem shows at the field that caused it, and Post load scrolls to the first one (owner, Nov 2026).
// Over 500 lines on purpose: one form. The checks, the server's refusals and the fields they mark share one set of
// field keys; split apart, every file would need those keys and the form's state.
import "package:dio/dio.dart" show DioException;
import "package:flutter/material.dart";
import "package:flutter/services.dart" show TextInputFormatter;
import "package:go_router/go_router.dart";

import "../address_town.dart";
import "../plain_error_sentence.dart";
import "../shipper/announce.dart";
import "../shipper/book_a_lane.dart" show SearchedPlace;
import "../shipper/shipper_scaffold.dart";
import "../shipper/shipper_words.dart";
import "../shipper/weight_box.dart";
import "../pilot_api.dart";
import "../ui/format.dart";
import "../ui/nv_action_bar.dart";
import "../ui/nv_button.dart";
import "../ui/nv_choice.dart";
import "../ui/nv_field.dart";
import "../ui/nv_message.dart";
import "../ui/tokens.dart";
import "posted_load_words.dart";

/// The route search as it was when it found nothing, handed over as the router's extra, never in the link:
/// its places are street addresses.
class LoadToPost {
  const LoadToPost(
      {required this.pickup, required this.drop, required this.weightKg});
  final SearchedPlace pickup;
  final SearchedPlace drop;
  final int weightKg;
}

// The server's rules (features/loadBoard/postedLoadInput.ts). It refuses a last pickup day more than 366 days ahead,
// so the picker's year leaves a day to spare.
const _daysThePickerOffers = 365;
const _maxTownLength = 80;
const _maxPackageCount = 10000;
const _maxPackageSide = 10000;
const _maxTotalVolume = 100000;

enum _SizeKind { sizes, totalVolume }

/// Each place on the form an error can show.
enum _Field {
  fromTown,
  toTown,
  weight,
  size,
  count,
  length,
  width,
  height,
  sideUnit,
  volume,
  volumeUnit,
  firstDay,
  lastDay
}

const _fieldsOfTheSize = {
  _Field.size,
  _Field.count,
  _Field.length,
  _Field.width,
  _Field.height,
  _Field.sideUnit,
  _Field.volume,
  _Field.volumeUnit
};

/// The town to fill in for a searched place: from the pin's Google address, else from typed words with more
/// than one part. Empty otherwise, so the shipper types it: [townOfAddress] gives a one-part address back
/// whole, and that could be a street address carriers would then see.
String townToPost(SearchedPlace place) {
  for (final address in [place.pinAddress?.address, place.words]) {
    final parts = address?.split(",").where((part) => part.trim().isNotEmpty);
    if (parts != null && parts.length > 1) return townOfAddress(address!);
  }
  return "";
}

/// A refusal from the server: the field it is about (null for the whole form) and its words. Null for a
/// refusal this form has no sentence for.
(_Field?, String)? _refusal(Object error) {
  final body = error is DioException ? error.response?.data : null;
  final code = body is Map ? body["error"] : null;
  return switch (code) {
    "too_many_open_loads" => (
        null,
        "Your company already has 10 open loads. Withdraw one under My loads to post another."
      ),
    "earliest_pickup_in_the_past" => (
        _Field.firstDay,
        "The first pickup day has passed. Choose today or later."
      ),
    "latest_pickup_before_earliest" => (
        _Field.lastDay,
        "The last pickup day must be on or after the first."
      ),
    "latest_pickup_too_far_ahead" => (
        _Field.lastDay,
        "Choose a last pickup day within a year."
      ),
    "invalid_from" => (_Field.fromTown, "Type the pickup town only, like Pune."),
    "invalid_to" => (_Field.toTown, "Type the drop town only, like Mumbai."),
    "invalid_weightKg" => (_Field.weight, "Check the weight."),
    "invalid_packages" => (
        _Field.size,
        "Check the package sizes or the total volume."
      ),
    _ => null,
  };
}

class PostALoadScreen extends StatefulWidget {
  const PostALoadScreen({required this.search, super.key});

  final LoadToPost search;

  @override
  State<PostALoadScreen> createState() => _PostALoadScreenState();
}

class _PostALoadScreenState extends State<PostALoadScreen> {
  late final _fromTown =
      TextEditingController(text: townToPost(widget.search.pickup));
  late final _toTown =
      TextEditingController(text: townToPost(widget.search.drop));
  late final _weightKg =
      TextEditingController(text: weightBoxText(widget.search.weightKg));
  final _count = TextEditingController();
  final _length = TextEditingController();
  final _width = TextEditingController();
  final _height = TextEditingController();
  final _volume = TextEditingController();
  _SizeKind? _sizeKind;
  String? _sideUnit;
  String? _volumeUnit;
  late DateTime _firstPickupDay = todayInIndia();
  late DateTime _lastPickupDay = _firstPickupDay;
  bool _posting = false;
  Map<_Field, String> _errors = {};

  /// A refusal of the whole form, such as too many open loads, shown by Post load.
  String? _formError;
  final _anchors = {for (final field in _Field.values) field: GlobalKey()};
  final _formErrorAnchor = GlobalKey();

  @override
  void dispose() {
    for (final field in [
      _fromTown,
      _toTown,
      _weightKg,
      _count,
      _length,
      _width,
      _height,
      _volume
    ]) {
      field.dispose();
    }
    super.dispose();
  }

  num? _positive(TextEditingController field, num max) {
    final value = num.tryParse(field.text.trim());
    return value != null && value > 0 && value <= max ? value : null;
  }

  /// The size as the server reads it, or null when none was given or something is missing or out of range.
  Map<String, dynamic>? get _packages {
    if (_sizeKind == _SizeKind.sizes) {
      final count = int.tryParse(_count.text.trim());
      final sides = [_length, _width, _height]
          .map((side) => _positive(side, _maxPackageSide))
          .toList();
      if (count == null ||
          count < 1 ||
          count > _maxPackageCount ||
          sides.contains(null) ||
          _sideUnit == null) {
        return null;
      }
      return {
        "kind": "SIZES",
        "count": count,
        "length": sides[0],
        "width": sides[1],
        "height": sides[2],
        "unit": _sideUnit,
      };
    }
    if (_sizeKind == _SizeKind.totalVolume) {
      final volume = _positive(_volume, _maxTotalVolume);
      if (volume == null || _volumeUnit == null) return null;
      return {"kind": "TOTAL_VOLUME", "volume": volume, "unit": _volumeUnit};
    }
    return null;
  }

  /// Every field that is wrong, in the order they sit on the form, with what to do. Empty when it can be sent.
  Map<_Field, String> _problems() {
    final problems = <_Field, String>{};
    for (final (field, box, name, example) in [
      (_Field.fromTown, _fromTown, "pickup", "Pune"),
      (_Field.toTown, _toTown, "drop", "Mumbai"),
    ]) {
      final town = box.text.trim();
      if (town.isEmpty) {
        problems[field] = "Enter the $name town.";
      } else if (town.length > _maxTownLength) {
        problems[field] = "Type the $name town only, like $example.";
      }
    }
    final weight = typedWeightKg(_weightKg.text) ?? 0;
    if (weight <= 0) {
      problems[_Field.weight] = "Enter a weight greater than 0 kg.";
    } else if (weight > maxWeightKg) {
      problems[_Field.weight] = overMaxWeightSentence;
    }
    if (_sizeKind == _SizeKind.sizes) {
      final countText = _count.text.trim();
      final count = int.tryParse(countText);
      if (countText.isEmpty) {
        problems[_Field.count] = "Enter how many packages.";
      } else if (count == null || count < 1 || count > _maxPackageCount) {
        problems[_Field.count] = "Enter a whole number from 1 to 10,000.";
      }
      for (final (field, box, name) in [
        (_Field.length, _length, "length"),
        (_Field.width, _width, "width"),
        (_Field.height, _height, "height"),
      ]) {
        if (box.text.trim().isEmpty) {
          problems[field] = "Enter the $name.";
        } else if (_positive(box, _maxPackageSide) == null) {
          problems[field] = "Check the $name.";
        }
      }
      if (_sideUnit == null) problems[_Field.sideUnit] = "Choose inches or cm.";
    }
    if (_sizeKind == _SizeKind.totalVolume) {
      if (_volume.text.trim().isEmpty) {
        problems[_Field.volume] = "Enter the total volume.";
      } else if (_positive(_volume, _maxTotalVolume) == null) {
        problems[_Field.volume] = "Check the total volume.";
      }
      if (_volumeUnit == null) {
        problems[_Field.volumeUnit] = "Choose cubic feet or cubic metres.";
      }
    }
    // The screen may have stayed open past midnight in India.
    if (_firstPickupDay.isBefore(todayInIndia())) {
      problems[_Field.firstDay] =
          "The first pickup day has passed. Choose today or later.";
    }
    if (_lastPickupDay.isBefore(_firstPickupDay)) {
      problems[_Field.lastDay] =
          "The last pickup day must be on or after the first.";
    }
    return problems;
  }

  /// Shows each problem at its field, or [formError] by Post load, and scrolls to the first: never to the top.
  void _show(Map<_Field, String> problems, {String? formError}) {
    setState(() {
      _errors = problems;
      _formError = formError;
    });
    final first = problems.isEmpty ? null : problems.keys.first;
    announce(context, first == null ? formError ?? "" : problems[first]!);
    final anchor = first == null ? _formErrorAnchor : _anchors[first]!;
    // After the next frame, once the error lines have taken their room.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final target = anchor.currentContext;
      if (target == null || !target.mounted) return;
      Scrollable.ensureVisible(target,
          alignment: 0.2,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut);
    });
  }

  /// A field the shipper changed loses its error.
  void _changed(Iterable<_Field> fields) {
    if (!fields.any(_errors.containsKey)) return;
    setState(() => _errors = {
          for (final entry in _errors.entries)
            if (!fields.contains(entry.key)) entry.key: entry.value
        });
  }

  void _chooseSizeKind(_SizeKind? kind) {
    _changed(_fieldsOfTheSize);
    setState(() {
      _sizeKind = kind;
      if (kind == null) {
        for (final box in [_count, _length, _width, _height, _volume]) {
          box.clear();
        }
        _sideUnit = null;
        _volumeUnit = null;
      }
    });
  }

  Future<void> _chooseDay({required bool firstDay}) async {
    final today = todayInIndia();
    final earliest = firstDay ? today : _firstPickupDay;
    final latest = today.add(const Duration(days: _daysThePickerOffers));
    final current = firstDay ? _firstPickupDay : _lastPickupDay;
    final picked = await showDatePicker(
      context: context,
      initialDate: current.isBefore(earliest)
          ? earliest
          : current.isAfter(latest)
              ? latest
              : current,
      firstDate: earliest,
      lastDate: latest,
    );
    if (picked == null || !mounted) return;
    final day = DateTime.utc(picked.year, picked.month, picked.day);
    _changed(const [_Field.firstDay, _Field.lastDay]);
    setState(() {
      if (firstDay) {
        _firstPickupDay = day;
        // A last day before the new first day no longer fits.
        if (_lastPickupDay.isBefore(day)) _lastPickupDay = day;
      } else {
        _lastPickupDay = day;
      }
    });
  }

  Future<void> _post() async {
    if (_posting) return;
    FocusManager.instance.primaryFocus?.unfocus();
    final problems = _problems();
    if (problems.isNotEmpty) {
      _show(problems);
      return;
    }
    final pickup = widget.search.pickup.point!;
    final drop = widget.search.drop.point!;
    final packages = _packages;
    setState(() {
      _posting = true;
      _errors = {};
      _formError = null;
    });
    try {
      await api.post<Map<String, dynamic>>("/v1/posted-loads", data: {
        "from": {
          "city": _fromTown.text.trim(),
          "lat": pickup.latitude,
          "lng": pickup.longitude
        },
        "to": {
          "city": _toTown.text.trim(),
          "lat": drop.latitude,
          "lng": drop.longitude
        },
        "weightKg": typedWeightKg(_weightKg.text),
        if (packages != null) "packages": packages,
        "earliestPickupDate": calendarDayText(_firstPickupDay),
        "latestPickupDate": calendarDayText(_lastPickupDay),
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text("Load posted. We tell you when a carrier adds a trip.")));
      context.go("/customer/loads");
    } catch (error) {
      if (mounted) {
        final refusal = _refusal(error);
        final field = refusal?.$1;
        final words = refusal?.$2 ??
            plainErrorSentence(
                error, "Could not post. Check your connection, then try again.");
        if (field == null) {
          _show(const {}, formError: words);
        } else {
          _show({field: words});
        }
      }
    } finally {
      if (mounted) setState(() => _posting = false);
    }
  }

  /// The anchor Post load scrolls to when [field] is the first one wrong.
  Widget _at(_Field field, Widget child) =>
      KeyedSubtree(key: _anchors[field], child: child);

  Widget _textField(_Field field, String label, TextEditingController box,
          {String? help,
          String? unit,
          TextInputType? keyboardType,
          List<TextInputFormatter>? inputFormatters}) =>
      _at(
          field,
          NvField(
              label: label,
              controller: box,
              help: help,
              unit: unit,
              keyboardType: keyboardType,
              inputFormatters: inputFormatters,
              errorText: _errors[field],
              onChanged: (_) => _changed([field]),
              readOnly: _posting));

  Widget _day(String label, DateTime day, {required bool firstDay}) {
    final field = firstDay ? _Field.firstDay : _Field.lastDay;
    final error = _errors[field];
    return _at(
      field,
      MergeSemantics(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(label, style: NvText.bodyStrong),
            const SizedBox(height: 6),
            NvButton(
              label: formatDate(day, withYear: true),
              kind: NvButtonKind.secondary,
              onPressed:
                  _posting ? null : () => _chooseDay(firstDay: firstDay),
              disabledReason: _posting ? "Posting" : null,
              fullWidth: true,
            ),
            if (error != null) ...[
              const SizedBox(height: NvSpace.s1),
              NvErrorLine(error),
            ],
          ],
        ),
      ),
    );
  }

  List<Widget> _sizeFields() {
    const decimal = TextInputType.numberWithOptions(decimal: true);
    return switch (_sizeKind) {
      _SizeKind.sizes => [
          _textField(_Field.count, "Number of packages", _count,
              keyboardType: TextInputType.number),
          const SizedBox(height: NvSpace.s4),
          Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            for (final (index, (field, label, side)) in [
              (_Field.length, "Length", _length),
              (_Field.width, "Width", _width),
              (_Field.height, "Height", _height)
            ].indexed) ...[
              if (index > 0) const SizedBox(width: NvSpace.s2),
              Expanded(
                  child: _textField(field, label, side, keyboardType: decimal)),
            ],
          ]),
          const SizedBox(height: NvSpace.s3),
          _at(
            _Field.sideUnit,
            NvChoiceChips<String>(
              label: "Size of each package in",
              options: const [
                NvChoice("INCHES", "Inches"),
                NvChoice("CENTIMETRES", "cm"),
              ],
              selected: _sideUnit,
              errorText: _errors[_Field.sideUnit],
              onChanged: (unit) {
                _changed(const [_Field.sideUnit]);
                setState(() => _sideUnit = unit);
              },
            ),
          ),
        ],
      _SizeKind.totalVolume => [
          _textField(_Field.volume, "Total volume", _volume,
              keyboardType: decimal),
          const SizedBox(height: NvSpace.s3),
          _at(
            _Field.volumeUnit,
            NvChoiceChips<String>(
              label: "Volume in",
              options: const [
                NvChoice("CUBIC_FEET", "Cubic feet"),
                NvChoice("CUBIC_METRES", "Cubic metres"),
              ],
              selected: _volumeUnit,
              errorText: _errors[_Field.volumeUnit],
              onChanged: (unit) {
                _changed(const [_Field.volumeUnit]);
                setState(() => _volumeUnit = unit);
              },
            ),
          ),
        ],
      null => const [],
    };
  }

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: NvSpace.s4);
    const townHelp =
        "Carriers on the Load Board see what you type here. Type the town only, not your street address.";
    return CustomerScaffold(
      title: "Post a load",
      subtitle: "Carriers going your way can add a trip for it.",
      currentPath: "/customer/post-load",
      actionBar: NvActionBar(
        child: NvButton(
            label: "Post load",
            loading: _posting,
            loadingLabel: "Posting",
            fullWidth: true,
            onPressed: _post),
      ),
      // Every field is built, not only those on screen, so Post load can scroll to any of them.
      bodyBuilder: (_) => SingleChildScrollView(
        padding: const EdgeInsets.symmetric(vertical: NvSpace.s3),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _textField(_Field.fromTown, "Pickup town", _fromTown,
                help: townHelp),
            gap,
            _textField(_Field.toTown, "Drop town", _toTown, help: townHelp),
            gap,
            _textField(_Field.weight, "Weight", _weightKg,
                unit: "kg",
                keyboardType: TextInputType.number,
                inputFormatters: const [WeightDigitGrouping()]),
            gap,
            _at(
              _Field.size,
              NvChoiceChips<_SizeKind>(
                label: "Load size (optional)",
                options: const [
                  NvChoice(_SizeKind.sizes, "Per package"),
                  NvChoice(_SizeKind.totalVolume, "Total volume"),
                ],
                selected: _sizeKind,
                errorText: _errors[_Field.size],
                onChanged: _chooseSizeKind,
                trailing: _sizeKind == null
                    ? null
                    : NvButton(
                        label: "Remove size",
                        kind: NvButtonKind.secondary,
                        onPressed: () => _chooseSizeKind(null)),
              ),
            ),
            if (_sizeKind != null) ...[gap, ..._sizeFields()],
            gap,
            Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Expanded(
                  child: _day("First pickup day", _firstPickupDay,
                      firstDay: true)),
              const SizedBox(width: NvSpace.s3),
              Expanded(
                  child: _day("Last pickup day", _lastPickupDay,
                      firstDay: false)),
            ]),
            gap,
            const Text(
                "No price yet. You see the price when you book a trip a carrier adds.",
                style: NvText.caption),
            if (_formError != null) ...[
              gap,
              KeyedSubtree(
                  key: _formErrorAnchor,
                  child: NvMessage(_formError!, tone: NvMessageTone.problem)),
            ],
          ],
        ),
      ),
    );
  }
}
