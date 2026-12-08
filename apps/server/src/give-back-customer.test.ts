import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { invoiceCorrections, sales, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { correctiveRecipientsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { refundProvidersOf } from "./bill-refunds.js";
import type { GiveBackPart, GiveBackRequest } from "./give-back-plan.js";
import { openCorrectionPart, parseGiveBackWrite } from "./give-back-press.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { ask } from "./testing/full-invoice-give-back.js";
import { adminSessionOf, seedFullInvoiceCorrection } from "./testing/invoice-correction.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

/** How many times core's `correctionRestates` was asked since `restates.calls` was last zeroed. */
const restates = vi.hoisted(() => ({ calls: 0 }));
vi.mock("@waitron/core", async (importOriginal) => {
  const real = await importOriginal<typeof import("@waitron/core")>();
  return {
    ...real,
    correctionRestates: (...args: Parameters<typeof real.correctionRestates>) => {
      restates.calls += 1;
      return real.correctionRestates(...args);
    },
  };
});

let venue: BillVenue;
let reasonId: string;
/** The administrator, holding every right, signed in on the first till. */
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
      adminCookie = await fixture.adminTillCookie(tx, venue);
    });
  },
});

afterEach(() => {
  venue.card.scriptLookups(null);
});

/** The customer every full invoice here names, as its latest version stores them. */
const HARBOUR = {
  taxId: fixture.CUSTOMER_TAX_ID,
  legalName: "Harbour Foods",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const FIXED = {
  ...HARBOUR,
  legalName: "Harbour Foods Ltd",
  address: "4 Quay Street, 28013 Madrid, Madrid",
};
/** A press carrying `customer`, corrected from the customer the preview showed, Harbour Foods. */
const fixing = (customer: typeof HARBOUR = FIXED) => ({ customer, customerShown: HARBOUR });

/** Harbour Foods at another address, as Change customer corrects them. */
const MOVED = { ...HARBOUR, address: "9 Dock Road, 28013 Madrid, Madrid" };

const supervisor = () => ({ personId: venue.adminId, pin: "1234" });
const fullInvoice = async (...parts: fixture.Part[]) =>
  (await fixture.fullInvoice(venue, ...parts)).saleId;

/** The press body for `request`, previewed as it is, plus `more`. */
async function bodyFor(saleId: string, request: GiveBackRequest, more: object = {}) {
  return {
    ...(await fixture.giveBackBody(venue, adminCookie, saleId, request, reasonId)),
    ...(request.way === "cash" ? {} : { manualConfirmed: true, override: supervisor() }),
    ...more,
  };
}

const press = (saleId: string, body: object) =>
  send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/give-back`, body);

const recipientsOf = (saleId: string) => correctiveRecipientsOf(venue.db, saleId);

const changeCustomer = (saleId: string, recipient: typeof HARBOUR) =>
  send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/customer-change`, {
    submissionId: randomUUID(),
    recipient,
  });

function moneyOf(saleId: string) {
  return venue.db.all<{ applied: number; state: string }>(
    sql`select applied_amount as applied, state from refunds where sale_id = ${saleId}`,
  );
}

const correctionsOf = (saleId: string) =>
  venue.db
    .select({
      customer: invoiceCorrections.customer,
      corrective: invoiceCorrections.correctiveSaleId,
    })
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.originalSaleId, saleId));

async function storedCustomerOf(saleId: string) {
  const [row] = await venue.db
    .select({ legalName: sales.counterpartyLegalName, address: sales.counterpartyAddress })
    .from(sales)
    .where(eq(sales.id, saleId));
  return row;
}

/** Expects `body` refused with `code` on `saleId`, before any money moved or a correction opened. */
async function expectRefusedBeforeMoney(saleId: string, body: object, code: string) {
  const answer = await press(saleId, body);
  expect(answer.json, JSON.stringify(answer.json)).toMatchObject({ code });
  expect(moneyOf(saleId)).toEqual([]);
  expect(await correctionsOf(saleId)).toEqual([]);
  expect(recipientsOf(saleId)).toEqual([]);
}

