import { NEUTRAL_WORK_RULES, type CountryWorkRules } from "@waitron/country";
import { getCountryPack } from "@waitron/country-packs";
import type { PaidBreakPolicy } from "./ruleset.js";
import { eq } from "drizzle-orm";
import {
  defineSettingsDocument,
  readSettings,
  readTaxpayer,
  saveSettings,
  type Database,
  type Transaction,
} from "@waitron/db";
import { AppError, businessDayBoundaryAt, type BusinessDayClock } from "@waitron/shared";
import { payPeriodSettings } from "./schema/pay-period-settings.js";
import { readLatestPayrollEnd } from "./pay-period-reads.js";
import { readFirstEffectiveClockInDate } from "./record-reads.js";
import { isRecordDate } from "./record-dates.js";
import type { Period } from "./projection.js";
import "./errors.js";

export interface PayPeriodSettings {
  frequency: "monthly" | "weekly" | "fortnightly";
  anchorDate: string | null;
}
export function invalidPeriod(reason: string): never {
  throw new AppError("pay_period.invalid", { reason });
}
function validateSettings(settings: PayPeriodSettings): void {
  if (
    settings === null ||
    typeof settings !== "object" ||
    typeof settings.frequency !== "string" ||
    !["monthly", "weekly", "fortnightly"].includes(settings.frequency)
  )
    invalidPeriod("frequency");
  if (settings.frequency === "fortnightly") {
    if (
      !isRecordDate(settings.anchorDate) ||
      new Date(`${settings.anchorDate}T00:00:00Z`).getUTCDay() !== 1
    )
      invalidPeriod("anchor");
  } else if (settings.anchorDate !== null) invalidPeriod("anchor");
}
export function resolvePayPeriod(settings: PayPeriodSettings, localDate: string): Period {
  validateSettings(settings);
  if (!isRecordDate(localDate)) invalidPeriod("date");
  const date = new Date(`${localDate}T00:00:00Z`);
  if (settings.frequency === "monthly") {
    date.setUTCDate(1);
    const start = date.toISOString().slice(0, 10);
    date.setUTCMonth(date.getUTCMonth() + 1);
    const end = date.toISOString().slice(0, 10);
    if (!isRecordDate(end)) invalidPeriod("date_range");
    return { start, end };
  }
  const days = settings.frequency === "weekly" ? 7 : 14;
  const epoch =
    settings.frequency === "weekly"
      ? Date.parse("1970-01-05T00:00:00Z")
      : Date.parse(`${settings.anchorDate}T00:00:00Z`);
  const startAt =
    epoch + Math.floor((date.getTime() - epoch) / (days * 86400000)) * days * 86400000;
  const start = new Date(startAt).toISOString().slice(0, 10),
    end = new Date(startAt + days * 86400000).toISOString().slice(0, 10);
  if (!isRecordDate(start) || !isRecordDate(end)) invalidPeriod("date_range");
  return { start, end };
}
export async function readPayPeriodSettings(
  tx: Database | Transaction,
): Promise<PayPeriodSettings> {
  const [row] = await tx.select().from(payPeriodSettings).where(eq(payPeriodSettings.id, 1));
  return row === undefined
    ? { frequency: "monthly", anchorDate: null }
    : { frequency: row.frequency, anchorDate: row.anchorDate };
}
export async function setPayPeriodSettings(
  tx: Transaction,
  settings: PayPeriodSettings,
): Promise<void> {
  validateSettings(settings);
  await tx
    .insert(payPeriodSettings)
    .values({ id: 1, ...settings })
    .onConflictDoUpdate({ target: payPeriodSettings.id, set: settings });
}

const closeGraceField = "closeGraceDays";

function validCloseGraceDays(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10;
}

type BreakRule = CountryWorkRules["breakRule"];

function validBreak(value: unknown): value is BreakRule {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { minutes, overMinutes, counts } = value as Record<string, unknown>;
  return (
    Object.keys(value).length === 3 &&
    typeof minutes === "number" &&
    Number.isInteger(minutes) &&
    minutes >= 0 &&
    minutes <= 120 &&
    typeof overMinutes === "number" &&
    Number.isInteger(overMinutes) &&
    overMinutes >= 0 &&
    overMinutes <= 1440 &&
    typeof counts === "boolean"
  );
}

