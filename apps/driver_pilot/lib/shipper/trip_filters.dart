// Search and filters over the trips Book a trip already has: All trips, and the results of Search by route.
// Neither list is paged, so filtering here sees every trip the server sent. Nothing here ranks a trip: each
// list keeps its own order, and the carrier and size choices come from the trips themselves, carriers A to Z
// and sizes small to large.
import "package:flutter/material.dart";

import "../ui/format.dart";
import "../ui/nv_button.dart";
import "../ui/nv_choice.dart";
import "../ui/nv_field.dart";
import "../ui/nv_list_card.dart";
import "../ui/nv_sheet.dart";
import "../ui/tokens.dart";

const _indiaOffset = Duration(hours: 5, minutes: 30);

/// Owner's call (hand test, November 2026): up to this many carriers show as chips; more show one button that
/// opens a searchable list, so 20 or 30 carriers do not push the trips far down the screen.
const _mostCarrierChips = 5;

/// Whether [typed] starts a word in [name], case aside: "Ko" finds Kolar and "delhi" New Delhi, but "a" does
/// not find every town with an a inside. Several typed words match as typed, so "new del" finds New Delhi.
bool _startsAWord(String name, String typed) {
  final words = typed.trim();
  if (words.isEmpty) return true;
  return RegExp("(^|[^\\p{L}\\p{M}\\p{N}])${RegExp.escape(words)}",
          caseSensitive: false, unicode: true)
      .hasMatch(name);
}

const _truckSizes = [
  NvChoice<String?>("SMALL", "Small"),
  NvChoice<String?>("MEDIUM", "Medium"),
  NvChoice<String?>("LARGE", "Large"),
];

/// The date in India of an instant, as UTC midnight of that date: formatDate reads it back as the same date
/// in any phone zone, which a local midnight east of India would not be.
DateTime _indiaDate(DateTime moment) {
  final india = moment.toUtc().add(_indiaOffset);
  return DateTime.utc(india.year, india.month, india.day);
}

/// The last day the truck can leave, in India, or its first day when the trip gives no last one.
DateTime? _lastLeavingDay(Map<String, dynamic> trip) {
  final moment = DateTime.tryParse(trip["windowEnd"]?.toString() ?? "") ??
      DateTime.tryParse(trip["windowStart"]?.toString() ?? "");
  return moment == null ? null : _indiaDate(moment);
}

String _carrierOf(Map<String, dynamic> trip) =>
    trip["carrierDisplayName"]?.toString().trim() ?? "";

/// All trips, soonest to leave first. A trip with no dates goes last; trips leaving together keep the
/// order the server sent them in.
List<Map<String, dynamic>> soonestToLeaveFirst(
    List<Map<String, dynamic>> trips) {
  DateTime? start(Map<String, dynamic> trip) =>
      DateTime.tryParse(trip["windowStart"]?.toString() ?? "");
  final indexed = [for (final (index, trip) in trips.indexed) (index, trip)];
  indexed.sort((a, b) {
    final first = start(a.$2);
    final second = start(b.$2);
    if (first != null && second != null && first != second) {
      return first.compareTo(second);
    }
    if (first == null && second != null) return 1;
    if (first != null && second == null) return -1;
    return a.$1.compareTo(b.$1);
  });
  return [for (final (_, trip) in indexed) trip];
}

/// What the shipper has narrowed a list of trips to. Every filter starts off.
class TripFilters extends ChangeNotifier {
  TripFilters() {
    townWords.addListener(notifyListeners);
  }

  /// Matches the town a trip leaves from or goes to.
  final townWords = TextEditingController();
  DateTime? _leavesOnOrAfter;
  String? _carrier;
  String? _truckSize;

  /// A plain date in India: the trip must be able to leave on this day or later.
  DateTime? get leavesOnOrAfter => _leavesOnOrAfter;
  String? get carrier => _carrier;
  String? get truckSize => _truckSize;

  set leavesOnOrAfter(DateTime? day) {
    _leavesOnOrAfter = day;
    notifyListeners();
  }

  set carrier(String? name) {
    _carrier = name;
    notifyListeners();
  }

  set truckSize(String? size) {
    _truckSize = size;
    notifyListeners();
  }

  String get _words => townWords.text.trim().toLowerCase();

  bool get anyOn =>
      _words.isNotEmpty ||
      _leavesOnOrAfter != null ||
      _carrier != null ||
      _truckSize != null;

