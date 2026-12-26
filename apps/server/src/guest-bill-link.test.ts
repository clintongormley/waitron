import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it } from "vitest";
import { parties, workingOrders, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";

import {
  billLink,
  openBillLink,
  openVisit,
  orderingSecret,
  resolveVisit,
  signPass,
  tableCodes,
  verifyVisit,
} from "./guest-visit.js";
import { closePartyTables } from "./party-close.js";
import { mergeCheckedBills } from "./testing/bill-action-fixture.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import {
  commandFor,
  inTx,
  orderForParty,
  pay,
  placeByHand,
  seat,
  setupPartyVenue,
  split,
  type PartyVenue,
} from "./testing/party-venue.js";
import { reopenBillAsTill } from "./testing/reopen-bill.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readOrderRevision } from "./working-order-context.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
const now = Date.parse("2026-12-23T12:00:00Z");
const hour = 60 * 60 * 1000;
const dead = { status: 401, error: "pass.invalid" };
let v: PartyVenue;
const run = <T>(work: (tx: Transaction) => Promise<T>) => inTx(v, work);

beforeEach(async () => {
  v = await setupPartyVenue(suite.db);
});

async function scan(tableId: string) {
  const code = (await run((tx) => tableCodes(tx, ring, false))).get(tableId)!;
  const visit = await run((tx) => openVisit(tx, ring, code, now));
  if ("error" in visit) throw new Error(visit.error);
  return visit;
}
async function ana() {
  const tableId = await v.table("Window");
  const { partyId, tabId: billId } = await seat(v, tableId);
  await orderForParty(v, partyId, ["Burger", "Flan"], billId);
  const visit = await scan(tableId);
  return { tableId, partyId, billId, pass: visit.pass, endsAt: visit.endsAt };
}
async function share(pass: string, billId: string, at = now) {
  const link = await run((tx) => billLink(tx, ring, pass, billId, at));
  if (typeof link !== "string") throw new Error(link.error);
  return link;
}
const open = (link: string, at = now) => run((tx) => openBillLink(tx, ring, link, at));
async function opened(link: string, at = now) {
  const visit = await open(link, at);
  if ("error" in visit) throw new Error(visit.error);
  return visit;
}
const resolve = (pass: string, billId?: string) =>
  run((tx) => resolveVisit(tx, ring, pass, now, billId));
const visitOf = (pass: string) => run((tx) => verifyVisit(tx, ring, pass, now));
async function moveTo(tableId: string, partyId: string, billId: string, otherPartyId?: string) {
  const command = await commandFor(v, partyId);
  const other = otherPartyId && (await commandFor(v, otherPartyId)).expectedPartyRevision;
  await run((tx) =>
    moveBill(
      tx,
      v.cfg,
      billId,
      { tableId },
      {
        ...command,
        partyId,
        otherPartyId: otherPartyId ?? null,
        ...(other !== undefined && { expectedOtherPartyRevision: Number(other) }),
      },
    ),
  );
}

it("opens the bill on a second phone with the first phone's limits and its own id", async () => {
  const { pass, billId, endsAt } = await ana();
  const link = await share(pass, billId);
  expect(link).toMatch(/^[A-Za-z0-9_-]{88}\.[A-Za-z0-9_-]{43}$/);
  const luis = await opened(link, now + hour);
  expect(luis).toEqual({ pass: expect.any(String), billId, endsAt });
  const [first, second] = [await visitOf(pass), await visitOf(luis.pass)];
  if ("error" in first || "error" in second) throw new Error("No visit");
  expect(second).toEqual({ ...first, phoneId: second.phoneId });
  expect(second.phoneId).not.toBe(first.phoneId);
  const third = await visitOf((await opened(link)).pass);
  expect(third).not.toHaveProperty("phoneId", second.phoneId);
});

it("shows only the bill moved alone to a table with another open bill", async () => {
  const { pass, partyId, billId } = await ana();
  await split(v, partyId, billId, [2]);
  const table = await v.table("Terrace");
  const other = await seat(v, table);
  await moveTo(table, partyId, billId, other.partyId);
  const luis = await opened(await share(pass, billId));
  for (const phone of [pass, luis.pass]) {
    expect(await resolve(phone, billId)).toMatchObject({
      tableId: table,
      movedAlone: true,
      bills: [{ billId }],
    });
    expect(await resolve(phone, other.tabId)).toMatchObject({ status: 400, field: "billId" });
    expect(await resolve(phone)).not.toMatchObject({ partyId: other.partyId });
  }
});

