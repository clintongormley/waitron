import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect } from "vitest";
import { workingOrders, type Database } from "@waitron/db";
import { setTakeawayVatRate } from "@waitron/menu";
import { readBillEditState } from "../bill-editing.js";
import { readOrderRevision } from "../working-order-context.js";
import { markServed } from "../working-order-serving.js";
import { REASONS } from "./adjustment-venue.js";
import { takeBillPayment } from "./bill-payment-fixture.js";
import { send } from "./bill-venue.js";
import { reasonIdOf } from "./cancel-line.js";
import { commandFor, inTx, seatWithNoAllergies } from "./party-venue.js";
import { saveSetMenuDraft } from "./set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  makeSpecRowOfTwo,
  printSpecBill,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specRows,
} from "./set-menu-spec-fixture.js";
import { specTillApp } from "./spec-till-app.js";

export interface DailyOptions {
  advance?: string;
  waters?: "1" | "2" | "group";
  bread?: boolean;
  /** Leaves the Sirloin out, so the Soup is in no set menu. */
  starterOnly?: boolean;
  /** The Daily's Hake in place of its Sirloin, sent but not served; the Water is served. */
  missingHake?: boolean;
  /** Serves nothing. */
  allMissing?: boolean;
  /** Serves only this dish. */
  onlyServed?: "Water" | "Soup";
  /** The discount on the Water: basis points, an amount, or `comp` for free. */
  dish?: string | number;
  /** Takes the bill away, the Water at 21% VAT and the rest at 10%. */
  waterAt21?: boolean;
}

/** A served bill of a Soup, a Sirloin and a Water, the first two a Daily set menu, holding the
 * discounts given on the Daily, the bill and the Water, each basis points or an amount; paid `paid`
 * in cash, or printed unpaid when null. A `comp` Daily is free, and a Red wine bottle stands in for
 * the Water. */
export async function dailyBill(
  db: Database,
  daily: number | "comp",
  bill: string | number,
  paid: string | null,
  {
    advance,
    waters = "1",
    bread = false,
    starterOnly = false,
    missingHake = false,
    allMissing = false,
    onlyServed,
    dish = 0,
    waterAt21 = false,
  }: DailyOptions = {},
) {
  const spec = await setupSetMenuSpecVenue(db);
  const { venue } = spec;
  const { app, cookie, personId } = await specTillApp(spec);
  const ordinary = await addSpecDishesToFullMenu(spec);
  const drink = daily === "comp" ? "Red wine bottle" : "Water";
  const table = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  const { partyId, tabId } = table;
  if (waterAt21)
    await inTx(venue, async (tx) => {
      await setTakeawayVatRate(tx, venue.productId(drink), "21.00");
      await tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, tabId));
    });
  const draft = await saveSetMenuDraft(
    venue,
    table,
    ...(bread ? [ordinary.Soup, ordinary.Soup] : [ordinary.Soup])
      .concat(
        starterOnly ? [] : [missingHake ? ordinary.Hake : ordinary.Sirloin],
        venue.item(drink),
      )
      .map((menuItemId) => ({
        ...(bread && menuItemId === ordinary.Soup ? { extras: [spec.bread] } : {}),
        menuItemId,
        quantity: waters === "group" && menuItemId === venue.item(drink) ? "2" : "1",
      })),
  );
  await sendSpecDraft(spec, partyId, draft.id, "fire");
  const rows = await specRows(spec, tabId);
  const water = rows.find((row) => row.productId === venue.productId(drink))!;
  if (waters === "2") await makeSpecRowOfTwo(spec, water.id, 400);
  const headers = { "content-type": "application/json", cookie };
  const discount = async (
    lineId: string | null,
    value: string | number,
    { billId = tabId, replaces }: { billId?: string; replaces?: string } = {},
  ) => {
    const response = await app.request(`/api/working-orders/${billId}/adjustments`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        submissionId: randomUUID(),
        expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, billId)),
        lineId,
        replacesDiscountId: replaces,
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, REASONS.house)),
        ...(value === "comp"
          ? { action: "comp" }
          : typeof value === "string"
            ? { action: "discount_amount", amount: value }
            : { action: "discount_percent", percentBp: value }),
        note: null,
      }),
    });
    expect(response.ok, await response.text()).toBe(true);
  };
  if (daily) await discount(rows.find((row) => row.setMenuRole === "set_menu")!.id, daily);
  if (bill) await discount(null, bill);
  if (dish) await discount(water.id, dish);
  const command = await commandFor(venue, partyId);
  if (!allMissing)
    await inTx(venue, (tx) =>
      markServed(
        tx,
        venue.cfg,
        partyId,
        rows
          .filter((row) =>
            onlyServed
              ? onlyServed === "Soup"
                ? row.productId === spec.productIds.Soup
                : row.id === water.id
              : row.productId &&
                (waters === "2" ||
                  row.productId !== (missingHake ? spec.productIds.Hake : water.productId)) &&
                row.parentLineId === null,
          )
          .map((row) => ({ lineId: row.id, quantity: "1" })),
        { ...command, submissionId: randomUUID() },
      ),
    );
  if (advance) {
    const payment = await send(app, cookie, "POST", `/api/working-orders/${tabId}/payments`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
      submissionId: randomUUID(),
      kind: "contribution",
      amount: advance,
      method: "cash",
      tendered: advance,
      applied: advance,
      tip: "0.00",
      ownReceipt: true,
    });
    expect(payment.status, JSON.stringify(payment.json)).toBe(200);
  }
  if (paid === null) await printSpecBill(spec, partyId, tabId);
  else
    await takeBillPayment(
      specDeps(spec),
      venue.cfg,
      tabId,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        applied: paid,
        tip: "0.00",
        method: "cash",
        tendered: paid,
      },
      venue.operator,
    );
  return {
    venue,
    app,
    cookie,
    personId,
    headers,
    water,
    partyId,
    tabId,
    rows,
    ordinary,
    discount,
    spec,
  };
}

/** {@link dailyBill}, reopened as the till's Reopen does; `post` sends to the bill's own routes. */
export async function reopenedDaily(
  db: Database,
  daily: number,
  bill: string | number,
  paid: string | null,
  options: DailyOptions = {},
) {
  const fixture = await dailyBill(db, daily, bill, paid, options);
  const { app, cookie, venue, tabId } = fixture;
  const post = async (suffix: string, body: object = {}) => {
    const r = await send(app, cookie, "POST", `/api/working-orders/${tabId}/${suffix}`, {
      ...body,
      expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    return r.json;
  };
  await post("reopen");
  return { ...fixture, post };
}
