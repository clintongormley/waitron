import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import {
  adjustmentReasons,
  billPayments,
  drawerEntries,
  drawerOpens,
  invoiceCorrectionRefunds,
  invoiceCorrections,
  saleLines,
  sales,
  refunds as refundRows,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { createAdjustmentReason, listAdjustmentReasons } from "@waitron/adjustments";
import { createProduct } from "@waitron/menu";
import { previewCorrectionAmounts } from "@waitron/core";
import type { TrustedClock } from "@waitron/fiscal";
import {
  createPinThrottle,
  hashPin,
  loginWithPin,
  startManagementSession,
} from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  businessDayAt,
  workingOrderId as brandOrderId,
  decimal,
  deviceOrigin,
  saleId as brandSaleId,
} from "@waitron/shared";
import { recordAttendanceFact } from "./attendance-capture.js";
import { applyAdjustment } from "./adjustments-apply.js";
import { insertCapturedPayment, recordRefund } from "@waitron/payments";
import { issueIfFullyPaid } from "./bill-payment-settlement.js";
import { readBillEditState } from "./bill-editing.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import { parkOrder } from "./working-order-open.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { readRefundableTenders } from "./tender-refund-balance.js";
import { captureFor, refundSettledTender } from "./tender-refunds.js";
import { carryNewTenderRefund } from "./tender-refund-completion.js";
import { reserveTenderRefund } from "./tender-refund-reservation.js";
import {
  closeInvoiceCorrection,
  fileCorrectionIn,
  fileInvoiceCorrectionNow,
  openInvoiceCorrection,
  previewInvoiceCorrection,
  readInvoiceCorrection,
  readCorrectableNow,
} from "./invoice-corrections.js";
import { parseInvoiceCorrection } from "./testing/invoice-correction.js";
import { giveCorrectionCash, parseCorrectionCash } from "./invoice-correction-cash.js";
import { mountReportApi, resolveVenueClock } from "./report-api.js";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { takeOver } from "./testing/taken-over.js";
import { filedInvoiceOf, onOpenChainOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import {
  acceptedByAeat,
  heldFromSending,
  waitingToBeSent,
} from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { systemClock } from "./till-backend.js";
import { overridePinAttempts } from "./till-request-fields.js";
import { offerProducts } from "./testing/zone-offers.js";
import { describeDepartmentOf, filedDescriptions } from "./testing/department-description.js";

/** The starter Comp reason Complaint, by its English or Spanish name. */
const isComplaint = (reason: { name: string }) => ["Complaint", "Queja"].includes(reason.name);

let venue: BillVenue;
let offerOf: (name: string) => string;
let managerId: string;
let managerSessionId: string;
let reasonId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      const [category] = db.all<{ id: string }>(
        sql`select id from categories where name = 'Platos'`,
      );
      const ids = new Map<string, string>();
      for (const [name, price] of [
        ["Rib steak", "12.10"],
        ["Set menu", "40.00"],
        ["Rice platter", "10.00"],
      ] as const) {
        const product = await createProduct(tx, {
          categoryId: category!.id,
          name,
          customerName: { [venue.cfg.locale]: `House ${name}` },
          kitchenName: name.toUpperCase(),
          pricingUnit: "each",
          unitPrice: price,
          takeawayVatRate: name === "Rib steak" ? "21.00" : undefined,
        });
        ids.set(name, product.id);
      }
      const soup = await createProduct(tx, {
        categoryId: category!.id,
        name: "Cold soup",
        customerName: { [venue.cfg.locale]: "House Cold soup" },
        kitchenName: "COLD SOUP",
        pricingUnit: "each",
        unitPrice: "5.50",
      });
      ids.set("Cold soup", soup.id);
      const offers = await offerProducts(tx, { zone: { zoneId: venue.zoneId } });
      offerOf = (name) => offers.offerFor(ids.get(name)!);
      const [manager] = await seedPersons(tx, {
        displayName: "Martha",
        pinHash: hashPin("8888"),
        role: "manager",
      });
      managerId = manager!.id;
      managerSessionId = (
        await loginWithPin(tx, { deviceId: venue.deviceId, personId: managerId, pin: "8888" })
      ).id;
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
    });
  },
});

/** A counter order of `dish`, paid through the till in `parts` (cash, or a hand-keyed card), each
 * card part with `tip` on top; its invoice, issued unpaid when `parts` is empty. */
async function soldForCash(
  dish: string | readonly string[],
  parts: readonly (string | { card: string })[],
  tip = "0.00",
  dining: "eat_in" | "takeaway" = "eat_in",
) {
  const id = await parked(typeof dish === "string" ? [dish] : dish);
  if (dining === "takeaway") {
    await inTx(venue, (tx) =>
      tx.update(workingOrders).set({ dining }).where(eq(workingOrders.id, id)),
    );
  }
  if (parts.length === 0) await issueOrderInvoice(orderDeps(), venue.cfg, id, venue.operatorId);
  await payFor(id, parts, tip);
  return saleOfOrder(id);
}

const orderDeps = () => ({
  db: venue.db,
  backend: venue.backend,
  clock: venue.clock,
  admission: testTradingAdmission(),
});

/** A counter order of `dishes`, one of each; answers its id. */
async function parked(dishes: readonly string[]) {
  const id = randomUUID();
  await parkOrder(orderDeps(), venue.cfg, {
    id,
    lines: dishes.map((name) => ({ menuItemId: offerOf(name), quantity: "1" })),
    zoneId: venue.zoneId,
    operatorId: venue.operatorId,
  });
  return id;
}

async function saleOfOrder(id: string) {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, id));
  return brandSaleId(sale!.id);
}

/** A counter order of `dish` and a Rice platter paid in `cash`, the platter then given free so that
 * the order holds `overpaid` more than its total, which is kept as a tip on the newest payments
 * first; answers its invoice. This is the only way a cash payment comes to hold a tip. */
async function soldKeepingTip(dish: string, cash: readonly string[], overpaid: string) {
  const id = await parked([dish, "Rice platter"]);
  await payFor(id, cash);
  await inTx(venue, async (tx) => {
    const [platter] = await tx.all<{ id: string }>(
      sql`select id from working_order_lines where working_order_id = ${id} and line_no = 2`,
    );
    const [order] = await tx.select().from(workingOrders).where(eq(workingOrders.id, id));
    const free = await createAdjustmentReason(tx, {
      name: `House ${randomUUID()}`,
      names: {},
      kind: "comp",
      actions: ["comp"],
      maxPercentBp: null,
      maxAmount: null,
      noteRequired: false,
    });
    await applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: id,
        expectedEdit: await readBillEditState(tx, id),
        submissionId: randomUUID(),
        expectedRevision: order!.revision,
        lineId: platter!.id,
        action: "comp",
        reasonId: free.id,
        note: null,
        operatorId: venue.operatorId,
      },
      "es-ES",
    );
  });
  const kept = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${id}/overpaid/keep-as-tip`,
    { submissionId: randomUUID(), overpaid },
  );
  expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  return saleOfOrder(id);
}

/** Pays the bill in `parts` (cash, or a hand-keyed card), each card part with `tip` on top. */
async function payFor(id: string, parts: readonly (string | { card: string })[], tip = "0.00") {
  if (tip !== "0.00" && parts.every((part) => typeof part === "string"))
    throw new Error("Only a card part can carry a tip");
  for (const part of parts) {
    const applied = typeof part === "string" ? part : part.card;
    const partTip = typeof part === "string" ? "0.00" : tip;
    const paid = await send(venue.app, venue.cookie, "POST", `/api/working-orders/${id}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: applied,
      ...(typeof part === "string"
        ? { method: "cash", tendered: applied }
        : { method: "card", entry: "manual" }),
      applied,
      tip: partTip,
      ...(partTip === "0.00" ? {} : { addedTip: partTip }),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
    });
    expect(paid.status).toBe(200);
  }
}

