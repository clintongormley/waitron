import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  createExtraList,
  createProduct,
  setProductVariants,
  writeProductModifiers,
} from "@waitron/menu";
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
import { placeOrder } from "./testing/order-writer-fixture.js";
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
import { serveSent } from "./testing/serve-line.js";
import "./errors.js";

const DAY = 86_400_000;

let advanceVenue: AdvanceVenue;
let counterZone: string;
/** A dish sold as a large or a small one, as the Counter offers it. */
let pasta: { menuItemId: string; large: string; small: string };
/** A dish sold by the kilo, and one with extras the pasta offers too, each as the Counter offers it.
 * The burger's `sidesId` list offers its bacon a second time. */
let ham: string;
let burger: {
  menuItemId: string;
  listId: string;
  sidesId: string;
  bacon: string;
  cheese: string;
};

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
      const sold = (name: string) => ({
        categoryId: categoryId!,
        name,
        customerName: { es: `${name} (customer)` },
        kitchenName: name.toUpperCase(),
      });
      const { id: hamId } = await createProduct(tx, {
        ...sold("Cured ham"),
        pricingUnit: "weight",
        unitPrice: "10.00",
      });
      const { id: burgerId } = await createProduct(tx, {
        ...sold("Veggie burger"),
        pricingUnit: "each",
        unitPrice: "9.00",
      });
      const { id: baconId } = await createProduct(tx, {
        ...sold("Smoked bacon"),
        pricingUnit: "each",
        unitPrice: "1.50",
      });
      const { id: cheeseId } = await createProduct(tx, {
        ...sold("Goat cheese"),
        pricingUnit: "weight",
        unitPrice: "20.00",
      });
      const { id: listId } = await createExtraList(
        tx,
        {
          name: "Toppings",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 3,
          active: true,
          items: [
            { productId: baconId, maxQuantity: 2, preselected: false, price: "1.50" },
            {
              productId: cheeseId,
              maxQuantity: 2,
              preselected: false,
              price: "0.70",
              portion: "0.030",
            },
          ],
        },
        advanceVenue.venue.cfg.locale,
      );
      const { id: sidesId } = await createExtraList(
        tx,
        {
          name: "Sides",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 1,
          active: true,
          items: [{ productId: baconId, maxQuantity: 1, preselected: false, price: "1.50" }],
        },
        advanceVenue.venue.cfg.locale,
      );
      await writeProductModifiers(tx, id, [{ kind: "extras", id: listId }]);
      await writeProductModifiers(tx, burgerId, [
        { kind: "extras", id: listId },
        { kind: "extras", id: sidesId },
      ]);
      const offers = await offerProducts(tx, { zone: "counter", orderStart: "counter" });
      ham = offers.offerFor(hamId);
      burger = {
        menuItemId: offers.offerFor(burgerId),
        listId,
        sidesId,
        bacon: baconId,
        cheese: cheeseId,
      };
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
  extras?: object[];
}

/** `count` of the bacon with each of a dish, as a request names it. */
const bacon = (count = 1) => [
  { listId: burger.listId, picks: [{ productId: burger.bacon, quantity: count }] },
];

/** The bill's stored dishes as the Counter's basket names them. */
const basketOf = async (billId: string): Promise<BasketLine[]> => {
  const stored = await dishesOf(venue(), billId);
  return stored
    .filter(({ parentLineId }) => parentLineId === null)
    .map((line) => {
      const extra = stored.find(({ parentLineId }) => parentLineId === line.id);
      return {
        workingOrderLineId: line.id,
        menuItemId: line.menuItemId!,
        quantity: thousandthsToDecimal(line.quantity),
        note: line.note,
        ...(line.menuItemId === pasta.menuItemId ? { variantId: line.productId } : {}),
        ...(extra ? { extras: bacon(extra.quantity / line.quantity) } : {}),
      };
    });
};

/** Saves the Counter's basket on the bill. */
const saveBasket = async (billId: string, lines: object[], more: object = {}) =>
  send(venue().app, venue().cookie, "PUT", `/api/working-orders/${billId}`, {
    dining: "eat_in",
    revision: await billRevisionOf(venue(), billId),
    expectedEdit: await editOf(billId),
    lines,
    ...more,
  });

/** Pays the bill in cash with the Counter's basket sent beside the payment. */
const payBasket = async (billId: string, lines: object[]) =>
  send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "50.00",
    dining: "eat_in",
    expectedEdit: await editOf(billId),
    basket: { revision: await billRevisionOf(venue(), billId), lines },
  });

