import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { floorLabelSuffix } from "./testing/floor-label.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  devices,
  deviceProfiles,
  floorZones,
  kitchenStations,
  ticketItems,
  units,
  workingOrderLines,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { loginWithPin, persons } from "@waitron/identity";
import { assignProductUnit } from "@waitron/menu";
import type { DeviceKitchenScreen } from "@waitron/module";
import { createServiceZone } from "@waitron/venue-service";
import type { PassBoard, PassCard } from "./pass-card.js";
import { offerProducts, routeProductTo } from "./testing/zone-offers.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { mountTillApi } from "./till-api.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { SESSION_COOKIE } from "./till-session.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { createStation } from "./kitchen.js";
import { createOpenOrder } from "./working-order-open.js";
import { fireableLineColumns, fireLines } from "./working-order-kitchen-fire.js";
import {
  OPERATOR,
  inTx,
  orderForParty,
  seat,
  seatWithNoAllergies,
  setupPartyVenue,
  type PartyVenue,
} from "./testing/party-venue.js";
import { advanceTicketItem } from "./working-order-kitchen-service.js";
import { republishMenus } from "./testing/publish-menu.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { VENUE_SERVICE } from "./modules.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
const log = () => {};

/**
 * A Grill burger at a table in the tables zone ("Inside"), a Bar wine at a table in a second zone
 * ("Terrace"), and a fired counter order's water at no table; a till with no pass screen whose
 * profile has no capabilities at all.
 */
async function fixture(
  screen?: (v: PartyVenue, grill: string, bar: string) => DeviceKitchenScreen,
) {
  const v = await setupPartyVenue(suite.db);
  const { grill, bar, terraceWine } = await inTx(v, async (tx) => {
    const grill = (await createStation(tx, { name: "Grill" })).id;
    const bar = (await createStation(tx, { name: "Bar" })).id;
    await routeProductTo(tx, v.productId("Burger"), grill);
    await routeProductTo(tx, v.productId("Red wine bottle"), bar);
    const [policy] = await tx
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, v.tables.zoneId));
    const terrace = await createServiceZone(tx, {
      name: "Terrace",
      departmentId: policy!.departmentId,
    });
    const offers = await offerProducts(tx, {
      zone: { zoneId: terrace.id },
      orderStart: "table",
    });
    return { grill, bar, terraceWine: { zoneId: terrace.id, offers } };
  });
  const kitchenScreen = screen?.(v, grill, bar);
  const capabilities = kitchenScreen
    ? [kitchenScreen.kind === "station" ? "show-station" : "show-expo"]
    : [];
  const [profile] = await inTx(v, (tx) =>
    seedDeviceProfiles(tx, { name: "Plain till", formFactor: "pos", capabilities }),
  );
  const joined = await enrolDeviceForTest(suite.db, v.cfg, {
    name: "Till",
    profileId: profile!.id,
    kitchenScreen,
  });
  const deviceCookie = `${DEVICE_COOKIE}=${joined.deviceId}.${joined.token}`;
  const [person] = await inTx(v, (tx) =>
    tx.select({ id: persons.id }).from(persons).where(eq(persons.email, "owner@example.test")),
  );
  const session = await inTx(v, (tx) =>
    loginWithPin(tx, { deviceId: joined.deviceId, personId: person!.id, pin: "1234" }),
  );
  const app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      cfg: v.cfg,
      backend: v.backend,
      clock: v.clock,
      secureCookies: false,
      venueLocale: "es-ES",
    },
    log,
  );
  return {
    v,
    app,
    grill,
    bar,
    terraceWine,
    deviceCookie,
    deviceId: joined.deviceId,
    profileId: profile!.id,
    signedIn: `${deviceCookie}; ${SESSION_COOKIE}=${session.token}`,
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function itemsOf(f: Fixture, workingOrderId: string): Promise<string[]> {
  const rows = await inTx(f.v, (tx) =>
    tx
      .select({ id: ticketItems.id })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, workingOrderId)),
  );
  return rows.map((row) => row.id);
}

