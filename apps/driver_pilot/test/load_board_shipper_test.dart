// Load Board phase 1, the shipper side (4 Nov 2026): Post a load from a search that found nothing, and My loads
// with the trips carriers added. Names and places are synthetic. No amount may show before today's booking.
import 'package:driver_pilot/authorization_session.dart';
import 'package:driver_pilot/load_board/post_a_load.dart'
    show LoadToPost, townToPost;
import 'package:driver_pilot/load_board/posted_load_words.dart';
import 'package:driver_pilot/ui/format.dart';
import 'package:driver_pilot/ui/nv_field.dart';
import 'package:driver_pilot/ui/nv_message.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import 'support/mock_api.dart';
import 'support/shipper_lanes_app.dart';

/// Runs the route search for 500 kg with nothing found.
Future<FakeServer> searchWithNothingFound(WidgetTester tester) async {
  final server = await showShipperApp(tester, '/customer/trips?tab=match');
  server.answer('/v1/customer/eligible-anchor-trips', {'trips': []});
  await tester.pumpAndSettle();
  await searchPlace(tester, 'Pickup', 'Bommasandra, Bengaluru');
  await searchPlace(tester, 'Drop', 'Guindy, Chennai');
  await tester.enterText(field('Weight'), '500');
  await tester.tap(find.text('Find trips'));
  await tester.pumpAndSettle();
  return server;
}

/// Opens Post a load straight away, as the search hands it over, on a phone [height] tall.
Future<FakeServer> openPostALoad(WidgetTester tester,
    {required double height}) async {
  const point = LatLng(12.8, 77.7);
  final server = await showShipperApp(tester, '/customer/post-load',
      height: height,
      initialExtra: const LoadToPost(
          pickup: (words: 'Bommasandra, Bengaluru', point: point, pinAddress: null),
          drop: (words: 'Guindy, Chennai', point: point, pinAddress: null),
          weightKg: 500));
  await tester.pumpAndSettle();
  return server;
}

/// The bodies of the POSTs to [path]; My loads also reads that path once posting opens it.
List<Map> postsTo(FakeServer server, String path) => [
      for (final request in server.requests)
        if (request.method == 'POST' && request.path == path)
          request.data as Map
    ];

Future<void> tapButton(WidgetTester tester, String label) async {
  final button = find.text(label);
  await tester.ensureVisible(button);
  await tester.pumpAndSettle();
  await tester.tap(button);
  await tester.pumpAndSettle();
}

final today = calendarDayText(todayInIndia());

/// The error line [message] under the NvField labelled [label].
Finder errorAt(String label, String message) => find.descendant(
    of: find.widgetWithText(NvField, label), matching: find.text(message));

/// Types [day] into the open date picker, as a shipper does after Switch to input, and taps OK.
Future<void> typeInPicker(WidgetTester tester, DateTime day) async {
  await tester.tap(find.byTooltip('Switch to input'));
  await tester.pumpAndSettle();
  await tester.enterText(
      find.descendant(of: find.byType(Dialog), matching: find.byType(TextField)),
      '${day.month.toString().padLeft(2, '0')}/${day.day.toString().padLeft(2, '0')}/${day.year}');
  await tester.tap(find.text('OK'));
  await tester.pumpAndSettle();
}

/// A posted load as GET /v1/posted-loads sends it to its own company.
Map<String, dynamic> myLoad(
        {String id = 'load-1',
        String state = 'OPEN',
        List<Map<String, dynamic>> routes = const [],
        Map<String, dynamic>? booking}) =>
    {
      'id': id,
      'from': {'city': 'Bengaluru', 'lat': 12.8, 'lng': 77.7},
      'to': {'city': 'Chennai', 'lat': 13.0, 'lng': 80.2},
      'weightKg': 500,
      'packages': {
        'kind': 'SIZES',
        'count': 12,
        'length': 40,
        'width': 30,
        'height': 20,
        'unit': 'INCHES'
      },
      'earliestPickupDate': '2026-11-05',
      'latestPickupDate': '2026-11-06',
      'state': state,
      'postedAtUtcMs': 1793000000000,
      'routes': routes,
      if (booking != null) 'booking': booking,
    };

