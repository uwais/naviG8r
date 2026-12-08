// My loads says when the booking it shows is not paid, and by when it must be paid before it closes, so the shipper
// is not told "Booked" for a booking that can still fall through.
import test from "node:test";
import assert from "node:assert/strict";
import { UNPAID_BOOKING_WINDOW_MS } from "../../../unpaidBookingExpiry.ts";
import { loadBoardFixture, loadBody } from "./loadBoardSetup.ts";

type Fixture = Awaited<ReturnType<typeof loadBoardFixture>>;

async function bookedLoad(fx: Fixture) {
  const posted = await fx.post(loadBody());
  assert.equal(posted.status, 201, JSON.stringify(posted.body));
  const loadId = posted.body.load.id as string;
  const made = await fx.makeRoute(loadId);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const body = loadBody();
  const booked = await fx.f.request("/shipments/book", "POST", {
    anchorTripId: made.body.trip.id, customerOrgName: "ignored", weightKg: 400, pickupAddress: "Synthetic pickup", dropAddress: "Synthetic drop",
    pickup: { lat: body.from.lat, lng: body.from.lng }, drop: { lat: body.to.lat, lng: body.to.lng },
  }, fx.tokens.shipperA);
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  return { loadId, shipmentId: booked.body.shipment.id as string };
}

async function myLoad(fx: Fixture, loadId: string) {
  const listed = await fx.f.request("/v1/posted-loads", "GET", undefined, fx.tokens.shipperA);
  assert.equal(listed.status, 200);
  return (listed.body.loads as Array<Record<string, any>>).find((load) => load.id === loadId)!;
}

test("a load booked but not paid says so, with the time the booking closes", async t => {
  const fx = await loadBoardFixture(t);
  const { loadId, shipmentId } = await bookedLoad(fx);
  const shipment = fx.f.store.shipments.get(shipmentId)!;
  const payment = fx.f.store.payments.get(shipment.paymentId)!;
  fx.f.store.payments.set(payment.id, { ...payment, provider: "RAZORPAY", status: "CREATED" });

  const load = await myLoad(fx, loadId);
  assert.equal(load.state, "BOOKED");
  assert.equal(load.booking.notPaid, true);
  assert.equal(load.booking.payByUtcMs, shipment.createdAtUtcMs + UNPAID_BOOKING_WINDOW_MS);
});

test("a failed payment is not paid either", async t => {
  const fx = await loadBoardFixture(t);
  const { loadId, shipmentId } = await bookedLoad(fx);
  const payment = fx.f.store.payments.get(fx.f.store.shipments.get(shipmentId)!.paymentId)!;
  fx.f.store.payments.set(payment.id, { ...payment, provider: "RAZORPAY", status: "FAILED" });
  assert.equal((await myLoad(fx, loadId)).booking.notPaid, true);
});

test("a paid booking is not marked not paid and has no time to pay by", async t => {
  const fx = await loadBoardFixture(t);
  const { loadId } = await bookedLoad(fx);
  const load = await myLoad(fx, loadId);
  assert.equal(load.booking.notPaid, false);
  assert.equal("payByUtcMs" in load.booking, false);
});
