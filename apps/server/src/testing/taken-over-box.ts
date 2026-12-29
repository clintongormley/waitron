import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { expect, onTestFinished } from "vitest";
import { openVenueDatabase, stampDeployment, withTransaction, type Database } from "@waitron/db";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { DEFAULT_SKIP_RETRY_MS, drain } from "@waitron/fiscal-verifactu/src/drain.js";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import { reconciliationScope } from "@waitron/fiscal-verifactu/src/reconcile-runtime.js";
import { createReconciliationSweep } from "@waitron/fiscal-verifactu/src/reconcile-sweep.js";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { centsToDecimal, decimal, decimalToCents, jobOrigin } from "@waitron/shared";
import { createFakeAeat } from "@waitron/verifactu/testing";
import { readBillEditState } from "../bill-editing.js";
import { leaveOpenBillsForStaffTx } from "../bills-left-for-staff.js";
import type { AdvanceVenue } from "./advance-bills.js";
import { inTx, send } from "./bill-venue.js";
import { billsSoldOnOldBox, closeBillsSoldOnOldBox } from "../copied-bill-return.js";
import { recordReturnBatchTx } from "../return-completion.js";
import { savePaymentDifference } from "../return-payment-differences.js";
import { returnDigest } from "../return-records.js";
import { provisionDayCloseVenue } from "./day-close-reopened-steps.js";
import { billRevisionOf } from "./split-after-print-fixture.js";
import { takeOver as recordSuccessor } from "./taken-over.js";

/** A box that files, for another to take over from ({@link takeOverOnCopy}). */
export async function provisionOldBox(db: Database): Promise<AdvanceVenue> {
  const old = await provisionDayCloseVenue(db);
  await stampDeployment(db, "preproduction");
  return old;
}

