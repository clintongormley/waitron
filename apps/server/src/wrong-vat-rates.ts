import { and, asc, eq, gte, lt, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  correctivesOf,
  invoiceSeries,
  persons,
  products,
  saleLines,
  sales,
  takeawayVatCorrections,
  type Transaction,
} from "@waitron/db";
import { baseFromGross } from "@waitron/menu";
import {
  periodDays,
  periodLabel,
  stampDate,
  validatePeriod,
  type LiquidationPeriod,
} from "@waitron/reporting";
import {
  addDecimal,
  basisPointsToDecimal,
  centsToDecimal,
  compareDecimal,
  isZeroDecimal,
  MONEY_SCALE,
  negateDecimal,
  subtractDecimal,
  thousandthsToDecimal,
  toScale,
  type Decimal,
} from "@waitron/shared";
import { receiptGrosses } from "./filed-grosses.js";
import { inIds } from "./in-ids.js";

export interface WrongVatRateFigures {
  priceCharged: Decimal;
  vatCharged: Decimal;
  vatAtRightRate: Decimal;
  /** Signed by the block's direction: positive is VAT short in a `short` block, overpaid in an
   * `overpaid` one. */
  difference: Decimal;
}

export interface WrongVatRateLine extends WrongVatRateFigures {
  /** The period of the meal day: `2026-4T`, or `2026-11` on a monthly sheet. */
  period: string;
  /** The root sale's own day, `"YYYY-MM-DD"`. */
  mealDay: string;
  invoice: { seriesCode: string; number: number };
  /** The invoice a corrective line corrects; null on an ordinary invoice's line. */
  corrects: { seriesCode: string; number: number } | null;
  /** Three places. */
  quantity: Decimal;
  rateCharged: Decimal;
}

export interface WrongVatRatePeriod {
  period: string;
  lines: WrongVatRateLine[];
  totals: WrongVatRateFigures;
}

/** One correction row (a product or a variant) with the lines it lists as at its recording. */
export interface WrongVatRateBlock {
  correctionId: string;
  recordingId: string;
  productId: string;
  /** The product's name as it reads now; a variant's product's name for a variant. */
  product: string;
  /** The variant's name as it reads now; null for a product. */
  variant: string | null;
  /** The recorder's display name as it reads now. */
  recordedBy: string;
  rightRate: Decimal;
  startsOn: string;
  recordedOn: string;
  recordedAt: string;
  /** The distinct rates the listed lines were charged, lowest first. */
  ratesCharged: Decimal[];
  /** Each period with listed lines, earliest first. */
  periods: WrongVatRatePeriod[];
  totals: WrongVatRateFigures;
  /** `short` when the right rate's VAT is at least what was charged, over the block. */
  direction: "short" | "overpaid";
}

type Which = { recordingId: string } | { year: number; period: LiquidationPeriod };

const ZERO = toScale("0" as Decimal, MONEY_SCALE);

const dayBefore = (day: string): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

async function readCorrections(tx: Transaction, which: Which) {
  const parent = alias(products, "parent");
  const where =
    "recordingId" in which
      ? eq(takeawayVatCorrections.recordingId, which.recordingId)
      : (() => {
          validatePeriod(which.year, which.period);
          const { first, next } = periodDays(which.year, which.period);
          return and(
            gte(takeawayVatCorrections.recordedOn, first),
            lt(takeawayVatCorrections.recordedOn, next),
          );
        })();
  return tx
    .select({
      id: takeawayVatCorrections.id,
      recordingId: takeawayVatCorrections.recordingId,
      productId: takeawayVatCorrections.productId,
      startsOn: takeawayVatCorrections.startsOn,
      rate: takeawayVatCorrections.rate,
      recordedOn: takeawayVatCorrections.recordedOn,
      recordedAt: takeawayVatCorrections.recordedAt,
      name: products.name,
      parentName: parent.name,
      recordedBy: persons.displayName,
    })
    .from(takeawayVatCorrections)
    .innerJoin(products, eq(products.id, takeawayVatCorrections.productId))
    .leftJoin(parent, eq(parent.id, products.parentId))
    .innerJoin(persons, eq(persons.id, takeawayVatCorrections.recordedBy))
    .where(where)
    .orderBy(
      asc(takeawayVatCorrections.recordedAt),
      asc(takeawayVatCorrections.recordingId),
      sql`coalesce(${parent.name}, ${products.name})`,
      sql`${parent.id} is not null`,
      asc(products.variantOrder),
      asc(takeawayVatCorrections.id),
    );
}

