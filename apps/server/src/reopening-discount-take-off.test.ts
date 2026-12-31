import { unservedWithoutStation } from "./testing/kept-cancelled-dish.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  ADJUSTMENTS_PERSONAL_DATA,
  computeAdjustmentReport,
  listAdjustmentEntries,
  readAdjustmentSettings,
  readBillAdjustments,
  readPendingDiscounts,
  saveAdjustmentSettings,
} from "@waitron/adjustments";
import { workingOrderLines, workingOrders } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { resolveVenueClock } from "@waitron/reporting";
import { decimal, toScale } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { closeReopenedBill } from "./bill-reopen-close.js";
import { insertPartyBill } from "./parties.js";
import type { TakenOff } from "./reopening-take-offs.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { send } from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId, reasonIdOf } from "./testing/cancel-line.js";
import { dailyBill, type DailyOptions } from "./testing/daily-bill.js";
import { fiscalRows } from "./testing/fiscal-rows.js";
import { commandFor, inTx } from "./testing/party-venue.js";
import { specDeps } from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

const dbOf = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });

const APPROVER = "30000000-0000-4000-8000-00000000000c";

/** {@link dailyBill} whose discounts another person approved, paid and reopened. */
async function paidAndReopened(
  daily: string | number,
  bill: string | number,
  paid: string,
  options: DailyOptions = {},
  beforePaying: (fixture: Awaited<ReturnType<typeof dailyBill>>) => Promise<void> = async () => {},
) {
  const fixture = await dailyBill(dbOf.db, daily, bill, undefined, options);
  const { venue, app, cookie, tabId, spec } = fixture;
  await beforePaying(fixture);
  await seedPerson(venue.db, { id: APPROVER, displayName: "Ana" });
  venue.db.run(sql`update bill_discounts set approved_by = ${APPROVER}`);
  const revision = () => inTx(venue, (tx) => readOrderRevision(tx, tabId));
  const ask = async (method: string, path: string, body?: object) =>
    send(app, cookie, method, `/api/working-orders/${tabId}/${path}`, body as never);
  const ok = async (...asked: Parameters<typeof ask>) => {
    const answer = await ask(...asked);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return answer.json;
  };
  const held = () => inTx(venue, (tx) => readPendingDiscounts(tx, [tabId]));
  const editing = async () => ({
    submissionId: randomUUID() as string,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
    expectedRevision: await revision(),
  });
  const pay = (amount: string, billId = tabId) =>
    takeBillPayment(
      specDeps(spec),
      venue.cfg,
      billId,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        applied: amount,
        tip: "0.00",
        method: "cash",
        tendered: amount,
      },
      venue.operator,
    );
  const reopen = async () => ok("POST", "reopen", { expectedRevision: await revision() });
  const reopening = async () =>
    (await ok("GET", "reopening")) as unknown as {
      bill: { takenOff?: TakenOff[] };
      removable: string[];
    };
  const takenOff = async () => (await reopening()).bill.takenOff ?? [];
  await pay(paid);
  await reopen();
  if (options.onlyServed === "Water") unservedWithoutStation(venue, tabId);
  return {
    ...fixture,
    held,
    pay,
    reopen,
    reopening,
    takenOff,
    editing,
    revision,
    filed: () => fiscalRows(venue.db),
    total: async () => toScale(await inTx(venue, (tx) => storedOrderTotal(tx, tabId)), 2),
    /** The bill's rows and discounts. */
    everything: () =>
      inTx(venue, async (tx) => ({
        exact: await tx
          .select({ exact: workingOrders.setMenusExact })
          .from(workingOrders)
          .where(sql`id = ${tabId}`),
        lines: await tx
          .select()
          .from(workingOrderLines)
          .where(sql`working_order_id = ${tabId}`)
          .orderBy(workingOrderLines.id),
        held: await readPendingDiscounts(tx, [tabId]),
      })),
    /** Takes a held discount off through its route; answers its entry in the list, if any. */
    takeOff: async (at = 0) => {
      const { id } = (await held())[at]!;
      const were = (await takenOff()).map(({ recordId }) => recordId);
      await ok("DELETE", `discounts/${id}`, await editing());
      return (await takenOff()).find(({ recordId }) => !were.includes(recordId));
    },
    tryPutBack: async (entry: TakenOff | undefined, more: object = {}) =>
      ask("POST", `take-offs/${entry!.recordId}/put-back`, { ...(await editing()), ...more }),
    putBack: async (entry: TakenOff | undefined, more: object = {}) =>
      ok("POST", `take-offs/${entry!.recordId}/put-back`, { ...(await editing()), ...more }),
    /** Asks to give an amount; answers "given" or the refusal's code. */
    give: async (
      lineId: string | null,
      value: string,
      reason: keyof typeof REASONS = "house",
      replacesDiscountId?: string,
      more: object = {},
    ) => {
      const answer = await ask("POST", "adjustments", {
        ...(await editing()),
        lineId,
        replacesDiscountId,
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, REASONS[reason])),
        action: "discount_amount",
        amount: value,
        note: null,
        ...more,
      });
      return answer.status === 200 ? "given" : (answer.json as { code: string }).code;
    },
    /** From now on House takes at most `cents` off a bill; whoever serves may not approve, and Ana,
     * with the same PIN, may. */
    limitHouse: (cents: number) => {
      venue.db.run(sql`update adjustment_reasons set max_amount = ${cents} where name = 'House'`);
      venue.db.run(sql`update persons set pin_hash =
        (select pin_hash from persons where id = ${fixture.personId}) where id = ${APPROVER}`);
      venue.db.run(sql`update person_roles set person_id = ${APPROVER}
        where person_id = ${fixture.personId}`);
      const role = randomUUID();
      venue.db.run(sql`insert into roles (id, name, name_folded, permissions, created_at) values
        (${role}, 'Serves', 'serves', '["adjustment.apply","payment.take"]', '2026-01-01T00:00:00.000Z')`);
      venue.db.run(sql`insert into person_roles (person_id, role_id)
        values (${fixture.personId}, ${role})`);
    },
    limitBill: (maxBillComp: string) =>
      inTx(venue, async (tx) =>
        saveAdjustmentSettings(
          tx,
          { maxBillComp: decimal(maxBillComp) },
          { expectedRevision: (await readAdjustmentSettings(tx)).revision, personId: null },
        ),
      ),
    cancelDish: async (id: string, more: object = {}) => {
      const line = (await inTx(venue, (tx) => tx.select().from(workingOrderLines))).find(
        (row) => row.id === id,
      );
      const answer = await cancelItemHttp(venue.db, app, cookie, tabId, line!.lineNo, undefined, {
        reasonId: await inTx(venue, cancelReasonId),
        preparationStarted: false,
        ...more,
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      return (await takenOff()).at(-1);
    },
    closeUnchanged: async () => {
      const answer = await ask("POST", "close-reopened", {
        how: "unchanged",
        expectedRevision: await revision(),
      });
      return answer.status === 200 ? "closed" : (answer.json as { code: string }).code;
    },
    corrections: () =>
      venue.db
        .all<{ total: number; vat: string }>(
          sql`select total, vat_breakdown as vat from sales where corrects_sale_id is not null
            order by rowid`,
        )
        .map(({ total, vat }) => ({ total, vat: JSON.parse(vat) as unknown })),
    /** What each report line says, and the report's own count and sum. */
    report: () =>
      inTx(venue, async (tx) => {
        const year = new Date(venue.clock.now().instant).getFullYear();
        const range = {
          ...(await resolveVenueClock(tx, venue.cfg.nodeId)),
          fromBusinessDay: `${year - 1}-01-01`,
          toBusinessDay: `${year + 1}-12-31`,
        };
        const { count, reduction } = (await computeAdjustmentReport(tx, range)).overall;
        const { entries } = await listAdjustmentEntries(tx, range);
        const listed = entries.map(
          (row) =>
            `${row.action} ${row.reduction} ${row.reasonName} approved by ${row.approvedBy?.name}`,
        );
        return { count, reduction, listed: listed.sort() };
      }),
    receiptDiscounts: () => inTx(venue, (tx) => readBillAdjustments(tx, tabId)),
    records: () => venue.db.get<{ n: number }>(sql`select count(*) as n from adjustments`)!.n,
    /** How many discounts the approver's own copy of their personal data lists. */
    personalData: async () => {
      const build = await venue.db.withWriteLock(() =>
        ADJUSTMENTS_PERSONAL_DATA.prepare(venue.db, {
          personId: APPROVER,
          language: "en",
          at: new Date(),
          timeZone: "UTC",
        }),
      );
      const [file] = await build();
      return (JSON.parse(file!.content as string) as { entries: unknown[] }).entries.length;
    },
  };
}

