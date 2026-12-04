import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { centsToDecimal } from "@waitron/shared";
import { insertPartyBill } from "./parties.js";
import { payForItems, previewPayForItems } from "./pay-for-items.js";
import { buildReceiptDocument } from "./receipt-document.js";
import { readBillSetMenus } from "./set-menu-bill.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { readSettledTicket } from "./till-sale.js";
import { mergeBills, moveDishes } from "./testing/bill-action-fixture.js";
import { billDiscountReads, crystallised, goneSetMenu } from "./testing/bill-discounts.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import { ensureOperator } from "./testing/cancel-line.js";
import { FULL_INVOICE_DOCUMENT_FIXTURE } from "./testing/full-invoice-fixture.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import {
  commandFor,
  inTx,
  join,
  seatWithNoAllergies,
  type PartyVenue,
} from "./testing/party-venue.js";
import {
  addSpecDishesToFullMenu,
  cancelSpecLineKeepingCharge,
  compSpecLine,
  discountSpecLine,
  printSpecBill,
  setupSetMenuSpecVenue,
  specDeps,
  specGrouping,
  specLineId,
  specPayRequest,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { splitTable } from "./testing/table-action-fixture.js";

let spec: SpecVenue;
let venue: PartyVenue;
/** The ordinary menu's offer of each dish. */
let ordinary: Record<SpecDish, string>;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    await inTx(venue, (tx) => ensureOperator(tx, venue.operator.personId));
  },
});

type Bill = { partyId: string; tabId: string };

/** Sends the dishes, and `items` from the venue's other products, onto the bill as one round. */
function send(bill: Bill, dishes: readonly SpecDish[], items: readonly string[] = []) {
  return inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [
        {
          lines: [
            ...dishes.map((dish) => ({ menuItemId: ordinary[dish], quantity: "1" })),
            ...items.map((item) => ({ menuItemId: venue.item(item), quantity: "1" })),
          ],
          release: "fire",
        },
      ],
    }),
  );
}

/** A seated bill holding a Soup and Sirloin Daily at 10% (17.10), and `items` beside it. */
async function tenPercentDaily(items: readonly string[] = []) {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await send(bill, ["Soup", "Sirloin"], items);
  await discountSpecLine(spec, bill.tabId, await specLineId(spec, bill.tabId, "Daily menu"), 1000);
  expect(await shown(bill.tabId)).toBe(centsToDecimal(1710 + 200 * items.length));
  const [ten] = await held(bill.tabId);
  return {
    bill,
    ten: ten!.id,
    soup: await specLineId(spec, bill.tabId, "Soup"),
    sirloin: await specLineId(spec, bill.tabId, "Sirloin"),
    daily: await specLineId(spec, bill.tabId, "Daily menu"),
  };
}

async function otherBill(bill: Bill): Promise<Bill> {
  return {
    partyId: bill.partyId,
    tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, bill.partyId)),
  };
}

async function move(from: Bill, to: Bill, lineIds: string[]) {
  const command = await commandFor(venue, from.partyId);
  return inTx(venue, (tx) => moveDishes(tx, venue.cfg, from.tabId, to.tabId, lineIds, command));
}

const { held, shown, askedAbout } = billDiscountReads(() => venue);

async function total(billId: string) {
  return (await specRows(spec, billId)).reduce((sum, { lineTotal }) => sum + lineTotal, 0);
}

const SIRLOIN_DAILY = {
  rows: [
    { what: "Sirloin", price: 500, in: "Daily menu 1" },
    { what: "Daily menu 1", price: 1400 },
  ],
  total: 1900,
};

/** A Soup and Hake Daily, the second on its bill, at 14.00. */
const SOUP_AND_HAKE_DAILY = {
  rows: [
    { what: "Soup", price: 0, in: "Daily menu 2" },
    { what: "Hake", price: 0, in: "Daily menu 2" },
    { what: "Daily menu 2", price: 1400 },
  ],
};

