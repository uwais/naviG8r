// One file over 800 lines on purpose: it is the route table, one ordered chain of matches, and splitting it would hide that order.
import { dashboardList, onboardCarrier, reason as requireReasonCode, setInternalAccess } from "./dashboard.ts";
import { adminDashboardV1Html } from "./adminDashboardV1.ts";
import { opsPortalHtml } from "./opsPortal.ts";
import { StaffWriteRateLimited, staffRoutes, staffWriteLimit } from "./platformStaff.ts";
import { testCompanyRoutes } from "./testCompanyCreation.ts";
import { isTestCompany } from "./testCompanies.ts";
import { opsConsoleBetaContentSecurityPolicy, opsConsoleBetaHtml } from "./opsConsoleBeta.ts";
import { staffSignInFromEnv } from "./staffSignIn.ts";
import { assertAdminRemains, authorizationContext, AuthorizationError, resolvePrincipal, principalFor, requirePermission, acceptPod, recordAudit, compatibleRole, legacyRoles, ROLES } from "./rbac.ts";
import { guardRequest, requestContext } from "./rbacRoutes.ts";
import { carrierRejection } from "./carrierRejection.ts";
import { addEwayBillTruck, checkEwayBill, listEwayBillsForOps, removeEwayBill, saveEwayBill } from "./ewayBill.ts";
import { ewayPortalAddress, handleEwayDemoPortal, isEwayDemoPortalPath } from "./ewayDemoPortal.ts";
import { assignTrip, carrierFleet } from "./tripAssignment.ts";
import { remindShipperOfEwayBill } from "./ewayBillReminder.ts";
import { cancelTrip, listPaymentsCollectedAfterCancelForOps, listTripCancelRequestsForOps, markRefundedInRazorpay, requestTripCancel, withdrawTripCancelRequest } from "./tripCancel.ts";
import { setCarrierTransporterId } from "./carrierTransporterId.ts";
import { serializeResponse } from "./rbacResponses.ts";
import { isPodPhotoUploadPath, podPhotosRoot, type PodPhotoUpload } from "./podPhotos.ts";
import { handlePodPhotoRoute, receivePodPhotoUpload } from "./podPhotoRoutes.ts";
import http from "node:http";
import { URL } from "node:url";
import { createOtpDependencies, OtpRateLimitError, pilotOtpCooldownReuse, pilotOtpStart, pilotOtpVerify, verifyBearer, firebasePhoneExchangeVerified } from "./auth.ts";
import { verifyFirebasePhoneToken } from "./providers/firebasePhoneAuth.ts";
import { loadStoreFromDisk, saveStoreToDisk } from "./persistence.ts";
import { FixedWindowRateLimiter } from "./http/rateLimit.ts";
import { listBoard, listLoadsForOps, listMyLoads, postLoad, withdrawLoad } from "./features/loadBoard/postedLoads.ts";
import { checkRouteForPostedLoad, recordRouteForPostedLoad, tripEndsForPostedLoad } from "./features/loadBoard/routeForPostedLoad.ts";
import { markPostedLoadBooked, sweepPostedLoads } from "./features/loadBoard/postedLoadLifecycle.ts";
import { loadAlertsOn, setLoadAlerts } from "./features/loadBoard/loadAlerts.ts";
import {
  assertPushTokenEncryptionConfigured,
  pushFlagEnabled,
  registerPushDevice,
  revokePushDevice,
} from "./features/push/push.ts";
import {
  ApiError,
  acceptCarrierShipment,
  attachRazorpayOrderForShipment,
  bookShipment,
  confirmRazorpayCheckoutAuthorization,
  createCarrier,
  customerPrimaryOrgForUser,
  ensureRazorpayCapturedBeforePod,
  failCarrierAndRefund,
  grantOpsAdmin,
  grantOpsAdminFromList,
  inviteCarrierDriver,
  inviteCustomerMember,
  listCustomerOrgMembers,
  isOpsAdmin,
  listOpsAdmins,
  opsAdminPhoneKeysFromEnv,
  markPodDelivered,
  opsListPendingRelease,
  opsListUnapprovedCarriers,
  opsListRecentlyDelivered,
  opsShipmentDetail,
  releasePaymentAndDeliver,
  submitDriverPod,
  assertOpsAgent,
  customerEligibleAnchorTripsPhaseA,
  pilotLoginDriverByPhone,
  pilotGetMyAnchorTrip,
  reportAnchorTripLocation,
  getShipmentTripTracking,
  pilotMe,
  updatePilotDriverVehicle,
  pilotListMyAnchorTrips,
  pilotRatesEstimate,
  pilotListCarrierShipments,
  bookingReadyToAccept,
  pilotCarrierEarningsSummary,
  pilotSubmitPayoutSetup,
  pilotListCarrierLedger,
  pilotListCarrierPayoutBatches,
  shipmentVisibleToCarrierPilot,
  shipmentWithCarrierDisplay,
  completeAnchorTripAsPilot,
  startAnchorTripAsPilot,
  tripWithCarrierDisplay,
  tripForPublicListing,
  tripsForBookATrip,
  publishAnchorTrip,
  publishAnchorTripAsPilotDriver,
  quoteShipmentMarketplace,
  registerCustomerOrgAdmin,
  registerCustomerUser,
  registerSoloOwnerOperatorDriver,
  revokeOpsAdmin,
  opsDeleteUser,
  rollbackBooking,
  runPayoutBatch,
  shipmentVisibleToCustomerUser,
} from "./services.ts";
import { verifyRazorpayWebhookSignature, razorpayPaymentsEnabled, publicRazorpayKeyId } from "./razorpayPayments.ts";
import { findUserByPhone, normalizePhone } from "./phone.ts";
import { payoutsMode } from "./razorpayPayouts.ts";
import { applyRazorpayWebhookPayload } from "./razorpayWebhook.ts";
import { handleIntegrationPortalRoutes, handleIntegrationRoutes } from "./integrationHttp.ts";
import { setIntegrationPaymentPolicyAsStaff } from "./integrationServices.ts";
import { expireUnpaidBookings } from "./unpaidBookingExpiry.ts";
import { captureTerminalConversationWindows, captureWorkflowNotifications, CommunicationError, decideConversationEscalation, listConversationMessages, listConversationTimeline, listGroupedNotifications, listNotifications, markConversationRead, markNotificationRead, requestConversationEscalation, resolveNotificationOpenRoute, revokeConversationEscalation, sendConversationMessage, workflowSnapshot, type GroupedInboxPageReader, type TimelinePageReader } from "./notifications.ts";

class CommunicationPersistenceError extends Error {}

function restoreMap<K, V>(target: Map<K, V>, saved: ReadonlyMap<K, V>): void {
  target.clear();
  for (const [key, value] of saved) target.set(key, value);
}

