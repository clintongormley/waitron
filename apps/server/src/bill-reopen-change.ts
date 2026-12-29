import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  correctionTargetFor,
  earlierCorrectionsOf,
  receiptGrosses,
  restate,
  rowsAddedBy,
  storedFigures,
  storedLineFacts,
  type RecordSaleLine,
} from "@waitron/core";
import {
  billReopenings,
  cameBackSql,
  correctivesOf,
  saleLines,
  sales,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend, TrustedClock, VatBreakdownLine } from "@waitron/fiscal";
import { baseFromGross } from "@waitron/menu";
import {
  basisPointsToDecimal,
  centsToDecimal,
  decimal,
  decimalToBasisPoints,
  decimalToCents,
  decimalToThousandths,
  negateDecimal,
  saleId as brandSaleId,
  shareByWeight,
  AppError,
  isAppError,
  thousandthsToDecimal,
  type Decimal,
  type SaleId,
} from "@waitron/shared";
import type { TradingContext } from "./trading-context.js";
import { advancesAtClose, noAdvances } from "./advances-within.js";
import { changedDeductions, figuresOf } from "./bill-reopen-change-deductions.js";
import { givenBackSql } from "./closed-bill-money.js";
import { lowerAdded, productKey, unusable } from "./added-rows.js";
import type { BillDiscounts } from "./bill-discounts-read.js";
import { shareOfPortion, type BillFiling } from "./cancellation-refund-value.js";
import { billFingerprints } from "./copied-bill-fingerprint.js";
import { copiedRowSources, dishLinesOfRows } from "./copied-row-dishes.js";
import { withReceiptListPrices } from "./receipt-lines.js";
import { systemClock } from "./till-backend.js";
import { withWriteUndone } from "./undone-write.js";
import { priceForIssuance, type PricedInvoice } from "./working-order-invoice.js";
import "./errors.js";
import { groupBy } from "./group-by.js";

type StoredLine = typeof saleLines.$inferSelect;

/** What a reopened bill's closing correction files, signed as filed. */
export interface ReopenedBillChange {
  /** The invoice the correction is filed against. */
  correctsSaleId: SaleId;
  total: Decimal;
  lines: RecordSaleLine[];
  /** The bill priced now less the bill as last closed, rate by rate: `partialVatBreakdown`. */
  split: VatBreakdownLine[];
  /** By line, the dish lines `linkSaleDishes` links it to; none for a line naming a row. */
  identities: { dishLineIds: string[] }[];
  /** Whether closing files a correction: a split that differs at some rate, or lines at a rate
   * that come to nothing there. */
  changed: boolean;
  /** Whether every line takes from a row whose dish lines are all on bills other than this one
   * now; a dish cancelled but kept on the bill counts as on it. */
  onlyMovedOff: boolean;
  /** The bill priced now. */
  invoice: PricedInvoice;
}

/** Money in cents of one row, as charged: its gross, its base and the divided set menu's part its
 * gross holds. */
interface Charge {
  gross: number;
  base: number;
  part: number;
}

/** A row of the receipt, or one a correction added, with what corrections since left of it. */
export interface ChargedRow extends Charge {
  row: StoredLine;
  dishLineIds: string[];
  /** In cents, what give-backs took off the row ({@link readClosed}); no change line may take it. */
  goodwill: number;
  /** On a row the bill's sale charged 0.00, in thousandths, how much of it no 0.00 line has named
   * yet; null on any other row. */
  zeroLeft: number | null;
  /** What the row was first charged. */
  face: Charge;
  /** What corrections another box handed back took off the row, or charged; {@link NOTHING} itself
   * when none did. */
  theirs: Charge;
  /** The row's copy on the document corrections are filed against now, or itself, with what is left
   * of it there; null when that document does not hold it. */
  onInvoice: { row: StoredLine; gross: number } | null;
}

/** One priced row's share that falls to one {@link Slot}. */
interface PricedShare extends Charge {
  line: RecordSaleLine;
  /** In thousandths. */
  quantity: number;
  listGross: number | null;
  dishLineIds: string[];
}

/** The rows charging one product of one group of dish lines at one rate. */
interface Slot {
  rate: number;
  receipt: ChargedRow[];
  added: ChargedRow[];
  priced: PricedShare[];
}

/** A change line before it is numbered, its money in cents and signed as filed. */
export interface Draft {
  rate: number;
  gross: number;
  base: number;
  /** The row this takes from, or the priced row it was made from, for an extra to name its dish's
   * line. */
  source: string;
  parent: string | null;
  dishLineIds: string[];
  line: Omit<RecordSaleLine, "lineNo" | "parentLineNo" | "lineGross" | "lineTotal" | "vatRate">;
}