/** Every dish of the three orders, each fired. */
async function threeOrders(f: Fixture, burgers = ["Burger"]) {
  const inside = await seat(f.v, await f.v.table(`Inside ${floorLabelSuffix().padStart(4, "0")}`));
  await orderForParty(f.v, inside.partyId, burgers, inside.tabId);
  const terrace = await seat(
    f.v,
    await f.v.table(`Terrace ${floorLabelSuffix().padStart(4, "0")}`, f.terraceWine.zoneId),
  );
  await inTx(f.v, async (tx) => {
    await VENUE_SERVICE.writePartyAllergy(
      tx,
      terrace.partyId,
      { answer: "none", guests: [] },
      OPERATOR,
    );
    await placeGroups(tx, f.v.cfg, terrace.partyId, {
      groups: [
        {
          lines: [
            {
              menuItemId: f.terraceWine.offers.offerFor(f.v.productId("Red wine bottle")),
              quantity: "1",
            },
          ],
          release: "fire",
        },
      ],
      operatorId: OPERATOR,
    });
  });
  const counterId = randomUUID();
  await inTx(f.v, async (tx) => {
    await createOpenOrder(
      tx,
      f.v.cfg,
      counterId,
      f.v.counter.toOfferLines([{ productId: f.v.productId("Water"), quantity: "1" }]),
      null,
      { zoneId: f.v.counter.zoneId },
    );
    const lines = await tx
      .select(fireableLineColumns)
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, counterId));
    await fireLines(tx, f.v.cfg, counterId, lines);
  });
  return {
    burger: await itemsOf(f, inside.tabId),
    wine: await itemsOf(f, terrace.tabId),
    counter: await itemsOf(f, counterId),
  };
}

const cardsOf = (board: PassBoard): PassCard[] => [
  ...board.held,
  ...board.toFire,
  ...board.inProgress,
  ...board.ready,
];

async function read(f: Fixture, cookie: string) {
  return f.app.request("/api/expo/board", { headers: { cookie } });
}

describe("A773 pass board: all stations", () => {
  it("answers a signed-in till with no pass screen every station's and zone's cards, with nothing to release", async () => {
    const f = await fixture();
    const placed = await threeOrders(f);
    expect([placed.burger, placed.wine, placed.counter].map((ids) => ids.length)).toEqual([
      1, 1, 1,
    ]);
    const response = await read(f, f.signedIn);
    expect(response.status).toBe(200);
    const { board } = (await response.json()) as { board: PassBoard };
    const cards = cardsOf(board);
    const itemIds = cards.flatMap((card) => card.items.map((item) => item.id)).sort();
    expect(itemIds).toEqual([...placed.burger, ...placed.wine, ...placed.counter].sort());
    for (const card of cards) {
      expect(card.releaseTicketItemIds).toEqual([]);
      expect(card.releaseContext).toBeNull();
    }
  });

  it("needs a signed-in session, and nothing else: a till without show-expo still reads it", async () => {
    const f = await fixture();
    await threeOrders(f);
    const anonymous = await read(f, f.deviceCookie);
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({ error: { code: "session.required" } });
    expect((await read(f, f.signedIn)).status).toBe(200);
  });

  it("answers 404 at the retired /api/expo/queue, signed in or not", async () => {
    const f = await fixture();
    for (const cookie of [f.signedIn, f.deviceCookie]) {
      const answer = await f.app.request("/api/expo/queue", { headers: { cookie } });
      expect(answer.status).toBe(404);
    }
  });

  it("lists a To fire card while Grill waits, with no Fire to offer", async () => {
    const f = await fixture();
    await inTx(f.v, (tx) => setStationsWaitForPass(tx, true, [f.grill]));
    const placed = await threeOrders(f);
    const response = await read(f, f.signedIn);
    expect(response.status).toBe(200);
    const { board } = (await response.json()) as { board: PassBoard };
    const toFire = board.toFire.filter((card) =>
      card.items.some((item) => placed.burger.includes(item.id)),
    );
    expect(toFire).toHaveLength(1);
    expect(toFire[0]!.releaseTicketItemIds).toEqual([]);
    expect(toFire[0]!.releaseContext).toBeNull();
  });
});

