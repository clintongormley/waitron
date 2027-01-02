import { lastSaleAt } from "./box-health.js";
import { TORTE } from "./testing/venue-dessert.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { billRefundFields } from "./testing/bill-payment-fixture.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  allocateOrderNumber,
  refunds,
  billPayments,
  diningTables,
  invoicePdfDownloads,
  invoiceSeries,
  partyTables,
  printJobs,
  receiptReprints,
  sales,
  tenders,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { inTx, refundAsManager, seatedWith, send, takeContribution } from "./testing/bill-venue.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { descendingIds } from "./testing/descending-ids.js";
import { createTable } from "./testing/live-table.js";
import {
  billlessSale,
  collect,
  credit,
  departed,
  parked,
  placedIssuedBill,
  provisionOrderVenue,
  voidInvoice,
  type OrderVenue,
} from "./testing/order-venue.js";
import { listOrders, type OrderCursor, type OrderListFilter } from "./orders-list.js";
import { readOrderDetail, type OrderDetail } from "./orders-detail.js";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import { closePrintedAtClose } from "./day-close-finish.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { clockAt, deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { payInCash, split } from "./testing/split-after-print-fixture.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import { REISSUE_CUSTOMER, seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import "./errors.js";

let venue: OrderVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
  },
});

type Row = { id: string; [key: string]: unknown };
async function orderDetail(id: string) {
  const answer = await send(
    venue.orders,
    venue.supervisorDashboard,
    "GET",
    `/management-api/orders/${id}`,
  );
  expect(answer.status).toBe(200);
  return answer.json as Record<string, unknown> & Pick<OrderDetail, "lines">;
}
const rowOf = async (id: string) => (await orderDetail(id)).row as Row;
async function list(
  query: string,
): Promise<{ rows: Row[]; total: number; from: string | null; to: string | null }> {
  const rows: Row[] = [];
  let answer!: {
    rows: Row[];
    total: number;
    page: number;
    pageSize: number;
    from: string | null;
    to: string | null;
  };
  for (let page = 0; ; page++) {
    const response = await send(
      venue.orders,
      venue.supervisorDashboard,
      "GET",
      `/management-api/orders?${query}&page=${page}`,
    );
    expect(response.status).toBe(200);
    answer = response.json as typeof answer;
    rows.push(...answer.rows);
    if ((answer.page + 1) * answer.pageSize >= answer.total) break;
  }
  expect(rows).toHaveLength(answer.total);
  return { ...answer, rows };
}

const ids = (rows: { id: string }[]) => rows.map((row) => row.id);
const detailOf = (id: string) => inTx(venue, (tx) => readOrderDetail(tx, id, "all", false));

describe("facts this list relies on", () => {
  it("an open bill abandoned from the till keeps its lines", async () => {
    const id = await parked(venue, "Small beer");
    const deleted = await send(venue.app, venue.cookie, "DELETE", `/api/working-orders/${id}`);
    expect(deleted.status).toBe(200);
    const lines = await inTx(venue, (tx) =>
      tx.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, id)),
    );
    expect(lines).toHaveLength(1);
  });

  it("a fresh counter payment files against the bill made by that request", async () => {
    const billId = randomUUID();
    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "3.00",
        dining: "eat_in",
        basket: {
          zoneId: venue.zoneId,
          lines: [{ menuItemId: venue.offerFor("Small beer"), quantity: "1" }],
        },
      },
    );
    expect(answer.status).toBe(200);
    const [sale] = await inTx(venue, (tx) =>
      tx
        .select({ bill: sales.workingOrderId })
        .from(sales)
        .orderBy(sql`${sales}.rowid desc`)
        .limit(1),
    );
    expect(sale!.bill).toBe(billId);
  });
});

