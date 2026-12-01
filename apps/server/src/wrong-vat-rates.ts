import { and, asc, eq, lt, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  correctivesOf,
  persons,
  products,
  readVenue,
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
  addDay,
  addDecimal,
  AppError,
  basisPointsToDecimal,
  classifySavedTimeZone,
  compareDecimal,
  isZeroDecimal,
  localCalendarDate,
  MONEY_SCALE,
  negateDecimal,
  rawCentsToDecimal,
  shareByWeight,
  subtractDecimal,
  thousandthsToDecimal,
  timeZoneOffsetMinutes,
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
  /** On the row that takes a listed line off again when its invoice is voided. */
  voided?: true;
}

/**
 * A line to check by hand: a dish of a set menu filed whole at one rate whose share cannot be worked
 * out, or a corrective of such a set menu's own row.
 */
export interface WrongVatRateHandCheck extends Omit<
  WrongVatRateLine,
  keyof WrongVatRateFigures | "setMenu" | "rateCharged"
> {
  /** Null when same-name set menu rows of the sale were charged different rates. */
  rateCharged: Decimal | null;
  priceCharged: null;
  vatCharged: null;
  vatAtRightRate: null;
  difference: null;
  /** `price` is one set menu's filed price, null when it is not known. */
  setMenu: { name: string; price: Decimal | null };
  checkByHand: true;
}

const UNWORKED = {
  priceCharged: null,
  vatCharged: null,
  vatAtRightRate: null,
  difference: null,
  checkByHand: true,
} as const;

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
  /** Each period with lines listed as at the recording, earliest first; none on a period's sheet
   * for a correction recorded before that period. */
  periods: WrongVatRatePeriod[];
  totals: WrongVatRateFigures;
  /** On a period's sheet, the lines it owns, and the refunds and voids of its lines, issued after the
   * recording by the period's end (in the period, for a correction recorded before it), by the
   * period of their meal day; none on the instant download. */
  found: WrongVatRatePeriod[];
  /** `short` when the right rate's VAT is at least what was charged, over the lines issued by the
   * recording, or on a period's sheet by the period's end. */
  direction: "short" | "overpaid";
}

type Which = { recordingId: string } | { year: number; period: LiquidationPeriod };

/** The periods one recording's own download groups its lines by. */
export const RECORDING_PERIOD_KIND = "quarter" satisfies LiquidationPeriod["kind"];

const ZERO = toScale("0" as Decimal, MONEY_SCALE);