/** Soup and Sirloin, the Daily's dishes, with 10% off the Soup keeping it out of the Daily. */
const soupKeptOut = (paid = "26.40", bill: string | number = 0) =>
  paidAndReopened(0, bill, paid, {}, async ({ rows, discount }) =>
    discount(rows.find(({ name }) => name === "Soup")!.id, 1000),
  );

const CASES = [
  {
    name: "7% on the whole bill",
    bill: 700,
    paid: "19.53",
    says: "discount_percent 1.47",
    vat: [["10.00", "1.34", "0.13"]],
  },
  {
    name: "3.33 off the whole bill",
    bill: "3.33",
    paid: "17.67",
    says: "discount_amount 3.33",
    vat: [["10.00", "3.03", "0.30"]],
  },
  {
    name: "10% on one dish",
    options: { dish: 1000 },
    paid: "20.80",
    says: "discount_percent 0.20",
    vat: [["10.00", "0.18", "0.02"]],
  },
  {
    name: "0.20 off one dish",
    options: { dish: "0.20" },
    paid: "20.80",
    says: "discount_amount 0.20",
    vat: [["10.00", "0.18", "0.02"]],
  },
  {
    name: "a dish given free",
    options: { dish: "comp" },
    paid: "19.00",
    says: "comp 2.00",
    vat: [["10.00", "1.82", "0.18"]],
  },
  {
    name: "10% on one portion of a row of two",
    options: { waters: "group" as const, dish: 1000 },
    paid: "22.80",
    full: "23.00",
    says: "discount_percent 0.20",
    vat: [["10.00", "0.18", "0.02"]],
  },
  {
    name: "10% on both of two equal dishes",
    options: { waters: "2" as const, dish: 1000 },
    paid: "22.60",
    full: "23.00",
    says: "discount_percent 0.40",
    vat: [["10.00", "0.37", "0.03"]],
  },
  {
    name: "10% on a set menu",
    daily: 1000,
    paid: "19.10",
    says: "discount_percent 1.90",
    vat: [["10.00", "1.74", "0.16"]],
  },
  {
    name: "7% over two VAT rates",
    bill: 700,
    options: { waterAt21: true },
    paid: "19.53",
    says: "discount_percent 1.47",
    vat: [
      ["10.00", "1.21", "0.12"],
      ["21.00", "0.11", "0.03"],
    ],
  },
];

