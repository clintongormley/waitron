import { randomUUID } from "node:crypto";
import { readPendingDiscounts } from "@waitron/adjustments";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { loginWithPin } from "@waitron/identity";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { describe, expect, it, vi } from "vitest";
import { storedOrderTotal } from "./stored-order-lines.js";
import { eq } from "drizzle-orm";
import { computeTopSellers, resolveVenueClock } from "@waitron/reporting";
import { adjustments, billPayments, saleLines, sales, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { readBillBalance } from "./bill-balance.js";
import { closedBillMoney } from "./closed-bill-money.js";
import { readCancellationContext } from "./line-cancel-context.js";
import { readOrderRevision } from "./working-order-context.js";
import {
  businessDayAt,
  decimal,
  decimalToCents,
  cancelRefundShare,
  subtractDecimal,
  toScale,
} from "@waitron/shared";
import { PINS, REASONS } from "./testing/adjustment-venue.js";
import {
  cancelReasonId,
  cancelItemHttp,
  cancelItemsRequest,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { ask, giveBackBody } from "./testing/full-invoice-give-back.js";
import { commandFor, inTx } from "./testing/party-venue.js";
import { advanceBills, type AdvanceVenue } from "./testing/advance-bills.js";
import { refundAsManager, send, statusOf } from "./testing/bill-venue.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { dailyBill, reopenedDaily, type DailyOptions } from "./testing/daily-bill.js";
import { specRows } from "./testing/set-menu-spec-fixture.js";

const dbOf = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

it.each<
  [number, string | number, string, string, number, string | number, "1" | "2", string?, boolean?]
>([
  [1000, 0, "19.10", "2.00", 1710, 0, "1"],
  [0, 700, "19.53", "1.86", 1767, 0, "1"],
  [0, "3.33", "17.67", "1.68", 1567, 0, "1", "2.00"],
  [1000, 700, "17.76", "1.86", 1590, 0, "1"],
  [0, 0, "20.80", "1.80", 1900, 1000, "1"],
  [0, 0, "20.80", "1.80", 1900, "0.20", "1"],
  [1000, 0, "21.10", "2.00", 1910, 0, "2"],
  [0, 700, "21.39", "1.86", 1953, 0, "2"],
  [0, "3.33", "4.67", "1.17", 267, 0, "1", "2.00", true],
])(
  "Finish takes the Water off with Daily %i, bill %s, paid %s, its paid share %s, restated cents %i and Water discount %s",
  async (
    daily,
    bill,
    paid,
    overpaid,
    restatedTotal,
    dish,
    waters,
    back = overpaid,
    starterOnly,
  ) => {
    const billFixture = await dailyBill(dbOf.db, daily, bill, paid, { waters, dish, starterOnly });
    const { venue, app, headers, water, partyId, tabId } = billFixture;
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
            removeCharge: true,
            reasonId: await inTx(venue, cancelReasonId),
            expectedBillRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
            expectedContext: await readCancellationContext(venue.db, partyId, water.id),
          },
        ],
      }),
    });
    const result = await response.text();
    expect(response.status, result).toBe(200);
    expect.soft(JSON.parse(result)).toEqual({ state: "open", changedBillIds: [tabId] });
    await payBackAndClose(billFixture, back);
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
  const billFixture = await dailyBill(dbOf.db, 0, 0, "16.00", { missingHake: true });
  const { venue, app, cookie, partyId, tabId, rows, spec } = billFixture;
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
        removeCharge: true,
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
  ).toEqual({ overpaid: "8.00" });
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
  const result = { state: "open", changedBillIds: [tabId] };
  expect((await finish("8.00")).json).toEqual(result);
  expect((await finish("8.00")).json).toEqual(result);
  expect((await finish("7.99")).json).toMatchObject({ code: "submission.id_reused" });
  await payBackAndClose(billFixture, "8.00");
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

it("quotes a selection of unserved menu dishes without changing the paid bill", async () => {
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
  });
  expect(await quote(steak, soup)).toEqual({
    overpaid: "19.00",
  });
  expect(await quote(soup)).toEqual({
    overpaid: "0.00",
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
  bill: string | number = 0,
  more: DailyOptions = {},
) {
  const order = await dailyBill(dbOf.db, daily, bill, paid, {
    dish,
    advance,
    waterAt21: takeaway,
    onlyServed,
    missingHake: daily === "comp",
    allMissing: !onlyServed,
    ...more,
  });
  return quoteFor(order);
}

async function quoteFor(order: Awaited<ReturnType<typeof dailyBill>>) {
  const { venue, app, cookie, partyId, tabId, rows, spec } = order;
  const soup = rows.find((row) => row.productId === spec.productIds.Soup)!.id;
  const main = rows.find(
    (row) =>
      row.productId !== null && row.productId !== spec.productIds.Soup && row.parentLineId === null,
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

it("prices a discounted Soup at nothing until Sirloin is chosen, then at its full price", async () => {
  const { body, preview, quote, water, soup, main: steak } = await menuQuote(1000, "19.10", 0);
  expect(await quote(soup)).toEqual({ overpaid: "0.00" });
  expect.soft(await quote(steak)).toMatchObject({ overpaid: "11.10" });
  expect.soft(await quote(water.id)).toMatchObject({ overpaid: "2.00" });
  expect.soft(await quote(steak, soup)).toMatchObject({ overpaid: "17.10" });
  expect.soft(await quote(soup, steak, water.id)).toMatchObject({
    overpaid: "19.10",
  });
  expect((await preview({ expectedBillRevision: body.expectedBillRevision - 1 })).json.code).toBe(
    "party.out_of_date",
  );
  expect((await preview({ selected: [{ lineId: steak, quantity: "2.000" }] })).status).toBe(400);
});

it.each([
  ["Soup then Sirloin", false, undefined],
  ["Sirloin then Soup", true, undefined],
  ["Sirloin then Soup, the Water served", true, "Water"],
] as const)(
  "gives back the paid 4.75 of a Daily at a quarter of its price, chosen %s",
  async (_what, sirloinFirst, served) => {
    const order = await menuQuote(7500, "6.75", 0, served);
    const { quote, soup, main: steak, water } = order;
    expect.soft(await quote()).toEqual({ overpaid: "0.00" });
    expect.soft(await quote(steak)).toEqual({ overpaid: "-1.25" });
    expect.soft(await quote(soup)).toEqual({ overpaid: "0.00" });
    const chosen = sirloinFirst ? [steak, soup] : [soup, steak];
    expect.soft(await quote(...chosen)).toEqual({
      overpaid: "4.75",
    });
    await checkFinish(order, served ? chosen : [...chosen, water.id], chosen, "4.75");
  },
);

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
    expect.soft(await quote(steak)).toEqual({ overpaid: "13.00" });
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
      });
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
    } else await checkFinish(order, missing, [wine.id], "30.00");
    await payBackAndClose(order, "30.00");
    expect(await filedByRate(order)).toEqual({ "10.00": 0, "21.00": 0 });
  },
);

