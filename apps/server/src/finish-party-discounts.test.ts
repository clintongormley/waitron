import { randomUUID } from "node:crypto";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { loginWithPin } from "@waitron/identity";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { expect, it, vi } from "vitest";
import { storedOrderTotal } from "./stored-order-lines.js";
import { eq } from "drizzle-orm";
import { computeTopSellers, resolveVenueClock } from "@waitron/reporting";
import { setTakeawayVatRate } from "@waitron/menu";
import { workingOrders, sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { readOrderRevision } from "./working-order-context.js";
import { markServed } from "./working-order-serving.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { businessDayAt, cancelRefundShare, toScale } from "@waitron/shared";
import { PINS, REASONS } from "./testing/adjustment-venue.js";
import {
  reasonIdOf,
  cancelReasonId,
  cancelItemHttp,
  cancelItemsRequest,
} from "./testing/cancel-line.js";
import { commandFor, inTx, seatWithNoAllergies } from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  makeSpecRowOfTwo,
  printSpecBill,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specRows,
} from "./testing/set-menu-spec-fixture.js";
import { send } from "./testing/bill-venue.js";
import { specTillApp } from "./testing/spec-till-app.js";

const dbOf = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

type OrderOptions = {
  allMissing?: boolean;
  onlyServed?: "Water" | "Soup";
  takeaway?: boolean;
  missingHake?: boolean;
  waters?: "1" | "2" | "group";
  bread?: boolean;
};

async function dailyBill(
  daily: number | "comp",
  bill: string | number,
  paid: string | null,
  dish: string | number,
  {
    allMissing,
    onlyServed,
    takeaway,
    waters = "1",
    bread = false,
    missingHake = false,
  }: OrderOptions,
) {
  const spec = await setupSetMenuSpecVenue(dbOf.db);
  const { venue } = spec;
  const { app, cookie } = await specTillApp(spec);
  const ordinary = await addSpecDishesToFullMenu(spec);
  const drink = daily === "comp" ? "Red wine bottle" : "Water";
  const table = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  const { partyId, tabId } = table;
  if (takeaway) {
    await inTx(venue, (tx) => setTakeawayVatRate(tx, venue.productId(drink), "21.00"));
    await venue.db
      .update(workingOrders)
      .set({ dining: "takeaway" })
      .where(eq(workingOrders.id, tabId));
  }
  const draft = await saveSetMenuDraft(
    venue,
    table,
    ...(bread ? [ordinary.Soup, ordinary.Soup] : [ordinary.Soup])
      .concat(missingHake ? ordinary.Hake : ordinary.Sirloin, venue.item(drink))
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
  const discount = async (lineId: string | null, value: string | number) => {
    const response = await app.request(`/api/working-orders/${tabId}/adjustments`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
        submissionId: randomUUID(),
        expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
        lineId,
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
  return { venue, app, cookie, headers, water, partyId, tabId, rows, spec };
}

it.each([
  [1000, 0, "19.10", "2.00", 1710, 0, "1"],
  [0, 700, "19.53", "1.86", 1767, 0, "1"],
  [0, "3.33", "17.67", "1.68", 1599, 0, "1"],
  [1000, 700, "17.76", "1.86", 1590, 0, "1"],
  [0, 0, "20.80", "1.80", 1900, 1000, "1"],
  [0, 0, "20.80", "1.80", 1900, "0.20", "1"],
  [1000, 0, "21.10", "2.00", 1910, 0, "2"],
  [0, 700, "21.39", "1.86", 1953, 0, "2"],
] as const)(
  "Finish keeps the paid prices with Daily %i, bill %s, paid %s, Water share %s, restated cents %i and Water discount %s",
  async (daily, bill, paid, overpaid, restatedTotal, dish, waters) => {
    const { venue, app, headers, water, partyId, tabId } = await dailyBill(
      daily,
      bill,
      paid,
      dish,
      { waters },
    );
    const quote = await app.request(
      `/api/parties/${partyId}/lines/${water.id}/cancellation?finish=true`,
      { headers },
    );
    expect(quote.status).toBe(200);
    const { refundValue } = (await quote.json()) as {
      refundValue: { quantity: string; gross: string };
    };
    expect(toScale(cancelRefundShare(refundValue, "0.000", "1.000"), 2)).toBe(overpaid);
    const [original] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, tabId));
    const response = await app.request(`/api/parties/${partyId}/finish`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        expectedPartyRevision: (await commandFor(venue, partyId)).expectedPartyRevision,
        expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
        submissionId: randomUUID(),
        cancellations: [
          {
            lineId: water.id,
            quantity: "1.000",
            preparationStarted: false,
            refundHandoff: true,
            reasonId: await inTx(venue, cancelReasonId),
            expectedBillRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
            expectedContext: await readCancellationContext(venue.db, partyId, water.id),
          },
        ],
      }),
    });
    const result = await response.text();
    expect(response.status, result).toBe(200);
    expect
      .soft(JSON.parse(result))
      .toEqual({ state: "closed", refunds: [{ billId: tabId, overpaid }] });
    expect(
      await venue.db
        .select({ restatedTotal: sales.restatedTotal })
        .from(sales)
        .where(eq(sales.correctsSaleId, original!.id)),
    ).toEqual([{ restatedTotal }]);
  },
);