/** The Soup and Sirloin Daily still holding its 10%. */
const DISCOUNTED_DAILY = {
  rows: [
    { what: "Soup", price: 0, in: "Daily menu 1" },
    { what: "Sirloin", price: 450, in: "Daily menu 1" },
    { what: "Daily menu 1", price: 1260 },
  ],
  total: 1710,
};

it("moves the Sirloin of a 10% Daily alone, the 10% staying on its bill, taking nothing and asked about: the Soup 6.00, the Sirloin a Daily of its own (D50)", async () => {
  const { bill, sirloin, ten } = await tenPercentDaily();
  const target = await otherBill(bill);

  await move(bill, target, [sirloin]);

  expect(await held(bill.tabId)).toMatchObject([{ id: ten, setMenuLineId: null }]);
  expect(await askedAbout(bill.tabId)).toMatchObject(goneSetMenu(ten));
  expect(await held(target.tabId)).toEqual([]);
  expect(await shown(bill.tabId)).toBe("6.00");
  expect(await specGrouping(spec, bill.tabId)).toEqual({
    rows: [{ what: "Soup", price: 600, in: null }],
    total: 600,
  });
  expect(await specGrouping(spec, target.tabId)).toEqual(SIRLOIN_DAILY);
});

it("offers the Sirloin of a 10% Daily, whose supplement the 10% took, as a dish that moves alone", async () => {
  const { bill, sirloin } = await tenPercentDaily();

  const { dishes } = await inTx(venue, (tx) => readBillSetMenus(tx, bill.tabId));

  expect(dishes.find(({ lineId }) => lineId === sirloin)).toMatchObject({ movable: true });
});

it("splits a table with the Sirloin of a 10% Daily as a loose dish, the 10% staying on its bill and asked about (D50)", async () => {
  const { bill, sirloin, ten } = await tenPercentDaily();
  const leaving = await venue.table(randomUUID());
  await join(venue, bill.partyId, leaving);
  const command = await commandFor(venue, bill.partyId);

  const { billIds } = await inTx(venue, (tx) =>
    splitTable(
      tx,
      venue.cfg,
      bill.partyId,
      leaving,
      { wholeBillIds: [], loose: [{ billId: bill.tabId, lineIds: [sirloin] }] },
      command,
    ),
  );

  expect(await held(bill.tabId)).toMatchObject([{ id: ten, setMenuLineId: null }]);
  expect(await askedAbout(bill.tabId)).toMatchObject(goneSetMenu(ten));
  expect(await total(bill.tabId)).toBe(600);
  expect(await shown(bill.tabId)).toBe("6.00");
  expect(await held(billIds.at(-1)!)).toEqual([]);
  expect(await specGrouping(spec, billIds.at(-1)!)).toEqual(SIRLOIN_DAILY);
});

it.each<{ name: string; moving: (daily: Awaited<ReturnType<typeof tenPercentDaily>>) => string[] }>(
  [
    { name: "by its row", moving: ({ daily }) => [daily] },
    { name: "by naming both its dishes", moving: ({ soup, sirloin }) => [soup, sirloin] },
  ],
)("moves a 10% Daily whole $name, holding its 10% (D51)", async ({ moving }) => {
  const daily = await tenPercentDaily(["Water"]);
  const target = await otherBill(daily.bill);

  await move(daily.bill, target, moving(daily));

  expect(await specGrouping(spec, daily.bill.tabId)).toEqual({
    rows: [{ what: "Water", price: 200, in: null }],
    total: 200,
  });
  expect(await held(daily.bill.tabId)).toEqual([]);
  expect(await held(target.tabId)).toMatchObject([
    { id: daily.ten, setMenuLineId: await specLineId(spec, target.tabId, "Daily menu") },
  ]);
  expect(await shown(target.tabId)).toBe("17.10");
  await send(target, ["Soup", "Hake"]);
  expect(await shown(target.tabId)).toBe("31.10");
  await crystallised(venue, target.tabId);
  expect(await specGrouping(spec, target.tabId)).toEqual({
    rows: [...DISCOUNTED_DAILY.rows, ...SOUP_AND_HAKE_DAILY.rows],
    total: 1710 + 1400,
  });
});

