// Owner, 28 Nov 2026: the carrier office is told "New shipper load" only once the booking can be accepted (payment
// authorized, or captured on MOCK), never when it is first made, and hears nothing of a booking that closes unpaid.
// The shipper's own notice keeps its timing.
import assert from "node:assert/strict";
import test from "node:test";
import { asFinance, asUser, bookTestShipment, registerCompliantCarrier } from "../test/fixtures.ts";
import { createStore } from "./store.ts";
import { failCarrierAndRefund, publishAnchorTripAsPilotDriver } from "./services.ts";
import { applyRazorpayWebhookPayload } from "./razorpayWebhook.ts";
import { captureWorkflowNotifications, sendConversationMessage, workflowSnapshot } from "./notifications.ts";
import { expireUnpaidBookings, UNPAID_BOOKING_CLOSES_AFTER_MS } from "./unpaidBookingExpiry.ts";

const GURGAON = { lat: 28.4595, lng: 77.0266, label: "Gurugram" };
const JAIPUR = { lat: 26.9124, lng: 75.7873, label: "Jaipur" };

function useRazorpay() {
  process.env.PAYMENT_PROVIDER = "RAZORPAY";
  process.env.RAZORPAY_KEY_ID = "rzp_test_ready_notice";
  process.env.RAZORPAY_KEY_SECRET = "ready_notice_test_secret";
}

function useMockPayments() {
  process.env.PAYMENT_PROVIDER = "MOCK";
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
}

/** A carrier's trip and one booking on it, with the notices the booking itself raised already written. */
function bookedTrip(params: { ageMs?: number } = {}) {
  const store = createStore();
  const carrier = registerCompliantCarrier(store, {
    fullName: "Ready Carrier", phone: "9876500201", orgDisplayName: "Ready Carrier",
    vehicleRegistrationNumber: "HR26RD0201", vehicleClass: "MEDIUM", vehicleCapacityKg: 5000,
  });
  const trip = publishAnchorTripAsPilotDriver(store, {
    userId: carrier.user.id, orgId: carrier.org.id, originCity: "Gurugram", destCity: "Jaipur",
    origin: GURGAON, destination: JAIPUR, windowStart: "2099-04-24T00:00:00+05:30", windowEnd: "2099-04-25T23:59:59+05:30",
    vehicleClass: "MEDIUM", capacityKg: 1000,
  });
  const snapshot = workflowSnapshot(store);
  const booked = bookTestShipment(store, {
    anchorTripId: trip.id, customerOrgName: "Ready Buyer", weightKg: 200,
    pickupAddress: "Gurugram", dropAddress: "Jaipur", pickup: GURGAON, drop: JAIPUR,
  });
  const shipment = { ...booked, createdAtUtcMs: Date.now() - (params.ageMs ?? 0) };
  store.shipments.set(shipment.id, shipment);
  const payment = store.payments.get(shipment.paymentId)!;
  store.payments.set(payment.id, { ...payment, razorpayOrderId: `order_${shipment.id}` });
  captureWorkflowNotifications(store, snapshot);
  const notices = (userId: string, eventKey?: string) => [...store.notifications.values()]
    .filter((n) => n.shipmentId === shipment.id && n.recipientUserId === userId && (eventKey == null || n.eventKey === eventKey));
  const shipperUserId = shipment.bookedByUserId!;
  return { store, snapshot, shipment, carrierUserId: carrier.user.id, shipperUserId, notices };
}

function authorize(store: ReturnType<typeof createStore>, shipmentId: string) {
  applyRazorpayWebhookPayload(store, {
    event: "payment.authorized",
    payload: { payment: { entity: { id: `pay_${shipmentId}`, order_id: `order_${shipmentId}`, status: "authorized" } } },
  });
}

