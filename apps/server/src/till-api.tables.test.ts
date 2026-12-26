import { seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import type { TradingContext } from "./trading-context.js";
import { floorLabelSuffix } from "./testing/floor-label.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { observedOrderWriteBody } from "./testing/order-writer-fixture.js";
import { observedGroupSubmitBody, placeGroupedRound } from "./testing/group-submit-fixture.js";
import { createZone } from "./testing/service-zone.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { dayCutoverChanges, departments, readTaxpayer, withTransaction } from "@waitron/db";
import type { Database } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createDepartment, createServiceZone, setRoutingCell } from "@waitron/venue-service";
import { seedKitchenStation, seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { hashPin, loginWithPin } from "@waitron/identity";
import {
  assignMenuToVenue,
  createMenu,
  createCategory,
  createProduct,
  createUnit,
  updateUnit,
  setProductVariants,
} from "@waitron/menu";
import { jobOrigin, nodeId as brandNodeId } from "@waitron/shared";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import type { Logger, LogLevel } from "./logger.js";
import { mountTillApi } from "./till-api.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { seedLegacySellingUnits } from "./testing/seed-units.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import "./errors.js";
import { cancelItemRequest } from "./testing/cancel-line.js";
import { createTable } from "./testing/live-table.js";
import { setChangesAfterSending } from "./testing/changes-after-sending.js";
import { seedSessionDevice, sessionCookieForTest } from "./testing/session-device.js";

// The HTTP wiring of the table/tab routes: session guard, isUuid screens and STATUS mapping. The verbs
// are pinned in `tabs.filing.test.ts`, `move-merge.filing.test.ts` and packages/db's schema suites.
// The schema is the whole manifest: the tables here span modules that FK into core.
let cfg: TradingContext;
let anna: { id: string };
/** A supervisor, who holds Approve discounts, which a sent dish's cancel needs. */
let sara: { id: string };
// The one product seeded into the venue's menu, so a tab can open with a real line
// (`openTab`/`addTabRound` price it and the `check_locales` trigger demands its `es-ES` description
// key match the venue's `es-ES` locale).
let productId: string;
// The product's offer, and the table_tab zone offering it: a tab's table sits in that zone, and its
// lines name the offer.
let menuItemId: string;
let tablesZoneId: string;
// A second product routed to no preparation, so its line has no kitchen record.
let noPreparationMenuItemId: string;
// A real `floor_zones` row at the venue: a table's `zoneId` is a FK to `floor_zones`.
let seededZoneId: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    await seedLegacySellingUnits(db);
    // invoice_locales is `es-ES` (full-tag, fiscal). The product is authored under the BARE `es` key;
    // `priceOrderLines` re-keys its descriptions to the venue's `es-ES` before the tab
    // line-insert fires `check_locales`, which demands a line's `descriptions` keys equal the
    // venue's locales exactly.
    await seedVenue(db, {
      name: "Counter",
      invoiceLocales: ["es-ES"],
    });

    await seedKitchenStation(db, {});
    // `openTab`/`addTabRound` create a working_orders row whose `node_id` FK requires a real row.
    const nodeId = await seedNode(db);
    const [person] = await seedPersons(db, {
      displayName: "Anna",
      pinHash: hashPin("5555"),
      role: "staff",
    });
    anna = { id: person!.id };
    const [supervisor] = await seedPersons(db, {
      displayName: "Sarah",
      pinHash: hashPin("6666"),
      role: "supervisor",
    });
    sara = { id: supervisor!.id };
    // Through the menu verbs, so the active/assignment filters are real.
    const product = await withTransaction(db, async (tx) => {
      const cat = await createMenu(tx, { name: "Daily menu" });
      const drinksCategory = await createCategory(tx, { name: "Drinks" });
      const p = await createProduct(tx, {
        categoryId: drinksCategory.id,
        name: "Mineral water",
        pricingUnit: "each",
        unitPrice: "1.50",
      });
      const bread = await createProduct(tx, {
        categoryId: drinksCategory.id,
        name: "Bread",
        pricingUnit: "each",
        unitPrice: "1.00",
      });
      await assignMenuToVenue(tx, cat.id);
      return { id: p.id, breadId: bread.id };
    });
    productId = product.id;
    cfg = makeCfg(nodeId);
    const zone = await withTransaction(db, (tx) => createZone(tx, { name: "Terraza" }));
    seededZoneId = zone.id;
    const offers = await withTransaction(db, (tx) => offerProducts(tx, { zone: "tables" }));
    menuItemId = offers.offerFor(productId);
    tablesZoneId = offers.zoneId;
    noPreparationMenuItemId = offers.offerFor(product.breadId);
    await withTransaction(db, (tx) =>
      setRoutingCell(
        tx,
        { row: { kind: "product", productId: product.breadId }, zoneId: null },
        { kind: "no_preparation" },
      ),
    );
  },
});

