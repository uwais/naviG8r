import { randomUUID, createHash } from "node:crypto";
import { validatePayoutBankDetails } from "./bankAccountValidation.ts";
import { checkTransporterId } from "./transporterIdValidation.ts";
import { assertAdminRemains, authorizationContext, AuthorizationError, legacyRoles, principalFor, resolvePrincipal, requirePermission, requireAssistance, recordAudit, paymentReady, visible, type Principal } from "./rbac.ts";
import { computePayoutBatchAssignment } from "../../../packages/core/src/payoutSchedule.ts";
import {
  COMMISSION_BPS,
  FREIGHT_MODEL_VERSION,
  PAYOUT_BATCH_SCHEDULE,
  PRICE_PAISE_PER_KG,
  TRIP_TRACKING_STALE_MS,
  freightMinGrossPaise,
  freightPaisePerKmForClass,
} from "./config.ts";
import type {
  AnchorTrip,
  AnchorTripStatus,
  Carrier,
  DriverProfile,
  GeoPoint,
  KycStatus,
  LedgerLine,
  Membership,
  MembershipRole,
  Organization,
  PayoutBatch,
  PayoutTransfer,
  Payment,
  Shipment,
  ShipmentStatus,
  TripLiveLocation,
  User,
  Vehicle,
  VehicleClass,
} from "./types.ts";
import type { Store } from "./store.ts";
import { normalizePhone, phoneKeyForUser } from "./phone.ts";
import {
  captureRazorpayPayment,
  createAuthorizeOnlyOrder,
  razorpayPaymentsEnabled,
  razorpayRefundPayment,
  verifyRazorpayCheckoutSignature,
} from "./razorpayPayments.ts";
import {
  createRazorpayBankFundAccount,
  createRazorpayPayout,
  payoutsMode,
  razorpayPayoutsEnabled,
  RazorpayxHttpError,
} from "./razorpayPayouts.ts";
import { emitIntegrationEvent } from "./integrationWebhooks.ts";
import { expireUnpaidBooking, HELD_PAYMENT_RETURN_DETAIL, keepPaymentAfterExpiry, UNPAID_BOOKING_EXPIRED_DETAIL } from "./unpaidBookingExpiry.ts";
import { isActiveEntity, markInactive } from "./softDelete.ts";
import { assignedDriverMaySee, assignedTruckNumber, soloOwnerOperatorAssignment, tripAssignmentDisplay, truckOnUnfinishedTrip } from "./tripAssignmentRules.ts";
import { shipmentsBlockingStart } from "./ewayBillStartGate.ts";
import { leaveWindowEnded } from "./tripLeaveWindow.ts";
import { requireLoweredCapacityStillCarriesTrips, requireTruckCarriesTrip, requireTruckForNewTrip } from "./tripFitsCompanyTrucks.ts";

function nowUtcMs(): number {
  return Date.now();
}

function assertGeoPoint(v: any, name: string): asserts v is GeoPoint {
  if (!v || typeof v !== "object") throw new Error(`invalid_${name}`);
  const lat = (v as any).lat;
  const lng = (v as any).lng;
  if (typeof lat !== "number" || Number.isNaN(lat) || lat < -90 || lat > 90) throw new Error(`invalid_${name}`);
  if (typeof lng !== "number" || Number.isNaN(lng) || lng < -180 || lng > 180) throw new Error(`invalid_${name}`);
}

/** Great-circle distance between two WGS84 points (km). */
export function distanceBetweenGeoPointsKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sa = Math.sin(dLat / 2);
  const sb = Math.sin(dLng / 2);
  const aa = sa * sa + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sb * sb;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(aa)));
}

function haversineKm(a: GeoPoint, b: GeoPoint): number {
  return distanceBetweenGeoPointsKm(a, b);
}

/** Structured API error (handlers map {@link ApiError.httpStatus}, default 400). */
export class ApiError extends Error {
  readonly extra: Record<string, unknown>;
  /** HTTP status for API handlers (default 400). */
  readonly httpStatus: number;

