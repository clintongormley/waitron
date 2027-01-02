import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { LEFT_WITHOUT_PAYING_REASON } from "@waitron/adjustments";
import { hashPin, deactivatePerson, loginWithPin } from "@waitron/identity";
import {
  invoiceSeries,
  orderEvents,
  printJobs,
  readLiveSeriesIdTx,
  readVenueClock,
  sales,
  taxpayer,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import { receiptLabelsFor } from "@waitron/country-packs";
import { recordCorrection, recordSale } from "@waitron/core";
import { and, eq } from "drizzle-orm";
import { addDay, businessDayAt, seriesId as brandSeriesId } from "@waitron/shared";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode } from "@waitron/db/testing/seed.js";
import { bookings } from "@waitron/bookings";
import { guestOf } from "./testing/customer-search.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { mergeBills } from "./testing/bill-action-fixture.js";
import { inTx, partyRevisionOf, seatedWith, send } from "./testing/bill-venue.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { reopenBill } from "./bill-reopen.js";
import { mountOrdersApi } from "./orders-api.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import {
  billlessSale,
  collect,
  credit,
  departed,
  parked,
  parkedBy,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";

let venue: OrderVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
  },
});

const get = async (cookie: string, path: string) => {
  const answer = await send(venue.orders, cookie, "GET", `/management-api/orders${path}`);
  const body = answer.json as {
    rows?: unknown[];
    total?: number;
    page?: number;
    pageSize?: number;
  };
  if (answer.status === 200 && body.rows && body.total !== undefined) {
    const rows = [...body.rows];
    for (let page = 1; page * body.pageSize! < body.total; page++) {
      const next = await send(
        venue.orders,
        cookie,
        "GET",
        `/management-api/orders${path}${path.includes("?") ? "&" : "?"}page=${page}`,
      );
      expect(next.status).toBe(200);
      rows.push(...(next.json as { rows: unknown[] }).rows);
    }
    expect(rows).toHaveLength(body.total);
    body.rows = rows;
  }
  return answer;
};

