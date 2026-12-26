import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { earliestOfRepeats, standingDocumentId, type Transaction } from "@waitron/db";
import {
  decimal,
  MONEY_SCALE,
  negateDecimal,
  saleId as brandSaleId,
  toScale,
} from "@waitron/shared";
import type { Decimal, SaleId } from "@waitron/shared";
import { periodDateFilter, periodDays, stampDate, validatePeriod } from "./period.js";
import type { LiquidationPeriod } from "./period.js";
import type { VatCorrectionInvoice } from "./types.js";

/**
 * `invoice` is an ordinary invoice whose own day and issue date fall in one period of the asked
 * period's kind; `issued_late` is one whose two dates fall in different periods.
 */
export type VatMovementKind =
  "invoice" | "issued_late" | "correction" | "void" | "date_moved_out" | "date_moved_in";

/** One rate line of one VAT movement, signed. Days are civil dates, `"YYYY-MM-DD"`. */
export interface VatMovement {
  rate: Decimal;
  base: Decimal;
  tax: Decimal;
  madeDay: string;
  belongsDay: string;
  kind: VatMovementKind;
  saleId: SaleId;
  correctedSaleId: SaleId | null;
}

/** A movement with the invoice that made it and the invoice that invoice corrects. */
export interface InvoicedVatMovement extends VatMovement {
  invoice: VatCorrectionInvoice;
  corrects: VatCorrectionInvoice | null;
}

/** The filed issue date of `sales` row `alias`. */
function issueDay(alias: string): SQL {
  return stampDate(sql.raw(`${alias}.issued_at`), sql.raw(`${alias}.issued_offset_minutes`));
}

/** An ordinary invoice's own day: its `supply_day`, else its issue date. */
function ownDay(alias: string): SQL {
  return sql`coalesce(${sql.raw(alias)}.supply_day, ${issueDay(alias)})`;
}

/**
 * Bounds on a stored stamp whose civil date lies in the period, as `"YYYY-MM-DD"` strings that
 * compare with a stamp: `from` is the day before the first day and `before` the day after the last
 * day plus one. `sales_issued_offset_ck` keeps an offset within ±840 minutes, so a stamp is never
 * more than a day from its civil date; a void's date is read in its sale's offset.
 */
function stampBounds(year: number, period: LiquidationPeriod): { from: string; before: string } {
  const { first, next } = periodDays(year, period);
  const shift = (day: string, days: number) =>
    new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  return { from: shift(first, -1), before: shift(next, 1) };
}

type MovementRow = {
  rate: string;
  base: string;
  tax: string;
  sign: number;
  made_day: string;
  belongs_day: string;
  kind: VatMovementKind;
  sale_id: string;
  corrected_sale_id: string | null;
};

type InvoicedMovementRow = MovementRow & {
  series_code: string;
  number: number;
  issue_date: string;
  corrected_series_code: string | null;
  corrected_number: number | null;
  corrected_issue_date: string | null;
};

