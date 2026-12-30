import { cancelItemHttp } from "./testing/cancel-line.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { readBillEditState } from "./bill-editing.js";
import { observedPaymentSender } from "./testing/bill-payment-fixture.js";
import { observedGroupSender } from "./testing/group-composition-fixture.js";
import { placeGroupedRound } from "./testing/group-submit-fixture.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { devices, taxpayer, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { createPrinter } from "@waitron/printing";
import { seedNode, seedZone } from "@waitron/db/testing/seed.js";
import { assignMenuToVenue, createMenu, createCategory, createProduct } from "@waitron/menu";
import { writePartyAllergy } from "@waitron/venue-service";
import type { Logger } from "./logger.js";
import { createTable } from "./testing/live-table.js";
import { seedSessionDevice, sessionCookieForTest } from "./testing/session-device.js";
import type { TradingContext } from "./trading-context.js";
import { mountTillApi } from "./till-api.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import {
  inTx,
  provisionBillVenue,
  send as rawGroupSend,
  type BillVenue,
} from "./testing/bill-venue.js";
import "./errors.js";

let venue: BillVenue;
let limited: Hono;
let counter: ZoneOffers;
let ticketThenPay: ZoneOffers;
let tables: ZoneOffers;
const product = new Map<string, string>();

const REFUSED = { code: "sale.total_exceeds_simplified_limit" };
const quiet: Logger = () => {};

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      const cat = await createMenu(tx, { name: "Banquets" });
      const category = await createCategory(tx, { name: "Events" });
      for (const [name, unitPrice] of [
        ["Batch", "3000.00"],
        ["Half", "1600.00"],
        ["Cent", "0.01"],
        ["Free", "0.00"],
      ] as const) {
        const created = await createProduct(tx, {
          categoryId: category.id,
          name,
          pricingUnit: "each",
          unitPrice,
        });
        product.set(name, created.id);
      }
      await assignMenuToVenue(tx, cat.id);
      const productIds = [...product.values()];
      counter = await offerProducts(tx, { productIds });
      tables = await offerProducts(tx, { zone: "tables", productIds });
      const [zone] = [await seedZone(tx, { name: "Pay later counter" })];
      ticketThenPay = await offerProducts(tx, {
        zone: { zoneId: zone!.id },
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
        productIds,
      });
    });
    const cfg: TradingContext = {
      ...venue.cfg,
      simplifiedInvoiceLimit: venue.backend.simplifiedInvoiceLimit,
    };
    limited = new Hono();
    mountTillApi(
      limited,
      {
        admission: testTradingAdmission(),
        db,
        backend: venue.backend,
        clock: venue.clock,
        cfg,
        secureCookies: false,
        venueLocale: "es-ES",
        pool: venue.pool,
      },
      quiet,
    );
  },
});

type Basket = Record<string, number>;

function linesOf(offers: ZoneOffers, basket: Basket) {
  return Object.entries(basket).map(([name, quantity]) => ({
    menuItemId: offers.offerFor(product.get(name)!),
    quantity: String(quantity),
  }));
}

function count(table: string, where = sql`1 = 1`): number {
  const [row] = venue.db.all<{ n: number }>(
    sql`select count(*) as n from ${sql.raw(table)} where ${where}`,
  );
  return row!.n;
}

function orderRow(id: string) {
  return venue.db.all<{ status: string; revision: number }>(
    sql`select status, revision from working_orders where id = ${id}`,
  )[0];
}

/** The order's stored lines, as `lineNo:quantity` in thousandths. */
function storedLines(id: string): string[] {
  return venue.db
    .all<{ line_no: number; quantity: number }>(
      sql`select line_no, quantity from working_order_lines where working_order_id = ${id} order by line_no`,
    )
    .map((row) => `${row.line_no}:${row.quantity}`);
}

/** Everything a refused path must leave alone, venue-wide. */
function written() {
  return {
    sales: count("sales"),
    billPayments: count("bill_payments"),
    payments: count("payments"),
    collects: venue.card.collectCalls.length,
  };
}

/** A party seated at a fresh table through `app`, with `basket` sent to the kitchen on its main
 * bill through `app`. A basket with a line of several dishes is placed in-process instead, with
 * each line one stored row. */
async function seated(app: Hono, basket: Basket) {
  const table = await inTx(venue, (tx) =>
    createTable(tx, { label: `M-${randomUUID().slice(0, 8)}`, zoneId: tables.zoneId }),
  );
  const seat = await send(app, venue.cookie, "POST", `/api/tables/${table.id}/seat`, {});
  expect(seat.status).toBe(200);
  const partyId = seat.json.partyId as string;
  const tabId = seat.json.tabId as string;
  await inTx(venue, (tx) =>
    writePartyAllergy(tx, partyId, { answer: "none", guests: [] }, venue.adminId),
  );
  if (Object.values(basket).some((quantity) => quantity > 1)) {
    await inTx(venue, (tx) =>
      placeGroupedRound(
        tx,
        venue.cfg,
        { partyId, tabId },
        { lines: linesOf(tables, basket), release: "fire" },
        venue.operatorId,
      ),
    );
  } else if (Object.keys(basket).length > 0) {
    const ordered = await send(app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: seat.json.revision,
      groups: [{ lines: linesOf(tables, basket), release: "fire" }],
    });
    expect(ordered.status).toBe(200);
  }
  return { partyId, tabId };
}

function partyRevision(partyId: string): number {
  return venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  )[0]!.revision;
}

/** The ids of the order's stored lines, in line order. */
function lineIdsOf(id: string): string[] {
  return venue.db
    .all<{ id: string }>(
      sql`select id from working_order_lines where working_order_id = ${id} order by line_no`,
    )
    .map((row) => row.id);
}

