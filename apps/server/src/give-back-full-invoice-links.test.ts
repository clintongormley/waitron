import { cancelItemForTest } from "./testing/cancel-line.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { taxpayer } from "@waitron/db";
import {
  createCategory,
  createExtraList,
  createProduct,
  writeProductModifiers,
} from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { correctiveRecordsOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { GiveBackRequest } from "./give-back-plan.js";
import type { GiveBackLine, GiveBackView } from "./give-back-read.js";
import { createTable } from "./testing/live-table.js";
import { expectRepeated } from "./testing/give-back-repeat.js";
import { openPartyTab } from "./testing/serve-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";

import { addTabRound } from "./testing/order-writer-fixture.js";
import { decimal, decimalToCents } from "@waitron/shared";
import * as fixture from "./testing/full-invoice-give-back.js";
import { ask, restatedR1, type Part } from "./testing/full-invoice-give-back.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import { loginWithPin } from "@waitron/identity";
import { DEVICE_COOKIE } from "./device-session.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { personHolding } from "./testing/session-holding.js";
import { SESSION_COOKIE } from "./till-session.js";

let venue: BillVenue;
let reasonId: string;

let adminCookie: string;
/** A Paella (€18.50) offering an Aioli (€3.00) from its extras list, and a Cheesecake (€6.50). */
let withExtra: {
  offers: ZoneOffers;
  paella: string;
  cheesecake: string;
  aioli: string;
  sauces: string;
};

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
      withExtra = await paellaWithAioli(tx);
    });
  },
});

async function paellaWithAioli(tx: Parameters<typeof createCategory>[0]) {
  const category = await createCategory(tx, { name: "Rice" });
  const product = (name: string, customer: string, unitPrice: string) =>
    createProduct(tx, {
      categoryId: category.id,
      name,
      customerName: { es: customer },
      kitchenName: name.toUpperCase(),
      pricingUnit: "each",
      unitPrice,
    });
  const paella = (await product("Paella", "Valencian paella", "18.50")).id;
  const cheesecake = (await product("Cheesecake", "House cheesecake", "6.50")).id;
  const aioli = (await product("Aioli", "Garlic mayonnaise", "3.00")).id;
  const sauces = (
    await createExtraList(
      tx,
      {
        name: "Sauces",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 1,
        active: true,
        items: [{ productId: aioli, maxQuantity: 1, preselected: false, price: "3.00" }],
      },
      "es-ES",
    )
  ).id;
  await writeProductModifiers(tx, paella, [{ kind: "extras", id: sauces }]);
  const offers = await offerProducts(tx, { zone: "tables", productIds: [paella, cheesecake] });
  return { offers, paella, cheesecake, aioli, sauces };
}

const supervisor = () => ({ personId: venue.adminId, pin: "1234" });

/** A full invoice for `dishes`, in order, paid in `parts`. */
async function fullInvoiceOf(dishes: string[], ...parts: Part[]) {
  const billId = await tabWith(venue, ...dishes);
  await fixture.chooseFullInvoice(venue, billId);
  for (const part of parts) await fixture.payPart(venue, billId, part);
  return { saleId: await fixture.saleOf(venue, billId) };
}

/** A full invoice for two Croquettes on one line (€20.00) and an Octopus (€20.00), paid in cash. */
async function croquettesOnOneLine() {
  const billId = await tabWith(venue);
  await inTx(venue, (tx) =>
    addTabRound(tx, venue.cfg, billId, [
      { menuItemId: venue.offerFor("Croquettes"), quantity: "2" },
      { menuItemId: venue.offerFor("Octopus"), quantity: "1" },
    ]),
  );
  await fixture.chooseFullInvoice(venue, billId);
  await fixture.payPart(venue, billId, { cash: "40.00" });
  return { saleId: await fixture.saleOf(venue, billId) };
}

async function readView(saleId: string, cookie = adminCookie): Promise<GiveBackView> {
  const read = await send(venue.app, cookie, "GET", `/api/transactions/${saleId}/give-back`);
  expect(read.status, JSON.stringify(read.json)).toBe(200);
  return read.json as unknown as GiveBackView;
}

