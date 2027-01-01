import { readIssuedSales } from "./sale-due.js";
import { readPriceAfterRefunds } from "./working-order-counter-total.js";
import { visibleAtPlace } from "./find-bill-places.js";
import { sql } from "drizzle-orm";
import { paymentRows } from "./find-bill-payments.js";
import { timeSearch } from "./find-bill-time.js";
import { groupBy } from "./group-by.js";
import { readVenueClock, type Transaction } from "@waitron/db";
import {
  AppError,
  centsToDecimal,
  stringToCents,
  foldForSearch,
  preparationFinished,
  textSearch,
} from "@waitron/shared";
import { readOrderProgress } from "./order-state-counts.js";
import { resolveFindBillDates } from "./find-bill-dates.js";
import { openCandidates } from "./find-bill-bills.js";
import { openRefunds } from "./find-bill-refunds.js";
import {
  findTransactionsRelation,
  idSet,
  amountSearchCents,
  readMixedTransactions,
  reclosedTotal,
} from "./find-bill-transactions.js";
import { numberedSales, type FoundSales, type NamedTable } from "./find-bill-word-search.js";
import type { CustomerSearchHits } from "./customer-search-list.js";
import type { TransactionsQuery } from "./find-bill-types.js";
import { readDraftPreview } from "./set-menu-draft-preview.js";
import type { TradingContext } from "./trading-context.js";
import { readOnce, routingOnce, type PricingRouting } from "./working-order-kitchen-fire.js";
import type { OrderZoneCondition } from "./zone-access.js";