it("prints a 10% Daily moved whole as one Discount 10% under the Daily on its new bill", async () => {
  const daily = await tenPercentDaily(["Water"]);
  const target = await otherBill(daily.bill);
  await move(daily.bill, target, [daily.soup, daily.sirloin]);
  await printSpecBill(spec, target.partyId, target.tabId);

  const ticket = await inTx(venue, (tx) =>
    readSettledTicket(venue.backend, tx, venue.cfg, target.tabId),
  );
  const { elements } = buildReceiptDocument({
    ...FULL_INVOICE_DOCUMENT_FIXTURE,
    invoiceLocale: "en-GB",
    namesLocale: "en-GB",
    result: ticket,
  });
  const rules = elements.flatMap((element, at) => (element.kind === "rule" ? [at] : []));
  const printed = elements
    .slice(rules[2]! + 1, rules[3])
    .flatMap((element) => (element.kind === "amount" ? [[element.caption, element.amount]] : []));
  expect(printed).toEqual([
    ["1  Sirloin", "+5.00"],
    ["1  Daily menu", "14.00"],
    ["  Discount 10%", "-1.90"],
  ]);
  expect(ticket.total).toBe("17.10");
});

/** Prints the bill and answers its total and every comp or discount line its receipt prints. */
async function printedAdjustments(bill: Bill) {
  await printSpecBill(spec, bill.partyId, bill.tabId);
  const ticket = await inTx(venue, (tx) =>
    readSettledTicket(venue.backend, tx, venue.cfg, bill.tabId),
  );
  return {
    total: ticket.total,
    lines: ticket.lines.flatMap((line) => line.adjustments ?? []),
    onBill: ticket.billAdjustments ?? [],
  };
}

it("keeps the Water's 25% line on the bill a 10% Daily moved away from, and prints the 10% once on the new bill", async () => {
  const daily = await tenPercentDaily(["Water"]);
  await discountSpecLine(
    spec,
    daily.bill.tabId,
    await specLineId(spec, daily.bill.tabId, "Water"),
    2500,
  );
  const target = await otherBill(daily.bill);

  await move(daily.bill, target, [daily.soup, daily.sirloin]);

  expect(await printedAdjustments(daily.bill)).toEqual({
    total: "1.50",
    lines: [{ kind: "discount", percentBp: 2500, amount: "0.50" }],
    onBill: [],
  });
  expect(await printedAdjustments(target)).toEqual({
    total: "17.10",
    lines: [{ kind: "discount", percentBp: 1000, amount: "1.90" }],
    onBill: [],
  });
});

it("prints only a new Daily's 20% on the bill a 10% Daily moved away from", async () => {
  const daily = await tenPercentDaily(["Water"]);
  const target = await otherBill(daily.bill);
  await move(daily.bill, target, [daily.soup, daily.sirloin]);
  await send(daily.bill, ["Soup", "Sirloin"]);
  await discountSpecLine(
    spec,
    daily.bill.tabId,
    await specLineId(spec, daily.bill.tabId, "Daily menu"),
    2000,
  );

  // The Water's 2.00 and a Daily of 19.00 at 20% off (3.80).
  expect(await printedAdjustments(daily.bill)).toEqual({
    total: "17.20",
    lines: [{ kind: "discount", percentBp: 2000, amount: "3.80" }],
    onBill: [],
  });
  expect(await printedAdjustments(target)).toEqual({
    total: "17.10",
    lines: [{ kind: "discount", percentBp: 1000, amount: "1.90" }],
    onBill: [],
  });
});