/**
 * The change between the reopened bill `billId` priced now, as `priceForIssuance` prices an unpaid
 * bill for issuing, and the bill as last closed: its own sale with every correction of it but its
 * give-backs, which stay given, filed against the document that sale stands as now. Closing files
 * exactly this, and "nothing changed" is `changed` false.
 *
 * What another box filed and handed back stands. This files what changed on the bill here since it
 * was last closed, less what the other box's corrections already took off or charged for the same
 * rows ({@link countOnce}); a bill it closed that nobody changed here files nothing
 * ({@link closedThereUntouched}).
 *
 * It writes what `priceForIssuance` writes: the discounts the bill holds, into its lines.
 *
 * Rows are matched by the dish lines they are linked to; a set menu's own row, which is linked to
 * none, by name. A row charged less, the invoice's or one an earlier reopening added, is named by a
 * line taking the difference; anything charged more or for the first time is added by a line naming
 * none. Where a rate's split moved though no row is charged differently, or by more than those lines
 * can hold, the rows whose base moved are taken off and charged again as priced.
 *
 * Throws a plain `Error` for a bill not reopened. Refuses `sale.correction_history_unusable` when
 * a correction filed here took money off naming no row, named a row that is none of the bill's, or
 * took off an added row what `lowerAdded` refuses, or when the document corrections are filed
 * against holds less of a row than the change takes, and `bill.dish_holds_goodwill` when a row
 * would be charged less than give-backs took off it.
 *
 * `dishesOnly` is for a caller that only compares dishes and undoes what this writes. It leaves the
 * bill's advances out of both sides, and refuses nothing for one waiting to be corrected or worth
 * more than the bill, for a discount that no longer holds or for an unsent dish off sale.
 */
export async function changeSinceLastClose(
  tx: Transaction,
  deps: { clock: TrustedClock; backend: Pick<FiscalBackend, "assertRecordableAt"> },
  cfg: TradingContext,
  billId: string,
  options: { dishesOnly?: true; asked?: boolean; pay?: AtPay } = {},
): Promise<ReopenedBillChange> {
  const { invoiceId: correctsSaleId, ownId } = await invoiceReopened(tx, billId);
  // Before pricing writes the bill's discounts, which it reads.
  const stands = await closedThereUntouched(tx, billId, ownId);
  const advances = options.dishesOnly ? noAdvances() : await advancesAtClose(tx, cfg, billId);
  const invoice = await priceForIssuance(tx, deps.clock, deps.backend, cfg, billId, {
    asked: options.asked ?? !options.dishesOnly,
    offSaleToo: options.dishesOnly,
    advances,
    discounts: options.pay?.discounts,
  }).catch((error: unknown) => {
    if (isAppError(error) && error.code === "advance.exceeds_bill")
      throw new AppError("bill.overpaid", { workingOrderId: billId });
    throw error;
  });
  const closed = await readClosed(tx, correctsSaleId, ownId);
  let figures = options.dishesOnly
    ? closed.deductions.reduce(
        (left, { row, gross, base }) =>
          restate(left, figuresOf({ row, gross: -gross, base: -base })),
        closed.figures,
      )
    : closed.figures;
  const all = slotsOf(closed, invoice);
  const slots = stands ? [] : all;
  const onBill = new Map(
    (
      await tx
        .select({ id: workingOrderLines.id, quantity: workingOrderLines.quantity })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId))
    ).map(({ id, quantity }) => [id, quantity]),
  );
  const before = decimalToCents(figures.total);
  for (const slot of all) figures = restate(figures, countOnce(slot, onBill, stands));
  options.pay?.count(decimalToCents(figures.total) - before, decimalToCents(invoice.priced.total));

  const { priced, deductions } = changedDeductions(
    closed.deductions,
    invoice,
    advances.credits.get(billId) ?? [],
  );
  const { total, vatBreakdown } = restate(priced, {
    total: negateDecimal(figures.total),
    vatBreakdown: figures.vatBreakdown.map(({ rate, base, tax }) => ({
      rate,
      base: negateDecimal(base),
      tax: negateDecimal(tax),
    })),
  });
  const rates = new Set(vatBreakdown.map((group) => decimalToBasisPoints(group.rate)));
  let drafts = draftsOf(slots, new Set(), billId, onBill);
  // Core refuses a split that moves at a rate holding no line (`checkPartialCorrectionBreakdown`).
  const represented = new Set([...drafts, ...deductions].map((draft) => draft.rate));
  const bare = new Set([...rates].filter((rate) => !represented.has(rate)));
  if (bare.size > 0) drafts = draftsOf(slots, bare, billId, onBill);
  drafts.push(...deductions);
  const split = [
    ...vatBreakdown,
    // Core wants a group at every rate a line holds, though its lines there come to nothing.
    ...[...new Set(drafts.map((draft) => draft.rate))]
      .filter((rate) => !rates.has(rate))
      .map((rate) => ({ rate: basisPointsToDecimal(rate), base: ZERO, tax: ZERO })),
  ];
  // A cent for each dish row and payment on account, as closed and as priced now.
  const most =
    slots.reduce((n, s) => n + s.receipt.length + s.added.length + s.priced.length, 0) +
    2 * Math.max(closed.deductions.length, invoice.deductionLines.length);
  let settled = settleBases(drafts, split, most);
  if (settled.tight.length > 0) {
    drafts = draftsOf(slots, new Set([...bare, ...settled.tight]), billId, onBill);
    drafts.push(...deductions);
    settled = settleBases(drafts, split, most);
  }
  const lineNoOf = new Map(drafts.map((draft, index) => [draft.source, index + 1]));
  const lines = drafts.map((draft, index) => ({
    ...draft.line,
    lineNo: index + 1,
    parentLineNo: draft.parent === null ? null : (lineNoOf.get(draft.parent) ?? null),
    vatRate: basisPointsToDecimal(draft.rate),
    lineTotal: centsToDecimal(draft.base),
    lineGross: centsToDecimal(draft.gross),
  }));
  return {
    invoice,
    correctsSaleId,
    total,
    lines,
    split: settled.split,
    identities: drafts.map(({ dishLineIds }) => ({ dishLineIds })),
    changed: settled.split.length > 0,
    onlyMovedOff: onlyMovedOff(
      lines.map((line) => line.correctsLineId ?? null),
      closed.dishLines,
      onBill,
    ),
  };
}

