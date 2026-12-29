import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { listAdjustmentEntries } from "@waitron/adjustments";
import { invoiceSeries } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertAttempting } from "@waitron/payments";
import { resolveVenueClock } from "@waitron/reporting";
import { AppError, centsToDecimal, workingOrderId } from "@waitron/shared";
import { refusedClose } from "./bill-changed-on-both-boxes.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  inTx,
  seatedWith,
  send,
  statusOf,
  strandedPending,
  type Answer,
} from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { repeatRefused } from "./testing/customer-fix.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { chooseFullInvoice, makeFullInvoice, saleOf } from "./testing/full-invoice-give-back.js";
import { setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import {
  printBill,
  reopenInPlace,
  reopeningsOf,
  serve,
} from "./testing/split-after-print-fixture.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
const isOpen = (box: AdvanceVenue, id: string) => reopeningsOf(box.venue, id).at(-1) === null;
const totals = ({ venue: { db } }: AdvanceVenue) =>
  db.all<{ total: number }>(sql`select total from sales order by rowid`).map(({ total }) => total);
const lineNos = ({ venue: { db } }: AdvanceVenue, id: string) =>
  db
    .all<{ no: number }>(
      sql`select line_no as no from working_order_lines l where working_order_id = ${id}
        and parent_line_id is null and set_menu_role is not 'set_menu'
        and not exists (select 1 from line_service_cancellations c where c.line_id = l.id
          and c.quantity >= l.quantity) order by line_no`,
    )
    .map(({ no }) => no);

/** Takes the dishes on `lines` off, every one unless given, reopening the bill first if closed. */
async function takeOff(box: AdvanceVenue, id: string, lines = lineNos(box, id)) {
  if (!isOpen(box, id)) await on(box).reopen(id);
  for (const line of lines)
    on(box).ok(
      await cancelItemHttp(box.venue.db, box.venue.app, box.venue.cookie, id, line, undefined, {
        preparationStarted: true,
        reasonId: await inTx(box.venue, cancelReasonId),
        approver: { personId: box.venue.adminId, pin: "1234" },
      }),
    );
}
const print = (box: AdvanceVenue, id: string): Promise<Answer> => on(box).onAdvance.close(id);
async function offAndPrinted(box: AdvanceVenue, id: string, lines?: number[]) {
  await takeOff(box, id, lines);
  on(box).ok(await print(box, id));
}
async function refused(box: AdvanceVenue, id: string, code = "bill.changed_on_both_boxes") {
  const before = totals(box);
  expect(await print(box, id)).toMatchObject({
    status: code === "sale.correction_breakdown_invalid" ? 400 : 409,
    json:
      code === "bill.changed_on_both_boxes" ? { code, params: { workingOrderId: id } } : { code },
  });
  expect(totals(box)).toEqual(before);
  expect(isOpen(box, id)).toBe(true);
}

/** What the till says while the bill is open about a correction its close would file. */
async function correctionDue({ venue: { app, cookie } }: AdvanceVenue, id: string) {
  const { json } = await send(app, cookie, "GET", `/api/invoice-delivery-options?orderId=${id}`);
  return (json as { correctionDue?: unknown }).correctionDue;
}

type Do = (box: AdvanceVenue, id: string) => Promise<unknown>;
/** 42.00 of dishes paid in cash: 20.00, 10.00, 6.00 and 6.00. */
async function paid42(old: AdvanceVenue): Promise<string> {
  const id = await on(old).advances.seated("Salad bowl", "Wine", "Side", "Side");
  on(old).ok(await on(old).advances.cash(id, "42.00"));
  return id;
}
const toFull: Do = async ({ venue }, id) =>
  makeFullInvoice(venue.app, venue.cookie, await saleOf(venue, id));
const TEN = (box: AdvanceVenue, id: string) => offAndPrinted(box, id, [2]);
/** The box that took over from one holding a bill of `setUp`: the old one did `there` to it after
 * the last copy, this one `before` before the old one's records came back. */
async function switched({
  setUp = paid42,
  there = TEN,
  before = async () => {},
}: {
  setUp?: (old: AdvanceVenue) => Promise<string>;
  there?: Do;
  before?: Do;
} = {}) {
  const old = await provisionOldBox(main.db);
  const id = await setUp(old);
  const now = await takeOverOnCopy(old);
  await inTx(now.venue, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId: now.venue.cfg.nodeId, code: "NX", purpose: "full" }),
  );
  await there(old, id);
  await answerIfAsked(now, id);
  await before(now, id);
  await comesBack(old, now);
  return { old, now, id };
}
async function answerIfAsked(box: AdvanceVenue, id: string) {
  const asked = sql`select 1 from working_orders where id = ${id} and before_restore = 1`;
  if (box.venue.db.all(asked).length > 0) await answerNotPaid(box, id);
}
/** Nothing is left of the bill's receipt at any rate, on the box or with the agency. */
async function nothingLeft(box: AdvanceVenue, id: string) {
  expect(isOpen(box, id)).toBe(false);
  expect(await statusOf(box.venue, id)).toBe("settled");
  expect(on(box).onAdvance.filedByRate(id)).toEqual({});
  const agency = standInAgency();
  await agency.file(box);
  expect(agency.holds(box)).toBe("0.00");
}

