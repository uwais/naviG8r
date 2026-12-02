// The shared domain types, in one file past 500 lines: Shipment is built from the types beside it (e-way bill,
// photos, payment and ledger states), so split files would mostly import each other back.
export type VehicleClass = "SMALL" | "MEDIUM" | "LARGE";

export type OrgKind = "CARRIER_SOLO" | "CARRIER_FLEET" | "CUSTOMER" | "CARRIER_LEGACY" | "PLATFORM";

export type KycStatus = "NOT_STARTED" | "SUBMITTED" | "APPROVED" | "REJECTED";

export type MembershipRole =
  | "OWNER_DRIVER"
  | "OWNER"
  | "DISPATCHER"
  | "DRIVER"
  | "CUSTOMER_ADMIN"
  | "CUSTOMER_MEMBER"
  | "OPS_ADMIN"
  | "OPS_AGENT"
  | "SHIPPER" | "CARRIER" | "OPS" | "FINANCE" | "ADMIN";

/** CANCEL_REQUESTED: the carrier asked NaviG8r to cancel a trip with bookings; it takes no new ones. Lifecycle in tripCancel.ts. */
export type AnchorTripStatus = "OPEN" | "FULL" | "IN_PROGRESS" | "COMPLETED" | "CANCEL_REQUESTED" | "CANCELLED";

export type TripCancelReasonCode = "TRUCK_UNAVAILABLE" | "DRIVER_UNAVAILABLE" | "ROUTE_CHANGED" | "OTHER";

export type ShipmentStatus =
  | "PENDING_CARRIER_ACCEPT"
  | "BOOKED"
  | "PENDING_RELEASE"
  | "DELIVERED"
  | "FAILED_CARRIER_REFUNDED";

export type Conversation = {
  id: string;
  shipmentId: string;
  createdAtUtcMs: number;
  updatedAtUtcMs: number;
  terminalAtUtcMs?: number;
  replyUntilUtcMs?: number;
  replyPolicyVersion?: string;
};

export type ConversationMessage = {
  id: string;
  conversationId: string;
  sequence: number;
  senderUserId: string;
  senderOrgId: string;
  /** A carrier sender's role when the message was sent, so reassigning the trip later does not relabel it. */
  senderRoleLabel?: "Driver" | "Office";
  body: string;
  clientRequestId: string;
  createdAtUtcMs: number;
};

export type Notification = {
  id: string;
  /** Global, monotonic single-writer inbox watermark used for stable snapshots/read acknowledgements. */
  recipientSequence: number;
  eventId: string;
  eventKey: string;
  recipientUserId: string;
  recipientOrgId: string;
  /** "" for a trip or posted-load notice, which has tripId or postedLoadId instead (the database column cannot be empty). */
  shipmentId: string;
  /** Set only on a driver's new-trip notice (trip.assigned). */
  tripId?: string;
  /** Set only on a Load Board notice (features/loadBoard/loadAlerts.ts). */
  postedLoadId?: string;
  conversationId?: string;
  messageId?: string;
  createdAtUtcMs: number;
  readAtUtcMs?: number;
  data?: Record<string, string | number | boolean | null>;
};

export type ConversationReadState = {
  conversationId: string;
  userId: string;
  orgId: string;
  lastReadSequence: number;
  updatedAtUtcMs: number;
};

export type ConversationEscalationGrant = {
  id: string;
  conversationId: string;
  requesterUserId: string;
  approverUserId?: string;
  granteeUserId: string;
  reason: string;
  canRead: boolean;
  canSend: boolean;
  createdAtUtcMs: number;
  expiresAtUtcMs: number;
  approvedAtUtcMs?: number;
  revokedAtUtcMs?: number;
};

export type LedgerLineStatus = "ACCRUED" | "PAID";

/**
 * HOLD_RELEASED: the shipment was cancelled while the money was only authorized. Razorpay refunds only captured
 * payments and releases an authorization nobody captures within 3 days of payment by itself, so nothing is sent.
 * CAPTURED_AFTER_CANCEL: Razorpay reported a capture after the shipment was cancelled. The shipment stays cancelled;
 * Finance refunds the money in the Razorpay dashboard, then marks it REFUNDED on the operations page.
 */
