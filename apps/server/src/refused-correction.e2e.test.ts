import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  currentIncidentsOf,
  markIncidentHandled,
  recordCorrection,
  recordIncident,
} from "@waitron/core";
import { incidents, readLiveSeriesIdTx, readVenueClock, sales, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_ALERTS } from "@waitron/fiscal-verifactu";
import type { VerifactuBackend } from "@waitron/fiscal-verifactu/src/backend.js";
import { DEFAULT_SKIP_RETRY_MS, drain } from "@waitron/fiscal-verifactu/src/drain.js";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { putRightFor } from "@waitron/fiscal-verifactu/src/put-right.js";
import { mountRecordRemedies } from "@waitron/fiscal-verifactu/src/record-remedy-routes.js";
import { repeatRemedy } from "@waitron/fiscal-verifactu/src/refused-correction.js";
import { verifactuRecords } from "@waitron/fiscal-verifactu/src/schema/verifactu-records.js";
import { chainHeads } from "@waitron/fiscal-verifactu/test/drain-fixtures.js";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { remedyRequestBody } from "@waitron/fiscal-verifactu/test/remedy-request.js";
import { refusedCaseOf } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { registerModulePermissions } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError, decimal, jobOrigin, saleId as brandSaleId, seriesId } from "@waitron/shared";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { createAlertRegistry, readHandledAlerts, readOpenAlerts } from "./alerts.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { readOpenEmailedIncidents } from "./box-alert-email.js";
import { createJobRunner } from "./job-runner.js";
import { outstandingBills } from "./overpaid-bills.js";
import { refusedCorrectionJob } from "./refused-correction-job.js";
import { replacementDelivery } from "./replacement-delivery.js";
import { gateSeatOnStartClock } from "./start-clock-gate.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { correctCustomer } from "./testing/customer-fix.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { addDish, seatedWithOneHeld } from "./testing/added-dish.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { closedByBox } from "./testing/day-close-reopened-steps.js";
import * as gb from "./testing/full-invoice-give-back.js";
import { adminSessionOf, fileCorrectiveOf } from "./testing/invoice-correction.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { payForSaladAlone } from "./testing/pay-for-salad.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

let venue: OrderVenue;
let sessionId: string;
let adminTill: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    registerModulePermissions(FISCAL_PERMISSIONS);
    venue = await provisionOrderVenue(db, { printReceipts: true });
    sessionId = await adminSessionOf(venue);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      await setFreshManagementSignIn(tx, venue.adminDashboard);
      await gb.setReceiptContact(tx, "dining@example.test");
      adminTill = await gb.adminTillCookie(tx, venue);
    });
  },
});

/** Steak 25.00 and House salad 12.00, both at 10 %, printed: a receipt, or a full invoice; paid in
 * cash unless `unpaid`. */
async function printedBill(full: boolean, unpaid = false) {
  const party = await seatedWith(venue, "Steak", "House salad");
  if (full) await gb.chooseFullInvoice(venue, party.tabId);
  await fixture.printed(venue, party);
  if (!unpaid) await fixture.payInCash(venue, party.tabId, "37.00");
  return { ...party, id: brandSaleId(await gb.saleOf(venue, party.tabId)), full };
}

type Change = (bill: Awaited<ReturnType<typeof printedBill>>) => Promise<unknown>;
const back =
  (gross: string): Change =>
  ({ id }) =>
    fileCorrectiveOf(venue, id, gross, sessionId);

const payForSalad: Change = (bill) => payForSaladAlone(venue, bill);

/** Changes the bill by `lines`, each its base and total at 10 %, naming none of its dishes. */
const change =
  (total: string, base: string, tax: string, lines = [[base, total]]): Change =>
  ({ id, full }) =>
    inTx(venue, async (tx) => {
      const purpose = full ? "full_corrective" : "corrective";
      return recordCorrection(tx, venue.backend, {
        operationDescription: "Restaurant service",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: seriesId(await readLiveSeriesIdTx(tx, venue.cfg.nodeId, purpose)),
        correctsSaleId: id,
        ...(full && { fullInvoice: true as const, reason: "other" as const }),
        total,
        lines: lines.map(([lineTotal, lineGross], index) => ({
          lineNo: index + 1,
          name: "Change",
          descriptions: { [venue.cfg.locale]: "Change" },
          quantity: lineTotal!.startsWith("-") ? "-1" : "1",
          unitPrice: lineTotal!.replace("-", ""),
          vatRate: "10.00",
          lineTotal: lineTotal!,
          lineGross: lineGross!,
        })),
        partialVatBreakdown: [{ rate: decimal("10.00"), base: decimal(base), tax: decimal(tax) }],
        clock: venue.clock,
        authz: { sessionId },
      });
    });