export async function readOpenPage(
  tx: Transaction,
  cfg: TradingContext,
  query: TransactionsQuery,
  inZones: OrderZoneCondition | undefined,
  now: Date,
  canAnswer: boolean,
  canConfirm: boolean,
  hits?: CustomerSearchHits,
  found?: FoundSales,
  chargeMatches = found,
  named?: NamedTable,
) {
  const bills = await openCandidates(
    tx,
    visibleAtPlace(query, inZones),
    now,
    canAnswer,
    canConfirm,
  );
  const pricing = new Map<string | null, PricingRouting>();
  const unpriced = new Set<string>();
  for (const bill of bills) {
    if (!bill.unsent || !bill.partyId) continue;
    try {
      // readOnce keys by reader alone, so only drafts in the same zone can share it.
      let routing = pricing.get(bill.zoneId);
      if (!routing) {
        routing = Object.assign(routingOnce(tx, now), { once: readOnce() });
        pricing.set(bill.zoneId, routing);
      }
      const { total } = await readDraftPreview(
        tx,
        cfg,
        bill.partyId,
        bill.workingOrderId,
        undefined,
        undefined,
        routing,
      );
      bill.stillOwed = centsToDecimal(
        Math.max(
          0,
          // What a bill was paid over what it owed counts toward its unsent dishes.
          stringToCents(total) -
            Math.max(
              stringToCents(bill.paid),
              stringToCents(bill.total) - stringToCents(bill.stillOwed),
            ),
        ),
      );
      bill.total = total;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      unpriced.add(bill.workingOrderId);
    }
  }
  const settled = bills.filter(
    (b) => b.awaitingHandover && b.state === "paid-not-handed-over" && !b.deferred && b.saleId,
  );
  const returned = new Map<string, { priceAfterRefunds: string; refunded: string }>();
  if (settled.length) {
    const saleIds = idSet(settled.map((b) => b.saleId));
    const relation = findTransactionsRelation(inZones, {
      saleIds,
      columns: ["refund_id", "working_order_id", "amount_cents"],
      refunds: sql`r.id in (
        select f.id from refunds f where f.sale_id in ${saleIds}
          and not exists (select 1 from invoice_correction_refunds cr where cr.tender_refund_id = f.id)
        union all select cr.tender_refund_id from invoice_corrections c
          join invoice_correction_refunds cr on cr.invoice_correction_id = c.id
          where c.original_sale_id in ${saleIds} and c.state = 'filed')`,
    });
    const { rows } = await tx.execute<{ id: string; amount: number }>(sql`${relation}
      select t.working_order_id as id, sum(t.amount_cents) as amount from transactions t
      join refunds r on r.id = t.refund_id group by t.working_order_id having sum(r.applied_amount) > 0`);
    const ids = rows.map((r) => r.id);
    const prices = await readPriceAfterRefunds(tx, ids, await readIssuedSales(tx, ids));
    for (const { id, amount } of rows) {
      const priceAfterRefunds = prices.get(id);
      if (priceAfterRefunds)
        returned.set(id, { priceAfterRefunds, refunded: centsToDecimal(Number(amount)) });
    }
  }
  const byId = new Map(
    bills.flatMap((bill) => bill.staff.map((person) => [person.id, person] as const)),
  );
  const pending = query.status ? [] : await openRefunds(tx, inZones, query);
  for (const { staff } of pending) if (staff) byId.set(staff.id, staff);
  const transactionStaff = [...byId.values()]
    .filter((person) => person.name !== null)
    .sort((a, b) => a.name!.localeCompare(b.name!));
  const clock = await readVenueClock(tx);
  const near = timeSearch(query.q, clock.timeZone);
  const words = textSearch(near ? "" : query.q);
  const matches = (parts: string[]) => !words || words.rank(parts.map(foldForSearch)) !== undefined;
  const byBill = new Map(bills.map((b) => [b.workingOrderId, b]));
  const visits = new Set(
    query.type === "all" ? (hits?.withoutCard ?? hits?.withoutAmount) : hits?.withoutAmount,
  );
  const window =
    query.dates.preset === "unchosen" && (near || found)
      ? null
      : resolveFindBillDates(clock, query.dates, now);
  const exactSales =
    (query.type === "payments" || query.type === "all") && !found && query.q && !near
      ? await numberedSales(tx, query.q, inZones)
      : (chargeMatches?.exact ?? []);
  const { payments, limited } =
    query.type === "payments" || query.type === "all"
      ? await paymentRows(
          tx,
          query,
          inZones,
          byBill,
          window,
          near,
          chargeMatches,
          [...visits],
          exactSales,
          named,
        )
      : { payments: [], limited: false };
  const parts = payments.filter(({ payment }) => {
    if (query.type !== "all" || payment.state !== "received" || payment.amount !== payment.total)
      return true;
    if (payment.workingOrderId && !near) visits.add(payment.workingOrderId);
    return false;
  });
  const amount = amountSearchCents(query.q)?.cents;
  if (amount !== undefined) {
    // An open bill hides its receipt, so what that receipt says was paid finds the bill.
    const { rows } = await tx.execute<{ id: string }>(sql`
      select br.working_order_id as id from bill_reopenings br
      join sales original on original.working_order_id = br.working_order_id
      where original.total = ${amount} or ${reclosedTotal} = ${amount}`);
    for (const { id } of rows) visits.add(id);
  }
  const progress =
    query.status === "preparing" || query.status === "ready" || query.status === "parked"
      ? await readOrderProgress(
          tx,
          bills.filter((b) => b.awaitingHandover).map((b) => b.workingOrderId),
        )
      : undefined;
  const groups = groupBy(bills, (b) =>
    b.departedAt || b.offTable || b.collectionStatus === "left_without_paying"
      ? b.workingOrderId
      : (b.partyId ?? b.workingOrderId),
  );
  const listed = [...groups].flatMap(([key, group]) => {
    if (query.staffId && !group.some((b) => b.staff.some((s) => s.id === query.staffId))) return [];
    const sum = (field: "total" | "paid" | "stillOwed") =>
      centsToDecimal(group.reduce((n, b) => n + stringToCents(b[field]), 0));
    const { restored, reopened, billRequested, awaitingHandover, ...newest } = group[0]!;
    if (query.status === "parked") {
      if (
        newest.offTable ||
        newest.partyId !== null ||
        newest.orderStatus !== "open" ||
        progress?.get(newest.workingOrderId)?.sentAt
      )
        return [];
    } else if (progress) {
      if (!awaitingHandover) return [];
      const { counts, sentAt } = progress.get(newest.workingOrderId)!;
      if (!sentAt || preparationFinished(counts) !== (query.status === "ready")) return [];
    }
    if (query.status === "reopened" && !reopened && !group.some((b) => b.reopened)) return [];
    if (
      query.status === "to-pay" &&
      !billRequested &&
      !group.some(
        (b) =>
          b.collectionStatus !== null ||
          (b.state === "part-paid" && stringToCents(b.stillOwed) > 0),
      )
    )
      return [];
    const back = returned.get(newest.workingOrderId);
    const bill = {
      ...(back && stringToCents(back.priceAfterRefunds) < stringToCents(newest.total) && back),
      ...newest,
      workingOrderId: restored
        ? newest.workingOrderId
        : (group.find((b) => b.restored) ?? newest).workingOrderId,
      total: sum("total"),
      paid: sum("paid"),
      stillOwed: sum("stillOwed"),
      unpriced: group.some((b) => unpriced.has(b.workingOrderId)),
      unsent: group.some((b) => b.unsent),
    };
    if (
      (bill.unpriced || amount !== stringToCents(bill.total)) &&
      !group.some(
        (b) =>
          visits.has(b.workingOrderId) ||
          (!unpriced.has(b.workingOrderId) && amount === stringToCents(b.total)) ||
          matches([
            ...b.tables,
            b.label ?? "",
            b.partyName ?? "",
            String(b.orderNumber),
            b.invoiceNumber ?? "",
          ]),
      )
    )
      return [];
    const exact = group.some(
      (b) =>
        String(b.orderNumber) === query.q ||
        b.invoiceNumber === query.q ||
        hits?.invoiceNumber.includes(b.workingOrderId),
    );
    const atTable = group.some((b) => named?.orders.has(b.workingOrderId));
    return [
      {
        transactionId: "bill:" + key,
        issuedAt: bill.settledAt ?? bill.openedAt,
        bill,
        exact,
        ...(atTable && { atTable }),
      },
    ];
  });
  const refunds = pending
    .map((row) =>
      "refundBillId" in row ? { ...row, tables: byBill.get(row.refundBillId)?.tables ?? [] } : row,
    )
    .filter((row) => {
      const sale = "correction" in row ? row.correction : "refund" in row ? row.refund : undefined;
      return (
        (!query.staffId || row.staff?.id === query.staffId) &&
        (amount === stringToCents(row.amount) ||
          matches([
            sale?.invoiceNumber ?? "",
            sale?.tableName ?? "",
            sale?.customerName ?? "",
            String("refundBillId" in row ? row.orderNumber : (sale?.orderNumber ?? "")),
            ...("tables" in row ? row.tables : []),
          ]))
      );
    });
  const chargesOnly = query.type === "payments" || query.type === "refund";
  const candidates = [...(chargesOnly ? [] : listed), ...parts, ...refunds].filter(
    (row) => !near || near(row.issuedAt),
  );
  if (query.type === "all" || query.type === "bills" || (chargesOnly && !query.status)) {
    if (query.type === "all" && found && chargeMatches && chargeMatches !== found && parts.length) {
      const whole = payments.flatMap(({ payment: p }) =>
        p.saleId && p.amount === p.total ? [p.saleId] : [],
      );
      found = {
        ...found,
        cardSales: sql`(select value from ${chargeMatches.unlessAmount ?? chargeMatches.all} union select value from ${idSet(whole)})`,
      };
    }
    const result = await readMixedTransactions(
      tx,
      chargesOnly ? { ...query, type: "refund" } : query,
      inZones,
      found,
      now,
      candidates,
      query.type === "payments" && !window,
      named,
    );
    return limited ? { ...result, more: true as const } : result;
  }
  const dates = query.type === "payments" || query.dates.preset !== "unchosen" ? window : null;
  const rows = dates
    ? candidates.filter(({ issuedAt }) => issuedAt >= dates.startAt && issuedAt < dates.endAt)
    : candidates;
  const first = (row: (typeof rows)[number]) =>
    "exact" in row && row.exact ? 0 : "atTable" in row ? 1 : 2;
  rows.sort(
    (a, b) =>
      first(a) - first(b) ||
      b.issuedAt.localeCompare(a.issuedAt) ||
      b.transactionId.localeCompare(a.transactionId),
  );
  const start = query.page * 50;
  return {
    rows: rows.slice(start, start + 50),
    total: rows.length,
    ...(limited ? { more: true as const } : {}),
    page: query.page,
    pageSize: 50,
    dates,
    transactionStaff,
    timeZone: clock.timeZone,
  };
}
