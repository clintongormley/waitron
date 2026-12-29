import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it, onTestFinished, vi } from "vitest";
import { stampDeployment, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu";
import * as release from "@waitron/fiscal-verifactu/src/hour-release.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { customer } from "./testing/answered-bill.js";
import {
  applyVenueUnderInstallation,
  inTx,
  seatedWith,
  send,
  statusOf,
} from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import * as gb from "./testing/full-invoice-give-back.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import * as fixture from "./testing/split-after-print-fixture.js";
import { mountVenueSettingsApi } from "./venue-settings-api.js";

const OLD = "61000002T";
const NEW = "11111111H";
const LIGHTHOUSE = customer("A58818501", "Lighthouse Supplies SA");
const LIGHTHOUSE_FIXED = customer("A58818501", "Lighthouse Supplies Madrid SA");
const BAKERY = customer("B65410011", "Corner Bakery SL");
const HARBOUR_FIXED = customer(gb.CUSTOMER_TAX_ID, "Harbour Foods Dining SL");

let venue: OrderVenue;
let admin: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    await stampDeployment(db, "preproduction");
    venue = await provisionOrderVenue(db, {
      printReceipts: true,
      apply: applyVenueUnderInstallation("00010"),
    });
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      await setFreshManagementSignIn(tx, venue.adminDashboard);
      admin = await gb.adminTillCookie(tx, venue);
    });
  },
});

/** A bill of 42.00 paid in cash, its full invoice to Harbour Foods. */
async function invoiced() {
  const party = await seatedWith(venue, "Red wine bottle", "House salad");
  await gb.chooseFullInvoice(venue, party.tabId);
  await fixture.printed(venue, party);
  await fixture.payInCash(venue, party.tabId, "42.00");
  return { billId: party.tabId, saleId: await gb.saleOf(venue, party.tabId) };
}

const pageOf = (saleId: string) => `/api/transactions/${saleId}/customer-change`;
const formOf = async (saleId: string) => (await send(venue.app, admin, "GET", pageOf(saleId))).json;
const change = (saleId: string, recipient: object, more: object = {}) =>
  gb.pressChange(venue.app, admin, pageOf(saleId), {
    submissionId: randomUUID(),
    recipient,
    ...more,
  });

/** What each document filed after `rowid` says: [total, its issuer, the issuer of what it corrects]. */
const filedSince = (rowid: number) =>
  venue.db
    .all<{ id: string }>(sql`select id from sales where rowid > ${rowid} order by rowid`)
    .map(({ id }) => filedInvoiceOf(venue.db, id))
    .map(({ total, issuerTaxId, corrects }) => [total, issuerTaxId, corrects[0]?.issuerTaxId]);

/** A press moves the invoice to Lighthouse: its credit, then the new invoice, all under `issuer`. */
async function expectMoved(saleId: string, total: string, issuer: string) {
  const from = fixture.lastSaleRowid(venue);
  expect.soft((await change(saleId, LIGHTHOUSE)).json.kind).toBe("reissued");
  expect.soft(filedSince(from)).toEqual([
    [`-${total}`, issuer, issuer],
    [total, issuer, undefined],
  ]);
}

/** Gives 4.00 of the invoice back on the refund form. */
async function refundFour(saleId: string, reasonId: string) {
  const path = `/api/transactions/${saleId}/give-back`;
  const [wine] = (await send(venue.app, admin, "GET", path)).json.lines as { id: string }[];
  const ask = gb.ask("dishes", "4.00", { lineIds: [wine!.id] });
  const body = await gb.giveBackBody(venue, admin, saleId, ask, reasonId);
  expect((await send(venue.app, admin, "POST", path, body)).status).toBe(200);
}

