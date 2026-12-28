import { sql, type SQL } from "drizzle-orm";
import { AGENCY_FAULT_CODES } from "./put-right.js";
import { altasOfIdentity, identityOf } from "./refused-current-alta.js";

/** True when AEAT's last answer to the delivery `envio` was a fault of its own, and it waits to be
 * sent again. `waitAndSendAgain` (./drain.ts) clears the code once an answer is unknown. */
export function waitsAfterAgencyFault(envio: string): SQL {
  const e = sql.raw(envio);
  return sql`(${e}.estado = 'pendiente' and coalesce(${e}.codigo_error, '') in ${AGENCY_FAULT_CODES})`;
}

/** True when the delivery `envio` of `record` keeps no later record of its chain waiting: it waits
 * after such a fault and is not `due`, or it cancels an invoice that waits after one. */
export function letsLaterRecordsGo(envio: string, record: string, due: SQL): SQL {
  return sql`((${waitsAfterAgencyFault(envio)} and not ${due})
    or (${sql.raw(envio)}.estado = 'pendiente' and ${sql.raw(record)}.tipo_registro = 'anulacion'
      and exists (
        select 1 from ${altasOfIdentity("faulted", identityOf(record))}
        join verifactu_submissions faulted_envio on faulted_envio.registro_id = faulted.id
        where ${waitsAfterAgencyFault("faulted_envio")}
      )))`;
}