const hake = { missingHake: true, allMissing: false };
const twoSoups = { missingHake: true, bread: true };
it.each<
  [
    what: string,
    discounts: [daily: number, bill: string | number, water: string | number],
    paid: string,
    back: string,
    chosen: ("soup" | "main" | "water")[],
    more?: DailyOptions,
    at21?: number,
  ]
>([
  ["Hake, 25% off the bill", [0, 2500, 0], "12.00", "6.00", ["main"], hake],
  ["Hake, 5.00 off the bill", [0, "5.00", 0], "11.00", "8.00", ["main"], hake],
  ["Hake, 10.00 off a bill then of 8.00", [0, "10.00", 0], "6.00", "6.00", ["main"], hake],
  ["Hake, 10% off its menu", [1000, 0, 0], "14.60", "6.60", ["main"], hake],
  ["Hake, 10% off its menu, 7% off the bill", [1000, 700, 0], "13.58", "6.14", ["main"], hake],
  ["Hake, 0.50 off the Water", [0, 0, "0.50"], "15.50", "8.00", ["main"], hake],
  [
    "Hake, two VAT rates",
    [0, 2500, 0],
    "12.00",
    "6.00",
    ["main"],
    { ...hake, waterAt21: true },
    150,
  ],
  ["Soup alone, 7% off the bill", [0, 700, 0], "19.53", "0.00", ["soup"]],
  ["Soup and Sirloin, 7% off the bill", [0, 700, 0], "19.53", "17.67", ["main", "soup"]],
  ["everything, 7% off the bill", [0, 700, 0], "19.53", "19.53", ["soup", "main", "water"]],
  ["one of two Soups, 50% off the bill", [0, 5000, 0], "12.50", "3.75", ["soup"], twoSoups],
  ["Sirloin, 3.33 off the bill", [0, "3.33", 0], "17.67", "13.00", ["main"]],
  [
    "one of two Soups with no menu, the Water free, 3.33 off the bill",
    [0, "3.33", "comp"],
    "11.67",
    "7.50",
    ["soup"],
    { bread: true, starterOnly: true, waterAt21: true },
    88,
  ],
  ["nothing, 25% off the bill", [0, 2500, 0], "15.75", "0.00", []],
])(
  "Finish gives back what never came at its discounted price: %s",
  async (_what, [daily, bill, dish], paid, back, chosen, more = {}, at21 = 0) => {
    const order = await menuQuote(
      daily,
      paid,
      dish,
      undefined,
      more.waterAt21,
      undefined,
      bill,
      more,
    );
    const { venue, tabId, soup, main, water, rows } = order;
    const dishes = rows.filter((row) => row.productId !== null && row.parentLineId === null);
    await checkFinish(
      order,
      more.allMissing === false ? [main] : dishes.map(({ id }) => id),
      chosen.map((name) => ({ soup, main, water: water.id })[name]),
      back,
    );
    if (back !== "0.00") await payBackAndClose(order, back);
    const left = decimalToCents(decimal(paid)) - decimalToCents(decimal(back));
    const total = await inTx(venue, (tx) => storedOrderTotal(tx, tabId));
    expect.soft(decimalToCents(total)).toBe(left);
    const filed = await venue.db.select().from(sales);
    expect.soft(filed).toHaveLength(back === "0.00" ? 1 : 2);
    expect({ "10.00": 0, "21.00": 0, ...(await filedByRate(order)) }).toEqual({
      "10.00": left - at21,
      "21.00": at21,
    });
  },
);

it.each([
  ["5.00", "11.00", null, "0.00"],
  [2500, "12.00", "6.00", "6.00"],
])(
  "prices the Hake with %s off a bill paid %s at %s once 1.00 was given back on the Water",
  async (bill, paid, price, back) => {
    const order = await menuQuote(0, paid, 0, undefined, false, undefined, bill, hake);
    const { venue, tabId, main, quote } = order;
    await giveBackOn(order, (line) => line.productId === order.water.productId);
    expect.soft(await quote()).toEqual({ overpaid: "0.00" });
    const chosen = await quote(main);
    if (price === null) {
      const json = { code: "bill.dish_holds_goodwill", params: { workingOrderId: tabId } };
      expect.soft(chosen).toMatchObject(json);
      const refused = await askFinish(order, [main], [main], {});
      expect.soft(refused).toMatchObject({ status: 409, json });
    } else expect.soft(chosen).toEqual({ overpaid: back });
    await checkFinish(order, [main], price === null ? [] : [main], back);
    if (back !== "0.00") await payBackAndClose(order, back);
    const left = subtractDecimal(decimal(paid), decimal(back));
    expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe(left);
    const filed = await venue.db.select().from(sales);
    expect(filed.reduce((sum, { total }) => sum + total, 0)).toBe(decimalToCents(left) - 100);
  },
);