/** Moves `lineIds`, whole, from `fromBill` to `toBill` (null: a new bill) through `app`. */
async function moved(
  app: Hono,
  partyId: string,
  fromBill: string,
  toBill: string | null,
  lineIds: string[],
) {
  return send(
    app,
    venue.cookie,
    "POST",
    `/api/bills/${fromBill}/move-dishes`,
    await observedBillActionBody(venue.db, `/api/bills/${fromBill}/move-dishes`, {
      lineIds,
      toBillId: toBill,
      expectedPartyRevision: partyRevision(partyId),
    }),
  );
}

/** A party whose main bill holds `main` and whose second bill holds `second`, made through the
 * unlimited routes, since either or both may be over the limit. */
async function twoBills(main: Basket, second: Basket) {
  const { partyId, tabId } = await seated(venue.app, { ...main, ...second });
  const split = await moved(
    venue.app,
    partyId,
    tabId,
    null,
    lineIdsOf(tabId).slice(Object.keys(main).length),
  );
  expect(split.status).toBe(200);
  return { partyId, mainBill: tabId, secondBill: split.json.billId as string };
}

/** A counter order parked through `app`. */
async function parked(app: Hono, offers: ZoneOffers, basket: Basket): Promise<string> {
  const id = randomUUID();
  const answer = await send(app, venue.cookie, "POST", "/api/working-orders", {
    dining: "eat_in",
    id,
    lines: linesOf(offers, basket),
    zoneId: offers.zoneId,
  });
  expect(answer.status).toBe(200);
  return id;
}

function payCounter(
  id: string,
  lines: ReturnType<typeof linesOf>,
  payment: { method: "cash"; tendered: string } | { method: "card"; entry: "reader" },
  invoice: { invoiceType?: unknown; recipient?: unknown } = {},
) {
  return send(limited, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    dining: "eat_in",
    ...payment,
    basket: { lines, zoneId: counter.zoneId, ...invoice },
  });
}

describe("a counter sale", () => {
  function cashSale(basket: Basket, id = randomUUID()) {
    return payCounter(id, linesOf(counter, basket), { method: "cash", tendered: "4000.00" });
  }

  it("is filed at exactly the limit", async () => {
    const answer = await cashSale({ Batch: 1 });
    expect(answer.status).toBe(200);
    expect(answer.json).toMatchObject({ invoice: { total: "3000.00" } });
  });

  it("does not file an explicit walk-up F1 request as F2", async () => {
    const boot = await send(limited, venue.cookie, "GET", "/api/till");
    expect(boot.status).toBe(200);
    expect(boot.json.fullInvoices).toBe(true);

    const before = written();
    const id = randomUUID();
    const answer = await payCounter(
      id,
      linesOf(counter, { Half: 1 }),
      { method: "cash", tendered: "1600.00" },
      {
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    );

    expect(answer).toEqual({
      status: 409,
      json: { code: "sale.full_invoice_unavailable", params: {} },
    });
    expect(written()).toEqual(before);
    expect(orderRow(id)).toBeUndefined();
  });

  it.each([
    ["bill cash", false],
    ["bill cash", true],
    ["bill reader", false],
    ["bill reader", true],
  ] as const)(
    "refuses zero-total F1 at %s with stored choice %s without filing or charging",
    async (path, stored) => {
      venue.db.run(
        sql`update taxpayer set taxpayer_domicile = 'Main Street 1, 28013 Madrid, Madrid, Spain'`,
      );
      const id = stored ? await parked(venue.app, counter, { Free: 1 }) : randomUUID();
      const recipient = {
        taxId: "B12345674",
        legalName: "Customer SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      };
      if (stored) {
        venue.db.run(sql`update working_orders set invoice_type = 'F1',
          recipient_tax_id = ${recipient.taxId}, recipient_legal_name = ${recipient.legalName},
          recipient_address = ${recipient.address}, recipient_country_code = ${recipient.countryCode}
          where id = ${id}`);
      }
      const before = written();
      const beforeOrder = venue.db.all(sql`select * from working_orders where id = ${id}`);
      const beforeSeries = venue.db.all(sql`select * from invoice_series order by id`);
      const beforeFiscal = venue.db.all(sql`select * from verifactu_records order by id`);
      const beforeJobs = venue.db.all(sql`select * from print_jobs order by id`);

      const basket = {
        lines: stored ? [] : linesOf(counter, { Free: 1 }),
        zoneId: counter.zoneId,
        ...(stored ? {} : { invoiceType: "F1", recipient }),
      };
      const tender =
        path === "bill cash"
          ? ({ method: "cash", tendered: "0.00" } as const)
          : ({ method: "card", entry: "reader" } as const);
      const answer = await payCounter(
        id,
        basket.lines,
        tender,
        stored ? {} : { invoiceType: "F1", recipient },
      );

      expect(answer).toEqual({
        status: 409,
        json: { code: "sale.full_invoice_unavailable", params: {} },
      });
      expect(written()).toEqual(before);
      expect(venue.db.all(sql`select * from working_orders where id = ${id}`)).toEqual(beforeOrder);
      expect(venue.db.all(sql`select * from invoice_series order by id`)).toEqual(beforeSeries);
      expect(venue.db.all(sql`select * from verifactu_records order by id`)).toEqual(beforeFiscal);
      expect(venue.db.all(sql`select * from print_jobs order by id`)).toEqual(beforeJobs);
    },
  );

  it("replays a settled cash sale despite a later F1 request", async () => {
    const id = randomUUID();
    const first = await payCounter(id, linesOf(counter, { Half: 1 }), {
      method: "cash",
      tendered: "4000.00",
    });
    expect(first.status).toBe(200);
    const before = written();

    const replay = await payCounter(
      id,
      [],
      { method: "cash", tendered: "0.00" },
      {
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    );

    expect(replay.status).toBe(200);
    expect(replay.json.invoice).toEqual(first.json.invoice);
    expect(written()).toEqual(before);
    expect(orderRow(id)!.status).toBe("settled");
  });

  it("refuses a non-scalar walk-up invoice type before filing", async () => {
    const before = written();
    const id = randomUUID();
    const answer = await payCounter(
      id,
      linesOf(counter, { Half: 1 }),
      { method: "cash", tendered: "1600.00" },
      {
        invoiceType: ["F2"],
      },
    );

    expect(answer).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "invoiceType" } },
    });
    expect(written()).toEqual(before);
    expect(orderRow(id)).toBeUndefined();
  });

  it("refuses a recipient on an explicit F2 walk-up sale", async () => {
    const before = written();
    const id = randomUUID();
    const answer = await payCounter(
      id,
      linesOf(counter, { Half: 1 }),
      { method: "cash", tendered: "1600.00" },
      {
        invoiceType: "F2",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    );

    expect(answer).toEqual({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "recipient" } },
    });
    expect(written()).toEqual(before);
    expect(orderRow(id)).toBeUndefined();
  });

  it("is refused a cent over the limit, with no sale and no order written", async () => {
    const before = written();
    const id = randomUUID();
    const answer = await cashSale({ Batch: 1, Cent: 1 }, id);
    expect(answer).toEqual({
      status: 409,
      json: { ...REFUSED, params: { total: "3000.01", limit: "3000.00" } },
    });
    expect(written()).toEqual(before);
    expect(orderRow(id)).toBeUndefined();
  });

  it("paid in cash from a stored order over the limit is refused, filing nothing", async () => {
    const id = await parked(venue.app, counter, { Batch: 1, Cent: 1 });
    const before = written();
    const answer = await send(limited, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      dining: "eat_in",
      submissionId: id,
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "4000.00",
      basket: { lines: [] },
    });
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(written()).toEqual(before);
    expect(orderRow(id)!.status).toBe("open");
  });

  it("does not charge a stored F1 order as an F2 cash sale", async () => {
    const id = await parked(venue.app, counter, { Half: 1 });
    venue.db.run(sql`update working_orders set invoice_type = 'F1',
      recipient_tax_id = 'B12345674', recipient_legal_name = 'Customer SL',
      recipient_address = 'Calle Mayor 2, 28013 Madrid', recipient_country_code = 'ES'
      where id = ${id}`);
    const before = written();

    const answer = await send(limited, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      dining: "eat_in",
      submissionId: id,
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "1600.00",
      basket: { lines: [] },
    });

    expect(answer).toEqual({
      status: 409,
      json: { code: "sale.full_invoice_unavailable", params: {} },
    });
    expect(written()).toEqual(before);
    expect(orderRow(id)!.status).toBe("open");
  });
});

