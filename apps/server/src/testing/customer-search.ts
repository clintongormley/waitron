import { DatabaseSync } from "node:sqlite";
import { eq } from "drizzle-orm";
import {
  collectionSchedule,
  CORE_CHANGE_SOURCES,
  installChangeFeed,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { seedVenue, seedWorkingOrder } from "@waitron/db/testing/seed.js";
import type { VenueDbOptions } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createCustomerSearchList } from "../customer-search-list.js";

export const CUSTOMER_SEARCH_VENUE: VenueDbOptions = {
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: (db) => installChangeFeed(db, CORE_CHANGE_SOURCES),
};

/** A moment the test reaches, or lets the code under test go on from. */
export function moment() {
  let come!: () => void;
  const reached = new Promise<void>((resolve) => (come = resolve));
  return { reached, come };
}

export async function addGuest(tx: Transaction, name: string, email = "guest@example.org") {
  const { id } = await seedWorkingOrder(tx);
  const at = "2026-12-23T12:30:00.000Z";
  await tx.insert(collectionSchedule).values({
    orderId: id,
    wantedAt: at,
    countedAt: at,
    prepareAt: at,
    name,
    email,
    language: "en",
  });
  return id;
}

export const saveGuest = (db: Database, name: string, email?: string) =>
  withTransaction(db, (tx) => addGuest(tx, name, email));

export const changeGuest = (
  db: Database,
  orderId: string,
  values: Partial<typeof collectionSchedule.$inferInsert>,
) =>
  withTransaction(db, async (tx) => {
    await tx.update(collectionSchedule).set(values).where(eq(collectionSchedule.orderId, orderId));
  });

export async function saveManyGuests(db: Database, count: number) {
  await seedVenue(db);
  return withTransaction(db, async (tx) => {
    const ids: string[] = [];
    for (let i = 0; i < count; i++) ids.push(await addGuest(tx, `Regular ${i}`));
    return ids;
  });
}

/** A list whose own database, and the pauses between its steps, the test holds. */
export function searchListFor(
  db: Database,
  { pause = async () => {} }: { pause?: () => Promise<unknown> } = {},
) {
  const opened: DatabaseSync[] = [];
  const failures: unknown[] = [];
  const list = createCustomerSearchList({
    db,
    callingCode: "34",
    searchFailed: (error) => failures.push(error),
    open: () => {
      opened.push(new DatabaseSync(":memory:"));
      return opened.at(-1)!;
    },
    pause,
  });
  const lines = () => {
    const memory = opened.at(-1)!;
    // Refuses when the index no longer agrees with the lines it was made from.
    memory.exec("insert into search_words(search_words, rank) values ('integrity-check', 1)");
    return memory
      .prepare(
        `select key, id, line from lines full join search_words on search_words.rowid = key order by key`,
      )
      .all();
  };
  return { list, opened, failures, lines };
}
