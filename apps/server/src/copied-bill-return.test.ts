import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { createAdjustmentReason } from "@waitron/adjustments";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode } from "@waitron/db/testing/seed.js";
import {
  billDiscounts,
  copiedBillAnswers,
  devices,
  invoiceSeries,
  saleSettlements,
  sales,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { jobOrigin } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { billFingerprints } from "./copied-bill-fingerprint.js";
import { billsSoldOnOldBox, closeBillsSoldOnOldBox } from "./copied-bill-return.js";
import type { Logger } from "./logger.js";
import { saveDraft } from "./order-drafts.js";
import { readPartyBills } from "./parties.js";
import { parkOrder } from "./working-order-open.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { holdTenPercent } from "./testing/bill-discounts.js";
import {
  cashPayment,
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  send,
  strandedPending,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import { issueOrderInvoice, printOrderForTest } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { seedReturnedCardSale, seedReturnedSale } from "./testing/returned-sale.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { fireAll, serveLine, unserveLine } from "./testing/serve-line.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

/** A bill whose unsent-dish check fails with an ordinary error, as a failing read would. */
const unsentCheck = vi.hoisted(() => ({ failsFor: undefined as string | undefined }));
vi.mock("./bill-unsent.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./bill-unsent.js")>();
  return {
    ...actual,
    assertBillHasNoUnsent: async (...args: Parameters<typeof actual.assertBillHasNoUnsent>) => {
      if (args[1] === unsentCheck.failsFor) throw new Error("the read failed");
      return actual.assertBillHasNoUnsent(...args);
    },
  };
});

let venue: BillVenue;
let complaint: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    complaint = await inTx(
      venue,
      async (tx) => (await createAdjustmentReason(tx, REASONS.complaint)).id,
    );
  },
});

function deps() {
  return {
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
  };
}

const returnCfg = () => ({ ...venue.cfg, origin: jobOrigin("handover_return") });

/** An emergency switch's marking: every open and placed bill marked, as `activate` marks them. */
function switchOver() {
  return inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
}

/** A party bill of `dishes` (Seafood rice by default), sent to the kitchen, printed when `printed`,
 * and marked by a switch unless `marked` is false; `beforeMark` runs on it first. */
async function copiedBill(
  opts: {
    printed?: boolean;
    marked?: boolean;
    dishes?: string[];
    beforeMark?: (billId: string) => Promise<void>;
  } = {},
) {
  const billId = await tabWith(venue, ...(opts.dishes ?? ["Seafood rice"]));
  await inTx(venue, (tx) => fireAll(tx, venue.cfg, billId));
  if (opts.printed === true) await printOrderForTest(deps(), venue.cfg, billId, venue.operatorId);
  await opts.beforeMark?.(billId);
  if (opts.marked !== false) await switchOver();
  return billId;
}

/** The sale of a second bill of `dishes`, printed: the figures the old box's sale copies. */
async function templateSale(
  dishes: string[] = ["Seafood rice"],
  beforePrint?: (billId: string) => Promise<void>,
) {
  const billId = await tabWith(venue, ...dishes);
  await beforePrint?.(billId);
  await printOrderForTest(deps(), venue.cfg, billId, venue.operatorId);
  const [sale] = await salesOf(billId);
  return sale!.id;
}

/** The old box's settled sale for `billId`, linked to it, copying a template of `dishes`. */
async function soldOnOldBox(
  billId: string,
  opts: {
    dishes?: string[];
    total?: number;
    settled?: boolean;
    method?: "deferred";
    templateSaleId?: string;
  } = {},
) {
  const templateSaleId = opts.templateSaleId ?? (await templateSale(opts.dishes));
  return inTx(venue, async (tx) =>
    seedReturnedSale(tx, {
      billId,
      nodeId: await seedNode(tx),
      templateSaleId,
      ...(opts.total === undefined ? {} : { total: opts.total }),
      ...(opts.settled === undefined ? {} : { settled: opts.settled }),
      ...(opts.method === undefined ? {} : { method: opts.method }),
    }),
  );
}

/** The old box's corrective taking the whole of `saleId`'s total off, in a series of its own. */
function creditedInFullOnOldBox(saleId: string) {
  return inTx(venue, async (tx) => {
    const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: sale!.nodeId, code: `R-${randomUUID()}` })
      .returning({ id: invoiceSeries.id });
    await tx.insert(sales).values({
      ...sale!,
      id: randomUUID(),
      seriesId: series!.id,
      invoiceNumber: 1,
      correctsSaleId: saleId,
      correctionReason: "article_80",
      total: -sale!.total,
    });
  });
}

/** What the bill's dishes come to here, with nothing held off them. */
function owedHere(billId: string) {
  const [row] = venue.db.all<{ owed: number }>(
    sql`select sum(line_total) as owed from working_order_lines where working_order_id = ${billId}`,
  );
  return row!.owed;
}