Map<String, dynamic> routeFor(String tripId,
        {bool canBook = true, String? whyNotBookable}) =>
    {
      'tripId': tripId,
      'madeAtUtcMs': 1793000100000,
      'canBook': canBook,
      if (whyNotBookable != null) 'whyNotBookable': whyNotBookable,
      'trip': lane(id: tripId, carrier: 'Deccan Movers'),
    };

/// Every word on screen, for checks that no amount shows.
String wordsOnScreen(WidgetTester tester) => [
      for (final text in tester.widgetList<Text>(find.byType(Text)))
        text.data ?? text.textSpan?.toPlainText() ?? '',
    ].join('\n');

void main() {
  group('Post a load', () {
    testWidgets(
        'nothing found offers Post a load, which opens filled in from the search',
        (tester) async {
      await searchWithNothingFound(tester);
      expect(
          find.text(
              'Or post your load. Carriers going your way can add a trip for it.'),
          findsOneWidget);
      await tapButton(tester, 'Post a load');

      expect(find.text('Post a load'), findsWidgets);
      String fieldText(String label) =>
          tester.widget<TextField>(field(label)).controller!.text;
      expect(fieldText('Pickup town'), 'Bengaluru',
          reason: 'carriers get the town of the searched address, never the address');
      expect(fieldText('Drop town'), 'Chennai');
      expect(
          find.text(
              'Carriers on the Load Board see what you type here. Type the town only, not your street address.'),
          findsNWidgets(2));
      expect(fieldText('Weight'), '500');
      expect(find.textContaining('₹'), findsNothing,
          reason: 'no price before the booking');
    });

    testWidgets(
        'Post load sends the towns, points, size and pickup days, and opens My loads',
        (tester) async {
      final server = await searchWithNothingFound(tester);
      await tapButton(tester, 'Post a load');
      server.answer('/v1/posted-loads', {'loads': <Object>[]});

      await tapButton(tester, 'Per package');
      await tester.enterText(field('Number of packages'), '12');
      await tester.enterText(field('Length'), '40');
      await tester.enterText(field('Width'), '30');
      await tester.enterText(field('Height'), '20.5');
      await tapButton(tester, 'cm');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();

      final posts = postsTo(server, '/v1/posted-loads');
      expect(posts, hasLength(1));
      expect(posts.single, {
        'from': {'city': 'Bengaluru', 'lat': 12.8, 'lng': 77.7},
        'to': {'city': 'Chennai', 'lat': 12.8, 'lng': 77.7},
        'weightKg': 500,
        'packages': {
          'kind': 'SIZES',
          'count': 12,
          'length': 40,
          'width': 30,
          'height': 20.5,
          'unit': 'CENTIMETRES'
        },
        'earliestPickupDate': today,
        'latestPickupDate': today,
      });
      expect(find.text('My loads'), findsWidgets,
          reason: 'after posting, the shipper sees the load under My loads');
    });

    testWidgets('a total volume is sent with its unit; the form has no note',
        (tester) async {
      final server = await searchWithNothingFound(tester);
      await tapButton(tester, 'Post a load');
      expect(
          find.byWidgetPredicate(
              (widget) => widget is NvField && widget.label == 'Note'),
          findsNothing);
      await tapButton(tester, 'Total volume');
      await tester.enterText(field('Total volume'), '3.5');
      await tapButton(tester, 'Cubic metres');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      final sent = postsTo(server, '/v1/posted-loads').single;
      expect(sent['packages'],
          {'kind': 'TOTAL_VOLUME', 'volume': 3.5, 'unit': 'CUBIC_METRES'});
      expect(sent.containsKey('note'), isFalse);
    });

    testWidgets(
        'size is optional: the label says so, no label has an asterisk, and a load posts without one',
        (tester) async {
      final server = await searchWithNothingFound(tester);
      await tapButton(tester, 'Post a load');
      server.answer('/v1/posted-loads', {'loads': <Object>[]});
      expect(find.text('Load size (optional)'), findsOneWidget);
      for (final label in ['Pickup town', 'Drop town', 'Weight']) {
        expect(find.widgetWithText(NvField, label), findsOneWidget,
            reason: '$label is required, so its label is plain');
      }
      expect(wordsOnScreen(tester), isNot(contains('*')));
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      final sent = postsTo(server, '/v1/posted-loads').single;
      expect(sent.containsKey('packages'), isFalse,
          reason: 'no size key when none was given');
      expect(find.text('No loads posted yet.'), findsOneWidget,
          reason: 'posted, and My loads opened');
    });

    testWidgets('a chosen size kind can be removed, and then no size is sent',
        (tester) async {
      final server = await searchWithNothingFound(tester);
      await tapButton(tester, 'Post a load');
      await tapButton(tester, 'Per package');
      await tester.enterText(field('Number of packages'), '12');
      final remove = find.ancestor(
          of: find.text('Remove size'), matching: find.byType(OutlinedButton));
      expect(remove, findsOneWidget,
          reason: 'hand test, 2 Dec: it looked like loose text, so it has a border');
      expect(tester.getSize(remove).height, greaterThanOrEqualTo(48));
      await tapButton(tester, 'Remove size');
      expect(find.widgetWithText(NvField, 'Number of packages'), findsNothing);
      expect(find.text('Remove size'), findsNothing,
          reason: 'nothing left to remove');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      expect(postsTo(server, '/v1/posted-loads').single.containsKey('packages'),
          isFalse);
    });

    testWidgets(
        'a half-filled size shows each error at its own field and sends nothing',
        (tester) async {
      final server = await searchWithNothingFound(tester);
      await tapButton(tester, 'Post a load');
      await tapButton(tester, 'Per package');
      await tester.enterText(field('Number of packages'), '12');
      await tester.enterText(field('Width'), '0');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      expect(errorAt('Length', 'Enter the length.'), findsOneWidget);
      expect(errorAt('Width', 'Check the width.'), findsOneWidget);
      expect(errorAt('Height', 'Enter the height.'), findsOneWidget);
      expect(find.text('Choose inches or cm.'), findsOneWidget);
      expect(errorAt('Number of packages', 'Enter how many packages.'),
          findsNothing,
          reason: 'a field that is right shows no error');
      expect(find.byType(NvMessage), findsNothing,
          reason: 'no message box: each error is at its field');
      expect(postsTo(server, '/v1/posted-loads'), isEmpty);

      await tester.enterText(field('Length'), '40');
      await tester.pump();
      expect(errorAt('Length', 'Enter the length.'), findsNothing,
          reason: 'fixing a field clears its error');

      await tapButton(tester, 'Total volume');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      expect(errorAt('Total volume', 'Enter the total volume.'), findsOneWidget);
      expect(find.text('Choose cubic feet or cubic metres.'), findsOneWidget);
      expect(postsTo(server, '/v1/posted-loads'), isEmpty);
    });

    testWidgets(
        'every missing required field shows its error, and the form scrolls to the first one, not to the top',
        (tester) async {
      final server = await openPostALoad(tester, height: 800);
      await tester.enterText(field('Pickup town'), '');
      await tester.enterText(field('Weight'), '');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      expect(errorAt('Pickup town', 'Enter the pickup town.'), findsOneWidget);
      expect(errorAt('Weight', 'Enter a weight greater than 0 kg.'),
          findsOneWidget,
          reason: 'all problems at once, not one per tap');
      expect(postsTo(server, '/v1/posted-loads'), isEmpty);

      // Only a lower field is wrong: the form brings it into view and stays off the top.
      await tester.enterText(field('Pickup town'), 'Bengaluru');
      await tester.enterText(field('Weight'), '500');
      await tapButton(tester, 'Total volume');
      await tester.enterText(field('Total volume'), '3');
      await tester.drag(find.text('Drop town'), const Offset(0, -600));
      await tester.pumpAndSettle();
      final form = tester.state<ScrollableState>(find
          .ancestor(of: find.text('Drop town'), matching: find.byType(Scrollable))
          .first);
      expect(form.position.pixels, greaterThan(0), reason: 'scrolled down first');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      final unitError = find.text('Choose cubic feet or cubic metres.');
      expect(unitError, findsOneWidget);
      final shown = tester.getRect(unitError);
      expect(shown.top >= 0 && shown.bottom <= 800, isTrue,
          reason: 'the first bad field is in view: $shown');
      expect(form.position.pixels, greaterThan(0),
          reason: 'the form did not jump to the top');
      expect(postsTo(server, '/v1/posted-loads'), isEmpty);
    });

    testWidgets('a first bad field above the screen is scrolled back into view',
        (tester) async {
      final server = await openPostALoad(tester, height: 640);
      await tester.enterText(field('Drop town'), '');
      // A longer form: package sizes, all filled in, so only the drop town is wrong.
      await tapButton(tester, 'Per package');
      for (final (label, value) in [
        ('Number of packages', '4'),
        ('Length', '40'),
        ('Width', '30'),
        ('Height', '20')
      ]) {
        await tester.ensureVisible(field(label));
        await tester.enterText(field(label), value);
      }
      await tapButton(tester, 'cm');
      await tester.drag(find.text('Width'), const Offset(0, -2000));
      await tester.pumpAndSettle();
      expect(tester.getRect(find.text('Drop town')).bottom, lessThan(0),
          reason: 'the drop town is scrolled off the screen first');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      final error = errorAt('Drop town', 'Enter the drop town.');
      expect(error, findsOneWidget);
      final shown = tester.getRect(error);
      expect(shown.top >= 0 && shown.bottom <= 640, isTrue,
          reason: 'the drop town error is in view: $shown');
      expect(postsTo(server, '/v1/posted-loads'), isEmpty);
    });

    testWidgets(
        'a weight is grouped as typed, searched without commas, and carried to Post a load grouped',
        (tester) async {
      String weightBox() =>
          tester.widget<TextField>(field('Weight')).controller!.text;
      final server = await showShipperApp(tester, '/customer/trips?tab=match');
      server.answer('/v1/customer/eligible-anchor-trips', {'trips': []});
      await tester.pumpAndSettle();
      await searchPlace(tester, 'Pickup', 'Bommasandra, Bengaluru');
      await searchPlace(tester, 'Drop', 'Guindy, Chennai');
      await tester.enterText(field('Weight'), '90000');
      await tester.pump();
      expect(weightBox(), '90,000');
      await tester.tap(find.text('Find trips'));
      await tester.pumpAndSettle();
      final search = server.requests.lastWhere(
          (request) => request.uri.path == '/v1/customer/eligible-anchor-trips');
      expect(search.uri.queryParameters['weightKg'], '90000');

      await tapButton(tester, 'Post a load');
      expect(weightBox(), '90,000', reason: 'carried over, grouped the same way');
      server.answer('/v1/posted-loads', {'loads': <Object>[]});
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      expect(postsTo(server, '/v1/posted-loads').single['weightKg'], 90000);
    });

    testWidgets('Post a load groups its own weight and says the limit grouped',
        (tester) async {
      final server = await openPostALoad(tester, height: 800);
      await tester.enterText(field('Weight'), '900000');
      await tester.pump();
      expect(tester.widget<TextField>(field('Weight')).controller!.text,
          '9,00,000');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      expect(errorAt('Weight', 'Enter a weight of 1,00,000 kg or less.'),
          findsOneWidget);
      expect(postsTo(server, '/v1/posted-loads'), isEmpty);
    });

    testWidgets('a field the server refuses shows its error at that field',
        (tester) async {
      final server = await searchWithNothingFound(tester);
      await tapButton(tester, 'Post a load');
      server.answer('/v1/posted-loads', {'error': 'invalid_from'}, 400);
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      expect(errorAt('Pickup town', 'Type the pickup town only, like Pune.'),
          findsOneWidget);
      expect(find.byType(NvMessage), findsNothing);

      server.answer('/v1/posted-loads',
          {'error': 'earliest_pickup_in_the_past'}, 400);
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      expect(
          find.text('The first pickup day has passed. Choose today or later.'),
          findsOneWidget);
      expect(
          tester.getTopLeft(find.text(
                      'The first pickup day has passed. Choose today or later.'))
                  .dy >
              tester.getTopLeft(find.text('First pickup day')).dy,
          isTrue,
          reason: 'under the first pickup day');
      expect(errorAt('Pickup town', 'Type the pickup town only, like Pune.'),
          findsNothing,
          reason: 'only the latest refusal shows');
    });

    testWidgets('a last pickup day too far ahead shows under the last pickup day',
        (tester) async {
      final server = await searchWithNothingFound(tester);
      await tapButton(tester, 'Post a load');
      server.answer('/v1/posted-loads',
          {'error': 'latest_pickup_too_far_ahead'}, 400);
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      const sentence = 'Choose a last pickup day within a year.';
      expect(find.text(sentence), findsOneWidget);
      expect(
          tester.getTopLeft(find.text(sentence)).dy >
              tester.getTopLeft(find.text('Last pickup day')).dy,
          isTrue,
          reason: 'under the last pickup day');
      expect(find.byType(NvMessage), findsNothing);
    });

    testWidgets(
        'the pickup day pickers run from today to one year ahead, with no limit on the window',
        (tester) async {
      final server = await searchWithNothingFound(tester);
      await tapButton(tester, 'Post a load');
      expect(find.textContaining('7 days'), findsNothing);
      expect(find.textContaining('3 days'), findsNothing);
      String day(DateTime date) => '${date.year}-${date.month}-${date.day}';
      final now = todayInIndia();
      final yearAhead = now.add(const Duration(days: 365));

      await tester.tap(find.text(formatDate(now, withYear: true)).first);
      await tester.pumpAndSettle();
      var picker = tester.widget<DatePickerDialog>(find.byType(DatePickerDialog));
      expect([day(picker.firstDate), day(picker.lastDate)],
          [day(now), day(yearAhead)]);
      final firstDay = now.add(const Duration(days: 60));
      await typeInPicker(tester, firstDay);
      expect(find.text(formatDate(firstDay, withYear: true)), findsNWidgets(2),
          reason: 'the last day moves up to the new first day');

      await tester.tap(find.text(formatDate(firstDay, withYear: true)).last);
      await tester.pumpAndSettle();
      picker = tester.widget<DatePickerDialog>(find.byType(DatePickerDialog));
      expect([day(picker.firstDate), day(picker.lastDate)],
          [day(firstDay), day(yearAhead)],
          reason: 'the last day is on or after the first');
      final lastDay = firstDay.add(const Duration(days: 20));
      await typeInPicker(tester, lastDay);

      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      final sent = postsTo(server, '/v1/posted-loads').single;
      expect([sent['earliestPickupDate'], sent['latestPickupDate']],
          [calendarDayText(firstDay), calendarDayText(lastDay)]);
    });

    testWidgets('the server refusing an eleventh open load is said in words',
        (tester) async {
      final server = await searchWithNothingFound(tester);
      await tapButton(tester, 'Post a load');
      server.answer('/v1/posted-loads',
          {'error': 'too_many_open_loads', 'limit': 10}, 409);
      await tapButton(tester, 'Total volume');
      await tester.enterText(field('Total volume'), '120');
      await tapButton(tester, 'Cubic feet');
      await tester.tap(find.text('Post load'));
      await tester.pumpAndSettle();
      final message = find.text(
          'Your company already has 10 open loads. Withdraw one under My loads to post another.');
      expect(message, findsOneWidget);
      expect(
          tester.getTopLeft(message).dy >
              tester.getTopLeft(find.text('Last pickup day')).dy,
          isTrue,
          reason: 'a refusal of the whole form shows by Post load, not at the top');
      expect(find.textContaining('HTTP'), findsNothing);
    });

    testWidgets('a login that cannot book is not offered Post a load',
        (tester) async {
      final server = await showShipperApp(tester, '/customer/trips?tab=match');
      AuthorizationSession.principal!['permissions'] = [
        for (final permission
            in AuthorizationSession.principal!['permissions'] as List)
          if (permission != 'load.create') permission
      ];
      server.answer('/v1/customer/eligible-anchor-trips', {'trips': []});
      await tester.pumpAndSettle();
      await searchPlace(tester, 'Pickup', 'Bommasandra, Bengaluru');
      await searchPlace(tester, 'Drop', 'Guindy, Chennai');
      await tester.enterText(field('Weight'), '500');
      await tester.tap(find.text('Find trips'));
      await tester.pumpAndSettle();
      expect(find.text('No trips pass near this route with capacity for 500 kg.'),
          findsOneWidget);
      expect(find.text('Post a load'), findsNothing);
    });
  });

  group('My loads', () {
    testWidgets(
        'each load shows its state, size, days and the trips added, with no amount and no note',
        (tester) async {
      final server = await showShipperApp(tester, '/customer/loads');
      server.answer('/v1/posted-loads', {
        'loads': [
          {
            ...myLoad(routes: [
              routeFor('trip-a'),
              routeFor('trip-b',
                  canBook: false, whyNotBookable: 'NOT_ENOUGH_ROOM')
            ]),
            // As an older server might still send it.
            'note': 'Fragile cartons',
          },
          myLoad(id: 'load-2', state: 'EXPIRED'),
        ]
      });
      await tester.pumpAndSettle();

      expect(find.text('Bengaluru to Chennai'), findsNWidgets(2));
      expect(find.text('Open'), findsOneWidget);
      expect(find.text('Pickup days passed'), findsOneWidget);
      final words = wordsOnScreen(tester);
      expect(words, contains('12 packages, each 40 by 30 by 20 inches'));
      expect(words, isNot(contains('Fragile cartons')),
          reason: 'a posted load has no note');
      expect(words, isNot(contains('Your note')));
      expect(find.text('Trips for this load (2)'), findsOneWidget);
      expect(find.text('Deccan Movers'), findsNWidgets(2));
      expect(words, contains('Medium truck'),
          reason: 'the truck as the route search shows it');
      expect(find.widgetWithText(FilledButton, 'Book'), findsOneWidget,
          reason: 'only a trip the server says can be booked has Book');
      expect(find.text('Not enough room left on this trip for this load.'),
          findsOneWidget,
          reason: 'a trip without Book says why');
      expect(words, isNot(contains('₹')), reason: 'no amount on My loads');
      expect(find.text('Withdraw'), findsOneWidget,
          reason: 'only an open load can be withdrawn');
    });

    testWidgets("Book opens today's booking for that trip with the load's weight and points",
        (tester) async {
      final server = await showShipperApp(tester, '/customer/loads');
      server.answer('/v1/posted-loads', {
        'loads': [
          myLoad(routes: [routeFor('lane-1')])
        ]
      });
      server.answer('/anchor-trips/lane-1', {'trip': lane()});
      await tester.pumpAndSettle();
      await tapButton(tester, 'Book');

      expect(find.text('Book this trip'), findsOneWidget);
      expect(tester.widget<TextField>(field('Weight')).controller!.text, '500');
      expect(tester.widget<TextField>(placeField('Pickup')).controller!.text,
          'Bengaluru');
      expect(pinOnMap(tester, 'Pickup').position, const LatLng(12.8, 77.7));
      expect(pinOnMap(tester, 'Drop').position, const LatLng(13.0, 80.2));
    });

    testWidgets('Withdraw is one tap, and the list shows the load withdrawn',
        (tester) async {
      final server = await showShipperApp(tester, '/customer/loads');
      var withdrawn = false;
      server.answers['/v1/posted-loads'] = (_) => jsonResponse({
            'loads': [myLoad(state: withdrawn ? 'WITHDRAWN' : 'OPEN')]
          });
      server.answers['/v1/posted-loads/load-1/withdraw'] = (_) {
        withdrawn = true;
        return jsonResponse({'load': myLoad(state: 'WITHDRAWN')});
      };
      await tester.pumpAndSettle();
      expect(find.text('No carrier has added a trip yet. We tell you when one does.'),
          findsOneWidget);
      await tapButton(tester, 'Withdraw');

      expect(server.countOf('/v1/posted-loads/load-1/withdraw'), 1,
          reason: 'one action, no extra step');
      expect(find.text('Withdrawn'), findsOneWidget);
      expect(find.text('Withdraw'), findsNothing);
    });

    testWidgets('a booked load opens its shipment', (tester) async {
      final server = await showShipperApp(tester, '/customer/loads');
      server.answer('/v1/posted-loads', {
        'loads': [
          myLoad(
              state: 'BOOKED',
              routes: [
                routeFor('trip-a',
                    canBook: false, whyNotBookable: 'YOU_BOOKED_IT'),
                routeFor('trip-b',
                    canBook: false, whyNotBookable: 'LOAD_CLOSED'),
                routeFor('trip-c',
                    canBook: false, whyNotBookable: 'TRIP_CLOSED'),
              ],
              booking: {'shipmentId': 'ship-7', 'bookedAtUtcMs': 1793000200000})
        ]
      });
      await tester.pumpAndSettle();
      expect(find.text('Booked'), findsOneWidget);
      expect(find.text('You booked this trip.'), findsOneWidget);
      expect(
          find.text(
              'This load is closed. You can still book this trip from Book a trip.'),
          findsOneWidget,
          reason: 'a trip with room is still an ordinary trip');
      expect(find.text('This trip is no longer taking bookings.'),
          findsOneWidget);
      expect(find.text('Not open for booking.'), findsNothing);
      await tapButton(tester, 'Open shipment');
      expect(find.text('Shipment ship-7'), findsOneWidget);
    });

    testWidgets('a booked load not paid yet says so, and by when',
        (tester) async {
      final payBy = DateTime.utc(2026, 11, 28, 10, 40);
      final local = payBy.toLocal();
      final clock =
          '${local.hour.toString().padLeft(2, '0')}:${local.minute.toString().padLeft(2, '0')}';
      final server = await showShipperApp(tester, '/customer/loads');
      server.answer('/v1/posted-loads', {
        'loads': [
          myLoad(state: 'BOOKED', booking: {
            'shipmentId': 'ship-7',
            'bookedAtUtcMs': 1793000200000,
            'notPaid': true,
            'payByUtcMs': payBy.millisecondsSinceEpoch,
          })
        ]
      });
      await tester.pumpAndSettle();
      expect(find.text('Not paid'), findsOneWidget);
      expect(find.text('Booked'), findsNothing,
          reason: 'it is not booked for good until it is paid');
      expect(find.text('Not paid. Pay by $clock or this booking closes.'),
          findsOneWidget);
      expect(find.textContaining('board'), findsNothing);
      await tapButton(tester, 'Open shipment');
      expect(find.text('Shipment ship-7'), findsOneWidget,
          reason: 'the shipment screen is where it is paid for');
    });

    testWidgets('a paid booked load says Booked, with no time to pay by',
        (tester) async {
      final server = await showShipperApp(tester, '/customer/loads');
      server.answer('/v1/posted-loads', {
        'loads': [
          myLoad(state: 'BOOKED', booking: {
            'shipmentId': 'ship-7',
            'bookedAtUtcMs': 1793000200000,
            'notPaid': false,
          })
        ]
      });
      await tester.pumpAndSettle();
      expect(find.text('Booked'), findsOneWidget);
      expect(find.text('Not paid'), findsNothing);
      expect(find.textContaining('Pay by'), findsNothing);
    });

    testWidgets('a load posted without a size shows no size line',
        (tester) async {
      final server = await showShipperApp(tester, '/customer/loads');
      server.answer('/v1/posted-loads', {
        'loads': [myLoad()..remove('packages')]
      });
      await tester.pumpAndSettle();
      final words = wordsOnScreen(tester);
      expect(words, contains('Bengaluru to Chennai'));
      expect(words, isNot(contains('Size')));
    });

    testWidgets('no loads yet says where posting starts', (tester) async {
      final server = await showShipperApp(tester, '/customer/loads');
      server.answer('/v1/posted-loads', {'loads': <Object>[]});
      await tester.pumpAndSettle();
      expect(find.text('No loads posted yet.'), findsOneWidget);
    });
  });

  group('Reaching My loads', () {
    void withoutPosting() => AuthorizationSession.principal!['permissions'] = [
          for (final permission
              in AuthorizationSession.principal!['permissions'] as List)
            if (permission != 'load.create') permission
        ];

    testWidgets(
        'Home has a My loads row of its own, beside Book a trip, not among the shipment counts',
        (tester) async {
      final server = await showShipperApp(tester, '/customer');
      server.answer('/shipments', {'shipments': []});
      server.answer('/v1/posted-loads', {'loads': <Object>[]});
      await tester.pumpAndSettle();
      final row = find.text('My loads');
      expect(row, findsOneWidget);
      expect(find.text('Loads you posted for carriers'), findsOneWidget);
      expect(
          tester.getTopLeft(row).dy >
              tester.getTopLeft(find.text('Book a trip for new goods')).dy,
          isTrue,
          reason: 'the row sits under Book a trip for new goods');
      await tester.tap(row);
      await tester.pumpAndSettle();
      expect(find.text('No loads posted yet.'), findsOneWidget,
          reason: 'the row opens My loads');
    });

    testWidgets('Book a trip has a My loads row at the top that opens My loads',
        (tester) async {
      final server = await showShipperApp(tester, '/customer/trips');
      server.answer('/v1/posted-loads', {'loads': <Object>[]});
      await tester.pumpAndSettle();
      final row = find.text('My loads');
      expect(row, findsOneWidget);
      double topOf(Finder finder) => tester.getTopLeft(finder).dy;
      expect(
          topOf(row) <
              topOf(find.textContaining('All trips, soonest to leave first')),
          isTrue,
          reason: 'first in All trips');
      await tester.tap(find.text('Search by route'));
      await tester.pumpAndSettle();
      expect(row, findsOneWidget);
      expect(topOf(row) < topOf(placeBox('Pickup')), isTrue,
          reason: 'first in Search by route, above the place boxes');
      await tester.tap(row);
      await tester.pumpAndSettle();
      expect(find.text('No loads posted yet.'), findsOneWidget);
    });

    testWidgets('a login that may not post loads sees no My loads row on Home or Book a trip',
        (tester) async {
      final server = await showShipperApp(tester, '/customer');
      withoutPosting();
      server.answer('/shipments', {'shipments': []});
      await tester.pumpAndSettle();
      expect(find.text('My loads'), findsNothing, reason: 'Home');
      await tester.tap(find.text('Book a trip for new goods'));
      await tester.pumpAndSettle();
      expect(find.text('All trips'), findsOneWidget);
      expect(find.text('My loads'), findsNothing, reason: 'Book a trip');
    });
  });

  test('the town box is filled from the pin, never from a one-part typed address', () {
    const point = LatLng(18.63, 73.85);
    expect(
        townToPost((
          words: 'Plot 22 MIDC Bhosari Pune',
          point: point,
          pinAddress: (
            address: 'Plot 22, MIDC, Bhosari, Pune, Maharashtra 411026, India',
            lookupFailed: false
          )
        )),
        'Pune');
    expect(
        townToPost((
          words: 'Bommasandra, Bengaluru',
          point: point,
          pinAddress: (address: null, lookupFailed: true)
        )),
        'Bengaluru',
        reason: 'no pin address: the town of typed words with more than one part');
    expect(
        townToPost((words: 'Plot 22 MIDC Bhosari Pune', point: point, pinAddress: null)),
        '',
        reason: 'one part could be a whole street address, so the shipper types the town');
  });

  test('a posted load is worded without amounts', () {
    expect(packagesWords({'kind': 'TOTAL_VOLUME', 'volume': 120, 'unit': 'CUBIC_FEET'}),
        '120 cubic feet');
    expect(
        packagesWords({
          'kind': 'SIZES',
          'count': 1,
          'length': 40.5,
          'width': 30,
          'height': 20,
          'unit': 'CENTIMETRES'
        }),
        '1 package 40.5 by 30 by 20 cm');
    expect(postedLoadRoute({'fromCity': 'Pune', 'toCity': 'Mumbai'}), 'Pune to Mumbai');
    expect(calendarDayText(DateTime.utc(2026, 11, 5)), '2026-11-05');
    expect(calendarDay('5 Nov'), isNull);
  });
}
