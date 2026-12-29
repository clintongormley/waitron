import { readOrderDetail } from "./orders-detail.js";
import { listOrdersTablePage } from "./orders-list.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { readHistoryNodes, tenders } from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { computeCategorySales, currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import { nodeId as brandNodeId } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { readAccountantInvoices } from "./accountant-export.js";
import { readFindBill, readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery } from "./find-bill-query.js";
import type { TransactionRow } from "./find-bill-types.js";
import {
  adminTillCookie,
  makeFullInvoice,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { LIGHTHOUSE, moveTo } from "./testing/moved-deferred-invoice.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import { parkOrder } from "./working-order-open.js";

// The A1885 Route A plan's Task 5b: what Find a bill and the reports read once a correction of the
// table's ticket gave money back from the deposit's payment (§1's example).
let advanceVenue: AdvanceVenue;
let counter: ZoneOffers;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    counter = await inTx(advanceVenue.venue, (tx) => offerProducts(tx, { zone: "counter" }));
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    await inTx(advanceVenue.venue, async (tx) => {
      adminCookie = await adminTillCookie(tx, advanceVenue.venue);
      await setReceiptContact(tx, "dining@example.test");
    });
  },
});

const venue = () => advanceVenue.venue;
const {
  seated,
  exampleTable,
  advance,
  advancesOf,
  cash,
  depositCardRefund,
  payRest,
  restId,
  giveBack,
  numberOf,
  correctivesAgainst,
} = advanceBills(() => advanceVenue);

async function read(path: string) {
  const answer = await send(venue().app, venue().cookie, "GET", path);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json;
}

/** A counter order of the named dishes, placed and its dishes sent: Find a bill's Bills tab lists
 * it once paid until it is handed over, which a seated party's settled bill never is. */
async function placedAtCounter(...names: string[]): Promise<string> {
  const id = randomUUID();
  const lines = await inTx(venue(), async (tx) => {
    const picked = [];
    for (const name of names) {
      const [product] = await tx.all<{ id: string }>(
        sql`select id from products where name = ${name}`,
      );
      picked.push({ menuItemId: counter.offerFor(product!.id), quantity: "1" });
    }
    return picked;
  });
  await parkOrder({ db: venue().db }, venue().cfg, {
    id,
    lines,
    zoneId: counter.zoneId,
    operatorId: venue().operatorId,
  });
  await placeOrder(
    {
      admission: testTradingAdmission(),
      db: venue().db,
      backend: venue().backend,
      clock: venue().clock,
    },
    venue().cfg,
    id,
    venue().operatorId,
  );
  return id;
}

/** The transactions Find a bill lists today for `saleIds`, as number, type and amount. */
async function listedFor(...saleIds: string[]) {
  const page = (await read("/api/transactions")) as { rows: TransactionRow[] };
  return page.rows
    .filter((row) => {
      if (row.saleId === null) throw new Error("Expected an invoiced transaction");
      return saleIds.includes(row.saleId);
    })
    .map((row) => [row.invoiceNumber, row.type, row.amount])
    .sort();
}

/** Category sales' gross and its payments-on-account row's, in cents, over the days around today. */
function categoryFigures() {
  return inTx(venue(), async (tx) => {
    const nodeId = brandNodeId(venue().cfg.nodeId);
    const clock = await resolveVenueClock(tx, nodeId);
    const day = new Date(`${currentBusinessDay(clock)}T00:00:00Z`);
    const shifted = (days: number) =>
      new Date(day.getTime() + days * 86_400_000).toISOString().slice(0, 10);
    const report = await computeCategorySales(tx, {
      nodeIds: await readHistoryNodes(tx, nodeId),
      fromBusinessDay: shifted(-1),
      toBusinessDay: shifted(1),
      timeZone: clock.timeZone,
      dayCutover: clock.dayCutover,
      cutoverChanges: clock.cutoverChanges,
      mode: "at_time_of_sale",
    });
    const cents = (gross: string | undefined) => Math.round(Number(gross ?? "0") * 100);
    return {
      gross: cents(report.gross),
      paymentsOnAccount: cents(
        report.tree.find((row) => row.kind === "payments_on_account")?.gross,
      ),
    };
  });
}

/** §1's table at the counter: the four dishes, the €22.00 deposit and €49.50 paid; the bill, the
 * deposit and the table's ticket. */
