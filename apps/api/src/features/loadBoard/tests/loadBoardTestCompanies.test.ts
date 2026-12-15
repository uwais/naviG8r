// The Load Board keeps test and real companies apart (owner, 14 Dec 2026): a load alerts and shows only to carriers on
// its own side, a route across is refused as if the load did not exist, and staff still see every load.
// carrierB (owner and dispatcher) and shipperB are made test companies; carrierA and shipperA stay real.
import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { loadBoardFixture, loadBody, routeBody } from "./loadBoardSetup.ts";

type Fixture = Awaited<ReturnType<typeof loadBoardFixture>>;

async function testPairFixture(t: TestContext) {
  const fx = await loadBoardFixture(t);
  for (const orgId of [fx.f.shipperB.org.id, fx.carrierOrgId]) fx.f.store.organizations.set(orgId, { ...fx.f.store.organizations.get(orgId)!, testCompany: true });
  return fx;
}

async function posted(fx: Fixture, token: string): Promise<string> {
  const out = await fx.post(loadBody(), token);
  assert.equal(out.status, 201, JSON.stringify(out.body));
  return out.body.load.id as string;
}

function withPushQueue(t: TestContext): void {
  const saved = process.env.PUSH_ENQUEUE_ENABLED;
  process.env.PUSH_ENQUEUE_ENABLED = "1";
  t.after(() => {
    if (saved === undefined) delete process.env.PUSH_ENQUEUE_ENABLED;
    else process.env.PUSH_ENQUEUE_ENABLED = saved;
  });
}

const newLoadRecipients = (fx: Fixture, loadId: string) =>
  [...fx.f.store.notifications.values()].filter(n => n.eventKey === "posted_load.new" && n.postedLoadId === loadId).map(n => n.recipientUserId).sort();
const pushRecipients = (fx: Fixture) => [...fx.f.store.pushIntents.values()].map(intent => intent.recipientUserId);

test("a test load alerts only the test carrier's office, and a real load never alerts it, by notice or push", async t => {
  const fx = await testPairFixture(t);
  withPushQueue(t);
  const dispatcherId = [...fx.f.store.users.values()].find(u => u.phone === "8000000021")!.id;

  const testLoad = await posted(fx, fx.tokens.shipperB);
  assert.deepEqual(newLoadRecipients(fx, testLoad), [fx.f.carrierB.user.id, dispatcherId].sort());
  assert.ok(!pushRecipients(fx).includes(fx.f.carrierA.user.id), "nothing queued for the real carrier");

  const realLoad = await posted(fx, fx.tokens.shipperA);
  assert.deepEqual(newLoadRecipients(fx, realLoad), [fx.f.carrierA.user.id]);
  assert.equal(pushRecipients(fx).filter(id => id === fx.f.carrierB.user.id || id === dispatcherId).length, 2, "only the test load's two pushes");
});

test("a real carrier holding a closed test load's id is told it does not exist, not that it is closed", async t => {
  const fx = await testPairFixture(t);
  const loadId = await posted(fx, fx.tokens.shipperB);
  assert.equal((await fx.f.request(`/v1/posted-loads/${loadId}/withdraw`, "POST", {}, fx.tokens.shipperB)).status, 200);
  const route = await fx.f.request("/v1/pilot/anchor-trips", "POST", routeBody(fx.f.carrierA.org.id, loadId), fx.tokens.carrierA);
  assert.deepEqual([route.status, route.body], [404, { error: "posted_load_not_found" }]);
  assert.equal((await fx.makeRoute(loadId)).status, 409, "its own side still hears it is closed");
});

test("a Load Board notice from the other side is never listed or opened", async t => {
  const fx = await loadBoardFixture(t);
  const loadId = await posted(fx, fx.tokens.shipperA);
  const notice = (await fx.notices(fx.tokens.carrierB)).find(n => n.eventKey === "posted_load.new" && n.postedLoadId === loadId)!;
  assert.ok(notice, "written while both were real");
  // Companies are never switched, but a notice written across the line by any path is still held back when read.
  fx.f.store.organizations.set(fx.carrierOrgId, { ...fx.f.store.organizations.get(fx.carrierOrgId)!, testCompany: true });
  assert.deepEqual((await fx.notices(fx.tokens.carrierB)).filter(n => n.postedLoadId), []);
  assert.equal((await fx.f.request(`/v1/notifications/${notice.id}/open`, "POST", {}, fx.tokens.carrierB)).status, 404);
});

test("staff still see every load, with test companies' loads marked", async t => {
  const fx = await testPairFixture(t);
  const testLoad = await posted(fx, fx.tokens.shipperB);
  const realLoad = await posted(fx, fx.tokens.shipperA);
  const loads = (await fx.f.request("/ops/posted-loads", "GET", undefined, fx.tokens.ops)).body.loads as { id: string; testCompany?: boolean }[];
  assert.deepEqual(loads.map(l => [l.id, l.testCompany ?? false]).sort(), [[testLoad, true], [realLoad, false]].sort());
});
