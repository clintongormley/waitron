import { shareByMenuPrice, type StoredCustomer } from "@waitron/core";
import type { InvoiceCorrectionAllocation, Transaction } from "@waitron/db";
import type { FiscalBackend, TrustedReading } from "@waitron/fiscal";
import { holds, type PersonAuthority } from "@waitron/identity";
import {
  AppError,
  centsToDecimal,
  decimal,
  decimalToCents,
  compareDecimal,
  divideDecimal,
  isUuid,
  multiplyDecimal,
  thousandthsToDecimal,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import { refusePlainRefundOfAdvance } from "./advance-taken-off.js";
import { invalid } from "./bill-allocation.js";
import {
  checkGiveBackCustomer,
  customerFixOffer,
  plannedCorrectionChange,
  type GiveBackCustomer,
} from "./give-back-customer.js";
import { correctionSelection } from "./invoice-correction-legs.js";
import {
  checkedInvoiceRecipient,
  storedInvoiceRecipient,
  type InvoiceRecipient,
} from "./invoice-selection.js";
import {
  checkCorrectiveDelivery,
  parseCorrectiveDelivery,
  readCorrectiveChoice,
  type CorrectiveChoice,
  type CorrectiveDelivery,
} from "./corrective-delivery.js";
import { assertTakesTender, type DeviceBinding } from "./device-session.js";
import {
  readFacts,
  tenderKind,
  waitsForEarlierPayments,
  type Availability,
  type GiveBackDeps,
  type GiveBackLine,
  type GiveBackPurpose,
  type GiveBackWay,
  type WaitReason,
} from "./give-back-read.js";
import {
  allocateToCancels,
  cancelsStillOwedBy,
  isPartPayment,
  moneyCents,
} from "./tender-refund-reservation.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import "./errors.js";

export interface GiveBackRequest {
  purpose: GiveBackPurpose;
  /** The ticked lines, for `dishes`. */
  lineIds?: string[];
  portionCounts?: Record<string, number>;
  /** A correction left unstarted by an earlier press keeps its approved row amounts. */
  allocation?: InvoiceCorrectionAllocation;
  /** The money to give back; for `extra`, the extra itself. */
  amount: string;
  /** The extra given back beside dishes or goodwill; "0.00" for `extra`. */
  extra: string;
  /** `"cash"` or a card's tender id, as the read's `ways` name them. */
  way: string;
  cashInstead?: true;
  /** The cancels the window filled in after Cancel and refund or Finish table was opened with. */
  fromCancel?: string[];
  /** Where the corrective full invoice goes, as staff chose it or, `byDefault`, kept the form's;
   * only for a give-back that files one. */
  correctiveDelivery?: CorrectiveDelivery;
  /** The customer as corrected, for a give-back that restates a full invoice; sent with
   * `customerShown`. */
  customer?: InvoiceRecipient;
  /** The customer the preview showed (`GiveBackPlan.customerFix`), which `customer` corrects. */
  customerShown?: InvoiceRecipient;
}

export type GiveBackPart =
  | { kind: "refund"; amount: string; way: string; cancellationIds?: string[] }
  | { kind: "extra"; amount: string; way: string }
  | {
      kind: "correction";
      amount: string;
      way: string;
      lineIds: string[];
      allocation?: InvoiceCorrectionAllocation;
    };

export type GiveBackRight = "sale.refund" | "sale.rectify";

export interface GiveBackPlan {
  parts: GiveBackPart[];
  /** What the chosen way cannot hold of the correction, left on it for the other payments. */
  leftUnderWay: string;
  /** Missing rights, plus Refund payments for a cash payout against a card. */
  needs: GiveBackRight[];
  manual: boolean;
  /** Present only when the give-back files a corrective full invoice: where it would go. */
  corrective?: CorrectiveChoice;
  /** The customer the invoice's latest version names, present only when this give-back may carry
   * a correction of their details. */
  customerFix?: InvoiceRecipient;
}

const PURPOSES: readonly string[] = ["dishes", "goodwill", "extra"] satisfies GiveBackPurpose[];

function idsOf(value: unknown, field: string): string[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    value.length > 100 ||
    value.some((id) => typeof id !== "string" || !isUuid(id))
  )
    throw invalid(field);
  const ids = value.map((id: string) => id.toLowerCase());
  if (new Set(ids).size !== ids.length) throw invalid(field);
  return ids;
}

