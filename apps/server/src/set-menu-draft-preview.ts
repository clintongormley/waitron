import { workingOrders, type Transaction } from "@waitron/db";
import type { GroupingLine } from "@waitron/orders-sales/set-menu-grouping-plan.js";
import { centsToDecimal, thousandthsToDecimal } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { gatherHeldBills, workOutHeldBill, type DiscountSourceRow } from "./bill-discounts-read.js";
import { expandPortionRows } from "./order-portions.js";
import { readDraftRound, readGivenDraftRound } from "./order-drafts.js";
import { requireBillOfParty, requireOpenParty } from "./parties.js";
import { newSetMenuVersionsFor } from "./set-menu-links.js";
import { planGrouping, readGroupingCopies, readGroupingLines } from "./set-menu-regroup.js";
import type { TradingContext } from "./trading-context.js";
import { priceTabRound } from "./working-order-open.js";
import type { WorkingOrderLineInsert } from "./working-order-pricing.js";

export async function readDraftPreview(
  tx: Transaction,
  cfg: TradingContext,
  partyId: string,
  billId: string,
  given?: { lines: unknown },
) {
  await requireOpenParty(tx, partyId);
  await requireBillOfParty(tx, partyId, billId);
  const [bill] = await tx
    .select({ revision: workingOrders.revision, exact: workingOrders.setMenusExact })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  const draft =
    given === undefined
      ? await readDraftRound(tx, partyId, billId)
      : await readGivenDraftRound(tx, partyId, billId, given.lines);
  const lines = await readGroupingLines(tx, billId);
  const sources = new Map<string, { draftLineId: string; portion: number }>();
  const draftRows = new Map<string, WorkingOrderLineInsert>();
  const round =
    draft === null || draft.lines.length === 0
      ? null
      : await priceTabRound(
          tx,
          cfg,
          billId,
          draft.lines.map(({ pricing }) => pricing),
          "quote",
        );
  const linked = round === null ? [] : await newSetMenuVersionsFor(tx, billId, round.setMenuLinks);
  const copies = await readGroupingCopies(tx, billId, linked);
  if (round !== null) {
    const expanded = expandPortionRows(
      round.rows,
      round.lineContexts,
      round.portionable,
      round.rows[0]!.lineNo,
    );
    const offers = new Map(round.offers.offers.map((offer) => [offer.id, offer]));
    expanded.rows.forEach((row, index) => {
      const context = expanded.lineContexts[index]!;
      const offer = context.setMenuOffer?.offer ?? offers.get(context.menuItemId)!;
      const parent = row.parentLineId == null;
      const productId = row.productId ?? null;
      if (parent) {
        const portion = row.cohortOrdinal! - 1;
        const { sources: origins } = draft!.lines[expanded.requestOfRow[index]!]!;
        let indexOfOrigin = origins.length - 1;
        while (origins[indexOfOrigin]!.firstPortion > portion) indexOfOrigin--;
        const source = origins[indexOfOrigin]!;
        sources.set(row.id!, {
          draftLineId: source.draftLineId,
          portion: portion - source.firstPortion,
        });
      }
      draftRows.set(row.id!, row);
      lines.push({
        id: row.id!,
        lineNo: row.lineNo,
        parentLineId: row.parentLineId ?? null,
        listedProductId: parent ? offer.productId : productId,
        listedVariantId: parent && productId !== offer.productId ? productId : null,
        countsAsCourseId: row.countsAsCourseId ?? null,
        menuItemId: context.menuItemId,
        soldByMeasure:
          parent &&
          (offer.variants.find(({ id }) => id === productId) ?? offer).unit.measure === true,
        quantity: row.quantity,
        listUnitPriceGross: null,
        unitPriceGross: row.unitPriceGross,
        lineTotal: row.lineTotal,
        aLaCarteUnitPrice: row.aLaCarteUnitPrice ?? null,
        creditedTo: draft!.ownerId,
        setMenuRole: null,
        setMenuId: context.setMenuId ?? null,
        setMenuVersionId: null,
        setMenuLineId: null,
        setMenuPlace: null,
      });
    });
  }

  const plan =
    round !== null && (copies.length > 0 || lines.some(({ setMenuRole }) => setMenuRole !== null))
      ? await planGrouping(tx, lines, copies)
      : null;
  const deleted = new Set(plan?.deletes);
  const dishUpdates = new Map(plan?.dishUpdates.map((update) => [update.id, update]));
  const menuPrices = new Map(plan?.menuUpdates.map(({ id, priceCents }) => [id, priceCents]));
  const projected = lines.flatMap((line) => {
    if (deleted.has(line.id)) return [];
    const price = menuPrices.get(line.id);
    return [
      {
        ...line,
        ...dishUpdates.get(line.id),
        ...(price === undefined ? {} : { unitPriceGross: price, lineTotal: price }),
      },
    ];
  });
  const extras = new Map<string, GroupingLine[]>();
  for (const row of projected) {
    if (row.parentLineId === null) continue;
    const children = extras.get(row.parentLineId) ?? [];
    children.push(row);
    extras.set(row.parentLineId, children);
  }
  const inserted = plan?.inserts ?? [];
  const savedMenus = projected.filter(({ setMenuRole }) => setMenuRole === "set_menu");
  const menus = [
    ...savedMenus.map((row) => ({
      key: row.id,
      setMenuId: row.setMenuId!,
      menuVersionId: row.setMenuVersionId!,
      charge: centsToDecimal(row.lineTotal),
    })),
    ...inserted.map(({ id, copy, priceCents }) => ({
      key: id,
      setMenuId: copy.copy.menuId,
      menuVersionId: copy.versionId,
      charge: centsToDecimal(priceCents),
    })),
  ];
  const subtotal =
    projected.reduce((sum, { lineTotal }) => sum + lineTotal, 0) +
    inserted.reduce((sum, { priceCents }) => sum + priceCents, 0);
  const held = (
    await gatherHeldBills(tx, [billId], (stored) => {
      const byId = new Map(stored.map((row) => [row.id, row]));
      return [
        ...projected.map((line) => ({
          ...(byId.get(line.id) ?? discountSourceRow(draftRows.get(line.id)!)),
          setMenuLineId: line.setMenuLineId,
          setMenuRole: line.setMenuRole,
          listUnitPriceGross: line.listUnitPriceGross,
          grossUnitPrice: line.unitPriceGross,
          lineTotal: line.lineTotal,
        })),
        ...inserted.map(({ id, lineNo, priceCents, copy }) =>
          discountSourceRow({
            id,
            lineNo,
            workingOrderId: billId,
            name: copy.copy.name,
            descriptions: {},
            quantity: 1000,
            unitPrecision: 0,
            unitPriceGross: priceCents,
            lineTotal: priceCents,
            setMenuRole: "set_menu",
          }),
        ),
      ];
    })
  ).get(billId);
  const worked = held === undefined ? undefined : workOutHeldBill(held);
  return {
    billId,
    billRevision: bill!.revision,
    draftId: draft?.id ?? null,
    draftRevision: draft?.revision ?? null,
    exact: plan?.exact ?? bill!.exact,
    total: centsToDecimal(subtotal - (worked?.takes ?? 0)),
    discounts: (worked?.discounts ?? []).map(({ id, takes, holds }) => ({
      id,
      deduction: centsToDecimal(takes),
      holds,
    })),
    menus,
    copies: copies.map(({ copy, versionId }) => ({
      setMenuId: copy.menuId,
      versionId,
      name: copy.name,
      terms: copy.terms,
    })),
    lines: projected
      .filter(
        ({ parentLineId, setMenuRole }) => parentLineId === null && setMenuRole !== "set_menu",
      )
      .map((row) => {
        const source = sources.get(row.id);
        return {
          ...(source ?? { lineId: row.id }),
          quantity: thousandthsToDecimal(row.quantity),
          charge: centsToDecimal(row.lineTotal),
          setMenu:
            row.setMenuLineId === null ? null : { key: row.setMenuLineId, place: row.setMenuPlace },
          extras: (extras.get(row.id) ?? []).map((extra) => ({
            ...(source === undefined ? { lineId: extra.id } : {}),
            productId: extra.listedProductId,
            quantity: thousandthsToDecimal(extra.quantity),
            charge: centsToDecimal(extra.lineTotal),
          })),
        };
      }),
  };
}

function discountSourceRow(row: WorkingOrderLineInsert): DiscountSourceRow {
  return {
    id: row.id!,
    workingOrderId: row.workingOrderId,
    productId: row.productId ?? null,
    parentLineId: row.parentLineId ?? null,
    grossUnitPrice: row.unitPriceGross,
    listUnitPriceGross: row.listUnitPriceGross ?? null,
    quantity: row.quantity,
    priceQuantity: row.priceQuantity ?? 1000,
    name: row.name,
    descriptions: row.descriptions,
    optionSnapshots: row.optionSnapshots ?? [],
    category: row.category ?? null,
    unitName: row.unitName ?? null,
    unitPrecision: row.unitPrecision ?? null,
    variantName: row.variantName ?? null,
    variantDescriptions: row.variantDescriptions ?? null,
    variantKitchenName: row.variantKitchenName ?? null,
    kitchenName: row.kitchenName ?? null,
    classification: row.classification ?? null,
    setMenuRole: row.setMenuRole ?? null,
    setMenuLineId: row.setMenuLineId ?? null,
    lineNo: row.lineNo,
    lineTotal: row.lineTotal,
    cohortId: row.cohortId ?? null,
    ordinal: row.cohortOrdinal ?? null,
  };
}
