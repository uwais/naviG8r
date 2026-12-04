// The Truck capacity box at company sign-up and on Invite driver groups its digits as it is typed, like every
// weight box (Rishabh, 2 Dec 2026), and the number sent has no commas. Names and numbers are synthetic.
import 'package:driver_pilot/authorization_session.dart';
import 'package:driver_pilot/driver_flow.dart';
import 'package:driver_pilot/driver_theme.dart';
import 'package:driver_pilot/pilot_api.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'support/mock_api.dart';

final capacityBox = find.widgetWithText(TextField, 'Truck capacity (kg)');

String capacityText(WidgetTester tester) =>
    tester.widget<TextField>(capacityBox).controller!.text;

/// Types 90000, then 90,000 with a full stop after it, checking the box after each.
Future<void> typeGroupedCapacity(WidgetTester tester) async {
  await tester.enterText(capacityBox, '90000');
  await tester.pump();
  expect(capacityText(tester), '90,000');
  await tester.enterText(capacityBox, '90,000.');
  await tester.pump();
  expect(capacityText(tester), '90,000',
      reason: 'a full stop is refused, so 2.5 never becomes 25');
}

void main() {
  testWidgets(
      'sign-up groups Truck capacity as it is typed and sends it without commas',
      (tester) async {
    FlutterSecureStorage.setMockInitialValues({});
    api = Api('http://test');
    AuthorizationSession.clear();
    final sent = <Object?>[];
    api.dio.httpClientAdapter = MockApiAdapter((request) {
      sent.add(request.data);
      return jsonResponse({
        'org': {'id': 'carrier-c'}
      }, 201);
    });
    final router =
        GoRouter(initialLocation: '/driver/onboarding/register', routes: [
      GoRoute(
          path: '/driver/onboarding/register',
          builder: (_, __) => const DriverRegisterScreen()),
      GoRoute(
          path: '/customer/login',
          builder: (_, __) => const Scaffold(body: Text('Sign-in'))),
    ]);
    tester.view.physicalSize = const Size(800, 2000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
        MaterialApp.router(theme: DriverTheme.theme(), routerConfig: router));
    await tester.pumpAndSettle();
    for (final (label, value) in [
      ('Your name', 'Synthetic Carrier C'),
      ('Mobile number (10 digits)', '8000000017'),
      ('Company name', 'Synthetic Carrier C'),
      ('Truck registration number', 'KA05MN0001'),
    ]) {
      await tester.enterText(find.widgetWithText(TextField, label), value);
    }
    await typeGroupedCapacity(tester);
    await tester.tap(find.text('Medium'));
    await tester.tap(find.text('Create company and continue'));
    await tester.pumpAndSettle();
    expect((sent.single as Map)['vehicleCapacityKg'], 90000);
  });

  testWidgets(
      'Invite driver groups Truck capacity as it is typed and sends it without commas',
      (tester) async {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'test'});
    api = Api('http://test');
    AuthorizationSession.clear();
    api.selectOrganization('carrier-a');
    final invites = <Object?>[];
    api.dio.httpClientAdapter = MockApiAdapter((request) {
      if (request.path.endsWith('/v1/pilot/carrier/drivers/invite')) {
        invites.add(request.data);
        return jsonResponse({'ok': true}, 201);
      }
      return jsonResponse({
        'user': {'id': 'carrier-owner'},
        'organizations': [
          {
            'id': 'carrier-a',
            'kind': 'CARRIER_FLEET',
            'displayName': 'Synthetic Carrier A'
          }
        ],
        'principal': {
          'organizationId': 'carrier-a',
          'roles': ['CARRIER'],
          'subrole': 'OWNER',
          'permissions': ['organization.member.invite'],
        },
      });
    });
    tester.view.physicalSize = const Size(800, 2000);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(MaterialApp(
        theme: DriverTheme.theme(),
        home: const Scaffold(body: DriverFleetInviteScreen())));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(TextField, "Driver's mobile number (10 digits)"),
        '8000000021');
    await tester.tap(find.text('Driver'));
    await tester.pumpAndSettle();
    await tester.enterText(
        find.widgetWithText(TextField, 'Truck registration number'),
        'KA05MN0002');
    await tester.tap(find.text('Medium'));
    await typeGroupedCapacity(tester);
    await tester.tap(find.text('Invite driver'));
    await tester.pumpAndSettle();
    expect((invites.single as Map)['vehicleCapacityKg'], 90000);
  });
}
