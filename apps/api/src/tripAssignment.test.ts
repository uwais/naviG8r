import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { httpFixture } from "../test/httpFixtures.ts";
import { addFinalTestEwayBill, addTestPodPhoto } from "../test/fixtures.ts";
import { loadStoreFromDisk } from "./persistence.ts";
import { inviteCarrierDriver, publishAnchorTrip, registerCustomerUser } from "./services.ts";
import { getIntegrationShipmentSnapshot, getIntegrationShipmentTracking } from "./integrationServices.ts";
import { listGroupedNotifications, type GroupedInboxPageReader } from "./notifications.ts";
import { authorizationContext, resolvePrincipal } from "./rbac.ts";

type Fixture = Awaited<ReturnType<typeof httpFixture>>;

async function hireDriver(f: Fixture, phone: string, fullName: string, registrationNumber: string) {
  registerCustomerUser(f.store, { fullName, phone });
  const hired = inviteCarrierDriver(f.store, f.carrierA.user.id, { orgId: f.carrierA.org.id, phone, role: "DRIVER", vehicleRegistrationNumber: registrationNumber, vehicleClass: "MEDIUM", vehicleCapacityKg: 1000 });
  const token = await f.login(phone);
  return { userId: hired.user.id, vehicleId: hired.vehicle.id, token };
}
type HiredDriver = Awaited<ReturnType<typeof hireDriver>>;

/** Carrier A with two drivers, each with a truck, and a second trip beside the fixture's. */
async function fleetWithTwoDrivers(t: TestContext) {
  const f = await httpFixture(t);
  const first = await hireDriver(f, "8000000013", "Synthetic Driver One", "ka 01-ab 1234");
  const second = await hireDriver(f, "8000000014", "Synthetic Driver Two", "KA02XY9999");
  const secondTrip = publishAnchorTrip(f.store, { carrierId: f.carrierA.org.id, originCity: "C", destCity: "D", windowStart: "2099-09-16", windowEnd: "2099-09-17", vehicleClass: "MEDIUM", capacityKg: 1000 });
  return { f, first, second, secondTripId: secondTrip.id };
}

async function assign(f: Fixture, tripId: string, driver: HiredDriver, token: string) {
  return f.request(`/v1/pilot/anchor-trips/${tripId}/assignment`, "POST", { vehicleId: driver.vehicleId, driverUserId: driver.userId }, token);
}

async function bookAndAccept(f: Fixture, tripId: string): Promise<string> {
  const booking = await f.book(f.tokens.shipperA, { anchorTripId: tripId });
  assert.equal(booking.status, 201);
  const id = booking.body.shipment.id as string;
  assert.equal((await f.request(`/v1/pilot/carrier/shipments/${id}/accept`, "POST", {}, f.tokens.carrierA)).status, 200);
  return id;
}

const ids = (list: unknown): string[] => (list as Array<{ id: string }>).map((item) => item.id).sort();

