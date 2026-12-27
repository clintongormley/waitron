import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { floorZones, parties, serviceCommands, workingOrders, type Transaction } from "@waitron/db";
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
  tillBillLink,
  verifyVisit,
} from "./guest-visit.js";
import { readRows } from "./adjustment-rows.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { createCustomerMenuApp } from "./customer-menu-public.js";
import { changeGuestDish } from "./guest-dish.js";
import { placeTableOrder } from "./guest-send.js";
import { VENUE_SERVICE } from "./modules.js";
import { closePartyTables } from "./party-close.js";
import { guestBuild } from "./testing/guest-build.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { mergeCheckedBills } from "./testing/bill-action-fixture.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import {
  commandFor,
  OPERATOR,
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
  vi.useRealTimers();
  v = await setupPartyVenue(suite.db);
});

function ok<T extends object | string>(result: T) {
  if (typeof result === "object" && "error" in result) throw new Error(String(result.error));
  return result as Exclude<T, { error: unknown }>;
}
async function scan(tableId: string) {
  const code = (await run((tx) => tableCodes(tx, ring, false))).get(tableId)!;
  return ok(await run((tx) => openVisit(tx, ring, code, now)));
}
async function ana() {
  const tableId = await v.table("Window");
  const { partyId, tabId: billId } = await seat(v, tableId);
  await orderForParty(v, partyId, ["Burger", "Flan"], billId);
  const visit = await scan(tableId);
  return { tableId, partyId, billId, pass: visit.pass, endsAt: visit.endsAt };
}
const share = async (pass: string, billId: string, at = now) =>
  ok(await run((tx) => billLink(tx, ring, pass, billId, at)));
const open = (link: string, at = now) => run((tx) => openBillLink(tx, ring, link, at));
const opened = async (link: string, at = now) => ok(await open(link, at));
const resolve = (pass: string, billId?: string) =>
  run((tx) => resolveVisit(tx, ring, pass, now, billId));
const visitOf = (pass: string) => run((tx) => verifyVisit(tx, ring, pass, now));
const replaceCode = (tableId: string) => run((tx) => tableCodes(tx, ring, new Set([tableId])));
async function moveTo(tableId: string, partyId: string, billId: string, otherPartyId?: string) {
  const command = { ...(await commandFor(v, partyId)), partyId };
  const other = otherPartyId === undefined ? undefined : await commandFor(v, otherPartyId);
  const expectedOtherPartyRevision = other?.expectedPartyRevision;
  const options = { ...command, otherPartyId: otherPartyId ?? null, expectedOtherPartyRevision };
  await run((tx) => moveBill(tx, v.cfg, billId, { tableId }, options));
}

