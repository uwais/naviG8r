// Size note: this file stays whole on purpose (owner decision, 12 Oct 2026). Splitting the screens waits until after
// go-live and stability, and an unrelated change should not start it.
import "dart:async";

import "package:dio/dio.dart";
import "package:flutter/material.dart";
import "package:flutter/semantics.dart";
import "package:geolocator/geolocator.dart";
import "package:go_router/go_router.dart";
import "package:google_maps_flutter/google_maps_flutter.dart";

import "accept_booking.dart";
import "app_in_background.dart";
import "access_refresh.dart";
import "address_town.dart";
import "authorization_session.dart";
import "carrier_approval_banner.dart";
import "eway_bill_carrier_card.dart";
import "eway_bill_closed.dart";
import "eway_bill_start_gate.dart";
import "eway_bill_words.dart";
import "driver_session.dart";
import "driver_theme.dart";
import "google_geocoding.dart";
import "load_board/load_alerts_switch.dart";
import "load_board/load_board_screen.dart";
import "load_board/trip_for_load.dart";
import "location_editor.dart";
import "maps_config.dart";
import "pilot_api.dart";
import "shipment_conversation.dart";
import "shipper/weight_box.dart";
import "plain_error_sentence.dart";
import "pod_photo_capture.dart";
import "pod_photo_view.dart";
import "signed_in_header.dart";
import "sign_in_screen.dart";
import "transporter_id_section.dart";
import "trip_assignment_card.dart";
import "trip_cancel_card.dart";
import "two_place_map.dart";
import "ui/format.dart";
import "ui/nv_action_bar.dart";
import "ui/nv_button.dart";
import "ui/nv_choice.dart";
import "ui/nv_field.dart";
import "ui/nv_list_card.dart";
import "ui/nv_map.dart";
import "ui/nv_message.dart";
import "ui/nv_refresh_button.dart";
import "ui/nv_section_card.dart";
import "ui/nv_sheet.dart";
import "ui/nv_status_label.dart";
import "ui/nv_step_list.dart";
import "ui/pending_copy.dart";
import "ui/tokens.dart";
import "unassigned_driver_notice.dart";
import "phone_country.dart";

/// Nested navigator for the driver shell (tabs + pushed detail routes).
final GlobalKey<NavigatorState> driverShellNavigatorKey =
    GlobalKey<NavigatorState>();

/// Screen title from the current driver route. The home screen is "Home" for a driver and the office alike.
String driverShellTitle(String path, {bool forDriver = false}) {
  if (path == "/driver") return "Home";
  if (path.startsWith("/driver/shipments")) return "Bookings";
  if (path.startsWith("/driver/load-board/")) return "Add a trip";
  if (path.startsWith("/driver/load-board")) return "Load Board";
  if (path.startsWith("/driver/loads")) return "Trips";
  if (path.startsWith("/driver/publish")) return "Add a trip";
  if (path.startsWith("/driver/track")) return "Track";
  if (path.startsWith("/driver/profile")) return forDriver ? "Profile" : "Company";
  if (path.startsWith("/driver/fleet")) return "Invite to your company";
  // The trip screens name themselves: "TRIP" over the route for the office, the route for a driver, and
  // "E-way bills" beside the truck.
  if (path.startsWith("/driver/trip/")) return "";
  if (path.startsWith("/driver/shipment/")) {
    // The booking screen names itself ("BOOKING" over the shipper), so the shell adds no title there.
    return path.endsWith("/pod") ? "Confirm delivery" : "";
  }
  if (path.startsWith("/driver/earnings")) return "Earnings";
  if (path.startsWith("/driver/payout-setup")) return "Bank account";
  if (path.startsWith("/driver/payout-history")) return "Payments to you";
  return "NaviG8r";
}

/// Bottom-nav shell for the carrier driver journey (single instance via [ShellRoute]).
class DriverShell extends StatelessWidget {
  const DriverShell({
    required this.currentPath,
    required this.child,
    this.showBottomNav = true,
    super.key,
  });

  final String currentPath;
  final Widget child;
  final bool showBottomNav;

  // Drivers do not manage bookings or see the Load Board, so they get three tabs; the office gets five.
  // Add trip is a button on the office Home and Trips, not a tab (owner, 5 Nov 2026).
  static bool get _forDriver => DriverSession.carrierRole == "DRIVER";

  static const _officeTabPaths = [
    "/driver",
    "/driver/shipments",
    "/driver/loads",
    "/driver/load-board",
    "/driver/profile",
  ];
  static const _driverTabPaths = [
    "/driver",
    "/driver/loads",
    "/driver/profile"
  ];

  static const _officeTabs = [
    NavigationDestination(
        icon: Icon(Icons.home_outlined),
        selectedIcon: Icon(Icons.home),
        label: "Home"),
    NavigationDestination(
        icon: Icon(Icons.inventory_2_outlined),
        selectedIcon: Icon(Icons.inventory_2),
        label: "Bookings"),
    NavigationDestination(
        icon: Icon(Icons.local_shipping_outlined),
        selectedIcon: Icon(Icons.local_shipping),
        label: "Trips"),
    NavigationDestination(
        icon: Icon(Icons.list_alt_outlined),
        selectedIcon: Icon(Icons.list_alt),
        label: "Load Board"),
    NavigationDestination(
        icon: Icon(Icons.person_outline),
        selectedIcon: Icon(Icons.person),
        label: "Profile"),
  ];
  static const _driverTabs = [
    NavigationDestination(
        icon: Icon(Icons.home_outlined),
        selectedIcon: Icon(Icons.home),
        label: "Home"),
    NavigationDestination(
        icon: Icon(Icons.local_shipping_outlined),
        selectedIcon: Icon(Icons.local_shipping),
        label: "Trips"),
    NavigationDestination(
        icon: Icon(Icons.person_outline),
        selectedIcon: Icon(Icons.person),
        label: "Profile"),
  ];

  int _indexForPath(String path) {
    if (_forDriver) {
      // A driver opens shipments from a trip, and publish and fleet from Profile.
      if (path.startsWith("/driver/loads") ||
          path.startsWith("/driver/trip/") ||
          path.startsWith("/driver/shipment") ||
          path.startsWith("/driver/track")) {
        return 1;
      }
      if (path.startsWith("/driver/profile") ||
          path.startsWith("/driver/publish") ||
          path.startsWith("/driver/fleet") ||
          path.startsWith("/driver/earnings") ||
          path.startsWith("/driver/payout")) {
        return 2;
      }
      return 0;
    }
    if (path.startsWith("/driver/shipments") ||
        path.startsWith("/driver/shipment/")) {
      return 1;
    }
    if (path.startsWith("/driver/loads") ||
        path.startsWith("/driver/trip/") ||
        path.startsWith("/driver/publish") ||
        path.startsWith("/driver/track")) {
      return 2;
    }
    if (path.startsWith("/driver/load-board")) return 3;
    if (path.startsWith("/driver/profile") ||
        path.startsWith("/driver/earnings") ||
        path.startsWith("/driver/payout")) {
      return 4;
    }
    return 0;
  }

  // The router keeps this page when only the session changes (sign-in, sign-out or a company
  // switch at the same address), so it listens to the session itself.
  @override
  Widget build(BuildContext context) => ListenableBuilder(
      listenable: AuthorizationSession.revision,
      builder: (context, _) => _shell(context));

  Widget _shell(BuildContext context) {
    // Worked out here, not by the route: the route builds this page before sign-in says whether this is a driver.
    final title = driverShellTitle(currentPath, forDriver: _forDriver);
    final selected = _indexForPath(currentPath);
    final tabPaths = _forDriver ? _driverTabPaths : _officeTabPaths;
    final shellNav = Navigator.of(context);
    final canPop = shellNav.canPop();
    // Pages pushed inside the shell never show up in canPop above (that is the outer
    // navigator), so any page that is not its tab's own root gets Back. Not the
    // live trip: leaving it mid-load stops location sharing, so no one-tap exit there.
    final showBack =
        currentPath != tabPaths[selected] && !currentPath.endsWith("/active");

    return PopScope(
      canPop: canPop,
      onPopInvoked: (didPop) {
        if (didPop) return;
        // Tab roots have no stack entry — back goes to driver home instead of crashing.
        if (currentPath != "/driver" && currentPath.startsWith("/driver")) {
          context.go("/driver");
        }
      },
      child: !AuthorizationSession.signedIn
          // Signed out there is only the sign-in: no header and no tabs.
          ? Scaffold(body: SafeArea(child: child))
          : Scaffold(
              appBar: signedInHeader(context,
                  backLabel: showBack ? "Back" : null,
                  onBack: showBack ? () => context.pop() : null),
              body: SafeArea(
                  child: AccessRefresh(
                child: Column(children: [
                  CarrierApprovalBanner(currentPath: currentPath),
                  if (title.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(
                          NvSpace.gutter, NvSpace.s4, NvSpace.s2, NvSpace.s2),
                      child: Row(children: [
                        Expanded(
                          child: Semantics(
                              header: true,
                              child: Text(title, style: NvText.title)),
                        ),
                      ]),
                    ),
                  Expanded(child: child),
                ]),
              )),
              bottomNavigationBar: showBottomNav
                  ? NavigationBar(
                      selectedIndex: selected,
                      onDestinationSelected: (index) {
                        final target = tabPaths[index];
                        if (target != currentPath) context.go(target);
                      },
                      destinations: _forDriver ? _driverTabs : _officeTabs,
                    )
                  : null,
            ),
    );
  }
}

class DriverWelcomeScreen extends StatelessWidget {
  const DriverWelcomeScreen({super.key});

  // Listens to the session for the same reason as DriverShell: the page stays across sign-out.
  @override
  Widget build(BuildContext context) => ListenableBuilder(
      listenable: AuthorizationSession.revision,
      builder: (context, _) => _home(context));

  Widget _home(BuildContext context) {
    if (!AuthorizationSession.signedIn) return const SignInScreen();
    return DriverSession.carrierRole == "DRIVER"
        ? const _DriverToday()
        : const _OfficeHome();
  }
}

/// The API's truck sizes in words. A typed size field once showed the codes themselves.
const _truckSizes = [
  NvChoice("SMALL", "Small"),
  NvChoice("MEDIUM", "Medium"),
  NvChoice("LARGE", "Large"),
];

const _chooseTruckSizeSentence = "Choose a truck size.";

class DriverRegisterScreen extends StatefulWidget {
  const DriverRegisterScreen({super.key});

  @override
  State<DriverRegisterScreen> createState() => _DriverRegisterScreenState();
}

class _DriverRegisterScreenState extends State<DriverRegisterScreen> {
  final _fullName = TextEditingController();
  final _phone = TextEditingController();
  final _org = TextEditingController();
  final _reg = TextEditingController();
  String? _truckSize;
  final _cap = TextEditingController();
  final _transporterId = TextEditingController();
  String _countryCode = "+91";
  bool _busy = false;

  @override
  void dispose() {
    _fullName.dispose();
    _phone.dispose();
    _org.dispose();
    _reg.dispose();
    _cap.dispose();
    _transporterId.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    // A refusal from the last try is out of date once a new one starts, and would follow onto the code screen.
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    setState(() => _busy = true);
    try {
      final phone = digitsOnly(_phone.text.trim());
      if (phone.length != 10) {
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text("Enter a 10-digit mobile number.")));
        return;
      }
      final cap = typedWeightKg(_cap.text) ?? 0;
      if (cap <= 0) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
            content: Text("Enter a truck capacity greater than 0 kg.")));
        return;
      }
      final vc = _truckSize;
      if (vc == null) {
        ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text(_chooseTruckSizeSentence)));
        return;
      }
      final r = await api.post<Map<String, dynamic>>(
        "/v1/pilot/driver/register",
        data: {
          "fullName": _fullName.text.trim(),
          "phone": phone,
          "countryCode": _countryCode,
          "orgDisplayName": _org.text.trim(),
          "vehicleRegistrationNumber": _reg.text.trim(),
          "vehicleClass": vc,
          "vehicleCapacityKg": cap,
          if (_transporterId.text.trim().isNotEmpty)
            "transporterId": _transporterId.text.trim(),
        },
      );
      final orgId = orgIdFromRegisterResponse(r.data);
      if (orgId != null) lastRegisteredOrgId = orgId;
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text("Company created. Now sign in with your mobile number.")),
      );
      context.go("/customer/login",
          extra: PhoneForSignIn(phone, countryCode: _countryCode));
    } catch (e) {
      // Ten seconds because the server's sentence (what a transporter ID looks like, say) is too long to read in four.
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
            duration: const Duration(seconds: 10),
            action: SnackBarAction(label: "Close", onPressed: () {}),
            content: Text(plainErrorSentence(e))));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text("Register your company")),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text(
            "Set up your company. Then sign in to add trips and accept bookings.",
            style: TextStyle(color: DriverTheme.muted, height: 1.4),
          ),
          const SizedBox(height: 16),
          TextField(
              controller: _fullName,
              maxLength: 100,
              decoration: const InputDecoration(labelText: "Your name")),
          PhoneNumberField(
              controller: _phone,
              maxLength: 20,
              countryCode: _countryCode,
              onCountryChanged: (value) =>
                  setState(() => _countryCode = value),
              label: "Mobile number (10 digits)"),
          TextField(
              controller: _org,
              maxLength: 100,
              decoration: const InputDecoration(
                  labelText: "Company name")),
          TextField(
              controller: _reg,
              decoration: const InputDecoration(
                  labelText: "Truck registration number")),
          const SizedBox(height: NvSpace.s3),
          NvChoiceChips<String>(
            label: "Truck size",
            options: _truckSizes,
            selected: _truckSize,
            onChanged: (size) => setState(() => _truckSize = size),
          ),
          TextField(
              controller: _cap,
              keyboardType: TextInputType.number,
              inputFormatters: const [WeightDigitGrouping()],
              decoration:
                  const InputDecoration(labelText: "Truck capacity (kg)")),
          TextField(
              controller: _transporterId,
              textCapitalization: TextCapitalization.characters,
              decoration: const InputDecoration(
                  labelText: "Transporter ID (optional)",
                  helperText: transporterIdHelperText,
                  // Room for large text: the second sentence says shippers use the ID.
                  helperMaxLines: 10)),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy ? null : _submit,
            child: _busy
                ? const SizedBox(
                    width: 22,
                    height: 22,
                    child: CircularProgressIndicator(strokeWidth: 2))
                : const Text("Create company and continue"),
          ),
          TextButton(
              onPressed: () => context.go("/driver"),
              child: const Text("Back")),
        ],
      ),
    );
  }
}

class DriverJoinScreen extends StatefulWidget {
  const DriverJoinScreen({super.key});

  @override
  State<DriverJoinScreen> createState() => _DriverJoinScreenState();
}

class _DriverJoinScreenState extends State<DriverJoinScreen> {
  final _fullName = TextEditingController();
  final _phone = TextEditingController();
  String _countryCode = "+91";
  bool _busy = false;

  @override
  void dispose() {
    _fullName.dispose();
    _phone.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      final phone = digitsOnly(_phone.text.trim());
      await api.post<Map<String, dynamic>>(
        "/v1/pilot/customer/users/register",
        data: {
          "fullName": _fullName.text.trim(),
          "phone": phone,
          "countryCode": _countryCode,
        },
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
            content: Text(
                "Account created. Ask the carrier owner to invite you. Then sign in.")),
      );
      context.go("/customer/login");
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(plainErrorSentence(e))));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text("Join a carrier company")),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text(
            "Create your own account. Then the carrier owner can invite you to their company. This does not create a company for you. If you already belong to another carrier, you cannot be added yet.",
            style: TextStyle(color: DriverTheme.muted, height: 1.4),
          ),
          const SizedBox(height: 16),
          TextField(
              controller: _fullName,
              maxLength: 100,
              decoration: const InputDecoration(labelText: "Your name")),
          PhoneNumberField(
              controller: _phone,
              maxLength: 20,
              countryCode: _countryCode,
              onCountryChanged: (value) =>
                  setState(() => _countryCode = value),
              label: "Mobile number (10 digits)"),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _busy ? null : _submit,
            child: _busy
                ? const SizedBox(
                    width: 22,
                    height: 22,
                    child: CircularProgressIndicator(strokeWidth: 2))
                : const Text("Create account"),
          ),
          TextButton(
              onPressed: () => context.go("/driver"),
              child: const Text("Back")),
        ],
      ),
    );
  }
}

class DriverFleetInviteScreen extends StatefulWidget {
  const DriverFleetInviteScreen({super.key});

  @override
  State<DriverFleetInviteScreen> createState() =>
      _DriverFleetInviteScreenState();
}

class _DriverFleetInviteScreenState extends State<DriverFleetInviteScreen> {
  final _phone = TextEditingController();
  final _reg = TextEditingController();
  String? _truckSize;
  final _cap = TextEditingController();
  String? _role;
  String _countryCode = "+91";
  bool _loading = true;
  bool _inviting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _bootstrap();
  }

  @override
  void dispose() {
    _phone.dispose();
    _reg.dispose();
    _cap.dispose();
    super.dispose();
  }

  Future<void> _bootstrap() async {
    await DriverSession.refresh();
    if (!mounted) return;
    if (!DriverSession.canInviteDrivers) {
      setState(() {
        _loading = false;
        _error = "Only carrier owners and dispatchers can invite drivers.";
      });
      return;
    }
    setState(() => _loading = false);
  }

  Future<void> _invite() async {
    final orgId = DriverSession.carrierOrgId;
    if (orgId == null) return;
    final role = _role;
    if (role == null) {
      setState(() => _error = "Choose Driver or Dispatcher.");
      return;
    }
    final cap = typedWeightKg(_cap.text) ?? 0;
    if (role == "DRIVER" && _truckSize == null) {
      setState(() => _error = _chooseTruckSizeSentence);
      return;
    }
    if (role == "DRIVER" && cap <= 0) {
      setState(() => _error = "Enter a truck capacity greater than 0 kg.");
      return;
    }
    setState(() {
      _inviting = true;
      _error = null;
    });
    try {
      final payload = <String, dynamic>{
        "orgId": orgId,
        "phone": digitsOnly(_phone.text.trim()),
        "countryCode": _countryCode,
        "role": role,
      };
      if (role == "DRIVER") {
        payload["vehicleRegistrationNumber"] = _reg.text.trim();
        payload["vehicleClass"] = _truckSize;
        payload["vehicleCapacityKg"] = cap;
      }
      await api.post<Map<String, dynamic>>(
        "/v1/pilot/carrier/drivers/invite",
        data: payload,
      );
      _phone.clear();
      _reg.clear();
      _cap.clear();
      if (!mounted) return;
      setState(() => _role = null);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(role == "DISPATCHER"
              ? "Dispatcher invited to your company."
              : "Driver invited to your company.")));
    } catch (e) {
      if (mounted) setState(() => _error = _inviteRefusalSentence(e));
    } finally {
      if (mounted) setState(() => _inviting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Text(
          DriverSession.carrierOrgName ?? "Your company",
          style: const TextStyle(
              fontWeight: FontWeight.w700,
              color: DriverTheme.navy,
              fontSize: 18),
        ),
        const SizedBox(height: 8),
        const Text(
          "The driver must register their mobile number first. Someone at another carrier cannot be added yet.",
          style: TextStyle(color: DriverTheme.muted, height: 1.4),
        ),
        if (!DriverSession.canInviteDrivers) ...[
          const SizedBox(height: 12),
          Text(_error ?? "You cannot invite drivers.",
              style: const TextStyle(color: Colors.red)),
        ] else ...[
          const SizedBox(height: 16),
          PhoneNumberField(
              controller: _phone,
              countryCode: _countryCode,
              onCountryChanged: (value) =>
                  setState(() => _countryCode = value),
              label: "Driver's mobile number (10 digits)"),
          const SizedBox(height: NvSpace.s3),
          NvChoiceChips<String>(
            label: "Invite as",
            options: const [
              NvChoice("DRIVER", "Driver"),
              NvChoice("DISPATCHER", "Dispatcher"),
            ],
            selected: _role,
            onChanged: (role) => setState(() => _role = role),
          ),
          if (_role == "DISPATCHER") ...[
            const SizedBox(height: 8),
            const Text(
              "Dispatchers use your main truck.",
              style: TextStyle(
                  fontSize: 12, color: DriverTheme.muted, height: 1.35),
            ),
          ] else if (_role == "DRIVER") ...[
            TextField(
                controller: _reg,
                decoration:
                    const InputDecoration(labelText: "Truck registration number")),
            const SizedBox(height: NvSpace.s3),
            NvChoiceChips<String>(
              label: "Truck size",
              options: _truckSizes,
              selected: _truckSize,
              onChanged: (size) => setState(() => _truckSize = size),
            ),
            TextField(
                controller: _cap,
                keyboardType: TextInputType.number,
                inputFormatters: const [WeightDigitGrouping()],
                decoration:
                    const InputDecoration(labelText: "Truck capacity (kg)")),
          ],
          const SizedBox(height: 8),
          OutlinedButton(
              onPressed: () => context.push("/driver/onboarding/join"),
              child: const Text("New driver? Create an account first")),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: _inviting ? null : _invite,
            child: _inviting
                ? const SizedBox(
                    width: 22,
                    height: 22,
                    child: CircularProgressIndicator(strokeWidth: 2))
                : Text(switch (_role) {
                    "DISPATCHER" => "Invite dispatcher",
                    "DRIVER" => "Invite driver",
                    _ => "Invite",
                  }),
          ),
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, style: const TextStyle(color: Colors.red)),
          ],
        ],
      ],
    );
  }
}

/// An invite's own words for a number with no account: only here may the app say "invite".
String _inviteRefusalSentence(Object error) {
  final body = error is DioException ? error.response?.data : null;
  if (body is Map && body["error"] == "user_not_found") {
    return "No account uses this number. Ask them to register their phone first, then invite them.";
  }
  return plainErrorSentence(error);
}

/// "Bengaluru to Chennai", or null when the trip is not known.
String? _tripRoute(Map<String, dynamic>? trip) {
  final from = trip?["originCity"];
  final to = trip?["destCity"];
  if (from is! String || from.isEmpty || to is! String || to.isEmpty) {
    return null;
  }
  return "$from to $to";
}

DateTime? _tripStart(Map<String, dynamic>? trip) =>
    DateTime.tryParse(trip?["windowStart"]?.toString() ?? "");

/// "18 – 19 Oct": the first and last day the truck can leave. Null when the trip is not known.
String? _tripDates(Map<String, dynamic>? trip) {
  final start = _tripStart(trip);
  if (start == null) return null;
  final end = DateTime.tryParse(trip?["windowEnd"]?.toString() ?? "");
  return end == null ? formatDate(start) : formatDateRange(start, end);
}

/// "Leaves 18 – 19 Oct", or "Leaves 18 Oct" for one day. The trip's dates are never an arrival.
String? _tripLeaves(Map<String, dynamic>? trip) {
  final dates = _tripDates(trip);
  return dates == null ? null : "Leaves $dates";
}

/// "Bengaluru to Chennai, leaves 18 – 19 Oct", or null when the trip is not known.
String? _tripInWords(Map<String, dynamic>? trip) {
  final route = _tripRoute(trip);
  if (route == null) return null;
  final dates = _tripDates(trip);
  return dates == null ? route : "$route, leaves $dates";
}

bool _tripStarted(Map<String, dynamic>? trip) =>
    trip?["status"] == "IN_PROGRESS" || trip?["status"] == "COMPLETED";

String _shipperName(Map<String, dynamic> booking) {
  final name = booking["customerOrgName"];
  return name is String && name.isNotEmpty ? name : "The shipper";
}

String? _weightWords(Map<String, dynamic> booking) {
  final weight = booking["weightKg"];
  return weight is num ? formatKg(weight) : null;
}

Map<String, dynamic>? _ewayBillOf(Map<String, dynamic> booking) {
  final bill = booking["ewayBill"];
  return bill is Map<String, dynamic> ? bill : null;
}

/// An accepted booking whose e-way bill the shipper made without the truck on it.
bool _truckMissingFromBill(Map<String, dynamic> booking) {
  final bill = _ewayBillOf(booking);
  final truck = bill?["truckNumber"];
  return booking["status"] == "BOOKED" &&
      bill?["kind"] == "BILL" &&
      (truck is! String || truck.isEmpty);
}

/// Closed by the server: left behind when its trip started, or failed and refunded.
bool _bookingClosed(Map<String, dynamic> booking) =>
    booking["status"] == "FAILED_CARRIER_REFUNDED";

/// The booking carries its trip's truck, so Accept asks for no truck (the same test acceptBooking makes).
bool _tripNamesTruck(Map<String, dynamic> booking) =>
    _nonEmpty(booking["assignedTruckNumber"]) != null;

/// Owners see a booking's amounts; dispatchers and drivers do not (spec: ca-booking-dispatcher). There is no
/// owner flag, so this is the owner check the approval banner already uses: who may add the bank account.
bool get _seesPaymentAmounts =>
    DriverSession.canSetUpPayouts && AuthorizationSession.can("payment.read");

/// A waiting booking the shipper has not paid for yet (readyToAccept false). Owner, 28 Nov 2026: the office is
/// told it waits for the payment, with no amount; a driver is told only who it waits for, never about payment.
String get _waitingForShipperWords => DriverSession.carrierRole == "DRIVER"
    ? "Waiting for the shipper"
    : "Waiting for the shipper's payment";