test("an unpaid booking tells the shipper it was booked and tells the carrier nothing yet", () => {
  useRazorpay();
  const { carrierUserId, shipperUserId, notices } = bookedTrip();
  assert.equal(notices(shipperUserId, "shipment.booked").length, 1, "the shipper's notice keeps its timing");
  assert.equal(notices(carrierUserId).length, 0, "the carrier hears nothing before the booking can be accepted");
});

test("once the payment is authorized the carrier gets one New shipper load, with no payment notice beside it", () => {
  useRazorpay();
  const { store, snapshot, shipment, carrierUserId, notices } = bookedTrip();
  authorize(store, shipment.id);
  captureWorkflowNotifications(store, snapshot);

  const booked = notices(carrierUserId, "shipment.booked");
  assert.equal(booked.length, 1);
  assert.equal(booked[0]?.data?.title, "New shipper load");
  assert.doesNotMatch(String(booked[0]?.data?.body), /pa(id|y)/i, "the words say nothing of payment");
  assert.equal(notices(carrierUserId, "payment.status_changed").length, 0, "New shipper load is the one notice");

  // A later save with nothing new sends nothing more.
  captureWorkflowNotifications(store, snapshot);
  assert.equal(notices(carrierUserId, "shipment.booked").length, 1);
});

test("a carrier already told under the old timing is not told a second time when the payment lands", () => {
  useRazorpay();
  const { store, snapshot, shipment, carrierUserId, notices } = bookedTrip();
  // The notice the old rule wrote at booking time, before this change was deployed.
  store.notifications.set("synthetic-old-booked", {
    id: "synthetic-old-booked", recipientSequence: ++store.notificationSequence,
    eventId: `shipment.booked:${shipment.id}:${shipment.createdAtUtcMs}`, eventKey: "shipment.booked",
    recipientUserId: carrierUserId, recipientOrgId: shipment.carrierId, shipmentId: shipment.id, conversationId: shipment.id,
    createdAtUtcMs: shipment.createdAtUtcMs, data: { shipmentId: shipment.id, audience: "CARRIER", title: "New shipper load", body: "" },
  });
  authorize(store, shipment.id);
  captureWorkflowNotifications(store, snapshot);
  assert.equal(notices(carrierUserId, "shipment.booked").length, 1);
});

test("a booking that closes unpaid sends the carrier nothing, while the shipper still hears", () => {
  useRazorpay();
  const { store, snapshot, carrierUserId, shipperUserId, notices } = bookedTrip({ ageMs: UNPAID_BOOKING_CLOSES_AFTER_MS + 1000 });
  expireUnpaidBookings(store);
  captureWorkflowNotifications(store, snapshot);
  assert.equal(notices(carrierUserId).length, 0);
  assert.ok(notices(shipperUserId, "payment.status_changed").length > 0, "the shipper's payment notice still goes out");
});

test("a ready booking that NaviG8r cancels still tells the carrier it was cancelled", async () => {
  useRazorpay();
  const { store, snapshot, shipment, carrierUserId, notices } = bookedTrip();
  authorize(store, shipment.id);
  captureWorkflowNotifications(store, snapshot);
  await asFinance(store, () => failCarrierAndRefund(store, { shipmentId: shipment.id }));
  captureWorkflowNotifications(store, snapshot);
  assert.equal(notices(carrierUserId, "shipment.cancelled").length, 1);
});

test("with mock payments the booking can be accepted at once, so the carrier hears when it is made", () => {
  useMockPayments();
  const { carrierUserId, notices } = bookedTrip();
  const booked = notices(carrierUserId, "shipment.booked");
  assert.equal(booked.length, 1);
  assert.equal(booked[0]?.data?.title, "New shipper load");
});

function lateCapture(store: ReturnType<typeof createStore>, shipmentId: string) {
  applyRazorpayWebhookPayload(store, {
    event: "payment.captured",
    payload: { payment: { entity: { id: `pay_late_${shipmentId}`, order_id: `order_${shipmentId}`, status: "captured" } } },
  });
}

