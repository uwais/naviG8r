import { migrateAuthorization, type Role, type AuditEvent } from "./rbac.ts";
import fs from "node:fs";
import path from "node:path";
import { createStore, type Store } from "./store.ts";
import { storedCountryCode } from "./phone.ts";
import type {
  AnchorTrip,
  AuthSession,
  Conversation,
  ConversationEscalationGrant,
  ConversationMessage,
  ConversationReadState,
  Carrier,
  DriverProfile,
  IntegrationApiKey,
  IntegrationConnection,
  IntegrationEvent,
  IntegrationIdempotencyRecord,
  IntegrationWebhookDelivery,
  LedgerLine,
  Membership,
  Notification,
  Organization,
  OtpChallenge,
  PayoutBatch,
  Payment,
  PushDevice,
  PushIntent,
  PushDelivery,
  Shipment,
  User,
  Vehicle,
  FirebaseIdentity,
} from "./types.ts";
import type { LoadAlertSetting, PostedLoad } from "./features/loadBoard/postedLoad.ts";

function normalizeHydratedPayment(raw: Payment): Payment {
  const p = raw as Payment & { provider?: Payment["provider"] };
  return {
    ...p,
    provider: p.provider ?? "MOCK",
  };
}

type StoreJsonV1 = {
  version: 1;
  carriers: Carrier[];
  anchorTrips: AnchorTrip[];
  shipments: Shipment[];
  payments?: Payment[];
  ledgerLines: LedgerLine[];
  payoutBatches: PayoutBatch[];
};

type StoreJsonV2 = {
  version: 2;
  carriers: Carrier[];
  organizations: Organization[];
  users: User[];
  memberships: Membership[];
  vehicles: Vehicle[];
  driverProfiles: DriverProfile[];
  anchorTrips: AnchorTrip[];
  shipments: Shipment[];
  payments: Payment[];
  ledgerLines: LedgerLine[];
  payoutBatches: PayoutBatch[];
};

type StoreJsonV3 = {
  version: 3;
  carriers: Carrier[];
  organizations: Organization[];
  users: User[];
  memberships: Membership[];
  vehicles: Vehicle[];
  driverProfiles: DriverProfile[];
  otpChallenges: OtpChallenge[];
  authSessions: AuthSession[];
  anchorTrips: AnchorTrip[];
  shipments: Shipment[];
  payments: Payment[];
  ledgerLines: LedgerLine[];
  payoutBatches: PayoutBatch[];
};

type StoreJsonV4 = Omit<StoreJsonV3, "version"> & {
  version: 4;
  integrationConnections: IntegrationConnection[];
  integrationApiKeys: IntegrationApiKey[];
  integrationIdempotency: IntegrationIdempotencyRecord[];
  integrationEvents: IntegrationEvent[];
  integrationWebhookDeliveries: IntegrationWebhookDelivery[];
};

type StoreJsonV5 = Omit<StoreJsonV4, "version"> & { version: 5; membershipRoles: [string, Role[]][]; auditEvents: AuditEvent[]; firebaseIdentities?: FirebaseIdentity[] };
type LegacyNotification = Omit<Notification, "recipientSequence"> & { recipientSequence?: number };
type StoreJsonV6 = Omit<StoreJsonV5, "version"> & {
  version: 6;
  conversations: Conversation[];
  conversationMessages: ConversationMessage[];
  conversationReadStates: ConversationReadState[];
  notifications: LegacyNotification[];
  conversationEscalationGrants: ConversationEscalationGrant[];
};
type StoreJsonV7 = Omit<StoreJsonV6, "version" | "notifications"> & {
  version: 7;
  notificationSequence: number;
  notifications: Notification[];
  /** Additive push metadata remains version 7-compatible with existing binaries. */
  pushDevices?: PushDevice[];
  pushIntents?: PushIntent[];
  pushDeliveries?: PushDelivery[];
};
type StoreJsonV8 = Omit<StoreJsonV7, "version"> & {
  version: 8;
  postedLoads: PostedLoad[];
  loadAlertSettings: LoadAlertSetting[];
};
type HydratableStoreJsonV4 = StoreJsonV4 & { firebaseIdentities?: FirebaseIdentity[] };