const moveToAnotherCustomer: Change = async ({ id }) => {
  const path = `/api/transactions/${id}/customer-change`;
  const moved = await gb.pressChange(venue.app, adminTill, path, {
    submissionId: randomUUID(),
    recipient: {
      taxId: "B65410011",
      legalName: "Another Company",
      address: "9 New Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    },
  });
  expect(moved.status, JSON.stringify(moved.json)).toBe(200);
};

/** Later at every filing pass: a pass waits out the last one's reply. */
let at = Date.now();

/** The sales a test sent again: only these may have several filed records. */
const resent = new Set<string>();

/** A stand-in for AEAT, told which invoices to refuse as dated in the future. */
function standIn() {
  const aeat = createFakeAeat({ tiempoEsperaInicial: 1 });
  const client = aeat.client();
  const submit = vi.spyOn(client, "submit");
  const filed = (saleId: string) => {
    const record = records.filedInvoiceOf(venue.db, saleId, resent.has(saleId));
    return { ...record, key: `${record.issuerTaxId}|${record.number}|${record.issuedOn}` };
  };
  return {
    submit,
    async file(...refused: string[]) {
      for (const saleId of refused) aeat.reject(filed(saleId).key, 1112, "");
      at += 120_000;
      aeat.setServerNow(new Date(at));
      const seat = { db: venue.db, environment: "preproduction" as const };
      const resolveClient = () => Promise.resolve(client);
      const deps = { ...seat, skipRetryMs: DEFAULT_SKIP_RETRY_MS, resolveClient };
      await drain(deps, new Date(at));
    },
    /** The total of what it accepted, less what each record says it replaces. */
    async holds() {
      const held = aeat.stored().map(({ key }) => key);
      const issued = await venue.db.select({ id: sales.id }).from(sales);
      const cents = issued
        .map(({ id }) => filed(id))
        .filter(({ key }) => held.includes(key))
        .flatMap(({ total, rectifiedAmount: off }) => [
          total,
          `-${off?.base ?? 0}`,
          `-${off?.vat ?? 0}`,
        ])
        .reduce((sum, amount) => sum + Math.round(Number(amount) * 100), 0);
      return (cents / 100).toFixed(2);
    },
  };
}

/** Presses Send for the refused `saleId`, signed in to the dashboard as `cookie`, on a box that can
 * send email when `emails`. */
async function askToSend(
  saleId: string,
  kind: string,
  emails: boolean,
  cookie: string,
  facts?: { description: string },
) {
  const app = new Hono();
  const invoiceEmailAvailable = () => Promise.resolve(emails);
  mountRecordRemedies(
    app,
    {
      db: venue.db,
      recordGeneration: {
        nodeId: venue.cfg.nodeId,
        environment: "preproduction",
        clock: venue.clock,
        requireClockConfirmed: () => {},
        requireWritable: () => {},
      },
      replacementDelivery: replacementDelivery(
        { backend: venue.backend, invoiceEmailAvailable },
        venue.cfg,
      ),
    },
    () => {},
  );
  const [record] = venue.db.all<{ id: string }>(
    sql`select id from verifactu_records where sale_id = ${saleId}`,
  );
  const ids = { caseRecordId: record!.id, recordId: record!.id, actionKey: randomUUID() };
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
  const path = "/management-api/fiscal-records/remedy";
  return send(app, cookie, "POST", path, {
    ...remedyRequestBody({ kind, ...ids, reason: "AEAT refused it for a future date", facts }),
    ...(kind === "replacement-invoice" && { operationDate: today }),
  });
}

/** Presses Send as the administrator, and it is issued. */
async function press(saleId: string, kind = "repeat-correction", emails = false) {
  const answer = await askToSend(saleId, kind, emails, venue.adminDashboard);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json as { saleId: string; sent: "email" | "print" | null };
}

const newestCorrection = () =>
  venue.db.all<{ id: string }>(
    sql`select id from sales where corrects_sale_id is not null order by rowid desc limit 1`,
  )[0]!.id;

/** What the paper of `saleId` says was paid and is still owed. */
async function paidOn(saleId: string) {
  const { tender, payments, owed } = await inTx(venue, (tx) =>
    readTransactionReceipt(venue.backend, tx, venue.cfg, saleId),
  );
  return { tender, payments, owed };
}

interface Story {
  name: string;
  only?: "receipt" | "full invoice";
  /** The change whose correction AEAT refuses. */
  refused: Change;
  /** AEAT refuses the bill too, and this is put right first. */
  billToo?: "bill first" | "correction first";
  /** Refused a second time. */
  twice?: true;
  /** What AEAT accepts between the refusal and Send. */
  then?: Change;
  /** What AEAT holds before Send and after it. */
  held: [string, string];
  /** Filed by substitution ("S") or by differences ("I"). */
  how: "S" | "I";
  /** Given back afterwards, and what AEAT holds then. */
  later?: [string, string][];
  customer?: string;
}

const PAID = { name: "the House salad paid for alone", refused: payForSalad };
const TEN = { name: "10.00 back", refused: back("10.00") };
const ALL = { name: "everything back", refused: back("37.00") };
const REST: [string, string][] = [
  ["2.00", "25.00"],
  ["25.00", "0.00"],
];

const STORIES: Story[] = [
  { ...PAID, held: ["49.00", "37.00"], how: "S" },
  {
    name: "the House salad paid for alone, then the rest paid",
    refused: payForSalad,
    then: ({ tabId }) => fixture.payInCash(venue, tabId, "25.00"),
    held: ["49.00", "37.00"],
    how: "S",
  },
  { ...PAID, billToo: "bill first", held: ["12.00", "37.00"], how: "I" },
  { ...PAID, billToo: "correction first", held: ["12.00", "37.00"], how: "S" },
  { ...TEN, held: ["37.00", "27.00"], how: "S", later: REST },
  { ...TEN, billToo: "bill first", held: ["0.00", "27.00"], how: "I", later: REST },
  { ...TEN, billToo: "correction first", held: ["0.00", "27.00"], how: "S", later: REST },
  { ...TEN, twice: true, held: ["37.00", "27.00"], how: "S" },
  { ...ALL, held: ["37.00", "0.00"], how: "I" },
  { ...ALL, billToo: "bill first", held: ["0.00", "0.00"], how: "I" },
  { ...ALL, billToo: "correction first", held: ["0.00", "0.00"], how: "I" },
  {
    name: "10.00 back, then 5.00 more",
    refused: back("10.00"),
    then: back("5.00"),
    held: ["32.00", "22.00"],
    how: "S",
    later: [["2.00", "20.00"]],
  },
  {
    name: "10.00 back, then made a full invoice",
    only: "receipt",
    refused: back("10.00"),
    then: ({ id }) => gb.makeFullInvoice(venue.app, adminTill, id),
    held: ["37.00", "27.00"],
    how: "I",
  },
  {
    name: "moved to another customer",
    only: "full invoice",
    refused: moveToAnotherCustomer,
    held: ["74.00", "37.00"],
    how: "I",
  },
  {
    name: "only the customer's details corrected",
    only: "full invoice",
    refused: ({ id }) =>
      correctCustomer(
        venue,
        id,
        { taxId: gb.CUSTOMER_TAX_ID, legalName: "Harbour Foods Ltd", countryCode: "ES" },
        "4 Quay Street, 28013 Madrid, Madrid",
      ),
    held: ["37.00", "37.00"],
    how: "S",
    customer: "Harbour Foods Ltd",
  },
  {
    name: "base up 0.02 and VAT down 0.01",
    only: "receipt",
    refused: change("0.01", "0.02", "-0.01", [
      ["0.06", "0.06"],
      ["-0.04", "-0.05"],
    ]),
    held: ["37.00", "37.01"],
    how: "S",
  },
  {
    name: "11.00 added, then 44.00 taken off",
    refused: change("11.00", "10.00", "1.00"),
    then: change("-44.00", "-40.00", "-4.00"),
    held: ["-7.00", "4.00"],
    how: "I",
  },
];

const PAPERS = ["receipt", "full invoice"] as const;

it.each(
  PAPERS.flatMap((paper) =>
    STORIES.filter(({ only }) => (only ?? paper) === paper).map((story) => ({ paper, ...story })),
  ),
)(
  "leaves AEAT holding what the bill came to: $paper, $name (bill refused too: $billToo, refused twice: $twice)",
  async ({ paper, refused, billToo, twice, then, held, how, later, customer }) => {
    const aeat = standIn();
    const bill = await printedBill(paper === "full invoice", refused === payForSalad);
    const putBillRight = async () => {
      await press(bill.id, "replacement-invoice");
      await aeat.file();
    };
    await refused(bill);
    let first = newestCorrection();
    await aeat.file(first, ...(billToo ? [bill.id] : []));
    await then?.(bill);
    await aeat.file();
    expect(await aeat.holds()).toBe(held[0]);

    if (billToo === "bill first") await putBillRight();
    if (twice) {
      first = (await press(first)).saleId;
      await aeat.file(first);
      expect(await aeat.holds()).toBe(held[0]);
    }
    const paid = await paidOn(first);
    const again = (await press(first)).saleId;
    expect(await paidOn(again)).toEqual(paid);
    await aeat.file();
    if (billToo === "correction first") await putBillRight();

    expect(await aeat.holds()).toBe(held[1]);
    const { number } = records.filedInvoiceOf(venue.db, first);
    const filed = records.filedInvoiceOf(venue.db, again);
    expect(filed).toMatchObject({ correctionKind: how, corrects: [{ number }] });
    if (customer)
      expect(records.filedRecipientsOf(venue.db, again)).toMatchObject([{ name: customer }]);
    for (const [gross, left] of later ?? []) {
      await back(gross)(bill);
      await aeat.file();
      expect(await aeat.holds()).toBe(left);
    }
  },
);

it("files only the change once an earlier repeat did, though the bill stands above zero", async () => {
  const aeat = standIn();
  const bill = await printedBill(false);
  const add = change("11.00", "10.00", "1.00");
  await add(bill);
  const first = newestCorrection();
  await aeat.file(first);
  await change("-44.00", "-40.00", "-4.00")(bill);
  await press(first);
  await add(bill);
  await aeat.file();
  expect(await aeat.holds()).toBe("15.00");
  await change("-5.50", "-5.00", "-0.50")(bill);
  const second = newestCorrection();
  await aeat.file(second);

  const again = (await press(second)).saleId;
  await aeat.file();
  const filed = records.filedInvoiceOf(venue.db, again);
  expect(filed).toMatchObject({ correctionKind: "I", total: "-5.50" });
  expect(await aeat.holds()).toBe("9.50");
});

it.each([
  ["oldest", [0, 1]],
  ["newest", [1, 0]],
])("puts right two refused corrections of one receipt, the %s first", async (_, order) => {
  const aeat = standIn();
  const bill = await printedBill(false);
  const refused: string[] = [];
  for (const gross of ["10.00", "5.00"]) {
    await back(gross)(bill);
    refused.push(newestCorrection());
  }
  await aeat.file(...refused);
  expect(await aeat.holds()).toBe("37.00");
  for (const index of order) {
    await press(refused[index]!);
    await aeat.file();
  }
  expect(await aeat.holds()).toBe("22.00");
});

it.each(PAPERS.flatMap((paper) => [true, false].map((emailed) => ({ paper, emailed }))))(
  "emails the new correction where the bill and the refused one went, or lists it as undelivered with no printer on: $paper, emailed $emailed",
  async ({ paper, emailed }) => {
    const { tabId } = await seatedWith(venue, "Steak", "House salad");
    if (paper === "full invoice") await gb.chooseFullInvoice(venue, tabId);
    await gb.payPart(venue, tabId, { cash: "37.00" });
    const billed = brandSaleId(await gb.saleOf(venue, tabId));
    const first = await fileCorrectiveOf(venue, billed, "10.00", sessionId);
    await standIn().file(first);
    const mail = { medium: "email", recipient: "ana@example.com" } as const;
    if (emailed) for (const id of [billed, first]) await gb.markDelivered(venue, id, mail);
    venue.db.run(sql`update printers set active = 0`);
    onTestFinished(() => void venue.db.run(sql`update printers set active = 1`));

    const { saleId, sent } = await press(first, "repeat-correction", emailed);

    const deliveries = venue.db.all(
      sql`select medium, status, recipient from invoice_deliveries where sale_id = ${saleId}`,
    );
    expect({ sent, deliveries, alerts: (await alertsOf(venue, saleId)).length }).toEqual(
      emailed
        ? { sent: "email", deliveries: [{ ...mail, status: "queued" }], alerts: 0 }
        : {
            sent: null,
            deliveries: [{ medium: "receipt", status: "failed", recipient: null }],
            alerts: 1,
          },
    );
  },
);

it.each(PAPERS)(
  "issues again by itself, in the waiter's name, what a waiter who may not press Send had filed: %s",
  async (paper) => {
    // Sends what earlier cases left waiting, so this stand-in holds only this bill.
    await standIn().file();
    const aeat = standIn();
    await payForSalad(await printedBill(paper === "full invoice", true));
    const first = brandSaleId(newestCorrection());
    const documents = () => venue.db.all(sql`select id from sales`).length;
    const before = documents();
    await aeat.file(first);
    expect(await aeat.holds()).toBe("49.00");

    const { staffDashboard, operatorId, clock } = venue;
    await inTx(venue, (tx) => setFreshManagementSignIn(tx, staffDashboard));
    const refused = (permission: string) => ({
      code: "authorization.not_permitted",
      params: { permission },
    });
    const pressed = await askToSend(first, "repeat-correction", false, staffDashboard);
    expect(pressed.json).toMatchObject(refused("fiscal.remedy"));
    const managementSessionId = staffDashboard.split("=")[1]!;
    const backend = venue.backend as VerifactuBackend;
    const { nodeId } = venue.cfg;
    const [record] = await venue.db
      .select()
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, first));
    const pastTheFirstCheck = inTx(venue, (tx) =>
      repeatRemedy(backend, nodeId, { managementSessionId }).issue(tx, {
        correctsSaleId: first,
        target: record!,
        clock,
      }),
    );
    await expect(pastTheFirstCheck).rejects.toMatchObject(refused("sale.rectify"));
    expect(documents()).toBe(before);

    const byItself = () =>
      inTx(venue, (tx) =>
        backend.reissueRefusedCorrection(tx, {
          nodeId,
          recordId: record!.id,
          upToPosition: Number.MAX_SAFE_INTEGER,
          clock,
          requireWritable: () => {},
        }),
      );
    const issued = await byItself();
    expect(issued).toMatchObject({ replacedSaleId: first, personId: operatorId });
    const [sale] = await venue.db.select().from(sales).where(eq(sales.id, issued!.saleId));
    expect(sale!.authorizedBy).toBe(operatorId);
    expect(await byItself()).toBeNull();
    expect(documents()).toBe(before + 1);
    await aeat.file();
    expect(await aeat.holds()).toBe("37.00");
  },
);

