import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { CustomerBookings } from "@waitron/module";
import { idSet, scopeRelation } from "./find-bill-transactions.js";
import type { TenderMethod, TransactionRow } from "./find-bill-types.js";
import { visibleBookings } from "./find-bill-upcoming.js";
import { advancePlacesOf } from "./refund-drawers.js";

type Way = TransactionRow["methods"][number]["method"];

interface PaymentFacts {
  saleId: string | null;
  place: string | null;
  orderNumber: number | null;
  method: TenderMethod | "outside_waitron";
}

/** `rows` with each booking's payment, filed as `other`, saying where its money really went, and,
 * while no bill has it, naming its booking if `visibleBookings` lets the profile see it. */
export async function withBookingPayments<T extends object>(
  tx: Transaction,
  rows: readonly T[],
  customers: CustomerBookings | undefined,
  profileId: string,
  now: Date,
): Promise<T[]> {
  const saleOf = (row: object) =>
    "payment" in row
      ? (row.payment as PaymentFacts).saleId
      : "scopeOrderIds" in row
        ? (row as TransactionRow).saleId
        : null;
  const ids = rows.flatMap((row) => saleOf(row) ?? []);
  if (ids.length === 0) return [...rows];
  // A full invoice, a correction or a credit made from the payment's receipt leads back to it.
  const { rows: links } = await tx.execute<{ id: string; advance: string }>(sql`
    ${scopeRelation(idSet(ids))}
    select g.sale_id as id, g.source_sale_id as advance from invoice_scope g
      join advance_places a on a.advance_sale_id = g.source_sale_id`);
  if (links.length === 0) return [...rows];
  const advanceOf = new Map(links.map(({ id, advance }) => [id, advance]));
  const advances = [...new Set(advanceOf.values())];
  const places = await advancePlacesOf(tx, advances, now.getTime());
  const booked = await customers?.find(tx, advances);
  const visible = booked && (await visibleBookings(tx, booked.found, profileId));
  const names = new Map(visible?.map(({ id, contactName }) => [id, contactName]));

  return rows.map((row) => {
    const advance = advanceOf.get(saleOf(row) ?? "");
    if (advance === undefined) return row;
    const taken = places.get(advance)!.place === "outside_waitron" ? "outside_waitron" : "cash";
    const way = <M extends Way>(method: M) => (method === "other" ? taken : method);
    const name = names.get(booked?.bookingOf.get(advance) ?? "") ?? null;
    if ("payment" in row) {
      const payment = row.payment as PaymentFacts;
      const place = payment.place ?? (payment.orderNumber === null ? name : null);
      return { ...row, payment: { ...payment, place, method: way(payment.method) } };
    }
    const sale = row as unknown as TransactionRow;
    const unseated = sale.scopeOrderIds.length === 0 && name !== null;
    return {
      ...row,
      methods: sale.methods.map((each) => ({ ...each, method: way(each.method) })),
      ...(unseated && {
        guestName: name,
        tableName: sale.customerName === null ? name : null,
      }),
    };
  });
}
