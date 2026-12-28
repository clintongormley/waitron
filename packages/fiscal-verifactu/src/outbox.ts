import type { Transaction } from "@waitron/db";
import type { FiscalOutboxState } from "@waitron/fiscal";
import { sql } from "drizzle-orm";
import { lastAcceptedQuery } from "./certificate-card.js";

async function countWaiting(tx: Transaction): Promise<number> {
  const rows = await tx.execute<{ count: number }>(
    sql`select count(*) as count from verifactu_submissions where estado = 'pendiente'`,
  );
  return rows.rows[0]!.count;
}

export async function readOutbox(tx: Transaction): Promise<FiscalOutboxState> {
  const [accepted] = await lastAcceptedQuery(tx, new Date(0));
  const waiting = await countWaiting(tx);
  return { lastAcceptedAt: accepted?.confirmadoEn?.toISOString() ?? null, waiting };
}

/** In `tx`: counts the waiting records, then sets each one's later wait to `now`. */
export async function retryWaitingRecords(
  tx: Transaction,
  now: Date,
): Promise<{ waiting: number; cleared: number }> {
  const waiting = await countWaiting(tx);
  const cleared = await tx.execute<{ registro_id: string }>(sql`
    update verifactu_submissions set proximo_intento_en = ${now.toISOString()}
    where estado = 'pendiente' and proximo_intento_en > ${now.toISOString()}
    returning registro_id
  `);
  return { waiting, cleared: cleared.rows.length };
}