describe("each status, from the product's own write paths", () => {
  it("reads an open bill as Open, owing its lines, credited to who rang them", async () => {
    const party = await seatedWith(venue, "Small beer");
    expect(await rowOf(party.tabId)).toMatchObject({
      kind: "bill",
      status: "open",
      total: "3.00",
      stillOwed: "3.00",
      invoiceNumber: null,
      staff: [{ id: venue.operatorId, name: "Anna" }],
      tables: [expect.stringMatching(/^Table /)],
      counter: false,
    });
  });

  it("shows a measured bill line's saved unit and omits the unit of whole portions", async () => {
    const id = await parked(venue, "Small beer", TORTE);
    const saved = [
      { unitName: { es: "bot" }, countAsPortions: true, quantity: 1000 },
      {
        unitName: { es: "kg" },
        hardwareUnit: "kg" as const,
        countAsPortions: false,
        quantity: 350,
      },
    ];
    await inTx(venue, async (tx) => {
      for (const [index, unit] of saved.entries()) {
        await tx
          .update(workingOrderLines)
          .set({ ...unit, soldInEach: false })
          .where(
            and(eq(workingOrderLines.workingOrderId, id), eq(workingOrderLines.lineNo, index + 1)),
          );
      }
    });

    const { lines } = await orderDetail(id);
    expect(lines.map(({ quantity, unitName }) => [quantity, unitName])).toEqual([
      ["1.000", undefined],
      ["0.350", { es: "kg" }],
    ]);
    expect(lines.map((line) => line.hardwareUnit)).toEqual([undefined, "kg"]);
  });

  it("shows portions with identical recorded wording together even when the option lists differ", async () => {
    const id = await parked(venue, "Small beer", "Small beer");
    await inTx(venue, async (tx) => {
      for (const lineNo of [1, 2]) {
        await tx
          .update(workingOrderLines)
          .set({
            optionSnapshots: [
              {
                listId: randomUUID(),
                listName: { en: "Glass" },
                listCustomerName: null,
                listKitchenName: null,
                labelName: { en: "Tall" },
                labelCustomerName: null,
                labelKitchenName: null,
              },
            ],
          })
          .where(
            and(eq(workingOrderLines.workingOrderId, id), eq(workingOrderLines.lineNo, lineNo)),
          );
      }
    });

    const detail = await detailOf(id);
    expect(detail.lines.map((line) => Number(line.quantity))).toEqual([2]);

    await venue.db
      .update(workingOrderLines)
      .set({
        creditedTo: null,
        phoneId: sql`case when ${workingOrderLines.lineNo} = 1 then ${randomUUID()} end`,
      })
      .where(eq(workingOrderLines.workingOrderId, id));
    expect((await detailOf(id)).lines.map((row) => row.online)).toEqual([true, undefined]);
  });

  it("reads an explicitly issued unpaid bill as Waiting for payment, with its invoice", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    expect(await rowOf(id)).toMatchObject({
      status: "waiting_for_payment",
      invoiceNumber: expect.stringMatching(/^A\/\d+$/),
      total: "18.00",
      stillOwed: "18.00",
      counter: true,
    });
  });

  it("subtracts payments from Still owed on a printed bill without changing its total", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    await payInCash(venue, id, "7.00");
    expect(await rowOf(id)).toMatchObject({
      status: "waiting_for_payment",
      total: "18.00",
      stillOwed: "11.00",
    });
  });

  it("reads a debt as Left without paying, then as Paid once collected, keeping when it left", async () => {
    const party = await departed(venue, "Red wine bottle");
    const before = await rowOf(party.tabId);
    expect(before).toMatchObject({
      status: "left_without_paying",
      stillOwed: "30.00",
      departedAt: expect.any(String),
    });

    expect((await collect(venue, party.tabId, "30.00")).status).toBe(200);

    expect(await rowOf(party.tabId)).toMatchObject({
      status: "paid",
      stillOwed: null,
      departedAt: before.departedAt,
    });
  });

  const cancel = (id: string) => cancelBillOnTill({ ...venue, cookie: venue.supervisorTill }, id);

  it("reads a sent bill cancelled at the till as Voided, with no corrective", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    expect((await cancel(id)).status).toBe(200);
    expect(await rowOf(id)).toMatchObject({
      status: "voided",
      invoiceNumber: expect.stringMatching(/^A\/\d+$/),
      correctives: [],
      credited: null,
      stillOwed: null,
    });
  });

  it("refuses to cancel a bill whose correctives naming no invoice line already bring its invoice to nothing, leaving its row as it was", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    await credit(venue, id, "2.73", "-3.00");
    const before = await rowOf(id);
    expect(before).toMatchObject({ credited: "in_full", correctives: [expect.any(String)] });
    expect(await cancel(id)).toMatchObject({
      status: 409,
      json: { code: "sale.correction_history_unusable" },
    });
    expect(await rowOf(id)).toEqual(before);
  });

  it("reads a debt whose bill was then reopened as Cancelled, with its corrective, not Left without paying", async () => {
    const party = await departed(venue, "Small beer");
    const reopened = await split(venue, party.tabId, venue.cookie, venue.app, {
      to: { tableId: party.tableId },
      otherPartyId: null,
      expectedEdits: [],
    });
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    expect(await rowOf(party.tabId)).toMatchObject({
      status: "cancelled",
      correctives: [reopened.json.correctiveNumber],
      credited: "in_full",
      stillOwed: null,
      departedAt: expect.any(String),
    });
  });

  it("lists an open bill abandoned with lines as Cancelled, and leaves out an empty one never sent", async () => {
    const held = await parked(venue, "Small beer");
    await send(venue.app, venue.cookie, "DELETE", `/api/working-orders/${held}`);
    expect(await rowOf(held)).toMatchObject({ status: "cancelled" });

    const empty = await seatedWith(venue);
    const finished = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${empty.partyId}/finish`,
      { expectedPartyRevision: empty.revision },
    );
    expect(finished.status).toBe(200);
    const answer = await send(
      venue.orders,
      venue.supervisorDashboard,
      "GET",
      `/management-api/orders/${empty.tabId}`,
    );
    expect(answer).toMatchObject({ status: 404, json: { code: "working_order.not_found" } });
  });

  it.each(["tip", "refund"])(
    "lists a counter order closed with no receipt once its dish was cancelled and its money went as a %s",
    async (end) => {
      const id = await parked(venue, "Red wine bottle");
      await takeContribution(venue, id, "5.00");
      const till = { ...venue, cookie: venue.supervisorTill };
      expect(await cancelItemHttp(venue.db, venue.app, till.cookie, id, 1)).toMatchObject({
        status: 200,
      });
      const [payment] = await venue.db
        .select({ id: billPayments.id })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, id));
      const ended =
        end === "tip"
          ? await send(
              venue.app,
              till.cookie,
              "POST",
              `/api/working-orders/${id}/overpaid/keep-as-tip`,
              { submissionId: randomUUID(), overpaid: "5.00" },
            )
          : await refundAsManager(till, id, payment!.id, "5.00", { overpaid: true });
      expect(ended, JSON.stringify(ended.json)).toMatchObject({ status: 200 });
      expect(await pressClose(venue, till.cookie, id)).toMatchObject({ status: 200 });
      const [order] = await venue.db
        .select({ status: workingOrders.status, number: workingOrders.orderNumber })
        .from(workingOrders)
        .where(eq(workingOrders.id, id));
      expect(order!.status).toBe("settled");

      expect(ids((await list("anyDate=true")).rows)).toContain(id);
      expect(ids((await list(`anyDate=true&q=${order!.number}`)).rows)).toContain(id);
      expect(await rowOf(id)).toMatchObject({ id, invoiceNumber: null });
    },
  );

  it("leaves out a settled bill with no party, dishes or receipt, and lists one with a receipt or a party", async () => {
    const settledEmpty = (partyId?: string) =>
      inTx(venue, async (tx) => {
        const at = new Date().toISOString();
        const [bill] = await tx
          .insert(workingOrders)
          .values({
            ...venue.cfg.origin,
            nodeId: venue.cfg.nodeId,
            orderNumber: await allocateOrderNumber(tx),
            partyId,
            status: "settled",
            dining: "eat_in",
            openedAt: at,
            trustedOpenedAt: at,
            settledAt: at,
          })
          .returning({ id: workingOrders.id });
        return bill!.id;
      });
    const empty = await settledEmpty();
    const billed = await settledEmpty();
    const partys = await settledEmpty((await seatedWith(venue)).partyId);
    const saleId = await billlessSale(venue);
    await inTx(venue, async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
      const copy = { id: randomUUID(), workingOrderId: billed, invoiceNumber: 960_000 };
      await tx.insert(sales).values({ ...sale!, ...copy });
    });

    const { rows } = await list("anyDate=true");
    const listed = ids(rows);
    expect([empty, billed, partys].filter((id) => listed.includes(id))).toEqual([billed, partys]);
  });

  it("lists a table's bill cancelled with no receipt, its dishes taken off, as Cancelled", async () => {
    const party = await seatedWith(venue, "Small beer");
    expect(
      await cancelBillOnTill({ ...venue, cookie: venue.supervisorTill }, party.tabId),
    ).toMatchObject({
      view: { ending: "cancel", receipt: null },
      status: 200,
      json: { state: "open" },
    });

    const row = { status: "cancelled", total: "0.00", invoiceNumber: null };
    expect(await rowOf(party.tabId)).toMatchObject(row);
    const { rows } = await list("status=cancelled&anyDate=true");
    expect(rows.filter(({ id }) => id === party.tabId)).toMatchObject([row]);
  });

  it.each([true, false])(
    "lists a bill cancelled while it held money as Cancelled once the day close has closed it (receipt printed: %s)",
    async (printed) => {
      const { tabId } = printed
        ? { tabId: await placedIssuedBill(venue, "Red wine bottle") }
        : await seatedWith(venue, "Red wine bottle");
      await takeContribution(venue, tabId, "5.00");
      expect((await cancel(tabId)).status).toBe(200);
      const { rule, at } = await dayCloseReopenedSteps(() => ({ venue }) as never).nextDayClose();
      const { db, backend, cfg } = venue;
      const deps = { admission: testTradingAdmission(), db, backend, clock: clockAt(at.getTime()) };
      const close = printed ? closePrintedAtClose : issueBillAtClose;
      await inTx(venue, (tx) => close(tx, deps, closeOfDayConfig(cfg), tabId, rule));

      expect(await rowOf(tabId)).toMatchObject({ status: "cancelled", stillOwed: null });
      const { rows } = await list("status=cancelled&anyDate=true");
      expect(ids(rows)).toContain(tabId);
    },
  );

  it("includeEmptyBills keeps an empty ended bill that orderIn names", async () => {
    const empty = await seatedWith(venue);
    const finished = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${empty.partyId}/finish`,
      { expectedPartyRevision: empty.revision },
    );
    expect(finished.status).toBe(200);
    const filter: OrderListFilter = {
      status: "all",
      dates: "any",
      credited: false,
      scope: "all",
      limit: 10,
      orderIn: (id) => sql`${id} = ${empty.tabId}`,
    };
    const read = (extra: Partial<OrderListFilter>) =>
      inTx(venue, (tx) => listOrders(tx, { ...filter, ...extra }));

    expect((await read({})).rows).toEqual([]);
    expect((await read({ includeEmptyBills: true })).rows).toMatchObject([
      { id: empty.tabId, status: "cancelled", total: "0.00" },
    ]);
  });

  it("reads a voided invoice's bill as Voided, ahead of Waiting for payment", async () => {
    const id = await placedIssuedBill(venue, "Small beer");
    await voidInvoice(venue, id);
    expect(await rowOf(id)).toMatchObject({
      status: "voided",
      stillOwed: null,
    });
  });

  it("lists an invoice with no bill as its own row, by its issue time", async () => {
    const saleId = await billlessSale(venue);
    expect(await rowOf(saleId)).toMatchObject({
      kind: "sale",
      id: saleId,
      saleId,
      status: "paid",
      total: "12.10",
      staff: [{ id: venue.operatorId, name: "Anna" }],
    });
    const detail = await inTx(venue, (tx) => readOrderDetail(tx, saleId, "all", false));
    expect(detail.lines.map((line) => [line.sent, line.sentNutrition])).toEqual([[false, null]]);
  });

  it("shows a filed unit on an invoice without a bill and omits a filed Each abbreviation", async () => {
    const measured = await billlessSale(venue, { unitName: { es: "kg" } });
    const coded = await billlessSale(venue, { unitName: { es: "kg" }, hardwareUnit: "kg" });
    const counted = await billlessSale(venue, { unitName: { es: "ud" } });

    expect((await orderDetail(measured)).lines[0]).toMatchObject({
      quantity: "1.000",
      unitName: { es: "kg" },
    });
    expect((await orderDetail(measured)).lines[0]).not.toHaveProperty("hardwareUnit");
    expect((await orderDetail(coded)).lines[0]).toMatchObject({
      unitName: { es: "kg" },
      hardwareUnit: "kg",
    });
    expect((await orderDetail(counted)).lines[0]).not.toHaveProperty("unitName");
  });

  it("keeps a filed unit named like Each on an invoice without a bill when the quantity is a fraction", async () => {
    const unitName = { es: "ud" };
    const half = await billlessSale(venue, { quantity: "0.5", unitName });
    const two = await billlessSale(venue, { quantity: "2", unitName });

    expect((await orderDetail(half)).lines[0]).toMatchObject({ quantity: "0.500", unitName });
    const [whole] = (await orderDetail(two)).lines;
    expect(whole).toMatchObject({ quantity: "2.000" });
    expect(whole).not.toHaveProperty("unitName");
  });
});