test("the owner and a dispatcher name the truck and driver; a driver, another carrier and wrong choices are refused", async t => {
  const { f, first, second, secondTripId } = await fleetWithTwoDrivers(t);
  const route = `/v1/pilot/anchor-trips/${f.trip.id}/assignment`;
  const choice = { vehicleId: first.vehicleId, driverUserId: first.userId };
  assert.equal((await f.request(route, "POST", choice)).status, 401);
  const saved = await assign(f, f.trip.id, first, f.tokens.carrierA);
  assert.equal(saved.status, 200);
  const trip = saved.body.trip as Record<string, unknown>;
  assert.deepEqual(
    [trip.assignedVehicleId, trip.assignedDriverUserId, trip.assignedTruckNumber, trip.assignedDriverName, saved.body.driverBusy],
    [first.vehicleId, first.userId, "KA01AB1234", "Synthetic Driver One", false],
  );
  assert.equal((await f.request(route, "POST", choice, first.token)).status, 403, "a driver only reads the assignment");
  assert.equal((await f.request(route, "POST", choice, f.tokens.carrierB)).status, 404, "another carrier's trip does not exist for them");
  assert.equal((await f.request(route, "POST", choice, f.tokens.shipperA)).status, 404);
  const refusals: Array<[Record<string, unknown>, string]> = [
    [{ ...choice, vehicleId: f.carrierB.vehicle.id }, "vehicleId"],
    [{ ...choice, vehicleId: "no-such-truck" }, "vehicleId"],
    [{ driverUserId: first.userId }, "vehicleId"],
    [{ ...choice, driverUserId: f.carrierB.user.id }, "driverUserId"],
    [{ ...choice, driverUserId: f.shipperA.user.id }, "driverUserId"],
    [{ vehicleId: first.vehicleId }, "driverUserId"],
  ];
  for (const [body, field] of refusals) {
    const refused = await f.request(route, "POST", body, f.tokens.carrierA);
    assert.deepEqual([refused.status, refused.body.field], [400, field], JSON.stringify(body));
    assert.ok(/[.]$/.test(refused.body.detail), "detail is a sentence");
  }

  registerCustomerUser(f.store, { fullName: "Synthetic Dispatcher", phone: "8000000015" });
  inviteCarrierDriver(f.store, f.carrierA.user.id, { orgId: f.carrierA.org.id, phone: "8000000015", role: "DISPATCHER" });
  const dispatcherToken = await f.login("8000000015");
  const reassigned = await assign(f, f.trip.id, second, dispatcherToken);
  assert.equal(reassigned.status, 200, "a dispatcher may assign, and a new choice replaces the old");
  assert.equal(reassigned.body.trip.assignedDriverUserId, second.userId);

  f.store.anchorTrips.set(secondTripId, { ...f.store.anchorTrips.get(secondTripId)!, status: "COMPLETED" });
  const completed = await assign(f, secondTripId, first, f.tokens.carrierA);
  assert.deepEqual([completed.status, completed.body.error], [409, "trip_completed"]);

  const restored = loadStoreFromDisk(f.dataFilePath!);
  const kept = restored.anchorTrips.get(f.trip.id);
  assert.deepEqual([kept?.assignedVehicleId, kept?.assignedDriverUserId], [second.vehicleId, second.userId], "the assignment survives a restart");
  const rows = [...restored.auditEvents.values()].filter((event) => event.action === "TRIP_ASSIGNED");
  assert.deepEqual(rows.map((event) => [event.resourceType, event.previousState, event.newState]), [["trip", "UNASSIGNED", "ASSIGNED"], ["trip", "ASSIGNED", "ASSIGNED"]]);
  const auditText = JSON.stringify(rows);
  for (const named of [first.vehicleId, second.vehicleId, first.userId, second.userId, "KA01AB1234", "KA02XY9999", "Synthetic Driver"]) {
    assert.equal(auditText.includes(named), false, `${named} is not in the audit log`);
  }
});

test("naming a driver already on a trip in progress warns but still saves", async t => {
  const { f, first, second, secondTripId } = await fleetWithTwoDrivers(t);
  f.store.anchorTrips.set(f.trip.id, { ...f.trip, status: "IN_PROGRESS", assignedVehicleId: first.vehicleId, assignedDriverUserId: first.userId });
  const busy = await f.request(`/v1/pilot/anchor-trips/${secondTripId}/assignment`, "POST", { vehicleId: second.vehicleId, driverUserId: first.userId }, f.tokens.carrierA);
  assert.deepEqual([busy.status, busy.body.driverBusy, busy.body.trip.assignedDriverUserId], [200, true, first.userId]);
  const free = await assign(f, secondTripId, second, f.tokens.carrierA);
  assert.deepEqual([free.status, free.body.driverBusy], [200, false]);
});

test("the fleet list gives owners trucks, driver names and only the last 4 phone digits; drivers cannot read it", async t => {
  const { f, first, second } = await fleetWithTwoDrivers(t);
  const fleet = await f.request("/v1/pilot/carrier/fleet", "GET", undefined, f.tokens.carrierA);
  assert.equal(fleet.status, 200);
  assert.deepEqual(ids((fleet.body.vehicles as Array<{ id: string }>)), [f.carrierA.vehicle.id, first.vehicleId, second.vehicleId].sort());
  const vehicles = fleet.body.vehicles as Array<{ id: string; capacityKg: number }>;
  assert.deepEqual(
    Object.fromEntries(vehicles.map((vehicle) => [vehicle.id, vehicle.capacityKg])),
    { [f.carrierA.vehicle.id]: 1000, [first.vehicleId]: 1000, [second.vehicleId]: 1000 },
    "each truck carries its capacity, for Add a trip and the Company page",
  );
  const drivers = fleet.body.drivers as Array<{ userId: string; phoneLastFour?: string }>;
  assert.deepEqual(
    Object.fromEntries(drivers.map((driver) => [driver.userId, driver.phoneLastFour])),
    { [f.carrierA.user.id]: "0003", [first.userId]: "0013", [second.userId]: "0014" },
    "each person carries the last 4 digits only, so the office can tell people apart",
  );
  const text = JSON.stringify(fleet.body);
  for (const phone of ["8000000003", "8000000013", "8000000014"]) assert.equal(text.includes(phone), false, `${phone} stays on the server`);
  assert.equal(text.includes(f.carrierB.vehicle.id), false, "another carrier's trucks are not offered");
  assert.equal((await f.request("/v1/pilot/carrier/fleet", "GET", undefined, first.token)).status, 403);
  assert.equal((await f.request("/v1/pilot/carrier/fleet", "GET", undefined, f.tokens.shipperA)).status, 403);
});