const cashPaid =
  (amount: string, seat: (old: AdvanceVenue) => Promise<string>) => async (old: AdvanceVenue) => {
    const id = await seat(old);
    on(old).ok(await on(old).advances.cash(id, amount));
    return id;
  };
const takenAway =
  (...dishes: string[]) =>
  (old: AdvanceVenue) =>
    on(old).advances.seatedTakeaway(...dishes);
const newest = ({ venue: { db } }: AdvanceVenue) =>
  JSON.parse(
    db.all<{ vat: string }>(
      sql`select vat_breakdown as vat from sales order by rowid desc limit 1`,
    )[0]!.vat,
  ) as unknown;

async function addDish(box: AdvanceVenue, id: string, dish: string) {
  const other = await on(box).advances.seated(dish);
  box.venue.db.run(sql`update working_order_lines set working_order_id = ${id},
      line_no = line_no + 10 where working_order_id = ${other}`);
}

it("keeps the old box's snack when staff reopen and print a bill emptied before return", async () => {
  const { now, id } = await switched({
    there: async (box, bill) => {
      await on(box).reopen(bill);
      await addDish(box, bill, "Snack");
      on(box).ok(await print(box, bill));
    },
    before: (box, bill) => offAndPrinted(box, bill),
  });
  expect(totals(now)).toEqual([4200, -4200, 400]);
  await on(now).reopen(id);
  on(now).ok(await print(now, id));
  expect(isOpen(now, id)).toBe(false);
  expect(totals(now)).toEqual([4200, -4200, 400]);
});

