// The shipper's shipment list says which bookings are not paid yet, so its Home and Shipments cards can say
// "Not paid" as the shipment screen does. Only the shipper gets the payment's status on this list.
import test from "node:test";
import assert from "node:assert/strict";
import { httpFixture } from "../test/httpFixtures.ts";

test("the shipper's shipment list carries each booking's payment status", async t => {
  const f = await httpFixture(t);
  const paid = (await f.book()).body.shipment.id as string;
  const unpaid = (await f.book()).body.shipment.id as string;
  const unpaidPayment = [...f.store.payments.values()].find((p) => p.shipmentId === unpaid)!;
  f.store.payments.set(unpaidPayment.id, { ...unpaidPayment, provider: "RAZORPAY", status: "CREATED" });

  const listed = await f.request("/shipments", "GET", undefined, f.tokens.shipperA);
  assert.equal(listed.status, 200);
  const statusOf = (id: string) => (listed.body.shipments as Array<Record<string, unknown>>).find((s) => s.id === id)?.paymentStatus;
  assert.equal(statusOf(unpaid), "CREATED");
  assert.equal(statusOf(paid), "CAPTURED");
});

test("a carrier's booking list never carries the payment status", async t => {
  const f = await httpFixture(t);
  const shipmentId = (await f.book()).body.shipment.id as string;
  const listed = await f.request("/v1/pilot/carrier/shipments", "GET", undefined, f.tokens.carrierA);
  assert.equal(listed.status, 200);
  const row = (listed.body.shipments as Array<Record<string, unknown>>).find((s) => s.id === shipmentId);
  assert.ok(row, "the carrier sees the booking");
  assert.equal("paymentStatus" in row, false);
});

test("another shipper company's list leaves out this booking and its payment", async t => {
  const f = await httpFixture(t);
  const shipmentId = (await f.book()).body.shipment.id as string;
  const listed = await f.request("/shipments", "GET", undefined, f.tokens.shipperB);
  assert.equal(listed.status, 200);
  assert.equal((listed.body.shipments as Array<{ id: string }>).some((s) => s.id === shipmentId), false);
});
