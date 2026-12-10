// The role routes older than the staff list follow its rules: a change on the platform organization needs a reason
// and counts toward the same staff write limit, and neither the older "add ops admin" route nor dashboard access turns
// a shipper or carrier into staff.
import test from "node:test";
import assert from "node:assert/strict";
import { httpFixture } from "../test/httpFixtures.ts";
import { registerCustomerUser } from "./services.ts";

const roleChange = { "x-reason-code": "ROLE_CHANGE" };

test("/v1/roles needs a reason for a change on the platform organization, and records it", async t => {
  const f = await httpFixture(t);
  const body = { userId: f.finance.user.id, orgId: f.finance.orgId, roles: ["FINANCE", "OPS"] };
  const refused = await f.request("/v1/roles", "POST", body, f.tokens.admin);
  assert.equal(refused.status, 400);
  assert.equal(refused.body.error, "reason_required");
  assert.deepEqual(f.store.membershipRoles.get(`${f.finance.user.id}:${f.finance.orgId}`), ["FINANCE"]);

  const saved = await f.request("/v1/roles", "POST", body, f.tokens.admin, roleChange);
  assert.equal(saved.status, 200);
  const audit = [...f.store.auditEvents.values()].find(e => e.action === "ROLE_ASSIGNED" && e.resourceId === `${f.finance.user.id}:${f.finance.orgId}`);
  assert.deepEqual([audit?.newState, audit?.reasonCode], ["OPS", "ROLE_CHANGE"]);
});

test("/v1/roles on a shipper's organization still works without a reason", async t => {
  const f = await httpFixture(t);
  const out = await f.request("/v1/roles", "POST", { userId: f.shipperA.user.id, orgId: f.shipperA.org.id, roles: ["SHIPPER"] }, f.tokens.admin);
  assert.equal(out.status, 200);
});

test("/v1/roles, /v1/ops/dashboard-access and /v1/ops-admins count toward the same staff write limit as Add staff", async t => {
  const f = await httpFixture(t);
  for (let i = 0; i < 10; i++) {
    assert.equal((await f.request("/v1/roles", "POST", { userId: f.ops.user.id, orgId: f.ops.orgId, roles: ["OPS"] }, f.tokens.admin, roleChange)).status, 200);
    assert.equal((await f.request("/v1/ops/dashboard-access", "POST", { userId: f.ops.user.id, roles: ["OPS"] }, f.tokens.admin, roleChange)).status, 200);
    assert.equal((await f.request(`/v1/ops/staff/${f.ops.user.id}`, "PUT", { roles: ["OPS"] }, f.tokens.admin, roleChange)).status, 200);
  }
  const { user } = registerCustomerUser(f.store, { fullName: "Synthetic Later Staff", phone: "8000000032" });
  for (const [path, method, body] of [
    ["/v1/ops/staff", "POST", { fullName: "Synthetic New", phone: "2025550143", countryCode: "+1", roles: ["OPS"] }],
    ["/v1/roles", "POST", { userId: f.ops.user.id, orgId: f.ops.orgId, roles: ["OPS"] }],
    ["/v1/ops/dashboard-access", "POST", { userId: f.ops.user.id, roles: ["OPS"] }],
    ["/v1/ops-admins", "POST", { phone: user.phone, countryCode: "+91" }],
  ] as const) {
    const limited = await f.request(path, method, body, f.tokens.admin, roleChange);
    assert.equal(limited.status, 429, path);
    assert.equal(limited.body.error, "staff_write_rate_limited", path);
  }
  assert.equal([...f.store.memberships.values()].some(m => m.userId === user.id), false, "the limited add made no membership");
});

test("/v1/ops-admins refuses a shipper's or carrier's number, like Add staff", async t => {
  const f = await httpFixture(t);
  for (const customer of [f.shipperA, f.carrierA]) {
    const before = [...f.store.memberships.values()].filter(m => m.userId === customer.user.id).length;
    const out = await f.request("/v1/ops-admins", "POST", { phone: customer.user.phone, countryCode: "+91" }, f.tokens.admin, roleChange);
    assert.equal(out.status, 409);
    assert.equal(out.body.error, "staff_number_has_customer_account");
    assert.equal([...f.store.memberships.values()].filter(m => m.userId === customer.user.id).length, before, "no platform membership was added");
  }
});

