import { randomUUID } from "node:crypto";
import { asc, eq, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { createAdjustmentReason, listAdjustmentReasons } from "@waitron/adjustments";
import { recordReplacement } from "@waitron/core";
import { billAdvances, invoiceCorrections, readLiveSeriesIdTx, sales, taxpayer } from "@waitron/db";
import { loginWithPin } from "@waitron/identity";
import { saleId as brandSaleId, seriesId as brandSeriesId } from "@waitron/shared";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { correctiveRecordsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import {
  heldFromSending,
  refusedByAeat,
} from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { refundsWithoutCorrectiveQuery } from "./accountant-export.js";
import type { GiveBackPlan, GiveBackRequest } from "./give-back-plan.js";
import type { GiveBackView } from "./give-back-read.js";
import { receiptFigures } from "./receipt-facts.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { ask, r1, restatedR1, type Part } from "./testing/full-invoice-give-back.js";
import {
  customerNameOf,
  inTx,
  provisionBillVenue,
  send,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import { adminSessionOf, seedFullInvoiceCorrection } from "./testing/invoice-correction.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { takeOver } from "./testing/taken-over.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

let venue: BillVenue;
let reasonId: string;
let voidReasonId: string;
/** The administrator, holding every right, signed in on the first till. */
let adminCookie: string;

const DOMICILE = "Calle Fiscal 8, Madrid";

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: DOMICILE });
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
      voidReasonId = (await createAdjustmentReason(tx, REASONS.houseVoid)).id;
      adminCookie = await fixture.adminTillCookie(tx, venue);
    });
  },
});

const supervisor = () => ({ personId: venue.adminId, pin: "1234" });

const fullInvoice = (...parts: Part[]) => fixture.fullInvoice(venue, ...parts);
const payPart = (billId: string, part: Part, extra?: Record<string, unknown>) =>
  fixture.payPart(venue, billId, part, extra);
const tenderOf = (saleId: string, method: "cash" | "card") =>
  fixture.tenderOf(venue, saleId, method);

const routePreview = (saleId: string, request: GiveBackRequest) =>
  send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/give-back/preview`, request);

const giveBody = (saleId: string, request: GiveBackRequest) =>
  fixture.giveBackBody(venue, adminCookie, saleId, request, reasonId);

const give = (saleId: string, body: unknown) =>
  send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/give-back`, body);

const correctivesOf = (saleId: string) => correctiveRecordsOf(venue.db, saleId);

/** Every refund on `saleId`, in cents, plain refunds first: whether it is a leg of a correction,
 * and the cancel it pays. */
function moneyOf(saleId: string) {
  return venue.db.all<{
    applied: number;
    method: string;
    state: string;
    leg: number;
    cancel: string | null;
  }>(sql`
    select r.applied_amount as applied, t.method as method, r.state as state,
           exists (select 1 from invoice_correction_refunds l where l.tender_refund_id = r.id) as leg,
           (select a.adjustment_id from adjustment_refunds a where a.refund_id = r.id) as cancel
    from refunds r join tenders t on t.id = r.tender_id
    where r.sale_id = ${saleId}
    order by leg, r.applied_amount`);
}

function drawerCents(): number {
  return venue.db.all<{ cents: number }>(
    sql`select coalesce(sum(amount), 0) as cents from drawer_entries`,
  )[0]!.cents;
}

const correctionIdOf = (answer: { json: Record<string, unknown> }) =>
  (answer.json as { parts: { correctionId?: string }[] }).parts.find(
    (part) => part.correctionId !== undefined,
  )!.correctionId!;

