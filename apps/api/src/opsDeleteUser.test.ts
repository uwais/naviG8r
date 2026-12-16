import { asUser, internalUser } from "../test/fixtures.ts";
import { bookTestShipment, registerCompliantCarrier } from "../test/fixtures.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createStore } from "./store.ts";
import {
  ApiError,
  completeAnchorTripAsPilot,
  inviteCarrierDriver,
  opsDeleteUser,
  publishAnchorTripAsPilotDriver,
  registerCustomerUser,
  tripHasBookings,
} from "./services.ts";
import { isActiveEntity } from "./softDelete.ts";
import { cancelTrip } from "./tripCancel.ts";
import { expireUnpaidBooking } from "./unpaidBookingExpiry.ts";

function grantOps(store: ReturnType<typeof createStore>, phone: string) {
  return internalUser(store, "ADMIN", `admin-${phone}`);
}

test("opsDeleteUser soft-deactivates sole-owned carrier org (audit retained)", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000001");
  const driver = registerCompliantCarrier(store, {
    fullName: "Delete Me",
    phone: "9000000002",
    orgDisplayName: "Doomed Cargo",
    vehicleRegistrationNumber: "HR26DEL1",
    vehicleClass: "MEDIUM",
    vehicleCapacityKg: 4000,
  });
  const trip = publishAnchorTripAsPilotDriver(store, {
    userId: driver.user.id,
    orgId: driver.org.id,
    originCity: "Gurugram",
    destCity: "Jaipur",
    windowStart: "2099-04-24T00:00:00+05:30",
    windowEnd: "2099-04-25T23:59:59+05:30",
    vehicleClass: "MEDIUM",
    capacityKg: 1000,
  });

  const out = opsDeleteUser(store, { actingUserId: ops.userId, userId: driver.user.id });

  assert.equal(out.deactivatedUserId, driver.user.id);
  assert.ok(out.cascadedOrgIds.includes(driver.org.id));
  assert.ok(out.deactivatedTripIds.includes(trip.id));

  // Rows retained for audit
  assert.equal(store.users.has(driver.user.id), true);
  assert.equal(store.organizations.has(driver.org.id), true);
  assert.equal(store.vehicles.has(driver.vehicle.id), true);
  assert.equal(store.anchorTrips.has(trip.id), true);

  assert.equal(isActiveEntity(store.users.get(driver.user.id)), false);
  assert.equal(isActiveEntity(store.organizations.get(driver.org.id)), false);
  assert.equal(isActiveEntity(store.vehicles.get(driver.vehicle.id)), false);
  assert.equal(isActiveEntity(store.anchorTrips.get(trip.id)), false);
  assert.equal(store.users.get(driver.user.id)?.inactiveReason, "ops_user_deactivate");
});

test("opsDeleteUser blocks active shipments without force", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000011");
  const driver = registerCompliantCarrier(store, {
    fullName: "Active Driver",
    phone: "9000000012",
    orgDisplayName: "Active Cargo",
    vehicleRegistrationNumber: "HR26ACT1",
    vehicleClass: "MEDIUM",
    vehicleCapacityKg: 4000,
  });
  const trip = publishAnchorTripAsPilotDriver(store, {
    userId: driver.user.id,
    orgId: driver.org.id,
    originCity: "Gurugram",
    destCity: "Jaipur",
    windowStart: "2099-04-24T00:00:00+05:30",
    windowEnd: "2099-04-25T23:59:59+05:30",
    vehicleClass: "MEDIUM",
    capacityKg: 1000,
  });
  bookTestShipment(store, {
    anchorTripId: trip.id,
    customerOrgName: "Acme",
    weightKg: 100,
    pickupAddress: "A",
    dropAddress: "B",
  });

  assert.throws(
    () => opsDeleteUser(store, { actingUserId: ops.userId, userId: driver.user.id }),
    (e: unknown) => e instanceof ApiError && e.message === "active_work_exists",
  );

  const out = opsDeleteUser(store, { actingUserId: ops.userId, userId: driver.user.id, force: true });
  assert.equal(out.force, true);
  assert.equal(isActiveEntity(store.users.get(driver.user.id)), false);
  assert.equal(isActiveEntity(store.organizations.get(driver.org.id)), false);
  assert.equal(store.shipments.size >= 1, true);
});