it.each(["Soup first", "Bass first", "Bass alone"])(
  "counts the 1.00 goodwill once with %s",
  async (choice) => {
    const order = await quoteFor(
      await dailyBill(dbOf.db, 0, 0, "48.00", {
        twoSpecials: { thirdSoup: true, served: [1, 3, 5] },
      }),
    );
    const { rows, quote } = order;
    await giveBackOn(order, (line) => line.lineGross === 600);
    const dishes = rows.filter((row) => row.productId !== null).map(({ id }) => id);
    const [soup, lastSoup, bass] = [dishes[0]!, dishes[2]!, dishes[4]!];
    const missing = [soup, lastSoup, bass];
    expect.soft(await quote(bass, soup)).toEqual({
      overpaid: "20.00",
    });
    expect.soft(await quote(bass)).toMatchObject({ overpaid: "14.00" });
    if (choice === "Bass alone") {
      await checkFinish(order, missing, [bass], "14.00");
      return;
    }
    const picked = choice === "Soup first" ? [soup, bass] : [bass, soup];
    await checkFinish(order, [...picked, lastSoup], picked, "20.00");
    await payBackAndClose(order, "20.00");
    expect(await filedByRate(order)).toEqual({ "10.00": 2700 });
  },
);

it.each<
  [
    what: string,
    discounts: [first: string, bill: string | number],
    paid: string,
    options: DailyOptions,
    unserved: number[],
    back: string,
  ]
>([
  [
    "6.00 off one, a third off the other, 25% off the bill",
    ["6.00", 2500],
    "22.00",
    { twoSpecials: { second: 3333, served: [2, 4] } },
    [0, 1, 3],
    "6.25",
  ],
  [
    "6.00 off one, 12.00 off the bill, taken away",
    ["6.00", "12.00"],
    "26.00",
    { twoSpecials: { served: [1, 2, 4, 5] }, waters: "2", waterAt21: true },
    [0, 3],
    "20.00",
  ],
])(
  "quotes the refund Finish records for two Specials: %s",
  async (_what, [first, bill], paid, options, unserved, back) => {
    const order = await quoteFor(await dailyBill(dbOf.db, first, bill, paid, options));
    const { venue, tabId, rows, quote } = order;
    const dishes = rows.filter((row) => row.productId !== null);
    const missing = unserved.map((at) => dishes[at]!.id);
    const shown = (await quote(...missing)) as { overpaid: string };
    const expectedRefunds = [{ billId: tabId, overpaid: shown.overpaid }];
    const finished = await askFinish(order, missing, missing, { expectedRefunds });
    expect(finished.json).toEqual({ state: "open", changedBillIds: [tabId] });
    expect(shown.overpaid).toBe(back);
    expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe(
      subtractDecimal(decimal(paid), decimal(back)),
    );
  },
);

it.each(["0.00", "-2.49"])(
  "rejects a stale Hake quote of %s when losing the discount leaves 2.50 owing",
  async (overpaid) => {
    const order = await menuQuote(7500, "5.50", 0, undefined, false, undefined, 0, hake);
    const { venue, partyId, tabId, main, quote } = order;
    expect(await quote(main)).toEqual({ overpaid: "-2.50" });
    const expectedRefunds = [{ billId: tabId, overpaid }];
    expect.soft(await askFinish(order, [main], [main], { expectedRefunds })).toMatchObject({
      status: 409,
      json: { code: "party.unserved_dishes", params: { partyId } },
    });
    expect.soft(await venue.db.select().from(sales)).toHaveLength(1);
    expect(
      await venue.db
        .select({ status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, tabId)),
    ).toEqual([{ status: "settled" }]);
    expect.soft(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("5.50");
    expect(await inTx(venue, (tx) => closedBillMoney(tx, [tabId]))).toEqual(
      new Map([[tabId, { kept: 550, owed: 0 }]]),
    );
  },
);

async function giveBackOn(
  { venue, app, cookie, tabId }: Awaited<ReturnType<typeof menuQuote>>,
  which: (line: typeof saleLines.$inferSelect) => boolean,
) {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, tabId));
  const lines = await venue.db.select().from(saleLines).where(eq(saleLines.saleId, sale!.id));
  const lineIds = [lines.find(which)!.id];
  const reasonId = await inTx(venue, (tx) => reasonIdOf(tx, REASONS.house));
  const request = ask("dishes", "1.00", { lineIds });
  const body = await giveBackBody({ app }, cookie, sale!.id, request, reasonId);
  const given = await send(app, cookie, "POST", `/api/transactions/${sale!.id}/give-back`, {
    ...body,
    drawer: "none",
  });
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

async function checkFinish(
  order: Awaited<ReturnType<typeof menuQuote>>,
  missing: string[],
  selected: string[],
  overpaid: string,
  reason?: string,
) {
  const { tabId, quote } = order;
  const refusal =
    reason === "bill.dish_holds_goodwill" || reason === "advance.exceeds_bill"
      ? { code: reason }
      : { code: "tab.free_item_with_dish", params: { reason } };
  if (reason) expect.soft(await quote(...selected)).toMatchObject(refusal);
  else expect.soft(await quote(...selected)).toMatchObject({ overpaid });
  const expectedRefunds = [{ billId: tabId, overpaid }];
  const result = await askFinish(
    order,
    missing,
    selected,
    selected.length > 0 ? { expectedRefunds } : {},
  );
  if (reason) expect(result.json).toMatchObject(refusal);
  else if (selected.length > 0) {
    expect(result.json).toEqual({ state: "open", changedBillIds: [tabId] });
    expect(
      await inTx(order.venue, (tx) => readBillBalance(tx, tabId, { now: null })),
    ).toMatchObject({ status: "open", overpaid });
  } else expect(result.json).toEqual({ state: "closed" });
}

async function askFinish(
  { venue, app, cookie, partyId, body }: Awaited<ReturnType<typeof menuQuote>>,
  missing: string[],
  selected: string[],
  more: object,
  reasons?: Map<string, string>,
) {
  const reasonId = await inTx(venue, cancelReasonId);
  const cancellations = await Promise.all(
    missing.map(async (lineId) => ({
      lineId,
      quantity: "1.000",
      preparationStarted: false,
      removeCharge: selected.includes(lineId),
      reasonId: reasons?.get(lineId) ?? reasonId,
      expectedBillRevision: body.expectedBillRevision,
      expectedContext: await readCancellationContext(venue.db, partyId, lineId),
    })),
  );
  return send(app, cookie, "POST", `/api/parties/${partyId}/finish`, {
    ...body,
    submissionId: randomUUID(),
    cancellations,
    ...more,
  });
}