function countsOf(value: unknown, ids: readonly string[]): Record<string, number> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw invalid("portionCounts");
  const counts = new Map<string, number>();
  for (const [key, count] of Object.entries(value)) {
    const id = key.toLowerCase();
    if (!ids.includes(id) || counts.has(id) || !Number.isSafeInteger(count) || count <= 0)
      throw invalid("portionCounts");
    counts.set(id, count);
  }
  if (counts.size === 0) throw invalid("portionCounts");
  return orderedEntries(Object.fromEntries(counts));
}

export function orderedEntries<T>(record: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
}

export function parseDishAllocation(value: unknown, field: string): InvoiceCorrectionAllocation {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw invalid(field);
  const rows = new Map<string, { count: number; cents: number }>();
  for (const [key, row] of Object.entries(value)) {
    const id = key.toLowerCase();
    if (!isUuid(key) || rows.has(id) || row === null || typeof row !== "object")
      throw invalid(field);
    const { count, cents } = row;
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(cents) || cents <= 0)
      throw invalid(field);
    rows.set(id, { count, cents });
  }
  if (rows.size === 0) throw invalid(field);
  return orderedEntries(Object.fromEntries(rows));
}

/** `body` as a {@link GiveBackRequest}, refusing the first field that is not one. */
export function parseGiveBackRequest(
  body: Record<string, unknown>,
  backend: Pick<FiscalBackend, "recipientNameMaxLength">,
): GiveBackRequest {
  if (typeof body.purpose !== "string" || !PURPOSES.includes(body.purpose))
    throw invalid("purpose");
  const purpose = body.purpose as GiveBackPurpose;
  if (moneyCents(body.amount, "amount") === 0) throw invalid("amount");
  const extra = moneyCents(body.extra, "extra");
  if (purpose === "extra" && extra !== 0) throw invalid("extra");
  if (typeof body.way !== "string" || body.way === "") throw invalid("way");
  if (body.cashInstead !== undefined && typeof body.cashInstead !== "boolean")
    throw invalid("cashInstead");
  if (body.cashInstead === true && body.way.toLowerCase() === "cash") throw invalid("cashInstead");
  if (purpose === "dishes" ? body.lineIds === undefined : body.lineIds !== undefined)
    throw invalid("lineIds");
  const lineIds = body.lineIds === undefined ? undefined : idsOf(body.lineIds, "lineIds");
  const allocation =
    body.allocation === undefined ? undefined : parseDishAllocation(body.allocation, "allocation");
  if (
    allocation !== undefined &&
    body.portionCounts === undefined &&
    Object.values(allocation).some(({ count }) => count > 0)
  )
    throw invalid("allocation");
  if ((body.customer === undefined) !== (body.customerShown === undefined))
    throw invalid("customerShown");
  return {
    purpose,
    amount: body.amount as string,
    extra: body.extra as string,
    way: body.way.toLowerCase(),
    ...(body.cashInstead === true ? { cashInstead: true } : {}),
    ...(lineIds === undefined ? {} : { lineIds }),
    ...(body.portionCounts === undefined
      ? {}
      : { portionCounts: countsOf(body.portionCounts, lineIds ?? []) }),
    ...(allocation === undefined ? {} : { allocation }),
    ...(body.fromCancel === undefined ? {} : { fromCancel: idsOf(body.fromCancel, "fromCancel") }),
    ...(body.correctiveDelivery === undefined
      ? {}
      : { correctiveDelivery: parseCorrectiveDelivery(body.correctiveDelivery) }),
    ...(body.customer === undefined
      ? {}
      : { customer: checkedInvoiceRecipient(backend, body.customer) }),
    ...(body.customerShown === undefined
      ? {}
      : { customerShown: shownCustomer(body.customerShown) }),
  };
}

