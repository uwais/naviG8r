// A trip must fit one of its company's trucks, and a truck named for a trip must carry the trip's kilograms.
// Hand test, Dec 2026: an owner with two Medium 1,000 kg trucks published a Large 10,000 kg trip.
import test from "node:test";
import assert from "node:assert/strict";
import { httpFixture } from "../test/httpFixtures.ts";
import { inviteCarrierDriver, registerCustomerUser } from "./services.ts";
import { markInactive } from "./softDelete.ts";
import { kilogramsLabel } from "./tripFitsCompanyTrucks.ts";
import type { VehicleClass } from "./types.ts";

type Fixture = Awaited<ReturnType<typeof httpFixture>>;

const publishRoute = "/v1/pilot/anchor-trips";
const lane = (f: Fixture, vehicleClass: unknown, capacityKg: number) =>
  ({ orgId: f.carrierA.org.id, originCity: "A", destCity: "B", windowStart: "2099-10-16", windowEnd: "2099-10-17", vehicleClass, capacityKg });

/** A truck for carrier A beside the fixture's Medium 1,000 kg one. */
function addTruck(f: Fixture, vehicleClass: VehicleClass, capacityKg: number, id = `veh_extra_${vehicleClass}_${capacityKg}`): string {
  f.store.vehicles.set(id, { id, orgId: f.carrierA.org.id, registrationNumber: `KA01ZZ${capacityKg}`, vehicleClass, capacityKg, createdAtUtcMs: Date.now() });
  return id;
}

const tripCount = (f: Fixture) => f.store.anchorTrips.size;

test("a trip bigger than every truck is refused, naming the biggest truck; nothing is published", async t => {
  const f = await httpFixture(t);
  const before = tripCount(f);
  for (const [size, kg] of [["LARGE", 10_000], ["MEDIUM", 5000], ["LARGE", 500]] as const) {
    const refused = await f.request(publishRoute, "POST", lane(f, size, kg), f.tokens.carrierA);
    assert.deepEqual(
      [refused.status, refused.body.error, refused.body.detail],
      [409, "no_truck_fits_trip", "None of your trucks can carry this. Your biggest truck is a Medium truck that carries 1,000 kg."],
      `${size} ${kg}`,
    );
  }
  assert.equal(tripCount(f), before);

  addTruck(f, "SMALL", 100_000);
  const grouped = await f.request(publishRoute, "POST", lane(f, "LARGE", 2000), f.tokens.carrierA);
  assert.equal(grouped.body.detail, "None of your trucks can carry this. Your biggest truck is a Medium truck that carries 1,000 kg.",
    "with no truck of the trip's size or bigger, the biggest size is named");
  f.store.vehicles.set(f.carrierA.vehicle.id, markInactive(f.store.vehicles.get(f.carrierA.vehicle.id)!, Date.now(), "TEST"));
  const indianGrouping = await f.request(publishRoute, "POST", lane(f, "MEDIUM", 500), f.tokens.carrierA);
  assert.equal(indianGrouping.body.detail, "None of your trucks can carry this. Your biggest truck is a Small truck that carries 1,00,000 kg.");
});

test("a truck of the same size or bigger with enough kilograms fits: a Large truck carries a Medium trip", async t => {
  const f = await httpFixture(t);
  addTruck(f, "LARGE", 5000);
  for (const [size, kg] of [["MEDIUM", 5000], ["SMALL", 3000], ["LARGE", 5000], ["MEDIUM", 1000]] as const) {
    const published = await f.request(publishRoute, "POST", lane(f, size, kg), f.tokens.carrierA);
    assert.equal(published.status, 201, `${size} ${kg}`);
    assert.deepEqual([published.body.trip.vehicleClass, published.body.trip.capacityKg], [size, kg]);
  }
  const tooHeavy = await f.request(publishRoute, "POST", lane(f, "LARGE", 5001), f.tokens.carrierA);
  assert.equal(tooHeavy.body.detail, "None of your trucks can carry this. Your biggest truck is a Large truck that carries 5,000 kg.");
});

