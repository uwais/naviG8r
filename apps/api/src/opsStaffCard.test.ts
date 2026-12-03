// The "NaviG8r staff" card of the redesigned page, which /admin now serves: Add staff first with its own reason,
// then the staff list, where each row saves on its own. Errors show where they were caused, in plain words.
import test from "node:test";
import assert from "node:assert/strict";
import { httpFixture } from "../test/httpFixtures.ts";
import { FakePage, inlineScript, type FakeElement } from "../test/fakePage.ts";
import { registerCustomerUser } from "./services.ts";

type Fixture = Awaited<ReturnType<typeof httpFixture>>;
const submit = { preventDefault() {} };
const codeShaped = /\b[a-z]+_[a-z_]+\b/;

async function openAs(f: Fixture, token: string | undefined, path = "/admin", hash = ""): Promise<FakePage> {
  const page = new FakePage(f.base);
  page.location.hash = hash;
  if (token) page.session.set("navig8r_access", token);
  page.run(inlineScript(await (await fetch(f.base + path)).text()));
  await page.settle();
  return page;
}

function staffRow(page: FakePage, name: string): FakeElement {
  const row = page.byId("staffListBody").querySelectorAll("article").find(article => article.getAttribute("aria-label") === name);
  assert.ok(row, `a row for ${name}`);
  return row;
}
const box = (row: FakeElement, role: string) => row.querySelectorAll("input").find(input => input.value === role)!;
const reasonOf = (row: FakeElement) => row.querySelectorAll("select")[0]!;
const notSavedShown = (row: FakeElement) => row.querySelectorAll("span").some(span => span.textContent === "Not saved yet" && span.visible);
function tick(row: FakeElement, role: string, checked: boolean) {
  box(row, role).checked = checked;
  box(row, role).onchange?.(submit);
}
async function addStaff(page: FakePage, fields: { name?: string; country?: string; phone?: string; roles?: string[]; reason?: string }) {
  page.byId("addStaffName").value = fields.name ?? "";
  page.byId("addStaffCountry").value = fields.country ?? "+91";
  page.byId("addStaffPhone").value = fields.phone ?? "";
  for (const role of ["OPS", "FINANCE"]) page.byId("addStaff" + role).checked = (fields.roles ?? []).includes(role);
  page.byId("addStaffReason").value = fields.reason ?? "";
  await page.byId("addStaffForm").onsubmit?.(submit);
  await page.settle();
}
const writes = (page: FakePage) => page.requests.filter(request => request.method !== "GET");

test("/admin serves the redesigned page with the same security headers as /ops/beta; the older pages stay as they were", async t => {
  const f = await httpFixture(t);
  const admin = await fetch(f.base + "/admin"), beta = await fetch(f.base + "/ops/beta");
  for (const header of ["content-security-policy", "x-frame-options", "x-content-type-options", "referrer-policy"]) {
    assert.ok(admin.headers.get(header), header);
    assert.equal(admin.headers.get(header), beta.headers.get(header), header);
  }
  assert.equal(await admin.text(), await beta.text());
  for (const path of ["/admin/v2", "/ops/v2", "/ops"]) assert.ok((await (await fetch(f.base + path)).text()).includes('<section id="staffManagement" hidden>'), path);
  for (const path of ["/admin/v1", "/ops/v1"]) assert.ok((await (await fetch(f.base + path)).text()).includes("/v1/roles"), `${path} keeps the by-ID roles tool`);
});

test("the redesigned page has no by-ID roles form, and Add staff comes before the staff list", async t => {
  const f = await httpFixture(t);
  const html = await (await fetch(f.base + "/admin")).text();
  for (const gone of ["/v1/roles", "Organization ID", "Team access", "roleForm"]) assert.equal(html.includes(gone), false, gone);
  assert.ok(html.indexOf('id="addStaffForm"') > 0 && html.indexOf('id="addStaffForm"') < html.indexOf('id="staffListBody"'));
  assert.match(html, /<select id="addStaffReason"[^>]*><option value="">Choose a reason<\/option><option value="NEW_STAFF">New staff<\/option><option value="ROLE_CHANGE">Role change<\/option><option value="STAFF_LEFT">Left NaviG8r<\/option><\/select>/);
  assert.equal(html.includes('id="addStaffADMIN"'), false, "Admin is given from the list, not the add form");
});

