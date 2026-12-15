# Codebase map

This branch had no map. The full map lives on the `docs/codebase-documentation` branch, not yet merged; when the two
meet, fold these sections into it. Until then this file covers only what the Load Board and the changes after it
added or changed.

**What gets written down here:** any new folder, any new file a change recipe needs, and any trap that cost time.

## Layout

| Directory | What lives there and why |
|---|---|
| `apps/api/src/features/loadBoard/` | The Load Board: a shipper posts a load that fit no route, approved carrier offices answer with an ordinary route. Its own folder because it is a feature with its own record, rules and audiences, not a change to booking |
| `apps/driver_pilot/lib/load_board/` | The Load Board's app screens for both sides: the shipper's Post a load and My loads, the carrier office's board and Load alerts switch. One folder for the feature, not split into `shipper/` and the carrier file, because both sides share its words |

### `apps/api/src/features/loadBoard/`

| File | What it does |
|---|---|
| `postedLoad.ts` | The posted-load record, its four states, the limits agreed on 4 Nov 2026, and India-day date helpers |
| `postedLoadInput.ts` | Reads the "Post a load" form, refusing anything outside the rules (pickup days, package sizes). There is no note: a `note` sent by an older app is ignored, as the route form ignores fields it does not read |
| `loadBoardAudience.ts` | Who may post, who may read the board (approved carrier owners and dispatchers only), and whether a stored Load Board notice still belongs to its reader |
| `postedLoadViews.ts` | Who sees what: one response builder per audience (posting shipper, carrier office, staff). Every field is picked by name |
| `postedLoads.ts` | The requests: post, list my company's loads, withdraw, read the board, staff list |
| `routeForPostedLoad.ts` | A carrier answering a load: checks before today's route form publishes the trip, sets the trip's towns and ends from the load, then records it on the load and tells the shipper |
| `postedLoadLifecycle.ts` | Booked when its own shipper books a route made for it; the sweep that reopens a load whose booking fell through and expires loads past their pickup window |
| `loadAlerts.ts` | The two Load Board notices and their words, and each carrier user's load-alerts choice |
| `tests/` | `loadBoardVisibility.test.ts` (who sees what), `loadBoardRules.test.ts` (every rule), `loadBoardPersistence.test.ts`, `opsPostedLoadsCard.test.ts` (the staff card); `loadBoardSetup.ts` is their shared set-up, not a test |

The staff view is the "Load Board" card on `/ops/beta`, in `apps/api/src/opsConsoleBetaPostedLoads.ts` beside the
page's other cards. Read only; it reads `GET /ops/posted-loads`.

### `apps/driver_pilot/lib/load_board/`

| File | What it does |
|---|---|
| `posted_load_words.dart` | The plain words both sides use for a posted load: route, size, pickup days, state label, and India calendar days |
| `post_a_load.dart` | Shipper: the Post a load form, opened from a route search that found nothing (`LoadToPost` carries the search in memory). Size is optional; each problem shows at its field and Post load scrolls to the first |
| `my_loads.dart` | Shipper: My loads, each load with the trips carriers added; Book opens today's `/customer/book` for that trip |
| `my_loads_row.dart` | Shipper: the My loads row on Home (under Book a trip for new goods) and first in each Book a trip view, for logins with `load.create` |
| `load_board_screen.dart` | Carrier office: the board, opened from the office's Load Board tab. `seesLoadBoard()` is the office check (`trip.assign`) |
| `trip_for_load.dart` | Carrier office: what today's Add a trip form gets for a load (`LoadForTrip`), the line above the form, and the server's refusals in words |
| `load_alerts_switch.dart` | Carrier office: the Load alerts on or off switch, shown at the top of the Load Board and on Profile. Both read and save the one `/v1/me/settings` value |

Wiring outside the folder: the Post a load button is in `_NoMatchBox` (`shipper/find_a_lane.dart`); the routes
`/customer/post-load` and `/customer/loads` are in `shipper/shipper_routes.dart`, `/driver/load-board` and
`/driver/load-board/trip` in `driverFlowRoutes` (`driver_flow.dart`), which also takes `forLoad` on
`DriverPublishTripScreen`; access is in `organization_access.dart`; notice taps go through `openPostedLoadNotice`
(`notification_center.dart`) from the Updates rows, the bell banner (`notification_bell.dart`) and a push
(`_openPushNotification` in `main.dart`).