it("merges a bill holding a 10% Daily into another, the Daily keeping its 10% (D51)", async () => {
  const { bill, ten } = await tenPercentDaily();
  const into = await otherBill(bill);
  const command = await commandFor(venue, bill.partyId);

  await inTx(venue, (tx) => mergeBills(tx, venue.cfg, into.tabId, bill.tabId, command));

  expect(await held(into.tabId)).toMatchObject([
    { id: ten, setMenuLineId: await specLineId(spec, into.tabId, "Daily menu") },
  ]);
  expect(await shown(into.tabId)).toBe("17.10");
  await send(into, ["Soup", "Hake"]);
  expect(await shown(into.tabId)).toBe("31.10");
  await crystallised(venue, into.tabId);
  expect(await specGrouping(spec, into.tabId)).toEqual({
    rows: [...DISCOUNTED_DAILY.rows, ...SOUP_AND_HAKE_DAILY.rows],
    total: 1710 + 1400,
  });
});

function payDeps() {
  return { ...specDeps(spec), provider: new SimulatorPaymentProvider(venue.db) };
}

async function preview(bill: Bill, lineIds: string[]) {
  const before = await specRows(spec, bill.tabId);
  const { total } = await previewPayForItems(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    { picks: lineIds.map((lineId) => ({ lineId })), method: "cash", tendered: "100.00" },
    venue.operator,
    null,
  );
  expect(await specRows(spec, bill.tabId)).toEqual(before);
  return total;
}

async function payFor(bill: Bill, lineIds: string[], applied: string, by: "cash" | "declined") {
  const paid = await payForItems(
    payDeps(),
    venue.cfg,
    bill.tabId,
    await specPayRequest(
      spec,
      bill,
      lineIds.map((lineId) => ({ lineId })),
      by === "cash"
        ? { method: "cash", applied, tendered: applied }
        : { method: "card", applied, entry: "reader", simulationOutcome: "declined" },
    ),
    venue.operator,
    null,
  );
  expect(paid.payment.outcome).toBe(by === "cash" ? "received" : "declined");
  return paid.billId;
}

it("prices the Sirloin of a 10% Daily paid alone at 19.00, the 10% staying on its bill and asked about once paid (D50)", async () => {
  const { bill, sirloin, ten } = await tenPercentDaily();
  expect(await preview(bill, [sirloin])).toBe("19.00");

  const paidOn = await payFor(bill, [sirloin], "19.00", "cash");

  expect(await held(bill.tabId)).toMatchObject([{ id: ten, setMenuLineId: null }]);
  expect(await askedAbout(bill.tabId)).toMatchObject(goneSetMenu(ten));
  expect(await shown(bill.tabId)).toBe("6.00");
  expect(await inTx(venue, (tx) => storedOrderTotal(tx, paidOn))).toBe("19.00");
  expect(await specGrouping(spec, bill.tabId)).toEqual({
    rows: [{ what: "Soup", price: 600, in: null }],
    total: 600,
  });
});

it("works out what the Sirloin of a 10% Daily paid alone leaves as the Soup's 6.00, refusing it below an advance of 7.00", async () => {
  const { bill, sirloin } = await tenPercentDaily();
  await takeBillPayment(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "7.00",
      method: "cash",
      tendered: "7.00",
      applied: "7.00",
      tip: "0.00",
      ownReceipt: true,
    },
    venue.operator,
  );

  await expect(preview(bill, [sirloin])).rejects.toMatchObject({
    code: "bill.below_advances",
  });
});

it("keeps the 10% on its bill, asked about, once a declined card brings back the Sirloin of its Daily paid alone (D50)", async () => {
  const { bill, sirloin, ten } = await tenPercentDaily();

  await payFor(bill, [sirloin], "19.00", "declined");

  expect(await total(bill.tabId)).toBe(1900);
  expect(await held(bill.tabId)).toMatchObject([{ id: ten, setMenuLineId: null }]);
  expect(await askedAbout(bill.tabId)).toMatchObject(goneSetMenu(ten));
  expect(await shown(bill.tabId)).toBe("19.00");
});