function movementQuery(input: { year: number; period: LiquidationPeriod }, invoices: boolean): SQL {
  validatePeriod(input.year, input.period);
  const inPeriod = (day: SQL): SQL => periodDateFilter(day, input.year, input.period);
  const { first, next } = periodDays(input.year, input.period);
  const bound = stampBounds(input.year, input.period);

  // `seeds`: every sale stamped where its date can lie in the period, every sale whose void is
  // stamped so, every replacement (its `supply_day` can name any day) and the invoice it replaces,
  // and each ordinary invoice issued after the period for a supply day in it (`record-sale.ts`
  // keeps a supply day only when it is earlier than the issue day, so no ordinary invoice stamped
  // before the period belongs to it). `starts` adds the non-replacement correctives of each seed:
  // a clock put back can stamp a corrective or void of the period's invoice long before it, so
  // those are reached from the invoice rather than by their stamps. A corrective of a replacement
  // is reached from the replacement.
  //
  // `rooted` gives each start the invoice whose day it takes, itself or the invoice it corrects:
  // an ordinary invoice (its own day) or a replacement (its `supply_day`, else its original's own
  // day). `filed` is the sale whose date a start takes: AEAT holds nothing of a sale it refused, so
  // its replacement when dated earlier, else the earliest by local time of itself and its repeats:
  // one issued again after a period ended takes nothing out of it. `placed`: each ordinary
  // invoice and non-replacement corrective, with the day its VAT
  // first belongs to and the day a void of it takes it off. A replacement's `supply_day`, voided
  // or not, is the second for the invoice it replaces and for each corrective under that invoice,
  // except one voided before the replacement was stamped; a corrective stamped after the
  // replacement has it as both. `moved_by` names the replacement for each corrective stamped by
  // then and not voided before it: that corrective's VAT moves to the `supply_day` on the
  // replacement's issue date, as the replacement's own two movements move the invoice.
  // A return can bring another replacement. Only the standing one dates the invoice and moves VAT.
  // Each `indexed by` is there because a box gathers no planner statistics.
  const invoiceColumns = invoices
    ? sql`, ser.code as series_code, inv.invoice_number as number, ${issueDay("inv")} as issue_date,
        cser.code as corrected_series_code, cor.invoice_number as corrected_number,
        ${issueDay("cor")} as corrected_issue_date`
    : sql``;
  const invoiceJoins = invoices
    ? sql`join sales inv on inv.id = m.sale_id
        join invoice_series ser on ser.id = inv.series_id
        left join sales cor on cor.id = m.corrects_sale_id
        left join invoice_series cser on cser.id = cor.series_id`
    : sql``;
  return sql`
    with
    seeds(id) as (
      select s.id from sales s indexed by sales_issued_idx
      where s.issued_at >= ${bound.from} and s.issued_at < ${bound.before}
      union
      select s.id from sales s indexed by sales_supply_day_idx
      where s.issued_at >= ${bound.before} and s.corrects_sale_id is null
        and s.supply_day >= ${first} and s.supply_day < ${next}
      union
      select r.id from sales r indexed by sales_one_replacement_uq where r.replaces_original = 1
      union
      select r.corrects_sale_id from sales r indexed by sales_one_replacement_uq
      where r.replaces_original = 1
      union
      select r.repeats_sale_id from sales r indexed by sales_one_repeat_uq
      where r.repeats_sale_id is not null
      union
      select sv.sale_id from sale_voids sv indexed by sale_voids_voided_at_idx
      where sv.voided_at >= ${bound.from} and sv.voided_at < ${bound.before}
    ),
    starts(id) as (
      select id from seeds
      union
      select c.id from seeds x join sales c indexed by sales_corrects_idx on c.corrects_sale_id = x.id
      where c.replaces_original = 0
    ),
    rooted(id, corrects_sale_id, issued_at, made_day, root_id, day) as (
      select st.id, st.corrects_sale_id, filed.issued_at, ${issueDay("filed")}, root.id, case
        when root.replaces_original = 1 then coalesce(root.supply_day, ${ownDay("o")})
        else ${ownDay("root")}
      end
      from starts x
      join sales st on st.id = x.id
      join sales filed on filed.id = coalesce(
        (select r.id from sales r indexed by sales_one_replacement_uq
          where r.corrects_sale_id = st.id and r.replaces_original = 1
            and r.id = ${standingDocumentId(sql`st.id`, "replacement")}
            and ${issueDay("r")} < ${issueDay("st")}), ${earliestOfRepeats(sql`st.id`)})
      join sales root on root.id = coalesce(st.corrects_sale_id, st.id)
      left join sales o on o.id = root.corrects_sale_id
      where st.replaces_original = 0
        -- A second credit can arrive one batch before its balancing full invoice.
        and (st.credits_sale_id is null
          or not exists (select 1 from sale_reissues where original_sale_id = st.credits_sale_id)
          or exists (select 1 from sale_reissues where credit_sale_id = st.id))
    ),
    placed(id, issued_at, made_day, first_day, now_day, moved_by) as materialized (
      select t.id, t.issued_at, t.made_day,
        case
          when t.corrects_sale_id is not null and t.issued_at > r.issued_at
          then coalesce(r.supply_day, t.day)
          else t.day
        end,
        case when sv.voided_at < r.issued_at then t.day else coalesce(r.supply_day, t.day) end,
        case
          when t.corrects_sale_id is not null and r.supply_day is not null
            and t.issued_at <= r.issued_at
            and (sv.voided_at is null or sv.voided_at >= r.issued_at)
          then r.id
        end
      from rooted t
      left join sales r on r.corrects_sale_id = t.root_id and r.replaces_original = 1
        and r.id = ${standingDocumentId(sql`t.root_id`, "replacement")}
      left join sale_voids sv indexed by sale_voids_sale_id_key
        on sv.sale_id = t.id and t.corrects_sale_id is not null
    ),
    m as (
      select st.id as sale_id, st.corrects_sale_id, p.issued_at,
        case when st.corrects_sale_id is null then 'invoice' else 'correction' end as kind,
        1 as branch, 1 as sign, p.made_day, p.first_day as belongs_day,
        st.vat_breakdown
      from placed p join sales st on st.id = p.id
      union all
      select st.id, st.corrects_sale_id, st.issued_at, 'date_moved_out', 2, -1, ${issueDay("st")},
        ${ownDay("o")}, st.vat_breakdown
      from starts x join sales st on st.id = x.id join sales o on o.id = st.corrects_sale_id
      where st.replaces_original = 1 and st.supply_day is not null
        and st.id = ${standingDocumentId(sql`st.corrects_sale_id`, "replacement")}
      union all
      select st.id, st.corrects_sale_id, st.issued_at, 'date_moved_in', 3, 1, ${issueDay("st")},
        st.supply_day, st.vat_breakdown
      from starts x join sales st on st.id = x.id
      where st.replaces_original = 1 and st.supply_day is not null
        and st.id = ${standingDocumentId(sql`st.corrects_sale_id`, "replacement")}
      union all
      select st.id, st.corrects_sale_id, r.issued_at, 'date_moved_out', 2, -1, ${issueDay("r")},
        p.first_day, st.vat_breakdown
      from placed p join sales st on st.id = p.id join sales r on r.id = p.moved_by
      union all
      select st.id, st.corrects_sale_id, r.issued_at, 'date_moved_in', 3, 1, ${issueDay("r")},
        p.now_day, st.vat_breakdown
      from placed p join sales st on st.id = p.id join sales r on r.id = p.moved_by
      union all
      select st.id, st.corrects_sale_id, st.issued_at, 'void', 4, -1,
        ${stampDate(sql`sv.voided_at`, sql`st.issued_offset_minutes`)}, p.now_day, st.vat_breakdown
      from placed p cross join sales st on st.id = p.id
      cross join sale_voids sv indexed by sale_voids_sale_id_key on sv.sale_id = st.id
    )
    select
      b.value ->> 'rate' as rate,
      b.value ->> 'base' as base,
      b.value ->> 'tax' as tax,
      m.sign,
      m.made_day,
      m.belongs_day,
      case
        when m.kind = 'invoice'
          and not (${inPeriod(sql`m.made_day`)} and ${inPeriod(sql`m.belongs_day`)})
        then 'issued_late'
        else m.kind
      end as kind,
      m.sale_id,
      m.corrects_sale_id as corrected_sale_id
      ${invoiceColumns}
    from m join json_each(m.vat_breakdown) b
    ${invoiceJoins}
    where (${inPeriod(sql`m.made_day`)}) or (${inPeriod(sql`m.belongs_day`)})
    order by m.made_day, m.issued_at, m.sale_id, m.branch, cast(b.value ->> 'rate' as real)
  `;
}

