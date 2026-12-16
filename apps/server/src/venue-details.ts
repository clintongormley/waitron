import { eq, sql } from "drizzle-orm";
import {
  readVenueAndBankAccount,
  saveVenueFields,
  taxpayer as taxpayerTable,
  type Transaction,
} from "@waitron/db";
import { findAdministrativeArea, findAdministrativeAreaByPostalCode } from "@waitron/country";
import { getCountryPack } from "@waitron/country-packs";
import { readBusinessDayClockModel } from "./business-day-start.js";
import {
  AppError,
  classifySavedTimeZone,
  classifyTimeZone,
  cutoverForBusinessDay,
} from "@waitron/shared";
import type {
  BusinessDayClockModel,
  VenueDetailField,
  VenueDetailsModel,
  VenueDetailValues,
  VenueDetailWrite,
} from "./venue-detail-types.js";
import "./errors.js";

const fields: readonly VenueDetailField[] = [
  "name",
  "addressLine1",
  "addressLine2",
  "postalCode",
  "city",
  "province",
  "timeZone",
  "dayCutover",
];
export const readOnlyVenueFields: ReadonlySet<string> = new Set([
  "country",
  "legalName",
  "taxId",
  "fiscalTerritory",
  "taxpayerDomicile",
]);
const nullable = new Set<VenueDetailField>([
  "addressLine1",
  "addressLine2",
  "postalCode",
  "city",
  "province",
]);

function invalid(field: string, reason: string): never {
  throw new AppError("venue.detail_invalid", { field, reason });
}
function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) invalid(field, "type");
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: readonly string[], field: string): void {
  for (const key of Object.keys(value)) {
    if (readOnlyVenueFields.has(key)) throw new AppError("venue.detail_read_only", { field: key });
  }
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) invalid(field, "unknown_field");
  }
}
export function normalizeVenueText(value: string): string {
  return value.normalize("NFC").trim();
}
function equivalent(field: VenueDetailField, value: string | null, country: string): string | null {
  if (value === null) return null;
  const normalized = normalizeVenueText(value);
  if (field === "addressLine2" && normalized === "") return null;
  if (field === "province") {
    const pack = getCountryPack(country);
    return pack === undefined
      ? normalized
      : (findAdministrativeArea(pack, normalized)?.code ?? normalized);
  }
  if (field === "dayCutover" && /^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(normalized))
    return normalized.slice(0, 5);
  return normalized;
}
function sameDetail(
  field: VenueDetailField,
  value: string | null,
  saved: string | null,
  country: string,
  classifyValue = classifySavedTimeZone,
): boolean {
  if (field !== "timeZone")
    return equivalent(field, value, country) === equivalent(field, saved, country);
  if (value === saved) return true;
  const current = classifySavedTimeZone(saved);
  const compared = classifyValue(value);
  return (
    current.kind === "valid" && compared.kind === "valid" && current.timeZone === compared.timeZone
  );
}
/** `clockModel`, when given, is the business-day clock model this transaction already read at `at`
 * and has not changed since. */