test("/v1/ops-admins adds and removes a person with no shipper or carrier account, each only with a reason", async t => {
  const f = await httpFixture(t);
  const first = registerCustomerUser(f.store, { fullName: "Synthetic First", phone: "8000000033" }).user;
  const second = registerCustomerUser(f.store, { fullName: "Synthetic Second", phone: "8000000034" }).user;
  const noReason = await f.request("/v1/ops-admins", "POST", { phone: first.phone, countryCode: "+91" }, f.tokens.admin);
  assert.equal(noReason.status, 400);
  assert.equal(noReason.body.error, "reason_required");
  assert.equal([...f.store.memberships.values()].some(m => m.userId === first.id), false);

  for (const person of [first, second]) {
    assert.equal((await f.request("/v1/ops-admins", "POST", { phone: person.phone, countryCode: "+91" }, f.tokens.admin, { "x-reason-code": "NEW_STAFF" })).status, 201);
  }
  const removeWithout = await f.request(`/v1/ops-admins/${second.phone}?countryCode=%2B91`, "DELETE", undefined, f.tokens.admin);
  assert.equal(removeWithout.status, 400);
  assert.equal(removeWithout.body.error, "reason_required");
  assert.equal([...f.store.memberships.values()].some(m => m.userId === second.id), true);

  const removed = await f.request(`/v1/ops-admins/${second.phone}?countryCode=%2B91`, "DELETE", undefined, f.tokens.admin, { "x-reason-code": "STAFF_LEFT" });
  assert.equal(removed.status, 200);
  const audit = [...f.store.auditEvents.values()].find(e => e.action === "ROLE_REMOVED" && e.resourceId.startsWith(`${second.id}:`));
  assert.equal(audit?.reasonCode, "STAFF_LEFT");
});

test("/v1/ops/dashboard-access refuses a shipper's or carrier's user, like Add staff", async t => {
  const f = await httpFixture(t);
  for (const customer of [f.shipperA, f.carrierA]) {
    const out = await f.request("/v1/ops/dashboard-access", "POST", { userId: customer.user.id, roles: ["OPS"] }, f.tokens.admin, roleChange);
    assert.equal(out.status, 409);
    assert.equal(out.body.error, "staff_number_has_customer_account");
    assert.equal(f.store.memberships.has(`${customer.user.id}:${f.ops.orgId}`), false, "no platform membership was added");
  }
});

test("/v1/ops/dashboard-access makes a registered person with no company staff", async t => {
  const f = await httpFixture(t);
  const { user } = registerCustomerUser(f.store, { fullName: "Synthetic New Staff", phone: "8000000038" });
  const out = await f.request("/v1/ops/dashboard-access", "POST", { userId: user.id, roles: ["OPS"] }, f.tokens.admin, roleChange);
  assert.equal(out.status, 200);
  assert.ok(f.store.memberships.has(`${user.id}:${f.ops.orgId}`));
  assert.deepEqual(f.store.membershipRoles.get(`${user.id}:${f.ops.orgId}`), ["OPS"]);
});

test("platform role changes refused for a missing reason do not use up the staff write limit", async t => {
  const f = await httpFixture(t);
  const { user } = registerCustomerUser(f.store, { fullName: "Synthetic No Reason", phone: "8000000035" });
  for (let i = 0; i < 10; i++) {
    assert.equal((await f.request("/v1/roles", "POST", { userId: f.ops.user.id, orgId: f.ops.orgId, roles: ["OPS"] }, f.tokens.admin)).status, 400);
    assert.equal((await f.request("/v1/ops/dashboard-access", "POST", { userId: f.ops.user.id, roles: ["OPS"] }, f.tokens.admin)).status, 400);
    assert.equal((await f.request("/v1/ops-admins", "POST", { phone: user.phone, countryCode: "+91" }, f.tokens.admin)).status, 400);
  }
  const saved = await f.request("/v1/roles", "POST", { userId: f.ops.user.id, orgId: f.ops.orgId, roles: ["OPS"] }, f.tokens.admin, roleChange);
  assert.equal(saved.status, 200);
});

test("/v1/roles on the platform organization does not count a change refused as not found or an invalid role", async t => {
  const f = await httpFixture(t);
  for (let i = 0; i < 15; i++) {
    assert.equal((await f.request("/v1/roles", "POST", { userId: "missing-user", orgId: f.ops.orgId, roles: ["OPS"] }, f.tokens.admin, roleChange)).status, 404);
    assert.equal((await f.request("/v1/roles", "POST", { userId: f.ops.user.id, orgId: f.ops.orgId, roles: ["SHIPPER"] }, f.tokens.admin, roleChange)).status, 400);
  }
  const saved = await f.request("/v1/roles", "POST", { userId: f.ops.user.id, orgId: f.ops.orgId, roles: ["OPS"] }, f.tokens.admin, roleChange);
  assert.equal(saved.status, 200);
});