async function readCorrections(tx: Transaction, which: Which) {
  const parent = alias(products, "parent");
  const where =
    "recordingId" in which
      ? eq(takeawayVatCorrections.recordingId, which.recordingId)
      : (() => {
          validatePeriod(which.year, which.period);
          return lt(takeawayVatCorrections.recordedOn, periodDays(which.year, which.period).next);
        })();
  return tx
    .select({
      id: takeawayVatCorrections.id,
      recordingId: takeawayVatCorrections.recordingId,
      recordingSeq: takeawayVatCorrections.recordingSeq,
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
      asc(takeawayVatCorrections.recordingSeq),
      sql`coalesce(${parent.name}, ${products.name})`,
      sql`${parent.id} is not null`,
      asc(products.variantOrder),
      asc(takeawayVatCorrections.id),
    );
}

interface SoldRow {
  saleId: string;
  issuedAt: string;
  issueDay: string;
  ownDay: string;
  seriesCode: string;
  number: number;
  lineId: string;
  lineNo: number;
  productId: string;
  quantity: number;
  vatRate: number;
  /** Cents as text. */
  lineTotal: string;
  /** Cents as text. */
  lineGross: string | null;
  setMenuRole: string | null;
  setMenuPart: number | null;
  voidedAt: string | null;
}

type Window = { startsOn: string; recordedOn: string };

/**
 * The ordinary takeaway invoices' rows of `productIds` issued by `until` whose own day may lie in
 * one of `windows`: stamped from the day before its first day to two days after its last (a
 * stamp's civil date is at most a day from it), or later with a supply day in it, since an invoice
 * keeps a supply day only when it is earlier than its issue day.
 */
function soldRows(
  tx: Transaction,
  productIds: readonly string[],
  windows: readonly Window[],
  until: string,
): SoldRow[] {
  const bounds = JSON.stringify([
    ...new Map(
      windows.map(({ startsOn, recordedOn }) => [
        `${startsOn} ${recordedOn}`,
        [addDay(startsOn, -1), addDay(recordedOn, 2), startsOn, recordedOn],
      ]),
    ).values(),
  ]);
  const issueDay = (stamp: SQL) => stampDate(stamp, sql`s.issued_offset_minutes`);
  // The box gathers no planner statistics.
  return tx.all<SoldRow>(sql`
    with windows(issued_from, issued_before, first_day, last_day) as (
      select value ->> 0, value ->> 1, value ->> 2, value ->> 3 from json_each(${bounds})
    ),
    seeds(id) as (
      select s.id from windows w cross join sales s indexed by sales_issued_idx
      where s.issued_at >= w.issued_from and s.issued_at < w.issued_before
        and s.issued_at <= ${until}
      union
      select s.id from windows w cross join sales s indexed by sales_supply_day_idx
      where s.supply_day >= w.first_day and s.supply_day <= w.last_day and s.issued_at <= ${until}
    )
    select s.id as saleId, s.issued_at as issuedAt, ${issueDay(sql`s.issued_at`)} as issueDay,
      coalesce(s.supply_day, ${issueDay(sql`s.issued_at`)}) as ownDay,
      ser.code as seriesCode, s.invoice_number as number,
      sl.id as lineId, sl.line_no as lineNo, sl.product_id as productId, sl.quantity as quantity,
      sl.vat_rate as vatRate, cast(sl.line_total as text) as lineTotal,
      cast(sl.line_gross as text) as lineGross, sl.set_menu_role as setMenuRole, sl.set_menu_part as setMenuPart, v.voided_at as voidedAt
    from seeds x
    join sales s on s.id = x.id
    join invoice_series ser on ser.id = s.series_id
    join working_orders wo on wo.id = s.working_order_id
    join sale_lines sl on sl.sale_id = s.id
    left join sale_voids v on v.sale_id = s.id
    where s.corrects_sale_id is null and s.credits_sale_id is null
      and not exists (select 1 from sale_reissues ri where ri.invoice_sale_id = s.id)
      and wo.dining = 'takeaway'
      and sl.advance_role is null
      and (sl.line_gross is null or sl.line_gross <> 0
        or (sl.set_menu_role = 'dish' and sl.set_menu_part is null))
      and sl.product_id in (select value from json_each(${JSON.stringify([...new Set(productIds)])}))`);
}

/** The venue's calendar day at each of `instants`, worked out as `venueDateAt` (`@waitron/menu`) works
 * out one. */
async function venueDaysAt(
  tx: Transaction,
  instants: readonly string[],
): Promise<Map<string, string>> {
  if (instants.length === 0) return new Map();
  const zone = classifySavedTimeZone((await readVenue(tx)).timeZone);
  if (zone.kind !== "valid") throw new AppError("venue.time_zone_invalid", { reason: zone.kind });
  return new Map(
    instants.map((instant) => {
      const at = new Date(instant);
      return [instant, localCalendarDate(at, timeZoneOffsetMinutes(zone.timeZone, at))];
    }),
  );
}

/** A dish row's part of a set menu filed whole at one rate; `share` is null, and the row is checked by
 * hand, where it cannot be worked out. */
interface SetMenuShare {
  name: string;
  /** One set menu's filed price, when every same-name row files one set menu at it, at one rate. */
  price: Decimal | null;
  /** Null when the same-name rows were charged different rates. */
  vatRate: number | null;
  quantity: number;
  share: Decimal | null;
  /** The sale's whole set menu rows of this name. */
  menuRowIds: string[];
}

interface DishLink {
  saleId: string;
  dishRowId: string;
  instanceId: string;
  name: string;
  quantity: number;
  /** Cents as text. */
  weight: string | null;
}

interface MenuRow {
  id: string;
  saleId: string;
  name: string;
  quantity: number;
  /** Cents as text. */
  gross: string | null;
  vatRate: number;
}

/**
 * Each undivided dish row of `saleIds` by the working line it stands for in a set menu, in the
 * order `shareSetMenus` weighs them, and each set menu row of theirs filed whole at one rate.
 */
function setMenuRows(tx: Transaction, saleIds: readonly string[]) {
  if (saleIds.length === 0) return { links: [], menus: [] };
  const sold = JSON.stringify([...new Set(saleIds)]);
  const links = tx.all<DishLink>(sql`
    select dl.sale_id as saleId, dl.id as dishRowId, dish.set_menu_line_id as instanceId,
      menu.name as name, dish.quantity as quantity,
      cast(dish.a_la_carte_unit_price as text) as weight
    from sale_lines dl
    join sale_line_dishes dd on dd.sale_line_id = dl.id
    join working_order_lines dish on dish.id = dd.dish_line_id
    join working_order_lines menu on menu.id = dish.set_menu_line_id
    where dl.sale_id in (select value from json_each(${sold})) and dl.set_menu_part is null
      and dish.set_menu_role = 'dish' and dish.product_id is not null
    order by dl.sale_id, dish.line_no`);
  const menus = tx.all<MenuRow>(sql`
    select id, sale_id as saleId, name, quantity, cast(line_gross as text) as gross,
      vat_rate as vatRate
    from sale_lines
    where sale_id in (select value from json_each(${sold}))
      and set_menu_role = 'set_menu' and set_menu_part is null`);
  return { links, menus };
}

/**
 * Each dish row's share of the set menus filed whole at one rate that it stands for: the set menu's
 * filed price divided between its filed dishes by their a la carte prices, as `readLineVatRates`
 * weighs them and `shareSetMenus` divides. The filed row is found by the set menu's name (the issue
 * path files a line under its working line's name, and nothing links the two); the sale's
 * same-name rows stand in for each other when they agree on price and rate.
 */
function setMenuShares({ links, menus }: ReturnType<typeof setMenuRows>) {
  const instances = new Map<string, DishLink[]>();
  for (const link of links) {
    const dishes = instances.get(link.instanceId);
    if (dishes === undefined) instances.set(link.instanceId, [link]);
    else dishes.push(link);
  }
  const named = new Map<string, MenuRow[]>();
  for (const row of menus) {
    const key = `${row.saleId} ${row.name}`;
    const rows = named.get(key);
    if (rows === undefined) named.set(key, [row]);
    else rows.push(row);
  }
  const shares = new Map<string, SetMenuShare[]>();
  for (const dishes of instances.values()) {
    const { saleId, name } = dishes[0]!;
    const rows = named.get(`${saleId} ${name}`) ?? [];
    const agreed =
      rows.every((row) => row.quantity === 1000 && row.gross !== null) &&
      new Set(rows.map((row) => `${row.gross} ${row.vatRate}`)).size === 1;
    const price = agreed ? rawCentsToDecimal(rows[0]!.gross!) : null;
    const rates = new Set(rows.map((row) => row.vatRate));
    const parts =
      price === null ||
      !dishes.some((dish) => dish.weight !== null && !isZeroDecimal(rawCentsToDecimal(dish.weight)))
        ? null
        : shareByWeight(
            price,
            dishes.map((dish) => rawCentsToDecimal(dish.weight!)),
          );
    dishes.forEach((dish, at) => {
      const held = shares.get(dish.dishRowId) ?? [];
      held.push({
        name,
        price,
        vatRate: rates.size === 1 ? rows[0]!.vatRate : null,
        quantity: dish.quantity,
        share: parts === null ? null : parts[at]!,
        menuRowIds: rows.map((row) => row.id),
      });
      shares.set(dish.dishRowId, held);
    });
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
  correctsSeriesCode: string;
  correctsNumber: number;
  correctsLineId: string | null;
  lineId: string;
  lineNo: number;
  productId: string | null;
  quantity: number;
  vatRate: number;
  /** Cents as text. */
  lineTotal: string;
  /** Cents as text. */
  lineGross: string | null;
}

/**
 * The rows of `productIds`, and those correcting `menuRowIds`, on the correctives (`correctivesOf`)
 * of `rootIds`.
 */
function correctiveRows(
  tx: Transaction,
  rootIds: readonly string[],
  productIds: readonly string[],
  menuRowIds: readonly string[],
): CorrectiveRow[] {
  if (rootIds.length === 0) return [];
  return tx.all<CorrectiveRow>(sql`
    select s.id as rootId, c.id as saleId, c.issued_at as issuedAt,
      ${stampDate(sql`c.issued_at`, sql`c.issued_offset_minutes`)} as issueDay,
      ser.code as seriesCode, c.invoice_number as number,
      oser.code as correctsSeriesCode, o.invoice_number as correctsNumber,
      sl.corrects_line_id as correctsLineId, sl.id as lineId, sl.line_no as lineNo, sl.product_id as productId, sl.quantity as quantity,
      sl.vat_rate as vatRate, cast(sl.line_total as text) as lineTotal,
      cast(sl.line_gross as text) as lineGross
    from sales s
    join sales c on ${correctivesOf(sql`c`, sql`s.id`)}
    join invoice_series ser on ser.id = c.series_id
    join sales o on o.id = c.corrects_sale_id
    join invoice_series oser on oser.id = o.series_id
    join sale_lines sl on sl.sale_id = c.id
    where s.id in (select value from json_each(${JSON.stringify([...new Set(rootIds)])}))
      and sl.advance_role is null
      and (sl.line_gross is null or sl.line_gross <> 0)
      and (sl.product_id in (select value from json_each(${JSON.stringify([...new Set(productIds)])}))
        or sl.corrects_line_id in (select value from json_each(${JSON.stringify([...new Set(menuRowIds)])})))`);
}

type Owner = Pick<
  typeof takeawayVatCorrections.$inferSelect,
  "productId" | "startsOn" | "recordedOn" | "recordingSeq" | "rate"
>;

/** Every correction of `productIds` saved before recording `beforeSeq`: who may own a line (D3). */
function owners(
  tx: Transaction,
  productIds: readonly string[],
  beforeSeq: number,
): Promise<Owner[]> {
  return tx
    .select({
      productId: takeawayVatCorrections.productId,
      startsOn: takeawayVatCorrections.startsOn,
      recordedOn: takeawayVatCorrections.recordedOn,
      recordingSeq: takeawayVatCorrections.recordingSeq,
      rate: takeawayVatCorrections.rate,
    })
    .from(takeawayVatCorrections)
    .where(
      and(
        inIds(takeawayVatCorrections.productId, productIds),
        lt(takeawayVatCorrections.recordingSeq, beforeSeq),
      ),
    );
}

/** Whether `owner` matches a line of `ownDay` charged `vatRate` on all of its own conditions but its
 * recording instant. */
const matches = (owner: Owner, ownDay: string, vatRate: number | null): boolean =>
  vatRate !== owner.rate && ownDay >= owner.startsOn && ownDay <= owner.recordedOn;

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

/** The row that takes `line` off again when its invoice is voided. */
function voidOf<Line extends WrongVatRateLine | WrongVatRateHandCheck>(line: Line): Line {
  const negated =
    line.priceCharged === null
      ? {}
      : {
          priceCharged: negateDecimal(line.priceCharged),
          vatCharged: negateDecimal(line.vatCharged!),
          vatAtRightRate: negateDecimal(line.vatAtRightRate!),
          difference: negateDecimal(line.difference!),
        };
  return { ...line, quantity: negateDecimal(line.quantity), ...negated, voided: true };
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
 * The wrong takeaway VAT rate blocks of one recording, or of a period's sheet (D4), each listing the
 * takeaway lines of its product on ordinary invoices issued by its `recorded_at`, of a meal day from
 * its `starts_on` to its `recorded_on`, charged another rate, not voided by then and not owned by a
 * correction saved before it (D3: a lower `recording_seq`, never an earlier `recorded_at`), with
 * their sales' correctives' rows of the product issued by then, in issue order. A period's sheet lists so each correction recorded in the period, and under
 * each one recorded by the period's end, as `found`, what was issued after its recording by the
 * period's end (in the period, for one recorded before it): lines it owns, their correctives' rows,
 * and a minus row for each listed line of a sale voided then. Everything a sheet lists was issued by
 * the period's end, so a finished period's lines and figures never change; the names on a block
 * read as they are now. A dish of a set menu filed whole at one rate is listed at its share of that
 * set menu (D9). Reads only.
 */
export async function readWrongVatRates(
  tx: Transaction,
  which: Which,
): Promise<WrongVatRateBlock[]> {
  const kind = "recordingId" in which ? RECORDING_PERIOD_KIND : which.period.kind;
  const corrections = await readCorrections(tx, which);
  if (corrections.length === 0) return [];

  const sheet = "recordingId" in which ? null : periodDays(which.year, which.period);
  // One recording's rows share their instant. A stamp's civil date is at most a day from it, so the
  // day after a sheet's last day bounds the sheet.
  const until = sheet === null ? corrections[0]!.recordedAt : addDay(sheet.next, 1);
  const productIds = corrections.map((row) => row.productId);
  const sold = soldRows(tx, productIds, corrections, until);
  const menuRows = setMenuRows(
    tx,
    sold
      .filter((row) => row.setMenuRole === "dish" && row.setMenuPart === null)
      .map((row) => row.saleId),
  );
  const correctives = correctiveRows(
    tx,
    sold.map((row) => row.saleId),
    productIds,
    menuRows.menus.map((row) => row.id),
  );
  const grosses = await missingGrosses(tx, [
    ...new Set([
      ...[...sold, ...correctives].filter((row) => row.lineGross === null).map((row) => row.saleId),
    ]),
  ]);
  const shares = setMenuShares(menuRows);
  const voidDays = await venueDaysAt(
    tx,
    sold.flatMap((row) => (row.voidedAt === null ? [] : [row.voidedAt])),
  );
  const ownersOf = new Map<string, Owner[]>();
  const lastSeq = corrections.reduce((most, row) => Math.max(most, row.recordingSeq), 0);
  for (const owner of await owners(tx, productIds, lastSeq)) {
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
    const key = `${row.rootId} ${row.productId ?? row.correctsLineId}`;
    const saleRows = correctivesOfSale.get(key);
    if (saleRows === undefined) correctivesOfSale.set(key, [row]);
    else saleRows.push(row);
  }
  const filed = (row: SoldRow | CorrectiveRow): Decimal =>
    row.lineGross === null ? grosses.get(row.lineId)! : rawCentsToDecimal(row.lineGross);

  return corrections.flatMap((correction) => {
    const rightRate = basisPointsToDecimal(correction.rate);
    const earlier = (ownersOf.get(correction.productId) ?? []).filter(
      (owner) => owner.recordingSeq < correction.recordingSeq,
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
    ) => ({
      period: periodLabel(root.ownDay, kind),
      mealDay: root.ownDay,
      invoice: { seriesCode: row.seriesCode, number: row.number },
      corrects,
      quantity: thousandthsToDecimal(quantity),
    });
    // Issue order: a sale's lines by its own day, a corrective's or a void's by the day it was
    // issued.
    const entries: {
      day: string;
      issuedAt: string;
      issueDay: string;
      row: SoldRow | CorrectiveRow;
      line: WrongVatRateLine | WrongVatRateHandCheck;
    }[] = [];
    const roots = new Map<string, SoldRow>();
    const menusShared = new Map<
      string,
      { saleId: string; setMenu: { name: string; price: Decimal | null } }
    >();
    for (const row of soldOf.get(correction.productId) ?? []) {
      if (
        row.ownDay < correction.startsOn ||
        row.ownDay > correction.recordedOn ||
        (row.voidedAt !== null && row.voidedAt <= correction.recordedAt)
      ) {
        continue;
      }
      const owned = (vatRate: number | null) =>
        vatRate !== correction.rate &&
        !earlier.some((owner) => matches(owner, row.ownDay, vatRate));
      const push = (line: WrongVatRateLine | WrongVatRateHandCheck) => {
        entries.push({
          day: row.ownDay,
          issuedAt: row.issuedAt,
          issueDay: row.issueDay,
          row,
          line,
        });
        roots.set(row.saleId, row);
        if (row.voidedAt !== null) {
          const voidDay = voidDays.get(row.voidedAt)!;
          entries.push({
            day: voidDay,
            issuedAt: row.voidedAt,
            issueDay: voidDay,
            row,
            line: voidOf(line),
          });
        }
      };
      const price = filed(row);
      if (!isZeroDecimal(price) && owned(row.vatRate)) {
        push({
          ...about(row, row, null, row.quantity),
          rateCharged: basisPointsToDecimal(row.vatRate),
          ...figures(price, subtractDecimal(price, rawCentsToDecimal(row.lineTotal))),
        });
      }
      for (const share of shares.get(row.lineId) ?? []) {
        if (!owned(share.vatRate)) continue;
        const head = about(row, row, null, share.quantity);
        const setMenu = { name: share.name, price: share.price };
        if (share.share === null) {
          push({
            ...head,
            rateCharged: share.vatRate === null ? null : basisPointsToDecimal(share.vatRate),
            ...UNWORKED,
            setMenu,
          });
        } else if (isZeroDecimal(share.share)) {
          continue;
        } else {
          const rate = basisPointsToDecimal(share.vatRate!);
          push({
            ...head,
            rateCharged: rate,
            ...figures(share.share, subtractDecimal(share.share, baseFromGross(share.share, rate))),
            setMenu: { name: share.name, price: share.price! },
          });
        }
        for (const id of share.menuRowIds) {
          menusShared.set(`${row.saleId} ${id}`, { saleId: row.saleId, setMenu });
        }
      }
    }
    for (const root of roots.values()) {
      for (const row of correctivesOfSale.get(`${root.saleId} ${correction.productId}`) ?? []) {
        const price = filed(row);
        if (row.vatRate === correction.rate || isZeroDecimal(price)) continue;
        entries.push({
          day: row.issueDay,
          issuedAt: row.issuedAt,
          issueDay: row.issueDay,
          row,
          line: {
            ...about(
              root,
              row,
              { seriesCode: row.correctsSeriesCode, number: row.correctsNumber },
              row.quantity,
            ),
            rateCharged: basisPointsToDecimal(row.vatRate),
            ...figures(price, subtractDecimal(price, rawCentsToDecimal(row.lineTotal))),
          },
        });
      }
    }
    for (const [key, { saleId, setMenu }] of menusShared) {
      const root = roots.get(saleId)!;
      for (const row of correctivesOfSale.get(key) ?? []) {
        entries.push({
          day: row.issueDay,
          issuedAt: row.issuedAt,
          issueDay: row.issueDay,
          row,
          line: {
            ...about(
              root,
              row,
              { seriesCode: row.correctsSeriesCode, number: row.correctsNumber },
              row.quantity,
            ),
            rateCharged: basisPointsToDecimal(row.vatRate),
            ...UNWORKED,
            setMenu,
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
    const listed = entries.filter((entry) =>
      sheet === null ? entry.issuedAt <= correction.recordedAt : entry.issueDay < sheet.next,
    );
    const figured = (line: WrongVatRateLine | WrongVatRateHandCheck): line is WrongVatRateLine =>
      line.priceCharged !== null;
    const overpaid =
      compareDecimal(
        sumFigures(listed.map((entry) => entry.line).filter(figured)).difference,
        ZERO,
      ) < 0;
    const signed = (line: WrongVatRateLine | WrongVatRateHandCheck) =>
      overpaid && figured(line) ? { ...line, difference: negateDecimal(line.difference) } : line;
    const recordedInSheet = sheet === null || correction.recordedOn >= sheet.first;
    const lines = listed
      .filter((entry) => recordedInSheet && entry.issuedAt <= correction.recordedAt)
      .map((entry) => signed(entry.line));
    const found =
      sheet === null
        ? []
        : listed
            .filter(
              (entry) =>
                entry.issuedAt > correction.recordedAt &&
                (recordedInSheet || entry.issueDay >= sheet.first),
            )
            .map((entry) => signed(entry.line));
    if (!recordedInSheet && found.length === 0) return [];
    const byPeriod = (shown: typeof lines): WrongVatRatePeriod[] => {
      const periods = new Map<string, typeof lines>();
      for (const line of shown) {
        const periodLines = periods.get(line.period);
        if (periodLines === undefined) periods.set(line.period, [line]);
        else periodLines.push(line);
      }
      return [...periods].map(([period, periodLines]) => ({
        period,
        lines: periodLines,
        totals: sumFigures(periodLines.filter(figured)),
      }));
    };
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
      ratesCharged: [
        ...new Set(
          [...lines, ...found].flatMap((line) =>
            line.rateCharged === null ? [] : [line.rateCharged],
          ),
        ),
      ].sort((a, b) => compareDecimal(a, b)),
      periods: byPeriod(lines),
      totals: sumFigures(lines.filter(figured)),
      found: byPeriod(found),
      direction: overpaid ? ("overpaid" as const) : ("short" as const),
    };
  });
}
