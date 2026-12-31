import { pressClose } from "./testing/exactly-paid-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { correctionReasonFor } from "@waitron/db/testing/seed.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq, sql, type SQL } from "drizzle-orm";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import {
  allocateInvoiceNumber,
  billAdvances,
  billKeptTips,
  billPayments,
  diningTables,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  invoiceSeries,
  persons,
  readLiveSeriesIdTx,
  sales,
  saleLines,
  saleSettlements,
  tenders,
  refunds,
  workingOrders,
  floorZones,
  parties,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { recordReplacement } from "@waitron/core";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import { readFindBillOptions } from "./find-bill-api.js";
import { readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery, parseTransactionsQuery } from "./find-bill-query.js";
import {
  readFindTransactions,
  readSalePlaces,
  resolveTransactionScope,
} from "./find-bill-transactions.js";
import { VENUE_SERVICE } from "./modules.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import {
  inTx,
  seatedWith,
  send,
  takeCashContribution,
  takeContribution,
} from "./testing/bill-venue.js";
import { guestOf } from "./testing/customer-search.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import {
  RECEIPT_CARD_LAST4,
  REISSUE_CUSTOMER,
  seedReissuedReceipt,
} from "./testing/reissued-receipt.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { advanceBills } from "./testing/advance-bills.js";
import { creditToZero } from "./cancel-credit.js";
import { cancellingIds, cancelsWhatItCorrects, correctiveNames } from "./corrective-to-zero.js";
import {
  collect,
  credit,
  parked,
  placedIssuedBill,
  provisionOrderVenue,
  voidInvoice,
  type OrderVenue,
} from "./testing/order-venue.js";

const store = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(store.db);
});
const query = (values: Record<string, string> = {}) =>
  parseTransactionsQuery(new URLSearchParams({ preset: "any", ...values }));
const list = (values: Record<string, string> = {}) =>
  inTx(venue, (tx) => readFindTransactions(tx, query(values)));
const AT = "2026-10-15T12:00:00.000Z";

async function invoice(values: Partial<typeof sales.$inferInsert> = {}, settled = true) {
  const id = randomUUID();
  await inTx(venue, async (tx) => {
    const seriesId = values.seriesId ?? venue.seriesId;
    const invoiceNumber =
      values.invoiceNumber ?? Math.max(900_001, await allocateInvoiceNumber(tx, seriesId));
    await tx.insert(sales).values({
      id,
      source: "device",
      deviceId: venue.deviceId,
      nodeId: venue.cfg.nodeId,
      issuedAt: AT,
      issuedOffsetMinutes: 120,
      total: 1210,
      vatBreakdown: [],
      locale: venue.cfg.locale,
      invoiceLocales: [venue.cfg.locale],
      fiscalBackend: "verifactu",
      fiscalState: "not_applicable",
      operatorId: venue.operatorId,
      correctionReason: correctionReasonFor(values),
      ...values,
      seriesId,
      invoiceNumber,
    });
    if (settled && values.correctsSaleId == null) {
      if ((values.total ?? 1210) > 0)
        await tx
          .insert(tenders)
          .values({ saleId: id, method: "cash", amount: values.total ?? 1210, settledAt: AT });
      await tx.insert(saleSettlements).values({ saleId: id, settledAt: AT });
    }
  });
  return id;
}
async function settle(id: string) {
  await inTx(venue, (tx) => tx.insert(saleSettlements).values({ saleId: id, settledAt: AT }));
}
async function tender(
  id: string,
  method: "cash" | "card" | "voucher" | "deferred" | "other",
  values: Partial<typeof tenders.$inferInsert> = {},
) {
  await inTx(venue, (tx) =>
    tx.insert(tenders).values({ saleId: id, method, amount: 1210, settledAt: AT, ...values }),
  );
}
async function attempt(
  orderId: string,
  saleId: string | null,
  cardLast4: string | null,
  values: Partial<typeof payments.$inferInsert> = {},
) {
  await inTx(venue, (tx) =>
    tx.insert(payments).values({
      workingOrderId: orderId,
      saleId,
      source: "device",
      deviceId: venue.deviceId,
      provider: "fake",
      paymentRef: randomUUID(),
      amount: 1210,
      state: "captured",
      cardLast4,
      ...values,
    }),
  );
}
async function saleOf(orderId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, orderId)),
  );
  return row!.id;
}

async function returned(saleId: string, values: Partial<typeof refunds.$inferInsert> = {}) {
  return inTx(venue, async (tx) => {
    const [tender] = await tx.select().from(tenders).where(eq(tenders.saleId, saleId));
    const [row] = await tx
      .insert(refunds)
      .values({
        saleId,
        tenderId: tender!.id,
        submissionId: randomUUID(),
        fingerprint: randomUUID(),
        appliedAmount: 200,
        tipAmount: 30,
        reason: "Customer returned",
        authorizedBy: venue.supervisorId,
        requestedBy: venue.supervisorId,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.cfg.nodeId,
        method: "cash",
        state: "completed",
        createdAt: AT,
        completedAt: "2026-10-16T09:00:00.000Z",
        ...values,
      })
      .returning();
    return row!;
  });
}

