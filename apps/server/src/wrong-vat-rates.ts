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
  shareByWeight,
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
  /** On a dish of a set menu filed whole at one rate: that set menu, whose price is shared. */
  setMenu?: { name: string; price: Decimal };
}

/**
 * A dish of a set menu filed whole at one rate, whose share cannot be worked out because a weight of
 * one of its dishes cannot be read.
 */
export interface WrongVatRateHandCheck extends Omit<
  WrongVatRateLine,
  keyof WrongVatRateFigures | "setMenu"
> {
  priceCharged: null;
  vatCharged: null;
  vatAtRightRate: null;
  difference: null;
  setMenu: { name: string; price: Decimal };
  checkByHand: true;
}

export interface WrongVatRatePeriod {
  period: string;
  lines: (WrongVatRateLine | WrongVatRateHandCheck)[];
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
  setMenuRole: string | null;
  setMenuPart: number | null;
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
      sl.set_menu_role as setMenuRole, sl.set_menu_part as setMenuPart, v.voided_at as voidedAt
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
      and (sl.line_gross is null or sl.line_gross <> 0
        or (sl.set_menu_role = 'dish' and sl.set_menu_part is null))
      and sl.product_id in (select value from json_each(${JSON.stringify([...new Set(productIds)])}))`);
}

/** A dish of an undivided set menu's share of that set menu, null when a weight cannot be read. */
interface SetMenuShare {
  name: string;
  price: Decimal;
  vatRate: number;
  quantity: number;
  share: Decimal | null;
}

interface MenuDishRow {
  saleId: string;
  menuRowId: string;
  name: string;
  gross: number | null;
  vatRate: number;
  dishRowId: string;
  quantity: number;
  weight: number | null;
}

/** Each set menu row of `saleIds` whose price was not divided, once for each filed dish it covers. */
function menuDishRows(tx: Transaction, saleIds: readonly string[]): MenuDishRow[] {
  if (saleIds.length === 0) return [];
  return tx.all<MenuDishRow>(sql`
    select ml.sale_id as saleId, ml.id as menuRowId, ml.name as name, ml.line_gross as gross,
      ml.vat_rate as vatRate, dl.id as dishRowId, dish.quantity as quantity,
      dish.a_la_carte_unit_price as weight
    from sale_lines ml
    join sale_line_dishes m on m.sale_line_id = ml.id
    join sale_lines dl on dl.sale_id = ml.sale_id
    join sale_line_dishes dd on dd.sale_line_id = dl.id
    join working_order_lines dish on dish.id = dd.dish_line_id
    where ml.sale_id in (select value from json_each(${JSON.stringify([...new Set(saleIds)])}))
      and ml.set_menu_role = 'set_menu' and ml.set_menu_part is null
      and dish.set_menu_line_id = m.dish_line_id and dish.set_menu_role = 'dish'
      and dish.product_id is not null`);
}

/**
 * Each dish row's share of each set menu of `rows`: the set menu's filed gross divided between its
 * filed dishes by their a la carte prices, as `readLineVatRates` weighs them and `shareSetMenus`
 * divides.
 */
function setMenuShares(
  rows: readonly MenuDishRow[],
  grosses: ReadonlyMap<string, Decimal>,
): Map<string, SetMenuShare[]> {
  const shares = new Map<string, SetMenuShare[]>();
  const menus = new Map<string, MenuDishRow[]>();
  for (const row of rows) {
    const dishes = menus.get(row.menuRowId);
    if (dishes === undefined) menus.set(row.menuRowId, [row]);
    else dishes.push(row);
  }
  for (const [menuRowId, dishes] of menus) {
    const { name, gross, vatRate } = dishes[0]!;
    const price = gross === null ? grosses.get(menuRowId)! : centsToDecimal(gross);
    const readable = dishes.every((dish) => dish.weight !== null);
    const weighed = dishes.filter((dish) => dish.weight !== null && dish.weight > 0);
    if (readable && weighed.length === 0) continue;
    const parts = readable
      ? shareByWeight(
          price,
          weighed.map((dish) => centsToDecimal(dish.weight!)),
        )
      : [];
    const byDishRow = new Map<string, SetMenuShare>();
    for (const dish of dishes) {
      const at = weighed.indexOf(dish);
      const part = at === -1 ? ZERO : parts[at]!;
      const held = byDishRow.get(dish.dishRowId);
      if (held === undefined) {
        byDishRow.set(dish.dishRowId, {
          name,
          price,
          vatRate,
          quantity: dish.quantity,
          share: readable ? part : null,
        });
      } else {
        held.quantity += dish.quantity;
        if (held.share !== null) held.share = addDecimal(held.share, part);
      }
    }
    for (const [dishRowId, share] of byDishRow) {
      const held = shares.get(dishRowId);
      if (held === undefined) shares.set(dishRowId, [share]);
      else held.push(share);
    }
  }
  return shares;
}

interface CorrectiveRow {
  rootId: string;
  saleId: string;
  issuedAt: string;
  issueDay: string;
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
      ${stampDate(sql`c.issued_at`, sql`c.issued_offset_minutes`)} as issueDay,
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

/** Whether `owner` matches a line of `ownDay` charged `vatRate` on all of its own conditions but its
 * recording instant. */
const matches = (owner: Owner, ownDay: string, vatRate: number): boolean =>
  vatRate !== owner.rate && ownDay >= owner.startsOn && ownDay <= owner.recordedOn;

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
 * and not owned by an earlier-recorded correction (D3), with their sales' correctives' rows of the
 * product issued by then, in issue order. A dish of a set menu filed whole at one rate is listed at
 * its share of that set menu (D9). Reads only.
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
  const menuDishes = menuDishRows(tx, [
    ...new Set(
      sold
        .filter((row) => row.setMenuRole === "dish" && row.setMenuPart === null)
        .map((row) => row.saleId),
    ),
  ]);
  const grosses = await missingGrosses(tx, [
    ...new Set([
      ...[...sold, ...correctives].filter((row) => row.lineGross === null).map((row) => row.saleId),
      ...menuDishes.filter((row) => row.gross === null).map((row) => row.saleId),
    ]),
  ]);
  const shares = setMenuShares(menuDishes, grosses);
  const corrected = await invoiceNumbers(tx, [
    ...new Set(correctives.map((row) => row.correctsId)),
  ]);
  const ownersOf = new Map<string, Owner[]>();
  for (const owner of await owners(tx, productIds, until)) {
    const productOwners = ownersOf.get(owner.productId);
    if (productOwners === undefined) ownersOf.set(owner.productId, [owner]);
    else productOwners.push(owner);
  }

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
  const filed = (row: SoldRow | CorrectiveRow): Decimal =>
    row.lineGross === null ? grosses.get(row.lineId)! : centsToDecimal(row.lineGross);

  return corrections.map((correction) => {
    const rightRate = basisPointsToDecimal(correction.rate);
    const earlier = (ownersOf.get(correction.productId) ?? []).filter((owner) =>
      recordedBefore(owner, correction),
    );
    const figures = (priceCharged: Decimal, vatCharged: Decimal): WrongVatRateFigures => {
      const vatAtRightRate = subtractDecimal(priceCharged, baseFromGross(priceCharged, rightRate));
      return {
        priceCharged,
        vatCharged,
        vatAtRightRate,
        difference: subtractDecimal(vatAtRightRate, vatCharged),
      };
    };
    const about = (
      root: SoldRow,
      row: SoldRow | CorrectiveRow,
      corrects: WrongVatRateLine["corrects"],
      quantity: number,
      vatRate: number,
    ) => ({
      period: periodLabel(root.ownDay, kind),
      mealDay: root.ownDay,
      invoice: { seriesCode: row.seriesCode, number: row.number },
      corrects,
      quantity: thousandthsToDecimal(quantity),
      rateCharged: basisPointsToDecimal(vatRate),
    });
    // Issue order: a sale's lines by its own day, a corrective's by the day it was issued.
    const entries: {
      day: string;
      row: SoldRow | CorrectiveRow;
      line: WrongVatRateLine | WrongVatRateHandCheck;
    }[] = [];
    const roots = new Map<string, SoldRow>();
    for (const row of soldOf.get(correction.productId) ?? []) {
      if (
        row.ownDay < correction.startsOn ||
        row.ownDay > correction.recordedOn ||
        row.issuedAt > correction.recordedAt ||
        (row.voidedAt !== null && row.voidedAt <= correction.recordedAt)
      ) {
        continue;
      }
      const owned = (vatRate: number) =>
        vatRate !== correction.rate &&
        !earlier.some((owner) => matches(owner, row.ownDay, vatRate));
      const push = (line: WrongVatRateLine | WrongVatRateHandCheck) => {
        entries.push({ day: row.ownDay, row, line });
        roots.set(row.saleId, row);
      };
      const price = filed(row);
      if (!isZeroDecimal(price) && owned(row.vatRate)) {
        push({
          ...about(row, row, null, row.quantity, row.vatRate),
          ...figures(price, subtractDecimal(price, centsToDecimal(row.lineTotal))),
        });
      }
      for (const share of shares.get(row.lineId) ?? []) {
        if (!owned(share.vatRate)) continue;
        const setMenu = { name: share.name, price: share.price };
        const head = about(row, row, null, share.quantity, share.vatRate);
        if (share.share === null) {
          push({
            ...head,
            priceCharged: null,
            vatCharged: null,
            vatAtRightRate: null,
            difference: null,
            setMenu,
            checkByHand: true,
          });
        } else if (!isZeroDecimal(share.share)) {
          const base = baseFromGross(share.share, basisPointsToDecimal(share.vatRate));
          push({ ...head, ...figures(share.share, subtractDecimal(share.share, base)), setMenu });
        }
      }
    }
    for (const root of roots.values()) {
      for (const row of correctivesOfSale.get(`${root.saleId} ${correction.productId}`) ?? []) {
        const price = filed(row);
        if (row.issuedAt > correction.recordedAt || isZeroDecimal(price)) continue;
        entries.push({
          day: row.issueDay,
          row,
          line: {
            ...about(root, row, corrected.get(row.correctsId)!, row.quantity, row.vatRate),
            ...figures(price, subtractDecimal(price, centsToDecimal(row.lineTotal))),
          },
        });
      }
    }
    entries.sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        a.row.seriesCode.localeCompare(b.row.seriesCode) ||
        a.row.number - b.row.number ||
        a.row.saleId.localeCompare(b.row.saleId) ||
        a.row.lineNo - b.row.lineNo,
    );
    const listed = entries.map((entry) => entry.line);
    const figured = (line: WrongVatRateLine | WrongVatRateHandCheck): line is WrongVatRateLine =>
      line.priceCharged !== null;
    const overpaid = compareDecimal(sumFigures(listed.filter(figured)).difference, ZERO) < 0;
    const lines = overpaid
      ? listed.map((line) =>
          figured(line) ? { ...line, difference: negateDecimal(line.difference) } : line,
        )
      : listed;
    const byPeriod = new Map<string, (WrongVatRateLine | WrongVatRateHandCheck)[]>();
    for (const line of lines) {
      const periodLines = byPeriod.get(line.period);
      if (periodLines === undefined) byPeriod.set(line.period, [line]);
      else periodLines.push(line);
    }
    const periods = [...byPeriod].map(([period, periodLines]) => ({
      period,
      lines: periodLines,
      totals: sumFigures(periodLines.filter(figured)),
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
      totals: sumFigures(lines.filter(figured)),
      direction: overpaid ? "overpaid" : "short",
    };
  });
}