const deps = (clock: TrustedClock = venue.clock) => ({
  backend: venue.backend,
  clock,
  attendance: recordAttendanceFact,
});
const actor = () => ({
  personId: managerId,
  authorization: { authorizedBy: managerId, permission: "sale.rectify", viaOverride: false },
});

async function open(
  saleId: ReturnType<typeof brandSaleId>,
  ask: {
    submissionId: string;
    gross: string;
    note?: string | null;
    reasonId?: string;
    lineIds?: string[];
    split?: { rate: string; base: string; tax: string }[];
    backend?: typeof venue.backend;
    clock?: TrustedClock;
    approverId?: string;
  },
) {
  const scope = ask.lineIds === undefined ? {} : { lineIds: ask.lineIds };
  const split =
    ask.split ??
    (
      await inTx(venue, (tx) =>
        previewCorrectionAmounts(tx, venue.backend, saleId, venue.cfg.nodeId, {
          gross: decimal(ask.gross),
          ...scope,
        }),
      )
    ).vatBreakdown.map(({ rate, base, tax }) => ({ rate, base, tax }));
  return inTx(venue, (tx) =>
    openInvoiceCorrection(
      tx,
      { ...deps(ask.clock), backend: ask.backend ?? venue.backend },
      venue.cfg,
      saleId,
      parseInvoiceCorrection({
        submissionId: ask.submissionId,
        gross: ask.gross,
        ...scope,
        reasonId: ask.reasonId ?? reasonId,
        note: ask.note === undefined ? "Overcooked" : ask.note,
        expectedSplit: split,
      }),
      ask.approverId === undefined
        ? actor()
        : {
            personId: managerId,
            authorization: { ...actor().authorization, authorizedBy: ask.approverId },
          },
    ),
  );
}

async function lineIdsOfSale(saleId: string) {
  const rows = await venue.db
    .select({ id: saleLines.id })
    .from(saleLines)
    .where(eq(saleLines.saleId, saleId));
  return rows.map((row) => row.id);
}

async function original(saleId: string) {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
  const lines = await venue.db.select().from(saleLines).where(eq(saleLines.saleId, saleId));
  const records = venue.db.all(sql`select * from verifactu_records where sale_id = ${saleId}`);
  return { sale, lines, records };
}

function counts() {
  const [row] = venue.db.all<{
    invoices: number;
    refunds: number;
    drawers: number;
    corrections: number;
  }>(sql`
    select (select count(*) from sales) as invoices,
           (select count(*) from invoice_corrections) as corrections,
           (select count(*) from refunds) as refunds,
           (select count(*) from print_jobs where kind = 'drawer') as drawers`);
  return row!;
}

/** A completed goodwill return of `amount` from the sale's first cash payment; a leg of
 * `correctionId` when named. A repeat of `submissionId` answers the first refund, carrying nothing. */
async function giveBack(
  saleId: string,
  amount: string,
  correctionId?: string,
  {
    submissionId = randomUUID(),
    tipAmount = "0.00",
  }: { submissionId?: string; tipAmount?: string } = {},
) {
  return inTx(venue, async (tx) => {
    const [tender] = await readRefundableTenders(tx, saleId);
    const reading = venue.clock.now();
    const begun = await reserveTenderRefund(
      tx,
      venue.cfg,
      saleId,
      {
        submissionId,
        tenderId: tender!.tenderId,
        appliedAmount: amount,
        tipAmount,
        reason: "Goodwill",
        ...(tender!.manual ? { manualConfirmed: true } : {}),
        ...(correctionId === undefined
          ? {}
          : {
              invoiceCorrection: { id: correctionId, requestId: randomUUID(), cashRoute: true },
            }),
      },
      { requestedBy: managerId, authorizedBy: managerId },
      reading.instant.toISOString(),
      { backend: venue.backend, reading },
    );
    if (!begun.replayed)
      await carryNewTenderRefund(tx, deps(), venue.cfg.nodeId, reading, begun.refund, {
        manualPaymentRef: async (refund) => (await captureFor(tx, refund))!.paymentRef,
      });
    return { id: begun.refund.id, replayed: begun.replayed };
  });
}

/** Runs `attempt`, expecting it refused with `error`, and checks it wrote nothing. */
async function refusedWithNothingWritten(attempt: () => Promise<unknown>, error: object) {
  const before = counts();
  await expect(attempt()).rejects.toMatchObject(error);
  expect(counts()).toEqual(before);
}

const STEAK_HALF = [{ rate: "10.00", base: "5.50", tax: "0.55" }];

const MINUTE = 60_000;

function behindLatestRecord(): TrustedClock {
  const [latest] = venue.db.all<{ at: string }>(
    sql`select max(fecha_hora_huso_gen_registro) as at from verifactu_records`,
  );
  const base = systemClock();
  const reading = { ...base.now(), instant: new Date(new Date(latest!.at).getTime() - 2 * MINUTE) };
  return { ...base, now: () => reading };
}

