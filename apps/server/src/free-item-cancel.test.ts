import { pressClose } from "./testing/exactly-paid-fixture.js";
import { specTillApp } from "./testing/spec-till-app.js";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { adjustments } from "@waitron/adjustments";
import {
  billPayments,
  lineServiceCancellations,
  parties,
  printJobs,
  saleLines,
  sales,
  tenders,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { kitchenNotices } from "@waitron/venue-service";
import { readBillBalance } from "./bill-balance.js";
import { setTakeawayVatRate } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { applyAdjustment } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { readOrderRevision } from "./working-order-context.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { markServed } from "./working-order-serving.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  takeawayRates,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { cashPayment, refundAsManager, send } from "./testing/bill-venue.js";
import {
  cancelReasonId,
  settleCancelledCash,
  cancelItemHttp,
  cancelItemsRequest,
  GIVE_AWAY_REASON,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { inTx as partyInTx, pay, seatWithNoAllergies } from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDishOf,
  specRows,
  specSaleLines,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

let venue: AdjustmentVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

interface Ticket {
  partyId: string;
  billId: string;
  saleId: string;
  tenderId: string;
  /** Each dish line's id and line number, in line order. */
  dishes: { id: string; lineNo: number; name: string }[];
}

/** A paid ticket of `lines`, the Water comped; takeaway (Salad 4%, Water 21%; a case using Soup sets its own) unless
 * eaten here. Nothing is served. */
async function ticket(
  lines: RoundLine[],
  dining: "takeaway" | "here" = "takeaway",
  beforePaying?: (t: Ticket) => Promise<void>,
) {
  if (dining === "takeaway") await takeawayRates(venue, { Salad: "4.00", Water: "21.00" });
  const { partyId, billId } = await billWith(
    venue,
    lines,
    dining === "takeaway" ? { dining: "takeaway" } : {},
  );
  const rows = await venue.db
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      name: workingOrderLines.name,
      parent: workingOrderLines.parentLineId,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(asc(workingOrderLines.lineNo));
  const dishes = rows.filter((row) => row.parent === null);
  const water = dishes.find((row) => row.name === "Water")!;
  await inTx(venue, async (tx) => {
    const [order] = await tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));
    await applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: billId,
        expectedEdit: await readBillEditState(tx, billId),
        submissionId: randomUUID(),
        expectedRevision: order!.revision,
        lineId: water.id,
        action: "comp",
        reasonId: venue.reasonId.house,
        note: null,
        operatorId: venue.staffId,
      },
      venue.venueLocale,
    );
  });
  const open = { partyId, billId, saleId: "", tenderId: "", dishes };
  await beforePaying?.(open);
  const paid = await cashPayment(venue, venue.cookie.staff, billId, "100.00");
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, billId));
  const [tender] = await venue.db.select().from(tenders).where(eq(tenders.saleId, sale!.id));
  return {
    partyId,
    billId,
    saleId: sale!.id,
    tenderId: tender!.id,
    dishes: dishes.map(({ id, lineNo, name }) => ({ id, lineNo, name })),
  } satisfies Ticket;
}

function dish(t: Ticket, name: string, nth = 0) {
  return t.dishes.filter((row) => row.name === name)[nth]!;
}

async function cancel(
  t: Ticket,
  line: { lineNo: number; id: string },
  options: {
    keep?: boolean;
    together?: string[];
    quantity?: string;
    lineIds?: string[];
    preparationStarted?: boolean;
  } = {},
) {
  if (options.together) {
    const request = await cancelItemsRequest(
      venue.db,
      t.billId,
      [options.lineIds ?? line.id, ...options.together],
      {
        reasonId: venue.reasonId.houseVoid,
        preparationStarted: options.preparationStarted,
      },
    );
    return send(venue.app, venue.cookie.manager, "POST", request.path, request.body);
  }
  return cancelItemHttp(
    venue.db,
    venue.app,
    venue.cookie.manager,
    t.billId,
    line.lineNo,
    options.quantity,
    {
      outcome: options.keep ? "keep_charge" : "remove_charge",
      reasonId: venue.reasonId.houseVoid,
      ...(options.lineIds === undefined ? {} : { lineIds: options.lineIds }),
      ...(options.preparationStarted === undefined
        ? {}
        : { preparationStarted: options.preparationStarted }),
    },
  );
}