async function reopenedDaily(
  daily: number,
  paid: string | null,
  options: OrderOptions = {},
  dish: string | number = 0,
) {
  const bill = await dailyBill(daily, 0, paid, dish, options);
  const { app, cookie, venue, tabId } = bill;
  const post = async (suffix: string, body: object = {}) => {
    const r = await send(app, cookie, "POST", `/api/working-orders/${tabId}/${suffix}`, {
      ...body,
      expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    return r.json;
  };
  await post("reopen");
  return { ...bill, post };
}
it("previews the same reduction it records when cancelling Water after a second reopening", async () => {
  const { venue, app, cookie, water, tabId, post } = await reopenedDaily(1000, "19.10");
  await post("close-reopened", { how: "unchanged" });
  await post("reopen");
  const reasonId = await inTx(venue, cancelReasonId);
  const preview = await post("adjustments/preview", {
    submissionId: randomUUID(),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
    lineId: water.id,
    reasonId,
    action: "cancel",
    note: null,
  });
  expect.soft(preview).toMatchObject({ reduction: "2.00" });
  const saved = await cancelItemHttp(venue.db, app, cookie, tabId, water.lineNo, undefined, {
    reasonId,
    preparationStarted: false,
  });

  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("17.10");
});

it("keeps the paid Daily when cancelling two Waters together", async () => {
  const { venue, app, cookie, water, tabId, rows, post } = await reopenedDaily(1000, "21.10", {
    waters: "group",
  });
  const ids = rows.filter((r) => r.productId === water.productId).map((r) => r.id);
  expect(ids).toHaveLength(2);
  const preview = await post("adjustments/preview", {
    submissionId: randomUUID(),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
    lineId: water.id,
    lineIds: ids,
    reasonId: await inTx(venue, cancelReasonId),
    action: "cancel",
    note: null,
  });
  expect(preview).toMatchObject({ reduction: "4.00" });
  const request = await cancelItemsRequest(venue.db, tabId, [ids]);
  const saved = await send(app, cookie, "POST", request.path, request.body);
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("17.10");
});

it.each([
  [0, "21.00", "8.00"],
  ["comp", "19.00", "6.00"],
] as const)(
  "regroups the paid Daily when its Sirloin is cancelled with Water discount %s",
  async (discount, paid, left) => {
    const { venue, app, cookie, tabId, rows, spec } = await reopenedDaily(
      0,
      paid,
      discount ? { onlyServed: "Water" } : {},
      discount,
    );
    const steak = rows.find((r) => r.productId === spec.productIds.Sirloin)!;
    const saved = await cancelItemHttp(venue.db, app, cookie, tabId, steak.lineNo, undefined, {
      reasonId: await inTx(venue, cancelReasonId),
      preparationStarted: false,
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe(left);
  },
);

it.each([true, false])(
  "keeps the paid Daily when cancelling Bread (Soup in Daily: %s)",
  async (inside) => {
    const { venue, tabId, rows, post, spec } = await reopenedDaily(1000, "28.10", { bread: true });
    const soup = rows.find(
      (r) => r.productId === spec.productIds.Soup && (r.setMenuRole !== null) === inside,
    )!;
    const bread = rows.find((r) => r.parentLineId === soup.id)!;
    const ask = {
      submissionId: randomUUID(),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
      lineId: bread.id,
      reasonId: await inTx(venue, cancelReasonId),
      action: "cancel",
      note: null,
    };
    expect.soft(await post("adjustments/preview", ask)).toMatchObject({ reduction: "1.50" });
    await post("adjustments", ask);
    expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("26.60");
  },
);

it("keeps regrouping printed unpaid bills (known wrong €0.10 reduction)", async () => {
  const { venue, app, cookie, water, tabId } = await reopenedDaily(1000, null);
  const saved = await cancelItemHttp(venue.db, app, cookie, tabId, water.lineNo, undefined, {
    reasonId: await inTx(venue, cancelReasonId),
    preparationStarted: false,
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("19.00");
});

it("refuses a stale Hake quote before saving the correction and binds the price to replay", async () => {
  const { venue, app, cookie, partyId, tabId, rows, spec } = await dailyBill(0, 0, "16.00", 0, {
    missingHake: true,
  });
  const lineId = rows.find((row) => row.productId === spec.productIds.Hake)!.id;
  const command = {
    submissionId: randomUUID(),
    expectedPartyRevision: (await commandFor(venue, partyId)).expectedPartyRevision,
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
    cancellations: [
      {
        lineId,
        quantity: "1.000",
        preparationStarted: false,
        refundHandoff: true,
        reasonId: await inTx(venue, cancelReasonId),
        expectedBillRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
        expectedContext: await readCancellationContext(venue.db, partyId, lineId),
      },
    ],
  };
  expect(
    (
      await send(app, cookie, "POST", `/api/parties/${partyId}/finish/preview`, {
        billId: tabId,
        expectedPartyRevision: command.expectedPartyRevision,
        expectedEdits: command.expectedEdits,
        expectedBillRevision: command.cancellations[0]!.expectedBillRevision,
        selected: [{ lineId, quantity: "1.000" }],
      })
    ).json,
  ).toEqual({ overpaid: "8.00", prices: { [lineId]: "8.00" } });
  const finish = (overpaid: string) =>
    send(app, cookie, "POST", `/api/parties/${partyId}/finish`, {
      ...command,
      expectedRefunds: [{ billId: tabId, overpaid }],
    });
  expect((await finish("0.00")).json).toMatchObject({
    code: "party.unserved_dishes",
    params: { partyId, dishes: [{ lineId }] },
  });
  expect(await venue.db.select().from(sales)).toHaveLength(1);
  const result = { state: "closed", refunds: [{ billId: tabId, overpaid: "8.00" }] };
  expect((await finish("8.00")).json).toEqual(result);
  expect((await finish("8.00")).json).toEqual(result);
  expect((await finish("7.99")).json).toMatchObject({ code: "submission.id_reused" });
  const sellers = await inTx(venue, async (tx) => {
    const clock = await resolveVenueClock(tx, venue.cfg.nodeId);
    const day = businessDayAt(clock, venue.clock.now().instant);
    return computeTopSellers(tx, { ...clock, fromBusinessDay: day, toBusinessDay: day, limit: 10 });
  });
  expect(Object.fromEntries(sellers.map((row) => [row.name, row.quantity]))).toEqual({
    Soup: "1.000",
    Hake: "0.000",
    "Daily menu": "0.000",
    Water: "1.000",
  });
});

it("prices unserved menu dishes in selection order without changing the paid bill", async () => {
  const {
    venue,
    tabId,
    rows,
    spec,
    water,
    soup,
    main: steak,
    quoteAs,
  } = await menuQuote(0, "21.00", 0);
  const later = await clockDayAfter(venue, tabId);
  using clock = vi.spyOn(venue.clock, "now");
  clock.mockImplementation(() => later.now());
  const { token } = await inTx(venue, async (tx) => {
    const [staff] = await seedPersons(tx, {
      displayName: "Anna",
      pinHash: fixturePinHash(PINS.staff),
      role: "staff",
    });
    return loginWithPin(tx, {
      deviceId: venue.cfg.origin.deviceId,
      personId: staff!.id,
      pin: PINS.staff,
    });
  });
  const staffCookie = await sessionCookieForTest(venue.db, token);
  const quote = quoteAs(staffCookie);
  expect(await quote()).toEqual({
    overpaid: "0.00",
    prices: { [soup]: "0.00", [steak]: "13.00", [water.id]: "2.00" },
  });
  expect(await quote(steak, soup)).toEqual({
    overpaid: "19.00",
    prices: { [steak]: "13.00", [soup]: "6.00", [water.id]: "2.00" },
  });
  expect(await quote(soup)).toEqual({
    overpaid: "0.00",
    prices: { [soup]: "0.00", [steak]: "19.00", [water.id]: "2.00" },
  });
  expect(await quote(steak, soup, water.id)).toMatchObject({ overpaid: "21.00" });
  expect(await specRows(spec, tabId)).toEqual(rows);
  expect(await venue.db.select().from(sales)).toHaveLength(1);
});

async function menuQuote(
  daily: number | "comp",
  paid: string,
  dish: string | number,
  onlyServed?: OrderOptions["onlyServed"],
  takeaway = false,
) {
  const order = await dailyBill(daily, 0, paid, dish, {
    takeaway,
    onlyServed,
    missingHake: daily === "comp",
    allMissing: !onlyServed,
  });
  const { venue, app, cookie, partyId, tabId, rows, spec } = order;
  const soup = rows.find((row) => row.productId === spec.productIds.Soup)!.id;
  const main = rows.find(
    (row) => row.productId === (daily === "comp" ? spec.productIds.Hake : spec.productIds.Sirloin),
  )!.id;
  const body = {
    billId: tabId,
    expectedPartyRevision: (await commandFor(venue, partyId)).expectedPartyRevision,
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
    expectedBillRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
    selected: [],
  };
  const preview = (patch: object, session = cookie) =>
    send(app, session, "POST", `/api/parties/${partyId}/finish/preview`, { ...body, ...patch });
  const quoteAs =
    (session: string) =>
    async (...ids: string[]) => {
      const selected = ids.map((lineId) => ({ lineId, quantity: "1.000" }));
      return (await preview({ selected }, session)).json;
    };
  return { ...order, soup, main, body, quote: quoteAs(cookie), quoteAs, preview };
}

it("leaves an unpriceable discounted Soup out of the refund without losing Sirloin", async () => {
  const { body, preview, quote, water, soup, main: steak } = await menuQuote(1000, "19.10", 0);
  expect((await preview({})).json).toMatchObject({ prices: { [soup]: null, [steak]: "11.10" } });
  expect.soft(await quote(steak)).toMatchObject({ prices: { [soup]: null }, overpaid: "11.10" });
  expect.soft(await quote(water.id)).toMatchObject({ prices: { [soup]: null }, overpaid: "2.00" });
  expect
    .soft(await quote(steak, soup))
    .toMatchObject({ prices: { [soup]: null }, overpaid: "11.10" });
  expect.soft(await quote(soup, steak, water.id)).toMatchObject({
    prices: { [soup]: null, [steak]: "11.10", [water.id]: "2.00" },
    overpaid: "13.10",
  });
  expect((await preview({ expectedBillRevision: body.expectedBillRevision - 1 })).json.code).toBe(
    "party.out_of_date",
  );
  expect((await preview({ selected: [{ lineId: steak, quantity: "2.000" }] })).status).toBe(400);
});

it.each([
  [false, "13.00", false, false, undefined],
  [false, "13.00", true, false, undefined],
  [false, "13.00", true, true, undefined],
  [true, "19.00", false, false, undefined],
  ["paid", "19.00", false, false, undefined],
  [true, "19.00", true, false, undefined],
  [true, "19.00", true, true, "served"],
  ["paid", "19.00", false, true, "not_listed"],
  [true, "19.00", false, true, undefined],
] as const)(
  "quotes and refunds Sirloin with free Water, both %s for %s, served %s, takeaway %s, refusal %s",
  async (all, overpaid, servedWater, takeaway, reason) => {
    const order = await menuQuote(0, "19.00", "comp", servedWater ? "Water" : undefined, takeaway);
    const { app, cookie, partyId, water, soup, main: steak, quote } = order;
    expect.soft(await quote()).toMatchObject({ prices: { [steak]: "13.00", [soup]: "0.00" } });
    const missing = servedWater ? [soup, steak] : [soup, steak, water.id];
    if (takeaway && !servedWater && !reason) {
      const read = await send(
        app,
        cookie,
        "GET",
        `/api/parties/${partyId}/lines/${water.id}/cancellation`,
      );
      expect(read.json.givenFree).toBe(true);
      expect([...(read.json.comesBackWith as string[])].sort()).toEqual([soup, steak].sort());
    }
    const selected = all === "paid" ? [soup, steak] : all ? missing : [steak];
    await checkFinish(order, missing, selected, overpaid, reason);
  },
);

it.each([false, true])(
  "refunds Wine with a free takeaway Daily according to Soup service (%s)",
  async (served) => {
    const order = await menuQuote("comp", "30.00", 0, served ? "Soup" : undefined, true);
    const { soup, main: hake, water: wine } = order;
    const missing = served ? [hake, wine.id] : [soup, hake, wine.id];
    await checkFinish(order, missing, [wine.id], "30.00", served ? "served" : undefined);
  },
);

async function checkFinish(
  { venue, app, cookie, partyId, tabId, body, quote }: Awaited<ReturnType<typeof menuQuote>>,
  missing: string[],
  selected: string[],
  overpaid: string,
  reason?: string,
) {
  const refusal = { code: "tab.free_item_with_dish", params: { reason } };
  if (reason) expect.soft(await quote(...selected)).toMatchObject(refusal);
  else expect.soft(await quote(...selected)).toMatchObject({ overpaid });
  const reasonId = await inTx(venue, cancelReasonId);
  const cancellations = await Promise.all(
    missing.map(async (lineId) => ({
      lineId,
      quantity: "1.000",
      preparationStarted: false,
      refundHandoff: selected.includes(lineId),
      reasonId,
      expectedBillRevision: body.expectedBillRevision,
      expectedContext: await readCancellationContext(venue.db, partyId, lineId),
    })),
  );
  const expectedRefunds = [{ billId: tabId, overpaid }];
  const result = await send(app, cookie, "POST", `/api/parties/${partyId}/finish`, {
    ...body,
    submissionId: randomUUID(),
    cancellations,
    expectedRefunds,
  });
  if (reason) expect(result.json).toMatchObject(refusal);
  else expect(result.json).toEqual({ state: "closed", refunds: expectedRefunds });
}