it("follows a moved and a joined bill", async () => {
  const { pass, partyId, billId } = await ana();
  const link = await share(pass, billId);
  const apart = await split(v, partyId, billId, [2]);
  expect(await open(link)).toMatchObject({ billId });
  const table = await v.table("Terrace");
  await moveTo(table, partyId, billId);
  const moved = await opened(link);
  expect(moved).toMatchObject({ billId });
  expect(await resolve(moved.pass, billId)).toMatchObject({ tableId: table });
  expect(await open(await share(pass, apart))).toMatchObject({ billId: apart });

  const door = await v.table("Door");
  const joined = await seat(v, door);
  const from = await seat(v, await v.table("Garden"));
  const guest = await scan(door);
  const second = await share(guest.pass, joined.tabId);
  await moveTo(door, from.partyId, from.tabId, joined.partyId);
  const command = await commandFor(v, joined.partyId);
  await run((tx) =>
    mergeCheckedBills(tx, v.cfg, from.tabId, joined.tabId, {
      ...command,
      invoiceChoice: undefined,
    }),
  );
  expect(await open(second)).toMatchObject({ billId: from.tabId });
});

it("opens the bill of a guest who scanned a free table", async () => {
  const table = await v.table("Window");
  const { pass, partyId: scanned } = await scan(table);
  expect(scanned).toBeNull();
  const first = await seat(v, table);
  const link = await share(pass, first.tabId);
  const luis = await opened(link);
  expect(await visitOf(luis.pass)).toMatchObject({ partyId: null, joinCount: 0 });
  expect(await resolve(luis.pass, first.tabId)).toMatchObject({ partyId: first.partyId });

  await run(async (tx) => {
    await tx
      .update(parties)
      .set({ state: "closed", closedAt: new Date(now).toISOString() })
      .where(eq(parties.id, first.partyId));
    await closePartyTables(tx, first.partyId);
  });
  const next = await seat(v, table);
  expect(await open(link)).toEqual(dead);
  expect(await open(await share(pass, next.tabId))).toEqual(dead);
});

it("the second phone makes the same link, character for character", async () => {
  const { pass, billId, endsAt } = await ana();
  const link = await share(pass, billId);
  const later = now + 5 * hour;
  const luis = await opened(link, later);
  const again = await share(luis.pass, billId, later);
  expect(again).toBe(link);
  expect(await open(again, now + 12 * hour - 1)).toMatchObject({ billId, endsAt });
  expect(await open(again, now + 12 * hour)).toEqual(dead);
});

it("opens a printed bill and a reopened one", async () => {
  const { pass, billId } = await ana();
  const link = await share(pass, billId);
  await placeByHand(v, billId);
  expect(await open(link)).toMatchObject({ billId });
  await pay(v, billId, "17.00");
  expect(await open(link)).toEqual(dead);
  await run(async (tx) =>
    reopenBillAsTill(
      tx,
      { backend: v.backend, clock: v.clock, admission: testTradingAdmission() },
      v.cfg,
      billId,
      await readOrderRevision(tx, billId),
      v.operator,
    ),
  );
  expect(await open(link)).toMatchObject({ billId });
});

it.each(["paid", "cancelled", "replaced codes", "twelve hours"])(
  "refuses a closed or cancelled bill, replaced codes and twelve hours: %s",
  async (end) => {
    const { pass, billId } = await ana();
    const link = await share(pass, billId);
    let at = now + 12 * hour - 1;
    expect(await open(link, at)).toMatchObject({ billId });
    if (end === "paid") await pay(v, billId, "17.00");
    if (end === "cancelled")
      await v.db
        .update(workingOrders)
        .set({ status: "abandoned" })
        .where(eq(workingOrders.id, billId));
    if (end === "replaced codes") await run((tx) => tableCodes(tx, ring, true));
    if (end === "twelve hours") at++;
    expect(await open(link, at)).toEqual(dead);
  },
);

it("refuses an altered link, and a correct 88-character link body signed as a table pass or as an order key", async () => {
  const { pass, billId } = await ana();
  const link = await share(pass, billId);
  const [body, mac] = link.split(".") as [string, string];
  const forged = (["table-visit", "order-key"] as const).map((kind) =>
    run(async (tx) => signPass(tx, await orderingSecret(tx, ring), kind, body)),
  );
  const flip = (text: string) => (text.startsWith("A") ? "B" : "A") + text.slice(1);
  for (const bad of [
    flip(body) + "." + mac,
    body + "." + flip(mac),
    body,
    link + ".",
    randomUUID(),
    pass,
    ...(await Promise.all(forged)),
  ])
    expect(await open(bad)).toEqual(dead);
  expect(await visitOf(link)).toEqual(dead);
  expect(await open(link)).toMatchObject({ billId });
});
