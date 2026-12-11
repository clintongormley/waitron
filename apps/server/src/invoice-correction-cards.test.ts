import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import {
  deviceProfiles,
  devices,
  invoiceCorrectionRefunds,
  sales,
  refunds,
  tenders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createPrinter } from "@waitron/printing";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { previewCorrectionAmounts } from "@waitron/core";
import { endDeviceSessions, endSession, loginWithPin, tillSessions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { recordAttendanceFact } from "./attendance-capture.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { takeBillPayment } from "./bill-payments.js";
import { takeReaderBillPayment } from "./bill-reader-payment.js";
import { giveCorrectionCash, parseCorrectionCash } from "./invoice-correction-cash.js";
import {
  closeInvoiceCorrection,
  fileInvoiceCorrectionNow,
  listOpenInvoiceCorrections,
  listWaitingCardRefunds,
  openInvoiceCorrection,
  previewInvoiceCorrection,
  readInvoiceCorrection,
} from "./invoice-corrections.js";
import { parseInvoiceCorrection } from "./testing/invoice-correction.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import {
  resumeTenderRefund,
  startTenderRefundResolvers,
  stopTenderRefundResolvers,
} from "./tender-refund-sends.js";
import { refundSettledTender } from "./tender-refunds.js";
import { inTx } from "./testing/bill-venue.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { zonePaymentVenue } from "./testing/zone-payment-venue.js";
import { VENUE_SERVICE } from "./modules.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import type { OrderZoneCondition } from "./zone-access.js";

let v: Awaited<ReturnType<typeof zonePaymentVenue>>;
let reasonId: string;
useVenueDb({
  resetPerTest: false,
  timeoutMs: 60_000,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    v = await zonePaymentVenue(db);
    reasonId = (await inTx(v, (tx) => listAdjustmentReasons(tx))).find(
      (reason) => reason.kind === "void" && !reason.noteRequired,
    )!.id;
  },
});
beforeEach(() => {
  v.set("2026-10-14T23:30:00.000Z");
  startTenderRefundResolvers(v.db);
});
afterEach(async () => {
  v.card.scriptLookups(null);
  await stopTenderRefundResolvers(v.db);
});

const deps = () => ({ backend: v.backend, clock: v.deps.clock, attendance: recordAttendanceFact });
const rectify = { authorizedBy: "", permission: "sale.rectify", viaOverride: false };

/** A €24.20 ticket paid €14.20 in cash, then €10.00 on the reader; its sale and card payment. */
async function cashAndReader(cardTip = "0.00") {
  const id = await v.bill();
  await takeBillPayment(v.deps, v.cfg, id, await v.request(id, "cash", "14.20"), v.operator);
  await takeReaderBillPayment(
    v.deps,
    v.cfg,
    id,
    {
      ...(await v.request(id, "card", "10.00")),
      ...(cardTip === "0.00" ? {} : { tip: cardTip, addedTip: cardTip }),
    },
    v.operator,
  );
  const [sale] = await v.db.select().from(sales).where(eq(sales.workingOrderId, id));
  const card = (await v.db.select().from(tenders).where(eq(tenders.saleId, sale!.id))).find(
    (row) => row.method === "card",
  )!;
  return { saleId: brandSaleId(sale!.id), cardTenderId: card.id };
}

async function splitOf(saleId: SaleId, gross: string) {
  return (
    await inTx(v, (tx) =>
      previewCorrectionAmounts(tx, v.backend, saleId, v.cfg.nodeId, { gross: decimal(gross) }),
    )
  ).vatBreakdown.map(({ rate, base, tax }) => ({ rate, base, tax }));
}

async function open(saleId: SaleId, gross: string) {
  const expectedSplit = await splitOf(saleId, gross);
  return inTx(v, (tx) =>
    openInvoiceCorrection(
      tx,
      deps(),
      v.cfg,
      saleId,
      parseInvoiceCorrection({
        submissionId: randomUUID(),
        gross,
        reasonId,
        note: null,
        expectedSplit,
      }),
      {
        personId: v.adminId,
        authorization: { ...rectify, authorizedBy: v.adminId },
      },
    ),
  );
}

