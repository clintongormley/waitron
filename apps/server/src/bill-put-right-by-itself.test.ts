import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { loadKeyRing } from "@waitron/credentials";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { AppError } from "@waitron/shared";
import { completeBillPayment, failBillPayment } from "./bill-payment-settlement.js";
import { establishNodeIdentity } from "./node-identity.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, strandedPending } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { createTable } from "./testing/live-table.js";
import { ONE_RECORD_A_BATCH, returningOver } from "./testing/returning-box.js";
import { printBill, serve, split } from "./testing/split-after-print-fixture.js";
import { answerNotPaid, provisionOldBox, takeOverOnCopy } from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  add,
  fullSeriesOn,
  madeFull,
  money,
  papersOut,
  print,
  reopen,
  steps,
  takeOff,
  type Step,
} from "./testing/bill-steps.js";
import "./errors.js";

const migrations = migrationOptionsFor(manifestSets(), null);
const first = useVenueDb({ migrations, timeoutMs: 120_000 });
const second = useVenueDb({ migrations, timeoutMs: 120_000 });
const ring = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 10).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});
const nodes = () => ({ old: first.node, spare: second.node, ring });
const returning = returningOver(nodes);
const returningOneByOne = returningOver(nodes, ONE_RECORD_A_BATCH);

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const cash = (box: AdvanceVenue, id: string, amount: string) =>
  on(box).settled.pay(id, "cash", amount);
const partyOf = (box: AdvanceVenue, billId: string) => ({ partyId: on(box).partyOf(billId) });

async function oldBox(): Promise<AdvanceVenue> {
  const old = await provisionOldBox(first.db);
  const { db, cfg } = old.venue;
  await establishNodeIdentity({ ownerDb: db, node: first.node, ring }, cfg.nodeId);
  return old;
}

/** The old box's records come back over the route that receives them; `twice` when its first try
 * never hears the answer. */
async function news(old: AdvanceVenue, box: AdvanceVenue, twice = false) {
  if (twice) {
    const unheard = () => Promise.reject(new Error("the answer was lost"));
    const pass = await returning(old.venue, box.venue, undefined, undefined, unheard);
    expect(await pass().catch(String)).not.toBe("confirmed");
  }
  expect(await (await returning(old.venue, box.venue))()).toBe("confirmed");
  papersOut(box);
}

/** The next night's day close, which `looks` some minutes after its first look. */
function dayClose(box: AdvanceVenue) {
  const at = Date.now() + 86_400_000;
  const stuckBills: { current: readonly string[] } = { current: [] };
  const job = newDayCloseJob(box.venue, { at: new Date(at), stuckBills });
  return { stuckBills, looks: (after: number) => job.pass(new Date(at + after * 60_000)) };
}
const nights = async (box: AdvanceVenue) => expect(await dayClose(box).looks(0)).toBe(null);

type Receipt = "printed" | "filed by the day close";
async function receiptHere(box: AdvanceVenue, billId: string, how: Receipt) {
  on(box).ok(await serve(box.venue, partyOf(box, billId), billId));
  if (how === "printed") on(box).ok(await printBill(box.venue, partyOf(box, billId), billId, true));
  else await nights(box);
  papersOut(box);
}

/** Every document on the box, in cents, in order. */
const documents = ({ venue: { db } }: AdvanceVenue) =>
  db.all<{ total: number }>(sql`select total from sales order by rowid`).map(({ total }) => total);
/** What every document on the box comes to at each VAT rate, in cents. */
const byRate = ({ venue: { db } }: AdvanceVenue) =>
  Object.fromEntries(
    db
      .all<{ rate: string; cents: number }>(
        sql`select v.value ->> 'rate' as rate,
          cast(round(sum((v.value ->> 'base') + (v.value ->> 'tax')) * 100) as integer) as cents
          from sales, json_each(vat_breakdown) v group by 1`,
      )
      .map(({ rate, cents }) => [rate, cents]),
  );
/** An unpaid 35.00 bill that staff here said was not paid, and the old box sold. */
async function soldThere(here?: Step, printedThere = false) {
  const old = await oldBox();
  const billId = await on(old).advances.seated("Salad bowl", "Wine", "Small plate");
  if (printedThere) await receiptHere(old, billId, "printed");
  const box = await takeOverOnCopy(old);
  await answerNotPaid(box, billId);
  await here?.(box, billId);
  await cash(old, billId, "35.00");
  await news(old, box);
  return { box, billId };
}

