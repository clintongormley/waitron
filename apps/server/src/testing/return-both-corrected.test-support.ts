import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { expect, onTestFinished } from "vitest";
import { listOpenIncidents } from "@waitron/core";
import { openVenueDatabase, stampDeployment, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "../bill-editing.js";
import { recoverTenderRefunds } from "../tender-refund-recovery.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  send,
  tabWith,
  type BillVenue,
} from "./bill-venue.js";
import * as cancel from "./cancel-line.js";
import { correctCustomer } from "./customer-fix.js";
import * as sale from "./full-invoice-give-back.js";
import { billRevisionOf } from "./split-after-print-fixture.js";
import { takeOver as recordSuccessor } from "./taken-over.js";
import { testTradingAdmission } from "./trading-admission.js";

const migrations = migrationOptionsFor(manifestSets(), null);
const first = useVenueDb({ migrations, timeoutMs: 120_000 });
const manager = (on: BillVenue) => ({ personId: on.adminId, pin: "1234" });
const comp = (on: BillVenue) => inTx(on, (tx) => cancel.reasonIdOf(tx, cancel.GIVE_AWAY_REASON));

async function preparedVenue() {
  const venue = await provisionBillVenue(first.db, { printReceipts: true });
  await stampDeployment(first.db, "preproduction");
  await inTx(venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: "2 Main Street, Madrid" }));
  return venue;
}

async function sold(kind: "receipt" | "invoice", part?: sale.Part, salad = "") {
  const venue = await preparedVenue();
  const bill = await sell(venue, kind, part, salad);
  if (kind === "invoice") await rename(venue, bill.saleId, "Quayside SL");
  return { venue, ...bill };
}

async function sell(on: BillVenue, kind: string, part?: sale.Part, salad = "") {
  const billId = await tabWith(on, "Steak", ...(salad ? [salad] : []));
  if (kind === "invoice") await sale.chooseFullInvoice(on, billId);
  const paid = (await sale.payPart(on, billId, part ?? { cash: "25.00" }))!;
  return { saleId: await sale.saleOf(on, billId), billId, paid };
}

function rename(on: BillVenue, saleId: string, legalName: string) {
  const customer = { taxId: sale.CUSTOMER_TAX_ID, legalName, countryCode: "ES" };
  return correctCustomer(on, saleId, customer, "4 Quay Street, Madrid");
}

const ok = (answer: Awaited<ReturnType<typeof send>>) =>
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);

async function answerNotPaid(box: BillVenue, billId: string) {
  const url = `/api/working-orders/${billId}/copied-bill-answer`;
  const expectedEdit = await inTx(box, (tx) => readBillEditState(tx, billId));
  const expectedRevision = await billRevisionOf(box, billId);
  const body = { answer: "normal", expectedRevision, expectedEdit };
  ok(await send(box.app, box.cookie, "POST", url, body));
}

async function order(box: BillVenue, billId: string, dish: string) {
  const [{ partyId }] = box.db.all<{ partyId: string }>(
    sql`select party_id as partyId from working_orders where id = ${billId}`,
  ) as [{ partyId: string }];
  const edit = () => inTx(box, (tx) => readBillEditState(tx, billId));
  const url = `/api/parties/${partyId}/drafts`;
  const saved = await send(box.app, box.cookie, "PUT", url, {
    billId,
    draftId: null,
    revision: 0,
    expectedEdit: await edit(),
    lines: [{ menuItemId: box.offerFor(dish), quantity: "1" }],
  });
  ok(saved);
  const draft = saved.json.draft as { id: string; revision: number; lines: { id: string }[] };
  ok(
    await send(box.app, box.cookie, "POST", `${url}/${draft.id}/submit`, {
      dining: "eat_in",
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevisionOf(box, billId),
      draftRevision: draft.revision,
      groups: [{ lineIds: [draft.lines[0]!.id], release: "fire" }],
      expectedEdit: await edit(),
    }),
  );
}

/** The box that takes over from `from`, on a copy made before `from` does `last`; `from` can go on
 * alone. */
async function takeOver(
  from: BillVenue,
  code: string,
  last = async () => {},
  standard = false,
): Promise<BillVenue> {
  const folder = await mkdtemp(join(tmpdir(), "both-corrected-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  from.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const { venue: db, close } = await openVenueDatabase(folder);
  onTestFinished(close);
  const cfg = { ...from.cfg };
  await last();
  await recordSuccessor(
    { ...from, db, cfg },
    { series: code, standard, activatedAt: new Date().toISOString() },
  );
  const environment = "preproduction";
  const seat = { clock: from.clock, db, environment, deploymentEnvironment: environment } as const;
  const backend = new VerifactuBackend(seat);
  return { ...from, db, cfg, backend, app: from.appWith({ backend, box: { db, cfg } }) };
}

async function refund(on: BillVenue, saleId: string, amount: string, way = "cash") {
  const request = sale.ask("goodwill", amount, { way });
  const body = await sale.giveBackBody(on, on.cookie, saleId, request, await comp(on));
  const url = `/api/transactions/${saleId}/give-back`;
  const answer = await send(on.app, on.cookie, "POST", url, { ...body, override: manager(on) });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

async function comesBack(old: BillVenue, to: BillVenue, withoutPaper = false, now = new Date()) {
  const source = old.cfg.nodeId;
  const originals = await inTx(old, (tx) => returns.readReturnedOriginals(tx, source));
  if (withoutPaper) for (const row of originals.sales) delete row.paper;
  for (const batch of returns.makeReturnedBatches(originals))
    expect(
      await inTx(to, (tx) =>
        returns.receiveReturnedOriginals(tx, source, batch, now, {
          own: { recordDifference: () => Promise.resolve() },
        }),
      ),
    ).toMatchObject({ complete: true });
}

const admission = testTradingAdmission();
const check = (box: BillVenue) =>
  recoverTenderRefunds({ ...box, admission, refundProviderFor: async () => box.card });

async function alerts(box: BillVenue) {
  // Twice, so that a check that raises again is seen.
  for (let pass = 0; pass < 2; pass++) await check(box);
  return (await inTx(box, listOpenIncidents)).filter((a) => a.code !== "bill.excess_refund");
}

export {
  first,
  manager,
  comp,
  preparedVenue,
  sold,
  sell,
  rename,
  ok,
  answerNotPaid,
  order,
  takeOver,
  refund,
  comesBack,
  admission,
  check,
  alerts,
};