export function dumpStore(store: Store): StoreJsonV8 {
  return {
    version: 8,
    notificationSequence: store.notificationSequence,
    membershipRoles: [...store.membershipRoles],
    auditEvents: [...store.auditEvents.values()],
    carriers: [...store.carriers.values()],
    organizations: [...store.organizations.values()],
    users: [...store.users.values()],
    firebaseIdentities: [...store.firebaseIdentities.values()],
    memberships: [...store.memberships.values()],
    vehicles: [...store.vehicles.values()],
    driverProfiles: [...store.driverProfiles.values()],
    otpChallenges: [...store.otpChallenges.values()],
    authSessions: [...store.authSessions.values()],
    anchorTrips: [...store.anchorTrips.values()],
    shipments: [...store.shipments.values()],
    payments: [...store.payments.values()],
    ledgerLines: [...store.ledgerLines.values()],
    payoutBatches: [...store.payoutBatches.values()],
    integrationConnections: [...store.integrationConnections.values()],
    integrationApiKeys: [...store.integrationApiKeys.values()],
    integrationIdempotency: [...store.integrationIdempotency.values()],
    integrationEvents: [...store.integrationEvents.values()],
    integrationWebhookDeliveries: [...store.integrationWebhookDeliveries.values()],
    conversations: [...store.conversations.values()],
    conversationMessages: [...store.conversationMessages.values()],
    conversationReadStates: [...store.conversationReadStates.values()],
    notifications: [...store.notifications.values()],
    conversationEscalationGrants: [...store.conversationEscalationGrants.values()],
    pushDevices: [...store.pushDevices.values()],
    pushIntents: [...store.pushIntents.values()],
    pushDeliveries: [...store.pushDeliveries.values()],
    postedLoads: [...store.postedLoads.values()],
    loadAlertSettings: [...store.loadAlertSettings.values()],
  };
}

function membershipKey(userId: string, orgId: string): string {
  return `${userId}:${orgId}`;
}

function hydrateIntegrationMaps(
  store: Store,
  json: {
    integrationConnections?: IntegrationConnection[];
    integrationApiKeys?: IntegrationApiKey[];
    integrationIdempotency?: IntegrationIdempotencyRecord[];
    integrationEvents?: IntegrationEvent[];
    integrationWebhookDeliveries?: IntegrationWebhookDelivery[];
  },
): void {
  for (const c of json.integrationConnections ?? []) store.integrationConnections.set(c.id, c);
  for (const k of json.integrationApiKeys ?? []) store.integrationApiKeys.set(k.id, k);
  for (const r of json.integrationIdempotency ?? []) store.integrationIdempotency.set(r.key, r);
  for (const e of json.integrationEvents ?? []) store.integrationEvents.set(e.id, e);
  for (const d of json.integrationWebhookDeliveries ?? []) store.integrationWebhookDeliveries.set(d.id, d);
}

function hydrateStoreV4(json: HydratableStoreJsonV4): Store {
  const store = createStore();
  for (const c of json.carriers ?? []) store.carriers.set(c.id, c);
  for (const o of json.organizations ?? []) store.organizations.set(o.id, o);
  for (const u of json.users ?? []) {
    store.users.set(u.id, { ...u, countryCode: storedCountryCode(u.countryCode) });
  }
  for (const i of json.firebaseIdentities ?? []) store.firebaseIdentities.set(i.uid, i);
  for (const m of json.memberships ?? []) store.memberships.set(membershipKey(m.userId, m.orgId), m);
  for (const v of json.vehicles ?? []) store.vehicles.set(v.id, v);
  for (const d of json.driverProfiles ?? []) store.driverProfiles.set(d.userId, d);
  for (const o of json.otpChallenges ?? []) {
    store.otpChallenges.set(o.id, { ...o, countryCode: storedCountryCode(o.countryCode) });
  }
  for (const s of json.authSessions ?? []) store.authSessions.set(s.id, s);
  for (const t of json.anchorTrips ?? []) store.anchorTrips.set(t.id, t);
  for (const s of json.shipments ?? []) store.shipments.set(s.id, s);
  for (const pr of json.payments ?? []) store.payments.set(pr.id, normalizeHydratedPayment(pr));
  for (const l of json.ledgerLines ?? []) store.ledgerLines.set(l.id, l);
  for (const b of json.payoutBatches ?? []) store.payoutBatches.set(b.id, b);
  hydrateIntegrationMaps(store, json);
  migrateAuthorization(store);
  return store;
}