/** Whether the box taken over last closed the reopened bill `billId` after the last copy, and nobody
 * has changed it here since: what that box filed then stands whole. */
export async function closedThereUntouched(tx: Transaction, billId: string, ownId: SaleId) {
  const held = tx.get<{ copied: string | null }>(sql`select o.copied_fingerprint as copied
    from handover_activations a join sales c on c.node_id = a.source_node_id
    join working_orders o on o.id = ${billId}
    where a.rowid = (select max(rowid) from handover_activations)
      and ${correctivesOf(sql`c`, sql`${ownId}`)} and c.vat_breakdown <> '[]' and ${cameBackSql(sql`c`)}
      and not exists (select 1 from sales h where h.node_id = a.destination_node_id
        and ${correctivesOf(sql`h`, sql`${ownId}`)} and h.vat_breakdown <> '[]')`);
  return !!held?.copied && held.copied === (await billFingerprints(tx, [billId])).get(billId);
}

type AtPay = { count: (counted: number, meal: number) => void; discounts?: BillDiscounts };

/** In cents, what the reopened bill's close leaves of `otherBox`, the other box's corrections: no more
 * than the dishes unless it files nothing. Held discounts count only where it can write. */
export async function otherBoxLeft(tx: Transaction, billId: string, otherBox: number) {
  let [left, atMost] = [0, 0];
  const cfg = tx.get<TradingContext>(sql`select node_id as nodeId, locale,
    null as simplifiedInvoiceLimit from sales where working_order_id = ${billId}`)!;
  const deps = { clock: systemClock(), backend: { assertRecordableAt: () => {} } };
  const pay: AtPay = { count: (by, meal) => void ([left, atMost] = [otherBox - by, -meal]) };
  const read = () => changeSinceLastClose(tx, deps, cfg, billId, { dishesOnly: true, pay });
  const readOnly = tx.get(sql`select 1 from pragma_query_only where query_only`) !== undefined;
  if (readOnly) pay.discounts = { bill: undefined, worked: { discounts: [], takes: 0 } };
  const { changed } = await (readOnly ? read() : withWriteUndone(tx, read)).catch((e: unknown) => {
    if (!isAppError(e)) throw e;
    return { changed: true };
  });
  return changed ? Math.max(left, atMost) : left;
}

function onlyMovedOff(
  named: readonly (string | null)[],
  dishLinesOf: ReadonlyMap<string, string[]>,
  onBill: ReadonlyMap<string, number>,
): boolean {
  if (named.length === 0 || named.includes(null)) return false;
  return named.every((row) => {
    const dishes = dishLinesOf.get(row!) ?? [];
    return dishes.length > 0 && dishes.every((dish) => !onBill.has(dish));
  });
}

const ZERO = centsToDecimal(0);

/** A reopened bill as last closed, read as {@link changeSinceLastClose} reads it. */
export type LastClosed = { billId: string; closed: Awaited<ReturnType<typeof readClosed>> };

/**
 * The reopened bill `billId` as last closed. Throws as {@link changeSinceLastClose} does for a bill
 * whose invoice it cannot read.
 */
export async function readLastClosed(tx: Transaction, billId: string): Promise<LastClosed> {
  const { invoiceId, ownId } = await invoiceReopened(tx, billId);
  return { billId, closed: await readClosed(tx, invoiceId, ownId) };
}

/**
 * The dish lines the reopened bill charges as last closed: those of a row still charged above
 * 0.00, or of a receipt row charged 0.00 that 0.00 lines have not named whole.
 */
export function dishLinesStillCharged({ closed }: LastClosed): Set<string> {
  return new Set(
    [
      ...closed.receipt.filter(({ gross, zeroLeft }) => gross === 0 && (zeroLeft ?? 0) > 0),
      ...[...closed.receipt, ...closed.added].filter(({ gross }) => gross > 0),
    ].flatMap(({ dishLineIds }) => dishLineIds),
  );
}

/**
 * The products (`productKey`) that rows of the reopened bill as last closed linking no dish line
 * still charge more of than the bill holds in lines no such row links: by quantity, a priced row in
 * proportion to the money left of it, a row charged 0.00 by what no 0.00 line has named.
 */