export const WORKFORCE_SETTINGS = defineSettingsDocument<{
  closeGraceDays: number;
  break: BreakRule | null;
  socialSecurityBasisPoints: number | null;
}>({
  module: "workforce",
  version: 1,
  transfers: true,
  restricted: { permission: "staff_pay.manage", values: { socialSecurityBasisPoints: null } },
  defaults: () => ({ closeGraceDays: 3, break: null, socialSecurityBasisPoints: null }),
  parse(doc) {
    if (typeof doc !== "object" || doc === null || Array.isArray(doc))
      return { ok: false, field: "doc" };
    const extra = Object.keys(doc).find(
      (key) => key !== closeGraceField && key !== "break" && key !== "socialSecurityBasisPoints",
    );
    if (extra !== undefined) return { ok: false, field: extra };
    const {
      closeGraceDays,
      break: rule,
      socialSecurityBasisPoints,
    } = doc as Record<string, unknown>;
    if (!validCloseGraceDays(closeGraceDays)) return { ok: false, field: closeGraceField };
    if (rule !== null && !validBreak(rule)) return { ok: false, field: "break" };
    if (
      socialSecurityBasisPoints !== null &&
      (typeof socialSecurityBasisPoints !== "number" ||
        !Number.isInteger(socialSecurityBasisPoints) ||
        socialSecurityBasisPoints < 0 ||
        socialSecurityBasisPoints > 10000)
    )
      return { ok: false, field: "socialSecurityBasisPoints" };
    return { ok: true, doc: { closeGraceDays, break: rule, socialSecurityBasisPoints } };
  },
});

export async function readPayPeriodCloseGraceDays(tx: Database | Transaction): Promise<number> {
  return (await readSettings(tx, WORKFORCE_SETTINGS)).doc.closeGraceDays;
}

export async function setPayPeriodCloseGraceDays(
  tx: Transaction,
  value: unknown,
  personId: string | null = null,
): Promise<void> {
  if (!validCloseGraceDays(value)) invalidPeriod(closeGraceField);
  await updateWorkforceSettings(tx, { closeGraceDays: value }, personId);
}

export async function setBreakRule(
  tx: Transaction,
  rule: BreakRule | null,
  personId: string | null = null,
  socialSecurityBasisPoints?: number | null,
) {
  if (rule !== null && !validBreak(rule)) invalidPeriod("break");
  await updateWorkforceSettings(
    tx,
    { break: rule, ...(socialSecurityBasisPoints !== undefined && { socialSecurityBasisPoints }) },
    personId,
  );
}

async function updateWorkforceSettings(
  tx: Transaction,
  change:
    | { closeGraceDays: number }
    | { break: BreakRule | null; socialSecurityBasisPoints?: number | null },
  personId: string | null,
) {
  const { revision, doc } = await readSettings(tx, WORKFORCE_SETTINGS);
  await saveSettings(tx, WORKFORCE_SETTINGS, {
    expectedRevision: revision,
    personId,
    doc: { ...doc, ...change },
  });
}

export async function readBreakRule(tx: Transaction): Promise<BreakRule> {
  const { doc } = await readSettings(tx, WORKFORCE_SETTINGS);
  if (doc.break !== null) return doc.break;
  return (await readCountryWork(tx)).breakRule;
}

export async function readCountryWork(tx: Database | Transaction): Promise<CountryWorkRules> {
  return (await readWorkDefaults(tx)).work;
}

export async function readWorkDefaults(tx: Database | Transaction) {
  const taxpayer = await readTaxpayer(tx);
  const pack = taxpayer && getCountryPack(taxpayer.country);
  return { countryCode: pack?.countryCode ?? null, work: pack?.work ?? NEUTRAL_WORK_RULES };
}

export async function readPaidBreakPolicy(tx: Transaction): Promise<PaidBreakPolicy | null> {
  const rule = await readBreakRule(tx);
  return rule.counts && rule.minutes > 0
    ? { thresholdMinutes: rule.overMinutes, allowanceMinutes: rule.minutes }
    : null;
}

export async function payPeriodCloseBoundary(
  clock: BusinessDayClock,
  periodEnd: string,
  graceDays: number,
  isHoliday: (date: string) => Promise<boolean>,
): Promise<string> {
  const date = new Date(`${periodEnd}T00:00:00Z`);
  while (graceDays > 0) {
    const weekday = date.getUTCDay();
    if (weekday > 0 && weekday < 6 && !(await isHoliday(date.toISOString().slice(0, 10)))) {
      graceDays--;
    }
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return businessDayBoundaryAt(clock, date.toISOString().slice(0, 10));
}

export async function readNextMonthlyPayPeriod(tx: Transaction): Promise<Period | null> {
  const settings = await readPayPeriodSettings(tx);
  if (settings.frequency !== "monthly") return null;
  const end = await readLatestPayrollEnd(tx);
  if (end !== null) return resolvePayPeriod(settings, end);
  const first = await readFirstEffectiveClockInDate(tx);
  return first === null ? null : resolvePayPeriod(settings, first);
}