describe("a bill whose receipt another box corrected, every dish taken off here (A2483)", () => {
  it("files one correction for what both boxes left, and nothing for the records sent again", async () => {
    const { old, now, id } = await switched();
    await takeOff(now, id, [1]);
    await refused(now, id, "sale.correction_breakdown_invalid");
    await takeOff(now, id);
    on(now).ok(await print(now, id));
    expect(totals(now)).toEqual([4200, -1000, -3200]);
    await comesBack(old, now);
    expect(totals(now)).toEqual([4200, -1000, -3200]);
    await nothingLeft(now, id);
  });

  it("offers the 42.00 back, and says while it is open that a correction is due", async () => {
    const { now, id } = await switched();
    await takeOff(now, id);
    expect(await on(now).onAdvance.balance(id)).toMatchObject({ overpaid: "42.00" });
    expect(await correctionDue(now, id)).toMatchObject({ fullInvoice: false });
    const [paid] = (await on(now).onAdvance.balance(id)).payments;
    on(now).ok(await on(now).settled.refund(id, paid!.id, "42.00", { overpaid: true }));
    on(now).ok(await print(now, id));
    expect(totals(now)).toEqual([4200, -1000, -3200]);
    expect(await on(now).onAdvance.balance(id)).toMatchObject({ overpaid: "0.00" });
    await nothingLeft(now, id);
  });

  it("takes both VAT rates to nothing with odd cents", async () => {
    const { now, id } = await switched({
      setUp: cashPaid("49.00", takenAway("Wine", "Soup bowl", "Small plate", "Wine box")),
      there: async (old, bill) => {
        await on(old).reopen(bill);
        on(old).ok(await on(old).settled.billDiscount(bill, "3.33"));
        on(old).ok(await print(old, bill));
      },
    });
    await offAndPrinted(now, id);
    expect(totals(now)).toEqual([4900, -333, -4567]);
    expect(newest(now)).toEqual([
      { rate: "21.00", base: "-26.96", tax: "-5.66" },
      { rate: "10.00", base: "-11.87", tax: "-1.18" },
    ]);
    await nothingLeft(now, id);
  });

  it("puts right each rate where both boxes' corrections come to nothing only in all", async () => {
    const wine: Do = (box, bill) => offAndPrinted(box, bill, [1]);
    const { now, id } = await switched({
      setUp: cashPaid("20.00", takenAway("Wine", "Small plate", "Small plate")),
      there: wine,
      before: async (box, bill) => {
        await wine(box, bill);
        await on(box).reopen(bill);
      },
    });
    await offAndPrinted(now, id);
    expect(totals(now)).toEqual([2000, -1000, -1000, 0]);
    expect(newest(now)).toEqual([
      { rate: "10.00", base: "-9.10", tax: "-0.90" },
      { rate: "21.00", base: "8.26", tax: "1.74" },
    ]);
    await nothingLeft(now, id);
  });

  it.each(["", ", by the server's close that says nothing changed"])(
    "files nothing when the old box had taken everything off%s",
    async (button) => {
      const { now, id } = await switched({
        setUp: async (old) => {
          const bill = await paid42(old);
          await on(old).reopen(bill);
          return bill;
        },
        there: (box, bill) => offAndPrinted(box, bill),
      });
      await takeOff(now, id);
      expect(await correctionDue(now, id)).toBeUndefined();
      on(now).ok(await on(now).onAdvance.close(id, button === "" ? "print" : "unchanged"));
      expect(totals(now)).toEqual([4200, -4200]);
      await nothingLeft(now, id);
    },
  );

  it("counts what three boxes filed", async () => {
    const old = await provisionOldBox(main.db);
    const id = await paid42(old);
    const second = await takeOverOnCopy(old);
    const third = await takeOverOnCopy(second, "P");
    await TEN(old, id);
    await offAndPrinted(second, id, [3]);
    for (const from of [old, second]) await comesBack(from, third);
    await offAndPrinted(third, id);
    expect(totals(third)).toEqual([4200, -1000, -600, -2600]);
    await nothingLeft(third, id);
  });

  it("closes a bill of a set menu", async () => {
    const { now, id } = await switched({
      setUp: cashPaid("24.00", async (old) => {
        await inTx(old.venue, async (tx) => {
          const [dish] = tx.all<{ menu: string; id: string }>(sql`select menu_id as menu,
            product_id as id from menu_items where id = ${old.offerFor("Salad bowl")}`);
          await setMenuOnFullMenu(tx, dish!.menu, dish!.id);
        });
        return on(old).advances.seated("Salad bowl", "Wine");
      }),
      there: (box, bill) => offAndPrinted(box, bill, [lineNos(box, bill)[0]!]),
    });
    expect(totals(now)).toEqual([2400, -1400]);
    await offAndPrinted(now, id);
    expect(totals(now)).toEqual([2400, -1400, -1000]);
    await nothingLeft(now, id);
  });

  it("leaves a dish moved to another bill, on that bill's receipt", async () => {
    const { now, id } = await switched({
      there: async (box, bill) => {
        await on(box).reopen(bill);
        const theirs = await on(box).moveToNewBill(bill, 2);
        on(box).ok(await on(box).advances.cash(theirs, "10.00"));
        if (isOpen(box, bill)) on(box).ok(await print(box, bill));
      },
    });
    await on(now).reopen(id);
    const ours = await on(now).moveToNewBill(id, 3);
    await offAndPrinted(now, id);
    expect(on(now).onAdvance.filedByRate(id)).toEqual({});
    on(now).ok(await on(now).advances.cash(ours, "6.00"));
    expect(on(now).onAdvance.filedByRate(id)).toEqual({ "10.00": 600 });
    const agency = standInAgency();
    await agency.file(now);
    expect(agency.holds(now)).toBe("16.00");
  });

  it("waits, as on any bill, until a payment on account with its own receipt is given back", async () => {
    const { now, id } = await switched({
      setUp: async (old) => {
        const bill = await on(old).advances.seated("Salad bowl", "Wine", "Side", "Side");
        await on(old).advances.advance(bill, "20.00");
        await on(old).advances.payRest(bill, "22.00");
        return bill;
      },
    });
    await takeOff(now, id);
    expect((await print(now, id)).json.code).toBe("bill.overpaid");
    expect(totals(now)).toHaveLength(3);
    const { payments } = await on(now).onAdvance.balance(id);
    const advance = payments.find(({ saleId }) => saleId !== null)!;
    on(now).ok(await on(now).settled.refund(id, advance.id, "20.00", { overpaid: true }));
    if (isOpen(now, id)) on(now).ok(await print(now, id));
    await nothingLeft(now, id);
  });

  it("puts a double correction on a closed bill right: reopened, every dish off, closed", async () => {
    const { now, id } = await switched({ before: TEN });
    expect(totals(now)).toEqual([4200, -1000, -1000]);
    await offAndPrinted(now, id);
    expect(totals(now)).toEqual([4200, -1000, -1000, -2200]);
    await nothingLeft(now, id);
  });

  it("leaves a late credit alone on an unchanged close", async () => {
    const { old, now, id } = await switched();
    await offAndPrinted(now, id);
    await offAndPrinted(old, id, [3]);
    await comesBack(old, now);
    expect(totals(now)).toEqual([4200, -1000, -3200, -600]);
    await on(now).reopen(id);
    expect(await correctionDue(now, id)).toBeUndefined();
    await refused(now, id, "sale.correction_history_unusable");
    expect(totals(now)).toEqual([4200, -1000, -3200, -600]);
    await addDish(now, id, "Snack");
    await offAndPrinted(now, id);
    expect(totals(now)).toEqual([4200, -1000, -3200, -600, 600]);
    await nothingLeft(now, id);
  });

  it("refuses to reopen a receipt a late record left at 0.00 in all and wrong at each rate", async () => {
    const { now, id } = await switched({
      setUp: cashPaid("20.00", takenAway("Wine", "Small plate", "Small plate")),
      there: async (box, bill) => {
        await on(box).reopen(bill);
        const other = await takenAway("Small plate", "Small plate")(box);
        box.venue.db.run(sql`update working_order_lines set working_order_id = ${bill},
          line_no = line_no + 10 where working_order_id = ${other}`);
        await offAndPrinted(box, bill, [1]);
      },
      before: (box, bill) => offAndPrinted(box, bill),
    });
    expect(totals(now)).toEqual([2000, -2000, 0]);
    expect(on(now).onAdvance.filedByRate(id)).toEqual({ "10.00": 1000, "21.00": -1000 });
    expect((await reopenInPlace(now.venue, id)).json.code).toBe("bill.closed_at_zero");
    expect(isOpen(now, id)).toBe(false);
  });

  it("still refuses to reopen a bill the old box's records leave at nothing at every rate", async () => {
    const { now, id } = await switched();
    await offAndPrinted(now, id);
    await nothingLeft(now, id);
    expect((await reopenInPlace(now.venue, id)).json.code).toBe("bill.closed_at_zero");
  });

  it("gives back no more than the money held when a late record takes the receipt below zero", async () => {
    const { now, id } = await switched({ before: (box, bill) => offAndPrinted(box, bill) });
    expect(totals(now)).toEqual([4200, -4200, -1000]);
    const { overpaid, payments } = await on(now).onAdvance.balance(id);
    const back = (amount: string) =>
      on(now).settled.refund(id, payments[0]!.id, amount, { overpaid: true });
    expect(overpaid).toBe("42.00");
    expect(await back("52.00")).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed" },
    });
    on(now).ok(await back("42.00"));
    expect(totals(now)).toEqual([4200, -4200, -1000]);
  });

  it.each(["before", "after"])(
    "comes to nothing once the old box's refused correction is issued again %s the close",
    async (when) => {
      const { now, id } = await switched();
      const [theirs] = now.venue.db.all<{ id: string }>(sql`select id from sales
        where corrects_sale_id is not null`);
      const agency = standInAgency();
      agency.refuse(now, theirs!.id, 1112);
      await agency.file(now);
      const again = async () => {
        await repeatRefused(now.venue, theirs!.id);
        await agency.file(now);
      };
      if (when === "before") await again();
      await offAndPrinted(now, id);
      await agency.file(now);
      expect(agency.holds(now)).toBe(when === "before" ? "0.00" : "10.00");
      if (when === "after") await again();
      expect(agency.holds(now)).toBe("0.00");
      expect(on(now).onAdvance.filedByRate(id)).toEqual({});
    },
  );

  it("files nothing when the close fails midway, then once", async () => {
    const { now, id } = await switched();
    await takeOff(now, id);
    now.venue.db.run(sql`create trigger power_cut before update of status on working_orders
      begin select raise(abort, 'power cut'); end`);
    expect((await print(now, id)).status).toBe(500);
    expect(totals(now)).toEqual([4200, -1000]);
    now.venue.db.run(sql`drop trigger power_cut`);
    on(now).ok(await print(now, id));
    expect(totals(now)).toEqual([4200, -1000, -3200]);
  });

  it("files once when two tills press at the same time", async () => {
    const { now, id } = await switched();
    await takeOff(now, id);
    const answers = await Promise.all([print(now, id), print(now, id)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(totals(now)).toEqual([4200, -1000, -3200]);
  });

  it.each([
    "after cancelling the last dish",
    "by the server's close route, when it did not close then",
  ])("closes a printed bill nobody paid %s", async (when) => {
    const { now, id } = await switched({
      setUp: async (old) => (await on(old).printedUnpaid()).tabId,
    });
    if (when.startsWith("after cancelling")) {
      await takeOff(now, id);
      expect(isOpen(now, id)).toBe(true);
      on(now).ok(await print(now, id));
    } else {
      await on(now).reopen(id);
      const other = await on(now).moveToNewBill(id, 1);
      await on(now).moveDish(id, other, 2);
      on(now).ok(await print(now, id));
    }
    expect(totals(now)).toEqual([3000, -1000, -2000]);
    await nothingLeft(now, id);
  });

  it.each([
    { where: "there", there: toFull, before: TEN, paid: "20.00", held: "10.00" },
    { where: "here", there: TEN, before: toFull, paid: "30.00", held: "20.00" },
  ])(
    "takes payment for moved dishes with a full invoice $where",
    async ({ where, there, before, paid, held }) => {
      const { now, id } = await switched({
        setUp: async (old) => (await on(old).printedUnpaid()).tabId,
        there,
        before,
      });
      await on(now).reopen(id);
      const other = await on(now).moveToNewBill(id, 1);
      if (where === "here") await on(now).moveDish(id, other, 2);
      on(now).ok(await on(now).advances.cash(other, paid));
      expect(isOpen(now, id)).toBe(false);
      const agency = standInAgency();
      await agency.file(now);
      expect(agency.holds(now)).toBe(held);
    },
  );

  it("closes both bills when the moved dishes are paid on a reopened bill", async () => {
    let other = "";
    const { now, id } = await switched({
      setUp: async (old) => {
        const party = await seatedWith(old.venue, "Octopus", "Croquettes", "Croquettes");
        const bill = party.tabId;
        other = await on(old).moveToNewBill(bill, 3);
        on(old).ok(await serve(old.venue, party, bill));
        on(old).ok(await printBill(old.venue, party, bill));
        await on(old).settled.pay(other, "cash", "10.00");
        return bill;
      },
      before: async (box, bill) => {
        await toFull(box, bill);
        await toFull(box, other);
      },
    });
    await on(now).reopen(other);
    await on(now).reopen(id);
    await on(now).moveDish(id, other, 1);
    await on(now).moveDish(id, other, 2);
    on(now).ok(await on(now).advances.cash(other, "30.00"));
    expect([isOpen(now, id), isOpen(now, other)]).toEqual([false, false]);
    const agency = standInAgency();
    await agency.file(now);
    expect(agency.holds(now)).toBe("30.00");
  });

  it("refuses a full invoice made here before the old box's correction came back", async () => {
    const { now, id } = await switched({ before: toFull });
    expect(totals(now)).toEqual([4200, -4200, 4200, -1000]);
    await takeOff(now, id);
    expect(await correctionDue(now, id)).toBeUndefined();
    expect(totals(now)).toEqual([4200, -4200, 4200, -1000]);
    await refused(now, id);
  });

  it("refuses a full invoice the old box made while the bill was open here", async () => {
    const { now, id } = await switched({
      there: async (box, bill) => {
        await toFull(box, bill);
        await TEN(box, bill);
      },
      before: (box, bill) => on(box).reopen(bill),
    });
    await takeOff(now, id);
    const before = totals(now);
    expect(await correctionDue(now, id)).toBeUndefined();
    expect(totals(now)).toEqual(before);
    await refused(now, id);
  });

  it("refuses a full invoice the old box made while this box corrected the receipt", async () => {
    const { now, id } = await switched({ there: toFull, before: TEN });
    expect(totals(now)).toEqual([4200, -1000, -4200, 4200]);
    await takeOff(now, id);
    expect(await correctionDue(now, id)).toBeUndefined();
    await refused(now, id);
  });

  it("closes a full invoice the old box made after its own correction", async () => {
    const { now, id } = await switched({
      there: async (box, bill) => {
        await TEN(box, bill);
        await toFull(box, bill);
      },
    });
    const before = totals(now);
    await offAndPrinted(now, id);
    expect(totals(now)).toEqual([...before, -3200]);
    await nothingLeft(now, id);
  });

  it("closes a full invoice the old box made and then corrected", async () => {
    const { now, id } = await switched({
      there: async (box, bill) => {
        await toFull(box, bill);
        await TEN(box, bill);
      },
    });
    await takeOff(now, id);
    expect(await correctionDue(now, id)).toEqual({ fullInvoice: true });
    on(now).ok(await print(now, id));
    expect(totals(now)).toEqual([4200, -4200, 4200, -1000, -3200]);
    await nothingLeft(now, id);
  });

  it("closes a full invoice the old box made between two corrections", async () => {
    const { now, id } = await switched({
      there: async (box, bill) => {
        await TEN(box, bill);
        await toFull(box, bill);
        await offAndPrinted(box, bill, [3]);
      },
    });
    await takeOff(now, id);
    expect(await correctionDue(now, id)).toEqual({ fullInvoice: true });
    on(now).ok(await print(now, id));
    expect(totals(now).at(-1)).toBe(-2600);
    await nothingLeft(now, id);
  });

  it("keeps the existing correction preview with a dish left on", async () => {
    const { now, id } = await switched();
    await takeOff(now, id, [1]);
    expect(await correctionDue(now, id)).toEqual({ fullInvoice: false });
    await refused(now, id, "sale.correction_breakdown_invalid");
  });

  it("lets a refusal over the filed figures through, and names both boxes in another", async () => {
    const { now, id } = await switched();
    const answer = (error: AppError) =>
      inTx(now.venue, (tx) => refusedClose(tx, id)(error)).catch((thrown: AppError) => thrown);
    const figures = new AppError("sale.correction_not_admitted", {
      reason: "filed_figures_changed",
    });
    expect(await answer(figures)).toBe(figures);
    const other = { saleId: "s", reopeningId: "r", reason: "not_latest_version" as const };
    expect(await answer(new AppError("sale.correction_reopening_invalid", other))).toMatchObject({
      code: "bill.changed_on_both_boxes",
      params: { workingOrderId: id },
    });
  });

  it("closes a bill sold with a full invoice", async () => {
    const { now, id } = await switched({
      setUp: async (old) => {
        const bill = await on(old).advances.seated("Salad bowl", "Wine");
        await chooseFullInvoice(old.venue, bill);
        on(old).ok(await on(old).advances.cash(bill, "30.00"));
        return bill;
      },
    });
    await offAndPrinted(now, id);
    expect(totals(now)).toEqual([3000, -1000, -2000]);
    await nothingLeft(now, id);
  });

  it("still refuses a bill with a dish on it given free", async () => {
    const { now, id } = await switched();
    await takeOff(now, id, [1, 2, 4]);
    on(now).ok(await on(now).settled.discountDish(id, "Side", "6.00"));
    await refused(now, id, "sale.correction_breakdown_invalid");
  });

  it("names each dish taken off and who approved it in the Cancellations report", async () => {
    const { now, id } = await switched();
    await offAndPrinted(now, id);
    const { entries } = await inTx(now.venue, async (tx) => {
      const clock = await resolveVenueClock(tx, now.venue.cfg.nodeId);
      const days = { fromBusinessDay: "2026-01-01", toBusinessDay: "2099-12-31" };
      return listAdjustmentEntries(tx, { ...clock, ...days });
    });
    expect(
      entries.map(({ lineName, approvedBy }) => [lineName, approvedBy?.personId]).sort(),
    ).toEqual(["Salad bowl", "Side", "Side", "Wine"].map((dish) => [dish, now.venue.adminId]));
  });

  it("changes nothing for a box that never took over: its dishes are named on the correction", async () => {
    const box = await provisionOldBox(main.db);
    const id = await paid42(box);
    await TEN(box, id);
    await offAndPrinted(box, id);
    expect(totals(box)).toEqual([4200, -1000, -3200]);
    const names = box.venue.db.all<{ name: string }>(sql`select name from sale_lines
      where sale_id = (select id from sales order by rowid desc limit 1) order by name`);
    expect(names.map(({ name }) => name)).toEqual(["Salad bowl", "Side", "Side"]);
    await nothingLeft(box, id);
  });

  // Bits 0 to 4 name the dishes the old box took off, and `here` those this box did before.
  it.each([
    [3, 6],
    [11, 22],
    [22, 13],
    [9, 9],
  ])("comes to nothing whatever each box had taken off: %i there, %i here", async (there, here) => {
    const some = (bits: number) => [1, 2, 3, 4, 5].filter((line) => (bits >> (line - 1)) & 1);
    const { now, id } = await switched({
      setUp: cashPaid(
        "57.90",
        takenAway("Wine", "Soup bowl", "Seafood platter", "Ham croquettes", "Bread roll"),
      ),
      there: (box, bill) => offAndPrinted(box, bill, some(there)),
      before: (box, bill) => offAndPrinted(box, bill, some(here)),
    });
    await offAndPrinted(now, id);
    await nothingLeft(now, id);
  });
});