/** The cancellation read the Cancel sheet opens with, for a row of `lineIds` when given. */
async function consent(t: Ticket, line: { id: string }, lineIds?: string[]) {
  const query = lineIds === undefined ? "" : `?${lineIds.map((id) => `lineIds=${id}`).join("&")}`;
  const answer = await send(
    venue.app,
    venue.cookie.manager,
    "GET",
    `/api/parties/${t.partyId}/lines/${line.id}/cancellation${query}`,
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json;
}

async function serve(t: Ticket, line: { id: string }) {
  await inTx(venue, async (tx) => {
    const [party] = await tx.select().from(parties).where(eq(parties.id, t.partyId));
    await markServed(tx, venue.cfg, t.partyId, [{ lineId: line.id, quantity: "1" }], {
      expectedPartyRevision: party!.revision,
      submissionId: randomUUID(),
      operatorId: venue.staffId,
    });
  });
}

/** What a cancel writes: its cancel records, the service cancellations and the kitchen's print jobs. */
async function written(t: Ticket) {
  return {
    cancels: (
      await venue.db.select().from(adjustments).where(eq(adjustments.workingOrderId, t.billId))
    )
      .filter((row) => row.action === "cancel")
      .map((row) => ({ lineId: row.lineId, reduction: row.reduction })),
    cancellations: await venue.db
      .select({
        lineId: lineServiceCancellations.lineId,
        quantity: lineServiceCancellations.quantity,
      })
      .from(lineServiceCancellations)
      .where(
        inArray(
          lineServiceCancellations.lineId,
          t.dishes.map((row) => row.id),
        ),
      ),
    jobs: (await venue.db.select({ id: printJobs.id }).from(printJobs)).length,
  };
}

/** The cents the bill's sale filed. */
async function filedCents(t: Ticket): Promise<number> {
  const rows = await venue.db
    .select({ gross: saleLines.lineGross })
    .from(saleLines)
    .where(eq(saleLines.saleId, t.saleId));
  return rows.reduce((total, row) => total + row.gross!, 0);
}

async function refundPortions(t: Ticket, amount: string) {
  const [payment] = await venue.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, t.billId));
  expect((await inTx(venue, (tx) => readBillBalance(tx, t.billId, { now: null }))).overpaid).toBe(
    amount,
  );
  const result = await refundAsManager(
    { app: venue.app, cookie: venue.cookie.manager, adminId: venue.managerId },
    t.billId,
    payment!.id,
    amount,
    { overpaid: true, withoutPin: true },
  );
  expect(result.json).toMatchObject({ refund: { state: "completed", appliedAmount: amount } });
  const closed = await pressClose(venue, venue.cookie.manager, t.billId);
  expect(closed.status, JSON.stringify(closed.json)).toBe(200);
}

async function corrections(t: Ticket) {
  return venue.db
    .select({ total: sales.total, vat: sales.vatBreakdown })
    .from(sales)
    .where(eq(sales.correctsSaleId, t.saleId))
    .orderBy(sales.id);
}

function finishRequest(partyId: string, body: Record<string, unknown>, overpaid: string) {
  return {
    path: `/api/parties/${partyId}/finish`,
    body: {
      submissionId: body.submissionId,
      expectedPartyRevision: body.expectedPartyRevision,
      expectedEdits: [body.expectedEdit],
      expectedRefunds: [{ billId: (body.expectedEdit as { billId: string }).billId, overpaid }],
      cancellations: (body.dishes as object[]).map((d) => ({
        ...d,
        expectedBillRevision: body.expectedBillRevision,
        quantity: "1.000",
        reasonId: body.reasonId,
        preparationStarted: false,
        removeCharge: true,
      })),
    },
  };
}

async function refused(
  t: Ticket,
  attempt: () => Promise<{ status: number; json: Record<string, unknown> }>,
  reason: string,
) {
  const before = await written(t);
  const answer = await attempt();
  expect(answer.status, JSON.stringify(answer.json)).toBe(409);
  expect(answer.json).toMatchObject({ code: "tab.free_item_with_dish", params: { reason } });
  expect(await written(t)).toEqual(before);
}

const SALAD_AND_WATER: RoundLine[] = [{ name: "Salad" }, { name: "Water" }];

