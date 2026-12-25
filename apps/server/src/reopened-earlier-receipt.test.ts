import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct, setProductVariants } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { thousandthsToDecimal } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { heldCounterOrder, sentCounterOrder, storeCash } from "./testing/exactly-paid-fixture.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { printOrderForTest } from "./testing/issue-order.js";
import {
  billRevisionOf,
  dishesOf,
  payInCash,
  printBill,
  reopenInPlace,
  serve,
} from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

const DAY = 86_400_000;

let advanceVenue: AdvanceVenue;
let counterZone: string;
/** A dish sold as a large or a small one, as the Counter offers it. */
let pasta: { menuItemId: string; large: string; small: string };

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionDayCloseVenue(db);
    await inTx(advanceVenue.venue, async (tx) => {
      const [{ categoryId }] = await tx.all<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = 'Croquettes'`,
      );
      const { id } = await createProduct(tx, {
        categoryId: categoryId!,
        name: "Pasta",
        customerName: { es: "Pasta (customer)" },
        kitchenName: "PASTA",
        pricingUnit: "each",
        unitPrice: "12.00",
      });
      const [large, small] = await setProductVariants(
        tx,
        id,
        ["Large", "Small"].map((name) => ({
          name,
          customerName: null,
          kitchenName: name,
          unitPrice: name === "Large" ? "12.00" : "8.00",
          image: null,
          available: true,
        })),
        advanceVenue.venue.cfg.locale,
      );
      const offers = await offerProducts(tx, { zone: "counter", orderStart: "counter" });
      counterZone = offers.zoneId;
      pasta = { menuItemId: offers.offerFor(id), large: large!.id, small: small!.id };
    });
  },
});

afterEach(() => void vi.useRealTimers());

const venue = (): BillVenue => advanceVenue.venue;
const { settled, ok, printedUnpaid, moveToNewBill } = dayCloseReopenedSteps(() => advanceVenue);

interface Bill {
  partyId: string;
  tabId: string;
}

/** Runs `work` with every clock reading the day before today, then goes back to today. */
async function yesterday<T>(work: () => Promise<T>): Promise<T> {
  vi.setSystemTime(new Date(Date.now() - DAY));
  try {
    return await work();
  } finally {
    vi.useRealTimers();
  }
}

const reopen = async (billId: string) =>
  ok(await reopenInPlace(venue(), billId, { approver: settled.ADMIN_PIN() }));

const newDish = () => ({ menuItemId: advanceVenue.offerFor("Small plate"), quantity: "1" });

const editOf = (billId: string) => inTx(venue(), (tx) => readBillEditState(tx, billId));

async function save({ partyId, tabId }: Bill, lines: object[], app = venue().app) {
  const edit = await editOf(tabId);
  return send(app, venue().cookie, "PUT", `/api/parties/${partyId}/drafts`, {
    billId: tabId,
    draftId: edit.draftId,
    revision: edit.draftRevision ?? 0,
    lines,
    expectedEdit: edit,
  });
}

const linesOf = (saved: Awaited<ReturnType<typeof save>>) =>
  (saved.json.draft as { lines: { id: string }[] }).lines;

/** Sends a new dish straight to the bill, with no basket. */
async function order({ partyId, tabId }: Bill, release: "fire" | "hold", app = venue().app) {
  return send(app, venue().cookie, "POST", `/api/parties/${partyId}/groups`, {
    billId: tabId,
    expectedEdit: await editOf(tabId),
    submissionId: randomUUID(),
    expectedPartyRevision: await partyRevisionOf(venue(), tabId),
    groups: [{ lines: [newDish()], release }],
  });
}

/** Sends the bill's basket, which holds `lineIds`. */
async function sendBasket({ partyId, tabId }: Bill, lineIds: string[]) {
  const edit = await editOf(tabId);
  return send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/parties/${partyId}/drafts/${edit.draftId}/submit`,
    {
      dining: "eat_in",
      submissionId: randomUUID(),
      draftRevision: edit.draftRevision,
      expectedEdit: edit,
      expectedPartyRevision: await partyRevisionOf(venue(), tabId),
      groups: [{ lineIds, release: "fire" }],
    },
  );
}

/** A paid €30.00 Counter order, reopened. */
async function reopenedCounter() {
  const id = await sentCounterOrder(venue(), counterZone, ["Octopus", "Croquettes"]);
  await payInCash(venue(), id, "30.00");
  await reopen(id);
  return id;
}