test("a driver with no phone on record is listed by name only", async t => {
  const { f, first } = await fleetWithTwoDrivers(t);
  f.store.users.set(first.userId, { ...f.store.users.get(first.userId)!, phone: "" });
  const fleet = await f.request("/v1/pilot/carrier/fleet", "GET", undefined, f.tokens.carrierA);
  const row = (fleet.body.drivers as Array<Record<string, unknown>>).find((driver) => driver.userId === first.userId);
  assert.deepEqual(row, { userId: first.userId, displayName: "Synthetic Driver One" });
});

test("a truck with no capacity on record is listed with 0 kg, so Add a trip treats it as too small", async t => {
  const { f, first } = await fleetWithTwoDrivers(t);
  f.store.vehicles.set(first.vehicleId, { ...f.store.vehicles.get(first.vehicleId)!, capacityKg: 0 });
  const fleet = await f.request("/v1/pilot/carrier/fleet", "GET", undefined, f.tokens.carrierA);
  const truck = (fleet.body.vehicles as Array<{ id: string; capacityKg: number }>).find((vehicle) => vehicle.id === first.vehicleId);
  assert.equal(truck?.capacityKg, 0);
});

test("a trip the solo owner-operator publishes names them and their truck; a dispatcher's and older trips stay unassigned", async t => {
  const f = await httpFixture(t);
  const lane = { orgId: f.carrierA.org.id, originCity: "A", destCity: "B", windowStart: "2099-10-16", windowEnd: "2099-10-17", vehicleClass: "MEDIUM", capacityKg: 500 };
  const published = await f.request("/v1/pilot/anchor-trips", "POST", lane, f.tokens.carrierA);
  assert.equal(published.status, 201);
  assert.deepEqual(
    [published.body.trip.assignedDriverUserId, published.body.trip.assignedVehicleId, published.body.trip.assignedTruckNumber],
    [f.carrierA.user.id, f.carrierA.vehicle.id, "TESTA"],
  );
  const audit = [...loadStoreFromDisk(f.dataFilePath!).auditEvents.values()].filter((event) => event.action === "TRIP_ASSIGNED");
  assert.deepEqual(audit.map((event) => [event.previousState, event.newState]), [["UNASSIGNED", "ASSIGNED"]]);
  assert.equal(f.store.anchorTrips.get(f.trip.id)?.assignedDriverUserId, undefined, "a trip from before stays unassigned");

  registerCustomerUser(f.store, { fullName: "Synthetic Dispatcher", phone: "8000000015" });
  inviteCarrierDriver(f.store, f.carrierA.user.id, { orgId: f.carrierA.org.id, phone: "8000000015", role: "DISPATCHER" });
  const byDispatcher = await f.request("/v1/pilot/anchor-trips", "POST", lane, await f.login("8000000015"));
  assert.equal(byDispatcher.status, 201);
  assert.equal(byDispatcher.body.trip.assignedDriverUserId, undefined, "a dispatcher is not a driver, so nothing fills in");
});

