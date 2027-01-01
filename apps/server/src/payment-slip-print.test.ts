import { billShare } from "./testing/bill-payment-fixture.js";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  billPayments,
  devices,
  deviceProfiles,
  invoiceDeliveries,
  workingOrderLines,
  workingOrders,
  printAgents,
  printJobs,
  printers,
  sales,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { seedVenueSettings } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { issueOrderInvoice, printOrderForTest } from "./testing/issue-order.js";
import { readBillEditState } from "./bill-editing.js";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { closeBillOnNextDay, clockAtIso } from "./testing/later-sale-date-fixture.js";
import { decimal } from "@waitron/shared";
import type { DiskFullState } from "./disk-full-state.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { cardReaders } from "@waitron/payments";
import { validateCapabilities } from "@waitron/layouts";
import {
  claimPrintJobs,
  MAX_DELIVERY_ATTEMPTS,
  reportPrintJob,
  resendPrintJob,
} from "@waitron/printing";
import {
  fiscalRecordCount,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { originalsEmailMayEnd, startFreshRounds } from "./owed-receipts.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountPrintApi } from "./print-api.js";
import {
  layOutSaleReceipt,
  refreshWaitingOriginals,
  type LayOutSaleReceipt,
} from "./receipt-print.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import { decodeTicket, opensDrawer } from "./testing/decode-ticket.js";

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await withTransaction(db, async (tx) => {
      for (const profile of await tx.select().from(deviceProfiles))
        await tx
          .update(deviceProfiles)
          .set({ capabilities: [...validateCapabilities(profile.capabilities), "print-receipt"] })
          .where(eq(deviceProfiles.id, profile.id));
    });
  },
});

beforeEach(() =>
  withTransaction(venue.db, (tx) =>
    tx.update(cardReaders).set({ printsOwnSlipAutomatically: false }),
  ),
);

const readerContribution = {
  kind: "contribution",
  amount: "10.00",
  method: "card",
  entry: "reader",
  applied: "10.00",
  tip: "0.00",
} as const;

/** Presses Print payment slip for one payment, as the till's confirmation does. */
function printPaymentSlip(orderId: string, paymentId: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${orderId}/payment-slip`, {
    paymentId,
  });
}

async function printedPaymentSlip(orderId: string, paid: { json: unknown }) {
  const printed = await printPaymentSlip(
    orderId,
    (paid.json as { payment: { id: string } }).payment.id,
  );
  expect(printed.status, JSON.stringify(printed.json)).toBe(200);
}

it("prints the full card charge after day close sets the excess aside", async () => {
  const { tabId: id } = await seatedWith(venue, "Croquettes", "Croquettes");
  const paid = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    submissionId: randomUUID(),
    ...readerContribution,
    amount: "15.00",
    applied: "15.00",
  });
  expect(paid.status).toBe(200);
  expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, id, 1)).status).toBe(200);
  expect((await closeBillOnNextDay(venue, id)).outcome.kind).toBe("issued");
  await printedPaymentSlip(id, paid);
  const slip = await venue.db
    .select()
    .from(printJobs)
    .where(eq(printJobs.id, (paid.json.payment as { id: string }).id));
  expect(slip[0]!.reprintDocument).toMatchObject({ input: { charged: "15.00", amount: "15.00" } });
});

it("a bill payment's slip shows no amount owed", async () => {
  const billId = await tabWith(venue, "Red wine bottle");
  const before = (await venue.db.select().from(printJobs)).length;
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    {
      submissionId: randomUUID(),
      ...readerContribution,
    },
  );
  expect(paid.status).toBe(200);
  await printedPaymentSlip(billId, paid);
  const jobs = (await venue.db.select().from(printJobs)).slice(before);
  expect(jobs).toHaveLength(1);
  expect(jobs[0]!.reprintDocument).toMatchObject({
    version: 1,
    builder: "payment_slip",
    input: {
      invoiceLocale: "es-ES",
      amount: "10.00",
      charged: "10.00",
      tip: "0.00",
      issuer: { venueName: expect.any(String) },
      orderNumber: expect.any(Number),
      paidAt: expect.any(String),
    },
  });
  const text = decodeTicket(jobs[0]!.payload);
  expect(text).toContain(receiptLabelsFor("es-ES").paymentHeading);
  expect(text).toContain("10,00");
  expect(text).not.toContain("Pendiente");
  expect(text).not.toContain("20,00");
});

it("prints the payment instant on the next date in the venue's time zone", async () => {
  vi.stubEnv("TZ", "UTC");
  onTestFinished(() => {
    vi.unstubAllEnvs();
  });
  const billId = await tabWith(venue, "Red wine bottle");

  const before = await venue.db.select().from(printJobs);
  const paid = await send(
    venue.appAt(clockAtIso("2026-09-12T23:30:00.000Z")),
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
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
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  await printedPaymentSlip(billId, paid);
  const slips = (await venue.db.select().from(printJobs))
    .slice(before.length)
    .map((job) => decodeTicket(job.payload))
    .filter((text) => text.includes(receiptLabelsFor("es-ES").paymentHeading));
  expect(slips).toHaveLength(1);
  expect(slips[0]).toContain("13 sept 2026, 01:30");
});

it.each(["whole", "short", "presented", "issued"])(
  "prints the %s card slip when Print payment slip is pressed, and nothing on a retried payment",
  async (kind) => {
    const id = await tabWith(venue, "Red wine bottle");
    if (kind === "issued")
      await issueOrderInvoice(
        { ...venue, admission: testTradingAdmission() },
        venue.cfg,
        id,
        venue.operatorId,
      );
    if (kind === "presented" || kind === "issued")
      expect(
        (
          await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/place`, {
            expectedEdit: await withTransaction(venue.db, (tx) => readBillEditState(tx, id)),
          })
        ).status,
      ).toBe(200);
    const before = (await venue.db.select().from(printJobs)).length;
    if (kind === "short") {
      const collect = venue.card.collect.bind(venue.card);
      vi.spyOn(venue.card, "collect").mockImplementationOnce((params) =>
        collect({ ...params, amount: decimal("10.00") }),
      );
    }
    const path = `/api/working-orders/${id}/payments`;
    const body = {
      ...readerContribution,
      submissionId: randomUUID(),
      amount: "30.00",
      applied: "30.00",
    };
    const paid = await send(venue.app, venue.cookie, "POST", path, body);
    expect(paid.status).toBe(200);
    expect(paid.json).toMatchObject({ outcome: "received" });
    await printedPaymentSlip(id, paid);
    if (kind === "short") {
      expect(paid.json).toMatchObject({
        payment: { state: "received", applied: "10.00" },
        balance: { status: "open", received: "10.00", outstanding: "20.00" },
      });
    }
    const jobs = await venue.db.select().from(printJobs);
    const slips = jobs
      .slice(before)
      .filter((job) =>
        decodeTicket(job.payload).includes(receiptLabelsFor("es-ES").paymentHeading),
      );
    expect(slips).toHaveLength(1);
    expect(decodeTicket(slips[0]!.payload)).toContain(kind === "short" ? "10,00" : "30,00");
    expect(decodeTicket(slips[0]!.payload)).not.toContain(receiptLabelsFor("es-ES").owed);
    if (kind === "short") expect(decodeTicket(slips[0]!.payload)).not.toContain("20,00");
    expect(opensDrawer(slips[0]!.payload)).toBe(false);
    const replay = await send(venue.app, venue.cookie, "POST", path, body);
    expect(replay.status).toBe(200);
    expect(await venue.db.select().from(printJobs)).toHaveLength(jobs.length);
  },
);

