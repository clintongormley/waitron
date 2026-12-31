import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { TORTE } from "./venue-dessert.js";
import { bookings } from "@waitron/bookings";
import { issueBookingPayment, venueToday } from "./booked-party.js";
import { takeOffBookingAdvance } from "../booking-advance-take-off.js";
import { ALL_MODULES, enabledBookingPayments } from "../modules.js";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect } from "vitest";
import { devices, printers, workingOrders, type Database } from "@waitron/db";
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
  booking?: string;
  advance?: string;
  waters?: "1" | "2" | "group";
  bread?: boolean;
  /** Leaves the Sirloin out, so the Soup is in no set menu. */
  starterOnly?: boolean;
  /** The Daily's Hake in place of its Sirloin, sent but not served; the Water is served. */
  missingHake?: boolean;
  hakePrice?: string;
  tart?: boolean;
  holdSoupAndSirloin?: boolean;
  /** A Special of the Soup and a Sea bass in place of the Daily, with a Red wine bottle for the Water. */
  oneSpecial?: boolean;
  /** Serves nothing. */
  allMissing?: boolean;
  /** Serves only this dish. */
  onlyServed?: "Water" | "Soup";
  /** The discount on the Water: basis points, an amount, or `comp` for free. */
  dish?: string | number;
  /** Two Special menus in place of the Daily, a Soup and a Sea bass each: `daily` is the first one's
   * discount and `second` the other's. `served` counts the dishes from 0 as the bill lists them:
   * the Soups, both Sea bass, then the Waters. `thirdSoup` adds a Soup on no menu; `sirloin`
   * makes the second menu a Daily, with a Sirloin for its Sea bass. */
  twoSpecials?: {
    second?: string | number;
    served: number[];
    thirdSoup?: boolean;
    sirloin?: boolean;
  };
  /** Takes the bill away, the Water and any `wine` at 21% VAT and the rest at 10%. */
  waterAt21?: boolean;
  /** Adds a Red wine bottle, at the Water's rate. */
  wine?: boolean;
}

/** A served bill of a Soup, a Sirloin and a Water, the first two a Daily set menu, holding the
 * discounts given on the Daily, the bill and the Water, each basis points or an amount; paid `paid`
 * in cash, or printed unpaid when null, left open when undefined. A `comp` Daily is free,
 * and a Red wine bottle stands in for the Water. */