export type PaymentStatus = "CREATED" | "AUTHORIZED" | "CAPTURED" | "FAILED" | "REFUNDED" | "HOLD_RELEASED" | "CAPTURED_AFTER_CANCEL";

/** Soft-delete tombstone (INACTIVE). Omitted / null = ACTIVE. */
export type SoftDeleteFields = {
  inactiveAtUtcMs?: number | null;
  inactiveReason?: string | null;
};

/**
 * @deprecated Legacy demo entity. Prefer {@link Organization}.
 * Kept for backwards compatibility with older store.json files and /carriers routes.
 */
export type Carrier = {
  id: string;
  name: string;
  createdAtUtcMs: number;
} & SoftDeleteFields;

export type Organization = {
  id: string;
  kind: OrgKind;
  displayName: string;
  kycStatus: KycStatus;
  createdAtUtcMs: number;
  /** RazorpayX contact id created during payout setup (RAZORPAYX mode only). */
  payoutContactId?: string;
  /** RazorpayX fund account id; required to send this carrier a real payout. */
  payoutFundAccountId?: string;
  /** A carrier's GSTIN or TRANSIN, which shippers enter on the e-way bill so the bill is assigned to this carrier. */
  transporterId?: string;
} & SoftDeleteFields;

export type User = {
  id: string;
  phone: string;
  /** National digits; omitted on legacy rows means +91. */
  countryCode?: string;
  fullName: string;
  createdAtUtcMs: number;
} & SoftDeleteFields;

export type FirebaseIdentity = { uid: string; userId: string; createdAtUtcMs: number };

export type Membership = {
  userId: string;
  orgId: string;
  role: MembershipRole;
  createdAtUtcMs: number;
} & SoftDeleteFields;

export type Vehicle = {
  id: string;
  orgId: string;
  registrationNumber: string;
  vehicleClass: VehicleClass;
  capacityKg: number;
  createdAtUtcMs: number;
} & SoftDeleteFields;

export type DriverProfile = {
  userId: string;
  orgId: string;
  primaryVehicleId: string;
  createdAtUtcMs: number;
} & SoftDeleteFields;

export type OtpChallengeStatus = "PENDING" | "CONSUMED" | "EXPIRED" | "SUPERSEDED" | "FAILED";

/**
 * Pilot OTP challenge (mock SMS). Replace with real SMS + rate limits in production.
 */
export type OtpChallenge = {
  id: string;
  phone: string;
  /** Omitted on legacy challenges means +91. */
  countryCode?: string;
  code: string;
  status: OtpChallengeStatus;
  expiresAtUtcMs: number;
  createdAtUtcMs: number;
  wrongCodeCount?: number;
};

export type AuthSession = {
  id: string;
  userId: string;
  createdAtUtcMs: number;
  expiresAtUtcMs: number;
  revokedAtUtcMs: number | null;
  /** Provider metadata used to keep Firebase exchanges idempotent per token. */
  authProvider?: "firebase";
  providerSessionKey?: string;
};

export type GeoPoint = {
  lat: number;
  lng: number;
  placeId?: string;
  label?: string;
};

/** Latest GPS ping from the driver while a trip is in progress. */
export type TripLiveLocation = {
  lat: number;
  lng: number;
  recordedAtUtcMs: number;
  accuracyM?: number;
  speedMps?: number;
  headingDeg?: number;
};