  void clearAll() {
    _leavesOnOrAfter = null;
    _carrier = null;
    _truckSize = null;
    // Clearing the words tells the listeners too.
    if (townWords.text.isEmpty) {
      notifyListeners();
    } else {
      townWords.clear();
    }
  }

  bool _keeps(Map<String, dynamic> trip) {
    final words = _words;
    if (words.isNotEmpty) {
      final from = trip["originCity"]?.toString() ?? "";
      final to = trip["destCity"]?.toString() ?? "";
      if (!_startsAWord(from, words) && !_startsAWord(to, words)) return false;
    }
    final day = _leavesOnOrAfter;
    if (day != null) {
      final lastDay = _lastLeavingDay(trip);
      if (lastDay == null || lastDay.isBefore(day)) return false;
    }
    if (_carrier != null && _carrierOf(trip) != _carrier) return false;
    if (_truckSize != null && trip["vehicleClass"] != _truckSize) return false;
    return true;
  }

  /// The trips every filter keeps, in the order given.
  List<Map<String, dynamic>> apply(List<Map<String, dynamic>> trips) =>
      trips.where(_keeps).toList();

  /// What to change when nothing is left, from the filters that are on.
  String get whatToChange {
    final changes = [
      if (_words.isNotEmpty) "other town words",
      if (_leavesOnOrAfter != null) "an earlier day",
      if (_carrier != null) "any carrier",
      if (_truckSize != null) "any truck size",
    ];
    final joined = changes.length < 2
        ? changes.join()
        : "${changes.sublist(0, changes.length - 1).join(", ")} or ${changes.last}";
    return "Try $joined, or clear all filters.";
  }

  @override
  void dispose() {
    townWords.dispose();
    super.dispose();
  }
}

/// The search box, the day, the carrier, and the truck size chips, over [trips]: the list the screen loaded,
/// before any filter, so a choice does not vanish once chosen.
class TripFilterBar extends StatelessWidget {
  const TripFilterBar({required this.filters, required this.trips, super.key});
  final TripFilters filters;
  final List<Map<String, dynamic>> trips;

  Future<void> _chooseDay(BuildContext context) async {
    final today = _indiaDate(DateTime.now());
    final current = filters.leavesOnOrAfter;
    final picked = await showDatePicker(
      context: context,
      initialDate: current != null && !current.isBefore(today) ? current : today,
      firstDate: today,
      lastDate: today.add(const Duration(days: 365)),
      helpText: "Leaves on or after",
    );
    if (picked == null) return;
    filters.leavesOnOrAfter =
        DateTime.utc(picked.year, picked.month, picked.day);
  }

  Future<void> _chooseCarrier(
      BuildContext context, List<String> carriers) async {
    // A record, so picking Any carrier (null) differs from closing the list (no record).
    final picked = await showNvSheet<(String?,)>(
        context: context,
        builder: (_) =>
            _CarrierList(carriers: carriers, chosen: filters.carrier));
    if (picked == null) return;
    filters.carrier = picked.$1;
  }

  @override
  Widget build(BuildContext context) {
    final carriers = {
      for (final trip in trips)
        if (_carrierOf(trip).isNotEmpty) _carrierOf(trip),
      if (filters.carrier != null) filters.carrier!,
    }.toList()
      ..sort((a, b) => a.toLowerCase().compareTo(b.toLowerCase()));
    final sizesShown = {
      for (final trip in trips) trip["vehicleClass"],
      filters.truckSize,
    };
    final sizes = [
      for (final size in _truckSizes)
        if (sizesShown.contains(size.value)) size
    ];
    final day = filters.leavesOnOrAfter;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        NvField(
          label: "Search towns",
          hint: "From or to, for example Chennai",
          controller: filters.townWords,
          textCapitalization: TextCapitalization.words,
        ),
        const SizedBox(height: NvSpace.s3),
        const Text("Leaves on or after", style: NvText.bodyStrong),
        const SizedBox(height: 6),
        NvButton(
          label: day == null ? "Any day" : formatDate(day, withYear: true),
          semanticsLabel: day == null
              ? "Leaves on or after: any day. Choose a day"
              : "Leaves on or after ${formatDate(day, withYear: true)}. Change the day",
          kind: NvButtonKind.secondary,
          onPressed: () => _chooseDay(context),
          fullWidth: true,
        ),
        if (carriers.length > _mostCarrierChips) ...[
          const SizedBox(height: NvSpace.s3),
          NvButton(
            label: "Carrier: ${filters.carrier ?? "Any"}",
            semanticsLabel: filters.carrier == null
                ? "Carrier: any. Choose a carrier"
                : "Carrier: ${filters.carrier}. Change the carrier",
            kind: NvButtonKind.secondary,
            onPressed: () => _chooseCarrier(context, carriers),
            fullWidth: true,
          ),
        ]
        // One choice is no choice, so a row shows only when the trips differ.
        else if (carriers.length > 1) ...[
          const SizedBox(height: NvSpace.s3),
          NvChoiceChips<String?>(
            label: "Carrier",
            options: [
              const NvChoice<String?>(null, "Any carrier"),
              for (final name in carriers) NvChoice<String?>(name, name),
            ],
            selected: filters.carrier,
            onChanged: (name) => filters.carrier = name,
          ),
        ],
        if (sizes.length > 1) ...[
          const SizedBox(height: NvSpace.s3),
          NvChoiceChips<String?>(
            label: "Truck size",
            options: [const NvChoice<String?>(null, "Any size"), ...sizes],
            selected: filters.truckSize,
            onChanged: (size) => filters.truckSize = size,
          ),
        ],
        if (filters.anyOn) ...[
          const SizedBox(height: NvSpace.s3),
          NvButton(
              label: "Clear all filters",
              kind: NvButtonKind.secondary,
              onPressed: filters.clearAll),
        ],
      ],
    );
  }
}