The office tabs (owner, 5 Nov 2026) are Home, Bookings, Trips, Load Board, Profile, in `DriverShell`
(`_officeTabPaths`, `_officeTabs`, `_indexForPath` in `driver_flow.dart`); a driver keeps Home, Trips, Profile.
Add trip is no longer a tab: it is a button on the office Home and at the top of Trips, and `/driver/publish` lights
the Trips tab. `test/office_tabs_test.dart` covers the tabs and both buttons.

### One map for a screen's two places (5 Nov 2026)

| File | What it does |
|---|---|
| `apps/driver_pilot/lib/two_place_map.dart` | The one map a screen shows for its pickup and drop (or From and To): both pins, a line, the chip naming them, the "could not load" state, and which pin a tap or drag moves (`TwoPlaceMapPins`, shared with the place boxes) |
| `apps/driver_pilot/lib/place_pin_icons.dart` | The two pins drawn in code: pickup a navy dot, drop a gold dot with a navy ring |
| `apps/driver_pilot/lib/location_editor.dart` | Two jobs, split deferred to after go-live (owner, 21 Oct 2026). (1) `LocationEndpointEditor`, one place's text box and search; it draws no map of its own. A map move reaches it through `TwoPlaceMapPins`, and it looks up the address as before. (2) The read-only maps: `routePreviewMap` (trip detail, `main.dart`), `activeTripMap` with `singlePointMap` (active trip, `driver_flow.dart`), `tripTrackingMap` (`shipper/shipment_screen.dart`), plus the map-point reader `latLngFromGeoMap`. The pin address line (`pinAddressLine`) is used by `shipper/book_pins_check.dart` too |

Used by Search by route (`shipper/find_a_lane.dart`), Book this trip (`shipper/book_a_lane.dart`), Add trip
(`DriverPublishTripScreen` in `driver_flow.dart`) and the older publish screen in `main.dart`.

### The staff home: `/admin` (28 Nov 2026)

`/admin` serves the redesigned page (`opsConsoleBeta.ts`), the same page and security headers as `/ops/beta`. The
older pages stay at `/admin/v1`, `/ops/v1`, `/admin/v2`, `/ops/v2` and `/ops` until they retire.

| File | What it does |
|---|---|
| `apps/api/src/opsConsoleBetaStaff.ts` | The "NaviG8r staff" card: Add staff first, with its own reason list, then the staff list, where each row saves on its own and is redrawn from the server's reply |
| `apps/api/src/opsConsoleBetaTabs.ts` | The Work and Staff tabs: the tab bar, which tab a role sees, arrow keys, and the `#work` / `#staff` address |
| `apps/api/src/platformStaff.ts` | The staff routes (`GET|POST /v1/ops/staff`, `PUT /v1/ops/staff/:userId`) and `staffWriteLimit`, the one write limit every route that changes platform roles shares |

The page has two tabs (owner, 2 Dec 2026): Work, the work cards, and Staff, the staff card then the Test companies card (`showTabs` in
`opsConsoleBetaTabs.ts`). Switching loads nothing, and the address keeps the tab (`#work`, `#staff`) for a reload. Staff
shows only with `user.role_manage` (ADMIN); with one tab left there is no tab bar. A card the role cannot act on is
not shown: the carrier cards need `kyc.verify`, the e-way bill cards `eway_bill.check` (both OPS). Payments, trip cancel
requests and the Load Board stay for every staff role. Hiding is display only: the server still checks every request.

Someone with no platform organization (a shipper, a carrier) is told after the code, never before it, so the page
does not reveal who is staff. They stay on the sign-in screen with "Invalid number." and Use another number, their
session is dropped, and nothing else loads (`showNotStaff` in `opsConsoleBeta.ts`). The older role routes (`/v1/roles` on the platform organization,
`/v1/ops/dashboard-access`, `/v1/ops-admins`) need a reason and count toward the same limit
(counted only once a change passes its checks, so a refused one uses up nothing). The V2 page's Membership roles form (`opsPortal.ts`) sends the
reason typed in its staff section, so its Save handler lives in that page's staff script.

### A trip fits the company's trucks (3 Dec 2026)