describe("Give money back carrying a corrected customer", () => {
  it("files one R1 'S' restating the figures and naming the corrected customer", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });

    const answer = await press(saleId, await bodyFor(saleId, ask("goodwill", "5.00", fixing())));

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(recipientsOf(saleId)).toEqual([
      {
        type: "R1",
        by: "replacement",
        number: expect.any(String),
        customers: [{ name: "Harbour Foods Ltd", taxId: HARBOUR.taxId }],
        corrects: [expect.any(String)],
      },
    ]);
    const [restated] = venue.db.all<{ total: number; restated: number }>(
      sql`select total, restated_total as restated from sales where corrects_sale_id = ${saleId}`,
    );
    expect(restated).toEqual({ total: -500, restated: 3200 });
    const [row] = await correctionsOf(saleId);
    expect(row!.customer).toEqual({
      taxId: HARBOUR.taxId,
      legalName: "Harbour Foods Ltd",
      countryCode: "ES",
      address: FIXED.address,
    });
    expect(await storedCustomerOf(row!.corrective!)).toEqual({
      legalName: "Harbour Foods Ltd",
      address: FIXED.address,
    });
    const read = await send(
      venue.app,
      adminCookie,
      "GET",
      `/api/transactions/${saleId}/customer-change`,
    );
    expect(read.json).toMatchObject({ customer: FIXED });
  });

  it("names the corrected customer when a late card answer files it", async () => {
    const saleId = await fullInvoice({ reader: "37.00" });
    const card = fixture.tenderOf(venue, saleId, "card");
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const answer = await press(
      saleId,
      await bodyFor(saleId, ask("goodwill", "10.00", { way: card, ...fixing() })),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(recipientsOf(saleId)).toEqual([]);
    const [leg] = venue.db.all<{ id: string }>(
      sql`select id from refunds where sale_id = ${saleId}`,
    );
    venue.card.scriptLookups({
      kind: "match",
      providerRefundRef: `confirmed-${leg!.id}`,
      outcome: "completed",
      providerStatus: "succeeded",
    });

    await recoverTenderRefunds({
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
      cfg: venue.cfg,
      refundProviderFor: refundProvidersOf({ pool: venue.pool }),
    });

    expect(recipientsOf(saleId)).toEqual([
      expect.objectContaining({
        type: "R1",
        by: "replacement",
        customers: [{ name: "Harbour Foods Ltd", taxId: HARBOUR.taxId }],
      }),
    ]);
  });

  it("names the corrected customer when cash makes up the rest a card could not hold", async () => {
    const saleId = await fullInvoice({ card: "17.00" }, { cash: "20.00" });
    const way = fixture.tenderOf(venue, saleId, "card");
    const answer = await press(
      saleId,
      await bodyFor(saleId, ask("goodwill", "25.00", { way, ...fixing() })),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(recipientsOf(saleId)).toEqual([]);
    const [open] = venue.db.all<{ id: string }>(
      sql`select id from invoice_corrections where original_sale_id = ${saleId}`,
    );

    const cash = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/invoice-corrections/${open!.id}/cash`,
      { submissionId: randomUUID(), amount: "8.00", override: supervisor() },
    );

    expect(cash.status, JSON.stringify(cash.json)).toBe(200);
    expect(recipientsOf(saleId)).toEqual([
      expect.objectContaining({
        type: "R1",
        by: "replacement",
        customers: [{ name: "Harbour Foods Ltd", taxId: HARBOUR.taxId }],
      }),
    ]);
  });

  it("refuses another tax number before the card reader is asked for any money", async () => {
    const saleId = await fullInvoice({ reader: "37.00" });
    const way = fixture.tenderOf(venue, saleId, "card");
    const body = await bodyFor(saleId, ask("goodwill", "5.00", { way }), {
      ...fixing({ ...FIXED, taxId: "A58818501" }),
    });

    expect((await press(saleId, body)).status).toBe(409);
    await expectRefusedBeforeMoney(saleId, body, "sale.customer_different");
  });

  it("refuses a give-back of everything left carrying a customer before any money moves", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });
    const body = await bodyFor(saleId, ask("goodwill", "37.00"), fixing());

    await expectRefusedBeforeMoney(saleId, body, "give_back.customer_not_correctable");
  });

  it("refuses a customer the refund's corrective could not restate before the card reader is asked", async () => {
    const saleId = await fullInvoice({ reader: "37.00" });
    const way = fixture.tenderOf(venue, saleId, "card");
    const body = await bodyFor(saleId, ask("goodwill", "36.95", { way }), fixing());

    expect((await press(saleId, body)).status).toBe(409);
    await expectRefusedBeforeMoney(saleId, body, "give_back.customer_not_correctable");
  });

  it("files by differences naming the invoice's customer when the money back could not be restated", async () => {
    const saleId = await fullInvoice({ cash: "36.95" }, { reader: "0.05" });
    const answer = await press(saleId, await bodyFor(saleId, ask("goodwill", "36.99", fixing())));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [row] = await correctionsOf(saleId);
    const [open] = venue.db.all<{ id: string }>(
      sql`select id from invoice_corrections where original_sale_id = ${saleId}`,
    );
    const read = await send(venue.app, adminCookie, "GET", `/api/invoice-corrections/${open!.id}`);
    const shown = read.json as { fileNow: { gross: string; vatBreakdown: unknown } };
    expect(shown.fileNow.gross).toBe("36.95");

    const filed = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/invoice-corrections/${open!.id}/file`,
      { expectedSplit: shown.fileNow.vatBreakdown },
    );

    expect(filed.status, JSON.stringify(filed.json)).toBe(200);
    expect(row!.customer).toMatchObject({ legalName: "Harbour Foods Ltd" });
    expect(recipientsOf(saleId)).toEqual([
      expect.objectContaining({
        type: "R1",
        by: "differences",
        customers: [{ name: "Harbour Foods", taxId: HARBOUR.taxId }],
      }),
    ]);
  });

  it("refuses a fix after a correction by differences before any money moves", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });
    await seedFullInvoiceCorrection(venue, brandSaleId(saleId), "3.00", {
      sessionId: await adminSessionOf(venue),
    });
    const body = await bodyFor(saleId, ask("goodwill", "5.00"), fixing());
    const filed = recipientsOf(saleId);

    const answer = await press(saleId, body);

    expect(answer.json).toMatchObject({ code: "sale.customer_fix_after_difference" });
    expect(moneyOf(saleId)).toEqual([]);
    expect(await correctionsOf(saleId)).toEqual([]);
    expect(recipientsOf(saleId)).toEqual(filed);
  });

  it("refuses a customer on a receipt before any money moves", async () => {
    const saleId = await receiptSale();
    const body = await bodyFor(saleId, ask("goodwill", "5.00"), fixing());

    const answer = await press(saleId, body);

    expect(answer.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "customer" },
    });
    expect(moneyOf(saleId)).toEqual([]);
    expect(await correctionsOf(saleId)).toEqual([]);
  });

  it("files as without one a customer the invoice already names, storing them as sent", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });

    const answer = await press(
      saleId,
      await bodyFor(saleId, ask("goodwill", "5.00", fixing(HARBOUR))),
    );

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(recipientsOf(saleId)).toEqual([
      expect.objectContaining({
        by: "replacement",
        customers: [{ name: "Harbour Foods", taxId: HARBOUR.taxId }],
      }),
    ]);
    const [row] = await correctionsOf(saleId);
    expect(row!.customer).toEqual(HARBOUR);
    expect(await storedCustomerOf(row!.corrective!)).toEqual({
      legalName: HARBOUR.legalName,
      address: HARBOUR.address,
    });
  });

  it("answers a resend with the same customer as the first, and refuses one naming another", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });
    const body = await bodyFor(saleId, ask("goodwill", "5.00", fixing()));
    const first = await press(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);

    expect(await press(saleId, body)).toEqual(first);
    const renamed = await press(saleId, {
      ...body,
      customer: { ...FIXED, legalName: "Harbour Foods Limited" },
    });
    expect(renamed.json).toMatchObject({ code: "submission.id_reused" });
    expect(recipientsOf(saleId)).toHaveLength(1);
  });

  it("answers a resend of a customer the invoice already names as the first", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });
    const body = await bodyFor(saleId, ask("goodwill", "5.00", fixing(HARBOUR)));
    const first = await press(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);

    expect(await press(saleId, body)).toEqual(first);
    expect(recipientsOf(saleId)).toHaveLength(1);
  });

  it.each([
    ["the invoice's own details", fixing(HARBOUR)],
    ["a corrected customer", fixing()],
    ["no customer", {}],
  ])(
    "answers a resend naming %s as the first after a declined card leg and a later change of customer",
    async (_, carried) => {
      const saleId = await fullInvoice({ reader: "37.00" });
      const way = fixture.tenderOf(venue, saleId, "card");
      const body = await bodyFor(saleId, ask("goodwill", "5.00", { way, ...carried }));
      venue.card.scriptNextRefund({ made: "failed", answer: "made" });
      const first = await press(saleId, body);
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      expect(first.json).toMatchObject({ parts: [{ kind: "correction", state: "failed" }] });
      expect(await press(saleId, body)).toEqual(first);

      const moved = await changeCustomer(saleId, MOVED);
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);

      expect(await press(saleId, body)).toEqual(first);
    },
  );

  it("refuses give_back.customer_changed when the invoice's customer was corrected after the preview, writing nothing", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });
    const body = await bodyFor(saleId, ask("goodwill", "5.00"));
    const moved = await changeCustomer(saleId, MOVED);
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    const filed = recipientsOf(saleId);

    const answer = await press(saleId, {
      ...body,
      ...fixing({ ...HARBOUR, legalName: "Harbour Foods Ltd" }),
    });

    expect(answer.json).toMatchObject({ code: "give_back.customer_changed", params: { saleId } });
    expect(answer.status).toBe(409);
    expect(moneyOf(saleId)).toEqual([]);
    expect(await correctionsOf(saleId)).toEqual([]);
    expect(recipientsOf(saleId)).toEqual(filed);
  });

  it.each([
    ["customer", { customer: FIXED }],
    ["customerShown", { customerShown: HARBOUR }],
  ])("refuses %s sent without the other before any money moves", async (_, more) => {
    const saleId = await fullInvoice({ cash: "37.00" });
    const body = { ...(await bodyFor(saleId, ask("goodwill", "5.00"))), ...more };

    const answer = await press(saleId, body);

    expect(answer.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "customerShown" },
    });
    expect(moneyOf(saleId)).toEqual([]);
    expect(await correctionsOf(saleId)).toEqual([]);
  });
});

