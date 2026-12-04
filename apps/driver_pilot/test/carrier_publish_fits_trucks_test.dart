// Add a trip offers only the truck sizes the company has, and names its biggest truck for the chosen size (hand
// test, Dec 2026: an owner with two Medium 1,000 kg trucks added a Large 10,000 kg trip). The server is the real
// check; these are hints.
import 'package:driver_pilot/authorization_session.dart';
import 'package:driver_pilot/driver_flow.dart';
import 'package:driver_pilot/driver_session.dart';
import 'package:driver_pilot/load_board/trip_for_load.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';

import 'support/carrier_office_screens.dart';

Map<String, dynamic> truck(String size, Object? capacityKg) => {
      'id': 'vehicle-$size-$capacityKg',
      'registrationNumber': 'KA01AB$capacityKg',
      'vehicleClass': size,
      if (capacityKg != null) 'capacityKg': capacityKg,
    };

Map<String, dynamic> fleetOf(List<Map<String, dynamic>> trucks) =>
    {'vehicles': trucks, 'drivers': const <Object>[]};

List<String> sizeButtons(WidgetTester tester) => tester
    .widgetList<ChoiceChip>(find.byType(ChoiceChip))
    .map((chip) => (chip.label as Text).data!)
    .toList();

String hintFor(String kilograms) =>
    'Your biggest truck for this size carries $kilograms.';

const onlySomeSizes = 'Only sizes your trucks can carry are shown.';

Future<void> chooseSize(WidgetTester tester, String size) async {
  await tester.tap(find.widgetWithText(ChoiceChip, size));
  await tester.pumpAndSettle();
}