test("opsDeleteUser deactivates membership only for shared fleet org", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000021");
  const owner = registerCompliantCarrier(store, {
    fullName: "Owner",
    phone: "9000000022",
    orgDisplayName: "Fleet Co",
    vehicleRegistrationNumber: "HR26FLT1",
    vehicleClass: "MEDIUM",
    vehicleCapacityKg: 5000,
  });
  const staff = registerCustomerUser(store, { fullName: "Staff Driver", phone: "9000000023" });
  inviteCarrierDriver(store, owner.user.id, {
    orgId: owner.org.id,
    phone: staff.user.phone,
    role: "DRIVER",
    vehicleRegistrationNumber: "HR26FLT2",
    vehicleClass: "SMALL",
    vehicleCapacityKg: 1000,
  });

  const out = opsDeleteUser(store, { actingUserId: ops.userId, userId: staff.user.id });

  assert.equal(out.cascadedOrgIds.length, 0);
  assert.ok(out.deactivatedMembershipOrgIds.includes(owner.org.id));
  assert.equal(isActiveEntity(store.organizations.get(owner.org.id)), true);
  assert.equal(isActiveEntity(store.users.get(owner.user.id)), true);
  assert.equal(isActiveEntity(store.users.get(staff.user.id)), false);
});

test("opsDeleteUser cannot delete self", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000031");
  assert.throws(
    () => opsDeleteUser(store, { actingUserId: ops.userId, userId: ops.userId }),
    (e: unknown) => e instanceof ApiError && e.message === "cannot_delete_self",
  );
});

function shipperOn(store: ReturnType<typeof createStore>, customerOrgId: string | undefined) {
  return [...store.memberships.values()].find((m) => m.orgId === customerOrgId)!.userId;
}

test("force-deleting the last shipper of a booked trip frees the carrier's kilograms so the trip can be cancelled", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000041");
  const driver = registerCompliantCarrier(store, {
    fullName: "Still Running",
    phone: "9000000042",
    orgDisplayName: "Live Cargo",
    vehicleRegistrationNumber: "HR26LVE1",
    vehicleClass: "MEDIUM",
    vehicleCapacityKg: 4000,
  });
  const trip = publishAnchorTripAsPilotDriver(store, {
    userId: driver.user.id,
    orgId: driver.org.id,
    originCity: "Gurugram",
    destCity: "Jaipur",
    windowStart: "2099-04-24T00:00:00+05:30",
    windowEnd: "2099-04-25T23:59:59+05:30",
    vehicleClass: "MEDIUM",
    capacityKg: 1000,
  });
  const shipment = bookTestShipment(store, {
    anchorTripId: trip.id,
    customerOrgName: "Gone Shipper",
    weightKg: 1000,
    pickupAddress: "A",
    dropAddress: "B",
  });
  assert.equal(store.anchorTrips.get(trip.id)?.status, "FULL");
  assert.equal(store.anchorTrips.get(trip.id)?.reservedKg, 1000);

  opsDeleteUser(store, { actingUserId: ops.userId, userId: shipperOn(store, shipment.customerOrgId), force: true });

  const after = store.anchorTrips.get(trip.id)!;
  assert.equal(isActiveEntity(after), true, "the carrier's trip stays live");
  assert.equal(isActiveEntity(store.shipments.get(shipment.id)), false);
  assert.equal(after.reservedKg, 0);
  assert.equal(after.status, "OPEN");
  assert.equal(tripHasBookings(store, trip.id), false);
  const cancelled = asUser(store, driver.user.id, () => cancelTrip(store, trip.id), driver.org.id);
  assert.equal(cancelled.trip.status, "CANCELLED");
  assert.equal(expireUnpaidBooking(store, store.shipments.get(shipment.id)!), false, "a tombstoned booking must not free the same kilograms twice");
});

test("force-deleting the last shipper of an in-progress trip lets the carrier complete it", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000051");
  const driver = registerCompliantCarrier(store, {
    fullName: "On The Road",
    phone: "9000000052",
    orgDisplayName: "Road Cargo",
    vehicleRegistrationNumber: "HR26ROD1",
    vehicleClass: "MEDIUM",
    vehicleCapacityKg: 4000,
  });
  const trip = publishAnchorTripAsPilotDriver(store, {
    userId: driver.user.id,
    orgId: driver.org.id,
    originCity: "Gurugram",
    destCity: "Jaipur",
    windowStart: "2099-04-24T00:00:00+05:30",
    windowEnd: "2099-04-25T23:59:59+05:30",
    vehicleClass: "MEDIUM",
    capacityKg: 1000,
  });
  const shipment = bookTestShipment(store, {
    anchorTripId: trip.id,
    customerOrgName: "Gone Mid Trip",
    weightKg: 400,
    pickupAddress: "A",
    dropAddress: "B",
  });
  store.shipments.set(shipment.id, { ...store.shipments.get(shipment.id)!, status: "BOOKED" });
  store.anchorTrips.set(trip.id, { ...store.anchorTrips.get(trip.id)!, status: "IN_PROGRESS", startedAtUtcMs: Date.now() });

  opsDeleteUser(store, { actingUserId: ops.userId, userId: shipperOn(store, shipment.customerOrgId), force: true });

  const done = completeAnchorTripAsPilot(store, { userId: driver.user.id, tripId: trip.id });
  assert.equal(done.status, "COMPLETED");
});
