// Owner decision, 3 Dec 2026: only the carrier office accepts a booking. A driver on the trip reads that a paid
// booking waits for their office, with no Accept button and no accept task; the office still accepts.
import 'package:driver_pilot/ui/nv_status_label.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/carrier_app.dart';
import 'support/carrier_office_bookings.dart' show screenWords;

/// Paid for by the shipper, so the server marks it ready for the office to accept.
Map<String, dynamic> _paidWaiting() => {
      ...carrierBooking('trip-a', 'ready',
          shipper: 'Sharma Textiles',
          drop: 'Ambattur, Chennai',
          status: 'PENDING_CARRIER_ACCEPT'),
      'readyToAccept': true,
    };

/// A dispatcher: the office without payments or bank details.
const _dispatcherAllowed = [
  'organization.profile.read',
  'load.read',
  'trip.publish',
  'load.status_update',
  'carrier.offer_accept',
  'pod.upload',
  'conversation.read',
  'trip.assign',
];

CarrierServer _signIn(String subrole, List<String> allowed) =>
    signInToCarrierApp(CarrierServer(
      allowed: allowed,
      subrole: subrole,
      trips: [carrierTrip('trip-a')],
      bookings: [_paidWaiting()],
    ));

void main() {
  group('a driver on the trip', () {
    testWidgets(
        'a paid booking reads Waiting for your office to accept, with no Accept button',
        (tester) async {
      final server = _signIn('DRIVER', driverAllowed);
      await mountCarrierApp(tester, '/driver/shipment/ready',
          size: const Size(800, 3000));
      expect(find.text('Waiting for your office to accept'), findsOneWidget);
      expect(find.textContaining('Waiting for you to accept'), findsNothing);
      expect(find.byType(FilledButton), findsNothing,
          reason: 'no Accept, not even a greyed one');
      expect(find.textContaining('Accept'), findsNothing);
      expect(server.sent, isEmpty);
    });

    testWidgets(
        'a driver whose session still holds the old accept permission gets no button either',
        (tester) async {
      _signIn('DRIVER', [...driverAllowed, 'carrier.offer_accept']);
      await mountCarrierApp(tester, '/driver/shipment/ready',
          size: const Size(800, 3000));
      expect(find.text('Waiting for your office to accept'), findsOneWidget);
      expect(find.textContaining('Accept'), findsNothing);
    });

    testWidgets('the trip screen lists it as Waiting for your office',
        (tester) async {
      _signIn('DRIVER', driverAllowed);
      await mountCarrierApp(tester, '/driver/trip/trip-a/active',
          size: const Size(800, 3000));
      expect(find.text('Waiting for your office'), findsOneWidget);
      expect(find.text('Waiting for you'), findsNothing);
      expect(find.textContaining('Accept'), findsNothing);
    });

    // An accepted booking beside the paid one, so Home and the trip header show the trip's status.
    for (final (screen, path, labels) in [
      ('Home', '/driver', 1),
      ('the trip header', '/driver/trip/trip-a/active', 2),
    ]) {
      testWidgets(
          '$screen reads Waiting for your office, as information, not Booking waiting',
          (tester) async {
        signInToCarrierApp(CarrierServer(
          allowed: driverAllowed,
          subrole: 'DRIVER',
          trips: [carrierTrip('trip-a')],
          bookings: [
            carrierBooking('trip-a', 'booked',
                shipper: 'Lakshmi Foods', drop: 'Guindy, Chennai'),
            _paidWaiting(),
          ],
        ));
        await mountCarrierApp(tester, path, size: const Size(800, 3000));
        expect(find.text('Booking waiting'), findsNothing,
            reason: 'the driver cannot act on it');
        final waiting = tester.widgetList<NvStatusLabel>(find.byWidgetPredicate(
            (widget) =>
                widget is NvStatusLabel &&
                widget.word == 'Waiting for your office'));
        expect(waiting, hasLength(labels),
            reason: 'on the trip screen its stop says so too');
        expect(waiting.map((label) => label.tone),
            everyElement(NvStatusTone.info));
      });
    }

    testWidgets('Home has no accept task', (tester) async {
      _signIn('DRIVER', driverAllowed);
      await mountCarrierApp(tester, '/driver', size: const Size(800, 3000));
      expect(find.textContaining('Accept'), findsNothing);
      expect(find.text('NEEDS YOU'), findsNothing);
      expect(screenWords(tester), isNot(contains('Needs you')));
    });
  });

  for (final (who, subrole, allowed) in [
    ('the owner', 'OWNER', ownerAllowed),
    ('a dispatcher', 'DISPATCHER', _dispatcherAllowed),
  ]) {
    group('$who in the office', () {
      testWidgets(
          'the paid booking reads Waiting for you to accept, with Accept on',
          (tester) async {
        _signIn(subrole, allowed);
        await mountCarrierApp(tester, '/driver/shipment/ready',
            size: const Size(800, 3000));
        expect(find.text('Waiting for you to accept'), findsOneWidget);
        final accept = find.widgetWithText(FilledButton, 'Accept');
        expect(tester.widget<FilledButton>(accept).onPressed, isNotNull);
      });

      testWidgets('Home asks the office to accept it', (tester) async {
        _signIn(subrole, allowed);
        await mountCarrierApp(tester, '/driver', size: const Size(800, 3000));
        expect(find.text('Accept a booking'), findsOneWidget);
      });
    });
  }
}
