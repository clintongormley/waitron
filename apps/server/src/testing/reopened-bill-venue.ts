import { and, eq, isNull, max } from "drizzle-orm";
import { recordCorrection, type RecordCorrectionInput } from "@waitron/core";
import {
  billReopenings,
  readLiveSeriesIdTx,
  saleLineDishes,
  saleLines,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { addProducts, createProduct, requireMenuRoot } from "@waitron/menu";
import {
  basisPointsToDecimal,
  centsToDecimal,
  seriesId as brandSeriesId,
  thousandthsToDecimal,
} from "@waitron/shared";
import { applyAdjustment } from "../adjustments-apply.js";
import { readBillEditState } from "../bill-editing.js";
import { reopenBill } from "../bill-reopen.js";
import { changeSinceLastClose, type ReopenedBillChange } from "../bill-reopen-change.js";
import { linkSaleDishes } from "../order-portions.js";
import { readOrderRevision } from "../working-order-context.js";
import { priceForIssuance } from "../working-order-invoice.js";
import { COMP_BILL_REASON, GIVE_AWAY_REASON, reasonIdOf } from "./cancel-line.js";
import { printOrderForTest } from "./issue-order.js";
import { addTabRound } from "./order-writer-fixture.js";
import { inTx, seatWithNoAllergies } from "./party-venue.js";
import { publishWorkingMenu } from "./publish-menu.js";
import { setupSetMenuSpecVenue, specDeps, type SpecVenue } from "./set-menu-spec-fixture.js";
import { offerProducts } from "./zone-offers.js";

/** Each dish with its gross price and its takeaway VAT rate; `taken` makes a bill taken away. */
const DISHES = [
  ["Rice pot", "11.00", "10.00"],
  ["House wine", "5.50", "10.00"],
  ["Espresso", "2.20", "21.00"],
  ["Cortado", "2.20", "10.00"],
  ["Toast", "5.50", "10.00"],
  ["Nibble", "1.25", "10.00"],
  ["Lager", "3.35", "21.00"],
] as const;
export type Dish = (typeof DISHES)[number][0];

export interface ReopenVenue {
  spec: SpecVenue;
  offers: Record<Dish, string>;
}

export async function setupReopenVenue(
  db: Parameters<typeof setupSetMenuSpecVenue>[0],
): Promise<ReopenVenue> {
  const spec = await setupSetMenuSpecVenue(db);
  const offers = await inTx(spec.venue, async (tx) => {
    const ids: [Dish, string][] = [];
    for (const [name, unitPrice, takeawayVatRate] of DISHES) {
      const { id } = await createProduct(tx, {
        categoryId: null,
        name,
        pricingUnit: "each",
        unitPrice,
        takeawayVatRate,
      });
      ids.push([name, id]);
    }
    const menuId = spec.venue.tables.menuId;
    await addProducts(
      tx,
      await requireMenuRoot(tx, menuId),
      ids.map(([, id]) => id),
    );
    await publishWorkingMenu(tx, menuId);
    const zone = await offerProducts(tx, { zone: "tables" });
    return Object.fromEntries(ids.map(([name, id]) => [name, zone.offerFor(id)])) as Record<
      Dish,
      string
    >;
  });
  return { spec, offers };
}

/** A filed or proposed line as the cases state it: what it names, and what it is linked to. */
export interface ShownLine {
  name: string;
  quantity: string;
  rate: string;
  base: string;
  gross: string;
  /** The receipt row it names, by name; null when it names none. */
  of: string | null;
  /** The dishes it is linked to, by name. */
  dishes: string[];
  /** The line its dish is on, for an extra whose dish is on the correction too. */
  under: string | null;
}

export function reopenBills(current: () => ReopenVenue) {
  const venue = () => current().spec.venue;
  const run = <T>(fn: (tx: Transaction) => Promise<T>) => inTx(venue(), fn);

  /** Adds `dishes` to the bill, each `[name, quantity]` one round line. */
  function add(billId: string, ...dishes: (Dish | [Dish, string])[]): Promise<unknown> {
    return run((tx) =>
      addTabRound(
        tx,
        venue().cfg,
        billId,
        dishes.map((dish) => {
          const [name, quantity] = typeof dish === "string" ? [dish, "1"] : dish;
          return { menuItemId: current().offers[name], quantity };
        }),
      ),
    );
  }

  async function taken(...dishes: (Dish | [Dish, string])[]): Promise<{
    partyId: string;
    billId: string;
  }> {
    const { partyId, tabId } = await seatWithNoAllergies(
      venue(),
      await venue().table(crypto.randomUUID()),
    );
    await run((tx) =>
      tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, tabId)),
    );
    await add(tabId, ...dishes);
    return { partyId, billId: tabId };
  }

  /** Prints the bill, unpaid, and answers its receipt. */
  async function print(billId: string): Promise<string> {
    await printOrderForTest(
      specDeps(current().spec),
      venue().cfg,
      billId,
      venue().operator.personId,
    );
    return saleOf(billId);
  }

  async function saleOf(billId: string): Promise<string> {
    const [sale] = await run((tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    return sale!.id;
  }

  function reopen(billId: string): Promise<unknown> {
    return run(async (tx) =>
      reopenBill(
        tx,
        specDeps(current().spec),
        venue().cfg,
        billId,
        await readOrderRevision(tx, billId),
        venue().operator,
      ),
    );
  }

  async function linesOfBill(billId: string) {
    return run((tx) =>
      tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId))
        .orderBy(workingOrderLines.lineNo),
    );
  }

  /** Comps the whole of the bill's dish named `name`, or takes 10% off the whole bill. */
  async function discount(billId: string, name: Dish | null): Promise<void> {
    const line = (await linesOfBill(billId)).find((row) => row.name === name);
    await run(async (tx) =>
      applyAdjustment(
        tx,
        venue().cfg,
        {
          admission: specDeps(current().spec).admission,
          orderId: billId,
          expectedEdit: await readBillEditState(tx, billId),
          submissionId: crypto.randomUUID(),
          expectedRevision: await readOrderRevision(tx, billId),
          lineId: name === null ? null : line!.id,
          ...(name === null
            ? {
                reasonId: await reasonIdOf(tx, COMP_BILL_REASON),
                action: "discount_percent",
                percentBp: 1000,
              }
            : { reasonId: await reasonIdOf(tx, GIVE_AWAY_REASON), action: "comp" }),
          note: null,
          operatorId: venue().operator.personId,
        },
        venue().cfg.locale,
      ),
    );
  }

  /** Takes lines off the bill as a move to another bill leaves it, with a fresh bill to hold them. */
  async function takeOff(...lineIds: string[]): Promise<void> {
    const { tabId } = await seatWithNoAllergies(venue(), await venue().table(crypto.randomUUID()));
    await run(async (tx) => {
      for (const id of lineIds) {
        const [last] = await tx
          .select({ lineNo: max(workingOrderLines.lineNo) })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, tabId));
        await tx
          .update(workingOrderLines)
          .set({ workingOrderId: tabId, lineNo: (last?.lineNo ?? 0) + 1 })
          .where(eq(workingOrderLines.id, id));
      }
    });
  }

  async function shown(
    tx: Transaction,
    rows: readonly {
      name: string;
      quantity: string;
      vatRate: string;
      lineTotal: string;
      lineGross?: string | null;
      correctsLineId?: string | null;
      dishLineIds: readonly string[];
      under: string | null;
    }[],
  ): Promise<ShownLine[]> {
    const receiptRows = new Map(
      (await tx.select({ id: saleLines.id, name: saleLines.name }).from(saleLines)).map((row) => [
        row.id,
        row.name,
      ]),
    );
    const dishes = new Map(
      (
        await tx
          .select({ id: workingOrderLines.id, name: workingOrderLines.name })
          .from(workingOrderLines)
      ).map((row) => [row.id, row.name]),
    );
    return rows.map((row) => ({
      name: row.name,
      quantity: String(Number(row.quantity)),
      rate: row.vatRate,
      base: row.lineTotal,
      gross: row.lineGross!,
      of: row.correctsLineId == null ? null : receiptRows.get(row.correctsLineId)!,
      dishes: row.dishLineIds.map((id) => dishes.get(id)!),
      under: row.under,
    }));
  }

  /** The change as the close will read it, its lines shown. */
  async function change(
    billId: string,
  ): Promise<Omit<ReopenedBillChange, "lines" | "identities"> & { lines: ShownLine[] }> {
    return run(async (tx) => {
      const { lines, identities, ...rest } = await changeSinceLastClose(
        tx,
        specDeps(current().spec),
        venue().cfg,
        billId,
      );
      return {
        ...rest,
        lines: await shown(
          tx,
          lines.map((line, i) => ({
            ...line,
            dishLineIds: identities[i]!.dishLineIds,
            under: line.parentLineNo == null ? null : lines[line.parentLineNo - 1]!.name,
          })),
        ),
      };
    });
  }

  /** Files the change on the bill's open reopening and closes it, as a close does, and answers the
   * corrective and the split the bill is priced at for issuing. */
  async function close(billId: string) {
    return run(async (tx) => {
      const deps = specDeps(current().spec);
      const made = await changeSinceLastClose(tx, deps, venue().cfg, billId);
      const [reopening] = await tx
        .select()
        .from(billReopenings)
        .where(and(eq(billReopenings.workingOrderId, billId), isNull(billReopenings.closedAt)));
      const filed = made.changed
        ? await fileCorrection(tx, {
            correctsSaleId: made.correctsSaleId,
            total: made.total,
            lines: made.lines,
            partialVatBreakdown: made.split,
            authz: { reopeningId: reopening!.id },
          })
        : null;
      if (filed !== null) await linkSaleDishes(tx, filed.saleId, made.identities);
      const { priced } = await priceForIssuance(tx, deps.clock, deps.backend, venue().cfg, billId, {
        asked: true,
      });
      await tx
        .update(billReopenings)
        .set({
          closedAt: new Date().toISOString(),
          closedBy: venue().operator.personId,
          closedHow: filed === null ? "unchanged" : "printed",
          correctiveSaleId: filed?.saleId ?? null,
        })
        .where(eq(billReopenings.id, reopening!.id));
      await tx
        .update(workingOrders)
        .set({ status: reopening!.statusBefore, settledAt: reopening!.settledAtBefore })
        .where(eq(workingOrders.id, billId));
      return { saleId: filed?.saleId ?? null, priced: figures(priced) };
    });
  }

  /** What the bill prices at for issuing. */
  function pricedNow(billId: string) {
    const { clock, backend } = venue();
    return run(async (tx) =>
      figures(
        (await priceForIssuance(tx, clock, backend, venue().cfg, billId, { asked: true })).priced,
      ),
    );
  }

  async function fileCorrection(
    tx: Transaction,
    input: Pick<
      RecordCorrectionInput,
      "correctsSaleId" | "total" | "lines" | "partialVatBreakdown" | "authz"
    >,
  ) {
    const { cfg, backend, clock } = venue();
    return recordCorrection(tx, backend, {
      operationDescription: "Restaurante",
      origin: cfg.origin,
      nodeId: cfg.nodeId,
      seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, cfg.nodeId, "corrective")),
      clock,
      ...input,
    });
  }

  /** A filed corrective as the cases state it. */
  async function corrective(saleId: string) {
    return run(async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
      const rows = await tx
        .select()
        .from(saleLines)
        .where(eq(saleLines.saleId, saleId))
        .orderBy(saleLines.lineNo);
      const links = await tx.select().from(saleLineDishes);
      return {
        restates: sale!.restatesSaleId,
        corrects: sale!.correctsSaleId,
        total: centsToDecimal(sale!.total),
        restated:
          sale!.restatedTotal === null
            ? null
            : figures({
                total: centsToDecimal(sale!.restatedTotal),
                vatBreakdown: sale!.restatedVatBreakdown!,
              }),
        lines: await shown(
          tx,
          rows.map((row) => ({
            name: row.name,
            quantity: thousandthsToDecimal(row.quantity),
            vatRate: basisPointsToDecimal(row.vatRate),
            lineTotal: centsToDecimal(row.lineTotal),
            lineGross: row.lineGross === null ? null : centsToDecimal(row.lineGross),
            correctsLineId: row.correctsLineId,
            dishLineIds: links
              .filter((link) => link.saleLineId === row.id)
              .map((link) => link.dishLineId),
            under: rows.find(({ id }) => id === row.parentLineId)?.name ?? null,
          })),
        ),
      };
    });
  }

  return {
    run,
    add,
    taken,
    print,
    reopen,
    linesOfBill,
    discount,
    takeOff,
    change,
    close,
    pricedNow,
    fileCorrection,
    corrective,
  };
}

/** A total and its split, by rate in ascending order. */
export function figures(of: {
  total: string;
  vatBreakdown: readonly { rate: string; base: string; tax: string }[];
}): { total: string; split: [string, string, string][] } {
  return {
    total: of.total,
    split: of.vatBreakdown
      .map(({ rate, base, tax }): [string, string, string] => [Number(rate).toFixed(2), base, tax])
      .sort(([a], [b]) => Number(a) - Number(b)),
  };
}
