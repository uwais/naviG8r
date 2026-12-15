// Test and real companies never see or reach each other (owner, 14 Dec 2026), and test companies move no real money.
// shipperB and carrierB are made the test pair here; shipperA and carrierA stay real.
import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { httpFixture } from "../test/httpFixtures.ts";
import { bookTestShipment, registerCompliantCarrier, runTestPayoutBatch } from "../test/fixtures.ts";
import { createIntegrationApiKey, createIntegrationLoad } from "./integrationServices.ts";
import { resolveIntegrationAuth } from "./integrationAuth.ts";
import { publishAnchorTrip, registerCustomerOrgAdmin } from "./services.ts";
import { createStore, type Store } from "./store.ts";
import { loadBody, routeBody } from "./features/loadBoard/tests/loadBoardSetup.ts";

type Fixture = Awaited<ReturnType<typeof httpFixture>>;

const pickup = { lat: 12.97, lng: 77.59 }, drop = { lat: 13.08, lng: 80.27 };
const search = "/v1/customer/eligible-anchor-trips?pickupLat=12.97&pickupLng=77.59&dropLat=13.08&dropLng=80.27&weightKg=10";

function makeTestCompany(store: Store, orgId: string) {
  store.organizations.set(orgId, { ...store.organizations.get(orgId)!, testCompany: true });
}

function tripOn(store: Store, carrierId: string, vehicleClass: "MEDIUM" | "LARGE" = "MEDIUM") {
  return publishAnchorTrip(store, { carrierId, originCity: "Bengaluru", destCity: "Chennai", origin: pickup, destination: drop, windowStart: "2099-09-16", windowEnd: "2099-09-17", vehicleClass, capacityKg: 1000 });
}

const listedIds = async (f: Fixture, token?: string) => ((await f.request("/anchor-trips", "GET", undefined, token)).body.trips as { id: string }[]).map(t => t.id);
const searchedIds = async (f: Fixture, token?: string) => ((await f.request(search, "GET", undefined, token)).body.trips as { trip: { id: string } }[]).map(row => row.trip.id);
const quote = async (f: Fixture, token: string, anchorTripId?: string) => (await f.request("/shipments/quote", "POST", { weightKg: 10, anchorTripId }, token)).body.quote;
const book = (f: Fixture, token: string, anchorTripId: string) =>
  f.request("/shipments/book", "POST", { anchorTripId, customerOrgName: "ignored", weightKg: 10, pickupAddress: "Synthetic A", dropAddress: "Synthetic B", pickup, drop }, token);

function erp(store: Store, orgId: string) {
  const ctx = resolveIntegrationAuth(store, { bearerToken: createIntegrationApiKey(store, orgId).token });
  let next = 0;
  return (extra: { lanePreference?: "explicit"; anchorTripId?: string } = {}) => createIntegrationLoad(store, ctx, {
    externalLoadId: `ERP-${orgId}-${++next}`, weightKg: 10, pickupAddress: "Synthetic A", dropAddress: "Synthetic B", pickup, drop, ...extra,
  });
}