test("an unpaid booking Finance cancels sends the carrier nothing, even when Razorpay reports a payment later", async () => {
  useRazorpay();
  const { store, snapshot, shipment, carrierUserId, shipperUserId, notices } = bookedTrip();
  await asFinance(store, () => failCarrierAndRefund(store, { shipmentId: shipment.id }));
  captureWorkflowNotifications(store, snapshot);
  lateCapture(store, shipment.id);
  assert.equal(store.payments.get(shipment.paymentId)!.status, "CAPTURED_AFTER_CANCEL");
  captureWorkflowNotifications(store, snapshot);
  assert.equal(notices(carrierUserId).length, 0, "the carrier was never told of this booking");
  assert.ok(notices(shipperUserId, "payment.status_changed").length > 0, "the shipper still hears of the payment");
});

test("the carrier stays untold of a cancelled unpaid booking after the server restarts", async () => {
  useRazorpay();
  const { store, snapshot, shipment, carrierUserId, notices } = bookedTrip();
  await asFinance(store, () => failCarrierAndRefund(store, { shipmentId: shipment.id }));
  captureWorkflowNotifications(store, snapshot);
  const afterRestart = workflowSnapshot(store);
  lateCapture(store, shipment.id);
  captureWorkflowNotifications(store, afterRestart);
  assert.equal(notices(carrierUserId).length, 0);
});

test("a carrier told of a booking keeps hearing of it after it is cancelled, across a restart", async () => {
  useRazorpay();
  const { store, snapshot, shipment, carrierUserId, notices } = bookedTrip();
  authorize(store, shipment.id);
  captureWorkflowNotifications(store, snapshot);
  await asFinance(store, () => failCarrierAndRefund(store, { shipmentId: shipment.id }));
  captureWorkflowNotifications(store, snapshot);
  const afterRestart = workflowSnapshot(store);
  lateCapture(store, shipment.id);
  captureWorkflowNotifications(store, afterRestart);
  const latePaymentNotices = notices(carrierUserId, "payment.status_changed").filter((n) => n.eventId.includes("->CAPTURED_AFTER_CANCEL"));
  assert.equal(latePaymentNotices.length, 1, "the late payment reaches the carrier office");
});

test("a shipper's message on an unpaid booking does not alert the carrier", () => {
  useRazorpay();
  const { store, shipment, carrierUserId, shipperUserId, notices } = bookedTrip();
  asUser(store, shipperUserId, () => sendConversationMessage(store, shipment.id, { body: "Can you take this?", clientRequestId: "unpaid-1" }), shipment.customerOrgId);
  assert.equal(notices(carrierUserId, "conversation.message").length, 0);
  assert.equal(store.conversationMessages.size, 1, "the message is kept in the conversation");
});

test("once the booking is ready, a shipper's message alerts the carrier", () => {
  useRazorpay();
  const { store, snapshot, shipment, carrierUserId, shipperUserId, notices } = bookedTrip();
  authorize(store, shipment.id);
  captureWorkflowNotifications(store, snapshot);
  asUser(store, shipperUserId, () => sendConversationMessage(store, shipment.id, { body: "Paid now.", clientRequestId: "ready-1" }), shipment.customerOrgId);
  assert.equal(notices(carrierUserId, "conversation.message").length, 1);
});

test("a shipper's message on a booking that closed unpaid does not alert the carrier", () => {
  useRazorpay();
  const { store, snapshot, shipment, carrierUserId, shipperUserId, notices } = bookedTrip({ ageMs: UNPAID_BOOKING_CLOSES_AFTER_MS + 1000 });
  expireUnpaidBookings(store);
  captureWorkflowNotifications(store, snapshot);
  asUser(store, shipperUserId, () => sendConversationMessage(store, shipment.id, { body: "Still there?", clientRequestId: "expired-1" }), shipment.customerOrgId);
  assert.equal(notices(carrierUserId).length, 0);
});