describe("Give money back on a full invoice", () => {
  it("files goodwill given back in cash as one R1 naming the customer, and refuses it as a plain refund", async () => {
    const { saleId } = await fullInvoice({ cash: "37.00" });
    const cash = await tenderOf(saleId, "cash");
    const plain = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/transactions/${saleId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: cash,
        appliedAmount: "10.00",
        tipAmount: "0.00",
        reason: "Goodwill",
        override: supervisor(),
      },
    );
    expect(plain).toEqual({
      status: 409,
      json: { code: "tender.refund_needs_correction", params: { tenderId: cash } },
    });
    const admissions = vi.spyOn(venue.backend, "correctionAdmissionFor");
    onTestFinished(() => admissions.mockRestore());
    const read = await send(venue.app, adminCookie, "GET", `/api/transactions/${saleId}/give-back`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect(admissions).toHaveBeenCalledTimes(1);
    admissions.mockRestore();

    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    expect(body.expected).toEqual([
      { kind: "correction", amount: "10.00", way: "cash", lineIds: [] },
    ]);
    const drawer = drawerCents();
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({
      parts: [{ kind: "correction", amount: "10.00", state: "completed" }],
      underWay: null,
    });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1000)]);
    expect(moneyOf(saleId)).toEqual([
      { applied: 1000, method: "cash", state: "completed", leg: 1, cancel: null },
    ]);
    expect(drawerCents()).toBe(drawer - 1000);
  });

  it("marks the corrective of the whole invoice as a cancellation in the answer, and one of part of it not", async () => {
    const { saleId } = await fullInvoice({ cash: "37.00" });
    const part = await give(saleId, await giveBody(saleId, ask("goodwill", "10.00")));
    expect(part.status, JSON.stringify(part.json)).toBe(200);
    expect((part.json as { parts: object[] }).parts[0]).not.toHaveProperty("cancellation");
    const rest = await give(saleId, await giveBody(saleId, ask("goodwill", "27.00")));
    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    expect(rest.json).toMatchObject({
      parts: [
        {
          kind: "correction",
          state: "completed",
          corrective: { amount: "27.00" },
          cancellation: true,
        },
      ],
    });
    const correctiveOf = (answer: typeof part) =>
      (answer.json as { parts: { corrective: { saleId: string } }[] }).parts[0]!.corrective.saleId;
    const ticket = (answer: typeof part) =>
      send(venue.app, adminCookie, "GET", `/api/transactions/${correctiveOf(answer)}/receipt`);
    const partTicket = await ticket(part);
    expect(partTicket.status, JSON.stringify(partTicket.json)).toBe(200);
    expect(partTicket.json).toMatchObject({ invoiceType: "R1" });
    expect(partTicket.json).not.toHaveProperty("cancellation");
    expect(await ticket(rest)).toMatchObject({
      status: 200,
      json: { invoiceType: "R1", cancellation: true },
    });
    const original = await send(
      venue.app,
      adminCookie,
      "GET",
      `/api/transactions/${saleId}/receipt`,
    );
    expect(original.status).toBe(200);
    expect(original.json).not.toHaveProperty("cancellation");
  });

  it("marks the filed corrective a cancellation in the give-back answer and the correction's own view, and one of part of the invoice not", async () => {
    const { saleId } = await fullInvoice({ cash: "37.00" });
    const view = (answer: { json: Record<string, unknown> }) =>
      send(venue.app, adminCookie, "GET", `/api/invoice-corrections/${correctionIdOf(answer)}`);
    const part = await give(saleId, await giveBody(saleId, ask("goodwill", "10.00")));
    expect(part.status, JSON.stringify(part.json)).toBe(200);
    expect(part.json).toMatchObject({ parts: [{ corrective: { amount: "10.00" } }] });
    expect(
      (part.json as { parts: { corrective: object }[] }).parts[0]!.corrective,
    ).not.toHaveProperty("cancellation");
    const partView = await view(part);
    expect(partView).toMatchObject({ status: 200, json: { corrective: { amount: "10.00" } } });
    expect((partView.json as { corrective: object }).corrective).not.toHaveProperty("cancellation");

    const rest = await give(saleId, await giveBody(saleId, ask("goodwill", "27.00")));
    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    expect(rest.json).toMatchObject({
      parts: [{ corrective: { amount: "27.00", cancellation: true }, cancellation: true }],
    });
    expect(await view(rest)).toMatchObject({
      status: 200,
      json: { state: "filed", corrective: { amount: "27.00", cancellation: true } },
    });
  });

  it("leaves it out of a full invoice's corrective that prints no receipt", async () => {
    const { saleId } = await fullInvoice({ cash: "37.00" });
    const answer = await give(saleId, await giveBody(saleId, ask("goodwill", "10.00")));
    expect(answer.json).toMatchObject({ parts: [{ corrective: { amount: "10.00" } }] });
    expect((answer.json as { parts: object[] }).parts[0]).not.toHaveProperty("receiptPrint");
    const view = await send(
      venue.app,
      adminCookie,
      "GET",
      `/api/invoice-corrections/${correctionIdOf(answer)}`,
    );
    expect(view).toMatchObject({ status: 200, json: { state: "filed" } });
    expect(view.json).not.toHaveProperty("receiptPrint");
  });

  it("files goodwill refunded on a separate terminal as one R1", async () => {
    const { saleId } = await fullInvoice({ card: "37.00" });
    const card = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: card }));
    const answer = await give(saleId, { ...body, manualConfirmed: true, override: supervisor() });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ parts: [{ kind: "correction", state: "completed" }] });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1000)]);
    expect(moneyOf(saleId)).toEqual([
      { applied: 1000, method: "card", state: "completed", leg: 1, cancel: null },
    ]);
  });

  it("files goodwill given back on the card reader as one R1", async () => {
    const { saleId } = await fullInvoice({ reader: "37.00" });
    const reader = await tenderOf(saleId, "card");
    const answer = await give(
      saleId,
      await giveBody(saleId, ask("goodwill", "10.00", { way: reader })),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ parts: [{ kind: "correction", state: "completed" }] });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1000)]);
    expect(moneyOf(saleId)).toEqual([
      { applied: 1000, method: "card", state: "completed", leg: 1, cancel: null },
    ]);
  });

  it("over two payments, files one R1 once the card's share is back; Stop here files one for the cash alone", async () => {
    const finished = await fullInvoice({ cash: "20.00" }, { card: "17.00" });
    const first = await give(
      finished.saleId,
      await giveBody(finished.saleId, ask("goodwill", "25.00")),
    );
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(first.json).toMatchObject({
      parts: [{ kind: "correction", amount: "25.00", state: "pending" }],
      underWay: { moneyBack: "20.00", left: "5.00", fileNow: { gross: "20.00" } },
    });
    expect(correctivesOf(finished.saleId)).toEqual([]);
    const leg = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/transactions/${finished.saleId}/refunds`,
      {
        submissionId: randomUUID(),
        tenderId: await tenderOf(finished.saleId, "card"),
        appliedAmount: "5.00",
        tipAmount: "0.00",
        reason: "Goodwill",
        manualConfirmed: true,
        invoiceCorrectionId: correctionIdOf(first),
        override: supervisor(),
      },
    );
    expect(leg.status, JSON.stringify(leg.json)).toBe(200);
    expect(correctivesOf(finished.saleId)).toEqual([restatedR1(-2500)]);

    const stopped = await fullInvoice({ cash: "20.00" }, { card: "17.00" });
    const opened = await give(
      stopped.saleId,
      await giveBody(stopped.saleId, ask("goodwill", "25.00")),
    );
    const underWay = (opened.json as { underWay: { fileNow: { vatBreakdown: unknown } } }).underWay;
    const stop = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/invoice-corrections/${correctionIdOf(opened)}/file`,
      { expectedSplit: underWay.fileNow.vatBreakdown },
    );
    expect(stop.status, JSON.stringify(stop.json)).toBe(200);
    expect(stop.json).toMatchObject({ state: "filed", moneyBack: "20.00" });
    expect(correctivesOf(stopped.saleId)).toEqual([restatedR1(-2000)]);
    expect(moneyOf(stopped.saleId)).toEqual([
      { applied: 2000, method: "cash", state: "completed", leg: 1, cancel: null },
    ]);
  });

  it.each(["its card share", "Stop here", "Finish, unrecorded"])(
    "says what its correction gave back, and the press's own cash of it, after %s ends it",
    async (end) => {
      const { saleId } = await fullInvoice({ cash: "20.00" }, { card: "17.00" });
      const body = await giveBody(saleId, ask("goodwill", "25.00"));
      const first = await give(saleId, body);
      expect(first).toMatchObject({
        status: 200,
        json: { parts: [{ amount: "25.00", state: "pending", cashGiven: "20.00" }] },
      });
      const correction = `/api/invoice-corrections/${correctionIdOf(first)}`;
      const post = (path: string, payload: object) =>
        send(venue.app, adminCookie, "POST", path, payload);
      let ended: Awaited<ReturnType<typeof post>>;
      if (end === "its card share")
        ended = await post(`/api/transactions/${saleId}/refunds`, {
          submissionId: randomUUID(),
          tenderId: await tenderOf(saleId, "card"),
          appliedAmount: "5.00",
          tipAmount: "0.00",
          reason: "Goodwill",
          manualConfirmed: true,
          invoiceCorrectionId: correctionIdOf(first),
        });
      else if (end === "Stop here") {
        const { underWay } = first.json as { underWay: { fileNow: { vatBreakdown: unknown } } };
        ended = await post(`${correction}/file`, { expectedSplit: underWay.fileNow.vatBreakdown });
      } else {
        const admission = vi
          .spyOn(venue.backend, "correctionAdmissionFor")
          .mockResolvedValue({ eligible: false, reason: "voided" } as never);
        onTestFinished(() => admission.mockRestore());
        ended = await post(`${correction}/close`, {});
      }
      expect(ended.status, JSON.stringify(ended.json)).toBe(200);
      const written = () => [correctivesOf(saleId), moneyOf(saleId), drawerCents()];
      const before = written();

      expect(await give(saleId, body)).toMatchObject({
        status: 200,
        json: {
          parts: [
            {
              amount: end === "its card share" ? "25.00" : "20.00",
              state: end === "Finish, unrecorded" ? "failed" : "completed",
              cashGiven: "20.00",
              ...(end !== "its card share" && { left: "5.00" }),
            },
          ],
        },
      });
      expect(written()).toEqual(before);
    },
  );

  it.each(["card", "reader"] as const)(
    "names no cash when the press gave its correction back on the %s",
    async (kind) => {
      const { saleId } = await fullInvoice({ [kind]: "37.00" } as Part);
      const way = await tenderOf(saleId, "card");
      const body = await giveBody(saleId, ask("goodwill", "10.00", { way }));
      const answer = await give(saleId, { ...body, manualConfirmed: kind === "card" });
      const [part] = (answer.json as { parts: object[] }).parts;
      expect(part).toMatchObject({ amount: "10.00", state: "completed" });
      expect(part).not.toHaveProperty("cashGiven");
      expect(part).not.toHaveProperty("left");
    },
  );

  it("answers the press sent again with its first result, writing nothing", async () => {
    const { saleId } = await fullInvoice({ cash: "37.00" });
    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    const first = await give(saleId, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1000)]);
    const written = {
      correctives: correctivesOf(saleId),
      money: moneyOf(saleId),
      drawer: drawerCents(),
    };
    expectRepeated(await give(saleId, body), first);
    expect({
      correctives: correctivesOf(saleId),
      money: moneyOf(saleId),
      drawer: drawerCents(),
    }).toEqual(written);
  });

  it("moves no money while the business has no registered address", async () => {
    // On the reader each part's money goes out in its own transaction, so a refusal after a part
    // would leave that refund behind; cash would undo it with the press.
    const { saleId } = await fullInvoice({ reader: "37.00" });
    const reader = await tenderOf(saleId, "card");
    const body = await giveBody(saleId, ask("goodwill", "10.00", { way: reader }));
    await inTx(venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: null }));
    onTestFinished(async () => {
      await inTx(venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: DOMICILE }));
    });
    const cardRefunds = venue.card.refundCalls.length;
    const refused = { status: 409, json: { code: "fiscal.taxpayer_domicile_missing", params: {} } };
    expect(await routePreview(saleId, ask("goodwill", "10.00", { way: reader }))).toEqual(refused);
    expect(await give(saleId, body)).toEqual(refused);
    expect(moneyOf(saleId)).toEqual([]);
    expect(correctivesOf(saleId)).toEqual([]);
    expect(venue.card.refundCalls.length).toBe(cardRefunds);
  });

  it("files an R1 against a full invoice an advance was taken off", async () => {
    const billId = await tabWith(venue, "Steak", "House salad");
    await payPart(billId, { cash: "10.00" }, { ownReceipt: true });
    const [advance] = await venue.db
      .select()
      .from(billAdvances)
      .where(eq(billAdvances.workingOrderId, billId));
    expect(advance).toBeDefined();
    await fixture.chooseFullInvoice(venue, billId);
    await payPart(billId, { cash: "27.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const answer = await give(saleId, await giveBody(saleId, ask("goodwill", "10.00")));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(answer.json).toMatchObject({ parts: [{ kind: "correction", state: "completed" }] });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1000)]);
    expect(correctivesOf(advance!.advanceSaleId)).toEqual([]);
  });

  it("files goodwill given back on a full invoice AEAT refused with no fix as one R1", async () => {
    const { saleId } = await fullInvoice({ cash: "37.00" });
    await inTx(venue, (tx) => refusedByAeat(tx, saleId));
    const body = await giveBody(saleId, ask("goodwill", "10.00"));
    expect(body.expected).toEqual([
      { kind: "correction", amount: "10.00", way: "cash", lineIds: [] },
    ]);
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1000)]);
    expect(moneyOf(saleId)).toEqual([
      { applied: 1000, method: "cash", state: "completed", leg: 1, cancel: null },
    ]);
  });

  it("puts a cancel still owed on the R1 with the rest of the goodwill", async () => {
    const { billId, saleId } = await fullInvoice({ cash: "37.00" });
    const cancelId = await cancelSteak(billId);
    const body = await giveBody(saleId, ask("goodwill", "30.00"));
    expect(body.expected).toEqual([
      { kind: "correction", amount: "30.00", way: "cash", lineIds: [] },
    ]);
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-3000)]);
    expect(moneyOf(saleId)).toEqual([
      { applied: 3000, method: "cash", state: "completed", leg: 1, cancel: cancelId },
    ]);
    // The R1 takes 30.00 × 25/37 off the Steak, all of which its cancel still owed.
    expect(
      venue.db.all(sql`select amount from adjustment_refunds where adjustment_id = ${cancelId}`),
    ).toEqual([{ amount: 2027 }]);
  });
});

