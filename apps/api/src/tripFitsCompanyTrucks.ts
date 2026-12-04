/**
 * Whether a carrier's trucks can carry a trip (owner, 3 Dec 2026). Adding a trip needs one active truck of the trip's
 * own size that carries at least its kilograms: the sizes offered are the sizes of the company's own trucks (owner,
 * round 6). Naming a truck for a trip needs that truck to carry the kilograms. Shippers book and pay by the trip's size.
 */
import { ApiError } from "./services.ts";
import { isActiveEntity } from "./softDelete.ts";
import { unfinishedTripsOfTruck } from "./tripAssignmentRules.ts";
import type { Store } from "./store.ts";
import type { AnchorTrip, Vehicle, VehicleClass } from "./types.ts";

const SIZE_WORDS: Record<VehicleClass, string> = { SMALL: "Small", MEDIUM: "Medium", LARGE: "Large" };

/** "1,00,000 kg", grouped as the app shows weights. */
export const kilogramsLabel = (kilograms: number) => `${kilograms.toLocaleString("en-IN")} kg`;

export function requireTruckForNewTrip(store: Store, carrierId: string, tripSize: unknown, tripCapacityKg: number): void {
  if (typeof tripSize !== "string" || !Object.hasOwn(SIZE_WORDS, tripSize)) {
    throw new ApiError("invalid_vehicleClass", { detail: "Choose a truck size.", field: "vehicleClass" });
  }
  const trucks = [...store.vehicles.values()].filter((truck) => truck.orgId === carrierId && isActiveEntity(truck));
  if (trucks.length === 0) {
    throw new ApiError("company_has_no_trucks", { detail: "Add a truck before adding a trip. To add a truck, add its driver with Add driver on Profile." }, 409);
  }
  const sizeWord = SIZE_WORDS[tripSize as VehicleClass];
  const sameSize = trucks.filter((truck) => truck.vehicleClass === tripSize);
  if (sameSize.length === 0) {
    throw new ApiError("no_truck_fits_trip", { detail: `You have no ${sizeWord} truck. Choose a size you have.`, field: "vehicleClass" }, 409);
  }
  const mostKilograms = Math.max(...sameSize.map((truck) => truck.capacityKg));
  if (mostKilograms >= tripCapacityKg) return;
  const limit = kilogramsLabel(mostKilograms);
  throw new ApiError("no_truck_fits_trip", { detail: `Your biggest ${sizeWord} truck carries ${limit}. Enter ${limit} or less.`, field: "capacityKg" }, 409);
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