/** A €20.00 Counter order printed and paid before it was sent to the kitchen, reopened. */
async function reopenedUnsent() {
  const id = await heldCounterOrder(venue(), counterZone, ["Octopus"]);
  const { db, backend, clock, cfg, operatorId } = venue();
  const deps = { db, backend, clock, admission: testTradingAdmission() };
  await printOrderForTest(deps, cfg, id, operatorId);
  await payInCash(venue(), id, "20.00");
  await reopen(id);
  return id;
}

interface BasketLine {
  workingOrderLineId?: string;
  menuItemId: string;
  quantity: string;
  variantId?: string | null;
  note?: string | null;
}

/** The bill's stored dishes as the Counter's basket names them. */
const basketOf = async (billId: string): Promise<BasketLine[]> =>
  (await dishesOf(venue(), billId)).map((line) => ({
    workingOrderLineId: line.id,
    menuItemId: line.menuItemId!,
    quantity: thousandthsToDecimal(line.quantity),
    note: line.note,
    ...(line.menuItemId === pasta.menuItemId ? { variantId: line.productId } : {}),
  }));

/** Saves the Counter's basket on the bill. */
const saveBasket = async (billId: string, lines: object[], more: object = {}) =>
  send(venue().app, venue().cookie, "PUT", `/api/working-orders/${billId}`, {
    dining: "eat_in",
    revision: await billRevisionOf(venue(), billId),
    expectedEdit: await editOf(billId),
    lines,
    ...more,
  });

const largePasta = () => ({
  menuItemId: pasta.menuItemId,
  variantId: pasta.large,
  quantity: "1",
});

/** The answer keeping each discount the bill holds on a dish that changes. */
const keptOn = (billId: string) =>
  venue()
    .db.all<{ id: string }>(
      sql`select id from bill_discounts where line_id in
        (select id from working_order_lines where working_order_id = ${billId})`,
    )
    .map(({ id }) => ({ discountId: id, choice: "keep" }));

const namesOf = async (billId: string) => (await dishesOf(venue(), billId)).map(({ name }) => name);

/** What a refused save of the Counter's basket must leave as it was. */
const orderWritten = (billId: string) =>
  venue().db.all(sql`select w.revision, w.status, w.editor_version,
      (select json_group_array(json_array(id, quantity, note, line_total))
        from working_order_lines where working_order_id = w.id) as dishes,
      (select count(*) from print_jobs) as jobs
    from working_orders w where w.id = ${billId}`);

async function expectBasketRefused(billId: string, lines: object[]) {
  const before = orderWritten(billId);
  expect(await saveBasket(billId, lines)).toMatchObject({
    status: 409,
    json: { code: "bill.reopened_away", params: { workingOrderId: billId } },
  });
  expect(orderWritten(billId)).toEqual(before);
}

/** What a refused order must leave as it was. */
const written = ({ partyId, tabId }: Bill) =>
  venue().db.all(sql`select
    (select count(*) from working_order_lines where working_order_id = ${tabId}) as dishes,
    (select json_group_array(json_array(id, state, revision)) from order_drafts
      where bill_id = ${tabId}) as baskets,
    (select count(*) from order_draft_lines) as basketLines,
    (select count(*) from print_jobs) as jobs,
    (select json_array(editor_id, editor_version, revision) from working_orders
      where id = ${tabId}) as bill,
    (select revision from parties where id = ${partyId}) as party`);

async function expectRefused(bill: Bill, ask: () => ReturnType<typeof send>) {
  const before = written(bill);
  expect(await ask()).toMatchObject({
    status: 409,
    json: { code: "bill.reopened_away", params: { workingOrderId: bill.tabId } },
  });
  expect(written(bill)).toEqual(before);
}

/** A €30.00 bill printed yesterday, unpaid, and reopened today. */
async function reopenedToday() {
  const bill = await yesterday(printedUnpaid);
  await reopen(bill.tabId);
  return bill;
}