async function exampleAtCounter() {
  const billId = await placedAtCounter("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const advanceId = await advance(billId, "22.00");
  await payRest(billId, "49.50");
  return { billId, advanceId, saleId: await restId(billId) };
}

describe("Find a bill's Bills tab after Give money back, with and without a deposit", () => {
  const cases: [string, () => Promise<string>, [string, string, string]][] = [
    [
      "no deposit, €10.00 back",
      async () => {
        const billId = await placedAtCounter("Burger", "Salad");
        await payRest(billId, "27.50");
        await giveBack(await restId(billId), "10.00");
        return billId;
      },
      ["27.50", "17.50", "0.00"],
    ],
    [
      "a deposit, €10.00 back from the ticket's own money",
      async () => {
        const { billId, saleId } = await exampleAtCounter();
        await giveBack(saleId, "10.00");
        return billId;
      },
      ["71.50", "61.50", "0.00"],
    ],
    [
      "a deposit, all €49.50 of the ticket's own money back",
      async () => {
        const { billId, saleId } = await exampleAtCounter();
        await giveBack(saleId, "49.50");
        return billId;
      },
      ["71.50", "22.00", "0.00"],
    ],
    [
      "the ticket made a full invoice, €10.00 back",
      async () => {
        const { billId, saleId } = await exampleAtCounter();
        const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);
        await giveBack(invoiceSaleId, "10.00", "cash", adminCookie);
        return billId;
      },
      ["71.50", "61.50", "0.00"],
    ],
    [
      "the ticket made a full invoice, €55.00 back",
      async () => {
        const { billId, saleId } = await exampleAtCounter();
        const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);
        await giveBack(invoiceSaleId, "55.00", "cash", adminCookie);
        return billId;
      },
      ["71.50", "16.50", "0.00"],
    ],
    [
      "§1's example, €55.00 back",
      async () => {
        const { billId, saleId } = await exampleAtCounter();
        await giveBack(saleId, "55.00");
        return billId;
      },
      ["71.50", "16.50", "0.00"],
    ],
    [
      "€49.50 back, then €5.50",
      async () => {
        const { billId, saleId } = await exampleAtCounter();
        await giveBack(saleId, "49.50");
        await giveBack(saleId, "5.50");
        return billId;
      },
      ["71.50", "16.50", "0.00"],
    ],
    [
      "€10.00 back, then €45.00",
      async () => {
        const { billId, saleId } = await exampleAtCounter();
        await giveBack(saleId, "10.00");
        await giveBack(saleId, "45.00");
        return billId;
      },
      ["71.50", "16.50", "0.00"],
    ],
    [
      "a €100.00 deposit on €120.00, the ticket made a full invoice, €30.00 back",
      async () => {
        const billId = await placedAtCounter("Tasting menu");
        await advance(billId, "100.00");
        await payRest(billId, "20.00");
        const { invoiceSaleId } = await makeFullInvoice(
          venue().app,
          adminCookie,
          await restId(billId),
        );
        await giveBack(invoiceSaleId, "30.00", "cash", adminCookie);
        return billId;
      },
      ["120.00", "90.00", "0.00"],
    ],
  ];

  it.each(cases)("%s: total, paid and still owed", async (_, made, figures) => {
    const billId = await made();

    const row = await inTx(venue(), (tx) => readFindBill(tx, billId));
    const balance = await inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() }));
    expect([row.total, row.paid, row.stillOwed]).toEqual(figures);
    expect(balance.received).toBe(figures[1]);
    const page = await inTx(venue(), (tx) =>
      listOrdersTablePage(
        tx,
        { status: "all", scope: "all", dates: "any", credited: false, limit: 50, ids: [billId] },
        { page: 0, sortKey: "total", sortDirection: "ascending" },
      ),
    );
    const detail = await inTx(venue(), (tx) => readOrderDetail(tx, billId, "all", false));
    const original = detail.invoices[0]!;
    const corrections = detail.invoices.filter((invoice) => invoice.kind === "corrective");
    expect(corrections.length).toBeGreaterThan(0);
    for (const invoice of corrections) expect(invoice.givenBack).toBe(true);
    expect(page.rows[0]!.credited).toBe("in_part");
    const invoiceSum = [original, ...corrections].reduce(
      (sum, invoice) => sum + Math.round(Number(invoice.orderAmount ?? invoice.total) * 100),
      0,
    );
    expect(invoiceSum).toBe(Math.round(Number(page.rows[0]!.total) * 100));
    expect(original.orderAmount ?? original.total).toBe(figures[0]);
    expect([page.rows[0]!.total, balance.total]).toEqual([figures[1], figures[1]]);
  });
});

