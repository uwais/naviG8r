/**
 * Whether a carrier's trucks can carry a trip (owner, 3 Dec 2026). Adding a trip needs one active truck of the same
 * size or bigger that carries at least the trip's kilograms; naming a truck for a trip needs that truck to carry
 * them. Shippers book by the trip's size and kilograms, so a trip no truck can carry was priced and booked wrongly.
 */
import { ApiError } from "./services.ts";
import { isActiveEntity } from "./softDelete.ts";
import type { Store } from "./store.ts";
import type { AnchorTrip, Vehicle, VehicleClass } from "./types.ts";

const SIZES_SMALLEST_FIRST: readonly string[] = ["SMALL", "MEDIUM", "LARGE"];
const SIZE_WORDS: Record<VehicleClass, string> = { SMALL: "Small", MEDIUM: "Medium", LARGE: "Large" };

/** "1,00,000 kg", grouped as the app shows weights. */
const kilogramsInWords = (kilograms: number) => `${kilograms.toLocaleString("en-IN")} kg`;

const sizeRank = (size: string) => SIZES_SMALLEST_FIRST.indexOf(size);

export function requireTruckForNewTrip(store: Store, carrierId: string, tripSize: unknown, tripCapacityKg: number): void {
  if (typeof tripSize !== "string" || sizeRank(tripSize) < 0) {
    throw new ApiError("invalid_vehicleClass", { detail: "Choose a truck size.", field: "vehicleClass" });
  }
  const trucks = [...store.vehicles.values()].filter((truck) => truck.orgId === carrierId && isActiveEntity(truck));
  if (trucks.length === 0) {
    throw new ApiError("company_has_no_trucks", { detail: "Add a truck before adding a trip. To add a truck, invite its driver from Profile." }, 409);
  }
  if (trucks.some((truck) => sizeRank(truck.vehicleClass) >= sizeRank(tripSize) && truck.capacityKg >= tripCapacityKg)) return;
  const biggest = trucks.reduce((bigger, truck) => {
    const bySize = sizeRank(truck.vehicleClass) - sizeRank(bigger.vehicleClass);
    return bySize > 0 || (bySize === 0 && truck.capacityKg > bigger.capacityKg) ? truck : bigger;
  });
  throw new ApiError("no_truck_fits_trip", {
    detail: `None of your trucks can carry this. Your biggest truck is a ${SIZE_WORDS[biggest.vehicleClass]} truck that carries ${kilogramsInWords(biggest.capacityKg)}.`,
  }, 409);
}

export function requireTruckCarriesTrip(truck: Vehicle, trip: AnchorTrip): void {
  if (truck.capacityKg >= trip.capacityKg) return;
  throw new ApiError("truck_too_small_for_trip", {
    detail: `This truck carries ${kilogramsInWords(truck.capacityKg)}. The trip offers ${kilogramsInWords(trip.capacityKg)}. Choose a bigger truck.`,
    field: "vehicleId",
  }, 409);
}