describe("a free item holding a share comes back with the last paid dish", () => {
  it("requires the waiting free water with the last paid dish on the order", async () => {
    const t = await ticket(SALAD_AND_WATER);
    const salad = dish(t, "Salad");
    const water = dish(t, "Water");
    const remove = async (ids: string[]) => {
      const request = await cancelItemsRequest(venue.db, t.billId, ids, {
        reasonId: venue.reasonId.houseVoid,
        preparationStarted: false,
      });
      return send(venue.app, venue.cookie.manager, "POST", request.path, request.body);
    };
    await refused(t, () => remove([salad.id]), "not_listed");
    const both = await remove([salad.id, water.id]);
    expect(both.status, JSON.stringify(both.json)).toBe(200);
    expect((await written(t)).cancels.map((row) => row.lineId).sort()).toEqual(
      [salad.id, water.id].sort(),
    );
  });

  it("brings the water back with the salad and hands back the €10.00 paid (the owner's case)", async () => {
    const t = await ticket(SALAD_AND_WATER, "takeaway", async (order) => {
      await venue.db
        .update(workingOrderLines)
        .set({ unitName: { en: "l" }, soldInEach: false, countAsPortions: false })
        .where(eq(workingOrderLines.id, dish(order, "Water").id));
    });
    const salad = dish(t, "Salad");
    const water = dish(t, "Water");

    expect(await consent(t, salad)).toMatchObject({
      refundValue: { quantity: "1.000", gross: "8.33" },
      withFree: [
        {
          lineId: water.id,
          name: "Water",
          quantity: "1.000",
          unitName: { en: "l" },
          refundAmount: "1.67",
        },
      ],
    });
    expect(((await consent(t, salad)).withFree as object[])[0]).not.toHaveProperty("served");
    expect(await consent(t, water)).toMatchObject({ givenFree: true, comesBackWith: [salad.id] });

    const jobsBefore = (await written(t)).jobs;
    const answer = await cancel(t, salad, { together: [water.id] });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const after = await written(t);
    expect(after.cancels).toEqual([
      { lineId: salad.id, reduction: 1000 },
      { lineId: water.id, reduction: 200 },
    ]);
    expect(after.cancellations.sort((a, b) => a.lineId.localeCompare(b.lineId))).toEqual(
      [
        { lineId: salad.id, quantity: 1000 },
        { lineId: water.id, quantity: 1000 },
      ].sort((a, b) => a.lineId.localeCompare(b.lineId)),
    );
    expect(after.jobs).toBeGreaterThan(jobsBefore);
    expect(answer.json).not.toHaveProperty("refundLinks");
    expect(await settleCancelledCash(venue, t.billId, "10.00")).toEqual([{ total: -1000 }]);
  });

  it("refuses the salad's removal that leaves the water out", async () => {
    const t = await ticket(SALAD_AND_WATER);
    await refused(t, () => cancel(t, dish(t, "Salad")), "not_listed");
  });

  it("refuses the water's own removal, keeps its charge, and then the salad goes alone", async () => {
    const t = await ticket(SALAD_AND_WATER);
    const salad = dish(t, "Salad");
    const water = dish(t, "Water");
    await refused(t, () => cancel(t, water), "free_item");

    const plain = await cancel(t, water, { keep: true });
    expect(plain.status, JSON.stringify(plain.json)).toBe(200);
    expect(plain.json).not.toHaveProperty("refundLinks");

    const last = await cancel(t, salad);
    expect(last.status, JSON.stringify(last.json)).toBe(200);
    expect((await written(t)).cancels).toEqual([
      { lineId: water.id, reduction: 0 },
      { lineId: salad.id, reduction: 1000 },
    ]);
  });

  it.each([
    ["Salad", false, "10.00", -1000],
    ["Salad", true, "10.00", -1000],
    ["Soup", true, "6.00", -600],
  ] as const)(
    "refunds the same %s through Finish and the order with water served %s",
    async (name, served, amount, total) => {
      const results = [];
      for (const finish of [false, true]) {
        await takeawayRates(venue, { Soup: "4.00" });
        const t = await ticket(name === "Soup" ? [...SALAD_AND_WATER, { name }] : SALAD_AND_WATER);
        const paid = dish(t, name);
        const water = dish(t, "Water");
        if (name === "Soup") await serve(t, dish(t, "Salad"));
        if (served) await serve(t, water);
        if (served && name === "Salad")
          expect(await consent(t, paid)).toMatchObject({
            withFree: [{ lineId: water.id, refundAmount: "1.67", served: true }],
          });
        const ids = served ? [paid.id] : [paid.id, water.id];
        const request = await cancelItemsRequest(venue.db, t.billId, ids, {
          reasonId: venue.reasonId.houseVoid,
          preparationStarted: false,
        });
        const { path, body } = finish ? finishRequest(t.partyId, request.body, amount) : request;
        const answer = await send(venue.app, venue.cookie.manager, "POST", path, body);
        expect(answer.status, JSON.stringify(answer.json)).toBe(200);
        expect((await written(t)).cancels.map((r) => r.lineId).sort()).toEqual(ids.sort());
        expect(await settleCancelledCash(venue, t.billId, amount)).toEqual([{ total }]);
        const rows = await corrections(t);
        const lines = await venue.db
          .select({ name: saleLines.name, gross: saleLines.lineGross })
          .from(saleLines)
          .innerJoin(sales, eq(sales.id, saleLines.saleId))
          .where(eq(sales.correctsSaleId, t.saleId))
          .orderBy(saleLines.lineNo);
        results.push({ rows, lines });
      }
      expect(results[0]).toEqual(results[1]);
    },
  );

  it("refuses a free item listed with a dish that is not the last paid one", async () => {
    await takeawayRates(venue, { Soup: "4.00" });
    const t = await ticket([{ name: "Salad" }, { name: "Soup" }, { name: "Water" }]);
    await refused(
      t,
      () => cancel(t, dish(t, "Salad"), { together: [dish(t, "Water").id] }),
      "free_item",
    );
  });

  it("with several paid dishes, sends the water back with the last of them", async () => {
    await takeawayRates(venue, { Soup: "4.00" });
    const t = await ticket([{ name: "Salad" }, { name: "Soup" }, { name: "Water" }]);
    const salad = dish(t, "Salad");
    const soup = dish(t, "Soup");
    const water = dish(t, "Water");
    expect(await consent(t, salad)).not.toHaveProperty("withFree");

    const first = await cancel(t, salad);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(await consent(t, soup)).toMatchObject({ context: { billStatus: "open" } });
    const last = await cancel(t, soup, { together: [water.id] });
    expect(last.status, JSON.stringify(last.json)).toBe(200);
    expect((await written(t)).cancels).toEqual([
      { lineId: salad.id, reduction: 1000 },
      { lineId: soup.id, reduction: 600 },
      { lineId: water.id, reduction: 200 },
    ]);
  });

  it("keeps the water while a served paid dish stays", async () => {
    await takeawayRates(venue, { Soup: "4.00" });
    const t = await ticket([{ name: "Salad" }, { name: "Soup" }, { name: "Water" }]);
    const soup = dish(t, "Soup");
    await serve(t, dish(t, "Salad"));
    expect(await consent(t, soup)).not.toHaveProperty("withFree");
    const answer = await cancel(t, soup);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect((await written(t)).cancels).toEqual([{ lineId: soup.id, reduction: 600 }]);
    expect(await settleCancelledCash(venue, t.billId, "6.00")).toEqual([{ total: -600 }]);
  });

  it("does not offer the water with a paid dish that has nothing left to cancel", async () => {
    const t = await ticket(SALAD_AND_WATER);
    const salad = dish(t, "Salad");
    const plain = await cancel(t, salad, { keep: true });
    expect(plain.status, JSON.stringify(plain.json)).toBe(200);
    expect(await consent(t, salad)).not.toHaveProperty("withFree");
    expect(await consent(t, dish(t, "Water"))).toMatchObject({ comesBackWith: [] });
  });

  it("offers the water with a row's last portion when the other was served and cancelled before payment", async () => {
    const t = await ticket(
      [{ name: "Salad", quantity: "2" }, { name: "Water" }],
      "takeaway",
      async (open) => {
        const first = dish(open, "Salad", 0);
        await serve(open, first);
        const kept = await cancel(open, first, { keep: true, preparationStarted: true });
        expect(kept.status, JSON.stringify(kept.json)).toBe(200);
      },
    );
    const row = [dish(t, "Salad", 0).id, dish(t, "Salad", 1).id];
    const water = dish(t, "Water");
    expect(await consent(t, dish(t, "Salad", 1), row)).toMatchObject({
      withFree: [{ lineId: water.id }],
    });
    const last = await cancel(t, dish(t, "Salad", 1), {
      lineIds: row,
      quantity: "1",
      together: [water.id],
    });
    expect(last.status, JSON.stringify(last.json)).toBe(200);
  });

  it("gives one portion of a two-salad row its own share, and the other brings the water back", async () => {
    const t = await ticket([{ name: "Salad", quantity: "2" }, { name: "Water" }]);
    const first = dish(t, "Salad", 0);
    const second = dish(t, "Salad", 1);
    const water = dish(t, "Water");
    const row = [first.id, second.id];
    expect(await consent(t, first, row)).toMatchObject({
      refundValue: { quantity: "2.000", gross: "18.18" },
      withFree: [{ lineId: water.id, refundAmount: "1.82" }],
    });

    const one = await cancel(t, first, { lineIds: row, quantity: "1" });
    expect(one.status, JSON.stringify(one.json)).toBe(200);
    expect((await written(t)).cancels).toEqual([{ lineId: first.id, reduction: 1000 }]);

    const other = await cancel(t, first, { together: [water.id] });
    expect(other.status, JSON.stringify(other.json)).toBe(200);
    expect((await written(t)).cancels).toEqual([
      { lineId: first.id, reduction: 1000 },
      { lineId: first.id, reduction: 1000 },
      { lineId: water.id, reduction: 200 },
    ]);
    expect(await settleCancelledCash(venue, t.billId, "20.00")).toEqual([{ total: -2000 }]);
  });

  it("hands back every filed cent of a salads row that does not split evenly, the water with the last", async () => {
    const t = await ticket([{ name: "Salad", quantity: "3" }, { name: "Water" }]);
    const salads = [0, 1, 2].map((nth) => dish(t, "Salad", nth));
    const water = dish(t, "Water");
    const row = salads.map((salad) => salad.id);
    // The salads row filed €28.13 and the water €1.87; the row's cents go to its portions in line
    // order, the cent left over to the earliest.
    expect(
      await Promise.all(
        salads.map(
          async (salad) => ((await consent(t, salad)) as { refundValue?: unknown }).refundValue,
        ),
      ),
    ).toEqual([
      { quantity: "1.000", gross: "9.38" },
      { quantity: "1.000", gross: "9.38" },
      { quantity: "1.000", gross: "9.37" },
    ]);
    expect(await consent(t, salads[0]!, row)).toMatchObject({
      refundValue: { quantity: "3.000", gross: "28.13" },
      rowRefunds: ["9.37", "9.38", "9.38"],
      withFree: [{ lineId: water.id, refundAmount: "1.87" }],
    });

    const first = await cancel(t, salads[0]!, { lineIds: row, quantity: "1" });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const second = await cancel(t, salads[0]!, { lineIds: row.slice(0, 2), quantity: "1" });
    expect(second.status, JSON.stringify(second.json)).toBe(200);
    const last = await cancel(t, salads[0]!, { together: [water.id] });
    expect(last.status, JSON.stringify(last.json)).toBe(200);
    expect(await settleCancelledCash(venue, t.billId, "30.00")).toEqual([{ total: -3000 }]);
  });

  it.each([3, 4, 7])(
    "hands back exactly what %i salads and the water filed, one salad at a time through the row still on the bill, each refunded straight away",
    async (count) => {
      const t = await ticket([{ name: "Salad", quantity: String(count) }, { name: "Water" }]);
      const water = dish(t, "Water");
      const left = Array.from({ length: count }, (_, nth) => dish(t, "Salad", nth));
      while (left.length > 0) {
        const row = left.map((salad) => salad.id);
        const one =
          left.length === 1
            ? await cancel(t, left[0]!, { together: [water.id] })
            : await cancel(t, left[0]!, { lineIds: row, quantity: "1" });
        expect(one.status, JSON.stringify(one.json)).toBe(200);
        await refundPortions(t, "10.00");
        left.pop();
      }
      expect((await corrections(t)).map((r) => r.total)).toEqual(Array(count).fill(-1000));
      expect(await filedCents(t)).toBe(count * 1000);
    },
  );

  it("hands back exactly what four salads and the water filed when single portions and the row mix", async () => {
    const t = await ticket([{ name: "Salad", quantity: "4" }, { name: "Water" }]);
    const salads = [0, 1, 2, 3].map((nth) => dish(t, "Salad", nth));
    const water = dish(t, "Water");
    const attempts = [
      () => cancel(t, salads[1]!, { lineIds: salads.map((salad) => salad.id), quantity: "1" }),
      () => cancel(t, salads[0]!),
      () =>
        cancel(t, salads[1]!, {
          lineIds: [salads[1]!.id, salads[2]!.id],
          quantity: "2",
          together: [water.id],
        }),
    ];
    for (const [i, attempt] of attempts.entries()) {
      const one = await attempt();
      expect(one.status, JSON.stringify(one.json)).toBe(200);
      await refundPortions(t, i === 2 ? "20.00" : "10.00");
    }
    expect((await corrections(t)).map((r) => r.total)).toEqual([-1000, -1000, -2000]);
  });

  it("keeps the water from the soup while a salads row that does not split evenly stays", async () => {
    await takeawayRates(venue, { Soup: "4.00" });
    const t = await ticket([{ name: "Salad", quantity: "2" }, { name: "Soup" }, { name: "Water" }]);
    const soup = dish(t, "Soup");
    const water = dish(t, "Water");
    // Filed: the salads row €18.57, the soup €5.57 and the water €1.86.
    expect(await consent(t, soup)).not.toHaveProperty("withFree");
    const answer = await consent(t, water);
    expect(answer).toMatchObject({ givenFree: true });
    expect([...(answer.comesBackWith as string[])].sort()).toEqual(
      [dish(t, "Salad", 0).id, dish(t, "Salad", 1).id, soup.id].sort(),
    );
    await refused(t, () => cancel(t, soup, { together: [water.id] }), "free_item");
  });

  it("brings the water back with a paid dish whose own filed share rounds to nothing", async () => {
    await takeawayRates(venue, { Fish: "4.00" });
    const t = await ticket([{ name: "Fish", quantity: "0.001" }, { name: "Water" }]);
    const fish = dish(t, "Fish");
    const water = dish(t, "Water");
    // A gram of fish was paid €0.01; it filed €0.00 and the water €0.01.
    expect(await consent(t, fish)).toMatchObject({
      refundValue: { quantity: "0.001", gross: "0.00" },
      withFree: [{ lineId: water.id, refundAmount: "0.01" }],
    });
    expect(await consent(t, water)).toMatchObject({ givenFree: true, comesBackWith: [fish.id] });
    await refused(t, () => cancel(t, water), "free_item");

    const answer = await cancel(t, fish, { quantity: "0.001", together: [water.id] });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect((await written(t)).cancels).toEqual([
      { lineId: fish.id, reduction: 1 },
      { lineId: water.id, reduction: 200 },
    ]);
    expect(await settleCancelledCash(venue, t.billId, "0.01")).toEqual([{ total: -1 }]);
  });

  it("keeps the water from the salad while a paid soup whose value cannot be read stays", async () => {
    await takeawayRates(venue, { Soup: "4.00" });
    const t = await ticket([{ name: "Salad" }, { name: "Soup" }, { name: "Water" }]);
    const salad = dish(t, "Salad");
    const soup = dish(t, "Soup");
    const water = dish(t, "Water");
    await inTx(venue, async (tx) => {
      // A stored extra no filed row stands for stands in for any paid dish the sale cannot value.
      const name = "working_order_lines_require_open_parent_insert";
      const [trigger] = tx.all<{ sql: string }>(
        sql`select sql from sqlite_master where type = 'trigger' and name = ${name}`,
      );
      tx.run(sql.raw(`drop trigger ${name}`));
      const [row] = await tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.id, water.id));
      await tx.insert(workingOrderLines).values({
        ...row!,
        id: randomUUID(),
        lineNo: 99,
        parentLineId: soup.id,
        cohortId: null,
        cohortOrdinal: null,
        wholePortion: null,
      });
      tx.run(sql.raw(trigger!.sql));
    });
    expect(await consent(t, soup)).not.toHaveProperty("refundValue");

    expect(await consent(t, salad)).not.toHaveProperty("withFree");
    const answer = await consent(t, water);
    expect([...(answer.comesBackWith as string[])].sort()).toEqual([salad.id, soup.id].sort());
    await refused(t, () => cancel(t, salad, { together: [water.id] }), "free_item");
  });

  it.each([
    ["the kitchen started the salad", "kitchen"],
    ["staff say the fired salad was started", "staff"],
  ] as const)("records the preparation of each selected dish when %s", async (_, how) => {
    const t = await ticket(SALAD_AND_WATER);
    const salad = dish(t, "Salad");
    const water = dish(t, "Water");
    if (how === "kitchen") {
      const [item] = await venue.db
        .select()
        .from(ticketItems)
        .where(eq(ticketItems.workingOrderLineId, salad.id));
      await inTx(venue, (tx) => advanceTicketItem(tx, item!.id, "preparing"));
    }

    const answer = await cancel(t, salad, {
      together: [water.id],
      ...(how === "staff" ? { preparationStarted: true } : {}),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const records = await venue.db
      .select({ lineId: adjustments.lineId, started: adjustments.preparationStarted })
      .from(adjustments)
      .where(and(eq(adjustments.workingOrderId, t.billId), eq(adjustments.action, "cancel")));
    const service = await venue.db
      .select({
        lineId: lineServiceCancellations.lineId,
        started: lineServiceCancellations.wasStarted,
      })
      .from(lineServiceCancellations)
      .where(inArray(lineServiceCancellations.lineId, [salad.id, water.id]));
    const notices = await venue.db
      .select({ lineName: kitchenNotices.lineName, started: kitchenNotices.wasStarted })
      .from(kitchenNotices)
      .where(eq(kitchenNotices.workingOrderId, t.billId));
    const startedOf = (rows: { lineId: string | null; started: boolean | null }[], id: string) =>
      rows.find((row) => row.lineId === id)!.started;
    expect([startedOf(records, salad.id), startedOf(records, water.id)]).toEqual([
      true,
      how === "staff",
    ]);
    expect([startedOf(service, salad.id), startedOf(service, water.id)]).toEqual([
      true,
      how === "staff",
    ]);
    expect(notices.sort((a, b) => a.lineName.localeCompare(b.lineName))).toEqual([
      { lineName: "GREENS", started: true },
      { lineName: "STILL", started: how === "staff" },
    ]);
  });

  it("leaves a ticket eaten here, whose water filed €0, as it was", async () => {
    const t = await ticket(SALAD_AND_WATER, "here");
    const salad = dish(t, "Salad");
    expect(await consent(t, salad)).not.toHaveProperty("withFree");
    expect(await consent(t, dish(t, "Water"))).not.toHaveProperty("givenFree");
    const answer = await cancel(t, salad);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect((await written(t)).cancels).toEqual([{ lineId: salad.id, reduction: 1000 }]);
  });
});

