import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  activityLog,
  floorZones,
  products,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createPinThrottle, hashPin, type BuiltInRoleKey } from "@waitron/identity";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { Dining } from "@waitron/shared";
import {
  departments,
  menuPeriods,
  replaceMenuWeek,
  setDepartmentSalePolicyField,
  updateDepartment,
} from "@waitron/venue-service";
import {
  checkCustomItemApproval,
  parseCustomItemApproval,
  recordedCustomItemApproval,
} from "./custom-item-approval.js";
import { readBillEditState } from "./bill-editing.js";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import "./errors.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
afterEach(() => vi.useRealTimers());

const PIN = "5555";

interface Venue {
  venue: BillVenue;
  counter: ZoneOffers;
  tarta: string;
  supervisor: string;
  manager: string;
  /** Staff, PIN 5555, who does not hold `order.custom_item`. */
  colleague: string;
}

async function person(v: BillVenue, role: BuiltInRoleKey): Promise<string> {
  const [row] = await seedPersons(v.db, {
    displayName: `${role} ${randomUUID().slice(0, 8)}`,
    pinHash: hashPin(PIN),
    role,
  });
  return row!.id;
}

/** A Counter where the till chooses eaten here or taken away, operated by staff. */
async function staffCounter(): Promise<Venue> {
  const venue = await provisionBillVenue(suite.db);
  const made = await inTx(venue, async (tx) => {
    for (const { id } of await tx.select({ id: departments.id }).from(departments))
      await setDepartmentSalePolicyField(tx, id, "dining", "till_choice");
    const [tarta] = await tx
      .select({ id: products.id })
      .from(products)
      .where(eq(products.name, TORTE));
    const counter = await offerProducts(tx);
    await setBuiltInRoleForTest(tx, venue.operatorId, "staff");
    return { counter, tarta: counter.offerFor(tarta!.id) };
  });
  return {
    venue,
    ...made,
    supervisor: await person(venue, "supervisor"),
    manager: await person(venue, "manager"),
    colleague: await person(venue, "staff"),
  };
}

const custom = (name = "Bottle of Albarino", unitPriceGross = "24.50") => ({
  custom: { name, unitPriceGross, takeawayRateBp: null },
  quantity: "1",
});

const approval = (personId: string, pin = PIN) => ({ override: { personId, pin } });

async function park(v: Venue, lines: unknown[], extra: Record<string, unknown> = {}) {
  const id = randomUUID();
  const answer = await send(v.venue.app, v.venue.cookie, "POST", "/api/working-orders", {
    id,
    dining: "eat_in",
    zoneId: v.counter.zoneId,
    lines,
    ...extra,
  });
  return { id, answer };
}

async function save(
  v: Venue,
  orderId: string,
  lines: unknown[],
  extra: Record<string, unknown> = {},
) {
  const [order] = await v.venue.db
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, orderId));
  return send(v.venue.app, v.venue.cookie, "PUT", `/api/working-orders/${orderId}`, {
    dining: "eat_in",
    revision: order!.revision,
    expectedEdit: await inTx(v.venue, (tx) => readBillEditState(tx, orderId)),
    lines,
    ...extra,
  });
}

function payWalkUp(v: Venue, id: string, submissionId: string, basket: Record<string, unknown>) {
  return send(v.venue.app, v.venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    submissionId,
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "50.00",
    dining: "eat_in" satisfies Dining,
    basket: { zoneId: v.counter.zoneId, ...basket },
  });
}

const approve = (v: Venue, personId: string, pin = PIN) =>
  send(v.venue.app, v.venue.cookie, "POST", "/api/custom-item-approval", { personId, pin });

function activities(v: Venue) {
  return v.venue.db
    .select()
    .from(activityLog)
    .where(eq(activityLog.kind, "order.custom_item_added"));
}

function orderCount(v: Venue): number {
  return v.venue.db.all<{ n: number }>(sql`select count(*) as n from working_orders`)[0]!.n;
}

function linesOf(v: Venue, orderId: string) {
  return v.venue.db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, orderId))
    .orderBy(workingOrderLines.lineNo);
}

const notPermitted = {
  code: "authorization.not_permitted",
  params: { permission: "order.custom_item" },
};

/** The wrong-PIN limit counts within a window read from `performance.now`; this holds it still. */
function holdThrottleClock() {
  const clock = vi.spyOn(performance, "now").mockReturnValue(0);
  onTestFinished(() => clock.mockRestore());
}