const readerPayments = [
  [
    "a reader bill payment",
    async (id: string) => {
      const paid = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${id}/payments`,
        {
          submissionId: randomUUID(),
          ...readerContribution,
        },
      );
      if (paid.status === 200) await printedPaymentSlip(id, paid);
      return paid;
    },
  ],
] as const;

/** The language of each payment slip printed since `before`, told by its heading. */
async function slipLanguagesSince(before: number): Promise<string[]> {
  const jobs = await venue.db
    .select()
    .from(printJobs)
    .orderBy(sql`${printJobs}.rowid`);
  return jobs.slice(before).flatMap((job) => {
    const text = decodeTicket(job.payload);
    return ["es-ES", "en-GB"].filter((locale) =>
      text.includes(receiptLabelsFor(locale).paymentHeading),
    );
  });
}

function restoreVenueLanguageAfterTest() {
  onTestFinished(() =>
    withTransaction(venue.db, (tx) => seedVenueSettings(tx, { invoiceLocales: ["es-ES"] })),
  );
}

describe.each(readerPayments)("%s with no sale yet", (_name, pay) => {
  it("prints the slip in the order's language when it has one", async () => {
    restoreVenueLanguageAfterTest();
    await withTransaction(venue.db, (tx) =>
      seedVenueSettings(tx, { invoiceLocales: ["es-ES", "en-GB"] }),
    );
    const id = await tabWith(venue, "Red wine bottle");
    await withTransaction(venue.db, (tx) =>
      tx.update(workingOrders).set({ receiptLocale: "en-GB" }).where(eq(workingOrders.id, id)),
    );
    const before = (await venue.db.select().from(printJobs)).length;

    const paid = await pay(id);

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await slipLanguagesSince(before)).toEqual(["en-GB"]);
  });

  it("prints the slip in the venue's current language when the order has none", async () => {
    restoreVenueLanguageAfterTest();
    await withTransaction(venue.db, (tx) => seedVenueSettings(tx, { invoiceLocales: ["en-GB"] }));
    const id = await tabWith(venue, "Red wine bottle");
    const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, id));
    expect(order!.receiptLocale).toBeNull();
    const before = (await venue.db.select().from(printJobs)).length;

    const paid = await pay(id);

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await slipLanguagesSince(before)).toEqual(["en-GB"]);
  });
});

async function readerPaymentOn(
  billId: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const paid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    { submissionId: randomUUID(), ...readerContribution, ...extra },
  );
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  return (paid.json as { payment: { id: string } }).payment.id;
}

it("uses the explicitly selected reader's own-slip setting", async () => {
  const readers = await venue.db.select().from(cardReaders);
  const [holder] = await venue.db
    .select()
    .from(cardReaders)
    .where(eq(cardReaders.id, readers[1]!.id));
  onTestFinished(async () => {
    await withTransaction(venue.db, (tx) =>
      tx
        .update(cardReaders)
        .set({ heldByDeviceId: holder!.heldByDeviceId })
        .where(eq(cardReaders.id, readers[1]!.id)),
    );
  });
  await withTransaction(venue.db, async (tx) => {
    await tx
      .update(cardReaders)
      .set({ heldByDeviceId: venue.deviceId })
      .where(eq(cardReaders.id, readers[1]!.id));
    await tx.update(cardReaders).set({ printsOwnSlipAutomatically: true });
    await tx
      .update(cardReaders)
      .set({ printsOwnSlipAutomatically: false })
      .where(eq(cardReaders.id, readers[1]!.id));
  });
  const id = await tabWith(venue, "Red wine bottle");
  const before = (await venue.db.select().from(printJobs)).length;
  const paid = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
    submissionId: randomUUID(),
    ...readerContribution,
    readerId: readers[1]!.id,
  });
  expect(paid.status).toBe(200);
  expect(venue.card.collectCalls.at(-1)).toHaveProperty("readerId", readers[1]!.id);
  await printedPaymentSlip(id, paid);
  expect(await venue.db.select().from(printJobs)).toHaveLength(before + 1);
  const other = await tabWith(venue, "Red wine bottle");
  const otherPaid = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${other}/payments`,
    {
      submissionId: randomUUID(),
      ...readerContribution,
      readerId: readers[0]!.id,
    },
  );
  expect(otherPaid.status).toBe(200);
  await printedPaymentSlip(other, otherPaid);
  expect(await venue.db.select().from(printJobs)).toHaveLength(before + 1);
});

it.each([true, false])(
  "a whole-bill Pay on a reader whose own-slip setting is %s prints a Waitron slip only when it is off",
  async (automatic) => {
    const [reader] = await venue.db
      .select()
      .from(cardReaders)
      .where(eq(cardReaders.heldByDeviceId, venue.deviceId));
    await withTransaction(venue.db, (tx) =>
      tx
        .update(cardReaders)
        .set({ printsOwnSlipAutomatically: automatic })
        .where(eq(cardReaders.id, reader!.id)),
    );
    const id = await tabWith(venue, "Red wine bottle");
    const before = (await venue.db.select().from(printJobs)).length;

    const paid = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      ...readerContribution,
      amount: "30.00",
      applied: "30.00",
      readerId: reader!.id,
    });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json).toMatchObject({ outcome: "received" });
    expect(venue.card.collectCalls.at(-1)).toHaveProperty("readerId", reader!.id);
    await printedPaymentSlip(id, paid);
    const slips = (await venue.db.select().from(printJobs))
      .slice(before)
      .filter((job) =>
        decodeTicket(job.payload).includes(receiptLabelsFor("es-ES").paymentHeading),
      );
    expect(slips).toHaveLength(automatic ? 0 : 1);
    for (const slip of slips) expect(slip.printoutKind).toBe("payment_slip");
    expect(fiscalRecordCount(venue, id)).toBe(1);
  },
);

it("answers that a slip was queued, and again for a slip already queued", async () => {
  const id = await tabWith(venue, "Red wine bottle");
  const paymentId = await readerPaymentOn(id);
  const before = (await venue.db.select().from(printJobs)).length;

  const first = await printPaymentSlip(id, paymentId);
  const again = await printPaymentSlip(id, paymentId);

  expect(first.json).toEqual({ slip: "queued" });
  expect(again.json).toEqual({ slip: "queued" });
  expect(await venue.db.select().from(printJobs)).toHaveLength(before + 1);
});

it("refuses, queuing nothing, when the box holds no taxpayer to head the slip", async () => {
  const id = await tabWith(venue, "Red wine bottle");
  const paymentId = await readerPaymentOn(id);
  const [held] = await venue.db.select().from(taxpayer);
  onTestFinished(async () => {
    await withTransaction(venue.db, (tx) => tx.insert(taxpayer).values(held!));
  });
  await withTransaction(venue.db, (tx) => tx.delete(taxpayer));
  const before = (await venue.db.select().from(printJobs)).length;

  const printed = await printPaymentSlip(id, paymentId);

  expect(printed.status, JSON.stringify(printed.json)).toBe(500);
  expect(await venue.db.select().from(printJobs)).toHaveLength(before);
});

it("answers that the reader is set to print its own slip when that setting was switched on after the payment", async () => {
  const [reader] = await venue.db
    .select()
    .from(cardReaders)
    .where(eq(cardReaders.heldByDeviceId, venue.deviceId));
  const id = await tabWith(venue, "Red wine bottle");
  const paymentId = await readerPaymentOn(id, { readerId: reader!.id });
  await withTransaction(venue.db, (tx) =>
    tx
      .update(cardReaders)
      .set({ printsOwnSlipAutomatically: true })
      .where(eq(cardReaders.id, reader!.id)),
  );
  const before = (await venue.db.select().from(printJobs)).length;

  const printed = await printPaymentSlip(id, paymentId);

  expect(printed.status, JSON.stringify(printed.json)).toBe(200);
  expect(printed.json).toEqual({ slip: "reader" });
  expect(await venue.db.select().from(printJobs)).toHaveLength(before);
  expect(await venue.db.select().from(printJobs).where(eq(printJobs.id, paymentId))).toEqual([]);
});