test("a size that is not Small, Medium or Large is refused", async t => {
  const f = await httpFixture(t);
  const before = tripCount(f);
  for (const size of ["HUGE", "medium", "", undefined, 2]) {
    const refused = await f.request(publishRoute, "POST", lane(f, size, 500), f.tokens.carrierA);
    assert.deepEqual([refused.status, refused.body.error, refused.body.detail, refused.body.field], [400, "invalid_vehicleClass", "Choose a truck size.", "vehicleClass"], String(size));
  }
  assert.equal(tripCount(f), before);
});

test("a deleted truck does not count, and a company with no trucks is told to add one", async t => {
  const f = await httpFixture(t);
  const largeId = addTruck(f, "LARGE", 10_000);
  f.store.vehicles.set(largeId, markInactive(f.store.vehicles.get(largeId)!, Date.now(), "TEST"));
  const refused = await f.request(publishRoute, "POST", lane(f, "LARGE", 10_000), f.tokens.carrierA);
  assert.deepEqual([refused.status, refused.body.detail], [409, "None of your trucks can carry this. Your biggest truck is a Medium truck that carries 1,000 kg."]);

  f.store.vehicles.set(f.carrierA.vehicle.id, markInactive(f.store.vehicles.get(f.carrierA.vehicle.id)!, Date.now(), "TEST"));
  const before = tripCount(f);
  const noTrucks = await f.request(publishRoute, "POST", lane(f, "SMALL", 100), f.tokens.carrierA);
  assert.deepEqual(
    [noTrucks.status, noTrucks.body.error, noTrucks.body.detail],
    [409, "company_has_no_trucks", "Add a truck before adding a trip. To add a truck, invite its driver from Profile."],
  );
  assert.equal(tripCount(f), before);
});

test("Ops adding a trip for a carrier meets the same rule", async t => {
  const f = await httpFixture(t);
  const assisted = { "x-reason-code": "CARRIER_REQUEST", "x-effective-actor-id": f.carrierA.user.id };
  const refused = await f.request(publishRoute, "POST", lane(f, "LARGE", 10_000), f.tokens.ops, assisted);
  assert.deepEqual([refused.status, refused.body.error], [409, "no_truck_fits_trip"]);
  const fits = await f.request(publishRoute, "POST", lane(f, "MEDIUM", 1000), f.tokens.ops, assisted);
  assert.equal(fits.status, 201);
});

/** Carrier A becomes a fleet with a driver on a Large 10,000 kg truck, and adds a Medium 5,000 kg trip. */
async function fleetWithBigTrip(f: Fixture) {
  registerCustomerUser(f.store, { fullName: "Synthetic Driver One", phone: "8000000013" });
  const hired = inviteCarrierDriver(f.store, f.carrierA.user.id, { orgId: f.carrierA.org.id, phone: "8000000013", role: "DRIVER", vehicleRegistrationNumber: "KA01AB1234", vehicleClass: "LARGE", vehicleCapacityKg: 10_000 });
  const published = await f.request(publishRoute, "POST", lane(f, "MEDIUM", 5000), f.tokens.carrierA);
  assert.equal(published.status, 201);
  return { driverUserId: hired.user.id, bigTruckId: hired.vehicle.id, tripId: published.body.trip.id as string };
}

const tooSmallSentence = "This truck carries 1,000 kg. The trip offers 5,000 kg. Choose a bigger truck.";