it.each([false, true])(
  "closes a bill the old box sold though staff here said Not paid, its receipt printed there first: %s",
  async (printed) => {
    const { box, billId } = await soldThere(undefined, printed);
    expect(on(box).billOf(billId).status).toBe("abandoned");
    await nights(box);
    expect(documents(box)).toEqual([3500]);
    expect(byRate(box)).toEqual({ "10.00": 3500 });
  },
);

it.each<Receipt>(["printed", "filed by the day close"])(
  "leaves staff a bill the old box sold whose receipt was %s here, to reopen and take back",
  async (how) => {
    const { box, billId } = await soldThere((at, id) => receiptHere(at, id, how));
    expect(await money(box, billId)).toBe("placed 35.00, 35.00 owed, 0.00 over");
    expect(documents(box)).toEqual([3500, 3500]);
    if (how === "printed") {
      const off = ["Salad bowl", "Wine", "Small plate"].map(takeOff);
      await steps(reopen, ...off, print)(box, billId);
    } else {
      // Left unpaid by the day close, it goes back onto its table as a new bill.
      const { cookie, app, zoneId } = box.venue;
      const table = await inTx(box.venue, (tx) => createTable(tx, { label: "T-new", zoneId }));
      const onto = { to: { tableId: table.id }, otherPartyId: null, expectedEdits: [] };
      on(box).ok(await split(box.venue, billId, cookie, app, onto));
    }
    expect(documents(box)).toEqual([3500, 3500, -3500]);
    expect(byRate(box)).toEqual({ "10.00": 3500 });
  },
);

it.each<[string, Step, number[]]>([
  ["made that receipt a full invoice", steps(fullSeriesOn, madeFull), [3500, -3500, 3500]],
  [
    "took a dish off that receipt and sold it again",
    steps(reopen, takeOff("Small plate"), print, reopen, add("Small plate"), print),
    [3500, -500, 500],
  ],
])(
  "leaves staff one whose receipt was printed before the switch once this box %s",
  async (_, here, filed) => {
    const { box, billId } = await soldThere(here, true);
    expect(on(box).billOf(billId).status).toBe("placed");
    expect(documents(box)).toEqual(filed);
    expect(byRate(box)).toEqual({ "10.00": 3500 });
  },
);

const takePayment = async (box: AdvanceVenue, billId: string, advanceSaleId: string) => {
  const { app, cookie } = box.venue;
  const body = { submissionId: randomUUID(), advanceSaleId };
  const url = `/api/working-orders/${billId}/booking-payments`;
  on(box).ok(await send(app, cookie, "POST", url, body));
};

/** A 15.00 meal on the old box, booked with a 10.00 payment. */
async function bookedThere() {
  const old = await oldBox();
  const dishes = Array<string>(3).fill("Small plate");
  const party = { dishes, amount: "10.00", invoice: "ticket" } as const;
  return { old, dishes, ...(await bookedParty(old, "Set dinner", party)) };
}

/** {@link bookedThere}, this box taking the payment for it while the old box still holds it. */
async function booked() {
  const { old, billId, advanceSaleId } = await bookedThere();
  const box = await takeOverOnCopy(old);
  await answerNotPaid(box, billId);
  await takePayment(box, billId, advanceSaleId);
  return { old, box, billId, advanceSaleId };
}

/** What the old box files on the 10.00 payment it gives back, keeps as a charge for not coming,
 * gives 8.00 of back and keeps 2.00 of as a tip, or gives half of back. */
const TAKEN_BACK = { given_back: [-1000], kept: [-1000], tip: [-800, -200], half: [-500] };
type Outcome = keyof typeof TAKEN_BACK;
const OUTCOMES: Outcome[] = ["given_back", "kept", "tip"];
type Booked = Pick<Awaited<ReturnType<typeof booked>>, "old" | "billId" | "advanceSaleId">;

async function credited({ old, billId, advanceSaleId }: Booked, outcome: Outcome) {
  if (outcome === "half") return halfBack(old, billId, advanceSaleId);
  if (outcome === "tip") return restKeptAsTip(old, billId, advanceSaleId);
  registerModulePermissions(BOOKINGS_PERMISSIONS);
  const who = { method: "password", personId: old.venue.adminId } as const;
  const { token } = await inTx(old.venue, (tx) => startManagementSession(tx, who));
  const dashboard = bookingPaymentCredit(
    () => old.venue,
    () => token,
  );
  expect(await dashboard.credit([advanceSaleId], { outcome })).toHaveLength(1);
}