/** `saleId`'s correctives in number order: each one's id, the version it restates and its record. */
async function filedCorrectivesOf(saleId: string) {
  const rows = await venue.db
    .select({ id: sales.id, restates: sales.restatesSaleId })
    .from(sales)
    .where(eq(sales.correctsSaleId, saleId))
    .orderBy(asc(sales.invoiceNumber));
  return rows.map((row) => ({ ...row, filed: filedInvoiceOf(venue.db, row.id) }));
}

/** `FacturasRectificadas` naming the invoice of `saleId`. */
function naming(saleId: string) {
  const { issuerTaxId, number, issuedOn } = filedInvoiceOf(venue.db, saleId);
  return [{ issuerTaxId, number, issuedOn }];
}

describe("Give back on a full invoice files a restatement while something is left to pay", () => {
  it("files goodwill as an R1 by substitution naming the F1, then the first, then the rest by differences naming the second", async () => {
    const { saleId } = await fullInvoice({ cash: "37.00" });

    expect((await give(saleId, await giveBody(saleId, ask("goodwill", "10.00")))).status).toBe(200);
    expect((await give(saleId, await giveBody(saleId, ask("goodwill", "10.00")))).status).toBe(200);
    expect((await give(saleId, await giveBody(saleId, ask("goodwill", "17.00")))).status).toBe(200);

    expect(correctivesOf(saleId)).toEqual([restatedR1(-1000), restatedR1(-1000), r1(-1700)]);
    const [first, second, rest] = await filedCorrectivesOf(saleId);
    expect(first).toMatchObject({ restates: saleId, filed: { kind: "R1", correctionKind: "S" } });
    expect(first!.filed).toMatchObject({ total: "27.00" });
    expect(first!.filed.corrects).toEqual(naming(saleId));
    expect(second).toMatchObject({ restates: first!.id, filed: { correctionKind: "S" } });
    expect(second!.filed).toMatchObject({ total: "17.00" });
    expect(second!.filed.corrects).toEqual(naming(first!.id));
    expect(rest).toMatchObject({ restates: null, filed: { kind: "R1", correctionKind: "I" } });
    expect(rest!.filed).toMatchObject({ total: "-17.00" });
    expect(rest!.filed.corrects).toEqual(naming(second!.id));
  });

  it("gives the R1 by substitution of an F1 issued on an earlier day that day as its day of operation", async () => {
    const { saleId } = await fullInvoice({ cash: "37.00" });
    const [invoice] = await venue.db
      .select({ issuedAt: sales.issuedAt })
      .from(sales)
      .where(eq(sales.id, saleId));
    const tomorrow = venue.appAt(
      clockAtIso(new Date(Date.parse(invoice!.issuedAt) + 24 * 60 * 60 * 1000).toISOString()),
    );
    const body = await fixture.giveBackBody(
      venue,
      adminCookie,
      saleId,
      ask("goodwill", "10.00"),
      reasonId,
      tomorrow,
    );
    const answer = await send(
      tomorrow,
      adminCookie,
      "POST",
      `/api/transactions/${saleId}/give-back`,
      body,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);

    const [corrective] = await filedCorrectivesOf(saleId);
    expect(corrective!.filed).toMatchObject({ kind: "R1", correctionKind: "S" });
    const [stored] = await venue.db
      .select({ supplyDay: sales.supplyDay })
      .from(sales)
      .where(eq(sales.id, corrective!.id));
    const [{ issuedOn }] = naming(saleId);
    // The invoice's issue day is dd-mm-yyyy; the stored day is yyyy-mm-dd.
    const day = issuedOn.split("-").reverse().join("-");
    expect(stored!.supplyDay).toBe(day);
    expect(filedInvoiceOf(venue.db, corrective!.id).operationDate).toBe(issuedOn);
  });

  it("files by differences on an F1 already holding a correction by differences", async () => {
    const { saleId } = await fullInvoice({ cash: "37.00" });
    await seedFullInvoiceCorrection(venue, brandSaleId(saleId), "3.00", {
      sessionId: await adminSessionOf(venue),
    });

    // The seeded corrective gave nothing back: its €3.00 goes back on top in the same press.
    const request = ask("goodwill", "10.00", { extra: "3.00" });
    expect((await give(saleId, await giveBody(saleId, request))).status).toBe(200);

    expect(correctivesOf(saleId)).toEqual([r1(-300), r1(-1000)]);
    const [, pressed] = await filedCorrectivesOf(saleId);
    expect(pressed!.filed.corrects).toEqual(naming(saleId));
  });
});

