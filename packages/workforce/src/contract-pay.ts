import { isDeepStrictEqual } from "node:util";
import { eq, inArray, isNotNull, and } from "drizzle-orm";
import { readSettings, type Database, type Transaction } from "@waitron/db";
import { AppError, MAX_MONEY_INTEGER_DIGITS, MONEY_SCALE } from "@waitron/shared";
import { readCountryWork, WORKFORCE_SETTINGS } from "./pay-periods.js";
import { employments } from "./schema/employments.js";
import { employmentTerms as terms } from "./schema/work-rules.js";
import type { ContractPay } from "./contract-draft.js";
import type { PayTerms } from "./work-cost.js";

export type { ContractPay } from "./contract-draft.js";

export async function readSocialSecurity(tx: Database | Transaction) {
  const { doc } = await readSettings(tx, WORKFORCE_SETTINGS);
  return doc.socialSecurityBasisPoints ?? (await readCountryWork(tx)).socialSecurityBasisPoints;
}

export const payFields = {
  unit: terms.payUnit,
  amountCents: terms.payAmount,
  paymentsPerYear: terms.paymentsPerYear,
  extraHourCents: terms.extraHourPay,
  socialSecurityBasisPoints: terms.socialSecurityRate,
};

export async function readContractPay(
  tx: Database | Transaction,
  input?: { personIds?: readonly string[] },
): Promise<ReadonlyMap<string, ContractPay>> {
  const rows = await tx
    .select({
      id: terms.id,
      ...payFields,
      toCheck: terms.payToCheck,
    })
    .from(terms)
    .innerJoin(employments, eq(terms.employmentId, employments.id))
    .where(
      and(
        isNotNull(terms.payUnit),
        input?.personIds && inArray(employments.personId, [...input.personIds]),
      ),
    );
  return new Map(
    rows.map(({ id, unit, amountCents, ...rest }) => [
      id,
      { unit: unit!, amountCents: amountCents!, ...rest },
    ]),
  );
}

export function payColumns(pay: ContractPay | null) {
  return {
    payUnit: pay?.unit ?? null,
    payAmount: pay?.amountCents ?? null,
    paymentsPerYear: pay?.paymentsPerYear ?? null,
    extraHourPay: pay?.extraHourCents ?? null,
    socialSecurityRate: pay?.socialSecurityBasisPoints ?? null,
    payToCheck: pay?.toCheck ?? false,
  };
}

function invalid(): never {
  throw new AppError("contract.invalid", { field: "pay" });
}

const maxCents = 10 ** (MAX_MONEY_INTEGER_DIGITS + MONEY_SCALE) - 1;
const whole = (value: unknown, min: number, max = maxCents): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;

export function parsePay(value: unknown): PayTerms | null {
  if (value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) invalid();
  const {
    unit,
    amountCents,
    paymentsPerYear = null,
    extraHourCents = null,
    socialSecurityBasisPoints = null,
  } = value as Record<string, unknown>;
  if (unit !== "hour" && unit !== "month" && unit !== "year") invalid();
  if (!whole(amountCents, 1)) invalid();
  if (unit === "month") {
    if (!whole(paymentsPerYear, 12, 16)) invalid();
  } else if (paymentsPerYear !== null) invalid();
  if (extraHourCents !== null && !whole(extraHourCents, 0)) invalid();
  if (socialSecurityBasisPoints !== null && !whole(socialSecurityBasisPoints, 0, 10000)) invalid();
  return { unit, amountCents, paymentsPerYear, extraHourCents, socialSecurityBasisPoints };
}

export function savedPay(
  input: Record<string, unknown>,
  allowed: boolean,
  previous: ContractPay | null,
  hoursChanged: boolean,
): ContractPay | null {
  if (!allowed && ("pay" in input || "keepPay" in input))
    throw new AppError("authorization.not_permitted", { permission: "staff_pay.manage" });
  if ("keepPay" in input && input.keepPay !== true)
    throw new AppError("contract.invalid", { field: "keepPay" });
  if ("pay" in input) {
    const pay = parsePay(input.pay);
    if (!pay) return null;
    const updated = { ...pay, toCheck: false };
    if (previous?.toCheck && isDeepStrictEqual(updated, { ...previous, toCheck: false }))
      return { ...previous };
    return updated;
  }
  if (!previous) return null;
  if (!allowed && hoursChanged && previous.unit !== "hour") return { ...previous, toCheck: true };
  return { ...previous };
}
