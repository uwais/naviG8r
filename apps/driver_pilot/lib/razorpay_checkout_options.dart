import "pilot_api.dart";

/// What Razorpay Checkout is opened with, the same on the phone app and the website.
/// [contact] is filled into checkout's phone box (+ country code, then the number); it is not
/// locked, so the shipper can change it. Null leaves the box empty.
Map<String, dynamic> razorpayCheckoutOptions({
  required String keyId,
  required String orderId,
  required int amountPaise,
  required String? contact,
}) =>
    {
      "key": keyId,
      "amount": amountPaise,
      "currency": "INR",
      "name": "NaviG8r",
      "description": "Authorize shipment payment",
      "order_id": orderId,
      "timeout": razorpayCheckoutTimeoutSeconds,
      if (contact != null) "prefill": {"contact": contact},
    };