export async function productsChargedBeyondHeld(
  tx: Transaction,
  { billId, closed }: LastClosed,
): Promise<Set<string>> {
  const charged = new Map<string, number>();
  for (const { row, gross, dishLineIds, zeroLeft } of [...closed.receipt, ...closed.added]) {
    if (dishLineIds.length > 0) continue;
    const quantity =
      row.lineGross === 0
        ? (zeroLeft ?? 0)
        : gross <= 0
          ? 0
          : row.lineGross === null
            ? row.quantity
            : Math.round((row.quantity * gross) / row.lineGross);
    const key = productKey(row);
    charged.set(key, (charged.get(key) ?? 0) + quantity);
  }
  const linked = new Set([...closed.dishLines.values()].flat());
  const held = new Map<string, number>();
  for (const line of await tx
    .select({
      id: workingOrderLines.id,
      productId: workingOrderLines.productId,
      name: workingOrderLines.name,
      variantName: workingOrderLines.variantName,
      quantity: workingOrderLines.quantity,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId)))
    if (!linked.has(line.id))
      held.set(productKey(line), (held.get(productKey(line)) ?? 0) + line.quantity);
  return new Set(
    [...charged].filter(([key, quantity]) => quantity > (held.get(key) ?? 0)).map(([key]) => key),
  );
}

export async function alreadyRefundedOnDish(
  tx: Transaction,
  saleId: string,
  lineId: string,
  filing: BillFiling,
) {
  const ownId = brandSaleId(saleId);
  const closed = await readClosed(tx, await correctionTargetFor(tx, ownId), ownId);
  const refunded = [...closed.receipt, ...closed.added].filter(
    (entry) => entry.goodwill > 0 && entry.dishLineIds.includes(lineId),
  );
  if (refunded.length === 0) return undefined;
  // The reopening guard covers the whole row even when a portion's share rounds to zero.
  const back = refunded.reduce((sum, entry) => {
    const portions = filing.stored.filter(({ id }) => entry.dishLineIds.includes(id));
    return (
      sum +
      shareOfPortion(
        entry.goodwill,
        portions.length,
        portions.findIndex(({ id }) => id === lineId),
      )
    );
  }, 0);
  return centsToDecimal(back);
}

/** The reopened bill's own sale, and the invoice its corrections are filed against now: the sale
 * itself, its replacement, or the full invoice it was made into, whichever box issued it. */
async function invoiceReopened(
  tx: Transaction,
  billId: string,
): Promise<{ invoiceId: SaleId; ownId: SaleId }> {
  const [own] = await tx
    .select({ id: sales.id })
    .from(sales)
    .innerJoin(billReopenings, eq(billReopenings.workingOrderId, sales.workingOrderId))
    .where(and(eq(sales.workingOrderId, billId), isNull(billReopenings.closedAt)));
  if (own === undefined) throw new Error(`changeSinceLastClose: bill ${billId} is not reopened`);
  const ownId = brandSaleId(own.id);
  return { ownId, invoiceId: await correctionTargetFor(tx, ownId) };
}

/** Counts into the slot's rows what another box's corrections took off them or charged, but only as
 * far as the bill here moved the same way since the rows were first charged, and answers what it
 * counted. A dish now on another bill is left out: its money moved with it. Where all of theirs
 * `stands`, answers what leaves nothing to file. */
function countOnce(slot: Slot, onBill: ReadonlyMap<string, number>, stands: boolean) {
  const rows = [...slot.receipt, ...slot.added];
  const row = { vatRate: slot.rate };
  if (stands) {
    const [now, was] = [sumOf(slot.priced), sumOf(rows)];
    return figuresOf({ row, gross: now.gross - was.gross, base: now.base - was.base });
  }
  const [face, priced] = [sumOf(rows.map((row) => row.face)), sumOf(slot.priced)];
  const ids = rows.flatMap((row) => row.dishLineIds);
  const kept = ids.length === 0 ? 1 : ids.filter((id) => onBill.has(id)).length / ids.length;
  const moved = (of: "gross" | "base") => priced[of] - Math.round(face[of] * kept);
  let counted = NOTHING;
  for (const entry of rows) {
    const { theirs } = entry;
    const left = moved("gross") - counted.gross;
    if (theirs.gross * left <= 0) continue;
    const rest = { gross: left, base: moved("base") - counted.base, part: 0 };
    const by = Math.abs(theirs.gross) <= Math.abs(left) ? theirs : rest;
    Object.assign(entry, sumOf([entry, by]));
    counted = sumOf([counted, by]);
  }
  return figuresOf({ row, ...counted });
}

/** The bill as last closed, over its own sale and every correction of it on any of its documents:
 * its figures, and its rows with what corrections took off each and added. What another box's
 * corrections did is in neither, but noted on each row for {@link countOnce}, except what they took
 * off for an advance. A give-back is left out of both, but for an advance deduction it reversed, and
 * each row says what give-backs took off it: the guest keeps that money and the bill still charges
 * the dish. */