describe("openInvoiceCorrection", () => {
  it("previews correcting a retained receipt using its net refundable money", async () => {
    const id = randomUUID();
    await parkOrder({ db: venue.db }, venue.cfg, {
      id,
      lines: [{ menuItemId: offerOf("Rib steak"), quantity: "1" }],
      zoneId: venue.zoneId,
      operatorId: venue.operatorId,
    });
    const saleId = await inTx(venue, async (tx) => {
      const [bill] = await tx
        .insert(billPayments)
        .values({
          workingOrderId: id,
          submissionId: randomUUID(),
          fingerprint: "retained",
          kind: "contribution",
          method: "card",
          applied: 1210,
          tip: 0,
          state: "received",
          requestedBy: venue.operatorId,
          ...venue.cfg.origin,
          receivedAt: venue.clock.now().instant.toISOString(),
        })
        .returning();
      const key = { provider: "fake", paymentRef: randomUUID() };
      await insertCapturedPayment(tx, {
        ...key,
        nodeId: venue.cfg.nodeId,
        workingOrderId: brandOrderId(id),
        billPaymentId: bill!.id,
        origin: venue.cfg.origin,
        amount: decimal("16.10"),
        settledAt: venue.clock.now().instant,
      });
      await recordRefund(tx, {
        ...key,
        amount: decimal("4.00"),
        providerRefundRef: "outside-retention",
      });
      await issueIfFullyPaid(
        tx,
        {
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
          admission: testTradingAdmission(),
        },
        venue.cfg,
        id,
        venue.operatorId,
      );
      const [sale] = await tx.select().from(sales).where(eq(sales.workingOrderId, id));
      return brandSaleId(sale!.id);
    });
    expect(
      await inTx(venue, (tx) =>
        previewInvoiceCorrection(tx, venue.backend, venue.cfg, venue.clock.now(), saleId, {
          gross: "12.10",
        }),
      ),
    ).toMatchObject({ gross: "12.10", moneyRefundable: "12.10" });
  });

  it("opens a €6.05 correction of a €12.10 cash steak, filing nothing and moving no money", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const before = await original(saleId);
    expect(
      await inTx(venue, (tx) =>
        previewInvoiceCorrection(tx, venue.backend, venue.cfg, venue.clock.now(), saleId, {
          gross: "6.05",
        }),
      ),
    ).toMatchObject({ gross: "6.05", vatBreakdown: STEAK_HALF, moneyRefundable: "12.10" });
    const was = counts();

    const { correction, replayed } = await open(saleId, {
      submissionId: randomUUID(),
      gross: "6.05",
    });

    expect(replayed).toBe(false);
    expect(correction).toEqual({
      id: expect.any(String),
      saleId,
      state: "open",
      gross: "6.05",
      moneyBack: "0.00",
      pending: "0.00",
      left: "6.05",
      reason: expect.stringMatching(/: Overcooked$/),
      openedAt: expect.any(String),
      correctiveSaleId: null,
      legs: [],
      fileNow: null,
    });
    expect(counts()).toEqual({ ...was, corrections: was.corrections + 1 });
    expect(await original(saleId)).toEqual(before);
    expect(
      await venue.db
        .select()
        .from(invoiceCorrections)
        .where(eq(invoiceCorrections.id, correction.id)),
    ).toMatchObject([
      {
        originalSaleId: saleId,
        gross: 605,
        lineIds: null,
        requestedBy: managerId,
        authorizedBy: managerId,
        viaOverride: false,
        nodeId: venue.cfg.nodeId,
        endedAt: null,
        endedBy: null,
      },
    ]);
    expect(
      await inTx(venue, (tx) => readInvoiceCorrection(tx, venue.backend, venue.cfg, correction.id)),
    ).toEqual(correction);
  });

  it("answers the same request again with the first correction, writing nothing", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const ask = { submissionId: randomUUID(), gross: "6.05" };
    const first = await open(saleId, ask);
    const after = counts();

    const again = await open(saleId, ask);

    expect(counts()).toEqual(after);
    expect(again).toEqual({ ...first, replayed: true });
  });

  it("refuses the same submission id with a different note", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const submissionId = randomUUID();
    await open(saleId, { submissionId, gross: "6.05" });
    await refusedWithNothingWritten(
      () => open(saleId, { submissionId, gross: "6.05", note: "Too salty" }),
      { code: "submission.id_reused", params: { submissionId } },
    );
  });

  it("accepts the expected split in any rate order", async () => {
    const saleId = await soldForCash(["Rib steak", "Cold soup"], ["17.60"], "0.00", "takeaway");
    const lineIds = (await lineIdsOfSale(saleId)).sort();
    const preview = await inTx(venue, (tx) =>
      previewInvoiceCorrection(tx, venue.backend, venue.cfg, venue.clock.now(), saleId, {
        gross: "17.60",
        lineIds,
      }),
    );
    expect(preview.vatBreakdown).toEqual([
      { rate: "10.00", base: "5.00", tax: "0.50" },
      { rate: "21.00", base: "10.00", tax: "2.10" },
    ]);

    const result = await open(saleId, {
      submissionId: randomUUID(),
      gross: "17.60",
      lineIds,
      split: [...preview.vatBreakdown].reverse(),
    });

    expect(result.correction).toMatchObject({ gross: "17.60" });
  });

  it("answers a repeat whose line ids and split come in another order with the first answer", async () => {
    const saleId = await soldForCash(["Rib steak", "Cold soup"], ["17.60"]);
    const lineIds = (await lineIdsOfSale(saleId)).sort();
    const submissionId = randomUUID();
    const first = await open(saleId, { submissionId, gross: "8.80", lineIds });
    const split = await inTx(venue, (tx) =>
      previewCorrectionAmounts(tx, venue.backend, saleId, venue.cfg.nodeId, {
        gross: decimal("8.80"),
        lineIds,
      }),
    );
    const after = counts();

    const again = await open(saleId, {
      submissionId,
      gross: "8.80",
      lineIds: [...lineIds].reverse(),
      split: [...split.vatBreakdown].reverse(),
    });

    expect(again).toEqual({ ...first, replayed: true });
    expect(counts()).toEqual(after);
  });

  it("refuses a second correction while one is unfinished, naming it", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const first = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    const ask = { submissionId: randomUUID(), gross: "2.00" };
    await refusedWithNothingWritten(() => open(saleId, ask), {
      code: "invoice_correction.already_open",
      params: { saleId, correctionId: first.correction.id },
    });
    await expect(
      inTx(venue, (tx) =>
        previewInvoiceCorrection(tx, venue.backend, venue.cfg, venue.clock.now(), saleId, {
          gross: "2.00",
        }),
      ),
    ).rejects.toMatchObject({ code: "invoice_correction.already_open" });

    await venue.db
      .update(invoiceCorrections)
      .set({ state: "discarded", endedAt: new Date().toISOString(), endedBy: managerId })
      .where(eq(invoiceCorrections.id, first.correction.id));

    await expect(open(saleId, ask)).resolves.toMatchObject({
      correction: { state: "open", gross: "2.00" },
    });
  });

  it("the preview refuses an unpaid ticket with the same code as opening", async () => {
    const saleId = await soldForCash("Rib steak", []);
    const refusal = { code: "invoice_correction.not_settled", params: { saleId } };
    await expect(
      inTx(venue, (tx) =>
        previewInvoiceCorrection(tx, venue.backend, venue.cfg, venue.clock.now(), saleId, {
          gross: "6.05",
        }),
      ),
    ).rejects.toMatchObject(refusal);
    await refusedWithNothingWritten(
      () => open(saleId, { submissionId: randomUUID(), gross: "6.05", split: STEAK_HALF }),
      refusal,
    );
  });

  it("reads the money back over the correction's refunds", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    const read = () =>
      inTx(venue, (tx) => readInvoiceCorrection(tx, venue.backend, venue.cfg, correction.id));

    await giveBack(saleId, "4.00", correction.id);
    expect(await read()).toMatchObject({
      moneyBack: "4.00",
      pending: "0.00",
      left: "2.05",
      legs: [{ state: "completed", appliedAmount: "4.00" }],
      fileNow: { gross: "4.00", vatBreakdown: [{ rate: "10.00", base: "3.64", tax: "0.36" }] },
    });
    expect(
      await venue.db
        .select({ reason: refundRows.reason })
        .from(refundRows)
        .where(eq(refundRows.saleId, saleId)),
    ).toEqual([{ reason: correction.reason }]);
  });

  it("reads a filing refusal as what filing now would answer, and whether Close can end it", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    await giveBack(saleId, "4.00", correction.id);
    const admittingNot = (reason: string) =>
      Object.create(venue.backend, {
        correctionAdmissionFor: { value: async () => ({ eligible: false, reason }) },
      }) as typeof venue.backend;
    const readWith = (backend: typeof venue.backend) =>
      inTx(venue, (tx) => readInvoiceCorrection(tx, backend, venue.cfg, correction.id));

    expect(await readWith(admittingNot("voided"))).toMatchObject({
      moneyBack: "4.00",
      fileNow: { refusal: "sale.correction_not_admitted", reason: "voided", closable: true },
    });
    expect(await readWith(admittingNot("missing"))).toMatchObject({
      moneyBack: "4.00",
      fileNow: {
        refusal: "sale.correction_not_admitted",
        reason: "missing",
        closable: false,
      },
    });
  });

  it("refuses to read a correction that does not exist", async () => {
    const correctionId = randomUUID();
    await expect(
      inTx(venue, (tx) => readInvoiceCorrection(tx, venue.backend, venue.cfg, correctionId)),
    ).rejects.toMatchObject({ code: "invoice_correction.not_found", params: { correctionId } });
  });

  it("opens while the clock reads more than a minute behind the latest record", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const clock = behindLatestRecord();
    await expect(
      open(saleId, { submissionId: randomUUID(), gross: "6.05", clock }),
    ).resolves.toMatchObject({ correction: { state: "open" } });
  });
});

async function correctionRow(correctionId: string) {
  const [row] = await venue.db
    .select()
    .from(invoiceCorrections)
    .where(eq(invoiceCorrections.id, correctionId));
  return row!;
}

async function fileAll(correctionId: string, backend = venue.backend) {
  return inTx(venue, (tx) =>
    fileCorrectionIn(
      tx,
      { ...deps(), backend },
      venue.cfg,
      correctionId,
      { sessionId: managerSessionId },
      managerId,
    ),
  );
}

