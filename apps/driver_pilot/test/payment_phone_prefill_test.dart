// Hand test PAY-2: the payment screen asked the shipper for a phone number the app already has.
// Owner's call: fill it in from the signed-in number, and leave it editable. Numbers are synthetic.
import 'package:driver_pilot/authorization_session.dart';
import 'package:driver_pilot/customer_session.dart';
import 'package:driver_pilot/pilot_api.dart';
import 'package:driver_pilot/razorpay_checkout_options.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/shipper_lanes_app.dart';

void main() {
  group('the signed-in phone with its country code', () {
    void signInWith({String? phone, String? countryCode}) {
      CustomerSession.applyForTest(
          userPhone: phone,
          customerOrgId: 'org-sharma',
          customerOrgName: 'Sharma Textiles',
          customerRole: 'CUSTOMER_MEMBER');
      if (countryCode != null) {
        AuthorizationSession.user!['countryCode'] = countryCode;
      }
    }

    tearDown(AuthorizationSession.clear);

    test('a number with no country code saved is an India number', () {
      signInWith(phone: '8000000001');
      expect(CustomerSession.userPhoneWithCountryCode, '+918000000001',
          reason: 'the server treats a user with no country code as +91');
    });

    test('a US number keeps its +1', () {
      signInWith(phone: '2025550143', countryCode: '+1');
      expect(CustomerSession.userPhoneWithCountryCode, '+12025550143');
    });

    test('a country code saved without the plus still gets one', () {
      signInWith(phone: '2025550143', countryCode: '1');
      expect(CustomerSession.userPhoneWithCountryCode, '+12025550143');
    });

    test('a number already written with its plus is not given a second code', () {
      signInWith(phone: '+91 98450 12345');
      expect(CustomerSession.userPhoneWithCountryCode, '+919845012345');
    });

    test('spaces and dashes in the saved number are dropped', () {
      signInWith(phone: '98450-12345 ');
      expect(CustomerSession.userPhoneWithCountryCode, '+919845012345');
    });

    test('no phone, or an empty one, gives nothing to fill in', () {
      signInWith(phone: null);
      expect(CustomerSession.userPhoneWithCountryCode, isNull);
      signInWith(phone: '  ');
      expect(CustomerSession.userPhoneWithCountryCode, isNull);
    });

    test('signed out gives nothing to fill in', () {
      AuthorizationSession.clear();
      expect(CustomerSession.userPhoneWithCountryCode, isNull);
    });
  });

  // Both the phone app and the website open checkout with these options.
  group('checkout options', () {
    const unchanged = {
      'key': 'rzp_test_synthetic',
      'amount': 264000,
      'currency': 'INR',
      'name': 'NaviG8r',
      'description': 'Authorize shipment payment',
      'order_id': 'order_synthetic',
      'timeout': razorpayCheckoutTimeoutSeconds,
    };

    test('the phone is filled in as the contact, and nothing locks it', () {
      final options = razorpayCheckoutOptions(
          keyId: 'rzp_test_synthetic',
          orderId: 'order_synthetic',
          amountPaise: 264000,
          contact: '+918000000001');
      expect(options['prefill'], {'contact': '+918000000001'});
      expect(options.containsKey('readonly'), isFalse,
          reason: 'owner: filled in, and the shipper can still change it');
      expect(Map.of(options)..remove('prefill'), unchanged,
          reason: 'only the phone is added; every other option is as before');
    });

    test('with no phone, no prefill is sent and the rest is as before', () {
      final options = razorpayCheckoutOptions(
          keyId: 'rzp_test_synthetic',
          orderId: 'order_synthetic',
          amountPaise: 264000,
          contact: null);
      expect(options.containsKey('prefill'), isFalse,
          reason: 'an empty contact would show an empty box as if filled in');
      expect(options, unchanged);
    });
  });

  group('Book and pay on the phone app', () {
    Future<List<Map>> payAndCapture(WidgetTester tester,
        {String? countryCode, String? phone}) async {
      final opened = <Map>[];
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          const MethodChannel('razorpay_flutter'), (call) async {
        if (call.method == 'open') opened.add(call.arguments as Map);
        return call.method == 'open'
            ? {
                'type': 1,
                'data': {'code': 2, 'message': 'Payment cancelled'}
              }
            : null;
      });
      addTearDown(() => tester.binding.defaultBinaryMessenger
          .setMockMethodCallHandler(
              const MethodChannel('razorpay_flutter'), null));
      final server = await showPricedBook(tester);
      if (countryCode != null) {
        AuthorizationSession.user!['countryCode'] = countryCode;
      }
      if (phone != null) AuthorizationSession.user!['phone'] = phone;
      server.answer('/shipments/book', {
        'shipment': {'id': 'shipment-9'},
        'payment': {
          'status': 'CREATED',
          'amountPaise': 264000,
          'razorpayOrderId': 'order_synthetic'
        },
        'razorpayKeyId': 'rzp_test_synthetic',
      });
      await tester.tap(find.text('Book and pay ₹2,640'));
      await tester.pumpAndSettle();
      return opened;
    }

    testWidgets('opens checkout with the signed-in phone filled in, editable',
        (tester) async {
      final opened = await payAndCapture(tester);
      expect(opened, hasLength(1));
      expect(opened.single['prefill'], {'contact': '+919845012345'},
          reason: 'PAY-2: the shipper was asked for a number the app already had');
      expect(opened.single.containsKey('readonly'), isFalse,
          reason: 'owner: the shipper can still change the number');
      expect(
          opened.single.keys.toSet(),
          {
            'key', 'amount', 'currency', 'name', 'description', 'order_id',
            'timeout', 'prefill'
          },
          reason: 'only the phone is added to what checkout is sent');
      expect(opened.single['order_id'], 'order_synthetic');
      expect(opened.single['amount'], 264000);
    });

    testWidgets('a US shipper is filled in with +1', (tester) async {
      final opened = await payAndCapture(tester,
          countryCode: '+1', phone: '2025550143');
      expect(opened.single['prefill'], {'contact': '+12025550143'});
    });

    testWidgets('a shipper with no saved phone gets no prefill, and checkout still opens',
        (tester) async {
      final opened = await payAndCapture(tester, phone: '');
      expect(opened, hasLength(1), reason: 'paying does not need the phone');
      expect(opened.single.containsKey('prefill'), isFalse);
    });
  });
}
