import { createStation } from "./kitchen.js";
import { routeProductTo } from "./testing/zone-offers.js";
import { ticketItemsWithBill } from "./testing/ticket-items-with-bill.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { kitchenStations, workingOrderLines } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { hashSessionToken, tillSessions } from "@waitron/identity";
import { decimal } from "@waitron/shared";
import type { DeviceKitchenScreen, KitchenAllergyBlock } from "@waitron/module";
import { ALLERGEN_NAMES } from "./i18n/kitchen-allergy.js";
import { mountTillApi } from "./till-api.js";
import { mountDeviceApi } from "./device-api.js";
import { createPairingMode } from "./pairing-mode.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { SESSION_COOKIE } from "./till-session.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { OPERATOR, inTx, seat, setupPartyVenue } from "./testing/party-venue.js";
import { readBillEditState } from "./bill-editing.js";
import { submitGroups } from "./order-group-submission.js";
import { VENUE_SERVICE } from "./modules.js";
import { boardItems } from "./testing/pass-board-probe.js";
import { noteSessionPerson } from "./testing/tab-person.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const original: Extract<KitchenAllergyBlock, { who: string }> = {
  who: "Window guest",
  allergens: { milk: {} },
  note: "Separate pan",
  clashes: {},
  labels: {
    en: { avoids: ["Milk"], clashes: [] },
    es: { avoids: [ALLERGEN_NAMES.milk.es], clashes: [] },
  },
};
const changed: Extract<KitchenAllergyBlock, { who: string }> = {
  ...original,
  who: "Guest corrected",
  note: "Separate tools",
};