/// The status word for a booking, or null for a status the app has no word for (never the code itself).
(String, NvStatusTone)? _bookingStatus(
    Map<String, dynamic> booking, Map<String, dynamic>? trip,
    {bool onBookingScreen = false}) {
  switch (booking["status"]) {
    case "PENDING_CARRIER_ACCEPT" when booking["readyToAccept"] == false:
      return (_waitingForShipperWords, NvStatusTone.info);
    // Only the office accepts (owner decision, 3 Dec 2026), so a driver has nothing to do here.
    case "PENDING_CARRIER_ACCEPT" when DriverSession.carrierRole == "DRIVER":
      return (
        onBookingScreen
            ? "Waiting for your office to accept"
            : "Waiting for your office",
        NvStatusTone.info
      );
    case "PENDING_CARRIER_ACCEPT":
      return (
        onBookingScreen ? "Waiting for you to accept" : "Waiting for you",
        NvStatusTone.attention
      );
    case "BOOKED":
      // On the booking screen its own step says the truck is missing.
      if (!onBookingScreen && _truckMissingFromBill(booking)) {
        return ("Truck not on bill", NvStatusTone.attention);
      }
      return _tripStarted(trip)
          ? ("On the way", NvStatusTone.info)
          : ("Accepted", NvStatusTone.info);
    case "PENDING_RELEASE":
      return _seesPaymentAmounts
          ? ("Waiting for payment", NvStatusTone.attention)
          : ("Delivery confirmed", NvStatusTone.good);
    case "DELIVERED":
      return ("Delivered", NvStatusTone.good);
  }
  return null;
}

/// A label and its value on one line. A wrap, so at large text the value drops under its label instead of
/// squeezing. [identifier] sets the value in the mono face, as for a truck number.
Widget _factRow(String label, String value, {bool identifier = false}) =>
    MergeSemantics(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: NvSpace.s2),
        child: Wrap(
          alignment: WrapAlignment.spaceBetween,
          spacing: NvSpace.s4,
          runSpacing: NvSpace.s1,
          children: [
            Text(label, style: NvText.body.copyWith(color: NvColors.slate)),
            Text(value,
                style: identifier
                    ? NvText.id.copyWith(fontWeight: FontWeight.w600)
                    : NvText.bodyStrong,
                textAlign: TextAlign.end),
          ],
        ),
      ),
    );

/// Fact rows with a thin line between each.
List<Widget> _factRows(List<Widget> rows) => [
      for (final (index, row) in rows.indexed) ...[
        if (index > 0) const Divider(height: 1, color: NvColors.line),
        row,
      ],
    ];

/// What the screen says after an accept: the truck the shipper now puts on the e-way bill, when there is one.
String _acceptedSentence(Map<String, dynamic> booking) {
  final truck = booking["assignedTruckNumber"];
  if (truck is! String || truck.isEmpty) return "Booking accepted.";
  return "Accepted with ${portalTruckNumber(truck)}. ${_shipperName(booking)} can make the e-way bill now.";
}

String _acceptRefusalSentence(Object error) => serverNeverAnswered(error)
    ? "Could not accept. Check your connection and try again."
    : _driverRefusalSentence(error);

/// Cancelled bookings stay off these screens, as before.
const _bookingStatusesShown = {
  "PENDING_CARRIER_ACCEPT",
  "BOOKED",
  "PENDING_RELEASE",
  "DELIVERED"
};

typedef _BookingsAndTrips = ({
  List<Map<String, dynamic>> bookings,
  Map<String, Map<String, dynamic>> tripsById
});

/// The carrier's bookings and its trips by id. The trips only add routes, dates and progress, so a trip list
/// that fails to load leaves them out instead of failing the screen.
Future<_BookingsAndTrips> _loadBookingsAndTrips() async {
  final response =
      await api.get<Map<String, dynamic>>("/v1/pilot/carrier/shipments");
  final raw = response.data?["shipments"];
  final bookings = raw is List
      ? raw
          .whereType<Map<String, dynamic>>()
          .where((booking) => _bookingStatusesShown.contains(booking["status"]))
          .toList()
      : <Map<String, dynamic>>[];
  final tripsById = <String, Map<String, dynamic>>{};
  try {
    final tripsResponse =
        await api.get<Map<String, dynamic>>("/v1/pilot/anchor-trips");
    final rawTrips = tripsResponse.data?["trips"];
    if (rawTrips is List) {
      for (final trip in rawTrips.whereType<Map<String, dynamic>>()) {
        final id = trip["id"];
        if (id is String) tripsById[id] = trip;
      }
    }
  } catch (_) {}
  return (bookings: bookings, tripsById: tripsById);
}

/// After "Loading bookings." the list reads out how many it holds (accessibility.md, "Any list loading").
void _announceCount(BuildContext context, int count, String singular) =>
    SemanticsService.announce(
        switch (count) {
          0 => "No ${singular}s.",
          1 => "1 $singular.",
          _ => "$count ${singular}s.",
        },
        Directionality.of(context));

String _listLoadFailedWords(String what, Object error) =>
    serverNeverAnswered(error)
        ? "Could not load $what. Check your connection, then try again."
        : "Could not load $what.";

enum _BookingGroup { needsYou, active, done }

_BookingGroup _bookingGroup(Map<String, dynamic> booking) {
  final status = booking["status"];
  if (status == "PENDING_RELEASE" || status == "DELIVERED") {
    return _BookingGroup.done;
  }
  // A booking the shipper has not paid for yet is not the office's to act on, as on Home (_officeTasks).
  if (status == "PENDING_CARRIER_ACCEPT" && booking["readyToAccept"] != false) {
    return _BookingGroup.needsYou;
  }
  return _BookingGroup.active;
}

/// The "Next:" line on a card, or null when nothing is waiting. The shipper adds the truck to the
/// e-way bill, so that card only says so (owner decision, 18 Oct 2026). An unpaid booking's status
/// already says what it waits for, and Accept is off, so it has no "Next:" line.
String? _bookingNextWords(Map<String, dynamic> booking) {
  if (booking["status"] == "PENDING_CARRIER_ACCEPT") {
    if (booking["readyToAccept"] == false) return null;
    return _tripNamesTruck(booking) ? "accept." : "accept and choose the truck.";
  }
  if (_truckMissingFromBill(booking)) {
    return "${_shipperName(booking)} adds the truck to the e-way bill.";
  }
  return null;
}

/// The e-way bill on a booking card, in the booking's own step words, or null when there is nothing to say. A
/// bill without the truck says nothing here: the status and the "Next:" line already say the shipper adds it.
String? _ewayBillCardWords(Map<String, dynamic> booking) {
  final bill = _ewayBillOf(booking);
  if (bill?["kind"] == "NOT_NEEDED") return "E-way bill: not needed";
  final truck = bill?["truckNumber"];
  if (bill?["kind"] != "BILL" || truck is! String || truck.isEmpty) return null;
  final check = bill?["check"];
  // The same test as the booking's step list, so the card never reassures while the steps show a problem.
  final flagged = check is Map && check["result"] == "PROBLEM";
  final mismatch = ewayBillTruckMismatchSentence(booking, bill!,
          reader: TruckMismatchReader.carrierOffice) !=
      null;
  if ((flagged || mismatch) && !ewayBillIsClosed(booking)) {
    return "E-way bill has a problem";
  }
  // The same test as the bill's own lines (ewayBillTruckLines), so the card never reassures once the time has gone.
  final validUntil = bill["validUntilUtcMs"];
  if (validUntil is num &&
      validUntil.toInt() <= currentTime().millisecondsSinceEpoch &&
      !ewayBillIsClosed(booking)) {
    return "E-way bill time has passed";
  }
  return check is Map && check["result"] == "FOUND"
      ? "E-way bill checked"
      : "Truck on the e-way bill";
}

/// ca-bookings: the office's bookings under Needs you, Active and Done. A card opens its booking; Accept is
/// on the booking screen, never on the list.
class DriverShipmentsScreen extends StatefulWidget {
  const DriverShipmentsScreen({super.key});

  @override
  State<DriverShipmentsScreen> createState() => _DriverShipmentsScreenState();
}

class _DriverShipmentsScreenState extends State<DriverShipmentsScreen> {
  List<Map<String, dynamic>> _bookings = [];
  Map<String, Map<String, dynamic>> _tripsById = {};
  bool _loading = false;
  String? _error;
  _BookingGroup _shown = _BookingGroup.needsYou;

  static const _emptyWords = {
    _BookingGroup.needsYou: "Nothing needs you right now.",
    _BookingGroup.active: "No active bookings.",
    _BookingGroup.done: "No finished bookings yet.",
  };

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final loaded = await _loadBookingsAndTrips();
      if (mounted) {
        setState(() {
          _bookings = loaded.bookings;
          _tripsById = loaded.tripsById;
        });
        _announceCount(context, loaded.bookings.length, "booking");
      }
    } catch (e) {
      if (mounted) {
        setState(() => _error = _listLoadFailedWords("bookings", e));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _open(Map<String, dynamic> booking) async {
    await context.push("/driver/shipment/${booking["id"]}");
    // Accepting there moves the booking between groups.
    if (mounted) _load();
  }

  Widget _card(Map<String, dynamic> booking) {
    final trip = _tripsById[booking["anchorTripId"]];
    final status = _bookingStatus(booking, trip);
    final pickup = townOfAddress(booking["pickupAddress"]?.toString() ?? "");
    final drop = townOfAddress(booking["dropAddress"]?.toString() ?? "");
    final leaves = _tripLeaves(trip);
    final weight = _weightWords(booking);
    final billWords = _ewayBillCardWords(booking);
    final details = [
      if (leaves != null) leaves,
      if (weight != null) weight,
      if (billWords != null) billWords,
    ];
    return NvListCard(
      title: _shipperName(booking),
      status: status == null
          ? null
          : NvStatusLabel(status.$1, tone: status.$2),
      subtitle: pickup.isEmpty || drop.isEmpty ? null : "$pickup to $drop",
      footnote: details.isEmpty ? null : details.join(" · "),
      next: _bookingNextWords(booking),
      needsYou: _bookingGroup(booking) == _BookingGroup.needsYou,
      onOpen: () => _open(booking),
    );
  }

  @override
  Widget build(BuildContext context) {
    final needsYouCount = _bookings
        .where((booking) => _bookingGroup(booking) == _BookingGroup.needsYou)
        .length;
    final shown =
        _bookings.where((booking) => _bookingGroup(booking) == _shown).toList();
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
            NvSpace.gutter, 0, NvSpace.gutter, NvSpace.s6),
        children: [
          NvChoiceChips<_BookingGroup>(
            options: [
              NvChoice(_BookingGroup.needsYou, "Needs you ($needsYouCount)"),
              const NvChoice(_BookingGroup.active, "Active"),
              const NvChoice(_BookingGroup.done, "Done"),
            ],
            selected: _shown,
            onChanged: (group) => setState(() => _shown = group),
            trailing: NvRefreshButton(loading: _loading, onPressed: _load),
          ),
          const SizedBox(height: NvSpace.s4),
          if (_loading && _bookings.isEmpty) ...[
            Semantics(
                liveRegion: true,
                child: const Text("Loading bookings.", style: NvText.caption)),
            const SizedBox(height: NvSpace.s2),
            const NvListLoadingCard(),
          ] else if (_error != null)
            NvListError(title: _error!, onRetry: _load)
          else if (shown.isEmpty)
            NvListEmpty(title: _emptyWords[_shown]!),
          for (final booking in shown) ...[
            _card(booking),
            const SizedBox(height: NvSpace.s3),
          ],
        ],
      ),
    );
  }
}

/// One thing the office should do next, from its bookings and trips.
class _OfficeTask {
  const _OfficeTask(
      {required this.title,
      required this.detail,
      required this.actionLabel,
      required this.path,
      this.officeCanAct = true});
  final String title;
  final String detail;
  final String actionLabel;
  final String path;

  /// False for a trip waiting on a shipper's e-way bill that the office can do nothing about: it is listed with
  /// the other trips, never under Needs you.
  final bool officeCanAct;
}

/// In the order they block the work: accept, then a driver for a booked trip, then start a trip that is ready.
/// The truck on the e-way bill is the shipper's to add, so it is never a task here.
/// Each kind needs the permission that does it, and accepting and starting need an approved company, so nobody
/// is sent to a task they cannot do.
List<_OfficeTask> _officeTasks(_BookingsAndTrips loaded) {
  final tasks = <_OfficeTask>[];
  if (AuthorizationSession.can("carrier.offer_accept") &&
      DriverSession.complianceApproved) {
    for (final booking in loaded.bookings
        .where((booking) => booking["status"] == "PENDING_CARRIER_ACCEPT")) {
      final trip = loaded.tripsById[booking["anchorTripId"]];
      // The server refuses to accept a booking on a trip the office asked NaviG8r to cancel.
      if (trip?["status"] == "CANCEL_REQUESTED") continue;
      // Nothing for the office to do until the shipper finishes the booking.
      if (booking["readyToAccept"] == false) continue;
      final route = _tripRoute(trip);
      final dates = _tripDates(trip);
      final weight = _weightWords(booking);
      final who =
          [_shipperName(booking), if (weight != null) weight].join(", ");
      tasks.add(_OfficeTask(
        title: "Accept a booking",
        detail: route == null
            ? "$who."
            : "$who, on your $route trip${dates == null ? "" : ", leaves $dates"}.",
        actionLabel: "Review booking",
        path: "/driver/shipment/${booking["id"]}",
      ));
    }
  }
  if (AuthorizationSession.can("trip.assign")) {
    for (final trip in loaded.tripsById.values) {
      final driver = trip["assignedDriverUserId"];
      final reserved = trip["reservedKg"];
      final waitingForDriver =
          (trip["status"] == "OPEN" || trip["status"] == "FULL") &&
              reserved is num &&
              reserved > 0 &&
              (driver is! String || driver.isEmpty);
      if (!waitingForDriver) continue;
      final leaves = _tripLeaves(trip);
      tasks.add(_OfficeTask(
        title: "Choose a driver",
        detail: [_tripRoute(trip) ?? "Trip", if (leaves != null) leaves]
            .join(" · "),
        actionLabel: "Open trip",
        path: "/driver/trip/${trip["id"]}/active",
      ));
    }
  }
  // What the trip screen's Start trip takes (an approved carrier, an accepted booking, a driver, no booking
  // waiting to be accepted, final e-way bills) and also a truck and a trip whose first day has come, which Start trip itself does not check.
  // A trip held only by its e-way bills says so instead of asking the office to start it. Only a truck that differs
  // from a bill is the office's to fix, by changing the trip's truck; the rest wait for the shipper.
  if (AuthorizationSession.can("load.status_update") &&
      DriverSession.complianceApproved) {
    for (final trip in loaded.tripsById.values) {
      final start = _tripStart(trip);
      final onTrip = loaded.bookings
          .where((booking) => booking["anchorTripId"] == trip["id"])
          .toList();
      final readyToStart = (trip["status"] == "OPEN" ||
              trip["status"] == "FULL") &&
          _nonEmpty(trip["assignedDriverUserId"]) != null &&
          _nonEmpty(trip["assignedTruckNumber"]) != null &&
          start != null &&
          !_dayInIndia(start).isAfter(_todayInIndia()) &&
          onTrip.any((booking) => booking["status"] == "BOOKED");
      if (!readyToStart) continue;
      final holds = ewayBillStartHolds(trip, onTrip, now: currentTime());
      // A booking waiting to be accepted holds the trip; its Accept a booking task above is the next step.
      if (holds
          .any((hold) => hold.block == EwayBillStartBlock.waitingForAccept)) {
        continue;
      }
      tasks.add(_OfficeTask(
        title: switch (holds) {
          [] => "Start a trip",
          [final only] => "Waiting for ${only.shipperName}'s e-way bill",
          _ => "Waiting for e-way bills",
        },
        detail: [_tripRoute(trip) ?? "Trip", _tripLeaves(trip)!].join(" · "),
        actionLabel: "Open trip",
        path: "/driver/trip/${trip["id"]}/active",
        officeCanAct: holds.isEmpty ||
            (AuthorizationSession.can("trip.assign") &&
                holds.any(
                    (hold) => hold.block == EwayBillStartBlock.truckDiffers)),
      ));
    }
  }
  return tasks;
}

/// ca-home: the office's first task with its button, the other tasks under it, then the trips on the road.
class _OfficeHome extends StatefulWidget {
  const _OfficeHome();

  @override
  State<_OfficeHome> createState() => _OfficeHomeState();
}

class _OfficeHomeState extends State<_OfficeHome> {
  _BookingsAndTrips? _loaded;
  bool _loading = false;
  String? _error;
  GoRouter? _router;
  bool _wasAtHome = false;
  // Home was shown again while a load was running, whose answer may be older than the change.
  bool _reloadWhenDone = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  // The tabs are child routes of /driver, so this screen stays built under them and a tap on Home only
  // uncovers it. It loads again then; otherwise a booking accepted under Bookings still showed here.
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final router = GoRouter.maybeOf(context);
    if (router == _router) return;
    _router?.routerDelegate.removeListener(_routeChanged);
    _router = router?..routerDelegate.addListener(_routeChanged);
    _wasAtHome = _atHome;
  }

  bool get _atHome =>
      _router?.routerDelegate.currentConfiguration.uri.path == "/driver";

  void _routeChanged() {
    final atHome = _atHome;
    if (atHome && !_wasAtHome) {
      if (_loading) {
        _reloadWhenDone = true;
      } else {
        _load();
      }
    }
    _wasAtHome = atHome;
  }

  @override
  void dispose() {
    _router?.routerDelegate.removeListener(_routeChanged);
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final loaded = await _loadBookingsAndTrips();
      if (mounted) setState(() => _loaded = loaded);
    } catch (e) {
      if (mounted) setState(() => _error = _listLoadFailedWords("bookings", e));
    } finally {
      if (mounted) setState(() => _loading = false);
      if (mounted && _reloadWhenDone) {
        _reloadWhenDone = false;
        _load();
      }
    }
  }

  Future<void> _open(String path) async {
    await context.push(path);
    // Coming back to /driver may have started a load already.
    if (mounted && !_loading) _load();
  }

  Widget _firstTask(_OfficeTask task) => Container(
        padding: const EdgeInsets.all(NvSpace.s4),
        decoration: BoxDecoration(
          color: NvColors.card,
          borderRadius: BorderRadius.circular(NvRadius.card),
          border: Border.all(color: NvColors.navy, width: 1.5),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Semantics(
                header: true,
                child: const Text("NEEDS YOU", style: NvText.label)),
            const SizedBox(height: NvSpace.s2),
            Text(task.title, style: NvText.heading),
            const SizedBox(height: NvSpace.s1),
            Text(task.detail, style: NvText.body),
            const SizedBox(height: NvSpace.s4),
            NvButton(
                label: task.actionLabel,
                onPressed: () => _open(task.path),
                fullWidth: true),
          ],
        ),
      );

  Widget _tripOnTheRoad(
      Map<String, dynamic> trip, List<Map<String, dynamic>> bookings) {
    final truck = trip["assignedTruckNumber"];
    final driver = trip["assignedDriverName"];
    final bookingCount = bookings
        .where((booking) => booking["anchorTripId"] == trip["id"])
        .length;
    final facts = [
      if (truck is String && truck.isNotEmpty) portalTruckNumber(truck),
      if (driver is String && driver.isNotEmpty) driver,
      bookingCount == 1 ? "1 booking" : "$bookingCount bookings",
    ];
    return NvListCard(
      title: _tripRoute(trip) ?? "Trip",
      status: const NvStatusLabel("On the way", tone: NvStatusTone.info),
      footnote: facts.join(" · "),
      onOpen: () => _open("/driver/trip/${trip["id"]}/active"),
    );
  }

  @override
  Widget build(BuildContext context) {
    final loaded = _loaded;
    final List<Widget> content;
    if (loaded == null && _loading) {
      content = [
        Semantics(
            liveRegion: true,
            child: const Text("Loading bookings.", style: NvText.caption)),
        const SizedBox(height: NvSpace.s2),
        const NvListLoadingCard(),
      ];
    } else if (_error != null || loaded == null) {
      content = [
        NvListError(title: _error ?? "Could not load bookings.", onRetry: _load)
      ];
    } else {
      final allTasks = _officeTasks(loaded);
      final tasks = allTasks.where((task) => task.officeCanAct).toList();
      final waitingOnShippers =
          allTasks.where((task) => !task.officeCanAct).toList();
      final onTheRoad = loaded.tripsById.values
          .where((trip) => trip["status"] == "IN_PROGRESS")
          .toList();
      content = [
        if (tasks.isEmpty)
          const NvListEmpty(title: "Nothing needs you right now.")
        else ...[
          _firstTask(tasks.first),
          for (final task in tasks.skip(1)) ...[
            const SizedBox(height: NvSpace.s3),
            NvListCard(
                title: task.title,
                subtitle: task.detail,
                onOpen: () => _open(task.path)),
          ],
        ],
        if (waitingOnShippers.isNotEmpty) ...[
          const SizedBox(height: NvSpace.s6),
          Semantics(
              header: true,
              child: const Text("Waiting on shippers", style: NvText.heading)),
          for (final task in waitingOnShippers) ...[
            const SizedBox(height: NvSpace.s3),
            NvListCard(
                title: task.title,
                subtitle: task.detail,
                onOpen: () => _open(task.path)),
          ],
        ],
        if (onTheRoad.isNotEmpty) ...[
          const SizedBox(height: NvSpace.s6),
          Semantics(
              header: true, child: const Text("Today", style: NvText.heading)),
          const SizedBox(height: NvSpace.s3),
          for (final trip in onTheRoad) ...[
            _tripOnTheRoad(trip, loaded.bookings),
            const SizedBox(height: NvSpace.s3),
          ],
        ],
      ];
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
            NvSpace.gutter, 0, NvSpace.gutter, NvSpace.s6),
        children: [
          // A web browser cannot pull down, so Refresh is a button too, as on a driver's Home.
          Row(children: [
            if (AuthorizationSession.can("trip.publish"))
              NvButton(
                  label: "Add trip",
                  kind: NvButtonKind.secondary,
                  onPressed: () => _open("/driver/publish")),
            const Spacer(),
            NvRefreshButton(loading: _loading, onPressed: _load),
          ]),
          const SizedBox(height: NvSpace.s2),
          ...content,
        ],
      ),
    );
  }
}

const _weekdayNames = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/// Accepted bookings, the ones that ride on the truck (or did).
bool _acceptedOrDelivered(Map<String, dynamic> booking) =>
    const {"BOOKED", "PENDING_RELEASE", "DELIVERED"}
        .contains(booking["status"]);

/// dr-today: the trip to work on today with its one button, then the driver's other trips. No money anywhere.
class _DriverToday extends StatefulWidget {
  const _DriverToday();

  @override
  State<_DriverToday> createState() => _DriverTodayState();
}