describe.each(CASES)(
  "$name",
  ({ daily = 0, bill = 0, options = {}, paid, full = "21.00", says, vat }) => {
    it("off and put back, closes filing nothing, and is there once after reopening", async () => {
      const b = await paidAndReopened(daily, bill, paid, options);
      const receipt = await b.receiptDiscounts();
      const filed = await b.filed();
      const reported = await b.report();
      expect(reported).toMatchObject({ count: 1, listed: [`${says} Casa approved by Ana`] });
      const before = await b.everything();

      const off = await b.takeOff();
      expect(await b.total()).toBe(full);
      expect(await b.report()).toEqual({ count: 0, reduction: "0.00", listed: [] });
      const amount = says.split(" ")[1];
      expect(off).toMatchObject({
        kind: "discount",
        amount,
        reasonName: "Casa",
        canPutBack: true,
        discount: { takes: amount, lines: [], reasonName: "Casa", origin: "given" },
      });
      const records = b.records();
      await b.putBack(off);

      expect(await b.takenOff()).toEqual([]);
      expect(b.records()).toBe(records);
      expect(await b.everything()).toEqual(before);
      expect(await b.report()).toEqual(reported);
      for (let i = 0; i < 2; i += 1) {
        expect(await b.closeUnchanged()).toBe("closed");
        expect(await b.filed()).toEqual(filed);
        expect(await b.report()).toEqual(reported);
        expect(await b.receiptDiscounts()).toEqual(receipt);
        await b.reopen();
        expect(await b.takenOff()).toEqual([]);
        expect(await b.total()).toBe(paid);
        expect(await b.held()).toHaveLength(before.held.length);
        expect(await b.report()).toEqual(reported);
      }
    });

    it("off, put back, off again files one correction by the same VAT", async () => {
      const b = await paidAndReopened(daily, bill, paid, options);
      await b.putBack(await b.takeOff());
      await b.takeOff();
      expect(await b.takenOff()).toHaveLength(1);
      expect(await b.total()).toBe(full);
      const owed = (Number(full) - Number(paid)).toFixed(2);
      await b.pay(owed);
      expect(await b.corrections()).toEqual([
        {
          total: Math.round(Number(owed) * 100),
          vat: vat.map(([rate, base, tax]) => ({ rate, base, tax })),
        },
      ]);
      expect(await b.report()).toEqual({ count: 0, reduction: "0.00", listed: [] });
      await b.reopen();
      expect(await b.total()).toBe(full);
      expect(await b.held()).toEqual([]);
      expect(await b.takenOff()).toEqual([]);
    });
  },
);

describe("the discounts that may go", () => {
  it("are the receipt's own too, and one given since goes without an entry", async () => {
    const b = await paidAndReopened(0, 700, "19.53");
    expect(await b.give(null, "1.00")).toBe("given");
    expect((await b.reopening()).removable).toEqual((await b.held()).map(({ id }) => id));
    expect(await b.takeOff(1)).toBeUndefined();
    expect(await b.held()).toHaveLength(1);
    expect(await b.takenOff()).toEqual([]);
  });
});

