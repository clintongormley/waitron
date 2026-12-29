import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { departments, floorZones } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";

import { openBillLink, openVisit, resolveVisit, tableCodes } from "./guest-visit.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import {
  departmentOf,
  inTx,
  orderForParty,
  pay,
  seat,
  setupPartyVenue,
  split,
  type PartyVenue,
} from "./testing/party-venue.js";
import { seedSessionDevice } from "./testing/session-device.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
const refused = { error: { code: "management.request_invalid", params: { field: "billId" } } };
const publicSite = async () => "https://guest.example";
const publicOrigin = vi.fn<() => Promise<string | undefined>>();
const log = vi.fn();
let v: PartyVenue;
let app: Hono;
let device: string;
let session: string;

beforeEach(async () => {
  v = await setupPartyVenue(suite.db);
  publicOrigin.mockImplementation(publicSite);
  log.mockClear();
  const deviceId = await seedSessionDevice(v.db);
  device = await deviceCookieForTest(v.db, deviceId);
  const signedIn = await inTx(v, async (tx) => {
    const person = { displayName: "Anna", pinHash: hashPin("5555"), role: "staff" } as const;
    const [anna] = await seedPersons(tx, person);
    return loginWithPin(tx, { deviceId, personId: anna!.id, pin: "5555" });
  });
  session = `${SESSION_COOKIE}=${signedIn.token}`;
  mountTill();
});

function mountTill(box: { takesOnlinePayments?: boolean } = {}) {
  app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: v.db,
      backend: v.backend,
      clock: v.clock,
      cfg: v.cfg,
      guestRing: ring,
      invoiceEmailAvailable: async () => true,
      customerMenuOrigin: publicOrigin,
      secureCookies: false,
      venueLocale: v.cfg.locale,
      ...box,
    },
    log,
  );
}

const orderingIs = (zoneId: string, tableOrdering: "off" | "on") =>
  v.db.update(floorZones).set({ tableOrdering }).where(eq(floorZones.id, zoneId));

async function eating() {
  await orderingIs(v.tables.zoneId, "on");
  const { partyId, tabId: billId } = await seat(v, await v.table("Window"));
  await orderForParty(v, partyId, ["Burger"], billId);
  return { partyId, billId };
}
const ask = (partyId: string, billId: string, cookie = `${session}; ${device}`) =>
  app.request(`http://box.local/api/parties/${partyId}/bills/${billId}/link`, {
    method: "POST",
    headers: { cookie },
  });

async function rooms() {
  const answer = await app.request("/api/zones", { headers: { cookie: session } });
  expect(answer.status, await answer.clone().text()).toBe(200);
  const zones = (await answer.json()) as { id: string; showsBillCodes?: boolean }[];
  expect(zones.map((zone) => zone.id)).toContain(v.tables.zoneId);
  return zones.filter((zone) => "showsBillCodes" in zone);
}

it("gives the public link, not the box's own address", async () => {
  const { partyId, billId } = await eating();
  const answer = await ask(partyId, billId);
  expect(answer.status).toBe(200);
  expect(answer.headers.get("cache-control")).toBe("no-store");
  const body = (await answer.json()) as { url: string };
  expect(Object.keys(body)).toEqual(["url"]);
  const [, link] = /^https:\/\/guest\.example\/_order\/o\/([^/]+)$/.exec(body.url)!;
  const now = v.clock.now().instant.getTime();
  expect(await inTx(v, (tx) => openBillLink(tx, ring, link!, now))).toMatchObject({ billId });
  expect(JSON.stringify(log.mock.calls)).not.toContain(link);
});

it("refuses with one answer, never kept, whatever stops the link", async () => {
  const { partyId, billId } = await eating();
  const other = await seat(v, await v.table("Terrace"));
  const refuses = async (bill = billId) => {
    const answer = await ask(partyId, bill);
    expect(answer.status).toBe(400);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(await answer.json()).toEqual(refused);
  };
  await refuses(other.tabId);
  await refuses("made-up");
  await orderingIs(v.tables.zoneId, "off");
  await refuses();
  await orderingIs(v.tables.zoneId, "on");
  publicOrigin.mockResolvedValue(undefined);
  await refuses();
  publicOrigin.mockRejectedValue(new Error("unreadable"));
  await refuses();
  publicOrigin.mockImplementation(publicSite);
  expect((await ask(partyId, billId)).status).toBe(200);
});

