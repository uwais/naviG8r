// The "Test companies" card in the Staff tab of /admin (owner, 14 Dec 2026), and the Test company word the Work cards
// put on test companies' rows so staff never mistake them for real ones.
import test from "node:test";
import assert from "node:assert/strict";
import { httpFixture } from "../test/httpFixtures.ts";
import { FakePage, inlineScript } from "../test/fakePage.ts";
import { publishAnchorTrip } from "./services.ts";
import { loadBody } from "./features/loadBoard/tests/loadBoardSetup.ts";

type Fixture = Awaited<ReturnType<typeof httpFixture>>;
const submit = { preventDefault() {} };
const reason = { "x-reason-code": "LIVE_TESTING" };

async function openAs(f: Fixture, token: string): Promise<FakePage> {
  const page = new FakePage(f.base);
  page.session.set("navig8r_access", token);
  page.run(inlineScript(await (await fetch(f.base + "/admin")).text()));
  await page.settle();
  return page;
}

type Answers = { kind?: string; name?: string; owner?: string; country?: string; phone?: string; reason?: string };
async function createTestCompany(page: FakePage, answers: Answers) {
  page.byId("addTestCompanyKind").value = answers.kind ?? "";
  page.byId("addTestCompanyName").value = answers.name ?? "";
  page.byId("addTestCompanyOwner").value = answers.owner ?? "";
  page.byId("addTestCompanyCountry").value = answers.country ?? "+91";
  page.byId("addTestCompanyPhone").value = answers.phone ?? "";
  page.byId("addTestCompanyReason").value = answers.reason ?? "";
  await page.byId("addTestCompanyForm").onsubmit?.(submit);
  await page.settle();
}
const writes = (page: FakePage) => page.requests.filter(request => request.method !== "GET");
const rows = (page: FakePage) => page.byId("testCompanyListBody").querySelectorAll("article");

test("the Staff tab holds the Test companies card after the staff card, with its rule, form and reasons", async t => {
  const f = await httpFixture(t);
  const html = await (await fetch(f.base + "/admin")).text();
  const staffPanel = html.indexOf('id="staffPanel"'), staffCard = html.indexOf('<section id="staff"'), card = html.indexOf('<section id="testCompanies"');
  assert.ok(staffPanel > 0 && staffCard > staffPanel && card > staffCard, "in the Staff tab, after the staff card");
  assert.ok(html.includes("Test companies only see each other. Real companies never see them."));
  assert.ok(html.includes("Never invite anyone from a real company into a test company."));
  assert.ok(html.includes("It uses pretend money and stays a test company. Use a phone your team holds, with no account yet."));
  assert.match(html, /<select id="addTestCompanyKind" class="field"><option value="">Choose one<\/option><option value="SHIPPER">Shipper<\/option><option value="CARRIER">Carrier<\/option><\/select>/);
  assert.match(html, /<select id="addTestCompanyReason" class="field"><option value="">Choose a reason<\/option><option value="LIVE_TESTING">Live testing<\/option><option value="TEAM_TRAINING">Team training<\/option><\/select>/);
  for (const id of ["Kind", "Name", "Owner", "Country", "Phone", "Reason"]) assert.ok(html.includes(`<div id="addTestCompany${id}Error"></div>`), id);
});

test("an admin sees each test company with its kind, the last four digits of the owner's number and whether it is approved", async t => {
  const f = await httpFixture(t);
  await f.request("/v1/ops/test-companies", "POST", { kind: "CARRIER", companyName: "Trial Carrier", ownerName: "Trial Owner", countryCode: "+91", phone: "8000000052" }, f.tokens.admin, reason);
  f.store.organizations.set("org_ownerless", { id: "org_ownerless", kind: "CUSTOMER", displayName: "Ownerless Shipper", kycStatus: "APPROVED", createdAtUtcMs: 1, testCompany: true });
  const page = await openAs(f, f.tokens.admin);
  assert.equal(page.byId("addTestCompanyForm").hidden, false);
  const [row] = rows(page);
  assert.equal(row?.getAttribute("aria-label"), "Trial Carrier");
  assert.ok(row!.textContent.includes("Carrier · owner Trial Owner, +91 number ending 0052 · Not approved yet"), row!.textContent);
  assert.equal(row!.textContent.includes("8000000052"), false);
  const ownerless = rows(page).find(article => article.getAttribute("aria-label") === "Ownerless Shipper");
  assert.ok(ownerless!.textContent.includes("Shipper · no owner"), ownerless!.textContent);
});

