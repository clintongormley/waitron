import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import {
  correctionTargetFor,
  receiptGrosses,
  restate,
  reversed,
  standingFigures,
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
import { shareOfPortion, type BillFiling } from "./cancellation-refund-value.js";
import { copiedRowSources, dishLinesOfRows } from "./copied-row-dishes.js";
import { withReceiptListPrices } from "./receipt-lines.js";
import { UNCHANGED, readReturnedCorrections } from "./returned-corrections.js";
import {
  correctedBeforeInvoiceCame,
  documentsBefore,
  ownCorrectivesOfAny,
} from "./sale-payments.js";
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
  /** On a row the invoice charged 0.00, in thousandths, how much of it no 0.00 line has named
   * yet; null on any other row, and on one copied from a row charged above 0.00. */
  zeroLeft: number | null;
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
 * bill for issuing, and the bill as last closed: the invoice its reopening started from with every
 * correction of it but its give-backs, which stay given. Closing files exactly this, unless another
 * box filed for the bill too (`changeToFile`), and "nothing changed" is `changed` false. It is also
 * nothing when another box's returned corrections stand
 * ({@link readReturnedCorrections}) and the bill holds no advance; when all that differs is a cent that
 * correcting an advance moved between base and VAT at a rate, which stays unfiled; and when nobody changed the bill here and the
 * difference is exactly what those corrections, and any the invoice leaves out, come to.
 *
 * It writes what `priceForIssuance` writes: the discounts the bill holds, into its lines.
 *
 * Rows are matched by the dish lines they are linked to; a set menu's own row, which is linked to
 * none, by name. A row charged less, the invoice's or one an earlier reopening added, is named by a
 * line taking the difference; anything charged more or for the first time is added by a line naming
 * none. Where a rate's split moved though no row is charged differently, or by more than those lines
 * can hold, the rows whose base moved are taken off and charged again as priced.
 *
 * Throws a plain `Error` for a bill not reopened. Refuses `sale.correction_unsupported` for one
 * whose invoice is not the one corrections of its own sale are filed against
 * (`correctionTargetFor`): an `AppError`, so a settle close it stops keeps the money just moved. Refuses `sale.correction_history_unusable` when
 * this box corrected the bill before another box's full invoice of it came
 * ({@link correctedBeforeInvoiceCame}), a correction took money off naming no row, named a row that is none of the bill's, or took off an
 * added row what `lowerAdded` refuses, and `bill.dish_holds_goodwill` when a row would be charged
 * less than give-backs took off it, unless the difference is exactly what came back, as above.
 *
 * `dishesOnly` is for a caller that only compares dishes and undoes what this writes. It leaves the
 * bill's advances out of both sides, and refuses nothing for one waiting to be corrected or worth
 * more than the bill, for a discount that no longer holds or for an unsent dish off sale.
 */
export async function changeSinceLastClose(
  tx: Transaction,
  deps: { clock: TrustedClock; backend: FiscalBackend },
  cfg: TradingContext,
  billId: string,
  options: {
    dishesOnly?: true;
    asked?: boolean;
    closing?: { reopenedAt: string };
    chosenCardAllowed?: true;
  } = {},
): Promise<ReopenedBillChange> {
  const { invoiceId: correctsSaleId, ownId } = await invoiceReopened(tx, billId);
  const returned = await readReturnedCorrections(tx, billId, correctsSaleId, ownId);
  const advances = options.dishesOnly
    ? noAdvances()
    : await advancesAtClose(tx, cfg, billId, returned.closedThere);
  const invoice = await priceForIssuance(tx, deps.clock, deps.backend, cfg, billId, {
    asked: options.asked ?? !options.dishesOnly,
    closing: options.closing,
    chosenCardAllowed: options.chosenCardAllowed,
    offSaleToo: options.dishesOnly,
    advances,
  }).catch((error: unknown) => {
    if (isAppError(error) && error.code === "advance.exceeds_bill")
      throw new AppError("bill.overpaid", { workingOrderId: billId });
    throw error;
  });
  const closed = await readClosed(tx, correctsSaleId, ownId);
  const figures = options.dishesOnly
    ? closed.deductions.reduce(
        (left, { row, gross, base }) =>
          restate(left, figuresOf({ row, gross: -gross, base: -base })),
        closed.figures,
      )
    : closed.figures;
  const slots = slotsOf(closed, invoice);
  const onBill = new Map(
    (
      await tx
        .select({ id: workingOrderLines.id, quantity: workingOrderLines.quantity })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId))
    ).map(({ id, quantity }) => [id, quantity]),
  );

  const { priced, deductions } = changedDeductions(
    closed.deductions,
    invoice,
    advances.credits.get(billId) ?? [],
  );
  const { total, vatBreakdown } = restate(priced, reversed(figures));
  const rates = new Set(vatBreakdown.map((group) => decimalToBasisPoints(group.rate)));
  const nothing = { invoice, correctsSaleId, total: ZERO, ...UNCHANGED, onlyMovedOff: false };
  // What was corrected on an earlier document and is missing from an invoice another box made.
  const leftOut = restate(
    await standingFigures(tx, ownId),
    reversed(await standingFigures(tx, correctsSaleId)),
  );
  if (
    returned.untouched &&
    (leftOut.vatBreakdown.length > 0 || returned.elsewhere) &&
    decimalToCents(total) - decimalToCents(leftOut.total) === -returned.deltaCents
  )
    return nothing;
  let drafts = draftsOf(slots, new Set(), billId, onBill);
  // VAT included: correcting an advance can move a cent between base and VAT at a rate, left unfiled.
  const onlyAdvances =
    returned.dishesClosedThere &&
    vatBreakdown.every(({ base, tax }) => {
      const cents = decimalToCents(base);
      return Math.abs(cents) <= 1 && cents + decimalToCents(tax) === 0;
    });
  const sameRows = drafts.length + deductions.length === 0;
  // Pay compares prices too on a bill holding an advance (`returnedDue`).
  const stands = returned.closedThere && !advances.credits.has(billId);
  if (stands || onlyAdvances || (returned.any && returned.untouched && sameRows)) return nothing;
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
  // `readClosed` would read what this box filed before that invoice came as already in it.
  const replacement = closed.replacedId ?? correctsSaleId;
  if (settled.split.length > 0 && correctedBeforeInvoiceCame(tx, brandSaleId(replacement)))
    unusable();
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
 * 0.00, or of a receipt row charged 0.00 that 0.00 lines have not named whole, unless it was copied
 * from a row charged above 0.00.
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