it.each([
  ["emailed", true, true],
  ["listed as undelivered with no printer", false, true],
  ["the same, with nobody's name on the bill", false, false],
])(
  "issues again, once and naming nobody, what the day close corrected on a printed bill: %s",
  async (_, emailed, opener) => {
    await standIn().file();
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
    const aeat = standIn();
    const party = await seatedWith(venue, "Steak");
    await addDish(venue, party, venue.offerFor("House salad"), "hold");
    expect((await fixture.printBill(venue, party, party.tabId, true)).status).toBe(200);
    const billed = brandSaleId(await gb.saleOf(venue, party.tabId));
    const mail = { medium: "email", recipient: "ana@example.com" } as const;
    if (emailed) {
      // Emailed, never printed: a bill also printed has its correction printed.
      venue.db.run(sql`delete from invoice_deliveries where sale_id = ${billed}`);
      venue.db.run(sql`delete from print_jobs where sale_id = ${billed}`);
      await gb.markDelivered(venue, billed, mail);
    }
    if (!opener)
      venue.db.run(
        sql`update parties set opened_by = null, opened_by_customer = 1 where id = ${party.partyId}`,
      );
    const nextDay = new Date(Date.now() + 36 * 3_600_000);
    expect(await newDayCloseJob(venue, { at: nextDay, emailing: emailed }).pass()).toBeNull();
    const first = newestCorrection();
    await aeat.file(first);
    expect(await aeat.holds()).toBe("37.00");
    const before = written();

    const { pass } = issuing({ emails: emailed });
    await pass();
    await pass();

    const again = await venue.db.select().from(sales).where(eq(sales.repeatsSaleId, first));
    expect(again).toMatchObject([{ authorizedBy: null, restatedTotal: 2500 }]);
    expect(written().sales).toBe(before.sales + 1);
    await aeat.file();
    expect(await aeat.holds()).toBe("25.00");
    expect(
      venue.db.all(sql`select medium, status, recipient, person_id as by from invoice_deliveries
        where sale_id = ${again[0]!.id}`),
    ).toEqual([
      {
        ...(emailed
          ? { ...mail, status: "queued" }
          : { medium: "receipt", status: "failed", recipient: null }),
        by: opener ? venue.operatorId : null,
      },
    ]);
  },
);

