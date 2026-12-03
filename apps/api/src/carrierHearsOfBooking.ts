/**
 * Whether the carrier on a booking may hear of it yet. notifications.ts sends only the shipper's notices until it may.
 */
import { bookingReadyToAccept } from "./services.ts";
import type { Store } from "./store.ts";
import type { Shipment } from "./types.ts";

/**
 * Owner, 28 Nov 2026: the carrier hears of a booking only once it can be accepted (bookingReadyToAccept), and never
 * of one that closed before then: expired unpaid, left behind by its trip, or cancelled by Finance while unpaid.
 * A carrier already told of a booking keeps hearing of it. That comes from the stored notices, not the booking's
 * state now, so a cancel or a server restart does not change it.
 */
export function carrierHearsOf(store: Store, shipment: Shipment, carrierWasTold = false): boolean {
  if (carrierWasTold) return true;
  if (shipment.status === "PENDING_CARRIER_ACCEPT") return bookingReadyToAccept(store, shipment);
  return shipment.status !== "FAILED_CARRIER_REFUNDED";
}

/** The shipments the carrier organization on them has a stored notice about. */
export function shipmentsTheCarrierWasToldOf(store: Store): Set<string> {
  const told = new Set<string>();
  for (const notice of store.notifications.values()) {
    if (notice.shipmentId && notice.recipientOrgId === store.shipments.get(notice.shipmentId)?.carrierId) told.add(notice.shipmentId);
  }
  return told;
}