/** {@link reopenedUnsent} with `lines` added to it. */
async function reopenedUnsentWith(...lines: object[]) {
  const id = await reopenedUnsent();
  ok(
    await saveBasket(id, [...(await basketOf(id)), ...lines], {
      customItemApproval: { override: settled.ADMIN_PIN() },
    }),
  );
  return id;
}

/** An unpaid Counter order of an Octopus and `lines`, printed and reopened, after its dishes were
 * sent to the kitchen when `sent`. */
async function reopenedUnpaid(sent: boolean, ...lines: object[]) {
  const id = await heldCounterOrder(venue(), counterZone, ["Octopus"]);
  ok(await saveBasket(id, [...(await basketOf(id)), ...lines]));
  const { db, backend, clock, cfg, operatorId } = venue();
  const deps = { db, backend, clock, admission: testTradingAdmission() };
  if (sent) await placeOrder(deps, cfg, id, operatorId);
  await printOrderForTest(deps, cfg, id, operatorId);
  await reopen(id);
  return id;
}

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

  it("refuses a custom item before changing the earlier receipt's basket", async () => {
    const bill = await reopenedToday();
    const expectedEdit = await editOf(bill.tabId);
    await expectRefused(bill, () =>
      send(venue().app, venue().cookie, "POST", `/api/parties/${bill.partyId}/drafts/custom-item`, {
        billId: bill.tabId,
        expectedEdit,
        submissionId: randomUUID(),
        customItemApproval: { override: settled.ADMIN_PIN() },
        custom: { name: "Flowers", unitPriceGross: "5.00", takeawayRateBp: null },
      }),
    );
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
    serveSent(venue(), bill.tabId);
    expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
    expect(
      venue().db.get(sql`select source from sales where working_order_id = ${bill.tabId}`),
    ).toEqual({ source: "business_day_close" });

    ok(await reopenInPlace(venue(), bill.tabId, { approver: settled.ADMIN_PIN() }));
    const before = written(bill);

    // The day close freed its table.
    expect(await save(bill, [newDish()])).toMatchObject({
      status: 409,
      json: { code: "party.not_open" },
    });
    expect(written(bill)).toEqual(before);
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
    seedUnserved(venue(), cancelled.tabId, 2);
    ok(
      await cancelItemHttp(venue().db, venue().app, venue().cookie, cancelled.tabId, 2, undefined, {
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

describe("the Counter's basket saved on an ordinary order", () => {
  it.each(["abc", "1,5", "", "01", 1, undefined])(
    "answers quantity.invalid to a stored dish's quantity of %j",
    async (quantity) => {
      const id = await heldCounterOrder(venue(), counterZone, ["Octopus"]);
      const [octopus] = await basketOf(id);
      const before = orderWritten(id);

      expect(await saveBasket(id, [{ ...octopus!, quantity }])).toMatchObject({
        status: 400,
        json: { code: "quantity.invalid", params: { reason: "format" } },
      });
      expect(orderWritten(id)).toEqual(before);
    },
  );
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
    const before = orderWritten(id);

    expect(await payBasket(id, [...(await basketOf(id)), largePasta()])).toMatchObject({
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

  it("is refused more of a dish, sent or not, when the receipt is from an earlier day", async () => {
    const sent = await yesterday(reopenedCounter);
    const [octopus, croquettes] = await basketOf(sent);
    await expectBasketRefused(sent, [{ ...octopus!, quantity: "3" }, croquettes!]);

    const unsent = await yesterday(reopenedUnsent);
    const [held] = await basketOf(unsent);
    await expectBasketRefused(unsent, [{ ...held!, quantity: "5" }]);
  });

  it("is accepted more of a dish when the receipt is from today", async () => {
    const id = await reopenedCounter();
    const [octopus, croquettes] = await basketOf(id);

    ok(await saveBasket(id, [{ ...octopus!, quantity: "3" }, croquettes!]));

    expect((await namesOf(id)).filter((name) => name === "Octopus")).toHaveLength(3);
  });

  it("may still change a dish's note, take an extra off it, lower it and take it off when the receipt is from an earlier day", async () => {
    const id = await yesterday(() =>
      reopenedUnsentWith(
        { menuItemId: burger.menuItemId, quantity: "1", extras: bacon() },
        { menuItemId: ham, quantity: "0.500" },
      ),
    );
    const [octopus, withBacon, half] = await basketOf(id);

    await expectBasketRefused(id, [octopus!, withBacon!, { ...half!, quantity: "0.501" }]);
    ok(await saveBasket(id, [octopus!, { ...withBacon!, note: "No cheese" }, half!]));
    expect(await namesOf(id)).toContain("Smoked bacon");
    ok(
      await saveBasket(id, [
        octopus!,
        { ...withBacon!, note: "No cheese", extras: [] },
        { ...half!, quantity: "0.250" },
      ]),
    );
    const changed = await dishesOf(venue(), id);
    expect(changed.map(({ name, note, quantity }) => [name, note, quantity])).toEqual([
      ["Octopus", null, 1000],
      ["Veggie burger", "No cheese", 1000],
      ["Cured ham", null, 250],
    ]);

    ok(await saveBasket(id, [octopus!]));
    expect(await namesOf(id)).toEqual(["Octopus"]);
  });

  it("is refused an extra a dish does not have, and more of one it has, when the receipt is from an earlier day", async () => {
    const id = await yesterday(() =>
      reopenedUnsentWith(
        { menuItemId: burger.menuItemId, quantity: "1" },
        { ...largePasta(), extras: bacon() },
      ),
    );
    const [octopus, plain, withBacon] = await basketOf(id);

    await expectBasketRefused(id, [octopus!, { ...plain!, extras: bacon() }, withBacon!]);
    await expectBasketRefused(id, [octopus!, plain!, { ...withBacon!, extras: bacon(2) }]);
    // Bacon moved from one dish to another is an extra the other did not have.
    await expectBasketRefused(id, [
      octopus!,
      { ...plain!, extras: bacon() },
      { ...withBacon!, extras: [] },
    ]);
  });

  it("may keep two extras of one list, one sold by weight, but not gain one of them from another list, when the receipt is from an earlier day", async () => {
    const extras = [
      {
        listId: burger.listId,
        picks: [
          { productId: burger.bacon, quantity: 1 },
          { productId: burger.cheese, quantity: 2 },
        ],
      },
    ];
    const id = await yesterday(() =>
      reopenedUnsentWith({ menuItemId: burger.menuItemId, quantity: "1", extras }),
    );
    const [octopus, stored] = await basketOf(id);
    const loaded = { ...stored!, extras };

    ok(await saveBasket(id, [octopus!, loaded]));
    expect((await dishesOf(venue(), id)).map(({ name, quantity }) => [name, quantity])).toEqual([
      ["Octopus", 1000],
      ["Veggie burger", 1000],
      ["Smoked bacon", 1000],
      ["Goat cheese", 60],
    ]);

    const sides = {
      listId: burger.sidesId,
      picks: [{ productId: burger.bacon, quantity: 1 }],
    };
    await expectBasketRefused(id, [octopus!, { ...loaded, extras: [...extras, sides] }]);
  });

  it("is refused an extra sent with a payment when the receipt is from an earlier day", async () => {
    const id = await yesterday(() =>
      reopenedUnpaid(false, { menuItemId: burger.menuItemId, quantity: "1" }),
    );
    const [octopus, plain] = await basketOf(id);
    const before = orderWritten(id);

    expect(await payBasket(id, [octopus!, { ...plain!, extras: bacon() }])).toMatchObject({
      status: 409,
      json: { code: "bill.reopened_away" },
    });
    expect(orderWritten(id)).toEqual(before);
  });

  it("may swap a dish for another variant with the extras it has, but not with more, when the receipt is from an earlier day", async () => {
    const id = await yesterday(() => reopenedUnsentWith({ ...largePasta(), extras: bacon() }));
    const [octopus, large] = await basketOf(id);
    const swapped = { ...large!, variantId: pasta.small };

    await expectBasketRefused(id, [octopus!, { ...swapped, extras: bacon(2) }]);
    ok(await saveBasket(id, [octopus!, swapped]));

    expect((await dishesOf(venue(), id)).slice(1).map(({ productId }) => productId)).toEqual([
      pasta.small,
      burger.bacon,
    ]);
  });

  it("is accepted an extra when the receipt is from today", async () => {
    const id = await reopenedUnsentWith({ menuItemId: burger.menuItemId, quantity: "1" });
    const [octopus, plain] = await basketOf(id);

    ok(await saveBasket(id, [octopus!, { ...plain!, extras: bacon() }]));

    expect(await namesOf(id)).toEqual(["Octopus", "Veggie burger", "Smoked bacon"]);
  });

  it("is refused more of a custom dish, and accepted the same of it, when the receipt is from an earlier day", async () => {
    const id = await yesterday(() =>
      reopenedUnsentWith({
        custom: { name: "Birthday cake", unitPriceGross: "5.00", takeawayRateBp: null },
        quantity: "1",
        makeAt: null,
      }),
    );
    const [octopus, { workingOrderLineId }] = (await basketOf(id)) as [BasketLine, BasketLine];
    const cake = { workingOrderLineId, custom: true, quantity: "1", makeAt: null };

    await expectBasketRefused(id, [octopus, { ...cake, quantity: "2" }]);
    ok(await saveBasket(id, [octopus, cake]));

    expect(await namesOf(id)).toEqual(["Octopus", "Birthday cake"]);
  });

  it("answers quantity.invalid to a badly written quantity when the receipt is from an earlier day", async () => {
    const id = await yesterday(reopenedUnsent);
    const [octopus] = await basketOf(id);

    expect(await saveBasket(id, [{ ...octopus!, quantity: "abc" }])).toMatchObject({
      status: 400,
      json: { code: "quantity.invalid", params: { reason: "format" } },
    });
  });

  it.each([
    ["", undefined],
    [", a discounted one too", "2.00"],
  ])(
    "may still swap a dish for another variant, but not for more of it, when the receipt is from an earlier day%s",
    async (_, off) => {
      const id = await yesterday(async () => {
        const id = await reopenedUnsent();
        ok(await saveBasket(id, [...(await basketOf(id)), largePasta()]));
        if (off !== undefined) ok(await settled.discountDish(id, "Pasta", off));
        return id;
      });
      const [octopus, large] = await basketOf(id);
      const swapped = { ...large!, variantId: pasta.small };

      await expectBasketRefused(id, [octopus!, swapped, largePasta()]);
      await expectBasketRefused(id, [octopus!, swapped, large!]);
      await expectBasketRefused(id, [octopus!, { ...swapped, quantity: "2" }]);
      ok(await saveBasket(id, [octopus!, swapped], { changedDishDiscounts: keptOn(id) }));

      const dishes = (await dishesOf(venue(), id)).slice(1);
      expect(dishes.map(({ productId }) => productId)).toEqual([pasta.small]);
    },
  );
});

describe("a dish's own change on a reopened bill", () => {
  const change = async (billId: string, patch: object, lineNo = 1) =>
    send(venue().app, venue().cookie, "PUT", `/api/working-orders/${billId}/lines/${lineNo}`, {
      portionLineNos: [],
      revision: await billRevisionOf(venue(), billId),
      expectedEdit: await editOf(billId),
      ...patch,
    });

  it("is refused more of the dish when the receipt is from an earlier day, and accepted without", async () => {
    const bill = await reopenedToday();
    const before = [written(bill), orderWritten(bill.tabId)];

    expect(await change(bill.tabId, { quantity: "3" })).toMatchObject({
      status: 409,
      json: { code: "bill.reopened_away", params: { workingOrderId: bill.tabId } },
    });
    expect([written(bill), orderWritten(bill.tabId)]).toEqual(before);

    ok(await change(bill.tabId, { quantity: "1" }));
    expect(await namesOf(bill.tabId)).toEqual(["Octopus", "Croquettes"]);
  });

  it("is accepted more of the dish when the receipt is from today", async () => {
    const { tabId } = await printedUnpaid();
    await reopen(tabId);

    ok(await change(tabId, { quantity: "3" }));

    expect((await namesOf(tabId)).filter((name) => name === "Octopus")).toHaveLength(3);
  });

  it("is refused an extra it does not have when the receipt is from an earlier day, and may lose one", async () => {
    const id = await yesterday(() =>
      reopenedUnpaid(
        true,
        { menuItemId: burger.menuItemId, quantity: "1" },
        { ...largePasta(), extras: bacon() },
      ),
    );
    const lineNoOf = async (name: string) =>
      (await dishesOf(venue(), id)).find((line) => line.name === name)!.lineNo;
    const before = orderWritten(id);

    for (const [dish, extras] of [
      ["Veggie burger", bacon()],
      ["Pasta", bacon(2)],
    ] as const)
      expect(await change(id, { extras }, await lineNoOf(dish))).toMatchObject({
        status: 409,
        json: { code: "bill.reopened_away", params: { workingOrderId: id } },
      });
    expect(orderWritten(id)).toEqual(before);

    ok(await change(id, { extras: [] }, await lineNoOf("Pasta")));
    expect(await namesOf(id)).not.toContain("Smoked bacon");
  });
});