describe("a discount put back beside one given since", () => {
  const approver = { personId: APPROVER, pin: "1234" };
  const bills = {
    "the bill": () => paidAndReopened(0, 700, "19.53"),
    "a dish": () => paidAndReopened(0, 0, "20.80", { dish: 1000 }),
    "a set menu": () => paidAndReopened(1000, 0, "19.10"),
  };

  it("comes before it, as it did", async () => {
    const b = await paidAndReopened(0, 700, "19.53");
    const off = await b.takeOff();
    expect(await b.give(null, "1.00")).toBe("given");
    await b.putBack(off);
    // 21.00 less 7%, then 1.00; the other way round comes to 18.60.
    expect(await b.total()).toBe("18.53");
  });

  it.each([
    ["the bill", 200, "1.50"],
    ["a dish", 160, "1.50"],
    ["a set menu", 200, "1.50"],
  ] as const)(
    "on %s, needs an approver past their reason's limit together",
    async (on, limit, more) => {
      const b = await bills[on]();
      b.limitHouse(limit);
      const off = await b.takeOff();
      expect(await b.give(null, more)).toBe("given");
      const before = await b.everything();

      expect(await b.tryPutBack(off)).toMatchObject({
        status: 403,
        json: { code: "adjustment.approval_required", params: { approval: "limit" } },
      });
      expect(await b.tryPutBack(off, { approver: { ...approver, pin: "9999" } })).toMatchObject({
        json: { code: "pin.invalid" },
      });
      expect(await b.everything()).toEqual(before);
      expect(await b.takenOff()).toHaveLength(1);

      await b.putBack(off, { approver });
      expect(await b.held()).toHaveLength(2);
      expect(
        b.venue.db.get(sql`select json_extract(data, '$.approvedBy') as "by" from activity_log
        where kind = 'discount.given' order by rowid desc limit 1`),
      ).toEqual({ by: APPROVER });
    },
  );

  it.each([
    ["the bill", 200, "0.53", "house"],
    ["a dish", 160, "1.40", "house"],
    ["the bill", 100, "1.50", "complaint"],
  ] as const)("on %s under %s, asks nobody for %s more of %s", async (on, limit, more, reason) => {
    const b = await bills[on]();
    b.limitHouse(limit);
    const off = await b.takeOff();
    expect(await b.give(null, more, reason)).toBe("given");
    await b.putBack(off);
    expect(await b.held()).toHaveLength(2);
  });

  it("asks for an approver past the limit for one bill, whatever the other's reason", async () => {
    const b = await bills["the bill"]();
    b.limitHouse(200);
    await b.limitBill("1.00");
    await b.putBack(await b.takeOff());
    await b.limitBill("2.00");
    const off = await b.takeOff();
    expect(await b.give(null, "1.50", "complaint")).toBe("given");
    expect(await b.tryPutBack(off)).toMatchObject({
      json: { code: "adjustment.approval_required" },
    });
  });

  it.each([
    ["nobody", false],
    ["an approver once the first was replaced", true],
  ] as const)("of the receipt's two, both off and then back, asks %s", async (_who, replaced) => {
    const b = await paidAndReopened(0, 700, "18.33", {}, ({ discount }) => discount(null, "1.20"));
    b.limitHouse(200);
    const first = await b.takeOff();
    const second = await b.takeOff();
    await b.putBack(first);
    if (replaced) {
      const [row] = await b.held();
      expect(await b.give(null, "1.90", "house", row!.id)).toBe("given");
    }
    const answer = await b.tryPutBack(second);
    expect(answer.status, JSON.stringify(answer.json)).toBe(replaced ? 403 : 200);
  });

  it("names what passed its limit: a reason, or the limit for one bill", async () => {
    const b = await bills["the bill"]();
    b.limitHouse(200);
    const off = await b.takeOff();
    expect(await b.give(null, "1.50")).toBe("given");
    const [since] = await b.held();
    // 1.47 and 1.50 of House, which may take 2.00.
    expect((await b.tryPutBack(off)).json).toMatchObject({
      params: {
        approval: "limit",
        discounts: [
          { discountId: since!.id, reasonId: since!.reasonId, takes: "2.97", over: "0.97" },
        ],
      },
    });
    b.venue.db.run(sql`update adjustment_reasons set max_amount = null where name = 'House'`);
    await b.limitBill("2.00");
    expect((await b.tryPutBack(off)).json.params).toEqual({ approval: "limit", billLimit: "2.00" });
  });

  it("names no reason that only the receipt's own discount passes", async () => {
    const b = await bills["the bill"]();
    b.limitHouse(100);
    await b.limitBill("2.00");
    const off = await b.takeOff();
    expect(await b.give(null, "1.50", "complaint")).toBe("given");
    expect((await b.tryPutBack(off)).json.params).toEqual({ approval: "limit", billLimit: "2.00" });
  });

  it.each(["reason", "one bill"] as const)(
    "back with its dish, needs an approver past the limit for %s",
    async (limit) => {
      const b = await paidAndReopened(0, 0, "21.00", { onlyServed: "Water" });
      await inTx(b.venue, (tx) => reasonIdOf(tx, REASONS.house));
      b.limitHouse(limit === "reason" ? 160 : 1000);
      if (limit === "one bill") await b.limitBill("1.60");
      expect(await b.give(b.water.id, "1.00")).toBe("given");
      const dish = await b.cancelDish(b.water.id, { approver });
      expect(await b.give(null, "1.50")).toBe("given");
      const [[since], before] = [await b.held(), await b.everything()];
      const refused = await b.tryPutBack(dish);
      expect(refused).toMatchObject({
        status: 403,
        json: { code: "adjustment.approval_required" },
      });
      expect(refused.json.params).toEqual({
        approval: "limit",
        ...(limit === "one bill"
          ? { billLimit: "1.60" }
          : {
              discounts: [
                { discountId: since!.id, reasonId: since!.reasonId, takes: "2.50", over: "0.90" },
              ],
            }),
      });
      expect(await b.everything()).toEqual(before);

      await b.putBack(dish, { approver });
      expect(await b.held()).toHaveLength(2);
      expect(
        b.venue.db.get(
          sql`select approved_by as "by" from adjustments order by rowid desc limit 1`,
        ),
      ).toEqual({ by: APPROVER });
    },
  );

  /** The receipt's 7% and 1.50 on the Water, of House, which may take 2.00. */
  const sevenAndWater = async () => {
    const b = await paidAndReopened(0, 700, "19.53", { onlyServed: "Water" });
    b.limitHouse(200);
    const giveOnWater = (more?: object) => b.give(b.water.id, "1.50", "house", undefined, more);
    const waterOff = () => b.cancelDish(b.water.id, { approver });
    return { ...b, giveOnWater, waterOff };
  };

  it.each(["dish last", "discount last"] as const)(
    "needs an approver past the limit beside one put back since, %s",
    async (last) => {
      const b = await sevenAndWater();
      let seven = await b.takeOff();
      expect(await b.giveOnWater()).toBe("given");
      const water = await b.waterOff();
      await b.putBack(seven);
      if (last === "discount last") {
        seven = await b.takeOff();
        await b.putBack(water);
      }
      const entry = last === "dish last" ? water : seven;
      const beside = (await b.held())[0]!;
      const before = await b.everything();

      const refused = await b.tryPutBack(entry);
      expect(refused).toMatchObject({
        status: 403,
        json: { code: "adjustment.approval_required" },
      });
      expect(refused.json.params).toEqual({
        approval: "limit",
        discounts: [
          { discountId: beside.id, reasonId: beside.reasonId, takes: "2.87", over: "0.87" },
        ],
      });
      expect(await b.everything()).toEqual(before);

      await b.putBack(entry, { approver });
      expect(await b.held()).toHaveLength(2);
      expect(await b.takenOff()).toEqual([]);
    },
  );

  it.each([
    ["nobody again", "water"],
    ["nobody again for the receipt's", "seven"],
    ["nobody again, the receipt's off and back meanwhile", "seven, water"],
    ["for one approver more, the receipt's off after it and back last", "water, seven"],
  ] as const)("back as an approver gave it past the limit, asks %s", async (_who, order) => {
    const b = await sevenAndWater();
    expect(await b.giveOnWater()).toBe("adjustment.approval_required");
    expect(await b.giveOnWater({ approver })).toBe("given");
    const water = order === "seven" ? undefined : await b.waterOff();
    const seven = order === "water" ? undefined : await b.takeOff();
    if (order.startsWith("seven")) await b.putBack(seven);
    if (water !== undefined) await b.putBack(water);
    if (order === "water, seven") {
      expect(await b.tryPutBack(seven)).toMatchObject({ status: 403 });
      await b.putBack(seven, { approver });
    }
    expect((await b.held()).map(({ approvedBy }) => approvedBy)).toEqual([APPROVER, APPROVER]);
  });

  it.each(["dish first", "discount first"] as const)(
    "the receipt's own two past the limit, one with its dish, ask nobody, %s",
    async (order) => {
      const b = await paidAndReopened(0, 700, "19.34", { dish: 1000, onlyServed: "Water" });
      b.limitHouse(10);
      const seven = await b.takeOff((await b.held()).findIndex(({ lineId }) => lineId === null));
      const water = await b.cancelDish(b.water.id, { approver });
      for (const entry of order === "dish first" ? [water, seven] : [seven, water])
        await b.putBack(entry);
      expect(await b.held()).toHaveLength(2);
    },
  );

  it.each([
    ["an approver past the limit", 250],
    ["nobody within the limit", 290],
  ] as const)("a set menu's own, back with a dish of the menu, asks %s", async (_who, limit) => {
    const b = await paidAndReopened(1000, 0, "19.10");
    unservedWithoutStation(b.venue, b.tabId);
    b.limitHouse(limit);
    const sirloin = b.rows.find(({ name }) => name === "Sirloin")!.id;
    const dish = await b.cancelDish(sirloin, { approver });
    expect(await b.give(null, "1.00")).toBe("given");
    const since = (await b.held()).find((row) => row.reappliesAdjustmentId === null)!;
    const before = await b.everything();

    if (limit === 250) {
      const refused = await b.tryPutBack(dish);
      expect(refused).toMatchObject({
        status: 403,
        json: { code: "adjustment.approval_required" },
      });
      expect(refused.json.params).toEqual({
        approval: "limit",
        discounts: [
          { discountId: since.id, reasonId: since.reasonId, takes: "2.90", over: "0.40" },
        ],
      });
      expect(await b.everything()).toEqual(before);
    }
    await b.putBack(dish, limit === 250 ? { approver } : {});
    expect(await b.held()).toHaveLength(2);
    expect(await b.total()).toBe("18.10");
    expect(await b.takenOff()).toEqual([]);
  });

  it("back with a dish whose receipt had it past the limit, asks nobody when none was given since", async () => {
    const b = await paidAndReopened(0, 0, "20.80", { dish: 1000, onlyServed: "Water" });
    b.limitHouse(10);
    await b.putBack(await b.cancelDish(b.water.id, { approver }));
    expect(await b.held()).toHaveLength(1);
  });

  it.each(["the bill", "a dish", "a set menu"] as const)(
    "on %s, asks nobody when the receipt gets back what an approver gave it past the limit",
    async (on) => {
      const b = await bills[on]();
      b.limitHouse(10);
      await b.putBack(await b.takeOff());
      expect(await b.held()).toHaveLength(1);
    },
  );
});