/** Takes `plates` off the bill and gives `amount` of its payment back. */
async function giveBack(box: AdvanceVenue, billId: string, plates: number, amount: string) {
  await steps(...Array<Step>(plates).fill(takeOff("Small plate")))(box, billId);
  const [payment] = (await on(box).onAdvance.balance(billId)).payments;
  const given = { overpaid: true, outside: true } as const;
  on(box).ok(await on(box).settled.refund(billId, payment!.id, amount, given));
}

/** The old box takes the payment on its copy of the bill, then gives 5.00 of it back. */
async function halfBack(old: AdvanceVenue, billId: string, advanceSaleId: string) {
  await takePayment(old, billId, advanceSaleId);
  await giveBack(old, billId, 2, "5.00");
}

async function restKeptAsTip(old: AdvanceVenue, billId: string, advanceSaleId: string) {
  await takePayment(old, billId, advanceSaleId);
  await giveBack(old, billId, 3, "8.00");
  const { app, cookie } = old.venue;
  const url = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
  const rest = { submissionId: randomUUID(), overpaid: "2.00" };
  on(old).ok(await send(app, cookie, "POST", url, rest));
}

async function paidAndFiled(box: AdvanceVenue, billId: string, due: string) {
  await cash(box, billId, due);
  expect(await money(box, billId)).toBe("settled 15.00, 0.00 owed, 0.00 over");
  expect(on(box).onAdvance.filedByRate(billId)).toEqual({ "10.00": 1500 });
}

for (const outcome of [...OUTCOMES, "half"] as const)
  it.each<Receipt>(["printed", "filed by the day close"])(
    `corrects the 5.00 receipt %s here once the old box's records say the payment was ${outcome}`,
    async (how) => {
      const { old, box, billId, advanceSaleId } = await booked();
      await receiptHere(box, billId, how);
      expect(documents(box)).toEqual([1000, 500]);
      await credited({ old, billId, advanceSaleId }, outcome);
      await news(old, box, true);
      const [due, corrected] = outcome === "half" ? ["10.00", 500] : ["15.00", 1000];
      expect(await money(box, billId)).toBe(`placed 15.00, ${due} owed, 0.00 over`);
      expect(documents(box)).toEqual([1000, 500, ...TAKEN_BACK[outcome], corrected]);
      expect(on(box).reopeningOf(billId)).toMatchObject({ how: "day_close", closedBy: null });
      expect(box.venue.db.all(sql`select id from bill_reopenings`)).toHaveLength(1);
      const sources = await on(box).correctionsOf(billId);
      expect(sources.map(({ source }) => source)).toEqual(["business_day_close"]);
      const { app, cookie } = box.venue;
      const url = `/api/transactions/${sources[0]!.id}/receipt`;
      const receipt = (await send(app, cookie, "GET", url)).json;
      expect(receipt).toMatchObject({ billId });
      expect(receipt).not.toHaveProperty("closedByBox");
      await paidAndFiled(box, billId, due);
    },
  );

it.each(OUTCOMES)(
  "charges the whole meal when the payment was %s before anything was printed here",
  async (outcome) => {
    const { old, box, billId, advanceSaleId } = await booked();
    await credited({ old, billId, advanceSaleId }, outcome);
    await news(old, box);
    expect(await money(box, billId)).toBe("open 15.00, 15.00 owed, 0.00 over");
    await paidAndFiled(box, billId, "15.00");
    expect(documents(box)).toEqual([1000, ...TAKEN_BACK[outcome], 1500]);
  },
);

async function cardEnds(box: AdvanceVenue, card: string, end: string) {
  const { db, cfg, backend, clock } = box.venue;
  const deps = { admission: testTradingAdmission(), db, backend, clock };
  const ends = end.endsWith("is refused") ? failBillPayment : completeBillPayment;
  await inTx<unknown>(box.venue, (tx) => ends(tx, deps, cfg, card, new Date()));
  papersOut(box);
}

it.each([
  ["goes through", "10.00"],
  ["is refused", "15.00"],
])("corrects the receipt only once a waiting 5.00 card %s", async (end, due) => {
  const { old, box, billId, advanceSaleId } = await booked();
  await receiptHere(box, billId, "filed by the day close");
  const card = await strandedPending(box.venue, billId, 500);
  await credited({ old, billId, advanceSaleId }, "given_back");
  await news(old, box);
  const { looks, stuckBills } = dayClose(box);
  expect([await looks(0), stuckBills.current]).toEqual([null, []]);
  expect([await looks(61), stuckBills.current]).toEqual([null, [billId]]);
  expect(documents(box)).toEqual([1000, 500, -1000]);
  await cardEnds(box, card, end);
  expect(await money(box, billId)).toBe(`placed 15.00, ${due} owed, 0.00 over`);
  expect(documents(box)).toEqual([1000, 500, -1000, 1000]);
  await paidAndFiled(box, billId, due);
});