describe("a free set menu on a takeaway ticket", () => {
  let spec: SpecVenue;
  let ordinary: Record<SpecDish, string>;

  useVenueDb({
    resetPerTest: false,
    migrations: migrationOptionsFor(manifestSets(), null),
    timeoutMs: 60_000,
    setup: async (db) => {
      spec = await setupSetMenuSpecVenue(db);
      ordinary = await addSpecDishesToFullMenu(spec);
      await partyInTx(spec.venue, (tx) =>
        setTakeawayVatRate(tx, spec.venue.productId("Water"), "21.00"),
      );
    },
  });

  /** A settled takeaway ticket: a Daily of Soup and Sirloin given free, and a Water at 21%. */
  async function freeDailyTicket() {
    const { venue } = spec;
    const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
    await partyInTx(venue, (tx) =>
      tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, bill.tabId)),
    );
    const draft = await saveSetMenuDraft(
      venue,
      bill,
      { menuItemId: ordinary.Soup, quantity: "1" },
      { menuItemId: ordinary.Sirloin, quantity: "1" },
      { menuItemId: venue.item("Water"), quantity: "1" },
    );
    await sendSpecDraft(spec, draft.partyId, draft.id, "fire");
    const daily = (await specRows(spec, bill.tabId)).find(
      ({ setMenuRole }) => setMenuRole === "set_menu",
    )!;
    await partyInTx(venue, async (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        {
          admission: testTradingAdmission(),
          orderId: bill.tabId,
          expectedEdit: await readBillEditState(tx, bill.tabId),
          submissionId: randomUUID(),
          expectedRevision: await readOrderRevision(tx, bill.tabId),
          lineId: daily.id,
          reasonId: await reasonIdOf(tx, GIVE_AWAY_REASON),
          action: "comp",
          note: null,
          operatorId: venue.operator.personId,
        },
        venue.cfg.locale,
      ),
    );
    await pay(venue, bill.tabId, "100.00");
    const rows = await specRows(spec, bill.tabId);
    const dish = (name: string) =>
      rows.find(
        (row) => row.parentLineId === null && (specDishOf(spec, row) ?? row.name) === name,
      )!;
    return { billId: bill.tabId, partyId: bill.partyId, dish };
  }

  async function remove(billId: string, ids: string[], finishParty?: string) {
    const { app, cookie } = await specTillApp(spec);
    const request = await cancelItemsRequest(spec.venue.db, billId, ids, {
      reasonId: await partyInTx(spec.venue, cancelReasonId),
    });
    const { path, body } = finishParty ? finishRequest(finishParty, request.body, "2.00") : request;
    return send(app, cookie, "POST", path, body);
  }

  async function cancelsOn(billId: string) {
    return (
      await spec.venue.db.select().from(adjustments).where(eq(adjustments.workingOrderId, billId))
    )
      .filter((row) => row.action === "cancel")
      .map((row) => ({ lineId: row.lineId, reduction: row.reduction }));
  }

  it.each([false, true])(
    "reverses only the €2 paid for Water with the free Daily, Finish %s",
    async (finish) => {
      const t = await freeDailyTicket();
      const water = t.dish("Water");
      const sirloin = t.dish("Sirloin");
      const filed = await specSaleLines(spec, t.billId);

      expect(filed.map(({ name, lineGross }) => [name, lineGross])).toEqual([
        ["Soup", 0],
        ["Sirloin", 48],
        ["Water", 19],
        ["Daily menu", 133],
      ]);

      const answer = await remove(
        t.billId,
        [water.id, t.dish("Soup").id, sirloin.id],
        finish ? t.partyId : undefined,
      );
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const { app, cookie, personId } = await specTillApp(spec);
      const { db } = spec.venue;
      const [payment] = await db
        .select()
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, t.billId));
      const refund = await refundAsManager(
        { app, cookie, adminId: personId },
        t.billId,
        payment!.id,
        "2.00",
        { overpaid: true, drawer: "none" },
      );
      expect(refund.status, JSON.stringify(refund.json)).toBe(200);
      const closed = await pressClose({ db, app }, cookie, t.billId);
      expect(closed.status, JSON.stringify(closed.json)).toBe(200);
      const [receipt] = await db.select().from(sales).where(eq(sales.workingOrderId, t.billId));
      const corrections = await db
        .select()
        .from(sales)
        .where(eq(sales.correctsSaleId, receipt!.id));
      expect(refund.json).toMatchObject({ refund: { state: "completed", appliedAmount: "2.00" } });
      expect(receipt).toMatchObject({
        total: 200,
        vatBreakdown: [
          { rate: "10.00", base: "1.65", tax: "0.16" },
          { rate: "21.00", base: "0.16", tax: "0.03" },
        ],
      });
      expect(corrections).toMatchObject([
        {
          total: -200,
          vatBreakdown: [
            { rate: "10.00", base: "-1.65", tax: "-0.16" },
            { rate: "21.00", base: "-0.16", tax: "-0.03" },
          ],
        },
      ]);
      expect(
        (await specSaleLines(spec, t.billId, corrections[0]!.id)).map((r) => [r.name, r.lineGross]),
      ).toEqual([
        ["Sirloin", -48],
        ["Water", -19],
        ["Daily menu", -133],
      ]);
    },
  );

  it("still refuses the Sirloin's own removal", async () => {
    const t = await freeDailyTicket();
    const reply = await remove(t.billId, [t.dish("Sirloin").id]);
    expect(reply.status).toBe(409);
    expect(reply.json).toMatchObject({
      code: "tab.free_item_with_dish",
      params: { reason: "free_item" },
    });
    expect(await cancelsOn(t.billId)).toEqual([]);
  });
});
