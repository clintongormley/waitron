import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  incidents,
  invoiceCorrections,
  sales,
  refunds,
  tenders,
  withFoldedPersonChanges,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { markIncidentHandled, previewCorrectionAmounts } from "@waitron/core";
import { persons } from "@waitron/identity";
import type { Logger } from "@waitron/server-kit";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, decimal, saleId as brandSaleId, type SaleId } from "@waitron/shared";
import { recordAttendanceFact } from "./attendance-capture.js";
import { takeBillPayment } from "./bill-payments.js";
import { takeReaderBillPayment } from "./bill-reader-payment.js";
import { handleCorrectionAlerts } from "./correction-incidents.js";
import {
  fileCorrectionAutomatically,
  sweepInvoiceCorrections,
} from "./invoice-correction-alerts.js";
import { giveCorrectionCash, parseCorrectionCash } from "./invoice-correction-cash.js";
import {
  closeInvoiceCorrection,
  fileInvoiceCorrectionNow,
  openInvoiceCorrection,
  readInvoiceCorrection,
} from "./invoice-corrections.js";
import { parseInvoiceCorrection } from "./testing/invoice-correction.js";
import { replaceRefused } from "./testing/customer-fix.js";
import {
  giveTheSecondTillAPrinter,
  letTheTillPrintReceipts,
  refuseSalePrints,
  takeTheTillsPrinter,
} from "./testing/receipt-printing-till.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import type { TenderRefundDeps } from "./tender-refunds.js";
import { startTenderRefundResolvers, stopTenderRefundResolvers } from "./tender-refund-sends.js";
import { refundSettledTender } from "./tender-refunds.js";
import { inTx, send } from "./testing/bill-venue.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import {
  adminTillCookie,
  markDelivered,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { zonePaymentVenue } from "./testing/zone-payment-venue.js";

/** While `on`, the next reservation of a corrective's delivery throws. */
const reserveFault = vi.hoisted(() => ({ on: false }));
vi.mock("./invoice-delivery.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./invoice-delivery.js")>();
  return {
    ...real,
    reserveInvoiceDelivery: (...args: Parameters<typeof real.reserveInvoiceDelivery>) => {
      if (!reserveFault.on || !args[2].requestKey.startsWith("corrective:"))
        return real.reserveInvoiceDelivery(...args);
      reserveFault.on = false;
      return Promise.reject(new Error("injected reservation fault"));
    },
  };
});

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

/** Each case starts three hours after the one before, so no fiscal record it writes is dated
 * before one an earlier case wrote. */
let start = Date.parse("2026-10-14T08:00:00.000Z");
beforeEach(() => {
  start += 3 * 3_600_000;
  at(0);
  startTenderRefundResolvers(v.db);
});
afterEach(async () => {
  v.card.scriptLookups(null);
  await stopTenderRefundResolvers(v.db);
});

/** Sets the clock `minutes` after the case's start. */
function at(minutes: number) {
  v.set(new Date(start + minutes * 60_000).toISOString());
}

const deps = () => ({
  db: v.db,
  admission: testTradingAdmission(),
  backend: v.backend,
  clock: v.deps.clock,
  attendance: recordAttendanceFact,
});

/** A €24.20 ticket paid in cash, its €20.00 correction opened and €15.00 of it given back in cash
 * now. */
async function fifteenBack() {
  const id = await v.bill();
  await takeBillPayment(v.deps, v.cfg, id, await v.request(id, "cash", "24.20"), v.operator);
  const [sale] = await v.db.select().from(sales).where(eq(sales.workingOrderId, id));
  const saleId = brandSaleId(sale!.id);
  const correctionId = await open(saleId, "20.00");
  await giveCash(correctionId, "15.00");
  return { saleId, correctionId, completedSince: new Date(start).toISOString() };
}

/** Opens a correction of `gross` off the sale, approved by `approverId`; its id. */
async function open(saleId: SaleId, gross: string, approverId = v.adminId) {
  const expectedSplit = await splitOf(saleId, gross);
  const { correction } = await inTx(v, (tx) =>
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
        authorization: { authorizedBy: approverId, permission: "sale.rectify", viaOverride: false },
      },
    ),
  );
  return correction.id;
}

/** Gives `amount` of correction `correctionId` back in cash now. */
async function giveCash(correctionId: string, amount: string) {
  await inTx(v, (tx) =>
    giveCorrectionCash(
      tx,
      deps(),
      v.cfg,
      correctionId,
      parseCorrectionCash({ submissionId: randomUUID(), amount }),
      {
        personId: v.adminId,
        authz: { sessionId: v.operator.sessionId },
        authorization: { authorizedBy: v.adminId, permission: "sale.refund", viaOverride: false },
      },
    ),
  );
}

async function splitOf(saleId: SaleId, gross: string) {
  return (
    await inTx(v, (tx) =>
      previewCorrectionAmounts(tx, v.backend, saleId, v.cfg.nodeId, { gross: decimal(gross) }),
    )
  ).vatBreakdown.map(({ rate, base, tax }) => ({ rate, base, tax }));
}

/** The alerts of `code`, by default the unfinished-correction one, raised for `saleId`. */
const alertsFor = (saleId: string, code = "invoice_correction.unfinished") =>
  v.db
    .select({ params: incidents.params, severity: incidents.severity, source: incidents.source })
    .from(incidents)
    .where(and(eq(incidents.code, code), eq(incidents.saleId, saleId)));