export async function readVenueDetails(
  tx: Transaction,
  at: Date = new Date(),
  clockModel?: BusinessDayClockModel,
): Promise<VenueDetailsModel> {
  const { venue, bankAccount } = await readVenueAndBankAccount(tx);
  const [taxpayer] = await tx
    .select({
      country: taxpayerTable.country,
      taxId: taxpayerTable.taxId,
      legalName: taxpayerTable.legalName,
      domicile: taxpayerTable.taxpayerDomicile,
    })
    .from(taxpayerTable)
    .where(eq(taxpayerTable.id, 1));
  if (taxpayer === undefined) throw new AppError("venue.not_found", {});
  const issuer = {
    country: taxpayer.country,
    legalName: taxpayer.legalName,
    taxId: taxpayer.taxId,
  };
  const pack = getCountryPack(issuer.country);
  const { rows } = await tx.execute<{ sales: number }>(
    sql`select exists(select 1 from sales limit 1) as sales`,
  );
  const hasSales = Boolean(rows[0]!.sales);
  const businessDayClock = clockModel ?? (await readBusinessDayClockModel(tx, at));
  return {
    businessDayClock,
    details: {
      name: venue.name,
      addressLine1: venue.addressLine1,
      addressLine2: venue.addressLine2,
      postalCode: venue.postalCode,
      city: venue.city,
      province: venue.province,
      timeZone: venue.timeZone,
      dayCutover:
        businessDayClock.currentBusinessDay === null
          ? equivalent("dayCutover", venue.dayCutover, issuer.country)!
          : cutoverForBusinessDay(businessDayClock.clock, businessDayClock.currentBusinessDay),
    },
    issuer,
    taxpayerDomicile: taxpayer.domicile,
    bankAccount,
    hasSales,
    policy: {
      name: { decision: "allow_with_warning", reasons: ["current_details_only"] },
      addressLine1: { decision: "allow", reasons: [] },
      addressLine2: { decision: "allow", reasons: [] },
      city:
        pack === undefined
          ? { decision: "refuse", reasons: ["geography_context"] }
          : { decision: "allow_with_warning", reasons: ["holiday_geography"] },
      postalCode:
        pack === undefined ||
        (pack.administrativeAreas.length > 0 &&
          (venue.province === null || findAdministrativeArea(pack, venue.province) === undefined))
          ? { decision: "refuse", reasons: ["geography_context"] }
          : { decision: "allow_with_warning", reasons: ["current_details_only"] },
      province: { decision: "refuse", reasons: [hasSales ? "sales" : "geography_context"] },
      timeZone: { decision: "refuse", reasons: ["geography_context"] },
      dayCutover: { decision: "allow_with_warning", reasons: ["clock_effects"] },
    },
  };
}
export async function writeVenueDetails(
  tx: Transaction,
  input: VenueDetailWrite,
  at: Date = new Date(),
  personId: string | null = null,
): Promise<{ changed: boolean; model: VenueDetailsModel }> {
  const body = object(input, "body");
  keys(body, ["changes", "expected"], "body");
  const changes = object(body.changes, "changes");
  const expected = object(body.expected, "expected");
  keys(changes, fields, "changes");
  keys(expected, fields, "expected");
  for (const field of fields) {
    if (!Object.hasOwn(expected, field)) invalid(field, "type");
    const value = expected[field];
    if (typeof value !== "string" && !(value === null && nullable.has(field)))
      invalid(field, "type");
  }
  const model = await readVenueDetails(tx, at);
  const delta: Partial<VenueDetailValues> = {};
  for (const field of fields) {
    if (!Object.hasOwn(changes, field)) continue;
    const value = changes[field];
    if (typeof value !== "string" && !(value === null && nullable.has(field)))
      invalid(field, "type");
    const typed = value as string | null;
    if (sameDetail(field, typed, model.details[field], model.issuer.country, classifyTimeZone))
      continue;
    let normalized: string | null = typed === null ? null : normalizeVenueText(typed);
    if (field === "addressLine2" && normalized === "") normalized = null;
    if (field !== "addressLine2" && (normalized === null || normalized === ""))
      invalid(field, "required");
    if (
      normalized !== null &&
      ["name", "city", "addressLine1", "addressLine2"].includes(field) &&
      [...normalized].length > 200
    )
      invalid(field, "length");
    if (field === "dayCutover") {
      if (!/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(normalized!)) invalid(field, "cutover");
      throw new AppError("venue.business_day_invalid", {
        field,
        reason: "effective_date_required",
      });
    }
    if (field === "postalCode" || field === "province" || field === "city") {
      const pack = getCountryPack(model.issuer.country);
      if (pack === undefined) invalid(field, "country_unavailable");
      if (field === "province") {
        const area = findAdministrativeArea(pack, normalized!);
        if (area === undefined) invalid(field, "province");
        normalized = area.name;
      }
      if (field === "postalCode") {
        const result = pack.postalCode?.validate(normalized!);
        if (result !== undefined && !result.valid) invalid(field, "postcode");
        const province =
          model.details.province === null
            ? undefined
            : findAdministrativeArea(pack, model.details.province);
        if (pack.administrativeAreas.length > 0) {
          if (province === undefined)
            throw new AppError("venue.detail_locked", { field, reason: "geography_context" });
          const postcodeArea = findAdministrativeAreaByPostalCode(pack, normalized!);
          if (postcodeArea === undefined) invalid(field, "postcode");
          if (postcodeArea.code !== province.code) invalid(field, "postcode_province");
        }
        if (result?.valid) normalized = result.normalized;
      }
    }
    if (
      !sameDetail(
        field,
        expected[field] as string | null,
        model.details[field],
        model.issuer.country,
      )
    )
      throw new AppError("venue.detail_changed", { field });
    if (field === "province" || field === "timeZone")
      throw new AppError("venue.detail_locked", {
        field,
        reason: field === "province" && model.hasSales ? "sales" : "geography_context",
      });
    Object.assign(delta, { [field]: normalized });
  }
  if (Object.keys(delta).length === 0) return { changed: false, model };
  const venueFields: Partial<
    Pick<
      VenueDetailValues,
      "name" | "addressLine1" | "addressLine2" | "postalCode" | "city" | "province"
    >
  > = {};
  for (const field of [
    "name",
    "addressLine1",
    "addressLine2",
    "postalCode",
    "city",
    "province",
  ] as const)
    if (delta[field] !== undefined) Object.assign(venueFields, { [field]: delta[field] });
  await saveVenueFields(tx, venueFields, personId);
  return { changed: true, model: await readVenueDetails(tx, at, model.businessDayClock) };
}
