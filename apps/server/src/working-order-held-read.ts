import { staffOpenOrder } from "./working-order-edit-state.js";
import { isUnansweredCopy } from "./copied-bill-mark.js";
import "./errors.js";
import {
  persons,
  workingOrders,
  workingOrderLines,
  readOrderPlaces,
  billSetMenuCopies,
  sales,
  products,
  type Transaction,
} from "@waitron/db";
import {
  productDeclarationValues,
  extraDeclarationValues,
  readOfferedModifiers,
  readPublishedDeclarations,
} from "@waitron/menu";
import type { ServiceMode, KitchenNoteSnapshot } from "@waitron/module";
import {
  type KitchenSignal,
  type Dining,
  type BillSetMenuState,
  type ServedSetMenuCopy,
  type HardwareUnit,
  type OptionSnapshot,
  type OfferedOptionsList,
  type ProductAllergens,
  type DietaryLabel,
  rawCentsToDecimal,
  AppError,
  partyTablesName,
  thousandthsToDecimal,
  centsToDecimal,
  type PendingDiscountView,
  perDishExtraPicks,
} from "@waitron/shared";
import { eq, and, inArray, isNull, type SQL, exists, or, ne } from "drizzle-orm";
import { type OrderEditAuthority, readBillEditState } from "./bill-editing.js";
import { outstandingOf } from "./bill-payment-money.js";
import { readPaymentsByBill } from "./bill-payment-rows.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
import { readFormerNumbers } from "./former-numbers.js";
import { keptCancelledDishIds } from "./kept-cancelled-dishes.js";
import { VENUE_SERVICE } from "./modules.js";
import { type DiningChoice, readOrderDinings } from "./order-dining.js";
import { readOrderKitchenNotes } from "./order-kitchen-note.js";
import { type OrderPreviewItem, readOrderPreviewItems } from "./order-preview.js";
import { type OrderStateCounts, readOrderProgress } from "./order-state-counts.js";
import {
  type PartyBill,
  type BillInvoiceDelivery,
  storedBillRecipient,
  billInvoiceDelivery,
} from "./parties.js";
import { readBillsSetMenus } from "./set-menu-bill.js";
import { readReopenedAway } from "./reopened-bill-read.js";
import { readReopenedChoices } from "./reopened-choices.js";
import { INVOICE_CHOICE_SELECT } from "./working-order-invoice.js";
import { soldProduct } from "./stored-order-lines.js";
import { readBillKitchen, type CounterPreparationTiming } from "./table-signals.js";
import { paysAfterSending, type WorkingOrderDeps } from "./working-order-context.js";
import { optional } from "./working-order-station-queue.js";
import { heldTotalCents, readPendingOff } from "./bill-discounts-off-sql.js";