async function readClosed(tx: Transaction, invoiceId: SaleId, ownId: SaleId) {
  const [bill] = await tx
    .select({ total: sales.total, vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.id, ownId));
  const corrections = await tx
    .select({
      id: sales.id,
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      givenBack: givenBackSql(sql`${sales}`),
      cameBack: cameBackSql(sql`${sales}`),
    })
    .from(sales)
    .where(correctivesOf(sql`${sales}`, sql`${ownId}`));
  const givenBack = new Set(corrections.filter((row) => row.givenBack).map(({ id }) => id));
  const cameBack = new Set(corrections.filter((row) => row.cameBack).map(({ id }) => id));
  let figures = corrections
    .filter(({ id }) => !givenBack.has(id) && !cameBack.has(id))
    .reduce((sum, correction) => restate(sum, storedFigures(correction)), storedFigures(bill!));
  const rows = await tx
    .select({ line: saleLines, split: sales.vatBreakdown })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .where(inArray(sales.id, [ownId, ...corrections.map(({ id }) => id)]))
    // The sale's own rows, then as this box wrote them: a line taking an added dish off follows the
    // one that added it.
    .orderBy(sql`${sales.id} <> ${ownId}`, sql`${sales}.rowid`, asc(saleLines.lineNo));
  const invoiceRows = await rowsOnInvoice(tx, invoiceId);
  // A line names the row of the document that stood when it was filed, which can be a copy.
  const sourceOf = await copiedRowSources(tx, ownId, [
    ...rows.flatMap(({ line }) => line.correctsLineId ?? []),
    ...invoiceRows.map(({ row }) => row.id),
  ]);
  const onInvoice = new Map(invoiceRows.map((entry) => [sourceOf.get(entry.row.id)!, entry]));
  const dishLines = await dishLinesOfRows(tx, ownId, [
    ...rows.map(({ line }) => line.id),
    ...invoiceRows.map(({ row }) => row.id),
  ]);

  // Sent dishes both boxes held at the switch that nothing filed before it charges.
  type Dish = Pick<StoredLine, "id" | "productId" | "name" | "variantName" | "quantity">;
  const atCopy = tx.all<Dish>(
    sql`select l.id, l.product_id as productId, l.name, l.variant_name as variantName, l.quantity
      from working_order_lines l join sales s on s.working_order_id = l.working_order_id
      join handover_activations a on a.rowid = (select max(rowid) from handover_activations)
      where s.id = ${ownId} and l.sent_at < a.activated_at and not exists (select 1
        from sale_line_dishes d join sale_lines c on c.id = d.sale_line_id
        join sales f on f.id = c.sale_id and f.node_id <> a.destination_node_id
        where d.dish_line_id = l.id)`,
  );
  // The other box charged a dish: one the bill here held at the copy is that same dish.
  const twinsOf = (line: StoredLine) => {
    let left = line.quantity;
    const same = (dish: Dish) => productKey(dish) === productKey(line) && dish.quantity <= left;
    const twins = atCopy.filter((dish) => same(dish) && (left -= dish.quantity) >= 0);
    for (const dish of twins) atCopy.splice(atCopy.indexOf(dish), 1);
    return twins.map(({ id }) => id);
  };
  const bySale = groupBy(rows, ({ line }) => line.saleId);
  const receipt = new Map<string, ChargedRow>();
  const added = new Map<string, ChargedRow>();
  for (const own of bySale.values()) {
    const grosses = receiptGrosses(
      own.map(({ line }) => line),
      own[0]!.split,
    );
    for (const { line } of own) {
      const part = line.setMenuPart ?? 0;
      const charged = {
        row: line,
        gross: decimalToCents(grosses.get(line.id)!),
        base: line.lineTotal,
        part: line.correctsLineId === null ? Math.max(part, 0) : part,
      };
      const deduction = line.advanceRole === "deduction";
      const theirs = cameBack.has(line.saleId) && !deduction;
      if (deduction && cameBack.has(line.saleId)) figures = restate(figures, figuresOf(charged));
      if (theirs && line.correctsLineId !== null) {
        const source = sourceOf.get(line.correctsLineId) ?? "";
        const row = added.get(source) ?? receipt.get(source);
        if (row !== undefined) row.theirs = sumOf([row.theirs, charged]);
        continue;
      }
      if (line.correctsLineId === null) {
        const dishLineIds = theirs ? twinsOf(line) : (dishLines.get(line.id) ?? []);
        if (theirs && dishLineIds.length === 0) continue;
        // Charged on both boxes since the copy, it was first charged on neither.
        for (const row of theirs ? added.values() : [])
          if (row.dishLineIds.some((id) => dishLineIds.includes(id))) row.face = NOTHING;
        if (line.saleId !== ownId && !deduction && (line.quantity <= 0 || charged.gross < 0))
          unusable();
        (line.saleId === ownId || deduction ? receipt : added).set(line.id, {
          ...(theirs ? NOTHING : charged),
          row: line,
          dishLineIds,
          goodwill: 0,
          zeroLeft: line.saleId === ownId && charged.gross === 0 ? line.quantity : null,
          face: theirs ? NOTHING : charged,
          theirs: theirs ? charged : NOTHING,
          onInvoice: theirs ? null : (onInvoice.get(line.id) ?? null),
        });
        continue;
      }
      const source = sourceOf.get(line.correctsLineId)!;
      const addition = added.get(source);
      const named = addition ?? receipt.get(source);
      // Money given back here on a dish only the other box charged: the bill here never held it.
      if (named === undefined && givenBack.has(line.saleId)) continue;
      if (named === undefined) unusable();
      named.zeroLeft =
        named.zeroLeft === null || charged.gross !== 0 ? null : named.zeroLeft + line.quantity;
      if (givenBack.has(line.saleId)) {
        named.goodwill -= charged.gross;
        // An advance it put back on the bill is not money given away: the bill no longer deducts it.
        if (line.deductsSaleId !== null) figures = restate(figures, figuresOf(charged));
        continue;
      }
      if (addition !== undefined) lowerAdded(addition, charged);
      else {
        named.gross += charged.gross;
        named.base += charged.base;
      }
      named.part += line.setMenuPart ?? 0;
    }
  }
  return {
    figures,
    deductions: [...receipt.values()]
      .filter(
        ({ row, gross, goodwill }) =>
          row.advanceRole === "deduction" && gross !== 0 && goodwill === 0,
      )
      .map((entry) => ({ ...entry, row: (entry.onInvoice ?? unusable()).row })),
    receipt: [...receipt.values()].filter(({ row }) => row.advanceRole === null),
    added: [...added.values()],
    dishLines,
  };
}

