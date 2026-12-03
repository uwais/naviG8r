// Search and filters on Book a trip (owner request, 18 Nov 2026): town words matched at the start of a word, a
// day, carrier chips or a carrier list once there are more than five, truck size chips, a count line, Clear all,
// and an empty result that says what to change. Names and places are the mockups' synthetic ones.
import 'package:driver_pilot/driver_theme.dart';
import 'package:driver_pilot/shipper/trip_filters.dart';
import 'package:driver_pilot/ui/nv_field.dart';
import 'package:driver_pilot/ui/tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/shipper_lanes_app.dart';

/// An instant [days] from now, as the server writes a window: the app reads it in India.
String _inDays(int days, {int hourUtc = 6}) {
  final now = DateTime.now().toUtc();
  return DateTime.utc(now.year, now.month, now.day + days, hourUtc)
      .toIso8601String();
}

Map<String, dynamic> _trip(String id,
        {required int leavesInDays,
        String from = 'Bengaluru',
        String to = 'Chennai',
        String carrier = 'Ravi Roadways',
        String size = 'MEDIUM'}) =>
    {
      ...lane(id: id, from: from, to: to, carrier: carrier),
      'vehicleClass': size,
      'windowStart': _inDays(leavesInDays),
      'windowEnd': _inDays(leavesInDays + 1),
    };

final _trips = [
  _trip('later', leavesInDays: 9, to: 'Hyderabad', carrier: 'Deccan Movers', size: 'LARGE'),
  _trip('soonest', leavesInDays: 1),
  _trip('middle', leavesInDays: 4, from: 'Mysuru', to: 'Hassan', carrier: 'Kaveri Logistics'),
];

Finder _search() => find.descendant(
    of: find.widgetWithText(NvField, 'Search towns'),
    matching: find.byType(TextField));

Future<void> _openBrowse(WidgetTester tester, {double height = 2400}) async {
  final server =
      await showShipperApp(tester, '/customer/trips', height: height);
  server.answer('/anchor-trips', {'trips': _trips});
  await tester.pumpAndSettle();
}

Future<void> _tapChip(WidgetTester tester, String label) async {
  final chip = find.widgetWithText(ChoiceChip, label);
  await tester.ensureVisible(chip);
  await tester.pumpAndSettle();
  await tester.tap(chip);
  await tester.pumpAndSettle();
}

double _top(WidgetTester tester, String text) =>
    tester.getTopLeft(find.text(text)).dy;