it("opens the bill on a second phone with the first phone's limits and its own id", async () => {
  const { pass, billId, endsAt } = await ana();
  const link = await share(pass, billId);
  const luis = await opened(link, now + hour);
  expect(luis).toEqual({ pass: expect.any(String), billId, endsAt });
  const [first, second] = [ok(await visitOf(pass)), ok(await visitOf(luis.pass))];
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

it("follows a moved and a joined bill, and ends with the scanned table's code", async () => {
  const { pass, tableId, partyId, billId } = await ana();
  const link = await share(pass, billId);
  const apart = await split(v, partyId, billId, [2]);
  expect(await open(link)).toMatchObject({ billId });
  const table = await v.table("Terrace");
  await moveTo(table, partyId, billId);
  await replaceCode(table);
  const moved = await opened(link);
  expect(moved).toMatchObject({ billId });
  expect(await resolve(moved.pass, billId)).toMatchObject({ tableId: table });
  expect(await open(await share(pass, apart))).toMatchObject({ billId: apart });
  await replaceCode(tableId);
  expect(await open(link)).toEqual(dead);

  const door = await v.table("Door");
  const joined = await seat(v, door);
  const from = await seat(v, await v.table("Garden"));
  const guest = await scan(door);
  const second = await share(guest.pass, joined.tabId);
  await moveTo(door, from.partyId, from.tabId, joined.partyId);
  const known = { ...(await commandFor(v, joined.partyId)), invoiceChoice: undefined };
  await run((tx) => mergeCheckedBills(tx, v.cfg, from.tabId, joined.tabId, known));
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

  const closed = { state: "closed", closedAt: new Date(now).toISOString() } as const;
  await v.db.update(parties).set(closed).where(eq(parties.id, first.partyId));
  await run((tx) => closePartyTables(tx, first.partyId));
  const next = await seat(v, table);
  expect(await open(link)).toEqual(dead);
  expect(await open(await share(pass, next.tabId))).toEqual(dead);
});

it("the second phone makes the same link, character for character", async () => {
  const { pass, billId, endsAt } = await ana();
  const link = await share(pass, billId);
  const later = now + 5 * hour;
  const again = await share((await opened(link, later)).pass, billId, later);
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
  const till = { backend: v.backend, clock: v.clock, admission: testTradingAdmission() };
  const revision = await run((tx) => readOrderRevision(tx, billId));
  await run((tx) => reopenBillAsTill(tx, till, v.cfg, billId, revision, v.operator));
  expect(await open(link)).toMatchObject({ billId });
});

const endings: Record<string, (billId: string, tableId: string) => Promise<unknown>> = {
  paid: (billId) => pay(v, billId, "17.00"),
  cancelled: (id) =>
    v.db.update(workingOrders).set({ status: "abandoned" }).where(eq(workingOrders.id, id)),
  "a replaced code": (_, tableId) => replaceCode(tableId),
  "table ordering Off": () => v.db.update(floorZones).set({ tableOrdering: "off" }),
  "twelve hours": async () => vi.setSystemTime(now + 12 * hour),
};

it("refuses an altered link, and a correct 88-character link body signed as a table pass or as an order key", async () => {
  const { pass, billId } = await ana();
  const link = await share(pass, billId);
  const [body, mac] = link.split(".") as [string, string];
  const forged = (["table-visit", "order-key"] as const).map((kind) =>
    run(async (tx) => signPass(tx, await orderingSecret(tx, ring), kind, body)),
  );
  const flip = (text: string) => (text.startsWith("A") ? "B" : "A") + text.slice(1);
  const altered = [flip(body) + "." + mac, body + "." + flip(mac), body, link + "."];
  for (const bad of [...altered, randomUUID(), pass, ...(await Promise.all(forged))])
    expect(await open(bad)).toEqual(dead);
  expect(await visitOf(link)).toEqual(dead);
  expect(await open(link)).toMatchObject({ billId });
});

async function publicDoor() {
  await v.db.update(floorZones).set({ tableOrdering: "on_their_own" });
  const guest = await ana();
  const view = createPublicMenuView(v.db, "en", {
    zoneId: v.tables.zoneId,
    now: () => new Date(),
    tables: { ring, annotators: [] },
  });
  onTestFinished(() => view.close());
  vi.useFakeTimers({ toFake: ["Date"], now });
  const log = vi.fn();
  const origin = "https://guest.example";
  const [allowed, site] = [async () => true, async () => origin];
  const app = createCustomerMenuApp(await guestBuild(), view, allowed, log, undefined, site);
  const post = (billLink: unknown, from = origin) =>
    app.request("/_order/api/visits", {
      method: "POST",
      headers: { Origin: from, "Content-Type": "application/json", "Accept-Language": "ca" },
      body: JSON.stringify({ billLink }),
    });
  const link = await share(guest.pass, guest.billId);
  return { ...guest, ordering: view.ordering!, log, post, link };
}

it("opens a bill link only from the public site, without the write lock or logging it", async () => {
  const { ordering, log, post, pass, billId, link, endsAt } = await publicDoor();
  const shared = expect.objectContaining({ bill: expect.objectContaining({ billId, link }) });
  expect(await ordering.call!(pass, "waiter", billId)).toEqual({ table: shared });
  const lock = vi.spyOn(v.db, "withWriteLock");
  onTestFinished(() => lock.mockRestore());
  const foreign = await post(link, "https://other.example");
  expect(foreign.status).toBe(403);
  expect(await foreign.json()).toMatchObject({ error: { code: "request.foreign" } });
  const reply = await post(link);
  expect(reply.status).toBe(200);
  expect(reply.headers.get("cache-control")).toBe("no-store");
  expect(await reply.json()).toEqual({ pass: expect.any(String), endsAt, table: shared });
  expect(lock).not.toHaveBeenCalled();
  const opening = vi.spyOn(ordering, "openBill").mockRejectedValueOnce(new Error(link));
  expect((await post(link)).status).toBe(503);
  expect(opening.mock.lastCall).toEqual([link, "ca"]);
  expect(log).toHaveBeenCalledOnce();
  expect(JSON.stringify(log.mock.calls)).not.toContain(link);
});

it.each(Object.keys(endings))("answers every dead link alike: %s", async (end) => {
  const { ordering, post, pass, tableId, billId, link } = await publicDoor();
  await replaceCode(await v.table("Terrace"));
  vi.setSystemTime(now + 12 * hour - 1);
  expect((await post(link)).status).toBe(200);
  await endings[end]!(billId, tableId);
  const headers = (reply: Response) => [...reply.headers].filter(([name]) => name !== "date");
  const madeUp = headers(await post("made-up"));
  for (const bad of [link, "a".repeat(88) + link.slice(88), "made-up", "", 7, null]) {
    const reply = await post(bad);
    expect(reply.status).toBe(401);
    expect(headers(reply)).toEqual(madeUp);
    expect(await reply.text()).toBe('{"error":{"code":"pass.invalid","params":{}}}');
  }
  if (end === "paid")
    expect(await ordering.table!(pass, billId)).not.toHaveProperty("table.bill.link");
});

it("shares no bill and opens no link while the area's table ordering is Off", async () => {
  const { ordering, post, pass, billId, link } = await publicDoor();
  const orderingIs = (tableOrdering: "off" | "once_seated") =>
    v.db.update(floorZones).set({ tableOrdering });
  await orderingIs("off");
  const calling = await ordering.call!(pass, "waiter", billId);
  for (const reply of [await ordering.table!(pass, billId), calling]) {
    expect(reply).toHaveProperty("table.bill.billId", billId);
    expect(reply).not.toHaveProperty("table.bill.link");
  }
  expect((await post(link)).status).toBe(401);
  await orderingIs("once_seated");
  expect((await post(link)).status).toBe(200);
  const closed = vi.spyOn(VENUE_SERVICE, "closedZoneIdsAt");
  onTestFinished(() => closed.mockRestore());
  closed.mockResolvedValue(new Set([v.tables.zoneId]));
  const shared = { ordering: { state: "area_closed" }, bill: { link } };
  expect(await ordering.table!(pass, billId)).toMatchObject({ table: shared });
  expect(await (await post(link)).json()).toMatchObject({ table: shared });
});

it("an order's and a dish's saved reply hold no link", async () => {
  const { ordering, pass, tableId, partyId, billId, link } = await publicDoor();
  const at = new Date(now);
  const deps = { db: v.db, cfg: v.cfg, ring, now: () => at, serving: () => true };
  // The venue's fixture seats the table the day before; an earlier day's bill takes no dish.
  await v.db.update(workingOrders).set({ trustedOpenedAt: at.toISOString() });
  const choice = { quantity: 1, options: [], extras: [] };
  const { menus } = await run((tx) => VENUE_SERVICE.listZoneOffers(tx, v.tables.zoneId, { at }));
  const water = { key: "a", kind: "dish", menuItemId: v.item("Water"), variantId: null };
  await placeTableOrder(deps, pass, {
    submissionId: randomUUID(),
    table: { bill: { billId }, party: null },
    menuVersionId: menus[0]!.versionId,
    expectedTotal: "2.00",
    dishes: [{ ...water, ...choice }],
  });
  const flan = [{ menuItemId: v.item("Flan"), quantity: "1" }];
  const placing = { groups: [{ lines: flan, release: "hold" as const }], operatorId: OPERATOR };
  await run((tx) => placeGroups(tx, v.cfg, partyId, placing));
  const held = (await run((tx) => readRows(tx, billId))).at(-1)!;
  await changeGuestDish(deps, pass, held.id, {
    submissionId: randomUUID(),
    billId,
    change: { kind: "cancel", saved: choice },
  });
  const saved = await v.db.select().from(serviceCommands);
  const replies = saved.filter((row) => row.scopeKind === "guest").map((row) => row.result.value);
  expect(replies).toHaveLength(2);
  for (const reply of replies) expect(reply).toHaveProperty("table.bill.billId", billId);
  expect(JSON.stringify(saved)).not.toContain(link);
  expect(await ordering.table!(pass, billId)).toHaveProperty("table.bill.link", link);
  await replaceCode(tableId);
  const kept = await ordering.table!(pass, billId);
  expect(kept).toHaveProperty("table.bill.billId", billId);
  expect(kept).not.toHaveProperty("table.bill.link");
});

const orderingIs = (tableOrdering: "off" | "on_their_own") =>
  v.db.update(floorZones).set({ tableOrdering });
const waiterLink = (partyId: string, billId: string) =>
  run((tx) => tillBillLink(tx, ring, partyId, billId, now));

async function eatingAt(label: string) {
  await orderingIs("on_their_own");
  const tableId = await v.table(label);
  const { partyId, tabId: billId } = await seat(v, tableId);
  await orderForParty(v, partyId, ["Burger", "Flan"], billId);
  return { tableId, partyId, billId };
}

it("opens the bill the waiter chose, for twelve hours", async () => {
  const { tableId, partyId, billId } = await eatingAt("Window");
  const chosen = await split(v, partyId, billId, [2]);
  const link = (await waiterLink(partyId, chosen))!;
  const endsAt = new Date(now + 12 * hour).toISOString();
  const guest = await opened(link, now + 12 * hour - 1);
  expect(guest).toEqual({ pass: expect.any(String), billId: chosen, endsAt });
  expect(await resolve(guest.pass, chosen)).toMatchObject({ tableId, partyId, movedAlone: false });
  expect(await open(link, now + 12 * hour)).toEqual(dead);
});

it("makes no link while the room's table ordering is Off", async () => {
  const { partyId, billId } = await eatingAt("Window");
  await orderingIs("off");
  expect(await waiterLink(partyId, billId)).toBeNull();
  await orderingIs("on_their_own");
  expect(await waiterLink(partyId, billId)).toEqual(expect.any(String));
});

it.each(["paid", "cancelled", "another party's"])("makes no link for a bill: %s", async (why) => {
  const { tableId, partyId, billId } = await eatingAt("Window");
  const other = await seat(v, await v.table("Terrace"));
  expect(await waiterLink(partyId, billId)).toEqual(expect.any(String));
  await endings[why]?.(billId, tableId);
  expect(await waiterLink(partyId, endings[why] ? billId : other.tabId)).toBeNull();
});

it("makes no link for a party that has left its table", async () => {
  const { partyId, billId } = await eatingAt("Window");
  const closed = { state: "closed", closedAt: new Date(now).toISOString() } as const;
  await v.db.update(parties).set(closed).where(eq(parties.id, partyId));
  await run((tx) => closePartyTables(tx, partyId));
  expect(await waiterLink(partyId, billId)).toBeNull();
});

it("makes the first link where no table code was ever printed", async () => {
  const { tableId, partyId, billId } = await eatingAt("Window");
  const link = (await waiterLink(partyId, billId))!;
  expect(await open(link)).toMatchObject({ billId });
  await scan(tableId);
  expect(await open(link)).toMatchObject({ billId });
  await replaceCode(tableId);
  expect(await open(link)).toEqual(dead);
});

it("a phone cannot open a bill that moved away before the code was shown", async () => {
  const { partyId, billId } = await eatingAt("Window");
  const away = await split(v, partyId, billId, [2]);
  const before = await opened((await waiterLink(partyId, billId))!);
  const terrace = await v.table("Terrace");
  await moveTo(terrace, partyId, away);
  expect(await resolve(before.pass, away)).toMatchObject({ tableId: terrace, movedAlone: true });
  const after = await opened((await waiterLink(partyId, billId))!);
  expect(await resolve(after.pass, away)).toMatchObject({ status: 400, field: "billId" });
});