function toMovement(r: MovementRow): VatMovement {
  const signed = (value: string): Decimal => {
    const scaled = toScale(decimal(value), MONEY_SCALE);
    return r.sign < 0 ? negateDecimal(scaled) : scaled;
  };
  return {
    rate: toScale(decimal(r.rate), MONEY_SCALE),
    base: signed(r.base),
    tax: signed(r.tax),
    madeDay: r.made_day,
    belongsDay: r.belongs_day,
    kind: r.kind,
    saleId: brandSaleId(r.sale_id),
    correctedSaleId: r.corrected_sale_id === null ? null : brandSaleId(r.corrected_sale_id),
  };
}

/**
 * Every VAT movement that belongs to the period or was made in it, one row per rate line of the
 * movement's `vat_breakdown`. The rule: `docs/backlog/fiscal.md` → "A VAT period counts what
 * belongs to it and was recorded by its last day".
 */
export async function vatMovements(
  tx: Transaction,
  input: { year: number; period: LiquidationPeriod },
): Promise<VatMovement[]> {
  const { rows } = await tx.execute<MovementRow>(movementQuery(input, false));
  return rows.map(toMovement);
}

/** `vatMovements`, each with its invoice and the invoice that one corrects. */
export async function invoicedVatMovements(
  tx: Transaction,
  input: { year: number; period: LiquidationPeriod },
): Promise<InvoicedVatMovement[]> {
  const { rows } = await tx.execute<InvoicedMovementRow>(movementQuery(input, true));
  return rows.map((r) => ({
    ...toMovement(r),
    invoice: { seriesCode: r.series_code, number: r.number, issueDate: r.issue_date },
    corrects:
      r.corrected_series_code === null ||
      r.corrected_number === null ||
      r.corrected_issue_date === null
        ? null
        : {
            seriesCode: r.corrected_series_code,
            number: r.corrected_number,
            issueDate: r.corrected_issue_date,
          },
  }));
}