describe("fileCorrectionIn", () => {
  it("files a correction's R5 for the money its refunds gave back and marks it filed", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const before = await original(saleId);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "8.00" });
    await giveBack(saleId, "4.00", correction.id);
    await giveBack(saleId, "2.05", correction.id);
    const was = counts();

    const correctiveSaleId = await fileAll(correction.id);

    expect(counts()).toEqual({ ...was, invoices: was.invoices + 1 });
    const [corrective] = await venue.db.select().from(sales).where(eq(sales.id, correctiveSaleId));
    expect(corrective).toMatchObject({
      correctsSaleId: saleId,
      total: -605,
      vatBreakdown: [{ rate: "10.00", base: "-5.50", tax: "-0.55" }],
    });
    expect(await correctionRow(correction.id)).toMatchObject({
      state: "filed",
      correctiveSaleId,
      endedAt: expect.any(String),
      endedBy: managerId,
    });
    expect(await original(saleId)).toEqual(before);
  });

  it("files a corrective split across both rates when no dishes are chosen", async () => {
    const saleId = await soldForCash(["Rib steak", "Cold soup"], ["17.60"], "0.00", "takeaway");
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "8.80" });

    const given = await cash(correction.id, "8.80");

    const [corrective] = await venue.db
      .select()
      .from(sales)
      .where(eq(sales.id, given.correction.correctiveSaleId!));
    expect(corrective).toMatchObject({
      correctsSaleId: saleId,
      total: -880,
      vatBreakdown: [
        { rate: "10.00", base: "-2.50", tax: "-0.25" },
        { rate: "21.00", base: "-5.00", tax: "-1.05" },
      ],
    });
    const integrity = await inTx(venue, (tx) => venue.backend.checkIntegrity(tx, venue.cfg.nodeId));
    expect(integrity.issues).toEqual([]);
  });

  it("files a correction opened with the Comp reason Complaint under that reason's name", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const complaint = (await inTx(venue, (tx) => listAdjustmentReasons(tx))).find(isComplaint)!;
    const { correction } = await open(saleId, {
      submissionId: randomUUID(),
      gross: "6.05",
      reasonId: complaint.id,
      note: null,
    });

    const given = await cash(correction.id, "6.05");

    expect(given.correction).toMatchObject({ state: "filed", reason: complaint.name });
    expect(await correctionRow(correction.id)).toMatchObject({
      state: "filed",
      reason: complaint.name,
    });
  });

  it("refuses a correction already filed, filing nothing more", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    await giveBack(saleId, "6.05", correction.id);
    await fileAll(correction.id);
    let checks = 0;
    const counting = Object.create(venue.backend, {
      checkIntegrity: {
        value: (...args: Parameters<typeof venue.backend.checkIntegrity>) => {
          checks += 1;
          return venue.backend.checkIntegrity(...args);
        },
      },
    }) as typeof venue.backend;

    await refusedWithNothingWritten(() => fileAll(correction.id, counting), {
      code: "invoice_correction.not_open",
      params: { correctionId: correction.id, state: "filed" },
    });
    expect(checks).toBe(0);
  });

  it("refuses a correction with no money back, and files once some is back", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });

    await refusedWithNothingWritten(() => fileAll(correction.id), {
      code: "invoice_correction.nothing_back",
      params: { correctionId: correction.id },
    });

    await giveBack(saleId, "1.00", correction.id);
    const correctiveSaleId = await fileAll(correction.id);
    const [corrective] = await venue.db.select().from(sales).where(eq(sales.id, correctiveSaleId));
    expect(corrective).toMatchObject({ total: -100 });
  });

  it("files the R5 with the description the ticket was filed with, not the department's current one", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const [filed] = filedDescriptions(venue, saleId);
    expect(filed).toBeTruthy();
    describeDepartmentOf(venue, saleId, "Changed wording");
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    await giveBack(saleId, "6.05", correction.id);

    const correctiveSaleId = await fileAll(correction.id);

    expect(filedDescriptions(venue, correctiveSaleId)).toEqual([filed]);
  });

  it("files the R5 of a ticket whose department has since lost its description", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const [filed] = filedDescriptions(venue, saleId);
    expect(filed).toBeTruthy();
    expect(venue.cfg.operationDescriptionDefault).toBeUndefined();
    describeDepartmentOf(venue, saleId, "");
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    await giveBack(saleId, "6.05", correction.id);

    const correctiveSaleId = await fileAll(correction.id);

    expect(filedDescriptions(venue, correctiveSaleId)).toEqual([filed]);
    expect(await correctionRow(correction.id)).toMatchObject({ state: "filed" });
  });

  it.each([
    ["answers none", async () => undefined],
    ["has no lookup", undefined],
  ])(
    "files the R5 with the department's current description where the seat %s",
    async (_, lookup) => {
      const saleId = await soldForCash("Rib steak", ["12.10"]);
      const seat = Object.create(venue.backend, {
        filedOperationDescription: { value: lookup },
      }) as typeof venue.backend;
      describeDepartmentOf(venue, saleId, "Changed wording");
      const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
      await giveBack(saleId, "6.05", correction.id);

      const correctiveSaleId = await fileAll(correction.id, seat);

      expect(filedDescriptions(venue, correctiveSaleId)).toEqual(["Changed wording"]);
    },
  );
});

describe("readCorrectableNow", () => {
  it("answers 0 for a ticket not yet paid, without asking whether the caller would refuse", async () => {
    const saleId = await soldForCash("Rib steak", []);
    const stillRefused = vi.fn(() => true);
    const read = await inTx(venue, (tx) =>
      readCorrectableNow(tx, venue.backend, venue.cfg, venue.clock.now(), saleId, stillRefused),
    );
    expect(read.waiting).toBeNull();
    expect(read.amounts).toEqual({ refundable: 0, correctable: 0 });
    expect(stillRefused).not.toHaveBeenCalled();
  });
});

describe("a correction's legs", () => {
  it("refuses an ordinary refund on a ticket with an unfinished correction, and allows it once the correction ends", async () => {
    const saleId = await soldForCash("Rib steak", [{ card: "12.10" }], "3.00");
    const earlier = { submissionId: randomUUID(), amount: "1.00" };
    // A tip alone: the ordinary refund Correct invoice never takes.
    const ordinary = (submissionId: string, amount: string) =>
      giveBack(saleId, "0.00", undefined, { submissionId, tipAmount: amount });
    const first = await ordinary(earlier.submissionId, earlier.amount);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });

    await refusedWithNothingWritten(() => ordinary(randomUUID(), "1.00"), {
      code: "invoice_correction.already_open",
      params: { saleId, correctionId: correction.id },
    });
    await expect(ordinary(earlier.submissionId, earlier.amount)).resolves.toEqual({
      id: first.id,
      replayed: true,
    });

    await giveBack(saleId, "6.05", correction.id);
    await fileAll(correction.id);

    await expect(ordinary(randomUUID(), "1.00")).resolves.toMatchObject({ replayed: false });
  });

  it("refuses a leg on a correction of another ticket, or one already ended", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const other = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(other, { submissionId: randomUUID(), gross: "6.05" });

    await refusedWithNothingWritten(() => giveBack(saleId, "1.00", correction.id), {
      code: "invoice_correction.not_open",
      params: { correctionId: correction.id, state: "open" },
    });

    const smuggled = async () => {
      const [row] = await venue.db
        .select()
        .from(invoiceCorrections)
        .where(eq(invoiceCorrections.id, correction.id));
      return inTx(venue, async (tx) => {
        const [cash] = await readRefundableTenders(tx, saleId);
        return reserveTenderRefund(
          tx,
          venue.cfg,
          saleId,
          {
            submissionId: randomUUID(),
            tenderId: cash!.tenderId,
            appliedAmount: "1.00",
            tipAmount: "0.00",
            reason: "Goodwill",
            invoiceCorrection: {
              id: correction.id,
              requestId: randomUUID(),
              read: { correction: { ...row!, originalSaleId: saleId }, left: 1210 },
            } as { id: string; requestId: string },
          },
          { requestedBy: managerId, authorizedBy: managerId },
          venue.clock.now().instant.toISOString(),
          { backend: venue.backend, reading: venue.clock.now() },
        );
      });
    };
    await refusedWithNothingWritten(smuggled, {
      code: "invoice_correction.not_open",
      params: { correctionId: correction.id, state: "open" },
    });

    await giveBack(other, "6.05", correction.id);
    await fileAll(correction.id);
    await refusedWithNothingWritten(() => giveBack(other, "1.00", correction.id), {
      code: "invoice_correction.not_open",
      params: { correctionId: correction.id, state: "filed" },
    });
  });
});