test("naming a truck that carries less than the trip offers is refused on the trip screen", async t => {
  const f = await httpFixture(t);
  const { driverUserId, bigTruckId, tripId } = await fleetWithBigTrip(f);
  const route = `/v1/pilot/anchor-trips/${tripId}/assignment`;
  const refused = await f.request(route, "POST", { vehicleId: f.carrierA.vehicle.id, driverUserId }, f.tokens.carrierA);
  assert.deepEqual(
    [refused.status, refused.body.error, refused.body.detail, refused.body.field],
    [409, "truck_too_small_for_trip", tooSmallSentence, "vehicleId"],
  );
  assert.equal(f.store.anchorTrips.get(tripId)?.assignedVehicleId, undefined, "nothing saved");
  const saved = await f.request(route, "POST", { vehicleId: bigTruckId, driverUserId }, f.tokens.carrierA);
  assert.equal(saved.status, 200);
  const other = await f.request(route, "POST", { vehicleId: "no-such-truck", driverUserId }, f.tokens.carrierA);
  assert.deepEqual([other.status, other.body.error], [400, "invalid_trip_assignment"], "the fleet check is as before");
});

test("naming a truck that carries less than the trip offers is refused when accepting; nothing is accepted", async t => {
  const f = await httpFixture(t);
  const { bigTruckId, tripId } = await fleetWithBigTrip(f);
  const booking = await f.book(f.tokens.shipperA, { anchorTripId: tripId });
  assert.equal(booking.status, 201);
  const shipmentId = booking.body.shipment.id as string;
  const accept = (vehicleId: string) => f.request(`/v1/pilot/carrier/shipments/${shipmentId}/accept`, "POST", { vehicleId }, f.tokens.carrierA);
  const refused = await accept(f.carrierA.vehicle.id);
  assert.deepEqual([refused.status, refused.body.error, refused.body.detail], [409, "truck_too_small_for_trip", tooSmallSentence]);
  assert.equal(f.store.shipments.get(shipmentId)?.status, "PENDING_CARRIER_ACCEPT");
  assert.equal(f.store.anchorTrips.get(tripId)?.assignedVehicleId, undefined);
  const accepted = await accept(bigTruckId);
  assert.equal(accepted.status, 200);
  assert.equal(f.store.anchorTrips.get(tripId)?.assignedVehicleId, bigTruckId);
});

test("a trip named on a too-small truck before this rule keeps that truck while its driver changes", async t => {
  const f = await httpFixture(t);
  const { driverUserId, tripId } = await fleetWithBigTrip(f);
  // Written directly: a Medium 5,000 kg trip on the owner's 1,000 kg truck, named before the rule existed.
  f.store.anchorTrips.set(tripId, { ...f.store.anchorTrips.get(tripId)!, assignedVehicleId: f.carrierA.vehicle.id, assignedDriverUserId: f.carrierA.user.id });
  const route = `/v1/pilot/anchor-trips/${tripId}/assignment`;
  const driverOnly = await f.request(route, "POST", { vehicleId: f.carrierA.vehicle.id, driverUserId }, f.tokens.carrierA);
  assert.equal(driverOnly.status, 200, "only the driver changed");
  assert.deepEqual([f.store.anchorTrips.get(tripId)?.assignedVehicleId, f.store.anchorTrips.get(tripId)?.assignedDriverUserId], [f.carrierA.vehicle.id, driverUserId]);

  const otherSmall = addTruck(f, "MEDIUM", 2000);
  const changed = await f.request(route, "POST", { vehicleId: otherSmall, driverUserId }, f.tokens.carrierA);
  assert.deepEqual([changed.status, changed.body.detail], [409, "This truck carries 2,000 kg. The trip offers 5,000 kg. Choose a bigger truck."],
    "changing to another truck is checked");
  assert.equal(f.store.anchorTrips.get(tripId)?.assignedVehicleId, f.carrierA.vehicle.id);

  // Accepting onto that trip keeps its truck: a vehicleId is ignored when the trip names one, so nothing is checked.
  const booking = await f.book(f.tokens.shipperA, { anchorTripId: tripId });
  assert.equal(booking.status, 201);
  const accepted = await f.request(`/v1/pilot/carrier/shipments/${booking.body.shipment.id}/accept`, "POST", { vehicleId: otherSmall }, f.tokens.carrierA);
  assert.equal(accepted.status, 200);
  assert.equal(f.store.anchorTrips.get(tripId)?.assignedVehicleId, f.carrierA.vehicle.id);
});