class _DriverTodayState extends State<_DriverToday> {
  List<Map<String, dynamic>>? _trips;
  // Null when the bookings could not load: the card then leaves out the pickup and drop counts.
  List<Map<String, dynamic>>? _bookings;
  bool _loading = false;
  String? _error;
  GoRouter? _router;
  bool _wasAtHome = false;
  // Home was shown again while a load was running, whose answer may be older than the change.
  bool _reloadWhenDone = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  // As on the office's Home: the Home tab only uncovers this screen, so it loads again then.
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final router = GoRouter.maybeOf(context);
    if (router == _router) return;
    _router?.routerDelegate.removeListener(_routeChanged);
    _router = router?..routerDelegate.addListener(_routeChanged);
    _wasAtHome = _atHome;
  }

  bool get _atHome =>
      _router?.routerDelegate.currentConfiguration.uri.path == "/driver";

  void _routeChanged() {
    final atHome = _atHome;
    if (atHome && !_wasAtHome) {
      if (_loading) {
        _reloadWhenDone = true;
      } else {
        _load();
      }
    }
    _wasAtHome = atHome;
  }

  @override
  void dispose() {
    _router?.routerDelegate.removeListener(_routeChanged);
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final response =
          await api.get<Map<String, dynamic>>("/v1/pilot/anchor-trips");
      final raw = response.data?["trips"];
      final trips = raw is List
          ? raw.whereType<Map<String, dynamic>>().toList()
          : <Map<String, dynamic>>[];
      List<Map<String, dynamic>>? bookings;
      try {
        final shipments =
            await api.get<Map<String, dynamic>>("/v1/pilot/carrier/shipments");
        final rawShipments = shipments.data?["shipments"];
        if (rawShipments is List) {
          bookings = rawShipments.whereType<Map<String, dynamic>>().toList();
        }
      } catch (_) {}
      if (mounted) {
        setState(() {
          _trips = trips;
          _bookings = bookings;
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = _listLoadFailedWords("trips", e));
    } finally {
      if (mounted) setState(() => _loading = false);
      if (mounted && _reloadWhenDone) {
        _reloadWhenDone = false;
        _load();
      }
    }
  }

  Future<void> _open(Map<String, dynamic> trip) async {
    await context.push("/driver/trip/${trip["id"]}/active");
    // Coming back to /driver may have started a load already.
    if (mounted && !_loading) _load();
  }

  /// A trip on the road; otherwise the earliest one not started that is due today, and only when none is,
  /// the earliest whose day has passed. A trip due today is the one to work on, not one left from before.
  static Map<String, dynamic>? _todaysTrip(List<Map<String, dynamic>> trips) {
    for (final trip in trips) {
      if (trip["status"] == "IN_PROGRESS") return trip;
    }
    final today = _todayInIndia();
    final notStarted = trips
        .where((trip) => _notStarted(trip) && _tripStart(trip) != null)
        .toList()
      ..sort(_byStart);
    bool startsToday(Map<String, dynamic> trip) =>
        _dayInIndia(_tripStart(trip)!) == today;
    return notStarted.where(startsToday).firstOrNull ??
        notStarted.where(_wasDue).firstOrNull;
  }

  /// Not started, and its first day has passed.
  static bool _wasDue(Map<String, dynamic> trip) {
    final start = _tripStart(trip);
    return _notStarted(trip) &&
        start != null &&
        _dayInIndia(start).isBefore(_todayInIndia());
  }

  /// Every trip not started but the one on today's card, earliest first. Only later days were listed
  /// once, so a second trip due today showed nowhere.
  static List<Map<String, dynamic>> _otherTrips(
      List<Map<String, dynamic>> trips, Map<String, dynamic>? todays) {
    return trips
        .where((trip) =>
            _notStarted(trip) &&
            _tripStart(trip) != null &&
            trip["id"] != todays?["id"])
        .toList()
      ..sort(_byStart);
  }

  /// A trip whose carrier asked NaviG8r to cancel it still has shippers booked, so it stays listed, as on Trips.
  /// A past trip, with nothing booked, is not, as on Trips.
  static bool _notStarted(Map<String, dynamic> trip) =>
      (trip["status"] == "OPEN" && !_tripIsPast(trip)) ||
      trip["status"] == "FULL" ||
      trip["status"] == "CANCEL_REQUESTED";

  static int _byStart(Map<String, dynamic> a, Map<String, dynamic> b) =>
      _tripStart(a)!.compareTo(_tripStart(b)!);

  Widget _todayCard(Map<String, dynamic> trip) {
    final truck = _nonEmpty(trip["assignedTruckNumber"]);
    final accepted = _bookings
        ?.where((booking) =>
            booking["anchorTripId"] == trip["id"] &&
            _acceptedOrDelivered(booking))
        .length;
    // A booking not yet delivered (BOOKED) is a drop to come and, before the trip starts, a pickup too. Once the
    // trip is on the way its pickups may be done, and a booking says nothing of that, so only drops are counted.
    final notDelivered = _bookings
        ?.where((booking) =>
            booking["anchorTripId"] == trip["id"] && booking["status"] == "BOOKED")
        .toList();
    // A tester read "Pickups 5, in X" as a puzzle; this says "5 pickups, all in X" or "1 pickup in X". The
    // town is the bookings' own, named only when every one is there; the trip's From city may not be.
    String places(List<Map<String, dynamic>> bookings, String stop, String addressField) {
      final count = bookings.length;
      final counted = count == 1 ? "1 $stop" : "$count ${stop}s";
      final towns = [
        for (final booking in bookings)
          townOfAddress(booking[addressField]?.toString() ?? "")
      ];
      // "Chennai" and "chennai" are one town; the first is shown as it was written.
      final town = towns.first;
      final oneTown = town.isNotEmpty &&
          towns.every((other) => other.toLowerCase() == town.toLowerCase());
      if (!oneTown) return counted;
      return count == 1 ? "$counted in $town" : "$counted, all in $town";
    }

    Widget placesRow(String words) => Padding(
        padding: const EdgeInsets.symmetric(vertical: NvSpace.s2),
        child: Text(words, style: NvText.bodyStrong));
    final NvStatusLabel? status;
    if (trip["status"] == "IN_PROGRESS" ||
        trip["status"] == "CANCEL_REQUESTED") {
      status = _tripStatusLabel(trip);
    } else if (accepted != null && accepted > 0) {
      final onTrip = _bookings
          ?.where((booking) => booking["anchorTripId"] == trip["id"])
          .toList();
      final holds = onTrip == null
          ? const <EwayBillStartHold>[]
          : ewayBillStartHolds(trip, onTrip, now: currentTime());
      // Only the office accepts, so the driver has nothing to do here.
      status = holds.any(
              (hold) => hold.block == EwayBillStartBlock.waitingForAccept)
          ? const NvStatusLabel("Waiting for your office",
              tone: NvStatusTone.info)
          : holds.isNotEmpty
              ? const NvStatusLabel("Waiting for e-way bill",
                  tone: NvStatusTone.attention)
              : const NvStatusLabel("Ready to start",
                  tone: NvStatusTone.good);
    } else {
      status = null;
    }
    return Container(
      padding: const EdgeInsets.all(NvSpace.s4),
      decoration: BoxDecoration(
        color: NvColors.card,
        borderRadius: BorderRadius.circular(NvRadius.card),
        border: Border.all(color: NvColors.navy, width: 1.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: NvSpace.s2,
            runSpacing: NvSpace.s1,
            children: [
              Semantics(
                  header: true,
                  child: Text(_tripRoute(trip) ?? "Today's trip",
                      style: NvText.heading)),
              if (status != null) status,
            ],
          ),
          const SizedBox(height: NvSpace.s2),
          ..._factRows([
            if (truck != null)
              _factRow("Truck", portalTruckNumber(truck), identifier: true),
            if (notDelivered != null && notDelivered.isNotEmpty) ...[
              if (trip["status"] != "IN_PROGRESS")
                placesRow(places(notDelivered, "pickup", "pickupAddress")),
              placesRow(places(notDelivered, "drop", "dropAddress")),
            ],
          ]),
          const SizedBox(height: NvSpace.s4),
          NvButton(
              label: "Open today's trip",
              onPressed: () => _open(trip),
              forDriver: true,
              fullWidth: true),
        ],
      ),
    );
  }

  Widget _otherTripCard(Map<String, dynamic> trip) {
    final truck = _nonEmpty(trip["assignedTruckNumber"]);
    // A trip whose day has passed is not one that "leaves"; it says when it was due.
    final when = _wasDue(trip)
        ? "Was due ${formatDate(_tripStart(trip)!)}"
        : _tripLeaves(trip);
    final today = _todayInIndia();
    final firstDay = _dayInIndia(_tripStart(trip)!);
    final details = [
      if (firstDay == today)
        "Today"
      else if (firstDay == today.add(const Duration(days: 1)))
        "Tomorrow",
      if (when != null) when,
      if (truck != null) portalTruckNumber(truck),
    ];
    return NvListCard(
      title: _tripRoute(trip) ?? "Trip",
      status:
          trip["status"] == "CANCEL_REQUESTED" ? _tripStatusLabel(trip) : null,
      subtitle: details.isEmpty ? null : details.join(" · "),
      onOpen: () => _open(trip),
    );
  }

  @override
  Widget build(BuildContext context) {
    final today = _todayInIndia();
    final trips = _trips;
    final List<Widget> content;
    if (trips == null && _loading) {
      content = [
        Semantics(
            liveRegion: true,
            child: const Text("Loading trips.", style: NvText.caption)),
        const SizedBox(height: NvSpace.s2),
        const NvListLoadingCard(),
      ];
    } else if (_error != null || trips == null) {
      content = [
        NvListError(title: _error ?? "Could not load trips.", onRetry: _load)
      ];
    } else {
      final todays = _todaysTrip(trips);
      final others = _otherTrips(trips, todays);
      content = [
        if (todays != null)
          _todayCard(todays)
        else
          NvListEmpty(
              title: "No trip today.",
              help: others.isEmpty
                  ? "Your office gives you trips. They show here."
                  : "Your other trips are below."),
        if (others.isNotEmpty) ...[
          const SizedBox(height: NvSpace.s6),
          Semantics(
              header: true,
              child: const Text("Your other trips", style: NvText.heading)),
          const SizedBox(height: NvSpace.s3),
          for (final trip in others) ...[
            _otherTripCard(trip),
            const SizedBox(height: NvSpace.s3),
          ],
        ],
      ];
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
            NvSpace.gutter, 0, NvSpace.gutter, NvSpace.s6),
        children: [
          Row(children: [
            Expanded(
              child: Text(
                  "${_weekdayNames[today.weekday - 1]} ${formatDate(today)}",
                  style: NvText.body),
            ),
            NvRefreshButton(loading: _loading, onPressed: _load),
          ]),
          const SizedBox(height: NvSpace.s4),
          ...content,
        ],
      ),
    );
  }
}

class DriverShipmentDetailScreen extends StatefulWidget {
  const DriverShipmentDetailScreen({required this.shipmentId, super.key});
  final String shipmentId;

  @override
  State<DriverShipmentDetailScreen> createState() =>
      _DriverShipmentDetailScreenState();
}

/// The office sees the booking as numbered steps (ca-booking-*); a driver sees who, where and the e-way bill.
class _DriverShipmentDetailScreenState
    extends State<DriverShipmentDetailScreen> {
  Map<String, dynamic>? _shipment;
  Map<String, dynamic>? _trip;
  bool _accepting = false;
  bool _loadFailed = false;
  bool _loadNeverAnswered = false;
  bool _shipmentMissingFromList = false;
  bool _loading = false;
  // The timed check: no spinner on Refresh, which stays free to tap.
  bool _checkingQuietly = false;
  // Each request's number. A timed check can answer after a newer load; only the newest answer is used.
  int _newestBookingRequest = 0;
  int _newestTripRequest = 0;
  Timer? _poll;
  late final AppLifecycleListener _lifecycle;

  bool get _forDriver => DriverSession.carrierRole == "DRIVER";

  @override
  void initState() {
    super.initState();
    _load();
    // The shipper's changes (paying, the e-way bill, accepting delivery) show without a pull, every
    // 15 s as on the shipper's screen. A failed check keeps what is shown and says nothing.
    _poll = Timer.periodic(const Duration(seconds: 15), (_) {
      if (!appIsInBackground) _checkAgain();
    });
    _lifecycle = AppLifecycleListener(onShow: () {
      if (_poll?.isActive ?? false) _checkAgain();
    });
  }

  void _checkAgain() {
    final status = _shipment?["status"]?.toString() ?? "";
    if (status == "DELIVERED" || status == "FAILED_CARRIER_REFUNDED") {
      _poll?.cancel();
      return;
    }
    // The list has answered without this booking; asking again every 15 s cannot bring it back.
    if (_shipmentMissingFromList) return;
    if (!_loading && !_checkingQuietly && !_accepting) _checkQuietly();
  }

  Future<void> _checkQuietly() async {
    _checkingQuietly = true;
    try {
      await _loadBooking();
    } finally {
      _checkingQuietly = false;
    }
  }

  @override
  void dispose() {
    _poll?.cancel();
    _lifecycle.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _loading = true);
    try {
      await _loadBooking();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _accept() async {
    final shipment = _shipment;
    if (shipment == null) return;
    try {
      // Busy only once the request goes out, not while the office is choosing a truck.
      final sent = await acceptBooking(context, shipment,
          tripInWords: _tripInWords(_trip),
          tripCapacityKg: switch (_trip?["capacityKg"]) {
            final num kilograms => kilograms,
            _ => null,
          }, onSending: () {
        if (mounted) setState(() => _accepting = true);
      });
      if (!sent) return;
      await _load();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(_acceptedSentence(_shipment ?? shipment))));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(_acceptRefusalSentence(e))));
    } finally {
      if (mounted) setState(() => _accepting = false);
    }
  }

  Future<void> _loadBooking() async {
    final request = ++_newestBookingRequest;
    Map<String, dynamic>? found;
    try {
      final r =
          await api.get<Map<String, dynamic>>("/v1/pilot/carrier/shipments");
      final raw = r.data?["shipments"];
      if (raw is List) {
        for (final s in raw) {
          if (s is Map<String, dynamic> && s["id"] == widget.shipmentId) {
            found = s;
            break;
          }
        }
      }
    } catch (e) {
      if (mounted && request == _newestBookingRequest) {
        setState(() {
          _loadFailed = true;
          _loadNeverAnswered = serverNeverAnswered(e);
          _shipmentMissingFromList = false;
        });
      }
      return;
    }
    if (!mounted || request != _newestBookingRequest) return;
    if (found == null) {
      setState(() {
        _loadFailed = true;
        _loadNeverAnswered = false;
        _shipmentMissingFromList = true;
        // Otherwise a driver keeps a stale screen offering actions on a shipment that is no longer theirs.
        if (_forDriver) _shipment = null;
      });
      return;
    }
    setState(() {
      _shipment = found;
      _shipmentMissingFromList = false;
    });
    await _loadTrip(found);
  }

  Future<void> _loadTrip(Map<String, dynamic> shipment) async {
    final tripId = shipment["anchorTripId"];
    if (tripId is! String || tripId.isEmpty) return;
    final request = ++_newestTripRequest;
    try {
      final response =
          await api.get<Map<String, dynamic>>("/v1/pilot/anchor-trips/$tripId");
      final trip = response.data?["trip"];
      if (mounted && request == _newestTripRequest && trip is Map<String, dynamic>) {
        setState(() => _trip = trip);
      }
    } catch (_) {
      // The trip only adds its route, dates, room and progress; the booking reads without them.
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = _shipment;
    if (s == null && _loadFailed) {
      return Center(
          child: Padding(
        padding: const EdgeInsets.all(NvSpace.gutter),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(
              _shipmentMissingFromList && _forDriver
                  ? "This booking is no longer on your trip. Go back to Trips and tap Refresh."
                  : _loadNeverAnswered
                      ? "Could not load this booking. Check your connection and try again."
                      : "Could not load this booking.",
              style: NvText.body,
              textAlign: TextAlign.center),
          // A driver's retry would ask the same list, which has already answered without this shipment; the office
          // keeps its button as before.
          if (!_shipmentMissingFromList || !_forDriver)
            NvButton(
                label: "Try again",
                kind: NvButtonKind.quiet,
                onPressed: () {
                  setState(() => _loadFailed = false);
                  _load();
                }),
        ]),
      ));
    }
    if (s == null) {
      return const Center(child: CircularProgressIndicator());
    }
    return _forDriver ? _driverView(s) : _officeView(s);
  }

  /// A driver's view of one booking on their trip: who, where, the e-way bill, and the one thing to do now held
  /// at the bottom. Only the office accepts (owner decision, 3 Dec 2026), so a waiting booking has no button here.
  /// On a trip the office asked NaviG8r to cancel, the server refuses Confirm delivery, so it is off. No amounts.
  Widget _driverView(Map<String, dynamic> s) {
    final status = s["status"]?.toString() ?? "";
    final statusWords = _bookingStatus(s, _trip, onBookingScreen: true);
    final pickup = _nonEmpty(s["pickupAddress"]);
    final drop = _nonEmpty(s["dropAddress"]);
    final weight = _weightWords(s);
    // The driver did not ask and cannot withdraw, so this is not the office's sentence.
    const officeAskedToCancel = "Your office asked NaviG8r to cancel this trip.";
    final cancelRequested = _trip?["status"] == "CANCEL_REQUESTED";
    final Widget? action = switch (status) {
      // As on the office booking screen: only once the trip is on the road, or when the trip could not be read.
      // On a trip the office asked to cancel it stays, held, with the reason.
      "BOOKED"
          when AuthorizationSession.can("pod.upload") &&
              (_trip == null || _tripStarted(_trip) || cancelRequested) =>
        NvButton(
          label: "Confirm delivery",
          onPressed: cancelRequested ? null : _confirmDelivery,
          disabledReason: cancelRequested ? officeAskedToCancel : null,
          forDriver: true,
          fullWidth: true),
      "PENDING_CARRIER_ACCEPT" when cancelRequested =>
        const Text(officeAskedToCancel, style: NvText.body),
      _ => null,
    };
    return Column(children: [
      Expanded(
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(
                NvSpace.gutter, NvSpace.s4, NvSpace.gutter, NvSpace.s6),
            children: [
              Row(children: [
                Expanded(
                  child: Semantics(
                      header: true,
                      child: Text(_shipperName(s), style: NvText.title)),
                ),
                NvRefreshButton(loading: _loading, onPressed: _load),
              ]),
              if (statusWords != null) ...[
                const SizedBox(height: NvSpace.s2),
                Align(
                    alignment: Alignment.centerLeft,
                    child:
                        NvStatusLabel(statusWords.$1, tone: statusWords.$2)),
              ],
              const SizedBox(height: NvSpace.s2),
              ..._factRows([
                if (pickup != null) _factRow("Pickup", pickup),
                if (drop != null) _factRow("Drop", drop),
                if (weight != null) _factRow("Weight", weight),
              ]),
              const SizedBox(height: NvSpace.s4),
              NvSectionCard(title: "E-way bill", children: [
                const SizedBox(height: NvSpace.s2),
                EwayBillCarrierCard(shipment: s),
              ]),
              if (AuthorizationSession.can("conversation.read")) ...[
                const SizedBox(height: NvSpace.s4),
                NvButton(
                    label: "Messages",
                    kind: NvButtonKind.secondary,
                    forDriver: true,
                    fullWidth: true,
                    onPressed: () =>
                        openShipmentConversation(context, widget.shipmentId)),
              ],
            ],
          ),
        ),
      ),
      if (action != null) NvActionBar(child: action),
    ]);
  }

  Future<void> _confirmDelivery() async {
    final confirmed =
        await context.push<bool>("/driver/shipment/${widget.shipmentId}/pod");
    if (!mounted) return;
    if (confirmed == true) {
      // Owners only: dispatchers and drivers are not told about payments (ca-booking-dispatcher).
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(_seesPaymentAmounts
              ? "Delivery confirmed. NaviG8r releases your payment after it checks the delivery."
              : "Delivery confirmed.")));
    }
    // Confirming delivery changes the status, so the button must not stay on offer.
    _load();
  }

  Widget _officeView(Map<String, dynamic> s) {
    final status = s["status"]?.toString() ?? "";
    final delivered = status == "PENDING_RELEASE" || status == "DELIVERED";
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
            NvSpace.gutter, NvSpace.s4, NvSpace.gutter, NvSpace.s6),
        children: [
          _summaryCard(s),
          const SizedBox(height: NvSpace.s4),
          // A closed booking (left behind at the start, or failed and refunded) has no steps and no amount.
          if (_bookingClosed(s))
            const Text("This booking is closed.", style: NvText.body)
          else ...[
            NvStepList(
                steps: _officeSteps(s), listName: "Steps for this booking"),
            if (_seesPaymentAmounts)
              ..._paymentBlock(s)
            else if (delivered) ...[
              const SizedBox(height: NvSpace.s5),
              _nothingMoreForYou(status),
            ],
          ],
          if (AuthorizationSession.can("conversation.read")) ...[
            const SizedBox(height: NvSpace.s5),
            NvButton(
                label: "Messages",
                kind: NvButtonKind.secondary,
                fullWidth: true,
                onPressed: () =>
                    openShipmentConversation(context, widget.shipmentId)),
          ],
        ],
      ),
    );
  }

  /// "BOOKING" over the shipper, the status, and before acceptance the facts the office decides on.
  Widget _summaryCard(Map<String, dynamic> s) {
    final status = _bookingClosed(s)
        ? ("Closed", NvStatusTone.ended)
        : _bookingStatus(s, _trip, onBookingScreen: true);
    final statusLabel =
        status == null ? null : NvStatusLabel(status.$1, tone: status.$2);
    final pickup = s["pickupAddress"]?.toString() ?? "";
    final drop = s["dropAddress"]?.toString() ?? "";
    final weight = _weightWords(s);
    final List<Widget> details;
    if (s["status"] == "PENDING_CARRIER_ACCEPT") {
      final billKind = _ewayBillOf(s)?["kind"];
      final facts = [
        if (pickup.isNotEmpty) ("Pickup", pickup),
        if (drop.isNotEmpty) ("Drop", drop),
        if (weight != null) ("Weight", weight),
        if (billKind == "BILL")
          ("E-way bill", "Needed. ${_shipperName(s)} makes it."),
        if (billKind == "NOT_NEEDED")
          ("E-way bill", "Not needed (shipper said so)."),
      ];
      details = [
        if (statusLabel != null)
          Align(alignment: Alignment.centerLeft, child: statusLabel),
        for (final (index, (label, value)) in facts.indexed) ...[
          if (index > 0) const Divider(height: 1, color: NvColors.line),
          _factRow(label, value),
        ],
      ];
    } else {
      final leaves = _tripLeaves(_trip);
      final summary = [
        if (pickup.isNotEmpty && drop.isNotEmpty) "$pickup to $drop",
        if (weight != null) weight,
        if (leaves != null) leaves,
      ].join(" · ");
      details = [
        Wrap(
          spacing: NvSpace.s2,
          runSpacing: NvSpace.s1,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (statusLabel != null) statusLabel,
            if (summary.isNotEmpty) Text(summary, style: NvText.caption),
          ],
        ),
      ];
    }
    return Container(
      padding: const EdgeInsets.all(NvSpace.s4),
      decoration: BoxDecoration(
        color: NvColors.card,
        borderRadius: BorderRadius.circular(NvRadius.card),
        border: Border.all(color: NvColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Text("BOOKING", style: NvText.label),
          const SizedBox(height: NvSpace.s1),
          Row(children: [
            Expanded(
              child: Semantics(
                  header: true,
                  child: Text(_shipperName(s), style: NvText.title)),
            ),
            NvRefreshButton(loading: _loading, onPressed: _load),
          ]),
          const SizedBox(height: NvSpace.s2),
          ...details,
        ],
      ),
    );
  }

  List<NvStep> _officeSteps(Map<String, dynamic> s) {
    final status = s["status"]?.toString() ?? "";
    final pending = status == "PENDING_CARRIER_ACCEPT";
    final delivered = status == "PENDING_RELEASE" || status == "DELIVERED";
    final truck = s["assignedTruckNumber"];
    return [
      // Until the shipper pays, accepting is not the office's turn: the step waits on the shipper.
      if (pending && s["readyToAccept"] == false)
        NvStep(
            title: "Accept",
            who: _shipperName(s),
            state: NvStepState.waiting,
            panel: _acceptPanel())
      else if (pending)
        NvStep(
            title: _tripNamesTruck(s) ? "Accept" : "Accept and choose the truck",
            who: "You",
            state: NvStepState.yours,
            panel: _acceptPanel())
      else
        NvStep(
            title: truck is String && truck.isNotEmpty
                ? "Accepted with ${portalTruckNumber(truck)}"
                : "Accepted",
            state: NvStepState.done),
      _billStep(s, pending: pending, delivered: delivered),
      _tripStep(pending: pending, delivered: delivered),
      _deliveryStep(s, delivered: delivered),
      if (_seesPaymentAmounts)
        switch (status) {
          "DELIVERED" => const NvStep(
              title: "Delivery checked by NaviG8r",
              who: "NaviG8r",
              state: NvStepState.done),
          "PENDING_RELEASE" => const NvStep(
              title: "Waiting for NaviG8r to check the delivery",
              who: "NaviG8r",
              state: NvStepState.waiting),
          _ => const NvStep(
              title: "Delivery checked by NaviG8r",
              who: "NaviG8r",
              state: NvStepState.later),
        }
      // After delivery a dispatcher reads "Nothing more to do" instead of the payment step.
      else if (!delivered)
        const NvStep(
            title: "Delivery checked by NaviG8r",
            who: "NaviG8r",
            state: NvStepState.later),
    ];
  }

  /// ca-booking-new: the trip and the room it leaves, then Accept. There is no decline endpoint, so no Decline.
  Widget _acceptPanel() {
    final route = _tripRoute(_trip);
    final dates = _tripDates(_trip);
    final capacity = _trip?["capacityKg"];
    final reserved = _trip?["reservedKg"];
    // The server reserves a booking's weight when it is booked, so the room left already counts this one.
    final roomLeft =
        capacity is num && reserved is num ? capacity - reserved : null;
    final onTrip = route == null
        ? null
        : [
            dates == null
                ? "On your trip $route."
                : "Your $route trip leaves $dates.",
            if (roomLeft != null && roomLeft >= 0)
              "Capacity remaining after this: ${formatKg(roomLeft)}.",
          ].join(" ");
    final String? cannotAcceptReason;
    if (!DriverSession.complianceApproved) {
      cannotAcceptReason = "You can accept once NaviG8r approves your company.";
    } else if (!AuthorizationSession.can("carrier.offer_accept")) {
      cannotAcceptReason = "You cannot accept bookings. Ask the owner.";
    } else if (_trip?["status"] == "CANCEL_REQUESTED") {
      cannotAcceptReason = cancelRequestedAcceptSentence;
    } else if (tripAlreadyStarted(_trip)) {
      cannotAcceptReason = tripStartedAcceptSentence;
    } else if (_shipment?["readyToAccept"] == false) {
      cannotAcceptReason = "$_waitingForShipperWords.";
    } else {
      cannotAcceptReason = null;
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (onTrip != null) ...[
          Text(onTrip, style: NvText.body),
          const SizedBox(height: NvSpace.s3),
        ],
        NvButton(
          label: "Accept",
          loading: _accepting,
          loadingLabel: "Accepting",
          onPressed: cannotAcceptReason == null ? _accept : null,
          disabledReason: cannotAcceptReason,
          fullWidth: true,
        ),
      ],
    );
  }

  NvStep _billStep(Map<String, dynamic> s,
      {required bool pending, required bool delivered}) {
    const title = "Truck on the e-way bill";
    final shipper = _shipperName(s);
    if (pending) {
      return NvStep(title: title, who: shipper, state: NvStepState.later);
    }
    final bill = _ewayBillOf(s);
    final card = EwayBillCarrierCard(shipment: s);
    if (bill == null) {
      return NvStep(
          title: title,
          who: shipper,
          state: delivered ? NvStepState.later : NvStepState.waiting,
          panel: card);
    }
    if (bill["kind"] == "NOT_NEEDED") {
      return const NvStep(
          title: "E-way bill",
          who: "Not needed (shipper said so).",
          state: NvStepState.done);
    }
    if (_truckMissingFromBill(s)) {
      return NvStep(
          title: title, who: shipper, state: NvStepState.waiting, panel: card);
    }
    final check = bill["check"];
    final flagged = check is Map && check["result"] == "PROBLEM";
    final mismatch = ewayBillTruckMismatchSentence(s, bill,
            reader: TruckMismatchReader.carrierOffice) !=
        null;
    // Only the shipper can fix the bill; a wrong truck on the trip is the office's own to change.
    if ((flagged || mismatch) && !ewayBillIsClosed(s)) {
      return NvStep(
          title: title,
          who: flagged ? shipper : "You or $shipper",
          state: NvStepState.problem,
          panel: card);
    }
    final number = bill["billNumber"];
    final validUntil = bill["validUntilUtcMs"];
    final checked = check is Map && check["result"] == "FOUND";
    final validWords = validUntil is num
        ? () {
            final moment = DateTime.fromMillisecondsSinceEpoch(
                validUntil.toInt(),
                isUtc: true);
            return "valid until ${formatDate(moment)}, ${formatTimeIst(moment)}";
          }()
        : null;
    final who = [
      if (number is String && number.isNotEmpty) formatBillNumber(number),
      if (checked && validWords != null) validWords,
      if (!checked) ewayBillCheckLine(bill, forShipper: false),
    ];
    return NvStep(
        title: checked ? "E-way bill checked" : title,
        who: who.isEmpty ? null : who.join(" · "),
        state: NvStepState.done);
  }

  /// Assigning the driver and starting happen on the trip screen, so this step opens it.
  NvStep _tripStep({required bool pending, required bool delivered}) {
    const title = "Driver chosen and trip started";
    final trip = _trip;
    if (delivered || _tripStarted(trip)) {
      final driver = trip?["assignedDriverName"];
      final startedAt = trip?["startedAtUtcMs"];
      final moment = startedAt is num
          ? DateTime.fromMillisecondsSinceEpoch(startedAt.toInt(), isUtc: true)
          : null;
      final who = [
        if (driver is String && driver.isNotEmpty) driver,
        if (moment != null) "${formatDate(moment)}, ${formatTimeIst(moment)}",
      ];
      return NvStep(
          title: "Trip started",
          who: who.isEmpty ? null : who.join(" · "),
          state: NvStepState.done);
    }
    if (pending || trip == null) {
      return const NvStep(title: title, who: "You", state: NvStepState.later);
    }
    return NvStep(
      title: title,
      who: "You",
      state: NvStepState.yours,
      panel: NvButton(
          label: "Open trip",
          kind: NvButtonKind.secondary,
          fullWidth: true,
          onPressed: () async {
            await context.push("/driver/trip/${trip["id"]}/active");
            if (mounted) _load();
          }),
    );
  }

  /// Confirming opens the proof of delivery screen (photos, then notes). It is offered once the trip is on the
  /// road, or whenever the trip could not be read, since the server accepts it for any accepted booking. Once
  /// delivered, the step offers the photos.
  NvStep _deliveryStep(Map<String, dynamic> s, {required bool delivered}) {
    const title = "Confirm delivery";
    if (delivered) {
      final podAt = s["podAtUtcMs"];
      final moment = podAt is num
          ? DateTime.fromMillisecondsSinceEpoch(podAt.toInt(), isUtc: true)
          : null;
      final photoIds = podPhotoIds(s);
      return NvStep(
          title: "Delivery confirmed",
          who: moment == null
              ? null
              : "${formatDate(moment)}, ${formatTimeIst(moment)}",
          state: NvStepState.done,
          panel: photoIds.isEmpty
              ? null
              : PodPhotosButton(
                  shipmentId: widget.shipmentId, photoIds: photoIds),
          panelAlwaysShown: photoIds.isNotEmpty);
    }
    final driver = _trip?["assignedDriverName"];
    final who = driver is String && driver.isNotEmpty
        ? "You or $driver"
        : "You or your driver";
    final canConfirm = s["status"] == "BOOKED" &&
        AuthorizationSession.can("pod.upload") &&
        (_trip == null || _tripStarted(_trip));
    if (!canConfirm) {
      return NvStep(title: title, who: who, state: NvStepState.later);
    }
    return NvStep(
      title: title,
      who: who,
      state: NvStepState.yours,
      panel: NvButton(
          label: "Confirm delivery",
          onPressed: _confirmDelivery,
          fullWidth: true),
    );
  }

  /// ca-booking-owner: "You receive" and the carrier's own amount, the only amount the carrier API sends. Never
  /// the shipper's price or NaviG8r's cut, nor anything to work them out from (owner hard rule, 21 Oct 2026).
  List<Widget> _paymentBlock(Map<String, dynamic> s) {
    final awaitingRelease = s["status"] == "PENDING_RELEASE";
    final amount = s["netToCarrierPaise"];
    if (!awaitingRelease && amount is! num) return const [];
    return [
      const SizedBox(height: NvSpace.s5),
      Container(
        padding: const EdgeInsets.all(NvSpace.s4),
        decoration: BoxDecoration(
          color: NvColors.card,
          borderRadius: BorderRadius.circular(NvRadius.card),
          border: Border.all(color: NvColors.line),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (amount is num)
              Text("You receive ${formatRupees(amount)}",
                  style: NvText.bodyStrong),
            if (awaitingRelease && amount is num)
              const SizedBox(height: NvSpace.s3),
            if (awaitingRelease)
              const Text(
                  "NaviG8r releases your payment after it checks the delivery.",
                  style: NvText.body),
          ],
        ),
      ),
      const SizedBox(height: NvSpace.s2),
      const Text("Only owners see this.", style: NvText.caption),
    ];
  }

  /// ca-booking-dispatcher: delivered, and no amounts.
  Widget _nothingMoreForYou(String status) => Container(
        padding: const EdgeInsets.all(NvSpace.s4),
        decoration: BoxDecoration(
          color: NvColors.sunken,
          borderRadius: BorderRadius.circular(NvRadius.card),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text("Nothing more to do.",
                style: NvText.bodyStrong),
            if (status == "PENDING_RELEASE") ...[
              const SizedBox(height: NvSpace.s1),
              const Text(
                  "NaviG8r checks the delivery.",
                  style: NvText.body),
            ],
          ],
        ),
      );
}

