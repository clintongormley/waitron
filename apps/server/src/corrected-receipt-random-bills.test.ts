import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { isAppError, saleId as brandSaleId } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { receiptVersionOf } from "./receipt-version.js";
import type { TillSaleResult } from "./till-sale.js";
import { readOrderRevision } from "./working-order-context.js";
import { send } from "./testing/bill-venue.js";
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

// Random bills corrected by Pay for items, some then given money back and corrected again. Chosen
// so that together they take every step below.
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

/** The same numbers in [0, 1) for the same `seed`, in order. */
function numbers(seed: number): () => number {
  let at = seed;
  return () => {
    at = (at + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(at ^ (at >>> 15), at | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** How many of each dish `lines` hold. */
function counted(lines: { name: string; quantity: number }[]): string {
  const counts = new Map<string, number>();
  for (const { name, quantity } of lines) counts.set(name, (counts.get(name) ?? 0) + quantity);
  return JSON.stringify([...counts].sort());
}

/** Where `ticket` and the bill differ in how many of each dish they hold or what was taken off. */
function billFaults(bill: Bill, ticket: TillSaleResult): string[] {
  const held = rows<{ name: string; quantity: number; off: number }>(
    sql`select descriptions ->> ${ticket.namesLocale} as name, quantity / 1000.0 as quantity,
        coalesce(round(list_unit_price_gross * quantity * 1.0 / price_quantity) - line_total, 0) as off
      from working_order_lines where working_order_id = ${bill.tabId}`,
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

async function removeDiscounts({ tabId }: Bill): Promise<void> {
  const { app, cookie, venue } = corrected;
  for (const { id } of rows<{ id: string }>(
    sql`select id from bill_discounts where working_order_id = ${tabId} order by rowid`,
  )) {
    const path = `/api/working-orders/${tabId}/discounts/${id}`;
    const removed = await send(app, cookie, "DELETE", path, {
      submissionId: randomUUID(),
      expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, tabId)),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
    });
    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
  }
}

it.each(SEEDS)("prints every document of random bill %i right", async (seed) => {
  const next = numbers(seed);
  // Of its own, so that a step drawn from it leaves the bill and its payments as they were.
  const after = numbers(seed + 1_000_000);
  const pick = <T>(from: readonly T[], by = next) => from[Math.floor(by() * from.length)]!;
  const story: string[] = [];
  const faults: string[] = [];
  const first = new Map<string, string>();
  let givenBack = false;

  const menu = ["Soup", "Hake", "Ham", "Sirloin", "Soup", "Ham", "Lemonade", "Lemonade", "Hake"];
  menu.push("Paella", "Water", "Tarta", "Olives", "Coffee", "Cake");
  const dishes = Array.from({ length: 3 + Math.floor(next() * 4) }, () => {
    const name = pick(menu);
    const quantity = next() < 0.35 ? "2" : "1";
    return { name, quantity, bread: name === "Soup" && next() < 0.3 };
  });
  const bill = await steps.bill(dishes, next() < 0.6 ? "takeaway" : undefined);
  story.push(JSON.stringify(dishes));

  const linesOf = (alone: boolean) =>
    rows<{ id: string; name: string; quantity: number }>(
      sql`select id, name, quantity / 1000 as quantity from working_order_lines
        where working_order_id = ${bill.tabId} and parent_line_id is null
          and (set_menu_role is null or (not ${alone} and set_menu_role <> 'set_menu'))
        order by line_no`,
    );
  const payFor = async (how: "cash" | "declined"): Promise<boolean> => {
    const { id: lineId, name, quantity } = pick(linesOf(false));
    const one = quantity > 1 && next() < 0.6;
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

  const held = next();
  if (held < 0.45) await discount(pick([1000, 1500, 500]));
  else if (held < 0.6) await discount(1000, linesOf(true)[0]!.id);
  else if (held < 0.7) await free();

  const kind = next();
  if (kind < 0.2) await steps.chooseFullInvoice(bill);
  const printed = await steps.print(bill);
  let sale = printed;
  if (kind < 0.07) await steps.changeCustomer(sale);
  else if (kind < 0.12) await steps.replace(sale);
  else if (kind >= 0.2 && kind < 0.45) {
    sale = await steps.makeFullInvoice(sale);
    if (kind < 0.28) await steps.replace(sale);
  }
  let madeFull = kind < 0.45;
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
      const { lines, billAdjustments, total } = ticket;
      const text = JSON.stringify({ lines, billAdjustments, total });
      const was = first.get(id) ?? text;
      first.set(id, was);
      const wrong = [
        ...(added === total ? [] : [`rows come to ${added}, not ${total}`]),
        ...(drawn === against ? [] : [`drawn, they come to ${drawn}, not ${against}`]),
        // The bill's own receipt words its discounts from the bill as it now stands.
        ...(givenBack || id === printed || was === text ? [] : [`first printed ${was}`]),
        ...(givenBack || id !== newest ? [] : billFaults(bill, ticket)),
      ];
      if (wrong.length > 0) faults.push(`${ticket.invoiceNumber}: ${wrong.join("; ")}: ${text}`);
    }
  };
  const giveBack = async () => {
    const line = pick(await steps.dishesToGiveBack(sale), after);
    const [whole, named] = [after() < 0.5, after() < 0.7];
    const amount = !named ? "0.50" : whole || Number(line.left) < 2 ? line.left : "1.00";
    await steps.giveBack(sale, amount, named ? line.id : undefined);
    givenBack = true;
    story.push(`${amount} given back${named ? ` on ${line.quantity} of a dish` : ""}`);
    await check();
  };

  for (let step = 0; step < 2 + Math.floor(next() * 2); step++) {
    corrected.clock.ahead = after() < 0.3 ? 3_600_000 : 0;
    if (corrected.clock.ahead > 0) story.push("the clock an hour fast");
    if (next() < 0.5) await payFor("cash");
    else if (await payFor("declined")) {
      const change = next();
      if (change < 0.5) {
        await removeDiscounts(bill);
        story.push("discounts removed");
      } else if (change < 0.7) await discount(1000);
      else if (change < 0.8) await free();
      await payFor("cash");
    }
    await check();
    if (next() < 0.1 && !madeFull) {
      sale = await steps.makeFullInvoice(sale);
      madeFull = true;
      story.push("made a full invoice");
      await check();
    }
  }
  corrected.clock.ahead = 0;

  if (after() < 0.6) {
    await steps.payRest(bill);
    await giveBack();
    if (after() < 0.5) {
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
