import { settleEmptyBill } from "./settle-empty-bill.js";
import { seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import {
  CORE_MIGRATIONS,
  billPayments,
  diningTables,
  parties,
  partyTables,
  openVenueDatabase,
  stampDeployment,
  withTransaction,
  venueCredentials,
  type Database,
} from "@waitron/db";
import { seedNode, seedWorkingOrder, seedPerson, seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { tableCodes, openVisit, verifyVisit, resolveVisit } from "./guest-visit.js";
import { closePartyTables } from "./party-close.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const live = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
const now = Date.parse("2026-12-23T12:00:00Z");
const print = (db: Database, replace: false | ReadonlySet<string> = false) =>
  withTransaction(db, (tx) => tableCodes(tx, ring, replace));

beforeEach(async () => {
  for (const id of ["inside", "terrace"]) {
    await seedZone(suite.db, { id, name: id });
    await suite.db.insert(diningTables).values({ id, label: id, zoneId: id });
  }
});

it("reprints the same table codes from a restored venue file", async () => {
  const codes = await print(suite.db);
  expect(codes.size).toBe(2);
  expect(codes.get("inside")).toMatch(/^[a-zA-Z0-9_-]{22,43}$/);
  expect(codes.get("terrace")).not.toBe(codes.get("inside"));
  const dir = await mkdtemp(join(tmpdir(), "guest-visit-"));
  try {
    await suite.db.run(sql`vacuum into ${join(dir, "venue.db")}`);
    const copy = await openVenueDatabase(dir);
    try {
      expect(await print(copy.venue)).toEqual(codes);
    } finally {
      await copy.close();
    }
  } finally {
    await rm(dir, { recursive: true });
  }
});

it("replaces only the chosen tables' codes and rejects their old links", async () => {
  const old = await print(suite.db);
  const one = await print(suite.db, new Set(["inside"]));
  expect(one.get("terrace")).toBe(old.get("terrace"));
  expect(await openVisit(suite.db, ring, old.get("inside")!, now)).toEqual({
    status: 404,
    error: "table.code_unknown",
  });
  for (const [tableId, code] of one) {
    expect(await openVisit(suite.db, ring, code, now)).toMatchObject({ tableId, partyId: null });
  }
  const fresh = await print(suite.db, new Set(["inside", "terrace"]));
  for (const [tableId, code] of [...old, ...one]) {
    expect(await openVisit(suite.db, ring, code, now)).toEqual({
      status: 404,
      error: "table.code_unknown",
    });
    expect(await openVisit(suite.db, ring, fresh.get(tableId)!, now)).toMatchObject({
      tableId,
      partyId: null,
    });
  }
});

it("verifies the signed phone and party for twelve hours even after code replacement", async () => {
  const db = suite.db;
  const tableId = "inside";
  const partyId = "first";
  const openedBy = await seedPerson(db);
  await db.insert(parties).values({ id: partyId, openedBy });
  await db.insert(partyTables).values({ partyId, tableId });
  const code = (await print(db)).get(tableId)!;
  const scan = async () => {
    const visit = await openVisit(db, ring, code, now);
    if ("error" in visit) throw new Error(visit.error);
    return visit;
  };
  const writes = () => db.get(sql`select total_changes() as n`);
  const before = writes();
  const first = await scan();
  const other = await scan();
  expect(writes()).toEqual(before);
  expect(first).toMatchObject({ tableId, partyId, endsAt: "2026-12-24T00:00:00.000Z" });
  expect(first.pass).toMatch(/^[a-zA-Z0-9_.-]{16,512}$/);
  expect(other.phoneId).not.toBe(first.phoneId);
  await print(db, new Set([tableId]));
  const check = (pass: string, at = now) => verifyVisit(db, ring, pass, at);
  const end = Date.parse(first.endsAt);
  expect(await check(first.pass, end - 1)).toEqual({
    tableId,
    partyId,
    openedAt: now,
    phoneId: first.phoneId,
    generation: 0,
    joinCount: 1,
    departureNumber: 0,
  });
  expect(await check(first.pass, end)).toEqual({ status: 410, error: "visit.ended" });
  for (const bad of [
    code,
    first.pass + ".",
    first.pass.slice(1),
    first.pass.split(".")[0] + "." + other.pass.split(".")[1],
  ]) {
    expect(await check(bad)).toEqual({ status: 401, error: "pass.invalid" });
  }
  await db.delete(partyTables).where(eq(partyTables.partyId, partyId));
  await db.delete(parties).where(eq(parties.id, partyId));
  expect(await resolveVisit(db, ring, first.pass, now)).toEqual({
    status: 410,
    error: "visit.ended",
  });
});

it("signs the last departure at the scan even when the clock stands still", async () => {
  const db = suite.db;
  const code = (await print(db)).get("inside")!;
  const openedBy = await seedPerson(db);
  await db.insert(parties).values({ id: "group", openedBy });
  const bill = await seedWorkingOrder(db, { nodeId: await seedNode(db) });
  const scan = async () => {
    const visit = await openVisit(db, ring, code, now);
    if ("error" in visit) throw new Error(visit.error);
    return visit.pass;
  };
  const first = await scan();
  await db.run(sql`insert into bill_departures (bill_id, party_id) values (${bill.id}, 'group')`);
  const second = await scan();
  expect(await verifyVisit(db, ring, first, now)).toMatchObject({ departureNumber: 0 });
  expect(await verifyVisit(db, ring, second, now)).toMatchObject({ departureNumber: 1 });
});

it("refuses a pass before any codes have been made", async () => {
  expect(await verifyVisit(suite.db, ring, "madeup.invalidpass", now)).toEqual({
    status: 401,
    error: "pass.invalid",
  });
});

it("follows seating order when the clock goes back after a free scan", async () => {
  const db = suite.db;
  const openedBy = await seedPerson(db);
  const tableId = "inside";
  const code = (await print(db)).get(tableId)!;
  const at = (minute: number) => new Date(now + minute * 60000).toISOString();
  for (const [id, minute] of [
    ["prior", 15],
    ["first", 2],
    ["next", 12],
  ] as const) {
    await db.insert(parties).values({ id, openedBy, openedAt: at(minute) });
  }
  const seat = (partyId: string, minute: number) =>
    db.insert(partyTables).values({ tableId, partyId, joinedAt: at(minute) });
  const finish = (id: string, minute: number) =>
    withTransaction(db, async (tx) => {
      await tx
        .update(parties)
        .set({ state: "closed", closedAt: at(minute) })
        .where(eq(parties.id, id));
      await closePartyTables(tx, id);
    });
  await seat("prior", 15);
  await finish("prior", 16);
  const scan = await openVisit(db, ring, code, Date.parse(at(10)));
  if ("error" in scan) throw new Error(scan.error);
  await seat("first", 2);
  expect(await resolveVisit(db, ring, scan.pass, Date.parse(at(3)))).toMatchObject({
    partyId: "first",
  });
  await finish("first", 8);
  await seat("next", 12);
  expect(await resolveVisit(db, ring, scan.pass, Date.parse(at(13)))).toEqual({
    status: 410,
    error: "visit.ended",
  });
});

it.each(["finished", "moved", "merged", "removed"])(
  "never admits a free-table scan to a later group (%s)",
  async (change) => {
    const db = suite.db;
    const openedBy = await seedPerson(db);
    const tableId = "inside";
    const code = (await print(db)).get(tableId)!;
    const scan = await openVisit(db, ring, code, now);
    if ("error" in scan) throw new Error(scan.error);
    const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();
    const read = () => resolveVisit(db, ring, scan.pass, now + 10000);
    expect(await read()).toMatchObject({ partyId: null });
    const seat = async (id: string, table: string, time: number) => {
      await db.insert(parties).values({ id, openedBy, openedAt: at(time) });
      await db.insert(partyTables).values({ partyId: id, tableId: table, joinedAt: at(time) });
    };
    const finish = async (id: string, into: string | null = null) =>
      withTransaction(db, async (tx) => {
        await tx
          .update(parties)
          .set({ state: "closed", closedAt: at(5), mergedIntoPartyId: into })
          .where(eq(parties.id, id));
        await closePartyTables(tx, id);
      });
    await seat("first", tableId, 1);
    expect(await read()).toMatchObject({ partyId: "first" });
    if (change === "moved") {
      await db
        .update(partyTables)
        .set({ leftAt: at(2) })
        .where(eq(partyTables.partyId, "first"));
      await db
        .insert(partyTables)
        .values({ partyId: "first", tableId: "terrace", joinedAt: at(2) });
      await seat("next", tableId, 3);
      expect(await read()).toMatchObject({ partyId: "first" });
    }
    if (change === "merged") {
      await seat("joined", "terrace", 2);
      await finish("first", "joined");
      expect(await read()).toMatchObject({ partyId: "joined" });
      await finish("joined");
    } else await finish("first");
    if (change === "removed") {
      await db.delete(diningTables).where(eq(diningTables.id, tableId));
      await db.insert(diningTables).values({ id: "replacement", zoneId: tableId, label: tableId });
    }
    if (change !== "moved") await seat("next", change === "removed" ? "replacement" : tableId, 6);
    expect(await read()).toEqual({ status: 410, error: "visit.ended" });
    if (change !== "removed")
      expect(await openVisit(db, ring, code, now + 11000)).toMatchObject({ partyId: "next" });
  },
);

it("follows a moved bill through a merge without admitting the phone to its neighbours", async () => {
  const db = suite.db;
  const openedBy = await seedPerson(db);
  const codes = await print(db);
  for (const id of ["inside", "terrace"]) {
    await db.insert(parties).values({ id, openedBy });
    await db.insert(partyTables).values({ partyId: id, tableId: id });
  }
  const scan = await openVisit(db, ring, codes.get("inside")!, now);
  if ("error" in scan) throw new Error(scan.error);
  const read = (id: string) => resolveVisit(db, ring, scan.pass, now, id);
  const left = (id: string) =>
    db.run(sql`insert into bill_departures (bill_id, party_id) values (${id}, 'inside')`);
  await seedWorkingOrder(db, { id: "counter" });
  await left("counter");
  await seedWorkingOrder(db, { id: "gone", partyId: "inside", status: "abandoned" });
  expect(await read("counter")).toEqual({ status: 410, error: "visit.ended" });
  expect(await read("gone")).toEqual({ status: 409, error: "bill.closed", billId: "gone" });
  const partyId = "terrace";
  const destination = await openVisit(db, ring, codes.get("terrace")!, now);
  if ("error" in destination) throw new Error(destination.error);
  await seedWorkingOrder(db, {
    id: "other",
    partyId,
    billNumber: 1,
    billName: "Pat",
  });
  await withTransaction(db, (tx) =>
    settleEmptyBill(tx, "other", new Date(now).toISOString(), true, undefined),
  );
  await seedWorkingOrder(db, { id: "combined", partyId, billNumber: 2 });
  await seedWorkingOrder(db, {
    id: "unrelated",
    partyId,
    status: "abandoned",
    mergedIntoBillId: "combined",
  });
  await seedWorkingOrder(db, {
    id: "moved",
    partyId,
    status: "abandoned",
    mergedIntoBillId: "combined",
  });
  await left("moved");
  await db
    .update(parties)
    .set({ state: "closed", closedAt: new Date(now).toISOString() })
    .where(eq(parties.id, "inside"));
  await withTransaction(db, (tx) => closePartyTables(tx, "inside"));
  await seedWorkingOrder(db, { id: "items", partyId, billNumber: 3, itemsPaidFrom: "combined" });
  await seedPendingCardPayment(db, "items");
  await seedWorkingOrder(db, { id: "returned", partyId, billNumber: 4, itemsPaidFrom: "combined" });
  const failed = await seedPendingCardPayment(db, "returned");
  await db
    .update(billPayments)
    .set({ state: "failed", failedAt: new Date(now).toISOString() })
    .where(eq(billPayments.id, failed));
  await seedWorkingOrder(db, {
    id: "paid-items",
    partyId,
    billNumber: 5,
    itemsPaidFrom: "combined",
  });
  await withTransaction(db, (tx) =>
    settleEmptyBill(tx, "paid-items", new Date(now).toISOString(), true, undefined),
  );
  const writes = () => db.get(sql`select total_changes() as n`);
  const before = writes();
  const combined = { billId: "combined", number: 2, name: null, paid: false };
  for (const id of ["moved", "combined"])
    expect(await read(id)).toMatchObject({
      partyId,
      billId: "combined",
      movedAlone: true,
      bills: [combined],
      tableId: "terrace",
    });
  const local = await resolveVisit(db, ring, destination.pass, now);
  if ("error" in local) throw new Error(local.error);
  expect(local.bills).toEqual([
    { billId: "other", number: 1, name: "Pat", paid: true },
    combined,
    { billId: "returned", number: 4, name: null, paid: false },
  ]);
  expect(await resolveVisit(db, ring, destination.pass, now, "returned")).toMatchObject({
    billId: "returned",
  });
  for (const id of ["items", "paid-items"])
    expect(await resolveVisit(db, ring, destination.pass, now, id)).toMatchObject({
      status: 400,
      field: "billId",
    });
  for (const id of ["other", "unknown", "unrelated"])
    expect(await read(id)).toEqual({ status: 400, error: "request.invalid", field: "billId" });
  expect(writes()).toEqual(before);
  await db
    .update(parties)
    .set({ state: "closed", closedAt: new Date(now).toISOString() })
    .where(eq(parties.id, partyId));
  expect(await read("combined")).toEqual({ status: 410, error: "visit.ended" });
});

async function scanned(db: Database, code: string) {
  const visit = await openVisit(db, ring, code, now);
  if ("error" in visit) throw new Error(visit.error);
  return visit.pass;
}

it("a pass from practice is refused on live, also after new guests sit there", async () => {
  await stampDeployment(suite.db, "preproduction");
  await stampDeployment(live.db, "production");
  const code = (await print(suite.db)).get("inside")!;
  await seedZone(live.db, { id: "inside", name: "inside" });
  await live.db
    .insert(diningTables)
    .values(await suite.db.select().from(diningTables).where(eq(diningTables.id, "inside")));
  await live.db.insert(venueCredentials).values(await suite.db.select().from(venueCredentials));
  const practice = await scanned(suite.db, code);
  const refused = { status: 401, error: "pass.invalid" };
  expect(await resolveVisit(live.db, ring, practice, now)).toEqual(refused);

  const pass = await scanned(live.db, code);
  const openedBy = await seedPerson(live.db);
  await live.db.insert(parties).values({ id: "guests", openedBy });
  await live.db.insert(partyTables).values({ partyId: "guests", tableId: "inside" });
  expect(await resolveVisit(live.db, ring, practice, now)).toEqual(refused);
  expect(await resolveVisit(live.db, ring, pass, now)).toMatchObject({ partyId: "guests" });
});

it("a pass survives a restart, a restored copy and a new box id", async () => {
  await stampDeployment(suite.db, "production");
  await seedNode(suite.db);
  const pass = await scanned(suite.db, (await print(suite.db)).get("inside")!);
  const dir = await mkdtemp(join(tmpdir(), "guest-visit-"));
  try {
    await suite.db.run(sql`vacuum into ${join(dir, "venue.db")}`);
    const accepted = async (change?: (db: Database) => unknown) => {
      const copy = await openVenueDatabase(dir);
      try {
        await change?.(copy.venue);
        expect(await verifyVisit(copy.venue, ring, pass, now)).toMatchObject({ tableId: "inside" });
      } finally {
        await copy.close();
      }
    };
    await accepted();
    await accepted();
    await accepted((db) => db.run(sql`update nodes set id = ${randomUUID()}`));
  } finally {
    await rm(dir, { recursive: true });
  }
});