/** The rows of the invoice corrections are filed against, and those corrections of it added, each
 * with the gross left of it there. */
async function rowsOnInvoice(tx: Transaction, invoiceId: SaleId) {
  const earlier = await earlierCorrectionsOf(tx, invoiceId);
  const own = await tx
    .select()
    .from(saleLines)
    .where(eq(saleLines.saleId, invoiceId))
    .orderBy(asc(saleLines.lineNo));
  const [split] = await tx
    .select({ vatBreakdown: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.id, invoiceId));
  const grosses = receiptGrosses(own, split!.vatBreakdown);
  return [...own, ...(await rowsAddedBy(tx, earlier))].map((row) => ({
    row,
    gross: earlier.lines
      .filter(({ correctsLineId }) => correctsLineId === row.id)
      .reduce(
        (left, { lineGross }) => left + (lineGross ?? 0),
        row.lineGross ?? decimalToCents(grosses.get(row.id)!),
      ),
  }));
}

/** The closed bill's rows and the priced ones, in the slots they share: dish lines charged on one
 * row make one group, as do those a priced row holds that nothing charged yet. */
function slotsOf(
  closed: { receipt: ChargedRow[]; added: ChargedRow[] },
  invoice: PricedInvoice,
): Slot[] {
  const groupOf = new Map<string, string>();
  const join = (ids: readonly string[]) => {
    const known = ids.find((id) => groupOf.has(id));
    for (const id of ids) groupOf.set(id, known === undefined ? ids[0]! : groupOf.get(known)!);
  };
  for (const { dishLineIds } of [...closed.receipt, ...closed.added]) join(dishLineIds);
  const priced = withReceiptListPrices(invoice.priced.lines, invoice.identities);
  const dishesOf = invoice.identities.map((identity) => identity.dishLineIds ?? []);
  for (const ids of dishesOf) join(ids.filter((id) => !groupOf.has(id)));

  const slots = new Map<string, Slot>();
  const slotAt = (group: string, product: string, rate: number): Slot => {
    const key = JSON.stringify([group, product, rate]);
    const slot = slots.get(key) ?? { rate, receipt: [], added: [], priced: [] };
    slots.set(key, slot);
    return slot;
  };
  const groupOfRow = (ids: readonly string[]) => (ids.length === 0 ? "" : groupOf.get(ids[0]!)!);
  for (const of of ["receipt", "added"] as const)
    for (const entry of closed[of])
      slotAt(groupOfRow(entry.dishLineIds), productKey(entry.row), entry.row.vatRate)[of].push(
        entry,
      );
  priced.forEach((line, index) => {
    const rate = decimalToBasisPoints(decimal(line.vatRate));
    for (const share of sharesOf(line, dishesOf[index]!, groupOf))
      slotAt(groupOfRow(share.dishLineIds), productKey(line), rate).priced.push(share);
  });
  return [...slots.values()];
}

/** A priced row split between the groups its dish lines fall in, evenly by dish. */
function sharesOf(
  line: RecordSaleLine,
  dishLineIds: readonly string[],
  groupOf: ReadonlyMap<string, string>,
): PricedShare[] {
  const groups =
    dishLineIds.length === 0 ? [[]] : [...groupBy(dishLineIds, (id) => groupOf.get(id)!).values()];
  const weights = groups.map((ids) => decimal(String(Math.max(ids.length, 1))));
  const shared = (amount: string | null | undefined) =>
    shareByWeight(decimal(amount ?? "0.00"), weights).map(decimalToCents);
  const gross = shared(line.lineGross);
  const base = shared(line.lineTotal);
  const listGross = shared(line.listGross);
  // A divided set menu's own row holds minus its price, which no row's gross holds.
  const part = shared((line.setMenuPart ?? "0.00").startsWith("-") ? null : line.setMenuPart);
  const quantity = decimalToThousandths(decimal(line.quantity));
  return groups.map((ids, index) => ({
    line,
    dishLineIds: ids,
    gross: gross[index]!,
    base: base[index]!,
    part: part[index]!,
    listGross: line.listGross == null ? null : listGross[index]!,
    quantity: (quantity * Math.max(ids.length, 1)) / Math.max(dishLineIds.length, 1),
  }));
}