describe("Find Transactions SQL paging", () => {
  it("shows one method per captured last-four even when tenders and attempts repeat it", async () => {
    const order = await parked(venue, TORTE);
    const id = await invoice({ workingOrderId: order }, false);
    await tender(id, "card", { amount: 600 });
    await tender(id, "card", { amount: 610 });
    await settle(id);
    await attempt(order, id, "0091");
    await attempt(order, id, "0091");
    expect(await list({ q: "0091" })).toMatchObject({
      total: 1,
      rows: [{ saleId: id, amount: "12.10", methods: [{ method: "card", last4: "0091" }] }],
    });
  });
  it("includes paid sales, unpaid full invoices and signed corrections but excludes voids and attempts", async () => {
    const paidOrder = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, paidOrder, "3.00")).status).toBe(200);
    const paid = await saleOf(paidOrder);
    await credit(venue, paidOrder, "1.00", "-1.10");
    const unpaidOrder = await parked(venue, TORTE);
    const full = await invoice(
      {
        workingOrderId: unpaidOrder,
        counterpartyTaxId: "B12345674",
        counterpartyLegalName: "Customer SL",
      },
      false,
    );
    const unfiled = await parked(venue, "Octopus");
    await attempt(unfiled, null, "9999", { state: "attempting" });
    await attempt(unfiled, null, "9998", { state: "failed" });
    const voidedOrder = await placedIssuedBill(venue, "Croquettes");
    await voidInvoice(venue, voidedOrder);
    const unsettledF2 = await invoice({}, false);
    const rows = (await list()).rows;
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.saleId === paid)).toMatchObject({
      transactionId: `sale:${paid}`,
      type: "sale",
      amount: "3.00",
    });
    expect(rows.find((r) => r.saleId === full)).toMatchObject({
      type: "full-invoice",
      methods: [],
      amount: "12.10",
    });
    expect(rows.find((r) => r.type === "correction")).toMatchObject({
      amount: "-1.10",
      workingOrderId: null,
      scopeOrderIds: [paidOrder],
    });
    expect(rows.some((r) => r.saleId === unsettledF2)).toBe(false);
    const bills = await inTx(venue, (tx) =>
      readFindBills(tx, parseBillsQuery(new URLSearchParams())),
    );
    expect(bills.rows.some((r) => r.workingOrderId === unpaidOrder)).toBe(true);
  });

  it("types a replacement `replacement`, a refund of it `correction`, both scoped to the original's bill", async () => {
    const order = await placedIssuedBill(venue, "Small beer");
    const original = await saleOf(order);
    const replacement = await invoice({
      correctsSaleId: original,
      replacesOriginal: true,
      total: 300,
    });
    const refund = await invoice({ correctsSaleId: replacement, total: -121 });
    const rows = (await list()).rows;
    expect(rows.find((r) => r.saleId === replacement)).toMatchObject({
      type: "replacement",
      amount: "3.00",
      scopeOrderIds: [order],
    });
    expect(rows.find((r) => r.saleId === refund)).toMatchObject({
      type: "correction",
      amount: "-1.21",
      scopeOrderIds: [order],
    });
    expect((await list({ type: "replacement" })).rows.map((r) => r.saleId)).toEqual([replacement]);
  });

  it("gives a receipt's replacement no way of paying, though the receipt it replaces was paid in cash", async () => {
    const order = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, order, "3.00")).status).toBe(200);
    const original = await saleOf(order);
    const replacement = await inTx(venue, async (tx) => {
      await refusedByAeat(tx, original);
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      const { saleId } = await recordReplacement(tx, venue.backend, {
        operationDescription: "Restaurant",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "corrective")),
        correctsSaleId: brandSaleId(original),
        authz: { sessionId: session.id },
        clock: venue.clock,
      });
      return saleId;
    });
    const rows = (await list()).rows;
    expect(rows.find((r) => r.saleId === original)?.methods).toEqual([
      { method: "cash", last4: null },
    ]);
    expect(rows.find((r) => r.saleId === replacement)).toMatchObject({
      type: "replacement",
      methods: [],
    });
  });

  it("names an invoice's customer as its latest version does, and a restatement's as it was issued", async () => {
    const harbour = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Harbour Foods" };
    const full = await invoice(harbour);
    const untouched = await invoice(harbour);
    const restated = (restates: string, counterpartyLegalName: string) =>
      invoice({
        ...harbour,
        counterpartyLegalName,
        correctsSaleId: full,
        restatesSaleId: restates,
        restatedTotal: 1210,
        restatedVatBreakdown: [],
        total: 0,
      });
    const first = await restated(full, "Harbour Foods SL");
    const second = await restated(first, "Quayside Provisions SL");
    const nameOf = async (saleId: string, values: Record<string, string> = {}) =>
      (await list(values)).rows.find((r) => r.saleId === saleId)?.customerName;

    expect(await nameOf(full)).toBe("Quayside Provisions SL");
    expect(await nameOf(first)).toBe("Harbour Foods SL");
    expect(await nameOf(second)).toBe("Quayside Provisions SL");
    expect(await nameOf(untouched)).toBe("Harbour Foods");
    expect(new Set((await list({ q: "quayside" })).rows.map((r) => r.saleId))).toEqual(
      new Set([full, second]),
    );
  });

  it("names a replaced invoice's customer, and its replacement's, as the newest fix of the replacement does", async () => {
    const harbour = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Harbour Foods" };
    const full = await invoice(harbour);
    const replacement = await invoice({ ...harbour, correctsSaleId: full, replacesOriginal: true });
    const restated = (restates: string, counterpartyLegalName: string) =>
      invoice({
        ...harbour,
        counterpartyLegalName,
        correctsSaleId: replacement,
        restatesSaleId: restates,
        restatedTotal: 1210,
        restatedVatBreakdown: [],
        total: 0,
      });
    const first = await restated(replacement, "Quayside SL");
    const second = await restated(first, "Pier Traders SL");
    const rows = (await list()).rows;
    const nameOf = (saleId: string) => rows.find((r) => r.saleId === saleId)?.customerName;

    expect(nameOf(full)).toBe("Pier Traders SL");
    expect(nameOf(replacement)).toBe("Pier Traders SL");
    expect(nameOf(first)).toBe("Quayside SL");
    expect(nameOf(second)).toBe("Pier Traders SL");
    expect((await list({ q: "harbour" })).rows).toEqual([]);
  });

  it("types a full invoice's replacement `full-replacement`, and asks for it with corrective", async () => {
    const customer = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Customer SL" };
    const full = await invoice(customer);
    const replacement = await invoice({
      ...customer,
      correctsSaleId: full,
      replacesOriginal: true,
    });
    const rows = (await list()).rows;
    expect(rows.find((r) => r.saleId === replacement)).toMatchObject({
      type: "full-replacement",
      customerName: "Customer SL",
      amount: "12.10",
    });
    expect((await list({ type: "full-replacement" })).rows.map((r) => r.saleId)).toEqual([
      replacement,
    ]);
    expect((await list({ type: "replacement" })).rows).toEqual([]);
    expect((await list({ type: "corrective" })).rows.map((r) => r.saleId)).toEqual([replacement]);
  });

  const all = (filter: string) =>
    send(venue.app, venue.cookie, "GET", "/api/transactions?type=all&" + filter);
  it("keeps open and paid bills together without completed refunds under Bills, Any status", async () => {
    const saleId = await invoice();
    await returned(saleId);
    const held = await parked(venue, "Small beer");
    expect(await all("preset=any")).toMatchObject({ json: { total: 3 } });
    expect(
      await send(venue.app, venue.cookie, "GET", "/api/transactions?type=bills&preset=any"),
    ).toMatchObject({
      status: 200,
      json: { total: 2, rows: [{ bill: { workingOrderId: held } }, { saleId, type: "sale" }] },
    });
  });

  it("lists a bill paid after issue by the day and time the money arrived", async () => {
    const earlier = await invoice({ issuedAt: "2026-10-12T11:00:00.000Z" });
    const onDay = (day: string) => all(`preset=custom&from=${day}&to=${day}`);
    expect(await onDay("2026-10-15")).toMatchObject({
      status: 200,
      json: { rows: [{ saleId: earlier, issuedAt: AT }] },
    });
    expect(await onDay("2026-10-12")).toMatchObject({ status: 200, json: { total: 0 } });
  });

  it("puts the full invoice number before a newer prefix match without the search index", async () => {
    const exact = await invoice(
      { invoiceNumber: 412, counterpartyTaxId: "12345678Z", issuedAt: "2026-10-12T11:00:00.000Z" },
      false,
    );
    const prefix = await invoice({ invoiceNumber: 4123 });
    const held = await parked(venue, "Small beer");
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ billName: "4125" }).where(eq(workingOrders.id, held)),
    );
    const result = await all("preset=any&q=412");
    expect(result).toMatchObject({
      status: 200,
      json: { rows: [{ saleId: exact }, { bill: { workingOrderId: held } }, { saleId: prefix }] },
    });
  });

  it("pages open bills and tied receipts together before cutting at fifty", async () => {
    const ids = [];
    for (let i = 0; i < 51; i++) ids.push(await invoice());
    const held = await parked(venue, "Small beer");
    const rows = [];
    for (const page of [0, 1]) {
      const result = await all("preset=any&page=" + page);
      expect(result).toMatchObject({ status: 200, json: { total: 52, page } });
      const part = result.json.rows as { transactionId: string }[];
      expect(part).toHaveLength(page === 0 ? 50 : 2);
      rows.push(...part.map((r) => r.transactionId));
    }
    expect(rows).toEqual([
      "bill:" + held,
      ...ids
        .sort()
        .reverse()
        .map((id) => "sale:" + id),
    ]);
  });

  it("pages 101 invoices with stable ties and exact counts despite repeated tenders and attempts", async () => {
    const order = await parked(venue, "Small beer");
    const ids: string[] = [];
    for (let i = 0; i < 101; i++)
      ids.push(await invoice(i === 0 ? { workingOrderId: order } : {}, i !== 0));
    await tender(ids[0]!, "cash", { amount: 400, tipAmount: 100 });
    await tender(ids[0]!, "card", { amount: 500 });
    await tender(ids[0]!, "voucher", { amount: 410 });
    await settle(ids[0]!);
    await attempt(order, ids[0]!, "0091");
    await attempt(order, ids[0]!, "7777", { state: "failed" });
    const wanted = [...ids].sort().reverse();
    for (let page = 0; page < 3; page++) {
      const result = await list({ page: String(page) });
      expect(result).toMatchObject({ total: 101, page, pageSize: 50, dates: null });
      expect(result.rows.map((r) => r.saleId)).toEqual(wanted.slice(page * 50, page * 50 + 50));
      expect(result.rows.every((r) => r.amount === "12.10")).toBe(true);
    }
    expect(await list({ page: "3" })).toMatchObject({ rows: [], total: 101 });
    expect(await list({ q: "nobody" })).toMatchObject({ rows: [], total: 0 });
    await inTx(venue, async (tx) => {
      const execute = vi.spyOn(tx, "execute");
      const result = await readFindTransactions(tx, query({ page: "1" }));
      expect(result.rows).toHaveLength(50);
      const statements = execute.mock.calls.map(([s]) =>
        typeof s === "string"
          ? { sql: s, params: [] }
          : new SQLiteSyncDialect().sqlToQuery(s.getSQL()),
      );
      const bounded = statements.filter((s) => /limit \? offset \?/i.test(s.sql));
      expect(bounded).toHaveLength(1);
      expect(bounded[0]!.params.slice(-2)).toEqual([50, 50]);
      const pageIds = JSON.stringify(result.rows.map((r) => r.saleId));
      const ofPage = statements.filter((s) => s.params.length === 1 && s.params[0] === pageIds);
      expect(ofPage).toHaveLength(1);
      expect(
        statements.every((s) => s === ofPage[0] || /count\(\*\)|limit \? offset \?/i.test(s.sql)),
      ).toBe(true);
      execute.mockRestore();
    });
  });

  it("reads no order while it counts, then builds only the page's sales, each found by id", async () => {
    await invoice({ workingOrderId: await parked(venue, "Small beer") });
    await inTx(venue, async (tx) => {
      const execute = vi.spyOn(tx, "execute");
      const { total } = await readFindTransactions(tx, query());
      const statements = execute.mock.calls.map(([statement]) => statement as SQL);
      execute.mockRestore();
      expect(total).toBe(1);
      const orders: boolean[] = [];
      const salesReads: string[][] = [];
      for (const statement of statements) {
        const { rows } = await tx.execute<{ detail: string }>(sql`explain query plan ${statement}`);
        orders.push(rows.some((r) => /\b(SCAN|SEARCH) wo\b|working_orders/.test(r.detail)));
        salesReads.push(rows.map((r) => r.detail).filter((d) => /\b(SCAN|SEARCH) s\b/.test(d)));
      }
      expect(orders).toEqual([false, true, false]);
      expect(salesReads[1]!.length).toBeGreaterThan(0);
      expect(salesReads[1]!.filter((d) => !d.endsWith("(id=?)"))).toEqual([]);
    });
  });

  it("keeps every split card by bill-payment identity and ignores failed or unrelated attempts", async () => {
    const order = await parked(venue, "Small beer");
    const sale = await invoice({ workingOrderId: order }, false);
    for (const last4 of ["3210", "0091"]) {
      const bp = randomUUID();
      await inTx(venue, (tx) =>
        tx.insert(billPayments).values({
          id: bp,
          workingOrderId: order,
          submissionId: randomUUID(),
          kind: "contribution",
          method: "card",
          tendered: null,
          applied: 400,
          tip: 0,
          fingerprint: "split-card",
          requestedBy: venue.operatorId,
          source: "device",
          deviceId: venue.deviceId,
          state: "received",
          createdAt: AT,
          receivedAt: AT,
        }),
      );
      await tender(sale, "card", { amount: 400, billPaymentId: bp });
      await attempt(order, null, last4, { billPaymentId: bp });
    }
    await tender(sale, "card", { amount: 410 });
    await settle(sale);
    await attempt(order, sale, "5555", { state: "failed" });
    // A whole-order card attempt is not metadata for the split tenders.
    await attempt(order, sale, "8888", { state: "attempting" });
    const expected = [
      { method: "card", last4: null },
      { method: "card", last4: "0091" },
      { method: "card", last4: "3210" },
    ];
    expect((await list()).rows).toHaveLength(1);
    expect((await list()).rows[0]!.methods).toEqual(expected);
    for (const q of ["0091", "3210"])
      expect((await list({ q })).rows.map((r) => r.saleId)).toEqual([sale]);
    for (const q of ["5555", "8888"]) expect((await list({ q })).total).toBe(0);
    const whole = await parked(venue, TORTE);
    const wholeSale = await invoice({ workingOrderId: whole }, false);
    await tender(wholeSale, "card");
    await settle(wholeSale);
    await attempt(whole, wholeSale, "4321", { state: "captured" });
    expect((await list({ q: "4321" })).rows[0]!.methods).toEqual([
      { method: "card", last4: "4321" },
    ]);
  });

  it("filters dates, type and issuing staff before counts and paging", async () => {
    const id = await invoice(
      { counterpartyTaxId: "B12345674", operatorId: venue.supervisorId },
      false,
    );
    await tender(id, "cash", { amount: 600 });
    await tender(id, "card", { amount: 610 });
    await invoice({
      counterpartyTaxId: "B12345674",
      issuedAt: "2026-10-14T21:59:59.999Z",
      operatorId: venue.supervisorId,
    });
    await invoice({
      counterpartyTaxId: "B12345674",
      issuedAt: "2026-10-15T22:00:00.000Z",
      operatorId: venue.supervisorId,
    });
    const wrongType = await invoice({ operatorId: venue.supervisorId }, false);
    await tender(wrongType, "card");
    await settle(wrongType);
    const wrongStaff = await invoice({ counterpartyTaxId: "B12345674" }, false);
    await tender(wrongStaff, "card");
    const values = {
      preset: "custom",
      from: "2026-10-15",
      to: "2026-10-15",
      type: "full-invoice",
      staffId: venue.supervisorId,
    };
    const result = await list(values);
    expect(result).toMatchObject({
      total: 1,
      dates: {
        from: "2026-10-15",
        to: "2026-10-15",
        startAt: "2026-10-14T22:00:00.000Z",
        endAt: "2026-10-15T22:00:00.000Z",
      },
    });
    expect(result.rows.map((r) => r.saleId)).toEqual([id]);
  });

  it("searches formatted invoices, customers and retained order/party/table names with shared word ranking", async () => {
    const [series] = await inTx(venue, (tx) =>
      tx
        .insert(invoiceSeries)
        .values({ nodeId: venue.cfg.nodeId, code: "T1" })
        .returning({ id: invoiceSeries.id }),
    );
    const order = await parked(venue, "Small beer");
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ label: "Álvaro García" }).where(eq(workingOrders.id, order)),
    );
    const id = await invoice({
      workingOrderId: order,
      seriesId: series!.id,
      invoiceNumber: 12,
      counterpartyLegalName: "North Customer",
    });
    const party = await seatedWith(venue, TORTE);
    const tableSale = await invoice({ workingOrderId: party.tabId });
    const tableNames = await inTx(venue, async (tx) =>
      tx.execute<{ name: string }>(
        sql`select d.label as name from party_tables pt join dining_tables d on d.id=pt.table_id where pt.party_id=${party.partyId}`,
      ),
    );
    for (const q of ["T1/12", "ALVARO gar", "north customer", "García "])
      expect((await list({ q })).rows.map((r) => r.saleId)).toEqual([id]);
    expect(tableNames.rows.length).toBeGreaterThan(0);
    expect((await list({ q: tableNames.rows[0]!.name })).rows.map((r) => r.saleId)).toEqual([
      tableSale,
    ]);
    expect((await list({ q: "gar " })).total).toBe(0);
    expect((await list({ q: "' OR 1=1 --" })).total).toBe(0);
    const exact = await invoice({
      counterpartyLegalName: "Álvaro",
      issuedAt: "2026-10-14T12:00:00.000Z",
    });
    expect((await list()).rows.map((r) => r.saleId).indexOf(exact)).toBeGreaterThan(0);
    expect((await list({ q: "alvaro" })).rows.map((r) => r.saleId)).toEqual([exact, id]);
  });

  it("applies each date, type and staff predicate on its own to both rows and totals", async () => {
    const own = await invoice(
      { counterpartyTaxId: "B12345674", operatorId: venue.supervisorId },
      false,
    );
    await tender(own, "card");
    const cash = await invoice({ issuedAt: "2026-10-14T12:00:00.000Z" });
    await invoice({ issuedAt: "2026-10-14T21:59:59.999Z" });
    const start = await invoice({ issuedAt: "2026-10-14T22:00:00.000Z" });
    await invoice({ issuedAt: "2026-10-15T22:00:00.000Z" });
    const correction = await invoice({ correctsSaleId: cash, total: -100 });
    for (const [filter, wanted] of [
      [{ type: "full-invoice" }, [own]],
      [{ type: "correction" }, [correction]],
      [{ staffId: venue.supervisorId }, [own]],
      [{ preset: "custom", from: "2026-10-15", to: "2026-10-15" }, [own, start, correction]],
    ] as [Record<string, string>, string[]][]) {
      const result = await list(filter);
      expect(result.total).toBe(wanted.length);
      expect(new Set(result.rows.map((r) => r.saleId))).toEqual(new Set(wanted));
      expect(await list({ ...filter, page: "1" })).toMatchObject({
        rows: [],
        total: wanted.length,
      });
    }
  });

  it("keeps the closed party's retained table names after today's table label changes", async () => {
    const party = await seatedWith(venue, TORTE);
    await inTx(venue, (tx) =>
      tx
        .update(parties)
        .set({ tableNames: ["Retained Terrace 7"], name: "Family Rowan" })
        .where(eq(parties.id, party.partyId)),
    );
    const id = await invoice({ workingOrderId: party.tabId });
    expect((await list({ q: "Retained Terrace 7" })).rows.map((r) => r.saleId)).toEqual([id]);
    expect((await list({ q: "Family Rowan" })).rows[0]).toMatchObject({
      saleId: id,
      tableName: "Family Rowan",
    });
  });

  it("a receipt issued through the till's route gives its tables and its guest apart", async () => {
    const party = await seatedWith(venue, TORTE);
    await inTx(venue, (tx) =>
      tx.update(diningTables).set({ label: "Terrace 3" }).where(eq(diningTables.id, party.tableId)),
    );
    const { partyRevision } = await inTx(venue, async (tx) => ({
      partyRevision: tx.get<{ revision: number }>(
        sql`select revision from parties where id = ${party.partyId}`,
      )!.revision,
    }));
    expect(
      await send(venue.app, venue.cookie, "PUT", `/api/parties/${party.partyId}/name`, {
        name: "Marta Ruiz",
        expectedPartyRevision: partyRevision,
      }),
    ).toMatchObject({ status: 200 });
    await takeCashContribution(venue, party.tabId, "18.00");
    const saleId = await saleOf(party.tabId);
    const refund = await returned(saleId);
    const facts = {
      tableName: "Marta Ruiz · Terrace 3",
      tables: "Terrace 3",
      guestName: "Marta Ruiz",
    };
    expect((await list()).rows).toMatchObject([
      { transactionId: `sale:${saleId}`, ...facts },
      { transactionId: `refund:${refund.id}`, ...facts },
    ]);
  });
  it("names the guest typed on a counter bill, and an online order's", async () => {
    const [typed, online, plain] = [
      await parked(venue, TORTE),
      await parked(venue, TORTE),
      await parked(venue, TORTE),
    ];
    await inTx(venue, async (tx) => {
      await tx.update(workingOrders).set({ billName: "Bruno" }).where(eq(workingOrders.id, typed));
      await guestOf(tx, online, "Rosa Gil");
    });
    const receipts = [];
    for (const workingOrderId of [typed, online, plain])
      receipts.push(await invoice({ workingOrderId }));
    const { rows } = await list();
    const [first, second, third] = receipts.map((id) => rows.find(({ saleId }) => saleId === id)!);
    expect(first).toMatchObject({ guestName: "Bruno" });
    expect(second).toMatchObject({ guestName: "Rosa Gil" });
    expect(third).not.toHaveProperty("guestName");
    for (const row of [first, second, third]) expect(row).not.toHaveProperty("tables");
  });
  it("shows newer full invoices before a closer name match", async () => {
    const customer = { counterpartyTaxId: "B12345674" };
    const older = await invoice(
      { ...customer, counterpartyLegalName: "Rosa", issuedAt: "2026-10-10T12:00:00.000Z" },
      false,
    );
    const newer = await invoice({ ...customer, counterpartyLegalName: "Cafe Rosa" }, false);
    const page = await list({ type: "full-invoice", q: "rosa" });
    expect(page.rows.map((row) => row.saleId)).toEqual([newer, older]);
  });
  it("lists newest first, breaking a tie by id", async () => {
    const older = await invoice({ issuedAt: "2026-10-14T12:00:00.000Z" });
    const tied = [await invoice(), await invoice(), await invoice()];
    expect((await list()).rows.map((r) => r.saleId)).toEqual([
      ...[...tied].sort().reverse(),
      older,
    ]);
  });

  it("uses the corrected invoice's order's zone for a correction", async () => {
    const counter = await parked(venue, "Small beer");
    const party = await seatedWith(venue, TORTE);
    const own = await invoice({ workingOrderId: counter });
    const other = await invoice({ workingOrderId: party.tabId });
    const correction = await invoice({ correctsSaleId: other, total: -121 });
    const unzoned = await invoice();
    const condition = (id: ReturnType<typeof sql>) =>
      VENUE_SERVICE.orderInZones(id, [venue.counterZone]);
    const result = await inTx(venue, (tx) => readFindTransactions(tx, query(), condition));
    expect(new Set(result.rows.map((r) => r.saleId))).toEqual(new Set([own, unzoned]));
    expect(result.total).toBe(2);
    expect(await inTx(venue, (tx) => resolveTransactionScope(tx, correction))).toEqual({
      workingOrderIds: [party.tabId],
    });
    const empty = (id: ReturnType<typeof sql>) => VENUE_SERVICE.orderInZones(id, []);
    expect(
      (await inTx(venue, (tx) => readFindTransactions(tx, query(), empty))).rows.map(
        (r) => r.saleId,
      ),
    ).toEqual([unzoned]);
  });

  it("scopes an advance to the bill its payment is on, not the bill it was taken on, and names that bill's order", async () => {
    const counter = await parked(venue, "Small beer");
    const party = await seatedWith(venue, TORTE);
    const advance = await invoice();
    await inTx(venue, async (tx) => {
      const [payment] = await tx
        .insert(billPayments)
        .values({
          workingOrderId: counter,
          submissionId: randomUUID(),
          fingerprint: "advance",
          kind: "contribution",
          method: "cash",
          applied: 1210,
          tendered: 1210,
          state: "received",
          receivedAt: AT,
          requestedBy: venue.operatorId,
          source: "device",
          deviceId: venue.deviceId,
        })
        .returning({ id: billPayments.id });
      await tx.insert(billAdvances).values({
        workingOrderId: party.tabId,
        advanceSaleId: advance,
        billPaymentId: payment!.id,
      });
    });

    expect(await inTx(venue, (tx) => resolveTransactionScope(tx, advance))).toEqual({
      workingOrderIds: [counter],
    });
    const inCounter = (id: ReturnType<typeof sql>) =>
      VENUE_SERVICE.orderInZones(id, [venue.counterZone]);
    expect(
      (await inTx(venue, (tx) => readFindTransactions(tx, query(), inCounter))).rows.map(
        (r) => r.saleId,
      ),
    ).toContain(advance);
    const [facts] = await inTx(venue, (tx) =>
      tx
        .select({ number: workingOrders.orderNumber, zone: floorZones.name })
        .from(workingOrders)
        .innerJoin(floorZones, eq(floorZones.id, venue.counterZone))
        .where(eq(workingOrders.id, counter)),
    );
    expect((await list()).rows.find((r) => r.saleId === advance)).toMatchObject({
      workingOrderId: null,
      orderNumber: facts!.number,
      zoneName: facts!.zone,
    });
  });

  it("retains the saved name of a historical operator who was suspended", async () => {
    const own = await invoice({ operatorId: venue.supervisorId });
    await inTx(venue, (tx) =>
      tx
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, venue.supervisorId)),
    );
    expect((await list()).rows.map((r) => r.saleId)).toEqual([own]);
    expect((await list()).rows[0]!.staff).toEqual({ id: venue.supervisorId, name: "Sophia" });
    expect(await inTx(venue, (tx) => resolveTransactionScope(tx, own))).toEqual({
      workingOrderIds: [],
    });
    await expect(
      inTx(venue, (tx) => resolveTransactionScope(tx, randomUUID())),
    ).rejects.toMatchObject({ code: "sale.not_found" });
  });
});