/** The box that takes over from `from`, on a last copy made now; `from` can go on alone. */
export async function takeOverOnCopy(
  from: AdvanceVenue,
  series = "N",
  scenario: "controlled" | "emergency" = "emergency",
): Promise<AdvanceVenue> {
  const folder = await mkdtemp(join(tmpdir(), "taken-over-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  from.venue.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const { venue: db, close } = await openVenueDatabase(folder);
  onTestFinished(close);
  const cfg = { ...from.venue.cfg };
  const activatedAt = new Date().toISOString();
  await recordSuccessor(
    { ...from.venue, db, cfg },
    { series, standard: true, scenario, activatedAt },
  );
  if (scenario === "emergency")
    await withTransaction(db, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  const environment = "preproduction";
  const { clock, appWith } = from.venue;
  const backend = new VerifactuBackend({
    clock,
    db,
    environment,
    deploymentEnvironment: environment,
  });
  const app = appWith({ backend, box: { db, cfg } });
  return { ...from, venue: { ...from.venue, db, cfg, backend, app } };
}

/** The records `old` made come back to `to` at `now`, as when the old box is switched on again. */
export async function comesBack(
  old: AdvanceVenue,
  to: AdvanceVenue,
  now = new Date(),
): Promise<void> {
  const source = old.venue.cfg.nodeId;
  const originals = await inTx(old.venue, (tx) => returns.readReturnedOriginals(tx, source));
  for (const batch of returns.makeReturnedBatches(originals))
    expect(
      await inTx(to.venue, (tx) => returns.receiveReturnedOriginals(tx, source, batch, now)),
    ).toMatchObject({ complete: true });
}

/** {@link comesBack} as the receiving route does it: what differs in the payments is kept, and a
 * bill the old box sold closes by itself. Whether each batch was complete. */
export async function returnedTo(to: AdvanceVenue, old: AdvanceVenue): Promise<boolean[]> {
  const { db, cfg } = to.venue;
  const source = old.venue.cfg.nodeId;
  const [takeover] = db.all<{ id: string }>(
    sql`select operation_id as id from handover_activations where source_node_id = ${source}`,
  );
  const originals = await inTx(old.venue, (tx) => returns.readReturnedOriginals(tx, source));
  const batches = returns.makeReturnedBatches(originals);
  const inventory = returnDigest(batches.length);
  const complete: boolean[] = [];
  for (const [index, batch] of batches.entries()) {
    const now = new Date();
    await inTx(to.venue, async (tx) => {
      const recordDifference = (row: Parameters<typeof savePaymentDifference>[2]) =>
        savePaymentDifference(tx, takeover!.id, row, now);
      const own = { recordDifference };
      const got = await returns.receiveReturnedOriginals(tx, source, batch, now, { own });
      complete.push(got.complete);
      const mark = { operationId: takeover!.id, inventory, index, count: batches.length };
      if (got.complete) await recordReturnBatchTx(tx, { ...mark, digest: returnDigest(index) });
      const origin = jobOrigin("handover_return");
      const sold = await billsSoldOnOldBox(db, () => {});
      await closeBillsSoldOnOldBox(tx, { ...cfg, origin }, sold, () => {});
    });
  }
  return complete;
}

/** Staff answer "Has this table paid?" with no: service goes on at this box. */
export async function answerNotPaid({ venue }: AdvanceVenue, billId: string): Promise<void> {
  const edit = await inTx(venue, (tx) => readBillEditState(tx, billId));
  const { editorVersion, draftId, draftRevision } = edit;
  const answer = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/copied-bill-answer`,
    {
      expectedRevision: await billRevisionOf(venue, billId),
      expectedEdit: { billId, editorVersion, draftId, draftRevision },
      answer: "normal",
    },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

const centsOf = (amount: string) => decimalToCents(decimal(amount));

/** A stand-in for AEAT. */
export function standInAgency() {
  const aeat = createFakeAeat({ tiempoEsperaInicial: 1 });
  // Two days on, past the day close that dates a correction.
  let at = Date.now() + 2 * 86_400_000;
  const keyOf = (db: Database, id: string) => {
    const { issuerTaxId, number, issuedOn } = records.filedInvoiceOf(db, id);
    return `${issuerTaxId}|${number}|${issuedOn}`;
  };
  return {
    /** Refuses the invoice `saleId`: by default it does not know the customer. */
    refuse: ({ venue: { db } }: AdvanceVenue, saleId: string, code = 1239) =>
      aeat.reject(keyOf(db, saleId), code, ""),
    async file({ venue: { db } }: AdvanceVenue) {
      at += 120_000;
      aeat.setServerNow(new Date(at));
      const resolveClient = () => Promise.resolve(aeat.client());
      const seat = { db, environment: "preproduction" as const, resolveClient };
      await drain({ ...seat, skipRetryMs: DEFAULT_SKIP_RETRY_MS }, new Date(at));
    },
    async compare({ venue: { db, cfg, clock } }: AdvanceVenue) {
      const [taxpayer] = db.all<{ id: string }>(sql`select tax_id as id from taxpayer`);
      const box = { nodeId: cfg.nodeId, environment: "preproduction" as const };
      const scope = await reconciliationScope(db, { ...box, taxpayerId: taxpayer!.id });
      const seat = { db, clock, scope, resolveClient: () => Promise.resolve(aeat.client()) };
      const often = { retryMs: DEFAULT_SKIP_RETRY_MS, includeCurrentPeriod: true };
      const { periods } = await createReconciliationSweep({ ...seat, ...often })(new Date(at));
      return periods.flatMap(({ result }) => (result?.checked ? [result] : []));
    },
    /** What it accepted comes to, less what each record says it replaces. */
    holds({ venue: { db } }: AdvanceVenue): string {
      const held = new Set(aeat.stored().map(({ key }) => key));
      const cents = db
        .all<{ id: string }>(sql`select id from sales`)
        .filter(({ id }) => held.has(keyOf(db, id)))
        .map(({ id }) => records.filedInvoiceOf(db, id))
        .reduce(
          (sum, { total, rectifiedAmount: off }) =>
            sum + centsOf(total) - centsOf(off?.base ?? "0") - centsOf(off?.vat ?? "0"),
          0,
        );
      return centsToDecimal(cents);
    },
  };
}