describe("a receipt made a full invoice", () => {
  it("lists neither its credit nor its full invoice as a sale with no bill", async () => {
    const party = await seatedWith(venue, "Small beer");
    const at = "2030-03-14T13:00:00.000Z";
    const clock = clockAtIso(at);
    const later = clockAtIso("2030-03-14T13:01:00.000Z");
    const swap = await seedReissuedReceipt(
      { ...venue, clock: { ...clock, now: vi.fn(later.now).mockReturnValueOnce(clock.now()) } },
      party.tabId,
    );
    expect(await lastSaleAt(venue.db)).toBe(later.now().instant.toISOString());
    expect(await lastSaleAt(venue.db, false)).toBe(at);
    const found = ids((await list("status=all&anyDate=true")).rows);
    expect(found).toContain(party.tabId);
    expect(found).not.toContain(swap.credit.saleId);
    expect(found).not.toContain(swap.fullInvoice.saleId);
  });

  it("names its full invoice, the customer and its credit in the order detail; a plain receipt names none", async () => {
    const party = await seatedWith(venue, "Small beer");
    const swap = await seedReissuedReceipt(venue, party.tabId, { refundBeer: true });
    const detail = await detailOf(party.tabId);
    expect(detail.reissue).toEqual({
      invoice: {
        ...swap.fullInvoice,
        issuedAt: expect.any(String),
        customer: REISSUE_CUSTOMER.legalName,
      },
      credit: { ...swap.credit, issuedAt: expect.any(String), replacement: null },
    });
    expect(detail.row).toMatchObject({
      total: "6.00",
      credited: "in_part",
      correctives: [swap.beerRefund!.correction.number],
    });
    expect(detail.invoices.map(({ kind, total }) => [kind, total])).toEqual([
      ["invoice", "9.00"],
      ["corrective", "-3.00"],
    ]);

    const plain = await placedIssuedBill(venue, "Small beer");
    expect((await detailOf(plain)).reissue).toBeNull();
  });

  it("names the credit's replacement beside the credit", async () => {
    const party = await seatedWith(venue, "Small beer");
    const clock = clockAtIso("2026-03-14T23:30:00.000Z");
    const swap = await seedReissuedReceipt({ ...venue, clock }, party.tabId);
    const issueDay = "2026-03-15";
    const replacement = await inTx(venue, async (tx) => {
      const id = await insertCorrective(tx, swap.credit.saleId, { replaces: true });
      const [row] = await tx
        .select({ number: sql<string>`${invoiceSeries.code} || '/' || ${sales.invoiceNumber}` })
        .from(sales)
        .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
        .where(eq(sales.id, id));
      return { saleId: id, number: row!.number, issueDay };
    });
    expect((await orderDetail(party.tabId)).reissue).toEqual({
      invoice: { ...swap.fullInvoice, issueDay, customer: REISSUE_CUSTOMER.legalName },
      credit: { ...swap.credit, issueDay, replacement },
    });
  });
});