async function filedByRate({ venue }: Pick<Awaited<ReturnType<typeof dailyBill>>, "venue">) {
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
  await payBackAndClose(order, "19.00");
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
  await payBackAndClose(order, "19.00");
  expect(await filedByRate(order)).toEqual({ "10.00": 0, "21.00": 0 });
});

it("quotes and refunds Sirloin from an advance above the remaining meal", async () => {
  const order = await menuQuote(0, "9.00", "comp", "Water", false, "10.00");
  const { venue, tabId, body, soup, main, quote } = order;
  const before = await venue.db.select().from(sales);
  expect.soft(await quote()).toEqual({ overpaid: "0.00" });
  expect.soft(await quote(main)).toMatchObject({ overpaid: "13.00" });
  expect(await inTx(venue, (tx) => readOrderRevision(tx, tabId))).toBe(body.expectedBillRevision);
  await checkFinish(order, [soup, main], [main], "13.00");
  expect(await venue.db.select().from(sales)).toEqual(before);
  const [advance, cash] = await venue.db.select().from(billPayments);
  await payBack(order, "9.00", cash);
  await payBackAndClose(order, "4.00", advance);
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
  await payBackAndClose(bill, "13.00");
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
  await payBackAndClose(order, "6.00");
  expect(await filedByRate(order)).toEqual({ "10.00": 0, "21.00": 0 });
});

it.each([
  ["Soup", "4.67", 0, true],
  ["Water", "2.00", 267, true],
  ["Water", "2.00", 267, false],
] as const)(
  "takes off the %s for %s with 3.33 off after the Hake broke up the paid menu, %i cents left filed (quoted: %s)",
  async (dish, back, filed, quoted) => {
    const bill = await reopenedDaily(dbOf.db, 0, "3.33", "12.67", {
      missingHake: true,
      allMissing: true,
    });
    const { venue, app, cookie, tabId, rows, spec, water } = bill;
    const hakeRow = rows.find((row) => row.productId === spec.productIds.Hake)!;
    const saved = await cancelItemHttp(venue.db, app, cookie, tabId, hakeRow.lineNo, undefined, {
      reasonId: await inTx(venue, cancelReasonId),
      preparationStarted: false,
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    await payBackAndClose(bill, "8.00");
    const soup = rows.find((row) => row.productId === spec.productIds.Soup)!.id;
    const order = await quoteFor(bill);
    const missing = [soup, water.id];
    const selected = [dish === "Soup" ? soup : water.id];
    if (quoted) await checkFinish(order, missing, selected, back);
    else
      expect((await askFinish(order, missing, selected, {})).json).toEqual({
        state: "open",
        changedBillIds: [tabId],
      });
    await payBackAndClose(order, back);
    expect(await filedByRate(order)).toEqual({ "10.00": filed });
  },
);

async function closeAfterRefund({
  venue,
  app,
  cookie,
  tabId,
}: Awaited<ReturnType<typeof dailyBill>>) {
  expect(await statusOf(venue, tabId)).toBe("open");
  const closed = await pressClose({ db: venue.db, app }, cookie, tabId);
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
}

async function payBackAndClose(...args: Parameters<typeof payBack>) {
  await payBack(...args);
  await closeAfterRefund(args[0]);
}

async function payBack(
  { venue, app, cookie, personId, tabId, hasAssignedDrawer }: Awaited<ReturnType<typeof dailyBill>>,
  amount: string,
  from?: { id: string },
) {
  const [payment] = from ? [from] : await venue.db.select().from(billPayments);
  const refund = await refundAsManager(
    { app, cookie, adminId: personId },
    tabId,
    payment!.id,
    amount,
    { overpaid: true, ...(!hasAssignedDrawer && { drawer: "none" }) },
  );
  expect(refund.status, JSON.stringify(refund.json)).toBe(200);
}

it("allows an advance that exactly covers the Soup", async () => {
  const order = await menuQuote(0, "13.00", "comp", "Water", false, "6.00");
  await checkFinish(order, [order.soup, order.main], [order.main], "13.00");
});

it.each([
  ["10.00", "9.10"],
  ["8.00", "11.10"],
])(
  "takes the Sirloin off a tenth-off Daily with an advance of %s and %s in cash",
  async (advance, paid) => {
    const order = await menuQuote(1000, paid, 0, undefined, false, advance);
    const { soup, main, water } = order;
    await checkFinish(order, [soup, main, water.id], [main], "11.10");
    expect(await filedByRate(order)).toEqual({ "10.00": 1910 });
    const [onAccount, cash] = await order.venue.db.select().from(billPayments);
    await payBack(order, paid, cash);
    if (paid === "9.10") await payBack(order, "2.00", onAccount);
    await closeAfterRefund(order);
    expect(await filedByRate(order)).toEqual({ "10.00": 800 });
  },
);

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
    });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe(left);
  }
});

it("quotes Sirloin in full and closes once the guests' cash and the booking's payment above the meal are given back", async () => {
  const order = await quoteFor(
    await dailyBill(dbOf.db, 0, 0, "9.00", { dish: "comp", onlyServed: "Water", booking: "10.00" }),
  );
  const { main, soup, quote } = order;
  expect(await quote(main)).toEqual({
    overpaid: "13.00",
  });
  await checkFinish(order, [main, soup], [main], "13.00");
  const [booking, cash] = await order.venue.db.select().from(billPayments);
  await payBack(order, "9.00", cash);
  await payBackAndClose(order, "4.00", booking);
  expect(await filedByRate(order)).toEqual({ "10.00": 600 });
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

it.each([
  ["3.00", "6.00", ["6.00", "7.00"]],
  ["7.00", "2.00", ["2.00", "10.00", "1.00"]],
])(
  "closes once the cash, the payment on account and a booking's own %s are each given back",
  async (booking, paid, back) => {
    const options = { dish: "comp", onlyServed: "Water", booking, advance: "10.00" } as const;
    const order = await quoteFor(await dailyBill(dbOf.db, 0, 0, paid, options));
    await checkFinish(order, [order.main, order.soup], [order.main], "13.00");
    const newestFirst = (await order.venue.db.select().from(billPayments)).reverse();
    expect(newestFirst.map(({ method }) => method)).toEqual(["cash", "cash", "booking_advance"]);
    for (const [i, amount] of back.entries()) await payBack(order, amount, newestFirst[i]);
    await closeAfterRefund(order);
    expect(await filedByRate(order)).toEqual({ "10.00": 600 });
  },
);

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
    const { id } = lines.find((line) => JSON.stringify(line.descriptions).includes(refunded))!;
    const dishes = { purpose: "dishes", lineIds: [id] };
    const given = await press(saleId, {
      ...(await pressBody(saleId, "3.00", "cash", dishes)),
      drawer: "none",
    });
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const fresh = await quoteFor(order);
    expect.soft(await fresh.quote(soup)).toEqual({ overpaid: "0.00" });
    await checkFinish(fresh, [main, soup, water.id], [main], "13.00", "bill.dish_holds_goodwill");
    expect(await statusOf(at.venue, tabId)).toBe("settled");
  },
);