const replaceIt = (id: string) => press(id, "replacement-invoice");

/** Staff give 10.00 of the paid receipt `id` back at the till. */
async function giveTenBack(id: string) {
  const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
  const ten = gb.ask("goodwill", "10.00");
  const body = await gb.giveBackBody(venue, adminTill, id, ten, reason!.id);
  const given = await send(venue.app, adminTill, "POST", `/api/transactions/${id}/give-back`, body);
  expect(given.status, JSON.stringify(given.json)).toBe(200);
}

// Until the refused receipt is replaced, AEAT holds only what a correction took off it.
it.each<[string, ((id: string) => Promise<unknown>)[], string[], number, string[]]>([
  ["replaced", [replaceIt], ["Croquettes"], 1000, ["30.00", "20.00"]],
  ["replaced after the close", [], ["Croquettes"], 1000, ["0.00", "-10.00"]],
  ["replaced, then 10.00 given back", [replaceIt, giveTenBack], [], 0, ["20.00", "20.00"]],
  ["10.00 given back, then replaced after the close", [giveTenBack], [], 0, ["-10.00", "-10.00"]],
])(
  "corrects once, for a dish never sent, a paid receipt AEAT refused: %s",
  async (_, acts, takenOff, over, held) => {
    await standIn().file();
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
    const aeat = standIn();
    const party = await seatedWithOneHeld(venue, ["Octopus"], "Croquettes");
    await fixture.payInCash(venue, party.tabId, "30.00");
    const id = await gb.saleOf(venue, party.tabId);
    await aeat.file(id);
    for (const act of acts) await act(id);
    await aeat.file();
    const holds = [await aeat.holds()];
    let day = Date.now() + 36 * 3_600_000;
    const closeDay = async () => {
      expect(await newDayCloseJob(venue, { at: new Date(day) }).pass()).toBeNull();
      await aeat.file();
      holds.push(await aeat.holds());
      const bills = await inTx(venue, async (tx) =>
        outstandingBills(tx, await readVenueClock(tx), new Date(day)),
      );
      expect(bills.find(({ bill }) => bill === party.tabId)?.cents ?? 0).toBe(over);
      expect(closedByBox(venue, party.tabId)).toEqual([takenOff]);
      day += 86_400_000;
    };

    await closeDay();
    if (!acts.includes(replaceIt)) await replaceIt(id);
    await closeDay();

    expect(holds).toEqual([...held, "20.00"]);
    const corrections = venue.db.all(sql`with recursive issued(id) as (select ${id}
      union select s.id from sales s join issued on s.corrects_sale_id = issued.id)
      select total, restated_total as leaves from sales
      where id in issued and restated_total is not null`);
    expect(corrections).toEqual([{ total: -1000, leaves: 2000 }]);
  },
);

