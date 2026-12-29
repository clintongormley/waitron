import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { cameBackSql, correctivesOf, removedLine, type Transaction } from "@waitron/db";
import { businessDayAt, rawCentsToDecimal, rawThousandthsToDecimal } from "@waitron/shared";
import {
  closeCorrectionAt,
  closedAfterReport,
  issuedSalesClause,
  nodeScopeClause,
  reversedSalesClause,
  validatedRangeWindow,
} from "./business-day.js";
import type { TopSeller, TopSellersInput } from "./types.js";

// A covered dish has no price of its own. Its menu share then tracks its return.
function lineMoney(row: SQL): SQL {
  return sql`case
    when il.line_gross is null then ${row}.line_total
    when il.line_gross = il.set_menu_part and il.set_menu_part > 0
      then coalesce(${row}.set_menu_part, 0)
    else coalesce(${row}.line_gross, 0) - coalesce(${row}.set_menu_part, 0)
  end`;
}

// What a correction takes of the row it names: money, or portions when the row was charged nothing.
function lineBalance(row: SQL): SQL {
  return sql`case when ${lineMoney(sql`il`)} = 0 then ${row}.quantity else ${lineMoney(row)} end`;
}

// The largest portions cost one extra cent each. Count the fewest portions covering
// the balance, largest first. A discount worth a portion looks like a return.
function kept(balance: SQL): SQL {
  return sql`(case
    when ${balance} <= 0 then 0
    when ${balance} >= price then line_quantity
    when unit_precision > 0 or line_quantity % 1000 != 0
      then cast(round(1.0 * line_quantity * ${balance} / price) as integer)
    when ${balance} <= extra * (portion + 1)
      then sign(line_quantity) * ((${balance} + portion) / (portion + 1)) * 1000
    else sign(line_quantity) * ((${balance} - extra + portion - 1) / portion) * 1000
  end)`;
}

function originalInvoice(invoice: SQL): SQL {
  return sql`case when ${invoice}.replaces_original = 1 then ${invoice}.corrects_sale_id else ${invoice}.id end`;
}

function freeClosing(reopening: SQL): SQL {
  return sql`not exists (select 1 from sale_lines z
    where z.sale_id = ${reopening}.corrective_sale_id and z.line_gross is not 0)`;
}

// The bill only holds its latest dishes. Its change belongs to one day and box
// only if all closes agree. A void cancels the invoice, including the original
// dishes, so applying the bill's change as well would count removals twice.
async function closedBills(
  tx: Transaction,
  input: TopSellersInput,
  window: ReturnType<typeof validatedRangeWindow>,
) {
  const reopened = originalInvoice(sql`target`);
  const box = sql`coalesce(s.node_id, own.node_id)`;
  const closedAt = sql`coalesce(s.issued_at, b.closed_at)`;
  const inTime = closeCorrectionAt(sql`b`);
  const at = sql`case when (s.source = 'business_day_close' or b.closed_how = 'day_close')
    and not ${closedAfterReport(inTime, closedAt)} then ${inTime} else ${closedAt} end`;
  const { rows } = await tx.execute<{ bill: string; first: string; last: string }>(sql`
    select b.working_order_id as bill, min(${at}) as first, max(${at}) as last
    from bill_reopenings b
    join sales own on own.working_order_id = b.working_order_id
    join sales v on v.id = b.reopened_version_id
    join sales target on target.id = case when v.restates_sale_id is null
      then v.id else v.corrects_sale_id end
    left join sales s on s.id = b.corrective_sale_id
    group by b.working_order_id
    having count(b.closed_at) = count(*) and min(${box}) = max(${box})
      ${nodeScopeClause(input.nodeIds, sql`max(${box})`)}
      and ${window(sql`max(${at})`)}
      and not exists (select 1 from sale_voids sv where sv.sale_id = own.id)
      -- Another box's correction counts its own dishes, so the bill's change would count them twice.
      and not exists (select 1 from sales c join sale_lines l on l.sale_id = c.id
        where ${correctivesOf(sql`c`, sql`own.id`)} and ${cameBackSql(sql`c`)})
      and min(case when ${reopened} = own.id
        or exists (select 1 from sale_reissues ri where ri.original_sale_id = own.id
          and ri.invoice_sale_id = ${reopened})
        then 1 else 0 end) = 1
      -- A later refund counts against the invoice, including the closing corrections.
      -- Keep those quantities together so a full refund can cancel them out.
      and max(b.closed_at) > coalesce((
        select max(c.issued_at) from sales c where ${correctivesOf(sql`c`, sql`own.id`)}
          and c.repeats_sale_id is null
          and not exists (select 1 from bill_reopenings r where r.corrective_sale_id = c.id)
      ), '')
      and min(case when s.id is null or (
        ${issuedSalesClause(window)}
        and not exists (select 1 from sale_voids sv where sv.sale_id = s.id)
      ) then 1 else 0 end) = 1
  `);
  return rows
    .filter(
      (row) =>
        row.first === row.last ||
        businessDayAt(input, new Date(row.first)) === businessDayAt(input, new Date(row.last)),
    )
    .map((row) => row.bill);
}