/** One row of the held-orders list the counter shows to retrieve a parked order. */
export interface HeldOrderSummary {
  unplaced?: true;
  /** A paid bill reopened after its table finished: at no table, and no Counter order. */
  reopenedAway?: true;
  items: OrderPreviewItem[];
  id: string;
  orderNumber: number;
  /** The typed name of an order without a party. */
  label: string | null;
  tableLabel?: string;
  counter?: true;
  counts: OrderStateCounts;
  /** The GROSS lines less the held discounts; the filed `sale_lines.line_total` is net. */
  total: string;
  /** `total` less the money the bill has received. */
  outstanding: string;
  /** A payment is pending or received on the bill, one given back in full included. */
  hasPayments: boolean;
  /** The bill's own dishes ready at a station, and its long wait. */
  signals: KitchenSignal[];
  /** {@link readFormerNumbers}; absent when there are none. */
  formerNumbers?: number[];
  /** Null for a counter order; a party's bill is listed here too. */
  partyId: string | null;
  /** The number the bill holds at its table; null for a counter order, or a fault in Waitron. */
  billNumber: number | null;
  /** The name staff gave the bill at its table; null for a counter order or an unnamed bill. */
  billName: string | null;
  openedAt: string;
  parkedAt?: string;
  parkedBy?: string;
  sentAt: string | null;
  preparationTiming?: CounterPreparationTiming;
  readyAt: string | null;
  /** The service zone the order is recorded in; null for one with none. */
  zoneId: string | null;
}
/** A retrieved order with the stored commercial snapshot needed to rebuild its basket. */
export interface HeldOrder {
  unplaced?: true;
  id: string;
  serviceMode: ServiceMode | null;
  /** The service zone the order is recorded in; null for one with none. */
  zoneId: string | null;
  expectedEdit: OrderEditAuthority["expectedEdit"];
  kitchenNote: KitchenNoteSnapshot;
  orderNumber: number;
  label: string | null;
  billName?: string;
  /** What an edit of this copy sends back, so a save from a copy since changed is refused. */
  revision: number;
  /** The GROSS lines less the held discounts, read with `revision`. */
  total: string;
  /** The receipt language staff chose for the order; absent while the venue's own applies. */
  receiptLanguage?: string;
  /** `F1` for a full invoice: chosen for the order, or, once reopened, what its invoice now is. */
  invoiceType: "F1" | "F2";
  /** The customer a full invoice names; absent on a simplified invoice or one without a customer. */
  recipient?: NonNullable<PartyBill["recipient"]>;
  /** How the invoice is to be delivered; absent while none is chosen for the customer it names. */
  invoiceDelivery?: BillInvoiceDelivery;
  /** Only on a placed order whose invoice is issued. */
  invoiced?: true;
  canAddRound?: true;
  /** Only on an open or placed order copied from the old box (an emergency switch or a restore)
   * that can still be answered "Has this table paid?". */
  fromCopy?: true;
  /** The order's own way of selling, whatever its department now says. */
  dining: Dining;
  diningChoice: DiningChoice;
  setMenus?: BillSetMenuState;
  setMenuCopies?: ServedSetMenuCopy[];
  discounts: PendingDiscountView[];
  /**
   * PARENT rows only, each dish's child lines nested as `extras`.
   */
  lines: (HeldCustomLine | HeldMenuLine)[];
}
/** A stored custom line: its frozen name and price, and no rate, which the till does not show. */
export interface HeldCustomLine {
  workingOrderLineId: string;
  custom: true;
  productId: string;
  name: string;
  unitPriceGross: string;
  quantity: string;
  makeAt: string | null;
  note?: string;
  menuItemId?: never;
  menuVersionId?: never;
  setMenuId?: never;
  variantId?: never;
  optionSnapshots?: never;
  extras?: never;
  product?: never;
}
/** A stored line sold through the menu, or a set menu's own line. */
export type HeldMenuLine = {
  /** The dish's recorded answers with their list ids and frozen names. */
  optionSnapshots?: OptionSnapshot[];
  workingOrderLineId?: string;
  menuItemId?: string;
  /** Identifies the recorded set menu or lets an unsent dish match another tap. */
  menuVersionId?: string;
  setMenuId?: string;
  /** The dish: on a line sold as a variant, the variant's parent. */
  productId: string | null;
  /** The variant the line was sold as, absent when it names none. */
  variantId?: string;
  quantity: string;
  makeAt: string | null;
  /** One entry per CHILD line: the frozen values, and the list the pick was taken from. */
  extras?: {
    productId: string | null;
    name: string;
    descriptions: Record<string, string>;
    kitchenName: string | null;
    price: string;
    quantity: number;
    listId: string | null;
    addAllergens: ProductAllergens | null;
    suitableFor: DietaryLabel[];
  }[];
  note?: string;
  product?: {
    id: string;
    productId: string;
    menuItemId: string;
    variantId?: string;
    /** The staff name frozen at add time. */
    name: string;
    /** The line's frozen customer-facing text, locale -> text. */
    customerName: Record<string, string>;
    /** Kept apart from the product's names, so the retrieving surface picks the one it shows. */
    variantName?: string;
    variantCustomerName?: Record<string, string> | null;
    variantKitchenName?: string | null;
    unit: {
      id: string;
      staffName: string;
      staffAbbreviation: string;
      name: Readonly<Record<string, string>>;
      abbreviation: Readonly<Record<string, string>>;
      precision: number;
      measure?: true;
      hardwareUnit: HardwareUnit | null;
    };
    offeredModifiers?: OfferedOptionsList[];
    unitPrice: string;
    category: string | null;
    allergens: Readonly<ProductAllergens> | null;
    courseId: string | null;
    menuId: string;
    menuName: string;
    dietaryDeclarations: DietaryLabel[];
    diet: unknown;
    dietOverride: unknown;
  };
};
/** List the staff's open bills, a party's bill and lineless ones included. */
export async function listHeldOrders(deps: WorkingOrderDeps): Promise<HeldOrderSummary[]> {
  return deps.db.withWriteLock(async () => {
    const tx = deps.db;
    const off = await readPendingOff(tx);
    const rows = await tx
      .select({
        id: workingOrders.id,
        orderNumber: workingOrders.orderNumber,
        partyId: workingOrders.partyId,
        unplaced: workingOrders.unplaced,
        total: heldTotalCents(off),
        openedAt: workingOrders.openedAt,
        parkedAt: workingOrders.parkedAt,
        parkedBy: persons.displayName,
      })
      .from(workingOrders)
      .leftJoin(persons, eq(persons.id, workingOrders.parkedBy))
      .leftJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
      // Venue-wide: `node_id` records the writer and is never filtered on here.
      .where(staffOpenOrder(tx))
      .groupBy(
        workingOrders.id,
        workingOrders.orderNumber,
        workingOrders.partyId,
        workingOrders.openedAt,
        workingOrders.parkedAt,
        persons.displayName,
      )
      .orderBy(workingOrders.orderNumber);
    const ids = rows.map((row) => row.id);
    const places = await readOrderPlaces(tx, ids);
    const { received, holding } = await readPaymentsByBill(tx, ids);
    const reopened = await reopenedBillMoney(
      tx,
      ids,
      new Map(rows.map((row) => [row.id, rawCentsToDecimal(row.total)])),
    );
    const { signals, preparation } = await readBillKitchen(
      tx,
      ids,
      Date.now(),
      rows.filter((row) => row.partyId === null).map((row) => row.id),
    );
    const former = await readFormerNumbers(tx, ids);
    const away = await readReopenedAway(tx, ids);
    const items = await readOrderPreviewItems(tx, ids);
    const progress = await readOrderProgress(tx, ids);
    const zones = await VENUE_SERVICE.findOrderZones(tx, ids);
    const identities = await VENUE_SERVICE.readBillIdentities(
      tx,
      rows.flatMap((row) => (row.partyId === null ? [] : [row.id])),
    );
    return rows.map((row) => {
      const total = rawCentsToDecimal(row.total);
      const identity = identities.get(row.id);
      const place = places.get(row.id)!;
      const { counts, sentAt, readyAt } = progress.get(row.id)!;
      return {
        id: row.id,
        orderNumber: row.orderNumber,
        label: row.partyId === null ? place.billName : null,
        partyId: row.partyId,
        ...(row.unplaced && row.partyId === null && { unplaced: true as const }),
        ...(away.has(row.id) && { reopenedAway: true as const }),
        billNumber: identity?.number ?? null,
        billName: identity?.name ?? null,
        counts,
        openedAt: row.openedAt,
        ...optional("parkedAt", row.parkedAt ?? undefined),
        ...optional("parkedBy", row.parkedBy ?? undefined),
        sentAt,
        readyAt,
        zoneId: zones.get(row.id) ?? null,
        ...optional(
          "tableLabel",
          place.names.length === 0 ? undefined : partyTablesName(place.names),
        ),
        ...(place.counter ? { counter: true as const } : {}),
        items: items.get(row.id)!,
        total,
        outstanding: reopened.has(row.id)
          ? centsToDecimal(reopened.get(row.id)!.owed)
          : outstandingOf(total, received.get(row.id)),
        hasPayments: holding.has(row.id),
        signals: signals.get(row.id)!,
        ...optional("preparationTiming", preparation.get(row.id)),
        ...optional("formerNumbers", former.get(row.id)),
      };
    });
  });
}
/** Read an open parked order anywhere in the venue, with the snapshots the till rebuilds its basket
 * from even when an offer has since been deactivated. */