test("a driver sees only the trips naming them and their shipments, on every route; owners see all; an unassigned driver sees nothing", async t => {
  const { f, first, second, secondTripId } = await fleetWithTwoDrivers(t);
  const third = await hireDriver(f, "8000000016", "Synthetic Driver Three", "KA03ZZ0001");
  assert.equal((await assign(f, f.trip.id, first, f.tokens.carrierA)).status, 200);
  assert.equal((await assign(f, secondTripId, second, f.tokens.carrierA)).status, 200);
  const mine = await bookAndAccept(f, f.trip.id);
  const theirs = await bookAndAccept(f, secondTripId);
  const get = (path: string, token: string) => f.request(path, "GET", undefined, token);

  assert.deepEqual(ids((await get("/v1/pilot/carrier/shipments", first.token)).body.shipments), [mine]);
  assert.deepEqual(ids((await get(`/v1/pilot/carrier/shipments?anchorTripId=${secondTripId}`, first.token)).body.shipments), []);
  assert.deepEqual(ids((await get("/v1/pilot/anchor-trips", first.token)).body.trips), [f.trip.id]);
  assert.equal((await get(`/v1/pilot/anchor-trips/${f.trip.id}`, first.token)).status, 200);
  assert.deepEqual(ids((await get("/v1/pilot/carrier/shipments", second.token)).body.shipments), [theirs]);

  const hidden: Array<[string, string]> = [
    ["GET", `/v1/pilot/anchor-trips/${secondTripId}`],
    ["POST", `/v1/pilot/anchor-trips/${secondTripId}/start`],
    ["POST", `/v1/pilot/anchor-trips/${secondTripId}/location`],
    ["POST", `/v1/pilot/anchor-trips/${secondTripId}/complete`],
    ["GET", `/shipments/${theirs}`],
    ["GET", `/shipments/${theirs}/tracking`],
    ["POST", `/shipments/${theirs}/driver-pod`],
    ["POST", `/v1/pilot/carrier/shipments/${theirs}/accept`],
    ["GET", `/v1/shipments/${theirs}/conversation/timeline`],
    ["GET", `/v1/shipments/${theirs}/conversation/messages`],
  ];
  for (const [method, path] of hidden) {
    assert.equal((await f.request(path, method, method === "POST" ? { lat: 12.9, lng: 77.6 } : undefined, first.token)).status, 404, `${method} ${path}`);
  }
  assert.equal((await get(`/shipments/${mine}/tracking`, first.token)).status, 200);
  assert.equal((await get(`/v1/shipments/${mine}/conversation/timeline`, first.token)).status, 200);

  const inbox = await get("/v1/notifications", first.token);
  assert.ok((inbox.body.notifications as Array<{ shipmentId: string }>).length > 0, "the driver hears about their own shipment");
  // Owner, 21 Oct 2026: the driver also hears that the trip is theirs, a notice with no shipment.
  const notices = inbox.body.notifications as Array<{ shipmentId: string; tripId?: string }>;
  assert.deepEqual(notices.filter((item) => item.tripId).map((item) => item.tripId), [f.trip.id]);
  assert.deepEqual([...new Set(notices.filter((item) => !item.tripId).map((item) => item.shipmentId))], [mine]);
  const grouped = await get("/v1/notifications/shipments", first.token);
  const rows = grouped.body.shipments as Array<{ shipmentId: string; tripId?: string }>;
  assert.deepEqual(rows.filter((group) => !group.tripId).map((group) => group.shipmentId), [mine]);

  addFinalTestEwayBill(f.store, mine);
  assert.equal((await f.request(`/v1/pilot/anchor-trips/${f.trip.id}/start`, "POST", {}, first.token)).status, 200, "a driver starts their own trip");
  addTestPodPhoto(f.store, mine);
  assert.equal((await f.request(`/shipments/${mine}/driver-pod`, "POST", {}, first.token)).status, 200, "and confirms delivery on it");

  assert.deepEqual(ids((await get("/v1/pilot/carrier/shipments", f.tokens.carrierA)).body.shipments), [mine, theirs].sort());
  assert.deepEqual(ids((await get("/v1/pilot/anchor-trips", f.tokens.carrierA)).body.trips), [f.trip.id, secondTripId].sort());

  assert.deepEqual((await get("/v1/pilot/carrier/shipments", third.token)).body.shipments, []);
  assert.deepEqual((await get("/v1/pilot/anchor-trips", third.token)).body.trips, []);
  assert.deepEqual((await get("/v1/notifications", third.token)).body.notifications, []);
  assert.equal((await get(`/v1/pilot/anchor-trips/${f.trip.id}`, third.token)).status, 404);
});

test("notifications from before an assignment stay hidden: the database inbox reader and the open route", async t => {
  const { f, first, second, secondTripId } = await fleetWithTwoDrivers(t);
  assert.equal((await assign(f, f.trip.id, first, f.tokens.carrierA)).status, 200);
  assert.equal((await assign(f, secondTripId, second, f.tokens.carrierA)).status, 200);
  const mine = await bookAndAccept(f, f.trip.id);
  const theirs = await bookAndAccept(f, secondTripId);
  // The database reader groups by recipient only, as a store holding notifications from before the change would.
  const databaseReader: GroupedInboxPageReader = async () => ({
    notificationSequence: f.store.notificationSequence,
    unreadCount: 2,
    groups: [mine, theirs].map((shipmentId) => ({ shipmentId, latestAtUtcMs: 1, unreadCount: 1, shipmentReference: shipmentId })),
  });
  const page = await authorizationContext.run({ principal: resolvePrincipal(f.store, first.userId), requestId: "synthetic" },
    () => listGroupedNotifications(f.store, 30, undefined, databaseReader));
  assert.deepEqual(page.shipments.map((group) => group.shipmentId), [mine]);

  const theirNotification = [...f.store.notifications.values()].find((item) => item.recipientUserId === second.userId && item.shipmentId === theirs);
  assert.ok(theirNotification, "the other driver was told about their shipment");
  f.store.notifications.set("synthetic-old", { ...theirNotification, id: "synthetic-old", recipientUserId: first.userId });
  assert.equal((await f.request("/v1/notifications/synthetic-old/open", "POST", {}, first.token)).status, 404);
  assert.equal((await f.request(`/v1/notifications/${theirNotification.id}/open`, "POST", {}, second.token)).status, 200);
});

