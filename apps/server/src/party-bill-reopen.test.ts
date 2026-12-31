import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { eq, inArray, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import {
  correctionTargetFor,
  earlierCorrectionTotalsOf,
  formatInvoiceNumber,
  latestVersionOf,
} from "@waitron/core";
import {
  invoiceSeries,
  sales,
  taxpayer,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { readPartyBillReopen } from "./party-bill-reopen.js";
import { newestDocumentsOf, newestOfTargetsQuery } from "./receipt-version.js";
import { discountRowsHeldOn } from "./testing/bill-discounts.js";
import { type Answer, inTx, seatedWith, send } from "./testing/bill-venue.js";
import {
  CANCEL_REASON,
  cancelItemHttp,
  COMP_BILL_REASON,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { replaceRefused } from "./testing/customer-fix.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { adminTillCookie, makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { adminSessionOf, fileCorrectiveOf } from "./testing/invoice-correction.js";
import { clockDayAfter, closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  dishesOf,
  payInCash,
  printed,
  reopenInPlace,
  revisionOf,
  serve,
  written,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      await offerProducts(tx, { zone: "tables" });
      // A full invoice names the issuer's domicile.
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
      adminCookie = await adminTillCookie(tx, venue);
    });
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    // A receipt can be emailed only from a department with an address to send it from.
    db.run(sql`update departments
      set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'receipts@example.test')`);
  },
});

type Party = { partyId: string; tabId: string };

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

/** The reopen fields of the bill as `GET /api/parties/:id/bills` answers them. */
async function readOf(party: Party, app: Hono = venue.app) {
  const read = await send(app, venue.cookie, "GET", `/api/parties/${party.partyId}/bills`);
  ok(read);
  const bill = (read.json as unknown as Record<string, unknown>[]).find(
    (row) => row.workingOrderId === party.tabId,
  )!;
  const { reopened, closedReceipt, reopenNeedsRectify } = bill;
  return { reopened, closedReceipt, reopenNeedsRectify };
}

/** The number and time of sale `saleId`, as a closed receipt names them. */
async function documentOf(saleId: string) {
  const [sale] = await inTx(venue, (tx) =>
    tx
      .select({ code: invoiceSeries.code, number: sales.invoiceNumber, at: sales.issuedAt })
      .from(sales)
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .where(eq(sales.id, saleId)),
  );
  return { number: formatInvoiceNumber(sale!.code, sale!.number), at: sale!.at };
}

async function ownSale(billId: string): Promise<string> {
  const [sale] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!.id;
}

async function correctionOf(saleId: string): Promise<string> {
  const [sale] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, saleId)),
  );
  return sale!.id;
}

/** Every row the bill's pricing for issue could write: the bill, its lines, its discounts, and
 * what any filing adds. */
async function storedOf(billId: string) {
  return inTx(venue, async (tx) => ({
    bill: await tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    lines: await tx
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId))
      .orderBy(workingOrderLines.id),
    discounts: await discountRowsHeldOn(tx, billId),
    written: written(venue),
  }));
}

async function printedBill(...names: string[]): Promise<Party> {
  return printed(venue, await seatedWith(venue, ...names));
}

async function reopen(billId: string) {
  ok(await reopenInPlace(venue, billId));
}

async function order(party: Party, name: string) {
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/parties/${party.partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, party.partyId),
      groups: [{ lines: [{ menuItemId: venue.offerFor(name), quantity: "1" }], release: "fire" }],
    }),
  );
}

async function tenPercentOff(billId: string) {
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue, billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      note: null,
      lineId: null,
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON)),
      action: "discount_percent",
      percentBp: 1000,
    }),
  );
}

async function close(billId: string, how: "print" | "email" | "unchanged", clock = venue.clock) {
  const app = venue.appWith({
    clock,
    ...(how === "email" && { invoiceEmailAvailable: () => Promise.resolve(true) }),
  });
  ok(
    await send(app, venue.cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
      how,
      expectedRevision: await billRevisionOf(venue, billId),
      ...(how === "email" ? { recipient: "guest@example.test", requestKey: randomUUID() } : {}),
    }),
  );
}

