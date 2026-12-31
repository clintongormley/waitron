import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { AdvanceVenue } from "./advance-bills.js";
import { addDish } from "./added-dish.js";
import { send } from "./bill-venue.js";
import { dayCloseReopenedSteps } from "./day-close-reopened-steps.js";
import { pressClose, storeCash } from "./exactly-paid-fixture.js";
import { madeFullInvoiceOf } from "./full-invoice-give-back.js";
import { billRevisionOf, dishesOf, payInCash } from "./split-after-print-fixture.js";

/** Something staff do to a bill. */
export type Step = (box: AdvanceVenue, billId: string) => Promise<unknown>;

const on = (box: AdvanceVenue) => dayCloseReopenedSteps(() => box);
/** What Pay says of the bill. */
export async function money(box: AdvanceVenue, billId: string) {
  const { status, total, outstanding, overpaid } = await on(box).onAdvance.balance(billId);
  return `${status} ${total}, ${outstanding} owed, ${overpaid} over`;
}
// Print and Reopen refuse a bill whose earlier paper is still waiting.
export function papersOut({ venue: { db } }: AdvanceVenue) {
  db.run(sql`update print_jobs set status = 'done', delivered_at = created_at
    where status = 'queued'`);
  db.run(sql`update invoice_deliveries set status = 'sent' where status = 'queued'`);
}
const owedOn = async (box: AdvanceVenue, billId: string) =>
  (await on(box).onAdvance.balance(billId)).outstanding;

export const pressPrint = (box: AdvanceVenue, billId: string) => on(box).onAdvance.close(billId);
export const print: Step = async (box, billId) => on(box).ok(await pressPrint(box, billId));
export const steps =
  (...all: Step[]): Step =>
  async (box, billId) => {
    for (const step of all) await step(box, billId);
  };

export const reopen: Step = (box, billId) => {
  papersOut(box);
  return on(box).reopen(billId);
};
export const add =
  (dish: string): Step =>
  (box, billId) =>
    addDish(
      box.venue,
      { partyId: on(box).partyOf(billId), tabId: billId },
      box.offerFor(dish),
      "fire",
    );
/** Takes `dish` off the bill, as one not served yet. */
export const takeOff =
  (dish: string): Step =>
  async (box, billId) => {
    const lines = (await dishesOf(box.venue, billId)).filter(({ name }) => name === dish);
    box.venue.db.run(sql`update working_order_lines
      set served_quantity = 0, served_at = null, last_served_at = null
      where id in (select value from json_each(${JSON.stringify(lines.map(({ id }) => id))}))`);
    return on(box).onAdvance.cancel(billId, dish);
  };
export const madeFull: Step = ({ venue }, billId) => madeFullInvoiceOf(venue, billId);

/** The box can make full invoices. */
export const fullSeriesOn: Step = async ({ venue: { db, cfg } }) =>
  db.run(sql`insert into invoice_series (id, node_id, code, purpose)
    values (${randomUUID()}, ${cfg.nodeId}, 'NI', 'full')`);
const email: Step = async (box, billId) => {
  const { venue } = box;
  const app = venue.appWith({
    backend: venue.backend,
    box: { db: venue.db, cfg: venue.cfg },
    invoiceEmailAvailable: () => Promise.resolve(true),
  });
  const body = {
    how: "email",
    recipient: "guest@example.test",
    requestKey: randomUUID(),
    expectedRevision: await billRevisionOf(venue, billId),
  };
  const url = `/api/working-orders/${billId}/close-reopened`;
  on(box).ok(await send(app, venue.cookie, "POST", url, body));
};
const leaveUnpaid: Step = async (box, billId) =>
  on(box).ok(await on(box).settled.leaveUnpaid(on(box).partyOf(billId), billId));
const payAll: Step = async (box, billId) => payInCash(box.venue, billId, await owedOn(box, billId));
/** The money is stored before Close is pressed, or taking it would close the bill. */
export const close: Step = async (box, billId) => {
  const owed = await owedOn(box, billId);
  if (owed !== "0.00") await storeCash(box.venue, billId, owed);
  on(box).ok(await pressClose(box.venue, box.venue.cookie, billId));
};

/** Every way staff close a reopened bill that owes money. */
export const WAYS_TO_CLOSE: [string, Step][] = [
  ["Pay", payAll],
  ["Close", close],
  ["Print", print],
  ["Email", email],
  ["Leave unpaid", leaveUnpaid],
];