String? _nonEmpty(Object? value) =>
    value is String && value.isNotEmpty ? value : null;

enum _TripGroup { open, inTransit, done }

/// An open trip with nothing booked whose last leaving day has passed, by the server's India date: shippers can
/// no longer book it, so it sits with Done. A trip with bookings stays where it was, since it still has to run.
bool _tripIsPast(Map<String, dynamic>? trip) {
  final reserved = trip?["reservedKg"];
  return trip?["status"] == "OPEN" &&
      trip?["leaveWindowEnded"] == true &&
      (reserved is num ? reserved : 0) == 0;
}

_TripGroup? _tripGroup(Map<String, dynamic> trip) => _tripIsPast(trip)
    ? _TripGroup.done
    : switch (trip["status"]) {
        "OPEN" || "FULL" || "CANCEL_REQUESTED" => _TripGroup.open,
        "IN_PROGRESS" => _TripGroup.inTransit,
        "COMPLETED" || "CANCELLED" => _TripGroup.done,
        _ => null,
      };

/// The status word for a trip, or null for a status the app has no word for (never the code itself).
NvStatusLabel? _tripStatusLabel(Map<String, dynamic>? trip) =>
    switch (trip?["status"]) {
      "OPEN" when _tripIsPast(trip) =>
        const NvStatusLabel("Past", tone: NvStatusTone.ended),
      "OPEN" => const NvStatusLabel("Open", tone: NvStatusTone.good),
      "FULL" => const NvStatusLabel("Full", tone: NvStatusTone.ended),
      "IN_PROGRESS" =>
        const NvStatusLabel("On the way", tone: NvStatusTone.info),
      "COMPLETED" => const NvStatusLabel("Done", tone: NvStatusTone.ended),
      "CANCEL_REQUESTED" =>
        const NvStatusLabel("Cancel requested", tone: NvStatusTone.attention),
      "CANCELLED" => const NvStatusLabel("Cancelled", tone: NvStatusTone.ended),
      _ => null,
    };

/// Kilograms the trip can still take, or null when the trip does not say its capacity.
num? _roomLeftKg(Map<String, dynamic>? trip) {
  final capacity = trip?["capacityKg"];
  if (capacity is! num) return null;
  final reserved = trip?["reservedKg"];
  final room = capacity - (reserved is num ? reserved : 0);
  return room < 0 ? 0 : room;
}

/// "Medium truck", or null for a size the app has no word for.
String? _truckSizeWords(Object? size) =>
    const ["SMALL", "MEDIUM", "LARGE"].contains(size)
        ? vehicleClassLabel(size as String)
        : null;

/// ca-trips: the carrier's trips under Open, In transit and Done. A card opens its trip; Start is on the trip
/// screen only, behind a confirm sheet, since a slip on the list once started trips.
class DriverLoadsScreen extends StatefulWidget {
  const DriverLoadsScreen({super.key});

  @override
  State<DriverLoadsScreen> createState() => _DriverLoadsScreenState();
}

class _DriverLoadsScreenState extends State<DriverLoadsScreen> {
  List<Map<String, dynamic>> _trips = [];
  // Null when the bookings could not load: the cards then leave the count out rather than show 0.
  Map<String, int>? _bookingCounts;
  // The trips with an accepted booking; null, like the counts, when the bookings could not load.
  Set<String>? _tripsWithAcceptedBooking;
  // The trips with a paid booking waiting to be accepted; null, like the counts, when the bookings could not load.
  Set<String>? _tripsWaitingForAccept;
  bool _loading = false;
  bool _loaded = false;
  String? _error;
  _TripGroup _shown = _TripGroup.open;
  GoRouter? _router;
  bool _wasShown = false;
  // A load already running may have started before the trip was added, so it runs once more after.
  bool _reloadWhenDone = false;
  // Matches the town a trip leaves from or goes to.
  final _townWords = TextEditingController();
  bool _showPast = false;

  @override
  void initState() {
    super.initState();
    _townWords.addListener(_townWordsChanged);
    _load();
  }

  // Add trip opens over this screen and, once the trip is added, goes back to /driver/loads. That keeps
  // this screen as it was under the form, so it loads again whenever it is the top page again.
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final router = GoRouter.maybeOf(context);
    if (router == _router) return;
    _router?.routerDelegate.removeListener(_routeChanged);
    _router = router?..routerDelegate.addListener(_routeChanged);
    _wasShown = _shownNow;
  }

  // The top page, not the address: a pushed page leaves the address as it was.
  bool get _shownNow =>
      _router?.routerDelegate.currentConfiguration.lastOrNull
          ?.matchedLocation ==
      "/driver/loads";

  void _routeChanged() {
    final shown = _shownNow;
    if (shown && !_wasShown) {
      if (_loading) {
        _reloadWhenDone = true;
      } else {
        _load();
      }
    }
    _wasShown = shown;
  }

  void _townWordsChanged() => setState(() {});

  @override
  void dispose() {
    _router?.routerDelegate.removeListener(_routeChanged);
    _townWords.dispose();
    super.dispose();
  }

  bool _matchesTownWords(Map<String, dynamic> trip) {
    final words = _townWords.text.trim().toLowerCase();
    if (words.isEmpty) return true;
    return [trip["originCity"], trip["destCity"]]
        .any((town) => town is String && town.toLowerCase().contains(words));
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await DriverSession.refresh();
      final response =
          await api.get<Map<String, dynamic>>("/v1/pilot/anchor-trips");
      final raw = response.data?["trips"];
      final trips = raw is List
          ? raw.whereType<Map<String, dynamic>>().toList()
          : <Map<String, dynamic>>[];
      // Newest first, as before.
      trips.sort((a, b) {
        final first = a["createdAtUtcMs"];
        final second = b["createdAtUtcMs"];
        return first is num && second is num ? second.compareTo(first) : 0;
      });
      final bookings = await _bookingsByTrip();
      if (mounted) {
        setState(() {
          _trips = trips;
          _bookingCounts = bookings?.counts;
          _tripsWithAcceptedBooking = bookings?.withAccepted;
          _tripsWaitingForAccept = bookings?.waitingForAccept;
          _loaded = true;
        });
        _announceCount(context, trips.length, "trip");
      }
    } catch (e) {
      if (mounted) setState(() => _error = _listLoadFailedWords("trips", e));
    } finally {
      if (mounted) setState(() => _loading = false);
      if (mounted && _reloadWhenDone) {
        _reloadWhenDone = false;
        _load();
      }
    }
  }

  static Future<
      ({
        Map<String, int> counts,
        Set<String> withAccepted,
        Set<String> waitingForAccept
      })?> _bookingsByTrip() async {
    try {
      final response =
          await api.get<Map<String, dynamic>>("/v1/pilot/carrier/shipments");
      final raw = response.data?["shipments"];
      if (raw is! List) return null;
      final counts = <String, int>{};
      final withAccepted = <String>{};
      final waitingForAccept = <String>{};
      for (final booking in raw.whereType<Map<String, dynamic>>()) {
        final tripId = booking["anchorTripId"];
        final status = booking["status"];
        // A booking the shipper has not paid for is left out of the count, as on Home's tasks; the Bookings tab
        // and the trip screen still list it.
        if (tripId is! String ||
            !_bookingStatusesShown.contains(status) ||
            (status == "PENDING_CARRIER_ACCEPT" &&
                booking["readyToAccept"] == false)) {
          continue;
        }
        counts[tripId] = (counts[tripId] ?? 0) + 1;
        if (status != "PENDING_CARRIER_ACCEPT") {
          withAccepted.add(tripId);
        } else if (booking["readyToAccept"] == true) {
          waitingForAccept.add(tripId);
        }
      }
      return (
        counts: counts,
        withAccepted: withAccepted,
        waitingForAccept: waitingForAccept
      );
    } catch (_) {
      return null;
    }
  }

  Future<void> _open(Map<String, dynamic> trip) async {
    await context.push("/driver/trip/${trip["id"]}/active");
    // Assigning or starting there moves the trip between groups. Coming back may have started a load already.
    if (mounted && !_loading) _load();
  }

  String? _truckAndDriverWords(Map<String, dynamic> trip) {
    final truck = _nonEmpty(trip["assignedTruckNumber"]);
    final driver = _nonEmpty(trip["assignedDriverName"]);
    if (truck != null) {
      return "${portalTruckNumber(truck)} · ${driver ?? "No driver yet"}";
    }
    // Only while the loaded bookings show none accepted on the trip, and never to a driver, who cannot choose a
    // truck. Bookings that did not load say nothing either way, so the line is left out.
    final withAccepted = _tripsWithAcceptedBooking;
    if (_tripGroup(trip) == _TripGroup.open &&
        DriverSession.carrierRole != "DRIVER" &&
        withAccepted != null &&
        !withAccepted.contains(trip["id"])) {
      return "You choose the truck when you accept the first booking";
    }
    return driver;
  }

  /// A trip with a paid booking waiting says who accepts it, as the trip's bookings say when this login may
  /// accept. A trip whose office asked NaviG8r to cancel it cannot take a booking, so it keeps Cancel requested.
  NvStatusLabel? _cardStatus(Map<String, dynamic> trip) {
    final waiting = _tripsWaitingForAccept?.contains(trip["id"]) ?? false;
    if (waiting && (trip["status"] == "OPEN" || trip["status"] == "FULL")) {
      if (DriverSession.carrierRole == "DRIVER") {
        return const NvStatusLabel("Waiting for your office",
            tone: NvStatusTone.info);
      }
      if (AuthorizationSession.can("carrier.offer_accept") &&
          DriverSession.complianceApproved) {
        return const NvStatusLabel("Waiting for you",
            tone: NvStatusTone.attention);
      }
    }
    return _tripStatusLabel(trip);
  }

  Widget _card(Map<String, dynamic> trip) {
    final status = _cardStatus(trip);
    final dates = _tripDates(trip);
    final room = _roomLeftKg(trip);
    final counts = _bookingCounts;
    return NvListCard(
      title: _tripRoute(trip) ?? "Trip",
      status: status,
      facts: [
        if (dates != null) NvFact("Leaves", dates),
        if (room != null)
          NvFact("Capacity remaining", room == 0 ? "None" : formatKg(room)),
        if (counts != null) NvFact("Bookings", "${counts[trip["id"]] ?? 0}"),
      ],
      footnote: _truckAndDriverWords(trip),
      onOpen: () => _open(trip),
    );
  }

  Widget _empty({required bool pastHidden}) => switch (_shown) {
        _ when _townWords.text.trim().isNotEmpty => const NvListEmpty(
            title: "No trips match these towns.",
            help: "Check the town name, or look under another group."),
        _TripGroup.done when pastHidden => const NvListEmpty(
            title: "No finished trips yet.",
            help: "Past trips are hidden. Turn on Show past trips to see them."),
        _TripGroup.open => NvListEmpty(
            title: "No open trips.",
            help: AuthorizationSession.can("trip.publish") &&
                    DriverSession.carrierRole != "DRIVER"
                ? "Shippers can book it once you add it."
                : null),
        _TripGroup.inTransit => const NvListEmpty(title: "No trips on the way."),
        _TripGroup.done => const NvListEmpty(title: "No finished trips yet."),
      };

  @override
  Widget build(BuildContext context) {
    final inGroup =
        _trips.where((trip) => _tripGroup(trip) == _shown).toList();
    final pastHidden = !_showPast && inGroup.any(_tripIsPast);
    final shown = inGroup
        .where((trip) => _showPast || !_tripIsPast(trip))
        .where(_matchesTownWords)
        .toList();
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
            NvSpace.gutter, 0, NvSpace.gutter, NvSpace.s6),
        children: [
          if (AuthorizationSession.can("trip.publish") &&
              DriverSession.carrierRole != "DRIVER") ...[
            Align(
              alignment: Alignment.centerLeft,
              child: NvButton(
                  label: "Add trip",
                  kind: NvButtonKind.secondary,
                  onPressed: () => context.push("/driver/publish")),
            ),
            const SizedBox(height: NvSpace.s3),
          ],
          NvChoiceChips<_TripGroup>(
            options: const [
              NvChoice(_TripGroup.open, "Open"),
              NvChoice(_TripGroup.inTransit, "On the way"),
              NvChoice(_TripGroup.done, "Done"),
            ],
            selected: _shown,
            onChanged: (group) => setState(() => _shown = group),
            trailing: NvRefreshButton(loading: _loading, onPressed: _load),
          ),
          const SizedBox(height: NvSpace.s4),
          if (_trips.isNotEmpty) ...[
            NvField(
              label: "Search towns",
              hint: "From or to, for example Chennai",
              controller: _townWords,
              textCapitalization: TextCapitalization.words,
            ),
            if (_shown == _TripGroup.done)
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text("Show past trips", style: NvText.body),
                subtitle: const Text(
                    "Open trips whose last leaving day passed with nothing booked.",
                    style: NvText.caption),
                value: _showPast,
                onChanged: (show) => setState(() => _showPast = show),
              ),
            const SizedBox(height: NvSpace.s3),
          ],
          if (_loading && !_loaded) ...[
            Semantics(
                liveRegion: true,
                child: const Text("Loading trips.", style: NvText.caption)),
            const SizedBox(height: NvSpace.s2),
            const NvListLoadingCard(),
          ] else if (_error != null)
            NvListError(title: _error!, onRetry: _load)
          // The server shows a driver only their own trips, so for a driver none at all means none assigned yet.
          else if (_trips.isEmpty && DriverSession.carrierRole == "DRIVER")
            const UnassignedDriverNotice()
          else if (shown.isEmpty)
            _empty(pastHidden: pastHidden),
          for (final trip in shown) ...[
            _card(trip),
            const SizedBox(height: NvSpace.s3),
          ],
        ],
      ),
    );
  }
}

class DriverTrackScreen extends StatefulWidget {
  const DriverTrackScreen({super.key});

  @override
  State<DriverTrackScreen> createState() => _DriverTrackScreenState();
}

class _DriverTrackScreenState extends State<DriverTrackScreen> {
  List<Map<String, dynamic>> _trips = [];
  bool _loading = false;
  String? _error;

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await api.get<Map<String, dynamic>>("/v1/pilot/anchor-trips");
      final raw = r.data?["trips"];
      final list = <Map<String, dynamic>>[];
      if (raw is List) {
        for (final item in raw) {
          if (item is Map<String, dynamic> &&
              (item["reservedKg"] as num? ?? 0) > 0 &&
              item["status"]?.toString() == "IN_PROGRESS") {
            list.add(item);
          }
        }
      }
      if (!mounted) return;
      setState(() => _trips = list);
    } catch (e) {
      if (mounted) setState(() => _error = plainErrorSentence(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  Widget build(BuildContext context) {
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
            NvSpace.gutter, 0, NvSpace.gutter, NvSpace.s6),
        children: [
          const Text(
              "Trips on the way with bookings. Open one to see it on the map.",
              style: NvText.body),
          const SizedBox(height: NvSpace.s4),
          if (_error != null) ...[
            NvMessage(_error!, tone: NvMessageTone.problem),
            const SizedBox(height: NvSpace.s3),
          ],
          if (_loading && _trips.isEmpty) const NvListLoadingCard(),
          for (final trip in _trips) ...[
            NvListCard(
              title: _tripRoute(trip) ?? "Trip",
              status: _tripStatusLabel(trip),
              footnote: trip["reservedKg"] is num
                  ? "${formatKg(trip["reservedKg"] as num)} booked"
                  : null,
              onOpen: () => context.push("/driver/trip/${trip["id"]}/active"),
            ),
            const SizedBox(height: NvSpace.s3),
          ],
        ],
      ),
    );
  }
}

/// ca-profile: the company's transporter ID, trucks, drivers, bank details (owner only) and team; the office signs
/// out from the account menu under the header. dr-profile: a driver sees who they are, Sign out and their truck.
class DriverProfileScreen extends StatefulWidget {
  const DriverProfileScreen({super.key});

  @override
  State<DriverProfileScreen> createState() => _DriverProfileScreenState();
}

class _DriverProfileScreenState extends State<DriverProfileScreen> {
  bool _loaded = false;
  List<Map<String, dynamic>> _fleetTrucks = [];
  List<Map<String, dynamic>> _fleetDrivers = [];
  bool _fleetLoaded = false;