describe("a payment after the ticket was issued", () => {
  const labels = receiptLabelsFor("es-ES");

  /**
   * A bill whose ticket was issued and its original printed through Print the bill; a full invoice
   * to `recipient` when one is given.
   */
  async function billPrintedByPrintTheBill(
    recipient?: Record<"taxId" | "legalName" | "address" | "countryCode", string>,
  ): Promise<{
    id: string;
    saleId: string;
    invoiceNumber: string;
  }> {
    const party = await seatedWith(venue, "Red wine bottle");
    if (recipient !== undefined) {
      const [{ taxpayerDomicile }] = await venue.db
        .select({ taxpayerDomicile: taxpayer.taxpayerDomicile })
        .from(taxpayer);
      await venue.db.update(taxpayer).set({ taxpayerDomicile: "1 Main Street, 28013 Madrid" });
      onTestFinished(async () => {
        await venue.db.update(taxpayer).set({ taxpayerDomicile });
      });
      await setOrderInvoiceChoice(venue.db, venue.backend, venue.cfg, party.tabId, {
        revision: await withTransaction(venue.db, (tx) => readOrderRevision(tx, party.tabId)),
        invoiceType: "F1",
        recipient,
      });
    }
    const edit = await withTransaction(venue.db, (tx) => readBillEditState(tx, party.tabId));
    const printed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/parties/${party.partyId}/end-meal`,
      {
        billId: party.tabId,
        expectedPartyRevision: party.revision,
        expectedEdits: [
          {
            billId: party.tabId,
            editorVersion: edit.editorVersion,
            draftId: edit.draftId,
            draftRevision: edit.draftRevision,
          },
        ],
        submissionId: randomUUID(),
        printAnyway: true,
      },
    );
    expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    const [original] = await venue.db
      .select()
      .from(printJobs)
      .where(
        and(eq(printJobs.saleId, printed.json.saleId as string), eq(printJobs.receiptCopy, false)),
      );
    expect(original).toBeDefined();
    return {
      id: party.tabId,
      saleId: printed.json.saleId as string,
      invoiceNumber: printed.json.invoiceNumber as string,
    };
  }

  /** A bill whose ticket was issued with no receipt printed. */
  async function billIssuedNeverPrinted(): Promise<{ id: string; saleId: string }> {
    const id = await tabWith(venue, "Red wine bottle");
    await printOrderForTest(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, id));
    return { id, saleId: sale!.id };
  }

  const issuedBill = async () => {
    const id = await tabWith(venue, "Red wine bottle");
    await issueOrderInvoice(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, id));
    expect(sale!.locale).toBe("es-ES");
    const [order] = await venue.db.select().from(workingOrders).where(eq(workingOrders.id, id));
    expect(order!.receiptLocale).toBeNull();
    return id;
  };

  async function slipsSince(before: number) {
    return (
      await venue.db
        .select()
        .from(printJobs)
        .orderBy(sql`${printJobs}.rowid`)
    )
      .slice(before)
      .filter((job) => decodeTicket(job.payload).includes(labels.paymentHeading));
  }

  const jobCount = async () => (await venue.db.select().from(printJobs)).length;

  function billPayment(id: string, body: Record<string, unknown>) {
    return send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      tip: "0.00",
      ...body,
    });
  }

  const cash = (amount: string) => ({ amount, method: "cash", tendered: amount, applied: amount });
  const typedCard = (amount: string) => ({
    amount,
    method: "card",
    entry: "manual",
    applied: amount,
  });

  function expectPaymentSlip(
    job: { payload: Uint8Array | null },
    amount: string,
    invoiceNumber: string,
  ) {
    const text = decodeTicket(job.payload);
    expect(text).toContain(amount);
    expect(text).not.toContain(invoiceNumber);
    expect(text).not.toContain(labels.owed);
    expect(opensDrawer(job.payload)).toBe(false);
  }

  /** The slip's amount lines in print order, each with its padding closed up. */
  const amountLines = (job: { payload: Uint8Array | null }) =>
    decodeTicket(job.payload)
      .split("\n")
      .filter((line) => line.includes("€"))
      .map((line) => line.trim().replace(/\s+/gu, " "));

  /** The slip's line naming how it was paid: the line that is the method's label and nothing else. */
  const methodLine = (job: { payload: Uint8Array | null }, label: string) =>
    decodeTicket(job.payload)
      .split("\n")
      .some((line) => line.trim() === label);

  /** A walk-up counter sale of one Red wine bottle (30.00). */
  async function counterSale(body: Record<string, unknown>, workingOrderId = randomUUID()) {
    const { zoneId } = await withTransaction(venue.db, (tx) =>
      offerProducts(tx, { zone: "counter", orderStart: "counter" }),
    );
    return send(venue.app, venue.cookie, "POST", `/api/working-orders/${workingOrderId}/payments`, {
      dining: "eat_in",
      submissionId: workingOrderId,
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: body.method === "card" ? undefined : "30.00",
      basket: { zoneId, lines: [{ menuItemId: venue.offerFor("Red wine bottle"), quantity: "1" }] },
      ...body,
    });
  }

  /** Refuses every slip insert: a slip is the one document job queued with no sale. */
  function refuseSlips(): void {
    venue.db.run(
      sql`create temp trigger refuse_slip before insert on print_jobs when new.kind = 'document' and new.sale_id is null begin select raise(abort, 'printer refused'); end`,
    );
    onTestFinished(() => {
      venue.db.run(sql`drop trigger if exists refuse_slip`);
    });
  }

  it.each([
    ["cash", "Efectivo"],
    ["hand-keyed card", "Tarjeta"],
  ] as const)(
    "a %s bill payment prints a slip only when asked, before and after the ticket",
    async (method, line) => {
      const pay = (amount: string) => (method === "cash" ? cash(amount) : typedCard(amount));
      const open = await tabWith(venue, "Red wine bottle");
      const before = await jobCount();

      const asked = await billPayment(open, pay("5.00"));

      expect(asked.status, JSON.stringify(asked.json)).toBe(200);
      expect(await slipsSince(before)).toHaveLength(0);
      await printedPaymentSlip(open, asked);
      const beforeTicket = await slipsSince(before);
      expect(beforeTicket).toHaveLength(1);
      expectPaymentSlip(beforeTicket[0]!, "5,00", "A/");
      expect(methodLine(beforeTicket[0]!, line)).toBe(true);
      const [payment] = await venue.db
        .select({ id: billPayments.id })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, open));
      const repeated = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${open}/payment-slip`,
        { paymentId: payment!.id },
      );
      expect(repeated.status).toBe(200);
      expect(await slipsSince(before)).toHaveLength(1);
      expect((await billPayment(open, pay("5.00"))).status).toBe(200);
      expect(await slipsSince(before)).toHaveLength(1);

      const bill = await billPrintedByPrintTheBill();
      const afterPrint = await jobCount();

      const later = await billPayment(bill.id, pay("5.00"));

      expect(later.status, JSON.stringify(later.json)).toBe(200);
      expect(await slipsSince(afterPrint)).toHaveLength(0);
      await printedPaymentSlip(bill.id, later);
      const afterTicket = await slipsSince(afterPrint);
      expect(afterTicket).toHaveLength(1);
      expectPaymentSlip(afterTicket[0]!, "5,00", bill.invoiceNumber);
      expect(methodLine(afterTicket[0]!, line)).toBe(true);
      expect((await billPayment(bill.id, pay("5.00"))).status).toBe(200);
      expect(await slipsSince(afterPrint)).toHaveLength(1);
    },
  );

  it.each([
    ["cash", cash("10.00"), "Efectivo", true],
    ["reader", readerContribution, "Tarjeta", false],
    [
      "another card machine",
      {
        ...typedCard("10.00"),
        externalProvider: "other",
        externalRef: "OP-77",
        externalMachine: "Solo",
      },
      "Tarjeta · Solo",
      true,
    ],
  ] as const)(
    "queues one original on request after a %s part payment",
    async (_method, tender, line, expectLine) => {
      const id = await tabWith(venue, "Red wine bottle");
      const before = await jobCount();
      const paid = await billPayment(id, { ...tender, tip: "0.00" });
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(await slipsSince(before)).toHaveLength(0);
      const [payment] = await venue.db
        .select()
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, id));
      const print = (orderId: string) =>
        send(venue.app, venue.cookie, "POST", `/api/working-orders/${orderId}/payment-slip`, {
          paymentId: payment!.id,
        });

      const otherOrder = await tabWith(venue, "Red wine bottle");
      const wrongOrder = await print(otherOrder);
      expect(wrongOrder.json).toMatchObject({ code: "bill.payment_not_found" });
      expect(wrongOrder.status).toBe(400);
      expect(await slipsSince(before)).toHaveLength(0);

      const first = await print(id);
      expect(first.status, JSON.stringify(first.json)).toBe(200);
      expect((await print(id)).json).toEqual(first.json);
      const slips = await slipsSince(before);
      expect(slips).toHaveLength(1);
      expect(slips[0]!.id).toBe(payment!.id);
      expectPaymentSlip(slips[0]!, "10,00", "A/");
      expect(methodLine(slips[0]!, line)).toBe(expectLine);
    },
  );

  const row = (label: string, amount: string) => `${label} ${amount} €`;
  const tipped = (amount: string, tip: string, charged: string) => [
    row(labels.paymentAmount, amount),
    row(labels.tip, tip),
    row(labels.charged, charged),
  ];
  const otherMachine = { entry: "manual", externalProvider: "other", externalMachine: "Solo" };
  const amountCases = [
    {
      name: "cash with change",
      body: { method: "cash", amount: "2.00", applied: "2.00", tendered: "3.00" },
      lines: [
        row(labels.paymentAmount, "2,00"),
        row(labels.cashTendered, "3,00"),
        row(labels.change, "1,00"),
      ],
    },
    {
      name: "exact cash",
      body: { method: "cash", amount: "2.00", applied: "2.00", tendered: "2.00" },
      lines: [row(labels.paymentAmount, "2,00")],
    },
    {
      name: "a reader card with a tip",
      body: {
        ...readerContribution,
        amount: "20.00",
        applied: "20.00",
        tip: "2.00",
        addedTip: "2.00",
      },
      lines: tipped("20,00", "2,00", "22,00"),
    },
    {
      name: "a reader card with no tip",
      body: readerContribution,
      lines: [row(labels.paymentAmount, "10,00")],
    },
    {
      name: "another card machine with a tip",
      body: {
        ...otherMachine,
        method: "card",
        amount: "20.00",
        applied: "20.00",
        tip: "2.00",
        addedTip: "2.00",
      },
      lines: tipped("20,00", "2,00", "22,00"),
    },
    {
      name: "another card machine with no tip",
      body: { ...otherMachine, method: "card", amount: "2.00", applied: "2.00" },
      lines: [row(labels.paymentAmount, "2,00")],
    },
  ];
  it.each(amountCases)(
    "a slip asked for from its confirmation prints the amounts of $name",
    async ({ body, lines }) => {
      const id = await tabWith(venue, "Red wine bottle");
      const before = await jobCount();

      const paid = await billPayment(id, body);
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(paid.json).toMatchObject({ outcome: "received" });
      const [payment] = await venue.db
        .select({ id: billPayments.id })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, id));
      const printed = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${id}/payment-slip`,
        { paymentId: payment!.id },
      );
      expect(printed.status, JSON.stringify(printed.json)).toBe(200);

      const slips = await slipsSince(before);
      expect(slips).toHaveLength(1);
      expect(amountLines(slips[0]!)).toEqual(lines);
    },
  );

  it("a slip asked for from its confirmation prints the change of the cash that pays a bill's balance", async () => {
    const bill = await billPrintedByPrintTheBill();
    expect((await billPayment(bill.id, cash("28.00"))).status).toBe(200);
    const before = await jobCount();

    const paid = await billPayment(bill.id, {
      ...cash("2.00"),
      tendered: "3.00",
    });
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await printedPaymentSlip(bill.id, paid);

    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expect(amountLines(slips[0]!)).toEqual([
      row(labels.paymentAmount, "2,00"),
      row(labels.cashTendered, "3,00"),
      row(labels.change, "1,00"),
    ]);
  });

  it("a counter cash sale's slip prints the cash handed over and the change", async () => {
    const before = await jobCount();

    const workingOrderId = randomUUID();
    const sold = await counterSale({ tendered: "50.00" }, workingOrderId);

    expect(sold.status, JSON.stringify(sold.json)).toBe(200);
    await printedPaymentSlip(workingOrderId, sold);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expect(amountLines(slips[0]!)).toEqual([
      row(labels.paymentAmount, "30,00"),
      row(labels.cashTendered, "50,00"),
      row(labels.change, "20,00"),
    ]);
  });

  it("a slip for cash that paid for chosen items prints the cash handed over and the change", async () => {
    const party = await seatedWith(venue, "Red wine bottle", "Small beer");
    const [beer] = await venue.db
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(
        and(
          eq(workingOrderLines.workingOrderId, party.tabId),
          eq(workingOrderLines.lineTotal, 300),
        ),
      );
    const edit = await withTransaction(venue.db, (tx) => readBillEditState(tx, party.tabId));
    const before = await jobCount();

    const paid = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${party.tabId}/item-payments`,
      {
        submissionId: randomUUID(),
        expectedPartyRevision: party.revision,
        expectedEdits: [
          {
            billId: party.tabId,
            editorVersion: edit.editorVersion,
            draftId: edit.draftId,
            draftRevision: edit.draftRevision,
          },
        ],
        picks: [{ lineId: beer!.id }],
        method: "cash",
        applied: "3.00",
        tip: "0.00",
        tendered: "5.00",
      },
    );
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const billId = paid.json.billId as string;
    expect(billId).not.toBe(party.tabId);
    const [payment] = await venue.db
      .select({ id: billPayments.id })
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, billId));
    const printed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/payment-slip`,
      { paymentId: payment!.id },
    );

    expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expect(amountLines(slips[0]!)).toEqual([
      row(labels.paymentAmount, "3,00"),
      row(labels.cashTendered, "5,00"),
      row(labels.change, "2,00"),
    ]);
  });

  it("does not infer a payment to print from a settled order", async () => {
    const bill = await billPrintedByPrintTheBill();
    const before = await jobCount();
    const paid = await billPayment(bill.id, cash("30.00"));
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const response = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${bill.id}/payment-slip`,
      {},
    );
    expect(response.status).toBe(400);
    expect(response.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "paymentId" },
    });
    expect(await slipsSince(before)).toHaveLength(0);
  });

  it.each([true, false])(
    "prints one reader slip when Print payment slip is pressed twice, none if the reader prints its own (own slip: %s)",
    async (ownSlip) => {
      await withTransaction(venue.db, (tx) =>
        tx.update(cardReaders).set({ printsOwnSlipAutomatically: ownSlip }),
      );
      const id = await tabWith(venue, "Red wine bottle");
      const before = await jobCount();
      const paid = await billPayment(id, readerContribution);
      expect(paid.status).toBe(200);
      await printedPaymentSlip(id, paid);
      expect(await slipsSince(before)).toHaveLength(ownSlip ? 0 : 1);
      const [payment] = await venue.db
        .select({ id: billPayments.id })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, id));
      const print = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${id}/payment-slip`,
        {
          paymentId: payment!.id,
        },
      );
      expect(print.status).toBe(200);
      expect(await slipsSince(before)).toHaveLength(ownSlip ? 0 : 1);
    },
  );

  it("retries a slip after an enqueue refusal on a paid bill", async () => {
    const bill = await billPrintedByPrintTheBill();
    const before = await jobCount();
    const paid = await billPayment(bill.id, cash("30.00"));
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [payment] = await venue.db
      .select({ id: billPayments.id })
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, bill.id));
    const print = () =>
      send(venue.app, venue.cookie, "POST", `/api/working-orders/${bill.id}/payment-slip`, {
        paymentId: payment!.id,
      });
    expect(await slipsSince(before)).toHaveLength(0);

    refuseSlips();
    expect((await print()).status).toBe(500);
    expect(await slipsSince(before)).toHaveLength(0);
    venue.db.run(sql`drop trigger refuse_slip`);

    const result = await print();
    expect(result.status, JSON.stringify(result.json)).toBe(200);
    expect((await print()).json).toEqual(result.json);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expect(methodLine(slips[0]!, labels.cash)).toBe(true);
    expectPaymentSlip(slips[0]!, "30,00", "A/");
  });

  it("a counter cash sale prints a slip only when asked", async () => {
    const before = await jobCount();

    const workingOrderId = randomUUID();
    const asked = await counterSale({}, workingOrderId);

    expect(asked.status, JSON.stringify(asked.json)).toBe(200);
    expect(await slipsSince(before)).toHaveLength(0);
    await printedPaymentSlip(workingOrderId, asked);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expect(asked.json.invoice).toMatchObject({ invoiceNumber: expect.any(String) });
    const { invoiceNumber } = asked.json.invoice as { invoiceNumber: string };
    expectPaymentSlip(slips[0]!, "30,00", invoiceNumber);
    expect(methodLine(slips[0]!, labels.cash)).toBe(true);
    expect((await counterSale({})).status).toBe(200);
    expect(await slipsSince(before)).toHaveLength(1);
  });

  it("a hand-keyed card counter sale prints one slip naming the card when asked", async () => {
    const before = await jobCount();

    const workingOrderId = randomUUID();
    const asked = await counterSale({ method: "card", entry: "manual" }, workingOrderId);

    expect(asked.status, JSON.stringify(asked.json)).toBe(200);
    await printedPaymentSlip(workingOrderId, asked);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expect(asked.json.invoice).toMatchObject({ invoiceNumber: expect.any(String) });
    const { invoiceNumber } = asked.json.invoice as { invoiceNumber: string };
    expectPaymentSlip(slips[0]!, "30,00", invoiceNumber);
    expect(methodLine(slips[0]!, labels.card)).toBe(true);
    expect(methodLine(slips[0]!, labels.cash)).toBe(false);
  });

  it("another card machine's counter sale slip names the machine and the operation number typed", async () => {
    const before = await jobCount();

    const workingOrderId = randomUUID();
    const asked = await counterSale(
      {
        method: "card",
        entry: "manual",
        externalProvider: "other",
        externalRef: "OP-77",
        externalMachine: "SumUp Solo",
      },
      workingOrderId,
    );

    expect(asked.status, JSON.stringify(asked.json)).toBe(200);
    await printedPaymentSlip(workingOrderId, asked);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expect(methodLine(slips[0]!, `${labels.card} · SumUp Solo`)).toBe(true);
    expect(methodLine(slips[0]!, `${labels.reference} OP-77`)).toBe(true);
  });

  it("a payment after Print the bill prints no slip unless asked", async () => {
    const bill = await billPrintedByPrintTheBill();
    const before = await jobCount();

    expect((await billPayment(bill.id, cash("5.00"))).status).toBe(200);
    expect((await billPayment(bill.id, typedCard("5.00"))).status).toBe(200);

    expect(await slipsSince(before)).toHaveLength(0);
  });

  it("a cash payment of an issued ticket prints a payment slip when asked", async () => {
    const bill = await billPrintedByPrintTheBill();
    const before = await jobCount();

    const part = await billPayment(bill.id, cash("5.00"));

    expect(part.status, JSON.stringify(part.json)).toBe(200);
    await printedPaymentSlip(bill.id, part);
    const afterPart = await slipsSince(before);
    expect(afterPart).toHaveLength(1);
    expectPaymentSlip(afterPart[0]!, "5,00", bill.invoiceNumber);

    const last = await billPayment(bill.id, cash("25.00"));

    expect(last.status, JSON.stringify(last.json)).toBe(200);
    await printedPaymentSlip(bill.id, last);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(2);
    expectPaymentSlip(slips[1]!, "25,00", bill.invoiceNumber);
    expect(decodeTicket(slips[1]!.payload)).not.toMatch(/\s5,00/u);
  });

  /**
   * Claims jobs on the original's printer, as a network print agent does, until it takes the
   * original. The venue's printer polls the cloud, which an agent's claim does not serve, so it is
   * a network printer for the claim.
   */
  async function claimOriginal(saleId: string) {
    const [original] = await venue.db
      .select()
      .from(printJobs)
      .where(and(eq(printJobs.saleId, saleId), eq(printJobs.receiptCopy, false)));
    const [printer] = await venue.db
      .select()
      .from(printers)
      .where(eq(printers.id, original!.printerId));
    const [agent] = await withTransaction(venue.db, async (tx) => {
      await tx
        .update(printers)
        .set({ transport: "network_tcp", host: `${randomUUID()}.printer.test`, pollId: null })
        .where(eq(printers.id, printer!.id));
      return tx
        .insert(printAgents)
        .values({ name: `Agent ${randomUUID()}`, tokenHash: "scrypt$fixture" })
        .returning({ id: printAgents.id });
    });
    // The next test uses the same printer with a different agent.
    onTestFinished(async () => {
      await withTransaction(venue.db, (tx) =>
        tx
          .update(printJobs)
          .set({ status: "done" })
          .where(and(eq(printJobs.claimedBy, agent!.id), eq(printJobs.status, "printing"))),
      );
    });
    try {
      for (;;) {
        const [claimed] = await withTransaction(venue.db, (tx) =>
          claimPrintJobs(tx, agent!.id, { visibleKeys: [], printerId: printer!.id }),
        );
        expect(claimed).toBeDefined();
        if (claimed!.id === original!.id) return { ...claimed!, agentId: agent!.id };
      }
    } finally {
      await withTransaction(venue.db, (tx) =>
        tx
          .update(printers)
          .set({ transport: printer!.transport, host: printer!.host, pollId: printer!.pollId })
          .where(eq(printers.id, printer!.id)),
      );
    }
  }

  const originalOf = async (saleId: string) =>
    (
      await venue.db
        .select()
        .from(printJobs)
        .where(and(eq(printJobs.saleId, saleId), eq(printJobs.receiptCopy, false)))
    )[0]!;

  const owedLine = (amount: string) => new RegExp(`${labels.owed}\\s+${amount}`, "u");

  it("an original laid out again with nothing changed keeps the bytes it was queued with", async () => {
    const bill = await billPrintedByPrintTheBill();
    const queued = await originalOf(bill.saleId);

    await withTransaction(venue.db, (tx) =>
      refreshWaitingOriginals(venue.backend, tx, venue.cfg, bill.id),
    );

    const after = await originalOf(bill.saleId);
    expect(Buffer.from(after.payload!).equals(Buffer.from(queued.payload!))).toBe(true);
  });

  it("an original still waiting to print lists a payment taken before its printer takes it", async () => {
    const bill = await billPrintedByPrintTheBill();
    const queued = await originalOf(bill.saleId);
    expect(decodeTicket(queued.payload)).toMatch(owedLine("30,00"));

    expect((await billPayment(bill.id, cash("5.00"))).status).toBe(200);
    const claimed = await claimOriginal(bill.saleId);

    expect(claimed.id).toBe(queued.id);
    const text = decodeTicket(claimed.payload);
    expect(text).toMatch(/Efectivo\s+5,00/u);
    expect(text).toMatch(owedLine("25,00"));
    expect(text).not.toMatch(owedLine("30,00"));
    expect(text).not.toContain(labels.duplicate);
  });

  /** Claims every job the sale's original printer has waiting, as its print agent would. */
  async function claimEverythingOn(printerId: string) {
    const [printer] = await venue.db.select().from(printers).where(eq(printers.id, printerId));
    const [agent] = await withTransaction(venue.db, async (tx) => {
      await tx
        .update(printers)
        .set({ transport: "network_tcp", host: `${randomUUID()}.printer.test`, pollId: null })
        .where(eq(printers.id, printerId));
      return tx
        .insert(printAgents)
        .values({ name: `Agent ${randomUUID()}`, tokenHash: "scrypt$fixture" })
        .returning({ id: printAgents.id });
    });
    const claimed: Uint8Array[] = [];
    try {
      for (;;) {
        const [job] = await withTransaction(venue.db, (tx) =>
          claimPrintJobs(tx, agent!.id, { visibleKeys: [], printerId }),
        );
        if (job === undefined) return claimed;
        claimed.push(job.payload);
        await withTransaction(venue.db, (tx) =>
          reportPrintJob(tx, { agentId: agent!.id, jobId: job.id, outcome: { status: "done" } }),
        );
      }
    } finally {
      await withTransaction(venue.db, (tx) =>
        tx
          .update(printers)
          .set({ transport: printer!.transport, host: printer!.host, pollId: printer!.pollId })
          .where(eq(printers.id, printerId)),
      );
    }
  }

  /** Pays €5 cash on the bill while laying out a receipt fails, as a broken layout would. */
  async function payWhileLayoutFails(bill: { id: string; saleId: string }) {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    const filed = vi.spyOn(venue.backend, "filedReceiptFor").mockImplementation(() => {
      throw new Error("layout failed");
    });
    let paid: Awaited<ReturnType<typeof billPayment>>;
    try {
      paid = await billPayment(bill.id, cash("5.00"));
    } finally {
      filed.mockRestore();
    }
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(warn).toHaveBeenCalledWith(
      "receipt.optional_document_failed",
      expect.objectContaining({ operation: "refreshWaitingOriginal", saleId: bill.saleId }),
    );
  }

  /** The waiting original was given up, never laid out again: no printer may print its bytes. */
  async function expectOutOfDate(stale: typeof printJobs.$inferSelect) {
    expect(await originalOf(stale.saleId!)).toMatchObject({
      id: stale.id,
      status: "failed",
      attempts: MAX_DELIVERY_ATTEMPTS,
      lastError: "receipt.out_of_date",
      payload: stale.payload,
    });
    const handedOut = await claimEverythingOn(stale.printerId);
    expect(handedOut.some((payload) => Buffer.from(payload).equals(stale.payload!))).toBe(false);
  }

  /** The job a resend queued: the original laid out again, listing the €5 cash and what is owed. */
  async function expectResentWithTheCash(jobId: string, stale: typeof printJobs.$inferSelect) {
    const [resent] = await venue.db.select().from(printJobs).where(eq(printJobs.id, jobId));
    expect(resent).toMatchObject({
      status: "queued",
      saleId: stale.saleId,
      printerId: stale.printerId,
      receiptCopy: false,
      resendOf: stale.id,
    });
    expect(Buffer.from(resent!.payload!).equals(Buffer.from(stale.payload!))).toBe(false);
    const text = decodeTicket(resent!.payload);
    expect(text).toMatch(/Efectivo\s+5,00/u);
    expect(text).toMatch(owedLine("25,00"));
    expect(text).not.toMatch(owedLine("30,00"));
    expect(text).not.toContain(labels.duplicate);
  }

  function retryOriginal(bill: { id: string }) {
    return send(venue.app, venue.cookie, "POST", `/api/sales/${bill.id}/receipt/retry`, {});
  }

  it("releases the number alone when the joined receipt cannot be refreshed", async () => {
    const bill = await billPrintedByPrintTheBill();
    const stale = await originalOf(bill.saleId);
    await venue.db
      .update(printJobs)
      .set({
        reprintDocument: {
          version: 1,
          builder: "collection_ticket",
          input: { orderNumber: 4567, language: "en" },
        },
      })
      .where(eq(printJobs.id, stale.id));
    await payWhileLayoutFails(bill);
    const [slip] = await venue.db
      .select()
      .from(printJobs)
      .where(eq(printJobs.printoutKind, "collection_ticket"));
    expect(slip).toMatchObject({
      saleId: null,
      status: "queued",
      nextAttemptAt: null,
      printerId: stale.printerId,
    });
    expect(decodeTicket(slip!.payload)).toContain("4567");
    expect((await originalOf(bill.saleId)).reprintDocument).toBeNull();
    await expectOutOfDate(stale);
  });

  it("a resend that cannot be laid out again and is sent again can still be moved or emailed", async () => {
    const bill = await billPrintedByPrintTheBill();
    const { id } = await originalOf(bill.saleId);
    const input = { orderNumber: 4567, language: "en" };
    await venue.db
      .update(printJobs)
      .set({ reprintDocument: { version: 1, builder: "collection_ticket", input } })
      .where(eq(printJobs.id, id));
    await payWhileLayoutFails(bill);
    const retried = await retryOriginal(bill);
    const jobId = retried.json.jobId as string;
    const [resent] = await venue.db.select().from(printJobs).where(eq(printJobs.id, jobId));
    expect(resent!.reprintDocument).toBeNull();
    await venue.db
      .update(printJobs)
      .set({ createdAt: new Date(Date.now() - 120_000).toISOString() })
      .where(eq(printJobs.id, jobId));
    const stuck = await withTransaction(venue.db, (tx) => originalsEmailMayEnd(tx, [bill.saleId]));
    expect(stuck).toEqual([jobId]);
  });

  it("an original that cannot be laid out again never prints without a payment taken before it", async () => {
    const bill = await billPrintedByPrintTheBill();
    const stale = await originalOf(bill.saleId);

    await payWhileLayoutFails(bill);

    const received = await venue.db
      .select()
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, bill.id));
    expect(received.map((row) => row.state)).toEqual(["received"]);
    await expectOutOfDate(stale);
    const shown = await send(venue.app, venue.cookie, "GET", `/api/sales/${bill.id}/receipt`);
    expect(shown.json).toEqual({ status: "failed", jobId: stale.id, canRetry: true });
    const retried = await retryOriginal(bill);
    expect(retried.status, JSON.stringify(retried.json)).toBe(200);
    await expectResentWithTheCash(retried.json.jobId as string, stale);
  });

  it("an invoice print that cannot be laid out again keeps its waiting delivery for the resend", async () => {
    const bill = await billPrintedByPrintTheBill({
      taxId: "B12345674",
      legalName: "Customer Ltd",
      address: "2 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    });
    const stale = await originalOf(bill.saleId);
    const [waiting] = await venue.db
      .select()
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, bill.saleId));
    expect(waiting).toMatchObject({ printJobId: stale.id, medium: "receipt", status: "queued" });

    await payWhileLayoutFails(bill);

    await expectOutOfDate(stale);
    expect(
      await venue.db
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, bill.saleId)),
    ).toEqual([waiting]);
    const retried = await retryOriginal(bill);
    expect(retried.status, JSON.stringify(retried.json)).toBe(200);
    const jobId = retried.json.jobId as string;
    await expectResentWithTheCash(jobId, stale);
    expect(
      await venue.db
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.saleId, bill.saleId)),
    ).toEqual([{ ...waiting, printJobId: jobId }]);
  });

  it("an original whose new layout the database refuses for space never prints without the payment", async () => {
    const bill = await billPrintedByPrintTheBill();
    const stale = await originalOf(bill.saleId);
    venue.db.run(sql`create table refresh_pad (bytes blob)`);
    venue.db.run(sql`create temp trigger refresh_fill before update of payload on print_jobs
      begin insert into refresh_pad values (zeroblob(8388608)); end`);
    const [{ page_count: pages }] = venue.db.all<{ page_count: number }>(sql`pragma page_count`);
    venue.db.run(sql.raw(`pragma max_page_count = ${pages + 32}`));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    let paid: Awaited<ReturnType<typeof billPayment>>;
    try {
      paid = await billPayment(bill.id, cash("5.00"));
    } finally {
      venue.db.run(sql`pragma max_page_count = 4294967294`);
      venue.db.run(sql`drop trigger refresh_fill`);
      venue.db.run(sql`drop table refresh_pad`);
    }

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(warn).toHaveBeenCalledWith(
      "receipt.optional_document_failed",
      expect.objectContaining({ operation: "refreshWaitingOriginal", code: "storage.disk_full" }),
    );
    const received = await venue.db
      .select()
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, bill.id));
    expect(received.map((row) => row.state)).toEqual(["received"]);
    await expectOutOfDate(stale);
    const retried = await retryOriginal(bill);
    expect(retried.status, JSON.stringify(retried.json)).toBe(200);
    await expectResentWithTheCash(retried.json.jobId as string, stale);
  });

  describe("a receipt resent after a payment it does not list", () => {
    const layOut: LayOutSaleReceipt = (tx, saleId, duplicate, printer, language) =>
      layOutSaleReceipt(venue.backend, tx, venue.cfg, saleId, duplicate, printer, language);
    let adminDashboard: string | undefined;

    async function printQueue() {
      adminDashboard ??= `${MANAGEMENT_COOKIE}=${
        (
          await withTransaction(venue.db, (tx) =>
            startManagementSession(tx, { method: "password", personId: venue.adminId }),
          )
        ).token
      }`;
      const app = new Hono();
      mountPrintApi(
        app,
        {
          db: venue.db,
          cfg: venue.cfg,
          pairingMode: createPairingMode(),
          readMembership: async () => null,
          readInvoiceDocument: () => Promise.reject(new Error("No invoice is read here")),
          layOutSaleReceipt: layOut,
          venueLocale: "es-ES",
        },
        () => {},
      );
      return { app, cookie: adminDashboard };
    }

    async function printQueueResend(jobId: string, printerId?: string) {
      const { app, cookie } = await printQueue();
      const response = await app.request(`/management-api/print-jobs/${jobId}/resend`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(printerId === undefined ? {} : { printerId }),
      });
      expect(response.status, await response.clone().text()).toBe(202);
      return ((await response.json()) as { jobId: string }).jobId;
    }

    const resends = {
      "the till's Retry original": async (bill: { id: string }) => {
        const retried = await retryOriginal(bill);
        expect(retried.status, JSON.stringify(retried.json)).toBe(200);
        return retried.json.jobId as string;
      },
      "the print queue's resend": (_bill: unknown, stale: typeof printJobs.$inferSelect) =>
        printQueueResend(stale.id),
      "the print queue's resend on its own printer": (
        _bill: unknown,
        stale: typeof printJobs.$inferSelect,
      ) => printQueueResend(stale.id, stale.printerId),
      "the automatic fresh round": async (
        bill: { saleId: string },
        stale: typeof printJobs.$inferSelect,
      ) => {
        const [sale] = await venue.db.select().from(sales).where(eq(sales.id, bill.saleId));
        const now = new Date(Date.parse(sale!.issuedAt) + 11 * 60_000);
        const { resent } = await startFreshRounds(
          venue.db,
          layOut,
          venue.cfg.nodeId,
          now,
          () => {},
        );
        const ours = await venue.db
          .select()
          .from(printJobs)
          .where(and(eq(printJobs.resendOf, stale.id), inArray(printJobs.id, resent)));
        expect(ours).toHaveLength(1);
        return ours[0]!.id;
      },
    } as const;

    it.each([
      ["given up on its printer", "the till's Retry original"],
      ["given up on its printer", "the print queue's resend"],
      ["given up on its printer", "the print queue's resend on its own printer"],
      ["given up on its printer", "the automatic fresh round"],
      ["given up when it could not be laid out again", "the till's Retry original"],
      ["given up when it could not be laid out again", "the print queue's resend"],
      [
        "given up when it could not be laid out again",
        "the print queue's resend on its own printer",
      ],
    ] as const)(
      "an original %s and resent through %s lists the payment and what is owed",
      async (givenUp, resend) => {
        const bill = await billPrintedByPrintTheBill();
        const stale = await originalOf(bill.saleId);
        if (givenUp === "given up on its printer") {
          const [sale] = await venue.db.select().from(sales).where(eq(sales.id, bill.saleId));
          await withTransaction(venue.db, (tx) =>
            tx
              .update(printJobs)
              .set({
                status: "failed",
                attempts: MAX_DELIVERY_ATTEMPTS,
                lastError: "printer.offline",
                claimedAt: sale!.issuedAt,
              })
              .where(eq(printJobs.id, stale.id)),
          );
          expect((await billPayment(bill.id, cash("5.00"))).status).toBe(200);
          expect(Buffer.from((await originalOf(bill.saleId)).payload!)).toEqual(
            Buffer.from(stale.payload!),
          );
        } else {
          await payWhileLayoutFails(bill);
          await expectOutOfDate(stale);
        }

        const jobId = await resends[resend](bill, stale);

        await expectResentWithTheCash(jobId, stale);
      },
    );

    it("a resent original still waiting for its printer lists a payment taken after the resend", async () => {
      const bill = await billPrintedByPrintTheBill();
      const stale = await originalOf(bill.saleId);
      await payWhileLayoutFails(bill);
      const resentId = await printQueueResend(stale.id);
      await expectResentWithTheCash(resentId, stale);

      expect((await billPayment(bill.id, cash("3.00"))).status).toBe(200);

      const receipts = (await claimEverythingOn(stale.printerId))
        .map(decodeTicket)
        .filter((ticket) => ticket.includes(bill.invoiceNumber));
      expect(receipts).toHaveLength(1);
      expect(receipts[0]).toMatch(/Efectivo\s+5,00/u);
      expect(receipts[0]).toMatch(/Efectivo\s+3,00/u);
      expect(receipts[0]).toMatch(owedLine("22,00"));
      expect(receipts[0]).not.toMatch(owedLine("25,00"));
    });

    it("the print queue previews an original given up as out of date as a resend would print it", async () => {
      const bill = await billPrintedByPrintTheBill();
      const stale = await originalOf(bill.saleId);
      await payWhileLayoutFails(bill);
      await expectOutOfDate(stale);

      const { app, cookie } = await printQueue();
      const response = await app.request(`/management-api/print-jobs/${stale.id}/preview`, {
        headers: { cookie },
      });

      expect(response.status, await response.clone().text()).toBe(200);
      const { text } = (await response.json()) as { text: string };
      expect(text).toContain(bill.invoiceNumber);
      expect(text).toMatch(/Efectivo\s+5,00/u);
      expect(text).toMatch(owedLine("25,00"));
      expect(text).not.toMatch(owedLine("30,00"));
      expect(text).not.toContain(labels.duplicate);
    });

    it("a payment slip resent from the print queue prints the bytes it was queued with", async () => {
      const bill = await billPrintedByPrintTheBill();
      const before = await jobCount();
      const paid = await billPayment(bill.id, cash("5.00"));
      expect(paid.status).toBe(200);
      await printedPaymentSlip(bill.id, paid);
      const [slip] = await slipsSince(before);
      expect(slip).toMatchObject({ saleId: null, receiptCopy: null });
      await withTransaction(venue.db, (tx) =>
        tx
          .update(printJobs)
          .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS, lastError: "printer.offline" })
          .where(eq(printJobs.id, slip!.id)),
      );

      const jobId = await printQueueResend(slip!.id);

      const [resent] = await venue.db.select().from(printJobs).where(eq(printJobs.id, jobId));
      expect(resent).toMatchObject({ resendOf: slip!.id, saleId: null, receiptCopy: null });
      expect(Buffer.from(resent!.payload!).equals(Buffer.from(slip!.payload!))).toBe(true);
    });
  });

  it("an original resent from the print queue and still waiting lists a payment that follows", async () => {
    const bill = await billPrintedByPrintTheBill();
    const claimed = await claimOriginal(bill.saleId);
    const resent = await withTransaction(venue.db, async (tx) => {
      await tx
        .update(printJobs)
        .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
        .where(eq(printJobs.id, claimed.id));
      return resendPrintJob(tx, claimed.id);
    });
    onTestFinished(async () => {
      await withTransaction(venue.db, (tx) =>
        tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, resent.jobId)),
      );
    });

    expect((await billPayment(bill.id, cash("5.00"))).status).toBe(200);

    const [given, copy] = await Promise.all(
      [claimed.id, resent.jobId].map(async (id) => {
        const [row] = await venue.db.select().from(printJobs).where(eq(printJobs.id, id));
        return row!;
      }),
    );
    expect(Buffer.from(given!.payload!).equals(Buffer.from(claimed.payload))).toBe(true);
    expect(copy).toMatchObject({ status: "queued", resendOf: claimed.id, receiptCopy: false });
    expect(Buffer.from(copy!.payload!).equals(Buffer.from(claimed.payload))).toBe(false);
    const text = decodeTicket(copy!.payload);
    expect(text).toMatch(/Efectivo\s+5,00/u);
    expect(text).toMatch(owedLine("25,00"));
    expect(text).not.toMatch(owedLine("30,00"));
  });

  it.each(["taken by its printer", "tried and failed"] as const)(
    "an original already %s keeps its bytes when a payment follows",
    async (state) => {
      const bill = await billPrintedByPrintTheBill();
      const claimed = await claimOriginal(bill.saleId);
      if (state === "tried and failed") {
        const reported = await withTransaction(venue.db, (tx) =>
          reportPrintJob(tx, {
            agentId: claimed.agentId,
            jobId: claimed.id,
            outcome: { status: "failed", error: "printer.offline" },
          }),
        );
        expect(reported.updated).toBe(true);
      }
      onTestFinished(async () => {
        await withTransaction(venue.db, (tx) =>
          tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, claimed.id)),
        );
      });

      expect((await billPayment(bill.id, cash("5.00"))).status).toBe(200);

      const original = await originalOf(bill.saleId);
      expect(original.status).toBe(state === "tried and failed" ? "failed" : "printing");
      expect(Buffer.from(original.payload!).equals(Buffer.from(claimed.payload))).toBe(true);
      expect(decodeTicket(original.payload)).toMatch(owedLine("30,00"));
    },
  );

  it.each([
    ["a reader part payment", /Tarjeta\s+10,00/u, "20,00"],
    ["a reader payment the recovery loop records", /Tarjeta\s+10,00/u, "20,00"],
    ["a cash bill payment", /Efectivo\s+30,00/u, null],
    ["a reader payment of the whole bill", /Tarjeta\s+30,00/u, null],
  ] as const)("an original still waiting to print lists %s", async (path, listed, owed) => {
    const bill = await billPrintedByPrintTheBill();

    if (path === "a reader part payment") {
      await readerPaymentOn(bill.id);
    } else if (path === "a reader payment the recovery loop records") {
      venue.card.crashNextCollect("captured");
      const paid = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${bill.id}/payments`,
        { submissionId: randomUUID(), ...readerContribution },
      );
      expect(paid.status).toBe(500);
      await settlePendingBillPayments({
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        cfg: venue.cfg,
      });
    } else {
      const paid =
        path === "a cash bill payment"
          ? await send(
              venue.app,
              venue.cookie,
              "POST",
              `/api/working-orders/${bill.id}/payments`,
              billShare("cash", "30.00"),
            )
          : await send(
              venue.app,
              venue.cookie,
              "POST",
              `/api/working-orders/${bill.id}/payments`,
              billShare("card", "30.00", { entry: "reader" }),
            );
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    }
    const claimed = await claimOriginal(bill.saleId);

    const text = decodeTicket(claimed.payload);
    expect(text).toMatch(listed);
    if (owed === null) expect(text).not.toContain(labels.owed);
    else expect(text).toMatch(owedLine(owed));
  });

  it("a copy of the receipt lists a cash payment taken after the original, and what is owed", async () => {
    const bill = await billPrintedByPrintTheBill();
    await claimOriginal(bill.saleId);
    expect((await billPayment(bill.id, cash("5.00"))).status).toBe(200);

    const copied = await send(venue.app, venue.cookie, "POST", `/api/sales/${bill.id}/reprint`, {});

    expect(copied.status, JSON.stringify(copied.json)).toBe(200);
    const jobs = await venue.db.select().from(printJobs).where(eq(printJobs.saleId, bill.saleId));
    const original = decodeTicket(jobs.find((job) => !job.receiptCopy)!.payload);
    expect(original).not.toMatch(/Efectivo\s+5,00/u);
    const copies = jobs.filter((job) => job.receiptCopy);
    expect(copies).toHaveLength(1);
    const copy = decodeTicket(copies[0]!.payload);
    expect(copy).toContain(labels.duplicate);
    expect(copy).toMatch(/Efectivo\s+5,00/u);
    expect(copy).toMatch(new RegExp(`${labels.owed}\\s+25,00`, "u"));
  });

  it("a card typed into another machine on an issued ticket prints a payment slip when asked", async () => {
    const bill = await billPrintedByPrintTheBill();
    const before = await jobCount();

    const paid = await billPayment(bill.id, typedCard("30.00"));

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await printedPaymentSlip(bill.id, paid);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expectPaymentSlip(slips[0]!, "30,00", bill.invoiceNumber);
  });

  it("another card machine's bill payment slip names the machine and the operation number typed", async () => {
    const bill = await billPrintedByPrintTheBill();
    const before = await jobCount();

    const paid = await billPayment(bill.id, {
      ...typedCard("30.00"),
      externalProvider: "other",
      externalRef: "OP-77",
      externalMachine: "SumUp Solo",
    });

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await printedPaymentSlip(bill.id, paid);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expect(methodLine(slips[0]!, `${labels.card} · SumUp Solo`)).toBe(true);
    expect(methodLine(slips[0]!, `${labels.reference} OP-77`)).toBe(true);
  });

  // The bodies the till sends: Find a bill's Pay pays the printed bill whole as one share; a
  // table's Pay window takes a contribution on the open bill.
  it.each(["Find a bill's Pay", "a table part payment"] as const)(
    "another card machine's slip asked for through %s queues one slip",
    async (path) => {
      const outside = {
        method: "card",
        entry: "manual",
        externalProvider: "other",
        externalMachine: "SumUp Solo",
      };
      const id =
        path === "Find a bill's Pay"
          ? (await billPrintedByPrintTheBill()).id
          : await tabWith(venue, "Red wine bottle");
      const before = await jobCount();

      const paid =
        path === "Find a bill's Pay"
          ? await billPayment(id, {
              ...outside,
              kind: "share",
              shareOf: 1,
              applied: "30.00",
              expectedEdit: await withTransaction(venue.db, (tx) => readBillEditState(tx, id)),
            })
          : await billPayment(id, { ...outside, amount: "10.00", applied: "10.00" });

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      await printedPaymentSlip(id, paid);
      const slips = await slipsSince(before);
      expect(slips).toHaveLength(1);
      expect(methodLine(slips[0]!, `${labels.card} · SumUp Solo`)).toBe(true);
    },
  );

  it.each(["cash", "card"] as const)(
    "paying an issued ticket by %s prints no payment slip",
    async (method) => {
      const bill = await billPrintedByPrintTheBill();
      const before = await jobCount();

      const collected = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${bill.id}/payments`,
        billShare(method, "30.00"),
      );

      expect(collected.status, JSON.stringify(collected.json)).toBe(200);
      expect(await slipsSince(before)).toHaveLength(0);
    },
  );

  it("prints its requested slip in the sale's language after the venue's changes", async () => {
    const id = await issuedBill();
    restoreVenueLanguageAfterTest();
    await withTransaction(venue.db, (tx) => seedVenueSettings(tx, { invoiceLocales: ["en-GB"] }));
    const before = (await venue.db.select().from(printJobs)).length;

    const expectPrinted = await printPaymentSlip(id, await readerPaymentOn(id));
    expect(expectPrinted.status, JSON.stringify(expectPrinted.json)).toBe(200);

    expect(await slipLanguagesSince(before)).toEqual(["es-ES"]);
  });

  it.each(readerPayments)(
    "%s on an issued ticket prints its slip in the sale's language after the venue's changes",
    async (_name, pay) => {
      const bill = await billPrintedByPrintTheBill();
      const [sale] = await venue.db.select().from(sales).where(eq(sales.id, bill.saleId));
      expect(sale!.locale).toBe("es-ES");
      restoreVenueLanguageAfterTest();
      await withTransaction(venue.db, (tx) => seedVenueSettings(tx, { invoiceLocales: ["en-GB"] }));
      const before = await jobCount();

      const paid = await pay(bill.id);

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(await slipLanguagesSince(before)).toEqual(["es-ES"]);
    },
  );

  it("a reader part payment of an issued ticket prints exactly one slip", async () => {
    const bill = await billPrintedByPrintTheBill();
    const before = await jobCount();

    const paid = await billPayment(bill.id, readerContribution);

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await printedPaymentSlip(bill.id, paid);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expectPaymentSlip(slips[0]!, "10,00", bill.invoiceNumber);
  });

  it.each(["cash", "card"] as const)(
    "a %s payment on an issued ticket whose receipt never printed is listed on the original printed next",
    async (method) => {
      const bill = await billIssuedNeverPrinted();
      const before = await jobCount();

      const paid = await billPayment(
        bill.id,
        method === "cash" ? cash("30.00") : typedCard("30.00"),
      );

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(await slipsSince(before)).toHaveLength(0);
      // The receipt printed now is the original, and it carries the payment.
      const printed = await send(
        venue.app,
        venue.cookie,
        "POST",
        `/api/sales/${bill.id}/receipt`,
        {},
      );
      expect(printed.status).toBe(200);
      const originals = await venue.db
        .select()
        .from(printJobs)
        .where(and(eq(printJobs.saleId, bill.saleId), eq(printJobs.receiptCopy, false)));
      expect(originals).toHaveLength(1);
      const text = decodeTicket(originals[0]!.payload);
      expect(text).toContain(method === "card" ? "Tarjeta" : "Efectivo");
      expect(text).toContain("30,00");
      expect(text).not.toContain(labels.duplicate);
      expect(await slipsSince(before)).toHaveLength(0);
    },
  );

  it("a slip asked for after a failed emailed original prints, and the next original lists the payment", async () => {
    const bill = await billIssuedNeverPrinted();
    await withTransaction(venue.db, (tx) =>
      tx.insert(invoiceDeliveries).values({
        saleId: bill.saleId,
        requestKey: randomUUID(),
        medium: "email",
        designation: "original",
        status: "failed",
        generation: 1,
        recipient: "guest@example.test",
        personId: venue.operatorId,
      }),
    );
    const before = await jobCount();

    const paid = await billPayment(bill.id, cash("5.00"));

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await printedPaymentSlip(bill.id, paid);
    const slips = await slipsSince(before);
    expect(slips).toHaveLength(1);
    expect(decodeTicket(slips[0]!.payload)).toContain("5,00");
    const printed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/sales/${bill.id}/receipt`,
      {},
    );
    expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    const [original] = await venue.db
      .select()
      .from(printJobs)
      .where(and(eq(printJobs.saleId, bill.saleId), eq(printJobs.receiptCopy, false)));
    expect(decodeTicket(original!.payload)).toMatch(/\s5,00/u);
  });

  it("a device without a payment slip printer prints no slip for a payment", async () => {
    const [device] = await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId));
    onTestFinished(async () => {
      await withTransaction(venue.db, (tx) =>
        tx
          .update(devices)
          .set({ paymentSlipPrinterId: device!.paymentSlipPrinterId })
          .where(eq(devices.id, venue.deviceId)),
      );
    });
    await withTransaction(venue.db, (tx) =>
      tx.update(devices).set({ paymentSlipPrinterId: null }).where(eq(devices.id, venue.deviceId)),
    );
    const bill = await billPrintedByPrintTheBill();
    const before = await jobCount();

    const paid = await billPayment(bill.id, cash("5.00"));

    expect(paid.status).toBe(200);
    const printed = await printPaymentSlip(
      bill.id,
      (paid.json as { payment: { id: string } }).payment.id,
    );
    expect(printed).toMatchObject({ status: 409, json: { code: "receipt.no_printer" } });
    expect(await slipsSince(before)).toHaveLength(0);
  });
});

it("a payment the full-disk stop refuses before the reader is failed, and prints nothing", async () => {
  const id = await tabWith(venue, "Red wine bottle");
  const before = (await venue.db.select().from(printJobs)).length;
  const calls = venue.card.collectCalls.length;
  let looks = 0;
  // Clear when the payment begins; a refusal noted by the time it would ask the reader.
  const disk: DiskFullState = {
    noteRefused: () => {},
    noted: () => (looks += 1) > 1,
    since: () => null,
    full: () => Promise.resolve(false),
  };
  const paid = await send(
    venue.appWith({ disk }),
    venue.cookie,
    "POST",
    `/api/working-orders/${id}/payments`,
    { submissionId: randomUUID(), ...readerContribution },
  );
  expect(paid.json).toMatchObject({ code: "storage.disk_full" });
  expect(venue.card.collectCalls).toHaveLength(calls);
  const [row] = await venue.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, id));
  expect(row).toMatchObject({ state: "failed" });
  await settlePendingBillPayments({
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    cfg: venue.cfg,
  });
  expect(await venue.db.select().from(printJobs)).toHaveLength(before);
});