describe("a dish and a discount taken off", () => {
  it.each([
    ["7%, dish back first", 700, {}, "19.53", "dish first"],
    ["7%, discount back first", 700, {}, "19.53", "discount first"],
    ["3.33, dish back first", "3.33", {}, "17.67", "dish first"],
    ["3.33, discount back first", "3.33", {}, "17.67", "discount first"],
    ["the dish's own 10%, dish back first", 0, { dish: 1000 }, "20.80", "dish first"],
  ] as const)("%s, both back file nothing", async (_name, bill, options, paid, order) => {
    const b = await paidAndReopened(0, bill, paid, { ...options, onlyServed: "Water" });
    const [filed, reported, before] = [await b.filed(), await b.report(), await b.everything()];
    const discount = await b.takeOff();
    const dish = await b.cancelDish(b.water.id);
    for (const entry of order === "dish first" ? [dish, discount] : [discount, dish])
      await b.putBack(entry);
    expect(await b.everything()).toEqual(before);
    expect(await b.report()).toEqual(reported);
    expect(await b.closeUnchanged()).toBe("closed");
    expect(await b.filed()).toEqual(filed);
  });

  it("a dish's own is not offered while the dish is off, and comes back with a dish that had it", async () => {
    const b = await paidAndReopened(0, 0, "20.80", { dish: 1000, onlyServed: "Water" });
    const dish = await b.cancelDish(b.water.id);
    expect(await b.takenOff()).toHaveLength(1);
    await b.putBack(dish);
    expect(await b.held()).toHaveLength(1);
    const discount = await b.takeOff();
    const again = await b.cancelDish(b.water.id);
    expect((await b.takenOff()).map(({ kind, canPutBack }) => [kind, canPutBack])).toEqual([
      ["discount", false],
      ["dish", true],
    ]);
    expect(await b.tryPutBack(discount)).toMatchObject({
      status: 409,
      json: { code: "working_order.out_of_date" },
    });
    await b.putBack(again);
    expect(await b.takenOff()).toMatchObject([{ canPutBack: true }]);
  });
});