describe("the unfinished-correction alert", () => {
  it("raises the unfinished alert once a correction has had money back for over an hour", async () => {
    const { saleId, correctionId, completedSince } = await fifteenBack();
    at(59);
    await recoverTenderRefunds(v.deps);
    expect(await alertsFor(saleId)).toEqual([]);

    at(61);
    await recoverTenderRefunds(v.deps);
    const raised = [
      {
        params: { correctionId, saleId, moneyBack: "15.00", completedSince },
        severity: "warning",
        source: "payment_check",
      },
    ];
    expect(await alertsFor(saleId)).toEqual(raised);

    await inTx(v, (tx) =>
      handleCorrectionAlerts(
        tx,
        { id: randomUUID(), originalSaleId: saleId },
        v.deps.clock.now().instant,
      ),
    );
    at(120);
    await recoverTenderRefunds(v.deps);
    expect(await alertsFor(saleId)).toEqual(raised);
  });

  // Control: the case above raises the alert for an open correction at the same +61 minutes.
  it("raises nothing for a correction filed within the hour", async () => {
    const { saleId, correctionId } = await fifteenBack();
    at(30);
    const expectedSplit = await splitOf(saleId, "15.00");
    await expect(
      inTx(v, (tx) =>
        fileInvoiceCorrectionNow(
          tx,
          deps(),
          v.cfg,
          correctionId,
          { expectedSplit },
          { personId: v.adminId, authz: { sessionId: v.operator.sessionId } },
        ),
      ),
    ).resolves.toMatchObject({ state: "filed" });
    at(61);
    await recoverTenderRefunds(v.deps);
    expect(await alertsFor(saleId)).toEqual([]);
  });

  it("logs a failed refund without failing the pass or losing another refund’s alert", async () => {
    const { saleId } = await fifteenBack();
    const other = await v.bill();
    await takeReaderBillPayment(
      v.deps,
      v.cfg,
      other,
      { ...(await v.request(other, "card", "24.20")), tip: "1.00", addedTip: "1.00" },
      v.operator,
    );
    const [sale] = await v.db.select().from(sales).where(eq(sales.workingOrderId, other));
    const [tender] = await v.db.select().from(tenders).where(eq(tenders.saleId, sale!.id));
    v.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const submissionId = randomUUID();
    const refund = await refundSettledTender(
      v.deps,
      v.cfg,
      brandSaleId(sale!.id),
      {
        submissionId,
        tenderId: tender!.id,
        appliedAmount: "0.00",
        tipAmount: "1.00",
        reason: "Goodwill",
      },
      v.operator,
    );
    expect(refund.state).toBe("pending");
    v.card.scriptLookups({
      kind: "match",
      providerRefundRef: `confirmed-${refund.id}`,
      outcome: "completed",
      providerStatus: "succeeded",
    });
    v.db.run(sql`create trigger fail_recovered_refund before update of state on refunds
      when new.state = 'completed' begin select raise(abort, 'refund storage unavailable'); end`);

    at(61);
    const log = vi.fn<Logger>();
    try {
      await expect(recoverTenderRefunds({ ...v.deps, log })).resolves.toMatchObject({
        pending: 1,
        nextDueAt: expect.any(Date),
      });
    } finally {
      v.db.run(sql`drop trigger fail_recovered_refund`);
    }
    expect(log).toHaveBeenCalledWith("error", "tender_refund.recovery_failed", {
      refundId: refund.id,
      errorCode: "unknown",
    });
    expect(await alertsFor(saleId)).toHaveLength(1);
  });

  it("measures the hour from the earliest completed refund, not the latest", async () => {
    const { saleId, correctionId, completedSince } = await fifteenBack();
    at(45);
    await giveCash(correctionId, "3.00");
    at(61);
    await sweepInvoiceCorrections(v.deps, v.deps.clock.now().instant);
    expect(await alertsFor(saleId)).toEqual([
      {
        params: { correctionId, saleId, moneyBack: "18.00", completedSince },
        severity: "warning",
        source: "payment_check",
      },
    ]);
  });

  it("takes no write lock until a correction is due an alert", async () => {
    await fifteenBack();
    const lock = vi.spyOn(v.db, "withWriteLock");
    try {
      // Earlier cases leave open corrections in this database, so only an hour before any case's
      // first refund is nothing due.
      await sweepInvoiceCorrections(v.deps, new Date("2026-10-14T08:00:00.000Z"));
      expect(lock).not.toHaveBeenCalled();
      at(61);
      await sweepInvoiceCorrections(v.deps, v.deps.clock.now().instant);
      expect(lock).toHaveBeenCalledOnce();
    } finally {
      lock.mockRestore();
    }
  });

  it("takes no write lock for a correction already alerted, and alerts again once it is handled", async () => {
    const { saleId } = await fifteenBack();
    at(61);
    await sweepInvoiceCorrections(v.deps, v.deps.clock.now().instant);
    const lock = vi.spyOn(v.db, "withWriteLock");
    try {
      at(62);
      await sweepInvoiceCorrections(v.deps, v.deps.clock.now().instant);
      expect(lock).not.toHaveBeenCalled();

      const [raised] = await v.db
        .select({ id: incidents.id })
        .from(incidents)
        .where(
          and(eq(incidents.code, "invoice_correction.unfinished"), eq(incidents.saleId, saleId)),
        );
      await inTx(v, (tx) =>
        markIncidentHandled(tx, { id: raised!.id, personId: v.adminId, handledAt: new Date() }),
      );
      lock.mockClear();
      at(63);
      await sweepInvoiceCorrections(v.deps, v.deps.clock.now().instant);
      expect(lock).toHaveBeenCalledOnce();
      expect(await alertsFor(saleId)).toHaveLength(2);
    } finally {
      lock.mockRestore();
    }
  });

  it("raises the alert while refunds are paused", async () => {
    const { saleId } = await fifteenBack();
    at(61);
    const [{ pending }] = v.db.all<{ pending: number }>(
      sql`select count(*) as pending from refunds
        where state = 'pending' and method = 'card' and manual = 0`,
    ) as [{ pending: number }];
    await expect(
      recoverTenderRefunds({ ...v.deps, clockUnconfirmed: () => true }),
    ).resolves.toMatchObject({ pending });
    expect(await alertsFor(saleId)).toHaveLength(1);
  });
});

