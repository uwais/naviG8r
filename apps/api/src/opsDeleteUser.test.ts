import { asUser, internalUser, startTestTrip } from "../test/fixtures.ts";
import { bookTestShipment, registerCompliantCarrier } from "../test/fixtures.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createStore } from "./store.ts";
import {
  ApiError,
  acceptCarrierShipment,
  completeAnchorTripAsPilot,
  grantOpsAdmin,
  inviteCarrierDriver,
  opsDeleteUser,
  publishAnchorTripAsPilotDriver,
  registerCustomerOrgAdmin,
  registerCustomerUser,
} from "./services.ts";
import { isActiveEntity } from "./softDelete.ts";
import { cancelTrip, requestTripCancel } from "./tripCancel.ts";
import { expireUnpaidBookings } from "./unpaidBookingExpiry.ts";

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

function bookedShipperTrip(store: ReturnType<typeof createStore>, phones: { carrier: string; shipper: string }) {
  const driver = registerCompliantCarrier(store, {
    fullName: "Live Carrier",
    phone: phones.carrier,
    orgDisplayName: "Live Cargo",
    vehicleRegistrationNumber: `HR26${phones.carrier.slice(-4)}`,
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
  const customer = registerCustomerOrgAdmin(store, {
    fullName: "Live Shipper",
    phone: phones.shipper,
    orgDisplayName: "Live Ship Co",
  });
  const shipment = bookTestShipment(store, {
    anchorTripId: trip.id,
    customerOrgName: "Live Ship Co",
    customerOrg: { id: customer.org.id, displayName: customer.org.displayName },
    bookedByUserId: customer.user.id,
    weightKg: 1000,
    pickupAddress: "A",
    dropAddress: "B",
  });
  acceptCarrierShipment(store, { shipmentId: shipment.id, userId: driver.user.id });
  return { driver, trip, customer, shipment };
}

test("force-deactivating a shipper frees the live trip and lets the carrier finish", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000041");
  const { driver, trip, customer, shipment } = bookedShipperTrip(store, { carrier: "9000000042", shipper: "8000000043" });
  assert.equal(store.anchorTrips.get(trip.id)?.status, "FULL");
  assert.equal(store.anchorTrips.get(trip.id)?.reservedKg, 1000);

  opsDeleteUser(store, { actingUserId: ops.userId, userId: customer.user.id, force: true });

  assert.equal(isActiveEntity(store.shipments.get(shipment.id)), false);
  assert.equal(store.anchorTrips.get(trip.id)?.reservedKg, 0);
  assert.equal(store.anchorTrips.get(trip.id)?.status, "OPEN");
  asUser(store, driver.user.id, () => cancelTrip(store, trip.id), driver.org.id);
  assert.equal(store.anchorTrips.get(trip.id)?.status, "CANCELLED");
});

test("force-deactivating a shipper lets a started trip complete", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000051");
  const { driver, trip, customer, shipment } = bookedShipperTrip(store, { carrier: "9000000052", shipper: "8000000053" });
  startTestTrip(store, shipment.id);

  opsDeleteUser(store, { actingUserId: ops.userId, userId: customer.user.id, force: true });

  const completed = asUser(
    store,
    driver.user.id,
    () => completeAnchorTripAsPilot(store, { userId: driver.user.id, tripId: trip.id }),
    driver.org.id,
  );
  assert.equal(completed.status, "COMPLETED");
});

test("force-deactivating the last shipper ends a cancel request Finance can no longer clear", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000061");
  const { driver, trip, customer } = bookedShipperTrip(store, { carrier: "9000000062", shipper: "8000000063" });
  asUser(store, driver.user.id, () => requestTripCancel(store, trip.id, { reasonCode: "OTHER" }), driver.org.id);
  assert.equal(store.anchorTrips.get(trip.id)?.status, "CANCEL_REQUESTED");

  opsDeleteUser(store, { actingUserId: ops.userId, userId: customer.user.id, force: true });

  assert.equal(store.anchorTrips.get(trip.id)?.status, "CANCELLED");
  assert.equal(store.anchorTrips.get(trip.id)?.reservedKg, 0);
});

test("unpaid expiry does not free trip space a second time after the shipper is tombstoned", () => {
  const store = createStore();
  const ops = grantOps(store, "9000000071");
  const driver = registerCompliantCarrier(store, {
    fullName: "Expiry Carrier",
    phone: "9000000072",
    orgDisplayName: "Expiry Cargo",
    vehicleRegistrationNumber: "HR26EXP1",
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
  const customer = registerCustomerOrgAdmin(store, {
    fullName: "Expiry Shipper",
    phone: "8000000073",
    orgDisplayName: "Expiry Ship Co",
  });
  const shipment = bookTestShipment(store, {
    anchorTripId: trip.id,
    customerOrgName: "Expiry Ship Co",
    customerOrg: { id: customer.org.id, displayName: customer.org.displayName },
    bookedByUserId: customer.user.id,
    weightKg: 400,
    pickupAddress: "A",
    dropAddress: "B",
  });
  const payment = store.payments.get(shipment.paymentId)!;
  store.payments.set(payment.id, { ...payment, provider: "RAZORPAY", status: "CREATED" });
  store.shipments.set(shipment.id, { ...shipment, createdAtUtcMs: Date.now() - 41 * 60 * 1000 });

  opsDeleteUser(store, { actingUserId: ops.userId, userId: customer.user.id, force: true });
  assert.equal(store.anchorTrips.get(trip.id)?.reservedKg, 0);

  expireUnpaidBookings(store);
  assert.equal(store.anchorTrips.get(trip.id)?.reservedKg, 0);
});