describe("completed post-invoice refund Transactions", () => {
  it("shows completed money once with its original invoice, completion date and returning staff", async () => {
    const saleId = await invoice({ counterpartyLegalName: "North Customer" });
    const refund = await returned(saleId);
    const result = await list();
    expect(result.total).toBe(2);
    expect(result.rows[0]).toEqual({
      transactionId: `refund:${refund.id}`,
      refundId: refund.id,
      saleId,
      workingOrderId: null,
      orderNumber: null,
      zoneName: null,
      scopeOrderIds: [],
      issuedAt: "2026-10-16T09:00:00.000Z",
      invoiceNumber: "A/900001",
      type: "refund",
      tableName: null,
      customerName: "North Customer",
      methods: [{ method: "cash", last4: null }],
      staff: { id: venue.supervisorId, name: "Sophia" },
      amount: "-2.30",
      amountMatch: null,
    });
    expect(result.rows[1]).toMatchObject({
      transactionId: `sale:${saleId}`,
      refundId: null,
      amount: "12.10",
      type: "sale",
    });
  });
  it("excludes pending/failed attempts and filters completion dates, type and requester before counting", async () => {
    const saleId = await invoice();
    const cash = await returned(saleId);
    const card = await returned(saleId, {
      method: "card",
      manual: true,
      appliedAmount: 100,
      tipAmount: 0,
      requestedBy: venue.operatorId,
    });
    await returned(saleId, { state: "pending", completedAt: null });
    await returned(saleId, { state: "failed", completedAt: null, failedAt: AT });
    expect((await list()).total).toBe(3);
    for (const [filter, wanted] of [
      [{ type: "refund" }, [card.id, cash.id]],
      [{ staffId: venue.supervisorId }, [cash.id]],
      [{ preset: "custom", from: "2026-10-16", to: "2026-10-16" }, [card.id, cash.id]],
    ] as [Record<string, string>, string[]][]) {
      const result = await list(filter);
      expect(result.total).toBe(wanted.length);
      expect(new Set(result.rows.map((r) => r.refundId))).toEqual(new Set(wanted));
      expect(await list({ ...filter, page: "1" })).toMatchObject({
        rows: [],
        total: wanted.length,
      });
    }
    expect(
      (await list({ preset: "custom", from: "2026-10-15", to: "2026-10-15" })).rows.map(
        (r) => r.transactionId,
      ),
    ).toEqual([`sale:${saleId}`]);
  });
  it("searches only the refunded capture's last four while retaining original sale labels and customer", async () => {
    const order = await parked(venue, TORTE);
    const saleId = await invoice(
      { workingOrderId: order, counterpartyLegalName: "Refund Customer" },
      false,
    );
    await tender(saleId, "card", { amount: 600 });
    await tender(saleId, "cash", { amount: 610 });
    await settle(saleId);
    await attempt(order, saleId, "3210", { provider: "fake", paymentRef: "capture-returned" });
    await attempt(order, saleId, "0091", { provider: "fake", paymentRef: "other-capture" });
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ label: "Retained table" }).where(eq(workingOrders.id, order)),
    );
    const refund = await returned(saleId, {
      method: "card",
      provider: "fake",
      providerPaymentRef: "capture-returned",
    });
    for (const q of ["3210", "Refund Customer", "Retained table", "A/900001"]) {
      expect((await list({ q, type: "refund" })).rows.map((r) => r.refundId)).toEqual([refund.id]);
    }
    expect((await list({ q: "0091", type: "refund" })).total).toBe(0);
    expect((await list({ type: "refund" })).rows[0]!.methods).toEqual([
      { method: "card", last4: "3210" },
    ]);
  });
  it("matches either linked order but requires access to both for a correction", async () => {
    const counter = await parked(venue, "Small beer");
    const table = await seatedWith(venue, TORTE);
    const original = await invoice({ workingOrderId: table.tabId });
    const correction = await invoice({
      workingOrderId: counter,
      correctsSaleId: original,
      total: -121,
    });
    for (const zoneId of [venue.zoneId, venue.counterZone]) {
      const filter = { type: "corrective", zoneId };
      expect(await list(filter)).toMatchObject({ total: 1, rows: [{ saleId: correction }] });
      const restricted = await inTx(venue, (tx) =>
        readFindTransactions(tx, query(filter), (id) => VENUE_SERVICE.orderInZones(id, [zoneId])),
      );
      expect(restricted).toMatchObject({ total: 0, rows: [] });
    }
  });

  it("keeps refund original-sale zone scope in addition to their distinct refund identity", async () => {
    const allowed = await parked(venue, "Small beer");
    const party = await seatedWith(venue, TORTE);
    const own = await invoice({ workingOrderId: allowed });
    const denied = await invoice({ workingOrderId: party.tabId });
    const a = await returned(own),
      b = await returned(denied);
    const condition = (id: ReturnType<typeof sql>) =>
      VENUE_SERVICE.orderInZones(id, [venue.counterZone]);
    const result = await inTx(venue, (tx) => readFindTransactions(tx, query(), condition));
    expect(result.rows.map((r) => r.transactionId)).toEqual([`refund:${a.id}`, `sale:${own}`]);
    expect(result.total).toBe(2);
    expect((await list({ type: "refund" })).rows.map((r) => r.refundId)).toContain(b.id);
  });
  it("types a full invoice's corrective `full-correction` and never attaches a bill's refund to it (core never writes a corrective holding the bill's order, so this pins the exclusion only)", async () => {
    const order = await parked(venue, TORTE);
    const customer = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Customer SL" };
    const full = await invoice(customer);
    // `sales_working_order_id_key` lets only one sale hold the order, so the corrective holds it.
    const corrective = await invoice({
      workingOrderId: order,
      ...customer,
      correctsSaleId: full,
      issuedAt: "2026-10-15T13:00:00.000Z",
      total: -400,
    });
    const bp = randomUUID();
    await inTx(venue, (tx) =>
      tx.insert(billPayments).values({
        id: bp,
        workingOrderId: order,
        submissionId: randomUUID(),
        kind: "contribution",
        method: "card",
        tendered: null,
        applied: 400,
        tip: 0,
        fingerprint: "full-correction",
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        state: "received",
        createdAt: AT,
        receivedAt: AT,
      }),
    );
    const refund = await returned(full, {
      saleId: null,
      tenderId: null,
      billPaymentId: bp,
      tipAmount: 0,
    });
    const rows = (await list()).rows;
    expect(rows.find((r) => r.transactionId === `sale:${corrective}`)).toMatchObject({
      type: "full-correction",
      amount: "-4.00",
      customerName: "Customer SL",
    });
    expect(rows.filter((r) => r.refundId === refund.id && r.saleId === corrective)).toEqual([]);
    expect((await list({ type: "full-correction" })).rows.map((r) => r.saleId)).toEqual([
      corrective,
    ]);
  });
  it("pages across invoices and refunds without collapsing shared sale ids", async () => {
    const saleId = await invoice();
    const ids: string[] = [];
    for (let i = 0; i < 51; i++)
      ids.push((await returned(saleId, { appliedAmount: i + 1, tipAmount: 0 })).id);
    const newest = [...ids].sort().reverse();
    const first = await list();
    expect(first).toMatchObject({ total: 52, pageSize: 50, page: 0 });
    expect(first.rows.map((r) => r.refundId)).toEqual(newest.slice(0, 50));
    expect((await list({ page: "1" })).rows.map((r) => r.transactionId)).toEqual([
      `refund:${newest[50]}`,
      `sale:${saleId}`,
    ]);
  });

  it("lists neither a paid sale that was voided nor the refund of its bill's payment", async () => {
    const order = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, order, "3.00")).status).toBe(200);
    const saleId = await saleOf(order);
    const [paid] = await inTx(venue, (tx) =>
      tx.select().from(billPayments).where(eq(billPayments.workingOrderId, order)),
    );
    const refund = await returned(saleId, {
      saleId: null,
      tenderId: null,
      billPaymentId: paid!.id,
    });
    const ids = async () => (await list()).rows.map((r) => r.transactionId);
    expect(await ids()).toEqual(expect.arrayContaining([`sale:${saleId}`, `refund:${refund.id}`]));
    await voidInvoice(venue, order);
    expect(await ids()).toEqual([]);
  });

  describe("on a day none of whose sales it was made on", () => {
    const refundDay = { preset: "custom", from: "2026-10-16", to: "2026-10-16" };

    it("shows a bill payment's refund under the bill's receipt, only in that bill's zone", async () => {
      const order = await parked(venue, "Small beer");
      const receipt = await invoice({ workingOrderId: order });
      const bp = randomUUID();
      await inTx(venue, (tx) =>
        tx.insert(billPayments).values({
          id: bp,
          workingOrderId: order,
          submissionId: randomUUID(),
          kind: "contribution",
          method: "cash",
          tendered: 1210,
          applied: 1210,
          fingerprint: "bill payment",
          requestedBy: venue.operatorId,
          source: "device",
          deviceId: venue.deviceId,
          state: "received",
          receivedAt: AT,
        }),
      );
      const refund = await returned(receipt, { saleId: null, tenderId: null, billPaymentId: bp });
      const inZones = (zones: string[]) => (id: SQL) => VENUE_SERVICE.orderInZones(id, zones);
      const inDay = (zones: string[]) =>
        inTx(venue, (tx) => readFindTransactions(tx, query(refundDay), inZones(zones)));

      const shown = {
        total: 1,
        rows: [
          {
            transactionId: `refund:${refund.id}`,
            saleId: receipt,
            invoiceNumber: "A/900001",
            scopeOrderIds: [order],
          },
        ],
      };
      expect(await list(refundDay)).toMatchObject(shown);
      expect(await inDay([venue.counterZone])).toMatchObject(shown);
      expect(await inDay([])).toMatchObject({ total: 0, rows: [] });
    });

    it("shows a refund a correction gave under the ticket corrected, not the sale it was paid on", async () => {
      const ticket = await invoice();
      const paidOn = await invoice();
      const refund = await returned(paidOn);
      await inTx(venue, async (tx) => {
        const [correction] = await tx
          .insert(invoiceCorrections)
          .values({
            originalSaleId: ticket,
            submissionId: randomUUID(),
            fingerprint: "given back",
            gross: 200,
            reason: "Customer returned",
            requestedBy: venue.supervisorId,
            authorizedBy: venue.supervisorId,
            viaOverride: false,
            source: "device",
            deviceId: venue.deviceId,
            nodeId: venue.cfg.nodeId,
            state: "open",
          })
          .returning({ id: invoiceCorrections.id });
        await tx.insert(invoiceCorrectionRefunds).values({
          invoiceCorrectionId: correction!.id,
          requestId: randomUUID(),
          tenderRefundId: refund.id,
        });
      });

      expect(await list(refundDay)).toMatchObject({
        total: 1,
        rows: [{ transactionId: `refund:${refund.id}`, saleId: ticket }],
      });
    });

    it("reads that day's sales and those its refunds are shown under, never every sale", async () => {
      const elsewhere = await invoice();
      await returned(elsewhere, { completedAt: AT });
      const refunded = await invoice();
      await returned(refunded);
      const sold = await invoice({ issuedAt: "2026-10-16T12:00:00.000Z" });
      await inTx(venue, async (tx) => {
        const execute = vi.spyOn(tx, "execute");
        const { total } = await readFindTransactions(tx, query({ ...refundDay, q: "A/" }));
        const statements = execute.mock.calls.map(([statement]) => statement as SQL);
        execute.mockRestore();
        expect(total).toBe(2);
        const salesReads: string[] = [];
        const listed = new Set<unknown>();
        for (const statement of statements) {
          const { rows } = await tx.execute<{ detail: string }>(
            sql`explain query plan ${statement}`,
          );
          salesReads.push(
            ...rows.map((r) => r.detail).filter((d) => /\b(SCAN|SEARCH) (s|sales)\b/.test(d)),
          );
          for (const param of new SQLiteSyncDialect().sqlToQuery(statement).params)
            if (typeof param === "string" && param.startsWith("["))
              for (const id of JSON.parse(param) as unknown[]) listed.add(id);
        }
        expect(salesReads.length).toBeGreaterThan(0);
        expect(
          salesReads.filter((d) => !/\(id=\?\)$|\(issued_at>\? AND issued_at<\?\)$/.test(d)),
        ).toEqual([]);
        expect([elsewhere, refunded, sold].filter((id) => listed.has(id))).toEqual([
          refunded,
          sold,
        ]);
      });
    });
  });
});

