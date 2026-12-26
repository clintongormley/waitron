import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { devices, sales, taxpayer, workingOrders } from "@waitron/db";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readBillEditState } from "./bill-editing.js";
import { carryMergeInvoice } from "./merge-invoice.js";
import { seedGivenAwayLine } from "./testing/cancel-line.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  tartaByReaderBody,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import { seedSessionDevice, sessionCookieForTest } from "./testing/session-device.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { setOrderInvoiceChoice, setOrderReceiptLanguage } from "./working-order-invoice.js";
import "./errors.js";

// A payment, Print the bill or an unpaid departure names the invoice the till showed for the bill
// (`shownInvoice`); the box refuses it when the bill's invoice has since been changed elsewhere.
let venue: BillVenue;
/** A till allowed every action, printing on the venue's receipt printer: Print the bill's. */
let printingCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "1 Fiscal Street, 28013 Madrid, Madrid" }),
    );
    const deviceId = await seedSessionDevice(db);
    const [printer] = await db
      .select({ id: devices.receiptPrinterId })
      .from(devices)
      .where(eq(devices.id, venue.deviceId));
    await db.update(devices).set({ receiptPrinterId: printer!.id }).where(eq(devices.id, deviceId));
    const session = await inTx(venue, (tx) =>
      loginWithPin(tx, { deviceId, personId: venue.operatorId, pin: "5555" }),
    );
    printingCookie = await sessionCookieForTest(db, session.token);
  },
});

const CUSTOMER = {
  taxId: "B12345674",
  legalName: "Example Trading SL",
  address: "2 Main Street, 28013 Madrid, Madrid",
  countryCode: "ES",
};
const SHOWN_CUSTOMER = { taxId: CUSTOMER.taxId };

/** Saves the bill's invoice as another till would: a full invoice to `recipient`, or a receipt. */
async function choose(billId: string, recipient: typeof CUSTOMER | null): Promise<void> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, billId, {
    revision: row!.revision,
    invoiceType: recipient === null ? "F2" : "F1",
    recipient,
    operatorId: venue.operatorId,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
  });
}

function count(table: string, where = sql`1 = 1`): number {
  const [row] = venue.db.all<{ count: number }>(
    sql`select count(*) as count from ${sql.raw(table)} where ${where}`,
  );
  return Number(row!.count);
}

/** What a refused request must leave untouched: payments, sales, drawer jobs and reader charges. */
function written() {
  return {
    payments: count("bill_payments"),
    sales: count("sales"),
    drawerJobs: count("print_jobs", sql`kind = 'drawer'`),
    charges: venue.card.collectCalls.length,
  };
}

function pay(billId: string, body: Record<string, unknown>): Promise<Answer> {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    tip: "0.00",
    ...body,
  });
}