describe("the transaction that opens a reader press's correction checks its customer again", () => {
  /** Opens the correction `body` (checked at its preview) previewed, as a reader press's part does
   * in the transaction that then reserves its card refund. */
  async function openAsPressed(saleId: string, body: { expected: GiveBackPart[] }) {
    const pressed = parseGiveBackWrite(body as unknown as Record<string, unknown>, venue.backend);
    const part = body.expected.find((row) => row.kind === "correction")!;
    const deps = {
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
    };
    return inTx(venue, (tx) =>
      openCorrectionPart(
        tx,
        deps,
        venue.cfg,
        venue.clock.now(),
        brandSaleId(saleId),
        pressed,
        part,
        {
          personId: venue.adminId,
          authorization: {
            authorizedBy: venue.adminId,
            permission: "sale.rectify",
            viaOverride: false,
          },
        },
      ),
    );
  }

  it("refusing a fix a correction by differences filed since the press check rules out, opening nothing", async () => {
    const saleId = await fullInvoice({ cash: "36.95" }, { reader: "0.05" });
    const way = fixture.tenderOf(venue, saleId, "card");
    const body = await bodyFor(saleId, ask("goodwill", "0.01", { way, ...fixing() }));
    const other = await press(saleId, await bodyFor(saleId, ask("goodwill", "36.95")));
    expect(other.status, JSON.stringify(other.json)).toBe(200);
    const filed = recipientsOf(saleId);
    expect(filed).toEqual([expect.objectContaining({ by: "differences" })]);

    await expect(openAsPressed(saleId, body)).rejects.toMatchObject({
      code: "sale.customer_fix_after_difference",
    });
    expect(await correctionsOf(saleId)).toHaveLength(1);
    expect(recipientsOf(saleId)).toEqual(filed);
  });

  it("refusing give_back.customer_changed when the customer was corrected since the press check, opening nothing", async () => {
    const saleId = await fullInvoice({ reader: "37.00" });
    const way = fixture.tenderOf(venue, saleId, "card");
    const body = await bodyFor(saleId, ask("goodwill", "5.00", { way, ...fixing() }));
    expect((await changeCustomer(saleId, MOVED)).status).toBe(200);

    await expect(openAsPressed(saleId, body)).rejects.toMatchObject({
      code: "give_back.customer_changed",
      params: { saleId },
    });
    expect(await correctionsOf(saleId)).toEqual([]);
  });
});

