import { baseFromGross, EACH_UNIT } from "@waitron/menu";
import {
  addDecimal,
  compareDecimal,
  decimal,
  divideDecimal,
  isZeroDecimal,
  multiplyDecimal,
  readableQuantity,
  resolveSnapshotText,
  subtractDecimal,
  sumDecimals,
  type Decimal,
} from "@waitron/shared";
import {
  quantityForDisplay,
  soldGross,
  type ReceiptAdjustment,
  type TillSaleLine,
} from "./receipt-lines.js";

/** An amount as printed, with the unit it is in; no unit for a count. */
export interface QuantityText {
  amount: string;
  unit: string | null;
}

export const NO_QUANTITY: QuantityText = { amount: "", unit: null };

/** A quantity in a column of its own: `2`, `0,35 kg`, or nothing for an empty amount. */
export function columnText({ amount, unit }: QuantityText): string {
  return unit === null ? amount : `${amount} ${unit}`;
}

export type FiledLine = TillSaleLine & { net: NonNullable<TillSaleLine["net"]> };

export function isFiled(line: TillSaleLine): line is FiledLine {
  return line.net !== undefined;
}

const ZERO = decimal("0.00");
const ONE = decimal("1");

/** A line's price, amount and discount before VAT; `discount` is "0.00" when nothing is taken off
 *  before VAT. Each line comes to its filed base exactly: amount − discount = `net.base`. */
export interface BeforeVatFigures {
  price: Decimal;
  amount: Decimal;
  discount: Decimal;
}

export interface FiguredLine {
  line: FiledLine;
  figures: BeforeVatFigures;
}

export function beforeVatFigures(line: FiledLine): BeforeVatFigures {
  const net = line.net;
  const filed = { price: decimal(net.unitPrice), amount: decimal(net.base), discount: ZERO };
  if (line.listGross === undefined) return filed;
  if (line.listUnitPriceGross === undefined && line.keepsUnitPrice !== true) return filed;
  const rate = decimal(net.rate);
  const amount = baseFromGross(decimal(line.listGross), rate);
  const discount = subtractDecimal(amount, filed.amount);
  if (compareDecimal(discount, ZERO) < 0) return filed;
  const price =
    line.listUnitPriceGross === undefined
      ? filed.price
      : baseFromGross(decimal(line.listUnitPriceGross), rate);
  return { price, amount, discount };
}

export interface GroupDiscount {
  /** The lines' `net.rate`, as filed. */
  rate: string;
  /** What the row takes off at this rate, before VAT; never zero. */
  amount: Decimal;
  /** Zero filed gross at this rate. An unnamed row also needs one full adjustment for its loss. */
  comp: boolean;
  /** The adjustment that names the row. If absent, `comp` chooses the full or plain discount label. */
  named: ReceiptAdjustment | null;
}

export interface FiguredGroup {
  /** The group's position in `groupByParent(result.lines)`. */
  at: number;
  /** `dish.dishFamily` when set, else the dish's own index in `result.lines`. */
  family: number;
  lines: readonly FiguredLine[];
}

export interface InvoiceDiscounts {
  /** Own rows to print under a group, keyed by `FiguredGroup.at`. */
  under: ReadonlyMap<number, GroupDiscount[]>;
  /** One row per rate, in the order rates first appear in `groups`; never zero. */
  atEnd: GroupDiscount[];
  /** The bill adjustment whose words name every row of the bill's share, `atEnd`'s `named`. */
  billNamed: ReceiptAdjustment | null;
}

/** A dish family's own discount prints under the family; what the bill took off prints once per
 *  rate at the end. Per family and rate: own + bill share = the lines' discounts, so the table still
 *  comes to the filed bases. `groups` holds the invoice's groups whose lines all have `net`;
 *  `invoiceLines` every line of the invoice, a divided set menu's heading with its adjustments. */