const plain = (bill: string | number, paid: string, more: DailyOptions = {}) =>
  menuQuote(0, paid, 0, undefined, false, undefined, bill, { starterOnly: true, ...more });
const idOf = (
  { rows, venue }: Awaited<ReturnType<typeof menuQuote>>,
  name: "Water" | "Red wine bottle",
) => rows.find((row) => row.productId === venue.productId(name))!.id;

it.each<
  [
    what: string,
    bill: string | number,
    paid: string,
    dish: "Water" | "Red wine bottle",
    back: string,
    filed: [at10: number, at21: number],
    more?: DailyOptions,
  ]
>([
  ["a Water with 1.42% off", 142, "7.89", "Water", "1.98", [591, 0]],
  [
    "a Wine when the 10.00 off covers what is left",
    "10.00",
    "28.00",
    "Red wine bottle",
    "28.00",
    [0, 0],
    { wine: true },
  ],
  [
    "a Wine at 21% with 5.00 off",
    "5.00",
    "33.00",
    "Red wine bottle",
    "30.00",
    [225, 75],
    { wine: true, waterAt21: true },
  ],
])(
  "gives back what cancelling before paying would save, with no set menu: %s",
  async (_what, bill, paid, dish, back, [at10, at21], more) => {
    const order = await plain(bill, paid, more);
    const missing = order.rows
      .filter((row) => row.productId && !row.parentLineId)
      .map(({ id }) => id);
    await checkFinish(order, missing, [idOf(order, dish)], back);
    await payBackAndClose(order, back);
    expect({ "10.00": 0, "21.00": 0, ...(await filedByRate(order)) }).toEqual({
      "10.00": at10,
      "21.00": at21,
    });
  },
);

it.each([
  ["3.33", "4.67", true],
  [0, "8.00", undefined],
])("asks the box for the amounts on a bill with %s off: %s paid", async (bill, paid, asked) => {
  const order = await plain(bill, paid);
  const opening = await send(
    order.app,
    order.cookie,
    "POST",
    `/api/parties/${order.partyId}/finish`,
    { ...order.body, submissionId: randomUUID() },
  );
  const { dishes } = opening.json.params as { dishes: { needsFinishPreview?: boolean }[] };
  expect(dishes.map((d) => d.needsFinishPreview)).toEqual([asked, asked]);
});

it("offers a refund worth more than is left beside a payment with its own receipt", async () => {
  const order = await plain("3.33", "1.67", { advance: "3.00" });
  const water = idOf(order, "Water");
  await checkFinish(order, [order.soup, water], [water], "2.00");
  expect(await filedByRate(order)).toEqual({ "10.00": 467 });
  const [onAccount, cash] = await order.venue.db.select().from(billPayments);
  await payBack(order, "1.67", cash);
  await payBackAndClose(order, "0.33", onAccount);
  expect(await filedByRate(order)).toEqual({ "10.00": 267 });
});

it("gives back the guests' 1.67 and then 0.33 of a booking that paid more than the discounted Soup", async () => {
  const order = await plain("3.33", "1.67", { booking: "3.00" });
  const water = idOf(order, "Water");
  const status = async () => {
    const orders = await order.venue.db.select().from(workingOrders);
    return orders.find(({ id }) => id === order.tabId)!.status;
  };
  expect.soft(await order.quote(water)).toEqual({
    overpaid: "2.00",
  });
  await checkFinish(order, [order.soup, water], [water], "2.00");
  expect(await status()).toBe("open");
  expect(await order.venue.db.select().from(sales)).toHaveLength(2);
  expect(await filedByRate(order)).toEqual({ "10.00": 467 });
  const [booking, cash] = await order.venue.db.select().from(billPayments);
  expect([booking!.method, cash!.method]).toEqual(["booking_advance", "cash"]);
  await payBack(order, "1.67", cash);
  await payBackAndClose(order, "0.33", booking);
  expect(await status()).toBe("settled");
  expect(await filedByRate(order)).toEqual({ "10.00": 267 });
  const { keptAndDeclared } = advanceBills(() => order as unknown as AdvanceVenue);
  expect(keptAndDeclared(order.tabId)).toEqual({ kept: 267, declared: 267 });
});

const specials = { twoSpecials: { second: 3333, served: [2, 4] } };
it.each([
  ["14.00 of it with its own receipt", "14.00", "8.00"],
  ["one payment", undefined, "22.00"],
] as const)(
  "reaches 6.25 for two Specials tapped one at a time, %s",
  async (_what, advance, paid) => {
    const order = await quoteFor(
      await dailyBill(dbOf.db, "6.00", 2500, paid, { ...specials, advance }),
    );
    const [soup, first, , bass] = order.rows.filter((row) => row.productId).map(({ id }) => id);
    const { quote } = order;
    expect.soft(await quote()).toEqual({
      overpaid: "0.00",
    });
    expect.soft(await quote(bass!)).toEqual({
      overpaid: "5.50",
    });
    expect.soft(await quote(bass!, first!)).toEqual({
      overpaid: "10.00",
    });
    expect.soft(await quote(bass!, first!, soup!)).toEqual({
      overpaid: "6.25",
    });
    const tapped = [bass!, first!, soup!];
    await checkFinish(order, tapped, tapped, "6.25");
    await payBackAndClose(order, "6.25", (await order.venue.db.select().from(billPayments)).at(-1));
    expect(await filedByRate(order)).toEqual({ "10.00": 1575 });
  },
);