describe("a bill closed as a deferred payment", () => {
  it("reads as Deferred payment, found by its own filter and never by Paid", async () => {
    const kit = deferredCloseKit(venue, venue.counterZone);
    const id = await placedIssuedBill(venue, TORTE);
    await kit.close(await kit.requestFor(id, "18.00", null));
    const cash = await placedIssuedBill(venue, TORTE);
    expect((await collect(venue, cash, "18.00")).status).toBe(200);

    expect(await rowOf(id)).toMatchObject({ status: "deferred_payment", stillOwed: null });
    const paid = ids((await list("status=paid&anyDate=true")).rows);
    expect(paid).toContain(cash);
    expect(paid).not.toContain(id);
    const deferredIds = ids((await list("status=deferred_payment&anyDate=true")).rows);
    expect(deferredIds).toEqual([id]);
  });
});

describe("correctives and what is still owed", () => {
  it("marks a part credit, and owes what the till's collect then charges, to the cent", async () => {
    const id = await placedIssuedBill(venue, "Red wine bottle");
    await credit(venue, id, "2.00", "-2.20");
    const row = await rowOf(id);
    expect(row).toMatchObject({
      credited: "in_part",
      stillOwed: "27.80",
      correctives: [expect.stringMatching(/^R\/\d+$/)],
    });

    expect(await collect(venue, id, "27.79")).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "tendered" } },
    });
    expect(await rowOf(id)).toMatchObject({ stillOwed: "27.80" });
    expect((await collect(venue, id, row.stillOwed as string)).status).toBe(200);
    const [tender] = await inTx(venue, (tx) =>
      tx
        .select({ amount: tenders.amount })
        .from(tenders)
        .innerJoin(sales, eq(sales.id, tenders.saleId))
        .where(eq(sales.workingOrderId, id)),
    );
    expect(tender).toEqual({ amount: 2780 });
  });

  it("a debt credited to nothing stays Left without paying, Credited in full, owing nothing", async () => {
    const party = await departed(venue, "Red wine bottle");
    await credit(venue, party.tabId, "27.27", "-30.00");
    expect(await rowOf(party.tabId)).toMatchObject({
      status: "left_without_paying",
      credited: "in_full",
      stillOwed: null,
    });
  });
});

