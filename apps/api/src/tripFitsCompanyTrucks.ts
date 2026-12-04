/**
 * Whether a carrier's trucks can carry a trip (owner, 3 Dec 2026). Adding a trip needs one active truck of the same
 * size or bigger that carries at least the trip's kilograms; naming a truck for a trip needs that truck to carry
 * them. Shippers book by the trip's size and kilograms, so a trip no truck can carry was priced and booked wrongly.
 */
import { ApiError } from "./services.ts";
import { isActiveEntity } from "./softDelete.ts";
import { unfinishedTripsOfTruck } from "./tripAssignmentRules.ts";
import type { Store } from "./store.ts";
import type { AnchorTrip, Vehicle, VehicleClass } from "./types.ts";

const SIZES_SMALLEST_FIRST: readonly string[] = ["SMALL", "MEDIUM", "LARGE"];
const SIZE_WORDS: Record<VehicleClass, string> = { SMALL: "Small", MEDIUM: "Medium", LARGE: "Large" };

/** "1,00,000 kg", grouped as the app shows weights. */
export const kilogramsLabel = (kilograms: number) => `${kilograms.toLocaleString("en-IN")} kg`;

const sizeRank = (size: string) => SIZES_SMALLEST_FIRST.indexOf(size);

export function requireTruckForNewTrip(store: Store, carrierId: string, tripSize: unknown, tripCapacityKg: number): void {
  if (typeof tripSize !== "string" || sizeRank(tripSize) < 0) {
    throw new ApiError("invalid_vehicleClass", { detail: "Choose a truck size.", field: "vehicleClass" });
  }
  const trucks = [...store.vehicles.values()].filter((truck) => truck.orgId === carrierId && isActiveEntity(truck));
  if (trucks.length === 0) {
    throw new ApiError("company_has_no_trucks", { detail: "Add a truck before adding a trip. To add a truck, invite its driver from Profile." }, 409);
  }
  const bigEnough = trucks.filter((truck) => sizeRank(truck.vehicleClass) >= sizeRank(tripSize));
  if (bigEnough.some((truck) => truck.capacityKg >= tripCapacityKg)) return;
  // Named so the office can lower the kilograms to what a truck of this size can carry. With none of this size or
  // bigger, the biggest size is named instead, so the office can lower the size.
  const biggest = bigEnough.length > 0
    ? bigEnough.reduce((most, truck) => (truck.capacityKg > most.capacityKg ? truck : most))
    : trucks.reduce((bigger, truck) => {
      const bySize = sizeRank(truck.vehicleClass) - sizeRank(bigger.vehicleClass);
      return bySize > 0 || (bySize === 0 && truck.capacityKg > bigger.capacityKg) ? truck : bigger;
    });
  throw new ApiError("no_truck_fits_trip", {
    detail: `None of your trucks can carry this. Your biggest truck is a ${SIZE_WORDS[biggest.vehicleClass]} truck that carries ${kilogramsLabel(biggest.capacityKg)}.`,
  }, 409);
}

export function requireTruckCarriesTrip(truck: Vehicle, trip: AnchorTrip): void {
  if (truck.capacityKg >= trip.capacityKg) return;
  throw new ApiError("truck_too_small_for_trip", {
    detail: `This truck carries ${kilogramsLabel(truck.capacityKg)}. The trip offers ${kilogramsLabel(trip.capacityKg)}. Choose a bigger truck.`,
    field: "vehicleId",
  }, 409);
}

/**
 * Lowering a truck's kilograms may not leave it carrying less than an unfinished trip it is named on. Only a
 * lowering is refused, so a truck named on a trip from before this rule can still be edited or raised.
 */
export function requireLoweredCapacityStillCarriesTrips(store: Store, truck: Vehicle, newCapacityKg: number): void {
  if (newCapacityKg >= truck.capacityKg) return;
  const tripKilograms = unfinishedTripsOfTruck(store, truck.id).map((trip) => trip.capacityKg);
  const mostOffered = Math.max(0, ...tripKilograms);
  if (newCapacityKg >= mostOffered) return;
  throw new ApiError("truck_too_small_for_trip", {
    detail: `This truck is on a trip that offers ${kilogramsLabel(mostOffered)}. Enter ${kilogramsLabel(mostOffered)} or more.`,
    field: "vehicleCapacityKg",
  }, 409);
}