it("pays for both dishes of a 10% Daily at 17.10, the Daily going with them holding its 10% (D51)", async () => {
  const { bill, soup, sirloin } = await tenPercentDaily(["Water"]);
  expect(await preview(bill, [soup, sirloin])).toBe("17.10");

  const paidOn = await payFor(bill, [soup, sirloin], "17.10", "cash");

  expect(await specGrouping(spec, paidOn)).toEqual(DISCOUNTED_DAILY);
  expect(await total(bill.tabId)).toBe(200);
});

it("brings a 10% Daily back holding its 10% when the card paying for both its dishes is declined (D51)", async () => {
  const { bill, soup, sirloin } = await tenPercentDaily(["Water"]);

  await payFor(bill, [soup, sirloin], "17.10", "declined");

  expect(await total(bill.tabId)).toBe(2100);
  expect(await held(bill.tabId)).toMatchObject([
    { setMenuLineId: await specLineId(spec, bill.tabId, "Daily menu") },
  ]);
  expect(await shown(bill.tabId)).toBe("19.10");
});

it("moves a Daily of a bill discounted 10% as a whole with both its dishes, holding its part (D51)", async () => {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await send(bill, ["Soup", "Hake"], ["Water"]);
  await discountSpecLine(spec, bill.tabId, null, 1000);
  const [tenOffBill] = await held(bill.tabId);
  expect(tenOffBill).toMatchObject({ lineId: null, setMenuLineId: null, percentBp: 1000 });
  expect(await shown(bill.tabId)).toBe("14.40");
  const target = await otherBill(bill);

  await move(bill, target, [
    await specLineId(spec, bill.tabId, "Soup"),
    await specLineId(spec, bill.tabId, "Hake"),
  ]);

  expect(await held(bill.tabId)).toMatchObject([{ id: tenOffBill!.id, percentBp: 1000 }]);
  expect(await held(target.tabId)).toMatchObject([
    {
      lineId: await specLineId(spec, target.tabId, "Daily menu"),
      setMenuLineId: null,
      action: "discount_amount",
      amount: 140,
      origin: "bill_share",
    },
  ]);
  expect(await shown(target.tabId)).toBe("12.60");
  expect(await shown(bill.tabId)).toBe("1.80");
  await crystallised(venue, target.tabId);
  await crystallised(venue, bill.tabId);
  expect(await specGrouping(spec, target.tabId)).toEqual({
    rows: [
      { what: "Soup", price: 0, in: "Daily menu 1" },
      { what: "Hake", price: 0, in: "Daily menu 1" },
      { what: "Daily menu 1", price: 1260 },
    ],
    total: 1260,
  });
  expect(await total(bill.tabId)).toBe(180);
});

it("still refuses moving a dish of a Daily held by a kept-charge cancel, alone or with every dish named (D18)", async () => {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await send(bill, ["Soup", "Hake"]);
  const soup = await specLineId(spec, bill.tabId, "Soup");
  const hake = await specLineId(spec, bill.tabId, "Hake");
  await cancelSpecLineKeepingCharge(spec, bill.tabId, hake);
  const target = await otherBill(bill);
  const before = await specRows(spec, bill.tabId);

  for (const moving of [[hake], [soup, hake]]) {
    await expect(move(bill, target, moving)).rejects.toMatchObject({
      code: "set_menu.moves_with_set_menu",
    });
  }
  expect(await specRows(spec, bill.tabId)).toEqual(before);
});

it("moves a free Daily's dish alone as any 10% one, the Free staying on its bill and asked about (D50)", async () => {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await send(bill, ["Soup", "Hake"]);
  await compSpecLine(spec, bill.tabId, await specLineId(spec, bill.tabId, "Daily menu"));
  const [free] = await held(bill.tabId);
  const target = await otherBill(bill);

  await move(bill, target, [await specLineId(spec, bill.tabId, "Hake")]);

  expect(await held(bill.tabId)).toMatchObject([{ id: free!.id, setMenuLineId: null }]);
  expect(await askedAbout(bill.tabId)).toMatchObject(goneSetMenu(free!.id));
  expect(await shown(bill.tabId)).toBe("6.00");
  expect(await total(bill.tabId)).toBe(600);
  expect(await total(target.tabId)).toBe(1400);
});

