import type { AreaVatRates } from "@waitron/country-packs";
import type { ClosedZoneConfirmation } from "@waitron/module";
import { and, asc, eq, inArray } from "drizzle-orm";
import {
  newId,
  orderDrafts,
  orderDraftLines,
  products,
  recordActivity,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";
import { holds, readPersonAuthority } from "@waitron/identity";
import {
  classifyLine,
  customItemProduct,
  grossBasketWithOptions,
  loadClassification,
  readInvoiceLocales,
  readVenueVatRates,
  UNCHOSEN_KEY,
} from "@waitron/menu";
import {
  AppError,
  addDecimal,
  centsToDecimal,
  decimal,
  decimalToCents,
  type Decimal,
  isUuid,
  stringToBasisPoints,
  stringToThousandths,
  type Dining,
} from "@waitron/shared";
import { invalid, MONEY } from "./bill-allocation.js";
import { closedZoneRefusal } from "./closed-zone-refusal.js";
import { requireMakeAtStation } from "./dead-ends.js";
import { VENUE_SERVICE } from "./modules.js";
import { screenNote } from "./screen-note.js";
import type { priceOrderLines } from "./working-order-pricing.js";
import "./errors.js";

/** A line for an item not on the menu: the till's typed name, VAT-inclusive price and, taken
 * away, VAT rate in basis points. `makeAt` absent or null sends it nowhere. */
export interface CustomOrderLine {
  custom: { name: string; unitPriceGross: string; takeawayRateBp: number | null };
  quantity: string;
  makeAt?: string | null;
  note?: string;
}

/** Answers the approver's person id, or null when the operator holds `order.custom_item`. */
export interface CustomItemConfirmation {
  confirm(tx: Transaction): Promise<string | null>;
}

/** What lets {@link priceOrderLines} take a new custom line: the order's own way of selling. */
export interface CustomItems {
  dining: Dining;
  confirmation: CustomItemConfirmation;
}

/** The custom lines a basket added, by their first portion's id, for the activity log. */
export interface CustomLinesAdded {
  authorizedBy: string | null;
  lines: { lineId: string; unitPriceGross: string }[];
}

type Priced = Awaited<ReturnType<typeof priceOrderLines>>;

/** What a basket holding custom lines has read, so pricing its menu lines does not read it again. */
export interface CustomBasketReads {
  context: Awaited<ReturnType<typeof VENUE_SERVICE.resolveZoneContext>>;
  invoiceLocales: string[];
  /** The custom lines' products, classified with the menu lines'. */
  productIds: readonly string[];
}

const NAME_LIMIT = 60;
// Line breaks and other control characters would reach kitchen and receipt printers.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const WHOLE_QUANTITY = /^[1-9]\d{0,5}(?:\.0{1,3})?$/;
const REFUSED_ON_CUSTOM = [
  "menuItemId",
  "productId",
  "extras",
  "options",
  "courseId",
  "variantId",
  "menuVersionId",
  "frozenOptions",
  "frozenExtras",
];

/** Confirms by the operator's own `order.custom_item`; no supervisor's PIN is read. */
export function operatorCustomItemConfirmation(personId: string): CustomItemConfirmation {
  return {
    async confirm(tx) {
      if (holds(await readPersonAuthority(tx, personId), "order.custom_item")) return null;
      throw new AppError("authorization.not_permitted", { permission: "order.custom_item" });
    },
  };
}

export function isCustomLine<L extends object>(line: L | CustomOrderLine): line is CustomOrderLine {
  return Object.hasOwn(line, "custom");
}

/** Only the box may supply an approved price. A JSON request cannot set a symbol. */
export const STORED_CUSTOM = Symbol("storedCustom");

export interface StoredCustomRise {
  courseId?: string;
  [STORED_CUSTOM]: { productId: string; name: string; unitPriceGross: Decimal };
  quantity: string;
  makeAt: string | null;
  note: string | null;
}

export function isStoredCustomRise(line: object): line is StoredCustomRise {
  return Object.hasOwn(line, STORED_CUSTOM);
}

const pricedAsCustom = (line: object): boolean => isCustomLine(line) || isStoredCustomRise(line);

/** A stored custom line sent back on a save: only what the till may change on it. */
export interface StoredCustomOrderLine {
  workingOrderLineId: string;
  custom: true;
  quantity: string;
  makeAt?: string | null;
  note?: string;
}

const STORED_CUSTOM_KEYS = new Set(["workingOrderLineId", "custom", "quantity", "makeAt", "note"]);

/** Whether a till's line has a new custom line's shape: `custom` holding its name and price. */
export function isNewCustomShape(line: object): line is CustomOrderLine {
  const custom = (line as { custom?: unknown }).custom;
  return typeof custom === "object" && custom !== null && !Array.isArray(custom);
}

/** Refuses `{ field: "quantity" }` a custom line's quantity that is not a whole number of portions. */
export function assertCustomQuantity(quantity: unknown): asserts quantity is string {
  if (typeof quantity !== "string" || !WHOLE_QUANTITY.test(quantity)) throw invalid("quantity");
}

export function isStoredCustomLine(line: object): line is StoredCustomOrderLine {
  return (line as { custom?: unknown }).custom === true;
}

/** Refuses `{ field: "lines" }` a stored custom line carrying anything the till may not change. */
export function assertStoredCustomShape(line: StoredCustomOrderLine): void {
  if (
    Object.keys(line).some((key) => !STORED_CUSTOM_KEYS.has(key)) ||
    Object.getOwnPropertySymbols(line).length > 0
  )
    throw invalid("lines");
}

interface ScreenedLine {
  courseId?: string;
  name: string;
  cents: number;
  quantity: string;
  makeAt: string | null;
  note: string | null;
  takeawayRateBp: number | null;
  /** A stored line's own hidden product. */
  productId?: string;
}

export function screenCustomLine(
  line: Record<string | symbol, unknown>,
  dining: Dining,
  purpose: "pricing" | "routing" = "pricing",
): ScreenedLine {
  if (REFUSED_ON_CUSTOM.some((key) => Object.hasOwn(line, key))) throw invalid("lines");
  // A symbol here is a set-menu folder's mark, which a custom line cannot carry.
  if (Object.getOwnPropertySymbols(line).length > 0) throw invalid("lines");
  const custom = line.custom;
  if (typeof custom !== "object" || custom === null || Array.isArray(custom))
    throw invalid("lines");
  const { name, unitPriceGross, takeawayRateBp } = custom as Record<string, unknown>;
  if (typeof name !== "string" || CONTROL.test(name)) throw invalid("name");
  const collapsed = name.replace(/ {2,}/g, " ").trim();
  if (collapsed.length === 0 || [...collapsed].length > NAME_LIMIT) throw invalid("name");
  if (typeof unitPriceGross !== "string" || !MONEY.test(unitPriceGross)) {
    throw invalid("unitPriceGross");
  }
  const cents = decimalToCents(decimal(unitPriceGross));
  if (cents <= 0) throw invalid("unitPriceGross");
  assertCustomQuantity(line.quantity);
  const makeAt = line.makeAt ?? null;
  if (makeAt !== null && (typeof makeAt !== "string" || !isUuid(makeAt))) throw invalid("makeAt");
  const rateWanted = dining === "takeaway" && !(purpose === "routing" && takeawayRateBp === null);
  if (
    rateWanted
      ? typeof takeawayRateBp !== "number" || !Number.isInteger(takeawayRateBp)
      : takeawayRateBp !== null
  )
    throw invalid("takeawayRateBp");
  return {
    name: collapsed,
    cents,
    quantity: String(stringToThousandths(line.quantity) / 1000),
    makeAt: makeAt === null ? null : makeAt.toLowerCase(),
    note: screenNote(line.note),
    takeawayRateBp: takeawayRateBp as number | null,
  };
}

/**
 * Prices a basket holding custom lines: the menu lines through `priceMenu`, each custom line on the
 * hidden product of its rate, merged back in the order the till sent them. Answers undefined for a
 * basket with no custom line. Without `customItems`, a custom line is refused `{ field: "lines" }`.
 */
export async function priceCustomBasket<L extends object>(
  tx: Transaction,
  basket: readonly (L | CustomOrderLine | StoredCustomRise)[],
  customItems: CustomItems | undefined,
  zone: {
    workingOrderId: string;
    zoneId?: string;
    at: Date;
    periodCheck: "added" | "quote" | "none";
    zoneConfirmation?: ClosedZoneConfirmation;
  },
  priceMenu: (menuLines: L[], reads: CustomBasketReads) => Promise<Priced>,
): Promise<Priced | undefined> {
  if (!basket.some(pricedAsCustom)) return undefined;
  const fresh = basket.some(isCustomLine);
  if (fresh && customItems === undefined) throw invalid("lines");
  const screened = basket.map((line): ScreenedLine | undefined => {
    if (isCustomLine(line))
      return screenCustomLine(
        line as unknown as Record<string | symbol, unknown>,
        customItems!.dining,
      );
    if (!isStoredCustomRise(line)) return undefined;
    const stored = line[STORED_CUSTOM];
    return {
      name: stored.name,
      courseId: line.courseId,
      cents: decimalToCents(stored.unitPriceGross),
      quantity: String(stringToThousandths(line.quantity) / 1000),
      makeAt: line.makeAt,
      note: line.note ?? null,
      takeawayRateBp: null,
      productId: stored.productId,
    };
  });
  // Any station that exists is kept, active or not: an inactive one routes the line normally.
  await requireMakeAtStation(
    tx,
    screened.flatMap((line) =>
      line?.makeAt == null || line.productId !== undefined ? [] : [line.makeAt],
    ),
    "existing",
  );
  if (zone.zoneId === undefined)
    throw new AppError("order.service_context_missing", { workingOrderId: zone.workingOrderId });
  const context = await VENUE_SERVICE.resolveZoneContext(tx, zone.zoneId);
  // Table rounds take only custom items already approved on the draft.
  if (fresh && context.serviceMode === "table_tab") throw invalid("lines");
  const authorizedBy = fresh ? await customItems!.confirmation.confirm(tx) : null;
  const productOf = new Map<number | null, string>();
  let areaRates: AreaVatRates | undefined;
  for (const line of screened) {
    if (line === undefined || line.productId !== undefined || productOf.has(line.takeawayRateBp))
      continue;
    if (line.takeawayRateBp !== null) areaRates ??= await readVenueVatRates(tx);
    productOf.set(line.takeawayRateBp, await customItemProduct(tx, line.takeawayRateBp, areaRates));
  }
  const productIdOf = (line: ScreenedLine) => line.productId ?? productOf.get(line.takeawayRateBp)!;
  const customs = screened.flatMap((line) => (line === undefined ? [] : [line]));
  const productIds = [...new Set(customs.map(productIdOf))];
  const menuLines = basket.filter((line): line is L => !pricedAsCustom(line));
  // With menu lines, pricing them asks about the closed zone for the whole basket.
  if (menuLines.length === 0 && zone.periodCheck === "added") {
    const refused = await closedZoneRefusal(tx, context.zoneId, zone.at, zone.zoneConfirmation);
    if (refused !== undefined) throw refused;
  }
  const invoiceLocales = await readInvoiceLocales(tx);
  const menu = await priceMenu(menuLines, { context, invoiceLocales, productIds });
  const classification = menu.classification ?? (await loadClassification(tx, productIds));
  const gross = grossBasketWithOptions(
    customs.map((line) => ({
      product: {
        name: line.name,
        descriptions: Object.fromEntries(invoiceLocales.map((locale) => [locale, line.name])),
        unit: { staffName: "", staffAbbreviation: "", name: {}, precision: 0, abbreviation: {} },
        unitPrice: centsToDecimal(line.cents),
        vatRates: [],
        category: null,
      },
      quantity: line.quantity,
      options: [],
    })),
  ).lines.map((line) => ({ ...line, unitName: null, unitPrecision: 0 }));
  const parts = customs.map((line, index) => {
    const id = newId();
    const productId = productIdOf(line);
    const lineClassification = classifyLine(classification, productId);
    return {
      gross: gross[index]!,
      row: {
        id,
        workingOrderId: zone.workingOrderId,
        lineNo: 0,
        parentLineId: null,
        productId,
        name: line.name,
        descriptions: gross[index]!.descriptions,
        optionSnapshots: [],
        unitName: null,
        unitPrecision: 0,
        countAsPortions: true,
        quantity: stringToThousandths(line.quantity),
        unitPriceGross: line.cents,
        aLaCarteUnitPrice: line.cents,
        countsAsCourseId: null,
        lineTotal: decimalToCents(gross[index]!.lineGross),
        category: null,
        courseId: line.courseId ?? null,
        note: line.note,
        makeAtStationId: line.makeAt,
        extraListId: null,
        variantName: null,
        variantDescriptions: null,
        variantKitchenName: null,
        kitchenName: null,
        classification: lineClassification,
      },
      identity: { id, productId, classification: lineClassification, listUnitGross: null },
      context: { workingOrderLineId: id, menuItemId: "", custom: true as const },
    };
  });
  // Only a new custom line is recorded as added: a stored one's units were approved with it.
  const added = parts.filter((_, index) => customs[index]!.productId === undefined);
  return {
    ...mergeInBasketOrder(basket.map(pricedAsCustom), menu, parts),
    ...(fresh
      ? {
          custom: {
            authorizedBy,
            lines: added.map(({ row }) => ({
              lineId: row.id,
              unitPriceGross: centsToDecimal(row.unitPriceGross),
            })),
          },
        }
      : {}),
  };
}

type Part = {
  gross: Priced["gross"]["lines"][number];
  row: Priced["lineRows"][number];
  identity: Priced["identities"][number];
  context: Priced["lineContexts"][number];
};

/** The menu lines' rows, each dish with its extras, and the custom rows, in `custom`'s order,
 * numbered from 1. */
function mergeInBasketOrder(
  custom: readonly boolean[],
  menu: Priced,
  parts: readonly Part[],
): Omit<Priced, "custom"> {
  const dishes: number[][] = [];
  menu.lineRows.forEach((row, index) => {
    if (row.parentLineId == null) dishes.push([index]);
    else dishes.at(-1)!.push(index);
  });
  const merged: (Part & { portionable: boolean; menuLineNo?: number })[] = [];
  let nextDish = 0;
  let nextPart = 0;
  for (const isCustom of custom) {
    if (isCustom) {
      merged.push({ ...parts[nextPart++]!, portionable: true });
      continue;
    }
    for (const index of dishes[nextDish++]!) {
      merged.push({
        gross: menu.gross.lines[index]!,
        row: menu.lineRows[index]!,
        identity: menu.identities[index]!,
        context: menu.lineContexts[index]!,
        portionable: menu.portionable[index]!,
        menuLineNo: menu.gross.lines[index]!.lineNo,
      });
    }
  }
  const renumbered = new Map(
    merged.flatMap((part, index) =>
      part.menuLineNo === undefined ? [] : [[part.menuLineNo, index + 1] as const],
    ),
  );
  const lines = merged.map(({ gross }, index) => ({
    ...gross,
    lineNo: index + 1,
    parentLineNo: gross.parentLineNo == null ? null : renumbered.get(gross.parentLineNo)!,
  }));
  return {
    lineRows: merged.map(({ row }, index) => ({ ...row, lineNo: index + 1 })),
    portionable: merged.map(({ portionable }) => portionable),
    gross: {
      lines,
      total: parts.reduce(
        (total, part) => addDecimal(total, part.gross.lineGross),
        menu.gross.total,
      ),
    },
    identities: merged.map(({ identity }) => identity),
    lineContexts: merged.map(({ context }) => context),
    offers: menu.offers,
    setMenuLinks: menu.setMenuLinks,
  };
}

/** One activity entry per custom line, the operator as its person; never the typed name. */
export async function recordCustomLinesAdded(
  tx: Transaction,
  workingOrderId: string,
  operatorId: string | null,
  added: CustomLinesAdded | undefined,
): Promise<void> {
  for (const line of added?.lines ?? []) {
    await recordActivity(tx, {
      kind: "order.custom_item_added",
      subjectId: workingOrderId,
      personId: operatorId,
      data: { ...line, authorizedBy: added!.authorizedBy },
    });
  }
}

/** A takeaway rate staff chose, in basis points, for a custom line, sent with a switch to takeaway. */
export interface CustomItemRate {
  lineId: string;
  takeawayRateBp: number;
}

/** `customItemRates` from a request body: absent is none; anything but a list of
 * `{ lineId, takeawayRateBp }` with a uuid and a whole number is refused `{ field: "customItemRates" }`. */
export function requireCustomItemRates(value: unknown): CustomItemRate[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw invalid("customItemRates");
  return value.map((entry: unknown) => {
    if (typeof entry !== "object" || entry === null || Object.keys(entry).length !== 2)
      throw invalid("customItemRates");
    const { lineId, takeawayRateBp } = entry as Record<string, unknown>;
    if (typeof lineId !== "string" || !isUuid(lineId) || !Number.isSafeInteger(takeawayRateBp))
      throw invalid("customItemRates");
    return { lineId, takeawayRateBp: takeawayRateBp as number };
  });
}

function draftCustomRates(tx: Transaction, billId: string) {
  return tx
    .select({
      id: orderDraftLines.id,
      customItemKey: products.customItemKey,
      name: orderDraftLines.customName,
      price: orderDraftLines.customPrice,
    })
    .from(orderDrafts)
    .innerJoin(orderDraftLines, eq(orderDraftLines.draftId, orderDrafts.id))
    .innerJoin(products, eq(products.id, orderDraftLines.customProductId))
    .where(and(eq(orderDrafts.billId, billId), eq(orderDrafts.state, "open")))
    .orderBy(asc(orderDraftLines.position), asc(orderDraftLines.id));
}

/** Stored items first, then the open draft. */
export async function unchosenCustomLines(tx: Transaction, workingOrderId: string) {
  const rows = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .innerJoin(products, eq(products.id, workingOrderLines.productId))
    .where(
      and(
        eq(workingOrderLines.workingOrderId, workingOrderId),
        eq(products.customItemKey, UNCHOSEN_KEY),
      ),
    )
    .orderBy(asc(workingOrderLines.lineNo));
  const draft = await draftCustomRates(tx, workingOrderId);
  const draftItems = draft
    .filter((row) => row.customItemKey === UNCHOSEN_KEY)
    .map((row) => ({
      lineId: row.id,
      displayName: row.name!,
      price: centsToDecimal(row.price!),
    }));
  return {
    lineIds: [...rows.map((row) => row.id), ...draftItems.map((item) => item.lineId)],
    ...(draftItems.length && { draftItems }),
  };
}

/**
 * Checks the takeaway rates chosen for the order's custom lines and answers the lines still to move,
 * by rate. A line already on its rate passes; a menu line, another order's line, a line on another
 * rate, a rate the area does not offer, a line named twice, or the portions of one item given
 * different rates is refused `{ field: "customItemRates" }`.
 */
export async function checkCustomItemRates(
  tx: Transaction,
  workingOrderId: string,
  rates: readonly CustomItemRate[],
  areaRates?: AreaVatRates,
): Promise<Map<number, string[]>> {
  const toMove = new Map<number, string[]>();
  if (rates.length === 0) return toMove;
  const ids = rates.map((rate) => rate.lineId);
  if (new Set(ids).size !== ids.length) throw invalid("customItemRates");
  const rows = await tx
    .select({
      id: workingOrderLines.id,
      workingOrderId: workingOrderLines.workingOrderId,
      cohortId: workingOrderLines.cohortId,
      customItemKey: products.customItemKey,
    })
    .from(workingOrderLines)
    .innerJoin(products, eq(products.id, workingOrderLines.productId))
    .where(inArray(workingOrderLines.id, ids));
  const own = new Map(
    rows.flatMap((row) => (row.workingOrderId === workingOrderId ? [[row.id, row]] : [])),
  );
  if (own.size < ids.length) {
    for (const row of await draftCustomRates(tx, workingOrderId))
      own.set(row.id, { ...row, workingOrderId, cohortId: null });
  }
  const { pickable } = areaRates ?? (await readVenueVatRates(tx));
  const offered = new Set(pickable.map((rate) => stringToBasisPoints(rate)));
  const cohortRates = new Map<string, number>();
  for (const { lineId, takeawayRateBp } of rates) {
    const row = own.get(lineId);
    const key = row?.customItemKey;
    if (!offered.has(takeawayRateBp) || (key !== UNCHOSEN_KEY && key !== String(takeawayRateBp)))
      throw invalid("customItemRates");
    if (row!.cohortId !== null) {
      if ((cohortRates.get(row!.cohortId) ?? takeawayRateBp) !== takeawayRateBp)
        throw invalid("customItemRates");
      cohortRates.set(row!.cohortId, takeawayRateBp);
    }
    if (key === UNCHOSEN_KEY)
      toMove.set(takeawayRateBp, [...(toMove.get(takeawayRateBp) ?? []), lineId]);
  }
  return toMove;
}

/**
 * Puts each named custom line of the order on the hidden product of the takeaway rate chosen for
 * it, changing only its product and no revision, once {@link checkCustomItemRates} passes.
 */
export async function chooseCustomItemRates(
  tx: Transaction,
  workingOrderId: string,
  rates: readonly CustomItemRate[],
): Promise<void> {
  if (rates.length === 0) return;
  const areaRates = await readVenueVatRates(tx);
  const changes = await checkCustomItemRates(tx, workingOrderId, rates, areaRates);
  const draftIds = new Set((await draftCustomRates(tx, workingOrderId)).map((row) => row.id));
  for (const [rate, lineIds] of changes) {
    const productId = await customItemProduct(tx, rate, areaRates);
    const draft = lineIds.filter((id) => draftIds.has(id));
    const stored = lineIds.filter((id) => !draftIds.has(id));
    if (draft.length)
      await tx
        .update(orderDraftLines)
        .set({ customProductId: productId })
        .where(inArray(orderDraftLines.id, draft));
    if (stored.length)
      await tx
        .update(workingOrderLines)
        .set({ productId })
        .where(inArray(workingOrderLines.id, stored));
  }
}