  constructor(message: string, extra: Record<string, unknown> = {}, httpStatus = 400) {
    super(message);
    this.name = "ApiError";
    this.extra = extra;
    this.httpStatus = httpStatus;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/** Upper bound for any load weight or truck and trip capacity; far above what one truck carries. */
export const MAX_WEIGHT_KG = 100_000;

/** A load weight or capacity: a finite number above zero, at most MAX_WEIGHT_KG. NaN and text fail here. */
function weightKgInRange(kg: unknown): boolean {
  return typeof kg === "number" && Number.isFinite(kg) && kg > 0 && kg <= MAX_WEIGHT_KG;
}

/** Max distance from trip origin / destination for Phase A booking (km). Env overrides for ops. */
function phaseAEndpointRadiiKm(): { maxPickupKm: number; maxDropKm: number } {
  const p = Number(process.env.PHASE_A_MAX_PICKUP_KM ?? "15");
  const d = Number(process.env.PHASE_A_MAX_DROP_KM ?? "15");
  return {
    maxPickupKm: Number.isFinite(p) && p > 0 ? p : 15,
    maxDropKm: Number.isFinite(d) && d > 0 ? d : 15,
  };
}

/** When [trip] has `origin` + `destination`, booking must supply pickup/drop geo within Phase A radii. Legacy trips without geo skip this. */
export function assertPhaseABookingEligible(params: {
  trip: AnchorTrip;
  pickup?: GeoPoint;
  drop?: GeoPoint;
  maxPickupKm?: number;
  maxDropKm?: number;
}): void {
  const { trip } = params;
  if (!trip.origin || !trip.destination) return;

  const radii = phaseAEndpointRadiiKm();
  const maxP = params.maxPickupKm ?? radii.maxPickupKm;
  const maxD = params.maxDropKm ?? radii.maxDropKm;

  if (!params.pickup || !params.drop) {
    throw new ApiError("phase_a_pickup_drop_required", {
      detail: "Anchor trip has map endpoints; include pickup and drop coordinates to book.",
    });
  }
  assertGeoPoint(params.pickup, "pickup");
  assertGeoPoint(params.drop, "drop");

  const pickupDistanceKm = haversineKm(params.pickup, trip.origin);
  const dropDistanceKm = haversineKm(params.drop, trip.destination);
  if (pickupDistanceKm > maxP || dropDistanceKm > maxD) {
    throw new ApiError("phase_a_not_eligible", {
      reason: "too_far_from_endpoints",
      pickupDistanceKm: Math.round(pickupDistanceKm * 10) / 10,
      dropDistanceKm: Math.round(dropDistanceKm * 10) / 10,
      maxPickupKm: maxP,
      maxDropKm: maxD,
    });
  }
}

function id(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2)}_${Date.now().toString(16)}`;
}

function moneySplit(grossPaise: number): { commissionPaise: number; netToCarrierPaise: number } {
  const commissionPaise = Math.floor((grossPaise * COMMISSION_BPS) / 10_000);
  return { commissionPaise, netToCarrierPaise: grossPaise - commissionPaise };
}

function membershipKey(userId: string, orgId: string): string {
  return `${userId}:${orgId}`;
}

function normalizeInPhone(phone: string, countryCode?: string): string {
  return normalizePhone(phone, countryCode).phone;
}

function assertVehicleClass(v: any): asserts v is VehicleClass {
  if (v !== "SMALL" && v !== "MEDIUM" && v !== "LARGE") throw new Error("invalid_vehicleClass");
}

/** Length after trimming only: existing trucks and test data use forms like TEST-A, so no letters-and-digits rule here. */
function assertTruckNumberLength(registrationNumber: string): void {
  if (registrationNumber.trim().length > 20) {
    throw new ApiError("invalid_vehicleRegistrationNumber", { detail: "A truck number can have at most 20 characters.", field: "vehicleRegistrationNumber" });
  }
}

/** Sign-up needs no account, so each text field it takes has a length cap. */
function assertSignUpFieldLengths(params: { fullName: string; phone: string; orgDisplayName?: string }): void {
  const caps = [["fullName", 100, "A name"], ["orgDisplayName", 100, "A company name"], ["phone", 20, "A phone number"]] as const;
  for (const [field, maxCharacters, label] of caps) {
    if (String(params[field] ?? "").trim().length > maxCharacters) {
      throw new ApiError(`invalid_${field}`, { detail: `${label} can have at most ${maxCharacters} characters.`, field });
    }
  }
}

function getOrgOrThrow(store: Store, orgId: string): Organization {
  const org = store.organizations.get(orgId);
  if (!org) throw new Error("org_not_found");
  return org;
}

function assertPilotDriverCanManageOrg(store: Store, userId: string, orgId: string): void {
  const p = requirePermission(store, "organization.profile.read", { orgId, carrierId: orgId }, userId);
  if (!p.roles.includes("CARRIER")) throw new AuthorizationError("forbidden");
}

function assertCarrierCanInviteStaff(store: Store, userId: string, orgId: string): void {
  requirePermission(store, "organization.member.invite", { orgId, carrierId: orgId }, userId);
}

/** First vehicle provisioned for a carrier org (owner's solo register vehicle). */
function primaryOrgVehicle(store: Store, orgId: string): Vehicle | null {
  const vehicles = [...store.vehicles.values()].filter((v) => v.orgId === orgId);
  vehicles.sort((a, b) => a.createdAtUtcMs - b.createdAtUtcMs);
  return vehicles[0] ?? null;
}

export function carrierDisplayName(store: Store, carrierId: string): string {
  return store.organizations.get(carrierId)?.displayName ?? carrierId;
}

export function tripWithCarrierDisplay(store: Store, trip: AnchorTrip): AnchorTrip & { carrierDisplayName: string; leaveWindowEnded: boolean } & ReturnType<typeof tripAssignmentDisplay> {
  return { ...trip, carrierDisplayName: carrierDisplayName(store, trip.carrierId), leaveWindowEnded: leaveWindowEnded(trip, nowUtcMs()), ...tripAssignmentDisplay(store, trip) };
}

/**
 * Marketplace and browse responses must not expose live driver GPS. `lastLiveLocation` is
 * written by the driver app every 30 seconds while a trip runs and is intended for the
 * authenticated tracking view only, where the caller is scoped to their own shipment.
 *
 * Taken from PR #81, which fixes this alongside an unrelated ERP payment bug.
 */
export function tripForPublicListing(
  store: Store,
  trip: AnchorTrip,
): Omit<AnchorTrip, "lastLiveLocation" | "startedByUserId" | "completedByUserId" | "assignedVehicleId" | "assignedDriverUserId"> & { carrierDisplayName: string; leaveWindowEnded: boolean } {
  // None of these reach an unauthenticated caller. lastLiveLocation is where the
  // driver is right now; the user ids are stable per driver, so collecting them
  // across trips maps which driver runs which lanes without ever needing a token.
  // The assigned truck and driver name the same driver.
  const {
    lastLiveLocation: _location,
    startedByUserId: _startedBy,
    completedByUserId: _completedBy,
    assignedVehicleId: _vehicle,
    assignedDriverUserId: _driver,
    assignedTruckNumber: _truckNumber,
    assignedDriverName: _driverName,
    ...rest
  } = tripWithCarrierDisplay(store, trip);
  return rest;
}

/**
 * The trips Book a trip lists. A trip whose leave window has ended stays only while a shipment is on it, because
 * the shipper's shipment lists name each shipment from this list by its trip's route and date.
 */
export function tripsForBookATrip(store: Store): ReturnType<typeof tripForPublicListing>[] {
  const now = nowUtcMs();
  const tripIdsWithShipments = new Set([...store.shipments.values()].map((s) => s.anchorTripId));
  // A trip its carrier cancelled, or asked NaviG8r to cancel, is no longer on offer.
  return [...store.anchorTrips.values()]
    .filter((t) => t.inactiveAtUtcMs == null && t.status !== "CANCELLED" && t.status !== "CANCEL_REQUESTED")
    .filter((t) => !leaveWindowEnded(t, now) || tripIdsWithShipments.has(t.id))
    .map((t) => tripForPublicListing(store, t));
}

/**
 * The serializer passes the carrier's transporter ID to shippers only, and ERP responses strip it. It is added only
 * while BOOKED, acceptance to delivery: the owner approved it from acceptance, for the e-way bill (16 Oct 2026).
 */
export function shipmentWithCarrierDisplay(
  store: Store,
  shipment: Shipment,
): Shipment & { carrierDisplayName: string; assignedTruckNumber?: string; carrierTransporterId?: string } {
  // A shipment the carrier turned down is no longer on that truck, so it stops naming it.
  const truckNumber = shipment.status === "FAILED_CARRIER_REFUNDED" ? undefined : assignedTruckNumber(store, store.anchorTrips.get(shipment.anchorTripId));
  const transporterId = shipment.status === "BOOKED" ? store.organizations.get(shipment.carrierId)?.transporterId : undefined;
  return {
    ...shipment,
    carrierDisplayName: carrierDisplayName(store, shipment.carrierId),
    ...(truckNumber ? { assignedTruckNumber: truckNumber } : {}),
    ...(transporterId ? { carrierTransporterId: transporterId } : {}),
  };
}

export function createCarrier(store: Store, name: string): Carrier {
  const c: Carrier = { id: id("car"), name, createdAtUtcMs: nowUtcMs() };
  store.carriers.set(c.id, c);
  // Keep org model in sync for older demo flows.
  store.organizations.set(c.id, {
    id: c.id,
    kind: "CARRIER_LEGACY",
    displayName: c.name,
    kycStatus: "NOT_STARTED",
    createdAtUtcMs: c.createdAtUtcMs,
  });
  return c;
}

/**
 * Pilot onboarding for solo owner-operators represented as a carrier org-of-one.
 * Intended to be called from the Driver app.
 */
export function registerSoloOwnerOperatorDriver(store: Store, params: {
  fullName: string;
  phone: string;
  countryCode?: string;
  orgDisplayName: string;
  vehicleRegistrationNumber: string;
  vehicleClass: VehicleClass;
  vehicleCapacityKg: number;
  /** Optional at sign-up; checked before anything is written. */
  transporterId?: unknown;
}): { user: User; org: Organization; membership: Membership; vehicle: Vehicle; driverProfile: DriverProfile } {
  if (!String(params.fullName ?? "").trim()) throw new Error("invalid_fullName");
  if (!String(params.orgDisplayName ?? "").trim()) throw new Error("invalid_orgDisplayName");
  if (!String(params.vehicleRegistrationNumber ?? "").trim()) throw new Error("invalid_vehicleRegistrationNumber");
  assertSignUpFieldLengths(params);
  assertTruckNumberLength(String(params.vehicleRegistrationNumber));
  assertVehicleClass(params.vehicleClass);
  if (!weightKgInRange(params.vehicleCapacityKg)) throw new Error("invalid_vehicleCapacityKg");
  const transporterIdCheck = checkTransporterId(params.transporterId ?? null);
  if (!transporterIdCheck.ok) throw new ApiError("invalid_transporter_id", { detail: transporterIdCheck.detail, field: transporterIdCheck.field });

  const identity = normalizePhone(params.phone, params.countryCode);
  const dup = [...store.users.values()].find((u) => phoneKeyForUser(u) === identity.key);
  if (dup) throw new Error("phone_already_registered");

  const now = nowUtcMs();
  const user: User = { id: id("usr"), phone: identity.phone, countryCode: identity.countryCode, fullName: String(params.fullName).trim(), createdAtUtcMs: now };
  const org: Organization = {
    id: id("org"),
    kind: "CARRIER_SOLO",
    displayName: String(params.orgDisplayName).trim(),
    kycStatus: "NOT_STARTED",
    createdAtUtcMs: now,
    ...(transporterIdCheck.value ? { transporterId: transporterIdCheck.value } : {}),
  };
  const membership: Membership = {
    userId: user.id,
    orgId: org.id,
    role: "OWNER_DRIVER",
    createdAtUtcMs: now,
  };
  const vehicle: Vehicle = {
    id: id("veh"),
    orgId: org.id,
    registrationNumber: String(params.vehicleRegistrationNumber).trim(),
    vehicleClass: params.vehicleClass,
    capacityKg: params.vehicleCapacityKg,
    createdAtUtcMs: now,
  };
  const driverProfile: DriverProfile = {
    userId: user.id,
    orgId: org.id,
    primaryVehicleId: vehicle.id,
    createdAtUtcMs: now,
  };

  store.users.set(user.id, user);
  store.organizations.set(org.id, org);
  store.memberships.set(membershipKey(user.id, org.id), membership);
  store.vehicles.set(vehicle.id, vehicle);
  store.driverProfiles.set(user.id, driverProfile);

  return { user, org, membership, vehicle, driverProfile };
}

/**
 * Minimal customer org bootstrap for pilot bookings (Factories/SMBs).
 * Not used by the Driver app, but defines the API resource shape early.
 */
/** All CUSTOMER orgs for this user (stable order). */
export function customerOrgsForUser(store: Store, userId: string): Organization[] {
  try { const p = principalFor(store, userId); return p.roles.includes("SHIPPER") ? [store.organizations.get(p.organizationId)!] : []; } catch { return []; }
}

/** First CUSTOMER org for this user (stable order if several). Used when booking tags a single org. */
export function customerPrimaryOrgForUser(store: Store, userId: string): Organization | null {
  const orgs = customerOrgsForUser(store, userId);
  return orgs[0] ?? null;
}

function assertCustomerCanInviteMember(store: Store, userId: string, orgId: string): void {
  const p = requirePermission(store, "organization.member.invite", { orgId }, userId);
  if (!p.roles.includes("SHIPPER")) throw new AuthorizationError("forbidden");
}

export function shipmentBelongsToCustomerOrg(shipment: Shipment, org: Organization): boolean {
  return isActiveEntity(shipment) && isActiveEntity(org) && shipment.customerOrgId === org.id;
}

const PLATFORM_OPS_ORG_ID = "org_platform_ops";

/** Returns the singleton naviG8r Platform Ops org, creating it on first use. */
export function getOrCreatePlatformOpsOrg(store: Store): Organization {
  const existing = store.organizations.get(PLATFORM_OPS_ORG_ID);
  if (existing) return existing;
  const org: Organization = {
    id: PLATFORM_OPS_ORG_ID,
    kind: "PLATFORM",
    displayName: "naviG8r Platform Ops",
    kycStatus: "APPROVED",
    createdAtUtcMs: nowUtcMs(),
  };
  store.organizations.set(org.id, org);
  return org;
}

/**
 * Phone keys listed in OPS_ADMIN_PHONES. Each entry must carry its country code (a leading +, or 91 then
 * 10 digits): a bare 10-digit number could belong to a different person in another country, so it is skipped.
 */
export function opsAdminPhoneKeysFromEnv(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const keys = new Set<string>();
  String(env.OPS_ADMIN_PHONES ?? "").split(",").forEach((rawEntry, index) => {
    const entry = rawEntry.trim();
    if (!entry) return;
    const digits = entry.replace(/[^\d]/g, "");
    const hasCountryCode = entry.startsWith("+") || (digits.length === 12 && digits.startsWith("91"));
    // The position only: logs must not carry the number.
    if (!hasCountryCode) {
      console.warn(`OPS_ADMIN_PHONES entry ${index + 1} ignored: write it with its country code, such as +91 or +1 then 10 digits.`);
      return;
    }
    try {
      keys.add(normalizePhone(entry).key);
    } catch {
      console.warn(`OPS_ADMIN_PHONES entry ${index + 1} ignored: its country code or length is not supported (+91 or +1 then 10 digits).`);
    }
  });
  return keys;
}

/**
 * Makes a listed phone's user a platform admin at sign-in, once, while no admin exists. Any platform row or role history the user
 * already has is left as it is, so an admin revoked on the admin page stays revoked while still listed.
 */
export function grantOpsAdminFromList(store: Store, userId: string, listedPhoneKeys: ReadonlySet<string>): boolean {
  const user = store.users.get(userId);
  if (!user || !listedPhoneKeys.has(phoneKeyForUser(user))) return false;
  const org = getOrCreatePlatformOpsOrg(store);
  // The list only bootstraps: once any admin exists, more admins are added on the admin page by that admin.
  const anAdminExists = [...store.memberships.values()].some((m) =>
    m.orgId === org.id && isActiveEntity(m) && isActiveEntity(store.users.get(m.userId)) &&
    (store.membershipRoles.get(membershipKey(m.userId, m.orgId)) ?? legacyRoles(m, org)).includes("ADMIN"));
  if (anAdminExists) return false;
  const key = membershipKey(user.id, org.id);
  // revokeOpsAdmin deletes the row, so its audit entry is the only trace that this user was an admin before.
  // Trimming or archiving audit events would make a revoked, still-listed admin an admin again.
  const hadPlatformRow = store.memberships.has(key) ||
    [...store.auditEvents.values()].some((e) => e.resourceType === "membership" && e.resourceId === key);
  if (hadPlatformRow) return false;
  store.memberships.set(key, { userId: user.id, orgId: org.id, role: "OPS_ADMIN", createdAtUtcMs: nowUtcMs() });
  store.membershipRoles.set(key, ["ADMIN", "OPS"]);
  const requestId = authorizationContext.getStore()?.requestId ?? randomUUID();
  authorizationContext.run({ requestId, system: true, systemActor: "system:ops-admin-phones" }, () =>
    recordAudit(store, "ROLE_ASSIGNED", "membership", key, "ABSENT", "ADMIN,OPS", "OPS_ADMIN_PHONES"));
  return true;
}

/**
 * True if this user is a naviG8r operations admin: an active platform-ops membership whose roles include ADMIN.
 * False for someone who also belongs to a company, since no company is chosen here.
 */
export function isOpsAdmin(store: Store, userId: string): boolean {
  try { const p = principalFor(store, userId); return p.internal && p.roles.includes("ADMIN"); } catch { return false; }
}

/** Ops/support agent: platform OPS_AGENT or OPS_ADMIN membership. */
export function isOpsAgent(store: Store, userId: string): boolean {
  try { const p = principalFor(store, userId); return p.internal && p.roles.includes("OPS"); } catch { return false; }
}

export function assertOpsAgent(store: Store, userId: string): void {
  if (!isOpsAgent(store, userId)) throw new Error("forbidden");
}

export type OpsAdminEntry = {
  userId: string;
  phone: string;
  fullName: string;
  source: "DB" | "ENV";
  createdAtUtcMs: number | null;
};

export function listOpsAdmins(store: Store): OpsAdminEntry[] {
  const out: OpsAdminEntry[] = [];
  const seen = new Set<string>();
  for (const m of store.memberships.values()) {
    if (m.role !== "OPS_ADMIN" && m.role !== "OPS_AGENT") continue;
    if (!isActiveEntity(m)) continue;
    const user = store.users.get(m.userId);
    if (!user || !isActiveEntity(user)) continue;
    seen.add(user.id);
    out.push({
      userId: user.id,
      phone: user.phone,
      fullName: user.fullName,
      source: "DB",
      createdAtUtcMs: m.createdAtUtcMs,
    });
  }
  return out.sort((a, b) => a.phone.localeCompare(b.phone));
}

function normalizeOpsPhone(raw: string, countryCode?: string): ReturnType<typeof normalizePhone> {
  try {
    return normalizePhone(raw, countryCode);
  } catch {
    throw new ApiError("invalid_phone", { detail: "Phone must be a supported 10-digit number." });
  }
}

/** True when the user belongs to an active shipper or carrier organisation. Such a number is never made staff. */
export function hasCustomerMembership(store: Store, userId: string): boolean {
  return [...store.memberships.values()].some((m) => {
    const org = store.organizations.get(m.orgId);
    return m.userId === userId && isActiveEntity(m) && isActiveEntity(org) && org!.kind !== "PLATFORM";
  });
}

/**
 * Grants OPS_ADMIN to the user with the given phone. The user must already have an account, and no shipper or
 * carrier membership: a second organisation would change what that person's app does. Creates the platform-ops org if needed.
 */
export function grantOpsAdmin(store: Store, params: { phone: string; countryCode?: string }, consumeStaffWrite: () => void): OpsAdminEntry {
  requirePermission(store, "user.role_manage");
  const identity = normalizeOpsPhone(params.phone, params.countryCode);
  const user = [...store.users.values()].find((u) => phoneKeyForUser(u) === identity.key);
  if (!user) {
    throw new ApiError("user_not_found", {
      detail: "Register this phone before granting ops-admin.",
    });
  }
  if (hasCustomerMembership(store, user.id)) throw new AuthorizationError("staff_number_has_customer_account", 409);
  // Counted only once every check has passed, so a refused add uses up none of the shared staff writes.
  consumeStaffWrite();
  const org = getOrCreatePlatformOpsOrg(store);
  const key = membershipKey(user.id, org.id);
  const existing = store.memberships.get(key);
  if (existing && (existing.role === "OPS_ADMIN" || existing.role === "OPS_AGENT")) {
    return {
      userId: user.id,
      phone: user.phone,
      fullName: user.fullName,
      source: "DB",
      createdAtUtcMs: existing.createdAtUtcMs,
    };
  }
  const m: Membership = {
    userId: user.id,
    orgId: org.id,
    role: "OPS_AGENT",
    createdAtUtcMs: nowUtcMs(),
  };
  store.memberships.set(key, m);
  store.membershipRoles.set(key, ["OPS"]);
  recordAudit(store, "ROLE_ASSIGNED", "membership", key, "ABSENT", "OPS");
  return {
    userId: user.id,
    phone: user.phone,
    fullName: user.fullName,
    source: "DB",
    createdAtUtcMs: m.createdAtUtcMs,
  };
}

/**
 * Revokes OPS_ADMIN from the user with the given phone. Guards:
 *   - At least one ops admin must remain.
 *   - Cannot revoke yourself if you are the last DB ops admin.
 */
export function revokeOpsAdmin(
  store: Store,
  params: { phone: string; countryCode?: string; actingUserId: string },
  consumeStaffWrite: () => void,
): { revoked: boolean } {
  requirePermission(store, "user.role_manage", undefined, params.actingUserId);
  const identity = normalizeOpsPhone(params.phone, params.countryCode);
  const user = [...store.users.values()].find((u) => phoneKeyForUser(u) === identity.key);
  if (!user) throw new ApiError("user_not_found", {});
  const org = store.organizations.get(PLATFORM_OPS_ORG_ID);
  if (!org) throw new ApiError("ops_admin_not_found", { detail: "No platform-ops org exists." });
  const key = membershipKey(user.id, org.id);
  const m = store.memberships.get(key);
  if (!m || (m.role !== "OPS_ADMIN" && m.role !== "OPS_AGENT")) {
    throw new ApiError("ops_admin_not_found", { detail: "This phone has no DB ops-admin grant." });
  }
  const remainingDb = [...store.memberships.values()].filter(
    (x) => (x.role === "OPS_ADMIN" || x.role === "OPS_AGENT") && x.userId !== user.id,
  ).length;
  if (remainingDb === 0) {
    throw new ApiError("cannot_revoke_last_ops_admin", {
      detail: "At least one ops admin must remain.",
    });
  }
  assertAdminRemains(store, user.id, org.id, []);
  // Counted only once every check has passed, so a refused removal uses up none of the shared staff writes.
  consumeStaffWrite();
  store.membershipRoles.set(key, []);
  store.memberships.delete(key);
  recordAudit(store, "ROLE_REMOVED", "membership", key, "OPS", "REMOVED");
  return { revoked: true };
}

const ACTIVE_SHIPMENT_STATUSES: ReadonlySet<ShipmentStatus> = new Set([
  "PENDING_CARRIER_ACCEPT",
  "BOOKED",
  "PENDING_RELEASE",
]);

const OWNER_ROLES: ReadonlySet<MembershipRole> = new Set([
  "OWNER_DRIVER",
  "OWNER",
  "CUSTOMER_ADMIN",
]);

export type OpsDeleteUserResult = {
  deactivatedUserId: string;
  deactivatedPhone: string;
  /** @deprecated alias of deactivatedUserId */
  deletedUserId: string;
  /** @deprecated alias of deactivatedPhone */
  deletedPhone: string;
  deactivatedMembershipOrgIds: string[];
  cascadedOrgIds: string[];
  deactivatedShipmentIds: string[];
  deactivatedTripIds: string[];
  deactivatedVehicleIds: string[];
  force: boolean;
};

const OPS_DEACTIVATE_REASON = "ops_user_deactivate";

function cascadeDeactivateOrganization(
  store: Store,
  orgId: string,
  at: number,
  reason: string,
): {
  shipmentIds: string[];
  tripIds: string[];
  vehicleIds: string[];
} {
  if (orgId === PLATFORM_OPS_ORG_ID) {
    throw new ApiError("cannot_delete_platform_org", {}, 403);
  }

  const org = store.organizations.get(orgId);
  if (org) store.organizations.set(orgId, markInactive(org, at, reason));

  const legacy = store.carriers.get(orgId);
  if (legacy) store.carriers.set(orgId, markInactive(legacy, at, reason));

  const shipmentIds: string[] = [];
  for (const s of store.shipments.values()) {
    if (s.carrierId === orgId || s.customerOrgId === orgId) {
      shipmentIds.push(s.id);
      store.shipments.set(s.id, markInactive(s, at, reason));
    }
  }
  const shipmentIdSet = new Set(shipmentIds);
  for (const p of store.payments.values()) {
    if (shipmentIdSet.has(p.shipmentId)) {
      store.payments.set(p.id, markInactive(p, at, reason));
    }
  }

  const tripIds: string[] = [];
  for (const t of store.anchorTrips.values()) {
    if (t.carrierId === orgId) {
      tripIds.push(t.id);
      store.anchorTrips.set(t.id, markInactive(t, at, reason));
    }
  }

  for (const l of store.ledgerLines.values()) {
    if (l.carrierId === orgId) {
      store.ledgerLines.set(l.id, markInactive(l, at, reason));
    }
  }

  const vehicleIds: string[] = [];
  for (const v of store.vehicles.values()) {
    if (v.orgId === orgId) {
      vehicleIds.push(v.id);
      store.vehicles.set(v.id, markInactive(v, at, reason));
    }
  }

  for (const d of store.driverProfiles.values()) {
    if (d.orgId === orgId) {
      store.driverProfiles.set(d.userId, markInactive(d, at, reason));
    }
  }

  for (const m of store.memberships.values()) {
    if (m.orgId === orgId) {
      store.memberships.set(membershipKey(m.userId, m.orgId), markInactive(m, at, reason));
    }
  }

  for (const c of store.integrationConnections.values()) {
    if (c.orgId === orgId) {
      store.integrationConnections.set(
        c.id,
        markInactive({ ...c, status: "REVOKED", updatedAtUtcMs: at }, at, reason),
      );
    }
  }
  for (const k of store.integrationApiKeys.values()) {
    if (k.orgId === orgId && k.status === "ACTIVE") {
      store.integrationApiKeys.set(k.id, { ...k, status: "REVOKED" });
    }
  }

  return { shipmentIds, tripIds, vehicleIds };
}

/**
 * Ops-only soft-delete (tombstone) of a user with cascade rules.
 * Rows are marked INACTIVE (`inactiveAtUtcMs`) and retained for audit — never hard-deleted.
 *
 * - Always: revoke auth sessions; expire OTPs; deactivate user + driver profile + memberships.
 * - Orgs where this user is the **last active member** (non-PLATFORM): deactivate org and
 *   related vehicles, trips, shipments, payments, ledger lines, integrations.
 * - Shared orgs: deactivate this user's membership only; sole-owner of a shared org blocked unless `force`.
 * - Active shipments/trips on cascaded orgs blocked unless `force`.
 * - Cannot deactivate yourself or the last ops admin.
 */
export function opsDeleteUser(
  store: Store,
  params: { actingUserId: string; userId: string; force?: boolean },
): OpsDeleteUserResult {
  requirePermission(store, "user.role_manage", undefined, params.actingUserId);

  const force = params.force === true;
  const userId = String(params.userId ?? "").trim();
  if (!userId) throw new ApiError("invalid_userId", {}, 400);

  if (userId === params.actingUserId) {
    throw new ApiError("cannot_delete_self", { detail: "Ask another ops admin to deactivate your account." }, 403);
  }

  const user = store.users.get(userId);
  if (!user) throw new ApiError("user_not_found", {}, 404);
  if (!isActiveEntity(user)) {
    throw new ApiError("user_already_inactive", { detail: "User is already deactivated." }, 409);
  }

  if (isOpsAdmin(store, userId)) {
    const remaining = listOpsAdmins(store).filter((a) => a.userId !== userId && isActiveEntity(store.users.get(a.userId)));
    if (remaining.length === 0) {
      throw new ApiError("cannot_delete_last_ops_admin", {
        detail: "At least one active ops admin must remain.",
      }, 403);
    }
  }

  for (const membership of store.memberships.values()) if (membership.userId === userId) assertAdminRemains(store, userId, membership.orgId, []);
  const at = nowUtcMs();
  const reason = OPS_DEACTIVATE_REASON;

  const memberships = [...store.memberships.values()].filter(
    (m) => m.userId === userId && isActiveEntity(m),
  );
  const cascadeOrgIds: string[] = [];
  const keepOrgIds: string[] = [];

  for (const m of memberships) {
    if (m.orgId === PLATFORM_OPS_ORG_ID) {
      keepOrgIds.push(m.orgId);
      continue;
    }
    const others = [...store.memberships.values()].filter(
      (x) => x.orgId === m.orgId && x.userId !== userId && isActiveEntity(x),
    );
    if (others.length === 0) {
      cascadeOrgIds.push(m.orgId);
    } else {
      const otherOwners = others.filter((x) => OWNER_ROLES.has(x.role));
      if (OWNER_ROLES.has(m.role) && otherOwners.length === 0 && !force) {
        throw new ApiError(
          "sole_owner_of_shared_org",
          {
            detail:
              "User is the sole owner/admin of an org that still has other members. Transfer ownership or pass force=1.",
            orgId: m.orgId,
            remainingMemberCount: others.length,
          },
          409,
        );
      }
      keepOrgIds.push(m.orgId);
    }
  }

  const cascadeSet = new Set(cascadeOrgIds);
  const activeShipments = [...store.shipments.values()].filter((s) => {
    if (!isActiveEntity(s)) return false;
    if (!ACTIVE_SHIPMENT_STATUSES.has(s.status)) return false;
    if (cascadeSet.has(s.carrierId)) return true;
    if (s.customerOrgId && cascadeSet.has(s.customerOrgId)) return true;
    if (s.bookedByUserId === userId) return true;
    if (s.bookedByPhone && user.countryCode === "+91" && s.bookedByPhone === user.phone) return true;
    return false;
  });
  const activeTrips = [...store.anchorTrips.values()].filter(
    (t) => isActiveEntity(t) && cascadeSet.has(t.carrierId) && t.status === "IN_PROGRESS",
  );

  if (!force && (activeShipments.length > 0 || activeTrips.length > 0)) {
    throw new ApiError(
      "active_work_exists",
      {
        detail: "User or their sole-owned orgs have in-flight shipments/trips. Pass force=1 to deactivate anyway.",
        activeShipmentIds: activeShipments.map((s) => s.id),
        activeTripIds: activeTrips.map((t) => t.id),
        cascadeOrgIds,
      },
      409,
    );
  }

  // Revoke sessions (cannot sign in); expire pending OTPs
  for (const s of store.authSessions.values()) {
    if (s.userId === userId && s.revokedAtUtcMs == null) {
      store.authSessions.set(s.id, { ...s, revokedAtUtcMs: at });
    }
  }
  for (const o of store.otpChallenges.values()) {
    if (o.status === "PENDING" && normalizePhone(o.phone, o.countryCode).key === phoneKeyForUser(user)) {
      store.otpChallenges.set(o.id, { ...o, status: "EXPIRED" });
    }
  }

  const profile = store.driverProfiles.get(userId);
  if (profile) store.driverProfiles.set(userId, markInactive(profile, at, reason));

  for (const m of memberships) {
    store.memberships.set(membershipKey(userId, m.orgId), markInactive(m, at, reason));
  }

  const deactivatedVehicleIds: string[] = [];
  for (const orgId of keepOrgIds) {
    if (orgId === PLATFORM_OPS_ORG_ID) continue;
    for (const v of store.vehicles.values()) {
      if (v.orgId !== orgId || !isActiveEntity(v)) continue;
      const stillUsed = [...store.driverProfiles.values()].some(
        (d) => isActiveEntity(d) && d.primaryVehicleId === v.id,
      );
      if (!stillUsed) {
        deactivatedVehicleIds.push(v.id);
        store.vehicles.set(v.id, markInactive(v, at, reason));
      }
    }
  }

  const deactivatedShipmentIds: string[] = [];
  const deactivatedTripIds: string[] = [];
  for (const orgId of cascadeOrgIds) {
    const out = cascadeDeactivateOrganization(store, orgId, at, reason);
    deactivatedShipmentIds.push(...out.shipmentIds);
    deactivatedTripIds.push(...out.tripIds);
    deactivatedVehicleIds.push(...out.vehicleIds);
  }

  store.users.set(userId, markInactive(user, at, reason));
  auditAsUser(store, params.actingUserId, "USER_DEACTIVATED", "user", userId, "ACTIVE", "INACTIVE");

  return {
    deactivatedUserId: userId,
    deactivatedPhone: user.phone,
    deletedUserId: userId,
    deletedPhone: user.phone,
    deactivatedMembershipOrgIds: [...new Set([...keepOrgIds, ...cascadeOrgIds])],
    cascadedOrgIds: cascadeOrgIds,
    deactivatedShipmentIds,
    deactivatedTripIds,
    deactivatedVehicleIds: [...new Set(deactivatedVehicleIds)],
    force,
  };
}

/** List/detail/POD visibility: org-scoped booking, or anonymous booking tied to the same phone as the logged-in user. */
export function shipmentVisibleToCustomerUser(store: Store, shipment: Shipment, userId: string): boolean {
  try { const p = principalFor(store, userId); return p.roles.includes("SHIPPER") && visible(p, shipment); } catch { return false; }
}

export function registerCustomerOrgAdmin(store: Store, params: {
  fullName: string;
  phone: string;
  countryCode?: string;
  orgDisplayName: string;
}): { user: User; org: Organization; membership: Membership } {
  if (!String(params.fullName ?? "").trim()) throw new Error("invalid_fullName");
  if (!String(params.orgDisplayName ?? "").trim()) throw new Error("invalid_orgDisplayName");
  assertSignUpFieldLengths(params);

  const identity = normalizePhone(params.phone, params.countryCode);
  const dup = [...store.users.values()].find((u) => phoneKeyForUser(u) === identity.key);
  if (dup) throw new Error("phone_already_registered");

  const now = nowUtcMs();
  const user: User = { id: id("usr"), phone: identity.phone, countryCode: identity.countryCode, fullName: String(params.fullName).trim(), createdAtUtcMs: now };
  const org: Organization = {
    id: id("org"),
    kind: "CUSTOMER",
    displayName: String(params.orgDisplayName).trim(),
    kycStatus: "NOT_STARTED",
    createdAtUtcMs: now,
  };
  const membership: Membership = {
    userId: user.id,
    orgId: org.id,
    role: "CUSTOMER_ADMIN",
    createdAtUtcMs: now,
  };

  store.users.set(user.id, user);
  store.organizations.set(org.id, org);
  store.memberships.set(membershipKey(user.id, org.id), membership);

  return { user, org, membership };
}

/**
 * Team member bootstrap: user account only (no org). They sign in with OTP after an admin invites them.
 */
export function registerCustomerUser(store: Store, params: {
  fullName: string;
  phone: string;
  countryCode?: string;
}): { user: User } {
  if (!String(params.fullName ?? "").trim()) throw new Error("invalid_fullName");
  assertSignUpFieldLengths(params);

  const identity = normalizePhone(params.phone, params.countryCode);
  const dup = [...store.users.values()].find((u) => phoneKeyForUser(u) === identity.key);
  if (dup) throw new Error("phone_already_registered");

  const now = nowUtcMs();
  const user: User = { id: id("usr"), phone: identity.phone, countryCode: identity.countryCode, fullName: String(params.fullName).trim(), createdAtUtcMs: now };
  store.users.set(user.id, user);
  return { user };
}

/**
 * Customer org admin invites an existing user (by phone) to the org as CUSTOMER_MEMBER or CUSTOMER_ADMIN.
 * Invitee must register first via POST /v1/pilot/customer/users/register (or business register).
 */
export function inviteCustomerMember(
  store: Store,
  actingUserId: string,
  params: {
    orgId: string;
    phone: string;
    countryCode?: string;
    role?: "CUSTOMER_MEMBER" | "CUSTOMER_ADMIN";
  },
): { user: User; membership: Membership; org: Organization } {
  assertCustomerCanInviteMember(store, actingUserId, params.orgId);
  const org = getOrgOrThrow(store, params.orgId);
  if (org.kind !== "CUSTOMER") throw new Error("org_not_customer");

  const identity = normalizePhone(params.phone, params.countryCode);
  const user = [...store.users.values()].find((u) => phoneKeyForUser(u) === identity.key);
  if (!user) {
    throw new ApiError("user_not_found", {
      detail: "Teammate must register their phone first, then you can invite them to your org.",
    });
  }

  const existing = store.memberships.get(membershipKey(user.id, params.orgId));
  if (existing) {
    throw new ApiError("membership_already_exists", { role: existing.role });
  }

  const role = params.role ?? "CUSTOMER_MEMBER";
  if (role !== "CUSTOMER_MEMBER" && role !== "CUSTOMER_ADMIN") throw new Error("invalid_role");

  const now = nowUtcMs();
  const membership: Membership = {
    userId: user.id,
    orgId: params.orgId,
    role,
    createdAtUtcMs: now,
  };
  store.memberships.set(membershipKey(user.id, params.orgId), membership);
  return { user, membership, org };
}

export function listCustomerOrgMembers(
  store: Store,
  actingUserId: string,
  orgId: string,
): Array<{ user: User; membership: Membership }> {
  assertCustomerCanInviteMember(store, actingUserId, orgId);
  const rows: Array<{ user: User; membership: Membership }> = [];
  for (const m of store.memberships.values()) {
    if (m.orgId !== orgId) continue;
    const user = store.users.get(m.userId);
    if (user) rows.push({ user, membership: m });
  }
  rows.sort((a, b) => a.user.fullName.localeCompare(b.user.fullName));
  return rows;
}

export function pilotLoginDriverByPhone(store: Store, phone: string, countryCode?: string): { user: User; org: Organization; membership: Membership; vehicle: Vehicle; driverProfile: DriverProfile } {
  const identity = normalizePhone(phone, countryCode);
  const user = [...store.users.values()].find((u) => phoneKeyForUser(u) === identity.key);
  if (!user) throw new Error("user_not_found");

  const selected = authorizationContext.getStore()?.principal?.organizationId;
  const memberships = [...store.memberships.values()].filter((m) => m.userId === user.id && isActiveEntity(m) && isActiveEntity(store.organizations.get(m.orgId)) && (!selected || m.orgId === selected));
  if (memberships.length !== 1) throw new Error("ambiguous_membership");

  const membership = memberships[0]!;
  const org = getOrgOrThrow(store, membership.orgId);
  const driverProfile = store.driverProfiles.get(user.id);
  if (!driverProfile) throw new Error("driver_profile_missing");
  const vehicle = store.vehicles.get(driverProfile.primaryVehicleId);
  if (!vehicle) throw new Error("vehicle_missing");

  return { user, org, membership, vehicle, driverProfile };
}

export function pilotMe(store: Store, userId: string): {
  user: User;
  memberships: Membership[];
  organizations: Organization[];
  vehicles: Vehicle[];
  driverProfile: DriverProfile | null;
} {
  const user = store.users.get(userId);
  if (!user) throw new Error("user_not_found");
  const selected = authorizationContext.getStore()?.principal?.organizationId;
  const memberships = [...store.memberships.values()].filter((m) => m.userId === user.id && isActiveEntity(m) && isActiveEntity(store.organizations.get(m.orgId)) && (!selected || m.orgId === selected));
  const orgs = memberships.map((m) => getOrgOrThrow(store, m.orgId));
  const vehicles = [...store.vehicles.values()].filter((v) => orgs.some((o) => o.id === v.orgId));
  const driverProfile = store.driverProfiles.get(user.id) ?? null;
  return { user, memberships, organizations: orgs, vehicles, driverProfile };
}

/**
 * Update the signed-in driver's primary vehicle (registration / class / capacity).
 * Partial updates allowed — omit a field to leave it unchanged.
 */
export function updatePilotDriverVehicle(
  store: Store,
  userId: string,
  params: {
    vehicleRegistrationNumber?: string;
    vehicleClass?: VehicleClass;
    vehicleCapacityKg?: number;
  },
): { vehicle: Vehicle; driverProfile: DriverProfile } {
  const profile = store.driverProfiles.get(userId);
  if (!profile) throw new Error("driver_profile_missing");
  const caller = requirePermission(store, "load.status_update", { carrierId: profile.orgId }, userId);

  const vehicle = store.vehicles.get(profile.primaryVehicleId);
  if (!vehicle) throw new Error("vehicle_missing");
  if (caller.subrole === "DRIVER" && truckOnUnfinishedTrip(store, vehicle.id)) {
    throw new ApiError("truck_on_unfinished_trip", { detail: "This truck is on a trip that is not finished. Ask your carrier to change it." }, 409);
  }

  const hasReg = params.vehicleRegistrationNumber !== undefined;
  const hasClass = params.vehicleClass !== undefined;
  const hasCap = params.vehicleCapacityKg !== undefined;
  if (!hasReg && !hasClass && !hasCap) throw new Error("nothing_to_update");

  let registrationNumber = vehicle.registrationNumber;
  let vehicleClass = vehicle.vehicleClass;
  let capacityKg = vehicle.capacityKg;

  if (hasReg) {
    const reg = String(params.vehicleRegistrationNumber).trim();
    if (!reg) throw new Error("invalid_vehicleRegistrationNumber");
    assertTruckNumberLength(reg);
    registrationNumber = reg;
  }
  if (hasClass) {
    assertVehicleClass(params.vehicleClass);
    vehicleClass = params.vehicleClass as VehicleClass;
  }
  if (hasCap) {
    const cap = Number(params.vehicleCapacityKg);
    if (!weightKgInRange(cap)) throw new Error("invalid_vehicleCapacityKg");
    requireLoweredCapacityStillCarriesTrips(store, vehicle, cap);
    capacityKg = cap;
  }

  const updated: Vehicle = {
    ...vehicle,
    registrationNumber,
    vehicleClass,
    capacityKg,
  };
  store.vehicles.set(updated.id, updated);
  return { vehicle: updated, driverProfile: profile };
}

/**
 * Anchor trips published under any carrier org the user belongs to (pilot driver context).
 */
export function pilotListMyAnchorTrips(store: Store, userId: string): AnchorTrip[] {
  const p = principalFor(store, userId);
  return [...store.anchorTrips.values()].filter(t => visible(p, t) && assignedDriverMaySee(store, p, t)).sort((a,b) => b.createdAtUtcMs - a.createdAtUtcMs);
}

export function pilotCarrierOrgIds(store: Store, userId: string): string[] {
  try { const p = principalFor(store, userId); return p.roles.includes("CARRIER") ? [p.organizationId] : []; } catch { return []; }
}

/** Carrier staff can act on their organization's shipments; a DRIVER only on those of trips naming them. */
export function shipmentVisibleToCarrierPilot(store: Store, shipment: Shipment, userId: string): boolean {
  const ids = new Set(pilotCarrierOrgIds(store, userId));
  return isActiveEntity(shipment) && ids.has(shipment.carrierId) && assignedDriverMaySee(store, principalFor(store, userId), shipment);
}

export function pilotListCarrierShipments(
  store: Store,
  userId: string,
  params?: { anchorTripId?: string },
): Shipment[] {
  const ids = new Set(pilotCarrierOrgIds(store, userId));
  const caller = ids.size > 0 ? principalFor(store, userId) : undefined;
  let list = [...store.shipments.values()].filter((s) => isActiveEntity(s) && ids.has(s.carrierId) && caller !== undefined && assignedDriverMaySee(store, caller, s));
  const tripId = params?.anchorTripId?.trim();
  if (tripId) list = list.filter((s) => s.anchorTripId === tripId);
  list.sort((a, b) => b.createdAtUtcMs - a.createdAtUtcMs);
  return list;
}

export function pilotCarrierEarningsSummary(store: Store, userId: string, carrierOrgId: string): {
  carrierOrgId: string;
  kycStatus: KycStatus;
  pendingAccruedPaise: number;
  paidPaise: number;
  bookedCount: number;
  deliveredCount: number;
} {
  assertPilotDriverCanManageOrg(store, userId, carrierOrgId);
  const org = getOrgOrThrow(store, carrierOrgId);
  const shipments = [...store.shipments.values()].filter((s) => s.carrierId === carrierOrgId);
  const lines = [...store.ledgerLines.values()].filter((l) => l.carrierId === carrierOrgId);
  const pendingAccruedPaise = lines.filter((l) => l.status === "ACCRUED").reduce((sum, l) => sum + l.netToCarrierPaise, 0);
  const paidPaise = lines.filter((l) => l.status === "PAID").reduce((sum, l) => sum + l.netToCarrierPaise, 0);
  return {
    carrierOrgId,
    kycStatus: org.kycStatus,
    pendingAccruedPaise,
    paidPaise,
    bookedCount: shipments.filter(
      (s) => s.status === "PENDING_CARRIER_ACCEPT" || s.status === "BOOKED" || s.status === "PENDING_RELEASE",
    ).length,
    deliveredCount: shipments.filter((s) => s.status === "DELIVERED").length,
  };
}

export async function pilotSubmitPayoutSetup(
  store: Store,
  userId: string,
  params: { orgId: string; accountHolderName: string; ifsc: string; accountNumber?: string },
): Promise<{ org: Organization; message: string }> {
  requirePermission(store, "bank_account.create_token", { orgId: params.orgId }, userId);
  const org = getOrgOrThrow(store, params.orgId);
  // Format only. This catches a typo before it reaches the payout provider; it
  // does not prove the account exists or belongs to this carrier.
  const checked = validatePayoutBankDetails(params);
  if (!checked.ok) {
    throw new ApiError("invalid_payout_profile", {
      detail: checked.detail,
      field: checked.field,
    });
  }
  const { accountHolderName, ifsc, accountNumber } = checked.value;

  // With real payouts enabled, provision a RazorpayX contact + fund account so this
  // carrier can actually receive transfers.
  if (razorpayPayoutsEnabled()) {
    try {
      const { contactId, fundAccountId } = await createRazorpayBankFundAccount({
        name: accountHolderName,
        ifsc,
        accountNumber,
        referenceId: org.id,
      });
      const updated: Organization = {
        ...org,
        kycStatus: org.kycStatus === "APPROVED" ? "APPROVED" : "SUBMITTED",
        payoutContactId: contactId,
        payoutFundAccountId: fundAccountId,
      };
      store.organizations.set(org.id, updated);
      auditAsUser(store, userId, "BANK_ACCOUNT_CHANGED", "organization", org.id);
      return {
        org: updated,
        // "Paid weekly for completed deliveries." joins this once real payouts can go out (PR #139).
        message: "Bank account added.",
      };
    } catch (err) {
      throw new ApiError("payout_setup_provider_error", {
        detail: "Provider could not complete payout setup.",
      });
    }
  }

  const updated: Organization = { ...org, kycStatus: "SUBMITTED" };
  store.organizations.set(org.id, updated);
      auditAsUser(store, userId, "BANK_ACCOUNT_CHANGED", "organization", org.id);
  return {
    org: updated,
    // Without real payouts this call keeps no bank details and moves no money, so the reply promises neither.
    message: "Bank details received.",
  };
}

export function pilotListCarrierLedger(store: Store, userId: string, carrierOrgId: string): LedgerLine[] {
  assertPilotDriverCanManageOrg(store, userId, carrierOrgId);
  const lines = [...store.ledgerLines.values()].filter((l) => l.carrierId === carrierOrgId);
  lines.sort((a, b) => b.createdAtUtcMs - a.createdAtUtcMs);
  return lines;
}

export function pilotListCarrierPayoutBatches(store: Store, userId: string, carrierOrgId: string): PayoutBatch[] {
  assertPilotDriverCanManageOrg(store, userId, carrierOrgId);
  const lineIds = new Set(
    [...store.ledgerLines.values()].filter((l) => l.carrierId === carrierOrgId).map((l) => l.id),
  );
  const batches = [...store.payoutBatches.values()].filter((b) => b.lineIds.some((id) => lineIds.has(id))).map(b => {
    const transfers = b.transfers.filter(t => t.carrierId === carrierOrgId);
    const carrierLineIds = b.lineIds.filter(id => lineIds.has(id));
    // One run can pay different carriers for different weeks, so show the week this carrier was paid for.
    const cutoffUtcMs = store.ledgerLines.get(carrierLineIds[0]!)?.payoutBatchCutoffUtcMs ?? b.cutoffUtcMs;
    return { ...b, cutoffUtcMs, lineIds: carrierLineIds, transfers, totalNetToCarrierPaise: transfers.filter(t => ["BOOKKEEPING_PAID", "PAID", "PROCESSING"].includes(t.status)).reduce((n,t) => n + t.netToCarrierPaise, 0) };
  });
  batches.sort((a, b) => b.createdAtUtcMs - a.createdAtUtcMs);
  return batches;
}

export function pilotGetMyAnchorTrip(store: Store, userId: string, tripId: string): AnchorTrip {
  const trips = pilotListMyAnchorTrips(store, userId);
  const t = trips.find((x) => x.id === tripId);
  if (!t) throw new Error("anchor_trip_not_found");
  return t;
}

export function isTripLocationLive(
  loc: TripLiveLocation | undefined,
  nowUtcMs: number,
  staleMs: number = TRIP_TRACKING_STALE_MS,
): boolean {
  if (!loc) return false;
  return nowUtcMs - loc.recordedAtUtcMs <= staleMs;
}

/** Driver pings GPS while on an active trip; stored on the anchor trip for customer tracking. */
export function reportAnchorTripLocation(
  store: Store,
  userId: string,
  tripId: string,
  params: {
    lat: number;
    lng: number;
    recordedAtUtcMs?: number;
    accuracyM?: number;
    speedMps?: number;
    headingDeg?: number;
  },
): AnchorTrip {
  const trip = pilotGetMyAnchorTrip(store, userId, tripId);
  const actor = requirePermission(store, "load.status_update", trip, userId);
  requireAssistance(store, actor, trip.carrierId);
  if (trip.status !== "IN_PROGRESS") {
    throw new ApiError("trip_not_started", {
      detail: "Mark the load as started before sending live location.",
      status: trip.status,
    });
  }
  const point: GeoPoint = { lat: params.lat, lng: params.lng };
  assertGeoPoint(point, "location");
  const recordedAtUtcMs = params.recordedAtUtcMs ?? nowUtcMs();
  const lastLiveLocation: TripLiveLocation = {
    lat: params.lat,
    lng: params.lng,
    recordedAtUtcMs,
    ...(params.accuracyM != null && !Number.isNaN(params.accuracyM) ? { accuracyM: params.accuracyM } : {}),
    ...(params.speedMps != null && !Number.isNaN(params.speedMps) ? { speedMps: params.speedMps } : {}),
    ...(params.headingDeg != null && !Number.isNaN(params.headingDeg) ? { headingDeg: params.headingDeg } : {}),
  };
  const updated: AnchorTrip = { ...trip, lastLiveLocation };
  store.anchorTrips.set(trip.id, updated);

  for (const sh of shipmentsOnAnchorTrip(store, trip.id)) {
    if (sh.status === "BOOKED" || sh.status === "PENDING_RELEASE") {
      emitIntegrationEvent(store, { eventType: "load.location_updated", shipmentId: sh.id });
    }
  }

  return updated;
}

export function getShipmentTripTracking(
  store: Store,
  userId: string,
  shipmentId: string,
  params?: { nowUtcMs?: number },
): {
  shipment: Shipment;
  trip: AnchorTrip;
  liveLocation: TripLiveLocation | null;
  isLive: boolean;
  staleAfterUtcMs: number;
} {
  const shipment = store.shipments.get(shipmentId);
  if (!shipment) throw new Error("shipment_not_found");
  const asShipper = shipmentVisibleToCustomerUser(store, shipment, userId);
  const visible = asShipper || isOpsAdmin(store, userId) || isOpsAgent(store, userId);
  if (!visible) {
    try {
      pilotGetMyAnchorTrip(store, userId, shipment.anchorTripId);
    } catch {
      throw new Error("shipment_not_found");
    }
  }
  const trip = store.anchorTrips.get(shipment.anchorTripId);
  if (!trip) throw new Error("anchor_trip_not_found");
  const now = params?.nowUtcMs ?? nowUtcMs();
  const loc = trip.lastLiveLocation ?? null;
  const fresh = isTripLocationLive(loc ?? undefined, now);
  const tripStarted = trip.status === "IN_PROGRESS";
  const isLive = fresh && shipment.status === "BOOKED" && tripStarted;
  // A shipper sees the truck only while their own goods are on it; before that, or after a refund, it carries others'.
  const shipperMaySeeTruck = shipment.status === "BOOKED" && tripStarted;
  return {
    shipment: shipmentWithCarrierDisplay(store, shipment),
    trip: tripWithCarrierDisplay(store, trip),
    liveLocation: asShipper && !shipperMaySeeTruck ? null : loc,
    isLive,
    staleAfterUtcMs: TRIP_TRACKING_STALE_MS,
  };
}

export function publishAnchorTrip(store: Store, params: {
  carrierId: string;
  originCity: string;
  destCity: string;
  origin?: GeoPoint;
  destination?: GeoPoint;
  windowStart: string;
  windowEnd: string;
  vehicleClass: VehicleClass;
  capacityKg: number;
}): AnchorTrip {
  // `carrierId` is legacy naming; it is the Organization id for carrier-side entities.
  getOrgOrThrow(store, params.carrierId);
  if (!weightKgInRange(params.capacityKg)) throw new Error("invalid_capacityKg");
  if (params.origin) assertGeoPoint(params.origin, "origin");
  if (params.destination) assertGeoPoint(params.destination, "destination");
  const t: AnchorTrip = {
    id: id("trip"),
    carrierId: params.carrierId,
    originCity: params.originCity,
    destCity: params.destCity,
    origin: params.origin,
    destination: params.destination,
    windowStart: params.windowStart,
    windowEnd: params.windowEnd,
    vehicleClass: params.vehicleClass,
    capacityKg: params.capacityKg,
    reservedKg: 0,
    status: "OPEN",
    createdAtUtcMs: nowUtcMs(),
  };
  store.anchorTrips.set(t.id, t);
  return t;
}

export function publishAnchorTripAsPilotDriver(store: Store, params: {
  userId: string;
  orgId: string;
  originCity: string;
  destCity: string;
  origin?: GeoPoint;
  destination?: GeoPoint;
  windowStart: string;
  windowEnd: string;
  vehicleClass: VehicleClass;
  capacityKg: number;
}): AnchorTrip {
  const actor = requirePermission(store, "trip.publish", { carrierId: params.orgId }, params.userId);
  requireAssistance(store, actor, params.orgId);
  const org = getOrgOrThrow(store, params.orgId);
  if (org.kind !== "CARRIER_SOLO" && org.kind !== "CARRIER_FLEET" && org.kind !== "CARRIER_LEGACY") {
    throw new Error("org_not_carrier");
  }
  // Checked here too, so a capacity that is not a weight is answered as one rather than as a truck too small.
  if (!weightKgInRange(params.capacityKg)) throw new Error("invalid_capacityKg");
  requireTruckForNewTrip(store, params.orgId, params.vehicleClass, params.capacityKg);
  const published = publishAnchorTrip(store, {
    carrierId: params.orgId,
    originCity: params.originCity,
    destCity: params.destCity,
    origin: params.origin,
    destination: params.destination,
    windowStart: params.windowStart,
    windowEnd: params.windowEnd,
    vehicleClass: params.vehicleClass,
    capacityKg: params.capacityKg,
  });
  auditAsUser(store, params.userId, "TRIP_PUBLISHED", "trip", published.id, "ABSENT", "OPEN");
  const assigned = soloOwnerOperatorAssignment(store, published, params.userId);
  if (!assigned) return published;
  store.anchorTrips.set(assigned.id, assigned);
  auditAsUser(store, params.userId, "TRIP_ASSIGNED", "trip", assigned.id, "UNASSIGNED", "ASSIGNED");
  return assigned;
}

export function customerEligibleAnchorTripsPhaseA(store: Store, params: {
  pickup: GeoPoint;
  drop: GeoPoint;
  weightKg: number;
  maxPickupDistanceKm?: number;
  maxDropDistanceKm?: number;
}): Array<{
  trip: AnchorTrip;
  eligibility: { eligible: boolean; reason: string; score: number; pickupDistanceKm: number; dropDistanceKm: number };
}> {
  assertGeoPoint(params.pickup, "pickup");
  assertGeoPoint(params.drop, "drop");
  if (!weightKgInRange(params.weightKg)) throw new Error("invalid_weightKg");

  const radii = phaseAEndpointRadiiKm();
  const maxPickup = params.maxPickupDistanceKm ?? radii.maxPickupKm;
  const maxDrop = params.maxDropDistanceKm ?? radii.maxDropKm;

  const out: Array<{
    trip: AnchorTrip;
    eligibility: { eligible: boolean; reason: string; score: number; pickupDistanceKm: number; dropDistanceKm: number };
  }> = [];

  const now = nowUtcMs();
  for (const trip of store.anchorTrips.values()) {
    if (trip.status !== "OPEN") continue;
    if (leaveWindowEnded(trip, now)) continue;
    const remaining = trip.capacityKg - trip.reservedKg;
    if (remaining < params.weightKg) continue;
    if (!trip.origin || !trip.destination) continue; // Phase A requires endpoints

    const pickupDistanceKm = haversineKm(params.pickup, trip.origin);
    const dropDistanceKm = haversineKm(params.drop, trip.destination);

    const eligible = pickupDistanceKm <= maxPickup && dropDistanceKm <= maxDrop;
    const score = Math.max(0, 1 - (pickupDistanceKm / maxPickup + dropDistanceKm / maxDrop) / 2);
    out.push({
      trip,
      eligibility: {
        eligible,
        reason: eligible ? "near_endpoints" : "too_far_from_endpoints",
        score,
        pickupDistanceKm: Math.round(pickupDistanceKm * 10) / 10,
        dropDistanceKm: Math.round(dropDistanceKm * 10) / 10,
      },
    });
  }

  out.sort((a, b) => b.eligibility.score - a.eligibility.score);
  return out;
}

export type FreightPricingMode = "distance_weight" | "weight_only";

export type FreightBreakdown = {
  pricingMode: FreightPricingMode;
  modelVersion: string;
  vehicleClass: VehicleClass;
  laneKm: number | null;
  shipmentKm: number | null;
  distanceKmForPrice: number | null;
  paisePerKm: number | null;
  distanceComponentPaise: number;
  weightComponentPaise: number;
};

function userHasPilotCarrierMembership(store: Store, userId: string): boolean {
  for (const m of store.memberships.values()) {
    if (m.userId !== userId) continue;
    const o = store.organizations.get(m.orgId);
    if (!o) continue;
    if (o.kind === "CARRIER_SOLO" || o.kind === "CARRIER_FLEET" || o.kind === "CARRIER_LEGACY") return true;
  }
  return false;
}

/**
 * Pure freight price: paise per km (class) + ₹5/kg when a distance basis exists
 * (`shipmentKm` preferred else `laneKm`). Without distance, falls back to weight-only.
 */
export function computeFreightGrossPaise(params: {
  weightKg: number;
  vehicleClass: VehicleClass;
  laneKm?: number | null;
  shipmentKm?: number | null;
}): { grossPaise: number; breakdown: FreightBreakdown } {
  assertVehicleClass(params.vehicleClass);
  if (!weightKgInRange(params.weightKg)) throw new Error("invalid_weightKg");

  const laneKm = params.laneKm != null && params.laneKm > 0 ? params.laneKm : null;
  const shipmentKm = params.shipmentKm != null && params.shipmentKm > 0 ? params.shipmentKm : null;
  const distanceKmForPrice = shipmentKm ?? laneKm;
  const paisePerKm = distanceKmForPrice != null ? freightPaisePerKmForClass(params.vehicleClass) : null;

  let distanceComponentPaise = 0;
  let weightComponentPaise = 0;
  let pricingMode: FreightPricingMode;
  let grossPaise: number;

  if (distanceKmForPrice != null && paisePerKm != null) {
    pricingMode = "distance_weight";
    distanceComponentPaise = Math.round(distanceKmForPrice * paisePerKm);
    weightComponentPaise = Math.round(params.weightKg * PRICE_PAISE_PER_KG);
    grossPaise = distanceComponentPaise + weightComponentPaise;
    const floor = freightMinGrossPaise();
    if (floor > 0 && grossPaise < floor) grossPaise = floor;
  } else {
    pricingMode = "weight_only";
    weightComponentPaise = Math.round(params.weightKg * PRICE_PAISE_PER_KG);
    grossPaise = weightComponentPaise;
  }

  return {
    grossPaise,
    breakdown: {
      pricingMode,
      modelVersion: FREIGHT_MODEL_VERSION,
      vehicleClass: params.vehicleClass,
      laneKm: laneKm != null ? Math.round(laneKm * 10) / 10 : null,
      shipmentKm: shipmentKm != null ? Math.round(shipmentKm * 10) / 10 : null,
      distanceKmForPrice: distanceKmForPrice != null ? Math.round(distanceKmForPrice * 10) / 10 : null,
      paisePerKm,
      distanceComponentPaise,
      weightComponentPaise,
    },
  };
}

export function quoteShipmentMarketplace(store: Store, params: {
  weightKg: number;
  pickup?: unknown;
  drop?: unknown;
  anchorTripId?: string;
}): { grossPaise: number; breakdown: FreightBreakdown } {
  if (!weightKgInRange(params.weightKg)) throw new ApiError("invalid_weightKg", {});

  let vehicleClass: VehicleClass = "MEDIUM";
  let laneKm: number | null = null;
  let shipmentKm: number | null = null;

  if (params.anchorTripId) {
    const trip = store.anchorTrips.get(params.anchorTripId);
    if (trip) {
      vehicleClass = trip.vehicleClass;
      if (trip.origin && trip.destination) {
        laneKm = haversineKm(trip.origin, trip.destination);
      }
    }
  }

  const hasP = params.pickup != null && params.pickup !== undefined;
  const hasD = params.drop != null && params.drop !== undefined;
  if (hasP !== hasD) {
    throw new ApiError("pickup_drop_both_required", {
      detail: "Send both pickup and drop objects with lat/lng, or omit both.",
    });
  }
  if (hasP && hasD) {
    assertGeoPoint(params.pickup, "pickup");
    assertGeoPoint(params.drop, "drop");
    shipmentKm = haversineKm(params.pickup as GeoPoint, params.drop as GeoPoint);
  }

  return computeFreightGrossPaise({
    weightKg: params.weightKg,
    vehicleClass,
    laneKm,
    shipmentKm,
  });
}

/** For a carrier: only what the carrier would receive. The shipper's price and its parts stay with NaviG8r. */
export function pilotRatesEstimate(store: Store, userId: string, body: {
  origin: unknown;
  destination: unknown;
  vehicleClass?: unknown;
  sampleWeightsKg?: unknown;
}): {
  laneKm: number;
  samples: Array<{ weightKg: number; netToCarrierPaise: number }>;
  modelVersion: string;
} {
  if (!userHasPilotCarrierMembership(store, userId)) {
    throw new ApiError(
      "pilot_carrier_required",
      { detail: "User must belong to a carrier organization." },
      403,
    );
  }
  assertGeoPoint(body.origin, "origin");
  assertGeoPoint(body.destination, "destination");
  const origin = body.origin as GeoPoint;
  const destination = body.destination as GeoPoint;

  let vc: VehicleClass = "MEDIUM";
  if (body.vehicleClass != null && body.vehicleClass !== "") {
    assertVehicleClass(body.vehicleClass);
    vc = body.vehicleClass;
  }

  let sampleWeights: number[] = [100, 250, 500];
  if (Array.isArray(body.sampleWeightsKg) && body.sampleWeightsKg.length > 0) {
    const parsed = body.sampleWeightsKg
      .map((w) => Number(w))
      .filter(weightKgInRange);
    if (parsed.length > 0) {
      sampleWeights = [...new Set(parsed)].sort((a, b) => a - b).slice(0, 8);
    }
  }

  const laneKmRaw = haversineKm(origin, destination);
  const laneKmRounded = Math.round(laneKmRaw * 100) / 100;

  const samples = sampleWeights.map((weightKg) => {
    const { grossPaise } = computeFreightGrossPaise({
      weightKg,
      vehicleClass: vc,
      laneKm: laneKmRaw,
      shipmentKm: null,
    });
    return { weightKg, netToCarrierPaise: moneySplit(grossPaise).netToCarrierPaise };
  });

  return { laneKm: laneKmRounded, samples, modelVersion: FREIGHT_MODEL_VERSION };
}

/** Legacy weight-only helper; same as marketplace quote with no geography. */
export function quoteShipment(params: { weightKg: number }): { grossPaise: number } {
  const { grossPaise } = computeFreightGrossPaise({
    weightKg: params.weightKg,
    vehicleClass: "MEDIUM",
    laneKm: null,
    shipmentKm: null,
  });
  return { grossPaise };
}

/** The longest pickup or drop address a booking takes, in characters as a person sees them. */
export const maxAddressLength = 500;

const addressCharacterSegmenter = new Intl.Segmenter("en", { granularity: "grapheme" });

/** Counted as the app's address box counts (Flutter's characters.length): "कि" is one character, though two
 * code points. Code points would refuse Devanagari the box takes. The UTF-16 ceiling, 8 units a character,
 * keeps a stored address bounded when one character carries many combining marks, and leaves room for
 * characters made of several code points (a conjunct, an emoji). */
function addressTooLong(address: string): boolean {
  if (address.length > 8 * maxAddressLength) return true;
  let characters = 0;
  for (const _ of addressCharacterSegmenter.segment(address)) if (++characters > maxAddressLength) return true;
  return false;
}

export function bookShipment(store: Store, params: {
  anchorTripId: string;
  customerOrgName: string;
  /** When set (e.g. Bearer customer session), shipment is tagged for scoped listing. */
  customerOrg?: { id: string; displayName: string };
  /** Same digits as `User.phone` after OTP; links anonymous bookings to that user for GET /shipments. */
  bookedByPhoneRaw?: string;
  /** Authenticated booker (OTP session); scopes GET /shipments even without CUSTOMER org. */
  bookedByUserId?: string;
  weightKg: number;
  pickupAddress: string;
  dropAddress: string;
  pickup?: GeoPoint;
  drop?: GeoPoint;
  externalLoadId?: string;
  externalSource?: string;
  integrationConnectionId?: string;
  metadata?: Record<string, string>;
}): Shipment {
  const actor = authorizationContext.getStore()?.principal;
  if (!params.customerOrg) throw new AuthorizationError("customer_organization_required", 400);
  if (actor) requirePermission(store, "load.create", { customerOrgId: params.customerOrg.id });
  else if (!params.integrationConnectionId) requirePermission(store, "load.create", { customerOrgId: params.customerOrg.id }, params.bookedByUserId);
  if (actor?.roles.includes("OPS")) {
    requireAssistance(store, actor, params.customerOrg.id);
    const target = store.organizations.get(params.customerOrg.id);
    if (target?.kind !== "CUSTOMER" || params.bookedByUserId !== authorizationContext.getStore()?.effectiveActorId) throw new AuthorizationError("invalid_assisted_booking", 400);
  }
  // The addresses are stored and sent to every screen and webhook; a real one is far shorter.
  if (addressTooLong(params.pickupAddress) || addressTooLong(params.dropAddress)) throw new Error("address_too_long");
  const trip = store.anchorTrips.get(params.anchorTripId);
  if (!trip || !isActiveEntity(trip)) throw new Error("anchor_trip_not_found");
  if (trip.status !== "OPEN") throw new Error("anchor_trip_not_open");
  if (leaveWindowEnded(trip, nowUtcMs())) {
    throw new ApiError("anchor_trip_leave_window_ended", { detail: "The last day this trip can leave has passed. Choose another trip." }, 409);
  }
  if (!weightKgInRange(params.weightKg)) throw new Error("invalid_weightKg");
  if (trip.reservedKg + params.weightKg > trip.capacityKg) throw new Error("insufficient_capacity");

  assertPhaseABookingEligible({
    trip,
    pickup: params.pickup,
    drop: params.drop,
  });

  let laneKm: number | null = null;
  if (trip.origin && trip.destination) {
    laneKm = haversineKm(trip.origin, trip.destination);
  }
  let shipmentKm: number | null = null;
  if (params.pickup && params.drop) {
    assertGeoPoint(params.pickup, "pickup");
    assertGeoPoint(params.drop, "drop");
    shipmentKm = haversineKm(params.pickup, params.drop);
  }

  const { grossPaise } = computeFreightGrossPaise({
    weightKg: params.weightKg,
    vehicleClass: trip.vehicleClass,
    laneKm,
    shipmentKm,
  });

  // Reserve capacity immediately (instant booking).
  trip.reservedKg += params.weightKg;
  if (trip.reservedKg === trip.capacityKg) trip.status = "FULL";
  store.anchorTrips.set(trip.id, trip);

  const { commissionPaise, netToCarrierPaise } = moneySplit(grossPaise);
  const now = nowUtcMs();

  const useRzp = razorpayPaymentsEnabled();
  const payment: Payment = {
    id: id("payin"),
    shipmentId: "pending", // set after shipment id is generated
    amountPaise: grossPaise,
    status: useRzp ? "CREATED" : "CAPTURED",
    provider: useRzp ? "RAZORPAY" : "MOCK",
    providerRef: useRzp ? "" : id("mock"),
    createdAtUtcMs: now,
    updatedAtUtcMs: now,
  };

  const co = params.customerOrg;
  const customerOrgName = co != null ? co.displayName : params.customerOrgName;

  let bookedByPhone: string | undefined;
  const rawPhone = params.bookedByPhoneRaw;
  if (rawPhone != null && String(rawPhone).trim() !== "") {
    bookedByPhone = normalizeInPhone(String(rawPhone));
  }

  const s: Shipment = {
    id: id("shp"),
    anchorTripId: trip.id,
    carrierId: trip.carrierId,
    ...(co != null ? { customerOrgId: co.id } : {}),
    customerOrgName,
    ...(bookedByPhone != null ? { bookedByPhone } : {}),
    ...(params.bookedByUserId != null ? { bookedByUserId: params.bookedByUserId } : {}),
    ...(params.externalLoadId != null ? { externalLoadId: params.externalLoadId.trim() } : {}),
    ...(params.externalSource != null ? { externalSource: params.externalSource } : {}),
    ...(params.integrationConnectionId != null ? { integrationConnectionId: params.integrationConnectionId } : {}),
    ...(params.metadata != null ? { metadata: params.metadata } : {}),
    weightKg: params.weightKg,
    pickupAddress: params.pickupAddress,
    dropAddress: params.dropAddress,
    pickup: params.pickup,
    drop: params.drop,
    status: "PENDING_CARRIER_ACCEPT",
    grossPaise,
    commissionPaise,
    netToCarrierPaise,
    paymentId: payment.id,
    podAtUtcMs: null,
    firstPayoutEligibleAtUtcMs: null,
    payoutBatchCutoffUtcMs: null,
    createdAtUtcMs: now,
    updatedAtUtcMs: now,
  };
  payment.shipmentId = s.id;
  store.payments.set(payment.id, payment);
  store.shipments.set(s.id, s);
  if (s.customerOrgId) {
    emitIntegrationEvent(store, { eventType: "load.created", shipmentId: s.id });
    emitIntegrationEvent(store, { eventType: "load.carrier_assigned", shipmentId: s.id });
  }
  return s;
}

function finalizeDeliveredShipment(
  store: Store,
  s: Shipment,
  podAtUtcMs: number,
): { shipment: Shipment; ledgerLine: LedgerLine } {
  const assignment = computePayoutBatchAssignment(podAtUtcMs, PAYOUT_BATCH_SCHEDULE);
  const now = nowUtcMs();

  const updated: Shipment = {
    ...s,
    status: "DELIVERED",
    podAtUtcMs,
    firstPayoutEligibleAtUtcMs: assignment.firstPayoutEligibleAtUtcMs,
    payoutBatchCutoffUtcMs: assignment.payoutBatchCutoffUtcMs,
    updatedAtUtcMs: now,
  };
  store.shipments.set(updated.id, updated);

  const line: LedgerLine = {
    id: id("led"),
    shipmentId: updated.id,
    carrierId: updated.carrierId,
    grossPaise: updated.grossPaise,
    commissionPaise: updated.commissionPaise,
    netToCarrierPaise: updated.netToCarrierPaise,
    podAtUtcMs,
    firstPayoutEligibleAtUtcMs: assignment.firstPayoutEligibleAtUtcMs,
    payoutBatchCutoffUtcMs: assignment.payoutBatchCutoffUtcMs,
    status: "ACCRUED",
    createdAtUtcMs: now,
    paidAtUtcMs: null,
  };
  store.ledgerLines.set(line.id, line);

  emitIntegrationEvent(store, { eventType: "load.delivered", shipmentId: updated.id });

  return { shipment: updated, ledgerLine: line };
}

/**
 * Proof of delivery, its photos included, waits for the trip to start (owner, 23 Oct 2026). A finished trip still
 * takes one, so a retry after the last delivery closed the trip goes through.
 */
export function requireTripStartedForPod(store: Store, s: Shipment): void {
  const tripStatus = store.anchorTrips.get(s.anchorTripId)?.status;
  if (tripStatus !== "IN_PROGRESS" && tripStatus !== "COMPLETED") {
    throw new ApiError("trip_not_started", { detail: "Start the trip first." }, 409);
  }
}

/** Driver confirms delivery; payment capture and ledger wait for ops release. */
export function submitDriverPod(
  store: Store,
  params: { shipmentId: string; userId: string; notes?: string },
): Shipment {
  const s = store.shipments.get(params.shipmentId);
  if (!s) throw new Error("shipment_not_found");
  const principal = requirePermission(store, "pod.upload", s, params.userId);
  requireAssistance(store, principal, s.carrierId);
  if (s.status !== "BOOKED") {
    throw new ApiError("shipment_not_deliverable", { status: s.status });
  }
  // Refused rather than ending the trip: a delivered load means the trip ran, which a cancelled trip would deny.
  if (store.anchorTrips.get(s.anchorTripId)?.status === "CANCEL_REQUESTED") {
    throw new ApiError("trip_cancel_requested", { detail: "This trip's carrier asked NaviG8r to cancel it, so delivery cannot be confirmed now." }, 409);
  }
  requireTripStartedForPod(store, s);
  const pay = store.payments.get(s.paymentId);
  if (!pay) throw new Error("payment_not_found");
  const payOk =
    pay.status === "AUTHORIZED" || (pay.provider === "MOCK" && pay.status === "CAPTURED");
  if (!payOk) {
    // A driver meets this refusal, and a driver never learns a payment's state: no status, no payment words.
    throw new ApiError("checkout_not_completed_for_pod", {
      detail: "This booking is not ready for delivery yet.",
    });
  }
  // A carrier login confirms with a photo (owner, 22 Oct 2026). Ops confirming for a carrier still may without
  // one: whether ops needs a photo was not decided.
  if (!principal.roles.includes("OPS") && !(s.podPhotos?.length)) {
    throw new ApiError("pod_photo_required", { detail: "Add a photo of the signed delivery note or the goods first." }, 409);
  }

  const podAtUtcMs = nowUtcMs();
  const updated: Shipment = {
    ...s,
    status: "PENDING_RELEASE",
    podAtUtcMs,
    podSubmittedByUserId: params.userId,
    ...(params.notes != null && String(params.notes).trim() !== ""
      ? { podNotes: String(params.notes).trim() }
      : {}),
    updatedAtUtcMs: podAtUtcMs,
  };
  store.shipments.set(updated.id, updated);
  auditAsUser(store, params.userId, "POD_UPLOADED", "shipment", s.id, s.status, updated.status);
  maybeAutoCompleteAnchorTripAfterPod(store, s.anchorTripId, params.userId);
  emitIntegrationEvent(store, { eventType: "load.pod_submitted", shipmentId: updated.id });
  return updated;
}

function shipmentsOnAnchorTrip(store: Store, tripId: string): Shipment[] {
  return [...store.shipments.values()].filter((s) => s.anchorTripId === tripId);
}

function anchorTripHasActiveShipments(shipments: Shipment[]): boolean {
  return shipments.some((s) => s.status === "BOOKED" || s.status === "PENDING_CARRIER_ACCEPT");
}

/**
 * A booking waiting for acceptance, paid or not, or an accepted one, oldest first: what keeps a carrier from
 * cancelling a trip itself, and what Finance cancels one by one when the carrier asks.
 */
export function bookingsOnTrip(store: Store, tripId: string): Shipment[] {
  return shipmentsOnAnchorTrip(store, tripId)
    .filter((s) => anchorTripHasActiveShipments([s]))
    .sort((a, b) => a.createdAtUtcMs - b.createdAtUtcMs);
}

export function tripHasBookings(store: Store, tripId: string): boolean {
  return anchorTripHasActiveShipments(shipmentsOnAnchorTrip(store, tripId));
}

function maybeAutoCompleteAnchorTripAfterPod(store: Store, tripId: string, userId: string): void {
  const trip = store.anchorTrips.get(tripId);
  if (!trip || trip.status !== "IN_PROGRESS") return;
  const onTrip = shipmentsOnAnchorTrip(store, tripId);
  if (onTrip.length === 0 || anchorTripHasActiveShipments(onTrip)) return;
  try {
    completeAnchorTripAsPilot(store, { userId, tripId });
  } catch {
    /* leave IN_PROGRESS if manual completion preconditions fail */
  }
}

function paymentAuthorizedForCarrierAccept(pay: Payment): boolean {
  return pay.status === "AUTHORIZED" || (pay.provider === "MOCK" && pay.status === "CAPTURED");
}

/**
 * A booking waiting for the carrier whose payment lets it be accepted now. Only these hold a trip's start
 * (owner, 23 Oct 2026): one whose checkout is not done cannot be accepted, and only the shipper can change that.
 */
export function bookingReadyToAccept(store: Store, shipment: Shipment): boolean {
  if (shipment.status !== "PENDING_CARRIER_ACCEPT") return false;
  const pay = store.payments.get(shipment.paymentId);
  return pay !== undefined && paymentAuthorizedForCarrierAccept(pay);
}

/**
 * Accepting can also name the trip's truck, in the same request (owner decision, 16 Oct 2026): only when the trip
 * names none yet and the caller may assign trucks. Otherwise a vehicleId is ignored; the office changes a named
 * truck on the trip screen. The server answers a refusal without undoing earlier writes, so this runs after every
 * other acceptance check and before any write: a truck outside the fleet, or one carrying less than the trip offers,
 * leaves nothing accepted and no truck named.
 */
function truckToNameWhileAccepting(store: Store, principal: Principal, trip: AnchorTrip | undefined, vehicleId: unknown): Vehicle | undefined {
  if (vehicleId == null || !trip || trip.assignedVehicleId || !principal.permissions.includes("trip.assign")) return undefined;
  const vehicle = typeof vehicleId === "string" ? store.vehicles.get(vehicleId) : undefined;
  if (!vehicle || !isActiveEntity(vehicle) || vehicle.orgId !== trip.carrierId) {
    throw new ApiError("invalid_trip_assignment", { detail: "Choose a truck from your own fleet.", field: "vehicleId" });
  }
  requireTruckCarriesTrip(vehicle, trip);
  return vehicle;
}

/** Carrier accepts a customer booking (PENDING_CARRIER_ACCEPT → BOOKED), naming the trip's truck first when asked. */
export function acceptCarrierShipment(
  store: Store,
  params: { shipmentId: string; userId: string; vehicleId?: unknown },
): Shipment {
  const s = store.shipments.get(params.shipmentId);
  if (!s) throw new Error("shipment_not_found");
  const principal = requirePermission(store, "carrier.offer_accept", s, params.userId);
  requireAssistance(store, principal, s.carrierId);
  if (s.status !== "PENDING_CARRIER_ACCEPT") {
    throw new ApiError("shipment_not_acceptable", { status: s.status });
  }
  // A trip that has left takes no more bookings (owner, 23 Oct 2026); start waits for every booking ready to accept.
  const tripStatus = store.anchorTrips.get(s.anchorTripId)?.status;
  if (tripStatus === "IN_PROGRESS" || tripStatus === "COMPLETED") {
    throw new ApiError("trip_already_started", { detail: "This trip is already on the way, so it cannot take this booking." }, 409);
  }
  // Words that name no one, kept from when a driver could accept too (until 3 Dec 2026).
  if (tripStatus === "CANCEL_REQUESTED") {
    throw new ApiError("trip_cancel_requested", { detail: "This trip's carrier asked NaviG8r to cancel it, so it cannot take this booking now." }, 409);
  }
  assertDispatchReady(store, s.carrierId);
  const pay = store.payments.get(s.paymentId);
  if (!pay) throw new Error("payment_not_found");
  if (!paymentAuthorizedForCarrierAccept(pay)) {
    throw new ApiError("checkout_not_completed_for_accept", {
      detail: "Customer must complete payment authorization before carrier can accept.",
      status: pay.status,
    });
  }
  const trip = store.anchorTrips.get(s.anchorTripId);
  const truck = truckToNameWhileAccepting(store, principal, trip, params.vehicleId);
  if (trip && truck) {
    store.anchorTrips.set(trip.id, { ...trip, assignedVehicleId: truck.id });
    // The same audit row as naming a truck and driver on the trip screen, state words only.
    auditAsUser(store, params.userId, "TRIP_ASSIGNED", "trip", trip.id, trip.assignedDriverUserId ? "ASSIGNED" : "UNASSIGNED", "ASSIGNED");
  }
  const now = nowUtcMs();
  const updated: Shipment = {
    ...s,
    status: "BOOKED",
    acceptedAtUtcMs: now,
    acceptedByUserId: params.userId,
    updatedAtUtcMs: now,
  };
  store.shipments.set(updated.id, updated);
  auditAsUser(store, params.userId, "CARRIER_ACCEPTED", "shipment", s.id, s.status, updated.status);
  emitIntegrationEvent(store, { eventType: "load.carrier_accepted", shipmentId: updated.id });
  return updated;
}

/**
 * Owner, 23 Oct 2026: a booking still waiting whose checkout is not done when its trip starts is closed, the status
 * Finance's cancel gives, and its room freed; returns the kilograms freed. No money was taken (payment CREATED or
 * FAILED), so nothing goes to Razorpay and the payment is left as it is. A capture Razorpay already reported is money
 * taken, so it goes on Finance's list of money collected after a cancel (tripCancel.ts), as a later one does from
 * the webhook. The shipper's notice is written in notifications.ts.
 */
function closeBookingsLeftBehind(store: Store, activeOnTrip: Shipment[], userId: string, now: number): number {
  let freedKg = 0;
  for (const s of activeOnTrip) {
    if (s.status !== "PENDING_CARRIER_ACCEPT" || bookingReadyToAccept(store, s)) continue;
    const closed: Shipment = { ...s, status: "FAILED_CARRIER_REFUNDED", leftBehindAtUtcMs: now, updatedAtUtcMs: now };
    store.shipments.set(closed.id, closed);
    auditAsUser(store, userId, "SHIPMENT_LEFT_BEHIND", "shipment", s.id, s.status, closed.status);
    const pay = store.payments.get(s.paymentId);
    if (pay?.provider === "RAZORPAY" && pay.status === "CAPTURED" && pay.razorpayPaymentId) {
      store.payments.set(pay.id, { ...pay, status: "CAPTURED_AFTER_CANCEL", capturedAfterCancelRazorpayPaymentId: pay.razorpayPaymentId, updatedAtUtcMs: now });
      auditAsUser(store, userId, "PAYMENT_AFTER_CANCEL", "shipment", s.id, pay.status, "CAPTURED_AFTER_CANCEL", "CAPTURED", pay.razorpayPaymentId);
    }
    freedKg += s.weightKg;
    emitIntegrationEvent(store, { eventType: "load.cancelled", shipmentId: s.id });
  }
  return freedKg;
}

/** Carrier/driver explicitly starts a load (anchor trip → IN_PROGRESS). */
export function startAnchorTripAsPilot(
  store: Store,
  params: { userId: string; tripId: string },
): AnchorTrip {
  const trip = pilotGetMyAnchorTrip(store, params.userId, params.tripId);
  const principal = requirePermission(store, "load.status_update", trip, params.userId);
  requireAssistance(store, principal, trip.carrierId);
  assertDispatchReady(store, trip.carrierId);
  // A deleted booking neither holds nor counts toward the start.
  const activeOnTrip = shipmentsOnAnchorTrip(store, trip.id).filter(isActiveEntity);
  for (const sh of activeOnTrip.filter(s => s.status === "BOOKED")) {
    const pay = store.payments.get(sh.paymentId);
    if (!pay || !paymentAuthorizedForCarrierAccept(pay)) throw new AuthorizationError("payment_not_ready", 409);
  }
  if (trip.status === "IN_PROGRESS") return trip;
  if (trip.status !== "OPEN" && trip.status !== "FULL") {
    throw new ApiError("trip_not_startable", { status: trip.status });
  }
  const hasAccepted = activeOnTrip.some((s) => s.status === "BOOKED");
  if (!hasAccepted) {
    throw new ApiError("no_accepted_shipments", {
      detail: "Accept at least one customer booking before starting the trip.",
    });
  }
  const now = nowUtcMs();
  // A booking waiting for the carrier comes first, since the carrier acts on it; then the e-way bills. The error
  // keeps its name so app builds already installed still read the bill lines.
  const waitingForAccept = activeOnTrip
    .filter((s) => bookingReadyToAccept(store, s))
    .map((s) => ({ shipmentId: s.id, shipperName: s.customerOrgName, reason: "waiting_for_accept" as const }));
  const notReady = [...waitingForAccept, ...shipmentsBlockingStart(store, trip, activeOnTrip, now)];
  // A refusal tells no shipper: the office chooses when to, with Remind (ewayBillReminder.ts).
  if (notReady.length > 0) throw new ApiError("eway_bill_not_ready", { shipments: notReady }, 409);
  const freedKg = closeBookingsLeftBehind(store, activeOnTrip, params.userId, now);
  const updated: AnchorTrip = {
    ...trip,
    status: "IN_PROGRESS",
    reservedKg: Math.max(0, trip.reservedKg - freedKg),
    startedAtUtcMs: now,
    startedByUserId: params.userId,
  };
  store.anchorTrips.set(updated.id, updated);
  auditAsUser(store, params.userId, "TRIP_STATUS_CHANGED", "trip", trip.id, trip.status, updated.status);

  for (const sh of shipmentsOnAnchorTrip(store, updated.id)) {
    if (sh.status === "BOOKED") {
      emitIntegrationEvent(store, { eventType: "load.in_transit", shipmentId: sh.id });
    }
  }

  return updated;
}

/** Carrier/driver marks load done when all trip shipments are POD'd or delivered (IN_PROGRESS → COMPLETED). */
export function completeAnchorTripAsPilot(
  store: Store,
  params: { userId: string; tripId: string },
): AnchorTrip {
  const trip = pilotGetMyAnchorTrip(store, params.userId, params.tripId);
  const principal = requirePermission(store, "load.status_update", trip, params.userId);
  requireAssistance(store, principal, trip.carrierId);
  if (trip.status === "COMPLETED") return trip;
  if (trip.status !== "IN_PROGRESS") {
    throw new ApiError("trip_not_completable", { status: trip.status });
  }
  const onTrip = shipmentsOnAnchorTrip(store, trip.id);
  if (onTrip.length === 0) {
    throw new ApiError("no_shipments_on_trip", {
      detail: "No shipments on this trip.",
    });
  }
  if (anchorTripHasActiveShipments(onTrip)) {
    throw new ApiError("shipments_still_active", {
      detail: "Accept and confirm delivery (POD) for all bookings before completing the load.",
    });
  }
  const now = nowUtcMs();
  const updated: AnchorTrip = {
    ...trip,
    status: "COMPLETED",
    completedAtUtcMs: now,
    completedByUserId: params.userId,
    lastLiveLocation: undefined,
  };
  store.anchorTrips.set(updated.id, updated);
  auditAsUser(store, params.userId, "TRIP_STATUS_CHANGED", "trip", trip.id, trip.status, updated.status);
  return updated;
}

/**
 * Fleet: link an existing user (by phone) to a carrier org as DRIVER or DISPATCHER.
 * The invitee must already be registered; owner/dispatcher calls this.
 */
export function inviteCarrierDriver(
  store: Store,
  actingUserId: string,
  params: {
    orgId: string;
    phone: string;
    countryCode?: string;
    role?: "DRIVER" | "DISPATCHER";
    /** Required for DRIVER; ignored for DISPATCHER (uses org's primary vehicle). */
    vehicleRegistrationNumber?: string;
    vehicleClass?: VehicleClass;
    vehicleCapacityKg?: number;
  },
): { user: User; membership: Membership; vehicle: Vehicle; driverProfile: DriverProfile } {
  assertCarrierCanInviteStaff(store, actingUserId, params.orgId);
  const org = getOrgOrThrow(store, params.orgId);
  if (org.kind !== "CARRIER_SOLO" && org.kind !== "CARRIER_FLEET" && org.kind !== "CARRIER_LEGACY") {
    throw new Error("org_not_carrier");
  }
  const identity = normalizePhone(params.phone, params.countryCode);
  const user = [...store.users.values()].find((u) => phoneKeyForUser(u) === identity.key);
  if (!user) {
    throw new ApiError("user_not_found", {
      detail: "Driver must register (OTP) before they can be invited to your carrier org.",
    });
  }
  const existing = store.memberships.get(membershipKey(user.id, params.orgId));
  if (existing) {
    throw new ApiError("membership_already_exists", { role: existing.role });
  }
  // Driver profiles are keyed by user alone, so inviting someone from another carrier would move their profile and truck here.
  const profile = store.driverProfiles.get(user.id);
  const profileAtAnotherCarrier = isActiveEntity(profile) && profile!.orgId !== params.orgId;
  const memberOfAnotherCarrier = [...store.memberships.values()].some((m) => {
    const memberOrg = store.organizations.get(m.orgId);
    return m.userId === user.id && m.orgId !== params.orgId && isActiveEntity(m) && isActiveEntity(memberOrg) &&
      (memberOrg!.kind === "CARRIER_SOLO" || memberOrg!.kind === "CARRIER_FLEET" || memberOrg!.kind === "CARRIER_LEGACY");
  });
  if (profileAtAnotherCarrier || memberOfAnotherCarrier) {
    throw new ApiError("member_of_another_carrier", { detail: "This number belongs to someone at another carrier and cannot be added yet." }, 409);
  }
  const role = params.role ?? "DRIVER";
  if (role !== "DRIVER" && role !== "DISPATCHER") throw new Error("invalid_role");

  const now = nowUtcMs();
  const membership: Membership = {
    userId: user.id,
    orgId: params.orgId,
    role,
    createdAtUtcMs: now,
  };

  let vehicle: Vehicle;
  if (role === "DISPATCHER") {
    const orgVehicle = primaryOrgVehicle(store, params.orgId);
    if (!orgVehicle) {
      throw new ApiError("org_has_no_vehicle", {
        detail: "Carrier org has no vehicle on file; register the owner vehicle first.",
      });
    }
    vehicle = orgVehicle;
  } else {
    assertVehicleClass(params.vehicleClass);
    if (!weightKgInRange(params.vehicleCapacityKg)) throw new Error("invalid_vehicleCapacityKg");
    if (!String(params.vehicleRegistrationNumber ?? "").trim()) {
      throw new Error("invalid_vehicleRegistrationNumber");
    }
    assertTruckNumberLength(String(params.vehicleRegistrationNumber));
    vehicle = {
      id: id("veh"),
      orgId: params.orgId,
      registrationNumber: String(params.vehicleRegistrationNumber).trim(),
      vehicleClass: params.vehicleClass!,
      capacityKg: params.vehicleCapacityKg!,
      createdAtUtcMs: now,
    };
    store.vehicles.set(vehicle.id, vehicle);
  }

  const driverProfile: DriverProfile = {
    userId: user.id,
    orgId: params.orgId,
    primaryVehicleId: vehicle.id,
    createdAtUtcMs: now,
  };

  if (org.kind === "CARRIER_SOLO") {
    store.organizations.set(params.orgId, { ...org, kind: "CARRIER_FLEET" });
  }

  store.memberships.set(membershipKey(user.id, params.orgId), membership);
  store.driverProfiles.set(user.id, driverProfile);

  return { user, membership, vehicle, driverProfile };
}

/** Ops releases payment after driver POD; captures Razorpay then marks DELIVERED. */
export async function releasePaymentAndDeliver(
  store: Store,
  params: { shipmentId: string; podAtUtcMs?: number },
): Promise<{ shipment: Shipment; ledgerLine: LedgerLine }> {
  const s = store.shipments.get(params.shipmentId);
  if (!s) throw new Error("shipment_not_found");
  requirePermission(store, "payment.capture", s);
  if (s.status !== "PENDING_RELEASE") {
    throw new ApiError("shipment_not_pending_release", { status: s.status });
  }
  await ensureRazorpayCapturedBeforePod(store, params.shipmentId);
  const pay = store.payments.get(s.paymentId);
  if (!pay) throw new Error("payment_not_found");
  if (pay.provider !== "MOCK" && pay.status !== "CAPTURED") {
    throw new Error("payment_not_captured");
  }
  const result = finalizeDeliveredShipment(store, s, s.podAtUtcMs!);
  recordAudit(store, "PAYMENT_CAPTURED", "shipment", s.id, s.status, result.shipment.status);
  return result;
}

export function opsListPendingRelease(store: Store): Shipment[] {
  return [...store.shipments.values()]
    .filter((s) => s.status === "PENDING_RELEASE")
    .sort((a, b) => (b.podAtUtcMs ?? 0) - (a.podAtUtcMs ?? 0));
}

export function opsListRecentlyDelivered(store: Store, limit = 20): Shipment[] {
  return [...store.shipments.values()]
    .filter((s) => s.status === "DELIVERED")
    .sort((a, b) => (b.podAtUtcMs ?? 0) - (a.podAtUtcMs ?? 0))
    .slice(0, limit);
}

/** Carriers ops has not approved yet. Ones that submitted bank details come first, then the oldest. */
export function opsListUnapprovedCarriers(store: Store): Organization[] {
  const reviewOrder: Record<string, number> = { SUBMITTED: 0, NOT_STARTED: 1, REJECTED: 2 };
  return [...store.organizations.values()]
    .filter((o) => isActiveEntity(o) && o.kycStatus !== "APPROVED")
    .filter((o) => o.kind === "CARRIER_SOLO" || o.kind === "CARRIER_FLEET" || o.kind === "CARRIER_LEGACY")
    .sort((a, b) => reviewOrder[a.kycStatus] - reviewOrder[b.kycStatus] || a.createdAtUtcMs - b.createdAtUtcMs);
}

export function opsShipmentDetail(store: Store, shipmentId: string): {
  shipment: Shipment;
  payment: Payment | null;
  carrierOrgName: string;
  podSubmittedBy: User | null;
} {
  const shipment = store.shipments.get(shipmentId);
  if (!shipment) throw new Error("shipment_not_found");
  const payment = store.payments.get(shipment.paymentId) ?? null;
  const org = store.organizations.get(shipment.carrierId);
  const carrierOrgName = org?.displayName ?? shipment.carrierId;
  const podSubmittedBy =
    shipment.podSubmittedByUserId != null
      ? store.users.get(shipment.podSubmittedByUserId) ?? null
      : null;
  return { shipment: shipmentWithCarrierDisplay(store, shipment), payment, carrierOrgName, podSubmittedBy };
}

/** Legacy/admin instant POD: BOOKED + payment already captured (or MOCK). */
export function markPodDelivered(_store: Store, _params: { shipmentId: string; podAtUtcMs?: number }): { shipment: Shipment; ledgerLine: LedgerLine } {
  throw new AuthorizationError("use_pod_upload_and_finance_release", 409);
}

/**
 * Reverse a just-booked shipment + free trip capacity if Razorpay order could not be created. One the trip's start
 * closed meanwhile is kept: its room is already freed and its shipper told.
 */
export function rollbackBooking(store: Store, shipmentId: string): void {
  const s = store.shipments.get(shipmentId);
  if (!s || s.leftBehindAtUtcMs != null) return;
  const trip = store.anchorTrips.get(s.anchorTripId);
  if (trip) {
    trip.reservedKg = Math.max(0, trip.reservedKg - s.weightKg);
    if (trip.status === "FULL" && trip.reservedKg < trip.capacityKg) trip.status = "OPEN";
    store.anchorTrips.set(trip.id, trip);
  }
  store.payments.delete(s.paymentId);
  store.shipments.delete(shipmentId);
}

/**
 * A booking the trip left without (owner, 23 Oct 2026), or one still waiting on a trip already on the road, takes no
 * payment. A trip whose carrier asked to cancel it may still go, and the webhook would still record that payment,
 * so it is not refused here.
 */
function refuseCheckoutIfTripLeft(store: Store, s: Shipment): void {
  const tripStatus = store.anchorTrips.get(s.anchorTripId)?.status;
  const tripOnTheRoad = tripStatus === "IN_PROGRESS" || tripStatus === "COMPLETED";
  if (s.leftBehindAtUtcMs != null || (s.status === "PENDING_CARRIER_ACCEPT" && tripOnTheRoad)) {
    throw new ApiError("trip_already_started", { detail: "This trip has already left. If your bank shows a payment, it comes back within 3 days." }, 409);
  }
}

/** Client callback after Razorpay Standard Checkout success (webhook may lag or be unset in pilot). */
export function confirmRazorpayCheckoutAuthorization(
  store: Store,
  params: {
    shipmentId: string;
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  },
): { payment: Payment } {
  const s = store.shipments.get(params.shipmentId);
  if (!s) throw new Error("shipment_not_found");
  const pay = store.payments.get(s.paymentId);
  if (!pay || pay.provider !== "RAZORPAY") throw new Error("not_razorpay_shipment");
  if (!pay.razorpayOrderId || pay.razorpayOrderId !== params.razorpayOrderId) {
    throw new ApiError("razorpay_order_mismatch", { expected: pay.razorpayOrderId ?? null });
  }
  if (!verifyRazorpayCheckoutSignature(
    params.razorpayOrderId,
    params.razorpayPaymentId,
    params.razorpaySignature,
  )) {
    throw new ApiError("invalid_razorpay_signature", {});
  }
  expireUnpaidBooking(store, s);
  if (store.shipments.get(s.id)?.unpaidBookingExpiredAtUtcMs != null) {
    keepPaymentAfterExpiry(store, pay.id, params.razorpayPaymentId);
    throw new ApiError("booking_expired_unpaid", { detail: `${UNPAID_BOOKING_EXPIRED_DETAIL} ${HELD_PAYMENT_RETURN_DETAIL}` }, 409);
  }
  if (pay.status === "AUTHORIZED" || pay.status === "CAPTURED") {
    return { payment: pay };
  }
  refuseCheckoutIfTripLeft(store, s);
  if (pay.status !== "CREATED") {
    throw new ApiError("payment_not_confirmable", { status: pay.status });
  }
  const now = nowUtcMs();
  const updated: Payment = {
    ...pay,
    status: "AUTHORIZED",
    razorpayPaymentId: params.razorpayPaymentId,
    updatedAtUtcMs: now,
  };
  store.payments.set(pay.id, updated);
  emitIntegrationEvent(store, { eventType: "load.payment_authorized", shipmentId: s.id });
  return { payment: updated };
}

export async function attachRazorpayOrderForShipment(store: Store, shipmentId: string): Promise<void> {
  const s = store.shipments.get(shipmentId);
  if (!s) throw new Error("shipment_not_found");
  const pay = store.payments.get(s.paymentId);
  if (!pay || pay.provider !== "RAZORPAY") throw new Error("not_razorpay_shipment");
  const { id: orderId } = await createAuthorizeOnlyOrder(pay.amountPaise, s.id);
  // The trip can start while Razorpay answers; then the shipper is not sent to pay.
  refuseCheckoutIfTripLeft(store, store.shipments.get(shipmentId) ?? s);
  const t = nowUtcMs();
  store.payments.set(pay.id, {
    ...pay,
    razorpayOrderId: orderId,
    providerRef: orderId,
    updatedAtUtcMs: t,
  });
}

/** After customer authorizes, capture funds at POD time (authorize-then-capture). */
export async function ensureRazorpayCapturedBeforePod(store: Store, shipmentId: string): Promise<void> {
  const s = store.shipments.get(shipmentId);
  if (!s) throw new Error("shipment_not_found");
  requirePermission(store, "payment.capture", s);
  const pay = store.payments.get(s.paymentId);
  if (!pay) throw new Error("payment_not_found");
  if (pay.provider !== "RAZORPAY") return;
  if (pay.status === "CAPTURED") return;
  if (pay.status !== "AUTHORIZED") {
    throw new ApiError("checkout_not_completed_for_pod", {
      detail: "Complete Razorpay checkout (authorized) before POD, or wait for webhook.",
      status: pay.status,
    });
  }
  const pid = pay.razorpayPaymentId;
  if (!pid) throw new ApiError("payment_id_missing", {});
  await captureRazorpayPayment(pid, pay.amountPaise);
  store.payments.set(pay.id, { ...pay, status: "CAPTURED", updatedAtUtcMs: nowUtcMs() });
}

/**
 * fromCancelRequest: sent from a carrier's cancel request on the operations page, so it must not cancel once the
 * carrier has withdrawn that request. The general fail-refund action does not send it.
 */
export async function failCarrierAndRefund(store: Store, params: { shipmentId: string; fromCancelRequest?: boolean }): Promise<Shipment> {
  const s = store.shipments.get(params.shipmentId);
  if (!s) throw new Error("shipment_not_found");
  requirePermission(store, "payment.refund", s);
  if (s.status !== "BOOKED" && s.status !== "PENDING_CARRIER_ACCEPT") {
    throw new Error("shipment_not_refundable");
  }
  if (params.fromCancelRequest && store.anchorTrips.get(s.anchorTripId)?.status !== "CANCEL_REQUESTED") {
    throw new ApiError("cancel_request_withdrawn", { detail: "The carrier withdrew this request. Nothing changed." }, 409);
  }

  const pay = store.payments.get(s.paymentId);
  if (!pay) throw new Error("payment_not_found");

  // Razorpay refunds only captured payments; an authorization nobody captures is released by Razorpay within 3 days
  // of payment (owner decision, 19 Oct 2026), so a held payment sends nothing. An ERP-preauthorized payment is
  // AUTHORIZED with no Razorpay payment or order behind it, so it is no hold and is refused as before.
  const holdOnly = pay.provider === "RAZORPAY" && pay.status === "AUTHORIZED" && Boolean(pay.razorpayPaymentId || pay.razorpayOrderId);
  if (pay.provider === "RAZORPAY") {
    if (pay.status === "CAPTURED" || (pay.status === "AUTHORIZED" && !holdOnly)) {
      if (!pay.razorpayPaymentId) {
        throw new ApiError("razorpay_payment_id_missing", { status: pay.status });
      }
      try {
        await razorpayRefundPayment(pay.razorpayPaymentId, pay.amountPaise);
      } catch (e: any) {
        throw new ApiError("razorpay_refund_failed", { detail: "Payment provider operation failed" });
      }
    } else if (pay.status !== "CREATED" && pay.status !== "FAILED" && !holdOnly) {
      throw new ApiError("payment_not_refundable", { status: pay.status });
    }
  } else if (pay.status !== "CAPTURED") {
    throw new Error("payment_not_captured");
  }

  const now = nowUtcMs();
  store.payments.set(pay.id, { ...pay, status: holdOnly ? "HOLD_RELEASED" : "REFUNDED", updatedAtUtcMs: now });

  const updated: Shipment = {
    ...s,
    status: "FAILED_CARRIER_REFUNDED",
    updatedAtUtcMs: now,
  };
  store.shipments.set(updated.id, updated);
  recordAudit(store, holdOnly ? "PAYMENT_HOLD_RELEASED" : "PAYMENT_REFUNDED", "shipment", s.id, s.status, updated.status);

  const trip = store.anchorTrips.get(s.anchorTripId);
  if (trip) {
    const reservedKg = Math.max(0, trip.reservedKg - s.weightKg);
    // Only a full trip reopens. A trip its carrier asked to cancel ends once its last booking is cancelled.
    let status: AnchorTripStatus = trip.status === "FULL" ? "OPEN" : trip.status;
    if (trip.status === "CANCEL_REQUESTED" && !tripHasBookings(store, trip.id)) status = "CANCELLED";
    store.anchorTrips.set(trip.id, { ...trip, reservedKg, status });
    if (status === "CANCELLED") recordAudit(store, "TRIP_STATUS_CHANGED", "trip", trip.id, trip.status, status);
  }
  emitIntegrationEvent(store, { eventType: "load.cancelled", shipmentId: updated.id });
  return updated;
}

/**
 * Run the next due payout batch.
 *
 * Behaviour is gated by PAYOUTS_MODE:
 *   - BOOKKEEPING (default): ledger lines are marked PAID; no money moves (MVP bookkeeping).
 *   - RAZORPAYX: a real RazorpayX payout is created per carrier (test keys in dev).
 *     Carriers missing a fund account are skipped (lines stay ACCRUED to retry next run);
 *     transfers that error are marked FAILED and their lines stay ACCRUED.
 * Each run pays every carrier for its own earliest due week, so one stuck carrier delays only itself.
 * A RazorpayX request with no clear answer is resent unchanged on the next run; a definite failure lets
 * the next run start a new request. `saveBeforePayout` (the app's persist) runs before every request.
 */
const payoutRuns = new WeakMap<Store, Promise<PayoutBatch>>();
// saveBeforePayout is required so no caller can send a payout whose record exists only in memory.
type PayoutRunParams = { nowUtcMs?: number; saveBeforePayout: () => Promise<void> };

/** The ledger line without its unresolved payout request record; a definitely failed request also counts. */
function withoutPayoutAttempt(line: LedgerLine, requestFailed = false): LedgerLine {
  const rest = { ...line };
  delete rest.payoutAttemptKey;
  delete rest.payoutAttemptFundAccountId;
  if (requestFailed) rest.payoutFailedAttempts = (line.payoutFailedAttempts ?? 0) + 1;
  return rest;
}

export async function runPayoutBatch(store: Store, params: PayoutRunParams): Promise<PayoutBatch> {
  if (!authorizationContext.getStore()?.system) requirePermission(store, "settlement.release");
  const running = payoutRuns.get(store);
  if (running) return running;
  const run = runPayoutBatchAuthorized(store, params);
  payoutRuns.set(store, run);
  try { return await run; } finally { payoutRuns.delete(store); }
}
async function runPayoutBatchAuthorized(store: Store, params: PayoutRunParams): Promise<PayoutBatch> {
  const now = params.nowUtcMs ?? Date.now();
  const provider = payoutsMode();
  const eligibleLines = [...store.ledgerLines.values()].filter(
    (l) => isActiveEntity(l) && l.status === "ACCRUED" && l.payoutBatchCutoffUtcMs <= now && paymentReady(store.shipments.get(l.shipmentId), now) && store.shipments.get(l.shipmentId)?.status === "DELIVERED"
  );
  if (eligibleLines.length === 0) {
    // Still create an empty batch for determinism in MVP.
    const empty: PayoutBatch = {
      id: id("pay"),
      cutoffUtcMs: now,
      createdAtUtcMs: now,
      totalNetToCarrierPaise: 0,
      lineIds: [],
      provider,
      transfers: [],
    };
    store.payoutBatches.set(empty.id, empty);
    return empty;
  }

  const earliestCutoff = Math.min(...eligibleLines.map((l) => l.payoutBatchCutoffUtcMs));
  const batchId = id("pay");

  // One transfer per carrier, for that carrier's earliest due week. Choosing the week per carrier,
  // not one week for everyone, stops a carrier whose payout is skipped or refused from holding up
  // every other carrier's later weeks.
  const dueLinesByCarrier = new Map<string, LedgerLine[]>();
  for (const l of eligibleLines) {
    const arr = dueLinesByCarrier.get(l.carrierId) ?? [];
    arr.push(l);
    dueLinesByCarrier.set(l.carrierId, arr);
  }
  const linesByCarrier = new Map<string, LedgerLine[]>();
  for (const [carrierId, lines] of dueLinesByCarrier) {
    const carrierCutoff = Math.min(...lines.map((l) => l.payoutBatchCutoffUtcMs));
    linesByCarrier.set(carrierId, lines.filter((l) => l.payoutBatchCutoffUtcMs === carrierCutoff));
  }

  const transfers: PayoutTransfer[] = [];
  const settledLineIds: string[] = [];

  for (const [carrierId, lines] of linesByCarrier) {
    const netToCarrierPaise = lines.reduce((sum, l) => sum + l.netToCarrierPaise, 0);
    const lineIds = lines.map((l) => l.id);

    if (provider === "BOOKKEEPING") {
      for (const l of lines) store.ledgerLines.set(l.id, { ...l, status: "PAID", paidAtUtcMs: now });
      settledLineIds.push(...lineIds);
      transfers.push({ carrierId, netToCarrierPaise, lineIds, status: "BOOKKEEPING_PAID" });
      continue;
    }

    // RAZORPAYX mode. A request that got no answer is resent exactly as it was (same lines, key and fund
    // account), so RazorpayX recognises it instead of paying twice. Lines that became due meanwhile wait.
    const unresolvedLines = [...store.ledgerLines.values()]
      .filter((l) => l.carrierId === carrierId && l.status === "ACCRUED" && l.payoutAttemptKey)
      .sort((a, b) => a.payoutBatchCutoffUtcMs - b.payoutBatchCutoffUtcMs);
    let payoutKey: string;
    let fundAccountId: string;
    let payLines: LedgerLine[];
    const isNewRequest = unresolvedLines.length === 0;
    if (!isNewRequest) {
      payoutKey = unresolvedLines[0]!.payoutAttemptKey!;
      payLines = unresolvedLines.filter((l) => l.payoutAttemptKey === payoutKey);
      fundAccountId = payLines[0]!.payoutAttemptFundAccountId ?? "";
    } else {
      // Fresh reads: while an earlier carrier's request was in flight, a request may have deactivated these.
      const freshLines = lines.map((l) => store.ledgerLines.get(l.id)!).filter((l) => isActiveEntity(l) && l.status === "ACCRUED");
      const org = store.organizations.get(carrierId);
      if (freshLines.length === 0 || (org && !isActiveEntity(org))) continue;
      const currentFundAccountId = org?.payoutFundAccountId;
      if (!currentFundAccountId) {
        transfers.push({ carrierId, netToCarrierPaise, lineIds, status: "SKIPPED_NO_FUND_ACCOUNT" });
        continue; // leave lines ACCRUED so they retry once payout setup completes
      }
      fundAccountId = currentFundAccountId;
      // Also the X-Payout-Idempotency key. Built from what the request contains rather than at random, so a restored
      // store whose week has the same lines, bank account and failure count rebuilds the key it already sent;
      // failed attempts move it on.
      const failedAttempts = Math.max(...freshLines.map((l) => l.payoutFailedAttempts ?? 0));
      const sortedLineIds = freshLines.map((l) => l.id).sort().join(",");
      payoutKey = createHash("sha256").update(`${carrierId}:${freshLines[0]!.payoutBatchCutoffUtcMs}:${sortedLineIds}:${fundAccountId}:${failedAttempts}`).digest("hex").slice(0, 36);
      payLines = freshLines.map((l) => ({ ...l, payoutAttemptKey: payoutKey, payoutAttemptFundAccountId: fundAccountId }));
      for (const l of payLines) store.ledgerLines.set(l.id, l);
    }
    const payPaise = payLines.reduce((sum, l) => sum + l.netToCarrierPaise, 0);
    const payLineIds = payLines.map((l) => l.id);

    try {
      await params.saveBeforePayout();
    } catch {
      // Not sent. A brand-new request drops its record, so the next run treats it as new; a resend keeps its
      // record, because an earlier send may have reached RazorpayX.
      if (isNewRequest) for (const lineId of payLineIds) store.ledgerLines.set(lineId, withoutPayoutAttempt(store.ledgerLines.get(lineId)!));
      transfers.push({ carrierId, netToCarrierPaise: payPaise, lineIds: payLineIds, status: "FAILED", error: "save_failed_before_payout" });
      continue;
    }
    try {
      const result = await createRazorpayPayout({ amountPaise: payPaise, fundAccountId, referenceId: payoutKey, narration: "naviG8r payout" });
      // RazorpayX's documented final failure states. Any other answer means the payout exists: processed (or
      // "completed", which this code already accepted) is PAID; anything else, including a status RazorpayX
      // may add later, is treated as in progress. A resend would only replay this saved answer.
      const settledStatuses = new Set(["processed", "completed"]);
      const inProgressStatuses = new Set(["pending", "queued", "scheduled", "processing"]);
      const failedStatuses = new Set(["failed", "rejected", "cancelled", "reversed"]);
      // Re-read after the await, so a stale copy cannot undo a change made meanwhile.
      const currentLines = payLineIds.map((lineId) => store.ledgerLines.get(lineId)!);
      if (failedStatuses.has(result.status)) {
        // A definite failure clears the record, and its count gives the next request a new key.
        for (const l of currentLines) store.ledgerLines.set(l.id, withoutPayoutAttempt(l, true));
        transfers.push({ carrierId, netToCarrierPaise: payPaise, lineIds: payLineIds, status: "FAILED", providerPayoutId: result.id, error: `payout_status_${result.status}` });
        continue;
      }
      if (!settledStatuses.has(result.status) && !inProgressStatuses.has(result.status)) {
        // The transfer does not keep the status, so this log is the only trace if it turns out to be a failure.
        // eslint-disable-next-line no-console
        console.warn("payout_status_undocumented", { carrierId, providerPayoutId: result.id, status: result.status });
      }
      // In-progress payouts are marked PAID too: they are in flight and not reversible here.
      for (const l of currentLines) store.ledgerLines.set(l.id, { ...withoutPayoutAttempt(l), status: "PAID", paidAtUtcMs: now });
      settledLineIds.push(...payLineIds);
      transfers.push({ carrierId, netToCarrierPaise: payPaise, lineIds: payLineIds, status: settledStatuses.has(result.status) ? "PAID" : "PROCESSING", providerPayoutId: result.id });
    } catch (err) {
      // RazorpayX refusing a request this store has no record of sending usually means nothing was created, so the
      // record goes and its count gives the next request a new key (a carrier can then fix their bank details).
      // After a restore it can instead be a rebuilt key whose body changed; docs/pilot-api.md says how to restore.
      // Every other error is no clear answer, including a refusal of a resend: the record stays for the next run.
      const refusedNewRequest = isNewRequest && err instanceof RazorpayxHttpError && err.status >= 400 && err.status < 500 && ![408, 409, 429].includes(err.status);
      if (refusedNewRequest) {
        for (const lineId of payLineIds) store.ledgerLines.set(lineId, withoutPayoutAttempt(store.ledgerLines.get(lineId)!, true));
      }
      // A network failure's message is only "fetch failed"; its cause says which (DNS, reset, certificate).
      const cause = (err as { cause?: { code?: string } })?.cause?.code;
      // eslint-disable-next-line no-console
      console.error("payout_request_failed", { carrierId, payoutKey, recordKept: !refusedNewRequest, reason: String((err as Error)?.message ?? err).slice(0, 300), cause });
      transfers.push({ carrierId, netToCarrierPaise: payPaise, lineIds: payLineIds, status: "FAILED", error: "payout_provider_failed" });
    }
  }

  const batch: PayoutBatch = {
    id: batchId,
    cutoffUtcMs: earliestCutoff,
    createdAtUtcMs: now,
    totalNetToCarrierPaise: transfers
      .filter((t) => t.status === "BOOKKEEPING_PAID" || t.status === "PAID" || t.status === "PROCESSING")
      .reduce((sum, t) => sum + t.netToCarrierPaise, 0),
    lineIds: settledLineIds,
    provider,
    transfers,
  };

  store.payoutBatches.set(batch.id, batch);
  recordAudit(store, "SETTLEMENT_RELEASED", "payout_batch", batch.id, "ACCRUED", "PROCESSED");
  return batch;
}


function auditAsUser(store: Store, userId: string, action: string, resourceType: string, resourceId: string, previousState?: string, newState?: string, reasonCode?: string, razorpayPaymentId?: string): void {
  const p = principalFor(store, userId);
  const existing = authorizationContext.getStore();
  authorizationContext.run({ ...existing, principal: p, requestId: existing?.requestId ?? randomUUID() }, () => recordAudit(store, action, resourceType, resourceId, previousState, newState, reasonCode, razorpayPaymentId));
}
function assertDispatchReady(store: Store, carrierId: string): void {
  const org = store.organizations.get(carrierId);
  if (!org || !isActiveEntity(org) || org.kycStatus !== "APPROVED") throw new AuthorizationError("carrier_compliance_required", 409);
}