async function cash(correctionId: string, amount: string, sessionId = v.operator.sessionId) {
  return inTx(v, (tx) =>
    giveCorrectionCash(
      tx,
      deps(),
      v.cfg,
      correctionId,
      parseCorrectionCash({ submissionId: randomUUID(), amount }),
      {
        personId: v.adminId,
        authz: { sessionId },
        authorization: { authorizedBy: v.adminId, permission: "sale.refund", viaOverride: false },
      },
    ),
  );
}

/** `amount` back on the reader payment through Refund a payment, a leg of `correctionId` when
 * named. */
async function cardRefund(
  t: { saleId: SaleId; cardTenderId: string },
  amount: string,
  correctionId?: string,
  operator = v.operator,
) {
  const submissionId = randomUUID();
  return refundSettledTender(
    v.deps,
    v.cfg,
    t.saleId,
    {
      submissionId,
      tenderId: t.cardTenderId,
      appliedAmount: amount,
      tipAmount: "0.00",
      reason: "Goodwill",
      ...(correctionId === undefined
        ? {}
        : { invoiceCorrection: { id: correctionId, requestId: submissionId } }),
    },
    operator,
  );
}

/** Leaves the next reader refund pending: the processor's answer is lost. */
function loseNextAnswer() {
  v.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
}

/** The card company reports the refund `refundId` went through; the background pass runs, a minute
 * apart, until the refund is no longer pending. */
async function confirmedByThePass(refundId: string) {
  v.card.scriptLookups({
    kind: "match",
    providerRefundRef: `confirmed-${refundId}`,
    outcome: "completed",
    providerStatus: "succeeded",
  });
  for (let minute = 31; minute < 60; minute++) {
    const [row] = await v.db.select().from(refunds).where(eq(refunds.id, refundId));
    if (row!.state !== "pending") return row!;
    v.set(`2026-10-14T23:${String(minute)}:00.000Z`);
    await recoverTenderRefunds(v.deps);
  }
  throw new Error(`refund ${refundId} still pending`);
}

const read = (correctionId: string) =>
  inTx(v, (tx) => readInvoiceCorrection(tx, v.backend, v.cfg, correctionId));
const fileNow = (correctionId: string, expectedSplit: Awaited<ReturnType<typeof splitOf>>) =>
  inTx(v, (tx) =>
    fileInvoiceCorrectionNow(
      tx,
      deps(),
      v.cfg,
      correctionId,
      { expectedSplit },
      { personId: v.adminId, authz: { sessionId: v.operator.sessionId } },
    ),
  );
const close = (correctionId: string) =>
  inTx(v, (tx) =>
    closeInvoiceCorrection(
      tx,
      { ...deps(), db: v.db, admission: testTradingAdmission() },
      v.cfg,
      correctionId,
      { personId: v.adminId },
    ),
  );
const salesCount = () => v.db.all<{ n: number }>(sql`select count(*) as n from sales`)[0]!.n;

