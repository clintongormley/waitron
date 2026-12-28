import type {
  CutoverChange,
  Decimal,
  DeviceId,
  NodeId,
  OrderOrigin,
  TimingBand,
} from "@waitron/shared";
import type { LiquidationPeriod } from "./period.js";
import type { VatMovementKind } from "./vat-movements.js";

/** A tender method, mirroring `tenderMethod` in packages/db/src/schema/sales.ts. */
export type TenderMethod = "cash" | "card" | "voucher" | "deferred" | "other";

export interface DailyCloseInput {
  /** The boxes whose records count; omit → every box in the database (the whole venue). */
  nodeIds?: readonly NodeId[];
  /** A single box is `nodeIds: [id]`; a `nodeId` field does not compile. */
  nodeId?: never;
  /** Local calendar date of the business day, "YYYY-MM-DD". */
  businessDay: string;
  /** IANA timezone, e.g. "Europe/Madrid". Required; never defaulted to UTC. */
  timeZone: string;
  /** "HH:MM" time-of-day in `timeZone` at which the business day starts, e.g. "05:00". */
  dayCutover: string;
  cutoverChanges: readonly CutoverChange[];
}

export interface PeriodVatInput {
  /** The boxes whose records count; omit → every box in the database. */
  nodeIds?: readonly NodeId[];
  /** A single box is `nodeIds: [id]`; a `nodeId` field does not compile. */
  nodeId?: never;
  /** Inclusive lower bound, local calendar date of the business day, "YYYY-MM-DD". */
  fromBusinessDay: string;
  /** Inclusive upper bound, local calendar date of the business day, "YYYY-MM-DD". */
  toBusinessDay: string;
  /** IANA timezone, e.g. "Europe/Madrid". Required; never defaulted to UTC. */
  timeZone: string;
  /** "HH:MM" time-of-day in `timeZone` at which the business day starts, e.g. "05:00". */
  dayCutover: string;
  cutoverChanges: readonly CutoverChange[];
}

/** The top-sellers query: the same (optional node, business-day range, clock) scope as a
 * period VAT roll-up, plus how many rows to return. */
export interface TopSellersInput extends PeriodVatInput {
  /** How many top products to return. Must be a positive integer. */
  limit: number;
}

/** One product in the top-sellers list: every line frozen under this STAFF `name` (a sales report
 * shows the staff name, never the customer-facing text — `docs/developers/products.md`), including
 * lines sold as the product itself, with its variants nested underneath. */
export interface TopSeller {
  /** The frozen `sale_lines.name` — the parent's staff name on a variant line. */
  name: string;
  /** Dishes sold less dishes returned over the range, as `computeTopSellers` counts them, at three
   * decimal places; it can fall below zero. */
  quantity: Decimal;
  /** Σ line_total over the range, as an amount; the net that goes with each dish row's part of a
   * divided set menu's price counts under that set menu, shared by price when its sale has
   * several. Every correction except a replacement, and the reversed lines of a sale whose void
   * falls in the range, net in. */
  total: Decimal;
  /** One row per variant sold under this name, by quantity then name; `[]` when none was. */
  variants: TopSellerVariant[];
}

/** One variant nested under a {@link TopSeller}: the lines of that parent frozen with this
 * `sale_lines.variant_name`. */
export interface TopSellerVariant {
  /** The frozen `sale_lines.variant_name` — the variant's own staff name, alone. */
  name: string;
  /** Dishes sold less dishes returned, as {@link TopSeller.quantity}. */
  quantity: Decimal;
  /** Σ line_total, as {@link TopSeller.total}. */
  total: Decimal;
}

/** The obligado is the database's one taxpayer, so a modelo 303 aggregates ALL nodes of the legal
 * entity with no node predicate — this takes only the period to report on. */
export interface VatReturnInput {
  /** Civil calendar year of the liquidation period, e.g. 2026 (must be an integer). */
  year: number;
  /** The liquidation period (month/quarter/year). */
  period: LiquidationPeriod;
}

/** What an input-VAT line was spent on (mirrors `purchaseVatKind`): `ordinary` =
 * operaciones corrientes (casilla 28/29); `capital` = bienes de inversión (casilla 30/31). */
export type PurchaseVatKind = "ordinary" | "capital";

/** One deducible line, grouped by (rate, kind). `tax` is the deductible cuota: each filed invoice
 * line's cuota × its invoice's deductible proportion, rounded per line and then summed, never
 * re-rounded on the period's base. */
export interface InputVatRateLine {
  rate: Decimal;
  base: Decimal;
  tax: Decimal;
  kind: PurchaseVatKind;
}

/** The régimen-general IVA deducible aggregate (recargo de equivalencia excluded), per (rate, kind). */
export interface InputVatSummary {
  byRate: InputVatRateLine[];
  /** Σ base imponible deducible. */
  baseTotal: Decimal;
  /** Σ cuota deducible (the input-VAT total to deduct). */
  taxTotal: Decimal;
}

export interface InputVatReturn extends InputVatSummary {
  year: number;
  /** The liquidation period (month/quarter/year). */
  period: LiquidationPeriod;
}