test("an owner cannot lower a truck's kilograms below an unfinished trip it is named on", async t => {
  const f = await httpFixture(t);
  const editKilograms = (vehicleCapacityKg: number) => f.request("/v1/pilot/me/vehicle", "PATCH", { vehicleCapacityKg }, f.tokens.carrierA);
  assert.equal((await editKilograms(5000)).status, 200, "raising is never refused");
  // A solo owner-operator's trip is named on their own truck when it is added.
  const published = await f.request(publishRoute, "POST", lane(f, "MEDIUM", 5000), f.tokens.carrierA);
  assert.equal(published.status, 201);
  const tripId = published.body.trip.id as string;
  assert.equal(f.store.anchorTrips.get(tripId)?.assignedVehicleId, f.carrierA.vehicle.id, "precondition: the trip names the truck");

  const refused = await editKilograms(4000);
  assert.deepEqual(
    [refused.status, refused.body.error, refused.body.detail, refused.body.field],
    [409, "truck_too_small_for_trip", "This truck is on a trip that offers 5,000 kg. Enter 5,000 kg or more.", "vehicleCapacityKg"],
  );
  assert.equal(f.store.vehicles.get(f.carrierA.vehicle.id)?.capacityKg, 5000, "nothing saved");
  const registration = await f.request("/v1/pilot/me/vehicle", "PATCH", { vehicleRegistrationNumber: "TEST-A3" }, f.tokens.carrierA);
  assert.equal(registration.status, 200, "other fields still change");
  assert.equal((await editKilograms(5000)).status, 200, "the trip's own kilograms are enough");

  // A trip from before this rule offers more than the truck carries: raising toward it is not refused.
  f.store.anchorTrips.set(tripId, { ...f.store.anchorTrips.get(tripId)!, capacityKg: 9000 });
  assert.equal((await editKilograms(6000)).status, 200);
  assert.equal((await editKilograms(5500)).status, 409, "lowering still is");

  f.store.anchorTrips.set(tripId, { ...f.store.anchorTrips.get(tripId)!, status: "COMPLETED" });
  assert.equal((await editKilograms(500)).status, 200, "a finished trip holds nothing");
});

test("the refusal names the truck with the most kilograms of the trip's size or bigger", async t => {
  const f = await httpFixture(t);
  addTruck(f, "MEDIUM", 8000);
  addTruck(f, "LARGE", 5000);
  const refused = await f.request(publishRoute, "POST", lane(f, "MEDIUM", 9000), f.tokens.carrierA);
  assert.equal(refused.body.detail, "None of your trucks can carry this. Your biggest truck is a Medium truck that carries 8,000 kg.",
    "a Medium trip can lower to 8,000 kg, not only to the Large truck's 5,000 kg");
  const large = await f.request(publishRoute, "POST", lane(f, "LARGE", 6000), f.tokens.carrierA);
  assert.equal(large.body.detail, "None of your trucks can carry this. Your biggest truck is a Large truck that carries 5,000 kg.");
});

test("kilograms are grouped the Indian way", () => {
  assert.equal(kilogramsLabel(100000), "1,00,000 kg");
  assert.equal(kilogramsLabel(1000), "1,000 kg");
});

test("the retired POST /anchor-trips answers 410 and publishes nothing, so the rule does not need to cover it", async t => {
  const f = await httpFixture(t);
  const before = tripCount(f);
  const legacy = await f.request("/anchor-trips", "POST", { carrierId: f.carrierA.org.id, originCity: "A", destCity: "B", windowStart: "2099-10-16", windowEnd: "2099-10-17", vehicleClass: "LARGE", capacityKg: 10_000 }, f.tokens.carrierA);
  assert.deepEqual([legacy.status, legacy.body.error], [410, "legacy_route_retired"]);
  assert.equal(tripCount(f), before);
});