export function invoiceDiscounts(
  groups: readonly FiguredGroup[],
  billAdjustments: readonly ReceiptAdjustment[],
  invoiceLines: readonly TillSaleLine[] = groups.flatMap(({ lines }) =>
    lines.map(({ line }) => line),
  ),
): InvoiceDiscounts {
  const families = new Map<number, FiguredGroup[]>();
  for (const group of groups) {
    const members = families.get(group.family);
    if (members === undefined) families.set(group.family, [group]);
    else members.push(group);
  }
  const hasBill = billAdjustments.length > 0;
  const under = new Map<number, GroupDiscount[]>();
  const billShares: { rate: string; amount: Decimal }[] = [];
  let sharedFreeItem = invoiceLines.some(isChargedFreeLine);
  for (const members of families.values()) {
    const lines = members.flatMap((group) => group.lines);
    const ownEntries = lines.flatMap(({ line }) => line.adjustments ?? []);
    const lostVersusOwn = compareDecimal(lost(lines), sumDecimals(ownEntries.map(amountOf)));
    if (ownEntries.length > 0 && lostVersusOwn < 0) sharedFreeItem = true;
    // Lines lose their own adjustment plus any share of a bill adjustment; a loss that differs
    // means a free item's share of the price paid moved part of it, and the words would not fit.
    const nameable =
      ownEntries.length === 1 && (hasBill ? lostVersusOwn >= 0 : lostVersusOwn === 0);
    const singleFull = singleFullAdjustment(ownEntries);
    const wholeFamilyComp = singleFull && lostVersusOwn === 0;
    const byRate = discountsByRate(lines);
    const oneRate = byRate.length === 1;
    const oneRateAndNoShare = oneRate && !lines.some(({ line }) => isChargedFreeLine(line));
    const home =
      members.find((group) =>
        group.lines.some(({ line }) => (line.adjustments ?? []).length > 0),
      ) ?? members[0]!;
    for (const entry of byRate) {
      const ownAmount =
        !hasBill || (ownEntries.length > 0 && !oneRate)
          ? entry.amount
          : ownEntries.length === 0
            ? ZERO
            : clamp(
                baseFromGross(
                  sumDecimals(ownEntries.map((own) => decimal(own.amount))),
                  decimal(entry.rate),
                ),
                entry.amount,
              );
      addByRate(billShares, entry.rate, subtractDecimal(entry.amount, ownAmount));
      if (isZeroDecimal(ownAmount)) continue;
      // A free item's price can be spread over the bill's rates, leaving each still charged.
      const fits = !singleFull || entry.comp || oneRateAndNoShare;
      const named = nameable && fits && (!hasBill || oneRate) ? ownEntries[0]! : null;
      const row: GroupDiscount = {
        rate: entry.rate,
        amount: ownAmount,
        comp:
          entry.comp &&
          (named !== null ||
            wholeFamilyComp ||
            fullAdjustmentAtRate(lines, entry.rate, lostVersusOwn === 0)),
        named,
      };
      const rows = under.get(home.at);
      if (rows === undefined) under.set(home.at, [row]);
      else rows.push(row);
    }
  }
  // A free item holding a share of the price paid moved part of every line's loss onto the others,
  // so the bill adjustment's words no longer describe what each rate's end row takes off.
  const billNamed = billAdjustments.length === 1 && !sharedFreeItem ? billAdjustments[0]! : null;
  const atEnd = firstRates(groups)
    .map((rate) => ({
      rate,
      amount: billShares.find((share) => sameRate(share.rate, rate))?.amount ?? ZERO,
      comp: false,
      named: billNamed,
    }))
    .filter((row) => !isZeroDecimal(row.amount));
  return { under, atEnd, billNamed };
}

function sameRate(left: string, right: string): boolean {
  return compareDecimal(decimal(left), decimal(right)) === 0;
}

function isFull({ kind, percentBp }: ReceiptAdjustment): boolean {
  return kind === "comp" || percentBp === 10000;
}

function singleFullAdjustment(entries: readonly ReceiptAdjustment[]): boolean {
  return entries.length === 1 && isFull(entries[0]!);
}

/** Made free, yet filing a share of the price paid (A445). */
function isChargedFreeLine(line: TillSaleLine): boolean {
  return compareDecimal(soldGross(line), ZERO) > 0 && (line.adjustments ?? []).some(isFull);
}

function fullAdjustmentAtRate(
  lines: readonly FiguredLine[],
  rate: string,
  ownCoversLoss: boolean,
): boolean {
  const atRate = lines.filter(({ line }) => sameRate(line.net.rate, rate));
  const [adjusted, other] = atRate.filter(({ line }) => (line.adjustments?.length ?? 0) > 0);
  const entries = adjusted?.line.adjustments ?? [];
  // A dish's comp can cover extras at other rates, so a matching amount alone cannot name its row.
  return (
    other === undefined &&
    singleFullAdjustment(entries) &&
    (ownCoversLoss || adjusted?.line.parentLineNo != null) &&
    compareDecimal(lost(atRate), amountOf(entries[0]!)) === 0
  );
}