test("/v1/roles on the platform organization does not count a change refused for removing the last admin", async t => {
  const f = await httpFixture(t);
  await refuseThirtyOneTimes(f, [["/v1/roles", "POST", { userId: f.admin.user.id, orgId: f.admin.orgId, roles: ["OPS"] }, "cannot_revoke_last_admin"]]);
  const saved = await f.request("/v1/roles", "POST", { userId: f.ops.user.id, orgId: f.ops.orgId, roles: ["OPS"] }, f.tokens.admin, roleChange);
  assert.equal(saved.status, 200);
});

type Refusal = readonly [path: string, method: string, body: unknown, error: string];

/** Sends 31 refused requests, one more than the staff write limit, cycling through the given refusals. */
async function refuseThirtyOneTimes(f: Awaited<ReturnType<typeof httpFixture>>, refusals: readonly Refusal[]) {
  for (let i = 0; i < 31; i++) {
    const [path, method, body, error] = refusals[i % refusals.length]!;
    assert.equal((await f.request(path, method, body, f.tokens.admin, roleChange)).body.error, error, `${method} ${path}`);
  }
}

test("/v1/ops/dashboard-access does not count a change it refuses", async t => {
  const f = await httpFixture(t);
  f.store.users.set("synthetic-left", { id: "synthetic-left", phone: "8000000036", fullName: "Synthetic Left", createdAtUtcMs: 1 });
  f.store.memberships.set(`synthetic-left:${f.ops.orgId}`, { userId: "synthetic-left", orgId: f.ops.orgId, role: "OPS", createdAtUtcMs: 1, inactiveAtUtcMs: 1 });
  await refuseThirtyOneTimes(f, [
    ["/v1/ops/dashboard-access", "POST", { userId: "missing-user", roles: ["OPS"] }, "not_found"],
    ["/v1/ops/dashboard-access", "POST", { userId: f.ops.user.id, roles: ["SHIPPER"] }, "invalid_role"],
    ["/v1/ops/dashboard-access", "POST", { userId: "synthetic-left", roles: ["OPS"] }, "membership_inactive"],
    ["/v1/ops/dashboard-access", "POST", { userId: f.shipperA.user.id, roles: ["OPS"] }, "staff_number_has_customer_account"],
    ["/v1/ops/dashboard-access", "POST", { userId: f.admin.user.id, roles: ["OPS"] }, "cannot_revoke_last_admin"],
  ]);
  const saved = await f.request("/v1/ops/dashboard-access", "POST", { userId: f.ops.user.id, roles: ["OPS"] }, f.tokens.admin, roleChange);
  assert.equal(saved.status, 200);
});

test("/v1/ops-admins does not count an add it refuses", async t => {
  const f = await httpFixture(t);
  const { user } = registerCustomerUser(f.store, { fullName: "Synthetic Ops Admin", phone: "8000000037" });
  await refuseThirtyOneTimes(f, [
    ["/v1/ops-admins", "POST", { phone: "123", countryCode: "+91" }, "invalid_phone"],
    ["/v1/ops-admins", "POST", { phone: "8000000099", countryCode: "+91" }, "user_not_found"],
    ["/v1/ops-admins", "POST", { phone: f.shipperA.user.phone, countryCode: "+91" }, "staff_number_has_customer_account"],
  ]);
  const saved = await f.request("/v1/ops-admins", "POST", { phone: user.phone, countryCode: "+91" }, f.tokens.admin, roleChange);
  assert.equal(saved.status, 201);
});

test("/v1/ops-admins does not count a removal it refuses", async t => {
  const f = await httpFixture(t);
  const first = registerCustomerUser(f.store, { fullName: "Synthetic First Ops", phone: "8000000038" }).user;
  const second = registerCustomerUser(f.store, { fullName: "Synthetic Second Ops", phone: "8000000039" }).user;
  assert.equal((await f.request("/v1/ops-admins", "POST", { phone: first.phone, countryCode: "+91" }, f.tokens.admin, roleChange)).status, 201);
  await refuseThirtyOneTimes(f, [
    ["/v1/ops-admins/8000000099?countryCode=%2B91", "DELETE", undefined, "user_not_found"],
    [`/v1/ops-admins/${f.shipperA.user.phone}?countryCode=%2B91`, "DELETE", undefined, "ops_admin_not_found"],
    [`/v1/ops-admins/${first.phone}?countryCode=%2B91`, "DELETE", undefined, "cannot_revoke_last_ops_admin"],
  ]);
  assert.equal((await f.request("/v1/ops-admins", "POST", { phone: second.phone, countryCode: "+91" }, f.tokens.admin, roleChange)).status, 201);
  const removed = await f.request(`/v1/ops-admins/${first.phone}?countryCode=%2B91`, "DELETE", undefined, f.tokens.admin, roleChange);
  assert.equal(removed.status, 200);
});