it.each([true, false])(
  "corrects at the day close a receipt that could not be dated at the return, if a record came back: %s",
  async (back) => {
    const { old, box, billId, advanceSaleId } = await booked();
    await receiptHere(box, billId, "printed");
    await credited({ old, billId, advanceSaleId }, "given_back");
    const waiting = vi
      .spyOn(box.venue.backend, "refuseUntilRecordable")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    await news(old, box);
    expect(documents(box)).toEqual([1000, 500, -1000]);
    waiting.mockRestore();
    if (!back) box.venue.db.run(sql`delete from returned_rows`);
    const { looks, stuckBills } = dayClose(box);
    if (back) {
      const refusal = new AppError("sale.correction_unsupported", { saleId: advanceSaleId });
      vi.spyOn(box.venue.backend, "refuseUntilRecordable").mockRejectedValueOnce(refusal);
      expect([await looks(0), stuckBills.current]).toEqual([refusal.code, [billId]]);
    }
    expect([await looks(1), stuckBills.current]).toEqual([null, []]);
    const shown = back ? "15.00, 15.00 owed, 0.00 over" : "5.00, -5.00 owed, 5.00 over";
    expect(await money(box, billId)).toBe(`placed ${shown}`);
    expect(documents(box)).toEqual([1000, 500, -1000, ...(back ? [1000] : [])]);
    if (back) await paidAndFiled(box, billId, "15.00");
  },
);

it.each(OUTCOMES)(
  "leaves a bill paid before the payment was %s at 5.00, and asks 10.00 once reopened",
  async (outcome) => {
    const { old, box, billId, advanceSaleId } = await booked();
    await receiptHere(box, billId, "printed");
    await cash(box, billId, "5.00");
    await credited({ old, billId, advanceSaleId }, outcome);
    await news(old, box);
    expect(await money(box, billId)).toBe("settled 5.00, 0.00 owed, 0.00 over");
    expect(documents(box)).toEqual([1000, 500, ...TAKEN_BACK[outcome]]);
    await reopen(box, billId);
    expect(await money(box, billId)).toBe("open 15.00, 10.00 owed, 0.00 over");
    await paidAndFiled(box, billId, "10.00");
  },
);

/** The old box took the 10.00 off its 5.00 receipt, gave it back, corrected the receipt to 15.00 and
 * was paid. Its records stop coming once the give-back is here; answers a pass that sends them all. */
async function givenBackHalfHeard(here?: Step) {
  const { old, dishes, billId, advanceSaleId } = await bookedThere();
  await takePayment(old, billId, advanceSaleId);
  await receiptHere(old, billId, "printed");
  const box = await takeOverOnCopy(old);
  await answerNotPaid(box, billId);
  await here?.(box, billId);
  await reopen(old, billId);
  await giveBack(old, billId, 3, "10.00");
  await steps(...dishes.map(add), print)(old, billId);
  await cash(old, billId, "15.00");
  expect(documents(old)).toEqual([1000, 500, -1000, 1000]);
  const half = async () => {
    if (documents(box).includes(-1000)) throw new Error("the line went down");
  };
  const pass = await returningOneByOne(old.venue, box.venue, undefined, undefined, half);
  expect(await pass()).not.toBe("confirmed");
  const rest = async () => {
    const again = await returningOneByOne(old.venue, box.venue);
    // The 15.00 paid is refused while the 5.00 receipt's correction is not here yet.
    await again();
    return again();
  };
  return { box, billId, rest };
}

it.each([
  ["nothing", "confirmed", "abandoned", []],
  ["a 5.00 card that goes through", "clash", "settled", ["handover.payment_difference"]],
  ["a 5.00 card that is refused", "confirmed", "abandoned", []],
  ["a day close", "confirmed", "abandoned", ["bill.closed_at_day_end"]],
])("files 15.00 once, %s coming between the two batches", async (between, answer, ...sees) => {
  let card: string | undefined;
  const { box, billId, rest } = await givenBackHalfHeard(async ({ venue }, id) => {
    if (between.includes("card")) card = await strandedPending(venue, id, 500);
  });
  if (card) await cardEnds(box, card, between);
  if (between === "a day close") await nights(box);
  expect(documents(box)).toEqual([1000, 500, -1000]);
  expect(await rest()).toBe(answer);
  const alerts = box.venue.db.all<{ code: string }>(sql`select code from incidents`);
  expect([on(box).billOf(billId).status, alerts.map(({ code }) => code)]).toEqual(sees);
  expect(documents(box)).toEqual([1000, 500, -1000, 1000]);
  expect(byRate(box)).toEqual({ "10.00": 1500 });
});