export async function dailyBill(
  db: Database,
  daily: number | string,
  bill: string | number,
  paid: string | null | undefined,
  {
    booking,
    advance,
    waters = "1",
    bread = false,
    starterOnly = false,
    missingHake = false,
    hakePrice,
    tart = false,
    holdSoupAndSirloin = false,
    oneSpecial = false,
    allMissing = false,
    onlyServed,
    dish = 0,
    waterAt21 = false,
    twoSpecials,
    wine = false,
  }: DailyOptions = {},
) {
  const spec = await setupSetMenuSpecVenue(db, hakePrice);
  const { venue } = spec;
  const { app, cookie, personId } = await specTillApp(spec);
  const ordinary = await addSpecDishesToFullMenu(spec);
  const drink = daily === "comp" || (oneSpecial && !tart) ? "Red wine bottle" : "Water";
  const tableId = await venue.table(randomUUID());
  const table = await seatWithNoAllergies(venue, tableId);
  const { partyId, tabId } = table;
  if (waterAt21)
    await inTx(venue, async (tx) => {
      for (const name of wine ? [drink, "Red wine bottle"] : [drink])
        await setTakeawayVatRate(tx, venue.productId(name), "21.00");
      await tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, tabId));
    });
  const main = oneSpecial ? "Sea bass" : missingHake ? "Hake" : "Sirloin";
  const special = [ordinary.Soup, ordinary["Sea bass"]];
  const draft = await saveSetMenuDraft(
    venue,
    table,
    ...(twoSpecials
      ? [
          ...special,
          ...(twoSpecials.sirloin ? [ordinary.Soup, ordinary.Sirloin] : special),
          ...(twoSpecials.thirdSoup ? [ordinary.Soup] : []),
          ...(waters === "2" ? [venue.item(drink)] : []),
        ]
      : [
          ...(bread ? [ordinary.Soup, ordinary.Soup] : [ordinary.Soup]),
          ...(starterOnly ? [] : [ordinary[main]]),
        ]
    )
      .concat(
        venue.item(drink),
        tart ? [venue.item(TORTE)] : [],
        wine ? [venue.item("Red wine bottle")] : [],
      )
      .map((menuItemId) => ({
        ...(bread && menuItemId === ordinary.Soup ? { extras: [spec.bread] } : {}),
        menuItemId,
        quantity: waters === "group" && menuItemId === venue.item(drink) ? "2" : "1",
      })),
  );
  await sendSpecDraft(
    spec,
    partyId,
    draft.id,
    holdSoupAndSirloin ? [ordinary["Sea bass"], venue.item(drink)] : "fire",
  );
  const rows = await specRows(spec, tabId);
  const water = rows.find((row) => row.productId === venue.productId(drink))!;
  if (waters === "2" && !twoSpecials) await makeSpecRowOfTwo(spec, water.id, 400);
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
  const menus = rows.filter((row) => row.setMenuRole === "set_menu");
  if (daily) await discount(menus[0]!.id, daily);
  if (twoSpecials?.second) await discount(menus[1]!.id, twoSpecials.second);
  if (bill) await discount(null, bill);
  if (dish) await discount(water.id, dish);
  const command = await commandFor(venue, partyId);
  if (!allMissing)
    await inTx(venue, (tx) =>
      markServed(
        tx,
        venue.cfg,
        partyId,
        (twoSpecials
          ? holdSoupAndSirloin
            ? rows.filter(
                (row) => row.id === water.id || row.productId === spec.productIds["Sea bass"],
              )
            : rows.filter((r) => r.productId).filter((_r, i) => twoSpecials.served.includes(i))
          : rows.filter((row) =>
              tart
                ? row.id === water.id || row.productId === spec.productIds["Sea bass"]
                : onlyServed
                  ? onlyServed === "Soup"
                    ? row.productId === spec.productIds.Soup
                    : row.id === water.id
                  : row.productId &&
                    (waters === "2" ||
                      row.productId !== (missingHake ? spec.productIds.Hake : water.productId)) &&
                    row.parentLineId === null,
            )
        ).map((row) => ({ lineId: row.id, quantity: "1" })),
        { ...command, submissionId: randomUUID() },
      ),
    );
  if (booking) {
    await venue.db.update(printers).set({ hasCashDrawer: true });
    await venue.db.update(devices).set({ cashDrawerPrinterId: devices.receiptPrinterId });
    const day = venueToday();
    const [row] = await inTx(venue, async (tx) =>
      tx
        .insert(bookings)
        .values({
          ...(await bookingSlot(tx, day, "21:00")),
          partySize: 40,
          contactName: "Acme SL",
          tableId,
          createdBy: personId,
        })
        .returning({ id: bookings.id }),
    );
    const advanceSaleId = await issueBookingPayment(
      { venue: { ...venue, adminId: personId } },
      { bookingId: row!.id, tableId, day },
      { invoice: "ticket", amount: booking },
    );
    await inTx(venue, (tx) =>
      takeOffBookingAdvance(
        tx,
        { ...specDeps(spec), bookingPayments: enabledBookingPayments(ALL_MODULES) },
        venue.cfg,
        { workingOrderId: tabId, advanceSaleId, submissionId: randomUUID() },
        venue.operator,
      ),
    );
  }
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
  else if (paid !== undefined)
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
    hasAssignedDrawer: Boolean(booking),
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
  daily: number | string,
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