  // Holding trip.assign is what makes a login the carrier office, and what lets it read the fleet.
  bool get _office => AuthorizationSession.can("trip.assign");

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    await DriverSession.refresh();
    if (!mounted) return;
    var fleetLoaded = false;
    var trucks = <Map<String, dynamic>>[];
    var drivers = <Map<String, dynamic>>[];
    if (_office) {
      try {
        final response =
            await api.get<Map<String, dynamic>>("/v1/pilot/carrier/fleet");
        final rawTrucks = response.data?["vehicles"];
        final rawDrivers = response.data?["drivers"];
        trucks = rawTrucks is List
            ? rawTrucks.whereType<Map<String, dynamic>>().toList()
            : trucks;
        drivers = rawDrivers is List
            ? rawDrivers.whereType<Map<String, dynamic>>().toList()
            : drivers;
        fleetLoaded = true;
      } catch (_) {
        // The page reads without the fleet: the person's own truck still shows.
      }
    }
    if (!mounted) return;
    setState(() {
      _fleetTrucks = trucks;
      _fleetDrivers = drivers;
      _fleetLoaded = fleetLoaded;
      _loaded = true;
    });
  }

  Future<void> _editOwnTruck() async {
    final saved = await showNvSheet<bool>(
        context: context, builder: (_) => const _TruckSheet());
    if (saved == true && mounted) await _load();
  }

  /// One truck: its number in the mono face, then its size and capacity, such as "Medium truck · 10,000 kg".
  /// Only the person's own truck opens, because the one truck the app can change is their own
  /// (PATCH /v1/pilot/me/vehicle).
  Widget _truckRow(String registration, Object? size, Object? capacityKg,
      {VoidCallback? onOpen}) {
    final caption = [
      _truckSizeWords(size),
      if (capacityKg is num && capacityKg > 0) formatKg(capacityKg),
    ].whereType<String>().join(" · ");
    final row = ConstrainedBox(
      constraints: const BoxConstraints(minHeight: NvSpace.targetMin),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: NvSpace.s2),
        child: Row(children: [
          Expanded(
            child:
                Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(portalTruckNumber(registration),
                  style: NvText.id.copyWith(fontWeight: FontWeight.w600)),
              if (caption.isNotEmpty) Text(caption, style: NvText.caption),
            ]),
          ),
          if (onOpen != null)
            const ExcludeSemantics(
                child: Icon(Icons.chevron_right, color: NvColors.slate)),
        ]),
      ),
    );
    if (onOpen == null) return MergeSemantics(child: row);
    return MergeSemantics(
        child: Semantics(
            button: true, child: InkWell(onTap: onOpen, child: row)));
  }

  Widget _trucks() {
    final ownId = DriverSession.vehicleId;
    final ownRegistration = DriverSession.vehicleRegistrationNumber;
    final rows = <Widget>[];
    if (_fleetLoaded) {
      for (final truck in _fleetTrucks) {
        final registration = _nonEmpty(truck["registrationNumber"]);
        if (registration == null) continue;
        final own = ownId != null && truck["id"] == ownId;
        rows.add(_truckRow(
            registration, truck["vehicleClass"], truck["capacityKg"],
            onOpen: own ? _editOwnTruck : null));
      }
    } else if (ownRegistration != null && ownRegistration.isNotEmpty) {
      rows.add(_truckRow(ownRegistration, DriverSession.vehicleClass,
          DriverSession.vehicleCapacityKg,
          onOpen: _editOwnTruck));
    }
    // A failed fleet load shows no count and no "no trucks", which would read as an empty fleet.
    final fleetFailed = _office && !_fleetLoaded;
    return NvSectionCard(
      title: !_office
          ? "Your truck"
          : fleetFailed
              ? "Trucks"
              : "Trucks (${rows.length})",
      children: [
        const SizedBox(height: NvSpace.s2),
        if (rows.isEmpty && !fleetFailed)
          if (DriverSession.canInviteDrivers) ...[
            const Text("You have no trucks yet.", style: NvText.body),
            const Text("To add a truck, add its driver with Add driver.",
                style: NvText.caption),
          ] else
            // Only someone who can add drivers can add a truck, so the next step is to ask. Drivers say office.
            Text(
                DriverSession.carrierRole == "DRIVER"
                    ? "No truck yet. Ask your office to add your truck."
                    : "No truck yet. Ask your owner to add your truck.",
                style: NvText.body),
        for (final (index, row) in rows.indexed) ...[
          if (index > 0) const Divider(height: 1, color: NvColors.line),
          row,
        ],
        if (fleetFailed) _fleetLoadFailed("Could not load your trucks."),
      ],
    );
  }

  Widget _fleetLoadFailed(String sentence) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const SizedBox(height: NvSpace.s2),
          Text(sentence, style: NvText.caption),
          NvButton(
              label: "Try again", kind: NvButtonKind.quiet, onPressed: _load),
        ],
      );

  Widget _drivers() {
    final names = _fleetDrivers
        .map((driver) => _nonEmpty(driver["displayName"]))
        .whereType<String>()
        .toList();
    return NvSectionCard(
      title: _fleetLoaded ? "Drivers (${names.length})" : "Drivers",
      action: DriverSession.canInviteDrivers
          ? NvButton(
              label: "Add driver",
              kind: NvButtonKind.secondary,
              onPressed: () => context.push("/driver/fleet"))
          : null,
      children: [
        if (_fleetLoaded) ...[
          const SizedBox(height: NvSpace.s2),
          Text(names.isEmpty ? "No drivers yet." : names.join(" · "),
              style: NvText.body),
        ] else
          _fleetLoadFailed("Could not load your drivers."),
      ],
    );
  }

  Widget _bankDetails() {
    // The status says whether the owner has sent bank details for review (approvalStatusInWords).
    final sent = const {"SUBMITTED", "APPROVED", "REJECTED"}
        .contains(DriverSession.kycStatus);
    return NvSectionCard(
      title: "Bank details",
      action: NvButton(
          label: sent ? "Change bank details" : "Add bank details",
          kind: NvButtonKind.secondary,
          onPressed: () => context.push("/driver/payout-setup")),
      children: [
        const SizedBox(height: NvSpace.s2),
        Align(
          alignment: Alignment.centerLeft,
          child: NvButton(
              label: "Earnings and payments",
              kind: NvButtonKind.quiet,
              onPressed: () => context.push("/driver/earnings")),
        ),
      ],
    );
  }

  Widget _team() => NvSectionCard(
        title: "Team",
        action: NvButton(
            label: "Invite",
            kind: NvButtonKind.secondary,
            onPressed: () => context.push("/driver/fleet")),
        children: const [
          SizedBox(height: NvSpace.s2),
          Text(
              "Dispatchers accept bookings and choose drivers. They do not see payments.",
              style: NvText.caption),
        ],
      );

  /// dr-profile: who the driver is signed in as. No bank, earnings or payouts.
  Widget _aboutYou(String? phone) {
    final name = _nonEmpty(DriverSession.userFullName);
    final company = _nonEmpty(DriverSession.carrierOrgName);
    final role = _nonEmpty(DriverSession.carrierRole);
    return Container(
      padding: const EdgeInsets.symmetric(
          horizontal: NvSpace.s4, vertical: NvSpace.s2),
      decoration: BoxDecoration(
        color: NvColors.card,
        borderRadius: BorderRadius.circular(NvRadius.card),
        border: Border.all(color: NvColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: _factRows([
          if (name != null) _factRow("Name", name),
          if (phone != null && phone.isNotEmpty)
            _factRow("Phone", formatPhone(phone)),
          if (company != null) _factRow("Company", company),
          if (role != null) _factRow("Role", carrierMemberRoleLabel(role)),
        ]),
      ),
    );
  }

  /// The same sign-out as the account menu, as a row the mockup puts on a driver's Profile.
  Widget _signOutRow() => Material(
        color: NvColors.card,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(NvRadius.card),
          side: const BorderSide(color: NvColors.line),
        ),
        clipBehavior: Clip.antiAlias,
        child: MergeSemantics(
          child: Semantics(
            button: true,
            child: InkWell(
              onTap: () async {
                // Taken before signing out, which rebuilds this screen under a new key.
                final router = GoRouter.of(context);
                await AuthorizationSession.signOut();
                router.go("/");
              },
              child: ConstrainedBox(
                constraints:
                    const BoxConstraints(minHeight: NvSpace.targetDriver),
                child: const Padding(
                  padding: EdgeInsets.symmetric(horizontal: NvSpace.s4),
                  child: Row(children: [
                    ExcludeSemantics(
                        child: Icon(Icons.logout, color: NvColors.slate)),
                    SizedBox(width: NvSpace.s4),
                    Expanded(child: Text("Sign out", style: NvText.bodyStrong)),
                  ]),
                ),
              ),
            ),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    if (!_loaded) {
      return const Center(child: CircularProgressIndicator());
    }
    final phone = DriverSession.userPhone;
    const gap = SizedBox(height: NvSpace.s4);
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
            NvSpace.gutter, 0, NvSpace.gutter, NvSpace.s6),
        children: [
          if (_office) ...[
            if (DriverSession.complianceApproved)
              const Align(
                alignment: Alignment.centerLeft,
                child: NvStatusLabel("Approved by NaviG8r",
                    tone: NvStatusTone.good),
              ),
            gap,
            const TransporterIdSection(),
            gap,
            _trucks(),
            gap,
            _drivers(),
            // Owners only: dispatchers and drivers never see bank details or payments (spec: ca-profile).
            if (_seesPaymentAmounts) ...[gap, _bankDetails()],
            if (DriverSession.canInviteDrivers) ...[gap, _team()],
            if (seesLoadBoard()) ...[gap, const LoadAlertsSwitch()],
          ] else ...[
            _aboutYou(phone),
            gap,
            _signOutRow(),
            gap,
            _trucks(),
            gap,
            // Drivers have no Publish tab; this was, and stays, their way to it.
            Align(
              alignment: Alignment.centerLeft,
              child: NvButton(
                  label: "Add a trip",
                  kind: NvButtonKind.secondary,
                  onPressed: () => context.go("/driver/publish")),
            ),
            gap,
            const Text(
                "Your office gives you trips. Ask them if one is wrong.",
                style: NvText.caption),
          ],
        ],
      ),
    );
  }
}

/// ca-vehicle-sheet: the person's own truck. The size is a choice, not a typed code. Removing a truck is not
/// offered: the API has no way to do it.
class _TruckSheet extends StatefulWidget {
  const _TruckSheet();

  @override
  State<_TruckSheet> createState() => _TruckSheetState();
}