describe("Find Transactions amount search", () => {
  it("finds a sale by its total or one card payment with its tip, never one cent off", async () => {
    const order = await parked(venue, TORTE);
    const split = await invoice({ workingOrderId: order, total: 4000 }, false);
    await tender(split, "card", { amount: 2200, tipAmount: 200 });
    await tender(split, "card", { amount: 2000 });
    await settle(split);
    const whole = await invoice({ total: 8052 });
    expect((await list({ q: "80,52" })).rows).toMatchObject([
      { saleId: whole, amount: "80.52", amountMatch: "amount" },
    ]);
    expect((await list({ q: "80,51" })).rows).toEqual([]);
    expect((await list({ q: "80,53" })).rows).toEqual([]);
    expect((await list({ q: "22,00" })).rows).toMatchObject([
      { saleId: split, amount: "40.00", amountMatch: "payment" },
    ]);
    expect((await list({ q: "21,99" })).rows).toEqual([]);
    expect((await list({ q: "40" })).rows).toMatchObject([
      { saleId: split, amountMatch: "amount" },
    ]);
    expect((await list({ q: "12,5" })).rows).toEqual([]);
    const twelveFifty = await invoice({ total: 1250 });
    await invoice({ total: 125 });
    expect((await list({ q: "12,5" })).rows.map((r) => r.saleId)).toEqual([twelveFifty]);
    expect((await list()).rows.every((r) => r.amountMatch === null)).toBe(true);
  });

  it("ranks a bill paid by two cards by their digits in order, whichever was taken first", async () => {
    const paidBy = async (minute: number, ...cards: string[]) => {
      const order = await parked(venue, "Small beer");
      const id = await invoice(
        {
          workingOrderId: order,
          issuedAt: `2026-10-15T12:0${minute}:00.000Z`,
          total: 605 * cards.length,
        },
        false,
      );
      for (const last4 of cards) {
        const bp = randomUUID();
        await inTx(venue, (tx) =>
          tx.insert(billPayments).values({
            id: bp,
            workingOrderId: order,
            submissionId: randomUUID(),
            kind: "contribution",
            method: "card",
            applied: 605,
            fingerprint: last4,
            requestedBy: venue.operatorId,
            source: "device",
            deviceId: venue.deviceId,
            state: "received",
            receivedAt: AT,
          }),
        );
        await tender(id, "card", { amount: 605, billPaymentId: bp });
        await attempt(order, id, last4, { billPaymentId: bp });
      }
      await settle(id);
      return id;
    };
    const one = await paidBy(1, "0091", "5555");
    const two = await paidBy(2, "5555", "0091");

    expect((await list({ q: "0091" })).rows.map((r) => r.saleId)).toEqual([two, one]);
  });

  it("finds a refund by what it gave back, with or without its sign", async () => {
    const saleId = await invoice({ total: 2000 });
    const refund = await returned(saleId, { appliedAmount: 800, tipAmount: 50, completedAt: AT });
    for (const q of ["8,50", "−€8.50"])
      expect((await list({ q })).rows).toMatchObject([
        { refundId: refund.id, amount: "-8.50", amountMatch: "amount" },
      ]);
    expect((await list({ q: "8,00" })).rows).toEqual([]);
    expect((await list({ q: "20,00" })).rows.map((r) => r.transactionId)).toEqual([
      `sale:${saleId}`,
    ]);
  });

  it("reads card digits with a leading zero as words, and 50 cents with one", async () => {
    const order = await parked(venue, TORTE);
    const card = await invoice({ workingOrderId: order, invoiceNumber: 900_001 }, false);
    await tender(card, "card");
    await settle(card);
    await attempt(order, card, "0412");
    await invoice({ total: 412, invoiceNumber: 900_002 });
    const fifty = await invoice({ total: 50, invoiceNumber: 900_003 });
    expect((await list({ q: "0412" })).rows).toMatchObject([{ saleId: card, amountMatch: null }]);
    expect((await list({ q: "0,50" })).rows.map((r) => r.saleId)).toEqual([fifty]);
  });

  it("lists bare digits' word matches before their amounts, and a written amount first", async () => {
    const order = await parked(venue, TORTE);
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ label: "Table 4" }).where(eq(workingOrders.id, order)),
    );
    const table = await invoice({ workingOrderId: order, invoiceNumber: 900_001 });
    const four = await invoice({
      total: 400,
      invoiceNumber: 900_002,
      issuedAt: "2026-10-15T13:00:00.000Z",
    });
    expect((await list({ q: "4" })).rows.map((r) => [r.saleId, r.amountMatch])).toEqual([
      [table, null],
      [four, "amount"],
    ]);
    expect((await list({ q: "4,00" })).rows.map((r) => r.saleId)[0]).toBe(four);
    expect((await list({ q: "€4" })).rows.map((r) => r.saleId)[0]).toBe(four);
  });

  it("keeps an unsettled receipt, a voided sale and a hidden zone's sale of the amount out", async () => {
    const paidOrder = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, paidOrder, "3.00")).status).toBe(200);
    const paid = await saleOf(paidOrder);
    const voidedOrder = await placedIssuedBill(venue, "Small beer");
    await voidInvoice(venue, voidedOrder);
    await invoice({ total: 300 }, false);
    const party = await seatedWith(venue, TORTE);
    const hidden = await invoice({ workingOrderId: party.tabId, total: 300 });
    const inCounter = (id: ReturnType<typeof sql>) =>
      VENUE_SERVICE.orderInZones(id, [venue.counterZone]);
    const seen = await inTx(venue, (tx) =>
      readFindTransactions(tx, query({ q: "3,00" }), inCounter),
    );
    expect(seen.rows.map((r) => r.saleId)).toEqual([paid]);
    expect(seen.total).toBe(1);
    expect((await list({ q: "3,00" })).rows.map((r) => r.saleId).sort()).toEqual(
      [paid, hidden].sort(),
    );
  });

  it("still applies dates, staff and kind to amount matches", async () => {
    const own = await invoice({ total: 700, operatorId: venue.supervisorId });
    const other = await invoice({ total: 700, issuedAt: "2026-10-14T12:00:00.000Z" });
    const ids = async (values: Record<string, string>) =>
      (await list({ q: "7,00", ...values })).rows.map((r) => r.saleId);
    expect(await ids({ staffId: venue.supervisorId })).toEqual([own]);
    expect(await ids({ preset: "custom", from: "2026-10-14", to: "2026-10-14" })).toEqual([other]);
    expect(await ids({ type: "full-invoice" })).toEqual([]);
  });

  it("asks for every corrective kind with corrective, beside the other kinds", async () => {
    const order = await placedIssuedBill(venue, "Small beer");
    const original = await saleOf(order);
    const replacement = await invoice({ correctsSaleId: original, replacesOriginal: true });
    const correction = await invoice({ correctsSaleId: replacement, total: -121 });
    const full = await invoice({ counterpartyTaxId: "B12345674", counterpartyLegalName: "SL" });
    const fullCorrection = await invoice({
      correctsSaleId: full,
      counterpartyTaxId: "B12345674",
      total: -121,
    });
    const customer = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Customer SL" };
    const replaced = await invoice(customer);
    const fullReplacement = await invoice({
      ...customer,
      correctsSaleId: replaced,
      replacesOriginal: true,
    });
    const swap = await seedReissuedReceipt(venue, await parked(venue, "Small beer"));
    const sale = await invoice();
    const refund = await returned(sale);
    const kinds = async (type: string) => new Set((await list({ type })).rows.map((r) => r.saleId));
    expect(await kinds("corrective")).toEqual(
      new Set([replacement, correction, fullCorrection, fullReplacement, swap.credit.saleId]),
    );
    expect(await kinds("replacement")).toEqual(new Set([replacement]));
    expect(await kinds("full-replacement")).toEqual(new Set([fullReplacement]));
    expect(await kinds("receipt-credit")).toEqual(new Set([swap.credit.saleId]));
    expect(await kinds("correction")).toEqual(new Set([correction]));
    expect(await kinds("full-correction")).toEqual(new Set([fullCorrection]));
    expect(await kinds("full-invoice")).toEqual(new Set([full, replaced, swap.fullInvoice.saleId]));
    expect(await kinds("sale")).toEqual(new Set([sale, swap.receipt.saleId]));
    expect((await list({ type: "refund" })).rows.map((r) => r.transactionId)).toEqual([
      `refund:${refund.id}`,
    ]);
  });

  it("names a counter sale's order number and zone, and neither for a sale with no order", async () => {
    const order = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, order, "3.00")).status).toBe(200);
    const [facts] = await inTx(venue, (tx) =>
      tx
        .select({ number: workingOrders.orderNumber, zone: floorZones.name })
        .from(workingOrders)
        .innerJoin(floorZones, eq(floorZones.id, venue.counterZone))
        .where(eq(workingOrders.id, order)),
    );
    const bare = await invoice();
    const rows = (await list()).rows;
    expect(rows.find((r) => r.workingOrderId === order)).toMatchObject({
      orderNumber: facts!.number,
      zoneName: facts!.zone,
    });
    expect(rows.find((r) => r.saleId === bare)).toMatchObject({
      orderNumber: null,
      zoneName: null,
    });
  });

  async function paidCounterSale(orderNumber: number) {
    const order = await parked(venue, "Small beer");
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ orderNumber }).where(eq(workingOrders.id, order)),
    );
    const deps = { ...venue, admission: testTradingAdmission() };
    await placeOrder(deps, venue.cfg, order, venue.operatorId);
    await issueOrderInvoice(deps, venue.cfg, order, venue.operatorId);
    expect((await collect(venue, order, "3.00")).status).toBe(200);
    return { order, saleId: await saleOf(order) };
  }

  it("finds a counter sale by its order number, and still by its invoice number", async () => {
    const { saleId } = await paidCounterSale(4321);
    const sale = (await list()).rows.find((r) => r.saleId === saleId)!;
    if (sale.invoiceNumber === null) throw new Error("Expected an invoiced transaction");
    expect(`${sale.invoiceNumber} ${sale.amount}`).not.toContain("4321");
    expect((await list({ q: "4321" })).rows.map((r) => r.transactionId)).toEqual([
      `sale:${saleId}`,
    ]);
    expect((await list({ q: sale.invoiceNumber })).rows.map((r) => r.transactionId)).toEqual([
      `sale:${saleId}`,
    ]);
  });

  it("gives a counter sale's correction the sale's order number and zone", async () => {
    const { order, saleId } = await paidCounterSale(4321);
    await credit(venue, order, "1.00", "-1.10");
    const [zone] = await inTx(venue, (tx) =>
      tx
        .select({ name: floorZones.name })
        .from(floorZones)
        .where(eq(floorZones.id, venue.counterZone)),
    );
    const rows = (await list({ q: "4321" })).rows;
    expect(rows.map((r) => r.type).sort()).toEqual(["correction", "sale"]);
    expect(rows.find((r) => r.type === "correction")).toMatchObject({
      workingOrderId: null,
      scopeOrderIds: [order],
      orderNumber: 4321,
      zoneName: zone!.name,
    });
    expect(rows.find((r) => r.saleId === saleId)).toMatchObject({
      orderNumber: 4321,
      zoneName: zone!.name,
    });
  });
  it("reads a few sales' places through their ids, never ranging over every sale holding an order", async () => {
    const { saleId } = await paidCounterSale(4321);
    await inTx(venue, async (tx) => {
      const execute = vi.spyOn(tx, "execute");
      const places = await readSalePlaces(tx, [saleId]);
      const statement = execute.mock.calls[0]![0] as SQL;
      execute.mockRestore();
      expect(places.get(saleId)).toMatchObject({ orderNumber: 4321 });
      const { rows } = await tx.execute<{ detail: string }>(sql`explain query plan ${statement}`);
      const salesReads = rows
        .map(({ detail }) => detail)
        .filter((d) => /\b(SCAN|SEARCH) s\b/.test(d));
      expect(salesReads.length).toBeGreaterThan(0);
      expect(salesReads.filter((d) => !/sqlite_autoindex_sales_1 \(id=\?\)$/.test(d))).toEqual([]);
    });
  });
});

