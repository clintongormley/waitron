import { isDeepStrictEqual } from "node:util";
import type { Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { fillImportedAddresses } from "@waitron/venue-service";
import { parseBookingProfile } from "./online/profile.js";
import { ONLINE_BOOKING_SETTINGS } from "./online/settings.js";
import "./errors.js";

type Row = Readonly<Record<string, unknown>>;

function refuse(field: string): never {
  const column = field === "largestParty" ? "largest_party" : field;
  throw new AppError("setup.request_invalid", { field: `booking_profiles.${column}` });
}

function document(row: Row, column: string): unknown {
  const value = row[column] ?? "null";
  try {
    return JSON.parse(typeof value === "string" ? value : "");
  } catch {
    refuse(column);
  }
}

/** An export empties the id of a zone it leaves behind; a stand-in lets the parser check the rest. */
function zonesOf(row: Row): unknown {
  if (row.zones === null) return null;
  const zones = document(row, "zones");
  if (!Array.isArray(zones)) refuse("zones");
  return zones.map((zone, i) => (zone?.zoneId === null ? { ...zone, zoneId: `left ${i}` } : zone));
}

/** The parser also trims, sorts and fills in, so a row it would change was never saved. */
function validateProfile(row: Row): void {
  const profile: Row = {
    name: row.name,
    colour: row.colour ?? null,
    arrivals: document(row, "arrivals"),
    largestParty: row.largest_party ?? null,
    zones: zonesOf(row),
    accept: document(row, "accept"),
  };
  let wrong: string | undefined;
  try {
    const parsed: Row = { ...parseBookingProfile(profile) };
    wrong = Object.keys(profile).find((key) => !isDeepStrictEqual(parsed[key], profile[key]));
  } catch (error) {
    if (!(error instanceof AppError)) throw error;
    wrong = String(error.params.field);
  }
  if (wrong !== undefined) refuse(wrong);
}

export const BOOKINGS_CONFIGURATION_TRANSFER = {
  kind: "tables",
  tables: [
    {
      name: "booking_profiles",
      jsonReferences: [{ column: "zones", paths: [["*", "zoneId"]] }],
    },
  ],
  validate: (tables: Readonly<Record<string, readonly Row[]>>): void => {
    const names = new Set<string>();
    for (const row of tables.booking_profiles ?? []) {
      validateProfile(row);
      const name = JSON.stringify([row.department_id, row.name]);
      if (names.has(name)) refuse("name");
      names.add(name);
    }
  },
  afterImport: (tx: Transaction): Promise<void> =>
    fillImportedAddresses(tx, ONLINE_BOOKING_SETTINGS),
} as const;