/** Pays for one dish of a printed bill; AEAT refuses for its date the correction taking it off. */
async function refusedOne(full = false) {
  await standIn().file();
  await payForSalad(await printedBill(full, true));
  const first = newestCorrection();
  await standIn().file(first);
  return first;
}

type Job = ReturnType<typeof refusedCorrectionJob>;

/** The job as boot builds it, on a box whose clock watch has settled every refusal so far. */
function issuing({
  applies = () => true,
  waiting = () => false,
  settled = () => (waiting() ? 0 : Number.MAX_SAFE_INTEGER),
  clock = venue.clock,
  emails = false,
  ...delivery
}: {
  emails?: boolean;
  applies?: () => boolean;
  waiting?: () => boolean;
  settled?: () => number;
  clock?: OrderVenue["clock"];
  sendReplacement?: ReturnType<typeof replacementDelivery>["sendReplacement"];
} = {}) {
  const invoiceEmailAvailable = () => Promise.resolve(emails);
  const real = replacementDelivery({ backend: venue.backend, invoiceEmailAvailable }, venue.cfg);
  const log = vi.fn();
  const seat = gateSeatOnStartClock(venue.backend, waiting);
  const due = vi.fn(seat.refusedCorrectionsDue!.bind(seat));
  const reissue = vi.fn(seat.reissueRefusedCorrection!.bind(seat));
  const job: Job = refusedCorrectionJob(
    {
      db: venue.db,
      recordGeneration: {
        nodeId: venue.cfg.nodeId,
        environment: "preproduction",
        clock,
        requireClockConfirmed: () => {},
        requireWritable: () => {},
      },
      replacementDelivery: { ...real, ...delivery },
    },
    {
      refusedCorrectionsDue: due,
      reissueRefusedCorrection: reissue,
    },
    { refusalsSettledTo: settled },
    applies,
    log,
  );
  const pass = () => job.pass({ now: new Date(), signal: new AbortController().signal });
  return { job, log, pass, due, reissue };
}