/** A €24.20 ticket paid on the reader; its sale and card payment. */
async function paidOnTheReader() {
  const id = await v.bill();
  await takeReaderBillPayment(v.deps, v.cfg, id, await v.request(id, "card", "24.20"), v.operator);
  const [sale] = await v.db.select().from(sales).where(eq(sales.workingOrderId, id));
  const [tender] = await v.db.select().from(tenders).where(eq(tenders.saleId, sale!.id));
  return { saleId: brandSaleId(sale!.id), tenderId: tender!.id };
}

/** `amount` back on the reader payment through Refund a payment, as a leg of `correctionId`,
 * on `backend`. */
function cardLeg(
  t: { saleId: SaleId; tenderId: string },
  correctionId: string,
  amount: string,
  backend = v.backend,
  log?: Logger,
  deps: TenderRefundDeps = v.deps,
) {
  const submissionId = randomUUID();
  return refundSettledTender(
    { ...deps, backend, ...(log === undefined ? {} : { log }) },
    v.cfg,
    t.saleId,
    {
      submissionId,
      tenderId: t.tenderId,
      appliedAmount: amount,
      tipAmount: "0.00",
      reason: "Goodwill",
      invoiceCorrection: { id: correctionId, requestId: submissionId },
    },
    v.operator,
  );
}

/** The real backend, which runs `sweep` once, at its first read of filed figures after every
 * refund of the sale `saleId` is saved completed: a person's filing previews the correction, which
 * reads them, before its write transaction. */
function sweepingBeforeFiling(saleId: SaleId, sweep: () => Promise<void>) {
  const ran = { swept: false };
  const backend = Object.create(v.backend, {
    filedFiguresFor: {
      value: async (...args: Parameters<NonNullable<typeof v.backend.filedFiguresFor>>) => {
        const states = v.db.all<{ state: string }>(
          sql`select state from refunds where sale_id = ${saleId}`,
        );
        if (!ran.swept && states.length > 0 && states.every((row) => row.state === "completed")) {
          ran.swept = true;
          await sweep();
        }
        return v.backend.filedFiguresFor!(...args);
      },
    },
  }) as typeof v.backend;
  return { backend, ran };
}

/** The real backend, its chain check counted, reporting an issue while `broken` says so. */
function standIn(broken: boolean) {
  const counted = { checks: 0 };
  const backend = Object.create(v.backend, {
    checkIntegrity: {
      value: (...args: Parameters<typeof v.backend.checkIntegrity>) => {
        counted.checks += 1;
        return broken
          ? Promise.resolve({
              ok: false,
              checked: 1,
              issues: [{ code: "predecessor-hash-mismatch", params: {} }],
            })
          : v.backend.checkIntegrity(...args);
      },
    },
  }) as typeof v.backend;
  return { backend, counted };
}

const correctionOf = async (correctionId: string) =>
  (await v.db.select().from(invoiceCorrections).where(eq(invoiceCorrections.id, correctionId)))[0]!;
const salesCount = () => v.db.all<{ n: number }>(sql`select count(*) as n from sales`)[0]!.n;
const nextNumbers = () =>
  v.db.all<{ n: number }>(
    sql`select sum((select coalesce(max(sales.invoice_number), 0) + 1 from sales where sales.series_id = invoice_series.id)) as n from invoice_series`,
  )[0]!.n;
/** The print jobs of the corrective that filed `correctionId`: kind, printer and whether a copy. */
async function receiptJobsOf(correctionId: string) {
  const { correctiveSaleId } = await correctionOf(correctionId);
  expect(correctiveSaleId).not.toBeNull();
  return v.db.all(
    sql`select kind, printer_id as printerId, receipt_copy as copy from print_jobs where sale_id = ${correctiveSaleId}`,
  );
}
/** The invoice deliveries of the corrective that filed `correctionId`: medium and address. */
async function deliveriesOf(correctionId: string) {
  const { correctiveSaleId } = await correctionOf(correctionId);
  expect(correctiveSaleId).not.toBeNull();
  return v.db.all(
    sql`select medium, recipient from invoice_deliveries where sale_id = ${correctiveSaleId}`,
  );
}
/** Gives every department a contact address until the case ends; the deps of a box that can send
 * invoice email now. */
async function letTheBoxEmail(): Promise<TenderRefundDeps> {
  await inTx(v, (tx) => setReceiptContact(tx, "venue@example.test"));
  onTestFinished(() => inTx(v, (tx) => setReceiptContact(tx)));
  return { ...v.deps, invoiceEmailAvailable: () => Promise.resolve(true) };
}
/** The replacement of the receipt `saleId` once AEAT has refused it, delivered to nobody. */
const replace = async (saleId: SaleId) =>
  brandSaleId(await replaceRefused({ ...v, clock: v.deps.clock }, saleId, "corrective"));
/** Marks the sale's email attempts as refused by the mailer for their address. */
const refuseAddress = (saleId: SaleId) =>
  v.db.run(sql`update outgoing_mail set status = 'rejected', failure_code = 'mail.address_refused'
      where subject_id in (select id from invoice_deliveries where sale_id = ${saleId})`);
/** The invoice email queued for the corrective that filed `correctionId`. */
async function mailOf(correctionId: string) {
  const { correctiveSaleId } = await correctionOf(correctionId);
  return v.db.all(
    sql`select m.kind from outgoing_mail m join invoice_deliveries d
      on m.dedupe_key = 'invoice:' || d.id where d.sale_id = ${correctiveSaleId}`,
  );
}
/** The drawer jobs of the original and corrective sales of `correctionId`. */
async function drawerJobsOf(saleId: SaleId, correctionId: string) {
  const { correctiveSaleId } = await correctionOf(correctionId);
  return v.db.all(
    sql`select id from print_jobs where sale_id in (${saleId}, ${correctiveSaleId}) and kind = 'drawer'`,
  );
}
const FILING_REFUSED = "invoice_correction.filing_refused";

