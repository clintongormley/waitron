import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { AuthorityHolds } from "@waitron/fiscal";
import type { NodeId } from "@waitron/shared";
import { AUTOMATIC_KEY_PREFIX, recordCaseEvent } from "./filing-cases.js";
import { handleRefusalAlert } from "./refusal-alert.js";
import { openSifId } from "./registro-sif.js";

/** What AEAT holds of `saleId`'s invoice, added up over it, its corrections and every document its
 * bill was made or moved from, each with its credit ({@link AuthorityHolds}). `refused` are the records
 * with an open case. */
export async function heldOf(tx: Transaction, saleId: string, nodeId: NodeId) {
  const sifId = (await openSifId(tx, nodeId)) ?? null;
  // `unclear`: 3000 says AEAT holds one; 1112 has its own fix, which asks for the day of the sale;
  // and a copy of an earlier installation may miss what AEAT accepted after it was made.
  const rows = await tx.all<{ id: string; sale: string; cents: number; answer: string }>(sql`
    with recursive invoice(id) as (
      select ${saleId}
      union select corrects_sale_id from sales join invoice on sales.id = invoice.id
        where replaces_original = 1
      union select coalesce(credit.credits_sale_id, credit.corrects_sale_id) from sale_reissues
        join invoice on invoice_sale_id = invoice.id join sales credit on credit.id = credit_sale_id
      union select credit_sale_id from sale_reissues join invoice on invoice_sale_id = invoice.id)
    select r.id, r.sale_id as sale, cast(round(100 * (r.importe_total
        - coalesce(r.importe_rectificacion ->> '$.BaseRectificada', 0)
        - coalesce(r.importe_rectificacion ->> '$.CuotaRectificada', 0))) as integer) as cents,
      case when r.tipo_registro <> 'alta' then 'unclear'
        when e.estado in ('aceptado', 'aceptado_con_errores') then 'held'
        when e.estado is not 'rechazado' then 'unanswered'
        when coalesce(e.codigo_error, '3000') = '3000' or r.sif_id is not ${sifId}
          or (e.codigo_error = '1112' and r.sale_id = ${saleId}) then 'unclear'
        when s.id in (select corrects_sale_id from sales where replaces_original = 1
          and corrects_sale_id in (select id from invoice)) then 'replaced'
        when e.case_resolved_at is null then 'open' else 'refused' end as answer
    from sales s join verifactu_records r on r.sale_id = s.id
    left join verifactu_submissions e on e.registro_id = r.id
    where s.id in (select id from invoice) or s.corrects_sale_id in (select id from invoice)
    order by r.rowid`);
  const answers = new Set(rows.map((row) => row.answer));
  // A sale's later accepted record takes the place of its earlier one.
  const held = new Map(rows.filter((r) => r.answer === "held").map((r) => [r.sale, r.cents]));
  const refused = rows.filter((row) => row.answer === "open");
  const anyRefused = refused.length > 0 || answers.has("refused");
  let holds: AuthorityHolds = "other";
  if (answers.has("unclear")) return { holds, refused };
  if (answers.has("unanswered")) holds = anyRefused ? "waiting" : "other";
  else if (anyRefused && [...held.values()].reduce((a, b) => a + b, 0) === 0) holds = "nothing";
  return { holds, refused };
}

/** Ends the cases of `refused`, and their alerts: record `remedyRegistroId` puts them right. */
export async function closeRefusedCases(
  tx: Transaction,
  refused: readonly { id: string }[],
  remedyRegistroId: string,
  now: Date,
  kind = "customer-change",
) {
  for (const { id } of refused) {
    const action = JSON.stringify({ kind });
    const event = { caseRegistroId: id, actionKey: AUTOMATIC_KEY_PREFIX + id, action, now };
    await recordCaseEvent(tx, { ...event, remedyRegistroId, kind: "resolved", personId: null });
    await handleRefusalAlert(tx, id, null, now);
  }
}

/** Ends every open case, or only `registroId`'s, that another record already puts right: a new record
 * of the same invoice; and for a refusal, unless AEAT says it holds one (3000), the invoice's
 * replacement, a correction issued again, or a correction later on the same chain filed as replacing
 * 0.00 of an invoice that stood at more ({@link heldOf}'s "nothing"). For a record AEAT holds as
 * annulled, only the sale's cancellation counts. */
export async function closePutRightCases(tx: Transaction, now: Date, registroId?: string) {
  const rows = await tx.all<{ id: string; remedy: string | null }>(sql`
    select r.id, case when e.case_cause = 'fiscal.duplicado_anulado' then (select id from verifactu_records
        where sale_id = r.sale_id and tipo_registro = 'anulacion' and r.tipo_registro = 'alta' limit 1)
      else coalesce(
      (select id from verifactu_records where corrects_registro_id = r.id),
      (with recursive invoice(id) as (
          select r.sale_id
          union select corrects_sale_id from sales where id = r.sale_id
          union select invoice_sale_id from sale_reissues
            join invoice on original_sale_id = invoice.id or credit_sale_id = invoice.id)
        select p.id from invoice join sales s on s.corrects_sale_id = invoice.id
        join verifactu_records p on p.sale_id = s.id
        where r.tipo_registro = 'alta' and e.estado = 'rechazado' and e.codigo_error <> '3000' and (
          s.repeats_sale_id = r.sale_id
          or (s.replaces_original = 1 and s.corrects_sale_id = r.sale_id)
          or (s.restated_total <> s.total
            and p.importe_rectificacion ->> '$.BaseRectificada' = '0.00'
            and p.sif_id = r.sif_id and p.secuencia > r.secuencia))
        order by p.rowid limit 1)) end as remedy
    from verifactu_submissions e join verifactu_records r on r.id = e.registro_id
    where e.case_opened_at is not null and e.case_resolved_at is null
      ${registroId === undefined ? sql`` : sql`and e.registro_id = ${registroId}`}`);
  for (const { id, remedy } of rows)
    if (remedy !== null) await closeRefusedCases(tx, [{ id }], remedy, now, "already-corrected");
}