/** Cancels every dish on the reopened bill, as a supervisor. */
async function cancelEveryDish(billId: string) {
  seedUnserved(venue, billId);
  for (const dish of await dishesOf(venue, billId))
    ok(
      await cancelItemHttp(venue.db, venue.app, venue.supervisorTill, billId, dish.lineNo, "1", {
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
      }),
    );
}

/** Emails the bill's receipt, and the corrections filed for it, to the guest. */
async function emailToGuest(billId: string) {
  ok(
    await send(
      venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) }),
      venue.cookie,
      "POST",
      `/api/sales/${billId}/deliveries`,
      { medium: "email", recipient: "guest@example.test", requestKey: randomUUID() },
    ),
  );
}

/** A printed bill of a Torte reopened, an Octopus added and closed again with Print. */
async function closedWithOctopus(): Promise<Party> {
  const party = await printedBill(TORTE);
  await reopen(party.tabId);
  await order(party, "Octopus");
  await close(party.tabId, "print");
  return party;
}

/** The newest document filed for sale `saleId` worked out the long way, from core's own reads: the
 * last of its correction target's latest version and each correction filed after that version, in
 * the order the box wrote them, which `newestVersionFirst` follows where no box was taken over. */
async function newestTheLongWay(tx: Transaction, saleId: string) {
  const target = await correctionTargetFor(tx, brandSaleId(saleId));
  const version = await latestVersionOf(tx, target);
  const ids = [version, ...(await earlierCorrectionTotalsOf(tx, target)).map(({ id }) => id)];
  const filed = await tx
    .select({ id: sales.id, rowid: sql<number>`${sales}.rowid` })
    .from(sales)
    .where(inArray(sales.id, ids));
  const versionRow = filed.find(({ id }) => id === version)!.rowid;
  const after = filed.filter(({ rowid }) => rowid >= versionRow).sort((a, b) => a.rowid - b.rowid);
  return { target, newest: after.at(-1)!.id };
}

/** How many statements the venue database prepares for the bill read of `billIds`. */
async function statementsToRead(billIds: string[]): Promise<number> {
  return inTx(venue, async (tx) => {
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    try {
      await readPartyBillReopen(tx, venue.clock, billIds);
      return prepare.mock.calls.length;
    } finally {
      prepare.mockRestore();
    }
  });
}

/** Every SQL text handed to the venue database's `prepare` or `exec` while answering the party's bill read. */
async function statementsOfBillRead(party: Party): Promise<string[]> {
  const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
  const exec = vi.spyOn(DatabaseSync.prototype, "exec");
  try {
    await readOf(party);
    return [...prepare.mock.calls, ...exec.mock.calls].map(([text]) => String(text));
  } finally {
    prepare.mockRestore();
    exec.mockRestore();
  }
}

const writeVerbs = new Set(["insert", "update", "delete", "replace"]);

/** The session check (`resolveSession`, `till-session.ts`) runs in `withTransaction`, which clears the change log before every commit, reads included (`packages/db/src/tenancy.ts`). */
const changeLogDrain = "delete from change_log returning payload";

/** The first keyword of `text`'s main statement, after any leading comments and `with …` clause. */
function verbOf(text: string): string {
  const body = text.replace(/^(\s|--[^\n]*\n|\/\*[\s\S]*?\*\/)*/, "").toLowerCase();
  if (!/^with\b/.test(body)) return /^\w+/.exec(body)?.[0] ?? "";
  let depth = 0;
  for (const [token, verb] of body.matchAll(
    /[()]|\b(select|values|insert|update|delete|replace)\b/g,
  )) {
    if (token === "(") depth++;
    else if (token === ")") depth--;
    else if (depth === 0) return verb!;
  }
  return "";
}