void main() {
  group('Book a trip, All trips', () {
    testWidgets('trips come soonest to leave first, whatever order the server sent',
        (tester) async {
      await _openBrowse(tester);
      final soonest = _top(tester, 'Bengaluru to Chennai');
      final middle = _top(tester, 'Mysuru to Hassan');
      final later = _top(tester, 'Bengaluru to Hyderabad');
      expect(soonest < middle && middle < later, isTrue);
      expect(find.text('Clear all filters'), findsNothing);
    });

    testWidgets(
        'a count line shows before any filter, says "Showing" once one is on, and goes back on Clear all',
        (tester) async {
      await _openBrowse(tester);
      expect(find.text('3 trips.'), findsOneWidget,
          reason: 'the shipper sees how many trips there are before typing');
      expect(find.textContaining('Showing'), findsNothing);

      await tester.enterText(_search(), 'Mys');
      await tester.pumpAndSettle();
      expect(find.text('Showing 1 of 3 trips.'), findsOneWidget);
      expect(find.text('3 trips.'), findsNothing);

      await tester.tap(find.text('Clear all filters'));
      await tester.pumpAndSettle();
      expect(find.text('3 trips.'), findsOneWidget);
    });

    testWidgets(
        'Clear all filters looks like a button: outlined, with a border, 48 dp tall (hand test, Dec 2026)',
        (tester) async {
      await _openBrowse(tester);
      await tester.enterText(_search(), 'Mys');
      await tester.pumpAndSettle();
      final clear = find.widgetWithText(OutlinedButton, 'Clear all filters');
      expect(clear, findsOneWidget,
          reason: 'floating text did not read as something to tap');
      final border = tester.widget<OutlinedButton>(clear).style!.side!.resolve({})!;
      expect(border.style, BorderStyle.solid);
      expect(border.width, greaterThan(0));
      expect(tester.getSize(clear).height,
          greaterThanOrEqualTo(NvSpace.targetMin));
    });

    testWidgets('one trip reads "1 trip."', (tester) async {
      final server = await showShipperApp(tester, '/customer/trips');
      server.answer('/anchor-trips', {
        'trips': [_trip('a', leavesInDays: 1)]
      });
      await tester.pumpAndSettle();
      expect(find.text('1 trip.'), findsOneWidget);
    });

    testWidgets(
        'one letter matches only towns with a word starting with it, live as each letter is typed',
        (tester) async {
      await _openBrowse(tester);
      await tester.enterText(_search(), 'a');
      await tester.pumpAndSettle();
      expect(find.text('No trips match these filters.'), findsOneWidget,
          reason: 'no From or To town has a word starting with A, though most have an a inside');
      expect(find.text('Showing 0 of 3 trips.'), findsOneWidget);

      await tester.enterText(_search(), 'h');
      await tester.pumpAndSettle();
      expect(find.text('Bengaluru to Hyderabad'), findsOneWidget);
      expect(find.text('Mysuru to Hassan'), findsOneWidget);
      expect(find.text('Bengaluru to Chennai'), findsNothing,
          reason: 'Chennai has an h inside, not at the start');

      await tester.enterText(_search(), 'hy');
      await tester.pumpAndSettle();
      expect(find.text('Bengaluru to Hyderabad'), findsOneWidget);
      expect(find.text('Mysuru to Hassan'), findsNothing,
          reason: 'the list narrows on each letter, with no Done needed');
    });

    testWidgets('the search box matches the town a trip leaves from or goes to',
        (tester) async {
      await _openBrowse(tester);
      await tester.enterText(_search(), 'hassan');
      await tester.pumpAndSettle();
      expect(find.text('Mysuru to Hassan'), findsOneWidget);
      expect(find.text('Bengaluru to Chennai'), findsNothing);
      expect(find.text('Showing 1 of 3 trips.'), findsOneWidget);

      await tester.enterText(_search(), 'Bengal');
      await tester.pumpAndSettle();
      expect(find.text('Bengaluru to Chennai'), findsOneWidget);
      expect(find.text('Bengaluru to Hyderabad'), findsOneWidget);
      expect(find.text('Mysuru to Hassan'), findsNothing);
    });

    testWidgets(
        'carrier and truck size chips come from the trips shown, A to Z and small to large, with Any first',
        (tester) async {
      await _openBrowse(tester);
      final carriers = tester
          .widgetList<ChoiceChip>(find.byType(ChoiceChip))
          .map((chip) => ((chip.label as Text).data))
          .toList();
      expect(carriers, [
        'Any carrier',
        'Deccan Movers',
        'Kaveri Logistics',
        'Ravi Roadways',
        'Any size',
        'Medium',
        'Large',
      ], reason: 'no Small chip, since no trip shown is small');
      expect(
          tester
              .widget<ChoiceChip>(find.widgetWithText(ChoiceChip, 'Any carrier'))
              .selected,
          isTrue,
          reason: 'nothing is filtered until the shipper chooses');

      await _tapChip(tester, 'Kaveri Logistics');
      expect(find.text('Mysuru to Hassan'), findsOneWidget);
      expect(find.text('Bengaluru to Chennai'), findsNothing);

      await _tapChip(tester, 'Any carrier');
      await _tapChip(tester, 'Large');
      expect(find.text('Bengaluru to Hyderabad'), findsOneWidget);
      expect(find.text('Showing 1 of 3 trips.'), findsOneWidget);
    });

    testWidgets('one carrier and one size show no chips: one choice is no choice',
        (tester) async {
      final server = await showShipperApp(tester, '/customer/trips');
      server.answer('/anchor-trips', {
        'trips': [_trip('a', leavesInDays: 1), _trip('b', leavesInDays: 2)]
      });
      await tester.pumpAndSettle();
      expect(find.byType(ChoiceChip), findsNothing);
      expect(_search(), findsOneWidget);
    });

    testWidgets(
        'a day keeps trips that can still leave on it or later; Clear all brings every trip back',
        (tester) async {
      await _openBrowse(tester);
      final day = DateTime.now().toUtc().add(const Duration(days: 5));
      final typed =
          '${day.month.toString().padLeft(2, '0')}/${day.day.toString().padLeft(2, '0')}/${day.year}';
      await tester.tap(find.text('Any day'));
      await tester.pumpAndSettle();
      await tester.tap(find.byTooltip('Switch to input'));
      await tester.pumpAndSettle();
      await tester.enterText(
          find.descendant(
              of: find.byType(Dialog), matching: find.byType(TextField)),
          typed);
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      expect(find.text('Any day'), findsNothing,
          reason: 'the button now names the day');
      expect(find.text('Bengaluru to Hyderabad'), findsOneWidget,
          reason: 'leaves in 9 to 10 days');
      expect(find.text('Mysuru to Hassan'), findsOneWidget,
          reason: 'its last leaving day is 5 days from now, the day chosen');
      expect(find.text('Bengaluru to Chennai'), findsNothing,
          reason: 'its last leaving day is 2 days from now');

      await tester.tap(find.text('Clear all filters'));
      await tester.pumpAndSettle();
      expect(find.text('Any day'), findsOneWidget);
      expect(find.text('Bengaluru to Chennai'), findsOneWidget);
      expect(find.text('Clear all filters'), findsNothing);
    });

    testWidgets('when nothing matches, the list says what to change',
        (tester) async {
      await _openBrowse(tester);
      await tester.enterText(_search(), 'Pune');
      await _tapChip(tester, 'Ravi Roadways');
      expect(find.text('No trips match these filters.'), findsOneWidget);
      expect(find.text('Try other town words or any carrier, or clear all filters.'),
          findsOneWidget);
      expect(find.text('Showing 0 of 3 trips.'), findsOneWidget);
    });

    testWidgets(
        'on a 360 x 640 phone at 200% text the filters fit and every chip and button is 48 dp tall',
        (tester) async {
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.platformDispatcher.clearAllTestValues);
      await _openBrowse(tester, height: 640);
      expect(tester.takeException(), isNull);
      final list = find
          .descendant(
              of: find.byType(ListView).first,
              matching: find.byType(Scrollable))
          .first;
      await tester.scrollUntilVisible(_search(), 100, scrollable: list);
      await tester.enterText(_search(), 'h');
      await tester.pumpAndSettle();
      for (final label in ['Any day', 'Ravi Roadways', 'Large', 'Clear all filters']) {
        final target = find.text(label);
        await tester.scrollUntilVisible(target, 100, scrollable: list);
        await tester.pumpAndSettle();
        final box = find
            .ancestor(
                of: target,
                matching: find.byWidgetPredicate(
                    (widget) => widget is ChoiceChip || widget is ButtonStyleButton))
            .first;
        expect(tester.getSize(box).height,
            greaterThanOrEqualTo(NvSpace.targetMin),
            reason: '$label is a 48 dp target');
        expect(tester.getRect(box).right, lessThanOrEqualTo(360),
            reason: '$label stays on screen');
      }
      expect(tester.takeException(), isNull);
    });
  });

  group('Book a trip, Search by route results', () {
    testWidgets(
        'the filters narrow the results and keep the closest-first order',
        (tester) async {
      final server = await showShipperApp(tester, '/customer/trips?tab=match',
          height: 2400);
      server.answer('/v1/customer/eligible-anchor-trips', {
        'trips': [
          for (final trip in [_trips[0], _trips[2], _trips[1]])
            {'trip': trip, 'eligibility': {'eligible': true}},
        ]
      });
      await tester.pumpAndSettle();
      await searchPlace(tester, 'Pickup', 'Bommasandra, Bengaluru');
      await searchPlace(tester, 'Drop', 'Guindy, Chennai');
      await tester.enterText(field('Weight'), '80');
      await tester.tap(find.text('Find trips'));
      await tester.pumpAndSettle();

      final hyderabad = _top(tester, 'Bengaluru to Hyderabad');
      final chennai = _top(tester, 'Bengaluru to Chennai');
      expect(hyderabad < chennai, isTrue,
          reason: 'the server sent it first, as closest; the filters never re-sort');
      expect(find.text('3 trips.'), findsOneWidget,
          reason: 'the count line shows over the results before any filter too');

      await _tapChip(tester, 'Medium');
      expect(find.text('Bengaluru to Hyderabad'), findsNothing);
      expect(find.text('Bengaluru to Chennai'), findsOneWidget);
      expect(find.text('Mysuru to Hassan'), findsOneWidget);
      expect(find.text('Showing 2 of 3 trips.'), findsOneWidget);
      expect(_top(tester, 'Mysuru to Hassan') < _top(tester, 'Bengaluru to Chennai'),
          isTrue);
    });
  });

  group('Book a trip, many carriers', () {
    const sixCarriers = [
      'Ravi Roadways',
      'Deccan Movers',
      'Kaveri Logistics',
      'Nilgiri Freight',
      'Sahyadri Transport',
      'Coastal Carriers',
    ];
    final sixTrips = [
      for (final (index, carrier) in sixCarriers.indexed)
        _trip('trip-$index',
            leavesInDays: index + 1,
            to: 'Town $index',
            carrier: carrier,
            size: index.isEven ? 'MEDIUM' : 'LARGE'),
    ];

    Future<void> openWith(WidgetTester tester, List<Map<String, dynamic>> trips,
        {double height = 2400}) async {
      final server =
          await showShipperApp(tester, '/customer/trips', height: height);
      server.answer('/anchor-trips', {'trips': trips});
      await tester.pumpAndSettle();
    }

    Finder sheetSearch() => find.descendant(
        of: find.widgetWithText(NvField, 'Search carriers'),
        matching: find.byType(TextField));

    Future<void> openCarrierList(WidgetTester tester) async {
      final button = find.text('Carrier: Any');
      await tester.ensureVisible(button);
      await tester.pumpAndSettle();
      await tester.tap(button);
      await tester.pumpAndSettle();
    }

    Finder sheet() => find.byType(BottomSheet);

    testWidgets('five carriers still show as chips', (tester) async {
      await openWith(tester, sixTrips.sublist(0, 5));
      expect(find.widgetWithText(ChoiceChip, 'Any carrier'), findsOneWidget);
      expect(find.widgetWithText(ChoiceChip, 'Sahyadri Transport'),
          findsOneWidget);
      expect(find.text('Carrier: Any'), findsNothing);
    });

    testWidgets(
        'six carriers show one Carrier: Any button instead of chips; truck size stays chips',
        (tester) async {
      await openWith(tester, sixTrips);
      expect(find.text('Carrier: Any'), findsOneWidget);
      expect(find.widgetWithText(ChoiceChip, 'Any carrier'), findsNothing);
      for (final carrier in sixCarriers) {
        expect(find.widgetWithText(ChoiceChip, carrier), findsNothing);
      }
      expect(find.widgetWithText(ChoiceChip, 'Any size'), findsOneWidget);
      expect(find.widgetWithText(ChoiceChip, 'Large'), findsOneWidget);
      expect(tester.getSize(find.ancestor(
              of: find.text('Carrier: Any'),
              matching: find.byType(OutlinedButton))).width,
          tester.getSize(find.ancestor(
              of: find.text('Any day'),
              matching: find.byType(OutlinedButton))).width,
          reason: 'full width, like the day button above it');
    });

    testWidgets(
        'the button opens every carrier A to Z with Any first; picking one closes the list and filters',
        (tester) async {
      await openWith(tester, sixTrips);
      await openCarrierList(tester);
      final rows = tester
          .widgetList<RadioListTile<String>>(find.descendant(
              of: sheet(), matching: find.byType(RadioListTile<String>)))
          .map((row) => (row.title as Text).data)
          .toList();
      expect(rows, [
        'Any carrier',
        'Coastal Carriers',
        'Deccan Movers',
        'Kaveri Logistics',
        'Nilgiri Freight',
        'Ravi Roadways',
        'Sahyadri Transport',
      ]);

      final kaveri = find.descendant(
          of: sheet(), matching: find.text('Kaveri Logistics'));
      await tester.ensureVisible(kaveri);
      await tester.pumpAndSettle();
      await tester.tap(kaveri);
      await tester.pumpAndSettle();
      expect(sheet(), findsNothing, reason: 'one tap picks and closes');
      expect(find.text('Carrier: Kaveri Logistics'), findsOneWidget);
      expect(find.text('Bengaluru to Town 2'), findsOneWidget);
      expect(find.text('Bengaluru to Town 0'), findsNothing);
      expect(find.text('Showing 1 of 6 trips.'), findsOneWidget);

      await tester.tap(find.text('Carrier: Kaveri Logistics'));
      await tester.pumpAndSettle();
      await tester.tap(
          find.descendant(of: sheet(), matching: find.text('Any carrier')));
      await tester.pumpAndSettle();
      expect(find.text('Carrier: Any'), findsOneWidget);
      expect(find.text('6 trips.'), findsOneWidget);
    });

    testWidgets(
        'the search in the list matches the start of a word in the name, and says when nothing matches',
        (tester) async {
      await openWith(tester, sixTrips);
      await openCarrierList(tester);
      Finder row(String name) => find.descendant(
          of: sheet(), matching: find.widgetWithText(RadioListTile<String>, name));

      await tester.enterText(sheetSearch(), 'tra');
      await tester.pumpAndSettle();
      expect(row('Sahyadri Transport'), findsOneWidget);
      expect(row('Coastal Carriers'), findsNothing,
          reason: 'a word inside, not at the start');
      expect(row('Ravi Roadways'), findsNothing);
      expect(row('Any carrier'), findsOneWidget,
          reason: 'Any stays on top, so the filter can always be cleared');

      await tester.enterText(sheetSearch(), 'Pune');
      await tester.pumpAndSettle();
      expect(find.text('No carriers match. Try other words.'), findsOneWidget);
    });

    testWidgets('Cancel closes the list and changes nothing', (tester) async {
      await openWith(tester, sixTrips);
      await openCarrierList(tester);
      final cancel =
          find.descendant(of: sheet(), matching: find.text('Cancel'));
      expect(find.widgetWithText(OutlinedButton, 'Cancel'), findsOneWidget,
          reason: 'Cancel is outlined, not floating text');
      await tester.ensureVisible(cancel);
      await tester.pumpAndSettle();
      await tester.tap(cancel);
      await tester.pumpAndSettle();
      expect(sheet(), findsNothing);
      expect(find.text('Carrier: Any'), findsOneWidget);
      expect(find.text('6 trips.'), findsOneWidget);
    });

    testWidgets('Clear all sets the button back to Carrier: Any',
        (tester) async {
      await openWith(tester, sixTrips);
      await openCarrierList(tester);
      await tester.tap(
          find.descendant(of: sheet(), matching: find.text('Ravi Roadways')));
      await tester.pumpAndSettle();
      expect(find.text('Carrier: Ravi Roadways'), findsOneWidget);
      await tester.ensureVisible(find.text('Clear all filters'));
      await tester.tap(find.text('Clear all filters'));
      await tester.pumpAndSettle();
      expect(find.text('Carrier: Any'), findsOneWidget);
    });

    testWidgets(
        'on a 360 x 640 phone at 200% text, the button and the list fit, and every row is 48 dp tall',
        (tester) async {
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.platformDispatcher.clearAllTestValues);
      final thirtyTrips = [
        for (var index = 0; index < 30; index++)
          _trip('trip-$index',
              leavesInDays: 1, carrier: 'Carrier number $index'),
      ];
      await openWith(tester, thirtyTrips, height: 640);
      expect(tester.takeException(), isNull);
      final list = find
          .descendant(
              of: find.byType(ListView).first,
              matching: find.byType(Scrollable))
          .first;
      await tester.scrollUntilVisible(find.text('Carrier: Any'), 100,
          scrollable: list);
      await tester.pumpAndSettle();
      final button = find.ancestor(
          of: find.text('Carrier: Any'), matching: find.byType(OutlinedButton));
      expect(tester.getSize(button).height,
          greaterThanOrEqualTo(NvSpace.targetMin));
      expect(tester.getRect(button).right, lessThanOrEqualTo(360));
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(tester.getRect(sheet()).bottom, lessThanOrEqualTo(640),
          reason: 'the list scrolls inside the sheet; the sheet stays on screen');

      final last = find.descendant(
          of: sheet(), matching: find.text('Carrier number 9'));
      await tester.scrollUntilVisible(last, 100,
          scrollable: find
              .descendant(of: sheet(), matching: find.byType(Scrollable))
              .first);
      await tester.pumpAndSettle();
      final lastRow =
          find.ancestor(of: last, matching: find.byType(RadioListTile<String>));
      expect(tester.getSize(lastRow).height,
          greaterThanOrEqualTo(NvSpace.targetMin));
      expect(tester.getRect(lastRow).right, lessThanOrEqualTo(360));
      expect(tester.getRect(sheetSearch()).right, lessThanOrEqualTo(360));
      await tester.tap(last);
      await tester.pumpAndSettle();
      expect(find.text('Carrier: Carrier number 9'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets(
        'at 360 x 640 and 200% text with the keyboard open, the list scrolls whole: a carrier and Cancel are reachable',
        (tester) async {
      // The filter bar on a plain scrolling screen, so the sheet is the only thing under test: the full
      // Book a trip screen has its own header to fit above a keyboard at this size.
      tester.view.physicalSize = const Size(360, 640);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      tester.platformDispatcher.textScaleFactorTestValue = 2;
      addTearDown(tester.platformDispatcher.clearAllTestValues);
      final filters = TripFilters();
      addTearDown(filters.dispose);
      final thirtyTrips = [
        for (var index = 0; index < 30; index++)
          _trip('trip-$index',
              leavesInDays: 1, carrier: 'Carrier number $index'),
      ];
      await tester.pumpWidget(MaterialApp(
          theme: DriverTheme.theme(),
          home: Scaffold(
              body: SingleChildScrollView(
                  child: ListenableBuilder(
                      listenable: filters,
                      builder: (_, __) => TripFilterBar(
                          filters: filters, trips: thirtyTrips))))));
      await openCarrierList(tester);
      await tester.tap(sheetSearch());
      // A phone keyboard, in physical pixels: scaled by the pixel ratio set above.
      tester.view.viewInsets =
          FakeViewPadding(bottom: 300 * tester.view.devicePixelRatio);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull,
          reason: 'nothing in the sheet overflows over the keyboard');

      const aboveKeyboard = Rect.fromLTWH(0, 0, 360, 340);
      bool shown(Finder finder) {
        final rect = tester.getRect(finder);
        return aboveKeyboard.contains(rect.topLeft) &&
            aboveKeyboard.contains(rect.bottomRight);
      }

      final sheetScroll =
          find.descendant(of: sheet(), matching: find.byType(Scrollable)).first;
      final firstCarrier = find.descendant(
          of: sheet(),
          matching:
              find.widgetWithText(RadioListTile<String>, 'Carrier number 0'));
      await tester.scrollUntilVisible(firstCarrier, 50,
          scrollable: sheetScroll);
      await tester.pumpAndSettle();
      expect(shown(firstCarrier), isTrue,
          reason: 'a carrier row can be brought above the keyboard');

      final cancel = find.descendant(
          of: sheet(), matching: find.widgetWithText(OutlinedButton, 'Cancel'));
      await tester.scrollUntilVisible(cancel, 100, scrollable: sheetScroll);
      await tester.pumpAndSettle();
      expect(shown(cancel), isTrue,
          reason: 'Cancel can be brought above the keyboard');
      await tester.tap(cancel);
      await tester.pumpAndSettle();
      expect(sheet(), findsNothing);
      expect(tester.takeException(), isNull);
    });
  });

  group('TripFilters', () {
    test('town words match the start of any word in the From or To town, not a letter inside', () {
      final filters = TripFilters();
      addTearDown(filters.dispose);
      final toKolar = {'originCity': 'Hosur', 'destCity': 'Kolar'};
      final toSynthetic = {
        'originCity': 'Bengaluru',
        'destCity': 'Synthetic Destination'
      };
      final toNewDelhi = {'originCity': 'Jaipur', 'destCity': 'New Delhi'};
      final toKgf = {'originCity': 'Bengaluru', 'destCity': 'Kolar Gold Fields (KGF)'};
      final trips = [toKolar, toSynthetic, toNewDelhi, toKgf];
      List<Map<String, dynamic>> kept(String words) {
        filters.townWords.text = words;
        return filters.apply(trips);
      }

      expect(kept('A'), isEmpty);
      expect(kept('Ko'), [toKolar, toKgf]);
      expect(kept('dest'), [toSynthetic]);
      expect(kept('  HOS '), [toKolar], reason: 'case and outer spaces do not matter');
      expect(kept('new del'), [toNewDelhi], reason: 'several words, as typed');
      expect(kept('delhi'), [toNewDelhi], reason: 'the second word of a town');
      expect(kept('kgf'), [toKgf], reason: 'a word after a bracket');
      expect(kept('elhi'), isEmpty);
      expect(kept('a.b'), isEmpty, reason: 'typed symbols are plain letters, not patterns');
    });

    test('a trip whose last leaving day is the chosen day stays; one ending the day before goes', () {
      final filters = TripFilters();
      addTearDown(filters.dispose);
      final endsOn20th = {
        'originCity': 'A',
        'destCity': 'B',
        'windowStart': '2026-12-19T00:00:00+05:30',
        'windowEnd': '2026-12-20T23:59:59+05:30',
      };
      filters.leavesOnOrAfter = DateTime.utc(2026, 12, 20);
      expect(filters.apply([endsOn20th]), [endsOn20th]);
      filters.leavesOnOrAfter = DateTime.utc(2026, 12, 21);
      expect(filters.apply([endsOn20th]), isEmpty);
    });

    test('a window read in India: 20:00 UTC on the 20th is already the 21st', () {
      final filters = TripFilters();
      addTearDown(filters.dispose);
      final trip = {'windowEnd': '2026-12-20T20:00:00Z'};
      filters.leavesOnOrAfter = DateTime.utc(2026, 12, 21);
      expect(filters.apply([trip]), [trip]);
    });

    test('what to change names each filter that is on, in plain words', () {
      final filters = TripFilters();
      addTearDown(filters.dispose);
      filters.townWords.text = 'x';
      filters.leavesOnOrAfter = DateTime.utc(2026, 12, 21);
      filters.carrier = 'Ravi Roadways';
      filters.truckSize = 'LARGE';
      expect(filters.whatToChange,
          'Try other town words, an earlier day, any carrier or any truck size, or clear all filters.');
      filters.clearAll();
      expect(filters.anyOn, isFalse);
    });
  });
}