/** The bill's total as the table screen shows it, with what is held off it taken off. */
async function partyBillTotal(billId: string) {
  const { partyId } = await bill(billId);
  const bills = await inTx(venue, (tx) => readPartyBills(tx, partyId!));
  return bills.find((row) => row.workingOrderId === billId)!.total;
}

/** Raises line `lineNo` of `billId` to two through the till's route. */
async function raiseDish(billId: string, lineNo: number) {
  return send(venue.app, venue.cookie, "PUT", `/api/working-orders/${billId}/lines/${lineNo}`, {
    portionLineNos: [],
    revision: (await bill(billId)).revision,
    quantity: "2",
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
  });
}

async function totalOf(saleId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx.select({ total: sales.total }).from(sales).where(eq(sales.id, saleId)),
  );
  return row!.total;
}

function found(log: Logger = capturing().log) {
  return billsSoldOnOldBox(venue.db, venue.cfg.nodeId, log);
}

function capturing() {
  const entries: { level: string; event: string; fields?: Record<string, unknown> }[] = [];
  const log: Logger = (level, event, fields) => entries.push({ level, event, fields });
  return { entries, log };
}

function close(billIds: readonly string[], log: Logger = capturing().log) {
  return inTx(venue, (tx) => closeBillsSoldOnOldBox(tx, returnCfg(), billIds, log));
}

/** Closes every bill {@link billsSoldOnOldBox} finds, as the hand-back does. */
async function closeFound(log?: Logger) {
  return close(await found(log), log);
}

async function bill(billId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
  );
  return row!;
}

function answerRows(billId: string) {
  return inTx(venue, (tx) =>
    tx.select().from(copiedBillAnswers).where(eq(copiedBillAnswers.workingOrderId, billId)),
  );
}

function salesOf(billId: string) {
  return inTx(venue, (tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId)));
}

function counts() {
  const [row] = venue.db.all<{ sales: number; records: number; series: number }>(sql`select
    (select count(*) from sales) as sales,
    (select count(*) from verifactu_records) as records,
    (select count(*) from invoice_series) as series`);
  return row!;
}

async function partyRevision(partyId: string) {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

/** Sends one `dish` to the party's bill `billId` through the till's route, or holds it. */
async function sendDish(
  billId: string,
  partyId: string,
  dish = TORTE,
  release: "fire" | "hold" = "fire",
) {
  return send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    submissionId: randomUUID(),
    expectedPartyRevision: await partyRevision(partyId),
    groups: [
      {
        billId,
        lines: [{ menuItemId: venue.offerFor(dish), quantity: "1" }],
        release,
      },
    ],
  });
}

async function staffAnswer(
  billId: string,
  choice: { answer: "normal" } | { answer: "paid_on_old_box"; oldInvoiceNumber: string | null },
) {
  const { revision } = await bill(billId);
  await inTx(venue, async (tx) =>
    answerCopiedBill(
      tx,
      deps(),
      venue.cfg,
      billId,
      { expectedRevision: revision, expectedEdit: await readBillEditState(tx, billId), ...choice },
      venue.operatorId,
    ),
  );
}

/** Asserts `billId` is not found, and that closing it anyway closes nothing and writes nothing. */
async function leftAsking(billId: string) {
  expect(await found()).not.toContain(billId);
  await stillAsks(billId);
}

/** Asserts closing `billId` closes nothing and writes nothing. */
async function stillAsks(billId: string) {
  const before = await tableSnapshot(venue.db);
  expect(await close([billId])).toEqual([]);
  expect(await tableSnapshot(venue.db)).toEqual(before);
}