function collect(
  lines: { level: LogLevel; event: string; fields: Record<string, unknown> }[],
): Logger {
  return (level, event, fields) => lines.push({ level, event, fields: fields ?? {} });
}

/** `seriesId` is unused by these routes (no fiscal write on the tab/table path), so it carries a fresh uuid. */
function makeCfg(nodeId: string): TradingContext {
  return {
    nodeId: brandNodeId(nodeId),
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
}

function systemClock(): TrustedClock {
  return {
    now: () => {
      const instant = new Date();
      return {
        instant,
        offsetMinutes: -instant.getTimezoneOffset(),
        confident: true,
        confidence: "anchored",
        anchorAgeSeconds: 0,
      };
    },
    anchor: () => {
      throw new Error("till-api.tables.test: anchor() is not used by the table/tab routes");
    },
    currentAnchor: () => null,
  };
}

function deps(db: Database): TillApiDeps {
  return {
    admission: testTradingAdmission(),
    db,
    // Never called by the table/tab routes — none files a fiscal doc under this suite's `prepay` cfg.
    backend: {} as FiscalBackend,
    clock: systemClock(),
    cfg,
    secureCookies: false,
    venueLocale: "es-ES",
  };
}

async function openSession(
  db: Database,
  who = { personId: anna.id, pin: "5555" },
): Promise<string> {
  const deviceId = await seedSessionDevice(db);
  const session = await withTransaction(db, async (tx) => {
    return loginWithPin(tx, { deviceId, ...who });
  });
  return session.token;
}

// One app + one logged-in session shared across the table/tab tests. The suite's venue file persists,
// so tables accumulate across tests — which is why every list assertion below is a membership check
// (`.toContainEqual` / `.find`), never an exact-list assertion that would depend on execution order.
let app: Hono;
let cookie: string;
let supervisorCookie: string;

beforeAll(async () => {
  app = new Hono();
  mountTillApi(app, deps(suite.db), collect([]));
  cookie = await sessionCookieForTest(suite.db, await openSession(suite.db));
  supervisorCookie = await sessionCookieForTest(
    suite.db,
    await openSession(suite.db, { personId: sara.id, pin: "6666" }),
  );
});

async function request(path: string, init: RequestInit = {}): Promise<Response> {
  if (typeof init.body === "string")
    init = {
      ...init,
      body: JSON.stringify(
        await observedOrderWriteBody(
          suite.db,
          init.method ?? "GET",
          path,
          await observedGroupSubmitBody(suite.db, path, JSON.parse(init.body) as unknown),
        ),
      ),
    };
  return app.request(path, {
    ...init,
    headers: { "content-type": "application/json", cookie, ...init.headers },
  });
}

/** Cancels `quantity` of line `lineNo`, all of it when absent, through Cancel item, as Sarah. */
async function cancel(tabId: string, lineNo: number, quantity?: string): Promise<Response> {
  const { path, body } = await cancelItemRequest(suite.db, tabId, lineNo, quantity);
  return request(path, {
    method: "POST",
    headers: { cookie: supervisorCookie },
    body: JSON.stringify(body),
  });
}

/** Seats table `id`; answers the party's tab and party. */
async function seat(id: string): Promise<{ tabId: string; partyId: string }> {
  const seated = await request(`/api/tables/${id}/seat`, {
    method: "POST",
    body: JSON.stringify({}),
  });
  expect(seated.status).toBe(200);
  return (await seated.json()) as { tabId: string; partyId: string };
}

/** The party's current revision, as the groups route reads it. */
async function partyRevision(partyId: string): Promise<number> {
  const { revision } = (await (await request(`/api/parties/${partyId}/groups`)).json()) as {
    revision: number;
  };
  return revision;
}

/** Sends `lines` to the party's tab as one group released now, at the party's current revision. */
async function sendRound(partyId: string, lines: unknown[]): Promise<Response> {
  const { revision } = (await (await request(`/api/parties/${partyId}/groups`)).json()) as {
    revision: number;
  };
  return request(`/api/parties/${partyId}/groups`, {
    method: "POST",
    body: JSON.stringify({
      submissionId: randomUUID(),
      expectedPartyRevision: revision,
      groups: [{ lines, release: "fire" }],
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    }),
  });
}

/** Seats table `id` and rings one line on its tab; returns the tab id. */
async function seatWithOneLine(id: string): Promise<string> {
  const { tabId, partyId } = await seat(id);
  const round = await sendRound(partyId, [{ menuItemId, quantity: "1" }]);
  expect(round.status).toBe(200);
  return tabId;
}

describe("table + tab routes", () => {
  it("a signed-in staff session's POST, PATCH and DELETE on /api/tables answer 404 and leave the table unchanged", async () => {
    const label = `K-${floorLabelSuffix().padStart(6, "0")}`;
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, { label, zoneId: seededZoneId }),
    );
    const row = () =>
      suite.db.all<{ label: string }>(sql`select label from dining_tables where id = ${id}`);
    const before = row();

    const answers = [
      await request("/api/tables", {
        method: "POST",
        body: JSON.stringify({ label: `${label}-new`, zoneId: seededZoneId }),
      }),
      await request(`/api/tables/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ label: `${label}-renamed`, capacity: 9 }),
      }),
      await request(`/api/tables/${id}`, { method: "DELETE" }),
    ];

    expect(answers.map((res) => res.status)).toEqual([404, 404, 404]);
    expect(row()).toEqual(before);
    expect(before).toEqual([{ label }]);
    expect(suite.db.all(sql`select id from dining_tables where label = ${`${label}-new`}`)).toEqual(
      [],
    );
  });

  it("a signed-in staff session's GET /api/tables answers 404; the till reads /api/tables/state", async () => {
    expect((await request("/api/tables/state")).status).toBe(200);
    expect((await request("/api/tables")).status).toBe(404);
  });

  it("GET /api/tables/state names each table by its short name, or by its full name when it has none", async () => {
    const label = `Short ${floorLabelSuffix().padStart(6, "0")}`;
    const [withShort, without] = await withTransaction(suite.db, async (tx) => [
      await createTable(tx, { label: `${label} a`, zoneId: seededZoneId, shortName: "Rt1" }),
      await createTable(tx, { label: `${label} b`, zoneId: seededZoneId }),
    ]);
    const state = (await (await request("/api/tables/state")).json()) as {
      id: string;
      shortName: string;
    }[];
    expect(state.find((t) => t.id === withShort!.id)?.shortName).toBe("Rt1");
    expect(state.find((t) => t.id === without!.id)?.shortName).toBe(`${label} b`);
  });

  it("POST /api/tables/:id/seat opens a tab; a second → 409 tab.already_open", async () => {
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, { label: "3", zoneId: tablesZoneId }),
    );
    const open = await request(`/api/tables/${id}/seat`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(open.status).toBe(200);
    const { tabId, partyId } = (await open.json()) as { tabId: string; partyId: string };
    expect(tabId).toBeDefined();
    const round = await sendRound(partyId, [{ menuItemId, quantity: "1" }]);
    expect(round.status).toBe(200);

    const again = await request(`/api/tables/${id}/seat`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: { code: "tab.already_open" } });
  });

  it("POST /api/tables/:id/seat with a malformed id → 404 table.not_found", async () => {
    const res = await request("/api/tables/not-a-uuid/seat", {
      method: "POST",
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "table.not_found" } });
  });

  it("POST /api/parties/:id/groups appends; Cancel item voids; GET /api/tables/state reflects it", async () => {
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, { label: "5", zoneId: tablesZoneId }),
    );
    const { tabId, partyId } = await seat(id);
    expect((await sendRound(partyId, [{ menuItemId, quantity: "1" }])).status).toBe(200);

    const round = await sendRound(partyId, [{ menuItemId, quantity: "1" }]);
    expect(round.status).toBe(200);
    expect(await round.json()).toEqual({
      tabId,
      revision: expect.any(Number),
      groups: [
        {
          id: expect.any(String),
          position: 2,
          displayNumber: 2,
          numberPartyId: partyId,
          courseIds: [],
          state: "fired",
          firedAt: expect.any(String),
          remindAt: null,
          lineIds: [expect.any(String)],
          summary: expect.any(String),
        },
      ],
    });

    const before = await partyRevision(partyId);
    const voided = await cancel(tabId, 1);
    expect(voided.status).toBe(200);
    expect((await voided.json()) as { revision: number }).toMatchObject({ revision: before + 1 });
    expect(await partyRevision(partyId)).toBe(before + 1);

    const state = (await (await request("/api/tables/state")).json()) as {
      id: string;
      state: string;
      tabLineCount?: number;
    }[];
    expect(state.find((t) => t.id === id)).toMatchObject({ state: "open-tab", tabLineCount: 1 });
  });

  it("a cancel of a quantity voids that part of the line, and refuses a quantity it cannot void", async () => {
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, {
        label: `V-${floorLabelSuffix().padStart(6, "0")}`,
        zoneId: tablesZoneId,
      }),
    );
    const { tabId, partyId } = await seat(id);
    await withTransaction(suite.db, (tx) =>
      placeGroupedRound(
        tx,
        { ...cfg, origin: jobOrigin("dashboard") },
        { partyId, tabId },
        { lines: [{ menuItemId, quantity: "3" }], release: "fire" },
        anna.id,
        { party: { answer: "none", guests: [] }, ticks: [] },
      ),
    );

    for (const quantity of ["0", "4", "abc"]) {
      const refused = await cancel(tabId, 1, quantity);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: {
          code: "adjustment.quantity_invalid",
          params: { workingOrderId: tabId, lineNo: 1, quantity },
        },
      });
    }

    const voided = await cancel(tabId, 1, "1");
    expect(voided.status).toBe(200);
    const { lines } = (await (await request(`/api/working-orders/${tabId}/lines`)).json()) as {
      lines: { quantity: string }[];
    };
    expect(lines.map((line) => line.quantity)).toEqual(["2.000"]);
  });

  it("GET /api/working-orders/:id/lines reads an open tab's lines with locked price + served state", async () => {
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, { label: "9", zoneId: tablesZoneId }),
    );
    const { tabId, partyId } = await seat(id);
    // One round of two lines, then serve line 1 (the two floor states the screen renders).
    await sendRound(partyId, [
      { menuItemId, quantity: "1" },
      { menuItemId, quantity: "2" },
    ]);
    const before = (await (await request(`/api/working-orders/${tabId}/lines`)).json()) as {
      lines: { id: string; lineNo: number }[];
    };
    const first = before.lines.find((line) => line.lineNo === 1);
    const served = await request(`/api/parties/${partyId}/served`, {
      method: "POST",
      body: JSON.stringify({
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(partyId),
        items: [{ lineId: first!.id, quantity: "1" }],
      }),
    });
    expect(served.status).toBe(200);

    const res = await request(`/api/working-orders/${tabId}/lines`);
    expect(res.status).toBe(200);
    const { lines, revision } = (await res.json()) as {
      lines: {
        lineNo: number;
        productId: string;
        quantity: string;
        unitPriceGross: string;
        servedAt: string | null;
      }[];
      revision: number;
    };
    // The tab's revision rides with its lines: the round counted one, and a served mark, which is
    // not a write to the bill, none.
    expect(revision).toBe(1);
    // The second dish ×2 is two portions, each its own line (A803).
    expect(lines).toHaveLength(3);
    // Seeded product is 1.50; the locked gross unit rides back verbatim, and the quantity at the
    // three places `thousandthsToDecimal` renders.
    expect(lines[0]).toMatchObject({
      lineNo: 1,
      productId,
      quantity: "1.000",
      unitPriceGross: "1.50",
    });
    expect(lines[0]!.servedAt).not.toBeNull();
    expect(lines[1]).toMatchObject({ lineNo: 2, quantity: "1.000", servedAt: null });
    expect(lines[2]).toMatchObject({ lineNo: 3, quantity: "1.000", servedAt: null });
  });

  it("reads the way each dish was sold after its unit switches from measures to portions", async () => {
    const { id, offer, unitId } = await withTransaction(suite.db, async (tx) => {
      const unit = await createUnit(
        tx,
        {
          staffName: "Millilitre",
          staffAbbreviation: "ml",
          name: {},
          abbreviation: { es: "ml" },
          precision: 0,
          measure: true,
        },
        "es-ES",
      );
      const category = await createCategory(tx, { name: "Measured drinks" });
      const juice = await createProduct(tx, {
        categoryId: category.id,
        name: "Orange juice",
        unitId: unit.id,
        unitPrice: "0.02",
      });
      const offers = await offerProducts(tx, {
        zone: { zoneId: tablesZoneId },
        orderStart: "table",
        productIds: [juice.id],
      });
      const table = await createTable(tx, { label: "Measured", zoneId: tablesZoneId });
      return { id: table.id, offer: offers.offerFor(juice.id), unitId: unit.id };
    });
    const { tabId, partyId } = await seat(id);
    expect(
      (
        await sendRound(partyId, [
          { menuItemId: offer, quantity: "250" },
          { menuItemId, quantity: "1" },
        ])
      ).status,
    ).toBe(200);
    await withTransaction(suite.db, (tx) =>
      updateUnit(tx, unitId, { measure: false, abbreviation: { es: "mL" } }, "es-ES"),
    );

    const response = await request(`/api/working-orders/${tabId}/lines`);
    expect(response.status).toBe(200);
    const { lines } = await response.json();
    expect(lines).toMatchObject([
      {
        quantity: "250.000",
        unitPrecision: 0,
        countsWholePortions: false,
        unitName: { es: "ml" },
      },
      { quantity: "1.000", unitPrecision: 0, countsWholePortions: true },
    ]);

    const orderResponse = await request(`/api/parties/${partyId}/current-orders`);
    expect(orderResponse.status).toBe(200);
    const { groups, ungrouped } = await orderResponse.json();
    expect([
      ...groups.flatMap((group: { rows: unknown[] }) => group.rows),
      ...ungrouped,
    ]).toContainEqual(
      expect.objectContaining({
        quantity: "250.000",
        countsWholePortions: false,
        unitName: { es: "ml" },
      }),
    );
  });

  it("the tab-lines read carries no venue switch", async () => {
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, {
        label: `C-${floorLabelSuffix().padStart(6, "0")}`,
        zoneId: tablesZoneId,
      }),
    );
    const tabId = await seatWithOneLine(id);
    const body = (await (await request(`/api/working-orders/${tabId}/lines`)).json()) as object;

    expect(body).not.toHaveProperty("editSentLines");
  });

  it("each tab line carries its own station's changes after sending, and a line with no kitchen work carries none", async () => {
    const grill = await seedKitchenStation(suite.db, {
      name: `Grill ${randomUUID().slice(0, 6)}`,
      isDefault: false,
    });
    const bar = await seedKitchenStation(suite.db, {
      name: `Bar ${randomUUID().slice(0, 6)}`,
      isDefault: false,
    });
    await withTransaction(suite.db, async (tx) => {
      await setChangesAfterSending(tx, "held", [grill]);
      await setChangesAfterSending(tx, "never", [bar]);
    });
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, {
        label: `K-${floorLabelSuffix().padStart(6, "0")}`,
        zoneId: tablesZoneId,
      }),
    );
    const { tabId, partyId } = await seat(id);
    const sent = await request(`/api/parties/${partyId}/groups`, {
      method: "POST",
      body: JSON.stringify({
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevision(partyId),
        groups: [
          {
            lines: [
              { menuItemId, quantity: "1", makeAt: grill },
              { menuItemId: noPreparationMenuItemId, quantity: "1" },
            ],
            release: "fire",
          },
          { lines: [{ menuItemId, quantity: "1", makeAt: bar }], release: "hold" },
        ],
        allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      }),
    });
    expect(sent.status).toBe(200);
    const read = async () =>
      (
        (await (await request(`/api/working-orders/${tabId}/lines`)).json()) as {
          lines: {
            stationId: string | null;
            firedAt: string | null;
            changesAfterSending: string | null;
          }[];
        }
      ).lines;

    const lines = await read();
    expect(lines).toHaveLength(3);
    const atGrill = lines.find((line) => line.stationId === grill);
    const atBar = lines.find((line) => line.stationId === bar);
    const unmade = lines.find((line) => line.stationId === null);
    expect(atGrill).toMatchObject({ changesAfterSending: "held" });
    expect(atGrill!.firedAt).not.toBeNull();
    expect(atBar).toMatchObject({ changesAfterSending: "never", firedAt: null });
    expect(unmade).toMatchObject({ changesAfterSending: null });

    await withTransaction(suite.db, (tx) => setChangesAfterSending(tx, "held-or-waiting", [grill]));
    const after = await read();
    expect(after.find((line) => line.stationId === grill)).toMatchObject({
      changesAfterSending: "held-or-waiting",
    });
    expect(after.find((line) => line.stationId === bar)).toMatchObject({
      changesAfterSending: "never",
    });
  });

  it("a malformed :id on the lines read route → 409 tab.not_open", async () => {
    const res = await request("/api/working-orders/not-a-uuid/lines");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "tab.not_open" } });
  });

  it("a malformed :id on the groups route → 409 party.not_open", async () => {
    const res = await request("/api/parties/not-a-uuid/groups", {
      method: "POST",
      body: JSON.stringify({ submissionId: "s", expectedPartyRevision: 0, groups: [] }),
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "party.not_open" } });
  });

  /** A tab on a fresh table with one line fired to the kitchen, and the revision a copy reads. */
  async function firedTab(): Promise<{ tabId: string; partyId: string; revision: number }> {
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, {
        label: `E-${floorLabelSuffix().padStart(6, "0")}`,
        zoneId: tablesZoneId,
      }),
    );
    const { tabId, partyId } = await seat(id);
    await sendRound(partyId, [{ menuItemId, quantity: "1" }]);
    const { revision } = (await (await request(`/api/working-orders/${tabId}/lines`)).json()) as {
      revision: number;
    };
    return { tabId, partyId, revision };
  }

  it("PUT .../lines/:lineNo changes one line made from the current copy, and answers 409 working_order.out_of_date for an older one", async () => {
    const { tabId, revision } = await firedTab();
    const edit = (body: object) =>
      request(`/api/working-orders/${tabId}/lines/1`, {
        method: "PUT",
        body: JSON.stringify({ ...body, portionLineNos: [] }),
      });

    const landed = await edit({ note: "sin gas", revision });
    expect(landed.status).toBe(200);
    const stale = await edit({ quantity: "2", revision });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: {
        code: "working_order.out_of_date",
        params: { workingOrderId: tabId, revision: revision + 1 },
      },
    });
    const { lines } = (await (await request(`/api/working-orders/${tabId}/lines`)).json()) as {
      lines: { quantity: string }[];
    };
    expect(lines.map((line) => line.quantity)).toEqual(["1.000"]);
  });

  it.each([{}, { revision: "1" }, { revision: -1 }, { revision: 1.5 }])(
    "PUT .../lines/:lineNo refuses a missing or malformed revision %j with 400 management.request_invalid",
    async (revision) => {
      const { tabId } = await firedTab();
      const res = await request(`/api/working-orders/${tabId}/lines/1`, {
        method: "PUT",
        body: JSON.stringify({ portionLineNos: [], note: "x", ...revision }),
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "revision" } },
      });
    },
  );

  it("PUT /api/working-orders/:id answers 409 working_order.out_of_date for a copy another save changed, and requires the revision", async () => {
    const { tabId, revision } = await firedTab();
    await request(`/api/working-orders/${tabId}/lines/1`, {
      method: "PUT",
      body: JSON.stringify({ portionLineNos: [], note: "first", revision }),
    });

    const res = await request(`/api/working-orders/${tabId}`, {
      method: "PUT",
      body: JSON.stringify({ dining: "eat_in", revision, lines: [{ menuItemId, quantity: "1" }] }),
    });

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "working_order.out_of_date" } });
    for (const revision of [{ revision: "2" }, {}]) {
      const malformed = await request(`/api/working-orders/${tabId}`, {
        method: "PUT",
        body: JSON.stringify({
          dining: "eat_in",
          ...revision,
          lines: [{ menuItemId, quantity: "1" }],
        }),
      });
      expect(malformed.status).toBe(400);
      expect(await malformed.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "revision" } },
      });
    }
  });

  it("both edit routes answer the order's revision after the write, the same one when the edit changes nothing", async () => {
    const { tabId, partyId, revision } = await firedTab();
    const lineEdit = (body: object) =>
      request(`/api/working-orders/${tabId}/lines/1`, {
        method: "PUT",
        body: JSON.stringify({ ...body, portionLineNos: [] }),
      });
    const party = await partyRevision(partyId);

    // The line edit also answers its party's revision, which a change moves on.
    const changed = await lineEdit({ note: "sin gas", revision });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toEqual({
      revision: revision + 1,
      party: { id: partyId, revision: party + 1 },
    });
    const unchanged = await lineEdit({ note: "sin gas", revision: revision + 1 });
    expect(await unchanged.json()).toEqual({
      revision: revision + 1,
      party: { id: partyId, revision: party + 1 },
    });
    expect(await partyRevision(partyId)).toBe(party + 1);

    const held = (await (await request(`/api/working-orders/${tabId}`)).json()) as {
      lines: { workingOrderLineId: string }[];
    };
    const save = (quantity: string, copy: number) =>
      request(`/api/working-orders/${tabId}`, {
        method: "PUT",
        body: JSON.stringify({
          dining: "eat_in",
          revision: copy,
          lines: [
            {
              workingOrderLineId: held.lines[0]!.workingOrderLineId,
              menuItemId,
              quantity,
              note: "sin gas",
            },
          ],
        }),
      });
    const sameOrder = await save("1", revision + 1);
    expect(sameOrder.status).toBe(200);
    expect(await sameOrder.json()).toEqual({ revision: revision + 1 });
    const moreOfIt = await save("2", revision + 1);
    expect(await moreOfIt.json()).toEqual({ revision: revision + 2 });
  });

  it("answers 409 order.payment_in_flight to a round, a line edit and a void while a card payment is in flight", async () => {
    const { tabId, partyId, revision } = await firedTab();
    await seedPendingCardPayment(suite.db, tabId);
    const refusals = [
      await sendRound(partyId, [{ menuItemId, quantity: "1" }]),
      await request(`/api/working-orders/${tabId}/lines/1`, {
        method: "PUT",
        body: JSON.stringify({ portionLineNos: [], quantity: "9", revision }),
      }),
      await cancel(tabId, 1),
    ];

    for (const res of refusals) {
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        error: { code: "order.payment_in_flight", params: { workingOrderId: tabId } },
      });
    }
  });

  it("REJECTS every new table/tab route with 401 session.required when no cookie is present", async () => {
    // A fresh app driven WITHOUT the session cookie: every route below answers 401 with the one code.
    const noAuth = new Hono();
    mountTillApi(noAuth, deps(suite.db), collect([]));
    const id = randomUUID();
    const json = { "content-type": "application/json" };
    const cases = [
      noAuth.request("/api/tables/state"),
      noAuth.request(`/api/tables/${id}/seat`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({}),
      }),
      noAuth.request(`/api/parties/${id}/groups`, {
        method: "POST",
        headers: json,
        body: JSON.stringify({ submissionId: "s", expectedPartyRevision: 0, groups: [] }),
      }),
      noAuth.request(`/api/working-orders/${id}/lines`),
      noAuth.request(`/api/working-orders/${id}/lines/1`, {
        method: "PUT",
        headers: json,
        body: JSON.stringify({ portionLineNos: [], note: "x", revision: 0 }),
      }),
    ];
    for (const res of await Promise.all(cases)) {
      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ error: { code: "session.required" } });
    }
  });
});

it.each(["PUT", "DELETE"])(
  "answers %s /api/tables/:id/placement 404 for a manager and leaves tables unchanged",
  async (method) => {
    await setBuiltInRoleForTest(suite.db, anna.id, "manager");
    try {
      const managerCookie = await sessionCookieForTest(suite.db, await openSession(suite.db));
      const { id } = await withTransaction(suite.db, (tx) =>
        createTable(tx, { label: `Retired ${randomUUID()}`, zoneId: seededZoneId }),
      );
      const rows = () =>
        suite.db.all(sql`
        select * from dining_tables order by id`);
      const before = rows();
      const response = await request(`/api/tables/${id}/placement`, {
        method,
        headers: { cookie: managerCookie },
        body: JSON.stringify({
          zoneId: seededZoneId,
          posX: 500,
          posY: 250,
          shape: "square",
          rotation: 15,
        }),
      });
      expect(response.status).toBe(404);
      expect(rows()).toEqual(before);
    } finally {
      await setBuiltInRoleForTest(suite.db, anna.id, "staff");
    }
  },
);

it("answers a table's state without the old columns", async () => {
  const { id } = await withTransaction(suite.db, (tx) =>
    createTable(tx, { label: `New shape ${randomUUID()}`, zoneId: seededZoneId }),
  );
  const response = await request("/api/tables/state");
  expect(response.status).toBe(200);
  const row = ((await response.json()) as Record<string, unknown>[]).find((t) => t.id === id)!;
  expect(row).toMatchObject({ id, zoneId: seededZoneId });
  for (const key of ["capacity", "active", "posX", "posY", "shape", "rotation"]) {
    expect(row).not.toHaveProperty(key);
  }
  expect(row.today).not.toBeNull();
});

describe("the lines read as the guest's bill shows it", () => {
  /** A table in a zone of a new department, its tab holding one round of `lines`. */
  async function billInDepartment(
    department: { tradingName: string; printTradingName: boolean },
    lines: (offers: ZoneOffers) => unknown[],
  ): Promise<string> {
    const suffix = randomUUID().slice(0, 8);
    const zone = await withTransaction(suite.db, async (tx) => {
      const created = await createDepartment(tx, {
        name: `Guest bill ${suffix}`,
        tradingName: department.tradingName,
        orderStart: "table",
      });
      await tx
        .update(departments)
        .set({ printTradingName: department.printTradingName })
        .where(eq(departments.id, created.id));
      return createServiceZone(tx, { name: `Guest zone ${suffix}`, departmentId: created.id });
    });
    const offers = await withTransaction(suite.db, (tx) =>
      offerProducts(tx, {
        zone: { zoneId: zone.id },
        orderStart: "table",
        productIds: [productId],
      }),
    );
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, { label: `G-${suffix}`, zoneId: zone.id }),
    );
    const { tabId, partyId } = await seat(id);
    expect((await sendRound(partyId, lines(offers))).status).toBe(200);
    return tabId;
  }

  async function readLines(tabId: string) {
    const res = await request(`/api/working-orders/${tabId}/lines`);
    expect(res.status).toBe(200);
    return (await res.json()) as {
      lines: { productId: string; name: string; customerName: string }[];
      receiptTradingName: string | null;
    };
  }

  it("names each line by its customer-facing text, never its staff or kitchen name", async () => {
    const { burger, fries, large } = await withTransaction(suite.db, async (tx) => {
      const category = await createCategory(tx, { name: `Burgers ${randomUUID().slice(0, 6)}` });
      const product = (name: string, customer: string, kitchenName: string) =>
        createProduct(tx, {
          categoryId: category.id,
          name,
          customerName: { es: customer },
          kitchenName,
          pricingUnit: "each",
          unitPrice: "8.00",
        });
      const beef = await product("Burg. beef", "Beef burger", "BRGR");
      const chips = await product("Frs", "Chips", "FRY");
      const [variant] = await setProductVariants(
        tx,
        chips.id,
        [
          {
            name: "Lg",
            customerName: { es: "Large" },
            kitchenName: "LG",
            image: null,
            unitPrice: "4.00",
            available: true,
          },
        ],
        "es-ES",
      );
      return { burger: beef.id, fries: chips.id, large: variant!.id };
    });
    const offers = await withTransaction(suite.db, (tx) =>
      offerProducts(tx, {
        zone: { zoneId: tablesZoneId },
        orderStart: "table",
        productIds: [burger, fries],
      }),
    );
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, { label: `B-${randomUUID().slice(0, 8)}`, zoneId: tablesZoneId }),
    );
    const { tabId, partyId } = await seat(id);
    const round = await sendRound(partyId, [
      { menuItemId: offers.offerFor(burger), quantity: "1" },
      { menuItemId: offers.offerFor(fries), variantId: large, quantity: "1" },
    ]);
    expect(round.status).toBe(200);

    const { lines } = await readLines(tabId);
    expect(lines.map(({ name, customerName }) => ({ name, customerName }))).toEqual([
      { name: "Burg. beef", customerName: "Beef burger" },
      { name: "Frs (Lg)", customerName: "Chips (Large)" },
    ]);
  });

  it("reads without the business-day history, for the lines and the party's split sources", async () => {
    const { id } = await withTransaction(suite.db, (tx) =>
      createTable(tx, { label: `H-${randomUUID().slice(0, 8)}`, zoneId: tablesZoneId }),
    );
    const { tabId, partyId } = await seat(id);
    expect((await sendRound(partyId, [{ menuItemId, quantity: "1" }])).status).toBe(200);
    const history = await withTransaction(suite.db, (tx) => tx.select().from(dayCutoverChanges));
    expect(history).not.toEqual([]);
    await withTransaction(suite.db, (tx) => tx.delete(dayCutoverChanges));
    try {
      expect((await readLines(tabId)).lines.map((line) => line.customerName)).toEqual([
        "Mineral water",
      ]);
      const sources = await request(`/api/parties/${partyId}/split-sources`);
      expect(sources.status).toBe(200);
      const { bills } = (await sources.json()) as {
        bills: { billId: string; lines: { customerName: string }[] }[];
      };
      expect(bills.map((bill) => bill.lines.map((line) => line.customerName))).toEqual([
        ["Mineral water"],
      ]);
    } finally {
      await withTransaction(suite.db, (tx) => tx.insert(dayCutoverChanges).values(history));
    }
  });

  it("carries the trading name a receipt issued now would print, and null when it would print none", async () => {
    const legalName = (await withTransaction(suite.db, readTaxpayer))!.legalName;
    const oneLine = (offers: ZoneOffers) => [
      { menuItemId: offers.offerFor(productId), quantity: "1" },
    ];
    const printed = await billInDepartment(
      { tradingName: "Casa Pepe", printTradingName: true },
      oneLine,
    );
    const notPrinted = await billInDepartment(
      { tradingName: "Casa Pepe", printTradingName: false },
      oneLine,
    );
    const legal = await billInDepartment(
      { tradingName: legalName, printTradingName: true },
      oneLine,
    );

    expect((await readLines(printed)).receiptTradingName).toBe("Casa Pepe");
    expect((await readLines(notPrinted)).receiptTradingName).toBeNull();
    expect((await readLines(legal)).receiptTradingName).toBeNull();
  });
});