describe("Find a bill after a receipt is made a full invoice", () => {
  const inCounter = (id: ReturnType<typeof sql>) =>
    VENUE_SERVICE.orderInZones(id, [venue.counterZone]);
  const inNone = (id: ReturnType<typeof sql>) => VENUE_SERVICE.orderInZones(id, []);
  const listIn = (zones: typeof inCounter) =>
    inTx(venue, (tx) => readFindTransactions(tx, query(), zones));

  it("lists the receipt, its credit `receipt-credit` and the full invoice, all in the receipt's zones only", async () => {
    const billId = await parked(venue, "Small beer");
    const swap = await seedReissuedReceipt(venue, billId);
    const rows = (await list()).rows;
    expect(rows.find((r) => r.transactionId === `sale:${swap.receipt.saleId}`)).toMatchObject({
      type: "sale",
      invoiceNumber: swap.receipt.number,
      amount: "9.00",
      scopeOrderIds: [billId],
    });
    expect(rows.find((r) => r.transactionId === `sale:${swap.credit.saleId}`)).toMatchObject({
      type: "receipt-credit",
      invoiceNumber: swap.credit.number,
      amount: "-9.00",
      workingOrderId: null,
      scopeOrderIds: [billId],
    });
    expect(rows.find((r) => r.transactionId === `sale:${swap.fullInvoice.saleId}`)).toMatchObject({
      type: "full-invoice",
      invoiceNumber: swap.fullInvoice.number,
      customerName: REISSUE_CUSTOMER.legalName,
      amount: "9.00",
      workingOrderId: null,
      scopeOrderIds: [billId],
    });
    const three = new Set([swap.receipt.saleId, swap.credit.saleId, swap.fullInvoice.saleId]);
    expect(new Set((await listIn(inCounter)).rows.map((r) => r.saleId))).toEqual(three);
    expect((await listIn(inNone)).rows).toEqual([]);
    for (const { saleId } of [swap.credit, swap.fullInvoice])
      expect(await inTx(venue, (tx) => resolveTransactionScope(tx, saleId))).toEqual({
        workingOrderIds: [billId],
      });
    expect((await list({ type: "receipt-credit" })).rows.map((r) => r.saleId)).toEqual([
      swap.credit.saleId,
    ]);
    expect((await list({ type: "corrective" })).rows.map((r) => r.saleId)).toEqual([
      swap.credit.saleId,
    ]);
  });

  it("gives the full invoice the receipt's way of paying and the credit none, and leaves an unpaid full invoice with none", async () => {
    const billId = await parked(venue, "Small beer");
    const swap = await seedReissuedReceipt(venue, billId);
    const unpaid = await invoice(
      {
        workingOrderId: await parked(venue, TORTE),
        counterpartyTaxId: "B12345674",
        counterpartyLegalName: "Customer SL",
      },
      false,
    );
    const rows = (await list()).rows;
    const methodsOf = (saleId: string) =>
      rows.find((r) => r.transactionId === `sale:${saleId}`)?.methods;
    const card = [{ method: "card", last4: RECEIPT_CARD_LAST4 }];
    expect(methodsOf(swap.receipt.saleId)).toEqual(card);
    expect(methodsOf(swap.fullInvoice.saleId)).toEqual(card);
    expect(methodsOf(swap.credit.saleId)).toEqual([]);
    expect(methodsOf(unpaid)).toEqual([]);
  });

  it("types the credit's replacement `receipt-credit`, with no way of paying, and an ordinary replacement still `replacement`", async () => {
    const billId = await parked(venue, "Small beer");
    const swap = await seedReissuedReceipt(venue, billId);
    const creditReplacement = await invoice({
      correctsSaleId: swap.credit.saleId,
      replacesOriginal: true,
      total: -900,
    });
    const original = await saleOf(await placedIssuedBill(venue, "Small beer"));
    const replacement = await invoice({
      correctsSaleId: original,
      replacesOriginal: true,
      total: 300,
    });
    const rows = (await list()).rows;
    expect(rows.find((r) => r.saleId === creditReplacement)).toMatchObject({
      type: "receipt-credit",
      amount: "-9.00",
      methods: [],
      scopeOrderIds: [billId],
    });
    expect(rows.find((r) => r.saleId === replacement)).toMatchObject({ type: "replacement" });
    expect(new Set((await list({ type: "receipt-credit" })).rows.map((r) => r.saleId))).toEqual(
      new Set([swap.credit.saleId, creditReplacement]),
    );
  });

  it("finds the receipt and its full invoice, never the credit, by the receipt's card digits", async () => {
    const billId = await parked(venue, "Small beer");
    const swap = await seedReissuedReceipt(venue, billId);
    const found = (await list({ q: RECEIPT_CARD_LAST4 })).rows.map((r) => r.saleId);
    expect(new Set(found)).toEqual(new Set([swap.receipt.saleId, swap.fullInvoice.saleId]));
    expect(found).toHaveLength(2);
  });

  it("attaches a refund of the receipt to the receipt, never to its credit", async () => {
    const billId = await parked(venue, "Small beer");
    const swap = await seedReissuedReceipt(venue, billId, { refundBeer: true });
    const rows = (await list()).rows;
    expect(rows.filter((r) => r.refundId === swap.beerRefund!.refundId)).toMatchObject([
      {
        saleId: swap.receipt.saleId,
        invoiceNumber: swap.receipt.number,
        amount: "-3.00",
        methods: [{ method: "card", last4: RECEIPT_CARD_LAST4 }],
      },
    ]);
    expect(rows.find((r) => r.transactionId === `sale:${swap.credit.saleId}`)).toMatchObject({
      type: "receipt-credit",
      amount: "-6.00",
    });
    expect(rows.find((r) => r.transactionId === `sale:${swap.fullInvoice.saleId}`)?.amount).toBe(
      "6.00",
    );
    expect(
      (await listIn(inNone)).rows.filter((r) => r.refundId === swap.beerRefund!.refundId),
    ).toEqual([]);
  });
});