describe("a correction's leg refuses", () => {
  it("more than the correction has left, naming it, and takes what is left", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    await giveBack(saleId, "4.00", correction.id);
    await refusedWithNothingWritten(() => giveBack(saleId, "2.06", correction.id), {
      code: "invoice_correction.leg_too_large",
      params: { correctionId: correction.id, left: "2.05" },
    });
    await giveBack(saleId, "2.05", correction.id);
    expect(
      await inTx(venue, (tx) => readInvoiceCorrection(tx, venue.backend, venue.cfg, correction.id)),
    ).toMatchObject({ moneyBack: "6.05", left: "0.00" });
  });

  it("a tip", async () => {
    const saleId = await soldForCash("Rib steak", []);
    const [sale] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
    await payFor(sale!.workingOrderId!, [{ card: "12.10" }], "1.00");
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "12.10" });
    await refusedWithNothingWritten(
      () => giveBack(saleId, "12.10", correction.id, { tipAmount: "1.00" }),
      { code: "management.request_invalid", params: { field: "tipAmount" } },
    );
  });
});

describe("openInvoiceCorrection refuses", () => {
  it("an invoice not yet paid, and opens once it is paid in cash", async () => {
    const saleId = await soldForCash("Rib steak", []);
    await refusedWithNothingWritten(
      () => open(saleId, { submissionId: randomUUID(), gross: "6.05" }),
      { code: "invoice_correction.not_settled", params: { saleId } },
    );
    const [sale] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
    await payFor(sale!.workingOrderId!, ["12.10"]);
    await expect(
      open(saleId, { submissionId: randomUUID(), gross: "6.05" }),
    ).resolves.toMatchObject({ correction: { state: "open" } });
  });

  it("a corrective invoice, whose source order is another ticket's", async () => {
    const corrected = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(corrected, { submissionId: randomUUID(), gross: "6.05" });
    const corrective = brandSaleId(
      (await cash(correction.id, "6.05")).correction.correctiveSaleId!,
    );
    for (const [saleId, source] of [[corrective, corrected]] as const) {
      const [sale] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
      const [sourceSale] = await venue.db.select().from(sales).where(eq(sales.id, source));
      expect(sale!.workingOrderId).toBeNull();
      expect(await inTx(venue, (tx) => resolveTransactionScope(tx, saleId))).toEqual({
        workingOrderIds: [sourceSale!.workingOrderId],
      });
      await refusedWithNothingWritten(
        () => open(saleId, { submissionId: randomUUID(), gross: "1.00", split: STEAK_HALF }),
        { code: "invoice_correction.not_settled", params: { saleId } },
      );
      await expect(
        inTx(venue, (tx) =>
          previewCorrectionAmounts(tx, venue.backend, saleId, venue.cfg.nodeId, {
            gross: decimal("1.00"),
          }),
        ),
      ).rejects.toMatchObject({
        code: "sale.correction_not_admitted",
        params: { reason: "not_simplified" },
      });
    }
  });

  it("opens with a Comp reason such as Complaint, and with a Void reason", async () => {
    const reasons = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    const complaint = reasons.find(isComplaint)!;
    expect(complaint.kind).toBe("comp");
    await expect(
      open(await soldForCash("Rib steak", ["12.10"]), {
        submissionId: randomUUID(),
        gross: "6.05",
        reasonId: complaint.id,
      }),
    ).resolves.toMatchObject({ correction: { state: "open" } });
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const voidReason = reasons.find((reason) => reason.kind === "void" && !reason.noteRequired)!;
    await expect(
      open(saleId, { submissionId: randomUUID(), gross: "6.05", reasonId: voidReason.id }),
    ).resolves.toMatchObject({ correction: { state: "open" } });
  });

  it("a reason that asks for a note when none is given, and opens with the note", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const other = (await inTx(venue, (tx) => listAdjustmentReasons(tx))).find(
      (reason) => reason.kind === "void" && reason.noteRequired,
    )!;
    for (const note of [null, "   "])
      await refusedWithNothingWritten(
        () => open(saleId, { submissionId: randomUUID(), gross: "6.05", reasonId: other.id, note }),
        { code: "adjustment.note_required" },
      );
    await expect(
      open(saleId, {
        submissionId: randomUUID(),
        gross: "6.05",
        reasonId: other.id,
        note: "Wrong table",
      }),
    ).resolves.toMatchObject({ correction: { reason: `${other.name}: Wrong table` } });
  });

  it("nothing on a repeat whose reason has since come to ask for a note, answering the first result", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const reason = await inTx(venue, (tx) =>
      createAdjustmentReason(tx, {
        name: `Spilt ${randomUUID()}`,
        names: {},
        kind: "void",
        actions: ["cancel"],
        maxPercentBp: null,
        maxAmount: null,
        noteRequired: false,
      }),
    );
    const ask = { submissionId: randomUUID(), gross: "6.05", reasonId: reason.id, note: null };
    const first = await open(saleId, ask);
    await venue.db
      .update(adjustmentReasons)
      .set({ noteRequired: true })
      .where(eq(adjustmentReasons.id, reason.id));
    const after = counts();

    await expect(open(saleId, ask)).resolves.toEqual({ ...first, replayed: true });
    expect(counts()).toEqual(after);
  });

  it("more than the money left, naming €7.00 after €3.00 of €10.00 went back, and opens €7.00", async () => {
    const saleId = await soldForCash("Rice platter", ["10.00"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "5.00" });
    await cash(correction.id, "3.00");
    await close(correction.id, {
      backend: Object.create(venue.backend, {
        correctionAdmissionFor: {
          value: async () => ({ eligible: false, reason: "voided" }),
        },
      }) as typeof venue.backend,
    });
    await refusedWithNothingWritten(
      () => open(saleId, { submissionId: randomUUID(), gross: "10.00" }),
      {
        code: "invoice_correction.money_short",
        params: { saleId, moneyLeft: "7.00", gross: "10.00" },
      },
    );
    await expect(
      open(saleId, { submissionId: randomUUID(), gross: "7.00" }),
    ).resolves.toMatchObject({ correction: { gross: "7.00" } });
  });

  it("a split that differs from the expected one, answering the fresh one", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    await refusedWithNothingWritten(
      () =>
        open(saleId, {
          submissionId: randomUUID(),
          gross: "6.05",
          split: [{ rate: "10.00", base: "5.49", tax: "0.56" }],
        }),
      {
        code: "invoice_correction.split_changed",
        params: { saleId, gross: "6.05", vatBreakdown: STEAK_HALF, moneyRefundable: "12.10" },
      },
    );
    await expect(
      open(saleId, {
        submissionId: randomUUID(),
        gross: "6.05",
        split: [{ rate: "10", base: "5.5", tax: "0.55" }],
      }),
    ).resolves.toMatchObject({ correction: { gross: "6.05" } });
  });

  it("while the fiscal chain's check reports an issue, and opens once it reports none", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const broken = Object.create(venue.backend, {
      checkIntegrity: {
        value: async () => ({
          ok: false,
          checked: 1,
          issues: [{ code: "predecessor-hash-mismatch", params: {} }],
        }),
      },
    }) as typeof venue.backend;
    await refusedWithNothingWritten(
      () => open(saleId, { submissionId: randomUUID(), gross: "6.05", backend: broken }),
      { code: "invoice_correction.chain_unsound", params: { saleId } },
    );
    await expect(
      open(saleId, { submissionId: randomUUID(), gross: "6.05" }),
    ).resolves.toMatchObject({ correction: { state: "open" } });
  });
});

/** `amount` in cash on the correction `correctionId`, given by the manager. */
async function cash(
  correctionId: string,
  amount: string,
  submissionId: string = randomUUID(),
  backend = venue.backend,
  clock: TrustedClock = venue.clock,
) {
  return inTx(venue, (tx) =>
    giveCorrectionCash(
      tx,
      { ...deps(clock), backend },
      venue.cfg,
      correctionId,
      parseCorrectionCash({ submissionId, amount }),
      {
        personId: managerId,
        authz: { sessionId: managerSessionId },
        authorization: { authorizedBy: managerId, permission: "sale.refund", viaOverride: false },
      },
    ),
  );
}