describe("a press carrying a corrected customer asks whether its corrective restates", () => {
  it.each([
    ["once in cash, opening its correction in the press's own transaction", { cash: "37.00" }, 1],
    [
      "once on a hand-keyed card, opening its correction in the press's own transaction",
      { card: "37.00" },
      1,
    ],
    [
      "twice on a card reader, opening its correction in a transaction of its own",
      { reader: "37.00" },
      2,
    ],
  ] as const)("%s", async (_, paid, asked) => {
    const saleId = await fullInvoice(paid);
    const way = "cash" in paid ? "cash" : fixture.tenderOf(venue, saleId, "card");
    const body = await bodyFor(saleId, ask("goodwill", "5.00", { way, ...fixing() }));
    restates.calls = 0;

    const answer = await press(saleId, body);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(restates.calls).toBe(asked);
  });
});

describe("the give-back preview offers a customer fix", () => {
  const preview = (saleId: string, request: GiveBackRequest) =>
    send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/give-back/preview`, request);

  it("with the latest version's customer when the give-back leaves money standing", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });

    expect((await preview(saleId, ask("goodwill", "5.00"))).json).toMatchObject({
      customerFix: HARBOUR,
    });
  });

  it("not when the give-back takes everything left", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });

    const shown = await preview(saleId, ask("goodwill", "37.00"));

    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json.customerFix).toBeUndefined();
  });

  it("not when the refund's corrective could not restate the invoice", async () => {
    const saleId = await fullInvoice({ cash: "37.00" });

    const shown = await preview(saleId, ask("goodwill", "36.95"));

    expect(shown.status, JSON.stringify(shown.json)).toBe(200);
    expect(shown.json.customerFix).toBeUndefined();
    expect((await preview(saleId, ask("goodwill", "36.99"))).json).toMatchObject({
      customerFix: HARBOUR,
    });
  });
});

describe("the rest a reader's pending extra leaves", () => {
  it("keeps the corrected customer", async () => {
    const billId = await tabWith(venue, "Steak", "House salad");
    await fixture.chooseFullInvoice(venue, billId);
    await fixture.payPart(venue, billId, { reader: "40.00" }, { applied: "37.00", tip: "3.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const way = fixture.tenderOf(venue, saleId, "card");
    const body = await bodyFor(
      saleId,
      ask("goodwill", "10.00", { extra: "3.00", way, ...fixing() }),
    );
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });

    const answer = await press(saleId, body);

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect((answer.json as { rest: GiveBackRequest }).rest).toEqual({
      purpose: "goodwill",
      amount: "10.00",
      extra: "0.00",
      way,
      customer: FIXED,
      customerShown: HARBOUR,
    });
  });
});

/** A paid receipt, naming nobody; its sale. */
async function receiptSale() {
  const billId = await tabWith(venue, "Steak", "House salad");
  await fixture.payPart(venue, billId, { cash: "37.00" });
  return fixture.saleOf(venue, billId);
}