/** The line filed at `gross`, as the window reads it. */
async function lineOf(saleId: string, gross: string): Promise<GiveBackLine> {
  return (await readView(saleId)).lines.find((line) => line.gross === gross)!;
}

async function press(saleId: string, request: GiveBackRequest) {
  const body = await fixture.giveBackBody(venue, adminCookie, saleId, request, reasonId);
  const answer = await send(
    venue.app,
    adminCookie,
    "POST",
    `/api/transactions/${saleId}/give-back`,
    body,
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return {
    expected: body.expected,
    answer,
    correctionId: (answer.json as { parts: { correctionId?: string }[] }).parts.find(
      (part) => part.correctionId !== undefined,
    )?.correctionId,
  };
}

const tick = (line: GiveBackLine, amount: string) => ask("dishes", amount, { lineIds: [line.id] });

function refundsOf(saleId: string) {
  return venue.db.all(sql`
    select t.method, r.applied_amount as refund
    from refunds r join tenders t on t.id = r.tender_id
    where r.sale_id = ${saleId}
    order by r.created_at, r.id`);
}

const readerOf = (saleId: string) =>
  venue.db.all<{ id: string }>(
    sql`select id from tenders where sale_id = ${saleId} and method = 'card'`,
  )[0]!.id;

function readerLeg(saleId: string, correctionId: string, amount: string, submissionId: string) {
  return send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/refunds`, {
    submissionId,
    tenderId: readerOf(saleId),
    appliedAmount: amount,
    tipAmount: "0.00",
    reason: "Goodwill",
    invoiceCorrectionId: correctionId,
    override: supervisor(),
  });
}

const correctivesOf = (saleId: string) => correctiveRecordsOf(venue.db, saleId);

/** AEAT refuses the sale's filing, and Close still refuses to end its open give-back unrecorded:
 * the corrective can still be filed. */
async function refusedStaysOpen(saleId: string, correctionId: string) {
  await inTx(venue, (tx) => refusedByAeat(tx, saleId));
  expect(
    await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/invoice-corrections/${correctionId}/close`,
      {},
    ),
  ).toEqual({
    status: 409,
    json: { code: "invoice_correction.still_correctable", params: { correctionId } },
  });
  expect(correctivesOf(saleId)).toEqual([]);
}

