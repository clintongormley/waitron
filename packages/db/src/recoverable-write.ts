import type { Transaction } from "./client.js";

/**
 * Runs `body` in a savepoint and hands an error it threw to `recover`, once the savepoint has
 * undone what it wrote. Only a body failure whose savepoint was rolled back is recovered: when the
 * engine ended the transaction the store throws a different error, and that one escapes.
 */
export async function withRecoverableWrite<T, R>(
  tx: Transaction,
  body: () => Promise<T>,
  recover: (error: unknown) => R,
): Promise<T | R> {
  let failure: { error: unknown } | undefined;
  try {
    return await tx.transaction(async () => {
      try {
        return await body();
      } catch (error) {
        failure = { error };
        throw error;
      }
    });
  } catch (error) {
    if (failure === undefined || error !== failure.error) throw error;
    return recover(error);
  }
}