class _TruckSheetState extends State<_TruckSheet> {
  final _registration =
      TextEditingController(text: DriverSession.vehicleRegistrationNumber ?? "");
  // The saved size, so the sheet shows the truck as it is.
  String? _size = const ["SMALL", "MEDIUM", "LARGE"]
          .contains(DriverSession.vehicleClass)
      ? DriverSession.vehicleClass
      : null;
  final _capacity = TextEditingController(text: switch (DriverSession.vehicleCapacityKg) {
    null => "",
    // The box takes no full stop, so a capacity saved with part of a kilogram shows the whole kilograms.
    final kg => weightBoxText(kg.floor()),
  });
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _registration.dispose();
    _capacity.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final registration = _registration.text.trim();
    final capacity = typedWeightKg(_capacity.text);
    final size = _size;
    final String? problem;
    if (registration.isEmpty) {
      problem = "Enter the registration number.";
    } else if (size == null) {
      problem = _chooseTruckSizeSentence;
    } else if (capacity == null || capacity <= 0) {
      problem = "Enter the capacity in kg.";
    } else {
      problem = null;
    }
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await api.patch<Map<String, dynamic>>(
        "/v1/pilot/me/vehicle",
        data: {
          "vehicleRegistrationNumber": registration,
          "vehicleClass": size,
          "vehicleCapacityKg": capacity,
        },
      );
      if (!mounted) return;
      closeNvSheetAfterSuccess<bool>(context,
          announcement: "Truck saved.", result: true);
    } catch (e) {
      if (mounted) {
        setState(() {
          _saving = false;
          _error = ewayBillErrorSentence(e);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => NvSheet(
        title: "Truck",
        errorText: _error,
        choices: [
          NvField(
            label: "Registration number",
            controller: _registration,
            identifier: true,
            textCapitalization: TextCapitalization.characters,
            help:
                "Type it as on your registration certificate (RC). We remove the spaces for the e-way bill.",
          ),
          const SizedBox(height: NvSpace.s2),
          NvChoiceRows<String>(
            label: "Truck size",
            options: [
              for (final size in _truckSizes)
                NvChoice(size.value, size.label,
                    caption: PendingCopy.truckSizeGuide),
            ],
            selected: _size,
            onChanged: (size) => setState(() => _size = size),
          ),
          const SizedBox(height: NvSpace.s2),
          NvField(
            label: "Capacity",
            controller: _capacity,
            unit: "kg",
            keyboardType: TextInputType.number,
            inputFormatters: const [WeightDigitGrouping()],
          ),
        ],
        primaryLabel: "Save truck",
        onPrimary: _save,
        loading: _saving,
        loadingLabel: "Saving",
      );
}

/// What a driver reads when the office has given their trip to someone else since they opened it.
const _tripNoLongerAssignedSentence =
    "This trip is no longer yours. Go back to Trips and tap Refresh.";

/// While a trip is in transit and this screen is open, the driver's phone sends its position, and shippers see it.
const _locationSharedSentence =
    "Shippers see your location while this screen is open.";

/// In place of the sentence above when location is refused or switched off, so nothing is being sent.
const _locationOffSentence =
    "Location is off, so shippers cannot see the truck. Turn it on in your phone settings.";

/// The phone's answer when location is switched off, or refused when the app asks for a position.
bool _isLocationOffError(Object error) =>
    error is LocationServiceDisabledException ||
    error is PermissionDeniedException;

/// A 404 to a driver: the trip, or the shipment's trip, is no longer assigned to them.
bool _answeredTripNoLongerAssigned(Object error) =>
    DriverSession.carrierRole == "DRIVER" && serverAnsweredNotFound(error);

/// The sentence for a refused action: for a driver's 404 the trip sentence, otherwise the usual one.
String _driverRefusalSentence(Object error) =>
    _answeredTripNoLongerAssigned(error)
        ? _tripNoLongerAssignedSentence
        : plainErrorSentence(error);

class DriverActiveTripScreen extends StatefulWidget {
  const DriverActiveTripScreen({required this.tripId, super.key});
  final String tripId;

  @override
  State<DriverActiveTripScreen> createState() => _DriverActiveTripScreenState();
}

class _DriverActiveTripScreenState extends State<DriverActiveTripScreen> {
  Map<String, dynamic>? _trip;
  List<Map<String, dynamic>> _shipments = [];
  LatLng? _driverPos;
  StreamSubscription<Position>? _posSub;
  DateTime? _lastLocationPostAt;
  bool _postingLocation = false;
  LatLng? _geocodedOrigin;
  LatLng? _geocodedDest;
  String? _error;
  bool _loading = true;
  bool _starting = false;
  bool _completing = false;
  bool _tripNoLongerAssigned = false;
  bool _startingLocationSharing = false;
  bool _sharingStoppedOnThisPhone = false;
  bool _locationOff = false;
  bool _sendingLocationNow = false;
  // When Send my location now last reached the server, shown under the button.
  DateTime? _locationSentNowAt;
  // The bookings the server named when it refused Start for the e-way bills, kept until the bookings load again.
  List<EwayBillStartHold>? _serverStartHolds;
  // The reason each shipper was last reminded of from this screen, by shipment, and whether the server found no
  // shipper login that can get notices. A new reason brings Remind back; so does loading the screen again.
  final Map<String, ({EwayBillStartBlock block, bool noRecipient})> _remindedFor = {};
  // The shipments whose reminder is on its way.
  final Set<String> _remindingShipmentIds = {};
  // The stop the driver has just confirmed, shown at the top until the screen loads again (dr-done).
  Map<String, dynamic>? _justDelivered;
  Timer? _poll;
  // Each bookings request's number. The timed check can answer after a newer load; only the newest is used.
  int _newestBookingsRequest = 0;
  // The same for the trip: a load, a saved assignment or the timed check, newest wins.
  int _newestTripRequest = 0;
  // True while a timed check is out, so coming back to the app just before a tick sends one, not two.
  bool _checkingBookingsQuietly = false;
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    // The load starts location sharing when it finds the trip in progress.
    _load();
    _poll = Timer.periodic(const Duration(seconds: 15), (_) {
      if (!appIsInBackground) _checkAgain();
    });
    _lifecycle = AppLifecycleListener(onShow: () {
      if (_poll?.isActive ?? false) _checkAgain();
    });
  }

  void _checkAgain() {
    if (_trip?["status"]?.toString() == "COMPLETED") {
      _poll?.cancel();
      return;
    }
    _checkBookingsQuietly();
  }

  void _stopLocationSharing() {
    _posSub?.cancel();
    _posSub = null;
  }

  /// A running stream outlives the trip it started on, so each new copy of the trip is checked: an owner who was
  /// driving and gives the trip to another driver stops sending this phone's position at once.
  void _stopSharingIfNotInTheTruck() {
    if (_posSub == null || _phoneIsInTheTruck) return;
    _stopLocationSharing();
    setState(() => _sharingStoppedOnThisPhone = true);
  }

  /// The phone in the truck: a driver's, or an owner's who is the trip's driver. An office phone that
  /// opens a trip in transit is not where the truck is, so it never sends its position as the truck's.
  bool get _phoneIsInTheTruck {
    final driver = _nonEmpty(_trip?["assignedDriverUserId"]);
    return _forDriver ||
        (driver != null &&
            driver == AuthorizationSession.user?["id"]?.toString());
  }

  /// Location may be shared only while the trip on screen is in progress and still this person's to see.
  bool get _mayShareLocation =>
      mounted &&
      !_tripNoLongerAssigned &&
      _phoneIsInTheTruck &&
      _trip?["status"]?.toString() == "IN_PROGRESS";

  Future<void> _startLocation() async {
    // One attempt at a time: a load and Start load, or two loads, can both ask while an attempt waits on the phone.
    if (_posSub != null || _startingLocationSharing || !_mayShareLocation) {
      return;
    }
    _startingLocationSharing = true;
    try {
      if (!await _locationAllowed()) return;
      try {
        final p = await Geolocator.getCurrentPosition();
        if (mounted) setState(() => _driverPos = LatLng(p.latitude, p.longitude));
      } catch (error) {
        if (mounted && _isLocationOffError(error)) {
          setState(() => _locationOff = true);
        }
      }
      if (!_mayShareLocation) return;
      _posSub = Geolocator.getPositionStream(
        locationSettings: const LocationSettings(distanceFilter: 25),
      ).listen((p) {
        if (!mounted) return;
        setState(() {
          _driverPos = LatLng(p.latitude, p.longitude);
          _locationOff = false;
        });
        _maybePostLocation(p);
      }, onError: (Object error) {
        // Location switched off mid-trip arrives here; other errors leave the screen as it is. The stream is
        // stopped, so the next _startLocation (Send my location now, a reload, or the 15 s check once location is
        // back on) listens again.
        if (mounted && _isLocationOffError(error)) {
          _stopLocationSharing();
          setState(() => _locationOff = true);
        }
      });
    } finally {
      _startingLocationSharing = false;
    }
  }

  /// Location turned off mid-trip stops the stream, and nothing else starts it again. The 15 s check, which also
  /// runs when the app comes back, restarts it once the phone allows location and has it on, so the check never
  /// asks for permission and never flips the off sentence away and back while location stays off.
  Future<void> _restartLocationSharingIfStopped() async {
    if (_posSub != null || _startingLocationSharing || !_mayShareLocation) {
      return;
    }
    try {
      final permission = await Geolocator.checkPermission();
      if (permission != LocationPermission.whileInUse &&
          permission != LocationPermission.always) {
        return;
      }
      if (!await Geolocator.isLocationServiceEnabled()) return;
    } catch (_) {
      return;
    }
    // Not awaited, as in the load: finding the phone must not hold up the bookings check.
    _startLocation();
  }

  /// Asks for location if the phone has not been asked yet. When it is refused, the off sentence shows.
  /// False also when the trip stopped being this phone's to share while the phone answered.
  Future<bool> _locationAllowed() async {
    // Each answer can arrive after the trip was given away or finished, so a check follows each one.
    var perm = await Geolocator.checkPermission();
    if (!_mayShareLocation) return false;
    if (perm == LocationPermission.denied) {
      perm = await Geolocator.requestPermission();
    }
    if (!_mayShareLocation) return false;
    final allowed = perm != LocationPermission.denied &&
        perm != LocationPermission.deniedForever;
    setState(() => _locationOff = !allowed);
    return allowed;
  }

  /// Send my location now: one fresh position, sent at once without waiting out the 30 seconds between
  /// automatic sends. Foreground only, like the automatic sharing.
  Future<void> _sendLocationNow() async {
    setState(() => _sendingLocationNow = true);
    try {
      if (!await _locationAllowed()) return;
      final Position p;
      try {
        p = await Geolocator.getCurrentPosition();
      } catch (error) {
        if (!mounted) return;
        if (_isLocationOffError(error)) {
          setState(() => _locationOff = true);
        } else {
          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
              content: Text("Could not find where the phone is. Try again.")));
        }
        return;
      }
      if (!_mayShareLocation) return;
      setState(() => _driverPos = LatLng(p.latitude, p.longitude));
      await _postLocation(p);
      // The next automatic send waits 30 seconds from this one.
      _lastLocationPostAt = DateTime.now();
      if (!mounted) return;
      setState(() {
        _locationOff = false;
        _locationSentNowAt = currentTime();
      });
      // Location turned on since the screen loaded: automatic sharing starts now. It does nothing when running.
      _startLocation();
    } catch (e) {
      if (!mounted) return;
      if (_answeredTripNoLongerAssigned(e)) {
        // The reload's own 404 branch stops location sharing and leaves only the sentence on screen.
        await _load();
        return;
      }
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(plainErrorSentence(e))));
    } finally {
      if (mounted) setState(() => _sendingLocationNow = false);
    }
  }

  /// dr-confirm, then dr-done: back on the trip, the delivery just confirmed sits at the top and the next stop
  /// follows. A screen reader hears both at once (accessibility.md, "Confirm delivery").
  Future<void> _openPod(Map<String, dynamic> stop) async {
    final confirmed =
        await context.push<bool>("/driver/shipment/${stop["id"]}/pod");
    if (!mounted) return;
    await _load();
    if (!mounted) return;
    if (confirmed == true) {
      final place = _nonEmpty(stop["dropAddress"]);
      final next = _nextStop;
      final nextPlace = next == null ? null : _nonEmpty(next["dropAddress"]);
      setState(() => _justDelivered = _shipments.firstWhere(
          (shipment) => shipment["id"] == stop["id"],
          orElse: () => stop));
      SemanticsService.announce(
          [
            place == null ? "Delivery confirmed." : "Delivery confirmed at $place.",
            if (nextPlace != null) "Next stop: $nextPlace.",
          ].join(" "),
          Directionality.of(context));
    }
    if (_trip?["status"]?.toString() == "COMPLETED") {
      _stopLocationSharing();
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text("Trip complete. All deliveries confirmed.")));
    }
  }

  Future<void> _completeLoad() async {
    setState(() => _completing = true);
    try {
      final r = await api.post<Map<String, dynamic>>(
          "/v1/pilot/anchor-trips/${widget.tripId}/complete",
          data: {});
      final t = r.data?["trip"];
      if (!mounted) return;
      if (t is Map<String, dynamic>) setState(() => _trip = t);
      _stopLocationSharing();
      await _load();
      if (!mounted) return;
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text("Trip complete.")));
    } catch (e) {
      if (!mounted) return;
      if (_answeredTripNoLongerAssigned(e)) {
        // The reload's own 404 branch stops location sharing and leaves only the sentence on screen.
        await _load();
        return;
      }
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(plainErrorSentence(e))));
    } finally {
      if (mounted) setState(() => _completing = false);
    }
  }

  Future<void> _startTrip() async {
    setState(() => _starting = true);
    try {
      final r = await api.post<Map<String, dynamic>>(
          "/v1/pilot/anchor-trips/${widget.tripId}/start");
      final t = r.data?["trip"];
      if (!mounted) return;
      if (t is Map<String, dynamic>) {
        // A timed check sent before Start would answer with the trip not started yet.
        _newestTripRequest++;
        setState(() => _trip = t);
      }
      if (_posSub == null) await _startLocation();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(
          content: Text(
              "Trip started. Shippers are told their goods are on the way.")));
      // A booking still waiting and not paid for closes when the trip starts, so the list is asked again, after
      // sharing and the snackbar so a slow answer holds neither. A failed ask keeps the list shown.
      try {
        final ships = await _fetchTripBookings();
        if (mounted && ships != null) {
          setState(() {
            _shipments = ships;
            _serverStartHolds = null;
          });
        }
      } catch (_) {}
    } catch (e) {
      if (!mounted) return;
      if (_answeredTripNoLongerAssigned(e)) {
        // The reload's own 404 branch stops location sharing and leaves only the sentence on screen.
        await _load();
        return;
      }
      final notReady = ewayBillNotReadyHolds(e);
      if (notReady != null) {
        // A bill or the trip's truck changed since this screen loaded, so both load again. The server's answer
        // is shown after, since it is the one that decides.
        await _load();
        if (mounted) setState(() => _serverStartHolds = notReady);
        return;
      }
      ScaffoldMessenger.of(context)
          .showSnackBar(SnackBar(content: Text(plainErrorSentence(e))));
    } finally {
      if (mounted) setState(() => _starting = false);
    }
  }

  List<Map<String, dynamic>> get _acceptedBookings => _shipments
      .where((shipment) => shipment["status"] == "BOOKED")
      .toList();

  /// ca-start: nothing is sent until the sheet's Start trip, since a slip on the old list started trips.
  Future<void> _confirmStart() async {
    final trip = _trip;
    if (trip == null) return;
    final start = await showNvSheet<bool>(
        context: context,
        builder: (_) => _StartTripSheet(
            trip: trip,
            accepted: _acceptedBookings,
            waitingForShipper: _shipments.any((shipment) =>
                shipment["status"] == "PENDING_CARRIER_ACCEPT" &&
                shipment["readyToAccept"] == false)));
    if (!mounted || start != true) return;
    await _startTrip();
  }

  Future<void> _maybePostLocation(Position p) async {
    // A position already on its way when the trip was given away is not the truck's.
    if (_trip?["status"]?.toString() != "IN_PROGRESS" || !_phoneIsInTheTruck) {
      return;
    }
    final now = DateTime.now();
    if (_postingLocation ||
        (_lastLocationPostAt != null &&
            now.difference(_lastLocationPostAt!) <
                const Duration(seconds: 30))) {
      return;
    }
    // One send at a time: the time is kept only after a send succeeds, so a failed one is tried with the next position.
    _postingLocation = true;
    try {
      await _postLocation(p);
      _lastLocationPostAt = now;
    } catch (_) {
      // Best-effort; map still works locally if API is unreachable.
    } finally {
      _postingLocation = false;
    }
  }

  Future<void> _postLocation(Position p) => api.post<Map<String, dynamic>>(
        "/v1/pilot/anchor-trips/${widget.tripId}/location",
        data: {
          "lat": p.latitude,
          "lng": p.longitude,
          "accuracyM": p.accuracy,
          if (p.speed >= 0) "speedMps": p.speed,
          if (p.heading >= 0) "headingDeg": p.heading,
        },
      );

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _tripNoLongerAssigned = false;
      _justDelivered = null;
      _remindedFor.clear();
    });
    _newestTripRequest++;
    try {
      final r = await api
          .get<Map<String, dynamic>>("/v1/pilot/anchor-trips/${widget.tripId}");
      final t = r.data?["trip"];
      if (!mounted) return;
      setState(() => _trip = t is Map<String, dynamic> ? t : null);
      _stopSharingIfNotInTheTruck();
      // Also restarts sharing once the office gives the trip back. Not awaited, so a permission dialog never
      // holds up the load.
      if (_trip?["status"]?.toString() == "IN_PROGRESS") _startLocation();
    } catch (e) {
      if (!mounted) return;
      if (_answeredTripNoLongerAssigned(e)) {
        // Nothing on this trip is this driver's to see or share any more, its location included.
        _stopLocationSharing();
        setState(() {
          _tripNoLongerAssigned = true;
          _trip = null;
          _shipments = [];
          _geocodedOrigin = null;
          _geocodedDest = null;
          _loading = false;
        });
        return;
      }
      setState(() => _error = _listLoadFailedWords("this trip", e));
    }

    try {
      final ships = await _fetchTripBookings();
      if (mounted && ships != null) {
        setState(() {
          _shipments = ships;
          _serverStartHolds = null;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _shipments = [];
          _error ??= _listLoadFailedWords("the bookings on this trip", e);
        });
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
    if (mounted && _trip?["status"]?.toString() == "COMPLETED") {
      _stopLocationSharing();
    }
    // Only the driver's view has the map these places are for.
    if (_forDriver) await _geocodeTripCitiesIfNeeded();
  }

  /// Null when a newer request was sent while this one waited: its answer is older, so it is dropped.
  Future<List<Map<String, dynamic>>?> _fetchTripBookings() async {
    final request = ++_newestBookingsRequest;
    final sr = await api.get<Map<String, dynamic>>(
      "/v1/pilot/carrier/shipments",
      query: {"anchorTripId": widget.tripId},
    );
    if (request != _newestBookingsRequest) return null;
    final raw = sr.data?["shipments"];
    final ships = <Map<String, dynamic>>[];
    if (raw is List) {
      for (final s in raw) {
        if (s is Map<String, dynamic>) ships.add(s);
      }
    }
    return ships;
  }

  /// The 15 s check: the bookings, which the shippers change (a new booking, payment, the e-way
  /// bill), and the trip, whose truck another office phone can change. Not [_load], which blanks
  /// the screen to a spinner and clears the delivery just confirmed. A failed check keeps what is
  /// shown and says nothing. On the phone in the truck it also starts location sharing that is not running.
  Future<void> _checkBookingsQuietly() async {
    if (_loading ||
        _starting ||
        _completing ||
        _tripNoLongerAssigned ||
        _checkingBookingsQuietly) {
      return;
    }
    _checkingBookingsQuietly = true;
    // Each request in its own try, so a failed trip request still lets the bookings load.
    try {
      final tripRequest = ++_newestTripRequest;
      final r = await api
          .get<Map<String, dynamic>>("/v1/pilot/anchor-trips/${widget.tripId}");
      final t = r.data?["trip"];
      if (mounted &&
          !_loading &&
          tripRequest == _newestTripRequest &&
          t is Map<String, dynamic>) {
        final startedSinceShown = _trip?["status"] != "IN_PROGRESS" &&
            t["status"] == "IN_PROGRESS";
        setState(() => _trip = t);
        _stopSharingIfNotInTheTruck();
        // Started from another phone: sharing starts as the full load starts it.
        if (startedSinceShown) _startLocation();
      }
    } catch (_) {}
    await _restartLocationSharingIfStopped();
    try {
      final ships = await _fetchTripBookings();
      if (mounted && !_loading && ships != null) {
        setState(() {
          _shipments = ships;
          _serverStartHolds = null;
        });
      }
    } catch (_) {
    } finally {
      _checkingBookingsQuietly = false;
    }
  }

  bool get _forDriver => DriverSession.carrierRole == "DRIVER";

  bool get _hasActiveShipments => _shipments.any((s) {
        final st = s["status"]?.toString() ?? "";
        return st == "BOOKED" || st == "PENDING_CARRIER_ACCEPT";
      });

  Future<void> _geocodeTripCitiesIfNeeded() async {
    final trip = _trip;
    if (trip == null) return;
    // Each look-up is a paid call: only a city with no point yet is looked up, so Refresh, or a trip
    // whose other city has its point, pays for nothing it already has.
    if (kMapsApiKey.isEmpty) return;
    String? cityToFind(String pointField, String cityField, LatLng? found) {
      if (found != null || latLngFromGeoMap(trip, pointField) != null) return null;
      final city = trip[cityField]?.toString().trim() ?? "";
      return city.isEmpty ? null : city;
    }

    final originCity = cityToFind("origin", "originCity", _geocodedOrigin);
    final destCity = cityToFind("destination", "destCity", _geocodedDest);
    final o = originCity == null
        ? null
        : await GoogleGeocodingService.forwardAddress("$originCity, India");
    final d = destCity == null
        ? null
        : await GoogleGeocodingService.forwardAddress("$destCity, India");
    if (!mounted || (o == null && d == null)) return;
    setState(() {
      if (o != null && o.isOk) _geocodedOrigin = o.position;
      if (d != null && d.isOk) _geocodedDest = d.position;
    });
  }

  ({LatLng? laneStart, LatLng? laneEnd, LatLng? pickup, LatLng? drop})
      _resolvedMapPoints() {
    final trip = _trip;
    var laneStart = latLngFromGeoMap(trip, "origin") ?? _geocodedOrigin;
    var laneEnd = latLngFromGeoMap(trip, "destination") ?? _geocodedDest;
    LatLng? pickup;
    LatLng? drop;
    for (final s in _shipments) {
      pickup ??= latLngFromGeoMap(s, "pickup");
      drop ??= latLngFromGeoMap(s, "drop");
    }
    laneStart ??= pickup;
    laneEnd ??= drop;
    return (laneStart: laneStart, laneEnd: laneEnd, pickup: pickup, drop: drop);
  }

  @override
  void dispose() {
    _poll?.cancel();
    _lifecycle.dispose();
    _stopLocationSharing();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_tripNoLongerAssigned) {
      // Only the sentence; pulling down asks again, in case the office gives the trip back.
      return RefreshIndicator(
          onRefresh: _load,
          child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(NvSpace.gutter),
              children: const [
                NvMessage(_tripNoLongerAssignedSentence,
                    tone: NvMessageTone.problem),
              ]));
    }
    if (_loading) return const Center(child: CircularProgressIndicator());
    final trip = _trip;
    final canComplete = trip?["status"] == "IN_PROGRESS" &&
        _shipments.isNotEmpty &&
        !_hasActiveShipments;
    // The height this screen gets, which the approval banner above can make much less than the phone's.
    return LayoutBuilder(
        builder: (context, constraints) => _forDriver
            ? _driverView(trip,
                canComplete: canComplete, screenHeight: constraints.maxHeight)
            : _officeView(trip,
                canComplete: canComplete, screenHeight: constraints.maxHeight));
  }

  /// The first accepted booking not yet delivered, in the order the server lists them: the app has no stop order.
  Map<String, dynamic>? get _nextStop {
    for (final shipment in _shipments) {
      if (shipment["status"] == "BOOKED") return shipment;
    }
    return null;
  }

  /// dr-done: the stop just confirmed, its shipper and the time the server recorded. Not a live region: the
  /// confirmation is announced once, with the next stop, when the screen comes back.
  Widget _deliveredBanner(Map<String, dynamic> stop) {
    final podAt = stop["podAtUtcMs"];
    final details = [
      if (_nonEmpty(stop["dropAddress"]) != null) stop["dropAddress"] as String,
      _shipperName(stop),
      if (podAt is num)
        formatTimeIst(
            DateTime.fromMillisecondsSinceEpoch(podAt.toInt(), isUtc: true)),
    ].join(" · ");
    return Semantics(
      container: true,
      label: "Delivery confirmed. $details",
      child: ExcludeSemantics(
        child: NvMessage(details,
            title: "Delivery confirmed", tone: NvMessageTone.good),
      ),
    );
  }

  Widget _nextStopCard(Map<String, dynamic> stop) {
    final weight = _weightWords(stop);
    return Container(
      padding: const EdgeInsets.all(NvSpace.s4),
      decoration: BoxDecoration(
        color: NvColors.card,
        borderRadius: BorderRadius.circular(NvRadius.card),
        border: Border.all(color: NvColors.navy, width: 1.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
              header: true,
              child: const Text("NEXT STOP", style: NvText.label)),
          const SizedBox(height: NvSpace.s1),
          Text(_nonEmpty(stop["dropAddress"]) ?? _shipperName(stop),
              style: NvText.title),
          const SizedBox(height: NvSpace.s1),
          Text([_shipperName(stop), if (weight != null) weight].join(" · "),
              style: NvText.body),
          if (AuthorizationSession.can("pod.upload")) ...[
            const SizedBox(height: NvSpace.s4),
            NvButton(
                label: "I am here: confirm delivery",
                onPressed: () => _openPod(stop),
                forDriver: true,
                fullWidth: true),
          ],
        ],
      ),
    );
  }

  /// One stop under "All stops". It opens the booking, where a driver can confirm it.
  Widget _stopCard(Map<String, dynamic> stop, Map<String, dynamic>? trip) {
    final status = _bookingStatus(stop, trip);
    final weight = _weightWords(stop);
    return NvListCard(
      title: _nonEmpty(townOfAddress(stop["dropAddress"]?.toString() ?? "")) ??
          _shipperName(stop),
      subtitle: [_shipperName(stop), if (weight != null) weight].join(" · "),
      status: status == null
          ? null
          : NvStatusLabel(status.$1, tone: status.$2),
      onOpen: () async {
        await context.push("/driver/shipment/${stop["id"]}");
        if (mounted) await _load();
      },
    );
  }

  /// dr-trip: the route, its status and truck, the e-way bills one tap away, the next stop with its one button,
  /// then every stop; Start or Complete sits at the bottom. There is no Directions button and no "Drop 1 of 3":
  /// the app hands nothing to a maps app and has no stop order, so the map stays and stops keep the server's order.
  Widget _driverView(Map<String, dynamic>? trip,
      {required bool canComplete, required double screenHeight}) {
    final status = trip?["status"];
    final started = status == "IN_PROGRESS";
    final truck = _nonEmpty(trip?["assignedTruckNumber"]);
    final next = started ? _nextStop : null;
    final stops = _shipments
        .where((stop) => _bookingStatusesShown.contains(stop["status"]))
        .toList();
    final mayStart = trip != null &&
        (status == "OPEN" || status == "FULL") &&
        AuthorizationSession.can("load.status_update");
    final startBlocked = trip == null ? null : _startBlockedReason(trip);
    final NvStatusLabel? statusLabel = switch (status) {
      "IN_PROGRESS" =>
        const NvStatusLabel("On the way", tone: NvStatusTone.info),
      "COMPLETED" => const NvStatusLabel("Done", tone: NvStatusTone.ended),
      "OPEN" || "FULL"
          when _acceptedBookings.isNotEmpty && _bookingWaitsForAccept(trip!) =>
        // Only the office accepts, so the driver has nothing to do here.
        const NvStatusLabel("Waiting for your office", tone: NvStatusTone.info),
      "OPEN" || "FULL"
          when _acceptedBookings.isNotEmpty &&
              _ewayBillStartHolds(trip!).isNotEmpty =>
        const NvStatusLabel("Waiting for e-way bill",
            tone: NvStatusTone.attention),
      "OPEN" || "FULL"
          when _acceptedBookings.isNotEmpty && !_truckMissingForBills(trip!) =>
        const NvStatusLabel("Ready to start", tone: NvStatusTone.good),
      "CANCEL_REQUESTED" || "CANCELLED" => _tripStatusLabel(trip),
      _ => null,
    };
    final points = _resolvedMapPoints();
    final hasMap = points.laneStart != null ||
        points.laneEnd != null ||
        (started && _driverPos != null);
    const gap = SizedBox(height: NvSpace.s4);
    return Column(children: [
      Expanded(
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(
                NvSpace.gutter, NvSpace.s2, NvSpace.gutter, NvSpace.s6),
            children: [
              if (_error != null) ...[
                NvMessage(_error!, tone: NvMessageTone.problem),
                gap,
              ],
              if (_justDelivered != null) ...[
                _deliveredBanner(_justDelivered!),
                gap,
              ],
              Row(children: [
                Expanded(
                  child: Semantics(
                      header: true,
                      child: Text(_tripRoute(trip) ?? "Trip",
                          style: NvText.title)),
                ),
                NvRefreshButton(loading: _loading, onPressed: _load),
              ]),
              const SizedBox(height: NvSpace.s2),
              Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: NvSpace.s2,
                runSpacing: NvSpace.s1,
                children: [
                  if (statusLabel != null) statusLabel,
                  if (truck != null)
                    Text(portalTruckNumber(truck), style: NvText.id),
                ],
              ),
              if (trip != null) ...[
                gap,
                NvButton(
                    label: "Show e-way bills",
                    kind: NvButtonKind.secondary,
                    forDriver: true,
                    fullWidth: true,
                    onPressed: () => context
                        .push("/driver/trip/${widget.tripId}/eway-bills")),
              ],
              if (next != null) ...[gap, _nextStopCard(next)],
              if (status == "COMPLETED") ...[
                gap,
                const NvMessage(
                    "All delivered. Location sharing stopped.",
                    tone: NvMessageTone.good),
              ],
              if (canComplete) ...[
                gap,
                const NvMessage(
                    "All delivered. Complete the trip to stop sharing location.",
                    tone: NvMessageTone.info),
              ],
              if (started) ...[
                const SizedBox(height: NvSpace.s2),
                _locationSentence(),
                ..._sendLocationNowControls(),
              ],
              if (hasMap) ...[
                gap,
                NvMap(
                  map: activeTripMap(
                    laneStart: points.laneStart,
                    laneEnd: points.laneEnd,
                    driver: started ? _driverPos : null,
                    pickup: points.pickup,
                    drop: points.drop,
                  ),
                ),
              ],
              if (stops.isNotEmpty) ...[
                const SizedBox(height: NvSpace.s6),
                Semantics(
                    header: true,
                    child: const Text("All stops", style: NvText.heading)),
                const SizedBox(height: NvSpace.s3),
                for (final stop in stops) ...[
                  _stopCard(stop, trip),
                  const SizedBox(height: NvSpace.s3),
                ],
              ],
            ],
          ),
        ),
      ),
      if (mayStart)
        // Held to this screen, so the held-booking lines give way to the rest of the bar first.
        ConstrainedBox(
          constraints: BoxConstraints(maxHeight: screenHeight),
          child: NvActionBar(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ..._ewayBillStartBlockList(trip, screenHeight: screenHeight),
                NvButton(
                  label: "Start trip",
                  onPressed: startBlocked == null ? _confirmStart : null,
                  disabledReason: startBlocked,
                  loading: _starting,
                  loadingLabel: "Starting",
                  forDriver: true,
                  fullWidth: true,
                ),
              ],
            ),
          ),
        )
      else if (canComplete && AuthorizationSession.can("load.status_update"))
        NvActionBar(
          child: NvButton(
            label: "Complete trip",
            onPressed: _completeLoad,
            loading: _completing,
            loadingLabel: "Completing",
            forDriver: true,
            fullWidth: true,
          ),
        ),
    ]);
  }

  /// On the phone in the truck: that shippers see its location, or, when location is off, that they cannot.
  /// The off sentence is a live region, so a screen reader hears it after a tap on Send my location now.
  Widget _locationSentence() => _locationOff
      ? const NvMessage(_locationOffSentence, tone: NvMessageTone.attention)
      : const Text(_locationSharedSentence, style: NvText.caption);

  /// Under the location sentence on the phone in the truck: Send my location now, then, while location is on,
  /// the time of the last send. That is a live region, so a screen reader hears the answer to the tap.
  List<Widget> _sendLocationNowControls() => [
        const SizedBox(height: NvSpace.s2),
        NvButton(
          label: "Send my location now",
          kind: NvButtonKind.secondary,
          onPressed: _sendLocationNow,
          loading: _sendingLocationNow,
          loadingLabel: "Sending",
          forDriver: true,
          fullWidth: true,
        ),
        if (!_locationOff && _locationSentNowAt != null) ...[
          const SizedBox(height: NvSpace.s2),
          NvMessage("Location sent at ${formatTimeIst(_locationSentNowAt!)}",
              tone: NvMessageTone.good),
        ],
      ];

  /// Why the office cannot start the trip yet, or null when it can (copy.md, "Start (disabled)").
  String? _startBlockedReason(Map<String, dynamic> trip) {
    if (!DriverSession.complianceApproved) {
      return "NaviG8r has not approved your company yet.";
    }
    if (_acceptedBookings.isEmpty) {
      return _forDriver
          ? "Your office has not accepted a booking yet."
          : "Accept a booking on this trip first.";
    }
    // A driver only ever sees the trips they drive.
    if (!_forDriver && _nonEmpty(trip["assignedDriverUserId"]) == null) {
      return "Choose a driver first. Then start on loading day.";
    }
    // Before the e-way bills, as on the server: the carrier acts on these.
    if (_bookingWaitsForAccept(trip)) {
      return _forDriver
          ? "Waiting for your office to accept a booking."
          : "Waiting for you to accept a booking.";
    }
    // Before the e-way bills: with no truck, every bill with a truck reads as a different truck. A trip whose
    // bills are all marked not needed can start with no truck, as on the server.
    if (_truckMissingForBills(trip)) {
      return _forDriver
          ? "Your office has not chosen a truck yet."
          : "Choose a truck first.";
    }
    if (_ewayBillStartHolds(trip).isNotEmpty) {
      return "Waiting for e-way bill.";
    }
    return null;
  }

  StartGateReader get _startGateReader =>
      _forDriver ? StartGateReader.driver : StartGateReader.carrierOffice;

  List<EwayBillStartHold> _allEwayBillStartHolds(Map<String, dynamic> trip) =>
      _serverStartHolds ??
      ewayBillStartHolds(trip, _shipments, now: currentTime());

  /// A booking on the trip waits for the carrier to accept it, so the trip cannot start (owner, 23 Oct 2026).
  bool _bookingWaitsForAccept(Map<String, dynamic> trip) =>
      _allEwayBillStartHolds(trip)
          .any((hold) => hold.block == EwayBillStartBlock.waitingForAccept);

  /// The trip has no truck and a bill names one, so the truck is what holds the trip.
  bool _truckMissingForBills(Map<String, dynamic> trip) =>
      _nonEmpty(trip["assignedTruckNumber"]) == null &&
      _allEwayBillStartHolds(trip)
          .any((hold) => hold.block == EwayBillStartBlock.truckDiffers);

  /// Each accepted booking whose e-way bill is not final: the server's after it refused Start, else the same
  /// rule worked out here. A trip with no truck leaves out the different-truck ones; Choose a truck first says it.
  List<EwayBillStartHold> _ewayBillStartHolds(Map<String, dynamic> trip) {
    final holds = _allEwayBillStartHolds(trip);
    if (_nonEmpty(trip["assignedTruckNumber"]) != null) return holds;
    return [
      for (final hold in holds)
        if (hold.block != EwayBillStartBlock.truckDiffers) hold
    ];
  }

  /// Above Start trip, with one line under it saying who to contact. A live region, so a screen reader hears
  /// the lines that appear after a refused Start.
  List<Widget> _ewayBillStartBlockList(Map<String, dynamic> trip,
      {required double screenHeight}) {
    final holds = _ewayBillStartHolds(trip);
    if (holds.isEmpty) return const [];
    final footer = ewayBillStartBlockFooter(_startGateReader, holds);
    // Lines and the line under them take at most a quarter of this screen's height: at 200% text a few bookings'
    // lines pushed the bar taller than a 360 x 800 phone. The height is this screen's, not the phone's, since the
    // approval banner above can take a large part of the phone, and they are Flexible, so in a bar held to the
    // screen they shrink to the space the rest of the bar leaves. The lines scroll on their own, so who to contact
    // never scrolls out of sight; it gets up to half the quarter, and scrolls in its own box only past that.
    final maxHeight = screenHeight / 4;
    return [
      Flexible(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: maxHeight),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Flexible(
                child: SingleChildScrollView(
                  child: Semantics(
                    liveRegion: true,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        for (final hold in holds) ...[
                          Padding(
                            padding: const EdgeInsets.only(bottom: NvSpace.s1),
                            child: Text(
                                ewayBillStartBlockLine(hold,
                                    reader: _startGateReader),
                                style: NvText.body),
                          ),
                          if (_mayRemind(hold, trip)) _remindButton(hold),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
              if (footer != null)
                ConstrainedBox(
                  constraints: BoxConstraints(maxHeight: maxHeight / 2),
                  child: SingleChildScrollView(
                    child: Padding(
                      padding: const EdgeInsets.only(top: NvSpace.s1),
                      child: Text(footer, style: NvText.body),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
      const SizedBox(height: NvSpace.s2),
    ];
  }

  /// The office reminds a shipper; a driver calls the office instead. With no truck on the trip, a different
  /// truck is the office's to settle by choosing one, so the shipper is not reminded of it. A booking waiting to
  /// be accepted is the office's to accept, so there is nothing to remind the shipper of.
  bool _mayRemind(EwayBillStartHold hold, Map<String, dynamic> trip) =>
      !_forDriver &&
      AuthorizationSession.can("trip.assign") &&
      hold.shipmentId.isNotEmpty &&
      hold.block != EwayBillStartBlock.waitingForAccept &&
      !(hold.block == EwayBillStartBlock.truckDiffers &&
          _nonEmpty(trip["assignedTruckNumber"]) == null);

  /// Remind [Shipper], then Reminder sent until the reason changes or the screen loads again. The server sends
  /// nothing while a reminder for the same reason is unread or was sent in the last 6 hours, and answers
  /// sent: false, so that reads Reminder sent too. With no shipper login that can get notices, it says so instead.
  Widget _remindButton(EwayBillStartHold hold) {
    final last = _remindedFor[hold.shipmentId];
    final reminded = last?.block == hold.block;
    if (reminded && last!.noRecipient) {
      return Padding(
        padding: const EdgeInsets.only(bottom: NvSpace.s1),
        child: Text("No one at ${hold.shipperName} can get reminders.",
            style: NvText.body),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(bottom: NvSpace.s1),
      child: NvButton(
        label: "Remind ${hold.shipperName}",
        kind: NvButtonKind.quiet,
        onPressed: reminded ? null : () => _remindShipper(hold),
        successLabel: reminded ? "Reminder sent" : null,
        loading: _remindingShipmentIds.contains(hold.shipmentId),
        loadingLabel: "Sending",
      ),
    );
  }

  Future<void> _remindShipper(EwayBillStartHold hold) async {
    setState(() => _remindingShipmentIds.add(hold.shipmentId));
    try {
      final r = await api.post<Map<String, dynamic>>(
          "/v1/pilot/anchor-trips/${widget.tripId}/shipments/${hold.shipmentId}/eway-bill-reminder");
      final noRecipient =
          r.data?["sent"] == false && r.data?["why"] == "no_recipient";
      if (mounted) {
        setState(() => _remindedFor[hold.shipmentId] =
            (block: hold.block, noRecipient: noRecipient));
      }
    } catch (e) {
      if (!mounted) return;
      final changed = e is DioException && e.response?.statusCode == 409;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          content: Text(plainErrorSentence(
              e, changed ? "Nothing was sent. The trip loaded again." : null))));
      // The bill or the trip changed since this screen loaded, so the lines are loaded again.
      if (changed) await _load();
    } finally {
      if (mounted) setState(() => _remindingShipmentIds.remove(hold.shipmentId));
    }
  }

  Widget _tripSummary(Map<String, dynamic> trip) {
    final status = _tripStatusLabel(trip);
    final details = [
      if (_tripLeaves(trip) != null) _tripLeaves(trip)!,
      if (_truckSizeWords(trip["vehicleClass"]) != null)
        _truckSizeWords(trip["vehicleClass"])!,
    ];
    final room = _roomLeftKg(trip);
    final capacity = trip["capacityKg"];
    return Container(
      padding: const EdgeInsets.all(NvSpace.s4),
      decoration: BoxDecoration(
        color: NvColors.card,
        borderRadius: BorderRadius.circular(NvRadius.card),
        border: Border.all(color: NvColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text("TRIP", style: NvText.label),
          const SizedBox(height: NvSpace.s1),
          Row(children: [
            Expanded(
              child: Semantics(
                  header: true,
                  child:
                      Text(_tripRoute(trip) ?? "Trip", style: NvText.title)),
            ),
            NvRefreshButton(loading: _loading, onPressed: _load),
          ]),
          const SizedBox(height: NvSpace.s2),
          Wrap(
            spacing: NvSpace.s2,
            runSpacing: NvSpace.s1,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (status != null) status,
              if (details.isNotEmpty)
                Text(details.join(" · "), style: NvText.caption),
            ],
          ),
          if (room != null && capacity is num) ...[
            const SizedBox(height: NvSpace.s2),
            Text.rich(
              TextSpan(children: [
                TextSpan(
                    text: "Capacity remaining: ${formatKg(room)}",
                    style: NvText.bodyStrong),
                TextSpan(text: " of ${formatKg(capacity)}"),
              ]),
              style: NvText.body,
            ),
          ],
        ],
      ),
    );
  }

  Widget _bookingOnTrip(
      Map<String, dynamic> booking, Map<String, dynamic>? trip) {
    final status = _bookingStatus(booking, trip);
    final pickup = townOfAddress(booking["pickupAddress"]?.toString() ?? "");
    final drop = townOfAddress(booking["dropAddress"]?.toString() ?? "");
    final weight = _weightWords(booking);
    return NvListCard(
      title: [_shipperName(booking), if (weight != null) weight].join(" · "),
      subtitle: pickup.isEmpty || drop.isEmpty ? null : "$pickup to $drop",
      status: status == null
          ? null
          : NvStatusLabel(status.$1, tone: status.$2),
      onOpen: () async {
        await context.push("/driver/shipment/${booking["id"]}");
        if (mounted) await _load();
      },
    );
  }

  /// ca-trip: the trip, its truck and driver, its bookings, and Start (or Complete) held at the bottom so it is
  /// visible without scrolling. No map: on the office's phone the map's own dot is the office, not the truck.
  Widget _officeView(Map<String, dynamic>? trip,
      {required bool canComplete, required double screenHeight}) {
    final status = trip?["status"];
    final bookings = _shipments
        .where((booking) => _bookingStatusesShown.contains(booking["status"]))
        .toList();
    final mayStart = trip != null &&
        (status == "OPEN" || status == "FULL") &&
        AuthorizationSession.can("load.status_update");
    final startBlocked = trip == null ? null : _startBlockedReason(trip);
    const gap = SizedBox(height: NvSpace.s4);
    return Column(children: [
      Expanded(
        child: RefreshIndicator(
          onRefresh: _load,
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.fromLTRB(
                NvSpace.gutter, NvSpace.s2, NvSpace.gutter, NvSpace.s6),
            children: [
              if (_error != null) ...[
                NvMessage(_error!, tone: NvMessageTone.problem),
                gap,
              ],
              if (trip != null) ...[
                _tripSummary(trip),
                gap,
                TripAssignmentCard(
                  key: ValueKey(trip["id"]),
                  trip: trip,
                  tripInWords: _tripInWords(trip),
                  onAssigned: (saved) {
                    // A new truck may settle what the server last refused, so its lines go too.
                    _newestTripRequest++;
                    setState(() {
                      _trip = saved;
                      _serverStartHolds = null;
                    });
                    _stopSharingIfNotInTheTruck();
                    // Given back to this phone, it shares again as a reload would.
                    if (_phoneIsInTheTruck &&
                        saved["status"]?.toString() == "IN_PROGRESS") {
                      setState(() => _sharingStoppedOnThisPhone = false);
                      _startLocation();
                    }
                  },
                  onAddDriver: DriverSession.canInviteDrivers
                      ? () => context.push("/driver/fleet")
                      : null,
                ),
                gap,
              ],
              if (bookings.isNotEmpty) ...[
                Semantics(
                    header: true,
                    child: Text("Bookings on this trip (${bookings.length})",
                        style: NvText.heading)),
                const SizedBox(height: NvSpace.s3),
                for (final booking in bookings) ...[
                  _bookingOnTrip(booking, trip),
                  const SizedBox(height: NvSpace.s3),
                ],
              ],
              if (trip != null &&
                  const {"OPEN", "FULL", "CANCEL_REQUESTED", "CANCELLED"}
                      .contains(status)) ...[
                TripCancelCard(
                  key: ValueKey("cancel-${trip["id"]}"),
                  trip: trip,
                  hasBookings: _hasActiveShipments,
                  onChanged: (saved) {
                    // A timed check sent before the change would answer with the old status.
                    _newestTripRequest++;
                    setState(() => _trip = saved);
                  },
                  onReload: _load,
                ),
                gap,
              ],
              if (status == "COMPLETED")
                const NvMessage(
                    "All delivered. Location sharing stopped.",
                    tone: NvMessageTone.good),
              // An owner driving the trip shares this phone's location, and is told so as a driver is.
              if (status == "IN_PROGRESS" && _phoneIsInTheTruck) ...[
                _locationSentence(),
                ..._sendLocationNowControls(),
              ] else if (status == "IN_PROGRESS" && _sharingStoppedOnThisPhone)
                const NvMessage(
                    "You are no longer this trip's driver. Location sharing stopped.",
                    tone: NvMessageTone.info),
            ],
          ),
        ),
      ),
      if (mayStart)
        // Held to this screen, so the held-booking lines give way to the rest of the bar first.
        ConstrainedBox(
          constraints: BoxConstraints(maxHeight: screenHeight),
          child: NvActionBar(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (startBlocked != null) ...[
                  Semantics(
                      header: true,
                      child:
                          const Text("Start the trip", style: NvText.bodyStrong)),
                  const SizedBox(height: NvSpace.s2),
                ],
                ..._ewayBillStartBlockList(trip, screenHeight: screenHeight),
                NvButton(
                  label: "Start trip",
                  onPressed: startBlocked == null ? _confirmStart : null,
                  disabledReason: startBlocked,
                  loading: _starting,
                  loadingLabel: "Starting",
                  fullWidth: true,
                ),
              ],
            ),
          ),
        )
      else if (canComplete && AuthorizationSession.can("load.status_update"))
        NvActionBar(
          child: NvButton(
            label: "Complete trip",
            onPressed: _completeLoad,
            loading: _completing,
            loadingLabel: "Completing",
            fullWidth: true,
          ),
        ),
    ]);
  }
}

/// "Start [route] now?": what starting the trip takes on the road. It opens only once every e-way bill is final,
/// so it warns of none. Closes with true to start; the screen then starts the trip.
class _StartTripSheet extends StatelessWidget {
  const _StartTripSheet(
      {required this.trip,
      required this.accepted,
      required this.waitingForShipper});
  final Map<String, dynamic> trip;
  final List<Map<String, dynamic>> accepted;

  /// A booking on the trip still waits for its shipper to finish it; the server closes it at the start.
  final bool waitingForShipper;

  Widget _fact(String label, String value, {bool identifier = false}) =>
      MergeSemantics(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: NvSpace.s2),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: NvText.body.copyWith(color: NvColors.slate)),
            const SizedBox(width: NvSpace.s3),
            Expanded(
                child: Text(value,
                    textAlign: TextAlign.end,
                    style: identifier
                        ? NvText.id.copyWith(fontWeight: FontWeight.w600)
                        : NvText.bodyStrong)),
          ]),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final truck = _nonEmpty(trip["assignedTruckNumber"]);
    final totalKg = accepted
        .map((booking) => booking["weightKg"])
        .whereType<num>()
        .fold<num>(0, (sum, kg) => sum + kg);
    return NvSheet(
      title: "Start ${_tripRoute(trip) ?? "this trip"} now?",
      choices: [
        _fact("Truck", truck == null ? "Not chosen yet" : portalTruckNumber(truck),
            identifier: truck != null),
        const Divider(height: 1, color: NvColors.line),
        _fact("Driver", _nonEmpty(trip["assignedDriverName"]) ?? "Not chosen yet"),
        const Divider(height: 1, color: NvColors.line),
        _fact("Bookings", "${accepted.length} · ${formatKg(totalKg)}"),
      ],
      primaryLabel: "Start trip",
      onPrimary: () => Navigator.of(context).pop(true),
      cancelLabel: "Not yet",
      footer: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const Text("Starting tells each shipper their goods are on the way.",
            style: NvText.caption),
        if (waitingForShipper)
          const Text(
              "Bookings still waiting for the shipper close when you start.",
              style: NvText.caption),
      ]),
    );
  }
}