/** The change lines of `slots`: the receipt's rows charged less in their order, then added rows
 * charged less, then what is charged more or for the first time in the bill's order. A slot at one
 * of `regroup`'s rates whose rows' base differs is taken off and charged again, all but what
 * give-backs took off it. A receipt row charged 0.00 whose dish lines the bill (`onBill`, their
 * quantities by id) holds fewer of than 0.00 lines have left of it is named by a 0.00 line for the
 * difference. Refuses `bill.dish_holds_goodwill` when a row would give up what give-backs took off
 * it. */
function draftsOf(
  slots: readonly Slot[],
  regroup: ReadonlySet<number>,
  billId: string,
  onBill: ReadonlyMap<string, number>,
): Draft[] {
  const named: { lineNo: number; draft: Draft }[] = [];
  const lowered: Draft[] = [];
  const raised: { lineNo: number; draft: Draft }[] = [];
  for (const slot of slots) {
    for (const entry of slot.receipt) {
      const draft = leftAtZero(slot, entry, onBill);
      if (draft !== null) named.push({ lineNo: entry.row.lineNo, draft });
    }
    const now = sumOf(slot.priced);
    const charged = [...slot.receipt, ...slot.added];
    const was = sumOf(charged);
    // Two boxes that took one dish off can leave a row below nothing.
    if (was.gross < 0 && charged.every(({ theirs }) => theirs === NOTHING)) unusable();
    const given = sumOf(charged.map(givenBackOf));
    const regrouped =
      regroup.has(slot.rate) &&
      now.base !== was.base &&
      Math.min(now.gross, was.gross) > given.gross;
    const kept = regrouped ? given : now;
    const from = regrouped ? given : was;
    if (now.gross > was.gross || regrouped) {
      const raises =
        was.gross === 0 || (regrouped && given.gross === 0)
          ? slot.priced.filter(({ gross }) => gross > 0).map((share) => addedDraft(slot, share))
          : [raiseDraft(slot, now.gross - from.gross, now.base - from.base)];
      const lineNo = slot.priced[0]?.line.lineNo ?? charged[0]!.row.lineNo;
      for (const draft of raises) raised.push({ lineNo, draft });
      if (!regrouped) continue;
    }
    let gross = was.gross - kept.gross;
    let base = was.base - kept.base;
    const lower = (entry: ChargedRow): Draft[] => {
      const back = regrouped ? givenBackOf(entry) : NOTHING;
      const off = Math.max(0, Math.min(entry.gross - back.gross, gross));
      const baseOff = regrouped || off === entry.gross ? entry.base - back.base : base;
      if (off > 0 && off > entry.gross - entry.goodwill)
        throw new AppError("bill.dish_holds_goodwill", { workingOrderId: billId });
      gross -= off;
      base -= baseOff;
      if (off === 0) return [];
      const { row } =
        entry.onInvoice !== null && entry.onInvoice.gross >= off ? entry.onInvoice : unusable();
      return [
        {
          rate: slot.rate,
          gross: -off,
          base: -clamp(baseOff, off),
          source: entry.row.id,
          parent: entry.row.parentLineId,
          dishLineIds: [],
          line: {
            ...storedLineFacts(row),
            // The row's own, as every correction of an amount shows it, never the dishes returned.
            quantity: thousandthsToDecimal(-row.quantity),
            correctsLineId: row.id,
            setMenuPart: partOff(entry, off, kept.part),
          },
        },
      ];
    };
    lowered.push(...slot.added.flatMap(lower));
    for (const entry of slot.receipt)
      for (const draft of lower(entry)) named.push({ lineNo: entry.row.lineNo, draft });
  }
  const inOrder = (drafts: { lineNo: number; draft: Draft }[]) =>
    drafts.sort((a, b) => a.lineNo - b.lineNo).map(({ draft }) => draft);
  return [...inOrder(named), ...lowered, ...inOrder(raised)];
}

const NOTHING: Charge = { gross: 0, base: 0, part: 0 };

/** What give-backs took off `entry`, with that share of its base. */
function givenBackOf({ gross, base, goodwill }: ChargedRow): Charge {
  return goodwill === 0
    ? NOTHING
    : { gross: goodwill, base: Math.round((base * goodwill) / gross), part: 0 };
}

/** The 0.00 line naming `entry` when it was charged 0.00 and the bill holds less of its dish lines
 * than 0.00 lines have left of it, for the difference; else null. */
function leftAtZero(
  slot: Slot,
  entry: ChargedRow,
  onBill: ReadonlyMap<string, number>,
): Draft | null {
  const held = entry.dishLineIds.reduce((sum, id) => sum + (onBill.get(id) ?? 0), 0);
  const gone = (entry.zeroLeft ?? 0) - held;
  if (entry.gross !== 0 || entry.dishLineIds.length === 0 || gone <= 0) return null;
  return {
    rate: slot.rate,
    gross: 0,
    base: 0,
    source: entry.row.id,
    parent: entry.row.parentLineId,
    dishLineIds: [],
    line: {
      ...storedLineFacts(entry.row),
      quantity: thousandthsToDecimal(-gone),
      correctsLineId: (entry.onInvoice ?? unusable()).row.id,
      setMenuPart: null,
    },
  };
}