export function getHeldOrder(deps: WorkingOrderDeps, id: string): Promise<HeldOrder> {
  return deps.db.withWriteLock(() => readHeldOrder(deps.db, id));
}
/** {@link getHeldOrder} inside the caller's transaction. */
export function readHeldOrder(tx: Transaction, id: string): Promise<HeldOrder> {
  return readBasketOrder(tx, id, staffOpenOrder(tx));
}
/** A counter order sent without payment, read as {@link getHeldOrder} reads an open one, so the till
 * can take its payment. */
export function getPlacedCounterOrder(deps: WorkingOrderDeps, id: string): Promise<HeldOrder> {
  const which = and(eq(workingOrders.status, "placed"), isNull(workingOrders.partyId))!;
  return deps.db.withWriteLock(() => readBasketOrder(deps.db, id, which));
}
/** A counter order sent or paid, read inside the caller's transaction as {@link getHeldOrder} reads an
 * open one. */
export function readClosedCounterOrder(tx: Transaction, id: string): Promise<HeldOrder> {
  const which = and(
    inArray(workingOrders.status, ["placed", "settled"]),
    isNull(workingOrders.partyId),
  )!;
  return readBasketOrder(tx, id, which);
}

async function readBasketOrder(tx: Transaction, id: string, which: SQL): Promise<HeldOrder> {
  const [order] = await tx
    .select({
      id: workingOrders.id,
      unplaced: workingOrders.unplaced,
      status: workingOrders.status,
      serviceMode: workingOrders.serviceMode,
      orderNumber: workingOrders.orderNumber,
      label: workingOrders.label,
      billName: workingOrders.billName,
      revision: workingOrders.revision,
      receiptLocale: workingOrders.receiptLocale,
      ...INVOICE_CHOICE_SELECT,
      partyId: workingOrders.partyId,
      beforeRestore: workingOrders.beforeRestore,
      collectedAt: workingOrders.collectedAt,
      hasSetMenus: exists(
        tx
          .select({ id: billSetMenuCopies.workingOrderId })
          .from(billSetMenuCopies)
          .where(eq(billSetMenuCopies.workingOrderId, id)),
      ).mapWith(Boolean),
      invoiced: exists(
        tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, id)),
      ).mapWith(Boolean),
    })
    .from(workingOrders)
    .where(and(eq(workingOrders.id, id), which));

  if (order === undefined) {
    throw new AppError("working_order.not_found", { workingOrderId: id });
  }

  const kept = await keptCancelledDishIds(tx, id);
  const storedRows = await tx
    .select({
      id: workingOrderLines.id,
      sentAt: workingOrderLines.sentAt,
      productId: workingOrderLines.productId,
      menuItemId: workingOrderLines.menuItemId,
      menuVersionId: workingOrderLines.menuVersionId,
      quantity: workingOrderLines.quantity,
      priceQuantity: workingOrderLines.priceQuantity,
      descriptions: workingOrderLines.descriptions,
      variantDescriptions: workingOrderLines.variantDescriptions,
      optionSnapshots: workingOrderLines.optionSnapshots,
      unitPriceGross: workingOrderLines.unitPriceGross,
      courseId: workingOrderLines.courseId,
      makeAt: workingOrderLines.makeAtStationId,
      parentLineId: workingOrderLines.parentLineId,
      extraListId: workingOrderLines.extraListId,
      note: workingOrderLines.note,
      productParentId: products.parentId,
      customItemKey: products.customItemKey,
      setMenuId: workingOrderLines.setMenuId,
      variantName: workingOrderLines.variantName,
      variantKitchenName: workingOrderLines.variantKitchenName,
      kitchenName: workingOrderLines.kitchenName,
      name: workingOrderLines.name,
      unitName: workingOrderLines.unitName,
      countAsPortions: workingOrderLines.countAsPortions,
    })
    .from(workingOrderLines)
    .leftJoin(products, eq(products.id, workingOrderLines.productId))
    .where(
      and(
        eq(workingOrderLines.workingOrderId, id),
        or(isNull(workingOrderLines.setMenuRole), ne(workingOrderLines.setMenuRole, "set_menu")),
      ),
    )
    .orderBy(workingOrderLines.lineNo);
  const storedLines = storedRows.filter((line) => !kept.has(line.parentLineId ?? line.id));
  const declarations = await readPublishedDeclarations(
    tx,
    storedLines.filter((line) => line.sentAt === null && line.customItemKey === null),
  );
  const captured = await VENUE_SERVICE.readSentLineNutrition(
    tx,
    storedLines.filter((line) => line.sentAt !== null).map((line) => line.id),
  );
  const lineRows = storedLines.map(({ productParentId, ...line }) => {
    const { productId, variantId } = soldProduct({ ...line, productParentId });
    return {
      ...line,
      productId,
      variantId,
      quantity: thousandthsToDecimal(line.quantity),
      priceQuantity: thousandthsToDecimal(line.priceQuantity),
      unitPriceGross: centsToDecimal(line.unitPriceGross),
    };
  });

  const unsentDishes = lineRows.flatMap(
    ({ productId, parentLineId, setMenuId, sentAt, customItemKey }) =>
      productId !== null &&
      parentLineId === null &&
      setMenuId === null &&
      sentAt === null &&
      customItemKey === null
        ? [{ productId, menuItemId: null }]
        : [],
  );
  const ownModifiers = unsentDishes.length
    ? await readOfferedModifiers(tx, unsentDishes)
    : undefined;

  const declarationOf = (line: (typeof lineRows)[number]) => {
    if (line.sentAt === null) return declarations.get(line.id);
    const saved = captured.get(line.id);
    return productDeclarationValues({
      allergens: saved?.allergens ?? null,
      dietaryDeclarations: saved?.dietaryDeclarations ?? [],
      dietOverride: null,
    });
  };

  const contextByLine = new Map(
    (await VENUE_SERVICE.listLineContexts(tx, id)).map((line) => [line.workingOrderLineId, line]),
  );
  const childrenByParent = new Map<string, typeof lineRows>();
  for (const line of lineRows) {
    if (line.parentLineId === null) continue;
    const children = childrenByParent.get(line.parentLineId) ?? [];
    children.push(line);
    childrenByParent.set(line.parentLineId, children);
  }
  const lines = lineRows
    .filter((line) => line.parentLineId === null)
    .map((line) => {
      if (line.customItemKey !== null) {
        return {
          workingOrderLineId: line.id,
          custom: true as const,
          productId: line.productId!,
          name: line.name,
          unitPriceGross: line.unitPriceGross,
          quantity: line.quantity,
          makeAt: line.makeAt,
          ...(line.note === null ? {} : { note: line.note }),
        };
      }
      const context = contextByLine.get(line.id);
      if (context === undefined) {
        throw new AppError("order.service_context_missing", { workingOrderId: id });
      }
      if (line.productId === null) {
        return {
          productId: line.productId,
          quantity: line.quantity,
          makeAt: line.makeAt,
          optionSnapshots: line.optionSnapshots,
          ...(line.optionSnapshots.length ? { workingOrderLineId: line.id } : {}),
        };
      }
      const options =
        line.sentAt === null && line.setMenuId === null
          ? ownModifiers
              ?.get(line.productId.toLowerCase())
              ?.filter((list) => list.kind === "options")
          : undefined;
      const extras = (childrenByParent.get(line.id) ?? []).map((child) => ({
        productId: child.productId,
        name: child.name,
        descriptions: child.descriptions,
        kitchenName: child.kitchenName,
        price: child.unitPriceGross,
        quantity: perDishExtraPicks(child.quantity, line.quantity, child.priceQuantity),
        listId: child.extraListId,
        ...extraDeclarationValues(declarationOf(child)),
      }));
      const abbreviation = line.unitName ?? context.unitName;
      const measured =
        context.hardwareUnit === null && context.unitPrecision === 0 && !line.countAsPortions;
      return {
        workingOrderLineId: line.id,
        optionSnapshots: line.optionSnapshots,
        menuItemId: context.menuItemId,
        ...(line.setMenuId === null ? {} : { setMenuId: line.setMenuId }),
        ...(context.menuVersionId !== null && (line.sentAt === null || line.setMenuId !== null)
          ? { menuVersionId: context.menuVersionId }
          : {}),
        productId: line.productId,
        quantity: line.quantity,
        makeAt: line.makeAt,
        ...(extras.length === 0 ? {} : { extras }),
        ...(line.note === null ? {} : { note: line.note }),
        ...(line.variantId === null ? {} : { variantId: line.variantId }),
        product: {
          id: line.productId,
          productId: line.productId,
          menuItemId: context.menuItemId,
          name: line.name,
          customerName: line.descriptions,
          ...(line.variantId === null ? {} : { variantId: line.variantId }),
          ...(line.variantName === null ? {} : { variantName: line.variantName }),
          variantCustomerName: line.variantDescriptions,
          variantKitchenName: line.variantKitchenName,
          kitchenName: line.kitchenName,
          unit: {
            id: context.unitId,
            name: context.unitName,
            staffName: Object.values(context.unitName)[0] ?? "",
            abbreviation,
            staffAbbreviation: Object.values(abbreviation)[0] ?? "",
            precision: context.unitPrecision,
            hardwareUnit: context.hardwareUnit,
            ...(measured ? { measure: true as const } : {}),
          },
          ...(options?.length ? { offeredModifiers: options } : {}),
          unitPrice: line.unitPriceGross,
          category: context.categoryName,
          ...productDeclarationValues(declarationOf(line)),
          courseId: line.courseId,
          menuId: context.menuId,
          menuName: context.menuName,
        },
      };
    });

  const off = await readPendingOff(tx, { bills: [id] });
  const [{ total }] = await tx
    .select({ total: heldTotalCents(off) })
    .from(workingOrders)
    .leftJoin(workingOrderLines, eq(workingOrderLines.workingOrderId, workingOrders.id))
    .where(eq(workingOrders.id, id))
    .groupBy(workingOrders.id);
  const kitchenNote = (await readOrderKitchenNotes(tx, [order.id])).get(order.id)!;
  const edit = order.partyId === null ? null : await readBillEditState(tx, order.id);
  const zoneId = (await VENUE_SERVICE.findOrderZones(tx, [order.id])).get(order.id) ?? null;
  const fromCopy = isUnansweredCopy(order);
  const invoice =
    (order.invoiced && (await readReopenedChoices(tx, [order])).get(order.id)) || order;
  const canAddRound =
    order.status === "placed" &&
    order.collectedAt === null &&
    !order.invoiced &&
    !fromCopy &&
    paysAfterSending(order.serviceMode ?? undefined);
  return {
    id: order.id,
    serviceMode: order.serviceMode,
    ...(order.unplaced &&
      order.status === "open" &&
      order.partyId === null && { unplaced: true as const }),
    zoneId,
    expectedEdit:
      edit === null
        ? null
        : {
            billId: edit.billId,
            editorVersion: edit.editorVersion,
            draftId: edit.draftId,
            draftRevision: edit.draftRevision,
          },
    orderNumber: order.orderNumber,
    label: order.label,
    ...optional("billName", order.billName ?? undefined),
    revision: order.revision,
    total: rawCentsToDecimal(total!),
    kitchenNote,
    ...(order.receiptLocale === null ? {} : { receiptLanguage: order.receiptLocale }),
    invoiceType: invoice.invoiceType,
    ...(invoice.invoiceType === "F1"
      ? optional("recipient", storedBillRecipient(invoice) ?? undefined)
      : {}),
    ...(invoice.invoiceDelivery === null
      ? {}
      : { invoiceDelivery: billInvoiceDelivery(invoice.invoiceDelivery) }),
    ...(order.invoiced ? { invoiced: true as const } : {}),
    ...(fromCopy ? { fromCopy: true as const } : {}),
    ...(canAddRound ? { canAddRound: true as const } : {}),
    ...(await readOrderDinings(tx, [order.id])).get(order.id)!,
    ...(order.hasSetMenus ? (await readBillsSetMenus(tx, [id], "published")).get(id)! : {}),
    discounts: off.discountsOf(id),
    lines,
  };
}