it("leaves a price increase out of Only credited", async () => {
  const id = await placedIssuedBill(venue, "Red wine bottle");
  const row = await rowOf(id);
  await inTx(venue, (tx) => insertCorrective(tx, row.saleId as string, { total: "2.42" }));
  expect(ids((await list("anyDate=true&credited=true")).rows)).not.toContain(id);
  expect(await rowOf(id)).toMatchObject({ total: "32.42", credited: null });
});

describe("a replaced invoice", () => {
  it("is not credited, keeps its total, and lists its replacement as Replaced by; a refund of the replacement credits it in part", async () => {
    const id = await placedIssuedBill(venue, "Red wine bottle");
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, id)),
    );
    const replacement = await inTx(venue, (tx) =>
      insertCorrective(tx, sale!.id, { replaces: true }),
    );
    const replaced = await rowOf(id);
    expect(replaced).toMatchObject({ credited: null, stillOwed: "30.00", correctives: [] });
    expect(ids((await list("anyDate=true&credited=true")).rows)).not.toContain(id);
    const detail = await inTx(venue, (tx) => readOrderDetail(tx, id, "all", false));
    expect(detail.invoices.map((invoice) => invoice.kind)).toEqual(["invoice", "replacement"]);

    await inTx(venue, (tx) => insertCorrective(tx, replacement, { total: "-2.42" }));
    const refunded = await rowOf(id);
    expect(refunded).toMatchObject({
      credited: "in_part",
      stillOwed: "27.58",
      correctives: [expect.stringMatching(/^R\/\d+$/)],
    });
    expect(ids((await list("anyDate=true&credited=true")).rows)).toContain(id);
    const refundNumber = (refunded.correctives as string[])[0]!;
    expect(ids((await list(`anyDate=true&q=${encodeURIComponent(refundNumber)}`)).rows)).toEqual([
      id,
    ]);
    const after = await inTx(venue, (tx) => readOrderDetail(tx, id, "all", false));
    expect(after.invoices.map((invoice) => invoice.kind)).toEqual([
      "invoice",
      "replacement",
      "corrective",
    ]);
  });

  it("is not credited in a word search; a refund of its replacement credits it there", async () => {
    const party = await departed(venue, "Red wine bottle");
    const table = ((await rowOf(party.tabId)).tables as string[])[0]!;
    const byWord = async () => (await list(`anyDate=true&q=${encodeURIComponent(table)}`)).rows;
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, party.tabId)),
    );
    const replacement = await inTx(venue, (tx) =>
      insertCorrective(tx, sale!.id, { replaces: true }),
    );
    expect(await byWord()).toMatchObject([{ id: party.tabId, credited: null }]);

    await inTx(venue, (tx) => insertCorrective(tx, replacement, { total: "-2.42" }));
    expect(await byWord()).toMatchObject([{ id: party.tabId, credited: "in_part" }]);
  });
});