const STRING_FIELDS = ["taxId", "legalName", "countryCode", "address"] as const;
const IDENTIFIER_FIELDS = ["identifierType", "identifierCountryCode"] as const;

/** `value` as the customer a preview showed, refused unless it has their shape; compared as sent. */
function shownCustomer(value: unknown): InvoiceRecipient {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw invalid("customerShown");
  const fields = value as Record<string, unknown>;
  if (
    STRING_FIELDS.some((key) => typeof fields[key] !== "string") ||
    IDENTIFIER_FIELDS.some((key) => fields[key] !== undefined && typeof fields[key] !== "string")
  )
    throw invalid("customerShown");
  return value as InvoiceRecipient;
}

/** The corrected customer `request` carries with the customer its preview showed, if any. */
export function customerAsked(request: GiveBackRequest): GiveBackCustomer | undefined {
  return request.customer === undefined || request.customerShown === undefined
    ? undefined
    : { customer: request.customer, shown: request.customerShown };
}

function refusal(reason: WaitReason): AppError {
  return new AppError(reason.code, (reason.params ?? {}) as never);
}

function refuseUnless(availability: Availability, field: string): void {
  if (availability.available) return;
  throw availability.reason === null ? invalid(field) : refusal(availability.reason);
}

export const cents = (value: string) => decimalToCents(decimal(value));
const sumCents = (values: readonly string[]) =>
  values.reduce((total, value) => total + cents(value), 0);
const owedOf = (line: Pick<GiveBackLine, "cancelled">) => cents(line.cancelled?.owed ?? "0.00");
export const sameIds = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** Whether the cancels' approval covers a refund of `refund` cents naming `cancellationIds`, as
 * the refund write decides it (D9): only from the window filled in after the cancel, with no extra,
 * never on a hand-keyed card. */
async function coveredByCancel(
  tx: Transaction,
  saleId: SaleId,
  request: GiveBackRequest,
  cancellationIds: readonly string[] | undefined,
  refund: number,
  way: GiveBackWay,
): Promise<boolean> {
  if (
    request.fromCancel === undefined ||
    cancellationIds === undefined ||
    !sameIds(request.fromCancel, cancellationIds) ||
    cents(request.extra) > 0 ||
    way.manual
  )
    return false;
  const allocation = await allocateToCancels(tx, saleId, cancellationIds, refund);
  return allocation.cancelledBy !== undefined && refund <= allocation.canStillTake;
}

/**
 * What giving back `request` on the receipt `saleId` would do (5.2), writing nothing: the plain
 * refunds of what cancels still owe, the extra, then one correction of the rest,
 * each from the chosen way; a refusal the write would answer is thrown. Every choice the read shows
 * unavailable answers the read's reason.
 */
export async function planGiveBack(
  tx: Transaction,
  deps: GiveBackDeps,
  cfg: DeviceRequestConfig,
  reading: TrustedReading,
  saleId: SaleId,
  who: { device: DeviceBinding | null; authority: PersonAuthority },
  body: object,
): Promise<GiveBackPlan> {
  const request = parseGiveBackRequest(body as Record<string, unknown>, deps.backend);
  const { plan, rights, fullCorrection, latestCustomer } = await planWithRights(
    tx,
    deps,
    cfg,
    reading,
    saleId,
    who.device,
    request,
  );
  const fix =
    fullCorrection === undefined
      ? null
      : latestCustomer !== undefined
        ? storedInvoiceRecipient(latestCustomer)
        : await customerFixOffer(tx, saleId, () =>
            plannedCorrectionChange(
              tx,
              deps.backend,
              cfg.nodeId,
              saleId,
              correctionPartSelection(fullCorrection).selection,
            ),
          );
  return {
    ...plan,
    needs: rights.filter(
      (right) => (right === "sale.refund" && request.cashInstead) || !holds(who.authority, right),
    ),
    ...(fullCorrection !== undefined && who.device !== null
      ? { corrective: await readCorrectiveChoice(tx, deps, cfg, who.device, saleId) }
      : {}),
    ...(fix === null ? {} : { customerFix: fix }),
  };
}