it("leaves the 5.00 receipt at the day close when the rest never comes, for staff to reopen", async () => {
  const { box, billId } = await givenBackHalfHeard();
  await nights(box);
  expect(await money(box, billId)).toBe("placed 5.00, -5.00 owed, 5.00 over");
  expect(documents(box)).toEqual([1000, 500, -1000]);
  await steps(reopen, print)(box, billId);
  await paidAndFiled(box, billId, "15.00");
});

/** What Pay and both pages of Bills say. */
async function moneyEverywhere(box: AdvanceVenue, billId: string) {
  const { app, cookie } = box.venue;
  const read = async (url: string) => (await send(app, cookie, "GET", url)).json;
  const { rows } = await read("/api/bills");
  const row = (rows as { workingOrderId: string }[]).find((bill) => bill.workingOrderId === billId);
  const said = [await read(`/api/bills/${billId}`), row].map((bill) => {
    const { total, paid, stillOwed } = bill as Record<string, string>;
    return `${total}, ${paid} paid, ${stillOwed} owed`;
  });
  return [await money(box, billId), ...said];
}

it.each<[string, string, string, number[], number]>([
  ["before the switch", "15.00, 10.00 owed", "15.00, 5.00 paid, 10.00 owed", [1000], 1500],
  // The old box took the two plates off as well, and nobody changed the bill here.
  ["here before the news", "5.00, 0.00 owed", "5.00, 5.00 paid, 0.00 owed", [], 500],
  ["here after the news", "5.00, 0.00 owed", "5.00, 5.00 paid, 0.00 owed", [], 500],
])(
  "says one figure of a paid bill reopened %s, whose 10.00 the old box gave back: %s",
  async (when, pay, bills, filed, stands) => {
    const { old, billId, advanceSaleId } = await bookedThere();
    await takePayment(old, billId, advanceSaleId);
    await cash(old, billId, "5.00");
    const before = when === "before the switch";
    if (before) await reopen(old, billId);
    const box = await takeOverOnCopy(old);
    if (before) await answerNotPaid(box, billId);
    else await reopen(old, billId);
    await giveBack(old, billId, 2, "10.00");
    await print(old, billId);
    if (when === "here before the news") await reopen(box, billId);
    await news(old, box);
    if (when === "here after the news") await reopen(box, billId);
    expect(await moneyEverywhere(box, billId)).toEqual([`open ${pay}, 0.00 over`, bills, bills]);
    await (before ? cash(box, billId, "10.00") : print(box, billId));
    const total = (stands / 100).toFixed(2);
    expect(await money(box, billId)).toBe(`settled ${total}, 0.00 owed, 0.00 over`);
    expect(documents(box)).toEqual([1000, 500, -1000, 0, ...filed]);
    expect(byRate(box)).toEqual({ "10.00": stands });
  },
);

// `due` is what the guest pays here before the bill is reopened.
it.each<[string, Outcome]>([
  ["0.00", "half"],
  ["10.00", "kept"],
  ["10.00", "tip"],
])("closes a bill both boxes gave back on, %s paid since, old box: %s", async (due, outcome) => {
  const { old, box, billId, advanceSaleId } = await booked();
  await giveBack(box, billId, 2, "5.00");
  await credited({ old, billId, advanceSaleId }, outcome);
  const since = due !== "0.00";
  if (since) {
    await news(old, box);
    expect(await money(box, billId)).toBe(`open 5.00, ${due} owed, 0.00 over`);
    await cash(box, billId, due);
  } else on(box).ok(await pressClose(box.venue, box.venue.cookie, billId));
  await reopen(box, billId);
  if (!since) await news(old, box);
  const [paid, owed] = since ? ["5.00", "0.00"] : ["0.00", "5.00"];
  const bills = `5.00, ${paid} paid, ${owed} owed`;
  const pay = `open 5.00, ${owed} owed, 0.00 over`;
  expect(await moneyEverywhere(box, billId)).toEqual([pay, bills, bills]);
  await print(box, billId);
  expect(on(box).reopeningOf(billId).how).not.toBeNull();
  // Closed with nothing owed, a bill whose payment covers it has a receipt for 0.00.
  const receipt = since ? [] : [0];
  const charged = outcome === "half" ? 500 : 1000;
  expect(documents(box)).toEqual([1000, -500, ...receipt, ...TAKEN_BACK[outcome], charged]);
  expect(byRate(box)).toEqual({ "10.00": 500 });
});