describe("filters and search", () => {
  it("limits a till lookup to bills that still owe money", async () => {
    const waiting = await placedIssuedBill(venue, "Small beer");
    const fullyCredited = await departed(venue, "Red wine bottle");
    await credit(venue, fullyCredited.tabId, "27.27", "-30.00");
    const sale = await billlessSale(venue);
    const rows = await withTransaction(venue.db, (tx) =>
      listOrders(tx, {
        status: "all",
        dates: "any",
        credited: false,
        limit: 50,
        scope: "all",
        collectable: true,
      }),
    );
    expect(ids(rows.rows)).toContain(waiting);
    expect(ids(rows.rows)).not.toContain(fullyCredited.tabId);
    expect(ids(rows.rows)).not.toContain(sale);
  });

  it("Unpaid takes Waiting for payment and Left without paying, and nothing else", async () => {
    const waiting = await placedIssuedBill(venue, "Small beer");
    const debt = await departed(venue, "Small beer");
    const open = await seatedWith(venue, "Small beer");
    const found = ids((await list("status=unpaid&anyDate=true")).rows);
    expect(found).toEqual(expect.arrayContaining([waiting, debt.tabId]));
    expect(found).not.toContain(open.tabId);
  });

  it("searches live and paid counter rows by the displayed place alongside table names", async () => {
    const open = await parked(venue, "Small beer");
    const paid = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, paid, "3.00")).status).toBe(200);
    await seatedWith(venue, "Small beer");
    const found = await list("anyDate=true&q=counter&counterLabel=Counter");
    expect(ids(found.rows)).toEqual(expect.arrayContaining([open, paid]));
    expect(found.rows.every((row) => row.counter)).toBe(true);
    expect((await list("anyDate=true&q=counter&counterLabel=Bar")).rows).toEqual([]);
  });

  it("finds an invoice by A/12, by its bare number, and by its corrective's number", async () => {
    const id = await placedIssuedBill(venue, "Croquettes");
    await credit(venue, id, "2.00", "-2.20");
    const row = await rowOf(id);
    const [, number] = (row.invoiceNumber as string).split("/");
    for (const q of [row.invoiceNumber as string, number!, (row.correctives as string[])[0]!]) {
      expect(ids((await list(`anyDate=true&q=${encodeURIComponent(q)}`)).rows), q).toContain(id);
    }
  });

  it("finds a bill by its order number, before it has any invoice", async () => {
    const party = await seatedWith(venue, "Small beer");
    const row = await rowOf(party.tabId);
    expect(row.invoiceNumber).toBeNull();
    expect(ids((await list(`anyDate=true&q=${row.orderNumber as number}`)).rows)).toContain(
      party.tabId,
    );
  });

  it("matches a table in any letter case, and a % literally", async () => {
    const party = await seatedWith(venue, "Small beer");
    const label = (await rowOf(party.tabId)).tables as string[];
    expect(
      ids((await list(`anyDate=true&table=${encodeURIComponent(label[0]!.toUpperCase())}`)).rows),
    ).toEqual([party.tabId]);
    expect((await list("anyDate=true&q=%25")).rows).toEqual([]);
  });

  it("finds a party by its name", async () => {
    const party = await seatedWith(venue, "Small beer");
    const named = await send(venue.app, venue.cookie, "PUT", `/api/parties/${party.partyId}/name`, {
      name: "Familia Ortega",
      expectedPartyRevision: party.revision,
    });
    expect(named.status).toBe(200);
    expect(ids((await list("anyDate=true&q=ortega")).rows)).toEqual([party.tabId]);
  });

  it("filters by who a line is credited to, and by having a corrective", async () => {
    const id = await placedIssuedBill(venue, "Octopus");
    await credit(venue, id, "2.00", "-2.20");
    expect(ids((await list(`anyDate=true&staff=${venue.operatorId}`)).rows)).toContain(id);
    expect(ids((await list(`anyDate=true&staff=${venue.supervisorId}`)).rows)).not.toContain(id);
    const credited = (await list("anyDate=true&credited=true")).rows;
    expect(ids(credited)).toContain(id);
    expect(credited.every((row) => row.credited !== null)).toBe(true);
  });
});

describe("a word search", () => {
  async function partyNamed(name: string): Promise<{ tabId: string; tableId: string }> {
    const party = await seatedWith(venue);
    const named = await send(venue.app, venue.cookie, "PUT", `/api/parties/${party.partyId}/name`, {
      name,
      expectedPartyRevision: party.revision,
    });
    expect(named.status).toBe(200);
    return party;
  }
  async function search(
    q: string,
    page: Partial<Pick<OrderListFilter, "limit" | "after">> = {},
  ): Promise<{ ids: string[]; next: OrderCursor | null }> {
    const answer = await withTransaction(venue.db, (tx) =>
      listOrders(tx, {
        status: "all",
        dates: "any",
        credited: false,
        limit: 200,
        scope: "all",
        search: q,
        ...page,
      }),
    );
    return { ids: ids(answer.rows), next: answer.next };
  }

  it("finds every word in any order, ignoring accents and capitals", async () => {
    const { tabId } = await partyNamed("José García");
    expect((await search("garcia jose")).ids).toEqual([tabId]);
    expect((await search("GARCÍA")).ids).toEqual([tabId]);
  });

  it("finds a bill with no party name by its table, and never by the word null", async () => {
    const { tabId, tableId } = await seatedWith(venue);
    await withTransaction(venue.db, (tx) =>
      tx.update(diningTables).set({ label: "Terrace 4" }).where(eq(diningTables.id, tableId)),
    );
    expect((await rowOf(tabId)).partyName).toBeNull();
    expect((await search("terrace")).ids).toEqual([tabId]);
    expect((await search("null")).ids).not.toContain(tabId);
  });

  it("finds nothing for a search of only punctuation", async () => {
    await partyNamed("Smith & Co");
    expect((await search("smith")).ids).toHaveLength(1);
    expect((await search("&")).ids).toEqual([]);
  });

  it("lists the closest match first, whichever is newer, and a trailing space ends the word", async () => {
    const gin = await partyNamed("Gin");
    const ginger = await partyNamed("Ginger Club");
    expect((await search("gin")).ids).toEqual([gin.tabId, ginger.tabId]);
    expect((await search("gin ")).ids).toEqual([gin.tabId]);
  });

  it("pages through ranks tied in pairs, a page ending inside a pair, with no row repeated or skipped", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-04-04T12:00:00.000Z") });
    try {
      for (const name of ["Zorba", "Zorba Uno", "Zorbas", "Zorba", "Zorba Uno"])
        await partyNamed(name);
    } finally {
      vi.useRealTimers();
    }
    const whole = await search("zorba");
    expect(whole.ids).toHaveLength(5);
    expect(whole.next).toBeNull();
    // Pages of one and of three each end inside a pair tied on rank.
    for (const limit of [1, 3]) {
      const walked: string[] = [];
      let after: OrderCursor | undefined;
      for (let pages = 0; pages < 5; pages++) {
        const page = await search("zorba", { limit, ...(after === undefined ? {} : { after }) });
        walked.push(...page.ids);
        if (page.next === null) break;
        expect(typeof page.next.rank).toBe("number");
        after = page.next;
      }
      expect(walked, `limit ${limit}`).toEqual(whole.ids);
    }
  });

  it("refuses a page bookmark without a rank", async () => {
    await expect(
      search("zorba", { after: { at: "2026-04-04T12:00:00.000Z", id: randomUUID() } }),
    ).rejects.toMatchObject({ code: "management.request_invalid", params: { field: "after" } });
  });
});