/** The rights a give-back's parts need, whoever holds them (5.4, D9): `sale.refund` for a plain
 * refund the cancel's approval does not cover, for an extra and for a correction's leg on this way;
 * `sale.rectify` for a correction. */
export function rightsFor(parts: {
  refund: boolean;
  refundCovered: boolean;
  extra: boolean;
  correction: boolean;
  leg: boolean;
}): GiveBackRight[] {
  const refund = (parts.refund && !parts.refundCovered) || parts.extra || parts.leg;
  return [
    ...(refund ? ["sale.refund" as const] : []),
    ...(parts.correction ? ["sale.rectify" as const] : []),
  ];
}

export function pickedValue(line: GiveBackLine, count: number): number | undefined {
  if (line.cancelled !== null || line.givenFree || !line.available) return undefined;
  const portions = line.portionAmounts ?? (line.quantity === "1.000" ? [line.gross] : []);
  if (count > portions.length) return undefined;
  return Math.min(cents(line.left), sumCents(portions.slice(0, count)));
}

export async function planWithRights(
  tx: Transaction,
  deps: GiveBackDeps,
  cfg: DeviceRequestConfig,
  reading: TrustedReading,
  saleId: SaleId,
  device: DeviceBinding | null,
  request: GiveBackRequest,
): Promise<{
  plan: Omit<GiveBackPlan, "needs" | "corrective">;
  rights: GiveBackRight[];
  /** The correction part, when it files a corrective full invoice. */
  fullCorrection: GiveBackPart | undefined;
  /** The customer the invoice's latest version names, when `request` carried a corrected one
   * that passed its checks. */
  latestCustomer: StoredCustomer | undefined;
  /** The sale of the way's first payment: for a card, the sale its refund is recorded on. */
  paidOn: string;
}> {
  const facts = await readFacts(tx, deps, cfg, reading, saleId, device, {
    includeDishDetails: request.portionCounts !== undefined,
    ...(request.cashInstead ? { cashInstead: true } : {}),
  });
  const { view, waits } = facts;
  refuseUnless(view.choices[request.purpose], "amount");
  const ticked = (request.lineIds ?? []).map((id) => {
    const line = view.lines.find((row) => row.id === id);
    if (line === undefined || line.partOf !== null) throw invalid("lineIds");
    if (line.reason !== null) throw refusal(line.reason);
    return line;
  });
  const way = view.ways.find((row) => row.way === request.way);
  if (way === undefined) throw invalid("way");
  if (way.reason !== null) throw refusal(way.reason);
  const tenders = facts.tenders.filter((row) =>
    way.way === "cash" ? row.method === "cash" : row.tenderId === way.way,
  );
  assertTakesTender(device, request.cashInstead ? "cash" : tenderKind(tenders[0]!));
  const amount = cents(request.amount);
  const extra = request.purpose === "extra" ? amount : cents(request.extra);
  const wayMoney = cents(way.moneyLeft);
  // On a full invoice a cancel's money goes with the rest: on the corrective when there is one, else
  // back plainly.
  const owedHere = (line: GiveBackLine) => (facts.fullInvoice ? 0 : owedOf(line));

  const owing = ticked.filter((line) => owedOf(line) > 0);
  const cancellationOnly = owing.some(
    (line) =>
      line.cancelled !== null &&
      compareDecimal(decimal(line.cancelled.quantity), decimal(line.quantity)) < 0 &&
      owedOf(line) < cents(line.left),
  );
  if (cancellationOnly) {
    if (request.portionCounts !== undefined) throw invalid("portionCounts");
    if (amount > owing.reduce((total, line) => total + owedOf(line), 0)) throw invalid("amount");
  }

  let owed = 0;
  let cancellationIds: string[] | undefined;
  if (request.purpose === "dishes") {
    owed = ticked.reduce((total, line) => total + owedHere(line), 0);
    const ids = new Set(owing.flatMap((line) => facts.cancelIds.get(line.id) ?? []));
    if (ids.size > 0) cancellationIds = [...ids];
  } else if (request.purpose === "goodwill" && !facts.fullInvoice) {
    const owedIds = await cancelsStillOwedBy(tx, saleId);
    owed =
      owedIds.length === 0 ? 0 : (await allocateToCancels(tx, saleId, owedIds, 0)).canStillTake;
  }
  const picked =
    request.portionCounts === undefined
      ? undefined
      : view.lines
          .filter((line) => ticked.includes(line))
          .map((line) => {
            const count = request.portionCounts![line.id] ?? 0;
            const value = count === 0 ? cents(line.left) : pickedValue(line, count);
            if (value === undefined) throw invalid("portionCounts");
            const { menu, quantity } = facts.lineValues.get(line.id)!;
            const weight =
              count === 0
                ? menu
                : divideDecimal(
                    multiplyDecimal(menu, decimal(String(count))),
                    thousandthsToDecimal(quantity),
                    6,
                  );
            return {
              line,
              count,
              value,
              menu: compareDecimal(weight, decimal("0")) === 0 ? centsToDecimal(value) : weight,
            };
          });
  if (picked !== undefined && amount > picked.reduce((sum, line) => sum + line.value, 0))
    throw invalid("amount");
  let refund = request.purpose === "extra" ? 0 : Math.min(amount, owed);
  let rest = request.purpose === "extra" ? 0 : amount - refund;
  if (picked !== undefined && rest === 0) throw invalid("amount");
  if (extra > cents(way.extraLeft))
    throw new AppError("tender.refund_exceeds_payment", {
      tenderId: tenders[0]!.tenderId,
      applied: way.moneyLeft,
      tip: way.extraLeft,
    });

  let correction: GiveBackPart | undefined;
  let leftUnderWay = 0;
  if (rest > 0) {
    if (waits.correction !== null) throw refusal(waits.correction);
    const unchecked = facts.correctable > 0 && (await facts.recordsUnchecked());
    const correctable = unchecked ? 0 : facts.correctable;
    if (correctable === 0) {
      refund += rest;
      rest = 0;
    } else {
      const usable = view.ways.filter(
        (row) => row.reason === null || waitsForEarlierPayments(row.reason),
      );
      if (rest > sumCents(usable.map((row) => row.moneyLeft)) - refund) throw invalid("amount");
      const named = cancellationOnly
        ? owing
        : ticked.filter((line) => cents(line.left) - owedHere(line) > 0);
      const linesHold =
        named.reduce((total, line) => total + cents(line.left) - owedHere(line), 0) >= rest;
      const allocation =
        cancellationOnly && facts.fullInvoice && owing.length > 1
          ? allocatePicked(
              owing.map((line) => ({
                line,
                count: 0,
                gross: centsToDecimal(owedOf(line)),
                menu: facts.lineValues.get(line.id)!.menu,
              })),
              rest,
              facts,
            )
          : picked === undefined
            ? undefined
            : allocatePicked(
                picked.map((row) => ({
                  ...row,
                  gross: centsToDecimal(Math.max(0, row.value - owedHere(row.line))),
                })),
                rest,
                facts,
              );
      correction = {
        kind: "correction",
        amount: centsToDecimal(rest),
        way: way.way,
        lineIds:
          allocation === undefined
            ? linesHold
              ? named.flatMap((line) => facts.namedFor(line.id))
              : []
            : ticked
                .flatMap((line) => facts.namedFor(line.id))
                .filter((id) => allocation[id] !== undefined),
        ...(allocation === undefined ? {} : { allocation }),
      };
      const wayNow = way.way === "cash" ? facts.cashNow : wayMoney;
      leftUnderWay = Math.max(0, rest - (wayNow - refund));
    }
  }
  if (
    request.allocation !== undefined &&
    (correction?.kind !== "correction" ||
      correction.allocation === undefined ||
      JSON.stringify(orderedEntries(correction.allocation)) !== JSON.stringify(request.allocation))
  )
    throw new AppError("give_back.changed", { saleId });
  if (refund > wayMoney || (request.cashInstead && refund + extra + rest === leftUnderWay))
    throw invalid("amount");
  if (refund > 0 && (await isPartPayment(tx, saleId)))
    await refusePlainRefundOfAdvance(tx, saleId, { tenderId: tenders[0]!.tenderId });

  const parts: GiveBackPart[] = [];
  if (refund > 0)
    parts.push({
      kind: "refund",
      amount: centsToDecimal(refund),
      way: way.way,
      ...(cancellationIds === undefined ? {} : { cancellationIds }),
    });
  if (extra > 0) parts.push({ kind: "extra", amount: centsToDecimal(extra), way: way.way });
  if (correction !== undefined) parts.push(correction);

  const fullCorrection = facts.fullInvoice ? correction : undefined;
  // Checked before anything is written.
  if (request.correctiveDelivery !== undefined) {
    if (fullCorrection === undefined || device === null) throw invalid("correctiveDelivery");
    await checkCorrectiveDelivery(tx, deps, cfg, device, saleId, request.correctiveDelivery);
  }
  const asked = customerAsked(request);
  let latestCustomer: StoredCustomer | undefined;
  if (asked !== undefined) {
    if (fullCorrection === undefined) throw invalid("customer");
    latestCustomer = await checkGiveBackCustomer(
      tx,
      saleId,
      await plannedCorrectionChange(
        tx,
        deps.backend,
        cfg.nodeId,
        saleId,
        correctionPartSelection(fullCorrection).selection,
      ),
      asked,
    );
  }
  const rights = rightsFor({
    refund: refund > 0,
    refundCovered:
      refund > 0 &&
      !request.cashInstead &&
      (await coveredByCancel(tx, saleId, request, cancellationIds, refund, way)),
    extra: extra > 0,
    correction: correction !== undefined,
    leg: correction !== undefined && rest - leftUnderWay > 0,
  });
  return {
    plan: { parts, leftUnderWay: centsToDecimal(leftUnderWay), manual: way.manual },
    rights,
    fullCorrection,
    latestCustomer,
    paidOn: tenders[0]!.saleId,
  };
}