async function drawerOpensFor(refundIds: readonly string[]) {
  return venue.db.select().from(drawerOpens).where(inArray(drawerOpens.tenderRefundId, refundIds));
}

describe("a correction's cash", () => {
  it("gives €15 of a €25 correction in cash, files nothing and leaves €10 to go back", async () => {
    const saleId = await soldForCash("Set menu", ["40.00"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });
    const was = counts();

    const given = await cash(correction.id, "15.00");

    expect(given.replayed).toBe(false);
    expect(given.refunds).toMatchObject([{ state: "completed", appliedAmount: "15.00" }]);
    expect(given.correction).toMatchObject({
      state: "open",
      moneyBack: "15.00",
      left: "10.00",
      correctiveSaleId: null,
    });
    expect(counts()).toEqual({ ...was, refunds: was.refunds + 1, drawers: was.drawers + 1 });
  });

  it("files −5.50 base and −0.55 VAT off a €12.10 cash steak once its €6.05 is back, opening the drawer once", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const before = await original(saleId);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    const was = counts();

    const given = await cash(correction.id, "6.05");

    expect(given.correction).toMatchObject({ state: "filed", moneyBack: "6.05", left: "0.00" });
    const correctiveSaleId = given.correction.correctiveSaleId!;
    const [corrective] = await venue.db.select().from(sales).where(eq(sales.id, correctiveSaleId));
    expect(corrective).toMatchObject({
      correctsSaleId: saleId,
      total: -605,
      vatBreakdown: [{ rate: "10.00", base: "-5.50", tax: "-0.55" }],
    });
    expect(
      await venue.db.select().from(refundRows).where(eq(refundRows.saleId, saleId)),
    ).toMatchObject([{ method: "cash", state: "completed", appliedAmount: 605, tipAmount: 0 }]);
    expect(await drawerOpensFor(given.refunds.map((refund) => refund.id))).toHaveLength(1);
    expect(counts()).toEqual({
      ...was,
      invoices: was.invoices + 1,
      refunds: was.refunds + 1,
      drawers: was.drawers + 1,
    });
    expect(await correctionRow(correction.id)).toMatchObject({
      state: "filed",
      correctiveSaleId,
      endedBy: managerId,
    });
    expect(await original(saleId)).toEqual(before);
  });

  it("gives €25 back over two €20 cash payments, oldest first, as €20 and €5 with one drawer job", async () => {
    const saleId = await soldForCash("Set menu", ["20.00", "20.00"]);
    const before = await original(saleId);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });
    const paidInOrder = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const was = counts();

    const given = await cash(correction.id, "25.00");

    expect(
      given.refunds.map(({ tenderId, appliedAmount }) => ({ tenderId, appliedAmount })),
    ).toEqual([
      { tenderId: paidInOrder[0]!.tenderId, appliedAmount: "20.00" },
      { tenderId: paidInOrder[1]!.tenderId, appliedAmount: "5.00" },
    ]);
    expect(await drawerOpensFor(given.refunds.map((refund) => refund.id))).toMatchObject([
      { tenderRefundId: given.refunds[0]!.id },
    ]);
    expect(counts().drawers).toBe(was.drawers + 1);
    expect(
      await venue.db
        .select()
        .from(drawerEntries)
        .where(
          inArray(
            drawerEntries.refundId,
            given.refunds.map((refund) => refund.id),
          ),
        )
        .orderBy(drawerEntries.sequence),
    ).toMatchObject([
      { refundId: given.refunds[0]!.id, kind: "cash_refund", amount: -2000 },
      { refundId: given.refunds[1]!.id, kind: "cash_refund", amount: -500 },
    ]);
    const stamps = await venue.db
      .select({
        id: refundRows.id,
        openedAt: refundRows.drawerOpenedAt,
        doneAt: refundRows.completedAt,
      })
      .from(refundRows)
      .where(eq(refundRows.saleId, saleId));
    const first = stamps.find((row) => row.id === given.refunds[0]!.id)!;
    expect(first.openedAt).not.toBeNull();
    expect(first.openedAt).toBe(first.doneAt);
    expect(stamps.find((row) => row.id === given.refunds[1]!.id)!.openedAt).toBeNull();
    expect(given.correction).toMatchObject({ state: "filed", moneyBack: "25.00" });
    expect(await original(saleId)).toEqual(before);
  });

  it("links each leg at the request's clock reading and reads the legs back oldest payment first", async () => {
    const saleId = await soldForCash("Set menu", ["8.00", "8.00", "8.00", "8.00", "8.00"]);
    const paidInOrder = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "40.00" });
    const base = systemClock();
    const reading = { ...base.now(), instant: new Date(Date.now() + 30 * MINUTE) };

    await cash(correction.id, "36.00", randomUUID(), venue.backend, {
      ...base,
      now: () => reading,
    });

    const links = await venue.db
      .select({ createdAt: invoiceCorrectionRefunds.createdAt })
      .from(invoiceCorrectionRefunds)
      .where(eq(invoiceCorrectionRefunds.invoiceCorrectionId, correction.id));
    expect(links.map((link) => link.createdAt)).toEqual(
      Array(5).fill(reading.instant.toISOString()),
    );
    const read = await inTx(venue, (tx) =>
      readInvoiceCorrection(tx, venue.backend, venue.cfg, correction.id),
    );
    expect(read.legs.map(({ tenderId, appliedAmount }) => ({ tenderId, appliedAmount }))).toEqual(
      paidInOrder.map(({ tenderId }, index) => ({
        tenderId,
        appliedAmount: index === 4 ? "4.00" : "8.00",
      })),
    );
  });

  it("counts the −€6.05 once in the day's sales and once in its cash", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const cookie = `${MANAGEMENT_COOKIE}=${
      (
        await inTx(venue, (tx) =>
          startManagementSession(tx, { method: "password", personId: managerId }),
        )
      ).token
    }`;
    const reports = new Hono();
    mountReportApi(
      reports,
      { db: venue.db, cfg: { nodeId: venue.cfg.nodeId }, venueLocale: "es-ES" },
      () => {},
    );
    const [sold] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
    const day = businessDayAt(
      await inTx(venue, (tx) => resolveVenueClock(tx, venue.cfg.nodeId)),
      new Date(sold!.issuedAt),
    );
    const close = async () => {
      const response = await reports.request(
        `/management-api/reports/daily-close?businessDay=${day}`,
        { headers: { cookie } },
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        vat: { grossTotal: string };
        cash: { tenderTotal: string };
      };
      const cents = (value: string) => Math.round(Number(value) * 100);
      return { gross: cents(body.vat.grossTotal), cash: cents(body.cash.tenderTotal) };
    };
    const before = await close();

    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    await cash(correction.id, "6.05");

    const after = await close();
    expect({ gross: after.gross - before.gross, cash: after.cash - before.cash }).toEqual({
      gross: -605,
      cash: -605,
    });
  });

  it("answers a repeated cash request with its first legs, and refuses its id with another amount", async () => {
    const saleId = await soldForCash("Set menu", ["20.00", "20.00"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "30.00" });
    const firstId = randomUUID();
    const first = await cash(correction.id, "25.00", firstId);
    const after = counts();

    const again = await cash(correction.id, "25.00", firstId);

    expect(again).toEqual({ ...first, replayed: true });
    expect(counts()).toEqual(after);
    await refusedWithNothingWritten(() => cash(correction.id, "24.00", firstId), {
      code: "submission.id_reused",
      params: { submissionId: firstId },
    });

    const lastId = randomUUID();
    const last = await cash(correction.id, "5.00", lastId);
    expect(last.correction.state).toBe("filed");
    const filed = counts();
    const lastAgain = await cash(correction.id, "5.00", lastId);
    expect(lastAgain).toMatchObject({ replayed: true, refunds: last.refunds });
    expect(counts()).toEqual(filed);
  });

  it("refuses a second cash request once the corrective is filed", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    await cash(correction.id, "6.05");

    await refusedWithNothingWritten(() => cash(correction.id, "1.00"), {
      code: "invoice_correction.not_open",
      params: { correctionId: correction.id, state: "filed" },
    });
  });

  it("refuses more cash than the correction has left, and more than the cash payments hold", async () => {
    const saleId = await soldForCash("Set menu", ["5.00", "35.00"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "10.00" });

    await refusedWithNothingWritten(() => cash(correction.id, "15.00"), {
      code: "invoice_correction.leg_too_large",
      params: { correctionId: correction.id, left: "10.00" },
    });
    await refusedWithNothingWritten(() => cash(correction.id, "40.01"), {
      code: "invoice_correction.cash_short",
      params: { correctionId: correction.id, cashLeft: "40.00", amount: "40.01" },
    });
    await expect(cash(correction.id, "7.00")).resolves.toMatchObject({
      refunds: [{ appliedAmount: "5.00" }, { appliedAmount: "2.00" }],
      correction: { left: "3.00" },
    });
    await refusedWithNothingWritten(() => cash(correction.id, "3.01"), {
      code: "invoice_correction.leg_too_large",
      params: { correctionId: correction.id, left: "3.00" },
    });
    await expect(cash(correction.id, "3.00")).resolves.toMatchObject({
      correction: { state: "filed" },
    });
  });

  it("gives the next €10 from the second payment once the first is emptied, counting no tip Keep as tip left on it as cash left, and leaving that tip", async () => {
    const saleId = await soldKeepingTip("Set menu", ["20.00", "21.00"], "1.00");
    const paidInOrder = await inTx(venue, (tx) => readRefundableTenders(tx, saleId));
    const left = async () =>
      (await inTx(venue, (tx) => readRefundableTenders(tx, saleId))).map(
        ({ tenderId, appliedRemaining, tipRemaining }) => ({
          tenderId,
          appliedRemaining,
          tipRemaining,
        }),
      );
    const [first, second] = paidInOrder.map(({ tenderId }) => tenderId);
    expect(await left()).toEqual([
      { tenderId: first, appliedRemaining: "20.00", tipRemaining: "0.00" },
      { tenderId: second, appliedRemaining: "20.00", tipRemaining: "1.00" },
    ]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "30.00" });
    await refusedWithNothingWritten(() => cash(correction.id, "40.01"), {
      code: "invoice_correction.cash_short",
      params: { correctionId: correction.id, cashLeft: "40.00", amount: "40.01" },
    });
    await cash(correction.id, "20.00");
    await refusedWithNothingWritten(() => cash(correction.id, "20.01"), {
      code: "invoice_correction.cash_short",
      params: { correctionId: correction.id, cashLeft: "20.00", amount: "20.01" },
    });

    const given = await cash(correction.id, "10.00");

    expect(
      given.refunds.map(({ tenderId, appliedAmount, tipAmount }) => ({
        tenderId,
        appliedAmount,
        tipAmount,
      })),
    ).toEqual([{ tenderId: second, appliedAmount: "10.00", tipAmount: "0.00" }]);
    expect(given.correction).toMatchObject({ state: "filed", moneyBack: "30.00" });
    expect(await left()).toEqual([
      { tenderId: second, appliedRemaining: "10.00", tipRemaining: "1.00" },
    ]);
  });

  it("gives €1.05 from the later payment of a €12.10 steak once €5 has emptied the first", async () => {
    const saleId = await soldForCash("Rib steak", []);
    const [sale] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
    await payFor(sale!.workingOrderId!, ["5.00"]);
    await payFor(sale!.workingOrderId!, ["7.10"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    await cash(correction.id, "5.00");

    await expect(cash(correction.id, "1.05")).resolves.toMatchObject({
      refunds: [{ appliedAmount: "1.05" }],
      correction: { state: "filed", moneyBack: "6.05" },
    });
  });

  it("refuses a malformed submission id or amount, writing nothing", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    for (const [field, submissionId, amount] of [
      ["submissionId", "not-an-id", "1.00"],
      ["amount", randomUUID(), "0.00"],
      ["amount", randomUUID(), "01.00"],
      ["amount", randomUUID(), "1.001"],
    ] as const)
      await refusedWithNothingWritten(() => cash(correction.id, amount, submissionId), {
        code: "management.request_invalid",
        params: { field },
      });
  });

  it("an R5 refused at the last cash leg undoes the leg and its drawer job, and gives it once the chain checks out", async () => {
    const saleId = await soldForCash("Rib steak", ["12.10"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "6.05" });
    const broken = Object.create(venue.backend, {
      checkIntegrity: {
        value: async () => ({
          ok: false,
          checked: 1,
          issues: [{ code: "predecessor-hash-mismatch", params: {} }],
        }),
      },
    }) as typeof venue.backend;

    await refusedWithNothingWritten(() => cash(correction.id, "6.05", randomUUID(), broken), {
      code: "invoice_correction.chain_unsound",
      params: { saleId },
    });
    expect(await correctionRow(correction.id)).toMatchObject({ state: "open" });

    await expect(cash(correction.id, "6.05")).resolves.toMatchObject({
      correction: { state: "filed", moneyBack: "6.05" },
    });
  });
});

