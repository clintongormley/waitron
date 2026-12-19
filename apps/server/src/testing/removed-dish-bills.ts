import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { filedInvoiceOf, filedInvoicesOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { addDecimal, decimal, isZeroDecimal, subtractDecimal, type Decimal } from "@waitron/shared";
import { readBillEditState } from "../bill-editing.js";
import { advanceBills, type AdvanceVenue } from "./advance-bills.js";
import { REASONS } from "./adjustment-venue.js";
import { inTx, send, statusOf, type Answer } from "./bill-venue.js";
import { CANCEL_REASON, cancelItemHttp, reasonIdOf } from "./cancel-line.js";
import { filedNow } from "./kept-cancelled-dish.js";
import {
  billRevisionOf,
  dishesOf,
  printBill,
  reopenInPlace,
  serve,
} from "./split-after-print-fixture.js";

const ZERO = decimal("0.00");

/** `left` and `right`, gross by rate, added rate by rate. */
function sumByRate(left: Map<string, Decimal>, right: Map<string, Decimal>): Map<string, Decimal> {
  const sum = new Map(left);
  for (const [rate, gross] of right) sum.set(rate, addDecimal(sum.get(rate) ?? ZERO, gross));
  return sum;
}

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

  /** What the venue has filed so far: a mark for {@link filedSince}. */
  const mark = () => filedNow(venue());

  /**
   * Each sale filed after `from`, in order, as the change its one filed record makes at each VAT
   * rate, gross, once `@waitron/verifactu`'s `validate` finds no error in the record. A
   * substitution (`TipoRectificativa` S) states what the invoice it corrects stands at now, so its
   * change is that less what the invoice stood at, rates it leaves unchanged aside; a correction by
   * differences states the change itself.
   */
  function filedSince(from: ReturnType<typeof filedNow>): [rate: string, gross: string][][] {
    const db = venue().db;
    /** What each invoice stands at, gross by rate, shared by the records correcting it; none when a
     * record corrected several invoices at once. */
    const invoiceOf = new Map<string, { standing?: Map<string, Decimal> }>();
    const changes: [string, string][][] = [];
    const sales = db.all<{ id: string }>(sql`select id from sales order by rowid`);
    for (const [i, { id }] of sales.entries()) {
      const record = filedInvoiceOf(db, id);
      const stated = new Map(
        record.breakdown.map((line) => [
          line.rate!,
          addDecimal(decimal(line.base), decimal(line.vat!)),
        ]),
      );
      const corrected =
        record.corrects.length === 1 ? invoiceOf.get(record.corrects[0]!.number) : undefined;
      const before = corrected?.standing;
      for (const { number } of record.corrects.length > 1 ? record.corrects : [])
        invoiceOf.set(number, {});
      const invoice = corrected ?? {};
      invoice.standing =
        record.corrects.length > 1
          ? undefined
          : record.correctionKind === "I"
            ? before && sumByRate(before, stated)
            : stated;
      invoiceOf.set(record.number, invoice);
      if (i < from.sales) continue;
      expect(filedInvoicesOf(db, id, new Date()).map(({ errors }) => errors)).toEqual([[]]);
      if (record.correctionKind !== "S") {
        changes.push([...stated]);
        continue;
      }
      if (before === undefined)
        throw new Error(`what ${record.number} corrects stood at is unread`);
      const rates = [...new Set([...before.keys(), ...stated.keys()])].sort(
        (a, b) => Number(a) - Number(b),
      );
      changes.push(
        rates.flatMap((rate): [string, string][] => {
          const change = subtractDecimal(stated.get(rate) ?? ZERO, before.get(rate) ?? ZERO);
          return isZeroDecimal(change) ? [] : [[rate, change]];
        }),
      );
    }
    return changes;
  }

  return {
    ...bills,
    ok,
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
