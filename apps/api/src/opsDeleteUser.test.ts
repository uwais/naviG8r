import { addTestPodPhoto, asFinance, asUser, deliverTestShipment, internalUser, runTestPayoutBatch, startTestTrip } from "../test/fixtures.ts";
import { bookTestShipment, registerCompliantCarrier } from "../test/fixtures.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { acceptPod } from "./rbac.ts";
import { createStore } from "./store.ts";
import {
  ApiError,
  acceptCarrierShipment,
  grantOpsAdmin,
  inviteCarrierDriver,
  opsDeleteUser,
  publishAnchorTripAsPilotDriver,
  registerCustomerUser,
  releasePaymentAndDeliver,
  submitDriverPod,
} from "./services.ts";
import { isActiveEntity } from "./softDelete.ts";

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

function deliveredCarrierReadyToClose(phone: string) {
  const store = createStore();
  const ops = grantOps(store, phone);
  const driver = registerCompliantCarrier(store, {
    fullName: "Paid Later",
    phone: String(Number(phone) + 1),
    orgDisplayName: "Settled Cargo",
    vehicleRegistrationNumber: `HR26${phone.slice(-4)}`,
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
    customerOrgName: "Acme",
    weightKg: 200,
    pickupAddress: "A",
    dropAddress: "B",
  });
  asUser(store, driver.user.id, () => acceptCarrierShipment(store, { shipmentId: shipment.id, userId: driver.user.id }), driver.org.id);
  return { store, ops, driver, trip, shipment };
}

test("deactivating a carrier after delivery still pays the unpaid ledger", async () => {
  const { store, ops, driver, shipment } = deliveredCarrierReadyToClose("9000000041");
  const delivered = await deliverTestShipment(store, { shipmentId: shipment.id, podAtUtcMs: Date.now() - 8 * 86400000 });
  assert.equal(store.shipments.get(shipment.id)?.status, "DELIVERED");
  assert.equal(store.ledgerLines.get(delivered.ledgerLine.id)?.status, "ACCRUED");

  opsDeleteUser(store, { actingUserId: ops.userId, userId: driver.user.id });

  assert.equal(isActiveEntity(store.users.get(driver.user.id)), false);
  assert.equal(isActiveEntity(store.organizations.get(driver.org.id)), false);
  assert.equal(isActiveEntity(store.ledgerLines.get(delivered.ledgerLine.id)), true);
  assert.equal(store.ledgerLines.get(delivered.ledgerLine.id)?.status, "ACCRUED");

  const batch = await runTestPayoutBatch(store, { nowUtcMs: delivered.ledgerLine.payoutBatchCutoffUtcMs });
  assert.equal(batch.totalNetToCarrierPaise, delivered.ledgerLine.netToCarrierPaise);
  assert.equal(store.ledgerLines.get(delivered.ledgerLine.id)?.status, "PAID");
});

test("force-deactivating a carrier leaves a captured delivery releasable, then payable", async () => {
  const { store, ops, driver, shipment } = deliveredCarrierReadyToClose("9000000051");
  startTestTrip(store, shipment.id);
  addTestPodPhoto(store, shipment.id);
  asUser(store, driver.user.id, () => submitDriverPod(store, { shipmentId: shipment.id, userId: driver.user.id }), driver.org.id);
  const shipper = [...store.memberships.values()].find((m) => m.orgId === store.shipments.get(shipment.id)!.customerOrgId)!;
  asUser(store, shipper.userId, () => acceptPod(store, shipment.id), shipper.orgId);
  store.shipments.set(shipment.id, { ...store.shipments.get(shipment.id)!, podAtUtcMs: Date.now() - 3 * 86400000 });
  assert.equal(store.shipments.get(shipment.id)?.status, "PENDING_RELEASE");
  assert.equal(store.payments.get(shipment.paymentId)?.status, "CAPTURED");

  assert.throws(
    () => opsDeleteUser(store, { actingUserId: ops.userId, userId: driver.user.id }),
    (e: unknown) => e instanceof ApiError && e.message === "active_work_exists",
  );
  opsDeleteUser(store, { actingUserId: ops.userId, userId: driver.user.id, force: true });

  assert.equal(isActiveEntity(store.shipments.get(shipment.id)), true);
  assert.equal(isActiveEntity(store.payments.get(shipment.paymentId)), true);
  const released = await asFinance(store, () => releasePaymentAndDeliver(store, { shipmentId: shipment.id }));
  assert.equal(released.shipment.status, "DELIVERED");
  assert.equal(released.ledgerLine.status, "ACCRUED");
  assert.equal(isActiveEntity(store.ledgerLines.get(released.ledgerLine.id)), true);

  const batch = await runTestPayoutBatch(store, { nowUtcMs: released.ledgerLine.payoutBatchCutoffUtcMs });
  assert.equal(batch.totalNetToCarrierPaise, released.ledgerLine.netToCarrierPaise);
  assert.equal(store.ledgerLines.get(released.ledgerLine.id)?.status, "PAID");
});