describe("a fresh leg on an open give-back, whatever AEAT has said about the original", () => {
  /** A €25.00 goodwill give-back on the sale, pressed on `way`; the correction's id. */
  async function opened(saleId: string, way = "cash") {
    const body = await giveBody(saleId, ask("goodwill", "25.00", { way }));
    const answer = await give(saleId, {
      ...body,
      ...(way === "cash" ? {} : { manualConfirmed: true, override: supervisor() }),
    });
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return correctionIdOf(answer);
  }

  const cardLeg = (saleId: string, correctionId: string, tenderId: string) =>
    send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/refunds`, {
      submissionId: randomUUID(),
      tenderId,
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Goodwill",
      invoiceCorrectionId: correctionId,
      override: supervisor(),
    });

  const cashLeg = (correctionId: string, amount: string) =>
    send(venue.app, adminCookie, "POST", `/api/invoice-corrections/${correctionId}/cash`, {
      submissionId: randomUUID(),
      amount,
      override: supervisor(),
    });

  it("while the corrective can be filed, takes a reader leg, counts it and files one R1", async () => {
    const { saleId } = await fullInvoice({ cash: "20.00" }, { reader: "17.00" });
    const correctionId = await opened(saleId);
    const leg = await cardLeg(saleId, correctionId, await tenderOf(saleId, "card"));
    expect(leg).toMatchObject({ status: 200, json: { state: "completed", appliedAmount: "5.00" } });
    expect(moneyOf(saleId)).toEqual([
      { applied: 500, method: "card", state: "completed", leg: 1, cancel: null },
      { applied: 2000, method: "cash", state: "completed", leg: 1, cancel: null },
    ]);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-2500)]);
  });

  it("on a full invoice held from sending, takes a reader leg, counts it and files one R1", async () => {
    const { saleId } = await fullInvoice({ cash: "20.00" }, { reader: "17.00" });
    const correctionId = await opened(saleId);
    await inTx(venue, (tx) => heldFromSending(tx, saleId));
    const calls = venue.card.refundCalls.length;
    const leg = await cardLeg(saleId, correctionId, await tenderOf(saleId, "card"));
    expect(leg).toMatchObject({ status: 200, json: { state: "completed", appliedAmount: "5.00" } });
    expect(venue.card.refundCalls).toHaveLength(calls + 1);
    expect(moneyOf(saleId)).toEqual([
      { applied: 500, method: "card", state: "completed", leg: 1, cancel: null },
      { applied: 2000, method: "cash", state: "completed", leg: 1, cancel: null },
    ]);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-2500)]);
  });

  it("refuses a reader leg while the business has no registered address, sending nothing", async () => {
    const { saleId } = await fullInvoice({ cash: "20.00" }, { reader: "17.00" });
    const correctionId = await opened(saleId);
    await inTx(venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: null }));
    onTestFinished(async () => {
      await inTx(venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: DOMICILE }));
    });
    const before = { money: moneyOf(saleId), calls: venue.card.refundCalls.length };
    expect(await cardLeg(saleId, correctionId, await tenderOf(saleId, "card"))).toEqual({
      status: 409,
      json: { code: "fiscal.taxpayer_domicile_missing", params: {} },
    });
    expect({ money: moneyOf(saleId), calls: venue.card.refundCalls.length }).toEqual(before);
  });

  it("on a full invoice held from sending, takes cash short of the rest, then files one R1 with the cash making it up", async () => {
    const { saleId } = await fullInvoice({ card: "17.00" }, { cash: "20.00" });
    const correctionId = await opened(saleId, await tenderOf(saleId, "card"));
    await inTx(venue, (tx) => heldFromSending(tx, saleId));
    const drawer = drawerCents();
    expect(await cashLeg(correctionId, "3.00")).toMatchObject({ status: 200 });
    expect(drawerCents()).toBe(drawer - 300);
    expect(correctivesOf(saleId)).toEqual([]);
    expect(await cashLeg(correctionId, "5.00")).toMatchObject({ status: 200 });
    expect(drawerCents()).toBe(drawer - 800);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-2500)]);
  });

  it("takes a separate terminal's leg on a receipt AEAT refused, filing one R5", async () => {
    const billId = await tabWith(venue, "Steak", "House salad");
    await payPart(billId, { cash: "20.00" });
    await payPart(billId, { card: "17.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const correctionId = await opened(saleId);
    await inTx(venue, (tx) => refusedByAeat(tx, saleId));
    const before = moneyOf(saleId);
    const leg = await send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/refunds`, {
      submissionId: randomUUID(),
      tenderId: await tenderOf(saleId, "card"),
      appliedAmount: "5.00",
      tipAmount: "0.00",
      reason: "Goodwill",
      manualConfirmed: true,
      invoiceCorrectionId: correctionId,
      override: supervisor(),
    });
    expect(leg).toMatchObject({ status: 200, json: { state: "completed", appliedAmount: "5.00" } });
    expect(moneyOf(saleId)).toEqual([
      ...before.filter((row) => row.applied < 500),
      { applied: 500, method: "card", state: "completed", leg: 1, cancel: null },
      ...before.filter((row) => row.applied >= 500),
    ]);
    expect(correctivesOf(saleId)).toEqual([
      { type: "R5", by: "replacement", purpose: "corrective", customer: null, total: -2500 },
    ]);
  });

  it("on a full invoice AEAT refused with no fix, the cash making up the rest files one R1 in that step, and the accountant's list holds none of its refunds", async () => {
    const { saleId } = await fullInvoice({ card: "10.00" }, { cash: "20.00" }, { reader: "7.00" });
    const [keyed] = venue.db.all<{ id: string }>(
      sql`select id from tenders where sale_id = ${saleId} and method = 'card' and amount = 1000`,
    );
    const correctionId = await opened(saleId, keyed!.id);
    await inTx(venue, (tx) => refusedByAeat(tx, saleId));

    const reader = venue.db.all<{ id: string }>(
      sql`select id from tenders where sale_id = ${saleId} and method = 'card' and amount = 700`,
    )[0]!.id;
    expect(await cardLeg(saleId, correctionId, reader)).toMatchObject({
      status: 200,
      json: { state: "completed", appliedAmount: "5.00" },
    });
    expect(correctivesOf(saleId)).toEqual([]);
    const cash = await cashLeg(correctionId, "10.00");
    expect(cash.status, JSON.stringify(cash.json)).toBe(200);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-2500)]);
    const [correction] = await venue.db
      .select({ state: invoiceCorrections.state })
      .from(invoiceCorrections)
      .where(eq(invoiceCorrections.id, correctionId));
    expect(correction).toEqual({ state: "filed" });
    const listed = await inTx(venue, (tx) => refundsWithoutCorrectiveQuery(tx, () => sql`1`));
    expect(listed.filter((row) => row.saleId === saleId)).toEqual([]);
  });
});