/**
 * The dashboard's top-N products over a closed business-day range, ranked by quantity, each with
 * its variants nested underneath. The frozen STAFF names are the buckets: a parent row is every
 * line whose `name` matches — including lines sold as the product itself, with no variant — and a
 * nested row is one non-blank `variant_name` within it. `limit` counts parent rows. The
 * customer-facing text is never read.
 *
 * Same predicates as the VAT roll-up (`issuedSalesClause`, `reversedSalesClause`); corrections
 * other than a replacement or the credit of a full invoice reissued by Change customer are NOT
 * excluded — their negative lines net the total down. A correction line naming no line counts
 * its own quantity, signed. For bills selected by closedBills, the change in dishes
 * replaces the quantities on closing corrections, leaving their money intact.
 * Other linked corrections count the change in portions kept at issue time,
 * excluding corrections already void then. A row charged nothing loses the portions each
 * correction names, never more than it had. A closing correction of 0.00 adds no row of 0 sold.
 * Measured or fractional quantities round to the nearest thousandth, halves away from zero. A
 * later void reverses that change.
 * Voiding an earlier correction does not recalculate later ones, so their rounded changes
 * can leave the wrong count. The till voids the bill's invoice (cancelBill), not corrections.
 * Outside covered dishes, a missing correction gross counts as zero against a stored gross.
 *
 * A divided takeaway set menu's dishes count at what they sold for: the net that goes with each
 * dish row's part of the set menu's price counts under the set menu it was divided from (a
 * corrective's, under that of the sale holding the line it names), shared by price when that sale has
 * several.
 *
 * Invalid inputs are a caller precondition and throw a plain `Error` before any query runs.
 */