test("the page is two tabs, Work and Staff, with the staff card alone in Staff", async t => {
  const f = await httpFixture(t);
  const html = await (await fetch(f.base + "/admin")).text();
  assert.match(html, /<div id="tabs" class="tabs" role="tablist" aria-label="[^"]+" hidden>/);
  assert.match(html, /<button id="tabWork" class="tab" type="button" role="tab" aria-controls="workPanel" aria-selected="true">Work<\/button>/);
  assert.match(html, /<button id="tabStaff" class="tab" type="button" role="tab" aria-controls="staffPanel" aria-selected="false" tabindex="-1">Staff<\/button>/);
  const work = html.indexOf('id="workPanel"'), staff = html.indexOf('id="staffPanel"');
  assert.ok(work > 0 && staff > work);
  for (const id of ["carriers", "byId", "payments", "tripCancels", "ewayBills", "ewayMissing", "postedLoads"]) {
    const at = html.indexOf(`<section id="${id}"`);
    assert.ok(at > work && at < staff, `${id} is in Work`);
  }
  assert.ok(html.indexOf('<section id="staff"') > staff, "the staff card is in Staff");
  assert.equal(html.includes('<a class="jump" href="#staff">'), false, "the Staff tab replaces the jump link");
});

// The page's layout is not run here (no CSS in the fake page): these check the markup and rules it relies on.
test("each Add staff field sits in a row with its error, and only as wide as its box", async t => {
  const f = await httpFixture(t);
  const html = await (await fetch(f.base + "/admin")).text();
  for (const [name, label, control] of [["Name", "Name", "input"], ["Country", "Country", "select"], ["Phone", "Phone", "input"], ["Reason", "Reason", "select"]]) {
    assert.match(html, new RegExp(`<div class="field-row"><label class="stack"><span class="field-label">${label}</span><${control} id="addStaff${name}" class="field"[^>]*>(?:[\\s\\S]*?</select>)?</label><div id="addStaff${name}Error"></div></div>`), name);
  }
  assert.match(html, /<div class="field-row"><fieldset><legend class="field-label">Roles<\/legend>[\s\S]*?<\/fieldset><div id="addStaffRolesError"><\/div><\/div>/);
  assert.ok(html.includes(".field-row{display:grid;grid-template-columns:minmax(0,400px) minmax(0,1fr);"), "the box column is at most 400px, its error beside it");
  assert.ok(html.includes("@media (max-width:720px){.field-row{grid-template-columns:minmax(0,1fr)}}"), "on a phone the error goes under the box");
});

test("each staff row keeps its roles error beside the ticks and its reason error beside the reason", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  const row = staffRow(page, "Synthetic OPS");
  const fieldRows = row.querySelectorAll("div").filter(div => div.className === "field-row");
  assert.deepEqual(fieldRows.map(div => div.children.map(child => child.tagName)), [["fieldset", "div"], ["label", "div"]]);
  assert.equal(fieldRows[1]!.children[0]!.className, "stack", "the reason label is as wide as its box column");
  await page.click(page.visibleButton("Save roles", row)!);
  assert.equal(fieldRows[1]!.children[1]!.textContent, "Choose a reason.");
  assert.equal(fieldRows[1]!.children[1]!.querySelectorAll("div")[0]?.getAttribute("role"), "alert", "still read out");
});

test("an admin sees Add staff and the staff list; each row has its own ticks, reason and Save, with nothing chosen for them", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  assert.equal(page.byId("addStaffForm").hidden, false);
  assert.equal(page.byId("staffOff").hidden, true);
  assert.equal(page.byId("staffListCount").textContent, "3 people");
  const row = staffRow(page, "Synthetic OPS");
  assert.ok(row.textContent.includes("+91 number ending"), row.textContent);
  assert.deepEqual(row.querySelectorAll("input").map(input => [input.value, input.checked]), [["ADMIN", false], ["OPS", true], ["FINANCE", false]]);
  assert.deepEqual(reasonOf(row).querySelectorAll("option").map(option => [option.value, option.textContent]),
    [["", "Choose a reason"], ["NEW_STAFF", "New staff"], ["ROLE_CHANGE", "Role change"], ["STAFF_LEFT", "Left NaviG8r"]]);
  assert.equal(reasonOf(row).value, "");
  assert.ok(page.visibleButton("Save roles", row));
  assert.ok(page.visibleButton("Remove from staff", row));
});