test("every way a shipper reaches a carrier, both ways: trips, link, Match, quote, booking, ERP and the Load Board", async t => {
  const f = await httpFixture(t);
  makeTestCompany(f.store, f.shipperB.org.id);
  makeTestCompany(f.store, f.carrierB.org.id);
  const realTrip = tripOn(f.store, f.carrierA.org.id);
  // With only a real trip on the lane, a test company's ERP is told there is none rather than booked onto it.
  await assert.rejects(erp(f.store, f.shipperB.org.id)(), (e: Error) => e.message === "no_eligible_lane");
  const testTrip = tripOn(f.store, f.carrierB.org.id, "LARGE");

  const sides = [
    { who: "test shipper", token: f.tokens.shipperB, orgId: f.shipperB.org.id, own: testTrip, other: realTrip },
    { who: "real shipper", token: f.tokens.shipperA, orgId: f.shipperA.org.id, own: realTrip, other: testTrip },
  ];
  for (const { who, token, orgId, own, other } of sides) {
    const listed = await listedIds(f, token);
    assert.ok(listed.includes(own.id) && !listed.includes(other.id), `${who}: Book a trip`);
    assert.equal((await f.request(`/anchor-trips/${own.id}`, "GET", undefined, token)).status, 200, `${who}: own link`);
    assert.deepEqual((await f.request(`/anchor-trips/${other.id}`, "GET", undefined, token)).body, { error: "trip_not_found" }, `${who}: other link`);
    const searched = await searchedIds(f, token);
    assert.ok(searched.includes(own.id) && !searched.includes(other.id), `${who}: Match search`);

    const noTrip = await quote(f, token);
    assert.notDeepEqual(await quote(f, token, own.id), noTrip, `${who}: the own trip changes the price, so the next line can tell`);
    assert.deepEqual(await quote(f, token, other.id), noTrip, `${who}: the other side's trip is priced as if none was named`);

    const roomHeld = f.store.anchorTrips.get(other.id)!.reservedKg;
    const refused = await book(f, token, other.id);
    assert.deepEqual([refused.status, refused.body.error], [400, "anchor_trip_not_found"], `${who}: booking`);
    assert.equal(f.store.anchorTrips.get(other.id)!.reservedKg, roomHeld, `${who}: no room held`);

    const bookByErp = erp(f.store, orgId);
    assert.equal((await bookByErp()).shipment.anchorTripId, own.id, `${who}: ERP auto-match`);
    await assert.rejects(bookByErp({ lanePreference: "explicit", anchorTripId: other.id }), (e: Error) => e.message === "anchor_trip_not_found", `${who}: ERP naming the trip`);
    assert.equal((await book(f, token, own.id)).status, 201, `${who}: own trip books`);
  }

  // Not signed in: real trips only.
  assert.ok((await listedIds(f)).includes(realTrip.id) && !(await listedIds(f)).includes(testTrip.id));
  assert.equal((await f.request(`/anchor-trips/${testTrip.id}`)).status, 404);
  assert.ok(!(await searchedIds(f)).includes(testTrip.id));

  // The Load Board: each side's loads reach only that side's carriers, and a route across is refused as not found.
  const loadBoardSides = [
    { who: "test load", shipper: f.tokens.shipperB, otherCarrier: f.carrierA, ownToken: f.tokens.carrierB, otherToken: f.tokens.carrierA },
    { who: "real load", shipper: f.tokens.shipperA, otherCarrier: f.carrierB, ownToken: f.tokens.carrierA, otherToken: f.tokens.carrierB },
  ];
  for (const { who, shipper, otherCarrier, ownToken, otherToken } of loadBoardSides) {
    const posted = await f.request("/v1/posted-loads", "POST", loadBody(), shipper);
    assert.equal(posted.status, 201, JSON.stringify(posted.body));
    const loadId = posted.body.load.id as string;
    const boardIds = async (token: string) => ((await f.request("/v1/load-board", "GET", undefined, token)).body.loads as { id: string }[]).map(l => l.id);
    assert.ok((await boardIds(ownToken)).includes(loadId), `${who}: own board`);
    assert.ok(!(await boardIds(otherToken)).includes(loadId), `${who}: other board`);
    const notices = (await f.request("/v1/notifications", "GET", undefined, otherToken)).body.notifications as { postedLoadId?: string }[];
    assert.ok(!notices.some(n => n.postedLoadId === loadId), `${who}: no alert across`);
    const tripsBefore = f.store.anchorTrips.size;
    const route = await f.request("/v1/pilot/anchor-trips", "POST", routeBody(otherCarrier.org.id, loadId), otherToken);
    assert.deepEqual([route.status, route.body.error], [404, "posted_load_not_found"], `${who}: route across`);
    assert.equal(f.store.anchorTrips.size, tripsBefore, `${who}: no trip made`);
  }
});

function useRazorpay(t: TestContext) {
  const saved = { provider: process.env.PAYMENT_PROVIDER, key: process.env.RAZORPAY_KEY_ID };
  process.env.PAYMENT_PROVIDER = "RAZORPAY";
  process.env.RAZORPAY_KEY_ID = "rzp_test_test_companies";
  t.after(() => {
    if (saved.provider === undefined) delete process.env.PAYMENT_PROVIDER; else process.env.PAYMENT_PROVIDER = saved.provider;
    if (saved.key === undefined) delete process.env.RAZORPAY_KEY_ID; else process.env.RAZORPAY_KEY_ID = saved.key;
  });
}