describe("a correction's connected card legs", () => {
  it("previews a correction of a ticket paid partly on the reader", async () => {
    const { saleId } = await cashAndReader();
    await expect(
      inTx(v, (tx) =>
        previewInvoiceCorrection(tx, v.backend, v.cfg, v.deps.clock.now(), saleId, {
          gross: "24.20",
        }),
      ),
    ).resolves.toMatchObject({ gross: "24.20", moneyRefundable: "24.20" });
  });

  it("files when the background pass confirms a card leg, with nobody signed in", async () => {
    const printer = await inTx(v, (tx) =>
      createPrinter(tx, { name: "Receipts", transport: "cloud_poll", pollId: randomUUID() }),
    );
    v.db.run(sql`update devices set receipt_printer_id = ${printer.id} where id = ${v.deviceId}`);
    const [profile] = await v.db
      .select({ id: deviceProfiles.id, capabilities: deviceProfiles.capabilities })
      .from(devices)
      .innerJoin(deviceProfiles, eq(deviceProfiles.id, devices.deviceProfileId))
      .where(eq(devices.id, v.deviceId));
    const setCapabilities = async (capabilities: string[]) => {
      await v.db
        .update(deviceProfiles)
        .set({ capabilities })
        .where(eq(deviceProfiles.id, profile!.id));
    };
    onTestFinished(() => setCapabilities(profile!.capabilities as string[]));
    await setCapabilities([...(profile!.capabilities as string[]), "print-receipt"]);
    const t = await cashAndReader();
    const { correction } = await open(t.saleId, "24.20");
    const session = await inTx(v, (tx) =>
      loginWithPin(tx, { deviceId: v.deviceId, personId: v.adminId, pin: "1234" }),
    );
    const opener = { ...v.operator, sessionId: session.id };
    await cash(correction.id, "14.20", opener.sessionId);
    loseNextAnswer();
    const leg = await cardRefund(t, "10.00", correction.id, opener);
    expect(leg.state).toBe("pending");
    expect(await read(correction.id)).toMatchObject({ pending: "10.00", fileNow: null });
    expect(await inTx(v, (tx) => endSession(tx, session.token))).toBe(true);
    try {
      await inTx(v, (tx) => endDeviceSessions(tx, v.deviceId));
      expect(
        await v.db
          .select({ id: tillSessions.id })
          .from(tillSessions)
          .where(and(eq(tillSessions.personId, v.adminId), isNull(tillSessions.endedAt))),
      ).toEqual([]);
      const before = salesCount();

      // Control: a pass while the card company still answers pending files nothing.
      await recoverTenderRefunds(v.deps);
      expect(await read(correction.id)).toMatchObject({ state: "open", pending: "10.00" });
      expect(salesCount()).toBe(before);

      expect(await confirmedByThePass(leg.id)).toMatchObject({ state: "completed" });

      expect(salesCount()).toBe(before + 1);
      const filed = await read(correction.id);
      expect(filed).toMatchObject({
        state: "filed",
        moneyBack: "24.20",
        pending: "0.00",
        left: "0.00",
        fileNow: null,
      });
      const [corrective] = await v.db
        .select()
        .from(sales)
        .where(eq(sales.id, filed.correctiveSaleId!));
      expect(corrective).toMatchObject({
        correctsSaleId: t.saleId,
        total: -2420,
        authorizedBy: v.adminId,
      });
      // Filed with nobody asking at the till, its receipt still prints, once, on that till's
      // receipt printer, and opens no drawer.
      expect(
        v.db.all(
          sql`select kind, printer_id as printerId, receipt_copy as copy from print_jobs where sale_id = ${corrective!.id}`,
        ),
      ).toEqual([{ kind: "document", printerId: printer.id, copy: 0 }]);
      await recoverTenderRefunds(v.deps);
      expect(
        v.db.all(sql`select kind from print_jobs where sale_id = ${corrective!.id}`),
      ).toHaveLength(1);
    } finally {
      v.db.run(sql`update devices set receipt_printer_id = null where id = ${v.deviceId}`);
      // Later cases sign in through the venue's operator session.
      v.operator.sessionId = (
        await inTx(v, (tx) =>
          loginWithPin(tx, { deviceId: v.deviceId, personId: v.adminId, pin: "1234" }),
        )
      ).id;
    }
  });

  it("files for the money back when a card leg failed", async () => {
    const t = await cashAndReader();
    const { correction } = await open(t.saleId, "24.20");
    await cash(correction.id, "14.20");
    v.card.scriptNextRefund({ made: "failed", answer: "made" });

    expect(await cardRefund(t, "10.00", correction.id)).toMatchObject({ state: "failed" });

    const split = await splitOf(t.saleId, "14.20");
    expect(await read(correction.id)).toMatchObject({
      state: "open",
      moneyBack: "14.20",
      pending: "0.00",
      left: "10.00",
      fileNow: { gross: "14.20", vatBreakdown: split },
    });
    const filed = await fileNow(correction.id, split);
    expect(filed).toMatchObject({ state: "filed", moneyBack: "14.20" });
    const [corrective] = await v.db
      .select()
      .from(sales)
      .where(eq(sales.id, filed.correctiveSaleId!));
    expect(corrective).toMatchObject({ correctsSaleId: t.saleId, total: -1420 });
  });

  it("refuses to open while a refund on the ticket is pending, and opens once it completes", async () => {
    const t = await cashAndReader("1.00");
    loseNextAnswer();
    const ordinary = await refundSettledTender(
      v.deps,
      v.cfg,
      t.saleId,
      {
        submissionId: randomUUID(),
        tenderId: t.cardTenderId,
        appliedAmount: "0.00",
        tipAmount: "1.00",
        reason: "Goodwill",
      },
      v.operator,
    );
    expect(ordinary).toMatchObject({ state: "pending" });
    const refused = {
      code: "invoice_correction.refund_pending",
      params: { saleId: t.saleId, refundId: ordinary.id },
    };
    await expect(open(t.saleId, "5.00")).rejects.toMatchObject(refused);
    await expect(
      inTx(v, (tx) =>
        previewInvoiceCorrection(tx, v.backend, v.cfg, v.deps.clock.now(), t.saleId, {
          gross: "5.00",
        }),
      ),
    ).rejects.toMatchObject(refused);

    await confirmedByThePass(ordinary.id);

    await expect(open(t.saleId, "5.00")).resolves.toMatchObject({ correction: { state: "open" } });
  });

  it("refuses to file or close with cash back while a card leg is pending, and the pass files once it completes", async () => {
    const t = await cashAndReader();
    const { correction } = await open(t.saleId, "24.20");
    await cash(correction.id, "14.20");
    loseNextAnswer();
    const leg = await cardRefund(t, "10.00", correction.id);
    const refused = {
      code: "invoice_correction.refund_pending",
      params: { saleId: t.saleId, refundId: leg.id },
    };
    const before = salesCount();
    await expect(fileNow(correction.id, await splitOf(t.saleId, "14.20"))).rejects.toMatchObject(
      refused,
    );
    await expect(close(correction.id)).rejects.toMatchObject(refused);
    expect(await read(correction.id)).toMatchObject({
      state: "open",
      moneyBack: "14.20",
      pending: "10.00",
    });
    expect(salesCount()).toBe(before);

    const cashLegs = (await read(correction.id)).legs.filter((row) => row.id !== leg.id);

    await confirmedByThePass(leg.id);

    expect(salesCount()).toBe(before + 1);
    const filed = await read(correction.id);
    expect(filed).toMatchObject({ state: "filed", moneyBack: "24.20", pending: "0.00" });
    const [corrective] = await v.db
      .select()
      .from(sales)
      .where(eq(sales.id, filed.correctiveSaleId!));
    expect(corrective).toMatchObject({
      correctsSaleId: t.saleId,
      total: -2420,
      authorizedBy: v.adminId,
    });
    expect(filed.legs).toEqual([
      ...cashLegs,
      { ...leg, state: "completed", completedAt: expect.any(String) },
    ]);
  });

  it("a retried card leg the card company says went through is counted once, and Finish files the correction once", async () => {
    const t = await cashAndReader();
    const { correction } = await open(t.saleId, "24.20");
    await cash(correction.id, "14.20");
    loseNextAnswer();
    const leg = await cardRefund(t, "10.00", correction.id);
    const sends = v.card.refundCalls.length;
    v.card.scriptLookups({
      kind: "match",
      providerRefundRef: `confirmed-${leg.id}`,
      outcome: "completed",
      providerStatus: "succeeded",
    });
    for (let press = 0; press < 2; press++)
      expect(await resumeTenderRefund(v.deps, leg.id, "retry")).toMatchObject({
        state: "completed",
      });
    expect(v.card.refundCalls).toHaveLength(sends);
    const split = await splitOf(t.saleId, "24.20");
    expect(await read(correction.id)).toMatchObject({
      state: "open",
      moneyBack: "24.20",
      pending: "0.00",
      left: "0.00",
      fileNow: { gross: "24.20", vatBreakdown: split },
    });

    const before = salesCount();
    const filed = await fileNow(correction.id, split);
    expect(filed).toMatchObject({ state: "filed", moneyBack: "24.20" });
    await expect(fileNow(correction.id, split)).rejects.toMatchObject({
      code: "invoice_correction.not_open",
    });
    await recoverTenderRefunds(v.deps);
    expect(salesCount()).toBe(before + 1);
    const correctives = await v.db.select().from(sales).where(eq(sales.correctsSaleId, t.saleId));
    expect(correctives.map((row) => row.total)).toEqual([-2420]);
  });

  it("answers a repeated card leg with its refund after the leg has filed the correction", async () => {
    const t = await cashAndReader();
    const { correction } = await open(t.saleId, "24.20");
    await cash(correction.id, "14.20");
    const submissionId = randomUUID();
    const request = {
      submissionId,
      tenderId: t.cardTenderId,
      appliedAmount: "10.00",
      tipAmount: "0.00",
      reason: "Goodwill",
      invoiceCorrection: { id: correction.id, requestId: submissionId },
    };
    const leg = await refundSettledTender(v.deps, v.cfg, t.saleId, request, v.operator);
    expect(leg).toMatchObject({ state: "completed" });
    expect(await read(correction.id)).toMatchObject({ state: "filed" });
    const refundsBefore = await v.db.select().from(refunds);
    const salesBefore = salesCount();

    await expect(
      refundSettledTender(v.deps, v.cfg, t.saleId, request, v.operator),
    ).resolves.toEqual(leg);
    expect(await v.db.select().from(refunds)).toEqual(refundsBefore);
    expect(salesCount()).toBe(salesBefore);
  });
});