describe("a discount and a set menu", () => {
  it("takes its dish out of the set menu it joined", async () => {
    const b = await soupKeptOut();
    const [filed, before] = [await b.filed(), await b.everything()];
    const off = await b.takeOff();
    expect(await b.total()).toBe("21.00");
    await b.putBack(off);
    expect(await b.total()).toBe("26.40");
    expect(await b.everything()).toEqual(before);
    expect(await b.closeUnchanged()).toBe("closed");
    expect(await b.filed()).toEqual(filed);
  });

  it("takes the set menu its dish made apart again, and leaves another as it was", async () => {
    const b = await paidAndReopened(
      0,
      0,
      "45.40",
      { twoSpecials: { served: [0, 1, 2, 3, 4], sirloin: true } },
      async ({ rows, discount }) => discount(rows.find(({ name }) => name === "Soup")!.id, 1000),
    );
    const before = await b.everything();
    const off = await b.takeOff();
    expect(await b.total()).toBe("41.00");
    await b.putBack(off);
    expect(await b.everything()).toEqual(before);
  });

  it("still does once another discount was given on the dish, or given and taken off", async () => {
    const b = await soupKeptOut();
    const off = await b.takeOff();
    const soup = b.rows.find(({ name }) => name === "Soup")!.id;
    expect(await b.give(soup, "1.00")).toBe("given");
    expect(await b.takenOff()).toMatchObject([{ canPutBack: true }]);
    await b.takeOff();
    expect(await b.total()).toBe("21.00");
    await b.putBack(off);
    expect(await b.total()).toBe("26.40");
    expect(await b.closeUnchanged()).toBe("closed");
  });

  it("is not offered while its dish cannot leave the set menu", async () => {
    const b = await soupKeptOut();
    const off = await b.takeOff();
    // Without a price of its own the Sirloin keeps its discount inside the set menu, which holds it whole.
    const sirloin = b.rows.find(({ name }) => name === "Sirloin")!.id;
    b.venue.db.run(sql`update working_order_lines set a_la_carte_unit_price = null
      where id = ${sirloin}`);
    expect(await b.takenOff()).toMatchObject([{ canPutBack: true }]);
    b.venue.db.run(sql`insert into bill_discounts (id, line_id, action, percent_bp, origin,
        given_stage, given_together, position, reason_id, reason_name, policy_snapshot,
        requested_by, given_at)
      select ${randomUUID()}, ${sirloin}, 'discount_percent', 1000, 'given', 'served',
        ${randomUUID()}, 9, reason_id, reason_name, policy_snapshot, requested_by, created_at
      from adjustments order by rowid desc limit 1`);
    expect(await b.takenOff()).toMatchObject([{ canPutBack: false }]);
    expect(await b.tryPutBack(off)).toMatchObject({ json: { code: "working_order.out_of_date" } });
  });

  it("is not offered when a share of another bill's discount would not come back to its dish", async () => {
    const b = await soupKeptOut();
    b.venue.db.run(sql`insert into bill_discounts (id, line_id, action, amount, origin,
        given_stage, given_together, position, reason_id, reason_name, policy_snapshot,
        requested_by, given_at, shared_from_bill_name)
      select ${randomUUID()}, line_id, 'discount_amount', 50, 'bill_share', null,
        ${randomUUID()}, 9, reason_id, reason_name, policy_snapshot, requested_by, given_at, 'Terrace'
      from bill_discounts`);
    expect(await b.takeOff()).toMatchObject({ canPutBack: false });
  });

  it("given on a dish in a set menu, is not offered once the dish has joined another", async () => {
    const b = await paidAndReopened(
      0,
      0,
      "45.60",
      { twoSpecials: { served: [0, 1, 2, 3], sirloin: false } },
      async ({ rows, discount, venue }) => {
        // The Soup has no price of its own, so its discount holds its set menu together, and the
        // Sea bass's discount stays inside too. Each costs 2.00 extra there.
        for (const name of ["Soup", "Sea bass"]) {
          const { id } = rows.find((row) => row.name === name)!;
          venue.db.run(sql`update working_order_lines set unit_price_gross = 200, line_total = 200,
              a_la_carte_unit_price = iif(${name} = 'Soup', null, a_la_carte_unit_price)
              where id = ${id}`);
          await discount(id, 1000);
        }
      },
    );
    unservedWithoutStation(b.venue, b.tabId);
    const [bass, otherBass] = b.rows.filter(({ name }) => name === "Sea bass");
    const menuOf = async (id: string) =>
      (await b.everything()).lines.find((line) => line.id === id)!.setMenuLineId;
    const takeOffHeldOn = async (id: string) =>
      b.takeOff((await b.held()).findIndex(({ lineId }) => lineId === id));
    const off = await takeOffHeldOn(bass!.id);
    expect(off).toMatchObject({ canPutBack: true });
    expect(await menuOf(bass!.id)).toBe(bass!.setMenuLineId);

    await b.takeOff();
    await b.cancelDish(otherBass!.id);

    expect(await menuOf(bass!.id)).toBe(otherBass!.setMenuLineId);
    expect((await b.takenOff())[0]).toMatchObject({ recordId: off!.recordId, canPutBack: false });
    expect(await b.tryPutBack(off)).toMatchObject({ json: { code: "working_order.out_of_date" } });
  });

  it("given on the set menu, is not offered once that has another, or is gone", async () => {
    const b = await paidAndReopened(1000, 0, "19.10");
    unservedWithoutStation(b.venue, b.tabId);
    await b.takeOff();
    const menu = b.rows.find(({ setMenuRole }) => setMenuRole === "set_menu")!.id;
    expect(await b.give(menu, "1.00")).toBe("given");
    expect(await b.takenOff()).toMatchObject([{ canPutBack: false }]);
    await b.takeOff();
    expect(await b.takenOff()).toMatchObject([{ canPutBack: true }]);
    for (const dish of ["Soup", "Sirloin"])
      await b.cancelDish(b.rows.find(({ name }) => name === dish)!.id);
    expect((await b.takenOff())[0]).toMatchObject({ kind: "discount", canPutBack: false });
  });
});