/** The lines, allocation and selection a correction opened for the give-back's `part` takes. */
export function correctionPartSelection(part: GiveBackPart) {
  const lineIds = part.kind === "correction" && part.lineIds.length > 0 ? part.lineIds : null;
  const allocation = part.kind === "correction" ? part.allocation : undefined;
  return {
    lineIds,
    allocation,
    selection: correctionSelection(
      { lineIds, allocation: allocation ?? null },
      decimalToCents(decimal(part.amount)),
    ),
  };
}

function allocatePicked(
  picked: readonly { line: GiveBackLine; count: number; gross: Decimal; menu: Decimal }[],
  total: number,
  { lineValues, namedFor }: Pick<Awaited<ReturnType<typeof readFacts>>, "lineValues" | "namedFor">,
): InvoiceCorrectionAllocation {
  if (total > sumCents(picked.map((row) => row.gross))) throw invalid("amount");
  const shares = shareByMenuPrice(centsToDecimal(total), picked);
  const allocation: InvoiceCorrectionAllocation = {};
  for (const [index, { line, count }] of picked.entries()) {
    const share = shares[index]!;
    if (cents(share) === 0) {
      if (count > 0) throw invalid("amount");
      continue;
    }
    const members = namedFor(line.id);
    const byMember = shareByMenuPrice(
      share,
      members.map((id) => lineValues.get(id)!),
    );
    for (const [index, id] of members.entries()) {
      const amount = cents(byMember[index]!);
      if (amount > 0) allocation[id] = { count: id === line.id ? count : 0, cents: amount };
    }
  }
  return allocation;
}