export interface VatReturn {
  year: number;
  /** The liquidation period (month/quarter/year). */
  period: LiquidationPeriod;
  /** Régimen-general IVA devengado per rate {rate, base, tax} (the output side). */
  byRate: VatRateLine[];
  /** Σ base imponible devengada. */
  baseTotal: Decimal;
  /** Σ cuota devengada (the output-VAT total — casilla 27 side). */
  taxTotal: Decimal;
  /** IVA deducible (input side), régimen general only, bucketed by received_on (casilla 45 side). */
  deductible: InputVatSummary;
  /** Resultado régimen general = taxTotal (devengado) − deductible.taxTotal (casilla 46 = 27 − 45). */
  result: Decimal;
}

/** Whether a correction's rate line takes VAT off its period or adds to it. */
export type VatCorrectionDirection = "reduction" | "addition";

/** An invoice as the corrections list names it; the caller formats the number. */
export interface VatCorrectionInvoice {
  seriesCode: string;
  number: number;
  /** The filed issue date in the invoice's own offset, `"YYYY-MM-DD"`. */
  issueDate: string;
}

/** One rate line of one movement made in the period for an earlier one. */
export interface VatCorrectionRow {
  madeDay: string;
  /** An invoice made in the period for an earlier one is `"issued_late"`. */
  kind: Exclude<VatMovementKind, "invoice">;
  invoice: VatCorrectionInvoice;
  /** The invoice `invoice` corrects; `null` when it corrects none. */
  corrects: VatCorrectionInvoice | null;
  /** The period the VAT belongs to, of the asked period's kind: `"2026-1T"`, `"2026-03"`, `"2026"`. */
  belongsTo: string;
  rate: Decimal;
  base: Decimal;
  tax: Decimal;
  direction: VatCorrectionDirection;
}

export interface VatCorrectionSummaryLine {
  belongsTo: string;
  rate: Decimal;
  direction: VatCorrectionDirection;
  base: Decimal;
  tax: Decimal;
}

/** The movements made in a period that belong before it: row by row, and summed. */
export interface VatCorrections {
  /** The asked period, named as `belongsTo` names a row's: `"2026-3T"`, `"2026-08"`. */
  madeIn: string;
  /** By belongs-to, then rate, reductions before additions. */
  summary: VatCorrectionSummaryLine[];
  rows: VatCorrectionRow[];
}

export interface VatRateLine {
  /** Percentage literal as stored, e.g. "21.00". */
  rate: Decimal;
  /** Net taxable base at this rate. */
  base: Decimal;
  /** Net tax at this rate (the fiscal cuota). */
  tax: Decimal;
}
export interface VatSummary {
  byRate: VatRateLine[];
  baseTotal: Decimal;
  /** Σ tax across rates (the fiscal cuota total). */
  taxTotal: Decimal;
  grossTotal: Decimal;
}

export interface TenderMethodLine {
  method: TenderMethod | "outside_waitron";
  /** Net money through this method: what was taken, tips included, less what was given back. */
  amount: Decimal;
  /** The tip portion of {@link TenderMethodLine.amount}, net of tips given back. */
  tip: Decimal;
}
export interface OriginCashUp {
  source: OrderOrigin["source"];
  deviceId: DeviceId | null;
  byMethod: TenderMethodLine[];
  /** The cash line's amount (net cash, tips included, possibly negative); 0.00 with no cash line. */
  cashTakings: Decimal;
}
export interface CashUp {
  /** One row per device and one per source with no device. */
  byOrigin: OriginCashUp[];
  tenderTotal: Decimal;
  tipTotal: Decimal;
  cashGivenBackForCardPayments?: Decimal;
}

export interface CloseCounts {
  /** Ordinary altas counted in the business day (corrects_sale_id NULL), excl. a receipt's credit
   * (`credits_sale_id` set), the new full invoice a `sale_reissues` row names, and sales voided in
   * the same business day. */
  sales: number;
  /** Rectificativas counted in the business day (corrects_sale_id set), excl. replacements, a
   * refused correction issued again (`repeats_sale_id` set), the credit
   * a `sale_reissues` row names and those voided in the same business day. */
  corrections: number;
  /** Void events (`sale_voids`) that count in the business day. */
  voids: number;
}

/** Bills whose order was settled in the business day, one reopened since included, or handed
 * back closed by an old box that day; `total` sums their invoices as issued. */
export interface ClosedBills {
  count: number;
  total: Decimal;
}

export interface DepartmentTakings {
  departmentId: string | null;
  departmentName: string | null;
  active: boolean | null;
  byMethod: TenderMethodLine[];
  billsClosed: ClosedBills;
}

/** What an old box handing its records back that day added: it is in the day's totals already. */
export interface OldBoxFigures {
  gross: Decimal;
  received: Decimal;
}

export interface DailyClose {
  /** The first box in `DailyCloseInput.nodeIds`, or omitted for a venue-wide close. */
  nodeId?: NodeId;
  businessDay: string;
  timeZone: string;
  vat: VatSummary;
  cash: CashUp;
  counts: CloseCounts;
  departmentTakings: DepartmentTakings[];
  fromOldBox?: OldBoxFigures;
}

/** One currently-open order whose worst UNSERVED line has crossed into `overdue` or `forgotten` —
 * the manager overview's "orders taking too long" list, worst-first. `stationName`
 * and `ageMinutes` describe that WORST line (an order can span several stations; this is the one
 * driving the escalation), not necessarily the order's oldest or first-fired line. */
export interface OverdueOrder {
  orderId: string;
  orderNumber: number;
  tableLabel: string | null;
  counter?: true;
  stationName: string;
  ageMinutes: number;
  /** Only ever `"overdue"` or `"forgotten"` — a `"fresh"`/`"warm"` order never reaches this list. */
  band: TimingBand;
}
