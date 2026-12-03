// Owner, 28 Nov 2026: a booking the shipper has not paid for yet (readyToAccept false) reads the same on every
// carrier screen. The office sees "Waiting for the shipper's payment", never an amount; a driver sees only
// "Waiting for the shipper", with Accept off and that reason, and no payment words anywhere.
import 'package:driver_pilot/pilot_api.dart';
import 'package:driver_pilot/plain_error_sentence.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/carrier_app.dart';
import 'support/carrier_office_bookings.dart' show screenWords;

final _paymentWords = RegExp(r'pay|paid|₹|amount|earn', caseSensitive: false);
const _officeWords = "Waiting for the shipper's payment";

/// Office logins that are not the owner: no payments, no bank details.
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

Map<String, dynamic> _unpaid() => {
      ...carrierBooking('trip-a', 'unpaid',
          shipper: 'Lakshmi Foods',
          drop: 'Guindy, Chennai',
          status: 'PENDING_CARRIER_ACCEPT'),
      'readyToAccept': false,
    };

Map<String, dynamic> _ready() => {
      ...carrierBooking('trip-a', 'ready',
          shipper: 'Sharma Textiles',
          drop: 'Ambattur, Chennai',
          status: 'PENDING_CARRIER_ACCEPT'),
      'readyToAccept': true,
    };

CarrierServer _signIn(String subrole, List<String> allowed) =>
    signInToCarrierApp(CarrierServer(
      allowed: allowed,
      subrole: subrole,
      trips: [carrierTrip('trip-a')],
      bookings: [_unpaid(), _ready()],
    ));

void main() {
  group('a driver on the trip', () {
    testWidgets('the booking reads Waiting for the shipper and Accept is off',
        (tester) async {
      final server = _signIn('DRIVER', driverAllowed);
      await mountCarrierApp(tester, '/driver/shipment/unpaid',
          size: const Size(800, 3000));
      expect(find.text('Waiting for the shipper'), findsOneWidget);
      expect(find.text('Waiting for the shipper.'), findsOneWidget,
          reason: 'a disabled button always says why');
      expect(find.textContaining('Waiting for you'), findsNothing);
      final accept = find.widgetWithText(FilledButton, 'Accept booking');
      expect(tester.widget<FilledButton>(accept).onPressed, isNull);
      expect(screenWords(tester), isNot(contains(_paymentWords)));
      await tester.tap(accept);
      await tester.pumpAndSettle();
      expect(server.sent, isEmpty, reason: 'nothing is sent');
    });

    testWidgets('a booking the shipper has finished can still be accepted',
        (tester) async {
      _signIn('DRIVER', driverAllowed);
      await mountCarrierApp(tester, '/driver/shipment/ready',
          size: const Size(800, 3000));
      expect(
          tester
              .widget<FilledButton>(
                  find.widgetWithText(FilledButton, 'Accept booking'))
              .onPressed,
          isNotNull);
      expect(find.text('Waiting for the shipper.'), findsNothing);
    });

    testWidgets('the trip screen lists it as Waiting for the shipper',
        (tester) async {
      _signIn('DRIVER', driverAllowed);
      await mountCarrierApp(tester, '/driver/trip/trip-a/active',
          size: const Size(800, 3000));
      expect(find.text('Waiting for the shipper'), findsOneWidget);
      expect(find.text('Waiting for you'), findsOneWidget,
          reason: 'only the booking the shipper finished waits for the driver');
      expect(screenWords(tester), isNot(contains(_paymentWords)));
    });
  });

  for (final (who, subrole, allowed) in [
    ('the owner', 'OWNER', ownerAllowed),
    ('a dispatcher', 'DISPATCHER', _dispatcherAllowed),
  ]) {
    group('$who in the office', () {
      testWidgets('the Bookings list says it waits for the payment',
          (tester) async {
        _signIn(subrole, allowed);
        await mountCarrierApp(tester, '/driver/shipments',
            size: const Size(800, 3000));
        expect(find.text('Waiting for you'), findsOneWidget,
            reason: 'the finished booking still waits for the office');
        expect(find.text('Needs you (1)'), findsOneWidget,
            reason: 'only the finished booking needs the office');
        expect(find.text(_officeWords), findsNothing);
        await tester.tap(find.text('Active'));
        await tester.pumpAndSettle();
        expect(find.text(_officeWords), findsOneWidget,
            reason: 'the unpaid booking is listed with the active ones');
        expect(find.textContaining('accept'), findsNothing,
            reason: 'its card never says to accept while Accept is off');
        expect(screenWords(tester), isNot(contains('₹')));
      });

      testWidgets(
          'the booking screen: status, a step that waits on the shipper, and Accept off with the reason',
          (tester) async {
        final server = _signIn(subrole, allowed);
        await mountCarrierApp(tester, '/driver/shipment/unpaid',
            size: const Size(800, 3000));
        expect(find.text(_officeWords), findsOneWidget);
        expect(find.text('$_officeWords.'), findsOneWidget,
            reason: 'a disabled button always says why');
        expect(find.textContaining('Waiting for you'), findsNothing);
        expect(find.text('Accept and choose the truck'), findsNothing,
            reason: 'the step is not the office\'s turn yet');
        expect(screenWords(tester), isNot(contains('₹')));
        final accept = find.widgetWithText(FilledButton, 'Accept');
        expect(tester.widget<FilledButton>(accept).onPressed, isNull);
        await tester.tap(accept);
        await tester.pumpAndSettle();
        expect(server.sent, isEmpty, reason: 'nothing is sent');
      });

      testWidgets('the trip screen lists it as waiting for the payment',
          (tester) async {
        _signIn(subrole, allowed);
        await mountCarrierApp(tester, '/driver/trip/trip-a/active',
            size: const Size(800, 3000));
        expect(find.text(_officeWords), findsOneWidget);
        expect(screenWords(tester), isNot(contains('₹')));
      });
    });
  }

  test('a refused Accept on an unfinished booking says nothing of payment', () {
    api = Api('http://test');
    final refusal = DioException(
        requestOptions: RequestOptions(path: '/accept'),
        response: Response(
            requestOptions: RequestOptions(path: '/accept'),
            statusCode: 400,
            data: {'error': 'checkout_not_completed_for_accept'}));
    final sentence = plainErrorSentence(refusal);
    expect(sentence,
        'The shipper has not finished this booking yet. You can accept it once they do.');
    expect(sentence, isNot(contains(_paymentWords)));
  });
}