interface SoldRow {
  saleId: string;
  issuedAt: string;
  ownDay: string;
  seriesCode: string;
  number: number;
  lineId: string;
  lineNo: number;
  productId: string;
  quantity: number;
  vatRate: number;
  lineTotal: number;
  lineGross: number | null;
  voidedAt: string | null;
}

/**
 * The ordinary takeaway invoices' rows of `productIds` issued from the day before `from` (a stamp's
 * civil date is at most a day from it) to the instant `until`, with each row's own day.
 */
function soldRows(
  tx: Transaction,
  productIds: readonly string[],
  from: string,
  until: string,
): SoldRow[] {
  // The box gathers no planner statistics.
  return tx.all<SoldRow>(sql`
    select s.id as saleId, s.issued_at as issuedAt,
      coalesce(s.supply_day, ${stampDate(sql`s.issued_at`, sql`s.issued_offset_minutes`)}) as ownDay,
      ser.code as seriesCode, s.invoice_number as number,
      sl.id as lineId, sl.line_no as lineNo, sl.product_id as productId, sl.quantity as quantity,
      sl.vat_rate as vatRate, sl.line_total as lineTotal, sl.line_gross as lineGross,
      v.voided_at as voidedAt
    from sales s indexed by sales_issued_idx
    join invoice_series ser on ser.id = s.series_id
    join working_orders wo on wo.id = s.working_order_id
    join sale_lines sl on sl.sale_id = s.id
    left join sale_voids v on v.sale_id = s.id
    where s.issued_at >= ${dayBefore(from)} and s.issued_at <= ${until}
      and s.corrects_sale_id is null and s.credits_sale_id is null
      and not exists (select 1 from sale_reissues ri where ri.invoice_sale_id = s.id)
      and wo.dining = 'takeaway'
      and sl.advance_role is null
      and (sl.line_gross is null or sl.line_gross <> 0)
      and sl.product_id in (select value from json_each(${JSON.stringify([...new Set(productIds)])}))`);
}

interface CorrectiveRow {
  rootId: string;
  saleId: string;
  issuedAt: string;
  seriesCode: string;
  number: number;
  correctsId: string;
  lineId: string;
  lineNo: number;
  productId: string;
  quantity: number;
  vatRate: number;
  lineTotal: number;
  lineGross: number | null;
}

/** The rows of `productIds` on the correctives (`correctivesOf`) of `rootIds` issued by `until`. */
function correctiveRows(
  tx: Transaction,
  rootIds: readonly string[],
  productIds: readonly string[],
  until: string,
): CorrectiveRow[] {
  if (rootIds.length === 0) return [];
  return tx.all<CorrectiveRow>(sql`
    select s.id as rootId, c.id as saleId, c.issued_at as issuedAt,
      ser.code as seriesCode, c.invoice_number as number, c.corrects_sale_id as correctsId,
      sl.id as lineId, sl.line_no as lineNo, sl.product_id as productId, sl.quantity as quantity,
      sl.vat_rate as vatRate, sl.line_total as lineTotal, sl.line_gross as lineGross
    from sales s
    join sales c on ${correctivesOf(sql`c`, sql`s.id`)}
    join invoice_series ser on ser.id = c.series_id
    join sale_lines sl on sl.sale_id = c.id
    where s.id in (select value from json_each(${JSON.stringify([...new Set(rootIds)])}))
      and c.issued_at <= ${until}
      and sl.advance_role is null
      and (sl.line_gross is null or sl.line_gross <> 0)
      and sl.product_id in (select value from json_each(${JSON.stringify([...new Set(productIds)])}))`);
}

