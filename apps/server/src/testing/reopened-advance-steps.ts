import { sql } from "drizzle-orm";
import { expect } from "vitest";
import { readBillBalance } from "../bill-balance.js";
import type { AdvanceVenue } from "./advance-bills.js";
import { inTx, send, type Answer } from "./bill-venue.js";
import { cancelItemHttp, cancelReasonId } from "./cancel-line.js";
import { settledBillSteps } from "./settled-bill-fixture.js";
import * as fixture from "./split-after-print-fixture.js";

/** The steps on a reopened bill that holds advances, on the venue `current()` answers. */
export function reopenedAdvanceSteps(current: () => AdvanceVenue) {
  const venue = () => current().venue;
  const { refund } = settledBillSteps(venue);
  const post = (path: string, body: unknown): Promise<Answer> =>
    send(venue().app, venue().cookie, "POST", path, body);
  const ok = (answer: Answer): Answer => {
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    return answer;
  };

  const partyOf = (billId: string): string =>
    venue().db.all<{ id: string }>(
      sql`select party_id as id from working_orders where id = ${billId}`,
    )[0]!.id;
  const balance = (billId: string) =>
    inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() }));
  const lineOf = async (billId: string, dish: string) =>
    (await fixture.dishesOf(venue(), billId)).find(
      (line) => line.name === dish && line.lineTotal > 0,
    )!;

  const reopen = async (billId: string) => ok(await fixture.reopenInPlace(venue(), billId));
  const close = async (billId: string, how: "print" | "unchanged" = "print") =>
    post(`/api/working-orders/${billId}/close-reopened`, {
      how,
      expectedRevision: await fixture.billRevisionOf(venue(), billId),
    });
  const cancel = async (billId: string, dish: string) =>
    ok(
      await cancelItemHttp(
        venue().db,
        venue().app,
        venue().cookie,
        billId,
        (await lineOf(billId, dish)).lineNo,
        undefined,
        {
          closeConfirmed: true,
          reasonId: await inTx(venue(), cancelReasonId),
          approver: { personId: venue().adminId, pin: "1234" },
        },
      ),
    );

  /** Gives `amount` the bill was overpaid back from the advance `advanceSaleId`. */
  async function refundAdvance(billId: string, advanceSaleId: string, amount: string) {
    const payment = (await balance(billId)).payments.find((row) => row.saleId === advanceSaleId)!;
    return refund(billId, payment.id, amount, { overpaid: true });
  }

  /** Each correction filed against `saleId`, in cents: what it changes and what it leaves. */
  const correctionsAgainst = (saleId: string) =>
    venue().db.all<{ change: number; leaves: number }>(
      sql`select total as change, restated_total as leaves from sales
        where corrects_sale_id = ${saleId} order by rowid`,
    );

  /** What every invoice filed for the party's bills, their advances and their corrections come to,
   * in cents by VAT rate. */
  function filedByRate(billId: string): Record<string, number> {
    const rows = venue().db.all<{ vat: string }>(sql`
      with recursive bills(id) as (select id from working_orders where party_id = ${partyOf(billId)}),
      filed(id) as (
        select id from sales where working_order_id in (select id from bills)
        union select advance_sale_id from bill_advances where working_order_id in (select id from bills)
        union select s.id from sales s join filed on s.corrects_sale_id = filed.id
        union select r.credit_sale_id from sale_reissues r join filed on r.original_sale_id = filed.id
        union select r.invoice_sale_id from sale_reissues r join filed on r.original_sale_id = filed.id)
      select vat_breakdown as vat from sales where id in (select id from filed)`);
    const totals = new Map<string, number>();
    for (const { vat } of rows)
      for (const { rate, base, tax } of JSON.parse(vat) as Record<string, string>[])
        totals.set(
          rate!,
          (totals.get(rate!) ?? 0) + Math.round((Number(base) + Number(tax)) * 100),
        );
    return Object.fromEntries([...totals].filter(([, cents]) => cents !== 0).sort());
  }

  return {
    ok,
    balance,
    reopen,
    close,
    cancel,
    refund,
    refundAdvance,
    correctionsAgainst,
    filedByRate,
  };
}