/** File now for the correction `correctionId`, asked by `personId` with the split the till showed. */
async function fileNow(
  correctionId: string,
  expectedSplit: { rate: string; base: string; tax: string }[],
  { backend = venue.backend, personId = managerId } = {},
) {
  return inTx(venue, (tx) =>
    fileInvoiceCorrectionNow(
      tx,
      { ...deps(), backend },
      venue.cfg,
      correctionId,
      { expectedSplit },
      { personId, authz: { sessionId: managerSessionId } },
    ),
  );
}

async function close(correctionId: string, { backend = venue.backend, personId = managerId } = {}) {
  return inTx(venue, (tx) =>
    closeInvoiceCorrection(
      tx,
      { ...deps(), backend, db: venue.db, admission: testTradingAdmission() },
      venue.cfg,
      correctionId,
      { personId },
    ),
  );
}

const MENU_FIFTEEN = [{ rate: "10.00", base: "13.64", tax: "1.36" }];

describe("File now and Close", () => {
  it("finishes a €25 correction for the €15 of cash that went back", async () => {
    const saleId = await soldForCash("Set menu", ["40.00"]);
    const before = await original(saleId);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });
    const given = await cash(correction.id, "15.00");
    expect(given.correction.fileNow).toEqual({ gross: "15.00", vatBreakdown: MENU_FIFTEEN });
    const was = counts();

    const filed = await fileNow(correction.id, MENU_FIFTEEN, { personId: venue.operatorId });

    expect(filed).toMatchObject({
      state: "filed",
      gross: "25.00",
      moneyBack: "15.00",
      left: "10.00",
      fileNow: null,
    });
    const [corrective] = await venue.db
      .select()
      .from(sales)
      .where(eq(sales.id, filed.correctiveSaleId!));
    expect(corrective).toMatchObject({
      correctsSaleId: saleId,
      total: -1500,
      vatBreakdown: [{ rate: "10.00", base: "-13.64", tax: "-1.36" }],
    });
    expect(counts()).toEqual({ ...was, invoices: was.invoices + 1 });
    expect(await correctionRow(correction.id)).toMatchObject({
      state: "filed",
      correctiveSaleId: filed.correctiveSaleId,
      endedAt: expect.any(String),
      endedBy: venue.operatorId,
    });
    expect(await original(saleId)).toEqual(before);
  });

  it("refuses to file with nothing back", async () => {
    const saleId = await soldForCash("Set menu", ["40.00"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });

    await refusedWithNothingWritten(() => fileNow(correction.id, MENU_FIFTEEN), {
      code: "invoice_correction.nothing_back",
      params: { correctionId: correction.id },
    });
    expect(await correctionRow(correction.id)).toMatchObject({ state: "open" });
  });

  it("refuses to file a split other than the one shown, answering the fresh one, and files the fresh one", async () => {
    const saleId = await soldForCash("Set menu", ["40.00"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });
    await cash(correction.id, "15.00");

    await refusedWithNothingWritten(() => fileNow(correction.id, STEAK_HALF), {
      code: "invoice_correction.split_changed",
      params: {
        saleId,
        gross: "15.00",
        vatBreakdown: MENU_FIFTEEN,
        moneyRefundable: "25.00",
      },
    });
    await expect(fileNow(correction.id, MENU_FIFTEEN)).resolves.toMatchObject({ state: "filed" });
  });

  it("discards a correction with nothing back", async () => {
    const saleId = await soldForCash("Set menu", ["40.00"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });
    const was = counts();

    const ended = await close(correction.id, { personId: venue.operatorId });

    expect(ended).toMatchObject({
      state: "discarded",
      moneyBack: "0.00",
      correctiveSaleId: null,
      legs: [],
      fileNow: null,
    });
    expect(counts()).toEqual(was);
    expect(await correctionRow(correction.id)).toMatchObject({
      state: "discarded",
      endedAt: expect.any(String),
      endedBy: venue.operatorId,
    });
    await refusedWithNothingWritten(() => close(correction.id), {
      code: "invoice_correction.not_open",
      params: { correctionId: correction.id, state: "discarded" },
    });
    await expect(
      open(saleId, { submissionId: randomUUID(), gross: "25.00" }),
    ).resolves.toMatchObject({ correction: { state: "open" } });
  });

  it("closes keeping the refunds when admission answers not_simplified", async () => {
    const saleId = await soldForCash("Set menu", ["40.00"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });
    await cash(correction.id, "15.00");
    const notSimplified = Object.create(venue.backend, {
      correctionAdmissionFor: {
        value: async () => ({ eligible: false, reason: "not_simplified" }),
      },
    }) as typeof venue.backend;

    expect(await close(correction.id, { backend: notSimplified })).toMatchObject({
      state: "closed",
      moneyBack: "15.00",
      correctiveSaleId: null,
    });
  });

  it("refuses Close while the ticket's filing is stopped, and after another box takes over while AEAT has not answered it or its filing is stopped; File now files on the new box's chain naming it at once", async () => {
    const saleId = await soldForCash("Set menu", ["40.00"]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });
    const { refunds } = await cash(correction.id, "15.00");
    const stillCorrectable = () =>
      refusedWithNothingWritten(() => close(correction.id), {
        code: "invoice_correction.still_correctable",
        params: { correctionId: correction.id },
      });

    await heldFromSending(venue.db, saleId);
    await stillCorrectable();
    await waitingToBeSent(venue.db, saleId);

    const box = await takeOver(venue);
    await stillCorrectable();
    await heldFromSending(venue.db, saleId);
    await stillCorrectable();
    await acceptedByAeat(venue.db, saleId);
    await stillCorrectable();
    await waitingToBeSent(venue.db, saleId);

    const filed = await fileNow(correction.id, MENU_FIFTEEN);

    expect(filed).toMatchObject({
      state: "filed",
      moneyBack: "15.00",
      legs: [{ id: refunds[0]!.id, state: "completed", appliedAmount: "15.00" }],
    });
    expect(onOpenChainOf(venue.db, filed.correctiveSaleId!, box)).toBe(true);
    expect(filedInvoiceOf(venue.db, filed.correctiveSaleId!).corrects).toMatchObject([
      { number: filedInvoiceOf(venue.db, saleId).number },
    ]);
  });
});