test("with Razorpay on, a test company's booking takes the pretend payment, is kept, and gets no Razorpay key", async t => {
  const f = await httpFixture(t);
  makeTestCompany(f.store, f.shipperB.org.id);
  makeTestCompany(f.store, f.carrierB.org.id);
  const testTrip = tripOn(f.store, f.carrierB.org.id);
  useRazorpay(t);
  const booked = await book(f, f.tokens.shipperB, testTrip.id);
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  assert.deepEqual([booked.body.payment.provider, booked.body.payment.status], ["MOCK", "CAPTURED"]);
  assert.equal("razorpayKeyId" in booked.body, false);
  assert.ok(f.store.shipments.get(booked.body.shipment.id), "the booking was not rolled back");
  assert.equal(f.store.anchorTrips.get(testTrip.id)!.reservedKg, 10);

  // The ERP's portal checkout takes no Razorpay order for it either.
  const { shipment, response } = await erp(f.store, f.shipperB.org.id)();
  assert.equal(f.store.payments.get(shipment.paymentId)!.provider, "MOCK");
  assert.equal(response.checkoutRequired, false);
});

test("with Razorpay on, a real company's booking still takes Razorpay", t => {
  useRazorpay(t);
  const store = createStore();
  const carrier = registerCompliantCarrier(store, { fullName: "Real Carrier", phone: "9876500301", orgDisplayName: "Real Carrier", vehicleRegistrationNumber: "KA01TC0301", vehicleClass: "MEDIUM", vehicleCapacityKg: 1000 });
  const trip = tripOn(store, carrier.org.id);
  const shipper = registerCustomerOrgAdmin(store, { fullName: "Real Shipper", phone: "9876500302", orgDisplayName: "Real Shipper" });
  const shipment = bookTestShipment(store, { anchorTripId: trip.id, customerOrgName: "Real Shipper", customerOrg: { id: shipper.org.id, displayName: "Real Shipper" }, weightKg: 10, pickupAddress: "A", dropAddress: "B", pickup, drop });
  assert.equal(store.payments.get(shipment.paymentId)!.provider, "RAZORPAY");
});

test("a test carrier is never paid out; a real carrier in the same run is", async () => {
  const store = createStore();
  const CUTOFF = 1_700_000_000_000;
  for (const [orgId, testCompany] of [["org_real", false], ["org_test", true]] as const) {
    store.organizations.set(orgId, { id: orgId, kind: "CARRIER_FLEET", displayName: orgId, kycStatus: "APPROVED", createdAtUtcMs: CUTOFF, payoutFundAccountId: "fa_synthetic", ...(testCompany ? { testCompany: true as const } : {}) });
    const shipmentId = `shp_${orgId}`;
    store.shipments.set(shipmentId, {
      id: shipmentId, anchorTripId: "synthetic-trip", carrierId: orgId, customerOrgName: "Synthetic", customerOrgId: "synthetic-shipper", weightKg: 1, pickupAddress: "A", dropAddress: "B",
      status: "DELIVERED", grossPaise: 11000, commissionPaise: 1000, netToCarrierPaise: 10000, paymentId: "synthetic-payment", podAtUtcMs: CUTOFF - 49 * 3600000,
      firstPayoutEligibleAtUtcMs: CUTOFF - 1000, payoutBatchCutoffUtcMs: CUTOFF, createdAtUtcMs: 1, updatedAtUtcMs: 1,
    });
    store.ledgerLines.set(`ll_${orgId}`, {
      id: `ll_${orgId}`, shipmentId, carrierId: orgId, grossPaise: 11000, commissionPaise: 1000, netToCarrierPaise: 10000, podAtUtcMs: CUTOFF - 1000,
      firstPayoutEligibleAtUtcMs: CUTOFF - 1000, payoutBatchCutoffUtcMs: CUTOFF, status: "ACCRUED", createdAtUtcMs: CUTOFF - 1000, paidAtUtcMs: null,
    });
  }
  const batch = await runTestPayoutBatch(store, { nowUtcMs: CUTOFF });
  assert.deepEqual(batch.lineIds, ["ll_org_real"]);
  assert.deepEqual(batch.transfers.map(transfer => transfer.carrierId), ["org_real"]);
  assert.equal(store.ledgerLines.get("ll_org_test")!.status, "ACCRUED");
});
