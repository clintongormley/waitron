import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { SaleId } from "@waitron/shared";

/**
 * Whether a version of the sale's receipt on a chain other than `sifId` has no final answer from
 * AEAT: queued, sending, stopped or held, or with no submission at all (which no writer leaves).
 * "Another chain" is another installation, as the drain's `originalSettled` reads it: an earlier
 * installation on this same box is another chain too.
 */
export async function unansweredElsewhere(
  tx: Transaction,
  saleId: SaleId,
  sifId: string,
): Promise<boolean> {
  const { rows } = await tx.execute(sql`
    select 1 from verifactu_records r indexed by verifactu_records_sale_idx
    left join verifactu_submissions s on s.registro_id = r.id
    where r.sale_id = ${saleId} and r.tipo_registro = 'alta' and r.sif_id <> ${sifId}
      and coalesce(s.estado, '') not in ('aceptado', 'aceptado_con_errores', 'rechazado')
    limit 1
  `);
  return rows.length > 0;
}