/** The sale's payment by `method`, as Refund a payment lists it. */
async function paymentBy(saleId: string, method: "cash" | "card") {
  return (await inTx(venue, (tx) => readRefundableTenders(tx, saleId))).find(
    (row) => row.method === method,
  )!;
}

/** `amount` back on the sale's hand-keyed card payment through Refund a payment, as a leg of
 * `correctionId`, confirmed returned with the manager's PIN. */
async function handKeyedLeg(saleId: string, correctionId: string, amount: string) {
  const submissionId = randomUUID();
  const cfg = { ...venue.cfg, origin: deviceOrigin(venue.deviceId) };
  return refundSettledTender(
    {
      db: venue.db,
      backend: venue.backend,
      admission: testTradingAdmission(),
      cfg,
      clock: venue.clock,
      attendance: recordAttendanceFact,
    },
    cfg,
    saleId,
    {
      submissionId,
      tenderId: (await paymentBy(saleId, "card")).tenderId,
      appliedAmount: amount,
      tipAmount: "0.00",
      reason: "Goodwill",
      manualConfirmed: true,
      override: { personId: managerId, pin: "8888" },
      invoiceCorrection: { id: correctionId, requestId: submissionId },
    },
    {
      personId: managerId,
      sessionId: managerSessionId,
      attempts: overridePinAttempts(createPinThrottle(), venue.deviceId),
    },
  );
}

describe("a correction's hand-keyed card legs", () => {
  it("opens a correction of a ticket paid €20 cash and €20 by hand-keyed card", async () => {
    const saleId = await soldForCash("Set menu", ["20.00", { card: "20.00" }]);
    const was = counts();

    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });

    expect(correction).toMatchObject({ state: "open", gross: "25.00", left: "25.00", legs: [] });
    expect(counts()).toEqual({ ...was, corrections: was.corrections + 1 });
  });

  it("files a hand-keyed card last leg's corrective after recording the refund", async () => {
    const saleId = await soldForCash("Set menu", ["20.00", { card: "20.00" }]);
    const [approver] = await inTx(venue, (tx) =>
      seedPersons(tx, { displayName: "Laura", pinHash: hashPin("7777"), role: "manager" }),
    );
    const { correction } = await open(saleId, {
      submissionId: randomUUID(),
      gross: "25.00",
      approverId: approver!.id,
    });
    await cash(correction.id, "15.00");
    const was = counts();

    const leg = await handKeyedLeg(saleId, correction.id, "10.00");

    expect(leg).toMatchObject({ state: "completed", appliedAmount: "10.00" });
    expect(counts()).toEqual({ ...was, refunds: was.refunds + 1, invoices: was.invoices + 1 });
    const row = await correctionRow(correction.id);
    expect(row).toMatchObject({ state: "filed", endedAt: expect.any(String), endedBy: null });
    const [corrective] = await venue.db
      .select()
      .from(sales)
      .where(eq(sales.id, row.correctiveSaleId!));
    expect(corrective).toMatchObject({
      correctsSaleId: saleId,
      total: -2500,
      vatBreakdown: [{ rate: "10.00", base: "-22.73", tax: "-2.27" }],
      authorizedBy: approver!.id,
    });
    expect(
      await inTx(venue, (tx) => readInvoiceCorrection(tx, venue.backend, venue.cfg, correction.id)),
    ).toMatchObject({
      state: "filed",
      moneyBack: "25.00",
      left: "0.00",
      correctiveSaleId: row.correctiveSaleId,
      fileNow: null,
    });
  });

  it("refuses a cash payment joining a correction through Refund a payment", async () => {
    const saleId = await soldForCash("Set menu", ["20.00", { card: "20.00" }]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });
    const was = counts();

    const answer = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/transactions/${saleId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: (await paymentBy(saleId, "cash")).tenderId,
        appliedAmount: "15.00",
        tipAmount: "0.00",
        reason: "Goodwill",
        invoiceCorrectionId: correction.id,
        cashRoute: true,
        override: { personId: managerId, pin: "8888" },
      },
    );

    expect(answer).toMatchObject({
      status: 409,
      json: {
        code: "invoice_correction.cash_route_only",
        params: { correctionId: correction.id },
      },
    });
    expect(counts()).toEqual(was);
    await expect(cash(correction.id, "15.00")).resolves.toMatchObject({
      correction: { moneyBack: "15.00" },
    });
  });

  it("answers a cash request on a ticket with no cash payment as no cash left", async () => {
    const saleId = await soldForCash("Set menu", [{ card: "40.00" }]);
    const { correction } = await open(saleId, { submissionId: randomUUID(), gross: "25.00" });

    await refusedWithNothingWritten(() => cash(correction.id, "5.00"), {
      code: "invoice_correction.cash_short",
      params: { correctionId: correction.id, cashLeft: "0.00", amount: "5.00" },
    });
  });
});
