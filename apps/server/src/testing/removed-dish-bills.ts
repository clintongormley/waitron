import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect } from "vitest";
import { withTransaction, workingOrders } from "@waitron/db";
import { readBillEditState } from "../bill-editing.js";
import { advanceBills, type AdvanceVenue } from "./advance-bills.js";
import { REASONS } from "./adjustment-venue.js";
import { inTx, send, statusOf, type Answer } from "./bill-venue.js";
import { CANCEL_REASON, cancelItemHttp, reasonIdOf } from "./cancel-line.js";
import { createTable } from "./live-table.js";
import { fireAll, openPartyTab } from "./serve-line.js";
import {
  billRevisionOf,
  dishesOf,
  printBill,
  reopenInPlace,
  serve,
} from "./split-after-print-fixture.js";

/** The steps of takeaway bills whose dishes are cancelled after the bill was paid and reopened in
 * place, on the advance venue `current()` answers (Burger 16.50 at 10%, Bottle of wine 22.00 at
 * 21%), with what each step filed. */
export function removedDishBills(current: () => AdvanceVenue) {
  const venue = () => current().venue;
  const bills = advanceBills(current);
  const override = () => ({ personId: venue().adminId, pin: "1234" });
  const ok = (answer: Answer, step: string) => {
    expect(answer.status, `${step} ${JSON.stringify(answer.json)}`).toBe(200);
    return answer;
  };

  /** A takeaway bill of the dishes, `quantity` of each, sent to the kitchen. */
  function takeawayOf(...dishes: [name: string, quantity: string][]): Promise<string> {
    return withTransaction(venue().db, async (tx) => {
      const table = await createTable(tx, {
        label: `X-${randomUUID().slice(0, 8)}`,
        zoneId: venue().zoneId,
      });
      const { tabId } = await openPartyTab(tx, venue().cfg, {
        tableId: table.id,
        lines: dishes.map(([name, quantity]) => ({
          menuItemId: current().offerFor(name),
          quantity,
        })),
      });
      await tx.update(workingOrders).set({ dining: "takeaway" }).where(eq(workingOrders.id, tabId));
      await fireAll(tx, venue().cfg, tabId);
      return tabId;
    });
  }

  /** The `index`th dish line named `name` on the bill, extras aside. */
  async function dish(billId: string, name: string, index = 0) {
    return (await dishesOf(venue(), billId)).filter(
      (line) => line.name === name && line.parentLineId === null,
    )[index]!;
  }

  /** Money off through the adjustments route: on the dish line `lineId`, or the whole bill. */
  async function adjust(billId: string, lineId: string | null, ask: Record<string, unknown>) {
    return ok(
      await send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
        submissionId: randomUUID(),
        expectedRevision: await billRevisionOf(venue(), billId),
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
        lineId,
        reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.house)),
        note: null,
        ...ask,
        override: override(),
      }),
      "adjust",
    );
  }

  /** Cancels all of the dish line `lineNo`, taking its charge off unless `more` says otherwise. */
  async function cancel(billId: string, lineNo: number, more: Record<string, unknown> = {}) {
    return ok(
      await cancelItemHttp(venue().db, venue().app, venue().cookie, billId, lineNo, "1", {
        reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, CANCEL_REASON)),
        approver: override(),
        closeConfirmed: true,
        ...more,
      } as never),
      "cancel",
    );
  }

  async function reopen(billId: string) {
    ok(await reopenInPlace(venue(), billId), "reopen");
  }

  /** Closes the bill's reopening `how` it asks, printing by default, unless the last step closed
   * it. */
  async function close(billId: string, how = "print") {
    if ((await statusOf(venue(), billId)) !== "open") return;
    ok(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${billId}/close-reopened`,
        {
          how,
          expectedRevision: await billRevisionOf(venue(), billId),
        },
      ),
      "close",
    );
  }

  /** The bill's dishes served and the bill printed, unpaid. */
  async function servedAndPrinted(billId: string) {
    const [party] = venue().db.all<{ partyId: string }>(
      sql`select party_id as partyId from working_orders where id = ${billId}`,
    );
    ok(await serve(venue(), party!, billId), "serve");
    ok(await printBill(venue(), party!, billId, true), "print");
  }

  /** How many sales the venue has filed: a mark for {@link filedSince}. */
  const mark = () => venue().db.all<{ n: number }>(sql`select count(*) as n from sales`)[0]!.n;

  /** Each sale filed after `from`, in order, as its change at each VAT rate, gross. */
  function filedSince(from: number): [rate: string, gross: string][][] {
    return venue()
      .db.all<{ breakdown: string }>(
        sql`select vat_breakdown as breakdown from sales order by rowid limit -1 offset ${from}`,
      )
      .map(({ breakdown }) =>
        (JSON.parse(breakdown) as { rate: string; base: string; tax: string }[]).map(
          ({ rate, base, tax }) => [rate, (Number(base) + Number(tax)).toFixed(2)],
        ),
      );
  }

  return {
    ...bills,
    ok,
    takeawayOf,
    dish,
    adjust,
    cancel,
    reopen,
    close,
    servedAndPrinted,
    mark,
    filedSince,
  };
}
