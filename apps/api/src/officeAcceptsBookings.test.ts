// Owner decision, 3 Dec 2026: only the carrier office (owner-driver, owner, dispatcher) accepts a booking.
import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { httpFixture } from "../test/httpFixtures.ts";
import { inviteCarrierDriver, registerCustomerUser } from "./services.ts";

/** Carrier A with a driver on the fixture's trip, plus a dispatcher and an owner, all signed in. */
async function carrierWithStaff(t: TestContext) {
  const f = await httpFixture(t);
  const orgId = f.carrierA.org.id;
  registerCustomerUser(f.store, { fullName: "Synthetic Driver", phone: "8000000013" });
  const driver = inviteCarrierDriver(f.store, f.carrierA.user.id, { orgId, phone: "8000000013", role: "DRIVER", vehicleRegistrationNumber: "KA02XY9999", vehicleClass: "MEDIUM", vehicleCapacityKg: 1000 });
  registerCustomerUser(f.store, { fullName: "Synthetic Dispatcher", phone: "8000000015" });
  inviteCarrierDriver(f.store, f.carrierA.user.id, { orgId, phone: "8000000015", role: "DISPATCHER" });
  // No route invites an OWNER; ops onboarding makes one, so the membership is written directly.
  const owner = registerCustomerUser(f.store, { fullName: "Synthetic Owner", phone: "8000000016" });
  f.store.memberships.set(`${owner.user.id}:${orgId}`, { userId: owner.user.id, orgId, role: "OWNER", createdAtUtcMs: Date.now() });
  const tokens = { driver: await f.login("8000000013"), dispatcher: await f.login("8000000015"), owner: await f.login("8000000016"), ownerDriver: f.tokens.carrierA };
  assert.equal((await f.request(`/v1/pilot/anchor-trips/${f.trip.id}/assignment`, "POST", { vehicleId: driver.vehicle.id, driverUserId: driver.user.id }, tokens.ownerDriver)).status, 200);
  return { f, tokens };
}

test("the driver of the trip gets 403 on accept and the booking keeps waiting", async t => {
  const { f, tokens } = await carrierWithStaff(t);
  const id = (await f.book()).body.shipment.id as string;
  const byDriver = await f.request(`/v1/pilot/carrier/shipments/${id}/accept`, "POST", {}, tokens.driver);
  assert.deepEqual([byDriver.status, byDriver.body.error], [403, "forbidden"]);
  assert.equal(f.store.shipments.get(id)?.status, "PENDING_CARRIER_ACCEPT");
  const listed = await f.request("/v1/pilot/carrier/shipments", "GET", undefined, tokens.driver);
  assert.equal(listed.body.shipments.find((s: { id: string }) => s.id === id)?.status, "PENDING_CARRIER_ACCEPT", "the driver still sees it waiting");
});

test("the owner, the owner-driver and the dispatcher each still accept", async t => {
  const { f, tokens } = await carrierWithStaff(t);
  for (const who of ["owner", "ownerDriver", "dispatcher"] as const) {
    const id = (await f.book()).body.shipment.id as string;
    const accepted = await f.request(`/v1/pilot/carrier/shipments/${id}/accept`, "POST", {}, tokens[who]);
    assert.equal(accepted.status, 200, who);
    assert.equal(f.store.shipments.get(id)?.status, "BOOKED", who);
  }
});