test("Add staff sends the chosen reason's code and puts the new person at the top without redrawing the other rows", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  const opsRow = staffRow(page, "Synthetic OPS");
  assert.equal(notSavedShown(opsRow), false);
  tick(opsRow, "OPS", false);
  assert.equal(notSavedShown(opsRow), true);

  await addStaff(page, { name: "Synthetic US Staff", country: "+1", phone: "(202) 555-0143", roles: ["FINANCE"], reason: "NEW_STAFF" });
  assert.equal(page.byId("addStaffResult").textContent, "Synthetic US Staff is now staff. They can sign in on this page with their phone.");
  assert.equal(page.focused, page.byId("addStaffResult").children[0]);
  const created = [...f.store.auditEvents.values()].find(e => e.action === "STAFF_USER_CREATED");
  assert.equal(created?.reasonCode, "NEW_STAFF");
  const rows = page.byId("staffListBody").querySelectorAll("article");
  assert.equal(rows[0]?.getAttribute("aria-label"), "Synthetic US Staff");
  assert.ok(rows[0]!.textContent.includes("+1 number ending 0143"));
  assert.ok(opsRow.isConnected, "the other rows were not redrawn");
  assert.equal(box(opsRow, "OPS").checked, false, "an unsaved untick elsewhere is kept");
  assert.equal(page.byId("staffListCount").textContent, "4 people");
  assert.equal(page.requests.filter(request => request.path === "/v1/ops/staff" && request.method === "GET").length, 1, "the list is not reloaded");
  for (const id of ["addStaffName", "addStaffPhone", "addStaffReason"]) assert.equal(page.byId(id).value, "", id);
  assert.equal(page.byId("addStaffFINANCE").checked, false);
});

test("Add staff shows each missing answer at its field and focuses the first one, sending nothing", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  await addStaff(page, {});
  assert.equal(page.byId("addStaffNameError").textContent, "Enter the person's name.");
  assert.equal(page.byId("addStaffPhoneError").textContent, "Enter their phone number.");
  assert.equal(page.byId("addStaffRolesError").textContent, "Tick at least one role.");
  assert.equal(page.byId("addStaffReasonError").textContent, "Choose a reason.");
  assert.equal(page.focused, page.byId("addStaffName"));
  assert.equal(page.byId("addStaffName").getAttribute("aria-invalid"), "true");

  await addStaff(page, { name: "Synthetic Person", phone: "2025550143", country: "+1", roles: ["OPS"] });
  assert.equal(page.byId("addStaffNameError").textContent, "");
  assert.equal(page.byId("addStaffName").getAttribute("aria-invalid"), null);
  assert.equal(page.byId("addStaffReasonError").textContent, "Choose a reason.");
  assert.equal(page.focused, page.byId("addStaffReason"));
  assert.deepEqual(writes(page), []);
  assert.equal(page.byId("pageMessage").textContent, "", "nothing goes to the top of the page");
});

test("Add staff shows the server's refusals at the field that caused them, in plain words", async t => {
  const f = await httpFixture(t);
  registerCustomerUser(f.store, { fullName: "Synthetic Existing Person", phone: "8000000031" });
  const page = await openAs(f, f.tokens.admin);
  const cases = [
    [{ name: f.finance.user.fullName, phone: f.finance.user.phone }, "Phone", "This person is already staff. Change their roles in their row in the staff list."],
    [{ name: "Synthetic Shipper A", phone: f.shipperA.user.phone }, "Phone", "This number belongs to a shipper or carrier account. Staff need a different number."],
    [{ name: "Typed Name", phone: "8000000031" }, "Name", "This number already has an account under a different name. Check the number, or ask the person for the name on their account."],
  ] as const;
  for (const [fields, field, words] of cases) {
    await addStaff(page, { ...fields, roles: ["OPS"], reason: "NEW_STAFF" });
    assert.equal(page.byId(`addStaff${field}Error`).textContent, words);
    assert.equal(page.focused, page.byId(`addStaff${field}`));
    assert.equal(page.focused?.disabled, false, "a browser does not focus a disabled field");
    assert.equal(page.byId("addStaffResult").textContent, "");
    assert.equal(page.byId("pageMessage").textContent, "");
  }
  assert.equal(page.byId("addStaffName").value, "Typed Name", "a refused add keeps what was typed");
});

