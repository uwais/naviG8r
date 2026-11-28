// A booking the shipper has not paid for says "Not paid" on Home and on the Shipments cards, as its own screen
// does, instead of "Waiting for carrier": the carrier cannot accept it until the shipper pays (owner, 28 Nov 2026).
import 'package:flutter_test/flutter_test.dart';

import 'support/shipper_shipment_app.dart';

Map<String, dynamic> _unpaid({String id = 'shp_unpaid'}) => booking(
    id: id,
    status: 'PENDING_CARRIER_ACCEPT',
    carrier: 'Deccan Movers',
    extra: {'paymentStatus': 'CREATED'});

Map<String, dynamic> _paidWaiting() => booking(
    id: 'shp_paid',
    status: 'PENDING_CARRIER_ACCEPT',
    extra: {'paymentStatus': 'AUTHORIZED'});

void main() {
  testWidgets('a Shipments card for an unpaid booking says Not paid',
      (tester) async {
    final server = await showShipperApp(tester, '/customer/shipments');
    server.answers['/shipments'] = {
      'shipments': [_unpaid()]
    };
    server.answers['/anchor-trips'] = {
      'trips': [lane()]
    };
    await tester.pumpAndSettle();
    expect(find.text('Not paid'), findsOneWidget);
    expect(find.text('Waiting for carrier'), findsNothing);
    expect(find.text('Next: Deccan Movers can accept once you pay.'),
        findsOneWidget,
        reason: 'the Next: line agrees with the status');
  });

  testWidgets('a failed payment is Not paid too', (tester) async {
    final server = await showShipperApp(tester, '/customer/shipments');
    server.answers['/shipments'] = {
      'shipments': [
        booking(
            status: 'PENDING_CARRIER_ACCEPT',
            extra: {'paymentStatus': 'FAILED'})
      ]
    };
    server.answers['/anchor-trips'] = {
      'trips': [lane()]
    };
    await tester.pumpAndSettle();
    expect(find.text('Not paid'), findsOneWidget);
  });

  testWidgets('a paid booking still waits for the carrier', (tester) async {
    final server = await showShipperApp(tester, '/customer/shipments');
    server.answers['/shipments'] = {
      'shipments': [_paidWaiting()]
    };
    server.answers['/anchor-trips'] = {
      'trips': [lane()]
    };
    await tester.pumpAndSettle();
    expect(find.text('Waiting for carrier'), findsOneWidget);
    expect(find.text('Not paid'), findsNothing);
    expect(find.text('Next: Ravi Roadways accepts and names the truck.'),
        findsOneWidget);
  });

  testWidgets(
      'Home counts unpaid bookings apart from those waiting for the carrier',
      (tester) async {
    final server = await showShipperApp(tester, '/customer');
    server.answers['/shipments'] = {
      'shipments': [_unpaid(), _unpaid(id: 'shp_unpaid_2'), _paidWaiting()]
    };
    server.answers['/anchor-trips'] = {
      'trips': [lane()]
    };
    await tester.pumpAndSettle();
    expect(find.text('Not paid'), findsOneWidget);
    expect(find.text('2 shipments'), findsOneWidget);
    expect(find.text('Waiting for carrier'), findsOneWidget);
    expect(find.text('1 shipment'), findsOneWidget);
  });

  testWidgets('Home with only unpaid bookings has no Waiting for carrier row',
      (tester) async {
    final server = await showShipperApp(tester, '/customer');
    server.answers['/shipments'] = {
      'shipments': [_unpaid()]
    };
    server.answers['/anchor-trips'] = {
      'trips': [lane()]
    };
    await tester.pumpAndSettle();
    expect(find.text('Not paid'), findsOneWidget);
    expect(find.text('Waiting for carrier'), findsNothing);
  });
}