describe("dates and pages", () => {
  // `opened_at` is written from `new Date()` (`nowIso`), so only `Date` is faked. Madrid is UTC+1 on
  // 2026-03-14; the venue's cut-over is 05:00 (bill-venue.ts:125).
  it("puts a bill opened a second before the cut-over on the previous business day", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-14T03:59:59.000Z") });
    let before: string, after: string;
    try {
      before = await parked(venue, "Small beer");
      vi.setSystemTime(new Date("2026-03-14T04:00:00.000Z"));
      after = await parked(venue, "Small beer");
    } finally {
      vi.useRealTimers();
    }
    const page = await withTransaction(venue.db, (tx) =>
      listOrders(tx, {
        status: "all",
        dates: {
          cutoverChanges: [],
          from: "2026-03-14",
          to: "2026-03-14",
          timeZone: "Europe/Madrid",
          dayCutover: "05:00",
        },
        credited: false,
        limit: 200,
        scope: "all",
      }),
    );
    expect(ids(page.rows)).toEqual([after!]);
    expect(ids(page.rows)).not.toContain(before!);
  });

  it("pages across two bills opened at the same moment, newest first, then by id", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-02-02T12:00:00.000Z") });
    let pair: string[];
    try {
      pair = [await parked(venue, "Small beer"), await parked(venue, "Small beer")];
    } finally {
      vi.useRealTimers();
    }
    const read = (after?: OrderCursor) =>
      withTransaction(venue.db, (tx) =>
        listOrders(tx, {
          status: "all",
          dates: {
            from: "2026-02-02",
            to: "2026-02-02",
            cutoverChanges: [],
            timeZone: "Europe/Madrid",
            dayCutover: "05:00",
          },
          credited: false,
          scope: "all",
          limit: 1,
          after,
        }),
      );
    const first = await read();
    expect(first.next).toMatchObject({ at: "2026-02-02T12:00:00.000Z" });
    const second = await read(first.next!);
    expect([...ids(first.rows), ...ids(second.rows)]).toEqual([...pair!].sort().reverse());
    expect(second.next).toBeNull();
  });

  it("defaults to today's business day and says which days it read", async () => {
    const page = await list("");
    expect(page.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(page.to).toBe(page.from);
    expect((await list("anyDate=true")).from).toBeNull();
  });
});