test("Save on one row saves only that row and redraws it from the server's reply; other rows keep their unsaved ticks", async t => {
  const f = await httpFixture(t);
  f.store.membershipRoles.set(`${f.finance.user.id}:${f.finance.orgId}`, ["ADMIN", "FINANCE"]);
  const page = await openAs(f, f.tokens.admin);
  const adminRow = staffRow(page, "Synthetic ADMIN");
  tick(adminRow, "ADMIN", false);

  const financeRow = staffRow(page, "Synthetic FINANCE");
  tick(financeRow, "ADMIN", false);
  reasonOf(financeRow).value = "ROLE_CHANGE";
  await page.click(page.visibleButton("Save roles", financeRow)!);

  assert.deepEqual(writes(page).map(request => [request.method, request.path]), [["PUT", `/v1/ops/staff/${f.finance.user.id}`]]);
  assert.equal(page.requests.filter(request => request.path === "/v1/ops/staff").length, 1, "the list is not reloaded");
  assert.deepEqual(f.store.membershipRoles.get(`${f.finance.user.id}:${f.finance.orgId}`), ["FINANCE"]);
  assert.equal([...f.store.auditEvents.values()].find(e => e.action === "ROLE_REMOVED")?.reasonCode, "ROLE_CHANGE");
  assert.ok(financeRow.textContent.includes("Saved. Synthetic FINANCE now has Finance."), financeRow.textContent);
  assert.equal(notSavedShown(financeRow), false);
  assert.deepEqual(financeRow.querySelectorAll("input").map(input => input.checked), [false, false, true]);
  assert.equal(reasonOf(financeRow).value, "", "the next change asks for its own reason");

  assert.ok(adminRow.isConnected);
  assert.equal(box(adminRow, "ADMIN").checked, false, "the unsaved untick in the other row is kept");
  assert.equal(notSavedShown(adminRow), true);
  assert.deepEqual(f.store.membershipRoles.get(`${f.admin.user.id}:${f.admin.orgId}`), ["ADMIN"]);
});

test("a refused Save says why inside the row in plain words and puts that row's ticks back", async t => {
  const f = await httpFixture(t);
  f.store.membershipRoles.set(`${f.admin.user.id}:${f.admin.orgId}`, ["ADMIN", "OPS"]);
  const page = await openAs(f, f.tokens.admin);
  const row = staffRow(page, "Synthetic ADMIN");
  tick(row, "ADMIN", false);
  reasonOf(row).value = "ROLE_CHANGE";
  await page.click(page.visibleButton("Save roles", row)!);
  assert.ok(row.textContent.includes("NaviG8r needs at least one admin. Make someone else an admin first."), row.textContent);
  assert.equal(box(row, "ADMIN").checked, true, "the row shows the roles the server still has");
  assert.equal(notSavedShown(row), false);
  assert.equal(page.focused, page.visibleButton("Save roles", row));
  assert.equal(page.focused?.disabled, false, "a browser does not focus a disabled button");
  assert.equal(page.byId("pageMessage").textContent, "");
  assert.deepEqual(f.store.membershipRoles.get(`${f.admin.user.id}:${f.admin.orgId}`), ["ADMIN", "OPS"]);
});