/** A Soup and Sirloin Daily that a kept-charge cancel of the Soup fixes in place, the Sirloin
 * holding a 10% of its own when `discounted`. */
async function keptChargeDaily(discounted: boolean) {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await send(bill, ["Soup", "Sirloin"]);
  const soup = await specLineId(spec, bill.tabId, "Soup");
  const sirloin = await specLineId(spec, bill.tabId, "Sirloin");
  await cancelSpecLineKeepingCharge(spec, bill.tabId, soup);
  if (discounted) {
    await discountSpecLine(spec, bill.tabId, sirloin, 1000);
    expect(await held(bill.tabId)).toMatchObject([
      { lineId: sirloin, setMenuLineId: null, origin: "given", percentBp: 1000 },
    ]);
  }
  expect(await specGrouping(spec, bill.tabId)).toEqual({
    rows: [
      { what: "Soup", price: 0, in: "Daily menu 1" },
      { what: "Sirloin", price: 500, in: "Daily menu 1" },
      { what: "Daily menu 1", price: 1400 },
    ],
    total: 1900,
  });
  return { bill, sirloin, rows: await specRows(spec, bill.tabId), held: await held(bill.tabId) };
}

/** Expects `refused` to be refused naming the Sirloin, the bill as it was. */
async function expectSirloinRefused(
  daily: Awaited<ReturnType<typeof keptChargeDaily>>,
  refused: Promise<unknown>,
) {
  await expect(refused).rejects.toMatchObject({
    code: "set_menu.moves_with_set_menu",
    params: { dishName: "Sirloin" },
  });
  expect(await specRows(spec, daily.bill.tabId)).toEqual(daily.rows);
  expect(await held(daily.bill.tabId)).toEqual(daily.held);
}

it("refuses moving alone a Sirloin holding its own 10% in a Daily a kept-charge cancel fixes in place, naming it", async () => {
  const daily = await keptChargeDaily(true);
  const target = await otherBill(daily.bill);

  await expectSirloinRefused(daily, move(daily.bill, target, [daily.sirloin]));
  expect(await specRows(spec, target.tabId)).toEqual([]);
});

it("moves alone the same Sirloin holding no discount, into a Daily of its own at 19.00", async () => {
  const daily = await keptChargeDaily(false);
  const target = await otherBill(daily.bill);

  await move(daily.bill, target, [daily.sirloin]);

  expect(await specGrouping(spec, target.tabId)).toEqual(SIRLOIN_DAILY);
});

it("refuses paying alone for a Sirloin holding its own 10% in a Daily a kept-charge cancel fixes in place, naming it", async () => {
  const daily = await keptChargeDaily(true);

  await expectSirloinRefused(daily, preview(daily.bill, [daily.sirloin]));
  await expectSirloinRefused(daily, payFor(daily.bill, [daily.sirloin], "4.50", "cash"));
});

it("refuses splitting a table with a Sirloin holding its own 10% in a Daily a kept-charge cancel fixes in place as a loose dish, naming it", async () => {
  const daily = await keptChargeDaily(true);
  const leaving = await venue.table(randomUUID());
  await join(venue, daily.bill.partyId, leaving);
  const command = await commandFor(venue, daily.bill.partyId);

  await expectSirloinRefused(
    daily,
    inTx(venue, (tx) =>
      splitTable(
        tx,
        venue.cfg,
        daily.bill.partyId,
        leaving,
        { wholeBillIds: [], loose: [{ billId: daily.bill.tabId, lineIds: [daily.sirloin] }] },
        command,
      ),
    ),
  );
});