describe("Find a bill names a corrective leaving nothing of the meal a cancellation", () => {
  const customer = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Customer SL" };
  const typeOf = async (saleId: string) =>
    (await list()).rows.find((r) => r.transactionId === `sale:${saleId}`)?.type;
  const later = (minute: number) => `2026-10-15T12:${String(minute).padStart(2, "0")}:00.000Z`;

  it("types a whole credit of a receipt `cancellation` and a partial one `correction`", async () => {
    const cancelled = await invoice();
    const cancel = await invoice({ correctsSaleId: cancelled, total: -1210 });
    const corrected = await invoice();
    const partial = await invoice({ correctsSaleId: corrected, total: -1209 });
    expect(await typeOf(cancel)).toBe("cancellation");
    expect(await typeOf(partial)).toBe("correction");
  });

  it("keeps a partial correction `correction` and types the credit of what it left `cancellation`", async () => {
    const receipt = await invoice();
    const partial = await invoice({ correctsSaleId: receipt, total: -210, issuedAt: later(1) });
    const rest = await invoice({ correctsSaleId: receipt, total: -1000, issuedAt: later(2) });
    expect(await typeOf(partial)).toBe("correction");
    expect(await typeOf(rest)).toBe("cancellation");
  });

  it("types a whole credit of a replacement `cancellation`, reading what the replacement stands at", async () => {
    const original = await invoice();
    const replacement = await invoice({
      correctsSaleId: original,
      replacesOriginal: true,
      total: 300,
    });
    const cancel = await invoice({ correctsSaleId: replacement, total: -300 });
    expect(await typeOf(cancel)).toBe("cancellation");
  });

  describe("a receipt that took a €5.00 advance off its €18.00 Torte, stored at €13.00", () => {
    const bills = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
    async function receiptTakingAnAdvanceOff() {
      const billId = (await seatedWith(venue, TORTE)).tabId;
      await bills.advance(billId, "5.00");
      await bills.payRest(billId, "13.00");
      const receipt = brandSaleId(await bills.restId(billId));
      const [stored] = await inTx(venue, (tx) =>
        tx.select({ total: sales.total }).from(sales).where(eq(sales.id, receipt)),
      );
      expect(stored!.total).toBe(1300);
      return { billId, receipt };
    }

    it("types the till's Cancel (creditToZero, reversing the advance's line too) `cancellation`", async () => {
      const { receipt } = await receiptTakingAnAdvanceOff();
      const cancel = await inTx(venue, async (tx) => {
        const session = await loginWithPin(tx, {
          deviceId: venue.deviceId,
          personId: venue.adminId,
          pin: "1234",
        });
        return creditToZero(
          tx,
          { backend: venue.backend, clock: venue.clock },
          venue.cfg,
          { id: receipt, total: 1300 },
          { sessionId: session.id },
          { reason: "other", personId: venue.adminId, askedAt: venue.cfg.origin },
        );
      });
      const lines = await inTx(venue, (tx) =>
        tx
          .select({ advanceRole: saleLines.advanceRole })
          .from(saleLines)
          .where(eq(saleLines.saleId, cancel)),
      );
      expect(lines.map((l) => l.advanceRole)).toContain("deduction");
      expect(await typeOf(cancel)).toBe("cancellation");
    });

    it("types a corrective of minus its stored €13.00 leaving the advance's line alone, as File now files it, `correction`: €5.00 of the Torte is still sold", async () => {
      const { billId, receipt } = await receiptTakingAnAdvanceOff();
      await credit(venue, billId, "11.82", "-13.00");
      const [cancel] = await inTx(venue, (tx) =>
        tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, receipt)),
      );
      expect(await typeOf(cancel!.id)).toBe("correction");
    });

    it("types a corrective one cent short of its stored €13.00 `correction`", async () => {
      const { billId, receipt } = await receiptTakingAnAdvanceOff();
      await credit(venue, billId, "11.81", "-12.99");
      const [partial] = await inTx(venue, (tx) =>
        tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, receipt)),
      );
      expect(await typeOf(partial!.id)).toBe("correction");
    });
  });

  it("types a whole credit of a full invoice `full-cancellation`, named for its customer", async () => {
    const full = await invoice(customer);
    const cancel = await invoice({ ...customer, correctsSaleId: full, total: -1210 });
    const partial = await invoice({
      ...customer,
      correctsSaleId: await invoice(customer),
      total: -1,
    });
    const rows = (await list()).rows;
    expect(rows.find((r) => r.transactionId === `sale:${cancel}`)).toMatchObject({
      type: "full-cancellation",
      customerName: "Customer SL",
    });
    expect(await typeOf(partial)).toBe("full-correction");
  });

  /** Stores lines of `saleId`: a dish of `gross` cents, or, with an advance, what is taken off for it. */
  async function addLines(saleId: string, ...lines: [gross: number, advance?: string][]) {
    await inTx(venue, async (tx) => {
      for (const [index, [gross, advance]] of lines.entries())
        await tx.insert(saleLines).values({
          saleId,
          lineNo: index + 1,
          name: advance === undefined ? "Dish" : "Advance payment",
          descriptions: { [venue.cfg.locale]: "Line" },
          quantity: 1000,
          unitPrice: gross,
          vatRate: 1000,
          lineTotal: gross,
          lineGross: gross,
          ...(advance === undefined ? {} : { advanceRole: "deduction", deductsSaleId: advance }),
        });
    });
  }

  it("agrees with `cancelsWhatItCorrects`, which the till's ticket and give-back answer read, and with `correctiveNames`, which the returned invoices report reads, on every kind of sale", async () => {
    const receipt = await invoice();
    const cancel = await invoice({ correctsSaleId: receipt, total: -1210 });
    const partial = await invoice({ correctsSaleId: await invoice(), total: -1209 });
    const fullCancel = await invoice({
      ...customer,
      correctsSaleId: await invoice(customer),
      total: -1210,
    });
    const free = await invoice({ total: 0 });
    const replacement = await invoice({ correctsSaleId: free, replacesOriginal: true, total: 0 });
    const restated = await invoice({
      correctsSaleId: await invoice(),
      replacesOriginal: true,
      total: 300,
    });
    const restatedPart = await invoice({ correctsSaleId: restated, total: -100 });
    const restatedRest = await invoice({ correctsSaleId: restated, total: -200 });
    const swap = await seedReissuedReceipt(venue, await parked(venue, "Small beer"));
    const creditReplacement = await invoice({
      correctsSaleId: swap.credit.saleId,
      replacesOriginal: true,
      total: 0,
    });
    const advance = await invoice({ total: 1800 });
    const covered = await invoice({ total: 0 });
    await addLines(covered, [1000], [800], [-1800, advance]);
    const swapped = await invoice({ correctsSaleId: covered, total: 0 });
    await addLines(swapped, [-800], [800]);
    const dishOff = await invoice({ correctsSaleId: covered, total: 0 });
    await addLines(dishOff, [-800], [1800, advance], [-1000, advance]);
    const partCovered = await invoice({ total: 1300 });
    await addLines(partCovered, [1800], [-500, advance]);
    const refunded = await invoice({ correctsSaleId: partCovered, total: -1300 });
    await addLines(refunded, [-1300]);
    const ids = [
      receipt,
      cancel,
      partial,
      fullCancel,
      free,
      replacement,
      restated,
      restatedPart,
      restatedRest,
      swap.credit.saleId,
      creditReplacement,
      swapped,
      dishOff,
      refunded,
    ];
    const rows = (await list()).rows;
    const named = ids.map((id) => {
      const type = rows.find((r) => r.saleId === id)!.type;
      return [type, type === "cancellation" || type === "full-cancellation"];
    });
    const read = await inTx(venue, async (tx) => {
      const marks: boolean[] = [];
      for (const id of ids) marks.push(await cancelsWhatItCorrects(tx, id));
      return marks;
    });
    expect(ids.map((_id, index) => [named[index]![0], read[index]])).toEqual(named);
    expect(named.filter(([, cancels]) => cancels)).toHaveLength(3);
    const batch = await inTx(venue, (tx) =>
      cancellingIds(tx, [...ids, "00000000-0000-4000-8000-000000000099"]),
    );
    expect(batch).toEqual(new Set(ids.filter((_id, index) => read[index])));
    expect(await inTx(venue, (tx) => cancellingIds(tx, []))).toEqual(new Set());
    const mark: Record<string, string> = {
      "receipt-credit": "receiptCredit",
      replacement: "replacesOriginal",
      "full-replacement": "replacesOriginal",
      cancellation: "cancellation",
      "full-cancellation": "cancellation",
    };
    const names = await inTx(venue, (tx) =>
      correctiveNames(tx, [...ids, "00000000-0000-4000-8000-000000000099"]),
    );
    const expected = ids.flatMap((id, index) => {
      const name = mark[named[index]![0] as string];
      return name === undefined ? [] : [[id, name] as const];
    });
    expect(new Set(expected.map(([, name]) => name))).toEqual(
      new Set(["receiptCredit", "replacesOriginal", "cancellation"]),
    );
    expect(Object.fromEntries(names)).toEqual(Object.fromEntries(expected));
    expect(await inTx(venue, (tx) => correctiveNames(tx, []))).toEqual(new Map());
  });

  it.each([
    ["receipt", {}, "correction", "cancellation"],
    ["full invoice", customer, "full-correction", "full-cancellation"],
  ])(
    "names a correction of a %s issued again as it names the first, though the rest was given back since",
    async (_document, named, correction, cancellation) => {
      const correctsSaleId = await invoice(named);
      const correct = (total: number, repeatsSaleId?: string) =>
        invoice({ ...named, correctsSaleId, total, repeatsSaleId });
      const part = await correct(-1000);
      const rest = await correct(-210);
      const partAgain = await correct(0, part);
      const ids = [part, rest, partAgain, await correct(0, partAgain), await correct(0, rest)];
      const rows = (await list()).rows;
      expect(ids.map((id) => rows.find((row) => row.saleId === id)!.type)).toEqual([
        correction,
        cancellation,
        correction,
        correction,
        cancellation,
      ]);
      const cancels = ids.filter((_id, at) => at === 1 || at === 4);
      expect(await inTx(venue, (tx) => cancellingIds(tx, ids))).toEqual(new Set(cancels));
      const one = await inTx(venue, async (tx) => {
        const read: boolean[] = [];
        for (const id of ids) read.push(await cancelsWhatItCorrects(tx, id));
        return read;
      });
      expect(ids.filter((_id, at) => one[at])).toEqual(cancels);
    },
  );

  it("asks for both cancellations with corrective, and each by its own type", async () => {
    const cancel = await invoice({ correctsSaleId: await invoice(), total: -1210 });
    const fullCancel = await invoice({
      ...customer,
      correctsSaleId: await invoice(customer),
      total: -1210,
    });
    await invoice();
    const kinds = async (type: string) => new Set((await list({ type })).rows.map((r) => r.saleId));
    expect(await kinds("corrective")).toEqual(new Set([cancel, fullCancel]));
    expect(await kinds("cancellation")).toEqual(new Set([cancel]));
    expect(await kinds("full-cancellation")).toEqual(new Set([fullCancel]));
  });

  it("never attaches a bill's refund to a cancellation holding the bill's order (core never writes a corrective holding the bill's order, so this pins the exclusion only)", async () => {
    const order = await parked(venue, TORTE);
    const receipt = await invoice();
    const cancel = await invoice({
      workingOrderId: order,
      correctsSaleId: receipt,
      issuedAt: later(30),
      total: -1210,
    });
    const bp = randomUUID();
    await inTx(venue, (tx) =>
      tx.insert(billPayments).values({
        id: bp,
        workingOrderId: order,
        submissionId: randomUUID(),
        kind: "contribution",
        method: "card",
        tendered: null,
        applied: 400,
        tip: 0,
        fingerprint: "cancellation",
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        state: "received",
        createdAt: AT,
        receivedAt: AT,
      }),
    );
    const refund = await returned(receipt, {
      saleId: null,
      tenderId: null,
      billPaymentId: bp,
      tipAmount: 0,
    });
    expect(await typeOf(cancel)).toBe("cancellation");
    expect((await list()).rows.filter((r) => r.refundId === refund.id)).toEqual([]);
  });
});

