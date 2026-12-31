import { bookings } from "@waitron/bookings";
import { linkSeatedBooking } from "./testing/booked-party.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode } from "@waitron/db/testing/seed.js";
import {
  deferredClosures,
  deviceProfiles,
  invoiceDeliveries,
  invoiceSeries,
  printJobs,
  sales,
  workingOrders,
} from "@waitron/db";
import { receiptLabelsFor } from "@waitron/country-packs";
import { validateCapabilities } from "@waitron/layouts";
import { readBankAccount, saveBankAccount } from "@waitron/provisioning";
import { ibanGroups } from "@waitron/shared";
import { decodeTicket } from "./testing/decode-ticket.js";
import { markServed } from "./working-order-serving.js";
import { readOrderRevision } from "./working-order-context.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import {
  fiscalRecordCount,
  inTx,
  placedCounterBillMovedTo,
  seatedWith,
  send,
  tendersOfBill,
} from "./testing/bill-venue.js";
import {
  RECIPIENT,
  refusal,
  deferredCloseVenue,
  type DeferredCloseKit,
} from "./testing/deferred-close-fixture.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import { correctCustomer } from "./testing/customer-fix.js";
import type { AttendanceRecorder } from "./attendance-capture.js";
import { readReceiptOrder } from "./receipt-order.js";
import { readDeferredClosure } from "./deferred-close.js";
import { readSettledTicket } from "./till-sale.js";
import { layOutSaleReceipt } from "./receipt-print.js";
import "./errors.js";

// Close one bill as a deferred payment, new work only: every case calls the writer directly on
// a real venue that files Veri*Factu records, in its own transaction.
let t: DeferredCloseKit;
const labels = receiptLabelsFor("es-ES");

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    t = await deferredCloseVenue(db);
  },
});

const IBAN = "ES9121000418450200051332";
const grouped = ibanGroups(IBAN).join(" ");
const flat = (text: string): string => text.replace(/\s+/g, " ");
const transfer = labels.transferInstruction.split("{number}")[0]!.trim();

async function allowReceiptPrints(): Promise<void> {
  await inTx(t.venue, async (tx) => {
    for (const profile of await tx.select().from(deviceProfiles)) {
      const capabilities = validateCapabilities(profile.capabilities);
      if (!capabilities.includes("print-receipt"))
        await tx
          .update(deviceProfiles)
          .set({ capabilities: [...capabilities, "print-receipt"] })
          .where(eq(deviceProfiles.id, profile.id));
    }
  });
}

/** Sets the venue's bank account to `iban`, with no bank name; `""` clears it. */
async function saveAccount(iban: string): Promise<void> {
  await inTx(t.venue, async (tx) => {
    const before = await readBankAccount(tx);
    await saveBankAccount(tx, {
      expected: { iban: before?.iban ?? "", bankName: before?.bankName ?? "" },
      iban,
      bankName: "",
      personId: t.venue.operatorId,
    });
  });
}

function effects(billId: string) {
  return {
    billPayments: t.venue.db.all(
      sql`select id from bill_payments where working_order_id = ${billId}`,
    ),
    payments: t.venue.db.all(sql`select id from payments where working_order_id = ${billId}`),
    unpaid: t.venue.db.all(
      sql`select id from unpaid_departures where working_order_id = ${billId}`,
    ),
    drawers: t.venue.db.all(sql`select id from print_jobs where kind = 'drawer'`),
  };
}

