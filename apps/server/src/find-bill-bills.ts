import { tableBill } from "./working-order-edit-state.js";
import { paymentDeadline } from "./collection-key.js";
import { copiedCollection } from "./copied-bill-mark.js";
import { collectionPreview } from "./collection-view.js";
import { waitingAdvanceRefundSql } from "./reopened-bill-money.js";
import { and, eq, exists, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import {
  billPayments,
  workingOrders,
  correctivesOf,
  givenUpAdvanceSql,
  orderPlaceFactsSql,
  readPlacedOrders,
  readVenueClock,
  refundCameBackAt,
  refundedByReplacedBoxSql,
  type OrderPlaceFacts,
  type Transaction,
  workingOrderLines,
} from "@waitron/db";
import { payments } from "@waitron/payments";
import { persons } from "@waitron/identity";
import {
  AppError,
  centsToDecimal,
  earlierBusinessDayCheck,
  rawCentsToDecimal,
} from "@waitron/shared";
import type { BillsQuery, BillRow, FindBillPage } from "./find-bill-types.js";
import { VENUE_SERVICE } from "./modules.js";
import type { OrderZoneCondition } from "./zone-access.js";
import { recordedTableNamesSql } from "./orders-list-places.js";
import { readPendingOff, type PendingOff } from "./bill-discounts-off-sql.js";
import { onOldReceipt } from "./bill-payment-rows.js";
import { readBillsOffTable } from "./reopened-bill-read.js";
import { readReopenedInvoices } from "./reopened-choices.js";
import { newestCustomerJoin } from "./newest-customer.js";
import {
  deductedBySql,
  givenBackCentsSql,
  handedBackCentsSql,
  heldCentsSql,
  usedCentsSql,
  keptCentsSql,
} from "./closed-bill-money.js";
import "./errors.js";

type RawBill = {
  wanted_at: string;
  guest_name: string;
  trusted_opened_at: string | null;
  copy_revision: number | null;
  id: string;
  opened_at: string;
  order_number: number;
  party_id: string | null;
  bill_name: string | null;
  departed_tables: string | null;
  party_state?: string | null;
  place?: string | null;
  zone_id: string | null;
  zone_name: string | null;
  item_count: number;
  total_cents: string;
  paid_cents: string;
  owing_cents: string;
  counted_pending: number;
  state: BillRow["state"];
  sale_id: string | null;
  reissued: number;
  invoice_number: string | null;
  departed_at: string | null;
  order_status: BillRow["orderStatus"];
  collection_status: BillRow["collectionStatus"];
  invoice_type: BillRow["invoiceType"];
  recipient_tax_id: string | null;
  recipient_legal_name: string | null;
  recipient_identifier_type: string | null;
  recipient_identifier_country_code: string | null;
};

const reopenedSql = (bill: SQL) =>
  sql`exists(select 1 from bill_reopenings r where r.working_order_id = ${bill} and r.closed_at is null)`;

// A payment that paid an advance holds what is left of the advance, up to what a booking's payment
// took and its bill kept as a tip, as the Pay window counts it (readBillAdvances): a give-back is a
// corrective of the advance, not a refund of the payment. Once the advance stands at zero it holds
// what its payment took less what was given back, but nothing on a reopened bill, nor once its bill
// gave it up to another.
const paymentHolds = sql`case when a.id is null
          then bp.applied - coalesce((select sum(br.applied_amount) from refunds br
            where br.bill_payment_id = bp.id and br.state = 'completed'),0)
          when ${givenUpAdvanceSql(sql`a.id`, sql`bp.working_order_id`)} then 0
          else coalesce(nullif(min(a.total + coalesce((select sum(ac.total) from sales ac
              where ${correctivesOf(sql`ac`, sql`a.id`)}),0), iif(bp.method = 'booking_advance',
              bp.applied + coalesce((select sum(k.amount) from bill_kept_tips k
                where k.bill_payment_id = bp.id),0), a.total)), 0),
            iif(${reopenedSql(sql`bp.working_order_id`)}, 0,
              max(0, bp.applied - ${refundedByReplacedBoxSql(sql`a.id`, refundCameBackAt)}
              - coalesce((select sum(rf.applied_amount) from refunds rf
                join invoice_correction_refunds rl on rl.tender_refund_id = rf.id
                join invoice_corrections rc on rc.id = rl.invoice_correction_id
                where rf.sale_id = a.id and rf.state = 'completed' and rc.state = 'filed'),0)))) end`;

function findBillsRelation(
  off: PendingOff,
  inZones?: OrderZoneCondition,
  workingOrderId?: string,
  includeCopies = false,
  includeDeferred = false,
): SQL {
  const fromTable = tableBill(sql`wo.id`, sql`wo.party_id`);
  const handover = sql`wo.status = 'settled' and wo.party_id is null and wo.collected_at is null
    and (exists(select 1 from working_order_lines wl join ticket_items ti
      on ti.working_order_line_id = wl.id where wl.working_order_id = wo.id)
      ${
        workingOrderId === undefined
          ? sql``
          : sql`or exists(select 1 from collection_schedule cs
        where cs.order_id = wo.id and cs.cancelled_at is null)`
      })
    ${includeDeferred ? sql.empty() : sql`and not exists(select 1 from deferred_closures tc where tc.working_order_id = wo.id)`}`;
  const live = sql`wo.status in ('open', 'placed')`;
  const eligible =
    workingOrderId === undefined
      ? sql`wo.id in (
          select wo.id from working_orders wo where ${live}
          union all
          select wo.id from working_orders wo indexed by working_orders_uncollected_idx
          where wo.status <> 'abandoned' and wo.kitchen_ticketed = 1 and ${handover}
        )`
      : sql`wo.id = ${workingOrderId} and (${live} or (${handover}))`;
  const zone = VENUE_SERVICE.orderZoneIdSql(sql`wo.id`);
  const active = sql`l.quantity - coalesce(cancelled.quantity, 0)`;
  // The part payments the bill's own ticket took off: their money was paid on the bill but is not
  // in the ticket's total, so the meal is that total with them added back, and its corrections
  // are each corrective's total with the deductions it reverses taken back out.
  const takenOffBy = deductedBySql;
  const takenOff = takenOffBy(sql`s.id`);
  // Closing a reopening replaces the original deduction. Until close, a reopened bill counts for each
  // advance what Pay takes off (readBillAdvances' credits), as `standingAdvances`.
  const advanceChanges = sql`coalesce((select sum(${takenOffBy(sql`rb.corrective_sale_id`)})
    from bill_reopenings rb where rb.working_order_id = wo.id and rb.corrective_sale_id is not null),0)`;
  // A give-back that reversed a deduction lowered that advance's own total, and `keptCentsSql` took
  // its refund off too, so the reversed deduction is added back.
  const standingAdvances = sql`coalesce((select sum(iif(
      ${givenUpAdvanceSql(sql`sa.id`, sql`wo.id`)}, 0, min(
        sa.total + coalesce((select sum(ac.total) from sales ac where ${correctivesOf(sql`ac`, sql`sa.id`)}),0),
        iif(gp.method = 'booking_advance', gp.applied + coalesce((select sum(k.amount)
          from bill_kept_tips k where k.bill_payment_id = gp.id),0), sa.total))))
    from bill_payments gp join bill_advances ga on ga.bill_payment_id = gp.id
    join sales sa on sa.id = ga.advance_sale_id where gp.working_order_id = wo.id),0)
    + ${givenBackCentsSql(sql`s.id`)} - ${handedBackCentsSql(sql`s.id`)}`;
  const liveTotal = sql`((select coalesce(sum(l.line_total),0) from working_order_lines l where l.working_order_id = wo.id) - ${off.of(sql`wo.id`)})`;
  const reopened = reopenedSql(sql`wo.id`);
  // A received payment leaves a bill its guests left in collection, where Reopen bill is.
  const outOfCollection = sql`exists(select 1 from bill_payments bp where bp.working_order_id = f.id
          and (bp.state = 'pending'
            or (bp.state = 'received' and f.collection_candidate = 'waiting_for_payment')))`;
  return sql`with facts as (
    select wo.id, wo.revision, p.revision as party_revision, (wo.reopened_from is not null or ${reopened}) as reopened, wo.collected_at, cs.cancelled_at as collection_cancelled_at, cs.wanted_at, cs.name as guest_name, wo.trusted_opened_at, case when wo.source = 'customer' and s.id is null and not ${fromTable} then wo.revision end as copy_revision, wo.opened_at, wo.order_number, wo.bill_number, wo.party_id, p.state as party_state, p.bill_requested_at,
      case when ud.id is null then wo.bill_name else coalesce(wo.bill_name, wo.label) end as bill_name,
      wo.delivery_table_id,
      case when ud.id is not null or (p.state = 'closed' and ${reopened}) then
        coalesce(p.table_names, ${recordedTableNamesSql(sql`wo.party_id`)}) end as departed_tables,
      wo.status as order_status,
      wo.invoice_type, wo.recipient_tax_id, wo.recipient_legal_name, wo.recipient_identifier_type,
      wo.recipient_identifier_country_code,
      ${zone} as zone_id,
      s.id as sale_id, case when s.id is null then null else sr.code || '/' || s.invoice_number end as invoice_number,
      ud.recorded_at as departed_at,
      (select coalesce(sum(case
        when ${active} <= 0 then 0
        when l.count_as_portions = 0 or (${active}) % 1000 <> 0 then 1
        else (${active}) / 1000 end), 0)
       from working_order_lines l
       left join line_service_cancellations cancelled on cancelled.line_id = l.id
       where l.working_order_id = wo.id and l.parent_line_id is null) as item_count,
      case when ${reopened} then ${liveTotal} else coalesce(s.total + ${takenOff}, ${liveTotal}) end as total_cents,
      case when ${reopened} then -${handedBackCentsSql(sql`s.id`)} else coalesce((select sum(c.total + ${takenOffBy(sql`c.id`)}) from sales c where ${correctivesOf(sql`c`, sql`s.id`)}),0) end as corrections,
      case when exists(select 1 from sale_settlements settled where settled.sale_id = s.id) then
        ${keptCentsSql(sql`s.id`, sql`wo.id`)}
        + case when ${reopened} then ${heldCentsSql(sql`wo.id`)} - ${waitingAdvanceRefundSql(sql`wo.id`)} + ${standingAdvances} else ${takenOff} + ${advanceChanges} + ${usedCentsSql(sql`s.id`, sql`wo.id`)} end
      else (select coalesce(sum(${paymentHolds}),0)
        from bill_payments bp
        left join bill_advances ba on ba.bill_payment_id = bp.id
        left join sales a on a.id = ba.advance_sale_id
        where bp.working_order_id = wo.id and bp.state = 'received'
          and not ${onOldReceipt(sql`bp`)})
        - iif(${reopened}, ${waitingAdvanceRefundSql(sql`wo.id`)}, 0) end as paid_cents,
      (select group_concat(names.name, ' ') from
        (select distinct coalesce(person.display_name, l.credited_to) as name
          from working_order_lines l left join persons person on person.id = l.credited_to
          where l.working_order_id = wo.id and l.credited_to is not null order by name) names) as staff_key,
      case when wo.status = 'placed' and s.id is not null
        and not exists(select 1 from sale_voids v where v.sale_id = s.id)
        and not exists(select 1 from sale_settlements ss where ss.sale_id = s.id)
        then case when ud.id is null then 'waiting_for_payment' else 'left_without_paying' end
        else null end as collection_candidate
    from working_orders wo
    left join collection_schedule cs on cs.order_id = wo.id
    left join sales s on s.working_order_id = wo.id
    left join invoice_series sr on sr.id = s.series_id
    left join unpaid_departures ud on ud.working_order_id = wo.id
    left join parties p on p.id = wo.party_id
    where (${inZones?.(sql`wo.id`) ?? sql`1`}) and (${eligible})
      and (wo.source <> ${"customer"} or s.id is not null or ${fromTable} ${includeCopies ? sql`or ${copiedCollection(sql`wo.id`)}` : sql.empty()})
  ), bills as (
    select f.*, z.name as zone_name,
      case when f.total_cents + f.corrections > 0
        and not ${outOfCollection}
        then f.collection_candidate else null end as collection_status,
      max(0, f.total_cents + f.corrections - f.paid_cents -
        (select coalesce(sum(bp.applied), 0) from bill_payments bp
          where bp.working_order_id = f.id and bp.state = 'pending'
            and bp.reader_choice = 'count-paid')) as owing_cents,
      case when f.order_status = 'settled' and f.total_cents + f.corrections <= f.paid_cents
          then 'paid-not-handed-over'
        when f.paid_cents > 0 then 'part-paid'
        when f.party_id is null and f.order_status = 'open' then 'held' else 'unpaid' end as state
    from facts f left join floor_zones z on z.id = f.zone_id
  )`;
}

function filtered(tx: Transaction, query: BillsQuery, canConfirm: boolean): SQL {
  const clauses = [sql`r.search_rank is not null`];
  const kinds: SQL[] = [];
  if (query.owed === true) {
    kinds.push(sql`(r.departed_at is not null and r.owing_cents > 0)`);
    if (canConfirm) kinds.push(exists(restoredCards(tx, sql`r.id`)));
  }
  if (query.counter === true) kinds.push(sql`r.party_id is null`);
  if (kinds.length > 0) clauses.push(sql`(${sql.join(kinds, sql` or `)})`);
  if (query.staffId !== undefined)
    clauses.push(sql`exists(select 1 from working_order_lines l
    where l.working_order_id = r.id and l.credited_to = ${query.staffId})`);
  return sql.join(clauses, sql` and `);
}

const sorts: Readonly<Record<string, SQL>> = {
  openedAt: sql`r.opened_at`,
  tableName: sql`r.table_key`,
  zone: sql`r.zone_name`,
  staff: sql`r.staff_key`,
  items: sql`r.item_count`,
  total: sql`r.total_cents`,
  paid: sql`r.paid_cents`,
  state: sql`r.state`,
};
const selection = sql`r.id, r.copy_revision, r.wanted_at, r.guest_name, r.trusted_opened_at, r.opened_at, r.order_number, r.party_id, r.bill_name, r.zone_id, r.zone_name, r.item_count,
  cast(r.total_cents as text) as total_cents, cast(r.paid_cents as text) as paid_cents,
  cast(r.owing_cents as text) as owing_cents,
  r.owing_cents = 0 and exists(select 1 from bill_payments bp where bp.working_order_id = r.id
    and bp.state = 'pending' and bp.reader_choice = 'count-paid') as counted_pending, r.state, r.sale_id, r.invoice_number, r.departed_at,
  exists(select 1 from sale_reissues x where x.original_sale_id = r.sale_id) as reissued,
  r.order_status, r.collection_status, r.departed_tables, r.invoice_type, r.recipient_tax_id,
  r.recipient_legal_name, r.recipient_identifier_type, r.recipient_identifier_country_code`;

export type BillCustomerRow = Pick<
  RawBill,
  | "invoice_type"
  | "recipient_tax_id"
  | "recipient_legal_name"
  | "recipient_identifier_type"
  | "recipient_identifier_country_code"
>;

export function recipientOf(row: BillCustomerRow): BillRow["recipient"] {
  if (row.invoice_type !== "F1" || row.recipient_tax_id === null) return null;
  return {
    taxId: row.recipient_tax_id,
    legalName: row.recipient_legal_name ?? "",
    ...(row.recipient_identifier_type === null
      ? {}
      : { identifierType: row.recipient_identifier_type }),
    ...(row.recipient_identifier_country_code === null
      ? {}
      : { identifierCountryCode: row.recipient_identifier_country_code }),
  };
}

async function projectBills(tx: Transaction, raw: RawBill[], now: Date): Promise<BillRow[]> {
  if (raw.length === 0) return [];
  const places = await readPlacedOrders(
    tx,
    raw.flatMap((row) => (row.place == null ? [row.id] : [])),
  );
  const previews = new Map<string, Awaited<ReturnType<typeof collectionPreview>>>();
  for (const row of raw)
    if (row.copy_revision !== null) previews.set(row.id, await collectionPreview(tx, row.id));
  const staff = await tx
    .selectDistinct({
      bill: workingOrderLines.workingOrderId,
      id: workingOrderLines.creditedTo,
      name: persons.displayName,
    })
    .from(workingOrderLines)
    .leftJoin(persons, eq(persons.id, workingOrderLines.creditedTo))
    .where(
      and(
        inArray(
          workingOrderLines.workingOrderId,
          raw.map((row) => row.id),
        ),
        isNotNull(workingOrderLines.creditedTo),
      ),
    )
    .orderBy(persons.displayName, workingOrderLines.creditedTo);
  const earlierDay = earlierBusinessDayCheck(await readVenueClock(tx), now);
  const ids = raw.map((row) => row.id);
  const reopened = await readReopenedInvoices(tx, ids);
  const offTables = await readBillsOffTable(tx, ids);
  return raw.map((stored) => {
    const invoice = reopened.get(stored.id);
    const offTable = offTables.get(stored.id);
    const row = {
      ...stored,
      ...(invoice && {
        invoice_type: invoice.invoiceType,
        recipient_tax_id: invoice.recipientTaxId,
        recipient_legal_name: invoice.recipientLegalName,
        recipient_identifier_type: invoice.recipientIdentifierType,
        recipient_identifier_country_code: invoice.recipientIdentifierCountryCode,
      }),
    };
    const { names, sittingWith } =
      row.place == null
        ? { names: places.get(row.id)!.places.names, sittingWith: places.get(row.id)!.sittingWith }
        : (JSON.parse(row.place) as OrderPlaceFacts);
    return {
      workingOrderId: row.id,
      ...(row.copy_revision === null
        ? {}
        : {
            copiedCollection: {
              revision: row.copy_revision,
              name: row.guest_name,
              wantedAt: row.wanted_at,
              payBy: paymentDeadline(row.trusted_opened_at),
              items: previews.get(row.id)!,
            },
          }),
      openedAt: row.opened_at,
      orderNumber: row.order_number,
      label: row.bill_name,
      partyId: row.party_id,
      partyName: sittingWith,
      tables: row.departed_tables === null ? names : (JSON.parse(row.departed_tables) as string[]),
      zoneId: row.zone_id,
      zoneName: row.zone_name,
      staff: staff
        .filter((person) => person.bill === row.id)
        .map((person) => ({ id: person.id!, name: person.name })),
      itemCount: row.item_count,
      total: rawCentsToDecimal(row.total_cents),
      paid: rawCentsToDecimal(row.paid_cents),
      stillOwed: rawCentsToDecimal(row.owing_cents),
      ...(row.counted_pending ? { countedPending: true as const } : {}),
      state: row.state,
      earlierDay: earlierDay(row.opened_at),
      ...(offTable && { offTable }),
      ...(row.sale_id === null ? {} : { saleId: row.sale_id }),
      ...(row.reissued === 1 ? { reissued: true as const } : {}),
      invoiceNumber: row.invoice_number,
      departedAt: row.departed_at,
      orderStatus: row.order_status,
      collectionStatus: row.collection_status,
      invoiceType: row.invoice_type,
      recipient: recipientOf(row),
    };
  });
}

export async function openCandidates(
  tx: Transaction,
  inZones: OrderZoneCondition | undefined,
  now: Date,
  canAnswer: boolean,
  canConfirm: boolean,
) {
  const relation = findBillsRelation(await readPendingOff(tx), inZones, undefined, canAnswer, true);
  const { rows } = await tx.execute<
    RawBill & {
      revision: number;
      party_revision: number | null;
      bill_requested_at: string | null;
      awaiting_handover: number;
      reopened: number;
      restored: number;
      settled_at: string | null;
      deferred: number;
      owner: string | null;
      owner_name: string | null;
    }
  >(sql`${relation}
    select ${selection}, r.revision, r.party_revision, r.bill_requested_at,
      (r.party_id is null and r.departed_at is null
        and r.collected_at is null and r.collection_cancelled_at is null) as awaiting_handover,
      r.reopened, ${canConfirm ? exists(restoredCards(tx, sql`r.id`)) : sql`0`} as restored, ss.settled_at, d.owner_id as owner, p.display_name as owner_name,
      exists(select 1 from deferred_closures dc where dc.working_order_id = r.id) as deferred
    from bills r
    left join sale_settlements ss on ss.sale_id = r.sale_id
    left join order_drafts d on d.bill_id = r.id and d.state = 'open'
    left join persons p on p.id = d.owner_id
    where r.item_count > 0 or d.id is not null or r.departed_at is not null or r.collection_status is not null
    order by r.opened_at desc, r.id desc`);
  const projected = await projectBills(tx, rows, now);
  return projected.map((bill, i) => {
    const { owner, owner_name, deferred } = rows[i]!;
    if (owner && !bill.staff.some((person) => person.id === owner))
      bill.staff.push({ id: owner, name: owner_name });
    return {
      ...bill,
      revision: rows[i]!.revision,
      partyRevision: rows[i]!.party_revision,
      awaitingHandover: !!rows[i]!.awaiting_handover,
      billRequested: rows[i]!.bill_requested_at !== null,
      reopened: rows[i]!.reopened === 1,
      restored: !!rows[i]!.restored,
      settledAt: rows[i]!.settled_at,
      unsent: owner !== null,
      deferred: deferred === 1,
    };
  });
}

export async function readFindBills(
  tx: Transaction,
  query: BillsQuery,
  inZones?: OrderZoneCondition,
  now: Date = new Date(),
  canConfirm = false,
  canAnswer = false,
): Promise<FindBillPage<BillRow>> {
  const relation = findBillsRelation(
    await readPendingOff(tx),
    inZones,
    undefined,
    canAnswer && query.counter === true,
  );
  const place =
    query.q === "" && query.sort.key !== "tableName"
      ? sql`null`
      : orderPlaceFactsSql(sql`r.party_id`, sql`r.delivery_table_id`, {
          searchable: query.q !== "",
        });
  const tableText = sql`(select group_concat(value, ' ') from json_each(coalesce(r.departed_tables, r.place -> '$.names')))`;
  const searchTables = sql`(select group_concat(value, ' ') from json_each(coalesce(r.departed_tables, r.place -> '$.searchNames')))`;
  const partyName = sql`r.place ->> '$.sittingWith'`;
  // The new full invoice a `sale_reissues` row names for the bill's sale, and its replacement,
  // so its holder can find the bill to pay it; the customer as first named and as named on any
  // later document for it.
  const reissuedTo = sql`(select group_concat(fs.counterparty_legal_name, ' ') from sale_reissues x
    join sales fs on fs.id = x.invoice_sale_id where x.original_sale_id = r.sale_id)`;
  const reissuedNumber = sql`(select group_concat(fsr.code || '/' || fs.invoice_number, ' ') from sale_reissues x
    join sales fs on fs.id = x.invoice_sale_id join invoice_series fsr on fsr.id = fs.series_id
    where x.original_sale_id = r.sale_id)`;
  const replacementNumber = sql`(select group_concat(rsr.code || '/' || rp.invoice_number, ' ') from sale_reissues x
    join sales rp on rp.corrects_sale_id = x.invoice_sale_id and rp.replaces_original = 1
    join invoice_series rsr on rsr.id = rp.series_id where x.original_sale_id = r.sale_id)`;
  const correctedTo = sql`(select group_concat(lv.counterparty_legal_name, ' ') from sale_reissues x
    join sales lv on lv.corrects_sale_id = x.invoice_sale_id where x.original_sale_id = r.sale_id)`;
  const ranked = sql`${relation}, named as materialized (select r.*, ${place} as place from bills r),
    ranked as materialized (
      select r.*, coalesce(${tableText}, r.bill_name, ${partyName}) as table_key,
        ${query.q === "" ? sql`0` : sql`waitron_search_rank(${query.q}, r.bill_name, ${partyName}, ${searchTables}, cast(r.order_number as text), r.invoice_number, ${reissuedNumber}, ${replacementNumber}, ${reissuedTo}, ${correctedTo})`} as search_rank
      from named r
    )`;
  const where = filtered(tx, query, canConfirm);
  const { rows: counts } = await tx.execute<{ total: number }>(sql`${ranked}
    select count(*) as total from ranked r where ${where}`);
  const key = sorts[query.sort.key] ?? sorts.openedAt!;
  const direction = query.sort.direction === "ascending" ? sql`asc` : sql`desc`;
  const { rows: raw } = await tx.execute<RawBill>(sql`${ranked}
    select ${selection}, r.place from ranked r where ${where}
    order by r.search_rank, ${key} is null, ${key} ${direction}, r.id desc limit ${50} offset ${query.page * 50}`);
  return {
    rows: await projectBills(tx, raw, now),
    total: counts[0]!.total,
    page: query.page,
    pageSize: 50,
  };
}

export const failedCountedCardSql = sql`bp.reader_choice = 'count-paid' and bp.state in ('failed','declined')`;

function restoredCards(tx: Transaction, billId: string | SQL) {
  return tx
    .select({ id: billPayments.id })
    .from(billPayments)
    .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
    .leftJoin(payments, eq(payments.billPaymentId, billPayments.id))
    .where(
      and(
        eq(workingOrders.id, billId),
        eq(workingOrders.beforeRestore, true),
        isNull(workingOrders.copiedFingerprint),
        inArray(workingOrders.status, ["open", "placed"]),
        eq(billPayments.state, "pending"),
        eq(billPayments.method, "card"),
        isNull(payments.id),
      ),
    );
}

export async function restoredCardIds(tx: Transaction, billId: string): Promise<string[]> {
  const rows = await restoredCards(tx, billId);
  return rows.map(({ id }) => id);
}

/** One bill, with `partyClosed` when its guests left it unpaid and its party has since closed: the
 * one bill Reopen bill takes onto a table or the counter. */
export async function readFindBill(
  tx: Transaction,
  workingOrderId: string,
  inZones?: OrderZoneCondition,
  now: Date = new Date(),
): Promise<
  BillRow & {
    failedCountedCard?: string;
    pendingReader?: true;
    restoredCardIds?: string[];
    billNumber?: number;
    partyClosed?: true;
    latestCustomer?: string;
    latestCustomerTaxId?: string;
  }
> {
  const { rows } = await tx.execute<
    RawBill & {
      failed_card: number | null;
      pending_reader: number;
      bill_number: number | null;
      latest_customer: string | null;
      latest_customer_tax_id: string | null;
    }
  >(
    sql`${findBillsRelation(await readPendingOff(tx, { bills: [workingOrderId] }), inZones, workingOrderId)} select ${selection}, r.party_state, r.bill_number,
      exists(select 1 from bill_payments bp where bp.working_order_id = r.id
        and bp.state = 'pending' and bp.method = 'card'
        and (bp.reader_choice is not null or bp.applied >= r.owing_cents)) as pending_reader,
      (select case when failed.applied > (
          select coalesce(sum(${paymentHolds}), 0) from bill_payments bp
          left join bill_advances ba on ba.bill_payment_id = bp.id
          left join sales a on a.id = ba.advance_sale_id
          where bp.working_order_id = failed.working_order_id and bp.state = 'received'
            and bp.received_at > coalesce(failed.failed_at, failed.received_at))
          then failed.applied + failed.tip end from bill_payments failed
        where r.owing_cents > 0 and failed.rowid = (
          select bp.rowid from bill_payments bp where bp.working_order_id = r.id
            and ${failedCountedCardSql} order by bp.rowid desc limit 1)) as failed_card,
      newest_customer.counterparty_legal_name as latest_customer,
      newest_customer.counterparty_tax_id as latest_customer_tax_id
    from bills r left join sales own on own.id = r.sale_id ${newestCustomerJoin(sql`own`)} limit 1`,
  );
  if (rows.length === 0) throw new AppError("working_order.not_found", { workingOrderId });
  const cards = await restoredCardIds(tx, workingOrderId);
  const projected = {
    ...(await projectBills(tx, rows, now))[0]!,
    ...(cards.length ? { restoredCardIds: cards } : {}),
    ...(rows[0]!.bill_number !== null ? { billNumber: rows[0]!.bill_number } : {}),
  };
  const { latest_customer: latestCustomer, latest_customer_tax_id: latestCustomerTaxId } = rows[0]!;
  const failed = rows[0]!.failed_card;
  const bill = {
    ...(failed ? { failedCountedCard: centsToDecimal(failed) } : {}),
    ...(latestCustomer === null || latestCustomerTaxId === null
      ? projected
      : { ...projected, latestCustomer, latestCustomerTaxId }),
  };
  if (rows[0]!.pending_reader) return { ...bill, pendingReader: true };
  const partyState = rows[0]!.party_state;
  return bill.collectionStatus === "left_without_paying" &&
    partyState != null &&
    partyState !== "open"
    ? { ...bill, partyClosed: true }
    : bill;
}