/** Razorpay webhook events are a few KB; the cap applies before the signature is checked. */
async function readRawBody(req: http.IncomingMessage, maxBytes = 256 * 1024): Promise<string> {
  const chunks: Buffer[] = [];
  let byteLength = 0;
  for await (const c of req) {
    const chunk = Buffer.isBuffer(c) ? c : Buffer.from(c);
    byteLength += chunk.length;
    if (byteLength > maxBytes) throw new AuthorizationError("payload_too_large", 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function isLocalDevOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    return u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

function resolveCorsOrigin(req: http.IncomingMessage): string | null {
  const origin = header(req, "origin");
  if (!origin) return null;

  const configured = process.env.CORS_ALLOWED_ORIGINS?.trim();
  if (configured) {
    const list = configured.split(",").map((s) => s.trim()).filter(Boolean);
    if (list.includes("*")) return "*";
    if (list.includes(origin)) return origin;
    return null;
  }

  if (isLocalDevOrigin(origin)) return origin;
  if (process.env.NODE_ENV !== "production") return origin;
  return null;
}

function applyCors(req: http.IncomingMessage, res: http.ServerResponse): void {
  const allowOrigin = resolveCorsOrigin(req);
  if (allowOrigin) {
    res.setHeader("Access-Control-Allow-Origin", allowOrigin);
    if (allowOrigin !== "*") {
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
    }
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type, authorization, x-razorpay-signature, x-organization-id, x-reason-code, x-effective-actor-id");
  res.setHeader("Access-Control-Max-Age", "86400");
}

function json(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(serializeResponse(body));
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("content-length", Buffer.byteLength(data));
  res.end(data);
}

function html(res: http.ServerResponse, status: number, body: string): void {
  res.statusCode = status;
  res.setHeader("content-type", "text/html; charset=utf-8");
  res.end(body);
}

async function readJson(req: http.IncomingMessage, maxBytes = 1_048_576): Promise<any> {
  const chunks: Buffer[] = [];
  let byteLength = 0;
  for await (const c of req) {
    const chunk = Buffer.isBuffer(c) ? c : Buffer.from(c);
    byteLength += chunk.length;
    if (byteLength > maxBytes) throw new AuthorizationError("payload_too_large", 413);
    chunks.push(chunk);
  }
  if (chunks.length === 0) return null;
  const raw = Buffer.concat(chunks).toString("utf8");
  const body = JSON.parse(raw);
  const p = authorizationContext.getStore()?.principal;
  if (p && body && typeof body === "object") {
    for (const key of ["orgId", "customerOrgId"]) if (body[key] !== undefined && body[key] !== p.organizationId && !p.internal) throw new AuthorizationError("not_found", 404);
  }
  return body;
}

function header(req: http.IncomingMessage, name: string): string | null {
  const v = req.headers[name.toLowerCase()];
  if (Array.isArray(v)) return v[0] ?? null;
  return v ?? null;
}

function clientIp(req: http.IncomingMessage, trustProxy: boolean): string {
  const forwardedFor = trustProxy ? header(req, "x-forwarded-for")?.split(",")[0]?.trim() : undefined;
  return forwardedFor || req.socket.remoteAddress || "unknown";
}

function positiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0 || (raw !== undefined && raw.trim() === "")) {
    throw new Error(`${name}_invalid`);
  }
  return value;
}

function bearerToken(req: http.IncomingMessage): string | null {
  const h = header(req, "authorization");
  if (!h) return null;
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m?.[1] ?? null;
}

function requireUserId(req: http.IncomingMessage, store: ReturnType<typeof loadStoreFromDisk>): string {
  const { userId } = verifyBearer(store, bearerToken(req));
  return userId;
}

/** The public trip routes need no sign-in, so a visitor, or any sign-in that does not resolve, counts as real. */
function viewerIsTestCompany(req: http.IncomingMessage, store: ReturnType<typeof loadStoreFromDisk>): boolean {
  try {
    return isTestCompany(store, resolvePrincipal(store, requireUserId(req, store), header(req, "x-organization-id")).organizationId);
  } catch {
    return false;
  }
}

/**
 * Public marketplace JSON (customer pilot + book flow). Not treated as legacy demo;
 * stays available when NODE_ENV=production unless you remove these routes intentionally.
 */
function publicMarketplaceRouteAllowed(method: string, pathname: string): boolean {
  if (method === "GET" && pathname === "/anchor-trips") return true;
  const segs = pathname.split("/").filter(Boolean);
  if (method === "GET" && segs.length === 2 && segs[0] === "anchor-trips") return true;
  if (method === "POST" && pathname === "/shipments/quote") return true;
  if (method === "POST" && pathname === "/shipments/book") return true;
  if (method === "POST" && pathname === "/v1/payments/razorpay/webhook") return true;
  if (method === "POST" && pathname === "/v1/payments/razorpay/confirm") return true;
  if (method === "GET" && pathname === "/shipments") return true;
  if (method === "GET" && segs.length === 2 && segs[0] === "shipments") return true;
  if (method === "GET" && segs.length === 3 && segs[0] === "shipments" && segs[2] === "tracking") return true;
  if (method === "POST" && segs.length === 3 && segs[0] === "shipments" && segs[2] === "pod") return true;
  if (method === "POST" && segs.length === 3 && segs[0] === "shipments" && segs[2] === "fail-refund") return true;
  return false;
}

/**
 * Locks down unauthenticated demo/admin surfaces in production (user dumps, HTML console,
 * legacy carrier CRUD, legacy trip publish, ledger/payout toys). Set ENABLE_LEGACY_DEMO_SURFACE=1 to re-enable.
 */
function requireLegacyDemoSurface(_res: http.ServerResponse, _method: string, _pathname: string): boolean { return true; }

/** Any valid Bearer user (OTP session); listing uses org + optional bookedByPhone match. */
function requireBearerUserId(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  store: ReturnType<typeof loadStoreFromDisk>,
): string | null {
  try {
    return verifyBearer(store, bearerToken(req)).userId;
  } catch {
    json(res, 401, { error: "unauthorized" });
    return null;
  }
}

function consumePushRateLimit(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  limiter: FixedWindowRateLimiter,
  action: "registration" | "open",
  userId: string,
): boolean {
  const now = Date.now();
  const ip = req.socket.remoteAddress ?? "unknown";
  const userLimit = limiter.consume(`push:${action}:user:${userId}`, action === "registration" ? 10 : 60, 60_000, now);
  const ipLimit = limiter.consume(`push:${action}:ip:${ip}`, action === "registration" ? 30 : 120, 60_000, now);
  const blocked = !userLimit.allowed ? userLimit : !ipLimit.allowed ? ipLimit : null;
  if (!blocked) return true;
  res.setHeader("retry-after", String(blocked.retryAfterSeconds));
  json(res, 429, { error: "rate_limited" });
  return false;
}

/** Requests per signed-in user per minute to any Load Board write. Posts and routes made also have hourly caps, counted in the store. */
function consumeLoadBoardRateLimit(res: http.ServerResponse, limiter: FixedWindowRateLimiter, userId: string): boolean {
  const blocked = limiter.consume(`load-board:user:${userId}`, 30, 60_000);
  if (blocked.allowed) return true;
  res.setHeader("retry-after", String(blocked.retryAfterSeconds));
  json(res, 429, { error: "rate_limited", retryAfterMs: blocked.retryAfterSeconds * 1000 });
  return false;
}

const SIGN_UP_IP_LIMIT = 30;
const SIGN_UP_PHONE_LIMIT = 5;
const SIGN_UP_WINDOW_MS = 600_000;

/**
 * The three sign-up routes share one budget per phone number, and one per connecting address only when
 * OTP_TRUST_PROXY=1, because without it every visitor may arrive from the proxy address. Each budget has its own
 * limiter, so filling one with keys cannot push out the other.
 */
function consumeSignUpRateLimit(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  limiters: { byAddress: FixedWindowRateLimiter; byPhone: FixedWindowRateLimiter },
  trustProxy: boolean,
  phone: string,
  countryCode?: string,
): boolean {
  const now = Date.now();
  let phoneKey: string | null = null;
  try {
    phoneKey = normalizePhone(phone, countryCode).key;
  } catch {
    // The registration function returns the validation error; invalid input gets no phone budget.
  }
  const ipLimit = trustProxy
    ? limiters.byAddress.consume(`sign-up:ip:${clientIp(req, trustProxy)}`, SIGN_UP_IP_LIMIT, SIGN_UP_WINDOW_MS, now)
    : { allowed: true, retryAfterSeconds: 0 };
  const phoneLimit = ipLimit.allowed && phoneKey
    ? limiters.byPhone.consume(`sign-up:phone:${phoneKey}`, SIGN_UP_PHONE_LIMIT, SIGN_UP_WINDOW_MS, now)
    : null;
  const blocked = !ipLimit.allowed ? ipLimit : phoneLimit && !phoneLimit.allowed ? phoneLimit : null;
  if (!blocked) return true;
  res.setHeader("retry-after", String(blocked.retryAfterSeconds));
  json(res, 429, { error: "sign_up_rate_limited" });
  return false;
}

function userCanReceiveShipmentPush(store: ReturnType<typeof loadStoreFromDisk>, userId: string): boolean {
  for (const membership of store.memberships.values()) {
    if (membership.userId !== userId) continue;
    try {
      const principal = resolvePrincipal(store, userId, membership.orgId);
      if ((principal.roles.includes("SHIPPER") || principal.roles.includes("CARRIER")) && principal.permissions.includes("notification.read")) return true;
    } catch {
      // Inactive or incompatible memberships are not eligible for push registration.
    }
  }
  return false;
}

export async function createApp(options: {
  /** Test hook for simulating a failed communication persistence operation. */
  beforeCommunicationPersist?: () => Promise<void> | void;
  /** Test hook for simulating any failed Store persistence operation. */
  beforePersist?: () => Promise<void> | void;
  /** Isolated FILE path for persistence/rollback tests. */
  dataFilePath?: string;
} = {}): Promise<{
  server: http.Server;
  store: ReturnType<typeof loadStoreFromDisk>;
  persist: () => Promise<void>;
  runSerialized: <T>(operation: () => Promise<T> | T) => Promise<T>;
  dataFilePath: string | null;
}> {
  if (pushFlagEnabled("PUSH_DEVICE_REGISTRATION_ENABLED")) assertPushTokenEncryptionConfigured();
  if (pushFlagEnabled("PUSH_SENDER_ENABLED") && !process.env.FCM_SERVICE_ACCOUNT_JSON?.trim()) {
    throw new Error("PUSH_SENDER_ENABLED requires FCM_SERVICE_ACCOUNT_JSON");
  }
  const otp = createOtpDependencies();
  const staffSignIn = staffSignInFromEnv();
  const listedOpsAdminPhoneKeys = opsAdminPhoneKeysFromEnv();
  const dataFilePath = process.env.PERSISTENCE === "DB" ? null : (options.dataFilePath ?? process.env.DATA_FILE ?? "./data/store.json");
  // Beside the data file, so a test or the demo with its own data file gets its own photos folder.
  const podPhotoRoot = podPhotosRoot(dataFilePath ?? process.env.DATA_FILE ?? "./data/store.json");

  let store: ReturnType<typeof loadStoreFromDisk>;
  let rawPersist: () => Promise<void>;
  let persist: () => Promise<void>;
  let timelinePageReader: TimelinePageReader | undefined;
  let groupedInboxPageReader: GroupedInboxPageReader | undefined;
  let eventSnapshot: ReturnType<typeof workflowSnapshot>;

  if (process.env.PERSISTENCE === "DB") {
    if (!process.env.DATABASE_URL?.trim()) {
      throw new Error("PERSISTENCE=DB requires DATABASE_URL");
    }
    const db = await import("./persistenceDb.ts");
    store = await db.loadStoreFromDatabase();
    timelinePageReader = db.readTimelinePageFromDatabase;
    groupedInboxPageReader = db.readGroupedInboxPageFromDatabase;
    rawPersist = async () => {
      captureTerminalConversationWindows(store);
      captureWorkflowNotifications(store, eventSnapshot);
      await db.saveStoreToDatabase(store);
    };
  } else {
    if (process.env.NODE_ENV === "production" && pushFlagEnabled("PUSH_SENDER_ENABLED") && process.env.PUSH_ALLOW_FILE_PRODUCTION !== "1") {
      throw new Error("production_fcm_requires_db_persistence");
    }
    store = loadStoreFromDisk(dataFilePath!);
    rawPersist = async () => {
      captureTerminalConversationWindows(store);
      captureWorkflowNotifications(store, eventSnapshot);
      saveStoreToDisk(dataFilePath!, store);
    };
  }
  // Once at start as well as before each save, so a chat recorded before the acceptance rule is locked before anyone reads it.
  captureTerminalConversationWindows(store);
  eventSnapshot = workflowSnapshot(store);

  type MutationSnapshot = {
    store: ReturnType<typeof loadStoreFromDisk>;
    eventSnapshot: typeof eventSnapshot;
  };
  let activeMutationSnapshot: MutationSnapshot | null = null;
  persist = async () => {
    try {
      await options.beforePersist?.();
      await rawPersist();
    } catch (error) {
      if (activeMutationSnapshot) {
        restoreStoreSnapshot(store, activeMutationSnapshot.store);
        restoreMutableObject(eventSnapshot, activeMutationSnapshot.eventSnapshot);
      }
      throw error;
    }
  };

  let requests: Promise<unknown> = Promise.resolve();
  function runSerialized<T>(operation: () => Promise<T> | T, captureSnapshot = true): Promise<T> {
    const result = requests.then(async () => {
      const snapshot = captureSnapshot ? {
        store: structuredClone(store),
        eventSnapshot: structuredClone(eventSnapshot),
      } : null;
      activeMutationSnapshot = snapshot;
      try {
        return await operation();
      } catch (error) {
        if (snapshot) {
          restoreStoreSnapshot(store, snapshot.store);
          restoreMutableObject(eventSnapshot, snapshot.eventSnapshot);
        }
        throw error;
      } finally {
        activeMutationSnapshot = null;
      }
    });
    requests = result.then(() => undefined, () => undefined);
    return result;
  }

  // Requests are serialized below, so failed persistence can safely restore OTP state.
  async function persistOtp<T>(operation: () => T): Promise<T> {
    const challenges = new Map(store.otpChallenges);
    const sessions = new Map(store.authSessions);
    let result: T;
    let savedError: unknown;
    try {
      result = operation();
    } catch (error) {
      // These errors still changed the challenge (expired, wrong-code count, or failed), so it is saved.
      if (!(error instanceof Error) || !["otp_expired", "otp_incorrect", "otp_too_many_wrong_codes"].includes(error.message)) throw error;
      savedError = error;
    }
    try {
      await persist();
    } catch (error) {
      store.otpChallenges.clear();
      for (const [key, value] of challenges) store.otpChallenges.set(key, value);
      store.authSessions.clear();
      for (const [key, value] of sessions) store.authSessions.set(key, value);
      throw error;
    }
    if (savedError) throw savedError;
    return result!;
  }

  async function persistCommunication<T>(operation: () => T | Promise<T>): Promise<T> {
    const conversations = structuredClone(store.conversations);
    const conversationMessages = structuredClone(store.conversationMessages);
    const conversationReadStates = structuredClone(store.conversationReadStates);
    const conversationEscalationGrants = structuredClone(store.conversationEscalationGrants);
    const notifications = structuredClone(store.notifications);
    const auditEvents = structuredClone(store.auditEvents);
    const notificationSequence = store.notificationSequence;
    const previousEventSnapshot = structuredClone(eventSnapshot);

    let result: T;
    try {
      result = await operation();
    } catch (error) {
      restoreCommunicationState();
      throw error;
    }
    try {
      await options.beforeCommunicationPersist?.();
      await persist();
      return result;
    } catch (error) {
      restoreCommunicationState();
      throw new CommunicationPersistenceError(error instanceof Error ? error.message : "communication_persistence_failed");
    }

    function restoreCommunicationState(): void {
      restoreMap(store.conversations, conversations);
      restoreMap(store.conversationMessages, conversationMessages);
      restoreMap(store.conversationReadStates, conversationReadStates);
      restoreMap(store.conversationEscalationGrants, conversationEscalationGrants);
      restoreMap(store.notifications, notifications);
      restoreMap(store.auditEvents, auditEvents);
      store.notificationSequence = notificationSequence;
      Object.assign(eventSnapshot, previousEventSnapshot);
    }
  }

  const pushRateLimiter = new FixedWindowRateLimiter();
  const consumeStaffWrite = staffWriteLimit();
  const staffRoute = staffRoutes(consumeStaffWrite);
  const testCompanyRoute = testCompanyRoutes(consumeStaffWrite);
  const loadBoardRateLimiter = new FixedWindowRateLimiter();
  const signUpRateLimiters = { byAddress: new FixedWindowRateLimiter(10_000), byPhone: new FixedWindowRateLimiter(10_000) };
  const firebaseExchangeIpLimit = positiveIntegerEnv("FIREBASE_EXCHANGE_IP_LIMIT", 30);
  const firebaseExchangeIdentityLimit = positiveIntegerEnv("FIREBASE_EXCHANGE_IDENTITY_LIMIT", 10);
  const firebaseExchangeWindowMs = positiveIntegerEnv("FIREBASE_EXCHANGE_WINDOW_MS", 600_000);
  const firebaseExchangeIpRateLimiter = new FixedWindowRateLimiter();
  const firebaseExchangeIdentityRateLimiter = new FixedWindowRateLimiter();

  async function handleFirebaseExchange(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://localhost");
      applyCors(req, res);
      guardRequest(req, store, url);
      if (method !== "POST") return json(res, 404, { error: "not_found" });

      // Without OTP_TRUST_PROXY every visitor may arrive from the proxy address, so this budget would be shared
      // by everyone; only the per-identity limit below applies then, as for the other sign-in routes.
      const ipLimit = otp.trustProxy
        ? firebaseExchangeIpRateLimiter.consume(`firebase-exchange:ip:${clientIp(req, otp.trustProxy)}`, firebaseExchangeIpLimit, firebaseExchangeWindowMs)
        : { allowed: true, retryAfterSeconds: 0 };
      if (!ipLimit.allowed) {
        res.setHeader("retry-after", String(ipLimit.retryAfterSeconds));
        return json(res, 429, { error: "firebase_exchange_rate_limited" });
      }

      const body = await readJson(req, 16 * 1024);
      const verified = await verifyFirebasePhoneToken(String(body?.idToken ?? body?.token ?? ""));
      const claims = verified.claims;
      const identityLimit = firebaseExchangeIdentityRateLimiter.consume(
        `firebase-exchange:uid:${claims.uid}`,
        firebaseExchangeIdentityLimit,
        firebaseExchangeWindowMs,
      );
      if (!identityLimit.allowed) {
        res.setHeader("retry-after", String(identityLimit.retryAfterSeconds));
        return json(res, 429, { error: "firebase_exchange_rate_limited" });
      }

      const exchanged = await runSerialized(async () => {
        const out = firebasePhoneExchangeVerified(store, claims, verified.exchangeKey);
        const madeAdmin = grantOpsAdminFromList(store, out.user.id, listedOpsAdminPhoneKeys);
        if (out.stateChanged || madeAdmin) await persist();
        return out;
      });
      const { stateChanged: _stateChanged, ...out } = exchanged;
      return json(res, 200, { ...out, isOpsAdmin: isOpsAdmin(store, out.user.id) });
    } catch (e: any) {
      if (e instanceof AuthorizationError) return json(res, e.status, { error: e.message });
      if (e instanceof OtpRateLimitError) {
        res.setHeader("retry-after", String(Math.max(1, Math.ceil(e.retryAfterMs / 1000))));
        return json(res, 429, { error: "otp_rate_limited", retryAfterMs: e.retryAfterMs });
      }
      if (e instanceof ApiError) {
        const status = e.httpStatus ?? 400;
        return json(res, status, { error: e.message });
      }
      const msg = String(e?.message ?? "bad_request");
      if (msg === "account_inactive") return json(res, 403, { error: msg });
      return json(res, 400, { error: msg });
    }
  }

  const server = http.createServer((req, res) => {
    // The practice portal takes form bodies from anyone and never touches the store. Served outside the
    // queue, a sender that trickles its body in cannot hold up every other request.
    let portalUrl: URL | null = null;
    try { portalUrl = new URL(req.url ?? "/", "http://localhost"); } catch { portalUrl = null; }
    if (portalUrl && isEwayDemoPortalPath(portalUrl.pathname)) {
      handleEwayDemoPortal(req, res, portalUrl).catch(() => { if (!res.headersSent) json(res, 500, { error: "internal_error" }); else res.destroy(); });
      return;
    }
    const method = req.method ?? "GET";
    const urlPath = (req.url ?? "/").split("?", 1)[0];
    if (method === "POST" && urlPath === "/v1/auth/firebase/exchange") {
      void authorizationContext.run(requestContext(), () => handleFirebaseExchange(req, res))
        .catch(() => { if (!res.headersSent) json(res, 500, { error: "internal_error" }); else res.end(); });
      return;
    }
    const capturesState = !["GET", "HEAD", "OPTIONS"].includes(method) || /\/conversation\/(?:timeline|messages)$/.test(urlPath);
    const handleRequest = (podPhotoUpload: PodPhotoUpload | null) => runSerialized(() => authorizationContext.run(requestContext(), async () => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://localhost");

      applyCors(req, res);
      guardRequest(req, store, url);
      if (method === "OPTIONS") {
        res.statusCode = 204;
        res.end();
        return;
      }
      // Every route that reads trip space or bookings sees unpaid bookings past their window as closed.
      expireUnpaidBookings(store);
      // The Load Board's sweep after it, so a load whose booking just closed is back on the board in the same request.
      if (sweepPostedLoads(store) > 0) await persist();

      if (method === "GET" && ["/admin/v1", "/ops/v1"].includes(url.pathname)) return html(res, 200, adminDashboardV1Html(url.pathname === "/ops/v1", staffSignIn));
      if (method === "GET" && ["/admin/v2", "/ops/v2"].includes(url.pathname)) return html(res, 200, opsPortalHtml({ operations: url.pathname === "/ops/v2", signIn: staffSignIn }));
      if (method === "GET" && /^\/v1\/ops\/dashboard\/[^/]+$/.test(url.pathname)) return json(res, 200, dashboardList(store, url.pathname.split("/")[4]!, url.searchParams));
      if (method === "POST" && url.pathname === "/v1/ops/carrier-organizations") {
        const out = onboardCarrier(store, await readJson(req)); await persist(); return json(res, out.created ? 201 : 200, out);
      }
      if (method === "POST" && url.pathname === "/v1/ops/dashboard-access") {
        requirePermission(store, "user.role_manage");
        const out = setInternalAccess(store, await readJson(req), consumeStaffWrite); await persist(); return json(res, 200, out);
      }
      const staffReply = await staffRoute(store, method, url.pathname, () => readJson(req)) ?? await testCompanyRoute(store, method, url.pathname, () => readJson(req));
      if (staffReply) { if (method !== "GET") await persist(); return json(res, staffReply.status, staffReply.body); }

      if (method === "GET" && url.pathname === "/health") {
        return json(res, 200, {
          ok: true,
          persistence: process.env.PERSISTENCE === "DB" ? "db" : "file",
          paymentProvider: razorpayPaymentsEnabled() ? "razorpay" : "mock",
          release: process.env.RELEASE_SHA ?? "unknown",
        });
      }

      if (method === "PUT" && url.pathname === "/v1/me/push-devices") {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        if (!consumePushRateLimit(req, res, pushRateLimiter, "registration", userId)) return;
        if (!pushFlagEnabled("PUSH_DEVICE_REGISTRATION_ENABLED")) return json(res, 503, { error: "push_registration_disabled" });
        if (!userCanReceiveShipmentPush(store, userId)) return json(res, 403, { error: "forbidden" });
        const body = await readJson(req, 8 * 1024);
        if (!body || typeof body !== "object" || typeof body.installationId !== "string" || body.installationId.length < 16 || body.installationId.length > 128 ||
            typeof body.token !== "string" || body.token.length < 20 || body.token.length > 4096 || body.consented !== true ||
            body.permissionGranted !== true || body.channelEnabled !== true) {
          return json(res, 400, { error: "invalid_push_registration" });
        }
        try {
          const device = registerPushDevice(store, {
            userId,
            installationId: body.installationId,
            token: body.token,
            consented: body.consented,
            permissionGranted: body.permissionGranted,
            channelEnabled: body.channelEnabled,
          });
          await persist();
          return json(res, 200, { deviceId: device.id, ownershipGeneration: device.ownershipGeneration, environment: device.environment });
        } catch (error) {
          const code = String((error as Error)?.message ?? "push_registration_failed");
          if (code === "push_token_encryption_not_configured" || code === "push_token_encryption_key_invalid") return json(res, 503, { error: "push_registration_unavailable" });
          if (code === "push_device_limit_reached" || code === "push_token_already_registered") return json(res, 409, { error: code });
          throw error;
        }
      }

      const pushDeviceRevokeRoute = method === "DELETE" ? /^\/v1\/me\/push-devices\/([^/]+)$/.exec(url.pathname) : null;
      if (pushDeviceRevokeRoute) {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        if (!consumePushRateLimit(req, res, pushRateLimiter, "registration", userId)) return;
        const deviceId = decodeURIComponent(pushDeviceRevokeRoute[1]!);
        if (deviceId.length > 128) return json(res, 400, { error: "invalid_push_device" });
        const body = await readJson(req, 8 * 1024);
        if (!Number.isSafeInteger(body?.ownershipGeneration) || body.ownershipGeneration < 1) return json(res, 400, { error: "invalid_push_device" });
        const revoked = revokePushDevice(store, { userId, deviceId, ownershipGeneration: body.ownershipGeneration });
        await persist();
        return json(res, 200, { revoked });
      }

      const notificationOpenRoute = method === "POST" ? /^\/v1\/notifications\/([^/]+)\/open$/.exec(url.pathname) : null;
      if (notificationOpenRoute) {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        if (!consumePushRateLimit(req, res, pushRateLimiter, "open", userId)) return;
        const notificationId = decodeURIComponent(notificationOpenRoute[1]!);
        if (notificationId.length > 128) return json(res, 404, { error: "notification_not_found" });
        return json(res, 200, resolveNotificationOpenRoute(store, notificationId, userId));
      }

      if (method === "GET" && url.pathname === "/v1/notifications") {
        const page = listNotifications(store, Number(url.searchParams.get("limit") ?? 30), url.searchParams.get("before") ?? undefined);
        return json(res, 200, page);
      }
      if (method === "GET" && url.pathname === "/v1/notifications/shipments") {
        const page = await listGroupedNotifications(store, Number(url.searchParams.get("limit") ?? 30), url.searchParams.get("before") ?? undefined, groupedInboxPageReader);
        return json(res, 200, page);
      }
      if (method === "PATCH" && /^\/v1\/notifications\/[^/]+\/read$/.test(url.pathname)) {
        const notificationId = url.pathname.split("/")[3] ?? "";
        const notification = await persistCommunication(() => markNotificationRead(store, notificationId));
        return json(res, 200, { notification });
      }
      const conversationRoute = /^\/v1\/shipments\/([^/]+)\/conversation\/messages$/.exec(url.pathname);
      const timelineRoute = /^\/v1\/shipments\/([^/]+)\/conversation\/timeline$/.exec(url.pathname);
      if (timelineRoute && method === "GET") {
        const timeline = await persistCommunication(() => listConversationTimeline(store, timelineRoute[1]!, Number(url.searchParams.get("limit") ?? 50), url.searchParams.get("before") ?? undefined, timelinePageReader));
        return json(res, 200, timeline);
      }
      const conversationReadRoute = /^\/v1\/shipments\/([^/]+)\/conversation\/read$/.exec(url.pathname);
      if (conversationReadRoute && method === "POST") {
        const body = await readJson(req);
        const result = await persistCommunication(() => markConversationRead(store, conversationReadRoute[1]!, body?.readWatermark));
        return json(res, 200, result);
      }
      if (conversationRoute && method === "GET") {
        const messages = await persistCommunication(() => listConversationMessages(store, conversationRoute[1]!, Number(url.searchParams.get("limit") ?? 50), url.searchParams.has("beforeSequence") ? Number(url.searchParams.get("beforeSequence")) : undefined));
        return json(res, 200, messages);
      }
      if (conversationRoute && method === "POST") {
        const body = await readJson(req);
        const result = await persistCommunication(() => sendConversationMessage(store, conversationRoute[1]!, { body: String(body?.body ?? ""), clientRequestId: String(body?.clientRequestId ?? "") }));
        return json(res, result.created ? 201 : 200, result);
      }
      const escalationRoute = /^\/v1\/shipments\/([^/]+)\/conversation\/escalations$/.exec(url.pathname);
      if (escalationRoute && method === "POST") {
        const body = await readJson(req);
        const grant = await persistCommunication(() => requestConversationEscalation(store, escalationRoute[1]!, {
          granteeUserId: String(body?.granteeUserId ?? ""), reason: String(body?.reason ?? ""),
          canRead: body?.canRead === true, canSend: body?.canSend === true, expiresAtUtcMs: Number(body?.expiresAtUtcMs),
        }));
        return json(res, 201, { grant });
      }
      const grantDecision = /^\/v1\/conversation-escalations\/([^/]+)\/(approve|deny)$/.exec(url.pathname);
      if (grantDecision && method === "POST") {
        const grant = await persistCommunication(() => decideConversationEscalation(store, grantDecision[1]!, grantDecision[2] === "approve"));
        return json(res, 200, { grant });
      }
      const grantRevocation = /^\/v1\/conversation-escalations\/([^/]+)\/revoke$/.exec(url.pathname);
      if (grantRevocation && method === "POST") {
        const grant = await persistCommunication(() => revokeConversationEscalation(store, grantRevocation[1]!));
        return json(res, 200, { grant });
      }

      if (method === "POST" && url.pathname === "/v1/payments/razorpay/webhook") {
        const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
        if (!secret) {
          return json(res, 503, { error: "webhook_secret_not_configured" });
        }
        const raw = await readRawBody(req);
        const sig = header(req, "x-razorpay-signature");
        if (!verifyRazorpayWebhookSignature(raw, sig ?? undefined, secret)) {
          return json(res, 401, { error: "invalid_webhook_signature" });
        }
        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          return json(res, 400, { error: "invalid_json" });
        }
        applyRazorpayWebhookPayload(store, parsed);
        await persist();
        return json(res, 200, { ok: true });
      }

      if (method === "POST" && url.pathname === "/v1/payments/razorpay/confirm") {
        if (!razorpayPaymentsEnabled()) {
          return json(res, 503, { error: "razorpay_not_enabled" });
        }
        const body = await readJson(req);
        const shipmentId = String(body?.shipmentId ?? "");
        const shipment = store.shipments.get(shipmentId);
        if (!shipment) throw new AuthorizationError("not_found", 404);
        requirePermission(store, "payment.checkout", shipment);
        const razorpayOrderId = String(body?.razorpayOrderId ?? "");
        const razorpayPaymentId = String(body?.razorpayPaymentId ?? "");
        const razorpaySignature = String(body?.razorpaySignature ?? "");
        if (!shipmentId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
          return json(res, 400, { error: "missing_confirm_fields" });
        }
        try {
          const out = confirmRazorpayCheckoutAuthorization(store, {
            shipmentId,
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature,
          });
          await persist();
          return json(res, 200, out);
        } catch (e: any) {
          if (e instanceof ApiError) {
            // The booking was closed and the late payment id kept; both must be saved.
            if (e.message === "booking_expired_unpaid") await persist();
            const status = e.httpStatus ?? 400;
            return json(res, status, { error: e.message, ...(e.message.includes("provider") || e.message.includes("razorpay") ? {} : e.extra) } as Record<string, unknown>);
          }
          const msg = String(e?.message ?? "");
          if (msg === "shipment_not_found") return json(res, 404, { error: msg });
          if (msg === "not_razorpay_shipment") return json(res, 400, { error: msg });
          throw e;
        }
      }

      if (method === "POST" && url.pathname === "/v1/roles") {
        requirePermission(store, "user.role_manage");
        const body = await readJson(req);
        const key = `${body?.userId}:${body?.orgId}`;
        const m = store.memberships.get(key), org = store.organizations.get(String(body?.orgId));
        if (!m || !org || m.inactiveAtUtcMs != null || org.inactiveAtUtcMs != null) throw new AuthorizationError("not_found", 404);
        if (!Array.isArray(body.roles) || body.roles.some((r: string) => !ROLES.includes(r as never) || !compatibleRole(r, org))) throw new AuthorizationError("invalid_role", 400);
        if (org.kind === "PLATFORM") requireReasonCode();
        const before = store.membershipRoles.get(key) ?? legacyRoles(m, org);
        const roles = [...new Set<string>(body.roles)] as import("./rbac.ts").Role[];
        assertAdminRemains(store, m.userId, org.id, roles);
        // Counted only once the change is known to be valid, so refused requests use up none of the shared writes.
        if (org.kind === "PLATFORM") consumeStaffWrite();
        store.membershipRoles.set(key, roles);
        for (const role of before.filter(r => !roles.includes(r))) recordAudit(store, "ROLE_REMOVED", "membership", key, role, "REMOVED");
        for (const role of roles.filter(r => !before.includes(r))) recordAudit(store, "ROLE_ASSIGNED", "membership", key, "ABSENT", role);
        await persist();
        return json(res, 200, { userId: m.userId, orgId: m.orgId, roles });
      }
      if (method === "POST" && /^\/v1\/organizations\/[^/]+\/kyc$/.test(url.pathname)) {
        const p = requirePermission(store, "kyc.verify");
        const orgId = url.pathname.split("/")[3]!;
        const org = store.organizations.get(orgId);
        if (!org || org.inactiveAtUtcMs != null) throw new AuthorizationError("not_found", 404);
        if (store.memberships.has(`${p.userId}:${orgId}`)) throw new AuthorizationError("self_verification_forbidden");
        const body = await readJson(req);
        if (!["APPROVED", "REJECTED"].includes(body?.status) || !authorizationContext.getStore()?.reason) throw new AuthorizationError("verification_status_and_reason_required", 400);
        store.organizations.set(orgId, { ...org, kycStatus: body.status });
        recordAudit(store, "COMPLIANCE_STATUS_CHANGED", "organization", orgId, org.kycStatus, body.status);
        await persist();
        return json(res, 200, { org: store.organizations.get(orgId) });
      }
      if (method === "PUT" && /^\/v1\/ops\/organizations\/[^/]+\/integration-payment-policy$/.test(url.pathname)) {
        const p = requirePermission(store, "directory.read");
        if (!/^[A-Z][A-Z0-9_]{2,63}$/.test(authorizationContext.getStore()?.reason ?? "")) throw new AuthorizationError("reason_required", 400);
        const body = await readJson(req);
        const conn = setIntegrationPaymentPolicyAsStaff(store, url.pathname.split("/")[4]!, String(body?.paymentPolicy ?? "") as never, p.userId);
        await persist();
        return json(res, 200, { connection: { id: conn.id, orgId: conn.orgId, paymentPolicy: conn.paymentPolicy } });
      }
      if (method === "GET" && url.pathname === "/v1/audit") {
        const p = requirePermission(store, "audit.read");
        const financial = new Set(["PAYMENT_CAPTURED", "PAYMENT_REFUNDED", "PAYMENT_HOLD_RELEASED", "PAYMENT_AFTER_CANCEL", "PAYMENT_MARKED_REFUNDED", "SETTLEMENT_RELEASED"]);
        const events = [...store.auditEvents.values()].filter(e => p.internal ?
          ((p.roles.includes("ADMIN") && ["ROLE_ASSIGNED", "ROLE_REMOVED", "USER_DEACTIVATED", "STAFF_USER_CREATED", "TEST_COMPANY_CREATED"].includes(e.action)) || (p.roles.includes("FINANCE") && financial.has(e.action)) || (p.roles.includes("OPS") && !financial.has(e.action) && !e.action.startsWith("ROLE_"))) : e.actorOrganizationId === p.organizationId && e.actorUserId === p.userId);
        return json(res, 200, { events });
      }

      // --- v1 auth (pilot OTP + bearer token) ---
      if (method === "POST" && url.pathname === "/v1/auth/otp/start") {
        otp.consumeIpStart(clientIp(req, otp.trustProxy));
        const body = await readJson(req);
        const phone = String(body?.phone ?? "");
        const countryCode = body?.countryCode == null ? undefined : String(body.countryCode);
        const reused = pilotOtpCooldownReuse(store, { phone, countryCode }, otp);
        if (reused) return json(res, 200, reused);
        const out = await persistOtp(() => pilotOtpStart(store, { phone, countryCode }, otp));
        return json(res, 200, out);
      }

      if (method === "POST" && url.pathname === "/v1/auth/otp/verify") {
        // Without OTP_TRUST_PROXY every visitor may arrive from the proxy address, so only the per-code limit applies.
        if (otp.trustProxy) otp.consumeIpVerify(clientIp(req, otp.trustProxy));
        const body = await readJson(req);
        const out = await persistOtp(() => {
          const verified = pilotOtpVerify(store, {
            phone: String(body?.phone ?? ""),
            countryCode: body?.countryCode == null ? undefined : String(body.countryCode),
            challengeId: String(body?.challengeId ?? ""),
            code: String(body?.code ?? ""),
          }, otp);
          grantOpsAdminFromList(store, verified.user.id, listedOpsAdminPhoneKeys);
          return verified;
        });
        return json(res, 200, { ...out, isOpsAdmin: isOpsAdmin(store, out.user.id) });
      }

      if (method === "GET" && url.pathname === "/v1/auth/me") {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        const user = store.users.get(userId);
        if (!user) return json(res, 404, { error: "user_not_found" });
        const memberships = [...store.memberships.values()].filter(m => m.userId === userId && m.inactiveAtUtcMs == null && store.organizations.get(m.orgId)?.inactiveAtUtcMs == null);
        const organizations = memberships.flatMap(m => {
          const org = store.organizations.get(m.orgId);
          return org ? [{ ...org, ...carrierRejection(store, org, m) }] : [];
        });
        let principal;
        try { principal = resolvePrincipal(store, userId, header(req, "x-organization-id")); } catch (error) { if (header(req, "x-organization-id")) throw error; }
        return json(res, 200, { user, memberships, organizations, principal, isOpsAdmin: principal?.roles.includes("ADMIN") ?? false });
      }

      // --- v1 ops-admins management (DB-backed grants) ---
      if (method === "GET" && url.pathname === "/v1/ops-admins") {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        requirePermission(store, "user.role_manage");
        return json(res, 200, { opsAdmins: listOpsAdmins(store) });
      }

      if (method === "POST" && url.pathname === "/v1/ops-admins") {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        requirePermission(store, "user.role_manage");
        requireReasonCode();
        const body = await readJson(req);
        const entry = grantOpsAdmin(store, {
          phone: String(body?.phone ?? ""),
          countryCode: body?.countryCode == null ? undefined : String(body.countryCode),
        }, consumeStaffWrite);
        await persist();
        return json(res, 201, { opsAdmin: entry });
      }

      if (method === "DELETE" && url.pathname.startsWith("/v1/ops-admins/")) {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        requirePermission(store, "user.role_manage");
        requireReasonCode();
        const phone = decodeURIComponent(url.pathname.split("/")[3] ?? "");
        const out = revokeOpsAdmin(store, {
          phone,
          countryCode: url.searchParams.get("countryCode") ?? undefined,
          actingUserId: userId,
        }, consumeStaffWrite);
        await persist();
        return json(res, 200, out);
      }

      if (method === "DELETE" && (url.pathname === "/v1/ops/users" || url.pathname.startsWith("/v1/ops/users/"))) {
        const actingUserId = requireBearerUserId(req, res, store);
        if (!actingUserId) return;
        try {
          requirePermission(store, "user.role_manage");
        } catch {
          return json(res, 403, { error: "forbidden" });
        }
        const force =
          url.searchParams.get("force") === "1" ||
          url.searchParams.get("force") === "true";
        let targetUserId = "";
        if (url.pathname.startsWith("/v1/ops/users/")) {
          const rest = url.pathname.slice("/v1/ops/users/".length);
          targetUserId = decodeURIComponent(rest.split("/")[0] ?? "").trim();
        }
        if (!targetUserId) {
          const phoneRaw = String(url.searchParams.get("phone") ?? "").trim();
          if (!phoneRaw) {
            return json(res, 400, {
              error: "invalid_userId",
              detail: "Pass /v1/ops/users/:userId or ?phone=",
            });
          }
          const found = findUserByPhone(
            store,
            phoneRaw,
            url.searchParams.get("countryCode") ?? undefined,
          );
          if (!found) return json(res, 404, { error: "user_not_found" });
          targetUserId = found.id;
        }
        const out = opsDeleteUser(store, { actingUserId, userId: targetUserId, force });
        await persist();
        return json(res, 200, out);
      }

      // --- v1 pilot API resources (Flutter Driver app first) ---
      if (method === "POST" && url.pathname === "/v1/pilot/driver/register") {
        const body = await readJson(req);
        if (!consumeSignUpRateLimit(req, res, signUpRateLimiters, otp.trustProxy, String(body?.phone ?? ""), body?.countryCode == null ? undefined : String(body.countryCode))) return;
        const out = registerSoloOwnerOperatorDriver(store, {
          fullName: String(body?.fullName ?? ""),
          phone: String(body?.phone ?? ""),
          countryCode: body?.countryCode == null ? undefined : String(body.countryCode),
          orgDisplayName: String(body?.orgDisplayName ?? ""),
          vehicleRegistrationNumber: String(body?.vehicleRegistrationNumber ?? ""),
          vehicleClass: body?.vehicleClass,
          vehicleCapacityKg: Number(body?.vehicleCapacityKg ?? 0),
          transporterId: body?.transporterId,
        });
        await persist();
        return json(res, 201, out);
      }

      if (method === "POST" && url.pathname === "/v1/pilot/driver/login") {
        if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
        const body = await readJson(req);
        const out = pilotLoginDriverByPhone(
          store,
          String(body?.phone ?? ""),
          body?.countryCode == null ? undefined : String(body.countryCode),
        );
        return json(res, 200, out);
      }

      if (method === "GET" && url.pathname === "/v1/pilot/me") {
        const userId = requireUserId(req, store);
        const out = pilotMe(store, userId);
        return json(res, 200, { ...out, principal: principalFor(store, userId) });
      }

      if (method === "PATCH" && url.pathname === "/v1/pilot/me/vehicle") {
        const userId = requireUserId(req, store);
        const body = await readJson(req);
        const out = updatePilotDriverVehicle(store, userId, {
          vehicleRegistrationNumber:
            body?.vehicleRegistrationNumber !== undefined
              ? String(body.vehicleRegistrationNumber)
              : undefined,
          vehicleClass: body?.vehicleClass,
          vehicleCapacityKg:
            body?.vehicleCapacityKg !== undefined ? Number(body.vehicleCapacityKg) : undefined,
        });
        await persist();
        return json(res, 200, out);
      }

      if (method === "GET" && url.pathname === "/v1/pilot/anchor-trips") {
        const userId = requireUserId(req, store);
        const trips = pilotListMyAnchorTrips(store, userId).map((t) => tripWithCarrierDisplay(store, t));
        return json(res, 200, { trips });
      }

      if (method === "POST" && url.pathname.endsWith("/location")) {
        const parts = url.pathname.split("/").filter(Boolean);
        if (parts.length === 5 && parts[0] === "v1" && parts[1] === "pilot" && parts[2] === "anchor-trips") {
          const userId = requireUserId(req, store);
          const tripId = parts[3] ?? "";
          const body = await readJson(req);
          const trip = reportAnchorTripLocation(store, userId, tripId, {
            lat: Number(body?.lat),
            lng: Number(body?.lng),
            recordedAtUtcMs: body?.recordedAtUtcMs != null ? Number(body.recordedAtUtcMs) : undefined,
            accuracyM: body?.accuracyM != null ? Number(body.accuracyM) : undefined,
            speedMps: body?.speedMps != null ? Number(body.speedMps) : undefined,
            headingDeg: body?.headingDeg != null ? Number(body.headingDeg) : undefined,
          });
          await persist();
          return json(res, 200, { trip });
        }
      }

      if (method === "GET" && url.pathname.startsWith("/v1/pilot/anchor-trips/")) {
        const parts = url.pathname.split("/").filter(Boolean);
        if (parts.length === 4 && parts[0] === "v1" && parts[1] === "pilot" && parts[2] === "anchor-trips") {
          const userId = requireUserId(req, store);
          const tripId = parts[3] ?? "";
          const trip = tripWithCarrierDisplay(store, pilotGetMyAnchorTrip(store, userId, tripId));
          return json(res, 200, { trip });
        }
      }

      if (method === "POST" && url.pathname.endsWith("/start")) {
        const parts = url.pathname.split("/").filter(Boolean);
        if (parts.length === 5 && parts[0] === "v1" && parts[1] === "pilot" && parts[2] === "anchor-trips") {
          const userId = requireUserId(req, store);
          const tripId = parts[3] ?? "";
          try {
            const trip = startAnchorTripAsPilot(store, { userId, tripId });
            await persist();
            return json(res, 200, { trip: tripWithCarrierDisplay(store, trip) });
          } catch (e) {
            if (e instanceof ApiError) {
              const status = e.httpStatus ?? 400;
              return json(res, status, { error: e.message, ...(e.message.includes("provider") || e.message.includes("razorpay") ? {} : e.extra) } as Record<string, unknown>);
            }
            throw e;
          }
        }
      }

      if (method === "POST" && url.pathname.endsWith("/complete")) {
        const parts = url.pathname.split("/").filter(Boolean);
        if (
          parts.length === 5 &&
          parts[0] === "v1" &&
          parts[1] === "pilot" &&
          parts[2] === "anchor-trips" &&
          parts[4] === "complete"
        ) {
          const userId = requireUserId(req, store);
          const tripId = parts[3] ?? "";
          try {
            const trip = completeAnchorTripAsPilot(store, { userId, tripId });
            await persist();
            return json(res, 200, { trip: tripWithCarrierDisplay(store, trip) });
          } catch (e) {
            if (e instanceof ApiError) {
              const status = e.httpStatus ?? 400;
              return json(res, status, { error: e.message, ...(e.message.includes("provider") || e.message.includes("razorpay") ? {} : e.extra) } as Record<string, unknown>);
            }
            throw e;
          }
        }
      }

      // The Load Board (features/loadBoard). Making a route for a load is the route form below, with postedLoadId.
      if (method === "POST" && url.pathname === "/v1/posted-loads") {
        if (!consumeLoadBoardRateLimit(res, loadBoardRateLimiter, principalFor(store).userId)) return;
        const load = postLoad(store, await readJson(req, 8 * 1024));
        await persist();
        return json(res, 201, { load });
      }
      if (method === "GET" && url.pathname === "/v1/posted-loads") return json(res, 200, { loads: listMyLoads(store) });
      const withdrawLoadRoute = method === "POST" ? /^\/v1\/posted-loads\/([^/]+)\/withdraw$/.exec(url.pathname) : null;
      if (withdrawLoadRoute) {
        if (!consumeLoadBoardRateLimit(res, loadBoardRateLimiter, principalFor(store).userId)) return;
        const load = withdrawLoad(store, withdrawLoadRoute[1]!);
        await persist();
        return json(res, 200, { load });
      }
      if (method === "GET" && url.pathname === "/v1/load-board") return json(res, 200, { loads: listBoard(store) });
      if ((method === "GET" || method === "PATCH") && url.pathname === "/v1/me/settings") {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        if (method === "PATCH") {
          if (!consumeLoadBoardRateLimit(res, loadBoardRateLimiter, userId)) return;
          const body = await readJson(req, 8 * 1024);
          if (typeof body?.loadAlerts !== "boolean") return json(res, 400, { error: "invalid_settings" });
          setLoadAlerts(store, userId, body.loadAlerts);
          await persist();
        }
        return json(res, 200, { loadAlerts: loadAlertsOn(store, userId) });
      }
      if (method === "GET" && url.pathname === "/ops/posted-loads") return json(res, 200, { loads: listLoadsForOps(store) });

      if (method === "POST" && url.pathname === "/v1/pilot/anchor-trips") {
        const body = await readJson(req);
        const userId = requireUserId(req, store);
        const route = {
          userId,
          orgId: String(body?.orgId ?? ""),
          originCity: String(body?.originCity ?? ""),
          destCity: String(body?.destCity ?? ""),
          origin: body?.origin,
          destination: body?.destination,
          windowStart: String(body?.windowStart ?? ""),
          windowEnd: String(body?.windowEnd ?? ""),
          vehicleClass: body?.vehicleClass,
          capacityKg: Number(body?.capacityKg ?? 0),
        };
        const forPostedLoad = body?.postedLoadId != null;
        if (forPostedLoad && !consumeLoadBoardRateLimit(res, loadBoardRateLimiter, userId)) return;
        const postedLoad = forPostedLoad ? checkRouteForPostedLoad(store, body.postedLoadId, route) : undefined;
        const trip = publishAnchorTripAsPilotDriver(store, postedLoad ? { ...route, ...tripEndsForPostedLoad(postedLoad) } : route);
        if (postedLoad) recordRouteForPostedLoad(store, postedLoad, trip, userId);
        await persist();
        return json(res, 201, { trip: tripWithCarrierDisplay(store, trip) });
      }

      if (method === "POST" && /^\/v1\/pilot\/anchor-trips\/[^/]+\/assignment$/.test(url.pathname)) {
        const out = assignTrip(store, url.pathname.split("/")[4]!, (await readJson(req, 8 * 1024)) ?? {});
        await persist();
        return json(res, 200, out);
      }
      if (method === "POST" && /^\/v1\/pilot\/anchor-trips\/[^/]+\/shipments\/[^/]+\/eway-bill-reminder$/.test(url.pathname)) {
        const parts = url.pathname.split("/");
        const out = remindShipperOfEwayBill(store, parts[4]!, parts[6]!);
        // Saved even when nothing was sent: an out-of-date reminder may have been marked read.
        await persist();
        return json(res, 200, out);
      }
      if (method === "POST" && /^\/v1\/pilot\/anchor-trips\/[^/]+\/cancel$/.test(url.pathname)) {
        const out = cancelTrip(store, url.pathname.split("/")[4]!);
        await persist();
        return json(res, 200, out);
      }
      if (method === "POST" && /^\/v1\/pilot\/anchor-trips\/[^/]+\/cancel-request$/.test(url.pathname)) {
        const out = requestTripCancel(store, url.pathname.split("/")[4]!, (await readJson(req, 8 * 1024)) ?? {});
        await persist();
        return json(res, 200, out);
      }
      if (method === "POST" && /^\/v1\/pilot\/anchor-trips\/[^/]+\/cancel-request\/withdraw$/.test(url.pathname)) {
        const out = withdrawTripCancelRequest(store, url.pathname.split("/")[4]!);
        await persist();
        return json(res, 200, out);
      }
      if (method === "GET" && url.pathname === "/v1/pilot/carrier/fleet") return json(res, 200, carrierFleet(store));
      if (method === "PATCH" && url.pathname === "/v1/pilot/carrier/transporter-id") {
        const org = setCarrierTransporterId(store, (await readJson(req, 8 * 1024)) ?? {});
        await persist();
        return json(res, 200, { org });
      }

      if (method === "POST" && url.pathname === "/v1/pilot/rates/estimate") {
        const body = await readJson(req);
        const userId = requireUserId(req, store);
        const out = pilotRatesEstimate(store, userId, {
          origin: body?.origin,
          destination: body?.destination,
          vehicleClass: body?.vehicleClass,
          sampleWeightsKg: body?.sampleWeightsKg,
        });
        return json(res, 200, out);
      }

      if (method === "GET" && url.pathname === "/v1/pilot/carrier/shipments") {
        const userId = requireUserId(req, store);
        const anchorTripId = url.searchParams.get("anchorTripId") ?? undefined;
        // readyToAccept tells the app which waiting bookings hold the trip's start, in words with no payment state.
        const shipments = pilotListCarrierShipments(store, userId, { anchorTripId }).map((s) => ({
          ...shipmentWithCarrierDisplay(store, s),
          ...(s.status === "PENDING_CARRIER_ACCEPT" ? { readyToAccept: bookingReadyToAccept(store, s) } : {}),
        }));
        return json(res, 200, { shipments });
      }

      if (method === "POST" && url.pathname.endsWith("/accept")) {
        const parts = url.pathname.split("/").filter(Boolean);
        if (
          parts.length === 6 &&
          parts[0] === "v1" &&
          parts[1] === "pilot" &&
          parts[2] === "carrier" &&
          parts[3] === "shipments" &&
          parts[5] === "accept"
        ) {
          const userId = requireUserId(req, store);
          const shipmentId = parts[4] ?? "";
          // Optional { vehicleId }: older app builds send no body and accept exactly as before.
          const body = await readJson(req, 8 * 1024);
          try {
            const shipment = acceptCarrierShipment(store, { shipmentId, userId, vehicleId: body?.vehicleId });
            await persist();
            return json(res, 200, { shipment: shipmentWithCarrierDisplay(store, shipment) });
          } catch (e) {
            if (e instanceof ApiError) {
              const status = e.httpStatus ?? 400;
              return json(res, status, { error: e.message, ...(e.message.includes("provider") || e.message.includes("razorpay") ? {} : e.extra) } as Record<string, unknown>);
            }
            const msg = String((e as Error)?.message ?? "");
            if (msg === "forbidden") return json(res, 403, { error: msg });
            if (msg === "shipment_not_found") return json(res, 404, { error: msg });
            throw e;
          }
        }
      }

      if (method === "POST" && url.pathname === "/v1/pilot/carrier/drivers/invite") {
        const body = await readJson(req);
        const userId = requireUserId(req, store);
        try {
          const out = inviteCarrierDriver(store, userId, {
            orgId: String(body?.orgId ?? ""),
            phone: String(body?.phone ?? ""),
            countryCode: body?.countryCode == null ? undefined : String(body.countryCode),
            role: body?.role,
            vehicleRegistrationNumber: String(body?.vehicleRegistrationNumber ?? ""),
            vehicleClass: body?.vehicleClass,
            vehicleCapacityKg: Number(body?.vehicleCapacityKg ?? 0),
          });
          await persist();
          // The invitee's stored name and user id are theirs, not the inviter's; the inviter typed only the phone.
          const { orgId, role, createdAtUtcMs } = out.membership;
          return json(res, 201, { membership: { orgId, role, createdAtUtcMs }, vehicle: out.vehicle });
        } catch (e) {
          if (e instanceof ApiError) {
            const status = e.httpStatus ?? 400;
            return json(res, status, { error: e.message, ...(e.message.includes("provider") || e.message.includes("razorpay") ? {} : e.extra) } as Record<string, unknown>);
          }
          throw e;
        }
      }

      if (method === "GET" && url.pathname === "/v1/pilot/carrier/earnings") {
        const userId = requireUserId(req, store);
        const orgId = url.searchParams.get("orgId") ?? "";
        const summary = pilotCarrierEarningsSummary(store, userId, orgId);
        return json(res, 200, { summary });
      }

      if (method === "POST" && url.pathname === "/v1/pilot/carrier/payout-setup") {
        const body = await readJson(req);
        const userId = requireUserId(req, store);
        const out = await pilotSubmitPayoutSetup(store, userId, {
          orgId: String(body?.orgId ?? ""),
          accountHolderName: String(body?.accountHolderName ?? ""),
          ifsc: String(body?.ifsc ?? ""),
          accountNumber: body?.accountNumber != null ? String(body.accountNumber) : undefined,
        });
        await persist();
        return json(res, 200, out);
      }

      if (method === "GET" && url.pathname === "/v1/pilot/carrier/ledger") {
        const userId = requireUserId(req, store);
        const orgId = url.searchParams.get("orgId") ?? "";
        const lines = pilotListCarrierLedger(store, userId, orgId);
        return json(res, 200, { lines });
      }

      if (method === "GET" && url.pathname === "/v1/pilot/carrier/payout-batches") {
        const userId = requireUserId(req, store);
        const orgId = url.searchParams.get("orgId") ?? "";
        const payoutBatches = pilotListCarrierPayoutBatches(store, userId, orgId);
        return json(res, 200, { payoutBatches });
      }

      if (method === "GET" && url.pathname === "/v1/customer/eligible-anchor-trips") {
        const pickupLat = Number(url.searchParams.get("pickupLat"));
        const pickupLng = Number(url.searchParams.get("pickupLng"));
        const dropLat = Number(url.searchParams.get("dropLat"));
        const dropLng = Number(url.searchParams.get("dropLng"));
        const weightKg = Number(url.searchParams.get("weightKg"));
        const trips = customerEligibleAnchorTripsPhaseA(store, {
          pickup: { lat: pickupLat, lng: pickupLng },
          drop: { lat: dropLat, lng: dropLng },
          weightKg,
          shipperIsTestCompany: viewerIsTestCompany(req, store),
        }).map((row) => ({
          ...row,
          trip: tripForPublicListing(store, row.trip),
        }));
        return json(res, 200, { trips });
      }

      if (method === "POST" && url.pathname === "/v1/pilot/customer/register") {
        const body = await readJson(req);
        if (!consumeSignUpRateLimit(req, res, signUpRateLimiters, otp.trustProxy, String(body?.phone ?? ""), body?.countryCode == null ? undefined : String(body.countryCode))) return;
        const out = registerCustomerOrgAdmin(store, {
          fullName: String(body?.fullName ?? ""),
          phone: String(body?.phone ?? ""),
          countryCode: body?.countryCode == null ? undefined : String(body.countryCode),
          orgDisplayName: String(body?.orgDisplayName ?? ""),
        });
        await persist();
        return json(res, 201, out);
      }

      if (method === "POST" && url.pathname === "/v1/pilot/customer/users/register") {
        const body = await readJson(req);
        if (!consumeSignUpRateLimit(req, res, signUpRateLimiters, otp.trustProxy, String(body?.phone ?? ""), body?.countryCode == null ? undefined : String(body.countryCode))) return;
        try {
          const out = registerCustomerUser(store, {
            fullName: String(body?.fullName ?? ""),
            phone: String(body?.phone ?? ""),
            countryCode: body?.countryCode == null ? undefined : String(body.countryCode),
          });
          await persist();
          return json(res, 201, out);
        } catch (e) {
          if (e instanceof ApiError) {
            const status = e.httpStatus ?? 400;
            return json(res, status, { error: e.message, ...(e.message.includes("provider") || e.message.includes("razorpay") ? {} : e.extra) } as Record<string, unknown>);
          }
          const msg = e instanceof Error ? e.message : "error";
          if (msg === "phone_already_registered") return json(res, 409, { error: msg });
          if (msg === "invalid_fullName" || msg === "invalid_phone") return json(res, 400, { error: msg });
          throw e;
        }
      }

      if (method === "POST" && url.pathname === "/v1/pilot/customer/members/invite") {
        const body = await readJson(req);
        const userId = requireUserId(req, store);
        try {
          const out = inviteCustomerMember(store, userId, {
            orgId: String(body?.orgId ?? ""),
            phone: String(body?.phone ?? ""),
            countryCode: body?.countryCode == null ? undefined : String(body.countryCode),
            role: body?.role,
          });
          await persist();
          // The invitee's stored name and user id are theirs, not the inviter's; the inviter typed only the phone.
          const { orgId, role, createdAtUtcMs } = out.membership;
          return json(res, 201, { membership: { orgId, role, createdAtUtcMs }, org: out.org });
        } catch (e) {
          if (e instanceof ApiError) {
            const status = e.httpStatus ?? 400;
            return json(res, status, { error: e.message, ...(e.message.includes("provider") || e.message.includes("razorpay") ? {} : e.extra) } as Record<string, unknown>);
          }
          const msg = e instanceof Error ? e.message : "error";
          if (msg === "forbidden") return json(res, 403, { error: msg });
          if (msg === "org_not_customer" || msg === "invalid_role") return json(res, 400, { error: msg });
          throw e;
        }
      }

      if (method === "GET" && url.pathname === "/v1/pilot/customer/members") {
        const userId = requireUserId(req, store);
        const orgId = url.searchParams.get("orgId") ?? "";
        try {
          const members = listCustomerOrgMembers(store, userId, orgId);
          return json(res, 200, { members });
        } catch (e) {
          const msg = e instanceof Error ? e.message : "error";
          if (msg === "forbidden") return json(res, 403, { error: msg });
          throw e;
        }
      }

      if (url.pathname.startsWith("/v1/pilot/customer/integrations")) {
        const userId = requireUserId(req, store);
        const handled = await handleIntegrationPortalRoutes(req, res, store, url, method, userId);
        if (handled) {
          await persist();
          return;
        }
      }

      if (url.pathname.startsWith("/v1/integrations/")) {
        const handled = await handleIntegrationRoutes(req, res, store, url, method);
        if (handled) {
          await persist();
          return;
        }
      }

      if (method === "GET" && url.pathname === "/v1/orgs") {
        if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
        const orgs = [...store.organizations.values()];
        return json(res, 200, { orgs });
      }

      if (method === "GET" && url.pathname === "/v1/users") {
        if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
        const users = [...store.users.values()];
        return json(res, 200, { users });
      }

      if (method === "GET" && url.pathname === "/workflow") return html(res, 200, opsPortalHtml({ workflowOnly: true, signIn: staffSignIn }));

      if (method === "POST" && url.pathname === "/carriers") {
        if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
        const body = await readJson(req);
        const carrier = createCarrier(store, String(body?.name ?? ""));
        await persist();
        return json(res, 201, { carrier });
      }

      if (method === "GET" && url.pathname === "/carriers") {
        if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
        const carriers = [...store.carriers.values()];
        return json(res, 200, { carriers });
      }

      if (method === "POST" && url.pathname === "/anchor-trips") {
        if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
        const body = await readJson(req);
        const trip = publishAnchorTrip(store, {
          carrierId: String(body?.carrierId ?? ""),
          originCity: String(body?.originCity ?? ""),
          destCity: String(body?.destCity ?? ""),
          windowStart: String(body?.windowStart ?? ""),
          windowEnd: String(body?.windowEnd ?? ""),
          vehicleClass: body?.vehicleClass,
          capacityKg: Number(body?.capacityKg ?? 0),
        });
        await persist();
        return json(res, 201, { trip });
      }

      if (method === "GET" && url.pathname.startsWith("/anchor-trips/")) {
        const tripId = url.pathname.slice("/anchor-trips/".length).split("/")[0] ?? "";
        if (tripId.length > 0) {
          const trip = store.anchorTrips.get(tripId);
          if (!trip || trip.inactiveAtUtcMs != null || isTestCompany(store, trip.carrierId) !== viewerIsTestCompany(req, store)) return json(res, 404, { error: "trip_not_found" });
          return json(res, 200, { trip: tripForPublicListing(store, trip) });
        }
      }

      if (method === "GET" && url.pathname === "/anchor-trips") {
        return json(res, 200, { trips: tripsForBookATrip(store, viewerIsTestCompany(req, store)) });
      }

      if (method === "POST" && url.pathname === "/shipments/quote") {
        if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
        const body = await readJson(req);
        const anchorRaw = body?.anchorTripId;
        const anchorTripId =
          anchorRaw != null && String(anchorRaw).trim() !== "" ? String(anchorRaw).trim() : undefined;
        const quote = quoteShipmentMarketplace(store, {
          weightKg: Number(body?.weightKg ?? 0),
          pickup: body?.pickup,
          drop: body?.drop,
          anchorTripId,
          shipperIsTestCompany: isTestCompany(store, authorizationContext.getStore()?.principal?.organizationId),
        });
        return json(res, 200, { quote });
      }

      if (method === "GET" && url.pathname === "/shipments") {
        if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        const shipments = [...store.shipments.values()]
          .filter((s) => shipmentVisibleToCustomerUser(store, s, userId))
          // So the shipper's cards can say "Not paid" as the shipment screen does.
          .map((s) => ({ ...shipmentWithCarrierDisplay(store, s), paymentStatus: store.payments.get(s.paymentId)?.status }));
        return json(res, 200, { shipments });
      }

      if (method === "GET" && url.pathname.startsWith("/shipments/")) {
        const segs = url.pathname.split("/").filter(Boolean);
        if (segs.length === 3 && segs[0] === "shipments" && segs[2] === "tracking") {
          if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
          const userId = requireBearerUserId(req, res, store);
          if (!userId) return;
          const shipmentId = segs[1] ?? "";
          try {
            const out = getShipmentTripTracking(store, userId, shipmentId);
            return json(res, 200, out);
          } catch (e: any) {
            const msg = String(e?.message ?? "");
            if (msg === "shipment_not_found" || msg === "anchor_trip_not_found") {
              return json(res, 404, { error: msg });
            }
            throw e;
          }
        }
        if (segs.length === 2 && segs[0] === "shipments") {
          if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
          const userId = requireBearerUserId(req, res, store);
          if (!userId) return;
          const shipmentId = segs[1] ?? "";
          const shipment = store.shipments.get(shipmentId);
          if (!shipment || !shipmentVisibleToCustomerUser(store, shipment, userId)) {
            return json(res, 404, { error: "shipment_not_found" });
          }
          const payment = store.payments.get(shipment.paymentId) ?? null;
          return json(res, 200, {
            shipment: shipmentWithCarrierDisplay(store, shipment),
            payment,
          });
        }
      }

      if (method === "POST" && url.pathname === "/shipments/book") {
        if (!requireLegacyDemoSurface(res, method, url.pathname)) return;
        const body = await readJson(req);
        const principal = requirePermission(store, "load.create");
        const assisted = principal.roles.includes("OPS");
        if (!principal.roles.includes("SHIPPER") && !assisted) throw new AuthorizationError("assisted_booking_requires_target", 400);
        const org = store.organizations.get(assisted ? String(body?.customerOrgId ?? "") : principal.organizationId);
        if (!org || org.kind !== "CUSTOMER" || org.inactiveAtUtcMs != null) throw new AuthorizationError("customer_organization_required", 400);
        const customerOrg = { id: org.id, displayName: org.displayName };
        const bookedByUserId = assisted ? authorizationContext.getStore()?.effectiveActorId : principal.userId;
        const phoneField = bookedByUserId ? store.users.get(bookedByUserId)?.phone : undefined;
        const shipment = bookShipment(store, {
          anchorTripId: String(body?.anchorTripId ?? ""),
          customerOrgName: String(body?.customerOrgName ?? ""),
          customerOrg,
          bookedByUserId,
          bookedByPhoneRaw: phoneField != null ? String(phoneField) : undefined,
          weightKg: Number(body?.weightKg ?? 0),
          pickupAddress: String(body?.pickupAddress ?? ""),
          dropAddress: String(body?.dropAddress ?? ""),
          pickup: body?.pickup,
          drop: body?.drop,
        });

        try {
          if (store.payments.get(shipment.paymentId)?.provider === "RAZORPAY") {
            await attachRazorpayOrderForShipment(store, shipment.id);
          }
        } catch (e) {
          rollbackBooking(store, shipment.id);
          throw e;
        }

        markPostedLoadBooked(store, shipment);
        recordAudit(store, "SHIPMENT_BOOKED", "shipment", shipment.id, "ABSENT", shipment.status);
        await persist();

        const pay = store.payments.get(shipment.paymentId) ?? null;
        const rzpKey = publicRazorpayKeyId();

        const bodyOut: Record<string, unknown> = {
          shipment: shipmentWithCarrierDisplay(store, shipment),
          payment: pay,
        };
        if (pay?.provider === "RAZORPAY" && rzpKey) bodyOut["razorpayKeyId"] = rzpKey;
        return json(res, 201, bodyOut);
      }

      if (method === "POST" && url.pathname.startsWith("/shipments/") && url.pathname.endsWith("/driver-pod")) {
        const userId = requireUserId(req, store);
        const shipmentId = url.pathname.split("/")[2] ?? "";
        const body = await readJson(req);
        try {
          const shipment = submitDriverPod(store, {
            shipmentId,
            userId,
            notes: body?.notes != null ? String(body.notes) : undefined,
          });
          await persist();
          return json(res, 200, { shipment });
        } catch (e) {
          if (e instanceof ApiError) throw e;
          const msg = String((e as Error)?.message ?? "");
          if (msg === "forbidden") return json(res, 403, { error: "forbidden" });
          throw e;
        }
      }

      if (await handlePodPhotoRoute(req, res, url, podPhotoUpload, { store, root: podPhotoRoot, persist, json })) return;

      if (method === "POST" && /^\/shipments\/[^/]+\/eway-bill$/.test(url.pathname)) {
        const shipment = saveEwayBill(store, url.pathname.split("/")[2]!, (await readJson(req, 8 * 1024)) ?? {});
        await persist();
        return json(res, 200, { shipment: shipmentWithCarrierDisplay(store, shipment) });
      }
      if (method === "POST" && /^\/shipments\/[^/]+\/eway-bill\/remove$/.test(url.pathname)) {
        const shipment = removeEwayBill(store, url.pathname.split("/")[2]!);
        await persist();
        return json(res, 200, { shipment: shipmentWithCarrierDisplay(store, shipment) });
      }
      if (method === "POST" && /^\/shipments\/[^/]+\/eway-bill\/truck$/.test(url.pathname)) {
        const shipment = addEwayBillTruck(store, url.pathname.split("/")[2]!, (await readJson(req, 8 * 1024)) ?? {});
        await persist();
        return json(res, 200, { shipment: shipmentWithCarrierDisplay(store, shipment) });
      }
      if (method === "POST" && /^\/v1\/pilot\/carrier\/shipments\/[^/]+\/eway-bill\/truck$/.test(url.pathname)) {
        // Kept so an older carrier app gets "forbidden", not "not found": the shipper adds the truck (owner decision, 18 Oct 2026).
        throw new AuthorizationError("forbidden");
      }
      if (method === "GET" && url.pathname === "/ops/eway-bills") {
        return json(res, 200, { ...listEwayBillsForOps(store), portalAddress: ewayPortalAddress() });
      }
      if (method === "POST" && /^\/ops\/eway-bills\/[^/]+\/check$/.test(url.pathname)) {
        const shipment = checkEwayBill(store, url.pathname.split("/")[3]!, (await readJson(req, 8 * 1024)) ?? {});
        await persist();
        return json(res, 200, { shipment: shipmentWithCarrierDisplay(store, shipment) });
      }

      if (method === "GET" && url.pathname === "/ops/compliance/pending") {
        requirePermission(store, "kyc.verify");
        return json(res, 200, { organizations: opsListUnapprovedCarriers(store) });
      }

      if (method === "GET" && url.pathname === "/ops/shipments/pending-release") {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        try {
          if (!principalFor(store).internal) throw new AuthorizationError("forbidden");
        } catch {
          return json(res, 403, { error: "forbidden" });
        }
        const shipments = opsListPendingRelease(store).map((s) => isTestCompany(store, s.carrierId) ? { ...s, testCompany: true } : s);
        return json(res, 200, { shipments });
      }

      if (method === "GET" && url.pathname === "/ops/trip-cancel-requests") {
        return json(res, 200, { requests: listTripCancelRequestsForOps(store), collectedAfterCancel: listPaymentsCollectedAfterCancelForOps(store) });
      }

      if (method === "GET" && url.pathname === "/ops/shipments/delivered") {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        try {
          if (!principalFor(store).internal) throw new AuthorizationError("forbidden");
        } catch {
          return json(res, 403, { error: "forbidden" });
        }
        const shipments = opsListRecentlyDelivered(store);
        return json(res, 200, { shipments });
      }

      if (method === "GET" && url.pathname.startsWith("/ops/shipments/") && url.pathname.split("/").length === 4) {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        try {
          if (!principalFor(store).internal) throw new AuthorizationError("forbidden");
        } catch {
          return json(res, 403, { error: "forbidden" });
        }
        const shipmentId = url.pathname.split("/")[3] ?? "";
        const out = opsShipmentDetail(store, shipmentId);
        return json(res, 200, out);
      }

      if (method === "POST" && url.pathname.startsWith("/ops/shipments/") && url.pathname.endsWith("/release")) {
        const userId = requireBearerUserId(req, res, store);
        if (!userId) return;
        try {
          if (!principalFor(store).internal) throw new AuthorizationError("forbidden");
        } catch {
          return json(res, 403, { error: "forbidden" });
        }
        const parts = url.pathname.split("/");
        const shipmentId = parts[3] ?? "";
        const body = await readJson(req);
        const out = await releasePaymentAndDeliver(store, {
          shipmentId,
          podAtUtcMs: body?.podAtUtcMs,
        });
        await persist();
        return json(res, 200, out);
      }

      // /admin is the staff home: the redesigned page, with its staff card. The older pages stay at their /v1 and /v2 paths.
      if (method === "GET" && (url.pathname === "/ops/beta" || url.pathname === "/admin")) {
        // This page can release payments and change roles: no other site may frame it, and only its own code runs.
        res.setHeader("content-security-policy", opsConsoleBetaContentSecurityPolicy(staffSignIn));
        res.setHeader("x-frame-options", "DENY");
        res.setHeader("x-content-type-options", "nosniff");
        res.setHeader("referrer-policy", "same-origin");
        return html(res, 200, opsConsoleBetaHtml(staffSignIn));
      }
      if (method === "GET" && url.pathname === "/ops") {
        return html(res, 200, opsPortalHtml({ operations: true, signIn: staffSignIn }));
      }

      if (method === "POST" && /^\/shipments\/[^/]+\/accept-pod$/.test(url.pathname)) {
        const shipment = acceptPod(store, url.pathname.split("/")[2]!);
        await persist();
        return json(res, 200, { shipment });
      }
      if (method === "POST" && /^\/shipments\/[^/]+\/fail-refund$/.test(url.pathname)) {
        const body = (await readJson(req, 8 * 1024)) ?? {};
        const shipment = await failCarrierAndRefund(store, { shipmentId: url.pathname.split("/")[2]!, fromCancelRequest: body.fromCancelRequest === true });
        await persist();
        return json(res, 200, { shipment });
      }
      if (method === "POST" && /^\/shipments\/[^/]+\/mark-refunded$/.test(url.pathname)) {
        const body = (await readJson(req, 8 * 1024)) ?? {};
        const out = markRefundedInRazorpay(store, url.pathname.split("/")[2]!, typeof body.razorpayPaymentId === "string" ? body.razorpayPaymentId : undefined);
        await persist();
        return json(res, 200, out);
      }

      if (method === "GET" && url.pathname.startsWith("/carriers/") && url.pathname.endsWith("/ledger")) {
        const userId = requireUserId(req, store);
        if (!principalFor(store).internal) throw new AuthorizationError("forbidden");
        const carrierId = url.pathname.split("/")[2] ?? "";
        const lines = [...store.ledgerLines.values()].filter((l) => l.carrierId === carrierId);
        return json(res, 200, { lines });
      }

      if (method === "POST" && url.pathname === "/payout-batches/run") {
        const userId = requireUserId(req, store);
        if (!principalFor(store).internal) throw new AuthorizationError("forbidden");
        const body = await readJson(req);
        const batch = await runPayoutBatch(store, {});
        await persist();
        return json(res, 200, { batch });
      }

      if (method === "GET" && url.pathname === "/payout-batches") {
        const userId = requireUserId(req, store);
        if (!principalFor(store).internal) throw new AuthorizationError("forbidden");
        const payoutBatches = [...store.payoutBatches.values()];
        return json(res, 200, { payoutBatches });
      }

      return json(res, 404, { error: "not_found" });
    } catch (e: any) {
      if (e instanceof OtpRateLimitError) {
        res.setHeader("retry-after", String(Math.max(1, Math.ceil(e.retryAfterMs / 1000))));
        return json(res, 429, { error: "otp_rate_limited", retryAfterMs: e.retryAfterMs });
      }
      if (e instanceof StaffWriteRateLimited) res.setHeader("retry-after", String(e.retryAfterSeconds));
      if (e instanceof AuthorizationError) return json(res, e.status, { error: e.message });
      if (e instanceof CommunicationError) {
        if (e.retryAfterMs != null) res.setHeader("retry-after", String(Math.max(1, Math.ceil(e.retryAfterMs / 1000))));
        return json(res, e.status, { error: e.message, ...(e.retryAfterMs != null ? { retryAfterMs: e.retryAfterMs } : {}) });
      }
      if (e instanceof CommunicationPersistenceError) return json(res, 500, { error: "persistence_failed" });
      if (e instanceof ApiError) {
        const status = e.httpStatus ?? 400;
        return json(res, status, { error: e.message, ...(e.message.includes("provider") || e.message.includes("razorpay") ? {} : e.extra) } as Record<string, unknown>);
      }
      const msg = String(e?.message ?? "bad_request");
      if (msg === "otp_sign_in_retired") {
        return json(res, 410, { error: msg, message: "This sign-in is no longer used. Reload the page or update the app. If it still fails, try again later." });
      }
      if (msg === "unauthorized" || msg === "invalid_token" || msg === "token_expired") {
        return json(res, 401, { error: "unauthorized" });
      }
      if (msg === "account_inactive") {
        return json(res, 403, { error: "account_inactive" });
      }
      return json(res, 400, { error: msg });
    }
  }), capturesState).catch(() => { if (!res.headersSent) json(res, 500, { error: "internal_error" }); else res.end(); });
    if (method === "POST" && isPodPhotoUploadPath(urlPath)) {
      // Before any refusal, so the app in a browser can read why.
      applyCors(req, res);
      receivePodPhotoUpload(req, res, store, json, handleRequest);
      return;
    }
    void handleRequest(null);
  });

  return { server, store, persist, runSerialized, dataFilePath };
}

function restoreStoreSnapshot(
  target: ReturnType<typeof loadStoreFromDisk>,
  snapshot: ReturnType<typeof loadStoreFromDisk>,
): void {
  restoreMutableObject(target, snapshot);
}

function restoreMutableObject<T extends object>(target: T, snapshot: T): void {
  const targetRecord = target as Record<string, unknown>;
  const snapshotRecord = snapshot as Record<string, unknown>;
  for (const key of Object.keys(snapshotRecord)) {
    const current = targetRecord[key];
    const saved = snapshotRecord[key];
    if (current instanceof Map && saved instanceof Map) {
      current.clear();
      for (const [mapKey, value] of saved) current.set(mapKey, structuredClone(value));
    } else {
      targetRecord[key] = structuredClone(saved);
    }
  }
}