/** The payments the paper of `saleId` lists, as method, amount and the refunds listed under each,
 * and its total. */
async function paperPayments(saleId: string) {
  const ticket = (await read(`/api/transactions/${saleId}/receipt`)) as {
    total: string;
    payments?: { method: string; amount: string; refunds: { amount: string }[] }[];
  };
  return {
    total: ticket.total,
    payments: (ticket.payments ?? []).map((line) => [
      line.method,
      line.amount,
      line.refunds.map((refund) => refund.amount),
    ]),
  };
}

/** What the payments `paper` lists add up to. */
function paidOn(paper: Awaited<ReturnType<typeof paperPayments>>): string {
  const cents = paper.payments.reduce(
    (sum, [, amount]) => sum + Math.round(Number(amount) * 100),
    0,
  );
  return (cents / 100).toFixed(2);
}

describe("a full invoice made from the table's ticket after Give money back", () => {
  it("after €55.00 back, it lists the money kept from the deposit's payment, €16.50 of €22.00 with the €5.50 given back, as it lists the ticket's own", async () => {
    const { saleId } = await exampleTable("cash");
    await giveBack(saleId, "55.00");

    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);

    expect(await paperPayments(invoiceSaleId)).toEqual({
      total: "16.50",
      payments: [["cash", "16.50", ["5.50"]]],
    });
  });

  it("moved to another customer after €55.00 back on it, the new invoice lists the €16.50 kept from the deposit's payment and the one it left keeps its €49.50", async () => {
    const { saleId } = await exampleTable("cash");
    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);
    await giveBack(invoiceSaleId, "55.00", "cash", adminCookie);

    const movedId = await moveTo({ venue: venue() }, invoiceSaleId);

    expect(await paperPayments(movedId)).toEqual({
      total: "16.50",
      payments: [["cash", "16.50", ["5.50"]]],
    });
    expect(await paperPayments(invoiceSaleId)).toEqual({
      total: "49.50",
      payments: [["cash", "49.50", []]],
    });
  });

  it("the accountant's list says an invoice takes off the deposit only while its own lines do", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    const { invoiceSaleId: made } = await makeFullInvoice(venue().app, adminCookie, saleId);
    await giveBack(made, "55.00", "cash", adminCookie);
    const moved = await moveTo({ venue: venue() }, made);
    const again = await moveTo({ venue: venue() }, moved, { ...LIGHTHOUSE, taxId: "B65410011" });

    const saleIds = [saleId, made, moved, again];
    const rows = await inTx(venue(), (tx) => readAccountantInvoices(tx, { saleIds }));
    const note = [await numberOf(advanceId)];
    expect(saleIds.map((id) => rows.find((row) => row.id === id)!.takesOff)).toEqual([
      note,
      note,
      undefined,
      undefined,
    ]);
  });

  it("reads the refunds it lists from the ticket's corrections by index, never through every refund", async () => {
    const { saleId } = await exampleTable("cash");
    await giveBack(saleId, "55.00");
    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);

    const texts: string[] = [];
    const prepare = DatabaseSync.prototype.prepare;
    const spy = vi.spyOn(DatabaseSync.prototype, "prepare").mockImplementation(function (
      this: DatabaseSync,
      text,
    ) {
      if (text.includes('"invoice_correction_refunds"')) texts.push(text);
      return prepare.call(this, text);
    });
    try {
      await read(`/api/transactions/${invoiceSaleId}/receipt`);
    } finally {
      spy.mockRestore();
    }
    const plans = texts.map((text) =>
      venue()
        .db.all<{ detail: string }>(sql.raw(`explain query plan ${text}`))
        .map(({ detail }) => detail)
        .join("\n"),
    );
    expect(
      plans.filter((plan) =>
        /SEARCH invoice_corrections USING INDEX invoice_corrections_submission_key \(original_sale_id=\?\)/.test(
          plan,
        ),
      ),
    ).toHaveLength(1);
    for (const plan of plans) {
      expect(plan).not.toMatch(/refunds_recovery_idx|SCAN (refunds|invoice_correction_refunds)\b/);
    }
  });

  it("two deposits, €10.00 and €12.00, both backed out by €55.00 back: it lists each deposit's payment, the €5.50 given back from the first, adding up to its €16.50", async () => {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    await advance(billId, "10.00");
    await advance(billId, "12.00");
    await payRest(billId, "49.50");
    const saleId = await restId(billId);
    await giveBack(saleId, "55.00");

    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);

    const paper = await paperPayments(invoiceSaleId);
    expect(paper).toEqual({
      total: "16.50",
      payments: [
        ["cash", "4.50", ["5.50"]],
        ["cash", "12.00", []],
      ],
    });
    expect(paidOn(paper)).toBe(paper.total);
  });

  it("a deposit given €5.00 back on its own ticket before the table took its €17.00 off, then €55.00 back on the table: it lists the €16.50 its payment kept, adding up to its total", async () => {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId = await advance(billId, "22.00");
    await giveBack(advanceId, "5.00");
    await payRest(billId, "54.50");
    const saleId = await restId(billId);
    await giveBack(saleId, "55.00");

    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);

    const paper = await paperPayments(invoiceSaleId);
    expect(paper).toEqual({
      total: "16.50",
      payments: [["cash", "16.50", ["5.00", "0.50"]]],
    });
    expect(paidOn(paper)).toBe(paper.total);
  });

  it("a deposit made a full invoice and given €5.00 back on it before the table took its €17.00 off, then €55.00 back on the table: it lists the €16.50 its payment kept, adding up to its total", async () => {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const advanceId = await advance(billId, "22.00");
    const deposit = await makeFullInvoice(venue().app, adminCookie, advanceId);
    await giveBack(deposit.invoiceSaleId, "5.00", "cash", adminCookie);
    await payRest(billId, "54.50");
    const saleId = await restId(billId);
    await giveBack(saleId, "55.00");

    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);

    const paper = await paperPayments(invoiceSaleId);
    expect(paper).toEqual({
      total: "16.50",
      payments: [["cash", "16.50", ["5.00", "0.50"]]],
    });
    expect(paidOn(paper)).toBe(paper.total);
  });

  it("a €22.00 card deposit with a €2.00 tip, the tip given back alone on the deposit's own ticket, then €55.00 back on the table: it lists that tip's refund under the deposit's payment", async () => {
    const billId = await seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const paid = await cash(billId, "22.00", {
      ownReceipt: true,
      method: "card",
      entry: "manual",
      tendered: undefined,
      addedTip: "2.00",
      tip: "2.00",
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [advanceId] = await advancesOf(billId);
    const [tender] = await inTx(venue(), (tx) =>
      tx.select({ id: tenders.id }).from(tenders).where(eq(tenders.saleId, advanceId!)),
    );
    const tipBack = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/transactions/${advanceId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: tender!.id,
        appliedAmount: "0.00",
        tipAmount: "2.00",
        reason: "Tip keyed by mistake",
        manualConfirmed: true,
        override: { personId: venue().adminId, pin: "1234" },
      },
    );
    expect(tipBack.status, JSON.stringify(tipBack.json)).toBe(200);
    await payRest(billId, "49.50");
    const saleId = await restId(billId);
    await giveBack(saleId, "55.00");
    await depositCardRefund(saleId, advanceId!, "5.50");

    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);

    const paper = await paperPayments(invoiceSaleId);
    expect(paper).toEqual({
      total: "16.50",
      payments: [["card", "16.50", ["0.00", "5.50"]]],
    });
    expect(paidOn(paper)).toBe(paper.total);
  });

  it("after €10.00 back from the ticket's own money, it lists the ticket's payment and not the deposit's, which it still takes off", async () => {
    const { saleId } = await exampleTable("cash");
    await giveBack(saleId, "10.00");

    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);

    expect(await paperPayments(invoiceSaleId)).toEqual({
      total: "39.50",
      payments: [["cash", "39.50", ["10.00"]]],
    });
  });
});

