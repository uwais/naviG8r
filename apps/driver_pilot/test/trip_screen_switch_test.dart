// A notice's View uses router.go to the trip. go_router keeps one page per path pattern, so the
// trip screen must be keyed by id or the first trip stays on screen while Start acts on the second.
import 'package:flutter_test/flutter_test.dart';

import 'support/carrier_app.dart';

void main() {
  testWidgets(
      'opening a second trip through go, as a notice View does, shows that trip not the first',
      (tester) async {
    signInToCarrierApp(CarrierServer(
      allowed: driverAllowed,
      subrole: 'DRIVER',
      trips: [
        carrierTrip('trip-done', from: 'Mysuru', status: 'COMPLETED'),
        carrierTrip('trip-open', from: 'Hosur', to: 'Coimbatore'),
      ],
      bookings: [
        carrierBooking('trip-done', 'delivered',
            shipper: 'Done Shipper', drop: 'Salem', status: 'DELIVERED'),
        carrierBooking('trip-open', 'accepted',
            shipper: 'Open Shipper', drop: 'Coimbatore'),
      ],
    ));
    final router =
        await mountCarrierApp(tester, '/driver/trip/trip-done/active');
    expect(find.text('Mysuru to Chennai'), findsOneWidget);
    expect(find.text('All stops'), findsOneWidget,
        reason: 'the first trip has finished');

    await openPath(tester, router, '/driver/trip/trip-open/active');
    expect(find.text('Hosur to Coimbatore'), findsOneWidget,
        reason:
            'go_router keeps one page per path; the trip id must key the screen');
    expect(find.text('Start trip'), findsOneWidget);
    expect(find.text('Mysuru to Chennai'), findsNothing);
  });
}