describe("a card on the integrated reader", () => {
  it("does not ask the reader to file an explicit walk-up F1 request as F2", async () => {
    const before = written();
    const id = randomUUID();
    const answer = await payCounter(
      id,
      linesOf(counter, { Half: 1 }),
      {
        method: "card",
        entry: "reader",
      },
      {
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Customer SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    );

    expect(answer).toEqual({
      status: 409,
      json: { code: "sale.full_invoice_unavailable", params: {} },
    });
    expect(written()).toEqual(before);
    expect(orderRow(id)).toBeUndefined();
  });

  it("does not ask the reader for a stored F1 order while original delivery is unavailable", async () => {
    const id = await parked(venue.app, counter, { Half: 1 });
    venue.db.run(sql`update working_orders set invoice_type = 'F1',
      recipient_tax_id = 'B12345674', recipient_legal_name = 'Customer SL',
      recipient_address = 'Calle Mayor 2, 28013 Madrid', recipient_country_code = 'ES'
      where id = ${id}`);
    const before = written();

    const answer = await payCounter(id, [], { method: "card", entry: "reader" });

    expect(answer).toEqual({
      status: 409,
      json: { code: "sale.full_invoice_unavailable", params: {} },
    });
    expect(written()).toEqual(before);
  });

  it("is refused for a walk-up basket over the limit before the reader is asked", async () => {
    const before = written();
    const id = randomUUID();
    const answer = await payCounter(id, linesOf(counter, { Batch: 1, Cent: 1 }), {
      method: "card",
      entry: "reader",
    });
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(written()).toEqual(before);
    expect(orderRow(id)).toBeUndefined();
  });
});

describe("a bill payment", () => {
  it("in cash is refused on a bill over the limit, writing no payment", async () => {
    const { tabId } = await seated(venue.app, { Batch: 1, Cent: 1 });
    const before = written();
    const answer = await send(
      limited,
      venue.cookie,
      "POST",
      `/api/working-orders/${tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "cash",
        tendered: "10.00",
        applied: "10.00",
        tip: "0.00",
      },
    );
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(written()).toEqual(before);
  });

  it("on the reader is refused on a bill over the limit before the reader is asked", async () => {
    const { tabId } = await seated(venue.app, { Batch: 1, Cent: 1 });
    const before = written();
    const answer = await send(
      limited,
      venue.cookie,
      "POST",
      `/api/working-orders/${tabId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "10.00",
        method: "card",
        entry: "reader",
        applied: "10.00",
        tip: "0.00",
      },
    );
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(written()).toEqual(before);
  });
});

describe("placing and collecting a ticket-then-pay counter order", () => {
  it("places a saved full-invoice choice without filing, then refuses it before taking money when the venue has no tax address", async () => {
    const [saved] = await venue.db
      .select({ taxpayerDomicile: taxpayer.taxpayerDomicile })
      .from(taxpayer)
      .where(eq(taxpayer.id, 1));
    onTestFinished(async () => {
      await venue.db.update(taxpayer).set(saved!).where(eq(taxpayer.id, 1));
    });
    await venue.db.update(taxpayer).set({ taxpayerDomicile: null }).where(eq(taxpayer.id, 1));

    const id = await parked(venue.app, ticketThenPay, { Half: 1 });
    venue.db.run(sql`update working_orders set invoice_type = 'F1',
      recipient_tax_id = 'B12345674', recipient_legal_name = 'Customer SL',
      recipient_address = 'Calle Mayor 2, 28013 Madrid, Madrid', recipient_country_code = 'ES'
      where id = ${id}`);
    const before = written();

    const placed = await send(limited, venue.cookie, "POST", `/api/working-orders/${id}/place`, {});
    expect(placed).toEqual({ status: 200, json: { id, status: "placed" } });
    expect(written()).toEqual(before);
    expect(orderRow(id)!.status).toBe("placed");
    const card = { kind: "share", shareOf: 1, method: "card" };
    const payments = `/api/working-orders/${id}/payments`;
    const refused = {
      status: 409,
      json: { code: "fiscal.taxpayer_domicile_missing", params: {} },
    };
    expect
      .soft(await send(limited, venue.cookie, "POST", `${payments}/preview`, card))
      .toEqual(refused);
    const reader = await send(limited, venue.cookie, "POST", payments, {
      ...card,
      submissionId: randomUUID(),
      entry: "reader",
      applied: "1600.00",
      tip: "0.00",
    });
    expect.soft(reader).toEqual(refused);
    expect(written()).toEqual(before);
    const answer = await send(limited, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "4000.00",
      applied: "1600.00",
      tip: "0.00",
    });

    expect(answer).toEqual({
      status: 409,
      json: { code: "fiscal.taxpayer_domicile_missing", params: {} },
    });
    expect(written()).toEqual(before);
    expect(orderRow(id)!.status).toBe("placed");
  });

  it("allows an order at the limit to be placed without filing or taking money", async () => {
    const id = await parked(venue.app, ticketThenPay, { Batch: 1 });
    const before = written();
    const answer = await send(limited, venue.cookie, "POST", `/api/working-orders/${id}/place`, {});
    expect(answer.status).toBe(200);
    expect(answer.json).toEqual({ id, status: "placed" });
    expect(written()).toEqual(before);
    expect(orderRow(id)!.status).toBe("placed");
  });

  it("places over-limit dishes without filing, then refuses collection without taking money", async () => {
    const id = await parked(venue.app, ticketThenPay, { Batch: 1, Cent: 1 });
    const before = written();
    const placed = await send(limited, venue.cookie, "POST", `/api/working-orders/${id}/place`, {});
    expect(placed.status).toBe(200);
    expect(placed.json).toEqual({ id, status: "placed" });
    expect(written()).toEqual(before);
    expect(orderRow(id)!.status).toBe("placed");
    const answer = await send(limited, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "4000.00",
      applied: "3000.01",
      tip: "0.00",
    });
    expect(answer.status).toBe(409);
    expect(answer.json).toEqual({ ...REFUSED, params: { total: "3000.01", limit: "3000.00" } });
    expect(written()).toEqual(before);
    expect(orderRow(id)!.status).toBe("placed");
  });
});

