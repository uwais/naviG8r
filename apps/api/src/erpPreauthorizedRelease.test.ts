import { addFinalTestEwayBill, addTestPodPhoto, asFinance, asUser, bookTestShipment, internalUser, registerCompliantCarrier, startTestTrip } from "../test/fixtures.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { acceptPod } from "./rbac.ts";
import { createStore } from "./store.ts";
import {
  acceptCarrierShipment,
  publishAnchorTripAsPilotDriver,
  registerCustomerOrgAdmin,
  releasePaymentAndDeliver,
  submitDriverPod,
} from "./services.ts";
import { createIntegrationApiKey, createIntegrationLoad, updateIntegrationConnection } from "./integrationServices.ts";
import { resolveIntegrationAuth } from "./integrationAuth.ts";

const GURGAON = { lat: 28.4595, lng: 77.0266, label: "Gurugram" };
const JAIPUR = { lat: 26.9124, lng: 75.7873, label: "Jaipur" };

test("Finance can release a delivered ERP-preauthorized booking when Razorpay is on", async (t) => {
  const previous = {
    AUTH_SECRET: process.env.AUTH_SECRET,
    PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER,
  };
  process.env.AUTH_SECRET = "erp-preauth-release-secret";
  process.env.PAYMENT_PROVIDER = "RAZORPAY";
  t.after(() => {
    if (previous.AUTH_SECRET === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previous.AUTH_SECRET;
    if (previous.PAYMENT_PROVIDER === undefined) delete process.env.PAYMENT_PROVIDER;
    else process.env.PAYMENT_PROVIDER = previous.PAYMENT_PROVIDER;
  });

  const store = createStore();
  const carrier = registerCompliantCarrier(store, {
    fullName: "Carrier ERP Release",
    phone: "9876543211",
    orgDisplayName: "Carrier ERP Release",
    vehicleRegistrationNumber: "HR26AB2211",
    vehicleClass: "MEDIUM",
    vehicleCapacityKg: 5000,
  });
  const trip = publishAnchorTripAsPilotDriver(store, {
    userId: carrier.user.id,
    orgId: carrier.org.id,
    originCity: "Gurugram",
    destCity: "Jaipur",
    origin: GURGAON,
    destination: JAIPUR,
    windowStart: "2099-04-24T00:00:00+05:30",
    windowEnd: "2099-04-25T23:59:59+05:30",
    vehicleClass: "MEDIUM",
    capacityKg: 1000,
  });
  const shipper = registerCustomerOrgAdmin(store, {
    fullName: "ERP Release Admin",
    phone: "9111001122",
    orgDisplayName: "ERP Release Co",
  });
  const admin = internalUser(store, "ADMIN");
  const { token } = createIntegrationApiKey(store, shipper.org.id);
  updateIntegrationConnection(store, shipper.org.id, {
    paymentPolicy: "erp_preauthorized",
    changedByUserId: admin.userId,
  });
  const created = await createIntegrationLoad(store, resolveIntegrationAuth(store, { bearerToken: token }), {
    externalLoadId: "ERP-RELEASE-1",
    weightKg: 120,
    pickupAddress: "Warehouse A, Gurugram",
    dropAddress: "Plant B, Jaipur",
    pickup: GURGAON,
    drop: JAIPUR,
    lanePreference: "explicit",
    anchorTripId: trip.id,
  });
  const shipmentId = created.shipment.id;
  const payment = store.payments.get(created.shipment.paymentId)!;
  assert.deepEqual(
    [payment.provider, payment.status, payment.razorpayOrderId ?? null, payment.razorpayPaymentId ?? null],
    ["RAZORPAY", "AUTHORIZED", null, null],
    "the ERP confirmed payment outside NaviG8r, so there is no Razorpay order to capture",
  );

  asUser(store, carrier.user.id, () => acceptCarrierShipment(store, { shipmentId, userId: carrier.user.id }), carrier.org.id);
  addFinalTestEwayBill(store, shipmentId);
  startTestTrip(store, shipmentId);
  addTestPodPhoto(store, shipmentId);
  asUser(store, carrier.user.id, () => submitDriverPod(store, { shipmentId, userId: carrier.user.id }), carrier.org.id);
  asUser(store, shipper.user.id, () => acceptPod(store, shipmentId), shipper.org.id);

  const released = await asFinance(store, () => releasePaymentAndDeliver(store, { shipmentId }));
  assert.equal(released.shipment.status, "DELIVERED");
  assert.equal(released.ledgerLine.status, "ACCRUED");
  assert.equal(store.payments.get(payment.id)?.status, "CAPTURED");
});

test("Finance release still refuses a Razorpay hold that has an order but no payment id", async (t) => {
  const previous = process.env.PAYMENT_PROVIDER;
  process.env.PAYMENT_PROVIDER = "RAZORPAY";
  t.after(() => {
    if (previous === undefined) delete process.env.PAYMENT_PROVIDER;
    else process.env.PAYMENT_PROVIDER = previous;
  });

  const store = createStore();
  const carrier = registerCompliantCarrier(store, {
    fullName: "Carrier Hold Release",
    phone: "9876543212",
    orgDisplayName: "Carrier Hold Release",
    vehicleRegistrationNumber: "HR26AB2212",
    vehicleClass: "MEDIUM",
    vehicleCapacityKg: 5000,
  });
  const trip = publishAnchorTripAsPilotDriver(store, {
    userId: carrier.user.id,
    orgId: carrier.org.id,
    originCity: "Gurugram",
    destCity: "Jaipur",
    origin: GURGAON,
    destination: JAIPUR,
    windowStart: "2099-04-24T00:00:00+05:30",
    windowEnd: "2099-04-25T23:59:59+05:30",
    vehicleClass: "MEDIUM",
    capacityKg: 1000,
  });
  const shipper = registerCustomerOrgAdmin(store, {
    fullName: "Hold Release Buyer",
    phone: "9111001133",
    orgDisplayName: "Hold Release Co",
  });
  const shipment = bookTestShipment(store, {
    anchorTripId: trip.id,
    customerOrgName: shipper.org.displayName,
    customerOrg: { id: shipper.org.id, displayName: shipper.org.displayName },
    bookedByUserId: shipper.user.id,
    weightKg: 120,
    pickupAddress: "Warehouse A, Gurugram",
    dropAddress: "Plant B, Jaipur",
    pickup: GURGAON,
    drop: JAIPUR,
  });
  const payment = store.payments.get(shipment.paymentId)!;
  store.payments.set(payment.id, {
    ...payment,
    provider: "RAZORPAY",
    status: "AUTHORIZED",
    razorpayOrderId: "order_hold_without_payment",
    razorpayPaymentId: undefined,
  });
  asUser(store, carrier.user.id, () => acceptCarrierShipment(store, { shipmentId: shipment.id, userId: carrier.user.id }), carrier.org.id);
  addFinalTestEwayBill(store, shipment.id);
  startTestTrip(store, shipment.id);
  addTestPodPhoto(store, shipment.id);
  asUser(store, carrier.user.id, () => submitDriverPod(store, { shipmentId: shipment.id, userId: carrier.user.id }), carrier.org.id);
  asUser(store, shipper.user.id, () => acceptPod(store, shipment.id), shipper.org.id);

  await assert.rejects(
    () => asFinance(store, () => releasePaymentAndDeliver(store, { shipmentId: shipment.id })),
    (error: Error) => error.message === "payment_id_missing",
  );
  assert.equal(store.shipments.get(shipment.id)?.status, "PENDING_RELEASE");
  assert.equal(store.ledgerLines.size, 0);
});