| File | What it does |
|---|---|
| `apps/api/src/tripFitsCompanyTrucks.ts` | Refuses a new trip that no active truck of the company can carry (same size, enough kg), a truck newly named for a trip that carries less than the trip offers (keeping the trip's own truck is not checked, for trips from before the rule), and lowering a truck's kg below an unfinished trip it is on. Called from `publishAnchorTripAsPilotDriver`, `truckToNameWhileAccepting` and `updatePilotDriverVehicle` (`services.ts`) and `assignTrip` (`tripAssignment.ts`). Tests: `tripFitsCompanyTrucks.test.ts` |

The app side is in `DriverPublishTripScreen` (`driver_flow.dart`): a login with `trip.assign` reads
`GET /v1/pilot/carrier/fleet` once, offers only the sizes of its trucks, and names the biggest truck's kg
for the chosen size under Capacity. Tests: `test/carrier_publish_fits_trucks_test.dart`. The Accept sheet
(`accept_booking.dart`) and the Assign sheet (`trip_assignment_card.dart`) show each truck's kg and disable a truck
that carries less than the trip (`NvChoice.enabled`); the Assign sheet keeps the trip's own truck choosable. Tests:
`test/truck_at_acceptance_test.dart`, `test/trip_assignment_test.dart`.

### Test companies (14 Dec 2026)

An admin creates a shipper or carrier as a test company from the Staff tab of `/admin`, so the team can try the Load
Board and booking on production. A company is born test and stays test; no route marks or unmarks one. Test and real
companies never see or reach each other, and test companies move no real money. The flag is
`Organization.testCompany?: true` (`types.ts`); missing means real.

| File | What it does |
|---|---|
| `apps/api/src/testCompanies.ts` | `isTestCompany` and `sameSide` (both test or both real). Every check below calls one of them |
| `apps/api/src/testCompanyCreation.ts` | `GET|POST /v1/ops/test-companies` (ADMIN only, `organization.test_create`). Refuses a number with any account (`test_company_phone_in_use`), then makes the company with today's shipper sign-up or staff carrier onboarding (`createCarrierCompany` in `dashboard.ts`) and records `TEST_COMPANY_CREATED` |
| `apps/api/src/opsConsoleBetaTestCompanies.ts` | The "Test companies" card: the Create a test company form and the list of those made |

Where the sides are kept apart, each answering the other side as "not found":
- Load Board: `alertCarriersOfNewLoad` (`loadAlerts.ts`), `postedLoadNoticeStillTheirs` (`loadBoardAudience.ts`),
  `listBoard` (`postedLoads.ts`), `checkRouteForPostedLoad` (`routeForPostedLoad.ts`).
- Trips: `tripsForBookATrip`, `customerEligibleAnchorTripsPhaseA` and `quoteShipmentMarketplace` take the viewer's
  side; `bookShipment` refuses the other side with `anchor_trip_not_found` (`services.ts`). The public routes
  `GET /anchor-trips`, `GET /anchor-trips/:id` and Match search read the side from the sign-in if there is one
  (`viewerIsTestCompany` in `httpServer.ts`); a visitor counts as real.
- Money: `bookShipment` gives a test company the MOCK payment even with Razorpay on; the booking routes and the ERP
  booking attach a Razorpay order only to a RAZORPAY payment; `runPayoutBatchAuthorized` never pays a test carrier, and
  `pilotSubmitPayoutSetup` never sends a test carrier's bank details to RazorpayX.
- Staff see everything, with "Test company" on carrier approval, payments waiting for release and the Load Board card.
  Only staff get the `testCompany` field (`rbacResponses.ts`).

## Entry points

- API server: `apps/api/src/index.ts`, which calls `createApp` in `httpServer.ts`.
- API tests, from the repo root: `node --experimental-strip-types --test $(find apps/api/src packages -name '*.test.ts')`.
- App tests, from `apps/driver_pilot`: `flutter test` and `flutter analyze`. The Load Board's are
  `test/load_board_shipper_test.dart`, `test/load_board_carrier_test.dart` and `test/load_board_notices_test.dart`.
- Load Board routes, all in the `httpServer.ts` route table next to `POST /v1/pilot/anchor-trips`, and allowed in
  `rbacRoutes.ts`: `POST|GET /v1/posted-loads`, `POST /v1/posted-loads/:id/withdraw`, `GET /v1/load-board`,
  `GET|PATCH /v1/me/settings`, `GET /ops/posted-loads`. A route for a load is today's `POST /v1/pilot/anchor-trips`
  with a `postedLoadId`. Booking is today's `POST /shipments/book`, unchanged apart from `markPostedLoadBooked`,
  which the ERP booking (`createIntegrationLoad` in `integrationServices.ts`) also calls.

## Change recipes

**To show a carrier one more field of a posted load:** add it to `loadForCarrier` in `postedLoadViews.ts`, then add its
name to the exact key list in the first test of `tests/loadBoardVisibility.test.ts`. You should see that test fail until
both are changed, and pass after. Never add an amount, the shipper's name or a map point: the same test checks for each.

**To add a rule to posting:** put the check in `readPostedLoadInput` (`postedLoadInput.ts`) with its own error code, and
a refused case in the first test of `tests/loadBoardRules.test.ts`. You should see `{ status: 400, error: "<your code>" }`
and nothing stored.

**To add a Load Board notice kind:** add its event key and words in `loadAlerts.ts`, call `notify` with the audience, and
add the key to the `IN (...)` list in `readGroupedInboxPageFromDatabase` (`persistenceDb.ts`). Its lock-screen words
are picked by audience in `lockScreenWords` (`features/push/push.ts`) and, while the app is open, `localPushWords`
(`push_notifications.dart`); a third kind for the same audience needs its own case in both. In file mode you should
see it in `GET /v1/notifications` and `GET /v1/notifications/shipments` (a row with `postedLoadId` and `loadRoute`),
and the "the lock screen names a Load Board notice" test in `features/push/tests/push.test.ts` pass.

**To show one more field of a posted load in the app:** word it in `posted_load_words.dart`, add it to the facts list
in `_loadCard` of `my_loads.dart` (shipper) or `load_board_screen.dart` (carrier, only if the server's `loadForCarrier`
sends it), and check for its words in `test/load_board_shipper_test.dart` or `test/load_board_carrier_test.dart`. You
should see the new line on the card in the test, and `flutter test` pass.

**To put the one map on another screen with two places:** make a `TwoPlaceMapPins` in the screen's state (dispose it),
pass it with `MapPlace.start` and `MapPlace.end` to the two `LocationEndpointEditor` boxes, set `staysAliveOffScreen: true`
on both, then add a `TwoPlaceMap` after them with the same pins and the two points. You should see no map until a place
is found, then one map; `test/two_place_map_test.dart` shows the checks to copy.

**To add a reason to the staff card:** add its code and words to `staffReasons` in `opsConsoleBetaStaff.ts` (the code
in capitals, numbers and underscores, as `recordAudit` expects). You should see it in Add staff and in every row's
reason list, and the option list tests in `opsStaffCard.test.ts` fail until you add it there too.

**To add a new place where a shipper and a carrier meet (a list, a search, a notice):** filter it with `sameSide` or
`isTestCompany` from `testCompanies.ts`, and answer the other side exactly as you answer a missing record, before any
other check (a closed or full answer would tell them it exists). Add the new entry point to the walk in the first test
of `testCompaniesApart.test.ts`, both directions. You should see that test fail without the filter and pass with it.

## Gotchas learned the hard way

- **Only staff get the `testCompany` flag** (`rbacResponses.ts`), so the app cannot show a "test" banner today; adding
  one needs a serializer change, on purpose. A test shipper can still tell: its booking replies show the pretend
  (MOCK) payment provider.
- **The public trip routes guess the side from the sign-in, and a failed sign-in counts as real.** A test company
  member whose app sends no `x-organization-id` while in several companies sees real trips in the list; booking one
  is still refused (`bookShipment`). The app sends the header on every request.
- **One person can still be invited into both a test and a real company.** Nothing blocks it; staff are only told
  not to, on the Test companies card. The companies stay apart, but that person sees both sides and can carry what
  they see from one to the other.
- **OPS staff cannot find test trips when booking for a test shipper.** Their own side is real, so the trip list and
  Match search show them real trips only. A test shipper's booking has to be made signed in as that shipper.
- **A test carrier's ledger lines stay ACCRUED forever.** The payout run skips them, so they show as unpaid earnings
  to the test carrier's owner. That is expected; never mark them paid by hand.
- **Staff dashboards and metrics outside the three labelled cards count test companies, unlabelled.** Only carrier
  approval, payments waiting for release and the Load Board card say "Test company"; every other count or total
  includes test activity, so it overstates real use until someone filters it.
- **An OPS e-way bill check on a test shipment still goes to the real government service.** The check card sends
  staff to `ewaybillgst.gov.in` (unless `EWAY_DEMO_PORTAL=1`) with no test label, so a test bill's pretend details
  come back not found there. That is expected, and staff time spent checking it is wasted.

- **The fake page in `apps/api/test/fakePage.ts` does not read markup.** Ids from a page's HTML become empty stand-ins,
  and properties given through `element(tag, { value })` are only attributes there. Set `value` and `checked` as
  properties, as the staff card does, or a page test reads empty values that the browser would not.

- **A place box a list has dropped cannot take the map's moves.** The map hands a tap to the box of the chosen place; if
  the list has disposed that box, the tap does nothing. Every screen with the one map sets `staysAliveOffScreen`.
- **Under flutter test the shared pin drawing never finishes.** `placePinIcons()` starts once, inside one test's fake
  time, so maps in tests keep Google's fallback pins. Test the drawing with `tester.runAsync(drawPlacePinIcons)`; awaiting
  the shared one hangs the run and the per-test timeout does not stop it.
- **Every box where someone types a weight or truck capacity in kg holds commas** ("1,00,000", `WeightDigitGrouping`
  in `shipper/weight_box.dart`): Search by route, Post a load and Book a trip's Weight; Truck capacity at company
  sign-up and on Invite driver; the truck sheet's Capacity; Add a trip's Capacity, for a load too. Read them with
  `typedWeightKg`, and fill one with `weightBoxText`: `int.tryParse` on the box reads "90,000" as no weight, and the
  person gets "Enter a weight greater than 0 kg." for a weight they typed. A new weight box needs both, or the same
  bug comes back. The grouping box refuses any key but a digit or comma: dropping a "." turned 2.5 into 25.

- **The data file is version 8.** `persistence.ts` reads versions 1 to 8 and always writes 8. A server built before the
  Load Board refuses a version 8 file (`unsupported_store_version`), so rolling back past this change needs the file
  from before it, or a hand edit of `version` back to 7 (the extra lists are then ignored).
- **In database mode the Load Board's lists are JSON, not tables.** `postedLoads` and `loadAlertSettings` are kept in the
  one `IntegrationState` row with the other JSON lists (`integrationMaps` in `persistenceDb.ts`), so no Prisma migration
  was needed. A Load Board notice keeps its load id in the notification's `data`, as a new-trip notice keeps its trip.
  The database inbox query was changed but has not been run against Postgres: those tests skip without a database.
- **`trip.publish` includes drivers.** The board and making a route for a load check the carrier office role
  themselves (`requireBoardViewer`), since the route guard's permission alone would let a driver through.
- **The server sets a trip for a load's towns and ends, never the carrier.** `tripEndsForPostedLoad`
  (`routeForPostedLoad.ts`) replaces whatever `originCity`, `destCity`, `origin` and `destination` were sent with the
  load's towns and its points rounded to 0.05 degrees, so `DriverPublishTripScreen` with `forLoad` shows no place
  search and sends no places.
- **A pushed page leaves the router's address as it was.** With Add trip pushed over Trips,
  `currentConfiguration.uri` still says `/driver/loads`, and the form's closing `go("/driver/loads")` keeps the Trips
  screen as it was, so the new trip would not show. Trips reloads when `currentConfiguration.lastOrNull` (the top
  page) is itself again; checking the address instead never fires.
- **Post a load and a trip for a load take their data as the router's extra.** A reload has none, so
  `/customer/post-load` goes back to the route search and `/driver/load-board/trip` back to the board.
- **The Load Board sweep runs before every request**, right after the unpaid-booking expiry in `httpServer.ts`, so a
  load whose booking just expired is back on the board in the same request. There is no timer.
- **The 0.05-degree rounding must stay inside booking's radius.** Booking refuses a route whose ends are more than
  15 km (`PHASE_A_MAX_PICKUP_KM`) from the shipper's points. Rounding to 0.05 degrees (a square about 5 km on a side)
  moves a point under 4 km, so the shipper can always book. Coarser rounding, or that radius set below 4 km, would let
  a route made for a load be refused at booking; the "near a rounding edge" test in `loadBoardRules.test.ts` catches it.
- **A trip for a load must leave on one of the load's pickup days.** The server reads the India date of `windowStart`
  (`indiaToday`, as the shipper's alert words it) and refuses any other day with `trip_leaves_outside_pickup_days`,
  which carries the load's `earliestPickupDate` and `latestPickupDate` for the app's sentence. Only the leaving day is
  checked, not `windowEnd`; the app's two date pickers (`_chooseDay` in `driver_flow.dart`) offer only the pickup days.
- **`tripFitsCompanyTrucks.ts` and `services.ts` import each other.** It works because `ApiError` is only used when a
  function runs. Using anything from `services.ts` at the top level of that file would fail at start-up.
- **A posted load's town is letters only** (`TOWN_NAME` in `postedLoadInput.ts`): any script, spaces, dots,
  apostrophes and hyphens. Carriers see it on the board and in alerts, so digits and commas are refused with
  `invalid_from` or `invalid_to`. The app fills the box from the pin's Google address (`townToPost` in
  `post_a_load.dart`), never from a one-part typed address.