describe("an unpaid departure", () => {
  it("is refused when a bill it would invoice is over the limit, leaving the party open", async () => {
    const { partyId, tabId } = await seated(venue.app, { Batch: 1, Cent: 1 });
    const before = written();
    const answer = await send(
      limited,
      venue.cookie,
      "POST",
      `/api/parties/${partyId}/unpaid-departure`,
      {
        billId: tabId,
        expectedEdits: await closingEditsForTest(venue.db, partyId),
        expectedPartyRevision: partyRevision(partyId),
        reason: "They left",
        override: { personId: venue.adminId, pin: "1234" },
      },
    );
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(written()).toEqual(before);
    expect(orderRow(tabId)!.status).toBe("open");
    expect(count("unpaid_departures")).toBe(0);
  });
});

/** A shift session on a till allowed every action, with a receipt printer of its own. */
async function printingTillCookie(): Promise<string> {
  const deviceId = await seedSessionDevice(venue.db);
  const printer = await inTx(venue, (tx) =>
    createPrinter(tx, {
      name: "Counter",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
      hasCashDrawer: false,
    }),
  );
  await inTx(venue, (tx) =>
    tx.update(devices).set({ receiptPrinterId: printer.id }).where(eq(devices.id, deviceId)),
  );
  const session = await inTx(venue, (tx) =>
    loginWithPin(tx, { deviceId, personId: venue.operatorId, pin: "5555" }),
  );
  return sessionCookieForTest(venue.db, session.token);
}