/** The invoice the bill's open reopening started from: the version it names, or the one that
 * version corrects. */
export async function invoiceReopenedFrom(tx: Transaction, billId: string): Promise<SaleId> {
  const [reopened] = await tx
    .select({
      versionId: sales.id,
      correctsSaleId: sales.correctsSaleId,
      restatesSaleId: sales.restatesSaleId,
    })
    .from(billReopenings)
    .innerJoin(sales, eq(sales.id, billReopenings.reopenedVersionId))
    .where(and(eq(billReopenings.workingOrderId, billId), isNull(billReopenings.closedAt)));
  if (reopened === undefined)
    throw new Error(`changeSinceLastClose: bill ${billId} is not reopened`);
  return brandSaleId(
    reopened.restatesSaleId === null ? reopened.versionId : reopened.correctsSaleId!,
  );
}

/** {@link invoiceReopenedFrom}, and the bill's own sale, whose corrections are filed against that
 * invoice: the sale itself, its replacement, or the full invoice the sale was reissued as
 * (`sale_reissues`). */
async function invoiceReopened(tx: Transaction, billId: string) {
  const invoiceId = await invoiceReopenedFrom(tx, billId);
  const [own] = await tx
    .select({ id: sales.id })
    .from(sales)
    .where(eq(sales.workingOrderId, billId));
  const ownId = brandSaleId(own!.id);
  if (
    (await correctionTargetFor(tx, ownId)) !== invoiceId ||
    (await correctionTargetFor(tx, invoiceId)) !== invoiceId
  )
    throw new AppError("sale.correction_unsupported", { saleId: invoiceId });
  return { invoiceId, ownId };
}