test("Save needs a reason and at least one tick, said in the row at that field, sending nothing", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  const row = staffRow(page, "Synthetic OPS");
  tick(row, "FINANCE", true);
  await page.click(page.visibleButton("Save roles", row)!);
  assert.ok(row.textContent.includes("Choose a reason."), row.textContent);
  assert.equal(page.focused, reasonOf(row));
  assert.equal(reasonOf(row).getAttribute("aria-invalid"), "true");

  tick(row, "OPS", false);
  tick(row, "FINANCE", false);
  reasonOf(row).value = "ROLE_CHANGE";
  await page.click(page.visibleButton("Save roles", row)!);
  assert.ok(row.textContent.includes("Tick at least one role. To take Synthetic OPS off staff, use Remove from staff."), row.textContent);
  assert.equal(row.textContent.includes("Choose a reason."), false);
  assert.equal(page.focused, box(row, "ADMIN"));
  assert.deepEqual(writes(page), []);
});

test("Remove from staff takes the person off with the chosen reason; removing the last admin is refused in the row", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  const opsRow = staffRow(page, "Synthetic OPS");
  await page.click(page.visibleButton("Remove from staff", opsRow)!);
  assert.ok(opsRow.textContent.includes("Choose a reason."));
  assert.deepEqual(writes(page), []);

  reasonOf(opsRow).value = "STAFF_LEFT";
  await page.click(page.visibleButton("Remove from staff", opsRow)!);
  assert.ok(opsRow.textContent.includes("Synthetic OPS is no longer staff."), opsRow.textContent);
  assert.deepEqual(f.store.membershipRoles.get(`${f.ops.user.id}:${f.ops.orgId}`), []);
  assert.equal([...f.store.auditEvents.values()].find(e => e.action === "ROLE_REMOVED")?.reasonCode, "STAFF_LEFT");
  assert.equal(page.byId("staffListCount").textContent, "2 people");

  const adminRow = staffRow(page, "Synthetic ADMIN");
  reasonOf(adminRow).value = "STAFF_LEFT";
  await page.click(page.visibleButton("Remove from staff", adminRow)!);
  assert.ok(adminRow.textContent.includes("NaviG8r needs at least one admin. Make someone else an admin first."), adminRow.textContent);
  assert.deepEqual(f.store.membershipRoles.get(`${f.admin.user.id}:${f.admin.orgId}`), ["ADMIN"]);
});

test("a row whose person left the staff list meanwhile says so in plain words, never as a code", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  const row = staffRow(page, "Synthetic OPS");
  f.store.memberships.delete(`${f.ops.user.id}:${f.ops.orgId}`);
  reasonOf(row).value = "ROLE_CHANGE";
  tick(row, "FINANCE", true);
  await page.click(page.visibleButton("Save roles", row)!);
  assert.ok(row.textContent.includes("This person is no longer on the staff list. Reload the staff list."), row.textContent);
  assert.equal(codeShaped.test(row.textContent), false, row.textContent);
});

test("removing your own Admin redraws the page to what your roles now allow", async t => {
  const f = await httpFixture(t);
  f.store.membershipRoles.set(`${f.finance.user.id}:${f.finance.orgId}`, ["ADMIN", "FINANCE"]);
  f.store.membershipRoles.set(`${f.admin.user.id}:${f.admin.orgId}`, ["ADMIN", "OPS"]);
  const page = await openAs(f, f.tokens.admin);
  const row = staffRow(page, "Synthetic ADMIN");
  tick(row, "ADMIN", false);
  reasonOf(row).value = "ROLE_CHANGE";
  await page.click(page.visibleButton("Save roles", row)!);
  assert.equal(page.byId("tabs").hidden, true, "no tab bar once Staff is gone");
  assert.equal(page.byId("tabStaff").hidden, true);
  assert.equal(page.byId("staffPanel").hidden, true);
  assert.equal(page.byId("workPanel").hidden, false);
  assert.equal(page.byId("pageMessage").textContent, "Saved. You are no longer an admin, so the page now shows only what your roles allow.");
});

// Mirrors the server: carrier cards need kyc.verify (OPS), e-way bill cards need eway_bill.check (OPS), Staff needs
// user.role_manage (ADMIN). Payments, trip cancel requests and the Load Board stay for every staff role: each shows
// that role something to read, such as proof of delivery photos.
const staffOnlyCards = ["tabStaff", "staffPanel"];
const opsOnlyCards = ["carriers", "byId", "ewayBills", "ewayMissing", "jumpCarriers", "jumpEwayBills", "jumpEwayMissing"];
const everyStaffCards = ["payments", "tripCancels", "postedLoads"];

