// Test companies (owner, 14 Dec 2026): only an admin creates one, from /admin. It is born test and stays test, and its
// owner's number must have no account of any kind, so no real person is ever pulled into a test company.
import test from "node:test";
import assert from "node:assert/strict";
import { httpFixture } from "../test/httpFixtures.ts";
import { loadStoreFromDisk } from "./persistence.ts";
import { inviteCarrierDriver, registerCustomerUser } from "./services.ts";

type Fixture = Awaited<ReturnType<typeof httpFixture>>;
const reason = { "x-reason-code": "LIVE_TESTING" };
const shipperBody = { kind: "SHIPPER", companyName: "Trial Shipper", ownerName: "Trial Owner", countryCode: "+91", phone: "8000000051" };
const carrierBody = { kind: "CARRIER", companyName: "Trial Carrier", ownerName: "Trial Carrier Owner", countryCode: "+91", phone: "8000000052" };

const create = (f: Fixture, body: unknown, token = f.tokens.admin, headers: Record<string, string> = reason) =>
  f.request("/v1/ops/test-companies", "POST", body, token, headers);
const list = (f: Fixture, token = f.tokens.admin) => f.request("/v1/ops/test-companies", "GET", undefined, token);
const counts = (f: Fixture) => ({ companies: f.store.organizations.size, people: f.store.users.size, created: createdAudits(f).length });
const createdAudits = (f: Fixture) => [...f.store.auditEvents.values()].filter(e => e.action === "TEST_COMPANY_CREATED");

test("only an admin creates a test company or reads the list", async t => {
  const f = await httpFixture(t);
  const before = counts(f);
  for (const who of ["ops", "finance", "shipperA", "carrierA"] as const) {
    assert.equal((await create(f, shipperBody, f.tokens[who])).status, 403, who);
    assert.equal((await list(f, f.tokens[who])).status, 403, who);
  }
  assert.equal((await f.request("/v1/ops/test-companies", "POST", shipperBody, undefined, reason)).status, 401);
  assert.deepEqual(counts(f), before);
  assert.deepEqual((await list(f)).body, { testCompanies: [] });
});

test("a test shipper and its owner are made in one step, recorded with the reason, and saved", async t => {
  const f = await httpFixture(t);
  const out = await create(f, shipperBody);
  assert.equal(out.status, 201, JSON.stringify(out.body));
  const orgId = out.body.testCompany.organizationId as string;
  assert.deepEqual(out.body.testCompany, { organizationId: orgId, companyName: "Trial Shipper", kind: "SHIPPER", ownerName: "Trial Owner",
    ownerCountryCode: "+91", ownerPhoneLastFour: "0051", ownerPhone: "+91 8000000051" });
  const org = f.store.organizations.get(orgId)!;
  assert.deepEqual([org.kind, org.testCompany], ["CUSTOMER", true]);

  const [audit] = createdAudits(f);
  assert.deepEqual([audit?.resourceType, audit?.resourceId, audit?.previousState, audit?.newState, audit?.reasonCode, audit?.actorUserId],
    ["organization", orgId, "ABSENT", "TEST", "LIVE_TESTING", f.admin.user.id]);
  const adminAudit = (await f.request("/v1/audit", "GET", undefined, f.tokens.admin)).body.events as { action: string }[];
  assert.ok(adminAudit.some(e => e.action === "TEST_COMPANY_CREATED"), "admins see their own test company changes");

  // The owner signs in with the number, and nothing the company itself reads says it is a test company.
  const ownerToken = await f.login("8000000051");
  const me = await f.request("/v1/auth/me", "GET", undefined, ownerToken);
  assert.ok(me.body.organizations.some((o: { id: string }) => o.id === orgId));
  assert.equal(JSON.stringify(me.body).includes("testCompany"), false);

  const restored = loadStoreFromDisk(f.dataFilePath!);
  assert.equal(restored.organizations.get(orgId)?.testCompany, true);
  assert.equal([...restored.auditEvents.values()].filter(e => e.action === "TEST_COMPANY_CREATED").length, 1);
  // Only the reply to the create carries the full number; the list the page reloads shows the last four digits.
  const { ownerPhone: _fullNumber, ...listed } = out.body.testCompany;
  const listBody = (await list(f)).body;
  assert.deepEqual(listBody.testCompanies, [listed]);
  assert.equal(JSON.stringify(listBody).includes("8000000051"), false);
});