describe("Orders routes", () => {
  it("requires a dashboard session and accepts staff and supervisor sessions", async () => {
    expect(await get("", "?anyDate=true")).toMatchObject({
      status: 401,
      json: { code: "management_session.required" },
    });
    expect((await get(venue.staffDashboard, "?anyDate=true")).status).toBe(200);
    expect((await get(venue.supervisorDashboard, "?anyDate=true")).status).toBe(200);
  });

  it("lists active receipt printers for a staff dashboard reprint", async () => {
    expect(await get("", "/printers")).toMatchObject({ status: 401 });
    const answer = await get(venue.staffDashboard, "/printers");
    expect(answer).toMatchObject({ status: 200 });
    expect(answer.json).toEqual(
      expect.arrayContaining([{ id: venue.printerId, name: "Receipt printer" }]),
    );
  });

  it("shows staff unfinished bills at any date and finished bills only from today's business day", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T12:00:00.000Z"));
    let oldPaid: string;
    let oldOpen: string;
    try {
      oldPaid = await placedIssuedBill(venue, "Small beer");
      expect((await collect(venue, oldPaid, "3.00")).status).toBe(200);
      oldOpen = await parked(venue, "Small beer");
    } finally {
      vi.useRealTimers();
    }
    const open = await parked(venue, "Small beer");
    const waiting = await placedIssuedBill(venue, "Small beer");
    const left = (await departed(venue, "Small beer")).tabId;
    const paid = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, paid, "3.00")).status).toBe(200);
    const cancelled = await placedIssuedBill(venue, "Small beer");
    expect(
      (await cancelBillOnTill({ ...venue, cookie: venue.supervisorTill }, cancelled)).status,
    ).toBe(200);
    const sale = await billlessSale(venue);

    const staff = await get(venue.staffDashboard, "?anyDate=true");
    const manager = await get(venue.supervisorDashboard, "?anyDate=true");
    expect(staff.status).toBe(200);
    expect(manager.status).toBe(200);
    const staffIds = (staff.json as { rows: { id: string }[] }).rows.map((row) => row.id);
    const managerIds = (manager.json as { rows: { id: string }[] }).rows.map((row) => row.id);
    expect(staffIds).toEqual(
      expect.arrayContaining([open, oldOpen, waiting, left, paid, cancelled]),
    );
    expect(staffIds).not.toEqual(expect.arrayContaining([oldPaid, sale]));
    expect(staffIds).not.toContain(oldPaid);
    expect(staffIds).not.toContain(sale);
    expect(managerIds).toEqual(
      expect.arrayContaining([open, oldOpen, waiting, left, paid, oldPaid, cancelled, sale]),
    );
    expect(await get(venue.staffDashboard, `/${oldPaid}`)).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found" },
    });
    expect((await get(venue.staffDashboard, `/${paid}`)).status).toBe(200);
    expect(await get("", `/${paid}/money`)).toMatchObject({
      status: 401,
      json: { code: "management_session.required" },
    });
    expect(await get(venue.staffDashboard, `/${oldPaid}/money`)).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found" },
    });
    for (const [action, fields] of [
      [`refunds/${randomUUID()}/resolve`, {}],
      ["overpaid/keep-as-tip", { overpaid: "1.00" }],
      [
        `payments/${randomUUID()}/refunds`,
        {
          overpaid: true,
          appliedAmount: "1.00",
          tipAmount: "0.00",
          reason: "Excess payment",
        },
      ],
    ] as const) {
      expect(
        await send(
          venue.orders,
          venue.staffDashboard,
          "POST",
          `/management-api/orders/${oldPaid}/${action}`,
          { submissionId: randomUUID(), ...fields },
        ),
      ).toMatchObject({ status: 404, json: { code: "working_order.not_found" } });
    }
    for (const [cookie, id] of [
      [venue.staffDashboard, paid],
      [venue.supervisorDashboard, oldPaid],
    ] as const) {
      expect(await get(cookie, `/${id}/money`)).toMatchObject({
        status: 200,
        json: { workingOrderId: id, status: "settled", received: "3.00", outstanding: "0.00" },
      });
    }
    expect((await get(venue.supervisorDashboard, `/${paid}`)).status).toBe(200);
    expect(await get(venue.staffDashboard, `/${sale}`)).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found" },
    });
    expect((await get(venue.supervisorDashboard, `/${sale}`)).status).toBe(200);
    const staffPaid = await get(venue.staffDashboard, "?status=paid&anyDate=true");
    expect(staffPaid.status).toBe(200);
    expect((staffPaid.json as { rows: { id: string }[] }).rows.map((row) => row.id)).toContain(
      paid,
    );
    expect((staffPaid.json as { rows: { id: string }[] }).rows.map((row) => row.id)).not.toContain(
      oldPaid,
    );
    expect((staffPaid.json as { rows: { id: string }[] }).rows.map((row) => row.id)).not.toContain(
      cancelled,
    );
    const staffVoided = await get(venue.staffDashboard, "?status=voided&anyDate=true");
    expect(staffVoided.status).toBe(200);
    expect((staffVoided.json as { rows: { id: string }[] }).rows.map((row) => row.id)).toContain(
      cancelled,
    );
    expect((await get(venue.staffDashboard, "?status=unpaid&anyDate=true")).status).toBe(200);
    expect((await get(venue.staffDashboard, "/staff")).status).toBe(200);
  });

  it.each([
    ["status=bogus", "status"],
    ["from=2026-02-30&to=2026-03-01", "from"],
    ["from=2026-03-02&to=2026-03-01", "range"],
    ["from=2026-03-01", "to"],
    ["anyDate=true&from=2026-03-01&to=2026-03-01", "anyDate"],
    ["anyDate=yes", "anyDate"],
    ["credited=1", "credited"],
    ["closedByBox=1", "closedByBox"],
    ["staff=nobody", "staff"],
    [`table=${"x".repeat(101)}`, "table"],
    [`q=${"x".repeat(101)}`, "q"],
    [`counterLabel=${"x".repeat(101)}`, "counterLabel"],
    ["limit=0", "limit"],
    ["limit=201", "limit"],
    ["after=2026-03-01_x", "after"],
    [`q=zorro&after=2026-03-01T00:00:00.000Z_${randomUUID()}`, "after"],
    [`after=5_2026-03-01T00:00:00.000Z_${randomUUID()}`, "after"],
    [`q=12&after=5_2026-03-01T00:00:00.000Z_${randomUUID()}`, "after"],
    [`q=zorro&after=${"1".repeat(17)}_2026-03-01T00:00:00.000Z_${randomUUID()}`, "after"],
  ])("refuses %s beside %s", async (query, field) => {
    expect(await get(venue.supervisorDashboard, `?${query}`)).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field } },
    });
  });

  it("lists the bills the box closed, from the last night that ended when no dates are given", async () => {
    const bill = await placedIssuedBill(venue, "Small beer");
    const now = new Date();
    const closed = (earlier: number, name: string) => ({
      kind: "bill.closed" as const,
      at: new Date(now.getTime() - earlier).toISOString(),
      fromOrderId: bill,
      detail: { source: "business_day_close", takenOff: [{ name }] },
    });
    await venue.db.insert(orderEvents).values([closed(1, "Torte"), closed(0, "Hake")]);
    const today = businessDayAt(await inTx(venue, readVenueClock), now);
    const night = addDay(today, -1);
    const of = async (query: string) => (await get(venue.supervisorDashboard, query)).json;

    expect(await of("?closedByBox=true")).toMatchObject({
      ...{ from: night, to: night, total: 1, rows: [{ id: bill }] },
    });
    expect(await of(`?closedByBox=true&from=${today}&to=${today}`)).toMatchObject({ total: 0 });
    expect(await of("")).toMatchObject({ from: today, to: today });
    expect(await of(`/${bill}`)).toMatchObject({
      takenOffByBox: [{ dishes: [{ name: "Torte" }, { name: "Hake" }] }],
    });
  });

  it("returns ranked matches and their total through the table page route", async () => {
    for (const name of ["Quimera", "Quimera Sur"]) {
      const party = await seatedWith(venue);
      const named = await send(
        venue.app,
        venue.cookie,
        "PUT",
        `/api/parties/${party.partyId}/name`,
        { name, expectedPartyRevision: party.revision },
      );
      expect(named.status).toBe(200);
    }
    const first = await get(venue.supervisorDashboard, "?anyDate=true&q=quimera");
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ total: 2, page: 0, pageSize: 50 });
    expect(
      (first.json as { rows: { partyName: string }[] }).rows.map((row) => row.partyName),
    ).toEqual(["Quimera", "Quimera Sur"]);
  });

  it("keeps a search's trailing space, measures it trimmed, and treats spaces alone as no search", async () => {
    const tabs: Record<string, string> = {};
    for (const name of ["Gin", "Ginger Club"]) {
      const party = await seatedWith(venue);
      const named = await send(
        venue.app,
        venue.cookie,
        "PUT",
        `/api/parties/${party.partyId}/name`,
        { name, expectedPartyRevision: party.revision },
      );
      expect(named.status).toBe(200);
      tabs[name] = party.tabId;
    }
    const ids = async (query: string) => {
      const answer = (await get(venue.supervisorDashboard, `?anyDate=true&${query}`)) as {
        status: number;
        json: { rows: { id: string }[] };
      };
      expect(answer.status).toBe(200);
      return answer.json.rows.map((row) => row.id);
    };
    const finished = await ids("q=gin%20");
    expect(finished).toContain(tabs.Gin);
    expect(finished).not.toContain(tabs["Ginger Club"]);
    expect(await ids("q=gin")).toEqual(expect.arrayContaining([tabs.Gin, tabs["Ginger Club"]]));
    expect(await ids("q=%20%20")).toEqual(await ids(""));
    expect(await ids(`q=${"x".repeat(100)}%20%20`)).toEqual([]);
  });

  it("accepts a table filter of 100 characters, measured trimmed", async () => {
    expect(
      await get(venue.supervisorDashboard, `?anyDate=true&table=${"x".repeat(100)}%20%20`),
    ).toMatchObject({ status: 200, json: { rows: [] } });
  });

  it("answers not found for malformed and unknown ids", async () => {
    for (const id of ["not-a-uuid", randomUUID()]) {
      expect(await get(venue.supervisorDashboard, `/${id}`)).toMatchObject({
        status: 404,
        json: { code: "working_order.not_found" },
      });
    }
  });

  it("keeps a deactivated colleague in the Staff filter", async () => {
    const [person] = await withTransaction(venue.db, (tx) =>
      seedPersons(tx, { displayName: "Paul", pinHash: hashPin("8888"), role: "staff" }),
    );
    await parkedBy(venue, person!.id, "Small beer");
    await withTransaction(venue.db, (tx) =>
      deactivatePerson(tx, {
        managementSessionId: venue.adminDashboard.split("=")[1]!,
        personId: person!.id,
      }),
    );
    const answer = await get(venue.staffDashboard, "/staff");
    expect(answer).toMatchObject({
      status: 200,
      json: { staff: expect.arrayContaining([{ id: person!.id, name: "Paul" }]) },
    });
  });

  it("names who booked, only with the bookings permission", async () => {
    const billId = await parked(venue, "Small beer");
    const guestAt = async (cookie: string) => {
      const answer = await get(cookie, `/${billId}`);
      expect(answer.status).toBe(200);
      return answer.json.guest;
    };
    expect(await guestAt(venue.adminDashboard)).toEqual({});
    await withTransaction(venue.db, async (tx) =>
      tx.insert(bookings).values({
        ...(await bookingSlot(tx, "2027-01-08", "21:00:00")),
        partySize: 4,
        contactName: "Bo Li",
        contactPhone: "612 345 678",
        notes: "Allergic to nuts",
        tabId: billId,
        status: "seated",
        createdBy: venue.adminId,
      }),
    );
    const booking = {
      contactName: "Bo Li",
      contactPhone: "612 345 678",
      partySize: 4,
      bookingDate: "2027-01-08",
      bookingTime: "21:00:00",
    };
    // A booking cancelled after its guests sat down keeps its order, and still says who booked.
    for (const status of ["seated", "completed", "cancelled", "no_show"] as const) {
      await withTransaction(venue.db, (tx) =>
        tx.update(bookings).set({ status }).where(eq(bookings.tabId, billId)),
      );
      expect(await guestAt(venue.adminDashboard)).toEqual({ booking: { ...booking, status } });
    }
    expect(await guestAt(venue.supervisorDashboard)).toEqual({});
    expect(await guestAt(venue.staffDashboard)).toEqual({});
  });

  it("names who collects an online order, to whoever may open it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T12:00:00.000Z"));
    let earlier: string;
    try {
      earlier = await placedIssuedBill(venue, "Small beer");
      expect((await collect(venue, earlier, "3.00")).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
    const open = await parked(venue, "Small beer");
    await withTransaction(venue.db, async (tx) => {
      for (const id of [earlier, open]) await guestOf(tx, id, "Marta Ruiz", "marta@example.org");
    });
    const guest = {
      collection: {
        name: "Marta Ruiz",
        email: "marta@example.org",
        wantedAt: "2026-12-23T12:30:00.000Z",
      },
    };
    const unpaid = await get(venue.staffDashboard, `/${open}`);
    expect(unpaid.json.guest).toEqual(guest);
    expect(unpaid.json.timeZone).toBe("Europe/Madrid");
    expect((await get(venue.supervisorDashboard, `/${earlier}`)).json.guest).toEqual(guest);
    expect(await get(venue.staffDashboard, `/${earlier}`)).toEqual({
      status: 404,
      json: { code: "working_order.not_found", params: { workingOrderId: earlier } },
    });
  });

  it("marks a collection a counter bill took over with another bill, and not a reopened one's own", async () => {
    const own = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, own, "3.00")).status).toBe(200);
    const online = await parked(venue, "Small beer");
    await withTransaction(venue.db, async (tx) => {
      for (const id of [own, online]) await guestOf(tx, id, "Marta Ruiz", "marta@example.org");
    });
    const { tabId, partyId, tableId } = await seatedWith(venue, "Small beer");
    const operatorId = venue.operatorId;
    const party = async () => ({
      operatorId,
      partyId,
      expectedPartyRevision: await partyRevisionOf(venue, tabId),
    });
    const table = {
      operatorId,
      partyId: null,
      otherPartyId: partyId,
      expectedOtherPartyRevision: await partyRevisionOf(venue, tabId),
    };
    await inTx(venue, (tx) => moveBill(tx, venue.cfg, online, { tableId }, table));
    const merging = await party();
    await inTx(venue, (tx) => mergeBills(tx, venue.cfg, tabId, online, merging));
    const moving = await party();
    const counter = { zoneId: venue.counterZone };
    await inTx(venue, (tx) => moveBill(tx, venue.cfg, tabId, { counter }, moving));
    await inTx(venue, async (tx) => {
      const [closed] = await tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, own));
      const deps = {
        admission: testTradingAdmission(),
        backend: venue.backend,
        clock: venue.clock,
      };
      const operator = { personId: venue.supervisorId, sessionId: "" };
      await reopenBill(tx, deps, venue.cfg, own, closed!.revision, operator);
    });
    const shown = async (id: string) => (await get(venue.supervisorDashboard, `/${id}`)).json;
    expect(await shown(tabId)).toMatchObject({
      row: { counter: true },
      guest: { collection: { name: "Marta Ruiz", takenOver: true } },
    });
    const reopened = await shown(own);
    expect(reopened).toMatchObject({
      row: { counter: true, status: "open" },
      guest: { collection: { name: "Marta Ruiz" } },
    });
    expect(reopened.guest).not.toHaveProperty("collection.takenOver");
  });

  it("reads a departed, part credited, collected bill's parts", async () => {
    let party: Awaited<ReturnType<typeof departed>>;
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-01-30T23:30:00Z"));
      party = await departed(venue, "Red wine bottle");
      vi.setSystemTime(new Date("2026-01-31T23:30:00Z"));
      await credit(venue, party.tabId, "2.00", "-2.20");
    } finally {
      vi.useRealTimers();
    }
    const [original] = await venue.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, party.tabId));
    const [corrective] = await venue.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.correctsSaleId, original!.id));
    const before = await get(venue.supervisorDashboard, `/${party.tabId}`);
    expect(before.status).toBe(200);
    const due = (before.json as { row: { stillOwed: string } }).row.stillOwed;
    expect((await collect(venue, party.tabId, due)).status).toBe(200);
    const answer = await get(venue.supervisorDashboard, `/${party.tabId}`);
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({
      row: { status: "paid" },
      lines: [{ creditedTo: venue.operatorId, creditedToName: "Anna" }],
      invoices: [
        { kind: "invoice", saleId: original!.id, issueDay: "2026-01-31" },
        { kind: "corrective", saleId: corrective!.id, issueDay: "2026-02-01" },
      ],
      tenders: [{ method: "cash", amount: due }],
      party: { tables: [expect.stringMatching(/^Table /)] },
      departure: {
        reason: LEFT_WITHOUT_PAYING_REASON.names.es,
        recordedBy: "Sophia",
        authorizedBy: "Sophia",
      },
    });
  });

  it.each([
    ["takes its invoice to zero", "27.27", "-30.00", true],
    ["leaves one cent standing", "27.26", "-29.99", false],
  ])(
    "calls a corrective that %s a cancellation only when whole",
    async (_case, base, total, whole) => {
      const party = await departed(venue, "Red wine bottle");
      await credit(venue, party.tabId, base, total);
      const answer = await get(venue.supervisorDashboard, `/${party.tabId}`);
      expect(answer.status).toBe(200);
      const corrective = (
        answer.json as { invoices: { kind: string; total: string; cancellation?: true }[] }
      ).invoices.find((invoice) => invoice.kind === "corrective");
      expect(corrective!.total).toBe(total);
      expect(corrective!.cancellation).toBe(whole ? true : undefined);
    },
  );

  it("types a replacement by its own record", async () => {
    const billId = await placedIssuedBill(venue, "Red wine bottle");
    await withTransaction(venue.db, async (tx) => {
      const [sale] = await tx
        .select({ id: sales.id })
        .from(sales)
        .where(eq(sales.workingOrderId, billId));
      await insertCorrective(tx, sale!.id, { replaces: true });
    });
    const answer = await get(venue.supervisorDashboard, `/${billId}`);
    expect(answer.status).toBe(200);
    expect(
      (answer.json as { invoices: { kind: string; invoiceType?: string }[] }).invoices.map(
        ({ kind, invoiceType }) => [kind, invoiceType],
      ),
    ).toEqual([
      ["invoice", "F2"],
      ["replacement", "R5"],
    ]);
  });

  it("types each corrective by its own record, so a refund of the full invoice made from a receipt is an invoice's", async () => {
    const party = await seatedWith(venue, "Small beer");
    const swap = await seedReissuedReceipt(venue, party.tabId);
    await withTransaction(venue.db, async (tx) => {
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      await recordCorrection(tx, venue.backend, {
        operationDescription: "Restaurant",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "full_corrective")),
        correctsSaleId: swap.fullInvoice.saleId,
        total: "-3.00",
        lines: [
          {
            lineNo: 1,
            name: "Discount",
            descriptions: { [venue.cfg.locale]: "Line discount" },
            quantity: "-1",
            unitPrice: "2.73",
            vatRate: "10.00",
            lineTotal: "-2.73",
          },
        ],
        fullInvoice: true,
        clock: venue.clock,
        authz: { sessionId: session.id },
      });
    });
    const answer = await get(venue.supervisorDashboard, `/${party.tabId}`);
    expect(answer.status).toBe(200);
    expect(
      (answer.json as { invoices: { kind: string; invoiceType?: string }[] }).invoices.map(
        ({ kind, invoiceType }) => [kind, invoiceType],
      ),
    ).toEqual([
      ["invoice", "F2"],
      ["corrective", "R1"],
    ]);
  });

  it("identifies filed full and simplified invoices in order details", async () => {
    const simplified = await billlessSale(venue);
    const [taxpayerRow] = await venue.db
      .select({ domicile: taxpayer.taxpayerDomicile })
      .from(taxpayer);
    await withTransaction(venue.db, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Market Street 1, Madrid" }),
    );
    let full: string;
    try {
      full = await withTransaction(venue.db, async (tx) => {
        const [series] = await tx
          .select({ id: invoiceSeries.id })
          .from(invoiceSeries)
          .where(
            and(eq(invoiceSeries.nodeId, venue.cfg.nodeId), eq(invoiceSeries.purpose, "full")),
          );
        const filed = await recordSale(tx, venue.backend, {
          operationDescription: "Restaurant",
          origin: venue.cfg.origin,
          nodeId: venue.cfg.nodeId,
          seriesId: brandSeriesId(series!.id),
          locale: venue.cfg.locale,
          invoiceLocales: [venue.cfg.locale],
          counterparty: { taxId: "B12345674", legalName: "Customer Ltd", countryCode: "ES" },
          recipientAddress: "High Street 2, 28013 Madrid, Madrid, Spain",
          total: "12.10",
          lines: [
            {
              lineNo: 1,
              name: "Single sale",
              descriptions: { [venue.cfg.locale]: "Single sale" },
              quantity: "1",
              unitPrice: "10.00",
              vatRate: "21.00",
              lineTotal: "10.00",
            },
          ],
          clock: venue.clock,
          settlement: {
            kind: "immediate",
            tenders: [
              { method: "cash", amount: "12.10", tipAmount: "0.00", settledAt: new Date() },
            ],
          },
          operatorId: venue.operatorId,
        });
        return filed.saleId;
      });
    } finally {
      await withTransaction(venue.db, (tx) =>
        tx.update(taxpayer).set({ taxpayerDomicile: taxpayerRow!.domicile }),
      );
    }

    const simplifiedDetail = await get(venue.supervisorDashboard, `/${simplified}`);
    const fullDetail = await get(venue.supervisorDashboard, `/${full}`);
    expect(simplifiedDetail.status).toBe(200);
    expect(fullDetail.status).toBe(200);
    expect((simplifiedDetail.json.invoices as object[])[0]).toMatchObject({
      kind: "invoice",
      invoiceType: "F2",
    });
    expect((fullDetail.json.invoices as object[])[0]).toMatchObject({
      kind: "invoice",
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Customer Ltd",
        countryCode: "ES",
        address: "High Street 2, 28013 Madrid, Madrid, Spain",
      },
    });
    expect((fullDetail.json.invoices as object[])[0]).toMatchObject({
      taxpayerDomicile: "Market Street 1, Madrid",
    });

    const page = await get(venue.supervisorDashboard, "?anyDate=true");
    expect(page.status).toBe(200);
    const rows = page.json.rows as { id: string; invoiceType: string | null }[];
    expect(rows.find((row) => row.id === simplified)?.invoiceType).toBe("F2");
    expect(rows.find((row) => row.id === full)?.invoiceType).toBe("F1");
  });
  it.each([false, true])(
    "reprints a saved invoice with its trading context's printer and practice marking (%s)",
    async (practiceMode) => {
      const billId = await placedIssuedBill(venue, "Seafood rice");
      const ownNode = await seedNode(venue.db);
      const printer = { id: venue.printerId };
      const app = new Hono();
      mountOrdersApi(
        app,
        {
          db: venue.db,
          backend: venue.backend,
          cfg: { nodeId: venue.cfg.nodeId },
          tradingContext: { ...venue.cfg, nodeId: ownNode, practiceMode },
          invoiceEmailAvailable: () => Promise.resolve(false),
        },
        () => {},
      );
      const choices = await send(
        app,
        venue.adminDashboard,
        "GET",
        "/management-api/orders/printers",
      );
      expect(choices.status).toBe(200);
      expect(choices.json).toEqual([{ id: printer.id, name: "Receipt printer" }]);
      const detail = await send(
        app,
        venue.adminDashboard,
        "GET",
        `/management-api/orders/${billId}`,
      );
      expect(detail.status).toBe(200);
      expect(detail.json).toMatchObject({ row: { id: billId, total: "35.00" } });
      const answer = await send(
        app,
        venue.adminDashboard,
        "POST",
        `/management-api/orders/${billId}/reprint`,
        { printerId: printer.id },
      );
      expect(answer.status).toBe(202);
      const [job] = await venue.db
        .select()
        .from(printJobs)
        .where(eq(printJobs.id, (answer.json as { jobId: string }).jobId));
      expect(job).toMatchObject({
        printerId: printer.id,
        kind: "document",
      });
      const text = decodeTicket(job!.payload);
      expect(text).toContain("35,00");
      expect(text.includes(receiptLabelsFor("es-ES").practice)).toBe(practiceMode);
      const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, billId));
      expect(sale).toMatchObject({ nodeId: venue.cfg.nodeId });
      expect(job!.saleId).toBe(sale!.id);
    },
  );
});