describe("§1's example, €55.00 given back on the table's ticket", () => {
  it("Find a bill's Bills tab lists the deposit under the table's ticket only, never as a row of its own", async () => {
    const { billId, advanceId, saleId } = await exampleAtCounter();
    await giveBack(saleId, "55.00");

    const listed = await inTx(venue(), async (tx) => {
      const rows = [];
      for (let page = 0; ; page++) {
        const found = await readFindBills(
          tx,
          parseBillsQuery(new URLSearchParams({ page: String(page) })),
        );
        rows.push(...found.rows);
        if (found.rows.length < found.pageSize) return rows;
      }
    });
    expect(
      listed.filter((row) => row.saleId === advanceId || row.workingOrderId === billId),
    ).toEqual([expect.objectContaining({ workingOrderId: billId, saleId, paid: "16.50" })]);
  });

  it("Find a bill reads the money given back on a bill's ticket from the ticket's corrections by index, never through every refund", async () => {
    const { billId, saleId } = await exampleAtCounter();
    await giveBack(saleId, "55.00");

    const plans = await inTx(venue(), async (tx) => {
      const execute = vi.spyOn(tx, "execute");
      let statements: unknown[];
      try {
        await readFindBill(tx, billId);
        await readFindBills(tx, parseBillsQuery(new URLSearchParams()));
        statements = execute.mock.calls.map(([statement]) => statement);
      } finally {
        execute.mockRestore();
      }
      const found: string[] = [];
      for (const statement of statements) {
        if (typeof statement === "string") continue;
        const { rows } = await tx.execute<{ detail: string }>(sql`explain query plan ${statement}`);
        const plan = rows.map(({ detail }) => detail).join("\n");
        if (plan.includes("invoice_correction_refunds")) found.push(plan);
      }
      return found;
    });
    expect(plans).toHaveLength(3);
    for (const plan of plans) {
      expect(plan).toMatch(
        /SEARCH ic USING INDEX invoice_corrections_submission_key \(original_sale_id=\?\)/,
      );
      expect(plan).not.toMatch(/SEARCH tr USING INDEX refunds_recovery_idx/);
      expect(plan).not.toMatch(/SCAN (tr|icr|ic)\b/);
    }
  });

  it("Find a bill's Transactions tab lists the €5.50 given back from the deposit's payment under the table's ticket, beside its €49.50", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    await giveBack(saleId, "55.00");

    const rows = await listedFor(saleId, advanceId);
    const table = await numberOf(saleId);
    expect(rows.filter(([, type]) => type === "refund")).toEqual([
      [table, "refund", "-49.50"],
      [table, "refund", "-5.50"],
    ]);
  });

  it("the table's ticket made a full invoice first: Find a bill lists both refunds of €55.00 back on it under the ticket it was made from, as it lists the ticket's own", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    const { invoiceSaleId } = await makeFullInvoice(venue().app, adminCookie, saleId);
    await giveBack(invoiceSaleId, "55.00", "cash", adminCookie);

    const rows = await listedFor(saleId, advanceId, invoiceSaleId);
    const table = await numberOf(saleId);
    expect(rows.filter(([, type]) => type === "refund")).toEqual([
      [table, "refund", "-49.50"],
      [table, "refund", "-5.50"],
    ]);
  });

  it("Find a bill on the deposit still says it was taken off by the table's ticket, and lists the deposit and its credit to zero", async () => {
    const { saleId, advanceId } = await exampleTable("cash");
    await giveBack(saleId, "55.00");
    const [credit] = await correctivesAgainst(advanceId);

    const receipt = await read(`/api/transactions/${advanceId}/receipt`);
    expect({
      takenOffBy: receipt.takenOffBy,
      listed: await listedFor(advanceId, credit!.id),
    }).toEqual({
      takenOffBy: { saleId, invoiceNumber: await numberOf(saleId) },
      listed: [
        [await numberOf(advanceId), "sale", "22.00"],
        [await numberOf(credit!.id), "cancellation", "-22.00"],
      ],
    });
  });

  it("category sales count the dishes kept, €16.50, and the deposit, its deduction and their correctives net to nothing", async () => {
    const before = await categoryFigures();
    const { saleId } = await exampleTable("cash");
    await giveBack(saleId, "55.00");

    const after = await categoryFigures();
    expect({
      gross: after.gross - before.gross,
      paymentsOnAccount: after.paymentsOnAccount - before.paymentsOnAccount,
    }).toEqual({ gross: 1650, paymentsOnAccount: 0 });
  });
});
