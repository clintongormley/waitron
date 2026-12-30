import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it, vi } from "vitest";
import { BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { loadKeyRing } from "@waitron/credentials";
import { invoiceSeries } from "@waitron/db";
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
import { addDish } from "./testing/added-dish.js";
import { madeFullInvoiceOf } from "./testing/full-invoice-give-back.js";
import { createTable } from "./testing/live-table.js";
import { ONE_RECORD_A_BATCH, returningOver } from "./testing/returning-box.js";
import { printBill, serve, split } from "./testing/split-after-print-fixture.js";
import { answerNotPaid, provisionOldBox, takeOverOnCopy } from "./testing/taken-over-box.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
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

const DAY = 86_400_000;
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

// Reopen refuses a bill whose paper is still waiting.
function papersOut({ venue: { db } }: AdvanceVenue) {
  db.run(sql`update print_jobs set status = 'done', delivered_at = created_at
    where status = 'queued'`);
  db.run(sql`update invoice_deliveries set status = 'sent' where status = 'queued'`);
}

const nights = async (box: AdvanceVenue, days = 1) =>
  expect(await newDayCloseJob(box.venue, { at: new Date(Date.now() + days * DAY) }).pass()).toBe(
    null,
  );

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
async function money(box: AdvanceVenue, billId: string) {
  const { status, total, outstanding, overpaid } = await on(box).onAdvance.balance(billId);
  return `${status} ${total}, ${outstanding} owed, ${overpaid} over`;
}

/** An unpaid 35.00 bill that staff here said was not paid, and the old box sold. */
async function soldThere(
  here?: (box: AdvanceVenue, billId: string) => Promise<void>,
  printedThere = false,
) {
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

it("closes a bill the old box sold though staff here said Not paid, filing its 35.00 once", async () => {
  const { box, billId } = await soldThere();
  expect(on(box).billOf(billId).status).toBe("abandoned");
  await nights(box);
  expect(documents(box)).toEqual([3500]);
  expect(byRate(box)).toEqual({ "10.00": 3500 });
});

it.each<Receipt>(["printed", "filed by the day close"])(
  "leaves staff a bill the old box sold whose receipt was %s here, to reopen and take back",
  async (how) => {
    const { box, billId } = await soldThere((at, id) => receiptHere(at, id, how));
    expect(await money(box, billId)).toBe("placed 35.00, 35.00 owed, 0.00 over");
    expect(documents(box)).toEqual([3500, 3500]);
    if (how === "printed") {
      await on(box).reopen(billId);
      for (const dish of ["Salad bowl", "Wine", "Small plate"])
        await on(box).onAdvance.cancel(billId, dish);
      on(box).ok(await on(box).onAdvance.close(billId));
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

it("closes one whose receipt, printed before the switch, the old box was then paid for", async () => {
  const { box, billId } = await soldThere(undefined, true);
  expect(on(box).billOf(billId).status).toBe("abandoned");
  expect(documents(box)).toEqual([3500]);
  expect(byRate(box)).toEqual({ "10.00": 3500 });
});

it.each<[string, (box: AdvanceVenue, billId: string) => Promise<void>, number[]]>([
  [
    "made that receipt a full invoice",
    async ({ venue }, billId) => {
      const series = { nodeId: venue.cfg.nodeId, code: "NI", purpose: "full" } as const;
      await venue.db.insert(invoiceSeries).values(series);
      await madeFullInvoiceOf(venue, billId);
    },
    [3500, -3500, 3500],
  ],
  [
    "took a dish off that receipt and sold it again",
    async (box, billId) => {
      const { reopen, onAdvance, ok } = on(box);
      await reopen(billId);
      await onAdvance.cancel(billId, "Small plate");
      ok(await onAdvance.close(billId));
      papersOut(box);
      await reopen(billId);
      const dish = box.offerFor("Small plate");
      await addDish(box.venue, { ...partyOf(box, billId), tabId: billId }, dish, "fire");
      ok(await onAdvance.close(billId));
    },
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

/** A 15.00 meal for which this box takes a 10.00 booking payment the old box still holds. */
async function booked() {
  const old = await oldBox();
  const dishes = Array<string>(3).fill("Small plate");
  const party = { dishes, amount: "10.00", invoice: "ticket" } as const;
  const { billId, advanceSaleId } = await bookedParty(old, "Set dinner", party);
  const box = await takeOverOnCopy(old);
  await answerNotPaid(box, billId);
  await takePayment(box, billId, advanceSaleId);
  return { old, box, billId, advanceSaleId };
}

/** What the old box files on the 10.00 payment it gives back, keeps as a charge for not coming, or
 * gives 8.00 of back and keeps 2.00 of as a tip. */
const TAKEN_BACK = { given_back: [-1000], kept: [-1000], tip: [-800, -200] };
type Outcome = keyof typeof TAKEN_BACK;
const OUTCOMES: Outcome[] = ["given_back", "kept", "tip"];
type Booked = Pick<Awaited<ReturnType<typeof booked>>, "old" | "billId" | "advanceSaleId">;

async function credited({ old, billId, advanceSaleId }: Booked, outcome: Outcome) {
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
  for (let plate = 0; plate < plates; plate++)
    await on(box).onAdvance.cancel(billId, "Small plate");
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

/** The meal is paid and 15.00 stands filed for it. */
async function paidAndFiled(box: AdvanceVenue, billId: string, due: string) {
  await cash(box, billId, due);
  expect(await money(box, billId)).toBe("settled 15.00, 0.00 owed, 0.00 over");
  expect(on(box).onAdvance.filedByRate(billId)).toEqual({ "10.00": 1500 });
}

for (const outcome of OUTCOMES)
  it.each<Receipt>(["printed", "filed by the day close"])(
    `corrects the 5.00 receipt %s here once the old box's records say the payment was ${outcome}`,
    async (how) => {
      const { old, box, billId, advanceSaleId } = await booked();
      await receiptHere(box, billId, how);
      expect(documents(box)).toEqual([1000, 500]);
      await credited({ old, billId, advanceSaleId }, outcome);
      await news(old, box, true);
      expect(await money(box, billId)).toBe("placed 15.00, 15.00 owed, 0.00 over");
      expect(documents(box)).toEqual([1000, 500, ...TAKEN_BACK[outcome], 1000]);
      expect(on(box).reopeningOf(billId)).toMatchObject({ how: "day_close", closedBy: null });
      expect(box.venue.db.all(sql`select id from bill_reopenings`)).toHaveLength(1);
      const sources = await on(box).correctionsOf(billId);
      expect(sources.map(({ source }) => source)).toEqual(["business_day_close"]);
      await paidAndFiled(box, billId, "15.00");
    },
  );

it.each<Receipt>(["printed", "filed by the day close"])(
  "asks 10.00 after a receipt %s here once only 5.00 of the payment went back",
  async (how) => {
    const { old, box, billId, advanceSaleId } = await booked();
    await receiptHere(box, billId, how);
    await halfBack(old, billId, advanceSaleId);
    await news(old, box);
    expect(await money(box, billId)).toBe("placed 15.00, 10.00 owed, 0.00 over");
    expect(documents(box)).toEqual([1000, 500, -500, 500]);
    await paidAndFiled(box, billId, "10.00");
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
  const ends = end === "is refused" ? failBillPayment : completeBillPayment;
  await inTx<unknown>(box.venue, (tx) => ends(tx, deps, cfg, card, new Date()));
  papersOut(box);
}

it.each([
  ["goes through", "10.00"],
  ["is refused", "15.00"],
])("corrects the receipt only once a waiting 5.00 card %s", async (end, due) => {
  const { old, box, billId, advanceSaleId } = await booked();
  await receiptHere(box, billId, "printed");
  const card = await strandedPending(box.venue, billId, 500);
  await credited({ old, billId, advanceSaleId }, "given_back");
  await news(old, box);
  expect(documents(box)).toEqual([1000, 500, -1000]);
  await cardEnds(box, card, end);
  expect(await money(box, billId)).toBe(`placed 15.00, ${due} owed, 0.00 over`);
  expect(documents(box)).toEqual([1000, 500, -1000, 1000]);
  await paidAndFiled(box, billId, due);
});

it.each([
  ["corrects at the day close", true, [1000, 500, -1000, 1000], "15.00, 15.00 owed, 0.00 over"],
  [
    "leaves, on a box no record came back to,",
    false,
    [1000, 500, -1000],
    "5.00, -5.00 owed, 5.00 over",
  ],
])(
  "%s a receipt that could not be dated when the payment was given back",
  async (_, back, filed, shown) => {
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
    await nights(box);
    expect(await money(box, billId)).toBe(`placed ${shown}`);
    expect(documents(box)).toEqual(filed);
    if (back) await paidAndFiled(box, billId, "15.00");
  },
);

it.each(OUTCOMES)(
  "leaves a bill paid before the payment was %s at 5.00, and asks 10.00 once reopened",
  async (outcome) => {
    const { old, box, billId, advanceSaleId } = await booked();
    await receiptHere(box, billId, "printed");
    await cash(box, billId, "5.00");
    papersOut(box);
    await credited({ old, billId, advanceSaleId }, outcome);
    await news(old, box);
    expect(await money(box, billId)).toBe("settled 5.00, 0.00 owed, 0.00 over");
    expect(documents(box)).toEqual([1000, 500, ...TAKEN_BACK[outcome]]);
    await on(box).reopen(billId);
    expect(await money(box, billId)).toBe("open 15.00, 10.00 owed, 0.00 over");
    await paidAndFiled(box, billId, "10.00");
  },
);

it.each(["kept", "tip"] as const)(
  "asks again for the 5.00 this box gave back of a payment the old box kept (%s)",
  async (outcome) => {
    const { old, box, billId, advanceSaleId } = await booked();
    await giveBack(box, billId, 2, "5.00");
    await credited({ old, billId, advanceSaleId }, outcome);
    await news(old, box);
    expect(await money(box, billId)).toBe("open 5.00, 10.00 owed, 0.00 over");
    await cash(box, billId, "10.00");
    expect(await money(box, billId)).toBe("settled 5.00, 0.00 owed, 0.00 over");
    expect(documents(box)).toEqual([1000, -500, ...TAKEN_BACK[outcome], 1000]);
    expect(byRate(box)).toEqual({ "10.00": 500 });
  },
);

/** The old box took the 10.00 off its 5.00 receipt, gave it back, corrected the receipt to 15.00 and
 * was paid. Its records stop coming once the give-back is here; answers a pass that sends them all. */
async function givenBackHalfHeard(here?: (box: AdvanceVenue, billId: string) => Promise<void>) {
  const old = await oldBox();
  const dishes = Array<string>(3).fill("Small plate");
  const party = { dishes, amount: "10.00", invoice: "ticket" } as const;
  const { billId, advanceSaleId } = await bookedParty(old, "Set dinner", party);
  await takePayment(old, billId, advanceSaleId);
  await receiptHere(old, billId, "printed");
  const box = await takeOverOnCopy(old);
  await answerNotPaid(box, billId);
  await here?.(box, billId);
  await on(old).reopen(billId);
  await giveBack(old, billId, 3, "10.00");
  for (const dish of dishes)
    await addDish(
      old.venue,
      { ...partyOf(old, billId), tabId: billId },
      old.offerFor(dish),
      "fire",
    );
  on(old).ok(await on(old).onAdvance.close(billId));
  papersOut(old);
  await cash(old, billId, "15.00");
  expect(documents(old)).toEqual([1000, 500, -1000, 1000]);
  const half = async () => {
    if (documents(box).includes(-1000)) throw new Error("the line went down");
  };
  const pass = await returningOneByOne(old.venue, box.venue, undefined, undefined, half);
  expect(await pass()).not.toBe("confirmed");
  papersOut(box);
  const rest = async () => {
    const again = await returningOneByOne(old.venue, box.venue);
    // The 15.00 paid is refused while the 5.00 receipt's correction is not here yet.
    await again();
    const answer = await again();
    papersOut(box);
    return answer;
  };
  return { box, billId, rest };
}

it("files 15.00 once when the give-back and the corrected receipt come in two batches", async () => {
  const { box, billId, rest } = await givenBackHalfHeard();
  expect(documents(box)).toEqual([1000, 500, -1000]);
  expect(await rest()).toBe("confirmed");
  expect(on(box).billOf(billId).status).toBe("abandoned");
  expect(documents(box)).toEqual([1000, 500, -1000, 1000]);
  expect(byRate(box)).toEqual({ "10.00": 1500 });
});

it("corrects the receipt at the day close when the rest never comes", async () => {
  const { box, billId } = await givenBackHalfHeard();
  await nights(box);
  papersOut(box);
  expect(await money(box, billId)).toBe("placed 15.00, 15.00 owed, 0.00 over");
  expect(documents(box)).toEqual([1000, 500, -1000, 1000]);
  await paidAndFiled(box, billId, "15.00");
});

it.each([
  ["goes through", "clash", "settled", ["handover.payment_difference"]],
  ["is refused", "confirmed", "abandoned", []],
])("files 15.00 once when a 5.00 card %s between the two batches", async (end, answer, ...sees) => {
  let card!: string;
  const { box, billId, rest } = await givenBackHalfHeard(async ({ venue }, id) => {
    card = await strandedPending(venue, id, 500);
  });
  await cardEnds(box, card, end);
  expect(documents(box)).toEqual([1000, 500, -1000]);
  expect(await rest()).toBe(answer);
  const alerts = box.venue.db.all<{ code: string }>(sql`select code from incidents`);
  expect([on(box).billOf(billId).status, alerts.map(({ code }) => code)]).toEqual(sees);
  expect(documents(box)).toEqual([1000, 500, -1000, 1000]);
  expect(byRate(box)).toEqual({ "10.00": 1500 });
});