async function payForTarta(billId: string, extra: Record<string, unknown>): Promise<Answer> {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/item-payments`, {
    ...(await tartaByReaderBody(venue, billId)),
    ...extra,
  });
}

async function partyBody(billId: string) {
  const { editorVersion, draftId, draftRevision } = await inTx(venue, (tx) =>
    readBillEditState(tx, billId),
  );
  return {
    billId,
    expectedPartyRevision: await partyRevisionOf(venue, billId),
    expectedEdits: [{ billId, editorVersion, draftId, draftRevision }],
  };
}

interface Path {
  name: string;
  bill: () => Promise<{ billId: string; partyId: string }>;
  /** Sends the path's request for `billId`, naming `shownInvoice` when it is not undefined. */
  send: (bill: { billId: string; partyId: string }, shown: unknown) => Promise<Answer>;
}

const withShown = (shown: unknown) => (shown === undefined ? {} : { shownInvoice: shown });

async function partyOf(billId: string): Promise<{ billId: string; partyId: string }> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return { billId, partyId: row!.partyId! };
}

const tab = async (...names: string[]) => partyOf(await tabWith(venue, ...names));
const seated = async (name: string) => {
  const { tabId, partyId } = await seatedWith(venue, name);
  return { billId: tabId, partyId };
};

const PATHS: Path[] = [
  {
    name: "a cash payment",
    bill: () => tab("Seafood rice"),
    send: ({ billId }, shown) =>
      pay(billId, { method: "cash", tendered: "35.00", applied: "35.00", ...withShown(shown) }),
  },
  {
    name: "a hand-keyed card",
    bill: () => tab("Seafood rice"),
    send: ({ billId }, shown) =>
      pay(billId, {
        method: "card",
        entry: "manual",
        externalRef: `OP-${randomUUID().slice(0, 8)}`,
        applied: "35.00",
        ...withShown(shown),
      }),
  },
  {
    name: "a reader card",
    bill: () => tab("Seafood rice"),
    send: ({ billId }, shown) =>
      pay(billId, { method: "card", entry: "reader", applied: "35.00", ...withShown(shown) }),
  },
  {
    name: "a zero bill",
    bill: async () => {
      const bill = await seated("Small beer");
      await seedGivenAwayLine(venue, bill.billId, 1);
      return bill;
    },
    send: ({ billId }, shown) =>
      pay(billId, {
        kind: "contribution",
        shareOf: undefined,
        amount: "0.00",
        method: "card",
        entry: "manual",
        externalRef: `OP-${randomUUID().slice(0, 8)}`,
        applied: "0.00",
        ...withShown(shown),
      }),
  },
  {
    name: "Pay for items in cash",
    bill: () => tab("Seafood rice", TORTE),
    send: ({ billId }, shown) =>
      payForTarta(billId, {
        method: "cash",
        entry: undefined,
        tendered: "18.00",
        ...withShown(shown),
      }),
  },
  {
    name: "Pay for items by reader",
    bill: () => tab("Seafood rice", TORTE),
    send: ({ billId }, shown) => payForTarta(billId, withShown(shown)),
  },
  {
    name: "Print the bill",
    bill: () => seated("Red wine bottle"),
    send: async ({ billId, partyId }, shown) =>
      send(venue.app, printingCookie, "POST", `/api/parties/${partyId}/end-meal`, {
        ...(await partyBody(billId)),
        submissionId: randomUUID(),
        printAnyway: true,
        ...withShown(shown),
      }),
  },
  {
    name: "an unpaid departure",
    bill: () => seated("Red wine bottle"),
    send: async ({ billId, partyId }, shown) =>
      send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
        ...(await partyBody(billId)),
        reason: "Guest left without paying",
        override: { personId: venue.adminId, pin: "1234" },
        ...withShown(shown),
      }),
  },
];

describe("a request naming the invoice the till showed", () => {
  it.each(PATHS)(
    "refuses $name once another till changed the bill's invoice, and takes the current one",
    async (path) => {
      const bill = await path.bill();
      await choose(bill.billId, CUSTOMER);
      await choose(bill.billId, null);
      const before = written();

      const refused = await path.send(bill, SHOWN_CUSTOMER);

      expect(refused).toEqual({
        status: 409,
        json: { code: "invoice.choice_changed", params: { workingOrderId: bill.billId } },
      });
      expect(written()).toEqual(before);

      const taken = await path.send(bill, null);
      expect(taken.status, JSON.stringify(taken.json)).toBe(200);
    },
  );

  it.each([PATHS[6]!, PATHS[7]!])("refuses $name before it writes to the party", async (path) => {
    const bill = await path.bill();
    await choose(bill.billId, CUSTOMER);
    venue.db.run(
      sql`create trigger refuse_party_writes before update on parties
          begin select raise(abort, 'party written before the invoice check'); end`,
    );
    let refused: Answer;
    try {
      refused = await path.send(bill, null);
    } finally {
      venue.db.run(sql`drop trigger refuse_party_writes`);
    }

    expect(refused).toEqual({
      status: 409,
      json: { code: "invoice.choice_changed", params: { workingOrderId: bill.billId } },
    });
  });

  it("refuses a receipt shown for a bill now set for a full invoice", async () => {
    const bill = await tab("Seafood rice");
    await choose(bill.billId, CUSTOMER);

    const refused = await PATHS[0]!.send(bill, null);

    expect(refused.json).toEqual({
      code: "invoice.choice_changed",
      params: { workingOrderId: bill.billId },
    });
  });

  it("takes a full invoice whose customer has a new legal name and address under the same tax number", async () => {
    const bill = await tab("Seafood rice");
    await choose(bill.billId, CUSTOMER);
    await choose(bill.billId, {
      ...CUSTOMER,
      legalName: "Example Trading Group SL",
      address: "9 Harbour Road, 08001 Barcelona, Barcelona",
    });

    const taken = await PATHS[0]!.send(bill, SHOWN_CUSTOMER);

    expect(taken.status, JSON.stringify(taken.json)).toBe(200);
  });

  it("refuses a full invoice to another tax number, or the same one under another document kind", async () => {
    const bill = await tab("Seafood rice");
    await choose(bill.billId, CUSTOMER);

    for (const shown of [
      { taxId: "12345678Z" },
      { taxId: CUSTOMER.taxId, identifierType: "03", identifierCountryCode: "FR" },
    ]) {
      const refused = await PATHS[0]!.send(bill, shown);
      expect(refused.json).toEqual({
        code: "invoice.choice_changed",
        params: { workingOrderId: bill.billId },
      });
    }
  });

  it("answers a recorded payment's resend as it answered the first, though the invoice changed since", async () => {
    const { billId } = await tab("Seafood rice");
    const body = {
      submissionId: randomUUID(),
      kind: "contribution",
      shareOf: undefined,
      amount: "10.00",
      method: "cash",
      tendered: "10.00",
      applied: "10.00",
      shownInvoice: null,
    };
    const first = await pay(billId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    await choose(billId, CUSTOMER);

    const resent = await pay(billId, body);

    expect(resent.status).toBe(200);
    expect((resent.json.payment as { id: string }).id).toBe(
      (first.json.payment as { id: string }).id,
    );
  });

  it.each([PATHS[0]!, PATHS[4]!, PATHS[6]!, PATHS[7]!])(
    "refuses a malformed shown invoice on $name as an invalid request",
    async (path) => {
      const bill = await path.bill();
      for (const shown of ["F1", { taxId: 5 }, { taxId: "B12345674", identifierType: 3 }]) {
        expect(await path.send(bill, shown)).toEqual({
          status: 400,
          json: { code: "management.request_invalid", params: { field: "shownInvoice" } },
        });
      }
    },
  );

  it("answers a payment naming a shown invoice for an unknown bill as not found", async () => {
    const billId = randomUUID();

    const answer = await PATHS[0]!.send({ billId, partyId: randomUUID() }, null);

    expect(answer).toEqual({
      status: 404,
      json: { code: "working_order.not_found", params: { workingOrderId: billId } },
    });
  });

  it("does not compare a request that names no shown invoice", async () => {
    const bill = await tab("Seafood rice");
    await choose(bill.billId, CUSTOMER);

    const taken = await PATHS[0]!.send(bill, undefined);

    expect(taken.status, JSON.stringify(taken.json)).toBe(200);
  });
});

describe("a source bill while Pay for items' reader card is out", () => {
  /** The customer the sale issued for `billId` names: null for a receipt, undefined with no sale. */
  async function issuedCustomerOf(billId: string): Promise<string | null | undefined> {
    const [sale] = await inTx(venue, (tx) =>
      tx
        .select({ customer: sales.counterpartyTaxId })
        .from(sales)
        .where(eq(sales.workingOrderId, billId)),
    );
    return sale === undefined ? undefined : sale.customer;
  }

  /** Takes the tarta by reader with the receipt shown, runs `whileHeld` while the reader holds
   * the card, then lets it capture; answers the settled items payment and `whileHeld`'s refusal. */
  async function tartaByHeldReader(sourceId: string, whileHeld: () => Promise<void>) {
    const release = venue.card.holdNextCollect();
    const calls = venue.card.collectCalls.length;
    const paying = payForTarta(sourceId, { shownInvoice: null });
    let refusal: unknown;
    try {
      await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
      await whileHeld().catch((error: unknown) => {
        refusal = error;
      });
    } finally {
      release();
    }
    const paid = await paying;
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    return { refusal, itemsBillId: paid.json.billId as string };
  }

  it("refuses a full invoice saved on the source, which the capture then issues as the receipt shown", async () => {
    const { billId: sourceId } = await tab("Small beer", TORTE);
    const contributed = await pay(sourceId, {
      kind: "contribution",
      shareOf: undefined,
      amount: "3.00",
      method: "cash",
      tendered: "3.00",
      applied: "3.00",
    });
    expect(contributed.status, JSON.stringify(contributed.json)).toBe(200);

    const { refusal } = await tartaByHeldReader(sourceId, () => choose(sourceId, CUSTOMER));

    expect(refusal).toMatchObject({ code: "order.payment_in_flight" });
    expect(await issuedCustomerOf(sourceId)).toBeNull();
  });

  it("takes the same change on a source still owing once the items payment has settled", async () => {
    const { billId: sourceId } = await tab("Small beer", TORTE);

    const { refusal } = await tartaByHeldReader(sourceId, () => choose(sourceId, CUSTOMER));
    expect(refusal).toMatchObject({ code: "order.payment_in_flight" });

    await choose(sourceId, CUSTOMER);
    const [source] = await inTx(venue, (tx) =>
      tx
        .select({ invoiceType: workingOrders.invoiceType })
        .from(workingOrders)
        .where(eq(workingOrders.id, sourceId)),
    );
    expect(source!.invoiceType).toBe("F1");
  });

  it("refuses a merge that would keep the other bill's full invoice on the source", async () => {
    const { billId: sourceId } = await tab("Small beer", TORTE);
    const [into] = await inTx(venue, (tx) =>
      tx
        .select({
          id: workingOrders.id,
          invoiceType: workingOrders.invoiceType,
          recipientTaxId: workingOrders.recipientTaxId,
          recipientLegalName: workingOrders.recipientLegalName,
          recipientAddress: workingOrders.recipientAddress,
          recipientCountryCode: workingOrders.recipientCountryCode,
          recipientIdentifierType: workingOrders.recipientIdentifierType,
          recipientIdentifierCountryCode: workingOrders.recipientIdentifierCountryCode,
          invoiceDelivery: workingOrders.invoiceDelivery,
          receiptLocale: workingOrders.receiptLocale,
        })
        .from(workingOrders)
        .where(eq(workingOrders.id, sourceId)),
    );
    const from = {
      ...into!,
      id: randomUUID(),
      invoiceType: "F1" as const,
      recipientTaxId: CUSTOMER.taxId,
      recipientLegalName: CUSTOMER.legalName,
      recipientAddress: CUSTOMER.address,
      recipientCountryCode: CUSTOMER.countryCode,
    };

    const { refusal } = await tartaByHeldReader(sourceId, () =>
      inTx(venue, (tx) => carryMergeInvoice(tx, sourceId, { into: into!, from, keepFrom: true })),
    );

    expect(refusal).toMatchObject({ code: "order.payment_in_flight" });
    const [source] = await inTx(venue, (tx) =>
      tx
        .select({ invoiceType: workingOrders.invoiceType })
        .from(workingOrders)
        .where(eq(workingOrders.id, sourceId)),
    );
    expect(source!.invoiceType).toBe("F2");
  });
});

describe("a bill reopened in place", () => {
  async function reopened(): Promise<{ billId: string; revision: number }> {
    const { tabId } = await seatedWith(venue, TORTE);
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      tabId,
      venue.operatorId,
    );
    const answer = await reopenInPlace(venue, tabId);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const [row] = await inTx(venue, (tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, tabId)),
    );
    return { billId: tabId, revision: row!.revision };
  }

  it.each([
    [
      "the invoice choice",
      (billId: string, authority: { revision: number; expectedEdit: unknown }) =>
        setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, billId, {
          ...authority,
          invoiceType: "F1",
          recipient: CUSTOMER,
          operatorId: venue.operatorId,
        } as Parameters<typeof setOrderInvoiceChoice>[4]),
    ],
    [
      "the receipt language",
      (billId: string, authority: { revision: number; expectedEdit: unknown }) =>
        setOrderReceiptLanguage(venue.db, billId, {
          ...authority,
          language: null,
          operatorId: venue.operatorId,
        } as Parameters<typeof setOrderReceiptLanguage>[2]),
    ],
  ])("refuses %s bill.reopened, writing nothing", async (_, change) => {
    const { billId, revision } = await reopened();
    const expectedEdit = await inTx(venue, (tx) => readBillEditState(tx, billId));
    const before = written();
    const [bill] = await inTx(venue, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );

    await expect(change(billId, { revision, expectedEdit })).rejects.toMatchObject({
      code: "bill.reopened",
      params: { workingOrderId: billId },
    });

    expect(written()).toEqual(before);
    expect(
      await inTx(venue, (tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      ),
    ).toEqual([bill]);
  });
});