function addByRate(
  totals: { rate: string; amount: Decimal }[],
  rate: string,
  amount: Decimal,
): void {
  const entry = totals.find((candidate) => sameRate(candidate.rate, rate));
  if (entry === undefined) totals.push({ rate, amount });
  else entry.amount = addDecimal(entry.amount, amount);
}

/** Every rate the lines carry, as first filed, in the order they first appear. */
function firstRates(groups: readonly FiguredGroup[]): string[] {
  const rates: string[] = [];
  for (const { line } of groups.flatMap((group) => group.lines)) {
    if (!rates.some((rate) => sameRate(rate, line.net.rate))) rates.push(line.net.rate);
  }
  return rates;
}

/** The lines' discounts added per rate, in the order the rates first appear; `comp` when every
 *  line at the rate files zero gross: a charged cent can have a base of zero. */
function discountsByRate(
  lines: readonly FiguredLine[],
): { rate: string; amount: Decimal; comp: boolean }[] {
  const byRate: { rate: string; amount: Decimal; comp: boolean }[] = [];
  for (const {
    line,
    figures: { discount },
  } of lines) {
    const zeroGross = isZeroDecimal(decimal(line.gross));
    const entry = byRate.find((candidate) => sameRate(candidate.rate, line.net.rate));
    if (entry === undefined)
      byRate.push({ rate: line.net.rate, amount: discount, comp: zeroGross });
    else {
      entry.amount = addDecimal(entry.amount, discount);
      entry.comp &&= zeroGross;
    }
  }
  return byRate;
}

/** What the lines' list prices lost, VAT included. */
function lost(lines: readonly FiguredLine[]): Decimal {
  return sumDecimals(
    lines.map(({ line }) =>
      subtractDecimal(decimal(line.listGross ?? line.gross), decimal(line.gross)),
    ),
  );
}

function amountOf({ amount }: ReceiptAdjustment): Decimal {
  return decimal(amount);
}

/** `value` kept between zero and `ceiling`. */
function clamp(value: Decimal, ceiling: Decimal): Decimal {
  if (compareDecimal(value, ZERO) < 0) return ZERO;
  return compareDecimal(value, ceiling) > 0 ? ceiling : value;
}

/** A count for the Each unit, a line with no unit, or an extra priced per portion (its portions);
 *  an amount and its unit for any other, one of Waitron's units read as `readableQuantity` says. */
export function quantityText(
  line: Pick<TillSaleLine, "quantity" | "unitName" | "hardwareUnit" | "soldInEach" | "net">,
  namesLocale: string,
  locale: string,
): QuantityText {
  if (line.net !== undefined) {
    const priceQuantity = decimal(line.net.priceQuantity);
    if (compareDecimal(priceQuantity, ONE) !== 0) {
      const quantity = decimal(line.quantity);
      const portions = divideDecimal(quantity, priceQuantity, 0);
      if (compareDecimal(multiplyDecimal(portions, priceQuantity), quantity) === 0)
        return { amount: portions, unit: null };
    }
  }
  const read = readableQuantity(line.quantity, line.hardwareUnit);
  if (read.unit !== null)
    return { amount: quantityForDisplay(read.quantity, locale), unit: read.unit };
  const unitName = line.unitName;
  const amount = quantityForDisplay(line.quantity, locale);
  if (unitName == null || line.soldInEach === true) return { amount, unit: null };
  // `soldInEach` marks a line whose recorded context says Each; any other line is judged by its names.
  const counted = isCountedInEach(unitName, line.quantity);
  return { amount, unit: counted ? null : resolveSnapshotText(unitName, namesLocale, namesLocale) };
}

/** Whether a saved line, judged by its unit's names, is a count of the Each unit. A venue's own unit
 *  can be named like Each and still hold fractions, so only a whole quantity is a count. */
export function isCountedInEach(
  unitName: Readonly<Record<string, string>>,
  quantity: string,
): boolean {
  return (
    Number.isInteger(Number(quantity)) &&
    Object.entries(unitName).every(
      ([language, text]) =>
        (EACH_UNIT.abbreviation as Record<string, string>)[language.split("-")[0]!] === text,
    )
  );
}