export type AnchorTrip = {
  id: string;
  carrierId: string;
  originCity: string;
  destCity: string;
  /** Optional location-based origin. */
  origin?: GeoPoint;
  /** Optional location-based destination. */
  destination?: GeoPoint;
  /** ISO 8601. */
  windowStart: string;
  /** ISO 8601. */
  windowEnd: string;
  vehicleClass: VehicleClass;
  capacityKg: number;
  reservedKg: number;
  status: AnchorTripStatus;
  createdAtUtcMs: number;
  /** Set when carrier/driver explicitly starts the load (IN_PROGRESS). */
  startedAtUtcMs?: number;
  startedByUserId?: string;
  /** Set when carrier/driver completes the load (IN_PROGRESS → COMPLETED). */
  completedAtUtcMs?: number;
  completedByUserId?: string;
  /** Updated by driver location pings during active trips. */
  lastLiveLocation?: TripLiveLocation;
  /** The truck and the driver the carrier named for this trip. A DRIVER login sees only trips naming them. */
  assignedVehicleId?: string;
  assignedDriverUserId?: string;
  /** Set while CANCEL_REQUESTED, and kept once CANCELLED. The audit row keeps the reason code; only this keeps the note. */
  cancelRequest?: { reasonCode: TripCancelReasonCode; note?: string; requestedAtUtcMs: number };
} & SoftDeleteFields;

export type EwayBillNotNeededReason = "BELOW_THRESHOLD" | "GOODS_EXEMPT" | "OTHER";
export type EwayBillProblemReason = "NOT_FOUND" | "CANCELLED" | "DETAILS_DO_NOT_MATCH" | "OTHER";

/**
 * What the shipper typed from a bill made on the government portal, or their statement that none is needed.
 * naviG8r never makes or changes the bill itself. Role-by-role visibility lives in ewayBill.ts.
 */
export type EwayBill = {
  kind: "BILL" | "NOT_NEEDED";
  billNumber?: string;
  billDate?: string;
  makerGstin?: string;
  invoiceNumber?: string;
  notNeededReason?: EwayBillNotNeededReason;
  notNeededNote?: string;
  /** Part B, typed in by the shipper or the shipment's carrier after the truck was added on the portal. */
  truckNumber?: string;
  validUntilUtcMs?: number;
  truckEnteredByUserId?: string;
  enteredAtUtcMs: number;
  enteredByUserId: string;
  /** Ops looked the bill up on the portal by hand. Any edit clears it. */
  check?: {
    result: "FOUND" | "PROBLEM";
    problemReason?: EwayBillProblemReason;
    checkedAtUtcMs: number;
    checkedByUserId: string;
  };
};

export type PodPhotoContentType = "image/jpeg" | "image/png" | "image/webp";

export type PodPhoto = {
  /** Made by the server; also the file name, so it is never taken from a request. */
  id: string;
  contentType: PodPhotoContentType;
  bytes: number;
  sha256: string;
  uploadedAtUtcMs: number;
  uploadedByUserId: string;
};

export type Shipment = {
  id: string;
  anchorTripId: string;
  carrierId: string;
  /** Set when booked with a logged-in customer; used to scope GET /shipments. */
  customerOrgId?: string;
  customerOrgName: string;
  /** Normalized India mobile; optional on anonymous book so the same user can list via OTP + phone match. */
  bookedByPhone?: string;
  /** Set when POST /shipments/book includes a valid Bearer token (even without a CUSTOMER org). */
  bookedByUserId?: string;
  weightKg: number;
  pickupAddress: string;
  dropAddress: string;
  /** Optional location-based pickup. */
  pickup?: GeoPoint;
  /** Optional location-based drop. */
  drop?: GeoPoint;
  status: ShipmentStatus;
  /** When carrier accepted the customer booking (PENDING_CARRIER_ACCEPT → BOOKED). */
  acceptedAtUtcMs?: number;
  acceptedByUserId?: string;
  // Money in paise
  grossPaise: number;
  commissionPaise: number;
  netToCarrierPaise: number;
  paymentId: string;
  podAtUtcMs: number | null;
  podAcceptedAtUtcMs?: number;
  podAcceptedByUserId?: string;
  /** User who submitted driver POD (ops release follows). */
  podSubmittedByUserId?: string;
  podNotes?: string;
  /** What is known about each proof of delivery photo. The photo itself is a file on disk (podPhotos.ts). */
  podPhotos?: PodPhoto[];
  firstPayoutEligibleAtUtcMs: number | null;
  payoutBatchCutoffUtcMs: number | null;
  createdAtUtcMs: number;
  updatedAtUtcMs: number;
  /** ERP load / dispatch order id (unique per customerOrgId when set). */
  externalLoadId?: string;
  /** Integration source label, e.g. generic, tally, zoho. */
  externalSource?: string;
  integrationConnectionId?: string;
  /** ERP metadata (PO number, cost center, etc.). */
  metadata?: Record<string, string>;
  /** Monotonic sequence for integration webhooks per shipment. */
  integrationSequence?: number;
  ewayBill?: EwayBill;
  /** When its trip started while its checkout was not done, which closed it as FAILED_CARRIER_REFUNDED (owner, 23 Oct 2026). */
  leftBehindAtUtcMs?: number;
  /** Set when the booking closed because no payment arrived within the unpaid-booking window. */
  unpaidBookingExpiredAtUtcMs?: number;
} & SoftDeleteFields;