test("the assigned truck reaches shipper, carrier and ops responses; finance, admin and ERP get none, and shippers never learn the driver", async t => {
  const { f, first } = await fleetWithTwoDrivers(t);
  assert.equal((await assign(f, f.trip.id, first, f.tokens.carrierA)).status, 200);
  const id = await bookAndAccept(f, f.trip.id);
  const get = (path: string, token: string) => f.request(path, "GET", undefined, token);

  assert.equal((await get(`/shipments/${id}`, f.tokens.shipperA)).body.shipment.assignedTruckNumber, "KA01AB1234");
  const carrierRow = ((await get("/v1/pilot/carrier/shipments", f.tokens.carrierA)).body.shipments as Array<{ id: string; assignedTruckNumber?: string }>).find((s) => s.id === id);
  assert.equal(carrierRow?.assignedTruckNumber, "KA01AB1234");
  assert.equal((await get(`/ops/shipments/${id}`, f.tokens.ops)).body.shipment.assignedTruckNumber, "KA01AB1234");
  for (const token of [f.tokens.finance, f.tokens.admin]) {
    const view = await get(`/ops/shipments/${id}`, token);
    assert.equal(view.status, 200);
    assert.equal(view.body.shipment.assignedTruckNumber, undefined);
  }

  for (const path of [`/shipments/${id}`, "/shipments", `/shipments/${id}/tracking`]) {
    const text = JSON.stringify((await get(path, f.tokens.shipperA)).body);
    for (const driverDetail of [first.userId, "Synthetic Driver One", "assignedDriver", "assignedVehicleId"]) {
      assert.equal(text.includes(driverDetail), false, `${driverDetail} reached the shipper on ${path}`);
    }
  }

  const erp = JSON.stringify([getIntegrationShipmentSnapshot(f.store, f.shipperA.org.id, id), getIntegrationShipmentTracking(f.store, f.shipperA.org.id, id)]);
  assert.equal(erp.includes("assigned"), false, "ERP responses keep their shape");
  assert.equal(erp.includes(first.userId), false);
});

test("before the carrier accepts, the shipper sees the trip's truck, never the driver, and no transporter ID yet", async t => {
  const { f, first } = await fleetWithTwoDrivers(t);
  f.store.organizations.set(f.carrierA.org.id, { ...f.store.organizations.get(f.carrierA.org.id)!, transporterId: "29ABCDE1234F1Z5" });
  assert.equal((await assign(f, f.trip.id, first, f.tokens.carrierA)).status, 200);
  const booking = await f.book(f.tokens.shipperA, { anchorTripId: f.trip.id });
  assert.equal(booking.status, 201);
  const id = booking.body.shipment.id as string;
  const get = (path: string) => f.request(path, "GET", undefined, f.tokens.shipperA);

  const view = (await get(`/shipments/${id}`)).body.shipment;
  assert.deepEqual([view.status, view.assignedTruckNumber, "carrierTransporterId" in view], ["PENDING_CARRIER_ACCEPT", "KA01AB1234", false],
    "the truck shows at once; the transporter ID waits for acceptance");
  const row = ((await get("/shipments")).body.shipments as Array<{ id: string; assignedTruckNumber?: string }>).find((s) => s.id === id);
  assert.equal(row?.assignedTruckNumber, "KA01AB1234");
  for (const path of [`/shipments/${id}`, "/shipments", `/shipments/${id}/tracking`]) {
    const text = JSON.stringify((await get(path)).body);
    for (const driverDetail of [first.userId, "Synthetic Driver One", "assignedDriver", "assignedVehicleId"]) {
      assert.equal(text.includes(driverDetail), false, `${driverDetail} reached the shipper on ${path} before acceptance`);
    }
  }

  // The solo owner-operator's truck is named when the trip is published, so it too shows before acceptance.
  const solo = await httpFixture(t);
  const lane = { orgId: solo.carrierA.org.id, originCity: "A", destCity: "B", windowStart: "2099-10-16", windowEnd: "2099-10-17", vehicleClass: "MEDIUM", capacityKg: 500 };
  const published = await solo.request("/v1/pilot/anchor-trips", "POST", lane, solo.tokens.carrierA);
  assert.equal(published.status, 201);
  const onPublished = await solo.book(solo.tokens.shipperA, { anchorTripId: published.body.trip.id });
  assert.equal(onPublished.status, 201);
  const soloView = (await solo.request(`/shipments/${onPublished.body.shipment.id}`, "GET", undefined, solo.tokens.shipperA)).body.shipment;
  assert.deepEqual([soloView.status, soloView.assignedTruckNumber], ["PENDING_CARRIER_ACCEPT", "TESTA"]);
  assert.equal(JSON.stringify(soloView).includes(solo.carrierA.user.id), false, "the owner-driver is not named to the shipper");
});