test("Create test company sends the chosen reason, says who signs in, and reloads the list", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  await createTestCompany(page, { kind: "SHIPPER", name: "Trial Shipper", owner: "Trial Owner", phone: "8000000051", reason: "LIVE_TESTING" });
  assert.equal(page.byId("addTestCompanyResult").textContent, "Trial Shipper is a test company. Its owner signs in with +91 8000000051.");
  assert.equal(page.focused, page.byId("addTestCompanyResult").children[0]);
  assert.deepEqual(writes(page).map(request => [request.method, request.path]), [["POST", "/v1/ops/test-companies"]]);
  const created = [...f.store.auditEvents.values()].find(e => e.action === "TEST_COMPANY_CREATED");
  assert.equal(created?.reasonCode, "LIVE_TESTING");
  const post = page.requests.findIndex(request => request.method === "POST");
  assert.ok(page.requests.slice(post + 1).some(request => request.method === "GET" && request.path === "/v1/ops/test-companies"), "the list is reloaded after the create");
  assert.equal(rows(page)[0]?.getAttribute("aria-label"), "Trial Shipper");
  assert.ok(rows(page)[0]!.textContent.includes("Shipper · owner Trial Owner, +91 number ending 0051"), rows(page)[0]!.textContent);
  for (const id of ["addTestCompanyKind", "addTestCompanyName", "addTestCompanyOwner", "addTestCompanyPhone", "addTestCompanyReason"]) assert.equal(page.byId(id).value, "", id);
});

test("missing answers show at their fields and send nothing; the server's refusals show at their field in plain words", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  await createTestCompany(page, {});
  assert.equal(page.byId("addTestCompanyKindError").textContent, "Choose shipper or carrier.");
  assert.equal(page.byId("addTestCompanyNameError").textContent, "Enter the company name.");
  assert.equal(page.byId("addTestCompanyOwnerError").textContent, "Enter the owner's name.");
  assert.equal(page.byId("addTestCompanyPhoneError").textContent, "Enter the owner's phone number.");
  assert.equal(page.byId("addTestCompanyReasonError").textContent, "Choose a reason.");
  assert.equal(page.focused, page.byId("addTestCompanyKind"));
  assert.deepEqual(writes(page), []);

  await createTestCompany(page, { kind: "CARRIER", name: "Trial Carrier", owner: "Trial Owner", phone: f.shipperA.user.phone, reason: "LIVE_TESTING" });
  assert.equal(page.byId("addTestCompanyPhoneError").textContent, "This number already has an account. A test company needs a number with no account.");
  assert.equal(page.focused, page.byId("addTestCompanyPhone"));
  assert.equal(page.byId("addTestCompanyName").value, "Trial Carrier", "a refused create keeps what was typed");
  assert.equal(page.byId("addTestCompanyResult").textContent, "");
});

test("OPS and FINANCE never ask for the test company list", async t => {
  const f = await httpFixture(t);
  for (const token of [f.tokens.ops, f.tokens.finance]) {
    const page = await openAs(f, token);
    assert.equal(page.requests.some(request => request.path === "/v1/ops/test-companies"), false);
  }
});

test("carrier approval, payments waiting for release and posted loads mark test companies' rows, and only theirs", async t => {
  const f = await httpFixture(t);
  await f.request("/v1/ops/test-companies", "POST", { kind: "CARRIER", companyName: "Trial Carrier", ownerName: "Trial Owner", countryCode: "+91", phone: "8000000052" }, f.tokens.admin, reason);
  for (const orgId of [f.shipperB.org.id, f.carrierB.org.id]) f.store.organizations.set(orgId, { ...f.store.organizations.get(orgId)!, testCompany: true });
  const testTrip = publishAnchorTrip(f.store, { carrierId: f.carrierB.org.id, originCity: "A", destCity: "B", windowStart: "2099-09-16", windowEnd: "2099-09-17", vehicleClass: "MEDIUM", capacityKg: 1000 });
  const testShipment = (await f.request("/shipments/book", "POST", { anchorTripId: testTrip.id, customerOrgName: "ignored", weightKg: 10, pickupAddress: "Synthetic A", dropAddress: "Synthetic B" }, f.tokens.shipperB)).body.shipment.id as string;
  const realShipment = (await f.book()).body.shipment.id as string;
  for (const id of [testShipment, realShipment]) f.store.shipments.set(id, { ...f.store.shipments.get(id)!, status: "PENDING_RELEASE", podAtUtcMs: Date.now() - 1000 });
  assert.equal((await f.request("/v1/posted-loads", "POST", loadBody(), f.tokens.shipperB)).status, 201);

  const page = await openAs(f, f.tokens.ops);
  assert.ok(page.byId("carriersBody").textContent.includes("Trial Carrier"));
  assert.ok(page.byId("carriersBody").textContent.includes("Test company"), page.byId("carriersBody").textContent);
  const paymentRow = (id: string) => page.byId("paymentsBody").querySelectorAll("tr").find(row => row.textContent.includes(id))!;
  assert.ok(paymentRow(testShipment).textContent.includes("Test company"));
  assert.equal(paymentRow(realShipment).textContent.includes("Test company"), false);
  assert.ok(page.byId("postedLoadsBody").textContent.includes("Test company · Synthetic Shipper B"), page.byId("postedLoadsBody").textContent);
});