describe("full invoice corrections by dish", () => {
  it("keeps a goodwill correction independent of a kitchen cancellation", async () => {
    const billId = await tabWith(venue, TORTE, "Octopus");
    await fixture.chooseFullInvoice(venue, billId);
    await fixture.payPart(venue, billId, { cash: "38.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const cancellation = await inTx(venue, (tx) =>
      cancelItemForTest(tx, venue.cfg, billId, 1, "1", venue.adminId, undefined, {
        outcome: "keep_charge",
        reasonId,
      }),
    );
    expect(cancellation).not.toHaveProperty("refundLinks");
    expect(
      venue.db.all(
        sql`select charge_kept, reason_id from adjustments where working_order_id = ${billId} and action = 'cancel'`,
      ),
    ).toEqual([{ charge_kept: 1, reason_id: reasonId }]);
    await press(saleId, ask("goodwill", "19.00"));
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1900)]);
    expect(refundsOf(saleId)).toEqual([{ method: "cash", refund: 1900 }]);
    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "9.00", credited: "9.00" });
    expect(await lineOf(saleId, "20.00")).toMatchObject({ left: "10.00", credited: "10.00" });
  });

  it("shares goodwill across both dishes", async () => {
    const { saleId } = await fullInvoiceOf([TORTE, "Octopus"], { cash: "38.00" });

    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "18.00" });
    const { expected } = await press(saleId, ask("goodwill", "19.00"));
    expect(expected).toEqual([{ kind: "correction", amount: "19.00", way: "cash", lineIds: [] }]);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1900)]);
    expect(refundsOf(saleId)).toEqual([{ method: "cash", refund: 1900 }]);
    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "9.00", credited: "9.00" });
  });

  it("corrects the full dish when cash goes back against a card", async () => {
    const { saleId } = await fullInvoiceOf([TORTE, "Octopus"], { reader: "38.00" });

    const card = readerOf(saleId);
    const request = {
      ...tick(await lineOf(saleId, "18.00"), "18.00"),
      way: card,
      cashInstead: true as const,
    };
    const body = await fixture.giveBackBody(venue, adminCookie, saleId, request, reasonId);
    expect(
      await send(venue.app, adminCookie, "POST", `/api/transactions/${saleId}/give-back`, {
        ...body,
        override: supervisor(),
      }),
    ).toMatchObject({ status: 200, json: { parts: [{ kind: "correction", state: "completed" }] } });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1800)]);
    expect(refundsOf(saleId)).toEqual([{ method: "card", refund: 1800 }]);
    expect(
      venue.db.all(sql`select tender_id, method from refunds where sale_id = ${saleId}`),
    ).toEqual([{ tender_id: card, method: "cash" }]);
  });

  it("credits goodwill then two partial refunds on a shared line", async () => {
    const { saleId } = await croquettesOnOneLine();

    await press(saleId, ask("goodwill", "10.00"));
    expect(refundsOf(saleId)).toEqual([{ method: "cash", refund: 1000 }]);
    expect(await lineOf(saleId, "20.00")).toMatchObject({ left: "15.00", credited: "5.00" });
    const dish = await lineOf(saleId, "20.00");
    await press(saleId, tick(dish, "5.00"));
    expect(refundsOf(saleId)).toEqual([
      { method: "cash", refund: 1000 },
      { method: "cash", refund: 500 },
    ]);
    await press(saleId, tick(dish, "5.00"));
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1000), restatedR1(-500), restatedR1(-500)]);
    expect(await lineOf(saleId, "20.00")).toMatchObject({ left: "5.00", credited: "15.00" });
  });

  it("refunds one croquette and the octopus once across a retry", async () => {
    const { saleId } = await croquettesOnOneLine();

    const lineIds = (await readView(saleId)).lines.map(({ id }) => id);
    const body = await fixture.giveBackBody(
      venue,
      adminCookie,
      saleId,
      ask("dishes", "30.00", { lineIds, portionCounts: { [lineIds[0]!]: 1, [lineIds[1]!]: 1 } }),
      reasonId,
    );
    const [approved] = body.expected;
    if (approved?.kind !== "correction" || approved.allocation === undefined)
      throw new Error("Expected a correction with an allocation");
    const path = `/api/transactions/${saleId}/give-back`;
    const retry = { ...body, allocation: approved.allocation };
    const answer = await send(venue.app, adminCookie, "POST", path, body);
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    expectRepeated(await send(venue.app, adminCookie, "POST", path, retry), answer);
    expect(
      await send(venue.app, adminCookie, "POST", path, {
        ...body,
        lineIds: lineIds.slice(0, 1),
        portionCounts: { [lineIds[0]!]: 1 },
      }),
    ).toMatchObject({ status: 409, json: { code: "submission.id_reused" } });
    expect(refundsOf(saleId)).toEqual([{ method: "cash", refund: 3000 }]);
    expect((await readView(saleId)).lines.map(({ left, credited }) => [left, credited])).toEqual([
      ["10.00", "10.00"],
      ["0.00", "20.00"],
    ]);
  });

  it("refunds only the balance left after goodwill", async () => {
    const { saleId } = await fullInvoiceOf([TORTE, "Octopus"], { cash: "38.00" });
    await press(saleId, ask("goodwill", "19.00"));

    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "9.00", credited: "9.00" });
    await press(saleId, tick(await lineOf(saleId, "18.00"), "9.00"));
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1900), restatedR1(-900)]);
    expect(refundsOf(saleId)).toEqual([
      { method: "cash", refund: 1900 },
      { method: "cash", refund: 900 },
    ]);
    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "0.00", credited: "18.00" });
  });
});

