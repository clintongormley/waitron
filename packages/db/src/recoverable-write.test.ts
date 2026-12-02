import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { Transaction } from "./client.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { withRecoverableWrite } from "./recoverable-write.js";
import { withTransaction } from "./tenancy.js";
import { useVenueDb } from "./testing/venue-db.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
  resetPerTest: false,
  // A temporary table lives on the write connection that every transaction here runs on; inserting
  // `ends` ends the whole transaction, as a full disk can.
  setup: async (db) => {
    db.run(sql`create temp table probe (body text not null)`);
    db.run(sql`create temp trigger probe_ends before insert on probe when new.body = 'ends'
      begin select raise(rollback, 'the engine ended it'); end`);
  },
});

const insert = (tx: Transaction, body: string) =>
  tx.run(sql`insert into probe (body) values (${body})`);

/** Every row in `probe`, emptying it for the next case. */
const takeBodies = () =>
  withTransaction(suite.db, async (tx) => {
    const rows = tx.all<{ body: string }>(sql`select body from probe order by rowid`);
    await tx.run(sql`delete from probe`);
    return rows.map((row) => row.body);
  });

/** What `work` threw, or `undefined`. */
async function errorOf(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
    return undefined;
  } catch (error) {
    return error;
  }
}

describe("withRecoverableWrite", () => {
  it("answers the body's value and keeps what it wrote", async () => {
    const answer = await withTransaction(suite.db, (tx) =>
      withRecoverableWrite(
        tx,
        async () => {
          await insert(tx, "inside");
          return "written";
        },
        () => "recovered",
      ),
    );
    expect(answer).toBe("written");
    expect(await takeBodies()).toEqual(["inside"]);
  });

  it("hands the body's own error to recover once its savepoint has undone what it wrote, and the transaction carries on", async () => {
    const thrown = new Error("the body failed");
    const answer = await withTransaction(suite.db, async (tx) => {
      await insert(tx, "before");
      const recovered = await withRecoverableWrite(
        tx,
        async () => {
          await insert(tx, "inside");
          throw thrown;
        },
        (error) => ({ recovered: error }),
      );
      await insert(tx, "after");
      return recovered;
    });
    expect(answer).toEqual({ recovered: thrown });
    expect((answer as { recovered: unknown }).recovered).toBe(thrown);
    expect(await takeBodies()).toEqual(["before", "after"]);
  });

  it("lets escape the different error a savepoint the engine ended throws, without recovering", async () => {
    let bodyError: unknown;
    let escaped: unknown;
    let recovered = false;
    const outer = await errorOf(() =>
      withTransaction(suite.db, async (tx) => {
        await insert(tx, "before");
        escaped = await errorOf(() =>
          withRecoverableWrite(
            tx,
            async () => {
              try {
                await insert(tx, "ends");
              } catch (error) {
                bodyError = error;
                throw error;
              }
            },
            () => {
              recovered = true;
            },
          ),
        );
        if (escaped !== undefined) throw escaped;
      }),
    );
    expect(bodyError).toBeInstanceOf(Error);
    expect(escaped).toBeInstanceOf(Error);
    expect(escaped).not.toBe(bodyError);
    // The store's own error names the engine's, which the query builder wrapped for the body.
    expect((escaped as Error).cause).toBe((bodyError as Error).cause);
    expect(recovered).toBe(false);
    expect(outer).toBeDefined();
    expect(await takeBodies()).toEqual([]);
  });

  it("lets escape a failure that kept its savepoint from opening, without running the body or recovering", async () => {
    let ended: unknown;
    let escaped: unknown;
    let ran = false;
    let recovered = false;
    await errorOf(() =>
      withTransaction(suite.db, async (tx) => {
        ended = await errorOf(async () => insert(tx, "ends"));
        escaped = await errorOf(() =>
          withRecoverableWrite(
            tx,
            async () => {
              ran = true;
            },
            () => {
              recovered = true;
            },
          ),
        );
      }),
    );
    expect(ended).toBeInstanceOf(Error);
    // The store records the engine's own error, which the query builder wrapped for the insert.
    expect(escaped).toBe((ended as Error).cause);
    expect(ran).toBe(false);
    expect(recovered).toBe(false);
    expect(await takeBodies()).toEqual([]);
  });
});