it("is put back once when sent twice, and refused from an older bill", async () => {
  const b = await paidAndReopened(0, 700, "19.53");
  const off = await b.takeOff();
  const seen = await b.editing();
  expect(await b.tryPutBack(off, { expectedRevision: seen.expectedRevision - 1 })).toMatchObject({
    status: 409,
    json: { code: "working_order.out_of_date" },
  });
  const first = await b.putBack(off, seen);
  expect(await b.putBack(off, seen)).toEqual(first);
  expect(await b.held()).toHaveLength(1);
  expect(await b.revision()).toBe(first.revision);
  expect(await b.tryPutBack(off)).toMatchObject({
    json: { code: "management.request_invalid", params: { field: "recordId" } },
  });
});

it("is put back though the discount it was split from has gone", async () => {
  const b = await paidAndReopened(0, 700, "19.34", { dish: 1000 });
  const at = (await b.held()).findIndex(({ lineId }) => lineId !== null);
  const other = (await b.held())[1 - at]!.id;
  b.venue.db.run(sql`update bill_discounts set shared_from = ${other} where line_id is not null`);
  const off = await b.takeOff(at);
  await b.takeOff();
  await b.putBack(off);
  expect(await b.held()).toMatchObject([{ sharedFrom: null }]);
});

it("with a dish moved to another open bill holding its share, is reported once", async () => {
  const b = await paidAndReopened(0, 700, "19.53");
  const { venue, partyId, tabId, spec } = b;
  const other = await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, partyId));
  const command = await commandFor(venue, partyId);
  await inTx(venue, (tx) =>
    moveDishes(tx, venue.cfg, tabId, other, [b.water.id], {
      ...command,
      originalDiscounts: "keep",
    }),
  );
  await b.putBack(await b.takeOff());
  expect(await b.total()).toBe("17.67");
  expect(await b.report()).toMatchObject({ count: 1, reduction: "1.47" });
  const by = { personId: venue.operator.personId };
  await inTx(venue, (tx) => closeReopenedBill(tx, specDeps(spec), venue.cfg, tabId, "printed", by));
  await b.pay("1.86", other);
  expect(await b.report()).toMatchObject({ count: 2, reduction: "1.47" });
});

