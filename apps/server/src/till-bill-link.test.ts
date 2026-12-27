import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { beforeEach, expect, it, vi } from "vitest";
import { floorZones } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashPin, loginWithPin } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";

import { openBillLink } from "./guest-visit.js";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { deviceCookieForTest } from "./testing/enrol.js";
import {
  inTx,
  orderForParty,
  pay,
  seat,
  setupPartyVenue,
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
  app = new Hono();
  const deviceId = await seedSessionDevice(v.db);
  device = await deviceCookieForTest(v.db, deviceId);
  const signedIn = await inTx(v, async (tx) => {
    const person = { displayName: "Anna", pinHash: hashPin("5555"), role: "staff" } as const;
    const [anna] = await seedPersons(tx, person);
    return loginWithPin(tx, { deviceId, personId: anna!.id, pin: "5555" });
  });
  session = `${SESSION_COOKIE}=${signedIn.token}`;
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: v.db,
      backend: v.backend,
      clock: v.clock,
      cfg: v.cfg,
      guestRing: ring,
      customerMenuOrigin: publicOrigin,
      secureCookies: false,
      venueLocale: v.cfg.locale,
    },
    log,
  );
});

const orderingIs = (zoneId: string, tableOrdering: "off" | "once_seated" | "on_their_own") =>
  v.db.update(floorZones).set({ tableOrdering }).where(eq(floorZones.id, zoneId));

async function eating() {
  await orderingIs(v.tables.zoneId, "on_their_own");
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
  await orderingIs(v.tables.zoneId, "on_their_own");
  publicOrigin.mockResolvedValue(undefined);
  await refuses();
  publicOrigin.mockRejectedValue(new Error("unreadable"));
  await refuses();
  publicOrigin.mockImplementation(publicSite);
  expect((await ask(partyId, billId)).status).toBe(200);
});

it("gives a link that opens once a paid bill is reopened", async () => {
  const { partyId, billId } = await eating();
  await pay(v, billId, "12.00");
  expect(await (await ask(partyId, billId)).json()).toEqual(refused);
  const reopened = await app.request(`/api/working-orders/${billId}/reopen`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: `${session}; ${device}` },
    body: JSON.stringify({
      expectedRevision: await inTx(v, (tx) => readOrderRevision(tx, billId)),
    }),
  });
  expect(reopened.status, await reopened.text()).toBe(200);
  const answer = await ask(partyId, billId);
  expect(answer.status).toBe(200);
  const link = ((await answer.json()) as { url: string }).url.split("/").at(-1)!;
  const now = v.clock.now().instant.getTime();
  expect(await inTx(v, (tx) => openBillLink(tx, ring, link, now))).toMatchObject({ billId });
});

it("refuses without a sign-in", async () => {
  const { partyId, billId } = await eating();
  const answer = await ask(partyId, billId, device);
  expect(answer.status).toBe(401);
  expect(await answer.json()).toMatchObject({ error: { code: "session.required" } });
});

it("marks a room only while its table ordering is on and the restaurant has its online address", async () => {
  const { zoneId } = v.tables;
  expect(await rooms()).toEqual([]);
  for (const mode of ["once_seated", "on_their_own"] as const) {
    await orderingIs(zoneId, mode);
    expect(await rooms()).toMatchObject([{ id: zoneId, showsBillCodes: true }]);
  }
  publicOrigin.mockResolvedValue(undefined);
  expect(await rooms()).toEqual([]);
  publicOrigin.mockImplementation(publicSite);
  await orderingIs(zoneId, "off");
  expect(await rooms()).toEqual([]);
});

it("lists the rooms when the address file cannot be read", async () => {
  await orderingIs(v.tables.zoneId, "on_their_own");
  publicOrigin.mockRejectedValue(new Error("unreadable"));
  expect(await rooms()).toEqual([]);
});