describe("a new dish on a reopened bill whose receipt is from an earlier day", () => {
  it("is refused when it is saved in the basket", async () => {
    const bill = await reopenedToday();
    await expectRefused(bill, () => save(bill, [newDish()]));
  });

  it("is refused when it is sent, now or on hold", async () => {
    const bill = await reopenedToday();
    await expectRefused(bill, () => order(bill, "fire"));
    await expectRefused(bill, () => order(bill, "hold"));
  });

  it("is refused when the basket was saved before the day changed, and can be taken out of it", async () => {
    const { bill, lines } = await yesterday(async () => {
      const bill = await printedUnpaid();
      await reopen(bill.tabId);
      const saved = await save(bill, [
        newDish(),
        { ...newDish(), menuItemId: advanceVenue.offerFor("Soup bowl") },
      ]);
      ok(saved);
      return { bill, lines: linesOf(saved) };
    });
    const [plate, soup] = lines.map(({ id }) => id);

    await expectRefused(bill, () => sendBasket(bill, [plate!, soup!]));
    await expectRefused(bill, () => save(bill, [...lines, newDish()]));

    const kept = await save(bill, [lines[0]!]);
    ok(kept);
    expect(linesOf(kept).map(({ id }) => id)).toEqual([plate]);
    ok(await save(bill, []));
  });

  it("is refused when the day close issued the receipt today, of a bill opened yesterday", async () => {
    const bill = await yesterday(() => seatedWith(venue(), "Octopus", "Croquettes"));
    expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
    expect(
      venue().db.get(sql`select source from sales where working_order_id = ${bill.tabId}`),
    ).toEqual({ source: "business_day_close" });
    await reopen(bill.tabId);

    await expectRefused(bill, () => save(bill, [newDish()]));
    await expectRefused(bill, () => order(bill, "fire"));
  });

  it("is accepted on a bill opened yesterday whose receipt was printed today", async () => {
    const bill = await yesterday(() => seatedWith(venue(), "Octopus"));
    ok(await serve(venue(), bill, bill.tabId));
    ok(await printBill(venue(), bill, bill.tabId));
    await reopen(bill.tabId);

    const saved = await save(bill, [newDish()]);
    ok(saved);
    ok(await sendBasket(bill, [linesOf(saved)[0]!.id]));
    ok(await order(bill, "hold"));
  });

  it("is judged by one clock when it is saved and when it is sent", async () => {
    const bill = await printedUnpaid();
    await reopen(bill.tabId);
    const { clock } = venue();
    const tomorrow = venue().appAt({
      ...clock,
      now: () => ({ ...clock.now(), instant: new Date(Date.now() + DAY) }),
    });

    const answers = [await order(bill, "fire", tomorrow), await save(bill, [newDish()], tomorrow)];

    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
  });

  it("is accepted on the new bill a dish of the reopened bill was moved to", async () => {
    const { partyId, tabId } = await reopenedToday();
    const bill = { partyId, tabId: await moveToNewBill(tabId) };

    ok(await save(bill, [newDish()]));
  });
});

describe("a reopened bill whose receipt is from an earlier day still lets staff", () => {
  it("cancel a dish, take money off one and move one off", async () => {
    const cancelled = await reopenedToday();
    ok(
      await cancelItemHttp(venue().db, venue().app, venue().cookie, cancelled.tabId, 2, undefined, {
        closeConfirmed: true,
        reasonId: await inTx(venue(), cancelReasonId),
        approver: settled.ADMIN_PIN(),
      }),
    );

    const { tabId } = await reopenedToday();
    ok(await settled.discountDish(tabId, "Octopus", "9.50"));
    expect(await statusOf(venue(), await moveToNewBill(tabId))).toBe("open");
  });

  it("take back a dish on hold, then remove it from the basket", async () => {
    const bill = await yesterday(async () => {
      const bill = await printedUnpaid();
      await reopen(bill.tabId);
      ok(await order(bill, "hold"));
      return bill;
    });
    const [held] = (await dishesOf(venue(), bill.tabId)).slice(-1);
    const { app, cookie } = venue();

    const recalled = await send(
      app,
      cookie,
      "POST",
      `/api/parties/${bill.partyId}/bills/${bill.tabId}/recall`,
      {
        submissionId: randomUUID(),
        lineIds: [held!.id],
        expectedBillRevision: await billRevisionOf(venue(), bill.tabId),
        expectedPartyRevision: await partyRevisionOf(venue(), bill.tabId),
        expectedEdit: await editOf(bill.tabId),
        line: { ...newDish(), variantId: null, options: [], extras: [], note: held!.note },
      },
    );

    ok(recalled);
    expect((await dishesOf(venue(), bill.tabId)).map(({ id }) => id)).not.toContain(held!.id);
    await expectRefused(bill, () => sendBasket(bill, [recalled.json.recalledLineId as string]));
    ok(await save(bill, []));
  });
});

