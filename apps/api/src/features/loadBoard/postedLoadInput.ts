/**
 * Reads a shipper's "Post a load" form into the fields of a posted load. The earliest pickup is today or later and the
 * latest is on or after it and at most 366 days ahead (owner, Nov 2026). Size is optional, but a size that is sent must
 * be whole. Each refusal is a plain error code, as the route form's are. Fields it does not read, such as the note an
 * older app sends, are ignored, as the route form ignores them.
 */
import { MAX_WEIGHT_KG } from "../../services.ts";
import {
  indiaToday,
  type PostedLoad,
  type PostedLoadPackages,
  type PostedLoadPlace,
} from "./postedLoad.ts";

const MAX_CITY_LENGTH = 80;
// A town name: letters in any script with their vowel signs, spaces, dots, apostrophes and hyphens. Carriers see it
// on the board and in alerts, so it holds the town only, never a street address or a phone number.
const TOWN_NAME = /^[\p{L}\p{M} .'-]+$/u;
const MAX_PACKAGE_COUNT = 10_000;
// Generous: a 40-foot container is about 1,200 cm or 480 inches long, and about 68 cubic metres.
const MAX_PACKAGE_SIDE = 10_000;
const MAX_TOTAL_VOLUME = 100_000;
// The app's picker offers 365 days from India's today; one more day spares a phone whose clock runs ahead.
const MAX_DAYS_AHEAD = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

function place(raw: any, name: "from" | "to"): PostedLoadPlace {
  const city = typeof raw?.city === "string" ? raw.city.trim() : "";
  const { lat, lng } = raw ?? {};
  const pointOk = typeof lat === "number" && Number.isFinite(lat) && lat >= -90 && lat <= 90
    && typeof lng === "number" && Number.isFinite(lng) && lng >= -180 && lng <= 180;
  if (!city || city.length > MAX_CITY_LENGTH || !TOWN_NAME.test(city) || !pointOk) throw new Error(`invalid_${name}`);
  return { city, lat, lng };
}

const positiveUpTo = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0 && value <= max;

function packages(raw: any): PostedLoadPackages {
  if (raw?.kind === "SIZES") {
    const { count, length, width, height, unit } = raw;
    const sidesOk = [length, width, height].every((side) => positiveUpTo(side, MAX_PACKAGE_SIDE));
    if (Number.isInteger(count) && count >= 1 && count <= MAX_PACKAGE_COUNT && sidesOk && (unit === "INCHES" || unit === "CENTIMETRES")) {
      return { kind: "SIZES", count, length, width, height, unit };
    }
  }
  if (raw?.kind === "TOTAL_VOLUME") {
    const { volume, unit } = raw;
    if (positiveUpTo(volume, MAX_TOTAL_VOLUME) && (unit === "CUBIC_FEET" || unit === "CUBIC_METRES")) return { kind: "TOTAL_VOLUME", volume, unit };
  }
  throw new Error("invalid_packages");
}

/** A real calendar day written YYYY-MM-DD (2026-02-30 is refused). */
function calendarDay(raw: unknown, name: string): string {
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new Error(`invalid_${name}`);
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== raw) throw new Error(`invalid_${name}`);
  return raw;
}

export type PostedLoadFields = Pick<PostedLoad, "from" | "to" | "weightKg" | "packages" | "earliestPickupDate" | "latestPickupDate">;

export function readPostedLoadInput(body: any, nowUtcMs: number): PostedLoadFields {
  const from = place(body?.from, "from");
  const to = place(body?.to, "to");
  const weightKg = body?.weightKg;
  if (!positiveUpTo(weightKg, MAX_WEIGHT_KG)) throw new Error("invalid_weightKg");
  const earliestPickupDate = calendarDay(body?.earliestPickupDate, "earliestPickupDate");
  const latestPickupDate = calendarDay(body?.latestPickupDate, "latestPickupDate");
  const today = indiaToday(nowUtcMs);
  if (earliestPickupDate < today) throw new Error("earliest_pickup_in_the_past");
  if (latestPickupDate < earliestPickupDate) throw new Error("latest_pickup_before_earliest");
  if (latestPickupDate > indiaToday(nowUtcMs + MAX_DAYS_AHEAD * DAY_MS)) throw new Error("latest_pickup_too_far_ahead");
  const sizeGiven = body?.packages != null;
  return { from, to, weightKg, ...(sizeGiven ? { packages: packages(body.packages) } : {}), earliestPickupDate, latestPickupDate };
}