/// dr-confirm: which drop this is, photos of the signed note or the goods (one to three, each sent as it is taken),
/// the optional notes, then Confirm delivery at the bottom, held until a photo is sent, and held for good once the
/// delivery is confirmed. Closes with true once confirmed, and the screen underneath says so.
class DriverPodScreen extends StatefulWidget {
  const DriverPodScreen({required this.shipmentId, super.key});
  final String shipmentId;

  @override
  State<DriverPodScreen> createState() => _DriverPodScreenState();
}

class _DriverPodScreenState extends State<DriverPodScreen> {
  final _notes = TextEditingController();
  late final _photos =
      PodPhotoDraft(widget.shipmentId, refusalSentence: _driverRefusalSentence);
  // Null until found: the stop's place, shipper and weight only name the drop, so the screen works without them.
  Map<String, dynamic>? _shipment;
  // The photos already sent come with the shipment, so a failed load says so rather than showing none.
  bool _loadFailed = false;
  bool _busy = false;
  String? _error;

  bool get _forDriver => DriverSession.carrierRole == "DRIVER";

  @override
  void initState() {
    super.initState();
    _photos.addListener(_photosChanged);
    _loadShipment();
  }

  void _photosChanged() => setState(() {});

  @override
  void dispose() {
    _notes.dispose();
    _photos.removeListener(_photosChanged);
    _photos.dispose();
    super.dispose();
  }

  Future<void> _loadShipment() async {
    if (_loadFailed) setState(() => _loadFailed = false);
    try {
      final response =
          await api.get<Map<String, dynamic>>("/v1/pilot/carrier/shipments");
      final raw = response.data?["shipments"];
      if (raw is! List) return;
      for (final shipment in raw.whereType<Map<String, dynamic>>()) {
        if (shipment["id"] == widget.shipmentId) {
          if (!mounted) return;
          setState(() => _shipment = shipment);
          _photos.addAlreadySent(podPhotoIds(shipment));
          return;
        }
      }
    } catch (_) {
      if (mounted) setState(() => _loadFailed = true);
    }
  }

  Future<void> _confirm() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final notes = _notes.text.trim();
      await api.post<Map<String, dynamic>>(
        "/shipments/${widget.shipmentId}/driver-pod",
        data: notes.isEmpty ? {} : {"notes": notes},
      );
      if (!mounted) return;
      context.pop(true);
    } catch (e) {
      if (mounted) {
        setState(() => _error = serverNeverAnswered(e)
            ? "Could not confirm: no signal. Try again when you have one."
            : _driverRefusalSentence(e));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// What confirming leads to, for the office; null for a driver, whose heading already says it.
  /// Only the owner is told about the payment (ca-booking-owner).
  String? get _whatHappensNext {
    if (_seesPaymentAmounts) {
      return "NaviG8r releases your payment after it checks the delivery.";
    }
    if (AuthorizationSession.can("payment.read")) {
      return "NaviG8r checks the delivery.";
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final shipment = _shipment;
    final weight = shipment == null ? null : _weightWords(shipment);
    final drop = [
      if (shipment != null) ...[
        if (_nonEmpty(shipment["dropAddress"]) != null)
          shipment["dropAddress"] as String,
        _shipperName(shipment),
        if (weight != null) weight,
      ],
    ];
    // Confirmed already, from another phone or an earlier visit: the server takes delivery only of a BOOKED one.
    final alreadyConfirmed = shipment != null && shipment["status"] != "BOOKED";
    return Column(children: [
      Expanded(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
              NvSpace.gutter, 0, NvSpace.gutter, NvSpace.s6),
          children: [
            if (_loadFailed) ...[
              const Text(
                  "Could not load this delivery. Check your connection, then try again.",
                  style: NvText.body),
              NvButton(
                  label: "Try again",
                  kind: NvButtonKind.quiet,
                  onPressed: _loadShipment,
                  forDriver: _forDriver),
              const SizedBox(height: NvSpace.s4),
            ],
            if (drop.isNotEmpty) ...[
              Text(drop.join(" · "), style: NvText.body),
              const SizedBox(height: NvSpace.s4),
            ],
            NvSectionCard(
              title: "Photo of the signed note or goods",
              children: [
                PodPhotoCapture(
                    draft: _photos,
                    forDriver: _forDriver,
                    confirmingDelivery: _busy)
              ],
            ),
            const SizedBox(height: NvSpace.s4),
            NvSectionCard(
              title: "Confirm the goods are handed over",
              children: [
                const SizedBox(height: NvSpace.s2),
                if (_whatHappensNext case final next?) ...[
                  Text(next, style: NvText.body),
                  const SizedBox(height: NvSpace.s2),
                ],
                Text(
                    "${shipment == null ? "The shipper" : _shipperName(shipment)}, your company and NaviG8r see the photos.",
                    style: NvText.body),
                const SizedBox(height: NvSpace.s3),
                NvField(label: "Notes", optional: true, controller: _notes),
              ],
            ),
          ],
        ),
      ),
      NvActionBar(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            if (_error != null) ...[
              NvMessage(_error!, tone: NvMessageTone.problem),
              const SizedBox(height: NvSpace.s3),
            ],
            NvButton(
              label: "Confirm delivery",
              onPressed: alreadyConfirmed ||
                      _photos.photos.isEmpty ||
                      _photos.sending
                  ? null
                  : _confirm,
              disabledReason: alreadyConfirmed
                  ? "Delivery already confirmed."
                  : _photos.sending
                      ? "Wait for the photo to finish sending."
                      : _photos.photos.isEmpty
                          ? "Add a photo first."
                          : null,
              loading: _busy,
              loadingLabel: "Confirming",
              forDriver: _forDriver,
              fullWidth: true,
            ),
          ],
        ),
      ),
    ]);
  }
}

/// dr-ewb: the e-way bill of each booking on the truck, with its number large enough to read out at a check post.
/// The mockup's "Drop 1" and "Call [carrier]" are not here: the app has no stop order and no office phone number,
/// so each bill names its drop place instead, and a missing truck says to call the office without a button.
class DriverTripEwayBillsScreen extends StatefulWidget {
  const DriverTripEwayBillsScreen({required this.tripId, super.key});
  final String tripId;

  @override
  State<DriverTripEwayBillsScreen> createState() =>
      _DriverTripEwayBillsScreenState();
}

class _DriverTripEwayBillsScreenState extends State<DriverTripEwayBillsScreen> {
  Map<String, dynamic>? _trip;
  List<Map<String, dynamic>>? _bookings;
  String? _error;
  bool _tripNoLongerAssigned = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _error = null;
      _tripNoLongerAssigned = false;
    });
    try {
      final tripResponse = await api
          .get<Map<String, dynamic>>("/v1/pilot/anchor-trips/${widget.tripId}");
      final shipments = await api.get<Map<String, dynamic>>(
          "/v1/pilot/carrier/shipments",
          query: {"anchorTripId": widget.tripId});
      final trip = tripResponse.data?["trip"];
      final raw = shipments.data?["shipments"];
      if (!mounted) return;
      setState(() {
        _trip = trip is Map<String, dynamic> ? trip : null;
        _bookings = raw is List
            ? raw
                .whereType<Map<String, dynamic>>()
                .where((booking) => booking["status"] == "BOOKED")
                .toList()
            : [];
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _tripNoLongerAssigned = _answeredTripNoLongerAssigned(e);
        _error = _listLoadFailedWords("the e-way bills", e);
      });
    }
  }

  /// What is wrong with this bill for the truck on the road, or null when nothing is.
  String? _problem(Map<String, dynamic> booking, Map<String, dynamic> bill) {
    final onBill = bill["truckNumber"];
    if (onBill is! String || onBill.isEmpty) {
      return "Your truck is not on this bill yet. Call your office.";
    }
    final mismatch = ewayBillTruckMismatchSentence(booking, bill,
        reader: TruckMismatchReader.driver);
    if (mismatch != null) return mismatch;
    final check = bill["check"];
    if (check is Map && check["result"] == "PROBLEM") {
      return ewayBillCheckLine(bill, forShipper: false);
    }
    final validUntil = bill["validUntilUtcMs"];
    if (validUntil is num &&
        validUntil.toInt() <= currentTime().millisecondsSinceEpoch) {
      return "Valid-until time has passed. Call your office.";
    }
    return null;
  }

  Widget _billCard(Map<String, dynamic> booking) {
    final shipper = _shipperName(booking);
    final drop =
        _nonEmpty(townOfAddress(booking["dropAddress"]?.toString() ?? ""));
    final bill = _ewayBillOf(booking);
    final List<Widget> details;
    String? problem;
    if (bill == null) {
      details = [
        Text("$shipper has not added an e-way bill or said none is needed.",
            style: NvText.body)
      ];
    } else if (bill["kind"] == "NOT_NEEDED") {
      details = const [
        Text("Not needed (shipper said so).", style: NvText.body)
      ];
    } else {
      final number = _nonEmpty(bill["billNumber"]);
      final validUntil = bill["validUntilUtcMs"];
      final moment = validUntil is num
          ? DateTime.fromMillisecondsSinceEpoch(validUntil.toInt(),
              isUtc: true)
          : null;
      problem = _problem(booking, bill);
      details = [
        if (number != null)
          SelectableText(formatBillNumber(number), style: NvText.idDisplay),
        if (moment != null)
          Text.rich(
              TextSpan(children: [
                const TextSpan(text: "Valid until "),
                TextSpan(
                    text: "${formatDate(moment)}, ${formatTimeIst(moment)}",
                    style: NvText.bodyStrong),
              ]),
              style: NvText.body),
      ];
    }
    return Semantics(
      container: true,
      explicitChildNodes: true,
      label: "E-way bill for $shipper",
      child: Container(
        padding: const EdgeInsets.all(NvSpace.s4),
        decoration: BoxDecoration(
          color: NvColors.card,
          borderRadius: BorderRadius.circular(NvRadius.card),
          border: Border.all(
              color: problem == null ? NvColors.line : NvColors.problem,
              width: problem == null ? 1 : 1.5),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(shipper.toUpperCase(), style: NvText.label),
            if (drop != null) Text(drop, style: NvText.caption),
            const SizedBox(height: NvSpace.s2),
            ...details,
            if (problem != null) ...[
              const SizedBox(height: NvSpace.s3),
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const ExcludeSemantics(
                    child: Icon(Icons.error_outline,
                        size: 20, color: NvColors.problem)),
                const SizedBox(width: NvSpace.s2),
                Expanded(
                    child: Text(problem,
                        style: NvText.bodyStrong
                            .copyWith(color: NvColors.problem))),
              ]),
            ],
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final bookings = _bookings;
    final truck = _nonEmpty(_trip?["assignedTruckNumber"]);
    final List<Widget> content;
    if (_tripNoLongerAssigned) {
      content = const [
        NvMessage(_tripNoLongerAssignedSentence, tone: NvMessageTone.problem)
      ];
    } else if (_error != null) {
      content = [NvListError(title: _error!, onRetry: _load)];
    } else if (bookings == null) {
      content = [
        Semantics(
            liveRegion: true,
            child: const Text("Loading the e-way bills.",
                style: NvText.caption)),
        const SizedBox(height: NvSpace.s2),
        const NvListLoadingCard(),
      ];
    } else if (bookings.isEmpty) {
      content = const [NvListEmpty(title: "No e-way bills on this trip yet.")];
    } else {
      content = [
        for (final booking in bookings) ...[
          _billCard(booking),
          const SizedBox(height: NvSpace.s3),
        ],
      ];
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(
            NvSpace.gutter, NvSpace.s2, NvSpace.gutter, NvSpace.s6),
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: NvSpace.s3,
            runSpacing: NvSpace.s1,
            children: [
              Semantics(
                  header: true,
                  child: const Text("E-way bills", style: NvText.title)),
              if (truck != null)
                Text.rich(TextSpan(children: [
                  const TextSpan(text: "Truck ", style: NvText.caption),
                  TextSpan(text: portalTruckNumber(truck), style: NvText.id),
                ])),
            ],
          ),
          const SizedBox(height: NvSpace.s4),
          ...content,
        ],
      ),
    );
  }
}

class DriverEarningsScreen extends StatefulWidget {
  const DriverEarningsScreen({super.key});

  @override
  State<DriverEarningsScreen> createState() => _DriverEarningsScreenState();
}

class _DriverEarningsScreenState extends State<DriverEarningsScreen> {
  Map<String, dynamic>? _summary;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      await DriverSession.refresh();
      if (!mounted) return;
      final orgId = DriverSession.carrierOrgId ?? "";
      final r = await api.get<Map<String, dynamic>>(
          "/v1/pilot/carrier/earnings",
          query: {"orgId": orgId});
      if (!mounted) return;
      setState(() => _summary = r.data?["summary"] as Map<String, dynamic>?);
    } catch (e) {
      if (mounted)
        setState(() {
          _summary = null;
          _error = plainErrorSentence(e);
        });
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final s = _summary;
    final pending = s?["pendingAccruedPaise"] as num? ?? 0;
    final paid = s?["paidPaise"] as num? ?? 0;
    final kyc =
        s?["kycStatus"]?.toString() ?? DriverSession.kycStatus ?? "NOT_STARTED";

    if (_loading) return const Center(child: CircularProgressIndicator());
    // A failed load has no amounts to show: zeros would read as nothing earned.
    if (_error != null) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [NvListError(title: _error!, onRetry: _load)],
      );
    }
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Row(
          children: [
            Expanded(
                child: _StatTile(
                    label: "Earned, not paid yet",
                    value: formatRupees(pending))),
            const SizedBox(width: 12),
            Expanded(
                child: _StatTile(
                    label: "Paid to you", value: formatRupees(paid))),
          ],
        ),
        const SizedBox(height: 12),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            // Same live status as the banner above, so a refresh can't leave them disagreeing.
            child: ListenableBuilder(
              listenable: AuthorizationSession.revision,
              builder: (context, _) => Text(
                "Approval: ${approvalStatusInWords(DriverSession.kycStatus ?? kyc)}.",
                style: const TextStyle(color: DriverTheme.muted),
              ),
            ),
          ),
        ),
        if (DriverSession.canSetUpPayouts)
          FilledButton(
            onPressed: () => context.push("/driver/payout-setup"),
            child: const Text("Change bank account"),
          ),
        OutlinedButton(
            onPressed: () => context.push("/driver/payout-history"),
            child: const Text("See payments to you")),
      ],
    );
  }
}

class _StatTile extends StatelessWidget {
  const _StatTile({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(value,
                style: const TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w700,
                    color: DriverTheme.navy)),
            Text(label,
                style: const TextStyle(fontSize: 12, color: DriverTheme.muted)),
          ],
        ),
      ),
    );
  }
}

class DriverPayoutSetupScreen extends StatefulWidget {
  const DriverPayoutSetupScreen({super.key});

  @override
  State<DriverPayoutSetupScreen> createState() =>
      _DriverPayoutSetupScreenState();
}

class _DriverPayoutSetupScreenState extends State<DriverPayoutSetupScreen> {
  final _name = TextEditingController();
  final _ifsc = TextEditingController();
  final _accountNumber = TextEditingController();
  bool _busy = false;
  String? _refusedField;
  int _edits = 0;

  @override
  void dispose() {
    _name.dispose();
    _ifsc.dispose();
    _accountNumber.dispose();
    super.dispose();
  }

  // The refused field gets a red box in the theme's own shape; the sentence stays in the snackbar.
  InputDecoration _decoration(String label, String field) {
    if (_refusedField != field) return InputDecoration(labelText: label);
    final theme = Theme.of(context);
    final box = (theme.inputDecorationTheme.border ??
            const OutlineInputBorder())
        .copyWith(
            borderSide: BorderSide(color: theme.colorScheme.error, width: 2));
    return InputDecoration(
        labelText: label, enabledBorder: box, focusedBorder: box);
  }

  // Counts every edit, so a refusal for text typed over while the save was in flight boxes nothing.
  void _edited(String field) {
    _edits++;
    if (_refusedField == field) setState(() => _refusedField = null);
  }