describe("a receipt the old box made a full invoice while this box took 10.00 off it (#7443)", () => {
  const agencyHolds = async (box: AdvanceVenue) => {
    const agency = standInAgency();
    await agency.file(box);
    return agency.holds(box);
  };
  const closeUnchanged = async (box: AdvanceVenue, id: string) =>
    on(box).ok(await on(box).onAdvance.close(id, "unchanged"));
  const closeAgain = async (box: AdvanceVenue, id: string) => {
    await on(box).reopen(id);
    await closeUnchanged(box, id);
  };

  /** A card on another table that the old box left moving, so the day close looks each minute. */
  async function cardLeftMoving({ venue }: AdvanceVenue, billId: string) {
    const billPaymentId = await strandedPending(venue, billId, 1000);
    await inTx(venue, (tx) =>
      insertAttempting(tx, {
        provider: "sumup",
        paymentRef: randomUUID(),
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        workingOrderId: workingOrderId(billId),
        billPaymentId,
        amount: centsToDecimal(1000),
      }),
    );
  }

  it("names the refused bill in the alert for bills the day close could not close, after every dish comes off", async () => {
    const { now, id } = await switched({
      setUp: async (old) => {
        await cardLeftMoving(old, await on(old).advances.seated("Side"));
        return paid42(old);
      },
      there: toFull,
      before: TEN,
    });
    const ordinary = await cashPaid("6.00", (box) => on(box).advances.seated("Side"))(now);
    await on(now).reopen(ordinary);
    await takeOff(now, id);
    const { at } = await on(now).nextDayClose();
    const stuckBills = { current: [] };
    const job = newDayCloseJob(now.venue, { at, stuckBills });
    const later = (minutes: number) => new Date(at.getTime() + minutes * 60_000);
    const alerts = async () =>
      (
        await inTx(now.venue, (tx) =>
          overpaidBillAlertSource(stuckBills).read({ tx, now: later(3) }),
        )
      ).map(({ key }) => key);
    const stuck = `bill.day_close_stuck:${id}`;
    expect(await job.pass()).toBeNull();
    expect(await alerts()).toEqual(["bill.overpaid", stuck]);
    const [paid] = (await on(now).onAdvance.balance(id)).payments;
    on(now).ok(await on(now).settled.refund(id, paid!.id, "42.00", { overpaid: true }));
    for (const minutes of [1, 2]) {
      expect(await job.pass(later(minutes))).toBeNull();
      expect(await alerts()).toEqual([stuck]);
    }
    expect(job.logged.filter(({ event }) => event.endsWith("left_open"))).toEqual([
      { event: "close_of_day.left_open", fields: { workingOrderId: id, reason: "reopened" } },
    ]);
    expect(await statusOf(now.venue, ordinary)).toBe("settled");
    expect(isOpen(now, id)).toBe(true);
    expect(await agencyHolds(now)).toBe("38.00");
  });

  it("logs a failure while finding out whether a bill can be closed, and closes the next bill", async () => {
    const { now, id } = await switched({ there: async () => {} });
    await takeOff(now, id);
    const next = await cashPaid("6.00", (box) => on(box).advances.seated("Side"))(now);
    await on(now).reopen(next);
    now.venue.db.run(sql`create trigger power_cut before insert on sales
      begin select raise(abort, 'power cut'); end`);
    const { at } = await on(now).nextDayClose();
    const stuckBills = { current: [] };
    const job = newDayCloseJob(now.venue, { at, stuckBills });
    expect(await job.pass()).toBeNull();
    expect(job.logged.slice(0, 3)).toEqual([
      { event: "close_of_day.left_open", fields: { workingOrderId: id, reason: "reopened" } },
      { event: "close_of_day.try_failed", fields: { workingOrderId: id, errorCode: "unknown" } },
      { event: "close_of_day.reopened_closed", fields: { workingOrderId: next } },
    ]);
    expect(stuckBills.current).toEqual([]);
    expect(await statusOf(now.venue, next)).toBe("settled");
  });

  it("files the 10.00 once when the full invoice was here before it came off", async () => {
    const { old, now, id } = await switched({ there: toFull });
    await TEN(now, id);
    await comesBack(old, now);
    await closeAgain(now, id);
    expect(totals(now)).toEqual([4200, -4200, 4200, -1000]);
    await offAndPrinted(now, id, [3]);
    expect(totals(now).slice(4)).toEqual([-600]);
    expect(await agencyHolds(now)).toBe("26.00");
  });

  it("changes nothing on one box: a correction before the full invoice, and one after", async () => {
    const box = await provisionOldBox(main.db);
    const id = await paid42(box);
    await TEN(box, id);
    await toFull(box, id);
    await closeAgain(box, id);
    expect(totals(box)).toEqual([4200, -1000, -3200, 3200]);
    await offAndPrinted(box, id, [3]);
    await closeAgain(box, id);
    expect(totals(box).slice(4)).toEqual([-600]);
    expect(await agencyHolds(box)).toBe("26.00");
  });

  it.each(["by staff", "by the day close"])(
    "files a further change on one box, closed %s, beside a free drink at another VAT rate",
    async (who) => {
      const box = await provisionOldBox(main.db);
      const id = await cashPaid("32.00", takenAway("Salad bowl", "Tap water", "Side", "Side"))(box);
      await offAndPrinted(box, id, [3]);
      await toFull(box, id);
      expect(totals(box)).toEqual([3200, -600, -2600, 2600]);
      await takeOff(box, id, [4]);
      if (who === "by staff") on(box).ok(await print(box, id));
      else await newDayCloseJob(box.venue, { at: (await on(box).nextDayClose()).at }).pass();
      expect(isOpen(box, id)).toBe(false);
      expect(totals(box).slice(4)).toEqual([-600]);
      expect(await agencyHolds(box)).toBe("20.00");
    },
  );
});
