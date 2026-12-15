/**
 * Test companies (owner, 14 Dec 2026): an admin creates a company as a test company and it stays one. Test and real
 * companies never see or reach each other, so each place where two companies meet asks whether both are on one side.
 */
import type { Store } from "./store.ts";

export function isTestCompany(store: Store, orgId?: string): boolean {
  return store.organizations.get(orgId ?? "")?.testCompany === true;
}

/** Both test companies, or both real. */
export function sameSide(store: Store, orgA: string, orgB: string): boolean {
  return isTestCompany(store, orgA) === isTestCompany(store, orgB);
}