const count = (rows: ReturnType<typeof sql>) =>
  venue.db.all<{ n: number }>(sql`select count(*) as n from ${rows}`)[0]!.n;
/** What issuing a correction again by itself adds, one row in each. */
const written = () => ({
  sales: count(sql`sales`),
  records: count(sql`verifactu_records`),
  queued: count(sql`verifactu_submissions`),
  printed: count(sql`print_jobs`),
  alerts: count(sql`incidents`),
  resolved: count(sql`verifactu_submissions where case_resolved_at is not null`),
});
const oneMore = (before: ReturnType<typeof written>) =>
  Object.fromEntries(Object.entries(before).map(([name, n]) => [name, n + 1]));
const repeatOf = (first: string) =>
  venue.db.all<{ id: string }>(sql`select id from sales where repeats_sale_id = ${first}`)[0]?.id;
const numberOf = (saleId: string) => records.filedInvoiceOf(venue.db, saleId).number;

it("issues a refused correction again, prints it and says so once in Alerts, with both numbers", async () => {
  const first = await refusedOne();
  const before = written();
  const { pass, log } = issuing();
  await pass();
  expect(written()).toEqual(oneMore(before));

  const again = repeatOf(first)!;
  const alerts = await venue.db.select().from(incidents).where(eq(incidents.saleId, again));
  expect(alerts).toMatchObject([
    {
      code: "fiscal.correction_issued_again",
      source: "fiscal_filing",
      severity: "warning",
      params: { number: numberOf(first), newNumber: numberOf(again) },
    },
  ]);
  expect(numberOf(again)).not.toBe(numberOf(first));
  await pass();
  expect(written()).toEqual(oneMore(before));
  expect(log).not.toHaveBeenCalled();
});