it("shows the debt in either order until staff keep the Hake charged", async () => {
  const order = await menuQuote(7500, "5.50", 0, undefined, false, undefined, 0, {
    missingHake: true,
  });
  const { quote, soup, main, water } = order;
  expect.soft(await quote(water.id)).toEqual({ overpaid: "2.00" });
  expect.soft(await quote(water.id, main)).toEqual({ overpaid: "-0.50" });
  expect.soft(await quote(main, water.id)).toEqual({ overpaid: "-0.50" });
  await checkFinish(order, [soup, main, water.id], [water.id], "2.00");
});

it("reports the debt for all four dishes and refunds the selected three", async () => {
  const twoSpecials = { second: "12.00", served: [2] };
  const order = await quoteFor(await dailyBill(dbOf.db, "12.00", 0, "18.00", { twoSpecials }));
  const missing = order.rows.filter((row) => row.productId).map(({ id }) => id);
  const [soup, , , bass, water] = missing as [string, string, string, string, string];
  missing.splice(2, 1);
  expect.soft(await order.quote(...missing)).toEqual({
    overpaid: "-1.00",
  });
  await checkFinish(order, missing, [soup, bass, water], "10.00");
  await payBackAndClose(order, "10.00");
  expect(await filedByRate(order)).toEqual({ "10.00": 800 });
});

it.each([true, false])(
  "takes all three dishes off but cannot finish with 7.00 owing (quoted %s)",
  async (quoted) => {
    const order = await quoteFor(
      await dailyBill(dbOf.db, "12.00", 0, "14.00", {
        twoSpecials: { second: "15.00", served: [2, 4], sirloin: true },
      }),
    );
    const { venue, tabId, partyId } = order;
    const all = order.rows.filter((row) => row.productId).map(({ id }) => id);
    const missing = [all[0]!, all[1]!, all[3]!];
    expect(await order.quote(...missing)).toEqual({ overpaid: "-7.00" });
    const more = quoted ? { expectedRefunds: [{ billId: tabId, overpaid: "-7.00" }] } : {};
    expect((await askFinish(order, missing, missing, more)).json).toEqual({
      state: "open",
      changedBillIds: [tabId],
    });
    expect(await statusOf(venue, tabId)).toBe("open");
    expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("21.00");
    expect(await venue.db.select().from(sales)).toHaveLength(1);
    const current = await quoteFor(order);
    expect((await askFinish(current, [], [], {})).json).toMatchObject({
      code: "party.bill_outstanding",
      params: { partyId },
    });
  },
);

it("leaves one Soup charged when taking all three off would leave money owing", async () => {
  const twoSpecials = { second: "15.00", served: [2, 4], sirloin: true };
  const order = await quoteFor(await dailyBill(dbOf.db, "12.00", 0, "14.00", { twoSpecials }));
  const dishes = order.rows.filter((row) => row.productId).map(({ id }) => id);
  const [soup, other, , steak] = dishes as [string, string, string, string];
  const all = [soup, other, steak];
  expect(await order.quote(...all)).toEqual({ overpaid: "-7.00" });
  expect(await order.quote(steak, other)).toEqual({ overpaid: "7.00" });
  await checkFinish(order, all, [soup, steak], "7.00");
  await payBackAndClose(order, "7.00");
  expect(await filedByRate(order)).toEqual({ "10.00": 700 });
});

it("weighs a booking's payment against the bill once every chosen dish is off", async () => {
  const order = await menuQuote(2500, "27.00", 0, undefined, false, undefined, 0, {
    oneSpecial: true,
    booking: "18.00",
  });
  const { soup, main, water: wine } = order;
  await checkFinish(order, [wine.id, soup, main], [wine.id, soup], "26.00");
  const paid = await order.venue.db.select().from(billPayments);
  await payBack(
    order,
    "26.00",
    paid.find(({ method }) => method !== "booking_advance"),
  );
  await closeAfterRefund(order);
  expect(await filedByRate(order)).toEqual({ "10.00": 1900 });
});

it("gives back two Specials at a quarter of their price only together", async () => {
  const twoSpecials = { second: 7500, served: [] };
  const order = await quoteFor(
    await dailyBill(dbOf.db, 7500, 0, "11.50", { twoSpecials, allMissing: true, dish: "0.50" }),
  );
  const { quote, water } = order;
  const menus = order.rows.filter((row) => row.productId && row.id !== water.id);
  const [soup, other, bass, last] = menus.map(({ id }) => id) as [string, string, string, string];
  expect.soft(await quote()).toEqual({ overpaid: "0.00" });
  expect.soft(await quote(water.id, bass, last)).toEqual({ overpaid: "-0.50" });
  await checkFinish(order, [soup, other, bass, last, water.id], [soup, other, bass, last], "10.00");
});

const mixedMenus = {
  holdSoupAndSirloin: true,
  twoSpecials: { second: "15.00", served: [2, 4], sirloin: true },
};

it.each([
  [0, false],
  [1, false],
  [0, true],
  [1, true],
] as const)(
  "keeps the Special discount removing Soup %i and Sirloin, steak first %s",
  async (index, steakFirst) => {
    const order = await quoteFor(await dailyBill(dbOf.db, "12.00", 0, "14.00", mixedMenus));
    const soups = order.rows
      .filter((r) => r.productId === order.spec.productIds.Soup)
      .map((r) => r.id);
    const steak = order.rows.find((r) => r.productId === order.spec.productIds.Sirloin)!.id;
    const selected = [soups[index]!, steak];
    if (steakFirst) selected.reverse();
    const missing = [...selected, soups[1 - index]!];
    const stale = await askFinish(order, missing, selected, {
      expectedRefunds: [{ billId: order.tabId, overpaid: "1.00" }],
    });
    expect(stale.json).toMatchObject({ code: "party.unserved_dishes" });
    expect(await order.venue.db.select().from(sales)).toHaveLength(1);
    await checkFinish(order, missing, selected, "7.00");
    await payBackAndClose(order, "7.00");
    expect(await filedByRate(order)).toEqual({ "10.00": 700 });
  },
);