describe("a correction over two payments", () => {
  /** A full invoice for a Torte and an Octopus paid €10.00 in cash and €28.00 on the reader, its
   * Torte ticked: the cash leg is back and €8.00 is left for the reader. */
  async function cashLegBack() {
    const { saleId } = await fullInvoiceOf(
      [TORTE, "Octopus"],
      { cash: "10.00" },
      { reader: "28.00" },
    );

    const { correctionId, answer } = await press(
      saleId,
      tick(await lineOf(saleId, "18.00"), "18.00"),
    );
    expect(answer.json).toMatchObject({ underWay: { moneyBack: "10.00", left: "8.00" } });
    return { saleId, correctionId: correctionId! };
  }

  /** A full invoice (or a receipt) for a Torte and an Octopus paid €10.00 on the reader and €28.00
   * in cash, with €19.00 of goodwill given back from the reader: €10.00 is back and €9.00 is left
   * for the cash. */
  async function readerLegBack(full: boolean) {
    const billId = await tabWith(venue, TORTE, "Octopus");
    if (full) await fixture.chooseFullInvoice(venue, billId);
    await fixture.payPart(venue, billId, { reader: "10.00" });
    await fixture.payPart(venue, billId, { cash: "28.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const { correctionId, answer } = await press(
      saleId,
      ask("goodwill", "19.00", { way: readerOf(saleId) }),
    );
    expect(answer.json).toMatchObject({ underWay: { moneyBack: "10.00", left: "9.00" } });
    return { saleId, correctionId: correctionId! };
  }

  const cashLeg = (correctionId: string, amount: string) =>
    send(venue.app, adminCookie, "POST", `/api/invoice-corrections/${correctionId}/cash`, {
      submissionId: randomUUID(),
      amount,
    });

  function recordsNeedChecking() {
    const unsound = vi.spyOn(venue.backend, "checkIntegrity").mockResolvedValue({
      ok: false,
      checked: 1,
      issues: [{ code: "predecessor-hash-mismatch", params: {} }],
    } as Awaited<ReturnType<typeof venue.backend.checkIntegrity>>);
    onTestFinished(() => unsound.mockRestore());
  }

  const refundCountOf = (saleId: string) =>
    venue.db.all<{ n: number }>(
      sql`select count(*) as n from refunds where sale_id = ${saleId}`,
    )[0]!.n;

  it("blocks a second till until the card completes the cash refund", async () => {
    const { saleId, correctionId } = await cashLegBack();

    expect(correctivesOf(saleId)).toEqual([]);
    expect(refundsOf(saleId)).toEqual([{ method: "cash", refund: 1000 }]);
    const second = await readView(saleId, venue.cookie2);
    expect(second.lines.find((line) => line.gross === "18.00")).toMatchObject({
      available: false,
      reason: { code: "invoice_correction.already_open" },
    });
    expect(second.choices).toMatchObject({
      dishes: { available: false, reason: { code: "invoice_correction.already_open" } },
      goodwill: { available: false, reason: { code: "invoice_correction.already_open" } },
    });
    const submissionId = randomUUID();
    const leg = await readerLeg(saleId, correctionId, "8.00", submissionId);
    expect(leg).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1800)]);
    expect(refundsOf(saleId)).toEqual([
      { method: "cash", refund: 1000 },
      { method: "card", refund: 800 },
    ]);

    const clerk = await personHolding(venue.db, [], { pinHash: fixturePinHash("4826") });
    const session = await inTx(venue, (tx) =>
      loginWithPin(tx, { deviceId: venue.deviceId, personId: clerk, pin: "4826" }),
    );
    const proof = venue.cookie.split("; ").find((part) => part.startsWith(`${DEVICE_COOKIE}=`));
    const resent = await send(
      venue.app,
      `${SESSION_COOKIE}=${session.token}; ${proof}`,
      "POST",
      `/api/transactions/${saleId}/refunds`,
      {
        submissionId,
        tenderId: readerOf(saleId),
        appliedAmount: "8.00",
        tipAmount: "0.00",
        reason: "Goodwill",
        invoiceCorrectionId: correctionId,
      },
    );
    expect(resent).toMatchObject({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
  });

  it("Stop here files only the cash and keeps the remaining credit available when sending waits", async () => {
    const { saleId, correctionId } = await cashLegBack();
    const fileNow = (await readView(saleId)).underWay!.fileNow as { vatBreakdown: unknown };
    const stop = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/invoice-corrections/${correctionId}/file`,
      { expectedSplit: fileNow.vatBreakdown },
    );
    expect(stop.status, JSON.stringify(stop.json)).toBe(200);
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1000)]);
    expect(refundsOf(saleId)).toEqual([{ method: "cash", refund: 1000 }]);
    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "8.00", credited: "10.00" });
  });

  it("splits goodwill across dishes after the reader completes the refund", async () => {
    const { saleId } = await fullInvoiceOf(
      [TORTE, "Octopus"],
      { cash: "10.00" },
      { reader: "28.00" },
    );
    const { correctionId } = await press(saleId, ask("goodwill", "19.00"));

    const leg = await readerLeg(saleId, correctionId!, "9.00", randomUUID());
    expect(leg).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1900)]);

    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "9.00", credited: "9.00" });
  });

  it("while the box's records need checking, sends no fresh leg and files nothing", async () => {
    const { saleId, correctionId } = await cashLegBack();
    recordsNeedChecking();
    const sends = venue.card.refundCalls.length;
    const refunds = refundCountOf(saleId);
    expect(await readerLeg(saleId, correctionId, "8.00", randomUUID())).toEqual({
      status: 409,
      json: { code: "invoice_correction.chain_unsound", params: { saleId } },
    });
    expect(venue.card.refundCalls.length).toBe(sends);
    expect(refundCountOf(saleId)).toBe(refunds);
    expect(correctivesOf(saleId)).toEqual([]);
  });

  it("while the box's records need checking, the money under way waits for them on a full invoice", async () => {
    const { saleId } = await cashLegBack();
    expect((await readView(saleId)).underWay!.fileNow).toMatchObject({ gross: "10.00" });
    recordsNeedChecking();
    expect((await readView(saleId)).underWay!.fileNow).toEqual({
      refusal: "invoice_correction.chain_unsound",
      closable: false,
    });
  });

  it("on a receipt, the money under way still answers what it would file while the box's records need checking", async () => {
    const { saleId } = await readerLegBack(false);
    recordsNeedChecking();
    expect((await readView(saleId)).underWay!.fileNow).toMatchObject({ gross: "10.00" });
  });

  it("while the box's records need checking, still answers a resend of a leg already sent", async () => {
    const { saleId, correctionId } = await cashLegBack();
    const lost = randomUUID();
    venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "network" } });
    expect(await readerLeg(saleId, correctionId, "8.00", lost)).toMatchObject({
      status: 200,
      json: { state: "pending" },
    });
    recordsNeedChecking();
    const refunds = refundCountOf(saleId);
    const resent = await readerLeg(saleId, correctionId, "8.00", lost);
    expect(resent.status, JSON.stringify(resent.json)).toBe(200);
    expect(refundCountOf(saleId)).toBe(refunds);
  });

  it("while the box's records need checking, gives no fresh cash leg on a full invoice", async () => {
    const { saleId, correctionId } = await readerLegBack(true);
    recordsNeedChecking();
    const refunds = refundCountOf(saleId);
    expect(await cashLeg(correctionId, "4.00")).toEqual({
      status: 409,
      json: { code: "invoice_correction.chain_unsound", params: { saleId } },
    });
    expect(refundCountOf(saleId)).toBe(refunds);
  });

  it("on a receipt, a fresh cash leg still goes back while the box's records need checking", async () => {
    const { saleId, correctionId } = await readerLegBack(false);
    recordsNeedChecking();
    const refunds = refundCountOf(saleId);
    const leg = await cashLeg(correctionId, "4.00");
    expect(leg.status, JSON.stringify(leg.json)).toBe(200);
    expect(refundCountOf(saleId)).toBe(refunds + 1);
  });

  it("after AEAT refusal, Close keeps the correction open and the last payment files one R1", async () => {
    const { saleId, correctionId } = await cashLegBack();
    await refusedStaysOpen(saleId, correctionId);
    const leg = await readerLeg(saleId, correctionId, "8.00", randomUUID());
    expect(leg).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1800)]);
    expect(refundsOf(saleId)).toEqual([
      { method: "cash", refund: 1000 },
      { method: "card", refund: 800 },
    ]);
    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "0.00", credited: "18.00" });
  });
});

describe("how a correction credits each dish", () => {
  /** A full invoice for a Paella with an Aioli (€21.50) and a Cheesecake (€6.50), paid in cash. */
  async function paellaWithAioliInvoice() {
    const billId = await inTx(venue, async (tx) => {
      const table = await createTable(tx, {
        label: `A-${randomUUID().slice(0, 8)}`,
        zoneId: withExtra.offers.zoneId,
      });
      const opened = await openPartyTab(tx, venue.cfg, { tableId: table.id });
      await placeGroups(tx, venue.cfg, opened.partyId, {
        groups: [
          {
            lines: [
              {
                menuItemId: withExtra.offers.offerFor(withExtra.paella),
                quantity: "1",
                extras: [
                  {
                    listId: withExtra.sauces,
                    picks: [{ productId: withExtra.aioli, quantity: 1 }],
                  },
                ],
              },
              { menuItemId: withExtra.offers.offerFor(withExtra.cheesecake), quantity: "1" },
            ],
            release: "hold",
          },
        ],
        operatorId: venue.operatorId,
        billId: opened.tabId,
      });
      return opened.tabId;
    });
    await fixture.chooseFullInvoice(venue, billId);
    await fixture.payPart(venue, billId, { cash: "28.00" });
    return fixture.saleOf(venue, billId);
  }

  it("includes the priced extra in the dish’s goodwill share", async () => {
    const saleId = await paellaWithAioliInvoice();

    await press(saleId, ask("goodwill", "14.00"));
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1400)]);
    expect(refundsOf(saleId)).toEqual([{ method: "cash", refund: 1400 }]);
    const dish = await lineOf(saleId, "18.50");
    const extra = await lineOf(saleId, "3.00");
    expect(extra).toMatchObject({ left: "1.50", credited: "1.50" });
    for (const field of ["left", "credited"] as const) {
      expect(decimalToCents(decimal(dish[field]!)) + decimalToCents(decimal(extra[field]!))).toBe(
        1075,
      );
    }
  });

  it("after AEAT refusal, refunding the octopus leaves the Torte untouched", async () => {
    const { saleId } = await fullInvoiceOf(
      [TORTE, "Octopus"],
      { cash: "10.00" },
      { reader: "28.00" },
    );

    const octopus = await lineOf(saleId, "20.00");
    const { correctionId } = await press(saleId, ask("dishes", "20.00", { lineIds: [octopus.id] }));
    await refusedStaysOpen(saleId, correctionId!);
    const leg = await readerLeg(saleId, correctionId!, "10.00", randomUUID());
    expect(leg).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-2000)]);

    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "18.00" });
  });

  it("after AEAT refusal, the last payment files the goodwill shares", async () => {
    const { saleId } = await fullInvoiceOf(
      [TORTE, "Octopus"],
      { cash: "10.00" },
      { reader: "28.00" },
    );

    const { correctionId } = await press(saleId, ask("goodwill", "19.00"));
    await refusedStaysOpen(saleId, correctionId!);
    const leg = await readerLeg(saleId, correctionId!, "9.00", randomUUID());
    expect(leg).toMatchObject({ status: 200, json: { state: "completed" } });
    expect(correctivesOf(saleId)).toEqual([restatedR1(-1900)]);
    expect(refundsOf(saleId)).toEqual([
      { method: "cash", refund: 1000 },
      { method: "card", refund: 900 },
    ]);

    expect(await lineOf(saleId, "18.00")).toMatchObject({ left: "9.00", credited: "9.00" });
  });

  it("closes a voided receipt without filing a correction between payments", async () => {
    const billId = await tabWith(venue, TORTE, "Octopus");
    await fixture.payPart(venue, billId, { cash: "10.00" });
    await fixture.payPart(venue, billId, { reader: "28.00" });
    const saleId = await fixture.saleOf(venue, billId);
    const { correctionId } = await press(saleId, ask("goodwill", "19.00"));

    // A voided receipt: a refusal Finish ends a receipt's give-back over.
    const spy = vi
      .spyOn(venue.backend, "correctionAdmissionFor")
      .mockResolvedValue({ eligible: false, reason: "voided" } as never);
    onTestFinished(() => spy.mockRestore());
    const finished = await send(
      venue.app,
      adminCookie,
      "POST",
      `/api/invoice-corrections/${correctionId}/close`,
      {},
    );
    expect(finished.status, JSON.stringify(finished.json)).toBe(200);
    expect(finished.json).toMatchObject({ state: "closed", correctiveSaleId: null });
    expect(correctivesOf(saleId)).toEqual([]);
  });
});