it("gives a link that opens once a paid bill is reopened, and keeps it on that phone once closed again", async () => {
  const { partyId, billId } = await eating();
  await orderForParty(v, partyId, ["Burger"], billId);
  await pay(v, await split(v, partyId, billId, [2]), "12.00");
  await pay(v, billId, "12.00");
  expect(await (await ask(partyId, billId)).json()).toEqual(refused);
  const staff = async (action: string, how?: string) => {
    const expectedRevision = await inTx(v, (tx) => readOrderRevision(tx, billId));
    const answer = await app.request(`/api/working-orders/${billId}/${action}`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${session}; ${device}` },
      body: JSON.stringify({ expectedRevision, how }),
    });
    expect(answer.status, await answer.text()).toBe(200);
  };
  await staff("reopen");
  const answer = await ask(partyId, billId);
  expect(answer.status).toBe(200);
  const link = ((await answer.json()) as { url: string }).url.split("/").at(-1)!;
  const now = v.clock.now().instant.getTime();
  const guest = await inTx(v, (tx) => openBillLink(tx, ring, link, now));
  if ("error" in guest) throw new Error(guest.error);
  await staff("close-reopened", "unchanged");
  const kept = await inTx(v, (tx) => resolveVisit(tx, ring, guest.pass, now, guest.billId));
  expect(kept).toMatchObject({ billId, bills: [{ billId, paid: true }] });
  const later = now + 60_000;
  const [code] = (await inTx(v, (tx) => tableCodes(tx, ring, false))).values();
  const fresh = await inTx(v, (tx) => openVisit(tx, ring, code!, later));
  if ("error" in fresh) throw new Error(fresh.error);
  const seen = await inTx(v, (tx) => resolveVisit(tx, ring, fresh.pass, later));
  expect(seen).toMatchObject({ bills: [] });
});

it("refuses without a sign-in", async () => {
  const { partyId, billId } = await eating();
  const answer = await ask(partyId, billId, device);
  expect(answer.status).toBe(401);
  expect(await answer.json()).toMatchObject({ error: { code: "session.required" } });
});

it("withholds the bill code when a pay-first room can only show the menu", async () => {
  const { partyId, billId } = await eating();
  await v.db
    .update(floorZones)
    .set({ tablePayFirst: true })
    .where(eq(floorZones.id, v.tables.zoneId));
  expect.soft(await rooms()).toEqual([]);
  expect(await (await ask(partyId, billId)).json()).toEqual(refused);
  await setPhonePaymentForTest(v.db, true, ring);
  expect(await rooms()).toMatchObject([{ id: v.tables.zoneId, showsBillCodes: true }]);
  expect((await ask(partyId, billId)).status).toBe(200);
  mountTill({ takesOnlinePayments: false });
  expect.soft(await rooms()).toEqual([]);
  expect(await (await ask(partyId, billId)).json()).toEqual(refused);
  mountTill();
  await v.db
    .update(floorZones)
    .set({ phonePayment: false })
    .where(eq(floorZones.id, v.tables.zoneId));
  expect(await rooms()).toEqual([]);
  expect(await (await ask(partyId, billId)).json()).toEqual(refused);
});

it("offers bill codes and issues links for rooms inheriting department ordering", async () => {
  const { zoneId } = v.tables;
  const { partyId, tabId } = await seat(v, await v.table("Window"));
  await orderForParty(v, partyId, ["Burger"], tabId);
  expect(await (await ask(partyId, tabId)).json()).toEqual(refused);
  await v.db
    .update(departments)
    .set({ phoneOrders: true })
    .where(eq(departments.id, await departmentOf(v, zoneId)));
  expect(await rooms()).toContainEqual(
    expect.objectContaining({ id: zoneId, showsBillCodes: true }),
  );
  expect((await ask(partyId, tabId)).status).toBe(200);
});

it("marks a room only while its table ordering is on and the restaurant has its online address", async () => {
  const { zoneId } = v.tables;
  expect(await rooms()).toEqual([]);
  await orderingIs(zoneId, "on");
  expect(await rooms()).toMatchObject([{ id: zoneId, showsBillCodes: true }]);
  publicOrigin.mockResolvedValue(undefined);
  expect(await rooms()).toEqual([]);
  publicOrigin.mockImplementation(publicSite);
  await orderingIs(zoneId, "off");
  expect(await rooms()).toEqual([]);
});

it("lists the rooms when the address file cannot be read", async () => {
  await orderingIs(v.tables.zoneId, "on");
  publicOrigin.mockRejectedValue(new Error("unreadable"));
  expect(await rooms()).toEqual([]);
});