function hydrateStoreV3(json: StoreJsonV3): Store {
  return hydrateStoreV4({
    ...json,
    version: 4,
    integrationConnections: [],
    integrationApiKeys: [],
    integrationIdempotency: [],
    integrationEvents: [],
    integrationWebhookDeliveries: [],
  });
}

function migrateV2JsonToStore(json: StoreJsonV2): Store {
  return hydrateStoreV3({
    version: 3,
    carriers: json.carriers ?? [],
    organizations: json.organizations ?? [],
    users: json.users ?? [],
    memberships: json.memberships ?? [],
    vehicles: json.vehicles ?? [],
    driverProfiles: json.driverProfiles ?? [],
    otpChallenges: [],
    authSessions: [],
    anchorTrips: json.anchorTrips ?? [],
    shipments: json.shipments ?? [],
    payments: json.payments ?? [],
    ledgerLines: json.ledgerLines ?? [],
    payoutBatches: json.payoutBatches ?? [],
  });
}

function migrateV1ToStore(v1: StoreJsonV1): Store {
  const store = hydrateStoreV3({
    version: 3,
    carriers: v1.carriers ?? [],
    organizations: [],
    users: [],
    memberships: [],
    vehicles: [],
    driverProfiles: [],
    otpChallenges: [],
    authSessions: [],
    anchorTrips: v1.anchorTrips ?? [],
    shipments: v1.shipments ?? [],
    payments: v1.payments ?? [],
    ledgerLines: v1.ledgerLines ?? [],
    payoutBatches: v1.payoutBatches ?? [],
  });

  for (const c of v1.carriers ?? []) {
    if (!store.organizations.has(c.id)) {
      store.organizations.set(c.id, {
        id: c.id,
        kind: "CARRIER_LEGACY",
        displayName: c.name,
        kycStatus: "NOT_STARTED",
        createdAtUtcMs: c.createdAtUtcMs,
      });
    }
  }

  migrateAuthorization(store);
  return store;
}

function hydrateStoreV5(json: StoreJsonV5): Store {
  const store = hydrateStoreV4({ ...json, version: 4 });
  store.membershipRoles = new Map(json.membershipRoles ?? []);
  store.auditEvents = new Map((json.auditEvents ?? []).map(e => [e.id, e]));
  migrateAuthorization(store);
  return store;
}

function hydrateStoreV6(json: StoreJsonV6): Store {
  const store = hydrateStoreV5({ ...json, version: 5 });
  for (const row of json.conversations ?? []) store.conversations.set(row.id, row);
  for (const row of json.conversationMessages ?? []) store.conversationMessages.set(row.id, row);
  for (const row of json.conversationReadStates ?? []) store.conversationReadStates.set(`${row.conversationId}:${row.userId}:${row.orgId}`, row);
  const rows = [...(json.notifications ?? [])].sort((a, b) => a.createdAtUtcMs - b.createdAtUtcMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const row of rows) {
    const recipientSequence = Number.isSafeInteger(row.recipientSequence) && row.recipientSequence! > 0
      ? row.recipientSequence!
      : ++store.notificationSequence;
    store.notificationSequence = Math.max(store.notificationSequence, recipientSequence);
    store.notifications.set(row.id, { ...row, recipientSequence });
  }
  for (const row of json.conversationEscalationGrants ?? []) store.conversationEscalationGrants.set(row.id, row);
  return store;
}

function hydrateStoreV7(json: StoreJsonV7): Store {
  const store = hydrateStoreV6({ ...json, version: 6 });
  store.notificationSequence = Math.max(Number(json.notificationSequence) || 0, store.notificationSequence);
  for (const device of json.pushDevices ?? []) store.pushDevices.set(device.id, device);
  for (const intent of json.pushIntents ?? []) store.pushIntents.set(intent.id, intent);
  for (const delivery of json.pushDeliveries ?? []) store.pushDeliveries.set(delivery.id, delivery);
  return store;
}