test("an admin gets a Work tab and a Staff tab; Work comes first and switching loads nothing", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.admin);
  assert.equal(page.byId("tabs").hidden, false);
  for (const id of ["workPanel", "staffPanel"]) assert.equal(page.byId(id).getAttribute("role"), "tabpanel", id);
  for (const id of ["tabWork", "tabStaff"]) assert.equal(page.byId(id).hidden, false, id);
  assert.equal(page.byId("tabWork").getAttribute("aria-selected"), "true");
  assert.equal(page.byId("tabStaff").getAttribute("aria-selected"), "false");
  assert.equal(page.byId("tabStaff").tabIndex, -1, "only the chosen tab is in the Tab order");
  assert.equal(page.byId("workPanel").hidden, false);
  assert.equal(page.byId("staffPanel").hidden, true);
  for (const id of everyStaffCards) assert.equal(page.byId(id).hidden, false, id);
  for (const id of ["carriers", "byId", "ewayBills", "ewayMissing"]) assert.equal(page.byId(id).hidden, true, `${id}: ADMIN alone cannot act on it`);

  const asked = page.requests.length;
  await page.click(page.byId("tabStaff"));
  assert.equal(page.byId("staffPanel").hidden, false);
  assert.equal(page.byId("workPanel").hidden, true);
  assert.equal(page.byId("tabStaff").getAttribute("aria-selected"), "true");
  assert.equal(page.byId("tabWork").getAttribute("aria-selected"), "false");
  assert.equal(page.byId("tabStaff").tabIndex, 0);
  assert.equal(page.byId("tabWork").tabIndex, -1);
  assert.equal(page.location.hash, "#staff", "a reload opens the same tab");
  assert.equal(page.requests.length, asked, "switching tabs asks the server for nothing");
  assert.equal(page.byId("addStaffForm").hidden, false);

  page.byId("tabs").onkeydown?.({ key: "ArrowRight", preventDefault() {} });
  assert.equal(page.byId("workPanel").hidden, false, "the arrow keys wrap round");
  assert.equal(page.focused, page.byId("tabWork"));
  assert.equal(page.location.hash, "#work");
  page.byId("tabs").onkeydown?.({ key: "End", preventDefault() {} });
  assert.equal(page.focused, page.byId("tabStaff"));
  assert.equal(page.byId("staffPanel").hidden, false);
  page.byId("tabs").onkeydown?.({ key: "Home", preventDefault() {} });
  assert.equal(page.focused, page.byId("tabWork"));
  page.byId("tabs").onkeydown?.({ key: "ArrowLeft", preventDefault() {} });
  assert.equal(page.focused, page.byId("tabStaff"));
  assert.equal(page.requests.length, asked);
});

test("opening the page at #staff opens the Staff tab for an admin, and the Work tab for anyone else", async t => {
  const f = await httpFixture(t);
  const admin = await openAs(f, f.tokens.admin, "/admin", "#staff");
  assert.equal(admin.byId("staffPanel").hidden, false);
  assert.equal(admin.byId("workPanel").hidden, true);
  assert.equal(admin.byId("tabStaff").getAttribute("aria-selected"), "true");
  const ops = await openAs(f, f.tokens.ops, "/admin", "#staff");
  assert.equal(ops.byId("staffPanel").hidden, true);
  assert.equal(ops.byId("workPanel").hidden, false);
});

test("OPS gets no Staff tab and no tab bar, keeps every Work card it can act on, and never asks for the staff list", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.ops);
  assert.equal(page.byId("tabs").hidden, true, "one tab is no tab bar");
  for (const id of staffOnlyCards) assert.equal(page.byId(id).hidden, true, id);
  assert.equal(page.byId("workPanel").hidden, false);
  assert.equal(page.byId("workPanel").getAttribute("role"), null, "without a tab bar the work is not a tab panel");
  for (const id of [...opsOnlyCards, ...everyStaffCards]) assert.equal(page.byId(id).hidden, false, id);
  assert.equal(page.requests.some(request => request.path === "/v1/ops/staff"), false);
});