describe("till kitchen-entry counts", () => {
  const counts = (f: Fixture, cookie = f.signedIn) =>
    f.app.request("/api/kitchen/entry-counts", { headers: { cookie } });
  const hideKitchen = (f: Fixture) =>
    f.v.db
      .update(deviceProfiles)
      .set({ capabilities: [] })
      .where(eq(deviceProfiles.id, f.profileId));

  it.each(["pass", "pass_monitor"] as const)(
    "counts dishes on ready cards within the %s screen's zones without stamping activity",
    async (kind) => {
      const f = await fixture((v, grill, bar) => ({
        kind,
        stationIds: [grill, bar],
        zoneIds: [v.tables.zoneId],
      }));
      await inTx(f.v, async (tx) => {
        const pantry = await createStation(tx, { name: "Pantry" });
        await routeProductTo(tx, f.v.productId("Paella"), pantry.id);
      });
      const { burger, wine } = await threeOrders(f, ["Burger", "Burger", "Burger", "Paella"]);
      const waiting = await seat(f.v, await f.v.table("Waiting"));
      await orderForParty(f.v, waiting.partyId, ["Burger"], waiting.tabId);
      await inTx(f.v, async (tx) => {
        for (const id of [...burger, ...wine]) {
          await advanceTicketItem(tx, id, "preparing");
          await advanceTicketItem(tx, id, "ready");
        }
      });
      const old = "2024-01-01T00:00:00.000Z";
      const device = eq(devices.id, f.deviceId);
      await f.v.db.update(devices).set({ lastSeenAt: old }).where(device);
      const response = await counts(f);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ [kind]: 3000 });
      const [row] = await f.v.db.select({ seen: devices.lastSeenAt }).from(devices).where(device);
      expect(row?.seen).toBe(old);
      const unproven = await counts(f, f.signedIn.split("; ")[1]!);
      expect(unproven.status).toBe(401);
      expect(await unproven.json()).toMatchObject({ error: { code: "device.unauthorized" } });
      await hideKitchen(f);
      expect(await (await counts(f)).json()).toEqual({});
    },
  );

  it("counts sent waiting and preparing dishes only at the stations offered in the chooser", async () => {
    const f = await fixture((_v, grill, bar) => ({
      kind: "station",
      stationIds: [grill, bar],
      zoneIds: null,
    }));
    const { v, grill, bar } = f;
    const { burger } = await threeOrders(f, ["Burger", "Burger", "Burger"]);
    await inTx(v, async (tx) => {
      const [gram] = await tx
        .insert(units)
        .values({
          staffName: "Gram",
          staffAbbreviation: "g",
          name: { en: "Gram" },
          abbreviation: { en: "g" },
          hardwareUnit: "g",
          precision: 0,
        })
        .returning();
      await assignProductUnit(tx, v.productId("Flan"), gram!.id);
      await republishMenus(tx);
      await routeProductTo(tx, v.productId("Flan"), grill);
      await advanceTicketItem(tx, burger[0]!, "preparing");
      await advanceTicketItem(tx, burger[1]!, "preparing");
      await advanceTicketItem(tx, burger[1]!, "ready");
      await tx.update(kitchenStations).set({ active: false }).where(eq(kitchenStations.id, bar));
    });
    const { partyId } = await seatWithNoAllergies(v, await v.table("Desserts"));
    await inTx(v, (tx) =>
      placeGroups(tx, v.cfg, partyId, {
        operatorId: OPERATOR,
        groups: [
          { lines: [{ menuItemId: v.item("Flan"), quantity: "150" }], release: "fire" },
          { lines: [{ menuItemId: v.item("Burger"), quantity: "4" }], release: "hold" },
        ],
      }),
    );
    const allergies = vi.spyOn(VENUE_SERVICE, "readTicketAllergies");
    try {
      const response = await counts(f);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ [grill]: 3000 });
      expect(allergies).not.toHaveBeenCalled();
    } finally {
      allergies.mockRestore();
    }
    await inTx(v, async (tx) => {
      const [dish] = await tx
        .update(ticketItems)
        .set({ quantity: 3000 })
        .where(eq(ticketItems.id, burger[0]!))
        .returning({ lineId: ticketItems.workingOrderLineId });
      await tx
        .update(workingOrderLines)
        .set({ quantity: 3000, servedQuantity: 1000, soldInEach: true, unitName: { en: "Each" } })
        .where(eq(workingOrderLines.id, dish!.lineId));
    });
    expect(await (await counts(f)).json()).toEqual({ [grill]: 4000 });
    await hideKitchen(f);
    expect(await (await counts(f)).json()).toEqual({});
  });
});
