import { expect, test, type Page } from "@playwright/test";

// Accounts and data come from scripts/rbac-manual.mjs. It runs with OTP_DEBUG on, so Send code fills in the code.
const phones = { ops: "8000000005", finance: "8000000006", admin: "8000000007", carrierOwner: "8000000004" };

async function signIn(page: Page, phone: string, landed = "Signed in as"): Promise<void> {
  await page.goto("/ops/beta");
  await page.locator("#signin").getByLabel("Phone").fill(phone);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByLabel("Verification code")).toHaveValue(/^\d{6}$/);
  await expect(page.locator("#start")).toBeDisabled();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText(landed)).toBeVisible();
}

test("a signed-out visitor sees only sign-in, and today's page still loads", async ({ page }) => {
  await page.goto("/ops/beta");
  await expect(page.getByRole("heading", { level: 1, name: "Operations" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.locator("#workspace")).toBeHidden();

  await page.locator("#signin").getByLabel("Phone").fill("8000009999");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.locator("#signinResult")).toHaveText("Couldn't send the code: no account uses that phone number.");
  await expect(page.getByRole("button", { name: "Send code" })).toBeEnabled();

  // Changing the number while a code reply is still on its way must drop that reply.
  let answerStart = (): void => {};
  const startHeld = new Promise<void>(resolve => { answerStart = resolve; });
  await page.route("**/v1/auth/otp/start", async route => { await startHeld; await route.continue(); });
  await page.locator("#signin").getByLabel("Phone").fill(phones.admin);
  await page.getByRole("button", { name: "Send code" }).click();
  await page.locator("#signin").getByLabel("Phone").fill(phones.finance);
  const staleReply = page.waitForResponse(response => response.url().includes("/v1/auth/otp/start"));
  answerStart();
  await staleReply;
  await page.waitForTimeout(300);
  await expect(page.getByLabel("Verification code")).toHaveValue("");
  await expect(page.getByRole("button", { name: "Send code" })).toBeEnabled();
  await page.unroute("**/v1/auth/otp/start");

  await page.goto("/ops");
  await expect(page.getByRole("heading", { level: 1, name: "Operations workspace" })).toBeVisible();
});

test("OPS: Approve or Reject first, then a reason from that action's list, recorded in the card", async ({ page }) => {
  await signIn(page, phones.ops);
  const card = page.getByRole("article", { name: "Synthetic Carrier B (carrier-b)" });
  await expect(card.getByText("Bank details submitted")).toBeVisible();
  await expect(page.locator("#countCarriers")).toHaveText("1");

  await card.getByRole("button", { name: "Reject" }).click();
  await expect(card.getByLabel("Reason for rejecting Synthetic Carrier B (carrier-b)", { exact: true }).locator("option")).toHaveText(
    ["Choose a reason", "Documents missing", "Bank account name doesn't match the carrier", "Duplicate account", "Not a carrier business"]);
  await card.getByRole("button", { name: "Cancel" }).click();
  await expect(card.getByRole("button", { name: "Reject" })).toBeFocused();

  await card.getByRole("button", { name: "Approve" }).click();
  const reason = card.getByLabel("Reason for approving Synthetic Carrier B (carrier-b)", { exact: true });
  await expect(reason).toBeFocused();
  await expect(reason.locator("option")).toHaveText(["Choose a reason", "Documents reviewed", "Bank details verified"]);
  await card.getByRole("button", { name: "Confirm approval" }).click();
  await expect(card.getByRole("alert")).toHaveText("Not approved yet. Choose a reason from the list.");
  await expect(reason).toHaveAttribute("aria-invalid", "true");

  await reason.selectOption({ label: "Documents reviewed" });
  await card.getByRole("button", { name: "Confirm approval" }).click();
  await expect(card.getByRole("status")).toContainText(/Approved by you at \d\d:\d\d IST: Documents reviewed\. Synthetic Carrier B can now accept shipments/);
  await expect(card.locator(".tag")).toHaveText("Approved");
  await expect(page.locator("#countCarriers")).toHaveText("0");

  const payments = page.locator("#payments");
  await expect(payments.getByText("Only FINANCE can release payments. You hold OPS.").first()).toBeVisible();
  await expect(payments.getByText("Amounts are shown to FINANCE only.")).toBeVisible();
  await expect(payments.getByRole("columnheader", { name: "Ledger credit" })).toHaveCount(0);
  for (const words of await page.locator(".tag").allTextContents()) expect(words).not.toContain("_");
});

test("review by ID: nothing chosen, and the reason list follows the decision", async ({ page }) => {
  await signIn(page, phones.ops);
  const form = page.locator("#byIdForm");
  const reason = form.getByLabel("Reason", { exact: true });
  await expect(form.getByRole("radio", { name: "Approve" })).not.toBeChecked();
  await expect(form.getByRole("radio", { name: "Reject" })).not.toBeChecked();
  await expect(reason).toBeDisabled();
  await form.getByLabel("Carrier ID").fill("carrier-b");
  await form.getByRole("button", { name: "Record review" }).click();
  await expect(form.getByRole("alert")).toHaveText("Not recorded yet. Pick Approve or Reject.");

  await form.getByRole("radio", { name: "Reject" }).check();
  await expect(reason).toBeEnabled();
  await expect(reason.locator("option")).toContainText(["Approval taken back"]);
  await form.getByRole("button", { name: "Record review" }).click();
  await expect(form.getByRole("alert")).toHaveText("Not recorded yet. Choose a reason from the list.");

  await reason.selectOption({ label: "Approval taken back" });
  await form.getByRole("button", { name: "Record review" }).click();
  const recorded = form.getByRole("status");
  await expect(recorded).toHaveText(/Review recorded by you at \d\d:\d\d IST: Approval taken back\. Synthetic Carrier B \(carrier-b\) now shows: Not approved\./);
  await expect(recorded).toBeFocused();
  await expect(form.getByRole("radio", { name: "Approve" })).not.toBeChecked();
  await expect(form.getByRole("radio", { name: "Reject" })).not.toBeChecked();
  await expect(reason).toBeDisabled();
  await expect(form.getByRole("button", { name: "Record review" })).toBeEnabled();
});

test("FINANCE: no carrier cards and no tabs; release shows the ledger credit, Cancel and Esc close it, Release records it in the row", async ({ page }) => {
  await signIn(page, phones.finance);
  await expect(page.locator("#carriers")).toBeHidden();
  await expect(page.locator("#byId")).toBeHidden();
  await expect(page.getByRole("tablist")).toBeHidden();

  await expect(page.getByRole("columnheader", { name: "Ledger credit" })).toBeVisible();
  const held = page.getByRole("row", { name: /load-a-hold/ });
  await expect(held.getByRole("button", { name: "Release payment" })).toBeDisabled();
  await expect(held).toContainText("Hold ends");

  const ready = page.getByRole("row", { name: /load-a-expired/ });
  await expect(ready).toContainText("Ready for payment release");
  await expect(ready).toContainText("₹45");
  const open = ready.getByRole("button", { name: "Release payment…" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Release payment for shipment load-a-expired?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("₹45 is credited to the ledger balance of Synthetic Carrier A carrier-a. It is paid out with the first Wednesday 18:00 IST payout batch on or after the 7th day after proof of delivery, or within minutes if that batch has already passed");
  await expect(dialog).toContainText("Shipper paid₹50");
  await expect(dialog).toContainText("NaviG8r commission− ₹5");
  await expect(dialog).toContainText("Credited to the ledger balance₹45");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();

  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  await open.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();

  // A release the server is still holding: Esc twice may close the dialog, but the outcome must still show.
  let answerRelease = (): void => {};
  const serverHoldsRelease = new Promise<void>(resolve => { answerRelease = resolve; });
  await page.route("**/ops/shipments/load-a-expired/release", async route => {
    await serverHoldsRelease;
    await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "internal_error" }) });
  });
  await open.click();
  await dialog.getByRole("button", { name: "Release ₹45" }).click();
  await expect(dialog.getByText("Cancel is off until the server answers")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  // Whatever this browser did with the second Esc, test the closed-dialog path the page must handle.
  await page.evaluate(() => (document.getElementById("release") as HTMLDialogElement).close());
  await expect(dialog).toBeHidden();
  await open.click();
  await expect(ready).toContainText("Another release is still saving. Try again when it finishes.");
  await page.locator("#paymentsReload").focus();
  answerRelease();
  await expect(ready.getByRole("alert")).toContainText("Couldn't release the payment: the server hit an error. It may or may not have gone through.");
  await expect(page.locator("#paymentsReload")).toBeFocused();
  await page.unroute("**/ops/shipments/load-a-expired/release");
  await expect(page.locator("#countPayments")).toHaveText("2");

  await open.click();
  await dialog.getByRole("button", { name: "Release ₹45" }).click();
  await expect(dialog).toBeHidden();
  await expect(ready.getByRole("status")).toContainText(/Payment released by you at \d\d:\d\d IST\. ₹45 is credited to the carrier's ledger balance for payout\./);
  await expect(page.locator("#countPayments")).toHaveText("1");
  await expect(ready.locator(".tag")).toHaveText("Payment released");
});

test("ADMIN: Add staff with nothing filled in says what is missing beside each field and focuses the first", async ({ page }) => {
  await signIn(page, phones.admin);
  await expect(page.getByRole("tab", { name: "Work" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Staff" }).click();
  await expect(page).toHaveURL(/#staff$/);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Staff" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Staff" }).press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Work" })).toBeFocused();
  await expect(page.locator("#addStaffForm")).toBeHidden();
  await page.getByRole("tab", { name: "Staff" }).click();
  const form = page.locator("#addStaffForm");
  for (const role of ["Operations", "Finance"]) await expect(form.getByRole("checkbox", { name: role })).not.toBeChecked();
  await expect(form.getByLabel("Reason")).toHaveValue("");
  await form.getByRole("button", { name: "Add staff" }).click();
  await expect(page.locator("#addStaffNameError")).toHaveText("Enter the person's name.");
  await expect(page.locator("#addStaffPhoneError")).toHaveText("Enter their phone number.");
  await expect(page.locator("#addStaffRolesError")).toHaveText("Tick at least one role.");
  await expect(page.locator("#addStaffReasonError")).toHaveText("Choose a reason.");
  await expect(page.locator("#addStaffName")).toBeFocused();
});

test("someone who is not NaviG8r staff stays on the sign-in screen, is told so, and can use another number", async ({ page }) => {
  await signIn(page, phones.carrierOwner, "This page is for NaviG8r staff. Shippers and carriers use the NaviG8r app.");
  await expect(page.locator("#workspace")).toBeHidden();
  await expect(page.locator("#account")).toBeHidden();
  await page.getByRole("button", { name: "Use another number" }).click();
  await expect(page.locator("#signin").getByLabel("Phone")).toBeFocused();
  await expect(page.locator("#signin").getByLabel("Phone")).toHaveValue("");
});

// Not run when written: these need the e-way bill rows that scripts/rbac-manual.mjs seeds (at least one bill to check).
test("OPS: e-way bill cards copy the four details, link out safely, and record a check inside the row", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, phones.ops);
  const bills = page.locator("#ewayBills");
  await expect(bills.getByRole("heading", { name: "E-way bills to check" })).toBeVisible();
  await expect(page.locator("#ewayMissing").getByRole("heading", { name: "Missing" })).toBeVisible();
  await expect(page.locator("#ewayMissing").getByRole("heading", { name: "Shipper says no e-way bill is needed" })).toBeVisible();
  await expect(page.locator("#countEwayBills")).not.toHaveText("0");

  const row = bills.getByRole("article").first();
  await expect(row.getByRole("button", { name: /^Copy/ })).toHaveCount(4);
  const portal = row.getByRole("link", { name: "Open the government portal" });
  await expect(portal).toHaveAttribute("href", "https://ewaybillgst.gov.in");
  await expect(portal).toHaveAttribute("target", "_blank");
  await expect(portal).toHaveAttribute("rel", "noopener noreferrer");

  await row.getByRole("button", { name: "Copy E-way bill number" }).click();
  await expect(row.getByRole("status").filter({ hasText: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^[0-9]{12}$/);
  await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("blocked")) }, configurable: true }); });
  await row.getByRole("button", { name: "Copy Invoice number" }).click();
  await expect(row.getByText("Select it and copy it yourself.")).toBeVisible();

  await row.getByRole("button", { name: "Report a problem" }).click();
  const reason = row.getByLabel(/^Reason for the problem/);
  await expect(reason).toBeFocused();
  await expect(reason.locator("option")).toHaveText(["Choose a reason", "Not found on the portal", "Cancelled on the portal", "Details here do not match the portal", "Other"]);
  await row.getByRole("button", { name: "Confirm problem" }).click();
  await expect(row.getByRole("alert")).toHaveText("Not reported yet. Choose a reason from the list.");
  await row.getByRole("button", { name: "Cancel" }).click();
  await expect(row.getByRole("button", { name: "Report a problem" })).toBeFocused();

  const before = Number(await page.locator("#countEwayBills").textContent());
  await row.getByRole("button", { name: "Mark as found on the portal" }).click();
  await expect(row.getByRole("status").filter({ hasText: /Marked as found on the portal by you at \d\d:\d\d IST\./ })).toBeVisible();
  await expect(page.locator("#countEwayBills")).toHaveText(String(before - 1));
  for (const words of await page.locator(".tag").allTextContents()) expect(words).not.toContain("_");
});

test("FINANCE: neither e-way bill card is shown", async ({ page }) => {
  await signIn(page, phones.finance);
  await expect(page.locator("#ewayBills")).toBeHidden();
  await expect(page.locator("#ewayMissing")).toBeHidden();
  await expect(page.locator("#jumpEwayBills")).toBeHidden();
});