export async function computeTopSellers(
  tx: Transaction,
  input: TopSellersInput,
): Promise<TopSeller[]> {
  const window = validatedRangeWindow(input);
  if (!Number.isInteger(input.limit) || input.limit <= 0) {
    throw new Error(
      `reporting: top-sellers limit must be a positive integer: ${JSON.stringify(input.limit)}`,
    );
  }
  const nodeClause = nodeScopeClause(input.nodeIds);
  const bills = await closedBills(tx, input, window);
  // Read first: SQLite refuses the main query as nested too deep with these inside it.
  const idsOf = async (query: SQL) =>
    JSON.stringify((await tx.execute<{ id: string }>(query)).rows.map((row) => row.id));
  const issued = await idsOf(
    sql`select s.id from sales s where ${issuedSalesClause(window)} ${nodeClause}`,
  );
  const reversed = await idsOf(sql`select s.id from sale_voids sv join sales s on s.id = sv.sale_id
    where ${reversedSalesClause(window)} ${nodeClause}`);
  // A full invoice made from a receipt, or for another customer, repeats a row's whole quantity, the
  // portions already gone included, so a copied row is read as the row it repeats. A dish added after
  // the receipt was printed is not matched when that receipt becomes a full invoice.
  const originalSale = sql`coalesce(made.original_sale_id, ${originalInvoice(sql`dt`)})`;
  // Every sum is taken by the engine over integer counts (cents, thousandths) and handed over as
  // TEXT, so a parent's figures are exact and never re-added here. One row per (parent, variant
  // group); the group with no variant name carries the parent's own sales and is not a nested row.
  const { rows } = await tx.execute<{
    name: string;
    parent_quantity: string;
    parent_total: string;
    variant_name: string | null;
    quantity: string;
    total: string;
  }>(sql`
    with bills as (select value as id from json_each(${JSON.stringify(bills)})),
    closing_sales as (
      select b.corrective_sale_id as id, ${freeClosing(sql`b`)} as free from bills
      join bill_reopenings b on b.working_order_id = bills.id
      where b.corrective_sale_id is not null
    ),
    changes as (
      select bills.id, w.name, w.variant_name, w.quantity
      from bills join working_order_lines w on w.working_order_id = bills.id
      where not ${removedLine(sql`w.id`)}
      union all
      select bills.id, sl.name, sl.variant_name, -sl.quantity
      from bills join sales own on own.working_order_id = bills.id
      join sale_lines sl on sl.sale_id = own.id
      where sl.advance_role is null
    ),
    lines as (
      select sl.id, sl.sale_id, sl.name, sl.variant_name, sl.quantity, sl.line_total,
        sl.line_gross, sl.set_menu_role, sl.set_menu_part, sl.corrects_line_id, sl.line_no, 1 as sign
      from sale_lines sl
      join sales s on s.id = sl.sale_id
      where s.id in (select value from json_each(${issued}))
        and sl.advance_role is null
      union all
      select sl.id, sl.sale_id, sl.name, sl.variant_name, sl.quantity, sl.line_total,
        sl.line_gross, sl.set_menu_role, sl.set_menu_part, sl.corrects_line_id, sl.line_no, -1
      from sales s join sale_lines sl on sl.sale_id = s.id
      where s.id in (select value from json_each(${reversed}))
        and sl.advance_role is null
    ),
    -- A dish row's part of a divided set menu's price, as net (rounded half away from zero), and
    -- the sale whose set menu it was divided from: for a row naming a line, the sale
    -- holding that line.
    moved as (
      select l.id, l.sign, l.sale_id, coalesce(o.sale_id, l.sale_id) as owner_sale,
        cast(round(1.0 * l.line_total * l.set_menu_part / l.line_gross) as integer) as net
      from lines l
      left join sale_lines o on o.id = l.corrects_line_id
      where l.set_menu_part is not null and l.set_menu_role is not 'set_menu'
        and l.line_gross is not null and l.line_gross != 0
        and exists (
          select 1 from sale_lines r
          where r.sale_id = coalesce(o.sale_id, l.sale_id)
            and r.set_menu_role = 'set_menu' and r.set_menu_part < 0
        )
    ),
    moved_totals as (
      select sale_id, sign, owner_sale, sum(net) as net
      from moved
      group by sale_id, sign, owner_sale
    ),
    -- Which divided set menu a dish row's part came from is not stored, so a sale's moved net is
    -- shared between its divided set menus by their prices, each taking the difference of
    -- cumulative truncated shares so the pieces add up to the whole.
    menus as (
      select r.sale_id, r.name, -r.set_menu_part as price,
        sum(-r.set_menu_part) over (partition by r.sale_id order by r.line_no) as upto,
        sum(-r.set_menu_part) over (partition by r.sale_id) as whole
      from sale_lines r
      where r.set_menu_role = 'set_menu' and r.set_menu_part < 0
        and r.sale_id in (select owner_sale from moved_totals)
    ),
    shares as (
      select t.sale_id, mn.name, t.sign,
        t.net * mn.upto / mn.whole - t.net * (mn.upto - mn.price) / mn.whole as line_total
      from moved_totals t
      join menus mn on mn.sale_id = t.owner_sale
    ),
    -- Materialized, or the earlier sum's subquery runs again at each of its uses in scoped.
    counted as materialized (
      select l.sale_id, l.name, l.variant_name, l.sign, l.quantity,
        l.line_total - coalesce(m.net, 0) as line_total,
        il.quantity as line_quantity, il.unit_precision,
        ${lineBalance(sql`il`)} as line_balance,
        ${lineBalance(sql`l`)} as own,
        case when il.id is not null then (
          select sum(${lineBalance(sql`cl`)})
          from sales cs
          join sale_lines cl on cl.sale_id = cs.id
          where (cs.corrects_sale_id = ds.corrects_sale_id or cs.corrects_sale_id = ${originalSale})
            and ${correctivesOf(sql`cs`, originalSale)}
            and (cl.corrects_line_id = named.id or cl.corrects_line_id = original.id)
            and (cs.issued_at, cs.invoice_number, cs.id, cl.line_no)
              < (ds.issued_at, ds.invoice_number, ds.id, l.line_no)
            and not exists (
              select 1 from sale_voids cv where cv.sale_id = cs.id and cv.voided_at <= ds.issued_at
            )
        ) end as earlier
      from lines l
      left join moved m on m.id = l.id and m.sign = l.sign
      left join sale_lines named on named.id = l.corrects_line_id
      left join sales ds on ds.id = l.sale_id
      left join sales dt on dt.id = ds.corrects_sale_id
      left join sale_reissues made on made.invoice_sale_id = dt.id
      -- Change customer numbers the rows again; its credit's row of that number names the one copied.
      left join sale_lines credited on credited.sale_id = made.credit_sale_id
        and named.sale_id = dt.id and credited.line_no = named.line_no
      left join sale_lines original on named.sale_id = dt.id and dt.id <> ${originalSale}
        and (original.id = credited.corrects_line_id or credited.corrects_line_id is null
          and original.sale_id = ${originalSale} and original.line_no = named.line_no
          and original.name = named.name)
      left join sale_lines il on il.id = coalesce(original.id, named.id)
    ),
    balances as (
      select *, abs(line_balance) as price,
        abs(line_balance) / (abs(line_quantity) / 1000) as portion,
        abs(line_balance) % (abs(line_quantity) / 1000) as extra,
        abs(line_balance) + sign(line_balance) * coalesce(earlier, 0) as prior,
        abs(line_balance) + sign(line_balance) * (coalesce(earlier, 0) + own) as remaining
      from counted
    ),
    scoped as (
      select sale_id, name, variant_name,
        sign * case
          when sale_id in (select id from closing_sales) then 0
          when line_balance is null then quantity
          else ${kept(sql`remaining`)} - ${kept(sql`prior`)}
        end as quantity,
        sign * line_total as line_total
      from balances
      union all
      select null, name, variant_name, sum(quantity), 0 from changes
      group by id, name, variant_name having sum(quantity) <> 0
      union all
      select sale_id, name, null, 0, sign * line_total
      from shares
    ),
    figures as (
      select name, variant_name, sum(quantity) as quantity, sum(line_total) as total
      from scoped
      group by name, variant_name
    ),
    -- A finished row of 0 sold for 0.00 is left out when each sale behind it is a 0.00 closing
    -- correction, or belongs to an unpaid, unnamed bill whose closing corrections are all 0.00.
    ranked as (
      select f.name, sum(f.quantity) as quantity, sum(f.total) as total
      from figures f
      group by f.name
      having max(f.quantity <> 0 or f.total <> 0) or exists (
        select 1 from scoped sc where sc.name = f.name and (sc.sale_id is null or not (
          sc.sale_id in (select id from closing_sales where free)
          or exists (
            select 1 from sales s join sales own on own.id = coalesce(s.corrects_sale_id, s.id)
            where s.id = sc.sale_id and own.counterparty_tax_id is null
              and (select min(${freeClosing(sql`b`)}) from bill_reopenings b
                where b.working_order_id = own.working_order_id
                  and b.corrective_sale_id is not null)
              and not exists (select 1 from bill_payments p
                where p.working_order_id = own.working_order_id
                  and p.state in ('pending', 'received'))
          )
        ))
      )
      order by sum(f.quantity) desc, f.name asc
      limit ${input.limit}
    )
    select
      r.name as name,
      cast(r.quantity as text) as parent_quantity,
      cast(r.total as text) as parent_total,
      f.variant_name as variant_name,
      cast(f.quantity as text) as quantity,
      cast(f.total as text) as total
    from ranked r
    join figures f on f.name = r.name
    order by r.quantity desc, r.name asc, f.quantity desc, f.variant_name asc
  `);
  const sellers = new Map<string, TopSeller>();
  for (const row of rows) {
    let seller = sellers.get(row.name);
    if (seller === undefined) {
      seller = {
        name: row.name,
        quantity: rawThousandthsToDecimal(row.parent_quantity),
        total: rawCentsToDecimal(row.parent_total),
        variants: [],
      };
      sellers.set(row.name, seller);
    }
    // A blank variant name reads as none, as `staffPresentationName` treats it.
    if (row.variant_name) {
      seller.variants.push({
        name: row.variant_name,
        quantity: rawThousandthsToDecimal(row.quantity),
        total: rawCentsToDecimal(row.total),
      });
    }
  }
  return [...sellers.values()];
}