/** Venue settings → Business → Tax ID, in Preparation. */
async function changeTaxId(expected = OLD, taxId = NEW) {
  const instantMs = Date.now() - 60_000;
  const spy = vi.spyOn(release, "readHourRelease").mockReturnValue({
    instantMs,
    committedAt: new Date(instantMs).toISOString(),
    sourceCommit: "a".repeat(40),
    generator: "scripts/generate-hour-release.mjs:v1",
    generatorSha256: "b".repeat(64),
  });
  onTestFinished(() => void spy.mockRestore());
  const app = new Hono();
  const taxIdChange = {
    nodeId: venue.cfg.nodeId,
    readClock: async () => true,
    alone: async () => true,
    busy: () => false,
  };
  const deps = { db: venue.db, fiscal: FISCAL_SLOT, taxIdChange };
  mountVenueSettingsApi(app, deps as Parameters<typeof mountVenueSettingsApi>[1], () => {});
  const path = "/management-api/venue-details/tax-id";
  const saved = await send(app, venue.adminDashboard, "PUT", path, { expected, taxId });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
}

it("changes no customer on an invoice last issued under another tax ID, and still gives its money back", async () => {
  const never = await invoiced();
  const moved = await invoiced();
  const waits = await invoiced();
  const refunded = await invoiced();
  const restated = await invoiced();
  await expectMoved(moved.saleId, "42.00", OLD);
  await fixture.reopenInPlace(venue, waits.billId, { cookie: admin });
  expect((await change(waits.saleId, LIGHTHOUSE, { reopened: true })).json.kind).toBe("waiting");

  await changeTaxId();

  let from = fixture.lastSaleRowid(venue);
  const refused = { status: 409, json: { code: "customer_change.tax_id_changed" } };
  expect.soft((await formOf(never.saleId)).refusal).toEqual(refused.json);
  expect.soft(await change(never.saleId, LIGHTHOUSE), "first move").toMatchObject(refused);
  expect.soft(await change(moved.saleId, BAKERY), "second move").toMatchObject(refused);
  expect.soft(await change(never.saleId, HARBOUR_FIXED), "same customer").toMatchObject(refused);
  expect.soft(filedSince(from)).toEqual([]);

  // Money still goes back, on the refund form and at a reopened bill's close.
  const reasonId = await inTx(venue, cancelReasonId);
  for (const { saleId } of [refunded, restated]) await refundFour(saleId, reasonId);
  await fixture.reopenInPlace(venue, refunded.billId, { cookie: admin });
  const salad = (await fixture.dishesOf(venue, refunded.billId)).at(-1)!;
  const approval = { reasonId, approver: { personId: venue.adminId, pin: "1234" } };
  await cancelItemHttp(venue.db, venue.app, admin, refunded.billId, salad.lineNo, "1", approval);
  expect((await fixture.printReopened(venue, refunded.billId)).status).toBe(200);
  expect(await statusOf(venue, refunded.billId)).toBe("settled");

  // A customer left waiting before the change can still be changed, and never keeps the bill open.
  expect.soft((await formOf(waits.saleId)).refusal, "waiting, form").toBeUndefined();
  expect
    .soft(await change(waits.saleId, LIGHTHOUSE_FIXED, { reopened: true }), "waiting, press")
    .toMatchObject({ status: 200, json: { kind: "waiting" } });
  expect((await fixture.printReopened(venue, waits.billId)).status).toBe(200);
  expect(await statusOf(venue, waits.billId)).toBe("settled");

  await expectMoved((await invoiced()).saleId, "42.00", NEW);

  // Each refund issued a latest version under the new tax ID; that version's issuer decides.
  await expectMoved(refunded.saleId, "26.00", NEW); // 42.00 less 4.00 and the salad.
  vi.setSystemTime(Date.now() + 120_000); // One minute takes one tax ID change.
  onTestFinished(() => void vi.useRealTimers());
  await changeTaxId(NEW, OLD);
  from = fixture.lastSaleRowid(venue);
  expect.soft((await formOf(restated.saleId)).refusal, "switched back").toEqual(refused.json);
  expect.soft(await change(restated.saleId, LIGHTHOUSE), "switched back").toMatchObject(refused);
  expect.soft(filedSince(from)).toEqual([]);
});