export type PaymentProviderId = "MOCK" | "RAZORPAY";

export type Payment = {
  id: string;
  shipmentId: string;
  amountPaise: number;
  status: PaymentStatus;
  provider: PaymentProviderId;
  /** MOCK ref, Razorpay order id once created, or payment id alias for debugging */
  providerRef: string;
  /** Set after Razorpay order create (manual authorize/capture flow). */
  razorpayOrderId?: string;
  /** Set after payment authorized (checkout success / webhook). */
  razorpayPaymentId?: string;
  /** The Razorpay payment captured after the shipment was cancelled, which Finance refunds; razorpayPaymentId keeps the earlier one. */
  capturedAfterCancelRazorpayPaymentId?: string;
  createdAtUtcMs: number;
  updatedAtUtcMs: number;
} & SoftDeleteFields;

export type LedgerLine = {
  id: string;
  shipmentId: string;
  carrierId: string;
  grossPaise: number;
  commissionPaise: number;
  netToCarrierPaise: number;
  podAtUtcMs: number;
  firstPayoutEligibleAtUtcMs: number;
  payoutBatchCutoffUtcMs: number;
  status: LedgerLineStatus;
  createdAtUtcMs: number;
  paidAtUtcMs: number | null;
  /** Set while a RazorpayX payout request for this line has no clear answer. The next run resends exactly that
   *  request (this key and fund account), so RazorpayX recognises it instead of paying twice. */
  payoutAttemptKey?: string;
  payoutAttemptFundAccountId?: string;
  /** Earlier payout requests for this line that definitely failed. Part of the next request's key, so a new
   *  attempt gets a new key, while a restored store whose week has the same lines, bank account and count
   *  rebuilds the key it already sent. To pay a line again by hand after a recorded payout failed later (say,
   *  reversed), stop the API, set it back to ACCRUED, delete the two fields above and add 1 here (empty counts
   *  as 0); otherwise RazorpayX returns its old answer and no money moves. */
  payoutFailedAttempts?: number;
} & SoftDeleteFields;

export type PayoutTransferStatus =
  | "BOOKKEEPING_PAID"
  | "PROCESSING"
  | "PAID"
  | "FAILED"
  | "SKIPPED_NO_FUND_ACCOUNT";

/** Per-carrier transfer within a payout batch (one carrier may have many ledger lines). */
export type PayoutTransfer = {
  carrierId: string;
  netToCarrierPaise: number;
  lineIds: string[];
  status: PayoutTransferStatus;
  /** RazorpayX payout id when a real transfer was initiated. */
  providerPayoutId?: string;
  error?: string;
};

export type PayoutBatch = {
  id: string;
  /** Earliest week due across all carriers when the run started (the run time when nothing was due). Each
   *  carrier is paid for its own earliest week, so a carrier's week is on its ledger lines (the carrier
   *  payout history shows that one). */
  cutoffUtcMs: number;
  createdAtUtcMs: number;
  totalNetToCarrierPaise: number;
  lineIds: string[];
  /** "BOOKKEEPING" (no money movement) or "RAZORPAYX" (real payouts). */
  provider: "BOOKKEEPING" | "RAZORPAYX";
  transfers: PayoutTransfer[];
};