test("a trip from before assignment existed stays with the driver who started it, finished or not; one never started is no driver's", async t => {
  const { f, first, second, secondTripId } = await fleetWithTwoDrivers(t);
  const delivered = await bookAndAccept(f, f.trip.id);
  const refunded = await bookAndAccept(f, f.trip.id);
  // Written directly: since this change a driver cannot start a trip that names nobody, as one could before it.
  f.store.anchorTrips.set(f.trip.id, { ...f.store.anchorTrips.get(f.trip.id)!, status: "IN_PROGRESS", startedAtUtcMs: Date.now(), startedByUserId: first.userId });
  // Saved as the old data was, with nobody's request behind it: a person is not told of their own action, and
  // the driver's next request would otherwise count as the one that started the trip.
  await authorizationContext.run({ system: true, requestId: "synthetic-legacy-start" }, () => f.persist());
  const get = (path: string, token: string) => f.request(path, "GET", undefined, token);
  const ping = { lat: 12.9, lng: 77.6 };

  assert.deepEqual(ids((await get("/v1/pilot/anchor-trips", first.token)).body.trips), [f.trip.id]);
  assert.deepEqual(ids((await get("/v1/pilot/carrier/shipments", first.token)).body.shipments), [delivered, refunded].sort());
  assert.deepEqual(ids((await get("/v1/pilot/anchor-trips", second.token)).body.trips), [], "an open trip that names nobody is no driver's");
  const hiddenFromOthers: Array<[string, string]> = [
    ["GET", `/v1/pilot/anchor-trips/${f.trip.id}`],
    ["POST", `/v1/pilot/anchor-trips/${f.trip.id}/location`],
    ["POST", `/shipments/${delivered}/driver-pod`],
    ["POST", `/v1/pilot/anchor-trips/${f.trip.id}/complete`],
    ["GET", `/v1/pilot/anchor-trips/${secondTripId}`],
  ];
  for (const [method, path] of hiddenFromOthers) {
    assert.equal((await f.request(path, method, method === "POST" ? ping : undefined, second.token)).status, 404, `${method} ${path}`);
  }
  assert.equal((await get(`/v1/pilot/anchor-trips/${secondTripId}`, first.token)).status, 404);

  assert.equal((await f.request(`/v1/pilot/anchor-trips/${f.trip.id}/location`, "POST", ping, first.token)).status, 200);
  const heard = (await get("/v1/notifications", first.token)).body.notifications as Array<{ shipmentId: string }>;
  assert.deepEqual([...new Set(heard.map((item) => item.shipmentId))].sort(), [delivered, refunded].sort(), "notifications pick up the same rule");
  assert.deepEqual((await get("/v1/notifications", second.token)).body.notifications, []);
  addTestPodPhoto(f.store, delivered);
  assert.equal((await f.request(`/shipments/${delivered}/driver-pod`, "POST", {}, first.token)).status, 200);
  assert.equal((await f.request(`/shipments/${refunded}/fail-refund`, "POST", {}, f.tokens.finance)).status, 200, "the other booking leaves the trip another way");
  const completed = await f.request(`/v1/pilot/anchor-trips/${f.trip.id}/complete`, "POST", {}, first.token);
  assert.deepEqual([completed.status, completed.body.trip?.status], [200, "COMPLETED"]);
  assert.equal((await get(`/v1/pilot/anchor-trips/${f.trip.id}`, first.token)).status, 200, "the finished trip stays with the driver who drove it");
  assert.equal((await get(`/v1/pilot/anchor-trips/${f.trip.id}`, second.token)).status, 404);

  // A trip that names a driver goes by that alone, whoever started it.
  f.store.anchorTrips.set(secondTripId, { ...f.store.anchorTrips.get(secondTripId)!, status: "IN_PROGRESS", startedByUserId: first.userId, assignedVehicleId: second.vehicleId, assignedDriverUserId: second.userId });
  assert.equal((await get(`/v1/pilot/anchor-trips/${secondTripId}`, first.token)).status, 404);
  assert.equal((await get(`/v1/pilot/anchor-trips/${secondTripId}`, second.token)).status, 200);
});