describe("Print the bill", () => {
  it("is refused when the bill is over the simplified-invoice limit, leaving the bill open and unissued", async () => {
    const { partyId, tabId } = await seated(venue.app, { Batch: 1, Cent: 1 });
    const revision = partyRevision(partyId);
    const before = written();
    const answer = await send(
      limited,
      await printingTillCookie(),
      "POST",
      `/api/parties/${partyId}/end-meal`,
      {
        billId: tabId,
        expectedEdits: await closingEditsForTest(venue.db, partyId),
        expectedPartyRevision: revision,
        submissionId: randomUUID(),
        printAnyway: true,
      },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(409);
    expect(answer.json).toEqual({ ...REFUSED, params: { total: "3000.01", limit: "3000.00" } });
    expect(written()).toEqual(before);
    expect(orderRow(tabId)!.status).toBe("open");
    expect(partyRevision(partyId)).toBe(revision);
  });
});

describe("an edit that grows an order", () => {
  it("parking a basket over the limit is refused, writing no order", async () => {
    const id = randomUUID();
    const answer = await send(limited, venue.cookie, "POST", "/api/working-orders", {
      dining: "eat_in",
      id,
      lines: linesOf(counter, { Batch: 1, Cent: 1 }),
      zoneId: counter.zoneId,
    });
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(orderRow(id)).toBeUndefined();
  });

  it("a held order's update over the limit is refused and the stored lines stay; up to it is saved", async () => {
    const id = await parked(limited, counter, { Half: 1 });
    const revision = orderRow(id)!.revision;
    const over = await send(limited, venue.cookie, "PUT", `/api/working-orders/${id}`, {
      dining: "eat_in",
      lines: linesOf(counter, { Half: 1, Batch: 1 }),
      revision,
    });
    expect(over.status).toBe(409);
    expect(over.json.code).toBe(REFUSED.code);
    expect(storedLines(id)).toEqual(["1:1000"]);
    expect(orderRow(id)!.revision).toBe(revision);

    const atLimit = await send(limited, venue.cookie, "PUT", `/api/working-orders/${id}`, {
      dining: "eat_in",
      lines: linesOf(counter, { Batch: 1 }),
      revision,
    });
    expect(atLimit.status).toBe(200);
  });

  it("a quantity raised over the limit on one line is refused, and the quantity stays", async () => {
    const { tabId } = await seated(limited, { Half: 1 });
    const answer = await send(
      limited,
      venue.cookie,
      "PUT",
      `/api/working-orders/${tabId}/lines/1`,
      { portionLineNos: [], quantity: "2", revision: orderRow(tabId)!.revision },
    );
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(storedLines(tabId)).toEqual(["1:1000"]);
  });

  it("a round taking a table's bill over the limit is refused, and the bill keeps its lines", async () => {
    const { partyId, tabId } = await seated(limited, { Batch: 1 });
    const answer = await send(limited, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: partyRevision(partyId),
      groups: [{ lines: linesOf(tables, { Cent: 1 }), release: "fire" }],
    });
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(storedLines(tabId)).toEqual(["1:1000"]);
  });

  it("merging two bills into one over the limit is refused, and both keep their lines", async () => {
    const { partyId, mainBill, secondBill } = await twoBills({ Half: 1 }, { Batch: 1 });
    const answer = await send(
      limited,
      venue.cookie,
      "POST",
      `/api/bills/${mainBill}/merge`,
      await observedBillActionBody(venue.db, `/api/bills/${mainBill}/merge`, {
        fromBillId: secondBill,
        expectedPartyRevision: partyRevision(partyId),
      }),
    );
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(storedLines(mainBill)).toHaveLength(1);
    expect(storedLines(secondBill)).toHaveLength(1);
  });

  it("merges a full-invoice bill over the simplified limit into a simplified bill once its invoice is kept", async () => {
    const { partyId, mainBill, secondBill } = await twoBills({ Half: 1 }, { Batch: 1 });
    const taxId = "B12345674";
    const chosen = await send(
      limited,
      venue.cookie,
      "PUT",
      `/api/working-orders/${secondBill}/invoice-choice`,
      {
        revision: orderRow(secondBill)!.revision,
        invoiceType: "F1",
        recipient: {
          taxId,
          legalName: "Customer SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    );
    expect(chosen.status).toBe(200);

    const answer = await send(
      limited,
      venue.cookie,
      "POST",
      `/api/bills/${mainBill}/merge`,
      await observedBillActionBody(venue.db, `/api/bills/${mainBill}/merge`, {
        fromBillId: secondBill,
        expectedPartyRevision: partyRevision(partyId),
        invoiceChoice: { keep: "from", into: null, from: { taxId } },
      }),
    );

    expect(answer.status).toBe(204);
    expect(storedLines(mainBill)).toHaveLength(2);
    expect(
      venue.db.all(sql`select invoice_type, recipient_tax_id from working_orders
        where id = ${mainBill}`),
    ).toEqual([{ invoice_type: "F1", recipient_tax_id: taxId }]);
  });

  it("moving dishes onto a bill that would go over the limit is refused, and both keep their lines", async () => {
    const { partyId, mainBill, secondBill } = await twoBills({ Cent: 1 }, { Batch: 1 });
    const lineIds = venue.db
      .all<{ id: string }>(
        sql`select id from working_order_lines where working_order_id = ${secondBill}`,
      )
      .map((row) => row.id);
    const before = written();
    const answer = await send(
      limited,
      venue.cookie,
      "POST",
      `/api/bills/${secondBill}/move-dishes`,
      await observedBillActionBody(venue.db, `/api/bills/${secondBill}/move-dishes`, {
        lineIds,
        toBillId: mainBill,
        expectedPartyRevision: partyRevision(partyId),
      }),
    );
    expect(answer.status).toBe(409);
    expect(answer.json).toMatchObject({ ...REFUSED, params: { total: "3000.01" } });
    expect(storedLines(mainBill)).toEqual(["1:1000"]);
    expect(storedLines(secondBill)).toEqual(["1:1000"]);
    expect(written()).toEqual(before);
  });
});

describe("parking a basket over the limit with a full-invoice customer", () => {
  const customer = {
    taxId: "B12345674",
    legalName: "Customer SL",
    address: "2 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };

  function park(id: string, invoiceChoice: unknown) {
    return send(limited, venue.cookie, "POST", "/api/working-orders", {
      dining: "eat_in",
      id,
      lines: linesOf(counter, { Batch: 1, Cent: 1 }),
      zoneId: counter.zoneId,
      invoiceChoice,
    });
  }

  async function storedChoice(id: string) {
    const [row] = await venue.db
      .select({
        invoiceType: workingOrders.invoiceType,
        recipientTaxId: workingOrders.recipientTaxId,
        recipientLegalName: workingOrders.recipientLegalName,
        recipientAddress: workingOrders.recipientAddress,
        invoiceDelivery: workingOrders.invoiceDelivery,
      })
      .from(workingOrders)
      .where(eq(workingOrders.id, id));
    return row;
  }

  it("opens the order with the customer and how the invoice is sent", async () => {
    const id = randomUUID();
    const answer = await park(id, {
      invoiceType: "F1",
      recipient: customer,
      delivery: { medium: "receipt" },
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(orderRow(id)).toEqual({ status: "open", revision: 0 });
    expect(storedLines(id)).toEqual(["1:1000", "2:1000"]);
    expect(await storedChoice(id)).toEqual({
      invoiceType: "F1",
      recipientTaxId: customer.taxId,
      recipientLegalName: customer.legalName,
      recipientAddress: customer.address,
      invoiceDelivery: { medium: "receipt", deviceId: venue.deviceId },
    });
  });

  it.each([
    [
      "a simplified choice",
      { invoiceType: "F2", recipient: null },
      400,
      { code: "management.request_invalid", params: { field: "invoiceType" } },
    ],
    [
      "a full invoice without a customer",
      { invoiceType: "F1", recipient: null },
      400,
      { code: "invoice.recipient_invalid", params: { field: "taxId" } },
    ],
    [
      "a customer without a tax id",
      { invoiceType: "F1", recipient: { ...customer, taxId: " " } },
      400,
      { code: "invoice.recipient_invalid", params: { field: "taxId" } },
    ],
    [
      "a printer this till cannot choose",
      {
        invoiceType: "F1",
        recipient: customer,
        delivery: { medium: "receipt", printerId: "8a3f4b52-6c1d-4e0f-9b7a-2d5e6f708192" },
      },
      409,
      { code: "invoice_delivery.printer_invalid", params: {} },
    ],
    [
      "email while the box cannot send it",
      {
        invoiceType: "F1",
        recipient: customer,
        delivery: { medium: "email", recipient: "customer@example.test" },
      },
      409,
      { code: "invoice_delivery.email_unavailable", params: {} },
    ],
    [
      "a choice that is not an object",
      "F1",
      400,
      { code: "management.request_invalid", params: { field: "invoiceChoice" } },
    ],
    [
      "a choice without an invoice type",
      { recipient: null },
      400,
      { code: "management.request_invalid", params: { field: "invoiceType" } },
    ],
    [
      "a full invoice without a customer key",
      { invoiceType: "F1" },
      400,
      { code: "invoice.recipient_invalid", params: { field: "taxId" } },
    ],
  ])("refuses %s and writes no order", async (_name, invoiceChoice, status, json) => {
    const id = randomUUID();
    const before = { ...written(), orders: count("working_orders") };
    const answer = await park(id, invoiceChoice);
    expect(answer).toEqual({ status, json });
    expect(orderRow(id)).toBeUndefined();
    expect({ ...written(), orders: count("working_orders") }).toEqual(before);
  });

  it("replays a re-sent park with the customer the first park saved", async () => {
    const id = randomUUID();
    const first = await park(id, { invoiceType: "F1", recipient: customer });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const again = await park(id, {
      invoiceType: "F1",
      recipient: { ...customer, taxId: "A58818501", legalName: "Other SA" },
    });
    expect(first.json).not.toHaveProperty("replayed");
    expect(again).toEqual({ status: 200, json: { ...first.json, replayed: true } });
    expect(await storedChoice(id)).toMatchObject({
      invoiceType: "F1",
      recipientTaxId: customer.taxId,
      recipientLegalName: customer.legalName,
    });
  });

  it.each([
    ["a customer the box refuses", { invoiceType: "F1", recipient: { ...customer, taxId: " " } }],
    [
      "a printer this till cannot choose, which the replay ignores",
      {
        invoiceType: "F1",
        recipient: customer,
        delivery: { medium: "receipt", printerId: "8a3f4b52-6c1d-4e0f-9b7a-2d5e6f708192" },
      },
    ],
  ])("replays a re-sent park carrying %s", async (_name, invoiceChoice) => {
    const id = randomUUID();
    const first = await park(id, {
      invoiceType: "F1",
      recipient: customer,
      delivery: { medium: "receipt" },
    });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const saved = await storedChoice(id);
    const before = { ...written(), orders: count("working_orders") };
    const again = await park(id, invoiceChoice);
    expect(again).toEqual({ status: 200, json: { ...first.json, replayed: true } });
    expect(await storedChoice(id)).toEqual(saved);
    expect(orderRow(id)).toEqual({ status: "open", revision: 0 });
    expect({ ...written(), orders: count("working_orders") }).toEqual(before);
  });

  it("refuses a choice-less park reusing an open order's id that fails before its insert", async () => {
    const id = randomUUID();
    const first = await park(id, { invoiceType: "F1", recipient: customer });
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const before = { ...written(), orders: count("working_orders") };
    const unknown = randomUUID();
    const again = await send(limited, venue.cookie, "POST", "/api/working-orders", {
      dining: "eat_in",
      id,
      lines: [{ menuItemId: unknown, quantity: "1" }],
      zoneId: counter.zoneId,
    });
    expect(again).toEqual({
      status: 400,
      json: {
        code: "service_zone.offer_not_allowed",
        params: { menuItemId: unknown, zoneId: counter.zoneId },
      },
    });
    expect(orderRow(id)).toEqual({ status: "open", revision: 0 });
    expect({ ...written(), orders: count("working_orders") }).toEqual(before);
  });
});

describe("growing a bill with a saved full-invoice choice", () => {
  const recipient = {
    taxId: "B12345674",
    legalName: "Customer SL",
    address: "2 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };

  async function chooseFull(id: string) {
    const saved = await send(
      limited,
      venue.cookie,
      "PUT",
      `/api/working-orders/${id}/invoice-choice`,
      {
        revision: orderRow(id)!.revision,
        invoiceType: "F1",
        recipient,
      },
    );
    expect(saved.status).toBe(200);
  }

  function savedChoice(id: string) {
    return venue.db.all(sql`select invoice_type, recipient_tax_id, recipient_legal_name,
      recipient_address, recipient_country_code from working_orders where id = ${id}`)[0];
  }

  it("saves a held F1 basket above the simplified ceiling without issuing it", async () => {
    const id = await parked(limited, counter, { Half: 1 });
    await chooseFull(id);
    const before = written();
    const choice = savedChoice(id);
    const revision = orderRow(id)!.revision;

    const updated = await send(limited, venue.cookie, "PUT", `/api/working-orders/${id}`, {
      dining: "eat_in",
      lines: linesOf(counter, { Half: 2 }),
      revision,
    });

    expect(updated.json.code).toBeUndefined();
    expect(updated.status).toBe(200);
    expect(storedLines(id)).toEqual(["2:1000", "3:1000"]);
    expect(orderRow(id)!.revision).toBe(revision + 1);
    expect(savedChoice(id)).toEqual(choice);
    expect(written()).toEqual(before);

    const paid = await send(limited, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      dining: "eat_in",
      submissionId: id,
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "3200.00",
      basket: { lines: [] },
    });
    expect(paid).toEqual({
      status: 409,
      json: { code: "sale.full_invoice_unavailable", params: {} },
    });
    const card = await payCounter(id, [], { method: "card", entry: "reader" });
    expect(card).toEqual({
      status: 409,
      json: { code: "sale.full_invoice_unavailable", params: {} },
    });
    expect(written()).toEqual(before);
    expect(orderRow(id)!.status).toBe("open");
  });

  it("raises a saved F1 table line above the simplified ceiling without taking money", async () => {
    const { tabId } = await seated(limited, { Half: 1 });
    await chooseFull(tabId);
    const before = written();
    const choice = savedChoice(tabId);

    const updated = await send(
      limited,
      venue.cookie,
      "PUT",
      `/api/working-orders/${tabId}/lines/1`,
      { portionLineNos: [], quantity: "2", revision: orderRow(tabId)!.revision },
    );

    expect(updated.json.code).toBeUndefined();
    expect(updated.status).toBe(200);
    const quantities = venue.db.all<{
      quantity: number;
    }>(sql`select quantity from working_order_lines
      where working_order_id = ${tabId}`);
    expect(quantities.reduce((sum, row) => sum + row.quantity, 0)).toBe(2000);
    expect(savedChoice(tabId)).toEqual(choice);
    expect(written()).toEqual(before);
  });

  it("adds a table round above the simplified ceiling to its saved F1 bill", async () => {
    const { partyId, tabId } = await seated(limited, { Batch: 1 });
    await chooseFull(tabId);
    const before = written();
    const choice = savedChoice(tabId);

    const added = await send(limited, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: partyRevision(partyId),
      groups: [{ lines: linesOf(tables, { Cent: 1 }), release: "fire" }],
    });

    expect(added.json.code).toBeUndefined();
    expect(added.status).toBe(200);
    expect(storedLines(tabId)).toEqual(["1:1000", "2:1000"]);
    expect(savedChoice(tabId)).toEqual(choice);
    expect(written()).toEqual(before);
  });

  it("adds a table round above the simplified ceiling to a saved F1 bill another box opened", async () => {
    const { partyId, tabId } = await seated(limited, { Batch: 1 });
    await chooseFull(tabId);
    const otherBox = await seedNode(venue.db);
    venue.db.run(sql`update working_orders set node_id = ${otherBox} where id = ${tabId}`);
    const before = written();
    const choice = savedChoice(tabId);

    const added = await send(limited, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: partyRevision(partyId),
      groups: [{ lines: linesOf(tables, { Cent: 1 }), release: "fire" }],
    });

    expect(added.json.code).toBeUndefined();
    expect(added.status).toBe(200);
    expect(storedLines(tabId)).toEqual(["1:1000", "2:1000"]);
    expect(savedChoice(tabId)).toEqual(choice);
    expect(written()).toEqual(before);
  });

  it("merges into the destination's saved F1 choice above the simplified ceiling", async () => {
    const { partyId, mainBill, secondBill } = await twoBills({ Half: 1 }, { Batch: 1 });
    await chooseFull(mainBill);
    const before = written();
    const choice = savedChoice(mainBill);

    const merged = await send(
      limited,
      venue.cookie,
      "POST",
      `/api/bills/${mainBill}/merge`,
      await observedBillActionBody(venue.db, `/api/bills/${mainBill}/merge`, {
        fromBillId: secondBill,
        expectedPartyRevision: partyRevision(partyId),
      }),
    );

    expect(merged.json.code).toBeUndefined();
    expect(merged.status).toBe(204);
    expect(storedLines(mainBill)).toEqual(["1:1000", "2:1000"]);
    expect(storedLines(secondBill)).toEqual([]);
    expect(savedChoice(mainBill)).toEqual(choice);
    expect(written()).toEqual(before);
  });

  it("moves a whole dish into a saved F1 destination above the ceiling", async () => {
    const { partyId, mainBill, secondBill } = await twoBills({ Cent: 1 }, { Batch: 1 });
    await chooseFull(mainBill);
    const before = written();
    const choice = savedChoice(mainBill);

    const answer = await moved(limited, partyId, secondBill, mainBill, lineIdsOf(secondBill));

    expect(answer.json.code).toBeUndefined();
    expect(answer.status).toBe(200);
    expect(storedLines(mainBill)).toEqual(["1:1000", "2:1000"]);
    expect(storedLines(secondBill)).toEqual([]);
    expect(savedChoice(mainBill)).toEqual(choice);
    expect(written()).toEqual(before);
  });

  it("keeps the F2 destination ceiling when the source selected F1", async () => {
    const { partyId, mainBill, secondBill } = await twoBills({ Cent: 1 }, { Batch: 1, Half: 1 });
    await chooseFull(secondBill);
    const before = written();
    const choice = savedChoice(secondBill);
    const lote = lineIdsOf(secondBill).slice(0, 1);
    const answer = await moved(limited, partyId, secondBill, mainBill, lote);

    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(storedLines(mainBill)).toEqual(["1:1000"]);
    expect(storedLines(secondBill)).toEqual(["1:1000", "2:1000"]);
    expect(savedChoice(secondBill)).toEqual(choice);
    expect(written()).toEqual(before);
  });
});

describe("an edit that does not raise an order already over the limit", () => {
  it("a held order's update that shrinks it is saved while still over, and again down to the limit", async () => {
    const id = await parked(venue.app, counter, { Half: 3 });
    const shrunk = await send(limited, venue.cookie, "PUT", `/api/working-orders/${id}`, {
      dining: "eat_in",
      lines: linesOf(counter, { Half: 2 }),
      revision: orderRow(id)!.revision,
    });
    expect(shrunk.status).toBe(200);
    expect(storedLines(id).map((entry) => entry.split(":")[1])).toEqual(["1000", "1000"]);

    const atLimit = await send(limited, venue.cookie, "PUT", `/api/working-orders/${id}`, {
      dining: "eat_in",
      lines: linesOf(counter, { Batch: 1 }),
      revision: orderRow(id)!.revision,
    });
    expect(atLimit.status).toBe(200);
  });

  it("a held order's update that raises it further is refused, and the stored lines stay", async () => {
    const id = await parked(venue.app, counter, { Half: 2 });
    const revision = orderRow(id)!.revision;
    const answer = await send(limited, venue.cookie, "PUT", `/api/working-orders/${id}`, {
      dining: "eat_in",
      lines: linesOf(counter, { Half: 2, Cent: 1 }),
      revision,
    });
    expect(answer).toEqual({
      status: 409,
      json: { ...REFUSED, params: { total: "3200.01", limit: "3000.00" } },
    });
    expect(storedLines(id)).toEqual(["1:1000", "2:1000"]);
    expect(orderRow(id)!.revision).toBe(revision);
  });

  it("a partial Cancel item is saved while the bill stays over", async () => {
    const { tabId } = await seated(venue.app, { Half: 3 });
    const answer = await cancelItemHttp(venue.db, limited, venue.cookie, tabId, 1, "1");
    expect(answer.status).toBe(200);
    expect(storedLines(tabId)).toEqual(["1:2000"]);
  });

  it("a quantity raised on one line of a bill already over is refused, and the quantity stays", async () => {
    const { tabId } = await seated(venue.app, { Half: 2 });
    const answer = await send(
      limited,
      venue.cookie,
      "PUT",
      `/api/working-orders/${tabId}/lines/1`,
      { portionLineNos: [], quantity: "3", revision: orderRow(tabId)!.revision },
    );
    expect(answer.status).toBe(409);
    expect(answer.json.code).toBe(REFUSED.code);
    expect(storedLines(tabId)).toEqual(["1:2000"]);
  });

  it("a round of a free dish on a bill already over is sent", async () => {
    const { partyId, tabId } = await seated(venue.app, { Half: 2 });
    const answer = await send(limited, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: partyRevision(partyId),
      groups: [{ lines: linesOf(tables, { Free: 1 }), release: "fire" }],
    });
    expect(answer.status).toBe(200);
    expect(storedLines(tabId)).toEqual(["1:2000", "2:1000"]);
  });

  it("moving a free whole line onto a bill already over is done", async () => {
    const { partyId, mainBill, secondBill } = await twoBills({ Half: 2 }, { Free: 1 });
    const answer = await moved(limited, partyId, secondBill, mainBill, lineIdsOf(secondBill));
    expect(answer.status).toBe(200);
    expect(storedLines(mainBill)).toEqual(["1:2000", "2:1000"]);
    expect(storedLines(secondBill)).toEqual([]);
  });

  it("moving a dish off a bill over the limit is done, the bill it leaves staying over", async () => {
    const { partyId, mainBill, secondBill } = await twoBills({ Cent: 1 }, { Half: 1, Batch: 2 });
    const [mitad] = lineIdsOf(secondBill);
    const answer = await moved(limited, partyId, secondBill, mainBill, [mitad!]);
    expect(answer.status).toBe(200);
    expect(storedLines(mainBill)).toEqual(["1:1000", "2:1000"]);
    expect(storedLines(secondBill)).toEqual(["2:2000"]);
  });
});

const paymentSend = observedPaymentSender(() => venue.db, rawGroupSend);
const send = observedGroupSender(
  () => venue.db,
  async (app, cookie, method, path, body) => {
    const direct = /^\/api\/working-orders\/([^/]+)\/(?:invoice-choice|lines\/\d+)$/.exec(path);
    if (direct !== null && body !== null && typeof body === "object" && !Array.isArray(body)) {
      body = {
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, direct[1]!)),
        ...body,
      };
    }
    return paymentSend(app, cookie, method, path, body);
  },
);