it.each([
  { printed: true, soup: 0, daily: "12.00" },
  { printed: true, soup: 1, daily: "12.00" },
  { printed: false, soup: 0, daily: "12.00" },
  { printed: true, soup: 0, daily: 0 },
  { printed: true, soup: 1, daily: 0 },
  { printed: false, soup: 0, daily: 0 },
  { printed: false, soup: 1, daily: 0 },
])(
  "one table Cancel keeps the Special with Soup $soup removed, printed $printed, Daily discount $daily",
  async ({ printed, soup, daily }) => {
    const reopened = printed ? await reopenedDaily(dbOf.db, daily, 0, null, mixedMenus) : undefined;
    const bill = reopened ?? (await dailyBill(dbOf.db, daily, 0, undefined, mixedMenus));
    const { venue, tabId, app, cookie, rows, spec } = bill;
    const total = () => inTx(venue, async (tx) => toScale(await storedOrderTotal(tx, tabId), 2));
    expect(await total()).toBe(daily ? "14.00" : "26.00");
    const chosen = rows.filter((r) => r.productId === spec.productIds.Soup)[soup]!.id;
    const steak = rows.find((r) => r.productId === spec.productIds.Sirloin)!.id;
    const special = rows.filter((r) => r.setMenuRole === "set_menu")[1]!.id;
    const req = await cancelItemsRequest(
      venue.db,
      tabId,
      soup === 0 ? [chosen, steak] : [steak, chosen],
    );
    const result = await send(app, cookie, "POST", req.path, req.body);
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect(await total()).toBe("7.00");
    expect(await statusOf(venue, tabId)).toBe("open");
    const menus = await inTx(venue, (tx) => readPendingDiscounts(tx, [tabId]));
    expect(menus).toMatchObject([
      ...(daily ? [{ setMenuLineId: null, amount: 1200 }] : []),
      { setMenuLineId: special, amount: 1500 },
    ]);
    if (soup === 0) {
      const records = await venue.db
        .select({ id: adjustments.lineId, amount: adjustments.reduction })
        .from(adjustments)
        .where(eq(adjustments.action, "cancel"));
      if (printed) {
        expect(records).toHaveLength(2);
        expect(records).toContainEqual({ id: chosen, amount: 100 });
        expect(records).toContainEqual({ id: steak, amount: 1800 });
      } else expect(records).toEqual([]);
    }
    const issued = await venue.db.select().from(sales);
    if (!printed) {
      expect(issued).toEqual([]);
      return;
    }
    expect(issued).toMatchObject([{ total: daily ? 1400 : 2600 }]);
    if (daily && soup === 0 && reopened) {
      const removed = await send(
        app,
        cookie,
        "DELETE",
        `/api/working-orders/${tabId}/discounts/${menus[0]!.id}`,
        {
          submissionId: randomUUID(),
          expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
        },
      );
      expect(removed.status, JSON.stringify(removed.json)).toBe(200);
      expect(await reopened.post("close-reopened", { how: "print" })).toMatchObject({
        closedReceipt: { corrected: true, how: "printed" },
      });
      expect(
        await venue.db
          .select({ restatedTotal: sales.restatedTotal })
          .from(sales)
          .where(eq(sales.correctsSaleId, issued[0]!.id)),
      ).toEqual([{ restatedTotal: 700 }]);
    }
  },
);

it("Reopen then Cancel leaves the Special and Water at 7.00", async () => {
  const { venue, tabId, app, cookie, rows, spec } = await reopenedDaily(
    dbOf.db,
    "12.00",
    0,
    "14.00",
    mixedMenus,
  );
  const ids = [spec.productIds.Soup, spec.productIds.Sirloin].map(
    (product) => rows.find((r) => r.productId === product)!.id,
  );
  const req = await cancelItemsRequest(venue.db, tabId, ids);
  const result = await send(app, cookie, "POST", req.path, req.body);
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("7.00");
});

it("keeps the discounted 14.00 bill open until staff print the corrected receipt", async () => {
  const bill = await reopenedDaily(dbOf.db, "12.00", 0, "14.00", {
    ...mixedMenus,
    waterAt21: true,
  });
  const { venue, tabId, app, cookie, rows, spec } = bill;
  const ids = rows
    .filter(
      ({ productId }) =>
        productId === spec.productIds.Soup || productId === spec.productIds.Sirloin,
    )
    .map(({ id }) => id);
  expect(ids).toHaveLength(3);
  const req = await cancelItemsRequest(venue.db, tabId, ids);
  const result = await send(app, cookie, "POST", req.path, req.body);
  expect(result.status, JSON.stringify(result.json)).toBe(200);
  expect(toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2)).toBe("21.00");
  const menus = await inTx(venue, (tx) => readPendingDiscounts(tx, [tabId]));
  expect(menus).toHaveLength(2);
  await bill.discount(null, "7.00");
  for (const menu of menus) {
    const removed = await send(
      app,
      cookie,
      "DELETE",
      `/api/working-orders/${tabId}/discounts/${menu.id}`,
      {
        submissionId: randomUUID(),
        expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
      },
    );
    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
  }
  expect(await statusOf(venue, tabId)).toBe("open");
  expect(await filedByRate(bill)).toEqual({ "10.00": 1200, "21.00": 200 });
  expect(await bill.post("close-reopened", { how: "print" })).toMatchObject({
    amountDue: "14.00",
    closedReceipt: { corrected: true, how: "printed" },
  });
  expect(await statusOf(venue, tabId)).toBe("settled");
  expect(await filedByRate(bill)).toEqual({ "10.00": 1267, "21.00": 133 });
});

