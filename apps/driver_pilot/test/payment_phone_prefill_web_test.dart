// Hand test PAY-2 on the website: checkout.js gets the signed-in phone, editable. Runs only in a
// browser: flutter test --platform chrome test/payment_phone_prefill_web_test.dart
@TestOn('browser')
library;

import 'dart:js' as js;

import 'package:driver_pilot/customer_checkout_web.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  // Stands in for checkout.js: keeps what it was opened with.
  setUp(() {
    js.context.callMethod('eval', [
      'window.Razorpay = function (options) { window.openedWith = options;'
          ' this.open = function () { window.checkoutOpened = true; }; };'
          ' window.openedWith = null; window.checkoutOpened = false;'
    ]);
  });

  void openCheckout(String? contact) {
    CustomerCheckoutController(
            onSuccess: ({required orderId, required paymentId, required signature}) {},
            onError: (_) {})
        .open(
            keyId: 'rzp_test_synthetic',
            orderId: 'order_synthetic',
            amountPaise: 264000,
            shipmentId: 'shipment-9',
            contact: contact);
  }

  List<String> keysOf(js.JsObject object) =>
      (js.context['Object'].callMethod('keys', [object]) as js.JsArray)
          .cast<String>()
          .toList();

  test('the website opens checkout with the phone filled in, and nothing locks it', () {
    openCheckout('+918000000001');
    final options = js.context['openedWith'] as js.JsObject;
    expect(js.context['checkoutOpened'], isTrue);
    expect((options['prefill'] as js.JsObject)['contact'], '+918000000001');
    expect(keysOf(options).toSet(), {
      'key', 'amount', 'currency', 'name', 'description', 'order_id', 'timeout',
      'prefill', 'handler', 'modal'
    }, reason: 'only the phone is added; no readonly');
    expect(options['order_id'], 'order_synthetic');
    expect(options['amount'], 264000);
  });

  test('with no phone the website sends no prefill and still opens checkout', () {
    openCheckout(null);
    final options = js.context['openedWith'] as js.JsObject;
    expect(js.context['checkoutOpened'], isTrue);
    expect(keysOf(options).contains('prefill'), isFalse);
  });
}