/// How many trips the list holds: "5 trips." before any filter, "Showing 2 of 5 trips." once one is on.
Widget tripFilterCount(TripFilters filters, int shown, int all) {
  final trips = all == 1 ? "trip" : "trips";
  return Semantics(
      liveRegion: true,
      child: Text(
          filters.anyOn ? "Showing $shown of $all $trips." : "$all $trips.",
          style: NvText.caption));
}

/// Every carrier, when there are too many for chips: a search box over the list, all of it scrolling as one
/// inside the sheet, so a small phone with large text and the keyboard open still reaches every row and Cancel.
/// One tap picks a carrier and closes the list; Any carrier stays on top, so the filter can always be cleared.
class _CarrierList extends StatefulWidget {
  const _CarrierList({required this.carriers, required this.chosen});
  final List<String> carriers;
  final String? chosen;

  @override
  State<_CarrierList> createState() => _CarrierListState();
}

class _CarrierListState extends State<_CarrierList> {
  final _words = TextEditingController();

  @override
  void initState() {
    super.initState();
    _words.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _words.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final matching = [
      for (final name in widget.carriers)
        if (_startsAWord(name, _words.text)) name
    ];
    // NvChoiceRows drops a null choice, so Any carrier is the empty name here and becomes null on the way out.
    void pick(String name) =>
        Navigator.of(context).pop<(String?,)>((name.isEmpty ? null : name,));
    // The keyboard padding sits outside the scroll, so the scrolling part ends at the top of the keyboard.
    return Padding(
      padding:
          EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(
            NvSpace.gutter, 0, NvSpace.gutter, NvSpace.s6),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Semantics(
              header: true,
              namesRoute: true,
              child: Text("Which carrier?",
                  style:
                      NvText.heading.copyWith(fontWeight: FontWeight.w700)),
            ),
            const SizedBox(height: NvSpace.s3),
            NvField(
              label: "Search carriers",
              controller: _words,
              textCapitalization: TextCapitalization.words,
            ),
            const SizedBox(height: NvSpace.s2),
            NvChoiceRows<String>(
              options: [
                const NvChoice("", "Any carrier"),
                for (final name in matching) NvChoice(name, name),
              ],
              selected: widget.chosen ?? "",
              onChanged: pick,
            ),
            if (matching.isEmpty) ...[
              const SizedBox(height: NvSpace.s3),
              Semantics(
                  liveRegion: true,
                  child: const Text("No carriers match. Try other words.",
                      style: NvText.body)),
            ],
            const SizedBox(height: NvSpace.s3),
            OutlinedButton(
              style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(NvSpace.targetMin)),
              onPressed: () => Navigator.of(context).maybePop(),
              child: const Text("Cancel", textAlign: TextAlign.center),
            ),
          ],
        ),
      ),
    );
  }
}

/// Nothing is left once the filters are on: say what to change. Clear all filters sits just above, in the bar.
Widget tripFiltersEmpty(TripFilters filters) => Semantics(
    liveRegion: true,
    child: NvListEmpty(
        title: "No trips match these filters.", help: filters.whatToChange));
