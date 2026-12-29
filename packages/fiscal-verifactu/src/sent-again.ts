import { sql, type SQL } from "drizzle-orm";
import { altasOfIdentity, identityOf } from "./refused-current-alta.js";

/** AEAT's own technical faults with one record. The same record is sent again by itself (./drain.ts),
 * never a new one: AEAT may hold it, and would then hold a different one under its number. */
export const AGENCY_FAULT_CODES: readonly string[] = ["1241", "1243", "1256", "1288"];

/** AEAT's own technical faults that can refuse a whole sending. */
export const AGENCY_SENDING_FAULT_CODES: readonly string[] = [
  ...AGENCY_FAULT_CODES,
  ...["3500", "3501", "4108", "4110", "4111", "4128", "4134"],
];

/** True when AEAT's last answer to the delivery `envio` was a fault of its own, and it waits to be
 * sent again: `./drain.ts` clears the code once an answer is unknown. */
export function waitsAfterAgencyFault(envio: string): SQL {
  return sql`(${sql.raw(envio)}.estado = 'pendiente' and coalesce(${sql.raw(envio)}.codigo_error, '') in ${AGENCY_FAULT_CODES})`;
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