describe("the till's bill read of a bill's reopening", () => {
  it("shows an open bill with no receipt as neither reopened nor closed", async () => {
    const party = await seatedWith(venue, TORTE);

    expect(await readOf(party)).toEqual({
      reopened: false,
      closedReceipt: undefined,
      reopenNeedsRectify: false,
    });
  });

  it("shows a printed bill never reopened with its receipt printed today", async () => {
    const party = await printedBill(TORTE);

    expect(await readOf(party)).toEqual({
      reopened: false,
      closedReceipt: {
        ...(await documentOf(await ownSale(party.tabId))),
        how: "printed",
        corrected: false,
      },
      reopenNeedsRectify: false,
    });
  });

  it("shows a bill whose receipt is from an earlier trading day as needing Issue corrective receipts to reopen", async () => {
    const party = await printedBill(TORTE);
    const later = venue.appAt(await clockDayAfter(venue, party.tabId));

    expect((await readOf(party, later)).reopenNeedsRectify).toBe(true);
  });

  it("shows a reopened bill with nothing changed since its receipt", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);

    expect(await readOf(party)).toEqual({
      reopened: true,
      closedReceipt: {
        ...(await documentOf(await ownSale(party.tabId))),
        how: "printed",
        corrected: false,
      },
      reopenNeedsRectify: false,
    });
  });

  it("shows a reopened bill with a dish added as reopened, writing nothing", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);
    await order(party, "Octopus");
    const before = await storedOf(party.tabId);

    expect(await readOf(party)).toMatchObject({ reopened: true });

    expect(await storedOf(party.tabId)).toEqual(before);
  });

  it("takes a discount given while reopened off the bill's total and outstanding, and lists it", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await reopen(party.tabId);
    await tenPercentOff(party.tabId);

    const read = await send(venue.app, venue.cookie, "GET", `/api/parties/${party.partyId}/bills`);
    ok(read);
    const bill = (read.json as unknown as Record<string, unknown>[]).find(
      (row) => row.workingOrderId === party.tabId,
    )!;
    expect(bill).toMatchObject({ total: "25.20", outstanding: "25.20" });
    expect(bill.discounts).toEqual([expect.objectContaining({ id: expect.any(String) })]);
  });

  it("shows a reopened bill given a discount as reopened, writing nothing", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await reopen(party.tabId);
    await tenPercentOff(party.tabId);
    const before = await storedOf(party.tabId);
    expect(before.discounts).not.toEqual([]);

    expect(await readOf(party)).toMatchObject({ reopened: true });

    expect(await storedOf(party.tabId)).toEqual(before);
  });

  it("reads a reopened bill given a discount with no savepoint, and no write statement but the change-log drain", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await reopen(party.tabId);
    await tenPercentOff(party.tabId);

    const statements = await statementsOfBillRead(party);

    expect(statements.filter((text) => /savepoint|release|rollback to/i.test(text))).toEqual([]);
    expect(
      statements.filter((text) => writeVerbs.has(verbOf(text)) && text.trim() !== changeLogDrain),
    ).toEqual([]);
  });

  it("tells a write statement from a read by its main statement, past a with clause", () => {
    expect(
      [
        `delete from "bill_discounts" where "id" = ?`,
        `insert into "adjustment_lines" ("id") values (?)`,
        "replace into working_order_lines values (?)",
        "insert or replace into t values (?)",
        "/* note */ update t set a = 1",
        "with x(a) as (select 1) insert into t select a from x",
        "with recursive f(a) as (select 1 union select a from f) select a from f",
        "with x as (select 1) values (1)",
      ].map(verbOf),
    ).toEqual(["delete", "insert", "replace", "insert", "update", "insert", "select", "values"]);
  });

  it("shows a bill closed again with a dish added as its printed corrected receipt", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "print");
    const corrective = await correctionOf(await ownSale(party.tabId));

    expect(await readOf(party)).toEqual({
      reopened: false,
      closedReceipt: { ...(await documentOf(corrective)), how: "printed", corrected: true },
      reopenNeedsRectify: false,
    });
  });

  it("shows a bill closed again by email as its emailed corrected receipt", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "email");
    const corrective = await correctionOf(await ownSale(party.tabId));

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(corrective)),
      how: "emailed",
      corrected: true,
    });
  });

  it("shows a bill closed again on a clock behind its receipt's time as its corrected receipt", async () => {
    const party = await printedBill(TORTE);
    const receipt = await documentOf(await ownSale(party.tabId));
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "print", clockAt(Date.parse(receipt.at) - 1000));
    const corrective = await documentOf(await correctionOf(await ownSale(party.tabId)));
    expect(corrective.at < receipt.at).toBe(true);

    expect((await readOf(party)).closedReceipt).toEqual({
      ...corrective,
      how: "printed",
      corrected: true,
    });
  });

  it("shows a bill closed again unchanged by email as its emailed receipt", async () => {
    const party = await printedBill(TORTE);
    // An email of a printed receipt follows only once its print is done.
    venue.db.run(sql`update print_jobs set status = 'done'`);
    await reopen(party.tabId);
    await close(party.tabId, "email");

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(await ownSale(party.tabId))),
      how: "emailed",
      corrected: false,
    });
  });

  it("shows a bill closed again unchanged by print, after a close that emailed its correction, as its emailed corrected receipt", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "email");
    await reopen(party.tabId);
    await close(party.tabId, "print");
    const corrective = await correctionOf(await ownSale(party.tabId));

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(corrective)),
      how: "emailed",
      corrected: true,
    });
  });

  it("shows a bill closed again with no changes, after a close that emailed its correction, as its emailed corrected receipt", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);
    await order(party, "Octopus");
    await close(party.tabId, "email");
    await reopen(party.tabId);
    await close(party.tabId, "unchanged");
    const corrective = await correctionOf(await ownSale(party.tabId));

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(corrective)),
      how: "emailed",
      corrected: true,
    });
  });

  it("shows a bill closed again unchanged by email, then corrected outside any close, as its printed correction", async () => {
    const party = await printedBill(TORTE);
    venue.db.run(sql`update print_jobs set status = 'done'`);
    await reopen(party.tabId);
    await close(party.tabId, "email");
    const corrective = await fileCorrectiveOf(
      venue,
      brandSaleId(await ownSale(party.tabId)),
      "1.00",
      await adminSessionOf(venue),
    );

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(corrective)),
      how: "printed",
      corrected: true,
    });
  });

  it("names each bill's newest document as core's own reads work it out, for every bill in one read", async () => {
    const never = await printedBill(TORTE);
    const corrected = await printedBill(TORTE);
    await fileCorrectiveOf(
      venue,
      brandSaleId(await ownSale(corrected.tabId)),
      "1.00",
      await adminSessionOf(venue),
    );
    const madeInvoice = await printedBill(TORTE);
    await payInCash(venue, madeInvoice.tabId, "18.00");
    const { invoiceSaleId } = await makeFullInvoice(
      venue.app,
      adminCookie,
      await ownSale(madeInvoice.tabId),
    );
    const invoiceCorrected = await printedBill(TORTE);
    await payInCash(venue, invoiceCorrected.tabId, "18.00");
    const madeAgain = await makeFullInvoice(
      venue.app,
      adminCookie,
      await ownSale(invoiceCorrected.tabId),
    );
    const invoiceCorrection = await fileCorrectiveOf(
      venue,
      brandSaleId(madeAgain.invoiceSaleId),
      "1.00",
      await adminSessionOf(venue),
    );
    const twice = await closedWithOctopus();
    await reopen(twice.tabId);
    await cancelEveryDish(twice.tabId);
    const stepped = await printedBill(TORTE);
    const receiptAt = (await documentOf(await ownSale(stepped.tabId))).at;
    await reopen(stepped.tabId);
    await order(stepped, "Octopus");
    await close(stepped.tabId, "print", clockAt(Date.parse(receiptAt) - 1000));
    const replaced = await printedBill(TORTE);
    await payInCash(venue, replaced.tabId, "18.00");
    const refused = await makeFullInvoice(venue.app, adminCookie, await ownSale(replaced.tabId));
    const replacement = await replaceRefused(venue, refused.invoiceSaleId);
    const replacedCorrected = await printedBill(TORTE);
    await payInCash(venue, replacedCorrected.tabId, "18.00");
    const refusedAgain = await makeFullInvoice(
      venue.app,
      adminCookie,
      await ownSale(replacedCorrected.tabId),
    );
    const replacementAgain = await replaceRefused(venue, refusedAgain.invoiceSaleId);
    const replacementCorrection = await fileCorrectiveOf(
      venue,
      brandSaleId(replacementAgain),
      "1.00",
      await adminSessionOf(venue),
    );
    const bills = [
      never,
      corrected,
      madeInvoice,
      invoiceCorrected,
      twice,
      stepped,
      replaced,
      replacedCorrected,
    ];
    const saleIds = await Promise.all(bills.map(({ tabId }) => ownSale(tabId)));

    const { batched, longWay } = await inTx(venue, async (tx) => ({
      batched: await newestDocumentsOf(tx, saleIds.map(brandSaleId)),
      longWay: await Promise.all(saleIds.map((id) => newestTheLongWay(tx, id))),
    }));

    expect(saleIds.map((id) => batched.get(brandSaleId(id)))).toEqual(longWay);
    expect(longWay[0]).toEqual({ target: saleIds[0], newest: saleIds[0] });
    expect(longWay[2]).toEqual({ target: invoiceSaleId, newest: invoiceSaleId });
    expect(longWay[3]).toEqual({ target: madeAgain.invoiceSaleId, newest: invoiceCorrection });
    expect(longWay[6]).toEqual({ target: replacement, newest: replacement });
    expect(longWay[7]).toEqual({ target: replacementAgain, newest: replacementCorrection });
    for (const index of [1, 4, 5]) expect(longWay[index]!.newest).not.toBe(saleIds[index]);
  });

  it("finds each bill's newest document through indexes, never reading every sale", async () => {
    const { rows } = await inTx(venue, async (tx) =>
      tx.execute<{ detail: string }>(
        sql`explain query plan ${newestOfTargetsQuery(tx, [randomUUID()]).getSQL()}`,
      ),
    );
    const details = rows.map(({ detail }) => detail);

    expect(details.filter((detail) => /^SCAN (?!CONSTANT ROW)/.test(detail))).toEqual([]);
    expect(details.join("\n")).toContain("sales_corrects_idx");
  });

  it("reads any number of corrected bills in the same statements", async () => {
    const bills: string[] = [];
    for (let i = 0; i < 8; i++) bills.push((await closedWithOctopus()).tabId);

    const counts = {
      one: await statementsToRead(bills.slice(0, 1)),
      four: await statementsToRead(bills.slice(0, 4)),
      eight: await statementsToRead(bills),
    };

    expect(counts).toEqual({ one: counts.one, four: counts.one, eight: counts.one });
  });

  it("shows a receipt never reopened, emailed to the guest, as its emailed receipt", async () => {
    const party = await printedBill(TORTE);
    venue.db.run(sql`update print_jobs set status = 'done'`);
    await emailToGuest(party.tabId);

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(await ownSale(party.tabId))),
      how: "emailed",
      corrected: false,
    });
  });

  it("shows a correction its close printed, then emailed to the guest, as its emailed correction", async () => {
    const party = await closedWithOctopus();
    venue.db.run(sql`update print_jobs set status = 'done'`);
    await emailToGuest(party.tabId);

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(await correctionOf(await ownSale(party.tabId)))),
      how: "emailed",
      corrected: true,
    });
  });

  it("shows a bill closed again by email whose email failed as its printed receipt", async () => {
    const party = await printedBill(TORTE);
    venue.db.run(sql`update print_jobs set status = 'done'`);
    await reopen(party.tabId);
    await close(party.tabId, "email");
    const receiptId = await ownSale(party.tabId);
    venue.db.run(sql`update invoice_deliveries set status = 'failed' where sale_id = ${receiptId}`);

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(receiptId)),
      how: "printed",
      corrected: false,
    });
  });

  it("shows a bill the day close issued as its filed receipt", async () => {
    const party = await seatedWith(venue, TORTE);
    ok(await serve(venue, party, party.tabId));
    await closeBillOnNextDay(venue, party.tabId);

    expect((await readOf(party)).closedReceipt).toEqual({
      ...(await documentOf(await ownSale(party.tabId))),
      how: "filed",
      corrected: false,
    });
  });
});
