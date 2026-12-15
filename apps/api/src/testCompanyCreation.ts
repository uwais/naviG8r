/**
 * Making test companies from /admin (owner, 14 Dec 2026): admins only, and only with a phone number that has no account
 * of any kind, so no real person is ever pulled into a test company. A shipper is made as shipper sign-up makes one, a
 * carrier as staff onboarding does, so a test carrier still waits for approval like a real one. What being a test
 * company changes everywhere else is in testCompanies.ts and its callers.
 */
import { randomUUID } from "node:crypto";
import type { Store } from "./store.ts";
import type { Organization } from "./types.ts";
import { isActiveEntity } from "./softDelete.ts";
import { AuthorizationError, recordAudit, requirePermission } from "./rbac.ts";
import { findUserByPhone, storedCountryCode } from "./phone.ts";
import { assertSignUpFieldLengths, registerCustomerOrgAdmin, registerCustomerUser } from "./services.ts";
import { createCarrierCompany, reason as requireReasonCode } from "./dashboard.ts";
import type { StaffReply, StaffWriteLimit } from "./platformStaff.ts";

export type TestCompanyRow = {
  organizationId: string; companyName: string; kind: "SHIPPER" | "CARRIER"; ownerName: string;
  ownerCountryCode: string; ownerPhoneLastFour: string;
  /** Carriers only: shippers need no approval. */
  approved?: boolean;
};

// The membership each creation path gives the owner: shipper sign-up's admin, staff onboarding's carrier owner.
const OWNER_ROLES = ["CUSTOMER_ADMIN", "OWNER"];

function ownerOf(store: Store, org: Organization) {
  const ownerMembership = [...store.memberships.values()].find((m) => m.orgId === org.id && OWNER_ROLES.includes(m.role));
  return ownerMembership ? store.users.get(ownerMembership.userId) : undefined;
}

function testCompanyRow(store: Store, org: Organization): TestCompanyRow {
  const owner = ownerOf(store, org);
  const carrier = org.kind !== "CUSTOMER";
  return {
    organizationId: org.id,
    companyName: org.displayName,
    kind: carrier ? "CARRIER" : "SHIPPER",
    ownerName: owner?.fullName ?? "",
    // Only the last four digits, as for staff: the list needs to tell owners apart, not to call them.
    ownerCountryCode: owner ? storedCountryCode(owner.countryCode) : "",
    ownerPhoneLastFour: owner?.phone.slice(-4) ?? "",
    ...(carrier ? { approved: org.kycStatus === "APPROVED" } : {}),
  };
}

function requireAdmin(store: Store): void {
  if (!requirePermission(store, "organization.test_create").internal) throw new AuthorizationError("forbidden");
}

/** Newest first, as the admin page shows a company it just made at the top. */
export function listTestCompanies(store: Store): TestCompanyRow[] {
  requireAdmin(store);
  return [...store.organizations.values()]
    .filter((org) => org.testCompany === true && isActiveEntity(org))
    .sort((a, b) => b.createdAtUtcMs - a.createdAtUtcMs || a.id.localeCompare(b.id))
    .map((org) => testCompanyRow(store, org));
}

/** Body { kind: "SHIPPER" | "CARRIER", companyName, ownerName, countryCode, phone }; the reason comes as x-reason-code. */
export function createTestCompany(store: Store, input: Record<string, unknown>, consumeStaffWrite: StaffWriteLimit): TestCompanyRow & { ownerPhone: string } {
  requireAdmin(store);
  // Every check comes before anything is made, so a refused request leaves nothing behind and uses no staff write.
  requireReasonCode();
  const kind = input.kind;
  if (kind !== "SHIPPER" && kind !== "CARRIER") throw new AuthorizationError("invalid_company_kind", 400);
  const companyName = String(input.companyName ?? "").trim(), ownerName = String(input.ownerName ?? "").trim(), phone = String(input.phone ?? "");
  if (!companyName) throw new AuthorizationError("invalid_orgDisplayName", 400);
  if (!ownerName) throw new AuthorizationError("invalid_fullName", 400);
  assertSignUpFieldLengths({ fullName: ownerName, phone, orgDisplayName: companyName });
  // The country is never assumed, as for staff, so a US number is never read as an Indian one.
  if (input.countryCode == null || input.countryCode === "") throw new AuthorizationError("invalid_country_code", 400);
  const countryCode = String(input.countryCode);
  if (findUserByPhone(store, phone, countryCode)) throw new AuthorizationError("test_company_phone_in_use", 409);
  consumeStaffWrite();
  const org = kind === "SHIPPER"
    ? registerCustomerOrgAdmin(store, { fullName: ownerName, phone, countryCode, orgDisplayName: companyName }).org
    : createCarrierCompany(store, `org_${randomUUID()}`, companyName, registerCustomerUser(store, { fullName: ownerName, phone, countryCode }).user.id);
  const created: Organization = { ...org, testCompany: true };
  store.organizations.set(created.id, created);
  recordAudit(store, "TEST_COMPANY_CREATED", "organization", created.id, "ABSENT", "TEST");
  // The full number goes back once, for the success line the admin reads out to whoever holds the phone.
  const owner = ownerOf(store, created);
  return { ...testCompanyRow(store, created), ownerPhone: owner ? `${storedCountryCode(owner.countryCode)} ${owner.phone}` : "" };
}

/** GET and POST /v1/ops/test-companies; answers undefined for any other route. */
export function testCompanyRoutes(consumeStaffWrite: StaffWriteLimit) {
  return async (store: Store, method: string, path: string, readBody: () => Promise<unknown>): Promise<StaffReply | undefined> => {
    if (path !== "/v1/ops/test-companies") return undefined;
    if (method === "GET") return { status: 200, body: { testCompanies: listTestCompanies(store) } };
    if (method !== "POST") return undefined;
    const body = ((await readBody()) ?? {}) as Record<string, unknown>;
    return { status: 201, body: { testCompany: createTestCompany(store, body, consumeStaffWrite) } };
  };
}