/** Each of `saleIds`' series code and invoice number. */
async function invoiceNumbers(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<Map<string, { seriesCode: string; number: number }>> {
  if (saleIds.length === 0) return new Map();
  const rows = await tx
    .select({ id: sales.id, seriesCode: invoiceSeries.code, number: sales.invoiceNumber })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(inIds(sales.id, saleIds));
  return new Map(rows.map(({ id, ...invoice }) => [id, invoice]));
}

type Owner = Pick<
  typeof takeawayVatCorrections.$inferSelect,
  "id" | "productId" | "startsOn" | "recordedOn" | "recordedAt" | "rate"
>;

/** Every correction of `productIds` recorded by `until`: who may own a line (D3). */
function owners(tx: Transaction, productIds: readonly string[], until: string): Promise<Owner[]> {
  return tx
    .select({
      id: takeawayVatCorrections.id,
      productId: takeawayVatCorrections.productId,
      startsOn: takeawayVatCorrections.startsOn,
      recordedOn: takeawayVatCorrections.recordedOn,
      recordedAt: takeawayVatCorrections.recordedAt,
      rate: takeawayVatCorrections.rate,
    })
    .from(takeawayVatCorrections)
    .where(
      and(
        inIds(takeawayVatCorrections.productId, productIds),
        lte(takeawayVatCorrections.recordedAt, until),
      ),
    );
}

/** Whether `owner` matches `row` on all of its own conditions but its recording instant. */
const matches = (owner: Owner, row: SoldRow): boolean =>
  row.vatRate !== owner.rate && row.ownDay >= owner.startsOn && row.ownDay <= owner.recordedOn;

const recordedBefore = (a: Owner, b: Owner): boolean =>
  a.recordedAt < b.recordedAt || (a.recordedAt === b.recordedAt && a.id < b.id);

/** The gross of each row whose `line_gross` is null, read as the receipt reads it. */
async function missingGrosses(
  tx: Transaction,
  saleIds: readonly string[],
): Promise<Map<string, Decimal>> {
  if (saleIds.length === 0) return new Map();
  const rows = await tx
    .select({
      saleId: saleLines.saleId,
      id: saleLines.id,
      lineTotal: saleLines.lineTotal,
      lineGross: saleLines.lineGross,
      vatRate: saleLines.vatRate,
      bands: sales.vatBreakdown,
    })
    .from(saleLines)
    .innerJoin(sales, eq(sales.id, saleLines.saleId))
    .where(inIds(saleLines.saleId, saleIds));
  const bySale = new Map<string, typeof rows>();
  for (const row of rows) {
    const saleRows = bySale.get(row.saleId);
    if (saleRows === undefined) bySale.set(row.saleId, [row]);
    else saleRows.push(row);
  }
  const grosses = new Map<string, Decimal>();
  for (const saleRows of bySale.values()) {
    for (const [id, gross] of receiptGrosses(saleRows, saleRows[0]!.bands)) grosses.set(id, gross);
  }
  return grosses;
}

function sumFigures(lines: readonly WrongVatRateFigures[]): WrongVatRateFigures {
  return lines.reduce<WrongVatRateFigures>(
    (sum, line) => ({
      priceCharged: addDecimal(sum.priceCharged, line.priceCharged),
      vatCharged: addDecimal(sum.vatCharged, line.vatCharged),
      vatAtRightRate: addDecimal(sum.vatAtRightRate, line.vatAtRightRate),
      difference: addDecimal(sum.difference, line.difference),
    }),
    { priceCharged: ZERO, vatCharged: ZERO, vatAtRightRate: ZERO, difference: ZERO },
  );
}

/**
 * The wrong takeaway VAT rate blocks of one recording, or of every correction recorded in a period,
 * each listing the takeaway lines of its product on ordinary invoices issued by its `recorded_at`,
 * of a meal day from its `starts_on` to its `recorded_on`, charged another rate, not voided by then
 * and not owned by an earlier-recorded correction (D3), each sale followed by its correctives' rows
 * of the product issued by then. Reads only.
 */
export async function readWrongVatRates(
  tx: Transaction,
  which: Which,
): Promise<WrongVatRateBlock[]> {
  const kind = "recordingId" in which ? "quarter" : which.period.kind;
  const corrections = await readCorrections(tx, which);
  if (corrections.length === 0) return [];

  const from = corrections.map((row) => row.startsOn).reduce((a, b) => (a < b ? a : b));
  const until = corrections.map((row) => row.recordedAt).reduce((a, b) => (a > b ? a : b));
  const sold = soldRows(
    tx,
    corrections.map((row) => row.productId),
    from,
    until,
  );
  const productIds = corrections.map((row) => row.productId);
  const correctives = correctiveRows(
    tx,
    sold.map((row) => row.saleId),
    productIds,
    until,
  );
  const grosses = await missingGrosses(tx, [
    ...new Set(
      [...sold, ...correctives].filter((row) => row.lineGross === null).map((row) => row.saleId),
    ),
  ]);
  const corrected = await invoiceNumbers(tx, [
    ...new Set(correctives.map((row) => row.correctsId)),
  ]);
  const ownersOf = new Map<string, Owner[]>();
  for (const owner of await owners(tx, productIds, until)) {
    const productOwners = ownersOf.get(owner.productId);
    if (productOwners === undefined) ownersOf.set(owner.productId, [owner]);
    else productOwners.push(owner);
  }
  sold.sort(
    (a, b) =>
      a.ownDay.localeCompare(b.ownDay) ||
      a.seriesCode.localeCompare(b.seriesCode) ||
      a.number - b.number ||
      a.lineNo - b.lineNo,
  );
  correctives.sort(
    (a, b) =>
      a.issuedAt.localeCompare(b.issuedAt) ||
      a.seriesCode.localeCompare(b.seriesCode) ||
      a.number - b.number ||
      a.lineNo - b.lineNo,
  );

  const soldOf = new Map<string, SoldRow[]>();
  for (const row of sold) {
    const productRows = soldOf.get(row.productId);
    if (productRows === undefined) soldOf.set(row.productId, [row]);
    else productRows.push(row);
  }
  const correctivesOfSale = new Map<string, CorrectiveRow[]>();
  for (const row of correctives) {
    const key = `${row.rootId} ${row.productId}`;
    const saleRows = correctivesOfSale.get(key);
    if (saleRows === undefined) correctivesOfSale.set(key, [row]);
    else saleRows.push(row);
  }

  return corrections.map((correction) => {
    const rightRate = basisPointsToDecimal(correction.rate);
    const earlier = (ownersOf.get(correction.productId) ?? []).filter((owner) =>
      recordedBefore(owner, correction),
    );
    const lineOf = (
      root: SoldRow,
      row: SoldRow | CorrectiveRow,
      corrects: WrongVatRateLine["corrects"],
    ): WrongVatRateLine[] => {
      const priceCharged =
        row.lineGross === null ? grosses.get(row.lineId)! : centsToDecimal(row.lineGross);
      if (isZeroDecimal(priceCharged)) return [];
      const vatCharged = subtractDecimal(priceCharged, centsToDecimal(row.lineTotal));
      const vatAtRightRate = subtractDecimal(priceCharged, baseFromGross(priceCharged, rightRate));
      return [
        {
          period: periodLabel(root.ownDay, kind),
          mealDay: root.ownDay,
          invoice: { seriesCode: row.seriesCode, number: row.number },
          corrects,
          quantity: thousandthsToDecimal(row.quantity),
          priceCharged,
          rateCharged: basisPointsToDecimal(row.vatRate),
          vatCharged,
          vatAtRightRate,
          difference: subtractDecimal(vatAtRightRate, vatCharged),
        },
      ];
    };
    const correctiveLines = (root: SoldRow): WrongVatRateLine[] =>
      (correctivesOfSale.get(`${root.saleId} ${correction.productId}`) ?? []).flatMap((row) =>
        row.vatRate === correction.rate || row.issuedAt > correction.recordedAt
          ? []
          : lineOf(root, row, corrected.get(row.correctsId)!),
      );
    const listed: WrongVatRateLine[] = [];
    let previous: SoldRow | undefined;
    for (const row of soldOf.get(correction.productId) ?? []) {
      if (
        row.vatRate === correction.rate ||
        row.ownDay < correction.startsOn ||
        row.ownDay > correction.recordedOn ||
        row.issuedAt > correction.recordedAt ||
        (row.voidedAt !== null && row.voidedAt <= correction.recordedAt) ||
        earlier.some((owner) => matches(owner, row))
      ) {
        continue;
      }
      const line = lineOf(row, row, null);
      if (line.length === 0) continue;
      if (previous !== undefined && previous.saleId !== row.saleId) {
        listed.push(...correctiveLines(previous));
      }
      listed.push(...line);
      previous = row;
    }
    if (previous !== undefined) listed.push(...correctiveLines(previous));
    const overpaid = compareDecimal(sumFigures(listed).difference, ZERO) < 0;
    const lines = overpaid
      ? listed.map((line) => ({ ...line, difference: negateDecimal(line.difference) }))
      : listed;
    const byPeriod = new Map<string, WrongVatRateLine[]>();
    for (const line of lines) {
      const periodLines = byPeriod.get(line.period);
      if (periodLines === undefined) byPeriod.set(line.period, [line]);
      else periodLines.push(line);
    }
    const periods = [...byPeriod].map(([period, periodLines]) => ({
      period,
      lines: periodLines,
      totals: sumFigures(periodLines),
    }));
    return {
      correctionId: correction.id,
      recordingId: correction.recordingId,
      productId: correction.productId,
      product: correction.parentName ?? correction.name,
      variant: correction.parentName === null ? null : correction.name,
      recordedBy: correction.recordedBy,
      rightRate,
      startsOn: correction.startsOn,
      recordedOn: correction.recordedOn,
      recordedAt: correction.recordedAt,
      ratesCharged: [...new Set(lines.map((line) => line.rateCharged))].sort((a, b) =>
        compareDecimal(a, b),
      ),
      periods,
      totals: sumFigures(lines),
      direction: overpaid ? "overpaid" : "short",
    };
  });
}