async function serveAll(party: { partyId: string; tabId: string }): Promise<void> {
  const lines = t.venue.db.all<{ id: string }>(
    sql`select id from working_order_lines where working_order_id = ${party.tabId} and parent_line_id is null`,
  );
  const [row] = t.venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${party.partyId}`,
  );
  await inTx(t.venue, (tx) =>
    markServed(
      tx,
      t.venue.cfg,
      party.partyId,
      lines.map((line) => ({ lineId: line.id, quantity: "1" })),
      {
        expectedPartyRevision: row!.revision,
        operatorId: t.venue.operatorId,
        submissionId: randomUUID(),
      },
    ),
  );
}

describe("closeBillDeferredTx, new work", () => {
  it("issues a table bill's new F1 once, reserves its delivery and settles it as one deferred tender", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    await inTx(t.venue, (tx) =>
      tx
        .update(workingOrders)
        .set({
          invoiceDelivery: {
            medium: "email",
            recipient: "customer@example.com",
            personId: t.venue.operatorId,
          },
        })
        .where(eq(workingOrders.id, party.tabId)),
    );
    const request = await t.requestFor(party.tabId, "12.00", party.partyId, {
      delivery: { medium: "email", recipient: "customer@example.com" },
    });

    const result = await t.close(request);

    const [sale] = await inTx(t.venue, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, party.tabId)),
    );
    expect(fiscalRecordCount(t.venue, party.tabId)).toBe(1);
    expect(
      t.venue.db.all(sql`select tipo_factura from verifactu_records where sale_id = ${sale!.id}`),
    ).toEqual([{ tipo_factura: "F1" }]);
    expect(
      await inTx(t.venue, (tx) =>
        tx
          .select({ medium: invoiceDeliveries.medium })
          .from(invoiceDeliveries)
          .where(eq(invoiceDeliveries.saleId, sale!.id)),
      ),
    ).toEqual([{ medium: "email" }]);
    expect(await tendersOfBill(t.venue, party.tabId)).toEqual([
      {
        method: "deferred",
        amount: 1200,
        tip: 0,
        billPaymentId: null,
        saleDeviceId: t.venue.cfg.origin.deviceId,
      },
    ]);
    expect(
      t.venue.db.all(sql`select cash_tendered from tenders where sale_id = ${sale!.id}`),
    ).toEqual([{ cash_tendered: null }]);
    expect(
      t.venue.db.all(sql`select settled_at from sale_settlements where sale_id = ${sale!.id}`),
    ).toEqual([{ settled_at: result.closedAt }]);
    expect(
      t.venue.db.all(sql`select status, settled_at from working_orders where id = ${party.tabId}`),
    ).toEqual([{ status: "settled", settled_at: result.closedAt }]);
    expect(result).toEqual({
      submissionId: request.submissionId,
      workingOrderId: party.tabId,
      saleId: sale!.id,
      invoiceNumber: expect.any(String),
      classification: "deferred_payment",
      closedAt: expect.any(String),
      businessDay: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      total: "12.00",
      currency: "EUR",
      party: { state: "open", blockers: ["service"] },
    });
    expect(await inTx(t.venue, (tx) => readDeferredClosure(tx, party.tabId))).toEqual(result);
    const [row] = await inTx(t.venue, (tx) =>
      tx.select().from(deferredClosures).where(eq(deferredClosures.workingOrderId, party.tabId)),
    );
    expect(row).toMatchObject({
      id: request.submissionId,
      saleId: sale!.id,
      actorId: t.venue.operatorId,
      deviceId: t.venue.cfg.origin.deviceId,
      nodeId: t.venue.cfg.nodeId,
      closedAt: result.closedAt,
      businessDay: result.businessDay,
      fingerprint: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(effects(party.tabId)).toEqual({
      billPayments: [],
      payments: [],
      unpaid: [],
      drawers: [],
    });
  });

  it("reuses an eligible invoice already issued, filing nothing new", async () => {
    const billId = await t.counterOrder("placed", true);
    const [before] = await inTx(t.venue, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );

    const result = await t.close(await t.requestFor(billId, "18.00", null));

    expect(fiscalRecordCount(t.venue, billId)).toBe(1);
    expect(
      await inTx(t.venue, (tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId))),
    ).toEqual([before]);
    expect(result).toMatchObject({
      saleId: before!.id,
      total: "18.00",
      party: { state: "not_applicable", blockers: [] },
    });
    expect(await tendersOfBill(t.venue, billId)).toMatchObject([
      { method: "deferred", amount: 1800, tip: 0 },
    ]);
  });

  it("closes a bill another box opened, issuing its invoice on this box's series", async () => {
    const billId = await t.counterOrder("open");
    const request = await t.requestFor(billId, "18.00", null);
    await inTx(t.venue, async (tx) => {
      const otherNode = await seedNode(tx);
      await tx.update(workingOrders).set({ nodeId: otherNode }).where(eq(workingOrders.id, billId));
    });

    const result = await t.close(request);

    const [sale] = await inTx(t.venue, (tx) =>
      tx
        .select({ id: sales.id, nodeId: sales.nodeId, seriesNodeId: invoiceSeries.nodeId })
        .from(sales)
        .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
        .where(eq(sales.workingOrderId, billId)),
    );
    expect(sale).toEqual({
      id: result.saleId,
      nodeId: t.venue.cfg.nodeId,
      seriesNodeId: t.venue.cfg.nodeId,
    });
    expect(fiscalRecordCount(t.venue, billId)).toBe(1);
    expect(await tendersOfBill(t.venue, billId)).toMatchObject([
      { method: "deferred", amount: 1800, tip: 0 },
    ]);
  });

  it("closes a bill another box issued as deferred, filing nothing new", async () => {
    const templateBill = await t.counterOrder("placed", true);
    const [template] = await inTx(t.venue, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, templateBill)),
    );
    const billId = await t.counterOrder("placed");
    const issued = await inTx(t.venue, async (tx) => {
      const otherNode = await seedNode(tx);
      const [series] = await tx
        .insert(invoiceSeries)
        .values({ nodeId: otherNode, code: "OLD" })
        .returning({ id: invoiceSeries.id });
      const [row] = await tx
        .insert(sales)
        .values({
          ...template!,
          id: randomUUID(),
          nodeId: otherNode,
          seriesId: series!.id,
          invoiceNumber: 1,
          workingOrderId: billId,
        })
        .returning();
      return row!;
    });
    const records = fiscalRecordCount(t.venue);

    const result = await t.close(await t.requestFor(billId, "18.00", null));

    expect(result).toMatchObject({ saleId: issued.id, total: "18.00" });
    expect(
      await inTx(t.venue, (tx) =>
        tx.select({ fiscalState: sales.fiscalState }).from(sales).where(eq(sales.id, issued.id)),
      ),
    ).toEqual([{ fiscalState: issued.fiscalState }]);
    expect(fiscalRecordCount(t.venue)).toBe(records);
    expect(await tendersOfBill(t.venue, billId)).toMatchObject([
      { method: "deferred", amount: 1800, tip: 0 },
    ]);
    expect(
      t.venue.db.all(sql`select settled_at from sale_settlements where sale_id = ${issued.id}`),
    ).toEqual([{ settled_at: result.closedAt }]);
  });

  it("closes an issued invoice that only its replacement has corrected, at its own total", async () => {
    const billId = await t.counterOrder("placed", true);
    const [issued] = await inTx(t.venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    await inTx(t.venue, (tx) => insertCorrective(tx, issued!.id, { replaces: true }));

    const result = await t.close(await t.requestFor(billId, "18.00", null));

    expect(result).toMatchObject({ saleId: issued!.id, total: "18.00" });
    expect(await tendersOfBill(t.venue, billId)).toMatchObject([
      { method: "deferred", amount: 1800, tip: 0 },
    ]);
  });

  it("gives the closed bill's receipt a deferred tender, never a card one", async () => {
    const billId = await t.counterOrder("placed", true);
    await t.close(await t.requestFor(billId, "18.00", null));

    const ticket = await inTx(t.venue, (tx) =>
      readSettledTicket(t.venue.backend, tx, t.venue.cfg, billId),
    );
    expect(ticket.tender).toEqual({ method: "deferred" });
  });

  it("lays out again an original receipt still waiting to print, as a deferred payment", async () => {
    await allowReceiptPrints();
    const billId = await t.counterOrder("placed", true);
    const queued = await send(
      t.venue.app,
      t.venue.cookie,
      "POST",
      `/api/sales/${billId}/receipt`,
      {},
    );
    expect(queued.status, JSON.stringify(queued.json)).toBe(200);
    const [sale] = await inTx(t.venue, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    const [waiting] = await inTx(t.venue, (tx) =>
      tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id)),
    );
    expect(decodeTicket(waiting!.payload)).toMatch(new RegExp(`${labels.owed}\\s+18,00`, "u"));

    await t.close(await t.requestFor(billId, "18.00", null));

    const [after] = await inTx(t.venue, (tx) =>
      tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id)),
    );
    expect(after!.id).toBe(waiting!.id);
    const text = decodeTicket(after!.payload);
    expect(text).toContain(labels.deferredPayment);
    expect(text).not.toContain(labels.owed);
  });

  it("lays out again a waiting original full invoice whose customer's details were corrected without asking for the transfer, which the correction asks for under its own number", async () => {
    await allowReceiptPrints();
    await saveAccount(IBAN);
    onTestFinished(() => saveAccount(""));
    const { party, saleId } = await t.issuedFullInvoice();
    const queued = await send(
      t.venue.app,
      t.venue.cookie,
      "POST",
      `/api/sales/${party.tabId}/receipt`,
      {},
    );
    expect(queued.status, JSON.stringify(queued.json)).toBe(200);
    const [waiting] = await inTx(t.venue, (tx) =>
      tx.select().from(printJobs).where(eq(printJobs.saleId, saleId)),
    );
    const correction = await correctCustomer(
      t.venue,
      saleId,
      { taxId: RECIPIENT.taxId, legalName: "Harbour Foods SL", countryCode: "ES" },
      RECIPIENT.address,
    );

    await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));

    const [after] = await inTx(t.venue, (tx) =>
      tx.select().from(printJobs).where(eq(printJobs.saleId, saleId)),
    );
    expect(after!.id).toBe(waiting!.id);
    expect(after!.payload).not.toEqual(waiting!.payload);
    const original = flat(decodeTicket(after!.payload));
    expect(original).not.toContain(labels.paymentMethodHeading);
    expect(original).not.toContain(transfer);
    expect(original).toContain(flat(labels.deferredPayment));
    expect(original).not.toContain(flat(labels.owed));
    expect(original).not.toContain(grouped);
    const ticket = await inTx(t.venue, (tx) =>
      readSettledTicket(t.venue.backend, tx, t.venue.cfg, party.tabId),
    );
    expect(ticket.newestVersion?.saleId).toBe(correction);
    const corrected = await inTx(t.venue, async (tx) =>
      flat(
        decodeTicket(
          await layOutSaleReceipt(
            t.venue.backend,
            tx,
            t.venue.cfg,
            correction,
            false,
            { paperWidth: "80mm", resolution: "180dpi" },
            null,
          ),
        ),
      ),
    );
    expect(corrected).toContain(
      flat(labels.transferInstruction.replace("{number}", ticket.newestVersion!.number)),
    );
    expect(corrected).toContain(grouped);
  });

  it("freezes the receipt grouping of a presented party bill it issues", async () => {
    const party = await seatedWith(t.venue, "House salad");
    const billId = await placedCounterBillMovedTo(t.venue, t.counterZone, party);
    const atIssuance = await inTx(t.venue, (tx) =>
      readReceiptOrder(tx, billId, { atIssuance: true }),
    );

    await t.close(await t.requestFor(billId, "18.00", party.partyId));

    expect(atIssuance.orderLabel).toEqual(expect.stringContaining("Table s"));
    expect(await inTx(t.venue, (tx) => readReceiptOrder(tx, billId))).toEqual(atIssuance);
  });

  it("issues a Counter bill's new F1 to its recipient, reserves its delivery and settles it as one deferred tender", async () => {
    const billId = await t.counterOrder("open");
    await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, billId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, billId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    await inTx(t.venue, (tx) =>
      tx
        .update(workingOrders)
        .set({
          invoiceDelivery: {
            medium: "email",
            recipient: "customer@example.com",
            personId: t.venue.operatorId,
          },
        })
        .where(eq(workingOrders.id, billId)),
    );

    const result = await t.close(
      await t.requestFor(billId, "18.00", null, {
        delivery: { medium: "email", recipient: "customer@example.com" },
      }),
    );

    const [sale] = await inTx(t.venue, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    expect(result.saleId).toBe(sale!.id);
    expect(fiscalRecordCount(t.venue, billId)).toBe(1);
    expect(
      t.venue.db.all(sql`select tipo_factura from verifactu_records where sale_id = ${sale!.id}`),
    ).toEqual([{ tipo_factura: "F1" }]);
    expect({ taxId: sale!.counterpartyTaxId, legalName: sale!.counterpartyLegalName }).toEqual({
      taxId: RECIPIENT.taxId,
      legalName: RECIPIENT.legalName,
    });
    expect(
      await inTx(t.venue, (tx) =>
        tx
          .select({ medium: invoiceDeliveries.medium })
          .from(invoiceDeliveries)
          .where(eq(invoiceDeliveries.saleId, sale!.id)),
      ),
    ).toEqual([{ medium: "email" }]);
    expect(await tendersOfBill(t.venue, billId)).toEqual([
      {
        method: "deferred",
        amount: 1800,
        tip: 0,
        billPaymentId: null,
        saleDeviceId: t.venue.cfg.origin.deviceId,
      },
    ]);
    expect(t.venue.db.all(sql`select status from working_orders where id = ${billId}`)).toEqual([
      { status: "settled" },
    ]);
    expect(effects(billId)).toEqual({ billPayments: [], payments: [], unpaid: [], drawers: [] });
  });

  it("closes a seated bill with a dish sent but not served, filing the dish and keeping the party open for service", async () => {
    const party = await seatedWith(t.venue, "House salad");
    expect(
      t.venue.db.all(
        sql`select served_quantity, served_at from working_order_lines where working_order_id = ${party.tabId}`,
      ),
    ).toEqual([{ served_quantity: 0, served_at: null }]);

    const result = await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));

    expect(result.total).toBe("12.00");
    expect(
      t.venue.db.all(
        sql`select l.name, l.quantity, s.total from sale_lines l join sales s on s.id = l.sale_id
            where s.working_order_id = ${party.tabId}`,
      ),
    ).toEqual([{ name: "House salad", quantity: 1000, total: 1200 }]);
    expect(await tendersOfBill(t.venue, party.tabId)).toEqual([
      expect.objectContaining({ method: "deferred", amount: 1200 }),
    ]);
    expect(result.party).toEqual({ state: "open", blockers: ["service"] });
    expect(t.venue.db.all(sql`select state from parties where id = ${party.partyId}`)).toEqual([
      { state: "open" },
    ]);
  });

  it("refuses party data on a Counter bill and a bill outside the named party's family", async () => {
    const counter = await t.counterOrder("open");
    const party = await seatedWith(t.venue, "House salad");
    const other = await seatedWith(t.venue, "House salad");
    const before = await t.ledger();

    const onCounter = await refusal(
      t.close(
        await t.requestFor(counter, "18.00", null, {
          partyFinish: {
            partyId: party.partyId,
            expectedPartyRevision: party.revision,
            expectedEdits: [],
          },
        }),
      ),
    );
    const elsewhere = await refusal(
      t.close(
        await t.requestFor(party.tabId, "12.00", party.partyId, {
          partyFinish: (await t.requestFor(other.tabId, "12.00", other.partyId)).partyFinish,
        }),
      ),
    );

    for (const error of [onCounter, elsewhere]) {
      expect(error.code).toBe("management.request_invalid");
      expect(error.params).toEqual({ field: "partyFinish" });
    }
    expect(await t.ledger()).toEqual(before);
  });

  it("finishes the party when its service is ready, and keeps it open on a revision blocker without expectations", async () => {
    const ready = await seatedWith(t.venue, "House salad");
    await serveAll(ready);
    const finished = await t.close(await t.requestFor(ready.tabId, "12.00", ready.partyId));
    const unexpected = await seatedWith(t.venue, "House salad");
    await serveAll(unexpected);
    const kept = await t.close(
      await t.requestFor(unexpected.tabId, "12.00", unexpected.partyId, { partyFinish: null }),
    );

    expect(finished.party).toEqual({ state: "closed", blockers: [] });
    expect(kept.party).toEqual({ state: "open", blockers: ["revision"] });
    expect(
      t.venue.db.all(
        sql`select id, state from parties where id in (${ready.partyId}, ${unexpected.partyId})`,
      ),
    ).toEqual(
      expect.arrayContaining([
        { id: ready.partyId, state: "closed" },
        { id: unexpected.partyId, state: "open" },
      ]),
    );
  });

  it("keeps the party open when release admission refuses its family", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await serveAll(party);
    const asked: string[][] = [];

    const result = await t.close(
      await t.requestFor(party.tabId, "12.00", party.partyId),
      t.depsWith({
        admitPartyRelease: (_tx, orderIds) => {
          asked.push([...orderIds]);
          return Promise.resolve("scope");
        },
      }),
    );

    expect(asked).toEqual([[party.tabId]]);
    expect(result.party).toEqual({ state: "open", blockers: ["scope"] });
    expect(t.venue.db.all(sql`select state from parties where id = ${party.partyId}`)).toEqual([
      { state: "open" },
    ]);
  });

  it("records one submission-keyed attendance capture for a bill placed before this command", async () => {
    const placed = await t.counterOrder("placed");
    const open = await t.counterOrder("open");
    const facts: Parameters<AttendanceRecorder>[1][] = [];
    const deps = t.depsWith({
      attendance: (_tx, fact) => {
        facts.push(fact);
        return Promise.resolve();
      },
    });

    const placedRequest = await t.requestFor(placed, "18.00", null);
    await t.close(placedRequest, deps);
    const placedFacts = facts.splice(0);
    await t.close(await t.requestFor(open, "18.00", null), deps);

    expect(placedFacts).toEqual([
      expect.objectContaining({
        source: "order",
        key: `service:${placed}:${placedRequest.submissionId}`,
        personId: t.venue.operatorId,
      }),
    ]);
    expect(facts.filter((fact) => fact.key.startsWith("service:"))).toEqual([]);
    expect(facts).toHaveLength(1);
  });

  it("rolls back the invoice, its number, outbox, delivery reservation and settlement on a later failure", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    await inTx(t.venue, (tx) =>
      tx
        .update(workingOrders)
        .set({
          invoiceDelivery: {
            medium: "email",
            recipient: "customer@example.com",
            personId: t.venue.operatorId,
          },
        })
        .where(eq(workingOrders.id, party.tabId)),
    );
    const request = await t.requestFor(party.tabId, "12.00", party.partyId, {
      delivery: { medium: "email", recipient: "customer@example.com" },
    });
    const before = await t.ledger();

    await expect(
      t.close(
        request,
        t.depsWith({
          admitPartyRelease: () => Promise.reject(new Error("injected after settlement")),
        }),
      ),
    ).rejects.toThrow("injected after settlement");

    expect(await t.ledger()).toEqual(before);
  });
});

it("completes the seated booking when payment finishes the party", async () => {
  const party = await seatedWith(t.venue, "House salad");
  const id = await linkSeatedBooking(t.venue, party);
  await serveAll(party);
  const result = await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
  expect(result.party.state).toBe("closed");
  expect(await t.venue.db.select().from(bookings).where(eq(bookings.id, id)).get()).toMatchObject({
    status: "completed",
  });
});