it("closes the case of the refused correction it issues again, and no other's", async () => {
  await issuing().pass();
  const [first, other] = [await refusedOne(), await refusedOne()];
  const openCases = (id: string) => records.openRefusalsOf(venue.db, [{ id }])!.cases;
  expect([openCases(first), openCases(other)]).toEqual([1, 1]);

  const { sequence } = records.chainPlaceOf(venue.db, first);
  await issuing({ settled: () => sequence }).pass();

  expect([repeatOf(first), repeatOf(other)]).toEqual([expect.any(String), undefined]);
  expect([openCases(first), openCases(other)]).toEqual([0, 1]);
  await issuing().pass();
});

/** Fiscal alerts as the dashboard reads them now: the open ones, or the handled ones. */
const fiscalAlerts = (read: typeof readOpenAlerts) => {
  const { events: claims = [], sources = [] } = FISCAL_ALERTS;
  const registry = createAlertRegistry({ claims, sources });
  const deps = { registry, now: new Date(), log: vi.fn() };
  return inTx(venue, (tx) => read(tx, deps, new Set(["fiscal.view"])));
};

it("shows two refusals as one alert that counts them, and emails neither", async () => {
  await issuing().pass();
  const refusals = async () =>
    (await fiscalAlerts(readOpenAlerts))
      .filter(({ screen, severity }) => screen === "fiscal-filing" && severity === "error")
      .map(({ code, params }) => [code, params.count]);
  const before = (await refusals())[0]?.[1] ?? 0;
  await refusedOne();
  await refusedOne();

  expect(await refusals()).toEqual([["fiscal.filing_cases_open", Number(before) + 2]]);
  expect(await readOpenEmailedIncidents(venue.db)).toEqual([]);
  await issuing().pass();
});

it("leaves refusals out of the handled alerts, and keeps others the box or a person handled", async () => {
  await issuing().pass();
  for (const personId of [null, venue.adminId])
    await inTx(venue, async (tx) => {
      const error = new AppError("fiscal.aceptado_con_errores", {} as never);
      const origin = jobOrigin("fiscal_filing");
      await recordIncident(tx, { origin, error, severity: "warning", detectedAt: new Date() });
      const { open } = await currentIncidentsOf(tx, { origin, code: error.code });
      await markIncidentHandled(tx, { id: open!.id, personId, handledAt: new Date() });
    });
  const handled = async () =>
    (await fiscalAlerts(readHandledAlerts)).map(({ code, handledBy }) => [code, handledBy]).sort();
  const others = [
    ["fiscal.aceptado_con_errores", null],
    ["fiscal.aceptado_con_errores", "Administrator"],
  ];
  const refused = [await refusedOne(), await refusedOne()];
  const documents = refused.map((id) => ({ id }));
  const openCases = () => records.openRefusalsOf(venue.db, documents)!.cases;

  expect([openCases(), await handled()]).toEqual([2, others]);
  await issuing().pass();
  expect([openCases(), await handled()]).toEqual([0, others]);
});

it("undoes the filing when sending throws, and the next pass files one and queues its print", async () => {
  const first = await refusedOne();
  const before = written();
  const undone: unknown[] = [];
  const failing = issuing({
    sendReplacement: async (_tx, { saleId }) => {
      undone.push([numberOf(saleId), await chainHeads(venue.db)]);
      throw new Error("the paper could not be written");
    },
  });
  await expect(failing.pass()).rejects.toThrow("the paper could not be written");
  expect(undone).toHaveLength(1);
  expect(written()).toEqual(before);

  await issuing().pass();
  expect(written()).toEqual(oneMore(before));
  const again = repeatOf(first)!;
  expect([[numberOf(again), await chainHeads(venue.db)]]).toEqual(undone);
});

it("fails the pass after trying every due correction", async () => {
  const oldest = await refusedOne();
  const newest = await refusedOne(true);
  const real = replacementDelivery({ backend: venue.backend }, venue.cfg);
  const { pass, log } = issuing({
    sendReplacement: async (tx, input) => {
      if (input.replacedSaleId === oldest) throw new Error("the first failed");
      await real.sendReplacement(tx, input);
    },
  });
  await expect(pass()).rejects.toThrow("the first failed");
  expect([repeatOf(oldest), repeatOf(newest)]).toEqual([undefined, expect.any(String)]);
  expect(log.mock.calls).toEqual([
    [
      "warn",
      "fiscal.refused_correction_not_issued",
      { recordId: expect.any(String), errorCode: "unknown" },
    ],
  ]);
  await issuing().pass();
  expect(repeatOf(oldest)).toEqual(expect.any(String));
});

it("issues one when two passes run at once", async () => {
  await refusedOne();
  const before = written();
  const passes = [issuing(), issuing()];
  await Promise.all(passes.map(({ pass }) => pass()));
  // Both found it due, so the second was stopped by its own check.
  for (const { reissue } of passes) expect(reissue).toHaveBeenCalledTimes(1);
  expect(written()).toEqual(oneMore(before));
});