test("a test carrier starts not approved, like a real one, and waits in the approval queue marked as a test", async t => {
  const f = await httpFixture(t);
  const out = await create(f, carrierBody);
  assert.equal(out.status, 201, JSON.stringify(out.body));
  const orgId = out.body.testCompany.organizationId as string;
  assert.deepEqual(out.body.testCompany, { organizationId: orgId, companyName: "Trial Carrier", kind: "CARRIER", ownerName: "Trial Carrier Owner",
    ownerCountryCode: "+91", ownerPhoneLastFour: "0052", approved: false, ownerPhone: "+91 8000000052" });
  const org = f.store.organizations.get(orgId)!;
  assert.deepEqual([org.kind, org.kycStatus, org.testCompany], ["CARRIER_FLEET", "NOT_STARTED", true]);
  const owner = [...f.store.users.values()].find(u => u.phone === "8000000052")!;
  assert.equal(f.store.memberships.get(`${owner.id}:${orgId}`)?.role, "OWNER");
  assert.deepEqual(f.store.membershipRoles.get(`${owner.id}:${orgId}`), ["CARRIER"]);

  const queue = (await f.request("/ops/compliance/pending", "GET", undefined, f.tokens.ops)).body.organizations as { id: string; testCompany?: boolean }[];
  assert.deepEqual(queue.map(o => [o.id, o.testCompany]), [[orgId, true]]);

  const approved = await f.request(`/v1/organizations/${orgId}/kyc`, "POST", { status: "APPROVED" }, f.tokens.ops, { "x-reason-code": "DOCUMENTS_VERIFIED" });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.org.testCompany, true, "staff see the flag on every organization reply");
  assert.equal((await list(f)).body.testCompanies[0].approved, true);
});

test("a number that already has an account of any kind is refused, and the refusal leaves nothing behind", async t => {
  const f = await httpFixture(t);
  registerCustomerUser(f.store, { fullName: "Synthetic Driver", phone: "8000000061" });
  inviteCarrierDriver(f.store, f.carrierA.user.id, { orgId: f.carrierA.org.id, phone: "8000000061", role: "DRIVER", vehicleRegistrationNumber: "KA09TC0001", vehicleClass: "MEDIUM", vehicleCapacityKg: 1000 });
  registerCustomerUser(f.store, { fullName: "Synthetic No Company", phone: "8000000062" });
  const before = counts(f);
  const taken = [["shipper", f.shipperA.user.phone], ["carrier", f.carrierA.user.phone], ["staff", f.ops.user.phone], ["driver", "8000000061"], ["account with no company", "8000000062"]];
  for (const [who, phone] of taken) {
    for (const body of [shipperBody, carrierBody]) {
      const out = await create(f, { ...body, phone });
      assert.deepEqual([out.status, out.body.error], [409, "test_company_phone_in_use"], `${who} ${body.kind}`);
    }
  }
  assert.deepEqual(counts(f), before);
});

test("each answer is checked before anything is made, with a plain error code", async t => {
  const f = await httpFixture(t);
  const before = counts(f);
  assert.deepEqual((await create(f, shipperBody, f.tokens.admin, {})).body, { error: "reason_required" });
  const refusals: [Record<string, unknown>, string][] = [
    [{ kind: "DRIVER" }, "invalid_company_kind"],
    [{ kind: undefined }, "invalid_company_kind"],
    [{ companyName: "  " }, "invalid_orgDisplayName"],
    [{ companyName: "x".repeat(101) }, "invalid_orgDisplayName"],
    [{ ownerName: "" }, "invalid_fullName"],
    [{ ownerName: "x".repeat(101) }, "invalid_fullName"],
    [{ countryCode: undefined }, "invalid_country_code"],
    [{ countryCode: "+44" }, "invalid_country_code"],
    [{ phone: "12345" }, "invalid_phone"],
  ];
  for (const [change, error] of refusals) {
    const out = await create(f, { ...shipperBody, ...change });
    assert.deepEqual([out.status, out.body.error], [400, error], JSON.stringify(change));
  }
  assert.deepEqual(counts(f), before);
});

test("a refused request uses none of the admin's 30 staff changes", async t => {
  const f = await httpFixture(t);
  for (let i = 0; i < 30; i++) assert.equal((await create(f, { ...shipperBody, phone: f.shipperA.user.phone })).status, 409);
  assert.equal((await create(f, shipperBody)).status, 201);
});