describe("a supervisor's PIN for a custom item", () => {
  it("staff with a supervisor's PIN adds it", async () => {
    const v = await staffCounter();
    const { id, answer } = await park(v, [custom()], {
      customItemApproval: approval(v.supervisor),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [line] = await linesOf(v, id);
    const logged = await activities(v);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      personId: v.venue.operatorId,
      subjectId: id,
      data: { lineId: line!.id, unitPriceGross: "24.50", authorizedBy: v.supervisor },
    });
  });

  it("a wrong or throttled PIN at a send is answered authorization.not_permitted, stores nothing, and counts towards the limit", async () => {
    holdThrottleClock();
    const v = await staffCounter();
    const before = orderCount(v);
    for (let i = 0; i < 4; i++) {
      const { answer } = await park(v, [custom()], {
        customItemApproval: approval(v.supervisor, "9999"),
      });
      expect([answer.status, answer.json]).toEqual([403, notPermitted]);
      expect(orderCount(v)).toBe(before);
      expect(await activities(v)).toEqual([]);
    }
    // The right PIN is now throttled: still the same answer at a send.
    const { answer } = await park(v, [custom()], { customItemApproval: approval(v.supervisor) });
    expect([answer.status, answer.json]).toEqual([403, notPermitted]);
    expect(orderCount(v)).toBe(before);
    expect(await activities(v)).toEqual([]);
    // The approval route answers the precise reason: the four wrong PINs counted.
    const asked = await approve(v, v.supervisor);
    expect([asked.status, asked.json.code]).toEqual([429, "pin.throttled"]);
  });

  it("one approval covers two custom lines in one save", async () => {
    const v = await staffCounter();
    const { id, answer } = await park(v, [{ menuItemId: v.tarta, quantity: "1" }]);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [tarta] = await linesOf(v, id);
    const saved = await save(
      v,
      id,
      [
        { workingOrderLineId: tarta!.id, menuItemId: v.tarta, quantity: "1" },
        custom("Bottle of Albarino"),
        custom("Cheese board", "12.00"),
      ],
      { customItemApproval: approval(v.manager) },
    );
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    const rows = await linesOf(v, id);
    expect(rows.map((row) => row.name)).toEqual(["Torte", "Bottle of Albarino", "Cheese board"]);
    const logged = await activities(v);
    expect(logged.map((row) => row.data)).toEqual(
      expect.arrayContaining([
        { lineId: rows[1]!.id, unitPriceGross: "24.50", authorizedBy: v.manager },
        { lineId: rows[2]!.id, unitPriceGross: "12.00", authorizedBy: v.manager },
      ]),
    );
    expect(logged).toHaveLength(2);
  });

  it("an approver without the permission refuses", async () => {
    const v = await staffCounter();
    const before = orderCount(v);
    const { answer } = await park(v, [custom()], {
      customItemApproval: approval(v.colleague),
    });
    expect([answer.status, answer.json]).toEqual([403, notPermitted]);
    expect(orderCount(v)).toBe(before);
    expect(await activities(v)).toEqual([]);

    // An approver who loses the permission between the PIN check and the write is refused there.
    const session = v.venue.db.all<{ id: string; device_id: string }>(
      sql`select id, device_id from till_sessions where person_id = ${v.venue.operatorId} and ended_at is null limit 1`,
    )[0]!;
    const confirmation = await checkCustomItemApproval(
      suite.db,
      { sessionId: session.id, personId: v.venue.operatorId, deviceId: session.device_id },
      createPinThrottle(),
      parseCustomItemApproval(approval(v.supervisor)),
    );
    await inTx(v.venue, (tx) => setBuiltInRoleForTest(tx, v.supervisor, "staff"));
    await expect(withTransaction(suite.db, (tx) => confirmation.confirm(tx))).rejects.toMatchObject(
      notPermitted,
    );
  });

  it(
    "a late dish and a custom item approved by the same manager in one park",
    { timeout: 10_000 },
    async () => {
      const v = await staffCounter();
      const late = await lateCounter(v);
      const unconfirmed = await park(v, [{ menuItemId: v.tarta, quantity: "1" }]);
      expect([unconfirmed.answer.status, unconfirmed.answer.json]).toMatchObject([
        409,
        { code: "menu_period.ended", params: { needsManager: true } },
      ]);
      const { id, answer } = await park(v, [{ menuItemId: v.tarta, quantity: "1" }, custom()], {
        lateSend: { menuIds: [v.counter.menuId], override: { personId: v.manager, pin: PIN } },
        customItemApproval: approval(v.manager),
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const [tarta] = await linesOf(v, id);
      expect(tarta).toMatchObject({ latePeriodName: late, lateConfirmedBy: v.manager });
      const logged = await activities(v);
      expect(logged.map((row) => (row.data as { authorizedBy: string }).authorizedBy)).toEqual([
        v.manager,
      ]);
    },
  );

  it("both PINs in one park, the custom one wrong", async () => {
    const v = await staffCounter();
    await lateCounter(v);
    const before = orderCount(v);
    const { answer } = await park(v, [{ menuItemId: v.tarta, quantity: "1" }, custom()], {
      lateSend: { menuIds: [v.counter.menuId], override: { personId: v.manager, pin: PIN } },
      customItemApproval: approval(v.manager, "9999"),
    });
    expect([answer.status, answer.json]).toEqual([403, notPermitted]);
    expect(orderCount(v)).toBe(before);
    expect(await activities(v)).toEqual([]);
  });

  it("the approval is not part of the payment fingerprint", async () => {
    const v = await staffCounter();
    const id = randomUUID();
    const submissionId = randomUUID();
    const first = await payWalkUp(v, id, submissionId, {
      lines: [custom()],
      customItemApproval: approval(v.supervisor),
    });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    for (const retry of [{ customItemApproval: approval(v.manager) }, {}]) {
      const again = await payWalkUp(v, id, submissionId, { lines: [custom()], ...retry });
      expect(again.status, JSON.stringify(again.json)).toBe(200);
      expect(again.json).toEqual(withoutRefundNeeds(first.json));
    }
    expect(await activities(v)).toHaveLength(1);
  });

  it("a recorded payment's retry answers its result after the approver lost the permission", async () => {
    const v = await staffCounter();
    const id = randomUUID();
    const submissionId = randomUUID();
    const basket = { lines: [custom()], customItemApproval: approval(v.supervisor) };
    const first = await payWalkUp(v, id, submissionId, basket);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    await inTx(v.venue, (tx) => setBuiltInRoleForTest(tx, v.supervisor, "staff"));

    const again = await payWalkUp(v, id, submissionId, basket);
    expect([again.status, again.json]).toEqual([200, withoutRefundNeeds(first.json)]);
    expect(await activities(v)).toHaveLength(1);

    const before = orderCount(v);
    const fresh = await payWalkUp(v, randomUUID(), randomUUID(), basket);
    expect([fresh.status, fresh.json]).toEqual([403, notPermitted]);
    expect(orderCount(v)).toBe(before);
  });

  it("a recorded payment's retry with a wrong PIN answers its result and counts the PIN", async () => {
    holdThrottleClock();
    const v = await staffCounter();
    const id = randomUUID();
    const submissionId = randomUUID();
    const first = await payWalkUp(v, id, submissionId, {
      lines: [custom()],
      customItemApproval: approval(v.supervisor),
    });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    for (let i = 0; i < 4; i++) {
      const again = await payWalkUp(v, id, submissionId, {
        lines: [custom()],
        customItemApproval: approval(v.supervisor, "9999"),
      });
      expect([again.status, again.json]).toEqual([200, withoutRefundNeeds(first.json)]);
    }
    expect(await activities(v)).toHaveLength(1);
    const asked = await approve(v, v.supervisor);
    expect([asked.status, asked.json.code]).toEqual([429, "pin.throttled"]);
  });

  it("a Counter payment looks for a recorded payment before its transaction only when it carries an approval", async () => {
    const v = await staffCounter();
    const submissionReads = async (basket: Record<string, unknown>) => {
      const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
      try {
        const paid = await payWalkUp(v, randomUUID(), randomUUID(), basket);
        expect(paid.status, JSON.stringify(paid.json)).toBe(200);
        return prepare.mock.calls.filter(
          ([text]) =>
            text.includes('from "refunds" inner join "bill_payments"') &&
            text.includes('"refunds"."submission_id" = ?'),
        ).length;
      } finally {
        prepare.mockRestore();
      }
    };
    const dish = { menuItemId: v.tarta, quantity: "1" };
    const withApproval = await submissionReads({
      lines: [dish, custom()],
      customItemApproval: approval(v.supervisor),
    });
    const without = await submissionReads({ lines: [dish] });
    expect(without).toBeGreaterThan(0);
    expect(withApproval).toBe(without + 1);
  });

  it("a recorded payment's confirmation refuses if a write asks it", async () => {
    const v = await staffCounter();
    const session = v.venue.db.all<{ id: string; device_id: string }>(
      sql`select id, device_id from till_sessions where person_id = ${v.venue.operatorId} and ended_at is null limit 1`,
    )[0]!;
    const confirmation = await recordedCustomItemApproval(
      suite.db,
      { sessionId: session.id, personId: v.venue.operatorId, deviceId: session.device_id },
      createPinThrottle(),
      parseCustomItemApproval(approval(v.supervisor)),
    );
    await expect(withTransaction(suite.db, (tx) => confirmation.confirm(tx))).rejects.toMatchObject(
      notPermitted,
    );
  });

  it("the Counter's pay takes the approval inside its basket", async () => {
    const v = await staffCounter();
    const refused = await payWalkUp(v, randomUUID(), randomUUID(), { lines: [custom()] });
    expect([refused.status, refused.json]).toEqual([403, notPermitted]);
    const id = randomUUID();
    const paid = await payWalkUp(v, id, randomUUID(), {
      lines: [custom()],
      customItemApproval: approval(v.supervisor),
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect((await activities(v)).map((row) => row.data)).toEqual([
      expect.objectContaining({ authorizedBy: v.supervisor }),
    ]);
  });

  it("a reopened custom line sent again without its id is new, and takes a supervisor's PIN", async () => {
    const v = await staffCounter();
    const { id, answer } = await park(v, [{ menuItemId: v.tarta, quantity: "1" }, custom()], {
      customItemApproval: approval(v.supervisor),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const stored = await v.venue.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id));
    const tarta = stored.find((line) => line.name === TORTE)!;
    const kept = { workingOrderLineId: tarta.id, menuItemId: v.tarta, quantity: "1" };

    const refused = await save(v, id, [kept, custom()]);
    expect([refused.status, refused.json]).toEqual([403, notPermitted]);
    const approved = await save(v, id, [kept, custom()], {
      customItemApproval: approval(v.supervisor),
    });
    expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    const after = await v.venue.db
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id));
    expect(after.map((line) => line.id)).not.toContain(
      stored.find((line) => line.name !== TORTE)!.id,
    );
    expect(after).toHaveLength(2);
    expect((await activities(v)).map((row) => row.data)).toEqual([
      expect.objectContaining({ authorizedBy: v.supervisor }),
      expect.objectContaining({ authorizedBy: v.supervisor }),
    ]);
  });

  it("a card reader payment takes the approval inside its basket", async () => {
    const v = await staffCounter();
    const payByReader = (basket: Record<string, unknown>) =>
      send(v.venue.app, v.venue.cookie, "POST", `/api/working-orders/${randomUUID()}/payments`, {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "reader",
        dining: "eat_in" satisfies Dining,
        basket: { zoneId: v.counter.zoneId, lines: [custom()], ...basket },
      });
    const refused = await payByReader({});
    expect([refused.status, refused.json]).toEqual([403, notPermitted]);
    const paid = await payByReader({ customItemApproval: approval(v.supervisor) });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json.outcome).toBe("received");
    expect((await activities(v)).map((row) => row.data)).toEqual([
      expect.objectContaining({ authorizedBy: v.supervisor }),
    ]);
  });

  it("the approval route", async () => {
    holdThrottleClock();
    const v = await staffCounter();
    const ok = await approve(v, v.supervisor);
    expect(ok.status, JSON.stringify(ok.json)).toBe(204);
    expect(await approve(v, v.manager)).toMatchObject({ status: 204 });
    const wrong = await approve(v, v.supervisor, "9999");
    expect([wrong.status, wrong.json.code]).toEqual([401, "pin.invalid"]);
    const colleague = await approve(v, v.colleague);
    expect([colleague.status, colleague.json]).toEqual([403, notPermitted]);
  });

  it("refuses a malformed approval", async () => {
    const v = await staffCounter();
    const before = orderCount(v);
    for (const [customItemApproval, field] of [
      [null, "customItemApproval"],
      ["1234", "customItemApproval"],
      [[], "customItemApproval"],
      [{}, "customItemApproval"],
      [{ override: "1234" }, "override"],
    ] as const) {
      const { answer } = await park(v, [custom()], { customItemApproval });
      expect([answer.status, answer.json], JSON.stringify(customItemApproval)).toEqual([
        400,
        { code: "management.request_invalid", params: { field } },
      ]);
    }
    expect(orderCount(v)).toBe(before);
    expect(await activities(v)).toEqual([]);
    const { answer } = await park(v, [custom()], {
      customItemApproval: { override: { personId: "x", pin: PIN } },
    });
    expect([answer.status, answer.json]).toEqual([403, notPermitted]);
  });
});

/**
 * Ends the Counter's menu at 14:00 and holds the clock at 14:05 on a Monday in Madrid, with late
 * dishes needing a manager; answers the ended period's name.
 */
async function lateCounter(v: Venue): Promise<string> {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-05T13:00:00+02:00") });
  const name = await inTx(v.venue, async (tx) => {
    await seedBusinessDay(tx, { dayCutover: "06:00" });
    const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, v.counter.zoneId));
    const [period] = await tx
      .select()
      .from(menuPeriods)
      .where(and(eq(menuPeriods.departmentId, zone!.departmentId), eq(menuPeriods.name, "Always")));
    await replaceMenuWeek(
      tx,
      zone!.departmentId,
      [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        slots: [{ periodId: period!.id, startsAt: "06:00", endsAt: "14:00" }],
      })),
      new Date(),
      1,
    );
    await updateDepartment(tx, zone!.departmentId, { lateSendNeedsManager: true });
    return period!.name;
  });
  vi.setSystemTime(new Date("2026-10-05T14:05:00+02:00"));
  return name;
}