test("when the last proof of delivery completes a trip from before assignment, its driver still sees the trip and the shipment", async t => {
  const { f, first, second } = await fleetWithTwoDrivers(t);
  const shipmentId = await bookAndAccept(f, f.trip.id);
  // Written directly, as in the test above.
  f.store.anchorTrips.set(f.trip.id, { ...f.store.anchorTrips.get(f.trip.id)!, status: "IN_PROGRESS", startedAtUtcMs: Date.now(), startedByUserId: first.userId });
  const get = (path: string, token: string) => f.request(path, "GET", undefined, token);

  addTestPodPhoto(f.store, shipmentId);
  assert.equal((await f.request(`/shipments/${shipmentId}/driver-pod`, "POST", {}, first.token)).status, 200);
  assert.equal(f.store.anchorTrips.get(f.trip.id)?.status, "COMPLETED", "precondition: the last proof of delivery completes the trip");
  const reloaded = await get(`/v1/pilot/anchor-trips/${f.trip.id}`, first.token);
  assert.deepEqual([reloaded.status, reloaded.body.trip?.status], [200, "COMPLETED"], "the trip screen's reload finds the finished trip");
  assert.deepEqual(ids((await get(`/v1/pilot/carrier/shipments?anchorTripId=${f.trip.id}`, first.token)).body.shipments), [shipmentId]);
  assert.equal((await get(`/v1/pilot/anchor-trips/${f.trip.id}`, second.token)).status, 404);
  assert.deepEqual(ids((await get("/v1/pilot/carrier/shipments", second.token)).body.shipments), []);
});

test("a driver cannot change a truck named on a trip that is not finished; the owner can; a truck number has at most 20 characters", async t => {
  const { f, first, second, secondTripId } = await fleetWithTwoDrivers(t);
  const editTruck = (vehicleRegistrationNumber: string, token: string) => f.request("/v1/pilot/me/vehicle", "PATCH", { vehicleRegistrationNumber }, token);
  assert.equal((await editTruck("KA05AA0001", first.token)).status, 200, "a truck on no trip can change");

  // The owner puts the first driver's truck on the second driver's trip, as the demo's Step 5 does.
  const route = `/v1/pilot/anchor-trips/${secondTripId}/assignment`;
  assert.equal((await f.request(route, "POST", { vehicleId: first.vehicleId, driverUserId: second.userId }, f.tokens.carrierA)).status, 200);
  const refused = await editTruck("KA01AB1234", first.token);
  assert.deepEqual([refused.status, refused.body.error, refused.body.detail],
    [409, "truck_on_unfinished_trip", "This truck is on a trip that is not finished. Ask your carrier to change it."]);
  assert.equal(f.store.vehicles.get(first.vehicleId)?.registrationNumber, "KA05AA0001", "the truck the shipper reads stays as it was");
  assert.equal((await f.request("/v1/pilot/me/vehicle", "PATCH", { vehicleCapacityKg: 900 }, first.token)).status, 409, "any change to that truck");

  // The other direction: a driver cannot rename their own truck to make a bill mismatch go away.
  assert.equal((await f.request(route, "POST", { vehicleId: second.vehicleId, driverUserId: second.userId }, f.tokens.carrierA)).status, 200);
  assert.equal((await editTruck("KA01AB1234", second.token)).status, 409);
  assert.equal((await editTruck("KA05AA0002", first.token)).status, 200, "a truck taken off the trip can change again");

  f.store.anchorTrips.set(secondTripId, { ...f.store.anchorTrips.get(secondTripId)!, status: "COMPLETED" });
  assert.equal((await editTruck("KA02XY9998", second.token)).status, 200, "once the trip is complete the driver may change it");

  assert.equal((await f.request(`/v1/pilot/anchor-trips/${f.trip.id}/assignment`, "POST", { vehicleId: f.carrierA.vehicle.id, driverUserId: first.userId }, f.tokens.carrierA)).status, 200);
  assert.equal((await editTruck("TEST-A2", f.tokens.carrierA)).status, 200, "the owner is not refused, and forms like TEST-A still pass");
  const tooLong = await editTruck(` ${"K".repeat(21)} `, f.tokens.carrierA);
  assert.deepEqual([tooLong.status, tooLong.body.field, tooLong.body.detail], [400, "vehicleRegistrationNumber", "A truck number can have at most 20 characters."]);
  assert.equal((await editTruck(` ${"K".repeat(20)} `, f.tokens.carrierA)).status, 200, "20 characters after trimming is allowed");
});