  Future<void> _save() async {
    if (!DriverSession.canSetUpPayouts) return;
    // A message about the last save is out of date once a new save starts.
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    setState(() => _busy = true);
    final editsWhenSent = _edits;
    try {
      final orgId = DriverSession.carrierOrgId ?? "";
      final name = _name.text.trim();
      final ifsc = _ifsc.text.trim();
      final acct = _accountNumber.text.trim();
      final r = await api.post<Map<String, dynamic>>(
        "/v1/pilot/carrier/payout-setup",
        data: {
          "orgId": orgId,
          "accountHolderName": name,
          "ifsc": ifsc,
          if (acct.isNotEmpty) "accountNumber": acct,
        },
      );
      final msg = r.data?["message"]?.toString() ?? "Saved.";
      await DriverSession.refresh();
      if (!mounted) return;
      // The server upper-cases the IFSC, so retyping it in the other case sends it nothing new.
      final fieldsMatchWhatWasSent = _name.text.trim() == name &&
          _ifsc.text.trim().toUpperCase() == ifsc.toUpperCase() &&
          _accountNumber.text.trim() == acct;
      if (!fieldsMatchWhatWasSent) {
        // The server got the text from the tap, not what the fields show now: stay here and say so.
        // Ten seconds because it is too long to read in four; Close because it covers the Save button.
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
            duration: const Duration(seconds: 10),
            action: SnackBarAction(label: "Close", onPressed: () {}),
            content: Text("$msg\n"
                "You changed something after you tapped Save. We sent the details from before. "
                "Tap Save again to send the change.")));
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
      context.push("/driver/payout-history");
    } catch (e) {
      if (mounted) {
        setState(() => _refusedField =
            _edits == editsWhenSent ? refusedBankDetailsField(e) : null);
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(plainErrorSentence(e))));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!DriverSession.canSetUpPayouts)
      return const Center(
          child: Text(
              "Only the owner can change the bank account."));
    // Scrolls when the fields do not fit, as at 200% text on a 360 dp phone; Save stays at the bottom otherwise.
    return CustomScrollView(slivers: [
      SliverFillRemaining(
        hasScrollBody: false,
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                "Delivery payments go to this account. Check the details before saving.",
                style: TextStyle(color: DriverTheme.muted),
              ),
              const SizedBox(height: 16),
              TextField(
                  controller: _name,
                  onChanged: (_) => _edited("accountHolderName"),
                  decoration:
                      _decoration("Account holder name", "accountHolderName")),
              TextField(
                  controller: _ifsc,
                  onChanged: (_) => _edited("ifsc"),
                  decoration: _decoration("IFSC code", "ifsc")),
              TextField(
                controller: _accountNumber,
                keyboardType: TextInputType.number,
                onChanged: (_) => _edited("accountNumber"),
                decoration: _decoration("Bank account number", "accountNumber"),
              ),
              const Spacer(),
              FilledButton(
                onPressed: _busy ? null : _save,
                child: _busy
                    ? const SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(strokeWidth: 2))
                    : const Text("Save bank details"),
              ),
            ],
          ),
        ),
      ),
    ]);
  }
}

class DriverPayoutHistoryScreen extends StatefulWidget {
  const DriverPayoutHistoryScreen({super.key});

  @override
  State<DriverPayoutHistoryScreen> createState() =>
      _DriverPayoutHistoryScreenState();
}

class _DriverPayoutHistoryScreenState extends State<DriverPayoutHistoryScreen> {
  List<Map<String, dynamic>> _batches = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final orgId = DriverSession.carrierOrgId ?? "";
      final r = await api.get<Map<String, dynamic>>(
          "/v1/pilot/carrier/payout-batches",
          query: {"orgId": orgId});
      final raw = r.data?["payoutBatches"];
      final list = <Map<String, dynamic>>[];
      if (raw is List) {
        for (final b in raw) {
          if (b is Map<String, dynamic>) list.add(b);
        }
      }
      if (mounted) setState(() => _batches = list);
    } catch (e) {
      if (mounted) setState(() => _error = plainErrorSentence(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    // A failed load is not "No payments yet".
    if (!_loading && _error != null) {
      return ListView(
        padding: const EdgeInsets.all(16),
        children: [NvListError(title: _error!, onRetry: _load)],
      );
    }
    return _loading
        ? const Center(child: CircularProgressIndicator())
        : ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (_batches.isEmpty)
                const Text(
                    "No payments yet. NaviG8r releases your payment after delivery."),
              ..._batches.map((b) {
                final cutoff = b["cutoffUtcMs"];
                final moment = cutoff is num
                    ? DateTime.fromMillisecondsSinceEpoch(cutoff.toInt(),
                        isUtc: true)
                    : null;
                final lineCount = (b["lineIds"] as List?)?.length ?? 0;
                return Card(
                  child: ListTile(
                    title: Text(
                        formatRupees(b["totalNetToCarrierPaise"] as num? ?? 0)),
                    subtitle: Text([
                      if (moment != null)
                        "Cutoff ${formatDate(moment)}, ${formatTimeIst(moment)}",
                      "$lineCount lines",
                    ].join(" · ")),
                  ),
                );
              }),
            ],
          );
  }
}

/// What the publisher is told. A trip a driver publishes names no driver, so it shows under their Trips only
/// if the office assigns it to them.
SnackBar tripPublishedMessage() => DriverSession.carrierRole == "DRIVER"
    // Ten seconds because it is too long to read in four; Close because it covers the list underneath.
    ? SnackBar(
        duration: const Duration(seconds: 10),
        action: SnackBarAction(label: "Close", onPressed: () {}),
        content: const Text(
            "Trip added. It shows under Trips if your office makes you its driver."))
    : const SnackBar(content: Text("Trip added."));

/// The calendar day in India at [moment], held as midnight UTC so days compare directly.
DateTime _dayInIndia(DateTime moment) {
  final india = moment.toUtc().add(const Duration(hours: 5, minutes: 30));
  return DateTime.utc(india.year, india.month, india.day);
}

/// Tests move it past midnight; the date picker cannot choose a day that has gone.
@visibleForTesting
DateTime Function() currentTime = DateTime.now;

/// The calendar day in India today.
DateTime _todayInIndia() => _dayInIndia(currentTime());

/// What was typed on Publish, kept in memory while the person goes to another tab and back. [owner] is the
/// sign-in and company it was typed under, so a sign-out, another sign-in or a company switch never gets it back.
typedef _PublishDraft = ({
  String owner,
  String from,
  LatLng? fromPoint,
  String to,
  LatLng? toPoint,
  DateTime? firstLeavingDay,
  DateTime? lastLeavingDay,
  String? truckSize,
  String room,
});

_PublishDraft? _publishDraft;

/// Changes on every sign-in and sign-out (identityGeneration) and on a company switch (scopeKey).
String _publishDraftOwner() =>
    "${AuthorizationSession.identityGeneration}:${AuthorizationSession.scopeKey}";

/// ca-publish: every field starts empty (or as left on another tab), the truck size is a choice, and Publish stays
/// visible at the bottom. With [forLoad] it is a trip for a posted load: filled in from the load, kept apart from the
/// draft, and sent with the load's id and no places, since the server sets the trip's towns and ends from the load.
class DriverPublishTripScreen extends StatefulWidget {
  const DriverPublishTripScreen(
      {super.key,
      this.forLoad,
      this.findPlace = GoogleGeocodingService.forwardAddress,
      this.namePin = GoogleGeocodingService.reverseLatLng});

  final LoadForTrip? forLoad;
  final PlaceFinder findPlace;
  final PinNamer namePin;

  @override
  State<DriverPublishTripScreen> createState() =>
      _DriverPublishTripScreenState();
}

class _DriverPublishTripScreenState extends State<DriverPublishTripScreen> {
  final _origin = TextEditingController();
  final _dest = TextEditingController();
  final _mapPins = TwoPlaceMapPins();
  LatLng? _originPos;
  LatLng? _destPos;
  bool _namingOriginPin = false;
  bool _namingDestPin = false;
  // The days the truck can leave: calendar days in India, held as midnight UTC. There is no arrival day.
  DateTime? _firstLeavingDay;
  DateTime? _lastLeavingDay;
  String? _truckSize;
  // The company's trucks from the fleet list; null when it has not loaded or this login cannot read it.
  List<({String size, int capacityKg})>? _trucks;
  final _room = TextEditingController();
  bool _submitting = false;
  bool _published = false;
  String? _error;
  final _form = ScrollController();
  final _draftOwner = _publishDraftOwner();

  @override
  void initState() {
    super.initState();
    final draft = _publishDraft;
    final load = widget.forLoad;
    if (load != null) {
      // The leaving days start inside the load's pickup days.
      final today = _todayInIndia();
      _firstLeavingDay =
          load.firstPickupDay.isBefore(today) ? today : load.firstPickupDay;
      _lastLeavingDay =
          load.lastPickupDay.isBefore(today) ? null : load.lastPickupDay;
      _room.text = weightBoxText(load.weightKgRoundedUp);
    } else if (draft != null && draft.owner == _draftOwner) {
      // A draft kept past midnight can hold a day that has gone; the form only checks that one was chosen.
      final today = _todayInIndia();
      bool notGone(DateTime? day) => day != null && !day.isBefore(today);
      _origin.text = draft.from;
      _originPos = draft.fromPoint;
      _dest.text = draft.to;
      _destPos = draft.toPoint;
      _firstLeavingDay =
          notGone(draft.firstLeavingDay) ? draft.firstLeavingDay : null;
      _lastLeavingDay =
          notGone(draft.lastLeavingDay) ? draft.lastLeavingDay : null;
      _truckSize = draft.truckSize;
      _room.text = draft.room;
    }
    _loadTrucks();
  }

  /// Hired drivers may not read the fleet. Without it every size stays and the server's refusal says what fits.
  /// The session loads first: opened straight after sign-in, permissions are not known yet.
  Future<void> _loadTrucks() async {
    try {
      await DriverSession.refresh();
      if (!mounted || !AuthorizationSession.can("trip.assign")) return;
      final response =
          await api.get<Map<String, dynamic>>("/v1/pilot/carrier/fleet");
      final raw = response.data?["vehicles"];
      final trucks = [
        for (final vehicle in raw is List ? raw : const [])
          // A server from before 3 Dec 2026 sends no capacityKg; such a truck is left out, so with none left
          // every size shows and no hint.
          if (vehicle is Map &&
              _sizeIndex(vehicle["vehicleClass"]) >= 0 &&
              vehicle["capacityKg"] is num &&
              (vehicle["capacityKg"] as num) > 0)
            (
              size: vehicle["vehicleClass"] as String,
              capacityKg: (vehicle["capacityKg"] as num).toInt(),
            ),
      ];
      if (!mounted) return;
      setState(() {
        _trucks = trucks;
        // A draft's size the company has no truck for would be sent unseen.
        if (_truckSize != null &&
            !_sizesOffered.any((choice) => choice.value == _truckSize)) {
          _truckSize = null;
        }
      });
    } catch (_) {}
  }

  static int _sizeIndex(Object? size) =>
      _truckSizes.indexWhere((choice) => choice.value == size);

  /// Only the sizes of the company's own trucks (owner, round 6); all three when its trucks are unknown or it has none.
  List<NvChoice<String>> get _sizesOffered {
    final trucks = _trucks;
    if (trucks == null || trucks.isEmpty) return _truckSizes;
    return [
      for (final choice in _truckSizes)
        if (trucks.any((truck) => truck.size == choice.value)) choice,
    ];
  }

  /// Only a truck of the chosen size can carry the trip, as the server checks.
  String? get _biggestTruckHint {
    final trucks = _trucks;
    final size = _truckSize;
    if (trucks == null || size == null) return null;
    final sameSize =
        trucks.where((truck) => truck.size == size).map((truck) => truck.capacityKg);
    if (sameSize.isEmpty) return null;
    final biggestKg = sameSize.reduce((a, b) => a > b ? a : b);
    final sizeWord = _truckSizes[_sizeIndex(size)].label;
    return "Your biggest $sizeWord truck carries ${formatKg(biggestKg)}.";
  }

  @override
  void dispose() {
    // A publish still sending may yet land; its draft would let the same trip be sent again. A trip for a load
    // leaves the carrier's own draft as it was.
    if (widget.forLoad == null) {
      _publishDraft = _published || _submitting || _publishDraftOwner() != _draftOwner
          ? null
          : (
              owner: _draftOwner,
              from: _origin.text,
              fromPoint: _originPos,
              to: _dest.text,
              toPoint: _destPos,
              firstLeavingDay: _firstLeavingDay,
              lastLeavingDay: _lastLeavingDay,
              truckSize: _truckSize,
              room: _room.text,
            );
    }
    _origin.dispose();
    _dest.dispose();
    _mapPins.dispose();
    _room.dispose();
    _form.dispose();
    super.dispose();
  }

  /// The message sits at the top of the form, so the form scrolls back up to show it.
  void _showError(String message) {
    setState(() => _error = message);
    if (_form.hasClients) {
      _form.animateTo(0,
          duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
    }
  }

  Future<void> _chooseDay({required bool firstDay}) async {
    final today = _todayInIndia();
    // A trip for a load leaves on one of its pickup days: the server refuses any other day.
    final load = widget.forLoad;
    final soonest = load != null && load.firstPickupDay.isAfter(today)
        ? load.firstPickupDay
        : today;
    final latest = load?.lastPickupDay ?? today.add(const Duration(days: 365));
    final earliest = firstDay ? soonest : (_firstLeavingDay ?? soonest);
    if (latest.isBefore(earliest)) {
      _showError("The pickup days of this load have passed.");
      return;
    }
    final current = firstDay ? _firstLeavingDay : _lastLeavingDay;
    final picked = await showDatePicker(
      context: context,
      initialDate: current != null &&
              !current.isBefore(earliest) &&
              !current.isAfter(latest)
          ? current
          : earliest,
      firstDate: earliest,
      lastDate: latest,
    );
    if (picked == null || !mounted) return;
    final day = DateTime.utc(picked.year, picked.month, picked.day);
    setState(() {
      if (firstDay) {
        _firstLeavingDay = day;
        // A last day before the new first day no longer makes sense.
        if (_lastLeavingDay != null && _lastLeavingDay!.isBefore(day)) {
          _lastLeavingDay = null;
        }
      } else {
        _lastLeavingDay = day;
      }
    });
  }

  /// What is missing before the trip can be published, or null.
  String? _missing() {
    final load = widget.forLoad;
    if (load == null && (_origin.text.trim().isEmpty || _originPos == null)) {
      return "Search for the From place so shippers can find this trip.";
    }
    if (load == null && (_dest.text.trim().isEmpty || _destPos == null)) {
      return "Search for the To place so shippers can find this trip.";
    }
    if (_firstLeavingDay == null) {
      return "Choose the first day the truck can leave.";
    }
    if (_lastLeavingDay == null) {
      return "Choose the last day the truck can leave.";
    }
    if (_truckSize == null) return _chooseTruckSizeSentence;
    final room = typedWeightKg(_room.text) ?? 0;
    if (room <= 0) return "Enter the capacity in kg.";
    if (load != null && room < load.weightKg) {
      return "The capacity must be at least ${formatKg(load.weightKg)} for this load.";
    }
    return null;
  }

  Future<void> _submit() async {
    FocusManager.instance.primaryFocus?.unfocus();
    final missing = _missing();
    if (missing != null) {
      _showError(missing);
      return;
    }
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      await DriverSession.refresh();
      if (!mounted) return;
      final orgId = DriverSession.carrierOrgId;
      if (orgId == null || orgId.isEmpty) {
        _showError("Sign in and register your company first.");
        return;
      }
      const india = Duration(hours: 5, minutes: 30);
      // The window runs from the start of the first leaving day to the end of the last, in India time.
      final windowStart = _firstLeavingDay!.subtract(india);
      final windowEnd = _lastLeavingDay!
          .add(const Duration(days: 1))
          .subtract(india)
          .subtract(const Duration(seconds: 1));
      final load = widget.forLoad;
      await api.post<Map<String, dynamic>>(
        "/v1/pilot/anchor-trips",
        data: {
          "orgId": orgId,
          if (load != null)
            "postedLoadId": load.id
          else ...{
            "originCity": _origin.text.trim(),
            "destCity": _dest.text.trim(),
            "origin": {
              "lat": _originPos!.latitude,
              "lng": _originPos!.longitude,
              "label": _origin.text.trim()
            },
            "destination": {
              "lat": _destPos!.latitude,
              "lng": _destPos!.longitude,
              "label": _dest.text.trim()
            },
          },
          "windowStart": formatIstIsoFromUtc(windowStart),
          "windowEnd": formatIstIsoFromUtc(windowEnd),
          "vehicleClass": _truckSize,
          "capacityKg": typedWeightKg(_room.text),
        },
      );
      // Both: the screen may already be gone, having kept the draft, when the publish lands.
      _published = true;
      if (load == null) _publishDraft = null;
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(load == null
          ? tripPublishedMessage()
          : const SnackBar(content: Text("Trip added. We told the shipper.")));
      context.go("/driver/loads");
    } catch (e) {
      if (mounted) _showError(tripForLoadRefusal(e) ?? ewayBillErrorSentence(e));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  /// [label] reads across the two pickers as "Leaves between [day] and [day]"; a screen reader, which reads
  /// one picker at a time, says [spokenLabel] instead.
  Widget _day(String label, String spokenLabel, DateTime? day,
          {required bool firstDay}) =>
      MergeSemantics(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(label, style: NvText.bodyStrong, semanticsLabel: spokenLabel),
            const SizedBox(height: 6),
            NvButton(
              label: day == null
                  ? "Choose a date"
                  : formatDate(day, withYear: true),
              kind: NvButtonKind.secondary,
              onPressed: () => _chooseDay(firstDay: firstDay),
              fullWidth: true,
            ),
          ],
        ),
      );

  @override
  Widget build(BuildContext context) {
    const gap = SizedBox(height: NvSpace.s4);
    // A dragged pin is set at once but named later; publishing before then sends the old name.
    final namingPin = _namingOriginPin || _namingDestPin;
    return Column(children: [
      Expanded(
        // A tap outside the fields closes the keyboard; the fields and buttons still take their own taps.
        child: GestureDetector(
          behavior: HitTestBehavior.translucent,
          onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
          child: ListView(
            controller: _form,
            keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
            padding: const EdgeInsets.fromLTRB(
                NvSpace.gutter, 0, NvSpace.gutter, NvSpace.s6),
            children: [
              if (_error != null) ...[
                NvMessage(_error!, tone: NvMessageTone.problem),
                gap,
              ],
              // A trip for a load has no place search: the server sets its towns and ends from the load.
              if (widget.forLoad case final load?)
                LoadForTripSummary(load)
              else ...[
                const Text("Shippers can book it once you add it.",
                    style: NvText.body),
                gap,
                LocationEndpointEditor(
                  title: "From",
                  hint: "City or area",
                  labelController: _origin,
                  pins: _mapPins,
                  place: MapPlace.start,
                  position: _originPos ?? pinNotPlacedYet,
                  onPositionChanged: (p) => setState(() => _originPos = p),
                  onPinStale: () => setState(() => _originPos = null),
                  onPinNaming: (naming) =>
                      setState(() => _namingOriginPin = naming),
                  readOnly: _submitting,
                  findPlace: widget.findPlace,
                  namePin: widget.namePin,
                  // The one map below moves this pin even when the box has scrolled off screen.
                  staysAliveOffScreen: true,
                ),
                gap,
                LocationEndpointEditor(
                  title: "To",
                  hint: "City or area",
                  labelController: _dest,
                  pins: _mapPins,
                  place: MapPlace.end,
                  position: _destPos ?? pinNotPlacedYet,
                  onPositionChanged: (p) => setState(() => _destPos = p),
                  onPinStale: () => setState(() => _destPos = null),
                  onPinNaming: (naming) =>
                      setState(() => _namingDestPin = naming),
                  readOnly: _submitting,
                  findPlace: widget.findPlace,
                  namePin: widget.namePin,
                  staysAliveOffScreen: true,
                ),
                TwoPlaceMap(
                  pins: _mapPins,
                  start: _originPos,
                  end: _destPos,
                  startTitle: "From",
                  endTitle: "To",
                  pinsLabel: "From and To",
                  failedHelp:
                      "Your From and To are still set. You can add the trip without the map.",
                  readOnly: _submitting,
                ),
              ],
              gap,
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(
                    child: _day("Leaves between",
                        "First day the truck can leave", _firstLeavingDay,
                        firstDay: true)),
                const SizedBox(width: NvSpace.s3),
                Expanded(
                    child: _day("and", "Last day the truck can leave",
                        _lastLeavingDay,
                        firstDay: false)),
              ]),
              gap,
              NvChoiceChips<String>(
                label: "Truck size",
                options: _sizesOffered,
                selected: _truckSize,
                onChanged: (size) => setState(() => _truckSize = size),
              ),
              if (_sizesOffered.length < _truckSizes.length) ...[
                const SizedBox(height: NvSpace.s2),
                const Text("Only the sizes of your trucks are shown.",
                    style: NvText.caption),
              ],
              gap,
              NvField(
                label: "Capacity",
                controller: _room,
                unit: "kg",
                keyboardType: TextInputType.number,
                inputFormatters: const [WeightDigitGrouping()],
                help: "The weight you can carry for shippers on this trip.",
              ),
              if (_biggestTruckHint case final hint?) ...[
                const SizedBox(height: NvSpace.s2),
                Text(hint, style: NvText.caption),
              ],
              const SizedBox(height: NvSpace.s3),
              const Text("You choose the truck when you accept the first booking.",
                  style: NvText.caption),
            ],
          ),
        ),
      ),
      NvActionBar(
        child: NvButton(
          label: "Add trip",
          onPressed: namingPin ? null : _submit,
          disabledReason: namingPin ? "Waiting for the address at the pin." : null,
          loading: _submitting,
          loadingLabel: "Adding",
          fullWidth: true,
        ),
      ),
    ]);
  }
}

/// Driver navigation uses [ShellRoute] so the bottom nav stays mounted.
///
/// Alternatives considered:
/// - **Per-screen [DriverShell] + flat [GoRoute]s** (previous): simple but no real stack;
///   Android back with only [go] caused empty pop / instability.
/// - **IndexedStack tab state**: persistent tabs but poor deep-linking and URL sync.
/// - **Full-screen detail routes on root navigator**: hides nav on drill-down; rejected for flow continuity.
///
/// Chosen: shell navigator for tabs + [push] for drill-down (active trip, POD, earnings stack);
/// [go] for tab switches; [PopScope] sends back to `/driver` from tab roots.
List<RouteBase> driverFlowRoutes() {
  return [
    ShellRoute(
      navigatorKey: driverShellNavigatorKey,
      builder: (context, state, child) {
        final path = state.uri.path;
        return DriverShell(
          currentPath: path,
          child: child,
        );
      },
      routes: [
        GoRoute(
          path: "/driver",
          builder: (_, __) => const DriverWelcomeScreen(),
          routes: [
            GoRoute(
                path: "shipments",
                builder: (_, __) => const DriverShipmentsScreen()),
            GoRoute(
              path: "shipment/:shipmentId",
              // Keyed by the id, as the shipper's shipment route is: go_router keeps one page per path.
              builder: (_, state) => DriverShipmentDetailScreen(
                  key: ValueKey(state.pathParameters["shipmentId"]),
                  shipmentId: state.pathParameters["shipmentId"] ?? ""),
              routes: [
                GoRoute(
                  path: "pod",
                  builder: (_, state) => DriverPodScreen(
                      shipmentId: state.pathParameters["shipmentId"] ?? ""),
                ),
              ],
            ),
            GoRoute(
                path: "loads", builder: (_, __) => const DriverLoadsScreen()),
            GoRoute(
                path: "publish",
                builder: (_, __) => const DriverPublishTripScreen()),
            GoRoute(
              path: "load-board",
              builder: (_, __) => const LoadBoardScreen(),
              routes: [
                // The board hands over its load in memory; a reload has none, so it goes back to the board.
                GoRoute(
                  path: "trip",
                  redirect: (_, state) => state.extra is LoadForTrip
                      ? null
                      : "/driver/load-board",
                  builder: (_, state) => DriverPublishTripScreen(
                      forLoad: state.extra as LoadForTrip),
                ),
              ],
            ),
            GoRoute(
                path: "track", builder: (_, __) => const DriverTrackScreen()),
            GoRoute(
                path: "profile",
                builder: (_, __) => const DriverProfileScreen()),
            GoRoute(
                path: "fleet",
                builder: (_, __) => const DriverFleetInviteScreen()),
            GoRoute(
              path: "trip/:tripId/active",
              // Keyed by the id, as the shipment routes are: go_router keeps one page per path
              // pattern, so a notice's View to another trip would otherwise keep the first trip on
              // screen while Start, Complete and location act on the new id.
              builder: (_, state) => DriverActiveTripScreen(
                  key: ValueKey(state.pathParameters["tripId"]),
                  tripId: state.pathParameters["tripId"] ?? ""),
            ),
            GoRoute(
              path: "trip/:tripId/eway-bills",
              builder: (_, state) => DriverTripEwayBillsScreen(
                  tripId: state.pathParameters["tripId"] ?? ""),
            ),
            GoRoute(
                path: "earnings",
                builder: (_, __) => const DriverEarningsScreen()),
            GoRoute(
                path: "payout-setup",
                builder: (_, __) => const DriverPayoutSetupScreen()),
            GoRoute(
                path: "payout-history",
                builder: (_, __) => const DriverPayoutHistoryScreen()),
          ],
        ),
      ],
    ),
    // The carriers' old sign-in addresses, kept so saved links still open the one sign-in. A number in
    // an old link is not carried on: the app keeps phone numbers out of links (see PhoneForSignIn).
    GoRoute(
        path: "/driver/onboarding/phone",
        redirect: (_, __) => "/customer/login"),
    GoRoute(
        path: "/driver/onboarding/otp",
        redirect: (_, __) => "/customer/login"),
    GoRoute(
        path: "/driver/onboarding/register",
        builder: (_, __) => const DriverRegisterScreen()),
    GoRoute(
        path: "/driver/onboarding/join",
        builder: (_, __) => const DriverJoinScreen()),
  ];
}