async function fixture(release: "hold" | "fire" = "fire") {
  await seedPersons(suite.db, { id: OPERATOR, displayName: "Test operator", role: "staff" });
  const v = await setupPartyVenue(suite.db);
  const token = randomUUID();
  await v.db
    .update(tillSessions)
    .set({ tokenHash: hashSessionToken(token) })
    .where(eq(tillSessions.id, v.operator.sessionId));
  noteSessionPerson(token, v.operator.personId);
  const party = await seat(v, await v.table("Kitchen HTTP"));
  await inTx(v, async (tx) =>
    submitGroups(tx, v.cfg, party.partyId, {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
      operatorId: OPERATOR,
      expectedEdit: await readBillEditState(tx, party.tabId),
      groups: [{ release, lines: [{ menuItemId: v.item("Burger"), quantity: "1" }] }],
      allergy: {
        party: {
          answer: "allergies",
          guests: [{ who: original.who, allergens: original.allergens, note: original.note }],
        },
        ticks: [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 0 }, guestIndex: 0 }],
      },
    }),
  );
  const [ticket] = await ticketItemsWithBill(v.db).where(
    eq(workingOrderLines.workingOrderId, party.tabId),
  );
  const [station] = await v.db
    .select()
    .from(kitchenStations)
    .where(eq(kitchenStations.id, ticket!.stationId));
  const enrol = async (kind: DeviceKitchenScreen["kind"]) => {
    const [profile] = await seedDeviceProfiles(v.db, {
      name: `${kind} profile`,
      formFactor: "kds",
      capabilities: [],
    });
    const device = await enrolDeviceForTest(v.db, v.cfg, {
      name: `${kind} screen`,
      profileId: profile!.id,
      kitchenScreen: { kind, stationIds: release === "hold" ? [station!.id] : null, zoneIds: null },
    });
    return `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
  };
  const cookies = {
    station: await enrol("station"),
    pass: await enrol("pass"),
    monitor: await enrol("pass_monitor"),
  };
  const app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: v.db,
      cfg: v.cfg,
      backend: v.backend,
      clock: v.clock,
      venueLocale: "en-GB",
      secureCookies: false,
    },
    () => {},
  );
  mountDeviceApi(
    app,
    { db: v.db, cfg: v.cfg, secureCookies: false, pairingMode: createPairingMode() },
    () => {},
  );
  return {
    v,
    party,
    ticket: ticket!,
    station: station!,
    app,
    cookies,
    sessionCookie: `${SESSION_COOKIE}=${token}`,
  };
}

describe("A669 reads HTTP", () => {
  it("device boards carry only their tables' held answers", async () => {
    const { v, app, cookies } = await fixture("hold");
    const other = await seat(v, await v.table("Outside"));
    await inTx(v, async (tx) => {
      const station = await createStation(tx, { name: "Other cook" });
      await routeProductTo(tx, v.productId("Burger"), station.id);
      await submitGroups(tx, v.cfg, other.partyId, {
        submissionId: randomUUID(),
        expectedPartyRevision: other.revision,
        operatorId: OPERATOR,
        expectedEdit: await readBillEditState(tx, other.tabId),
        groups: [{ release: "hold", lines: [{ menuItemId: v.item("Burger"), quantity: "1" }] }],
        allergy: {
          party: {
            answer: "allergies",
            guests: [{ who: "Outside guest", note: "Outside note", allergens: { eggs: {} } }],
          },
          ticks: [{ line: { kind: "submitted", groupIndex: 0, lineIndex: 0 }, guestIndex: 0 }],
        },
      });
    });
    for (const [route, cookie] of [
      ["station-screen", cookies.station],
      ["pass-board", cookies.pass],
      ["pass-monitor-board", cookies.monitor],
    ] as const) {
      const response = await app.request("/api/device/" + route, { headers: { cookie } });
      expect(response.status).toBe(200);
      const data = await response.json();
      expect(JSON.stringify(data)).not.toContain("Outside guest");
      const cards = route === "station-screen" ? data.stations[0].queue : data.board.held;
      expect(cards).toMatchObject([
        { heldAllergies: [{ who: original.who, allergens: original.allergens }] },
      ]);
    }
  });

  it("carries the original through signed-in station/expo and all device boards", async () => {
    const f = await fixture();
    await inTx(f.v, (tx) => VENUE_SERVICE.setTicketAllergyCurrent(tx, f.ticket.id, changed));
    const read = async (path: string, cookie: string) => {
      const response = await f.app.request(path, { headers: { cookie } });
      expect(response.status).toBe(200);
      return response.json();
    };
    const queue = await read(`/api/stations/${f.station.id}/queue`, f.sessionCookie);
    expect(queue.items[0].items[0].allergy).toEqual(original);
    const expo = await read("/api/expo/board", f.sessionCookie);
    expect(boardItems(expo.board).map((item) => item.allergy)).toEqual([original]);
    const station = await read("/api/device/station-screen", f.cookies.station);
    expect(
      station.stations.find((s: { id: string }) => s.id === f.station.id).queue[0].items[0].allergy,
    ).toEqual(original);
    for (const [path, cookie] of [
      ["/api/device/pass-board", f.cookies.pass],
      ["/api/device/pass-monitor-board", f.cookies.monitor],
    ]) {
      const answer = await read(path!, cookie!);
      expect(boardItems(answer.board, { inView: true }).map((item) => item.allergy)).toEqual([
        original,
      ]);
    }
  });

  it("keeps correction payloads separate from the original and existing order-note notices", async () => {
    const f = await fixture();
    await inTx(f.v, async (tx) => {
      const items = [
        {
          workingOrderLineId: f.ticket.workingOrderLineId,
          stationId: f.station.id,
          quantity: decimal("1"),
          wasStarted: false,
        },
      ];
      await VENUE_SERVICE.recordKitchenNotices(tx, f.party.tabId, items, "allergy_changed", {
        allergyBlock: changed,
      });
      await VENUE_SERVICE.recordKitchenNotices(tx, f.party.tabId, items, "allergy_removed", {
        allergyBlock: null,
      });
      await VENUE_SERVICE.recordKitchenNotices(tx, f.party.tabId, items, "changed", {
        orderNoteChange: { before: null, after: "Whole order note" },
      });
    });
    const response = await f.app.request(`/api/stations/${f.station.id}/queue`, {
      headers: { cookie: f.sessionCookie },
    });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.items[0].items[0].allergy).toEqual(original);
    expect(
      result.notices.map(
        (notice: {
          kind: string;
          allergyBlock?: KitchenAllergyBlock | null;
          orderNoteChange?: unknown;
        }) => ({
          kind: notice.kind,
          allergyBlock: notice.allergyBlock,
          orderNoteChange: notice.orderNoteChange,
        }),
      ),
    ).toEqual([
      { kind: "allergy_changed", allergyBlock: changed, orderNoteChange: undefined },
      { kind: "allergy_removed", allergyBlock: null, orderNoteChange: undefined },
      {
        kind: "changed",
        allergyBlock: undefined,
        orderNoteChange: { before: null, after: "Whole order note" },
      },
    ]);
  });
});