/** Version 7 files had no Load Board, so they load with no posted loads and every load alert on. */
function hydrateStoreV8(json: StoreJsonV8): Store {
  const store = hydrateStoreV7({ ...json, version: 7 });
  for (const load of json.postedLoads ?? []) store.postedLoads.set(load.id, load);
  for (const setting of json.loadAlertSettings ?? []) store.loadAlertSettings.set(setting.userId, setting);
  return store;
}

export function loadStoreFromDisk(dataFilePath: string): Store {
  try {
    const raw = fs.readFileSync(dataFilePath, "utf8");
    const parsed = JSON.parse(raw) as StoreJsonV1 | StoreJsonV2 | StoreJsonV3 | StoreJsonV4 | StoreJsonV5 | StoreJsonV6 | StoreJsonV7 | StoreJsonV8;
    if (parsed?.version === 8) return hydrateStoreV8(parsed);
    if (parsed?.version === 7) return hydrateStoreV7(parsed);
    if (parsed?.version === 6) return hydrateStoreV6(parsed);
    if (parsed?.version === 1) return migrateV1ToStore(parsed);
    if (parsed?.version === 2) return migrateV2JsonToStore(parsed);
    if (parsed?.version === 3) return hydrateStoreV3(parsed);
    if (parsed?.version === 5) return hydrateStoreV5(parsed);
    if (parsed?.version === 4) return hydrateStoreV4(parsed);
    throw new Error("unsupported_store_version");
  } catch (e: any) {
    if (e?.code === "ENOENT") return createStore();
    throw e;
  }
}

/** Rebase a bundled live seed once per fresh container, so its time-sensitive QA states remain useful. */
export function rebaseSeedStoreFileIfNeeded(
  dataFilePath: string,
  environment = process.env.NODE_ENV,
): boolean {
  if (environment !== "alpha" && environment !== "beta") return false;
  if (!fs.existsSync(dataFilePath)) return false;
  const seed = JSON.parse(fs.readFileSync(dataFilePath, "utf8"));
  const authoredAt = Number(seed?.seedTimestampUtcMs);
  if (!Number.isFinite(authoredAt)) return false;

  const offsetMs = Date.now() - authoredAt;
  const offsetDays = Math.round(offsetMs / 86_400_000);
  const shift = (value: unknown, key: string): unknown => {
    if (typeof value === "number" && (key.endsWith("UtcMs") || key === "timestamp")) return value + offsetMs;
    if (typeof value === "string" && ["windowStart", "windowEnd"].includes(key)) {
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? new Date(parsed + offsetMs).toISOString() : value;
    }
    if (typeof value === "string" && ["earliestPickupDate", "latestPickupDate", "billDate"].includes(key)) {
      const parsed = Date.parse(`${value}T00:00:00.000Z`);
      return Number.isFinite(parsed) ? new Date(parsed + offsetDays * 86_400_000).toISOString().slice(0, 10) : value;
    }
    if (Array.isArray(value)) return value.map((item) => shift(item, ""));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>)
        .filter(([childKey]) => childKey !== "seedTimestampUtcMs")
        .map(([childKey, child]) => [childKey, shift(child, childKey)]));
    }
    return value;
  };
  const rebased = shift(seed, "");
  const tempPath = `${dataFilePath}.seed-${process.pid}-${Date.now()}-${Math.random()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(rebased, null, 2), { encoding: "utf8", flag: "wx" });
  try {
    fs.renameSync(tempPath, dataFilePath);
  } finally {
    fs.rmSync(tempPath, { force: true });
  }
  return true;
}

export function saveStoreToDisk(dataFilePath: string, store: Store): void {
  const dir = path.dirname(dataFilePath);
  fs.mkdirSync(dir, { recursive: true });

  const tmp = `${dataFilePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(dumpStore(store), null, 2), "utf8");
  fs.renameSync(tmp, dataFilePath);
}