describe("Find a bill marks a receipt or full invoice whose corrections leave nothing of its meal", () => {
  const customer = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Customer SL" };
  const unpaid = (values: Partial<typeof sales.$inferInsert> = {}) => invoice(values, false);
  const marked = async () =>
    new Set((await list()).rows.filter((r) => r.cancelled).map((r) => r.transactionId));

  it("lists settled receipts and full invoices under Paid, excluding cancellations and unpaid invoices", async () => {
    const receipt = await invoice();
    const full = await invoice(customer);
    await unpaid(customer);
    const cancelled = await invoice();
    await invoice({ correctsSaleId: cancelled, total: -1210 });
    const paid = await list({ type: "paid" });
    expect(paid.total).toBe(2);
    expect(new Set(paid.rows.map((r) => r.saleId))).toEqual(new Set([receipt, full]));
  });

  it("marks one cancelled unpaid, and not its cancellation, one corrected in part, one unpaid or a free one", async () => {
    const receipt = await unpaid();
    await invoice({ correctsSaleId: receipt, total: -1210 });
    await settle(receipt);
    const full = await unpaid(customer);
    await invoice({ ...customer, correctsSaleId: full, total: -210 });
    await invoice({ ...customer, correctsSaleId: full, total: -1000 });
    const part = await unpaid(customer);
    await invoice({ ...customer, correctsSaleId: part, total: -1209 });
    const owing = await unpaid(customer);
    const free = await invoice({ total: 0 });
    expect(await marked()).toEqual(new Set([`sale:${receipt}`, `sale:${full}`]));
    const cancelled = await list({ type: "cancelled" });
    expect(cancelled.total).toBe(2);
    expect(new Set(cancelled.rows.map((r) => r.saleId))).toEqual(new Set([receipt, full]));
    const rows = (await list()).rows;
    for (const id of [part, owing, free]) {
      const row = rows.find((r) => r.saleId === id);
      expect(row).toBeDefined();
      expect(row).not.toHaveProperty("cancelled");
    }
  });

  it("marks one replaced, then cancelled through its replacement, and not one only replaced", async () => {
    const receipt = await unpaid();
    const replacement = await invoice({ correctsSaleId: receipt, replacesOriginal: true });
    await invoice({ correctsSaleId: replacement, total: -1210 });
    await settle(receipt);
    const replaced = await unpaid(customer);
    await invoice({ ...customer, correctsSaleId: replaced, replacesOriginal: true });
    expect(await marked()).toEqual(new Set([`sale:${receipt}`]));
  });

  it("marks one paid and then wholly refunded, which keeps its way of paying, and not its refund's row", async () => {
    const receipt = await invoice();
    await invoice({ correctsSaleId: receipt, total: -1210 });
    const refund = await returned(receipt, { appliedAmount: 1210, tipAmount: 0 });
    expect(await marked()).toEqual(new Set([`sale:${receipt}`]));
    const rows = (await list()).rows;
    expect(rows.find((r) => r.transactionId === `sale:${receipt}`)?.methods).toEqual([
      { method: "cash", last4: null },
    ]);
    expect(rows.some((r) => r.refundId === refund.id)).toBe(true);
  });

  it("marks a receipt made a full invoice, and that full invoice, only once the full invoice is cancelled", async () => {
    const swap = await seedReissuedReceipt(venue, await parked(venue, "Small beer"));
    expect(await marked()).toEqual(new Set());
    await invoice({ ...customer, correctsSaleId: swap.fullInvoice.saleId, total: -900 });
    expect(await marked()).toEqual(
      new Set([`sale:${swap.receipt.saleId}`, `sale:${swap.fullInvoice.saleId}`]),
    );
  });
});

it("lists exactly the rows Paid, Cancelled, Corrective, Full invoices and Refund name in a venue holding every kind of row", async () => {
  const customer = { counterpartyTaxId: "B12345674", counterpartyLegalName: "Customer SL" };
  const unpaid = (values: Partial<typeof sales.$inferInsert> = {}) => invoice(values, false);
  const receipt = await invoice();
  const fullInvoice = await invoice(customer);
  const unpaidFullInvoice = await unpaid(customer);
  await unpaid();
  const refunded = await invoice();
  await returned(refunded);
  const partCorrected = await invoice();
  const correction = await invoice({ correctsSaleId: partCorrected, total: -210 });
  const partCorrectedFull = await invoice(customer);
  const fullCorrection = await invoice({
    ...customer,
    correctsSaleId: partCorrectedFull,
    total: -210,
  });
  const cancelled = await invoice();
  const cancellation = await invoice({ correctsSaleId: cancelled, total: -1210 });
  await returned(cancelled, { appliedAmount: 1210, tipAmount: 0 });
  const cancelledFull = await unpaid(customer);
  const fullCancellation = await invoice({
    ...customer,
    correctsSaleId: cancelledFull,
    total: -1210,
  });
  const replaced = await invoice();
  const replacement = await invoice({ correctsSaleId: replaced, replacesOriginal: true });
  const replacedFull = await invoice(customer);
  const fullReplacement = await invoice({
    ...customer,
    correctsSaleId: replacedFull,
    replacesOriginal: true,
  });
  const cancelledSinceReplaced = await invoice();
  const laterReplacement = await invoice({
    correctsSaleId: cancelledSinceReplaced,
    replacesOriginal: true,
  });
  const laterCancellation = await invoice({ correctsSaleId: laterReplacement, total: -1210 });
  const swap = await seedReissuedReceipt(venue, await parked(venue, "Small beer"));
  const creditReplacement = await invoice({
    correctsSaleId: swap.credit.saleId,
    replacesOriginal: true,
    total: -900,
  });
  const voidedOrder = await placedIssuedBill(venue, "Small beer");
  expect((await collect(venue, voidedOrder, "3.00")).status).toBe(200);
  await voidInvoice(venue, voidedOrder);
  const overpaid = await saleOf(await tippedAndOverpaid());

  const everything = (await list()).rows;
  expect(new Set(everything.map((row) => row.type))).toEqual(
    new Set([
      "sale",
      "full-invoice",
      "correction",
      "full-correction",
      "cancellation",
      "full-cancellation",
      "replacement",
      "full-replacement",
      "receipt-credit",
      "refund",
    ]),
  );
  expect((await list({ type: "overpaid" })).rows.map((row) => row.type).sort()).toEqual([
    "overpaid",
    "tip",
  ]);
  expect(everything.map((row) => row.saleId)).toContain(unpaidFullInvoice);

  const refundsListed = everything.filter((row) => row.type === "refund");
  expect((await list({ type: "refund" })).rows).toEqual(refundsListed);

  const expected = {
    paid: {
      receipt,
      fullInvoice,
      refunded,
      partCorrected,
      partCorrectedFull,
      replaced,
      replacedFull,
      reissued: swap.receipt.saleId,
      overpaid,
    },
    cancelled: { cancelled, cancelledFull, cancelledSinceReplaced },
    corrective: {
      correction,
      fullCorrection,
      cancellation,
      fullCancellation,
      replacement,
      fullReplacement,
      laterReplacement,
      laterCancellation,
      credit: swap.credit.saleId,
      creditReplacement,
    },
    "full-invoice": {
      fullInvoice,
      unpaidFullInvoice,
      partCorrectedFull,
      cancelledFull,
      replacedFull,
      reissue: swap.fullInvoice.saleId,
    },
  };
  for (const [type, ids] of Object.entries(expected)) {
    const { rows, total } = await list({ type });
    expect(rows.map((row) => row.transactionId).sort(), type).toEqual(
      Object.values(ids)
        .map((id) => `sale:${id}`)
        .sort(),
    );
    expect(total, type).toBe(rows.length);
  }
});

