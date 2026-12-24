import { sql } from "drizzle-orm";
import { correctivesOf, type Transaction } from "@waitron/db";
import { addDecimal, centsToDecimal, subtractDecimal, type Decimal } from "@waitron/shared";
import { closedBillMoney, deductedBySql } from "./closed-bill-money.js";
import type { IssuedSale } from "./sale-due.js";

/**
 * The price after refunds of each settled bill in `billIds` that has a sale in `issued`: the sale's
 * amount due, plus the advances it still takes off, less what refunds took below it. Money paid
 * above the price is left out, and on a reopened bill a refund uses that up before it lowers
 * this. A deferred payment counts as paid.
 */
export async function readPriceAfterRefunds(
  tx: Transaction,
  billIds: readonly string[],
  issued: ReadonlyMap<string, IssuedSale>,
): Promise<Map<string, Decimal>> {
  if (billIds.length === 0) return new Map();
  const money = await closedBillMoney(tx, billIds);
  // A corrective that gives an advance back holds that advance's line reversed, so it nets off here.
  const { rows } = await tx.execute<{ bill: string; advances: number }>(
    sql`select s.working_order_id as bill, ${deductedBySql(sql`s.id`)}
        + coalesce((select sum(${deductedBySql(sql`oc.id`)}) from sales oc
          where ${correctivesOf(sql`oc`, sql`s.id`)}), 0) as advances
      from sales s where s.working_order_id in (select value from json_each(${JSON.stringify(billIds)}))`,
  );
  return new Map(
    rows.map(({ bill, advances }) => [
      bill,
      subtractDecimal(
        addDecimal(issued.get(bill)!.amountDue, centsToDecimal(Number(advances))),
        centsToDecimal(Math.max(0, money.get(bill)!.owed)),
      ),
    ]),
  );
}