describe("automatic filing of a correction whose money is all back", () => {
  it("keeps the refund and raises one filing_refused alert when automatic filing is refused, then files on the pass after the refusal clears", async () => {
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00");
    const broken = standIn(true);
    const before = salesCount();

    const leg = await cardLeg(t, correctionId, "10.00", broken.backend);

    expect(leg).toMatchObject({ state: "completed", appliedAmount: "10.00" });
    expect(salesCount()).toBe(before);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "open" });
    const raised = [
      {
        params: {
          correctionId,
          saleId: t.saleId,
          moneyBack: "10.00",
          refusal: "invoice_correction.chain_unsound",
        },
        severity: "error",
        source: "payment_check",
      },
    ];
    expect(await alertsFor(t.saleId, FILING_REFUSED)).toEqual(raised);

    const view = await inTx(v, (tx) => readInvoiceCorrection(tx, v.backend, v.cfg, correctionId));
    expect(view.fileNow).toMatchObject({ gross: "10.00" });
    const checks = broken.counted.checks;
    at(61);
    await recoverTenderRefunds({ ...v.deps, backend: broken.backend });
    expect(broken.counted.checks).toBeGreaterThan(checks);
    expect(await alertsFor(t.saleId, FILING_REFUSED)).toEqual(raised);
    expect(salesCount()).toBe(before);
    expect(
      await v.db.select({ state: refunds.state }).from(refunds).where(eq(refunds.id, leg.id)),
    ).toEqual([{ state: "completed" }]);

    const pendingAlerts = () =>
      v.db
        .select({ code: incidents.code })
        .from(incidents)
        .where(and(eq(incidents.saleId, t.saleId), sql`${incidents.acknowledgedAt} is null`));
    expect(await pendingAlerts()).toEqual(
      expect.arrayContaining([{ code: FILING_REFUSED }, { code: "invoice_correction.unfinished" }]),
    );
    at(62);
    await recoverTenderRefunds(v.deps);
    expect.soft(await pendingAlerts()).toEqual([]);
    expect(salesCount()).toBe(before + 1);
    const filed = await correctionOf(correctionId);
    expect(filed).toMatchObject({ state: "filed", endedBy: null });
    const [corrective] = await v.db
      .select()
      .from(sales)
      .where(eq(sales.id, filed.correctiveSaleId!));
    expect(corrective).toMatchObject({ correctsSaleId: t.saleId, total: -1000 });
  });

  it("handles the refusal when Finish keeps the refund without a document", async () => {
    const t = await paidOnTheReader();
    const id = await open(t.saleId, "10.00");
    await cardLeg(t, id, "10.00", standIn(true).backend);
    const pending = () =>
      v.db.$count(
        incidents,
        and(
          eq(incidents.saleId, t.saleId),
          eq(incidents.code, FILING_REFUSED),
          sql`acknowledged_at is null`,
        ),
      );
    expect(await pending()).toBe(1);
    const backend = Object.create(v.backend, {
      correctionAdmissionFor: { value: async () => ({ eligible: false, reason: "voided" }) },
    }) as typeof v.backend;
    const closed = await inTx(v, (tx) =>
      closeInvoiceCorrection(tx, { ...v.deps, ...deps(), backend }, v.cfg, id, {
        personId: v.adminId,
      }),
    );
    expect(closed.state).toBe("closed");
    expect(await pending()).toBe(0);
  });

  it("skips a late refusal when another pass has filed the refund", async () => {
    const t = await paidOnTheReader();
    const id = await open(t.saleId, "10.00");
    const competing = sweepingBeforeFiling(t.saleId, async () => {
      await fileCorrectionAutomatically(v.deps, id, null);
      throw new AppError("sale.correction_not_admitted", { reason: "voided" });
    });
    await cardLeg(t, id, "10.00", competing.backend);
    expect(competing.ran.swept).toBe(true);
    expect(await correctionOf(id)).toMatchObject({ state: "filed" });
    expect(await alertsFor(t.saleId, FILING_REFUSED)).toEqual([]);
  });

  it("does not retry when the approver has been suspended, leaving the alert for Record correction", async () => {
    const [approver] = await inTx(v, (tx) =>
      seedPersons(tx, { displayName: "Laura", pinHash: fixturePinHash("7777"), role: "manager" }),
    );
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00", approver!.id);
    await v.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, approver!.id));

    expect(await cardLeg(t, correctionId, "10.00")).toMatchObject({ state: "completed" });

    const raised = [
      {
        params: {
          correctionId,
          saleId: t.saleId,
          moneyBack: "10.00",
          refusal: "authorization.not_permitted",
        },
        severity: "error",
        source: "payment_check",
      },
    ];
    expect(await alertsFor(t.saleId, FILING_REFUSED)).toEqual(raised);
    const counting = standIn(false);
    const numbers = nextNumbers();
    at(1);
    await recoverTenderRefunds({ ...v.deps, backend: counting.backend });
    at(2);
    await recoverTenderRefunds({ ...v.deps, backend: counting.backend });
    expect(counting.counted.checks).toBe(0);
    expect(nextNumbers()).toBe(numbers);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "open" });
    expect(await alertsFor(t.saleId, FILING_REFUSED)).toEqual(raised);

    const expectedSplit = await splitOf(t.saleId, "10.00");
    const filed = await inTx(v, (tx) =>
      fileInvoiceCorrectionNow(
        tx,
        deps(),
        v.cfg,
        correctionId,
        { expectedSplit },
        { personId: v.adminId, authz: { sessionId: v.operator.sessionId } },
      ),
    );
    expect(filed).toMatchObject({ state: "filed", moneyBack: "10.00" });
    const [corrective] = await v.db
      .select()
      .from(sales)
      .where(eq(sales.id, filed.correctiveSaleId!));
    expect(corrective).toMatchObject({
      correctsSaleId: t.saleId,
      total: -1000,
      authorizedBy: v.adminId,
    });
  });

  it("takes no write lock for a correction whose approver's refusal is already alerted, and files once the approver is active again", async () => {
    const [approver] = await inTx(v, (tx) =>
      seedPersons(tx, { displayName: "Martha", pinHash: fixturePinHash("6666"), role: "manager" }),
    );
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00", approver!.id);
    await v.db
      .update(persons)
      .set(withFoldedPersonChanges({ status: "suspended" }))
      .where(eq(persons.id, approver!.id));
    expect(await cardLeg(t, correctionId, "10.00")).toMatchObject({ state: "completed" });
    expect(await alertsFor(t.saleId, FILING_REFUSED)).toHaveLength(1);
    // An hour before any case's first refund, so no correction is due the unfinished alert.
    const nothingDue = new Date("2026-10-14T08:00:00.000Z");

    let lock = vi.spyOn(v.db, "withWriteLock");
    try {
      at(1);
      await sweepInvoiceCorrections(v.deps, nothingDue);
      expect(lock).not.toHaveBeenCalled();
      expect(await correctionOf(correctionId)).toMatchObject({ state: "open" });

      lock.mockRestore();
      await v.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "active" }))
        .where(eq(persons.id, approver!.id));
      lock = vi.spyOn(v.db, "withWriteLock");
      at(2);
      await sweepInvoiceCorrections(v.deps, nothingDue);
      expect(lock).toHaveBeenCalledOnce();
      expect(await correctionOf(correctionId)).toMatchObject({ state: "filed" });
      expect(await alertsFor(t.saleId, FILING_REFUSED)).toHaveLength(1);
    } finally {
      lock.mockRestore();
    }
  });

  it("answers a saved card leg as completed when its automatic filing throws, and the next pass files it", async () => {
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00");
    const throwing = Object.create(v.backend, {
      checkIntegrity: {
        value: () => Promise.reject(new Error("disk went away")),
      },
    }) as typeof v.backend;
    const logged: unknown[][] = [];
    const before = salesCount();

    const leg = await cardLeg(t, correctionId, "10.00", throwing, (...line) => {
      logged.push(line);
    });

    expect(leg).toMatchObject({ state: "completed", appliedAmount: "10.00" });
    expect(logged).toEqual([
      [
        "error",
        "invoice_correction.automatic_filing_failed",
        { correctionId, refundId: leg.id, errorCode: "unknown" },
      ],
    ]);
    expect(salesCount()).toBe(before);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "open" });

    at(1);
    await recoverTenderRefunds(v.deps);
    expect(salesCount()).toBe(before + 1);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed" });
  });

  it("prints the receipt once, opening no drawer, when a person's card leg completes the correction, as File now prints it", async () => {
    const printer = await letTheTillPrintReceipts(v);
    const printed = [{ kind: "document", printerId: printer.id, copy: 0 }];
    const asked = await fifteenBack();
    const expectedSplit = await splitOf(asked.saleId, "15.00");
    await inTx(v, (tx) =>
      fileInvoiceCorrectionNow(
        tx,
        deps(),
        v.cfg,
        asked.correctionId,
        { expectedSplit },
        { personId: v.adminId, authz: { sessionId: v.operator.sessionId } },
      ),
    );
    expect(await receiptJobsOf(asked.correctionId)).toEqual(printed);

    at(1);
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00");
    await cardLeg(t, correctionId, "10.00");
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed", endedBy: null });
    expect(await receiptJobsOf(correctionId)).toEqual(printed);

    // A later pass over the filed correction prints nothing more.
    await sweepInvoiceCorrections(v.deps, v.deps.clock.now().instant);
    await recoverTenderRefunds(v.deps);
    expect(await receiptJobsOf(correctionId)).toEqual(printed);
    expect(await drawerJobsOf(t.saleId, correctionId)).toEqual([]);
  });

  it("prints the receipt once when the background check files a correction left open with all its money back, of a sale never emailed", async () => {
    const printer = await letTheTillPrintReceipts(v);
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00");
    expect(await cardLeg(t, correctionId, "10.00", standIn(true).backend)).toMatchObject({
      state: "completed",
    });
    expect(await correctionOf(correctionId)).toMatchObject({ state: "open" });
    const before = salesCount();

    at(1);
    await sweepInvoiceCorrections(v.deps, v.deps.clock.now().instant);
    expect(salesCount()).toBe(before + 1);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed", endedBy: null });
    const printed = [{ kind: "document", printerId: printer.id, copy: 0 }];
    expect(await receiptJobsOf(correctionId)).toEqual(printed);

    at(2);
    await sweepInvoiceCorrections(v.deps, v.deps.clock.now().instant);
    await recoverTenderRefunds(v.deps);
    expect(await receiptJobsOf(correctionId)).toEqual(printed);
    expect(await drawerJobsOf(t.saleId, correctionId)).toEqual([]);
  });

  it("emails the receipt once, printing nothing, when the background check files a correction of a sale emailed to a guest", async () => {
    await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "guest@example.test" });
    const correctionId = await open(t.saleId, "10.00");
    expect(await cardLeg(t, correctionId, "10.00", standIn(true).backend)).toMatchObject({
      state: "completed",
    });
    expect(await correctionOf(correctionId)).toMatchObject({ state: "open" });

    at(1);
    await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed", endedBy: null });
    const emailed = [{ medium: "email", recipient: "guest@example.test" }];
    expect(await deliveriesOf(correctionId)).toEqual(emailed);
    expect(await receiptJobsOf(correctionId)).toEqual([]);

    at(2);
    await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
    await recoverTenderRefunds(mailing);
    expect(await deliveriesOf(correctionId)).toEqual(emailed);
    expect(await mailOf(correctionId)).toEqual([{ kind: "invoice" }]);
    expect(await receiptJobsOf(correctionId)).toEqual([]);
    expect(await drawerJobsOf(t.saleId, correctionId)).toEqual([]);
  });

  it("prints the receipt, emailing nothing, when the box cannot email a correction the background check files of an emailed sale", async () => {
    const printer = await letTheTillPrintReceipts(v);
    await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "guest@example.test" });
    const correctionId = await open(t.saleId, "10.00");
    await cardLeg(t, correctionId, "10.00", standIn(true).backend);

    at(1);
    await sweepInvoiceCorrections(v.deps, v.deps.clock.now().instant);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed", endedBy: null });
    expect(await deliveriesOf(correctionId)).toEqual([]);
    expect(await receiptJobsOf(correctionId)).toEqual([
      { kind: "document", printerId: printer.id, copy: 0 },
    ]);
  });

  it("prints the receipt, emailing nothing, when a person's card leg files a correction of a sale emailed to a guest", async () => {
    const printer = await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "guest@example.test" });
    const correctionId = await open(t.saleId, "10.00");
    await cardLeg(t, correctionId, "10.00", v.backend, undefined, mailing);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed", endedBy: null });
    expect(await deliveriesOf(correctionId)).toEqual([]);
    expect(await receiptJobsOf(correctionId)).toEqual([
      { kind: "document", printerId: printer.id, copy: 0 },
    ]);
  });

  it("prints the receipt once, and warns naming the email, when reserving the background check's email throws", async () => {
    const printer = await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "guest@example.test" });
    const correctionId = await open(t.saleId, "10.00");
    await cardLeg(t, correctionId, "10.00", standIn(true).backend);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    reserveFault.on = true;
    onTestFinished(() => {
      reserveFault.on = false;
    });

    at(1);
    await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
    expect(reserveFault.on).toBe(false);
    const { state, correctiveSaleId } = await correctionOf(correctionId);
    expect(state).toBe("filed");
    expect(warned).toHaveBeenCalledWith("receipt.optional_document_failed", {
      operation: "emailCorrectiveReceipt",
      saleId: correctiveSaleId,
      code: "receipt.document_failed",
    });
    expect(await deliveriesOf(correctionId)).toEqual([]);
    expect(await receiptJobsOf(correctionId)).toEqual([
      { kind: "document", printerId: printer.id, copy: 0 },
    ]);
  });

  it("prints the receipt, emailing nothing and warning of nothing, when the background check files a correction of a sale never emailed on a box that can email", async () => {
    const printer = await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00");
    await cardLeg(t, correctionId, "10.00", standIn(true).backend);
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());

    at(1);
    await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed" });
    expect(await deliveriesOf(correctionId)).toEqual([]);
    expect(await receiptJobsOf(correctionId)).toEqual([
      { kind: "document", printerId: printer.id, copy: 0 },
    ]);
    expect(warned).not.toHaveBeenCalled();
  });

  it("prints the receipt, emailing nothing, when the sale's only email went to an address the mailer refused", async () => {
    const printer = await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "gone@example.test" }, "failed");
    refuseAddress(t.saleId);
    const correctionId = await open(t.saleId, "10.00");
    await cardLeg(t, correctionId, "10.00", standIn(true).backend);

    at(1);
    await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed" });
    expect(await deliveriesOf(correctionId)).toEqual([]);
    expect(await receiptJobsOf(correctionId)).toEqual([
      { kind: "document", printerId: printer.id, copy: 0 },
    ]);
  });

  it("emails the address a sent email of the sale went to over a newer attempt to another that failed", async () => {
    await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "sent@example.test" });
    await markDelivered(
      v,
      t.saleId,
      { medium: "email", recipient: "later@example.test" },
      "failed",
    );
    const correctionId = await open(t.saleId, "10.00");
    await cardLeg(t, correctionId, "10.00", standIn(true).backend);

    at(1);
    await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
    expect(await deliveriesOf(correctionId)).toEqual([
      { medium: "email", recipient: "sent@example.test" },
    ]);
    expect(await receiptJobsOf(correctionId)).toEqual([]);
  });

  it("emails the address the newer of two sent emails of the sale went to", async () => {
    await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "first@example.test" });
    await markDelivered(v, t.saleId, { medium: "email", recipient: "second@example.test" });
    const correctionId = await open(t.saleId, "10.00");
    await cardLeg(t, correctionId, "10.00", standIn(true).backend);

    at(1);
    await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
    expect(await deliveriesOf(correctionId)).toEqual([
      { medium: "email", recipient: "second@example.test" },
    ]);
  });

  describe("of a receipt since replaced, both emailed", () => {
    const email = (recipient: string) => ({ medium: "email" as const, recipient });

    /** What the corrective of a €10.00 correction of `t`'s receipt was delivered by, once the
     * background check files it on a box that can email: its emails and its print jobs. */
    async function filedInBackground(t: { saleId: SaleId; tenderId: string }) {
      const mailing = await letTheBoxEmail();
      const correctionId = await open(t.saleId, "10.00");
      await cardLeg(t, correctionId, "10.00", standIn(true).backend);
      at(1);
      await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
      return {
        emails: await deliveriesOf(correctionId),
        prints: await receiptJobsOf(correctionId),
      };
    }

    it("emails the replacement's address over the receipt's, though the receipt was emailed more often", async () => {
      await letTheTillPrintReceipts(v);
      const t = await paidOnTheReader();
      await markDelivered(v, t.saleId, email("receipt@example.test"));
      await markDelivered(v, t.saleId, email("receipt@example.test"));
      await markDelivered(v, await replace(t.saleId), email("replacement@example.test"));

      expect(await filedInBackground(t)).toEqual({
        emails: [email("replacement@example.test")],
        prints: [],
      });
    });

    it("emails the receipt's address when only its email was sent", async () => {
      await letTheTillPrintReceipts(v);
      const t = await paidOnTheReader();
      await markDelivered(v, t.saleId, email("receipt@example.test"));
      await markDelivered(v, await replace(t.saleId), email("replacement@example.test"), "failed");

      expect(await filedInBackground(t)).toEqual({
        emails: [email("receipt@example.test")],
        prints: [],
      });
    });

    it("prints, emailing nothing, when the mailer refused the receipt's address for the replacement", async () => {
      const printer = await letTheTillPrintReceipts(v);
      const t = await paidOnTheReader();
      await markDelivered(v, t.saleId, email("guest@example.test"));
      const replacementId = await replace(t.saleId);
      await markDelivered(v, replacementId, email("guest@example.test"), "failed");
      refuseAddress(replacementId);

      expect(await filedInBackground(t)).toEqual({
        emails: [],
        prints: [{ kind: "document", printerId: printer.id, copy: 0 }],
      });
    });
  });

  it("prints the receipt of a person's card leg once, emailing nothing, when the background check runs after its refund is saved and before its filing", async () => {
    const printer = await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "guest@example.test" });
    const correctionId = await open(t.saleId, "10.00");
    const before = salesCount();
    const sweeping = sweepingBeforeFiling(t.saleId, () =>
      sweepInvoiceCorrections(mailing, mailing.clock.now().instant),
    );

    await cardLeg(t, correctionId, "10.00", sweeping.backend, undefined, mailing);
    expect(sweeping.ran.swept).toBe(true);
    expect(salesCount()).toBe(before + 1);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed", endedBy: null });
    expect(await deliveriesOf(correctionId)).toEqual([]);
    expect(await receiptJobsOf(correctionId)).toEqual([
      { kind: "document", printerId: printer.id, copy: 0 },
    ]);
  });

  it("files and prints on the till's Check again that completes the correction's card leg, emailing nothing, though the background check runs before that filing", async () => {
    const printer = await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "guest@example.test" });
    const correctionId = await open(t.saleId, "10.00");
    v.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const leg = await cardLeg(t, correctionId, "10.00", v.backend, undefined, mailing);
    expect(leg).toMatchObject({ state: "pending" });
    v.card.scriptLookups({
      kind: "match",
      providerRefundRef: `confirmed-${leg.id}`,
      outcome: "completed",
      providerStatus: "succeeded",
    });
    const before = salesCount();
    const sweeping = sweepingBeforeFiling(t.saleId, () =>
      sweepInvoiceCorrections(mailing, mailing.clock.now().instant),
    );
    const cookie = await inTx(v, (tx) => adminTillCookie(tx, v));
    const app = v.appWith({
      clock: v.deps.clock,
      backend: sweeping.backend,
      invoiceEmailAvailable: () => Promise.resolve(true),
    });

    const retried = await send(app, cookie, "POST", `/api/tender-refunds/${leg.id}/retry`, {});
    expect(retried).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(sweeping.ran.swept).toBe(true);
    expect(salesCount()).toBe(before + 1);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed", endedBy: null });
    const printed = [{ kind: "document", printerId: printer.id, copy: 0 }];
    expect(await receiptJobsOf(correctionId)).toEqual(printed);
    expect(await deliveriesOf(correctionId)).toEqual([]);

    at(1);
    await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
    expect(salesCount()).toBe(before + 1);
    expect(await receiptJobsOf(correctionId)).toEqual(printed);
    expect(await deliveriesOf(correctionId)).toEqual([]);
  });

  it("prints on the receipt printer of the till whose Check again files the correction, not of the till that opened it, and says it filed it", async () => {
    const first = await letTheTillPrintReceipts(v);
    const second = await giveTheSecondTillAPrinter(v);
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00");
    v.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const leg = await cardLeg(t, correctionId, "10.00");
    expect(leg).toMatchObject({ state: "pending" });
    v.card.scriptLookups({
      kind: "match",
      providerRefundRef: `confirmed-${leg.id}`,
      outcome: "completed",
      providerStatus: "succeeded",
    });
    const cookie = await inTx(v, (tx) => adminTillCookie(tx, v, true));
    const app = v.appWith({ clock: v.deps.clock });

    const retried = await send(app, cookie, "POST", `/api/tender-refunds/${leg.id}/retry`, {});
    expect(retried).toMatchObject({
      status: 200,
      json: { state: "completed", filedCorrection: true },
    });
    expect(second.id).not.toBe(first.id);
    expect(await receiptJobsOf(correctionId)).toEqual([
      { kind: "document", printerId: second.id, copy: 0 },
    ]);

    const again = await send(app, cookie, "POST", `/api/tender-refunds/${leg.id}/retry`, {});
    expect(again).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(again.json).not.toHaveProperty("filedCorrection");
  });

  it("prints on the receipt printer of the till whose card refund files the correction, and says it filed it only to the request that did", async () => {
    await letTheTillPrintReceipts(v);
    const second = await giveTheSecondTillAPrinter(v);
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00");
    const cookie = await inTx(v, (tx) => adminTillCookie(tx, v, true));
    const app = v.appWith({ clock: v.deps.clock });
    const submissionId = randomUUID();
    const refund = () =>
      send(app, cookie, "POST", `/api/transactions/${t.saleId}/refunds`, {
        submissionId,
        tenderId: t.tenderId,
        appliedAmount: "10.00",
        tipAmount: "0.00",
        reason: "Goodwill",
        invoiceCorrectionId: correctionId,
      });

    expect(await refund()).toMatchObject({
      status: 200,
      json: { state: "completed", filedCorrection: true },
    });
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed", endedBy: null });
    expect(await receiptJobsOf(correctionId)).toEqual([
      { kind: "document", printerId: second.id, copy: 0 },
    ]);

    const replayed = await refund();
    expect(replayed).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(replayed.json).not.toHaveProperty("filedCorrection");
    expect(await receiptJobsOf(correctionId)).toEqual([
      { kind: "document", printerId: second.id, copy: 0 },
    ]);
  });

  it("leaves a correction whose filing on the till's Check again is refused to the background check, which emails it", async () => {
    await letTheTillPrintReceipts(v);
    const mailing = await letTheBoxEmail();
    const t = await paidOnTheReader();
    await markDelivered(v, t.saleId, { medium: "email", recipient: "guest@example.test" });
    const correctionId = await open(t.saleId, "10.00");
    v.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    const leg = await cardLeg(t, correctionId, "10.00", v.backend, undefined, mailing);
    v.card.scriptLookups({
      kind: "match",
      providerRefundRef: `confirmed-${leg.id}`,
      outcome: "completed",
      providerStatus: "succeeded",
    });
    const cookie = await inTx(v, (tx) => adminTillCookie(tx, v));
    const app = v.appWith({ clock: v.deps.clock, backend: standIn(true).backend });

    const retried = await send(app, cookie, "POST", `/api/tender-refunds/${leg.id}/retry`, {});
    expect(retried).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(retried.json).not.toHaveProperty("filedCorrection");
    expect(await correctionOf(correctionId)).toMatchObject({ state: "open" });
    expect(await alertsFor(t.saleId, FILING_REFUSED)).toHaveLength(1);

    at(1);
    await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed", endedBy: null });
    expect(await deliveriesOf(correctionId)).toEqual([
      { medium: "email", recipient: "guest@example.test" },
    ]);
    expect(await receiptJobsOf(correctionId)).toEqual([]);
  });

  describe("where the correction a person's card leg files goes", () => {
    const TILLS = {
      "a till that can print": () => {},
      "a till whose print the box cannot write": () => refuseSalePrints(v),
      "a till with no receipt printer": () => takeTheTillsPrinter(v),
      "a till whose receipt printer is switched off": (printerId: string) => {
        v.db.run(sql`update printers set active = 0 where id = ${printerId}`);
      },
    };
    const GUEST = "guest@example.test";
    const emailedTo = (saleId: SaleId, outcome?: "failed") =>
      markDelivered(v, saleId, { medium: "email", recipient: GUEST }, outcome);
    const RECEIPTS = {
      "emailed to a guest": { emailed: (saleId: SaleId) => emailedTo(saleId), boxEmails: true },
      "never emailed": { emailed: () => Promise.resolve(), boxEmails: true },
      "emailed to an address the mailer refused": {
        emailed: async (saleId: SaleId) => {
          await emailedTo(saleId, "failed");
          refuseAddress(saleId);
        },
        boxEmails: true,
      },
      "emailed to a guest, by a box that cannot email now": {
        emailed: (saleId: SaleId) => emailedTo(saleId),
        boxEmails: false,
      },
    };
    const PRINTED = { jobs: 1, deliveries: [], mails: [], alerts: [] };
    const EMAILED = {
      jobs: 0,
      deliveries: [{ medium: "email", recipient: GUEST }],
      mails: [{ kind: "invoice" }],
      alerts: [],
    };
    const LISTED = {
      jobs: 0,
      deliveries: [{ medium: "receipt", recipient: null }],
      mails: [],
      alerts: ["failed"],
    };

    it.each<[keyof typeof TILLS, keyof typeof RECEIPTS, object]>([
      ["a till that can print", "emailed to a guest", PRINTED],
      ["a till that can print", "never emailed", PRINTED],
      ["a till whose print the box cannot write", "emailed to a guest", EMAILED],
      ["a till whose print the box cannot write", "never emailed", LISTED],
      ["a till with no receipt printer", "emailed to a guest", EMAILED],
      ["a till with no receipt printer", "never emailed", LISTED],
      ["a till with no receipt printer", "emailed to an address the mailer refused", LISTED],
      [
        "a till with no receipt printer",
        "emailed to a guest, by a box that cannot email now",
        LISTED,
      ],
      ["a till whose receipt printer is switched off", "emailed to a guest", EMAILED],
      ["a till whose receipt printer is switched off", "never emailed", LISTED],
    ])("%s, a receipt %s", async (till, receipt, expected) => {
      const printer = await letTheTillPrintReceipts(v);
      const mailing = await letTheBoxEmail();
      const { emailed, boxEmails } = RECEIPTS[receipt];
      const box = boxEmails ? mailing : v.deps;
      const t = await paidOnTheReader();
      await emailed(t.saleId);
      const correctionId = await open(t.saleId, "10.00");
      await TILLS[till](printer.id);
      const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
      onTestFinished(() => warned.mockRestore());

      await cardLeg(t, correctionId, "10.00", v.backend, undefined, box);

      const { state, correctiveSaleId } = await correctionOf(correctionId);
      expect(state).toBe("filed");
      const went = async () => ({
        jobs: (await receiptJobsOf(correctionId)).length,
        deliveries: await deliveriesOf(correctionId),
        mails: await mailOf(correctionId),
        alerts: await alertsOf(v, correctiveSaleId!),
      });
      expect(await went()).toEqual(expected);

      // Nothing stands in the way of a print or an email any more.
      v.db.run(sql`drop trigger if exists refuse_document`);
      v.db.run(sql`update printers set active = 1 where id = ${printer.id}`);
      v.db.run(sql`update devices set receipt_printer_id = ${printer.id} where id = ${v.deviceId}`);
      at(1);
      await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);
      await recoverTenderRefunds(mailing);
      expect(await went()).toEqual(expected);
    });

    it("lists a correction the background check files when it can be neither emailed nor printed", async () => {
      await letTheTillPrintReceipts(v);
      const mailing = await letTheBoxEmail();
      const t = await paidOnTheReader();
      const correctionId = await open(t.saleId, "10.00");
      await cardLeg(t, correctionId, "10.00", standIn(true).backend);
      await takeTheTillsPrinter(v);

      at(1);
      await sweepInvoiceCorrections(mailing, mailing.clock.now().instant);

      const { state, correctiveSaleId } = await correctionOf(correctionId);
      expect(state).toBe("filed");
      expect(await receiptJobsOf(correctionId)).toEqual([]);
      expect(await deliveriesOf(correctionId)).toEqual(LISTED.deliveries);
      expect(await alertsOf(v, correctiveSaleId!)).toEqual(["failed"]);
    });
  });

  it("files nothing while refunds are paused, and files on the first pass after", async () => {
    const t = await paidOnTheReader();
    const correctionId = await open(t.saleId, "10.00");
    expect(await cardLeg(t, correctionId, "10.00", standIn(true).backend)).toMatchObject({
      state: "completed",
    });
    const before = salesCount();

    at(1);
    await recoverTenderRefunds({ ...v.deps, clockUnconfirmed: () => true });
    expect(salesCount()).toBe(before);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "open" });

    at(2);
    await recoverTenderRefunds(v.deps);
    expect(salesCount()).toBe(before + 1);
    expect(await correctionOf(correctionId)).toMatchObject({ state: "filed" });
  });
});