describe.each([false, true])("reverse selection %s", (reverse) => {
  it.each<
    [string, string | number, string | number, string, DailyOptions, number[], string, number]
  >([
    [
      "Hake",
      7500,
      0,
      "5.50",
      { missingHake: true, hakePrice: "10.00", onlyServed: "Water" },
      [0, 1],
      "3.50",
      200,
    ],
    ["tart", 7500, 0, "22.00", { oneSpecial: true, tart: true }, [0, 3], "1.00", 2100],
    ["Sirloin", 7500, 0, "6.75", { onlyServed: "Water" }, [0, 1], "4.75", 200],
    [
      "Sea bass with two Waters kept",
      "6.00",
      "12.00",
      "26.00",
      { twoSpecials: { served: [1, 2, 4, 5] }, waters: "2" },
      [0, 3],
      "20.00",
      600,
    ],
  ])(
    "takes Soup and %s off together in either order",
    async (dish, daily, bill, paid, options, indices, back, left) => {
      const order = await quoteFor(await dailyBill(dbOf.db, daily, bill, paid, options));
      const rows = order.rows.filter((r) => r.productId);
      const selected = indices.map((i) => rows[i]!.id);
      if (reverse) selected.reverse();
      await checkFinish(order, selected, selected, back);
      await payBackAndClose(order, back);
      expect(await filedByRate(order)).toEqual({ "10.00": left });
      if (dish === "Hake") {
        const [record] = await order.venue.db
          .select()
          .from(adjustments)
          .where(eq(adjustments.lineId, order.main));
        expect(record).toMatchObject({
          lineListUnitPrice: 1000,
          nominalValue: 1000,
          reduction: 1000,
        });
      }
    },
  );
});

it.each(["013", "031", "103", "130", "301", "310"])(
  "keeps the bill discount after both Soups and Sea bass in order %s",
  async (sequence) => {
    const order = await quoteFor(
      await dailyBill(dbOf.db, "6.00", 2500, "22.00", { ...specials, waterAt21: true }),
    );
    const rows = order.rows.filter((r) => r.productId);
    const selected = [...sequence].map((i) => rows[Number(i)]!.id);
    await checkFinish(order, selected, selected, "6.25");
    await payBackAndClose(order, "6.25");
    expect(await filedByRate(order)).toEqual({ "10.00": 1425, "21.00": 150 });
  },
);

it.each([false, true])(
  "records each missing Sea bass against its own reason, reverse %s",
  async (reverse) => {
    const order = await quoteFor(
      await dailyBill(dbOf.db, 0, 0, "42.00", { twoSpecials: { served: [0, 1, 4] } }),
    );
    const ids = order.rows
      .filter((r) => r.productId === order.spec.productIds["Sea bass"])
      .map((r) => r.id);
    const first = await inTx(order.venue, cancelReasonId);
    const second = await inTx(order.venue, (tx) => reasonIdOf(tx, REASONS.houseVoid));
    const reasons = new Map([
      [ids[0]!, first],
      [ids[1]!, second],
    ]);
    if (reverse) ids.reverse();
    const expectedRefunds = [{ billId: order.tabId, overpaid: "28.00" }];
    const result = await askFinish(order, ids, ids, { expectedRefunds }, reasons);
    expect(result.json).toEqual({ state: "open", changedBillIds: [order.tabId] });
    const recorded = await order.venue.db
      .select({ reason: adjustments.reasonId, amount: adjustments.reduction })
      .from(adjustments)
      .where(eq(adjustments.action, "cancel"));
    expect(Object.fromEntries(recorded.map((r) => [r.reason, r.amount]))).toEqual({
      [first]: 1400,
      [second]: 1400,
    });
  },
);

it.each(["Soup first", "tart first", "Reopen then Cancel"])(
  "records 1.00 for Soup and 15.00 for tart, %s",
  async (way) => {
    const options = { oneSpecial: true, tart: true };
    const order =
      way === "Reopen then Cancel"
        ? await reopenedDaily(dbOf.db, 0, 0, "37.00", options)
        : await dailyBill(dbOf.db, 0, 0, "37.00", options);
    const dishes = order.rows.filter((r) => r.productId);
    const soup = dishes[0]!.id,
      tart = dishes[3]!.id;
    const ids = way === "Soup first" ? [soup, tart] : [tart, soup];
    if (way === "Reopen then Cancel") {
      const req = await cancelItemsRequest(order.venue.db, order.tabId, ids, {
        reasonId: await inTx(order.venue, cancelReasonId),
        preparationStarted: true,
      });
      const result = await send(order.app, order.cookie, "POST", req.path, req.body);
      expect(result.status, JSON.stringify(result.json)).toBe(200);
    } else await checkFinish(await quoteFor(order), ids, ids, "16.00");
    const recorded = await order.venue.db
      .select({ id: adjustments.lineId, amount: adjustments.reduction })
      .from(adjustments)
      .where(eq(adjustments.action, "cancel"));
    expect(Object.fromEntries(recorded.map((r) => [r.id, r.amount]))).toEqual({
      [soup]: 100,
      [tart]: 1500,
    });
  },
);

it.each([false, true])(
  "keeps the second Soup charged beside the remaining Sea bass, reverse %s",
  async (reverse) => {
    const order = await quoteFor(await dailyBill(dbOf.db, "6.00", 2500, "22.00", specials));
    const ids = order.rows.filter((r) => r.productId).map((r) => r.id);
    const chosen = [ids[0]!, ids[3]!];
    if (reverse) chosen.reverse();
    await checkFinish(order, [...chosen, ids[1]!], chosen, "10.00");
    await payBackAndClose(order, "10.00");
    expect(await filedByRate(order)).toEqual({ "10.00": 1200 });
  },
);

it("records just one of two paid Waters when Sirloin also comes off", async () => {
  const order = await quoteFor(
    await dailyBill(dbOf.db, 0, 0, "23.00", { onlyServed: "Water", waters: "2" }),
  );
  const { soup, main, water } = order;
  await checkFinish(order, [water.id, main, soup], [water.id, main], "15.00");
  const rows = await order.venue.db
    .select()
    .from(adjustments)
    .where(eq(adjustments.action, "cancel"));
  expect(rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        lineId: water.id,
        quantity: 1000,
        reduction: 200,
        nominalValue: 200,
      }),
      expect.objectContaining({ lineId: main, reduction: 1300, nominalValue: 500 }),
    ]),
  );
});