describe("the Counter's basket saved on a reopened order", () => {
  it("is refused a new dish when the receipt is from an earlier day", async () => {
    const id = await yesterday(async () => {
      const id = await sentCounterOrder(venue(), counterZone, ["Octopus", "Croquettes"]);
      await payInCash(venue(), id, "30.00");
      return id;
    });
    await reopen(id);

    await expectBasketRefused(id, [...(await basketOf(id)), largePasta()]);
  });

  it("is refused a new dish sent with a payment when the receipt is from an earlier day", async () => {
    const id = await yesterday(reopenedCounter);
    const pay = async (lines: object[]) =>
      send(venue().app, venue().cookie, "POST", `/api/working-orders/${id}/payments`, {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "50.00",
        dining: "eat_in",
        expectedEdit: await editOf(id),
        basket: { revision: await billRevisionOf(venue(), id), lines },
      });
    const before = orderWritten(id);

    expect(await pay([...(await basketOf(id)), largePasta()])).toMatchObject({
      status: 409,
      json: { code: "bill.reopened_away" },
    });
    expect(orderWritten(id)).toEqual(before);
  });

  it("is refused a second line of a dish, and one naming a line the order does not hold", async () => {
    const id = await yesterday(reopenedCounter);
    const [octopus, croquettes] = await basketOf(id);

    await expectBasketRefused(id, [octopus!, octopus!, croquettes!]);
    await expectBasketRefused(id, [
      octopus!,
      croquettes!,
      { ...largePasta(), workingOrderLineId: randomUUID() },
    ]);
  });

  it("is accepted a new dish when the receipt is from today", async () => {
    const id = await reopenedCounter();

    ok(await saveBasket(id, [...(await basketOf(id)), largePasta()]));

    expect(await namesOf(id)).toHaveLength(3);
  });

  it("is refused a new dish when the day close issued the receipt today, of an order opened yesterday", async () => {
    const id = await yesterday(async () => {
      const id = await sentCounterOrder(venue(), counterZone, ["Octopus", "Croquettes"]);
      await storeCash(venue(), id, "30.00");
      return id;
    });
    expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
    expect(venue().db.get(sql`select source from sales where working_order_id = ${id}`)).toEqual({
      source: "business_day_close",
    });
    await reopen(id);

    await expectBasketRefused(id, [...(await basketOf(id)), largePasta()]);
  });

  it("may still raise a dish, change its note and take it off when the receipt is from an earlier day", async () => {
    const id = await yesterday(async () => {
      const id = await reopenedUnsent();
      ok(await saveBasket(id, [...(await basketOf(id)), largePasta()]));
      return id;
    });
    const [octopus, large] = await basketOf(id);

    ok(await saveBasket(id, [octopus!, { ...large!, quantity: "2", note: "No cheese" }]));
    const raised = (await dishesOf(venue(), id)).slice(1);
    expect(raised.map(({ note }) => note)).toEqual(["No cheese", "No cheese"]);

    ok(await saveBasket(id, [octopus!]));
    expect(await namesOf(id)).toEqual(["Octopus"]);
  });

  it.each([
    ["", undefined, "1"],
    [", and more of a discounted one", "2.00", "2"],
  ])(
    "may still swap a dish for another variant when the receipt is from an earlier day%s",
    async (_, off, quantity) => {
      const id = await yesterday(async () => {
        const id = await reopenedUnsent();
        ok(await saveBasket(id, [...(await basketOf(id)), largePasta()]));
        if (off !== undefined) ok(await settled.discountDish(id, "Pasta", off));
        return id;
      });
      const [octopus, large] = await basketOf(id);
      const swapped = { ...large!, variantId: pasta.small, quantity };

      await expectBasketRefused(id, [octopus!, swapped, largePasta()]);
      ok(await saveBasket(id, [octopus!, swapped], { changedDishDiscounts: keptOn(id) }));

      const dishes = (await dishesOf(venue(), id)).slice(1);
      expect(new Set(dishes.map(({ productId }) => productId))).toEqual(new Set([pasta.small]));
      expect(dishes).toHaveLength(Number(quantity));
    },
  );
});