it("finds one kept tip across two payments without an invoice, within zone and search limits", async () => {
  const { tabId } = await seatedWith(venue, "Croquettes");
  const post = (route: string, body: Record<string, string>) =>
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${tabId}/${route}`, {
      submissionId: randomUUID(),
      ...body,
    });
  for (const amount of ["3.00", "2.00"]) {
    expect(
      await post("payments", {
        kind: "contribution",
        amount,
        ...(amount === "3.00"
          ? { method: "cash", tendered: amount }
          : { method: "card", entry: "manual" }),
        applied: amount,
        tip: "0.00",
      }),
    ).toMatchObject({ status: 200 });
  }
  expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 1)).toMatchObject({
    status: 200,
  });
  expect(await post("overpaid/keep-as-tip", { overpaid: "5.00" })).toMatchObject({ status: 200 });
  expect(await pressClose(venue, venue.cookie, tabId)).toMatchObject({ status: 200 });
  await inTx(venue, (tx) =>
    tx.update(payments).set({ cardLast4: "0091" }).where(eq(payments.workingOrderId, tabId)),
  );
  const type = "overpaid";
  expect.soft(await list({ type, q: "0091" })).toMatchObject({
    total: 1,
    rows: [
      {
        methods: [
          { method: "card", last4: "0091" },
          { method: "cash", last4: null },
        ],
      },
    ],
  });
  expect
    .soft(await list({ type, q: "€3.00" }))
    .toMatchObject({ total: 1, rows: [{ amountMatch: "payment" }] });
  const options = await inTx(venue, (tx) => readFindBillOptions(tx));
  expect.soft(options.transactionStaff.map((p) => p.id)).toContain(venue.operatorId);
  expect(
    (await inTx(venue, (tx) => readFindBillOptions(tx, () => sql`0`))).transactionStaff,
  ).toEqual([]);
  expect(await list({ type, q: "€5.00" })).toMatchObject({
    total: 1,
    rows: [
      {
        transactionId: `tip:${tabId}`,
        type: "tip",
        workingOrderId: tabId,
        saleId: null,
        invoiceNumber: null,
        amount: "5.00",
        amountMatch: "amount",
        staff: { name: expect.any(String) },
        scopeOrderIds: [tabId],
      },
    ],
  });
  expect(await list({ type, q: "€4.99" })).toMatchObject({ total: 0, rows: [] });
  expect(await list({ type, page: "1" })).toMatchObject({ total: 1, rows: [] });
  expect(
    await inTx(venue, (tx) =>
      readFindTransactions(tx, query({ type }), (id) => sql`${id} != ${tabId}`),
    ),
  ).toMatchObject({ total: 0, rows: [] });
  const paid = await inTx(venue, (tx) =>
    tx.select().from(billPayments).where(eq(billPayments.workingOrderId, tabId)),
  );
  const cash = paid.find((p) => p.method === "cash")!;
  const balance = await send(
    venue.app,
    venue.cookie,
    "GET",
    `/api/working-orders/${tabId}/payments`,
  );
  expect(balance.json).toMatchObject({
    total: "0.00",
    tips: "5.00",
    payments: expect.arrayContaining([
      expect.objectContaining({
        id: cash.id,
        refundable: { applied: "0.00", tip: "3.00" },
        refundNeeds: expect.objectContaining({ tipInCash: "sale.refund" }),
      }),
      expect.objectContaining({
        method: "card",
        entry: "manual",
        refundable: { applied: "0.00", tip: "2.00" },
      }),
    ]),
  });
  const giveCash = (override?: { personId: string; pin: string }) =>
    send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${tabId}/payments/${cash.id}/refunds`,
      {
        submissionId: randomUUID(),
        appliedAmount: "0.00",
        tipAmount: "3.00",
        reason: "Return part of tip",
        override,
      },
    );
  expect(await giveCash()).toMatchObject({
    status: 403,
    json: { code: "authorization.not_permitted", params: { permission: "sale.refund" } },
  });
  const result = await giveCash({ personId: venue.adminId, pin: "1234" });
  expect(result.json).toMatchObject({ refund: { state: "completed" } });
  expect((await list({ type })).rows[0]).toMatchObject({
    amount: "5.00",
    keptTips: expect.arrayContaining([
      expect.objectContaining({
        paymentId: cash.id,
        amount: "3.00",
        refundable: "0.00",
        keptAt: expect.any(String),
        keptBy: expect.any(String),
        refunds: [
          expect.objectContaining({
            amount: "3.00",
            method: "cash",
            by: expect.any(String),
            at: expect.any(String),
          }),
        ],
      }),
      expect.objectContaining({
        paymentId: paid.find((p) => p.method === "card")!.id,
        amount: "2.00",
        refundable: "2.00",
        refunds: [],
      }),
    ]),
  });
  await inTx(venue, (tx) =>
    tx.insert(billKeptTips).values({
      billPaymentId: cash.id,
      amount: 100,
      keptBy: venue.supervisorId,
      keptAt: "2025-01-01T12:00:00.000Z",
    }),
  );
  expect
    .soft((await inTx(venue, (tx) => readFindBillOptions(tx))).transactionStaff.map((p) => p.id))
    .toContain(venue.supervisorId);
  for (const staffId of [venue.supervisorId, venue.operatorId]) {
    expect
      .soft(await list({ type, staffId }))
      .toMatchObject({ total: 1, rows: [{ amount: "6.00" }] });
  }
  expect(await list({ type, staffId: venue.adminId })).toMatchObject({ total: 0 });
});

/** A closed bill with 7.00 kept as a tip and 3.00 overpaid since. */
async function tippedAndOverpaid() {
  const { partyId, tabId } = await seatedWith(venue, "Croquettes", "Octopus", "Small beer");
  const cancel = async (lineNo: number) =>
    expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, lineNo)).toMatchObject({
      status: 200,
    });
  await takeContribution(venue, tabId, "30.00");
  await inTx(venue, (tx) =>
    saveDraftForTest(tx, partyId, venue.operatorId, {
      billId: tabId,
      draftId: null,
      revision: 0,
      lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
    }),
  );
  await cancel(1);
  expect(
    await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${tabId}/overpaid/keep-as-tip`,
      { submissionId: randomUUID(), overpaid: "7.00" },
    ),
  ).toMatchObject({ status: 200 });
  await cancel(3);
  expect((await closeBillOnNextDay(venue, tabId)).outcome.kind).toBe("issued");
  return tabId;
}

it("lists a bill's kept tip and what it was overpaid since as two rows, and finds the tip alone by its amount", async () => {
  const tabId = await tippedAndOverpaid();

  const type = "overpaid";
  const { total, rows } = await list({ type });
  expect(total).toBe(2);
  expect(new Map(rows.map((row) => [row.transactionId, row.amount]))).toEqual(
    new Map([
      [`tip:${tabId}`, "7.00"],
      [`overpaid:${tabId}`, "3.00"],
    ]),
  );
  expect(await list({ type, zoneId: venue.zoneId })).toMatchObject({ total: 2 });
  expect(await list({ type, zoneId: venue.counterZone })).toMatchObject({ total: 0 });
  expect(await list({ type, q: "€7.00" })).toMatchObject({
    total: 1,
    rows: [{ transactionId: `tip:${tabId}`, amount: "7.00", amountMatch: "amount" }],
  });
});

it("finds a kept tip by who kept it and its amount together, and no other person's or amount's", async () => {
  const kept = async (amount: string, cookie: string) => {
    const { tabId } = await seatedWith(venue, "Croquettes");
    await takeContribution(venue, tabId, amount);
    expect(await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 1)).toMatchObject({
      status: 200,
    });
    const path = `/api/working-orders/${tabId}/overpaid/keep-as-tip`;
    const body = { submissionId: randomUUID(), overpaid: amount };
    expect(await send(venue.app, cookie, "POST", path, body)).toMatchObject({ status: 200 });
    expect(await pressClose(venue, cookie, tabId)).toMatchObject({ status: 200 });
    return `tip:${tabId}`;
  };
  const wanted = await kept("5.00", venue.supervisorTill);
  await kept("4.00", venue.supervisorTill);
  await kept("5.00", venue.cookie);

  const search = new URLSearchParams({
    preset: "any",
    type: "overpaid",
    staffId: venue.supervisorId,
    q: "€5.00",
  });
  expect(await send(venue.app, venue.cookie, "GET", `/api/transactions?${search}`)).toMatchObject({
    status: 200,
    json: { total: 1, rows: [{ transactionId: wanted, amount: "5.00", amountMatch: "amount" }] },
  });
});

it("lists overpaid money and kept tips under every mix of zone limit, staff, search and dates", async () => {
  await tippedAndOverpaid();
  const [first, last] = (await list({ type: "overpaid" })).rows;
  const days = { from: last!.issuedAt.slice(0, 10), to: first!.issuedAt.slice(0, 10) };
  for (const allowed of [undefined, [venue.zoneId, venue.counterZone], [venue.counterZone]]) {
    const inZones = allowed && ((id: SQL) => VENUE_SERVICE.orderInZones(id, allowed));
    const hidden = allowed?.length === 1;
    for (const staffId of [undefined, venue.operatorId, venue.adminId])
      for (const q of ["", String(first!.orderNumber), "€7.00", "€3.00"])
        for (const dates of [{ preset: "any" }, { preset: "custom", ...days }]) {
          const asked = query({ type: "overpaid", q, ...(staffId && { staffId }), ...dates });
          const { rows } = await inTx(venue, (tx) => readFindTransactions(tx, asked, inZones));
          const found = rows.map(({ amount }) => `€${amount}`).sort();
          const none = hidden || staffId === venue.adminId;
          const all = ["€3.00", "€7.00"].filter((amount) => !q.startsWith("€") || q === amount);
          expect.soft(found, JSON.stringify({ allowed, asked })).toEqual(none ? [] : all);
        }
    const { transactionStaff } = await inTx(venue, (tx) => readFindBillOptions(tx, inZones));
    expect(transactionStaff.some(({ id }) => id === venue.operatorId)).toBe(!hidden);
  }
});