it("is not offered once its dish moved to another bill", async () => {
  const b = await paidAndReopened(0, 0, "20.80", { dish: 1000 });
  const { venue, partyId, tabId } = b;
  await b.takeOff();
  const other = await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, partyId));
  const command = await commandFor(venue, partyId);
  await inTx(venue, (tx) => moveDishes(tx, venue.cfg, tabId, other, [b.water.id], command));
  expect(await b.takenOff()).toMatchObject([{ canPutBack: false }]);
});

it("put back, is listed once in its approver's personal data", async () => {
  const b = await paidAndReopened(0, 700, "19.53");
  await b.putBack(await b.takeOff());
  expect(await b.closeUnchanged()).toBe("closed");
  expect(await b.personalData()).toBe(1);
});

it("is refused when the bill would then come to less than what was paid ahead on it", async () => {
  const b = await paidAndReopened(0, 700, "4.53", { booking: "15.00" });
  const off = await b.takeOff();
  expect(await b.give(null, "6.00")).toBe("given");
  expect(await b.tryPutBack(off)).toMatchObject({
    status: 409,
    json: { code: "bill.below_advances", params: { excess: "1.47" } },
  });
  expect(await b.held()).toHaveLength(1);
});

describe("part of a booking's payment given back at a finished table", () => {
  const givenBack = async (b: Awaited<ReturnType<typeof paidAndReopened>>) => {
    b.venue.db.run(sql`update parties set state = 'closed', closed_at = ${new Date().toISOString()}
      where id = ${b.partyId}`);
    const { id } = b.venue.db.get<{ id: string }>(
      sql`select id from bill_payments where method = 'booking_advance'`,
    )!;
    const path = `/api/working-orders/${b.tabId}/payments/${id}/refunds`;
    const answer = await send(b.app, b.cookie, "POST", path, {
      submissionId: randomUUID(),
      appliedAmount: "1.00",
      tipAmount: "0.00",
      reason: "Overpaid",
      overpaid: true,
      override: { personId: b.personId, pin: "1234" },
    } as never);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  };

  it("leaves a dish off", async () => {
    const b = await paidAndReopened(0, 0, "6.00", { booking: "15.00", onlyServed: "Water" });
    const dish = await b.cancelDish(b.water.id);
    expect(dish).toMatchObject({ canPutBack: true });
    await givenBack(b);
    expect(await b.takenOff()).toMatchObject([{ canPutBack: false }]);
    expect(await b.tryPutBack(dish)).toMatchObject({ json: { code: "working_order.out_of_date" } });
  });

  it("allows removing the receipt's discount but bars putting it back", async () => {
    const b = await paidAndReopened(0, 700, "4.53", { booking: "15.00", onlyServed: "Water" });
    await b.cancelDish(b.water.id);
    const { id } = (await b.held())[0]!;
    expect((await b.reopening()).removable).toEqual([id]);
    await givenBack(b);
    expect((await b.reopening()).removable).toEqual([id]);
    expect(await b.takeOff()).toMatchObject({ kind: "discount", canPutBack: false });
    expect(await b.held()).toEqual([]);
  });
});