/** The bill as last closed: what stands of the invoice at each rate, and its rows, the advances
 * taken off left out, with what its corrections took off each and added. A give-back's correction
 * is left out of both, but for an advance deduction it reversed, and each row says what give-backs
 * took off it. A replacement is read with the corrections of the invoice it replaced, as core's
 * `earlierCorrectionsOf` counts them: it repeats that invoice whole. */
async function readClosed(tx: Transaction, invoiceId: SaleId, ownId: SaleId) {
  const [invoice] = await tx
    .select({
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      replacedId: sql<
        string | null
      >`case when ${sales.replacesOriginal} = 1 then ${sales.correctsSaleId} end`,
    })
    .from(sales)
    .where(eq(sales.id, invoiceId));
  const replacedId = invoice!.replacedId;
  // A give-back leaves the bill charging its dishes in full, whether or not it named them, so it is
  // not a change to charge back: the guest keeps it.
  const corrections = await tx
    .select({
      id: sales.id,
      total: sales.total,
      vatBreakdown: sales.vatBreakdown,
      givenBack: givenBackSql(sql`${sales}`),
      // Its lines are of dishes as another box held them, which this bill need not match.
      cameBack: cameBackSql(sql`${sales}`),
    })
    .from(sales)
    .where(correctivesOf(sql`${sales}`, sql`${replacedId ?? invoiceId}`));
  const givenBack = new Set(corrections.filter((row) => row.givenBack).map(({ id }) => id));
  let figures = corrections
    .filter(({ id }) => !givenBack.has(id))
    .reduce((sum, correction) => restate(sum, storedFigures(correction)), storedFigures(invoice!));
  const saleIds = [
    invoiceId,
    ...corrections.filter(({ cameBack }) => !cameBack).map(({ id }) => id),
  ];
  const rows = await tx
    .select({ line: saleLines, split: sales.vatBreakdown })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .where(inArray(sales.id, saleIds))
    // The invoice's own rows, then as this box wrote them: a line taking an added dish off follows
    // the one that added it, and a replacement after the replaced invoice's corrections.
    .orderBy(sql`${sales.id} <> ${invoiceId}`, sql`${sales}.rowid`, asc(saleLines.lineNo));
  const copyOf = await copiesOfReplaced(
    tx,
    replacedId,
    rows.filter(({ line }) => line.saleId === invoiceId).map(({ line }) => line),
  );
  const dishLines = await dishLinesOfRows(
    tx,
    ownId,
    rows.map(({ line }) => line.id),
  );

  const bySale = groupBy(rows, ({ line }) => line.saleId);
  const receipt = new Map<string, ChargedRow>();
  const added = new Map<string, ChargedRow>();
  for (const own of bySale.values()) {
    const grosses = receiptGrosses(
      own.map(({ line }) => line),
      own[0]!.split,
    );
    for (const { line } of own) {
      const charged: ChargedRow = {
        row: line,
        gross: decimalToCents(grosses.get(line.id)!),
        base: line.lineTotal,
        part: Math.max(line.setMenuPart ?? 0, 0),
        dishLineIds: dishLines.get(line.id) ?? [],
        goodwill: 0,
        zeroLeft: null,
      };
      if (line.saleId === invoiceId && charged.gross === 0) charged.zeroLeft = line.quantity;
      if (
        line.saleId === invoiceId ||
        (line.advanceRole === "deduction" && line.correctsLineId === null)
      ) {
        receipt.set(line.id, charged);
        continue;
      }
      if (line.correctsLineId === null) {
        if (line.quantity <= 0 || charged.gross < 0) unusable();
        added.set(line.id, charged);
        continue;
      }
      const addition = added.get(line.correctsLineId);
      const named =
        addition ??
        receipt.get(copyOf.get(line.correctsLineId) ?? line.correctsLineId) ??
        unusable();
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
  if (ownId !== invoiceId) {
    figures = await keepEarlierGivenBack(
      tx,
      ownId,
      await documentsBefore(tx, brandSaleId(replacedId ?? invoiceId)),
      receipt,
      figures,
    );
    await leaveOutEarlierLeft(tx, ownId, receipt, copyOf);
  }
  return {
    figures,
    replacedId,
    deductions: [...receipt.values()].filter(
      ({ row, gross, goodwill }) =>
        row.advanceRole === "deduction" && gross !== 0 && goodwill === 0,
    ),
    receipt: [...receipt.values()].filter(({ row }) => row.advanceRole === null),
    added: [...added.values()],
    dishLines,
  };
}

/** By the row of the replaced invoice `replacedId`, the row of `replacement` of its number, which
 * repeats it; none when nothing was replaced. */
async function copiesOfReplaced(
  tx: Transaction,
  replacedId: string | null,
  replacement: readonly StoredLine[],
): Promise<Map<string, string>> {
  if (replacedId === null) return new Map();
  const byNumber = new Map(replacement.map(({ lineNo, id }) => [lineNo, id]));
  const rows = await tx
    .select({ id: saleLines.id, lineNo: saleLines.lineNo })
    .from(saleLines)
    .where(eq(saleLines.saleId, replacedId));
  return new Map(rows.map(({ id, lineNo }) => [id, byNumber.get(lineNo)!]));
}

/**
 * Lowers `zeroLeft` of the rows of an invoice copied from the bill's own sale `ownId` by what 0.00
 * lines named before the copy, which repeats every row in its whole quantity; null for a row copied
 * from one charged above 0.00.
 */
async function leaveOutEarlierLeft(
  tx: Transaction,
  ownId: SaleId,
  receipt: ReadonlyMap<string, ChargedRow>,
  copyOf: ReadonlyMap<string, string>,
) {
  const zeros = [...receipt.values()].filter(({ zeroLeft }) => zeroLeft !== null);
  if (zeros.length === 0) return;
  const named = await tx
    .select({ row: sql<string>`${saleLines.correctsLineId}`, quantity: saleLines.quantity })
    .from(saleLines)
    .innerJoin(billReopenings, eq(billReopenings.correctiveSaleId, saleLines.saleId))
    .innerJoin(sales, eq(sales.workingOrderId, billReopenings.workingOrderId))
    .where(
      and(eq(sales.id, ownId), eq(saleLines.lineGross, 0), isNotNull(saleLines.correctsLineId)),
    );
  // Those naming an invoice row, or the replaced invoice's, `readClosed` has counted.
  const earlier = named.filter(({ row }) => !receipt.has(row) && !copyOf.has(row));
  const sourceOf = await copiedRowSources(tx, ownId, [
    ...zeros.map(({ row }) => row.id),
    ...earlier.map(({ row }) => row),
  ]);
  const free = await tx
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(
      and(
        inArray(
          saleLines.id,
          zeros.map(({ row }) => sourceOf.get(row.id)!),
        ),
        eq(saleLines.lineGross, 0),
      ),
    );
  for (const entry of zeros) {
    const source = sourceOf.get(entry.row.id)!;
    entry.zeroLeft = free.some(({ id }) => id === source)
      ? earlier
          .filter(({ row }) => sourceOf.get(row) === source)
          .reduce((left, { quantity }) => left + quantity, entry.zeroLeft!)
      : null;
  }
}

/**
 * Adds back to the rows of a full invoice reissued from the bill's own sale `ownId` (`sale_reissues`)
 * what give-backs of `earlier`, the documents it came from (`documentsBefore`), took off the rows
 * they were copied from, as goodwill, and to `figures`: the reissue left that money out, or the row
 * out when it was given back whole, while the bill still charges the dish in full.
 */
async function keepEarlierGivenBack(
  tx: Transaction,
  ownId: SaleId,
  earlier: readonly SaleId[],
  receipt: Map<string, ChargedRow>,
  figures: ReturnType<typeof storedFigures>,
) {
  const given = await tx
    .select({ line: saleLines, split: sales.vatBreakdown })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .where(
      and(
        ownCorrectivesOfAny(earlier),
        givenBackSql(sql`${sales}`),
        isNull(saleLines.deductsSaleId),
      ),
    )
    .orderBy(sql`${sales}.rowid`, asc(saleLines.lineNo));
  const named = given.flatMap(({ line }) => line.correctsLineId ?? unusable());
  const sourceOf = await copiedRowSources(tx, ownId, [...receipt.keys(), ...named]);
  const copyOf = new Map([...receipt.values()].map((copy) => [sourceOf.get(copy.row.id)!, copy]));
  const sourceRows = await tx
    .select()
    .from(saleLines)
    .where(inArray(saleLines.id, [...new Set(named.map((id) => sourceOf.get(id)!))]));
  const dishesOf = await dishLinesOfRows(
    tx,
    ownId,
    sourceRows.map(({ id }) => id),
  );
  for (const own of groupBy(given, ({ line }) => line.saleId).values()) {
    const grosses = receiptGrosses(
      own.map(({ line }) => line),
      own[0]!.split,
    );
    for (const { line } of own) {
      const source = sourceOf.get(line.correctsLineId!)!;
      let copy = copyOf.get(source);
      if (copy === undefined) {
        const row = sourceRows.find(({ id }) => id === source)!;
        copy = {
          row,
          gross: 0,
          base: 0,
          part: 0,
          dishLineIds: dishesOf.get(row.id)!,
          goodwill: 0,
          zeroLeft: null,
        };
        copyOf.set(source, copy);
        receipt.set(row.id, copy);
      }
      const back = -decimalToCents(grosses.get(line.id)!);
      copy.gross += back;
      copy.base -= line.lineTotal;
      copy.goodwill += back;
      copy.part -= line.setMenuPart ?? 0;
      figures = restate(figures, figuresOf({ ...copy, gross: back, base: -line.lineTotal }));
    }
  }
  return figures;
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
    const now = sum(slot.priced);
    const charged = [...slot.receipt, ...slot.added];
    const was = sum(charged);
    if (was.gross < 0) unusable();
    const given = sum(charged.map(givenBackOf));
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
      for (const draft of raises) raised.push({ lineNo: slot.priced[0]!.line.lineNo, draft });
      if (!regrouped) continue;
    }
    let gross = was.gross - kept.gross;
    let base = was.base - kept.base;
    const lower = (entry: ChargedRow): Draft[] => {
      const back = regrouped ? givenBackOf(entry) : NOTHING;
      const off = Math.min(entry.gross - back.gross, gross);
      const baseOff = regrouped || off === entry.gross ? entry.base - back.base : base;
      if (off > 0 && off > entry.gross - entry.goodwill)
        throw new AppError("bill.dish_holds_goodwill", { workingOrderId: billId });
      gross -= off;
      base -= baseOff;
      if (off === 0) return [];
      return [
        {
          rate: slot.rate,
          gross: -off,
          base: -clamp(baseOff, off),
          source: entry.row.id,
          parent: entry.row.parentLineId,
          dishLineIds: [],
          line: {
            ...storedLineFacts(entry.row),
            // The row's own, as every correction of an amount shows it, never the dishes returned.
            quantity: thousandthsToDecimal(-entry.row.quantity),
            correctsLineId: entry.row.id,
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
      correctsLineId: entry.row.id,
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
  const { facts, ...at } = fromPriced(slot, slot.priced[0]!.line);
  return {
    ...at,
    gross,
    base: clamp(base, gross),
    dishLineIds: slot.priced.flatMap(({ dishLineIds }) => dishLineIds),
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

function sum(charges: readonly Charge[]): Charge {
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
