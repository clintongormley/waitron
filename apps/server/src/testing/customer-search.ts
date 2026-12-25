import { DatabaseSync } from "node:sqlite";
import { eq } from "drizzle-orm";
import { expect, onTestFinished } from "vitest";
import { BOOKINGS_CHANGE_SOURCES } from "@waitron/bookings";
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
import { PAYMENTS_CHANGE_SOURCES } from "@waitron/payments";
import { createCustomerSearchList } from "../customer-search-list.js";
import { ALL_MODULES, enabledSearchSources } from "../modules.js";

export const CUSTOMER_SEARCH_VENUE: VenueDbOptions = {
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: (db) =>
    installChangeFeed(db, [
      ...CORE_CHANGE_SOURCES,
      ...PAYMENTS_CHANGE_SOURCES,
      ...BOOKINGS_CHANGE_SOURCES,
    ]),
};

/** A moment the test reaches, or lets the code under test go on from. */
export function moment() {
  let come!: () => void;
  const reached = new Promise<void>((resolve) => (come = resolve));
  return { reached, come };
}

export async function addGuest(tx: Transaction, name: string, email?: string) {
  const { id } = await seedWorkingOrder(tx);
  await guestOf(tx, id, name, email);
  return id;
}

/** Gives an order an online guest. */
export async function guestOf(
  tx: Transaction,
  orderId: string,
  name: string,
  email = "guest@example.org",
) {
  const at = "2026-12-23T12:30:00.000Z";
  await tx.insert(collectionSchedule).values({
    orderId,
    wantedAt: at,
    countedAt: at,
    prepareAt: at,
    name,
    email,
    language: "en",
  });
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
  {
    pause = async () => {},
    modules = ALL_MODULES,
    open = () => new DatabaseSync(":memory:"),
  }: {
    pause?: () => Promise<unknown>;
    modules?: typeof ALL_MODULES;
    open?: () => DatabaseSync;
  } = {},
) {
  const opened: DatabaseSync[] = [];
  const failures: unknown[] = [];
  const list = createCustomerSearchList({
    db,
    moduleSources: enabledSearchSources(modules),
    callingCode: "34",
    searchFailed: (error) => failures.push(error),
    open: () => {
      opened.push(open());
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
        `select key, id, figure, line from lines full join search_words on search_words.rowid = key order by key`,
      )
      .all();
  };
  /** How many rows were ever written to the list, its removals included. */
  const written = () => opened.at(-1)!.prepare("select total_changes() as n").get()!.n as number;
  /** Every visit found, however it was. */
  const find = async (text: string) => {
    const hits = await list.find(text);
    return hits && [...new Set([...hits.amount, ...hits.withoutAmount])];
  };
  return { list: { ...list, find }, hits: list.find, opened, failures, lines, written };
}

export const running = () => new AbortController().signal;

export function openList(db: Database, options?: Parameters<typeof searchListFor>[1]) {
  const held = searchListFor(db, options);
  onTestFinished(() => held.list.close());
  return held;
}

export async function readyList(db: Database, options?: Parameters<typeof searchListFor>[1]) {
  const held = openList(db, options);
  await held.list.refresh(running());
  expect(held.list.state()).toBe("ready");
  return held;
}

export async function expectSameWhenBuiltAgain(
  db: Database,
  held: ReturnType<typeof searchListFor>,
) {
  await held.list.refresh(running());
  const again = await readyList(db);
  expect(held.lines()).toEqual(again.lines());
}