export type IntegrationConnectionStatus = "ACTIVE" | "REVOKED";

export type IntegrationPaymentPolicy = "erp_preauthorized" | "portal_checkout";

export type IntegrationApiScope = "loads:read" | "loads:write" | "webhooks:manage";

export type IntegrationConnection = {
  id: string;
  orgId: string;
  displayName: string;
  status: IntegrationConnectionStatus;
  webhookUrl?: string;
  webhookSecret?: string;
  paymentPolicy: IntegrationPaymentPolicy;
  externalSource: string;
  createdAtUtcMs: number;
  updatedAtUtcMs: number;
} & SoftDeleteFields;

export type IntegrationApiKey = {
  id: string;
  keyId: string;
  secretHash: string;
  orgId: string;
  connectionId: string;
  scopes: IntegrationApiScope[];
  status: "ACTIVE" | "REVOKED";
  expiresAtUtcMs: number | null;
  lastUsedAtUtcMs: number | null;
  createdAtUtcMs: number;
};

export type IntegrationIdempotencyRecord = {
  key: string;
  orgId: string;
  shipmentId: string;
  createdAtUtcMs: number;
};

export type IntegrationEventType =
  | "load.created"
  | "load.payment_authorized"
  | "load.carrier_assigned"
  | "load.carrier_accepted"
  | "load.in_transit"
  | "load.location_updated"
  | "load.pod_submitted"
  | "load.delivered"
  | "load.cancelled";

export type IntegrationEvent = {
  id: string;
  orgId: string;
  shipmentId: string;
  externalLoadId?: string;
  eventType: IntegrationEventType;
  sequence: number;
  payload: Record<string, unknown>;
  occurredAtUtcMs: number;
  createdAtUtcMs: number;
};

export type IntegrationWebhookDeliveryStatus = "PENDING" | "DELIVERED" | "DEAD";

export type IntegrationWebhookDelivery = {
  id: string;
  eventId: string;
  orgId: string;
  connectionId: string;
  webhookUrl: string;
  payloadJson: string;
  status: IntegrationWebhookDeliveryStatus;
  attempts: number;
  nextRetryAtUtcMs: number;
  lastHttpStatus: number | null;
  lastError: string | null;
  deliveredAtUtcMs: number | null;
  createdAtUtcMs: number;
  updatedAtUtcMs: number;
  leaseId?: string | null;
  leaseUntilUtcMs?: number | null;
};

export type PushDevice = {
  id: string;
  installationId: string;
  userId: string;
  platform: "ANDROID";
  tokenCiphertext: string;
  tokenHash: string;
  environment: "DEVELOPMENT" | "PRODUCTION";
  consentedAtUtcMs: number;
  permissionGrantedHint: boolean;
  channelEnabledHint: boolean;
  ownershipGeneration: number;
  createdAtUtcMs: number;
  updatedAtUtcMs: number;
  lastSeenAtUtcMs: number;
  revokedAtUtcMs: number | null;
};

export type PushIntent = {
  id: string;
  notificationId: string;
  recipientUserId: string;
  recipientOrgId: string;
  shipmentId: string;
  presentationKey: string;
  createdAtUtcMs: number;
  expiresAtUtcMs: number;
};

export type PushDeliveryStatus = "PENDING" | "ACCEPTED" | "SUPPRESSED" | "INVALID_TOKEN" | "PERMANENT_FAILURE" | "EXPIRED";

export type PushDelivery = {
  id: string;
  intentId: string;
  deviceId: string;
  ownershipGeneration: number;
  status: PushDeliveryStatus;
  attempts: number;
  nextAttemptAtUtcMs: number;
  leaseId: string | null;
  leaseUntilUtcMs: number | null;
  providerAcceptedAtUtcMs: number | null;
  lastErrorCode: string | null;
  createdAtUtcMs: number;
  updatedAtUtcMs: number;
};
