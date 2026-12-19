import { randomUUID } from "node:crypto";
import { AppError, type BusinessDayClock, type StarterStaffLanguage } from "@waitron/shared";
import { asc, sql, inArray } from "drizzle-orm";
import "./errors.js";
import type { Transaction } from "./client.js";
import { dayCutoverChanges } from "./schema/day-cutover-changes.js";
import { settings } from "./schema/settings.js";
import { decodeSettingsRow, readSettings, saveSettings, type SettingsRead } from "./settings.js";
import {
  VENUE_SETTINGS,
  BUSINESS_DAY_SETTINGS,
  type BankAccount,
  type VenueSettings,
} from "./venue-settings.js";

function requireVenue<T>(read: SettingsRead<T>): SettingsRead<T> {
  if (read.revision === 0) throw new AppError("venue.not_found", {});
  return read;
}

export async function readVenueSettings(tx: Transaction): Promise<SettingsRead<VenueSettings>> {
  return requireVenue(await readSettings(tx, VENUE_SETTINGS));
}

export async function createVenueSettings(
  tx: Transaction,
  doc: VenueSettings,
  personId: string | null,
): Promise<void> {
  await saveSettings(tx, VENUE_SETTINGS, { doc, expectedRevision: 0, personId });
}

export async function saveVenueFields(
  tx: Transaction,
  fields: Partial<VenueSettings>,
  personId: string | null,
): Promise<void> {
  const current = await readVenueSettings(tx);
  await saveSettings(tx, VENUE_SETTINGS, {
    doc: { ...current.doc, ...fields },
    expectedRevision: current.revision,
    personId,
  });
}

export async function readCloudVenueId(tx: Transaction): Promise<string | null> {
  return (await readVenueSettings(tx)).doc.cloudVenueId;
}

export async function readVenueStaffLanguage(
  tx: Transaction,
): Promise<StarterStaffLanguage | null> {
  return (await readVenueSettings(tx)).doc.staffLanguage;
}

export async function saveCloudVenueId(tx: Transaction, venueId: string): Promise<void> {
  await saveVenueFields(tx, { cloudVenueId: venueId }, null);
}

export async function forgetCloudVenueId(tx: Transaction): Promise<void> {
  await saveVenueFields(tx, { cloudVenueId: null, skippedMenus: undefined }, null);
}

export async function readStreamId(tx: Transaction): Promise<string | null> {
  return (await readVenueSettings(tx)).doc.streamId;
}

export async function ensureStreamId(tx: Transaction): Promise<string> {
  const id = await readStreamId(tx);
  if (id !== null) return id;
  const created = randomUUID();
  await saveVenueFields(tx, { streamId: created }, null);
  return created;
}

export interface Venue {
  name: string;
  invoiceLocales: string[];
  fiscalTerritory: string;
  addressLine1: string | null;
  addressLine2: string | null;
  postalCode: string | null;
  city: string | null;
  province: string | null;
  /** As stored and never validated: the zone repair has to read an invalid one. */
  timeZone: string;
  /** As stored: "HH:MM:SS". */
  dayCutover: string;
}

export interface VenuePlace {
  holidayArea?: VenueSettings["holidayArea"];
  province: string | null;
  city: string | null;
}

export async function readVenue(tx: Transaction): Promise<Venue> {
  return venueOf(await clockRows(tx));
}

/** {@link readVenue} and the venue's bank account from the same read. */
export async function readVenueAndBankAccount(
  tx: Transaction,
): Promise<{ venue: Venue; bankAccount: BankAccount | null }> {
  const rows = await clockRows(tx);
  return { venue: venueOf(rows), bankAccount: rows.doc.bankAccount };
}

function venueOf({ first, doc, businessDay }: Awaited<ReturnType<typeof clockRows>>): Venue {
  return {
    name: doc.name,
    invoiceLocales: doc.invoiceLocales,
    fiscalTerritory: doc.fiscalTerritory,
    addressLine1: doc.addressLine1,
    addressLine2: doc.addressLine2,
    postalCode: doc.postalCode,
    city: doc.city,
    province: doc.province,
    timeZone: businessDay.timeZone,
    dayCutover: first.dayCutover!,
  };
}

export async function readBusinessDayRevision(tx: Transaction): Promise<number> {
  return requireVenue(await readSettings(tx, BUSINESS_DAY_SETTINGS)).revision;
}

export async function readVenueInvoiceLocales(tx: Transaction): Promise<string[]> {
  return (await readVenueSettings(tx)).doc.invoiceLocales;
}

function storedCutover(value: string): string {
  return /^([01]\d|2[0-3]):[0-5]\d:00$/.test(value) ? value.slice(0, 5) : value;
}

async function clockRows(tx: Transaction) {
  const rows = await tx
    .select({
      effectiveBusinessDay: dayCutoverChanges.effectiveBusinessDay,
      dayCutover: dayCutoverChanges.dayCutover,
      document: {
        module: settings.module,
        version: settings.version,
        revision: settings.revision,
        doc: settings.doc,
      },
    })
    .from(settings)
    .leftJoin(dayCutoverChanges, sql`true`)
    .where(inArray(settings.module, ["venue", "business_day"]))
    .orderBy(asc(dayCutoverChanges.effectiveBusinessDay));
  const doc = requireVenue(
    decodeSettingsRow(
      rows.find((row) => row.document?.module === "venue")?.document ?? undefined,
      VENUE_SETTINGS,
    ),
  ).doc;
  const businessDay = requireVenue(
    decodeSettingsRow(
      rows.find((row) => row.document?.module === "business_day")?.document ?? undefined,
      BUSINESS_DAY_SETTINGS,
    ),
  ).doc;
  const dayRows = rows.filter((row) => row.document?.module === "venue");
  const first = dayRows[0]!;
  if (first.effectiveBusinessDay === null) throw new AppError("venue.not_found", {});
  return { rows: dayRows, first, doc, businessDay };
}

export async function readVenueClockAndPlace(
  tx: Transaction,
): Promise<{ clock: BusinessDayClock; place: VenuePlace }> {
  const { rows, first, doc, businessDay } = await clockRows(tx);
  return {
    clock: {
      timeZone: businessDay.timeZone,
      dayCutover: storedCutover(first.dayCutover!),
      cutoverChanges: rows.slice(1).map((row) => ({
        effectiveBusinessDay: row.effectiveBusinessDay!,
        dayCutover: storedCutover(row.dayCutover!),
      })),
    },
    place: { province: doc.province, city: doc.city, holidayArea: doc.holidayArea },
  };
}

export async function readVenueClock(tx: Transaction): Promise<BusinessDayClock> {
  return (await readVenueClockAndPlace(tx)).clock;
}