test("a truck number has at most 20 characters when a carrier registers and when a driver is invited", async t => {
  const f = await httpFixture(t);
  const tooLong = "K".repeat(21);
  const refusal = [400, "vehicleRegistrationNumber", "A truck number can have at most 20 characters."];
  const registration = await f.request("/v1/pilot/driver/register", "POST", {
    fullName: "Synthetic Carrier C", phone: "8000000017", orgDisplayName: "Synthetic Carrier C",
    vehicleRegistrationNumber: tooLong, vehicleClass: "MEDIUM", vehicleCapacityKg: 1000,
  });
  assert.deepEqual([registration.status, registration.body.field, registration.body.detail], refusal);
  assert.equal([...f.store.users.values()].some((user) => user.phone === "8000000017"), false, "nothing was registered");

  registerCustomerUser(f.store, { fullName: "Synthetic Driver", phone: "8000000013" });
  const invite = { orgId: f.carrierA.org.id, phone: "8000000013", role: "DRIVER", vehicleClass: "MEDIUM", vehicleCapacityKg: 1000 };
  const invited = await f.request("/v1/pilot/carrier/drivers/invite", "POST", { ...invite, vehicleRegistrationNumber: tooLong }, f.tokens.carrierA);
  assert.deepEqual([invited.status, invited.body.field, invited.body.detail], refusal);
  const allowed = await f.request("/v1/pilot/carrier/drivers/invite", "POST", { ...invite, vehicleRegistrationNumber: "K".repeat(20) }, f.tokens.carrierA);
  assert.equal(allowed.status, 201, "20 characters is allowed");
});

test("an owner-driver whose carrier became a fleet by inviting a driver publishes a trip that stays unassigned", async t => {
  const f = await httpFixture(t);
  registerCustomerUser(f.store, { fullName: "Synthetic Driver One", phone: "8000000013" });
  inviteCarrierDriver(f.store, f.carrierA.user.id, { orgId: f.carrierA.org.id, phone: "8000000013", role: "DRIVER", vehicleRegistrationNumber: "KA02XY9999", vehicleClass: "MEDIUM", vehicleCapacityKg: 1000 });
  assert.equal(f.store.organizations.get(f.carrierA.org.id)?.kind, "CARRIER_FLEET", "precondition: inviting a driver makes the carrier a fleet");
  assert.equal(f.store.memberships.get(`${f.carrierA.user.id}:${f.carrierA.org.id}`)?.role, "OWNER_DRIVER", "precondition: the owner keeps their role");
  const lane = { orgId: f.carrierA.org.id, originCity: "A", destCity: "B", windowStart: "2099-10-16", windowEnd: "2099-10-17", vehicleClass: "MEDIUM", capacityKg: 500 };
  const published = await f.request("/v1/pilot/anchor-trips", "POST", lane, f.tokens.carrierA);
  assert.equal(published.status, 201);
  assert.deepEqual([published.body.trip.assignedDriverUserId, published.body.trip.assignedVehicleId], [undefined, undefined]);
  const audit = [...loadStoreFromDisk(f.dataFilePath!).auditEvents.values()].filter((event) => event.action === "TRIP_ASSIGNED");
  assert.deepEqual(audit, [], "nothing was assigned");
});

test("public trip lists and the eligible-trip search carry neither the truck nor the driver", async t => {
  const f = await httpFixture(t);
  const lane = {
    orgId: f.carrierA.org.id, originCity: "Bengaluru", destCity: "Chennai", origin: { lat: 12.97, lng: 77.59 }, destination: { lat: 13.08, lng: 80.27 },
    windowStart: "2099-10-16", windowEnd: "2099-10-17", vehicleClass: "MEDIUM", capacityKg: 500,
  };
  const published = await f.request("/v1/pilot/anchor-trips", "POST", lane, f.tokens.carrierA);
  assert.equal(published.status, 201);
  const tripId = published.body.trip.id as string;
  assert.equal(f.store.anchorTrips.get(tripId)?.assignedDriverUserId, f.carrierA.user.id, "precondition: the solo owner-operator's trip names them");
  const search = "/v1/customer/eligible-anchor-trips?pickupLat=12.97&pickupLng=77.59&dropLat=13.08&dropLng=80.27&weightKg=10";
  for (const path of ["/anchor-trips", `/anchor-trips/${tripId}`, search]) {
    const response = await f.request(path);
    assert.equal(response.status, 200, path);
    const text = JSON.stringify(response.body);
    assert.ok(text.includes(tripId), `${path} lists the trip`);
    for (const field of ["assignedVehicleId", "assignedDriverUserId", "assignedTruckNumber", "assignedDriverName"]) {
      assert.equal(text.includes(field), false, `${field} on ${path}`);
    }
  }
});
