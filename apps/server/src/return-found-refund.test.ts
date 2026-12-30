import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { expect, it, onTestFinished } from "vitest";
import { openVenueDatabase, refunds, returnedRefundMatches, stampDeployment } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { closedBillMoney } from "./closed-bill-money.js";
import { storeFoundRefunds } from "./found-refunds.js";
import { sweepInvoiceCorrections } from "./invoice-correction-alerts.js";
import { returnMoney, warnMissingMoney } from "./return-money-alert.js";
import { advanceBills, provisionAdvanceVenue } from "./testing/advance-bills.js";
import {
  fiscalRecordCount,
  inTx,
  provisionBillVenue,
  send,
  tabWith,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import * as cancel from "./testing/cancel-line.js";
import * as sale from "./testing/full-invoice-give-back.js";
import { takeOver as recordSuccessor } from "./testing/taken-over.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const first = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
const MADE_AT = new Date("2026-07-20T10:00:00.000Z");

/** The box that takes over from `from` on a copy made now; `from` can go on alone. */
async function takeOver(from: BillVenue, series: string): Promise<BillVenue> {
  const folder = await mkdtemp(join(tmpdir(), "found-return-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  from.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const { venue: db, close } = await openVenueDatabase(folder);
  onTestFinished(close);
  const cfg = { ...from.cfg };
  await recordSuccessor({ ...from, db, cfg }, { series, scenario: "emergency" });
  const environment = "preproduction";
  const seat = { clock: from.clock, db, environment, deploymentEnvironment: environment } as const;
  const backend = new VerifactuBackend(seat);
  return { ...from, db, cfg, backend, app: from.appWith({ backend, box: { db, cfg } }) };
}

/** A 25.00 receipt paid by card, and the box that took over on a copy made then. */
async function twoBoxes() {
  const old = await provisionBillVenue(first.db);
  await stampDeployment(first.db, "preproduction");
  const billId = await tabWith(old, "Steak");
  await takeContribution(old, billId, "25.00", { method: "card" });
  const saleId = await sale.saleOf(old, billId);
  return {
    old,
    now: await takeOver(old, "N"),
    billId,
    saleId,
    card: sale.tenderOf(old, saleId, "card"),
  };
}

/** Gives `amount` back to the card and corrects the receipt. */
async function giveBack(box: BillVenue, saleId: string, amount: string, way: string) {
  const request = sale.ask("goodwill", amount, { way });
  const reason = await inTx(box, (tx) => cancel.reasonIdOf(tx, cancel.GIVE_AWAY_REASON));
  const body = await sale.giveBackBody(box, box.cookie, saleId, request, reason);
  const override = { personId: box.adminId, pin: "1234" };
  const url = `/api/transactions/${saleId}/give-back`;
  const answer = await send(box.app, box.cookie, "POST", url, { ...body, override });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return box.db.select().from(refunds).all().at(-1)!;
}

/** A card refund of 5.00 whose answer never reached `box`: left waiting, given up, or confirmed by
 * hand and its correction filed. */
async function unheard(
  box: BillVenue,
  saleId: string,
  way: string,
  state: "pending" | "completed" | "failed" = "completed",
  amount = "5.00",
) {
  box.card.scriptNextRefund({ made: "completed", answer: "throw" });
  const { id, createdAt } = await giveBack(box, saleId, amount, way);
  if (state !== "pending")
    box.db.run(sql`update refunds set state = ${state},
      ${sql.identifier(`${state}_at`)} = ${createdAt} where id = ${id}`);
  expect(box.db.select().from(refunds).all().at(-1)).toMatchObject({
    state,
    providerRefundRef: null,
    sendCount: 1,
  });
  if (state === "completed")
    await sweepInvoiceCorrections({ ...box, admission: testTradingAdmission() }, new Date());
  return id;
}

/** `box` learns that the provider lists these refunds of the bill's payment. */
const finds = (box: BillVenue, ...listed: (readonly [string, string])[]) =>
  findsOn(box, box.db.get<{ id: string }>(sql`select id from payments`)!.id, ...listed);

const findsOn = (box: BillVenue, paymentId: string, ...listed: (readonly [string, string])[]) =>
  inTx(box, (tx) =>
    storeFoundRefunds(
      tx,
      { nodeId: box.cfg.nodeId, now: new Date() },
      paymentId,
      listed.map(([providerRefundRef, amount]) => ({
        providerRefundRef,
        amount: decimal(amount),
        at: MADE_AT,
      })),
    ),
  );

/** `from`'s records come back to `to`, which finds no difference between the two boxes' payments. */
async function comesBack(from: BillVenue, to: BillVenue) {
  const source = from.cfg.nodeId;
  const originals = await inTx(from, (tx) => returns.readReturnedOriginals(tx, source));
  const recordDifference = (row: object) => Promise.reject(new Error(JSON.stringify(row)));
  for (const batch of returns.makeReturnedBatches(originals))
    expect(
      await inTx(to, (tx) =>
        returns.receiveReturnedOriginals(tx, source, batch, new Date(), {
          own: { recordDifference },
        }),
      ),
    ).toMatchObject({ complete: true });
}

const rowsOn = (box: BillVenue) =>
  box.db.all<{ source: string; state: string; cents: number }>(sql`
    select source, state, applied_amount + tip_amount as cents from refunds order by source, state`);
const matchesOn = (box: BillVenue) => box.db.select().from(returnedRefundMatches).all();
const owedOn = async (box: BillVenue, billId: string) =>
  (await inTx(box, (tx) => closedBillMoney(tx, [billId]))).get(billId)!.owed;

const FOUND = (cents: number) => ({ source: "payment_check", state: "completed", cents });
const GIVEN = { source: "device", state: "completed", cents: 500 };

it("counts once a refund both boxes hold, and records that they are the same", async () => {
  const { old, now, billId, saleId, card } = await twoBoxes();
  const given = await giveBack(old, saleId, "5.00", card);
  const [found] = await finds(now, [given.providerRefundRef!, "5.00"]);
  expect(await owedOn(now, billId)).toBe(500);
  const before = fiscalRecordCount(now);

  await comesBack(old, now);

  const match = { returnedRefundId: given.id, nodeId: old.cfg.nodeId, refundId: found };
  expect(rowsOn(now)).toEqual([FOUND(500)]);
  expect(matchesOn(now)).toEqual([match]);
  // The old box's correction, already filed there.
  expect(fiscalRecordCount(now)).toBe(before + 1);
  expect(await owedOn(now, billId)).toBe(0);
  await comesBack(old, now);
  expect(rowsOn(now)).toEqual([FOUND(500)]);
  expect(matchesOn(now)).toEqual([match]);
});

it.each([
  ["still waiting for its answer", "pending", "5.00", [FOUND(500)], 1],
  ["confirmed by hand", "completed", "5.00", [FOUND(500)], 1],
  ["confirmed by hand, of another amount", "completed", "4.00", [GIVEN, FOUND(400)], 0],
  ["given up as failed", "failed", "5.00", [FOUND(500)], 0],
] as const)("the old box's refund %s", async (_name, state, amount, stored, matches) => {
  const { old, now, saleId, card } = await twoBoxes();
  await unheard(old, saleId, card, state);
  await finds(now, ["found-here", amount]);

  await comesBack(old, now);

  expect(rowsOn(now)).toEqual(stored);
  expect(matchesOn(now)).toHaveLength(matches);
});

it("keeps the old box's refund beside an equal one this box sent itself", async () => {
  const { old, now, saleId, card } = await twoBoxes();
  await unheard(old, saleId, card);
  await giveBack(now, saleId, "5.00", card);

  await comesBack(old, now);

  expect(rowsOn(now)).toEqual([GIVEN, GIVEN]);
  expect(matchesOn(now)).toEqual([]);
});

it("keeps the old box's refund beside an equal one that box had found itself", async () => {
  const { old, saleId, card } = await twoBoxes();
  await finds(old, ["in-app", "5.00"]);
  const now = await takeOver(old, "M");
  await unheard(old, saleId, card, "completed", "10.00");

  await comesBack(old, now);

  expect(rowsOn(now)).toEqual([GIVEN, FOUND(500)]);
  expect(matchesOn(now)).toEqual([]);
});

it("keeps the old box's refund beside an equal one found on the bill's other card", async () => {
  const old = await provisionBillVenue(first.db);
  await stampDeployment(first.db, "preproduction");
  const billId = await tabWith(old, "Steak");
  await takeContribution(old, billId, "12.00", { method: "card" });
  await takeContribution(old, billId, "13.00", { method: "card" });
  const saleId = await sale.saleOf(old, billId);
  const now = await takeOver(old, "N");
  const [one, other] = old.db.all<{ tender: string; payment: string }>(sql`
    select t.id as tender, p.id as payment from tenders t
    join payments p on p.bill_payment_id = t.bill_payment_id order by t.amount`);
  await unheard(old, saleId, one!.tender);
  await findsOn(now, other!.payment, ["in-app", "5.00"]);

  await comesBack(old, now);

  expect(rowsOn(now)).toEqual([GIVEN, FOUND(500)]);
  expect(matchesOn(now)).toEqual([]);
});

it("does not list as missing money a refund it matched", async () => {
  const fixture = await provisionAdvanceVenue(first.db);
  const old = fixture.venue;
  await stampDeployment(first.db, "preproduction");
  const { seated, cardDeposit } = advanceBills(() => fixture);
  const deposit = await cardDeposit(await seated("Grill for two"), "22.00", "reader");
  const now = await takeOver(old, "N");
  const given = await giveBack(old, deposit, "5.00", sale.tenderOf(old, deposit, "card"));
  await finds(now, [given.providerRefundRef!, "5.00"]);
  const { money } = await inTx(old, returnMoney);
  expect(money).toMatchObject({ ids: expect.arrayContaining([given.id]) });
  await comesBack(old, now);

  await inTx(now, (tx) => warnMissingMoney(tx, money, new Date(), () => {}));

  const missing = sql`select id from incidents where code = 'bill.returned_payment_conflict'`;
  expect(now.db.all(missing)).toEqual([]);
});

it("counts once a refund both boxes found at the provider", async () => {
  const { old, now, saleId, card } = await twoBoxes();
  await finds(old, ["in-app", "5.00"]);
  await giveBack(old, saleId, "9.00", card);
  await finds(now, ["in-app", "5.00"]);

  await comesBack(old, now);

  expect(rowsOn(now)).toEqual([{ ...GIVEN, cents: 400 }, FOUND(500)]);
  expect(matchesOn(now)).toEqual([]);
});

/** Two boxes that each gave 5.00 back without hearing the answer, and the one trading now. */
async function threeBoxes() {
  const { old, now: second, saleId, card } = await twoBoxes();
  const third = await takeOver(second, "M");
  return { old, second, third, saleId, card };
}

it("matches each of two earlier boxes' refunds to one of its own", async () => {
  const { old, second, third, saleId, card } = await threeBoxes();
  const given = [await unheard(old, saleId, card), await unheard(second, saleId, card)];
  const found = await finds(third, ["one", "5.00"], ["two", "5.00"]);

  await comesBack(old, third);
  await comesBack(second, third);

  expect(rowsOn(third)).toEqual([FOUND(500), FOUND(500)]);
  const matches = matchesOn(third);
  expect(matches.map((row) => row.returnedRefundId).sort()).toEqual([...given].sort());
  expect(matches.map((row) => row.refundId).sort()).toEqual([...found].sort());
});

it("keeps the second box's refund where the only one found was the first box's", async () => {
  const { old, second, third, saleId, card } = await threeBoxes();
  const given = await unheard(old, saleId, card);
  await unheard(second, saleId, card);
  await finds(third, ["one", "5.00"]);

  await comesBack(old, third);
  await comesBack(second, third);

  expect(rowsOn(third)).toEqual([GIVEN, FOUND(500)]);
  expect(matchesOn(third).map((row) => row.returnedRefundId)).toEqual([given]);
});

it("matches the first box's refund where the second had found it too", async () => {
  const { old, second, third, saleId, card } = await threeBoxes();
  const given = await unheard(old, saleId, card);
  await finds(second, ["one", "5.00"]);
  await giveBack(second, saleId, "9.00", card);
  await finds(third, ["one", "5.00"]);

  await comesBack(second, third);
  await comesBack(old, third);

  expect(rowsOn(third)).toEqual([{ ...GIVEN, cents: 400 }, FOUND(500)]);
  expect(matchesOn(third).map((row) => row.returnedRefundId)).toEqual([given]);
});

it.each(["first", "second"])(
  "counts once a refund the second box had found, when the %s box's records come back first",
  async (earlier) => {
    const { old, second, third, saleId, card } = await threeBoxes();
    const given = await giveBack(old, saleId, "5.00", card);
    await finds(second, [given.providerRefundRef!, "5.00"]);
    await giveBack(second, saleId, "9.00", card);

    const boxes = earlier === "first" ? [old, second] : [second, old];
    for (const box of boxes) await comesBack(box, third);

    expect(
      rowsOn(third)
        .map((row) => row.cents)
        .sort(),
    ).toEqual([400, 500]);
  },
);