describe("rows written within one millisecond, read in the order they were written", () => {
  const AT = "2026-09-26T09:59:00.000Z";
  const saleOf = async (billId: string) => {
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    return sale!.id;
  };

  it("lists a party's tables joined together in the order they were joined", async () => {
    const party = await seatedWith(venue, "Small beer");
    const labels = await inTx(venue, async (tx) => {
      const [seated] = await tx
        .select({ joinedAt: partyTables.joinedAt })
        .from(partyTables)
        .where(eq(partyTables.partyId, party.partyId));
      const id = descendingIds();
      const joined: string[] = [];
      for (const n of [1, 2]) {
        const label = `Junta ${n} ${randomUUID().slice(0, 8)}`;
        const table = await createTable(tx, { label, zoneId: venue.zoneId });
        await tx.insert(partyTables).values({
          id: id(),
          partyId: party.partyId,
          tableId: table.id,
          joinedAt: seated!.joinedAt,
        });
        joined.push(label);
      }
      return joined;
    });
    const row = await rowOf(party.tabId);
    expect((row.tables as string[]).slice(1)).toEqual(labels);
  });

  it("shows an invoice's tenders in the order they were written", async () => {
    const billId = await placedIssuedBill(venue, TORTE);
    const saleId = await saleOf(billId);
    const id = descendingIds();
    await inTx(venue, async (tx) => {
      for (const amount of [100, 200, 300])
        await tx
          .insert(tenders)
          .values({ id: id(), saleId, method: "cash", amount, settledAt: AT });
    });
    const detail = await detailOf(billId);
    expect(detail.tenders.map((tender) => tender.amount.toString())).toEqual([
      "1.00",
      "2.00",
      "3.00",
    ]);
  });

  it("shows a bill's payments, and each payment's refunds, in the order they were taken", async () => {
    const billId = await parked(venue, "Small beer");
    const paymentId = descendingIds();
    const refundId = descendingIds();
    await inTx(venue, async (tx) => {
      const payments: string[] = [];
      for (const applied of [100, 200, 300]) {
        const [payment] = await tx
          .insert(billPayments)
          .values({
            id: paymentId(),
            workingOrderId: billId,
            submissionId: randomUUID(),
            fingerprint: "f",
            kind: "contribution",
            method: "card",
            applied,
            state: "pending",
            requestedBy: venue.operatorId,
            source: "device",
            deviceId: venue.deviceId,
            createdAt: AT,
          })
          .returning({ id: billPayments.id });
        payments.push(payment!.id);
      }
      for (const appliedAmount of [10, 20, 30])
        await tx.insert(refunds).values({
          id: refundId(),
          billPaymentId: payments[0]!,
          ...billRefundFields(tx, venue.cfg.nodeId, payments[0]!),
          ...(appliedAmount === 20 ? { method: "cash", manual: false } : {}),
          submissionId: randomUUID(),
          fingerprint: "f",
          appliedAmount,
          reason: "error",
          authorizedBy: venue.supervisorId,
          requestedBy: venue.operatorId,
          source: "device",
          deviceId: venue.deviceId,
          state: "pending",
          createdAt: AT,
        });
    });
    const detail = await detailOf(billId);
    expect(detail.payments.map((payment) => payment.applied.toString())).toEqual([
      "1.00",
      "2.00",
      "3.00",
    ]);
    expect(detail.payments[0]!.refunds.map((refund) => refund.applied.toString())).toEqual([
      "0.10",
      "0.20",
      "0.30",
    ]);
    expect(detail.payments[0]!.refunds.map((refund) => refund.method)).toEqual([
      "card",
      "cash",
      "card",
    ]);
  });

  it("shows an invoice's correctives in the order they were issued", async () => {
    const billId = await placedIssuedBill(venue, TORTE);
    const saleId = await saleOf(billId);
    const id = descendingIds();
    await inTx(venue, async (tx) => {
      const [series] = await tx
        .select({ id: invoiceSeries.id })
        .from(invoiceSeries)
        .where(eq(invoiceSeries.purpose, "corrective"));
      for (const invoiceNumber of [900001, 900002, 900003])
        await tx.insert(sales).values({
          id: id(),
          source: "device",
          deviceId: venue.deviceId,
          seriesId: series!.id,
          nodeId: venue.cfg.nodeId,
          invoiceNumber,
          issuedAt: AT,
          issuedOffsetMinutes: 120,
          total: -100,
          vatBreakdown: [],
          locale: venue.cfg.locale,
          invoiceLocales: [venue.cfg.locale],
          fiscalBackend: "verifactu",
          fiscalState: "not_applicable",
          correctsSaleId: saleId,
          correctionReason: "article_80",
        });
    });
    const detail = await detailOf(billId);
    expect(
      detail.invoices
        .filter((invoice) => invoice.kind === "corrective")
        .map((invoice) => invoice.number.split("/")[1]),
    ).toEqual(["900001", "900002", "900003"]);
  });

  it("shows an invoice's receipt copies in the order they were asked for", async () => {
    const billId = await placedIssuedBill(venue, TORTE);
    const saleId = await saleOf(billId);
    const id = descendingIds();
    const askedBy = [venue.operatorId, venue.supervisorId, venue.adminId];
    await inTx(venue, async (tx) => {
      for (const personId of askedBy) {
        const [job] = await tx
          .insert(printJobs)
          .values({
            printerId: venue.printerId,
            payload: Uint8Array.from([0x01]),
            saleId,
            receiptCopy: true,
          })
          .returning({ id: printJobs.id });
        await tx
          .insert(receiptReprints)
          .values({ id: id(), saleId, printJobId: job!.id, personId, requestedAt: AT });
      }
    });
    const detail = await detailOf(billId);
    expect(detail.reprints.map((reprint) => reprint.personId)).toEqual(askedBy);
  });

  it("shows an invoice's PDF downloads in the order they were asked for", async () => {
    const billId = await placedIssuedBill(venue, TORTE);
    const saleId = await saleOf(billId);
    const id = descendingIds();
    const askedBy = [venue.operatorId, venue.supervisorId, venue.adminId];
    await inTx(venue, async (tx) => {
      for (const personId of askedBy)
        await tx
          .insert(invoicePdfDownloads)
          .values({ id: id(), saleId, personId, requestedAt: AT });
    });
    const detail = await detailOf(billId);
    expect(detail.invoicePdfDownloads.map((download) => download.personId)).toEqual(askedBy);
  });
});

describe("a filter on the order's id", () => {
  it("never keeps an invoice with no bill, whose row id is the invoice's own", async () => {
    const saleId = await billlessSale(venue);
    const page = await inTx(venue, (tx) =>
      listOrders(tx, {
        status: "all",
        dates: "any",
        credited: false,
        limit: 200,
        scope: "all",
        orderIn: (orderId) => sql`${orderId} = ${saleId}`,
      }),
    );
    expect(ids(page.rows)).toEqual([]);
  });

  it("keeps the bill whose order it names", async () => {
    const billId = await parked(venue, "Small beer");
    const page = await inTx(venue, (tx) =>
      listOrders(tx, {
        status: "all",
        dates: "any",
        credited: false,
        limit: 200,
        scope: "all",
        orderIn: (orderId) => sql`${orderId} = ${billId}`,
      }),
    );
    expect(ids(page.rows)).toEqual([billId]);
  });
});