void main() {
  setUp(() => GeolocatorPlatform.instance = NoLocation());
  tearDown(DriverSession.clearCarrierCache);

  testWidgets(
      'two Medium trucks: Small and Medium only, and the biggest truck for the size under Capacity',
      (tester) async {
    final server = signInWith(Server(
        allowed: ownerAllowed,
        fleetAnswer: fleetOf([truck('MEDIUM', 1000), truck('MEDIUM', 800)])));
    await mount(tester, const DriverPublishTripScreen(),
        size: const Size(800, 3000));
    expect(sizeButtons(tester), ['Small', 'Medium'],
        reason: 'hand test: no Large button for a company with no Large truck');
    expect(find.text(onlySomeSizes), findsOneWidget,
        reason: 'the office is told why Large is missing');
    expect(find.textContaining('Your biggest truck'), findsNothing,
        reason: 'no hint until a size is chosen');
    await chooseSize(tester, 'Medium');
    expect(find.text(hintFor('1,000 kg')), findsOneWidget);
    expect(server.fleetLoads, 1, reason: 'the fleet loads once');
  });

  testWidgets(
      'the hint counts trucks of the chosen size or bigger, in Indian grouping',
      (tester) async {
    signInWith(Server(
        allowed: ownerAllowed,
        fleetAnswer: fleetOf([
          truck('SMALL', 750),
          truck('MEDIUM', 4000),
          truck('LARGE', 100000),
        ])));
    await mount(tester, const DriverPublishTripScreen(),
        size: const Size(800, 3000));
    expect(sizeButtons(tester), ['Small', 'Medium', 'Large']);
    expect(find.text(onlySomeSizes), findsNothing,
        reason: 'every size shows, so nothing is hidden');
    await chooseSize(tester, 'Small');
    expect(find.text(hintFor('1,00,000 kg')), findsOneWidget,
        reason: 'a Large truck can carry a Small trip');
    await chooseSize(tester, 'Large');
    expect(find.text(hintFor('1,00,000 kg')), findsOneWidget);
  });

  testWidgets(
      'a fleet from an older server, with no capacity, keeps all three sizes and shows no hint',
      (tester) async {
    signInWith(Server(
        allowed: ownerAllowed,
        fleetAnswer: fleetOf([truck('SMALL', null), truck('MEDIUM', 0)])));
    await mount(tester, const DriverPublishTripScreen(),
        size: const Size(800, 3000));
    expect(sizeButtons(tester), ['Small', 'Medium', 'Large'],
        reason: 'a truck with no kg is left out, not read as 0 kg');
    expect(find.text(onlySomeSizes), findsNothing);
    await chooseSize(tester, 'Small');
    expect(find.textContaining('Your biggest truck'), findsNothing);
  });

  testWidgets(
      'opened before the permissions have loaded, the form waits for them and still reads the fleet',
      (tester) async {
    final server = signInWith(Server(
        allowed: ownerAllowed,
        fleetAnswer: fleetOf([truck('MEDIUM', 1000)])));
    // As straight after sign-in: the server knows the login may assign trips, the app does not yet.
    AuthorizationSession.principal = null;
    expect(AuthorizationSession.can('trip.assign'), isFalse,
        reason: 'precondition: no permissions in the app yet');
    await mount(tester, const DriverPublishTripScreen(),
        size: const Size(800, 3000));
    expect(server.fleetLoads, 1);
    expect(sizeButtons(tester), ['Small', 'Medium']);
    expect(find.text(onlySomeSizes), findsOneWidget);
  });

  testWidgets(
      'when the fleet cannot load, all three sizes and no hint; typing is never blocked',
      (tester) async {
    signInWith(Server(allowed: ownerAllowed, fleetFails: true));
    await mount(tester, const DriverPublishTripScreen(),
        size: const Size(800, 3000));
    expect(sizeButtons(tester), ['Small', 'Medium', 'Large']);
    await chooseSize(tester, 'Large');
    expect(find.textContaining('Your biggest truck'), findsNothing);
    final capacity = find.descendant(
        of: find.widgetWithText(Column, 'Capacity'),
        matching: find.byType(TextField));
    await tester.enterText(capacity.first, '20000');
    expect(tester.widget<TextField>(capacity.first).controller!.text, '20,000');
  });

  testWidgets(
      'a login that cannot read the fleet does not ask for it, and keeps all three sizes',
      (tester) async {
    final server = signInWith(
        Server(allowed: const ['trip.publish'], office: false));
    await mount(tester, const DriverPublishTripScreen(),
        size: const Size(800, 3000));
    expect(server.fleetLoads, 0);
    expect(sizeButtons(tester), ['Small', 'Medium', 'Large']);
    await chooseSize(tester, 'Medium');
    expect(find.textContaining('Your biggest truck'), findsNothing);
  });

  testWidgets(
      'a size kept from a draft that the company has no truck for is no longer chosen',
      (tester) async {
    signInWith(Server(allowed: ownerAllowed, fleetFails: true));
    await mount(tester, const DriverPublishTripScreen(key: ValueKey('first')),
        size: const Size(800, 3000));
    await chooseSize(tester, 'Large');
    await mount(tester, const SizedBox());
    Server(allowed: ownerAllowed, fleetAnswer: fleetOf([truck('MEDIUM', 1000)]))
        .answer();
    await mount(tester, const DriverPublishTripScreen(key: ValueKey('second')),
        size: const Size(800, 3000));
    expect(sizeButtons(tester), ['Small', 'Medium']);
    // Back with every size showing, the draft shows whether Large was still held.
    await mount(tester, const SizedBox());
    Server(allowed: ownerAllowed, fleetFails: true).answer();
    await mount(tester, const DriverPublishTripScreen(key: ValueKey('third')),
        size: const Size(800, 3000));
    expect(
        tester
            .widgetList<ChoiceChip>(find.byType(ChoiceChip))
            .where((chip) => chip.selected),
        isEmpty,
        reason: 'a hidden Large would be sent without the office seeing it');
  });

  testWidgets('with no trucks yet, all three sizes stay; the server says to add one',
      (tester) async {
    signInWith(Server(allowed: ownerAllowed, emptyFleet: true));
    await mount(tester, const DriverPublishTripScreen(),
        size: const Size(800, 3000));
    expect(sizeButtons(tester), ['Small', 'Medium', 'Large']);
    await chooseSize(tester, 'Small');
    expect(find.textContaining('Your biggest truck'), findsNothing);
  });

  testWidgets(
      'a trip for a load starts at the load weight and gets the same sizes and hint',
      (tester) async {
    signInWith(Server(
        allowed: ownerAllowed,
        fleetAnswer: fleetOf([truck('MEDIUM', 1000)])));
    await mount(
        tester,
        DriverPublishTripScreen(
            forLoad: LoadForTrip(
                id: 'load-1',
                fromCity: 'Bengaluru',
                toCity: 'Chennai',
                weightKg: 800,
                firstPickupDay: DateTime.utc(2099, 1, 1),
                lastPickupDay: DateTime.utc(2099, 1, 2))),
        size: const Size(800, 3000));
    final capacity = find.descendant(
        of: find.widgetWithText(Column, 'Capacity'),
        matching: find.byType(TextField));
    expect(tester.widget<TextField>(capacity.first).controller!.text, '800');
    expect(sizeButtons(tester), ['Small', 'Medium']);
    await chooseSize(tester, 'Medium');
    expect(find.text(hintFor('1,000 kg')), findsOneWidget);
  });
}
