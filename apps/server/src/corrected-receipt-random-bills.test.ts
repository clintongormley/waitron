import { TORTE } from "./testing/venue-dessert.js";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { seededRandom } from "@waitron/adjustments/testing/random.js";
import { removedLine } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, isAppError, saleId as brandSaleId, subtractDecimal } from "@waitron/shared";
import { receiptVersionOf } from "./receipt-version.js";
import type { TillSaleResult } from "./till-sale.js";
import {
  correctedBills,
  setupCorrectedBills,
  type Bill,
  type CorrectedBillVenue,
} from "./testing/corrected-bills.js";
import { paperOf } from "./testing/corrected-rows.js";
import { inTx } from "./testing/party-venue.js";
import { compSpecLine, discountSpecLine } from "./testing/set-menu-spec-fixture.js";
import "./errors.js";

// Random bills corrected by Pay for items, some then with a dish cancelled,
// or given money back and corrected again.
const SEEDS = [4, 5, 7, 11, 14, 19, 21, 23, 26, 40, 41, 42, 43, 60, 62, 64, 65, 81, 92, 98];

let corrected: CorrectedBillVenue;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    corrected = await setupCorrectedBills(db);
  },
});

const steps = correctedBills(() => corrected);
const rows = <T>(query: ReturnType<typeof sql>) => corrected.venue.db.all<T>(query);

/** How many of each dish `lines` hold. */
function counted(lines: { name: string; quantity: number }[]): string {
  const counts = new Map<string, number>();
  for (const { name, quantity } of lines) counts.set(name, (counts.get(name) ?? 0) + quantity);
  return JSON.stringify([...counts].sort());
}

/** Where `ticket` and the bill, less the dishes cancelled off it, differ in how many of each dish
 * they hold or what was taken off. */
function billFaults(bill: Bill, ticket: TillSaleResult): string[] {
  const held = rows<{ name: string; quantity: number; off: number }>(
    sql`select descriptions ->> ${ticket.namesLocale} as name, quantity / 1000.0 as quantity,
        coalesce(round(list_unit_price_gross * quantity * 1.0 / price_quantity) - line_total, 0) as off
      from working_order_lines line where working_order_id = ${bill.tabId}
        and not ${removedLine(sql`line.id`)}`,
  );
  const onBill = counted(held);
  const onPaper = counted(
    ticket.lines.map(({ descriptions, quantity }) => ({
      name: descriptions[ticket.namesLocale!]!,
      quantity: Number(quantity),
    })),
  );
  const off = held.reduce((total, line) => total + line.off, 0);
  const offPaper = [
    ...ticket.lines.flatMap((line) => line.adjustments ?? []),
    ...(ticket.billAdjustments ?? []),
  ].reduce((total, { amount }) => total + Math.round(Number(amount) * 100), 0);
  return [
    ...(onBill === onPaper ? [] : [`the bill holds ${onBill}`]),
    ...(off === offPaper ? [] : [`${off} off the bill, ${offPaper} off the paper`]),
  ];
}