describe("the card refunds still waiting that Find a bill lists", () => {
  const waiting = (inZones?: OrderZoneCondition) =>
    inTx(v, (tx) => listWaitingCardRefunds(tx, inZones));
  const waitingIds = async (inZones?: OrderZoneCondition) =>
    (await waiting(inZones)).map((row) => row.id);

  /** The €1.00 tip of `t`'s reader payment back through Refund a payment, naming no correction. */
  const tipBack = (t: { saleId: SaleId; cardTenderId: string }) =>
    refundSettledTender(
      v.deps,
      v.cfg,
      t.saleId,
      {
        submissionId: randomUUID(),
        tenderId: t.cardTenderId,
        appliedAmount: "0.00",
        tipAmount: "1.00",
        reason: "Goodwill",
      },
      v.operator,
    );

  /** A pending refund written as `fields` say beside a completed tip refund of a fresh ticket: rows
   * the refund paths never leave pending, marked failed once the test ends so no later recovery
   * pass meets them. */
  async function pendingAs(
    fields: (t: { cardTenderId: string }) => Promise<Partial<typeof refunds.$inferInsert>>,
  ) {
    const t = await cashAndReader("1.00");
    const template = await tipBack(t);
    const [row] = await v.db.select().from(refunds).where(eq(refunds.id, template.id));
    const id = randomUUID();
    await v.db.insert(refunds).values({
      ...row!,
      id,
      submissionId: randomUUID(),
      state: "pending",
      completedAt: null,
      providerRefundRef: null,
      providerStatus: null,
      ...(await fields(t)),
    });
    onTestFinished(async () => {
      await v.db
        .update(refunds)
        .set({ state: "failed", failedAt: "2026-10-14T23:59:00.000Z" })
        .where(eq(refunds.id, id));
    });
    return id;
  }

  /** The place Find a bill's list of sales gives the sale `saleId`. */
  const placeOf = (saleId: SaleId) =>
    inTx(v, async (tx) => {
      const q = await readInvoiceNumber(tx, saleId);
      const page = await readFindTransactions(tx, { q, page: 0, dates: { preset: "any" } });
      const row = page.rows.find((found) => found.saleId === saleId && found.refundId === null)!;
      return {
        tableName: row.tableName,
        orderNumber: row.orderNumber,
        zoneName: row.zoneName,
        customerName: row.customerName,
      };
    });

  it("names each waiting refund's and open correction's place as Find a bill's list of sales does", async () => {
    const refunded = await cashAndReader("1.00");
    loseNextAnswer();
    const refund = await tipBack(refunded);
    const corrected = await cashAndReader();
    const { correction } = await open(corrected.saleId, "14.20");
    const [refundPlace, correctionPlace] = [
      await placeOf(refunded.saleId),
      await placeOf(corrected.saleId),
    ];
    expect(refundPlace.tableName).toMatch(/^Worker /);
    expect(correctionPlace.tableName).not.toBe(refundPlace.tableName);

    const listedRefund = (await waiting()).find((row) => row.id === refund.id);
    const corrections = await inTx(v, (tx) => listOpenInvoiceCorrections(tx));
    const listedCorrection = corrections.find((row) => row.id === correction.id);

    expect(listedRefund).toMatchObject(refundPlace);
    expect(listedCorrection).toMatchObject(correctionPlace);
  });

  it("lists a card refund still waiting with no correction, oldest first, with its invoice number", async () => {
    const first = await cashAndReader("1.00");
    v.set("2026-10-14T23:40:00.000Z");
    loseNextAnswer();
    const later = await tipBack(first);
    const second = await cashAndReader("1.00");
    v.set("2026-10-14T23:35:00.000Z");
    loseNextAnswer();
    const earlier = await tipBack(second);
    const numbers = await inTx(v, async (tx) => [
      await readInvoiceNumber(tx, second.saleId),
      await readInvoiceNumber(tx, first.saleId),
    ]);

    const places = [await placeOf(second.saleId), await placeOf(first.saleId)];
    const listed = (await waiting()).filter((row) => [later.id, earlier.id].includes(row.id));

    expect(listed).toEqual([
      {
        id: earlier.id,
        saleId: second.saleId,
        tenderId: second.cardTenderId,
        state: "pending",
        appliedAmount: "0.00",
        tipAmount: "1.00",
        createdAt: "2026-10-14T23:35:00.000Z",
        completedAt: null,
        invoiceNumber: numbers[0],
        ...places[0],
      },
      {
        id: later.id,
        saleId: first.saleId,
        tenderId: first.cardTenderId,
        state: "pending",
        appliedAmount: "0.00",
        tipAmount: "1.00",
        createdAt: "2026-10-14T23:40:00.000Z",
        completedAt: null,
        invoiceNumber: numbers[1],
        ...places[1],
      },
    ]);
  });

  it("leaves out a settled refund, a cash one, another card machine's, an open bill's, and a correction's leg", async () => {
    const completed = await tipBack(await cashAndReader("1.00"));
    v.card.scriptNextRefund({ made: "failed", answer: "made" });
    const failed = await tipBack(await cashAndReader("1.00"));
    expect([completed.state, failed.state]).toEqual(["completed", "failed"]);
    const unsent = { provider: null, providerPaymentRef: null };
    const cashOne = await pendingAs(async () => ({ method: "cash", ...unsent }));
    const otherMachine = await pendingAs(async () => ({ manual: true, ...unsent }));
    const openBill = await pendingAs(async ({ cardTenderId }) => {
      const [tender] = await v.db.select().from(tenders).where(eq(tenders.id, cardTenderId));
      return { billPaymentId: tender!.billPaymentId, saleId: null, tenderId: null };
    });
    const t = await cashAndReader();
    const { correction } = await open(t.saleId, "24.20");
    loseNextAnswer();
    const leg = await cardRefund(t, "10.00", correction.id);
    expect(leg).toMatchObject({ state: "pending" });

    const ids = await waitingIds();

    for (const id of [completed.id, failed.id, cashOne, otherMachine, openBill, leg.id])
      expect(ids).not.toContain(id);
    const corrections = await inTx(v, (tx) => listOpenInvoiceCorrections(tx));
    expect(corrections.find((row) => row.id === correction.id)?.legs).toMatchObject([
      { id: leg.id, state: "pending" },
    ]);
  });

  it("lists a waiting refund whose correction is no longer open", async () => {
    const t = await cashAndReader();
    const { correction } = await open(t.saleId, "14.20");
    expect(await cash(correction.id, "14.20")).toMatchObject({ correction: { state: "filed" } });
    const id = await pendingAs(async () => ({}));
    await v.db
      .insert(invoiceCorrectionRefunds)
      .values({ invoiceCorrectionId: correction.id, tenderRefundId: id, requestId: randomUUID() });

    expect(await waitingIds()).toContain(id);
  });

  it("leaves out a refund whose invoice the till's zones do not admit", async () => {
    const t = await cashAndReader("1.00");
    loseNextAnswer();
    const { id } = await tipBack(t);
    const inZones =
      (zoneIds: string[]): OrderZoneCondition =>
      (orderId) =>
        VENUE_SERVICE.orderInZones(orderId, zoneIds);

    expect(await waitingIds(inZones([v.zoneId]))).toContain(id);
    expect(await waitingIds(inZones([randomUUID()]))).not.toContain(id);
  });
});