test("FINANCE sees no carrier or e-way bill cards and no Staff tab, and the page never asks for their lists", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, f.tokens.finance);
  assert.equal(page.byId("tabs").hidden, true);
  for (const id of [...staffOnlyCards, ...opsOnlyCards]) assert.equal(page.byId(id).hidden, true, id);
  for (const id of everyStaffCards) assert.equal(page.byId(id).hidden, false, id);
  for (const path of ["/v1/ops/staff", "/ops/compliance/pending", "/ops/eway-bills"]) assert.equal(page.requests.some(request => request.path === path), false, path);
});

test("someone who is not NaviG8r staff stays on the sign-in screen with the staff-only line and a way to use another number", async t => {
  const f = await httpFixture(t);
  for (const token of [f.tokens.shipperA, f.tokens.carrierA]) {
    const page = await openAs(f, token);
    assert.equal(page.byId("signin").hidden, false);
    assert.equal(page.byId("signinResult").textContent, "This page is for NaviG8r staff. Shippers and carriers use the NaviG8r app.Use another number");
    assert.equal(page.byId("workspace").hidden, true, "no staff page, tabs or cards");
    assert.equal(page.byId("account").hidden, true, "no name, roles or organization picker");
    assert.deepEqual(page.requests.map(request => request.path).filter(path => path !== "/v1/auth/me"), [], "no lists are asked for");
    assert.equal(page.session.has("navig8r_access"), false, "a reload starts at sign-in");
  }
});

test("a NaviG8r staff member with no role is told they lack an operator role and who can add one, and keeps Sign out", async t => {
  const f = await httpFixture(t);
  f.store.membershipRoles.set(`${f.ops.user.id}:${f.ops.orgId}`, []);
  const page = await openAs(f, f.tokens.ops);
  assert.equal(page.byId("signinResult").textContent, "", "not the shippers-and-carriers line");
  assert.equal(page.byId("noticeText").textContent, "You're signed in, but you don't have an operator role for Synthetic platform.");
  assert.ok(page.byId("noticeHelp").textContent.includes("ask a teammate with ADMIN to add OPS or FINANCE"), page.byId("noticeHelp").textContent);
  assert.equal(page.byId("notice").hidden, false);
  assert.equal(page.byId("account").hidden, false, "Sign out stays");
  assert.equal(page.byId("sections").hidden, true, "no tabs or cards");
  assert.equal(page.session.has("navig8r_access"), true);
});

test("a shipper who signs in on the page is told on the sign-in screen, and Use another number starts over", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, undefined);
  page.byId("country").value = "+91";
  page.byId("phone").value = f.shipperA.user.phone;
  await page.byId("start").onclick?.(submit);
  await page.settle();
  await page.click(page.byId("verify"));
  assert.equal(page.byId("signin").hidden, false);
  assert.ok(page.byId("signinResult").textContent.startsWith("This page is for NaviG8r staff. Shippers and carriers use the NaviG8r app."), page.byId("signinResult").textContent);
  assert.equal(page.byId("workspace").hidden, true);
  assert.equal(page.byId("account").hidden, true);
  assert.deepEqual(page.requests.map(request => request.path), ["/v1/auth/otp/start", "/v1/auth/otp/verify", "/v1/auth/me"]);

  await page.click(page.visibleButton("Use another number", page.byId("signinResult"))!);
  assert.equal(page.byId("signinResult").textContent, "");
  assert.equal(page.byId("phone").value, "");
  assert.equal(page.byId("code").value, "");
  assert.equal(page.focused, page.byId("phone"));
  assert.equal(page.session.has("navig8r_access"), false);
});

test("signing in with a number that has no account in the chosen country says to check the country", async t => {
  const f = await httpFixture(t);
  const page = await openAs(f, undefined);
  page.byId("country").value = "+1";
  page.byId("phone").value = "8000000007";
  await page.byId("start").onclick?.(submit);
  await page.settle();
  assert.equal(page.byId("signinResult").textContent, "No NaviG8r account uses this number in United States. Check the country you chose.");
});