describe("closeBillsSoldOnOldBox", () => {
  it("finds and closes a table bill the old box sold, with no person and no new invoice", async () => {
    const billId = await copiedBill();
    const saleId = await soldOnOldBox(billId);
    const before = await bill(billId);
    const partyBefore = await partyRevisionOf(venue, billId);
    const countsBefore = counts();

    expect(await found()).toContain(billId);
    const closed = await closeFound();

    expect(closed).toContain(billId);
    expect(await answerRows(billId)).toMatchObject([
      { answer: "sold_on_old_box", personId: null, saleId, oldInvoiceNumber: null },
    ]);
    const after = await bill(billId);
    expect(after.status).toBe("abandoned");
    expect(after.revision).toBe(before.revision + 1);
    expect(await partyRevisionOf(venue, billId)).toBe(partyBefore + 1);
    expect(counts()).toEqual(countsBefore);
  });

  it("closes a bill staff answered Not paid, for which this box filed nothing", async () => {
    const billId = await copiedBill();
    await staffAnswer(billId, { answer: "normal" });
    await soldOnOldBox(billId);

    expect(await closeFound()).toContain(billId);
    expect(await answerRows(billId)).toMatchObject([
      { answer: "normal" },
      { answer: "sold_on_old_box", personId: null },
    ]);
    expect(await salesOf(billId)).toEqual([]);
  });

  it("closes a printed bill whose receipt the old box then took payment for", async () => {
    const billId = await copiedBill({ printed: true });
    const [s1] = await salesOf(billId);
    await inTx(venue, async (tx) => {
      await tx.execute(sql`insert into tenders (id, sale_id, method, amount, settled_at)
        values (${randomUUID()}, ${s1!.id}, 'cash', ${s1!.total}, ${s1!.issuedAt})`);
      await tx.insert(saleSettlements).values({ saleId: s1!.id, settledAt: s1!.issuedAt });
    });

    expect(await close(await found())).toContain(billId);

    expect((await bill(billId)).status).toBe("abandoned");
    expect(await answerRows(billId)).toMatchObject([
      { answer: "sold_on_old_box", personId: null, saleId: s1!.id },
    ]);
  });

  it("matches the amount on a bill of several dishes with a percentage discount", async () => {
    const dishes = ["Seafood rice", "Steak", "Small beer"];
    const discounted = (billId: string) =>
      holdTenPercent(venue, complaint, billId).then(() => undefined);
    const billId = await copiedBill({ dishes, beforeMark: discounted });
    const templateSaleId = await templateSale(dishes, discounted);
    const saleId = await soldOnOldBox(billId, { templateSaleId });
    expect(await totalOf(saleId)).toBe(5670);

    expect(await close(await found())).toContain(billId);

    expect((await bill(billId)).status).toBe("abandoned");
    expect(await answerRows(billId)).toMatchObject([{ answer: "sold_on_old_box", saleId }]);
  });

  it("closes a bill whose dishes the kitchen served after the switch", async () => {
    const billId = await copiedBill();
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, 1));
    const saleId = await soldOnOldBox(billId);

    expect(await close(await found())).toContain(billId);

    expect(await answerRows(billId)).toMatchObject([{ answer: "sold_on_old_box", saleId }]);
  });

  // Nothing here tells a different basket at the same total apart: the hand-back carries no
  // invoice lines. The old box's sale settled the bill, nothing was added here, and the close is on
  // piece 4's list for the accountant (watcher, 2026-12-05 03:31).
  it("closes a bill unchanged here when the old box sold other dishes for the same total", async () => {
    const billId = await copiedBill();
    const saleId = await soldOnOldBox(billId, { dishes: ["Steak", "Croquettes"] });
    expect(await totalOf(saleId)).toBe(owedHere(billId));

    expect(await close(await found())).toContain(billId);

    expect(await answerRows(billId)).toMatchObject([{ answer: "sold_on_old_box", saleId }]);
  });

  it("closes a bill whose dish was held when the switch came and left as it was", async () => {
    const billId = await copiedBill({
      beforeMark: async (id) => {
        const held = await sendDish(id, (await bill(id)).partyId!, TORTE, "hold");
        expect(held.status, JSON.stringify(held.json)).toBe(200);
      },
    });
    const saleId = await soldOnOldBox(billId, { dishes: ["Seafood rice", TORTE] });

    expect(await close(await found())).toContain(billId);

    expect(await answerRows(billId)).toMatchObject([{ answer: "sold_on_old_box", saleId }]);
  });

  it("closes a bill a restore marked and staff answered Not paid, once a later switch marks it", async () => {
    const billId = await copiedBill({ marked: false });
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
    await staffAnswer(billId, { answer: "normal" });
    await switchOver();
    expect((await bill(billId)).copiedFingerprint).toMatch(/^[0-9a-f]{64}$/);
    const saleId = await soldOnOldBox(billId);

    expect(await close(await found())).toContain(billId);

    expect(await answerRows(billId)).toMatchObject([
      { answer: "normal" },
      { answer: "sold_on_old_box", saleId },
    ]);
  });

  it("gives the party a fresh bill when it was the party's only one", async () => {
    const billId = await copiedBill();
    await soldOnOldBox(billId);
    const { partyId } = await bill(billId);

    expect(await close(await found())).toContain(billId);

    const open = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.partyId, partyId!)),
    );
    const fresh = open.filter((row) => row.status === "open");
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ source: "handover_return", deviceId: null });
    expect(fresh[0]!.id).not.toBe(billId);
    const sent = await sendDish(fresh[0]!.id, partyId!);
    expect(sent.status, JSON.stringify(sent.json)).toBe(200);
  });

  describe("leaves the bill asking, writing nothing", () => {
    it("a Counter order the old box sold", async () => {
      const lines = [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }];
      const template = randomUUID();
      await parkOrder(deps(), venue.cfg, {
        id: template,
        lines,
        zoneId: venue.zoneId,
        operatorId: venue.operatorId,
      });
      await issueOrderInvoice(deps(), venue.cfg, template, venue.operatorId);
      const [templateRow] = await salesOf(template);
      const billId = randomUUID();
      await parkOrder(deps(), venue.cfg, {
        id: billId,
        lines,
        zoneId: venue.zoneId,
        operatorId: venue.operatorId,
      });
      await placeOrder(deps(), venue.cfg, billId, venue.operatorId);
      await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
      await soldOnOldBox(billId, { templateSaleId: templateRow!.id });
      expect(await bill(billId)).toMatchObject({ partyId: null, beforeRestore: true });

      await leftAsking(billId);
    });

    it("a receipt the old box did not take payment for", async () => {
      const billId = await copiedBill();
      await soldOnOldBox(billId, { settled: false });

      await leftAsking(billId);
    });

    it("a receipt the old box took payment for and then credited in full", async () => {
      const billId = await copiedBill();
      await creditedInFullOnOldBox(await soldOnOldBox(billId));

      await leftAsking(billId);
      expect(await bill(billId)).toMatchObject({ status: "open", beforeRestore: true });
      expect(await answerRows(billId)).toEqual([]);
    });

    it("a receipt the old box closed as a deferred payment", async () => {
      const billId = await copiedBill();
      await soldOnOldBox(billId, { method: "deferred" });

      await leftAsking(billId);
    });

    it("an old invoice for a different total", async () => {
      const billId = await copiedBill();
      const templateSaleId = await templateSale();
      await soldOnOldBox(billId, { templateSaleId, total: (await totalOf(templateSaleId)) + 1 });

      await leftAsking(billId);
    });

    it("a dish added here after the copy", async () => {
      const billId = await copiedBill();
      const { partyId } = await bill(billId);
      const sent = await sendDish(billId, partyId!);
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      await soldOnOldBox(billId);

      await leftAsking(billId);
    });

    it("a dish sent here after the switch, sold on the old box with other dishes for the same total", async () => {
      const billId = await copiedBill();
      const { partyId } = await bill(billId);
      const sent = await sendDish(billId, partyId!);
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      await soldOnOldBox(billId, { dishes: ["Steak"], total: owedHere(billId) });

      await leftAsking(billId);
    });

    it("a dish raised here after the switch, sold on the old box with other dishes for the same total", async () => {
      const billId = await copiedBill({ dishes: ["Seafood rice", TORTE] });
      const raised = await raiseDish(billId, 2);
      expect(raised.status, JSON.stringify(raised.json)).toBe(200);
      await soldOnOldBox(billId, { dishes: ["Steak"], total: owedHere(billId) });

      await leftAsking(billId);
    });

    it("a dish cancelled here after the switch, sold on the old box with other dishes for the same total", async () => {
      const billId = await copiedBill({ dishes: ["Seafood rice", TORTE] });
      const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2);
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
      await soldOnOldBox(billId, { dishes: ["Steak"], total: owedHere(billId) });

      await leftAsking(billId);
    });

    it("a sent dish cancelled here after the switch with its charge kept, sold on the old box for the same total", async () => {
      const billId = await copiedBill();
      const reasonId = await inTx(venue, cancelReasonId);
      const cancelled = await cancelItemHttp(
        venue.db,
        venue.app,
        venue.cookie,
        billId,
        1,
        undefined,
        {
          reasonId,
          outcome: "keep_charge",
          preparationStarted: true,
        },
      );
      expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
      expect(
        venue.db.all(sql`select quantity from line_service_cancellations where line_id in
          (select id from working_order_lines where working_order_id = ${billId})`),
      ).toEqual([{ quantity: 1000 }]);
      const saleId = await soldOnOldBox(billId);
      expect(await totalOf(saleId)).toBe(owedHere(billId));

      await leftAsking(billId);
    });

    it.each([false, true])(
      "a dish sent here after the switch and cancelled again (serving mark undone: %s), sold on the old box for the same total",
      async (served) => {
        const billId = await copiedBill();
        const sent = await sendDish(billId, (await bill(billId)).partyId!);
        expect(sent.status, JSON.stringify(sent.json)).toBe(200);
        if (served) {
          await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, 2));
          await inTx(venue, (tx) => unserveLine(tx, venue.cfg, billId, 2));
        }
        const reasonId = await inTx(venue, cancelReasonId);
        const cancelled = await cancelItemHttp(
          venue.db,
          venue.app,
          venue.cookie,
          billId,
          2,
          undefined,
          { reasonId, ...(served ? { approver: { personId: venue.adminId, pin: "1234" } } : {}) },
        );
        expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
        expect(
          venue.db.all(
            sql`select count(*) as n from working_order_lines where working_order_id = ${billId}`,
          ),
        ).toEqual([{ n: 1 }]);
        const saleId = await soldOnOldBox(billId);
        expect(await totalOf(saleId)).toBe(owedHere(billId));

        await leftAsking(billId);
      },
    );

    it("a dish held when the switch came and raised here after it, sold on the old box with other dishes for the same total", async () => {
      const billId = await copiedBill({
        beforeMark: async (id) => {
          const held = await sendDish(id, (await bill(id)).partyId!, TORTE, "hold");
          expect(held.status, JSON.stringify(held.json)).toBe(200);
        },
      });
      const raised = await raiseDish(billId, 2);
      expect(raised.status, JSON.stringify(raised.json)).toBe(200);
      await soldOnOldBox(billId, { dishes: ["Steak"], total: owedHere(billId) });

      await leftAsking(billId);
    });

    it("a dish whose note was changed here after the switch, sold on the old box with other dishes for the same total", async () => {
      const billId = await copiedBill();
      const edited = await send(
        venue.app,
        venue.cookie,
        "PUT",
        `/api/working-orders/${billId}/lines/1`,
        {
          portionLineNos: [],
          revision: (await bill(billId)).revision,
          note: "No salt",
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
        },
      );
      expect(edited.status, JSON.stringify(edited.json)).toBe(200);
      expect(
        venue.db.all(sql`select note from working_order_lines where working_order_id = ${billId}`),
      ).toEqual([{ note: "No salt" }]);
      const saleId = await soldOnOldBox(billId, { dishes: ["Steak", "Croquettes"] });
      expect(await totalOf(saleId)).toBe(owedHere(billId));

      await leftAsking(billId);
    });

    it("a dish discounted 10% here after the switch, sold on the old box with other dishes for the new total", async () => {
      const billId = await copiedBill();
      const [line] = venue.db.all<{ id: string }>(
        sql`select id from working_order_lines where working_order_id = ${billId}`,
      );
      const discounted = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/adjustments`,
        {
          submissionId: randomUUID(),
          expectedRevision: (await bill(billId)).revision,
          expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
          lineId: line!.id,
          reasonId: complaint,
          action: "discount_percent",
          percentBp: 1000,
        },
      );
      expect(discounted.status, JSON.stringify(discounted.json)).toBe(200);
      const templateSaleId = await templateSale(["Steak", "Croquettes"], async (id) => {
        await holdTenPercent(venue, complaint, id);
      });
      const saleId = await soldOnOldBox(billId, { templateSaleId });
      expect(await totalOf(saleId)).toBe(3150);
      expect(await partyBillTotal(billId)).toBe("31.50");

      await leftAsking(billId);
    });

    it("a bill discounted 10% here after the switch, sold on the old box with other dishes for the new total", async () => {
      const billId = await copiedBill();
      await holdTenPercent(venue, complaint, billId);
      const templateSaleId = await templateSale(["Steak", "Croquettes"], async (id) => {
        await holdTenPercent(venue, complaint, id);
      });
      const saleId = await soldOnOldBox(billId, { templateSaleId });
      expect(await totalOf(saleId)).toBe(3150);
      expect(await partyBillTotal(billId)).toBe("31.50");

      await leftAsking(billId);
    });

    it("a dish sent here after the box's clock was set back two minutes, sold on the old box with other dishes for the same total", async () => {
      const billId = await copiedBill();
      const { partyId } = await bill(billId);
      const earlier = vi.spyOn(Date, "now").mockReturnValue(Date.now() - 120_000);
      try {
        const sent = await sendDish(billId, partyId!);
        expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      } finally {
        earlier.mockRestore();
      }
      await soldOnOldBox(billId, { dishes: ["Steak"], total: owedHere(billId) });

      await leftAsking(billId);
    });

    it("a bill changed between two switches, sold on the old box with other dishes for the same total", async () => {
      const billId = await copiedBill();
      const sent = await sendDish(billId, (await bill(billId)).partyId!);
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      await switchOver();
      await soldOnOldBox(billId, { dishes: ["Steak"], total: owedHere(billId) });

      await leftAsking(billId);
    });

    it("a bill answered Not paid, changed, and marked again by a second switch, sold on the old box with other dishes for the same total", async () => {
      const billId = await copiedBill();
      await staffAnswer(billId, { answer: "normal" });
      const sent = await sendDish(billId, (await bill(billId)).partyId!);
      expect(sent.status, JSON.stringify(sent.json)).toBe(200);
      await switchOver();
      expect((await bill(billId)).beforeRestore).toBe(true);
      await soldOnOldBox(billId, { dishes: ["Steak"], total: owedHere(billId) });

      await leftAsking(billId);
    });

    it("a bill marked with no fingerprint of what it held", async () => {
      const billId = await copiedBill({ marked: false });
      await inTx(venue, (tx) =>
        tx.update(workingOrders).set({ beforeRestore: true }).where(eq(workingOrders.id, billId)),
      );
      await soldOnOldBox(billId);

      await leftAsking(billId);
    });

    it("a bill a restore marked, still asking at a later switch", async () => {
      const billId = await copiedBill({ marked: false });
      await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
      await switchOver();
      expect(await bill(billId)).toMatchObject({ beforeRestore: true, copiedFingerprint: null });
      await soldOnOldBox(billId);

      await leftAsking(billId);
    });

    it("an unsent dish", async () => {
      const billId = await copiedBill();
      const { partyId } = await bill(billId);
      await inTx(venue, async (tx) =>
        saveDraft(tx, partyId!, venue.operatorId, {
          billId,
          expectedEdit: await readBillEditState(tx, billId),
          draftId: null,
          revision: 0,
          lines: [{ menuItemId: venue.offerFor("Seafood rice"), quantity: "1" }],
        }),
      );
      await soldOnOldBox(billId);

      await leftAsking(billId);
    });

    it("a bill split before the switch and finished on the old box", async () => {
      const billId = await copiedBill({
        beforeMark: async (id) => {
          const paid = await send(
            venue.app,
            venue.cookie,
            "POST",
            `/api/working-orders/${id}/payments`,
            {
              submissionId: randomUUID(),
              kind: "contribution",
              amount: "5.00",
              method: "cash",
              tendered: "5.00",
              applied: "5.00",
              tip: "0.00",
            },
          );
          expect(paid.status, JSON.stringify(paid.json)).toBe(200);
        },
      });
      await soldOnOldBox(billId);

      await leftAsking(billId);
    });

    it("a card payment waiting for a manager", async () => {
      const billId = await copiedBill();
      await strandedPending(venue, billId, 500);
      await soldOnOldBox(billId);

      await leftAsking(billId);
    });

    it("a card payment the old box was taking when the copy was made", async () => {
      // The copy holds the card attempt on the printed bill; the old box then finished it.
      const billId = await copiedBill({
        printed: true,
        beforeMark: async (id) => {
          const [s1] = await salesOf(id);
          await inTx(venue, async (tx) => {
            await tx.execute(sql`insert into payments (id, working_order_id, source, device_id,
              node_id, sale_id, provider, payment_ref, amount, state, created_at, updated_at)
              values (${randomUUID()}, ${id}, 'device', ${venue.deviceId}, ${s1!.nodeId},
              ${s1!.id}, 'recorded-provider', ${`attempt-${id}`}, ${s1!.total}, 'attempting',
              ${s1!.issuedAt}, ${s1!.issuedAt})`);
          });
        },
      });
      const [s1] = await salesOf(billId);
      await inTx(venue, async (tx) => {
        await tx.execute(sql`insert into tenders (id, sale_id, method, amount, settled_at)
          values (${randomUUID()}, ${s1!.id}, 'card', ${s1!.total}, ${s1!.issuedAt})`);
        await tx.insert(saleSettlements).values({ saleId: s1!.id, settledAt: s1!.issuedAt });
      });

      await leftAsking(billId);
    });

    it("a bill staff answered Not paid, once this box has filed its own receipt for it", async () => {
      const billId = await copiedBill();
      await staffAnswer(billId, { answer: "normal" });
      await printOrderForTest(deps(), venue.cfg, billId, venue.operatorId);
      await soldOnOldBox(billId);

      await leftAsking(billId);
      expect(await answerRows(billId)).toHaveLength(1);
    });

    it("a bill staff closed as paid on the old box", async () => {
      const billId = await copiedBill();
      await staffAnswer(billId, { answer: "paid_on_old_box", oldInvoiceNumber: null });
      await soldOnOldBox(billId);

      await leftAsking(billId);
      expect(await answerRows(billId)).toMatchObject([{ answer: "paid_on_old_box" }]);
    });

    it("a bill that was never copied", async () => {
      const billId = await copiedBill({ marked: false });
      await soldOnOldBox(billId);

      await leftAsking(billId);
    });

    it("a bill the hand-back copied in only to carry a pending card refund", async () => {
      // As receiveReturnedOriginals stores a card charge's bill it does not hold: the old box's
      // row, mark included, always as settled.
      const party = await copiedBill();
      const { partyId } = await bill(party);
      const billId = randomUUID();
      await inTx(venue, async (tx) => {
        const [row] = await tx.select().from(workingOrders).where(eq(workingOrders.id, party));
        const [{ next }] = venue.db.all<{ next: number }>(
          sql`select max(order_number) + 1 as next from working_orders`,
        );
        await tx.insert(workingOrders).values({
          ...row!,
          id: billId,
          orderNumber: next,
          billNumber: row!.billNumber! + 1,
          partyId,
          status: "settled",
          settledAt: "2026-10-16T12:00:00.000Z",
          beforeRestore: true,
          kitchenTicketed: false,
          reopenedFrom: null,
        });
      });
      await soldOnOldBox(billId);

      await leftAsking(billId);
    });
  });

  it("one bill that cannot end does not stop the others", async () => {
    const first = await copiedBill();
    const second = await copiedBill();
    await soldOnOldBox(first);
    await soldOnOldBox(second);
    const { entries, log } = capturing();
    venue.db.run(
      sql.raw(`create trigger refuse_first_bill before update of status
      on working_orders when old.id = '${first}' begin select raise(abort, 'refused'); end`),
    );
    let closed: string[];
    try {
      closed = await close([first, second], log);
    } finally {
      venue.db.run(sql`drop trigger refuse_first_bill`);
    }

    expect(closed).toEqual([second]);
    expect((await bill(second)).status).toBe("abandoned");
    expect(await bill(first)).toMatchObject({ status: "open", beforeRestore: true });
    expect(await answerRows(first)).toEqual([]);
    expect(entries).toMatchObject([
      {
        level: "error",
        event: "copied_bill.return_close_failed",
        fields: { billId: first, errorCode: "unknown" },
      },
    ]);
  });

  it("a bill whose check fails is logged and skipped, and the others still close", async () => {
    const failing = await copiedBill();
    const other = await copiedBill();
    await soldOnOldBox(failing);
    await soldOnOldBox(other);
    const { entries, log } = capturing();
    unsentCheck.failsFor = failing;
    let foundIds: string[];
    let closed: string[];
    try {
      foundIds = await found(log);
      closed = await close([failing, other], log);
    } finally {
      unsentCheck.failsFor = undefined;
    }

    expect(foundIds).toContain(other);
    expect(foundIds).not.toContain(failing);
    expect(closed).toEqual([other]);
    expect((await bill(other)).status).toBe("abandoned");
    expect(await bill(failing)).toMatchObject({ status: "open", beforeRestore: true });
    expect(await answerRows(failing)).toEqual([]);
    const failed = {
      level: "error",
      event: "copied_bill.return_close_failed",
      fields: { billId: failing, errorCode: "unknown" },
    };
    expect(entries).toEqual([failed, failed]);
  });

  it("lets an error that ended the whole transaction escape, logging no bill as failed", async () => {
    const bills = [await copiedBill(), await copiedBill(), await copiedBill()];
    for (const billId of bills) await soldOnOldBox(billId);
    const { entries, log } = capturing();
    venue.db.run(
      sql.raw(`create trigger end_on_second_bill before update of status
      on working_orders when old.id = '${bills[1]}' begin select raise(rollback, 'ended'); end`),
    );
    let failure: unknown;
    try {
      await close(bills, log);
    } catch (error) {
      failure = error;
    } finally {
      venue.db.run(sql`drop trigger end_on_second_bill`);
    }

    expect(failure).toBeInstanceOf(Error);
    expect(entries).toEqual([]);
    for (const billId of bills) {
      expect(await bill(billId)).toMatchObject({ status: "open", beforeRestore: true });
      expect(await answerRows(billId)).toEqual([]);
    }
  });

  it("leaves asking a bill whose returned card sale has a refund under way, and finds it once the refund has failed", async () => {
    const billId = await copiedBill();
    const templateSaleId = await templateSale();
    const saleId = await inTx(venue, async (tx) =>
      seedReturnedCardSale(tx, {
        billId,
        nodeId: await seedNode(tx),
        templateSaleId,
        deviceId: venue.deviceId,
        personId: venue.operatorId,
      }),
    );

    await leftAsking(billId);

    await inTx(venue, async (tx) => {
      await tx.execute(sql`update refunds set state = 'failed',
        failed_at = '2026-10-16T12:05:00.000Z' where sale_id = ${saleId}`);
    });
    expect(await found()).toContain(billId);
    expect(await close([billId])).toEqual([billId]);
    expect(await answerRows(billId)).toMatchObject([{ answer: "sold_on_old_box", saleId }]);
  });

  it("closes nothing the second time", async () => {
    const billId = await copiedBill();
    await soldOnOldBox(billId);

    expect(await close(await found())).toContain(billId);
    expect(await found()).not.toContain(billId);
    expect(await close([billId])).toEqual([]);

    expect(await answerRows(billId)).toHaveLength(1);
  });

  it("a payment sent after the close is refused with nothing written", async () => {
    const billId = await copiedBill();
    await soldOnOldBox(billId);
    expect(await close(await found())).toContain(billId);
    // Session checks refresh a device unseen for over a minute, even on refusal.
    await venue.db
      .update(devices)
      .set({ lastSeenAt: new Date().toISOString() })
      .where(eq(devices.id, venue.deviceId));
    const before = await tableSnapshot(venue.db);

    const paid = await cashPayment(venue, venue.cookie, billId, "35.00");

    expect(paid).toMatchObject({ status: 409, json: { code: "working_order.not_open" } });
    expect(await salesOf(billId)).toEqual([]);
    expect(await tableSnapshot(venue.db)).toEqual(before);
  });
});

describe("billFingerprints", () => {
  it("gives a bill the same fingerprint whatever order its lines are stored in", async () => {
    const billId = await tabWith(venue, "Seafood rice", "Steak", TORTE);
    const stored = () =>
      venue.db
        .all<{ id: string }>(
          sql`select id from working_order_lines where working_order_id = ${billId}`,
        )
        .map(({ id }) => id);
    const first = stored();
    const before = await inTx(venue, (tx) => billFingerprints(tx, [billId]));
    await inTx(venue, async (tx) => {
      const lines = await tx
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId));
      await tx.delete(workingOrderLines).where(eq(workingOrderLines.workingOrderId, billId));
      // Stored and numbered the other way round, so a read in either order meets them reversed.
      for (const line of lines.reverse())
        await tx
          .insert(workingOrderLines)
          .values({ ...line, lineNo: lines.length + 1 - line.lineNo });
    });

    expect(stored()).toEqual([...first].reverse());
    expect(await inTx(venue, (tx) => billFingerprints(tx, [billId]))).toEqual(before);
    expect(before.get(billId)).toMatch(/^[0-9a-f]{64}$/);
  });
  it("gives a bill the same fingerprint whatever order its discounts are stored in", async () => {
    const billId = await tabWith(venue, "Seafood rice", "Steak");
    await holdTenPercent(venue, complaint, billId);
    const [held] = await inTx(venue, (tx) =>
      tx.select().from(billDiscounts).where(eq(billDiscounts.workingOrderId, billId)),
    );
    const discounts = [
      { ...held!, id: randomUUID() },
      { ...held!, id: randomUUID(), percentBp: 500 },
    ];
    const storeInOrder = (rows: typeof discounts) =>
      inTx(venue, async (tx) => {
        await tx.delete(billDiscounts).where(eq(billDiscounts.workingOrderId, billId));
        for (const row of rows) await tx.insert(billDiscounts).values(row);
      });
    const stored = () =>
      venue.db
        .all<{ id: string }>(sql`select id from bill_discounts where working_order_id = ${billId}`)
        .map(({ id }) => id);
    await storeInOrder(discounts);
    const first = stored();
    const before = await inTx(venue, (tx) => billFingerprints(tx, [billId]));
    await storeInOrder([...discounts].reverse());

    expect(stored()).toEqual([...first].reverse());
    expect(await inTx(venue, (tx) => billFingerprints(tx, [billId]))).toEqual(before);
  });
});

describe("the party read", () => {
  /** The bill `billId` as the table screen's read of its party's bills lists it. */
  async function partyBill(billId: string) {
    const { partyId } = await bill(billId);
    const bills = await inTx(venue, (tx) => readPartyBills(tx, partyId!));
    return bills.find((row) => row.workingOrderId === billId)!;
  }

  /** An empty bill beside `billId`'s, closed by staff with Close this bill. */
  async function discardedBeside(billId: string) {
    const { partyId } = await bill(billId);
    const added = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/bills`, {
      expectedPartyRevision: await partyRevision(partyId!),
    });
    expect(added.status, JSON.stringify(added.json)).toBe(200);
    const discarded = added.json.billId as string;
    const closed = await send(venue.app, venue.cookie, "POST", `/api/bills/${discarded}/close`, {
      expectedPartyRevision: await partyRevision(partyId!),
      partyId,
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, discarded))],
    });
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    return discarded;
  }

  it("the party read flags a bill closed as paid on the old box", async () => {
    const closedHere = await copiedBill();
    await soldOnOldBox(closedHere);
    expect(await closeFound()).toContain(closedHere);
    const answered = await copiedBill();
    await staffAnswer(answered, { answer: "paid_on_old_box", oldInvoiceNumber: null });
    const discarded = await discardedBeside(closedHere);

    expect(await partyBill(closedHere)).toMatchObject({ status: "abandoned", paidOnOldBox: true });
    expect(await partyBill(answered)).toMatchObject({ status: "abandoned", paidOnOldBox: true });
    const staffClosed = await partyBill(discarded);
    expect(staffClosed.status).toBe("abandoned");
    expect(staffClosed).not.toHaveProperty("paidOnOldBox");
  });
});