it.each(["before its turn to write", "while its refusals stay settled"])(
  "holds, and issues one at the next pass, when the box's time stops being confirmed %s",
  async (moment) => {
    await refusedOne();
    const before = written();
    const looks = [Number.MAX_SAFE_INTEGER, 0];
    const lost = issuing(
      moment === "before its turn to write"
        ? { settled: () => looks.shift()! }
        : // As while a clock set is with the host.
          { waiting: () => true, settled: () => Number.MAX_SAFE_INTEGER },
    );
    await lost.pass();
    expect(lost.reissue).toHaveBeenCalledTimes(1);
    expect(lost.log).not.toHaveBeenCalled();
    expect(written()).toEqual(before);

    await issuing().pass();
    expect(written()).toEqual(oneMore(before));
  },
);

it("dates it by the clock it checked, when the clock jumps right after the check", async () => {
  const first = await refusedOne();
  const today = venue.clock.now().instant;
  let jumped = 0;
  const clock = {
    ...venue.clock,
    now: () => ({
      ...venue.clock.now(),
      instant: new Date(today.getTime() + jumped * 24 * 60 * 60_000),
    }),
  };
  let looks = 0;
  const settled = () => {
    // The first look finds it due; the second is the check made before filing it.
    if (++looks === 2) queueMicrotask(() => (jumped = 3));
    return Number.MAX_SAFE_INTEGER;
  };
  await issuing({ clock, settled }).pass();

  expect(jumped).toBe(3);
  const [day, month, year] = records.filedInvoiceOf(venue.db, repeatOf(first)!).issuedOn.split("-");
  const madrid = today.toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
  expect(`${year}-${month}-${day}`).toBe(madrid);
});

it.each(["that stepped down", "no longer the main box", "unchanged (control)"])(
  "asks again whether it may issue once its turn to write comes: a box %s",
  async (change) => {
    const first = await refusedOne();
    const before = written();
    let main = true;
    const { job, due, reissue } = issuing({ applies: () => main });
    const runner = createJobRunner({ now: () => new Date(), log: () => {} });
    let release!: () => void;
    let holding!: () => void;
    const held = new Promise<void>((resolve) => (holding = resolve));
    const turn = inTx(venue, async () => {
      holding();
      await new Promise<void>((resolve) => (release = resolve));
    });
    await held;
    const pass = vi.spyOn(job, "pass");
    runner.add(job);
    // The due list is read outside the turn, so only the write is left to wait for it.
    await vi.waitFor(() => expect(due.mock.settledResults[0]?.type).toBe("fulfilled"));
    if (change === "that stepped down") runner.signalStepdown();
    if (change === "no longer the main box") main = false;
    release();
    await turn;
    await pass.mock.results[0]!.value;
    await runner.stopJobs();

    const issues = change === "unchanged (control)";
    expect(reissue).toHaveBeenCalledTimes(issues ? 1 : 0);
    expect(written()).toEqual(issues ? oneMore(before) : before);
    if (!issues) await issuing().pass();
    expect(repeatOf(first)).toEqual(expect.any(String));
  },
);

it("a -42.00 correction refused 1153 counts once sent again", async () => {
  const openCases = () =>
    count(sql`verifactu_submissions where case_cause is not null and case_resolved_at is null`);
  await standIn().file();
  const before = openCases();
  const aeat = standIn();
  const party = await seatedWith(venue, "Red wine bottle", "House salad");
  await fixture.printed(venue, party);
  await fixture.payInCash(venue, party.tabId, "42.00");
  const id = brandSaleId(await gb.saleOf(venue, party.tabId));
  await back("42.00")({ ...party, id, full: false });
  const first = newestCorrection();
  const refused = await inTx(venue, (tx) =>
    refusedCaseOf(tx, first, new Date(), venue.cfg.nodeId, 1153),
  );
  await aeat.file();
  expect(await aeat.holds()).toBe("42.00");
  expect(openCases()).toBe(before + 1);
  expect(putRightFor(refused)).toEqual({ kind: "resend" });
  const { description } = records.filedInvoicesOf(venue.db, first, new Date())[0]!;
  const kind = "record-correction";
  const answer = await askToSend(first, kind, false, venue.adminDashboard, { description });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  resent.add(first);
  aeat.submit.mockClear();
  await aeat.file();
  expect(aeat.submit).toHaveBeenCalledTimes(1);
  const [, sent] = aeat.submit.mock.calls[0]!;
  expect(records.sentTotals(sent)).toEqual([{ total: "-42.00", again: true }]);
  expect(await aeat.holds()).toBe("0.00");
  expect(openCases()).toBe(before);
});