it.each(SEEDS)("prints every document of random bill %i right", async (seed) => {
  const { int, chance, pick } = seededRandom(seed);
  // Of its own, so that a step drawn from it leaves the bill and its payments as they were.
  const after = seededRandom(seed + 1_000_000);
  const story: string[] = [];
  const faults: string[] = [];
  const first = new Map<string, string>();
  let givenBack = false;

  const menu = ["Soup", "Hake", "Ham", "Sirloin", "Soup", "Ham", "Lemonade", "Lemonade", "Hake"];
  menu.push("Paella", "Water", TORTE, "Olives", "Coffee", "Cake");
  const dishes = Array.from({ length: int(3, 6) }, () => {
    const name = pick(menu);
    const quantity = chance(0.35) ? "2" : "1";
    return { name, quantity, bread: name === "Soup" && chance(0.3) };
  });
  const bill = await steps.bill(dishes, chance(0.6) ? "takeaway" : undefined);
  story.push(JSON.stringify(dishes));

  const linesOf = (alone: boolean) =>
    rows<{ id: string; name: string; quantity: number; charged: number; off: number }>(
      sql`select id, name, quantity / 1000 as quantity, line_total as charged,
          list_unit_price_gross is not null as off
        from working_order_lines line
        where working_order_id = ${bill.tabId} and parent_line_id is null
          and not ${removedLine(sql`line.id`)}
          and (set_menu_role is null or (not ${alone} and set_menu_role <> 'set_menu'))
        order by line_no`,
    );
  const payFor = async (how: "cash" | "declined"): Promise<boolean> => {
    const { id: lineId, name, quantity } = pick(linesOf(false));
    const one = quantity > 1 && chance(0.6);
    const what = `${one ? 1 : quantity} ${name} by ${how}`;
    try {
      const picks = [{ lineId, ...(one ? { quantity: "1" } : {}) }];
      story.push(`paid ${await steps.payForItems(bill, picks, how)} for ${what}`);
      return true;
    } catch (error) {
      if (!isAppError(error) || error.code !== "bill.nothing_outstanding") throw error;
      story.push(`${error.code} for ${what}`);
      return false;
    }
  };
  const discount = async (percentBp: number, lineId: string | null = null) => {
    await discountSpecLine(corrected.spec, bill.tabId, lineId, percentBp);
    story.push(`${percentBp / 100}% off ${lineId === null ? "the bill" : "the first dish"}`);
  };
  const free = async () => {
    const { id, name } = linesOf(true)[0]!;
    await compSpecLine(corrected.spec, bill.tabId, id);
    story.push(`${name} free`);
  };

  const held = int(0, 99);
  if (held < 45) await discount(pick([1000, 1500, 500]));
  else if (held < 60) await discount(1000, linesOf(true)[0]!.id);
  else if (held < 70) await free();

  const kind = int(0, 99);
  if (kind < 20) await steps.chooseFullInvoice(bill);
  const printed = await steps.print(bill);
  let sale = printed;
  if (kind < 7) await steps.changeCustomer(sale);
  else if (kind < 12) await steps.replace(sale);
  else if (kind >= 20 && kind < 45) {
    sale = await steps.makeFullInvoice(sale);
    if (kind < 28) await steps.replace(sale);
  }
  let madeFull = kind < 45;
  story.push(`printed, ${kind}`);

  /** Reads again every document filed since the bill was printed. Once money is given back, they
   * need only add up. */
  const check = async () => {
    const newest = await inTx(corrected.venue, (tx) =>
      receiptVersionOf(tx, bill.tabId, brandSaleId(printed)),
    );
    for (const { id } of rows<{ id: string }>(
      sql`select id from sales
        where rowid >= (select rowid from sales where id = ${printed}) order by rowid`,
    )) {
      const ticket = await steps.ticketOf(id);
      const { rows: added, drawn, against } = paperOf(ticket);
      const { lines, reductions = [], billAdjustments, total } = ticket;
      // Money given back naming no dish is a reduction, not a line.
      const left = reductions.reduce(
        (sum, { gross }) => subtractDecimal(sum, decimal(gross)),
        decimal(added),
      );
      const text = JSON.stringify({ lines, billAdjustments, total });
      const was = first.get(id) ?? text;
      first.set(id, was);
      const wrong = [
        ...(left === total ? [] : [`rows come to ${left}, not ${total}`]),
        ...(drawn === against ? [] : [`drawn, they come to ${drawn}, not ${against}`]),
        // The bill's own receipt words its discounts from the bill as it now stands.
        ...(givenBack || id === printed || was === text ? [] : [`first printed ${was}`]),
        ...(givenBack || id !== newest ? [] : billFaults(bill, ticket)),
      ];
      if (wrong.length > 0) faults.push(`${ticket.invoiceNumber}: ${wrong.join("; ")}: ${text}`);
    }
  };
  const giveBack = async () => {
    const line = after.pick(await steps.dishesToGiveBack(sale));
    const [whole, named] = [after.chance(0.5), after.chance(0.7)];
    const amount = !named ? "0.50" : whole || Number(line.left) < 2 ? line.left : "1.00";
    await steps.giveBack(sale, amount, named ? line.id : undefined);
    givenBack = true;
    story.push(`${amount} given back${named ? ` on ${line.quantity} of a dish` : ""}`);
    await check();
  };

  for (let step = 0; step < int(2, 3); step++) {
    corrected.clock.ahead = after.chance(0.3) ? 3_600_000 : 0;
    if (corrected.clock.ahead > 0) story.push("the clock an hour fast");
    if (chance(0.5)) await payFor("cash");
    else if (await payFor("declined")) {
      const change = int(0, 99);
      if (change < 50) {
        await steps.removeDiscounts(bill);
        story.push("discounts removed");
      } else if (change < 70) await discount(1000);
      else if (change < 80) await free();
      await payFor("cash");
    }
    await check();
    if (chance(0.1) && !madeFull) {
      sale = await steps.makeFullInvoice(sale);
      madeFull = true;
      story.push("made a full invoice");
      await check();
    }
  }
  corrected.clock.ahead = 0;

  // One dish cancelled, when another charged stays for the steps below. Not beside a dish with money
  // off: cancelling can put the bill back to its menu prices, which is not this test's to judge.
  const left = linesOf(false);
  const charged = left.filter((line) => line.charged > 0);
  if (charged.length > 1 && left.every(({ off }) => off === 0)) {
    if (!steps.stateOf(bill).reopened) await steps.reopen(bill);
    const { id, name } = charged[seed % charged.length]!;
    await steps.cancel(bill, id);
    await steps.close(bill);
    story.push(`${name} cancelled`);
    await check();
  }

  if (after.chance(0.6)) {
    await steps.payRest(bill);
    await giveBack();
    if (after.chance(0.5)) {
      await steps.reopen(bill);
      await steps.order(bill, [{ name: "Coffee", quantity: "1" }]);
      story.push("reopened for a Coffee");
      await steps.payRest(bill);
      await check();
      await giveBack();
    }
  }
  expect({ story, faults }).toEqual({ story, faults: [] });
});
