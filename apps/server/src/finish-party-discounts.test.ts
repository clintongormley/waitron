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
import { billPayments, sales } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { readOrderRevision } from "./working-order-context.js";
import {
  businessDayAt,
  decimal,
  decimalToCents,
  cancelRefundShare,
  toScale,
} from "@waitron/shared";
import { PINS } from "./testing/adjustment-venue.js";
import { cancelReasonId, cancelItemHttp, cancelItemsRequest } from "./testing/cancel-line.js";
import { commandFor, inTx } from "./testing/party-venue.js";
import { advanceBills, type AdvanceVenue } from "./testing/advance-bills.js";
import { refundAsManager, send, statusOf } from "./testing/bill-venue.js";
import { dailyBill, reopenedDaily, type DailyOptions } from "./testing/daily-bill.js";
import { specRows } from "./testing/set-menu-spec-fixture.js";

const dbOf = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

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
      dbOf.db,
      daily,
      bill,
      paid,
      { waters, dish },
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

it("previews the same reduction it records when cancelling Water after a second reopening", async () => {
  const { venue, app, cookie, water, tabId, post } = await reopenedDaily(dbOf.db, 1000, 0, "19.10");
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
  const { venue, app, cookie, water, tabId, rows, post } = await reopenedDaily(
    dbOf.db,
    1000,
    0,
    "21.10",
    {
      waters: "group",
    },
  );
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
    const { venue, app, cookie, tabId, rows, spec } = await reopenedDaily(dbOf.db, 0, 0, paid, {
      dish: discount,
      ...(discount ? { onlyServed: "Water" as const } : {}),
    });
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
    const { venue, tabId, rows, post, spec } = await reopenedDaily(dbOf.db, 1000, 0, "28.10", {
      bread: true,
    });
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

it("keeps the Daily's 10% when cancelling Water on a printed unpaid bill", async () => {
  const { venue, app, cookie, water, tabId } = await reopenedDaily(dbOf.db, 1000, 0, null);
  const saved = await cancelItemHttp(venue.db, app, cookie, tabId, water.lineNo, undefined, {
    reasonId: await inTx(venue, cancelReasonId),
    preparationStarted: false,
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("17.10");
});

it("refuses a stale Hake quote before saving the correction and binds the price to replay", async () => {
  const { venue, app, cookie, partyId, tabId, rows, spec } = await dailyBill(
    dbOf.db,
    0,
    0,
    "16.00",
    { missingHake: true },
  );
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
  onlyServed?: DailyOptions["onlyServed"],
  takeaway = false,
  advance?: string,
) {
  const order = await dailyBill(dbOf.db, daily, 0, paid, {
    dish,
    advance,
    waterAt21: takeaway,
    onlyServed,
    missingHake: daily === "comp",
    allMissing: !onlyServed,
  });
  return quoteFor(order);
}

async function quoteFor(order: Awaited<ReturnType<typeof dailyBill>>) {
  const { venue, app, cookie, partyId, tabId, rows, spec } = order;
  const soup = rows.find((row) => row.productId === spec.productIds.Soup)!.id;
  const main = rows.find(
    (row) => row.productId === spec.productIds.Hake || row.productId === spec.productIds.Sirloin,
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
  [true, "19.00", true, true, undefined],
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

it.each(["waiting", "served", "reopen"])(
  "refunds Wine with a free takeaway Daily (%s)",
  async (scenario) => {
    const served = scenario !== "waiting";
    const order = await menuQuote("comp", "30.00", 0, served ? "Soup" : undefined, true);
    const { soup, main: hake, water: wine } = order;
    const missing = served ? [hake, wine.id] : [soup, hake, wine.id];
    if (scenario === "reopen") {
      const { venue, app, cookie, tabId, body } = order;
      const reopened = await send(app, cookie, "POST", `/api/working-orders/${tabId}/reopen`, {
        expectedRevision: body.expectedBillRevision,
      });
      expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
      const cancelled = await cancelItemHttp(venue.db, app, cookie, tabId, wine.lineNo, undefined, {
        reasonId: await inTx(venue, cancelReasonId),
        preparationStarted: false,
        closeConfirmed: true,
      });
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    } else await checkFinish(order, missing, [wine.id], "30.00");
    await payBack(order, "30.00");
    expect(await filedByRate(order)).toEqual({ "10.00": 0, "21.00": 0 });
  },
);

async function checkFinish(
  { venue, app, cookie, partyId, tabId, body, quote }: Awaited<ReturnType<typeof menuQuote>>,
  missing: string[],
  selected: string[],
  overpaid: string,
  reason?: string,
  state = "closed",
) {
  const refusal =
    reason === "bill.dish_holds_goodwill" || reason === "advance.exceeds_bill"
      ? { code: reason }
      : { code: "tab.free_item_with_dish", params: { reason } };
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
  else expect(result.json).toEqual({ state, refunds: expectedRefunds });
}

async function filedByRate({ venue }: Awaited<ReturnType<typeof menuQuote>>) {
  const gross: Record<string, number> = {};
  for (const sale of await venue.db.select().from(sales)) {
    for (const { rate, base, tax } of sale.vatBreakdown) {
      gross[rate] =
        (gross[rate] ?? 0) + decimalToCents(decimal(base)) + decimalToCents(decimal(tax));
    }
  }
  return gross;
}

it("clears both rates when only free Water was served on a takeaway Daily", async () => {
  const order = await menuQuote(0, "19.00", "comp", "Water", true);
  expect(await filedByRate(order)).toEqual({ "10.00": 1719, "21.00": 181 });
  const both = [order.main, order.soup];
  await checkFinish(order, both, both, "19.00");
  await payBack(order, "19.00");
  expect(await filedByRate(order)).toEqual({ "10.00": 0, "21.00": 0 });
});

it("returns the full Daily with one free Water served and the other waiting", async () => {
  const order = await quoteFor(
    await dailyBill(dbOf.db, 0, 0, "19.00", {
      dish: "comp",
      onlyServed: "Water",
      waters: "2",
      waterAt21: true,
    }),
  );
  const paid = [order.main, order.soup];
  const missing = [...paid, order.water.id];
  await checkFinish(order, missing, paid, "19.00", "not_listed");
  await checkFinish(order, missing, missing, "19.00");
  await payBack(order, "19.00");
  expect(await filedByRate(order)).toEqual({ "10.00": 0, "21.00": 0 });
});

it("quotes and refunds Sirloin from an advance above the remaining meal", async () => {
  const order = await menuQuote(0, "9.00", "comp", "Water", false, "10.00");
  const { venue, tabId, body, soup, main, quote } = order;
  const before = await venue.db.select().from(sales);
  expect
    .soft(await quote())
    .toEqual({ prices: { [main]: "13.00", [soup]: "0.00" }, overpaid: "0.00" });
  expect.soft(await quote(main)).toMatchObject({ prices: { [main]: "13.00" }, overpaid: "13.00" });
  expect(await inTx(venue, (tx) => readOrderRevision(tx, tabId))).toBe(body.expectedBillRevision);
  await checkFinish(order, [soup, main], [main], "13.00", undefined, "open");
  expect(await venue.db.select().from(sales)).toEqual(before);
  const [advance, cash] = await venue.db.select().from(billPayments);
  await payBack(order, "9.00", cash);
  await payBack(order, "4.00", advance);
  expect(await filedByRate(order)).toEqual({ "10.00": 600 });
});

it("clears the remaining Soup and Water shares after refunding Sirloin separately", async () => {
  const bill = await reopenedDaily(dbOf.db, 0, 0, "19.00", {
    onlyServed: "Water",
    waterAt21: true,
    dish: "comp",
  });
  const { venue, app, cookie, tabId, rows, spec } = bill;
  const steak = rows.find((row) => row.productId === spec.productIds.Sirloin)!;
  const saved = await cancelItemHttp(venue.db, app, cookie, tabId, steak.lineNo, undefined, {
    reasonId: await inTx(venue, cancelReasonId),
    preparationStarted: false,
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  await payBack(bill, "13.00");
  const order = await quoteFor(bill);
  expect(await filedByRate(order)).toEqual({ "10.00": 450, "21.00": 150 });
  const opening = await send(app, cookie, "POST", `/api/parties/${order.partyId}/finish`, {
    ...order.body,
    submissionId: randomUUID(),
  });
  expect(opening.json).toMatchObject({
    code: "party.unserved_dishes",
    params: { dishes: [{ lineId: order.soup, needsFinishPreview: true }] },
  });
  await checkFinish(order, [order.soup], [order.soup], "6.00");
  await payBack(order, "6.00");
  expect(await filedByRate(order)).toEqual({ "10.00": 0, "21.00": 0 });
});

async function payBack(
  { venue, app, cookie, personId, tabId }: Awaited<ReturnType<typeof dailyBill>>,
  amount: string,
  from?: { id: string },
) {
  const [payment] = from ? [from] : await venue.db.select().from(billPayments);
  const refund = await refundAsManager(
    { app, cookie, adminId: personId },
    tabId,
    payment!.id,
    amount,
    { overpaid: true },
  );
  expect(refund.status, JSON.stringify(refund.json)).toBe(200);
}

it("allows an advance that exactly covers the Soup", async () => {
  const order = await menuQuote(0, "13.00", "comp", "Water", false, "6.00");
  await checkFinish(order, [order.soup, order.main], [order.main], "13.00");
});

it("leaves only the Soup and then nothing to pay before payment with free Water served", async () => {
  const { venue, app, cookie, tabId, rows, spec } = await reopenedDaily(dbOf.db, 0, 0, null, {
    onlyServed: "Water",
    waterAt21: true,
    dish: "comp",
  });
  for (const [productId, left] of [
    [spec.productIds.Sirloin, "6.00"],
    [spec.productIds.Soup, "0.00"],
  ] as const) {
    const row = rows.find((r) => r.productId === productId)!;
    const saved = await cancelItemHttp(venue.db, app, cookie, tabId, row.lineNo, undefined, {
      reasonId: await inTx(venue, cancelReasonId),
      preparationStarted: false,
      closeConfirmed: left === "0.00",
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe(left);
  }
});

it("refuses a booking payment above the remaining meal before quoting Sirloin", async () => {
  const { main, quote } = await quoteFor(
    await dailyBill(dbOf.db, 0, 0, "9.00", { dish: "comp", onlyServed: "Water", booking: "10.00" }),
  );
  expect(await quote(main)).toMatchObject({
    code: "advance.exceeds_bill",
    params: { advances: "10.00", mealTotal: "6.00" },
  });
});

it("does not flag a free Daily as paid when Wine is paid", async () => {
  const order = await menuQuote("comp", "30.00", 0);
  const opening = await send(
    order.app,
    order.cookie,
    "POST",
    `/api/parties/${order.partyId}/finish`,
    { ...order.body, submissionId: randomUUID() },
  );
  expect(opening.json).toMatchObject({ code: "party.unserved_dishes" });
  const { dishes } = opening.json.params as { dishes: { lineId: string }[] };
  expect(dishes.find((d) => d.lineId === order.main)).not.toHaveProperty("needsFinishPreview");
});

it("offers what a set menu's own payment on account holds, and files it once refunded", async () => {
  const order = await menuQuote(0, "2.00", 0, undefined, false, "19.00");
  const { main, soup, water } = order;
  await checkFinish(order, [main, soup, water.id], [main, soup], "19.00", undefined, "open");
  await payBack(order, "19.00");
  expect(await filedByRate(order)).toEqual({ "10.00": 200 });
});

it.each([
  ["3.00", undefined],
  ["7.00", "advance.exceeds_bill"],
])("weighs only a booking's own %s against the remaining meal", async (booking, refusal) => {
  const paid = { "3.00": "6.00", "7.00": "2.00" }[booking]!;
  const options = { dish: "comp", onlyServed: "Water", booking, advance: "10.00" } as const;
  const order = await quoteFor(await dailyBill(dbOf.db, 0, 0, paid, options));
  const { main, soup } = order;
  await checkFinish(order, [main, soup], [main], "13.00", refusal, "open");
});

it.each([
  ["Sirloin", undefined, "21.00"],
  ["Sirloin", "19.00", "2.00"],
  ["Soup", undefined, "21.00"],
])(
  "refuses alike in the quote and at Finish once %s was part refunded, %s on account",
  async (refunded, advance, paid) => {
    const order = await menuQuote(0, paid, 0, undefined, false, advance);
    const { venue, app, cookie, personId, tabId, main, soup, water } = order;
    const at = { venue: { ...venue, app, cookie, adminId: personId } } as unknown as AdvanceVenue;
    const { restId, viewOf, press, pressBody } = advanceBills(() => at);
    const saleId = await restId(tabId);
    const { lines } = await viewOf(saleId);
    const lineIds = [
      lines.find((line) => JSON.stringify(line.descriptions).includes(refunded))!.id,
    ];
    const given = await press(
      saleId,
      await pressBody(saleId, "3.00", "cash", { purpose: "dishes", lineIds }),
    );
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const fresh = await quoteFor(order);
    expect.soft(await fresh.quote()).toMatchObject({ prices: { [main]: null, [soup]: "0.00" } });
    const missing = [main, soup, water.id];
    await checkFinish(fresh, missing, [main], "13.00", "bill.dish_holds_goodwill");
    expect(await statusOf(at.venue, tabId)).toBe("settled");
  },
);