/** How much of `off`, taken from `entry`, comes off the divided set menu's part it holds, when the
 * dish now holds `partNow`: what its part fell by, and what its own price cannot give. */
function partOff(entry: ChargedRow, off: number, partNow: number): Decimal | null {
  const fell = Math.min(Math.max(entry.part - partNow, 0), off);
  const part = Math.max(fell, off - (entry.gross - entry.part));
  return part === 0 ? null : centsToDecimal(-part);
}

/** Where a line made from the priced row `line` sits, and the facts of that row it keeps. */
function fromPriced(slot: Slot, line: RecordSaleLine) {
  const { lineNo, parentLineNo, lineGross, lineTotal, vatRate, setMenuPart, ...facts } = line;
  void [lineGross, lineTotal, vatRate, setMenuPart];
  return {
    rate: slot.rate,
    source: `priced:${lineNo}`,
    parent: parentLineNo == null ? null : `priced:${parentLineNo}`,
    facts,
  };
}

/** A dish charged for the first time, as the bill prices it. */
function addedDraft(slot: Slot, share: PricedShare): Draft {
  const { facts, ...at } = fromPriced(slot, share.line);
  const { gross, base, quantity, listGross, dishLineIds } = share;
  return {
    ...at,
    gross,
    base,
    dishLineIds,
    line: {
      ...facts,
      quantity: thousandthsToDecimal(quantity),
      // A free item holding a share of the bill is priced at nothing, and core refuses that here.
      unitPrice:
        decimalToCents(decimal(facts.unitPrice)) > 0 ? facts.unitPrice : centsToDecimal(base),
      listGross: listGross === null ? null : centsToDecimal(listGross),
    },
  };
}

/** A dish already charged, charged `gross` more: one line of the difference. */
function raiseDraft(slot: Slot, gross: number, base: number): Draft {
  const rows = [...slot.receipt, ...slot.added];
  const holding = slot.priced.length > 0 ? slot.priced : rows;
  const { facts, ...at } =
    slot.priced.length > 0
      ? fromPriced(slot, slot.priced[0]!.line)
      : {
          rate: slot.rate,
          source: `charged:${rows[0]!.row.id}`,
          parent: null,
          facts: storedLineFacts(rows[0]!.row),
        };
  return {
    ...at,
    gross,
    base: clamp(base, gross),
    dishLineIds: [...new Set(holding.flatMap((row) => row.dishLineIds))],
    line: {
      ...facts,
      quantity: "1",
      priceQuantity: "1",
      unitName: null,
      hardwareUnit: null,
      unitPrecision: null,
      unitPrice: baseFromGross(centsToDecimal(gross), basisPointsToDecimal(slot.rate)),
      listGross: null,
      listUnitPriceGross: null,
    },
  };
}

/** Makes each rate's lines come to its base in `split`, moving cents between a dish line's base and
 * its VAT: a row's base is rounded on the whole row, so the changes to rows need not come to it. An
 * advance's line never moves: core refuses it at any base but the advance's own. Answers the rates
 * whose dish lines cannot hold it, as a line's base stays between nothing and its gross, and the
 * split with those cents taken into it, without a rate that then has no line and nothing to file.
 * More than `most` cents at a rate is no rounding: left as it is, for core to refuse. */
function settleBases(drafts: readonly Draft[], split: readonly VatBreakdownLine[], most: number) {
  const tight: number[] = [];
  const settled = split.flatMap((group) => {
    const rate = decimalToBasisPoints(group.rate);
    const atRate = drafts.filter((draft) => draft.rate === rate);
    let over = atRate.reduce((total, draft) => total + draft.base, 0) - decimalToCents(group.base);
    if (Math.abs(over) > most) return [group];
    for (const draft of atRate) {
      if (draft.line.advanceRole === "deduction") continue;
      const [low, high] = [Math.min(draft.gross, 0), Math.max(draft.gross, 0)];
      const base = Math.min(Math.max(draft.base - over, low), high);
      over -= draft.base - base;
      draft.base = base;
    }
    if (over !== 0) tight.push(rate);
    const base = decimalToCents(group.base) + over;
    const tax = decimalToCents(group.tax) - over;
    if (atRate.length === 0 && base === 0 && tax === 0) return [];
    return [{ rate: group.rate, base: centsToDecimal(base), tax: centsToDecimal(tax) }];
  });
  return { split: settled, tight };
}

function sumOf(charges: readonly Charge[]): Charge {
  return charges.reduce(
    (total, { gross, base, part }) => ({
      gross: total.gross + gross,
      base: total.base + base,
      part: total.part + part,
    }),
    NOTHING,
  );
}

function clamp(cents: number, most: number): number {
  return Math.min(Math.max(cents, 0), most);
}
