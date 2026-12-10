import { withTransaction, type Database, type Transaction } from "@waitron/db";

/**
 * Runs `body` in a savepoint on `tx`, then rolls the savepoint back, answering what `body`
 * answered: what `body` wrote is undone, whatever it read stays read. What `body` throws is
 * thrown; so is the store's own error when the engine ended the transaction around the savepoint.
 */
export async function withWriteUndone<T>(tx: Transaction, body: () => Promise<T>): Promise<T> {
  const undo = new Error("undone");
  let answer: { value: T } | undefined;
  try {
    await tx.transaction(async () => {
      answer = { value: await body() };
      throw undo;
    });
  } catch (error) {
    if (error !== undo) throw error;
  }
  return answer!.value;
}

/** Runs `body` in a transaction of its own and rolls the whole of it back, answering what `body`
 * answered. What `body` throws is thrown. */
export async function withTransactionUndone<T>(
  db: Database,
  body: (tx: Transaction) => Promise<T>,
): Promise<T> {
  const undo = new Error("undone");
  let answer: { value: T } | undefined;
  try {
    await withTransaction(db, async (tx) => {
      answer = { value: await body(tx) };
      throw undo;
    });
  } catch (error) {
    if (error !== undo) throw error;
  }
  return answer!.value;
}