describe("a cancelled dish's money on a full invoice goes on its corrective (D5)", () => {
  const steakOf = async (saleId: string, cookie = adminCookie) => {
    const read = await send(venue.app, cookie, "GET", `/api/transactions/${saleId}/give-back`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    const view = read.json as unknown as GiveBackView;
    return { view, steak: view.lines.find((line) => line.gross === "25.00")! };
  };
  const plainRefund = (
    saleId: string,
    tenderId: string,
    more: Record<string, unknown> = {},
    app = venue.app,
  ) =>
    send(app, adminCookie, "POST", `/api/transactions/${saleId}/refunds`, {
      submissionId: randomUUID(),
      tenderId,
      appliedAmount: "25.00",
      tipAmount: "0.00",
      reason: "Dish never served",
      override: supervisor(),
      ...more,
    });
  const refundableTenders = (saleId: string) =>
    send(venue.app, adminCookie, "GET", `/api/transactions/${saleId}/refundable-tenders`);

  it("files the cancelled steak ticked from Cancel and refund as one R1 of −25.00, with no plain refund", async () => {
    const { billId, saleId } = await fullInvoice({ cash: "37.00" });
    const cancelId = await cancelSteak(billId);
    const { steak } = await steakOf(saleId);
    const body = await giveBody(
      saleId,
      ask("dishes", "25.00", { lineIds: [steak.id], fromCancel: [cancelId] }),
    );
    expect(body.expected).toEqual([
      { kind: "correction", amount: "25.00", way: "cash", lineIds: [steak.id] },
    ]);
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-2500)]);
    expect(moneyOf(saleId)).toEqual([
      { applied: 2500, method: "cash", state: "completed", leg: 1, cancel: cancelId },
    ]);
  });

  it("on a full invoice held from sending, offers every choice, files the cancel's money as one R1, and Refund a payment sends the cancel's money to Correct invoice", async () => {
    const tipped = await tabWith(venue, "Steak", "House salad");
    await fixture.chooseFullInvoice(venue, tipped);
    await payPart(tipped, { cash: "36.00" });
    await payPart(tipped, { reader: "1.00" }, { addedTip: "2.00", tip: "2.00" });
    const tippedSale = await fixture.saleOf(venue, tipped);
    const cancelId = await cancelSteak(tipped);
    await inTx(venue, (tx) => heldFromSending(tx, tippedSale));
    const open = { available: true, reason: null };

    const { view, steak } = await steakOf(tippedSale);
    expect(steak).toMatchObject(open);
    expect(view.choices).toEqual({ dishes: open, goodwill: open, extra: open });
    const card = await tenderOf(tippedSale, "card");
    const extra = await routePreview(tippedSale, ask("extra", "2.00", { way: card }));
    expect(extra.status, JSON.stringify(extra.json)).toBe(200);
    expect((extra.json as unknown as GiveBackPlan).parts).toEqual([
      { kind: "extra", amount: "2.00", way: card },
    ]);

    const cash = await tenderOf(tippedSale, "cash");
    expect(await plainRefund(tippedSale, cash, { cancellationIds: [cancelId] })).toEqual({
      status: 409,
      json: { code: "tender.refund_needs_correction", params: { tenderId: cash } },
    });
    expect(moneyOf(tippedSale)).toEqual([]);

    const dishes = ask("dishes", "25.00", { lineIds: [steak.id], fromCancel: [cancelId] });
    const body = await giveBody(tippedSale, dishes);
    expect(body.expected).toEqual([
      { kind: "correction", amount: "25.00", way: "cash", lineIds: [steak.id] },
    ]);
    const answer = await give(tippedSale, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(correctivesOf(tippedSale)).toEqual([restatedR1(-2500)]);
    expect(moneyOf(tippedSale)).toEqual([
      { applied: 2500, method: "cash", state: "completed", leg: 1, cancel: cancelId },
    ]);
  });

  it("on a full invoice another box filed that AEAT has not answered, offers every choice, files the cancel's money as one R1 at once, and Refund a payment sends the cancel's money to Correct invoice", async () => {
    const tipped = await tabWith(venue, "Steak", "House salad");
    await fixture.chooseFullInvoice(venue, tipped);
    await payPart(tipped, { cash: "36.00" });
    await payPart(tipped, { reader: "1.00" }, { addedTip: "2.00", tip: "2.00" });
    const tippedSale = await fixture.saleOf(venue, tipped);
    const cancelId = await cancelSteak(tipped);
    await takeOver(venue);
    const app = venue.appWith({});
    const open = { available: true, reason: null };

    const read = await send(app, adminCookie, "GET", `/api/transactions/${tippedSale}/give-back`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    const view = read.json as unknown as GiveBackView;
    const steak = view.lines.find((line) => line.gross === "25.00")!;
    expect(steak).toMatchObject(open);
    expect(view.choices).toEqual({ dishes: open, goodwill: open, extra: open });
    const preview = (request: GiveBackRequest) =>
      send(app, adminCookie, "POST", `/api/transactions/${tippedSale}/give-back/preview`, request);
    const card = await tenderOf(tippedSale, "card");
    const extra = await preview(ask("extra", "2.00", { way: card }));
    expect(extra.status, JSON.stringify(extra.json)).toBe(200);
    expect((extra.json as unknown as GiveBackPlan).parts).toEqual([
      { kind: "extra", amount: "2.00", way: card },
    ]);

    const cash = await tenderOf(tippedSale, "cash");
    expect(await plainRefund(tippedSale, cash, { cancellationIds: [cancelId] }, app)).toEqual({
      status: 409,
      json: { code: "tender.refund_needs_correction", params: { tenderId: cash } },
    });
    expect(moneyOf(tippedSale)).toEqual([]);

    const dishes = ask("dishes", "25.00", { lineIds: [steak.id], fromCancel: [cancelId] });
    const body = await fixture.giveBackBody(venue, adminCookie, tippedSale, dishes, reasonId, app);
    expect(body.expected).toEqual([
      { kind: "correction", amount: "25.00", way: "cash", lineIds: [steak.id] },
    ]);
    const answer = await send(
      app,
      adminCookie,
      "POST",
      `/api/transactions/${tippedSale}/give-back`,
      body,
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(correctivesOf(tippedSale)).toEqual([restatedR1(-2500)]);
    expect(moneyOf(tippedSale)).toEqual([
      { applied: 2500, method: "cash", state: "completed", leg: 1, cancel: cancelId },
    ]);
  });

  it("while the box's records need checking, refuses the cancel's money and goodwill on every route alike, and the extra still goes back", async () => {
    const tipped = await tabWith(venue, "Steak", "House salad");
    await fixture.chooseFullInvoice(venue, tipped);
    await payPart(tipped, { cash: "36.00" });
    await payPart(tipped, { reader: "1.00" }, { addedTip: "2.00", tip: "2.00" });
    const saleId = await fixture.saleOf(venue, tipped);
    const cancelId = await cancelSteak(tipped);
    const { steak } = await steakOf(saleId);
    const unsound = vi.spyOn(venue.backend, "checkIntegrity").mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<typeof venue.backend.checkIntegrity>>);
    onTestFinished(() => unsound.mockRestore());
    const refused = {
      status: 409,
      json: { code: "invoice_correction.chain_unsound", params: { saleId } },
    };
    const cash = await tenderOf(saleId, "cash");
    const drawer = drawerCents();

    const waiting = {
      available: false,
      reason: { code: "invoice_correction.chain_unsound", params: { saleId } },
    };
    const window = await steakOf(saleId);
    expect(window.view.choices).toEqual({
      dishes: waiting,
      goodwill: waiting,
      extra: { available: true, reason: null },
    });
    expect(window.steak).toMatchObject(waiting);

    const dishes = ask("dishes", "25.00", { lineIds: [steak.id], fromCancel: [cancelId] });
    expect(await routePreview(saleId, dishes)).toEqual(refused);
    expect(await routePreview(saleId, ask("goodwill", "10.00"))).toEqual(refused);
    expect(
      await give(saleId, {
        ...dishes,
        reasonId,
        note: "Cold",
        submissionIds: {
          refund: randomUUID(),
          extra: randomUUID(),
          correction: randomUUID(),
          leg: randomUUID(),
        },
        expected: [{ kind: "correction", amount: "25.00", way: "cash", lineIds: [steak.id] }],
        refundsSeen: window.view.refundIds,
      }),
    ).toEqual(refused);
    expect(await plainRefund(saleId, cash, { cancellationIds: [cancelId] })).toEqual(refused);
    expect(await plainRefund(saleId, cash)).toEqual(refused);
    expect(moneyOf(saleId)).toEqual([]);
    expect(correctivesOf(saleId)).toEqual([]);
    expect(drawerCents()).toBe(drawer);

    const card = await tenderOf(saleId, "card");
    const extra = await give(saleId, await giveBody(saleId, ask("extra", "2.00", { way: card })));
    expect(extra.status, JSON.stringify(extra.json)).toBe(200);
    expect(moneyOf(saleId)).toEqual([
      { applied: 0, method: "card", state: "completed", leg: 0, cancel: null },
    ]);
    expect(correctivesOf(saleId)).toEqual([]);
  });

  it("refuses a separate terminal's refund of the cancel's money plain, and still sends it to Correct invoice once the full invoice is held from sending", async () => {
    const { billId, saleId } = await fullInvoice({ card: "37.00" });
    const cancelId = await cancelSteak(billId);
    const card = await tenderOf(saleId, "card");
    const keyed = { cancellationIds: [cancelId], manualConfirmed: true };
    expect(await refundableTenders(saleId)).toMatchObject({
      status: 200,
      json: [{ manual: true, appliedRemaining: "37.00" }],
    });
    expect(await plainRefund(saleId, card, keyed)).toEqual({
      status: 409,
      json: { code: "tender.refund_needs_correction", params: { tenderId: card } },
    });
    await inTx(venue, (tx) => heldFromSending(tx, saleId));
    expect(await refundableTenders(saleId)).toMatchObject({
      status: 200,
      json: [{ manual: true, appliedRemaining: "37.00" }],
    });
    expect(await plainRefund(saleId, card, keyed)).toEqual({
      status: 409,
      json: { code: "tender.refund_needs_correction", params: { tenderId: card } },
    });
    expect(moneyOf(saleId)).toEqual([]);
  });

  it("refuses Refund a payment of the cancel's money naming no cancels, as its corrective's money (section 2, row 8)", async () => {
    const { billId, saleId } = await fullInvoice({ cash: "37.00" });
    await cancelSteak(billId);
    const cash = await tenderOf(saleId, "cash");
    const drawer = drawerCents();
    expect(await plainRefund(saleId, cash)).toEqual({
      status: 409,
      json: { code: "tender.refund_needs_correction", params: { tenderId: cash } },
    });
    expect(moneyOf(saleId)).toEqual([]);
    expect(drawerCents()).toBe(drawer);
  });

  it("after Cancel and refund, asks a person who only takes payments for sale.rectify alone on cash paid today, and moves nothing without the PIN (D4)", async () => {
    const { billId, saleId } = await fullInvoice({ cash: "37.00" });
    const cancelId = await cancelSteak(billId);
    const { steak } = await steakOf(saleId, venue.cookie);
    const request = ask("dishes", "25.00", { lineIds: [steak.id], fromCancel: [cancelId] });
    const previewed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/transactions/${saleId}/give-back/preview`,
      request,
    );
    expect(previewed.status, JSON.stringify(previewed.json)).toBe(200);
    expect(previewed.json).toMatchObject({ needs: ["sale.rectify"] });
    const body = await fixture.giveBackBody(venue, venue.cookie, saleId, request, reasonId);
    const drawer = drawerCents();
    const refused = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/transactions/${saleId}/give-back`,
      body,
    );
    expect(refused.status, JSON.stringify(refused.json)).toBe(403);
    expect(refused.json).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "sale.rectify" },
    });
    expect(moneyOf(saleId)).toEqual([]);
    expect(correctivesOf(saleId)).toEqual([]);
    expect(drawerCents()).toBe(drawer);
    const approved = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/transactions/${saleId}/give-back`,
      { ...body, override: supervisor() },
    );
    expect(approved.status, JSON.stringify(approved.json)).toBe(200);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-2500)]);
  });
});

/** A still-charge cancel of the bill's Steak (its first line) with Refund ticked; its id. */
const cancelSteak = (billId: string) => fixture.refundableCancelFor(venue, billId, 1, voidReasonId);

describe("steaks given back from a full invoice's row of three", () => {
  /** A full invoice naming Harbour Foods for three steaks, filed as one row, paid in cash. */
  const threeSteaks = async () => {
    const billId = await tabWith(venue);
    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [{ menuItemId: venue.offerFor("Steak"), quantity: "3" }]),
    );
    await fixture.chooseFullInvoice(venue, billId);
    await payPart(billId, { cash: "75.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const read = await send(venue.app, adminCookie, "GET", `/api/transactions/${saleId}/give-back`);
    expect(read.status, JSON.stringify(read.json)).toBe(200);
    const { lines } = read.json as unknown as GiveBackView;
    expect(lines.map((line) => line.gross)).toEqual(["75.00"]);
    return { billId, saleId, steak: lines[0]! };
  };

  it("keeps three billed steaks on the next Refund after discounting one", async () => {
    const { saleId, steak } = await threeSteaks();
    const request = ask("dishes", "20.00", {
      lineIds: [steak.id],
      portionCounts: { [steak.id]: 1 },
    });
    const answer = await give(saleId, await giveBody(saleId, request));
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const read = await send(venue.app, adminCookie, "GET", `/api/transactions/${saleId}/give-back`);
    expect((read.json as unknown as GiveBackView).lines).toEqual([
      expect.objectContaining({
        quantity: "3.000",
        left: "55.00",
        credited: "20.00",
        portionAmounts: ["25.00", "25.00", "25.00"],
      }),
    ]);
  });

  /** The corrective's one line as the reprinted receipt and the emailed document carry it. */
  const printedCorrective = async (saleId: string) => {
    const [corrective] = venue.db.all<{ id: string }>(
      sql`select id from sales where corrects_sale_id = ${saleId} and not replaces_original`,
    );
    const receipt = await inTx(venue, (tx) =>
      readTransactionReceipt(venue.backend, tx, venue.cfg, corrective!.id),
    );
    const emailed = await inTx(venue, (tx) =>
      readReceiptEmailDocument(venue.backend, tx, venue.cfg, corrective!.id),
    );
    const shown = (result: typeof emailed.result) =>
      receiptFigures({ ...emailed, result }).sections.flatMap((section) =>
        section.kind === "filed"
          ? section.rows.map(({ units, item, unitPrice, amountExVat, kind, chargedWithVat }) => ({
              units,
              item,
              unitPrice,
              amountExVat,
              kind,
              chargedWithVat,
            }))
          : [],
      );
    return { receipt: shown(receipt), emailed: shown(emailed.result) };
  };
  /** Three steaks restated with one steak's 25.00 given back: a served dish stays on the bill with
   * its give-back as a discount under it, as a receipt's restatement prints it. */
  const restatedSteaks = (() => {
    const rows = [
      {
        units: "3",
        item: customerNameOf("Steak"),
        unitPrice: "22.73",
        amountExVat: "68.18",
        kind: "line",
        chargedWithVat: "75.00",
      },
      {
        units: "",
        item: "Descuento",
        unitPrice: undefined,
        amountExVat: "-22.73",
        kind: "discount",
        chargedWithVat: "-25.00",
      },
    ];
    return { receipt: rows, emailed: rows };
  })();

  it("reprints three steaks with a cancelled one's 25.00 discounted, even after replacing the original", async () => {
    const { billId, saleId, steak } = await threeSteaks();
    const cancelId = await cancelSteak(billId);
    const body = await giveBody(
      saleId,
      ask("dishes", "25.00", { lineIds: [steak.id], fromCancel: [cancelId] }),
    );
    const answer = await give(saleId, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-2500)]);
    expect(await printedCorrective(saleId)).toEqual(restatedSteaks);
    await inTx(venue, async (tx) => {
      await refusedByAeat(tx, saleId);
      const session = await loginWithPin(tx, {
        deviceId: venue.deviceId,
        personId: venue.adminId,
        pin: "1234",
      });
      await recordReplacement(tx, venue.backend, {
        origin: venue.cfg.origin,
        operationDescription: "Restaurant",
        nodeId: venue.cfg.nodeId,
        seriesId: brandSeriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, "full_corrective")),
        correctsSaleId: brandSaleId(saleId),
        authz: { sessionId: session.id },
        clock: venue.clock,
      });
    });
    expect(await printedCorrective(saleId)).toEqual(restatedSteaks);
  });

  it("shows one steak's share as a discount on the full invoice", async () => {
    const { saleId, steak } = await threeSteaks();
    const answer = await give(
      saleId,
      await giveBody(saleId, ask("dishes", "25.00", { lineIds: [steak.id] })),
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-2500)]);
    expect(await printedCorrective(saleId)).toEqual(restatedSteaks);
  });

  it("gives the cancelled steak back before discounting the remaining steaks", async () => {
    const { billId, saleId, steak } = await threeSteaks();
    const cancelId = await cancelSteak(billId);
    const picks = { lineIds: [steak.id] };
    const preview = await routePreview(saleId, ask("dishes", "75.00", picks));
    expect(preview.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "amount" },
    });
    const cancel = await giveBody(
      saleId,
      ask("dishes", "25.00", { ...picks, fromCancel: [cancelId] }),
    );
    expect((await give(saleId, cancel)).status).toBe(200);
    expect(await printedCorrective(saleId)).toEqual(restatedSteaks);
    const discount = await giveBody(saleId, ask("dishes", "50.00", picks));
    expect((await give(saleId, discount)).status).toBe(200);
    expect(correctivesOf(saleId)).toEqual(expect.arrayContaining([restatedR1(-2500), r1(-5000)]));
  });
});
