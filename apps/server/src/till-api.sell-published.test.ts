import { unusedBookingAdvances } from "@waitron/module/src/testing/booking-advances.js";
import * as media from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { moduleCoreServices } from "./parties.js";
import { addShortcut, editMenuHome } from "@waitron/menu/test/menu-home-fixture.js";
import {
  seedPerson,
  seedDeviceProfiles,
  seedZone,
  seedDepartmentReceipt,
} from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import type { TradingContext } from "./trading-context.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { observedGroupSubmitBody } from "./testing/group-submit-fixture.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { offerMenuThroughZone } from "@waitron/venue-service/testing/zone-menus.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import { beforeEach, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  products,
  saleLines,
  sales,
  withTransaction,
  ticketItems,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  activateDueMenuPublications,
  addProductToMenu,
  addMember,
  removeMember,
  addProducts,
  assignMenuToVenue,
  assignProductUnit,
  buildMenuDocument,
  createMenu,
  createCategory,
  createExtraList,
  createOptionList,
  createProduct,
  createSectionIn,
  createUnit,
  deactivateMenu,
  menuDocumentHash,
  menuStatus,
  menuVersions,
  menuReleases,
  optionLabels,
  queueMenuPublication,
  requireMenuRoot,
  saveCustomerMenuOnlineSettings,
  updateExtraList,
  updateMenuItem,
  updateProduct,
  updateSection,
  updateUnit,
  writeProductModifiers,
} from "@waitron/menu";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { SimulatorPaymentProvider } from "@waitron/payments";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { loginWithPin } from "@waitron/identity";
import { fixturePinHash, fixturePasswordHash } from "./testing/known-secret-hashes.js";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import { nodeId as brandNodeId, seriesId as brandSeriesId } from "@waitron/shared";
import { deploymentEnvironment } from "./config.js";
import { ALL_MODULES } from "./modules.js";
import { mountTillApi } from "./till-api.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { offerProducts } from "./testing/zone-offers.js";
import { configureZone, createDepartment, departments } from "@waitron/venue-service";
import { createTable } from "./testing/live-table.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { SESSION_COOKIE } from "./till-session.js";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";

// A till sells from each menu's PUBLISHED version, driven over HTTP to a genuine chained record:
// the version a basket asserts, the availability the server overlays, and `/api/menu-state`.
const LOCALE = "es-ES";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

let backend: FiscalBackend;
let clock: TrustedClock;

beforeAll(() => {
  clock = {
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
      throw new Error("till-api.sell-published.test: anchor() is not used by recordSale");
    },
    currentAnchor: () => null,
  };
  backend = new VerifactuBackend({
    clock,
    db: suite.db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
});

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return nifWithControlLetter(70_000_000 + nifCounter);
}

interface Lunch {
  seriesId: ReturnType<typeof brandSeriesId>;
  cfg: TradingContext;
  zoneId: string;
  menuId: string;
  rootId: string;
  app: Hono;
  cookie: string;
  /** The same till session with no device cookie. */
  sessionCookie: string;
  /** The enrolled device's profile. */
  profileId: string;
  lemonade: { productId: string; offerId: string };
  burger: { productId: string; offerId: string };
  /** "Extra lemon", offered at 0.50 by Lemonade's "Lemon" extras list. */
  extraLemon: { productId: string; listId: string };
  preparation: { listId: string; firstLabelId: string };
  dessertsId: string;
  flanId: string;
}

beforeEach(async () => {
  await seedPerson(suite.db, { id: "manager-ana", displayName: "Test manager-ana" });
});

/**
 * A provisioned venue whose counter zone sells "Lunch": Lemonade (3.00, with an extras list
 * offering Extra lemon at 0.50), Burger (9.00, answering "Doneness") and, in its own section, Flan.
 * Lunch is NOT published; `publish` does that.
 */
async function setupLunch(): Promise<Lunch> {
  const venue = await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: nextNif(),
        legalName: "Lunch Test SL",
        name: "Main room",
        fiscalTerritory: "ES-common",
        invoiceLocales: [LOCALE],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "A",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Administrator",
          pinHash: fixturePinHash("1234"),
          passwordHash: fixturePasswordHash("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db: suite.db, modules: ALL_MODULES },
  );

  const cfg: TradingContext = {
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
  const seeded = await withTransaction(suite.db, async (tx) => {
    for (const department of await tx.select({ id: departments.id }).from(departments))
      await seedDepartmentReceipt(tx, department.id, {
        operationDescription: "Sale on premises",
      });

    const lunch = await createMenu(tx, { name: "Lunch" });
    const category = await createCategory(tx, { name: "Dishes" });
    const product = (name: string, unitPrice: string) =>
      createProduct(tx, {
        categoryId: category.id,
        name,
        pricingUnit: "each",
        unitPrice,
      });
    const lemonade = await product("Lemonade", "3.00");
    const burger = await product("Burger", "9.00");
    const flan = await product("Flan", "4.00");
    const extraLemon = await product("Extra lemon", "2.00");
    const lemon = await createExtraList(
      tx,
      {
        name: "Lemon",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: null,
        active: true,
        items: [{ productId: extraLemon.id, maxQuantity: 2, preselected: false, price: "0.50" }],
      },
      LOCALE,
    );
    await writeProductModifiers(tx, lemonade.id, [{ kind: "extras", id: lemon.id }]);
    const preparation = await createOptionList(
      tx,
      {
        name: "Doneness",
        customerName: null,
        kitchenName: null,
        defaultLabelId: null,
        active: true,
        labels: [
          { name: "Rare", customerName: null, kitchenName: null, available: true },
          { name: "Well done", customerName: null, kitchenName: null, available: true },
        ],
      },
      LOCALE,
    );
    await writeProductModifiers(tx, burger.id, [{ kind: "options", id: preparation.id }]);
    await assignMenuToVenue(tx, lunch.id);
    const lemonadeOffer = await addProductToMenu(tx, { menuId: lunch.id, productId: lemonade.id });
    const burgerOffer = await addProductToMenu(tx, { menuId: lunch.id, productId: burger.id });

    const rootId = await requireMenuRoot(tx, lunch.id);
    const desserts = await createSectionIn(tx, rootId, { internalName: "Desserts" });
    await addProducts(tx, desserts.id, [flan.id]);
    const zone = await tx.execute<{ id: string }>(sql`
      select id from floor_zones
      where is_counter_default`);
    const zoneId = zone.rows[0]!.id;
    await offerMenuThroughZone(tx, zoneId, lunch.id, { makeDefault: true });
    await tx.execute(sql`
      insert into routing_cells (id, category_id, station_id)
      values (${randomUUID()}, ${category.id}, (select id from kitchen_stations where is_default))`);
    const [person] = await seedPersons(tx, {
      displayName: "Cashier",
      pinHash: fixturePinHash("5555"),
      role: "staff",
    });
    return {
      zoneId,
      menuId: lunch.id,
      rootId,
      personId: person!.id,
      lemonade: { productId: lemonade.id, offerId: lemonadeOffer.id },
      burger: { productId: burger.id, offerId: burgerOffer.id },
      extraLemon: { productId: extraLemon.id, listId: lemon.id },
      preparation: { listId: preparation.id, firstLabelId: preparation.labels[0]!.id },
      dessertsId: desserts.id,
      flanId: flan.id,
    };
  });
  const [profile] = await seedDeviceProfiles(suite.db, {
    name: `Till ${randomUUID()}`,
    formFactor: "pos",
    capabilities: [...BASIC_ACTIONS, "take-cash"],
  });
  const device = await enrolDeviceForTest(suite.db, cfg, {
    name: `Counter till ${randomUUID()}`,
    profileId: profile!.id,
  });
  const session = await withTransaction(suite.db, (tx) =>
    loginWithPin(tx, { deviceId: device.deviceId, personId: seeded.personId, pin: "5555" }),
  );
  const app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend,
      clock,
      cfg,
      secureCookies: false,
      venueLocale: LOCALE,
    },
    () => {},
  );
  return {
    cfg,
    seriesId: brandSeriesId(venue.seriesIds[0]!),
    app,
    cookie: `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
    sessionCookie: `${SESSION_COOKIE}=${session.token}`,
    profileId: profile!.id,
    ...seeded,
  };
}

const publish = (menuId: string) =>
  withTransaction(suite.db, (tx) => publishWorkingMenu(tx, menuId));

async function send(v: Lunch, method: string, path: string, body?: object): Promise<Response> {
  return v.app.request(path, {
    method,
    headers: { "content-type": "application/json", cookie: v.cookie },
    ...(body === undefined
      ? {}
      : {
          body: JSON.stringify(
            await observedGroupSubmitBody(
              suite.db,
              path,
              await observedPaymentBody(suite.db, path, body),
            ),
          ),
        }),
  });
}

const pay = (v: Lunch, lines: object[], { id = randomUUID(), tendered = "50.00" } = {}) =>
  send(v, "POST", `/api/working-orders/${id}/payments`, {
    submissionId: randomUUID(),
    dining: "eat_in",
    method: "cash",
    kind: "share",
    shareOf: 1,
    tendered,
    basket: { zoneId: v.zoneId, lines },
  });

const lemonadeLine = (v: Lunch, menuVersionId?: string) => ({
  menuItemId: v.lemonade.offerId,
  quantity: "1",
  ...(menuVersionId === undefined ? {} : { menuVersionId }),
});

async function written(): Promise<{ sales: number; records: number; orders: number }> {
  const rows = await suite.db.execute<{ sales: number; records: number; orders: number }>(sql`
    select
      (select cast(count(*) as integer) from sales) as sales,
      (select cast(count(*) as integer) from verifactu_records) as records,
      (select cast(count(*) as integer) from working_orders) as orders`);
  return rows.rows[0]!;
}

it("files a till sale and serves its photo while public photo requests wait for their renderer", async () => {
  const v = await setupLunch();
  const images = await Promise.all(
    Array.from({ length: 8 }, (_, index) => samplePreparedImage({ width: 24 + index })),
  );
  await withTransaction(suite.db, async (tx) => {
    for (const [index, prepared] of images.entries()) {
      const name = index === 0 ? "Lemonade" : `Dish ${index}`;
      const { image } = await media.uploadImage(tx, { image: prepared, names: { es: name } });
      if (index === 0) {
        await updateProduct(tx, v.lemonade.productId, { image: image.filename });
      } else {
        const { id } = await createProduct(tx, {
          name,
          categoryId: null,
          unitId: null,
          unitPrice: "5.00",
          image: image.filename,
        });
        await addProductToMenu(tx, { menuId: v.menuId, productId: id });
      }
    }
  });
  const version = await publish(v.menuId);
  await withTransaction(suite.db, (tx) =>
    saveCustomerMenuOnlineSettings(tx, v.menuId, {
      enabled: true,
      address: "lunch",
      photos: "small",
      styleId: null,
    }),
  );
  media.MEDIA_MODULE.routes!.mount(
    v.app,
    {
      db: suite.db,
      cfg: { contentDefaultLanguage: "es" },
      core: {
        ...moduleCoreServices(v.cfg, [], () => new Date()),
        bookingAdvances: unusedBookingAdvances(),
      },
    },
    () => {},
  );
  const view = createPublicMenuView(suite.db, LOCALE);
  const source = images[0]!.filename;
  let markRendering!: () => void, releaseRender!: () => void;
  const rendering = new Promise<void>((resolve) => {
    markRendering = resolve;
  });
  const held = new Promise<void>((resolve) => {
    releaseRender = resolve;
  });
  const render = media.renderRendition;
  const worker = vi.spyOn(media, "renderRendition").mockImplementationOnce(async (...args) => {
    markRendering();
    await held;
    return render(...args);
  });
  const publicReads = Promise.all(
    images.map(({ filename }) =>
      view.readPhoto(`/_customer-menu/photos/v1/${filename}/square/5000-5000-100.webp`),
    ),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      rendering,
      publicReads.then(() => {
        throw new Error("Public photos finished before the worker was held");
      }),
    ]);
    const tillRead = v.app.request(`/media/renditions/v2/${source}/till/5000-5000-100.webp`);
    const staff = Promise.all([pay(v, [lemonadeLine(v, version)]), tillRead]);
    const [sale, photo] = await Promise.race([
      staff,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Till waited behind public photos")), 8000);
      }),
    ]);
    expect(sale.status).toBe(200);
    expect(await written()).toMatchObject({ sales: 1, records: 1 });
    expect(photo.status).toBe(200);
    expect(photo.headers.get("content-type")).toBe("image/webp");
  } finally {
    clearTimeout(timer);
    releaseRender();
    await publicReads.finally(() => {
      worker.mockRestore();
      view.close();
    });
  }
  expect(await publicReads).toEqual(images.map(() => expect.any(Uint8Array)));
});

describe("a basket that spans a publish (Review Focus 2)", () => {
  it("refuses a stale version with nothing written, files the live price, and passes an unrelated republish", async () => {
    const v = await setupLunch();
    const v1 = await publish(v.menuId);
    await withTransaction(suite.db, (tx) =>
      updateMenuItem(tx, v.menuId, v.lemonade.offerId, { grossPrice: "2.50" }),
    );
    const v2 = await publish(v.menuId);

    const before = await written();
    const stale = await pay(v, [lemonadeLine(v, v1)]);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({
      error: {
        code: "menu.version_changed",
        params: { menus: [{ menuId: v.menuId, liveVersionId: v2 }] },
      },
    });
    expect(await written()).toEqual(before);

    const fresh = await pay(v, [lemonadeLine(v, v2), lemonadeLine(v, v2)]);
    expect(fresh.status).toBe(200);
    const { invoice: sale } = (await fresh.json()) as {
      invoice: { total: string; lines: { lineTotal: string }[] };
    };
    expect(sale.total).toBe("5.00");
    const filed = await suite.db
      .select({ menuVersionId: saleLines.menuVersionId, unitPrice: saleLines.unitPrice })
      .from(saleLines)
      .innerJoin(sales, eq(sales.id, saleLines.saleId));
    expect(filed.map((line) => line.menuVersionId)).toEqual([v2, v2]);

    // v3 renames only the section holding Flan, which the basket holds nothing from.
    await withTransaction(suite.db, (tx) =>
      updateSection(tx, v.dessertsId, { internalName: "House desserts" }),
    );
    const v3 = await publish(v.menuId);
    expect(v3).not.toBe(v2);
    expect((await pay(v, [lemonadeLine(v, v3)])).status).toBe(200);

    // v4 takes Lemonade off Lunch.
    await withTransaction(suite.db, async (tx) => {
      const held = await tx.execute<{ id: string }>(
        sql`select id from section_members where section_id=${v.rootId} and product_id=${v.lemonade.productId}`,
      );
      await removeMember(tx, v.rootId, held.rows[0]!.id);
    });
    const v4 = await publish(v.menuId);
    const removed = await pay(v, [lemonadeLine(v, v4)]);
    expect(removed.status).toBe(400);
    expect(await removed.json()).toMatchObject({
      error: { code: "service_zone.offer_not_allowed" },
    });
    // A till that still holds v3 is told the version moved, so it can find the line removed.
    const behind = await pay(v, [lemonadeLine(v, v3)]);
    expect(behind.status).toBe(409);
    expect(await behind.json()).toMatchObject({
      error: { params: { menus: [{ menuId: v.menuId, liveVersionId: v4 }] } },
    });
  });

  it("answers the resend of an unanswered reader payment from its record, though its version is no longer live", async () => {
    const v = await setupLunch();
    const v1 = await publish(v.menuId);
    await suite.db.execute(sql`
      update device_profiles set capabilities = ${JSON.stringify([
        ...BASIC_ACTIONS,
        "integrated-card-payment",
      ])} where id = ${v.profileId}`);
    const reader = new Hono();
    mountTillApi(
      reader,
      {
        admission: testTradingAdmission(),
        db: suite.db,
        backend,
        clock,
        cfg: v.cfg,
        secureCookies: false,
        venueLocale: LOCALE,
        cardProvider: new SimulatorPaymentProvider(suite.db),
      },
      () => {},
    );
    const id = randomUUID();
    const path = `/api/working-orders/${id}/payments`;
    const body = {
      submissionId: randomUUID(),
      dining: "eat_in",
      method: "card",
      entry: "reader",
      kind: "share",
      shareOf: 1,
      simulationOutcome: "attempting",
      basket: { zoneId: v.zoneId, lines: [lemonadeLine(v, v1)] },
    };
    const first = await send({ ...v, app: reader }, "POST", path, body);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ outcome: "timeout" });
    await withTransaction(suite.db, (tx) =>
      updateMenuItem(tx, v.menuId, v.lemonade.offerId, { grossPrice: "2.50" }),
    );
    await publish(v.menuId);

    const resent = await send({ ...v, app: reader }, "POST", path, body);
    expect(resent.status).toBe(200);
    expect(await resent.json()).toMatchObject({ outcome: "pending" });
    const another = await send({ ...v, app: reader }, "POST", path, {
      ...body,
      submissionId: randomUUID(),
    });
    expect(another.status).toBe(409);
    expect(await another.json()).toMatchObject({ error: { code: "order.payment_in_flight" } });
  });

  it("prices a line with no asserted version from the live version", async () => {
    const v = await setupLunch();
    await publish(v.menuId);
    await withTransaction(suite.db, (tx) =>
      updateMenuItem(tx, v.menuId, v.lemonade.offerId, { grossPrice: "2.50" }),
    );
    // Unpublished, so still 3.00.
    const unpublished = await pay(v, [lemonadeLine(v)]);
    expect(((await unpublished.json()) as { invoice: { total: string } }).invoice.total).toBe(
      "3.00",
    );
    const v2 = await publish(v.menuId);
    const live = await pay(v, [lemonadeLine(v)]);
    expect(((await live.json()) as { invoice: { total: string } }).invoice.total).toBe("2.50");
    const [latest] = await suite.db
      .select({ menuVersionId: saleLines.menuVersionId })
      .from(saleLines)
      .innerJoin(sales, eq(sales.id, saleLines.saleId))
      .where(eq(sales.total, 250));
    expect(latest!.menuVersionId).toBe(v2);
  });

  it("looks up a version's menu only for a version that is not live, to name it in the refusal", async () => {
    const v = await setupLunch();
    const v1 = await publish(v.menuId);
    const session = (
      suite.db as unknown as { session: { prepareQuery: (q: { sql: string }) => unknown } }
    ).session;
    const prepared = vi.spyOn(session, "prepareQuery");
    const versionLookups = () =>
      prepared.mock.calls.filter(([query]) =>
        /select "id", "menu_id" from "menu_versions"/.test(query.sql),
      ).length;

    expect((await pay(v, [lemonadeLine(v, v1), lemonadeLine(v, v1)])).status).toBe(200);
    expect(versionLookups()).toBe(0);

    await withTransaction(suite.db, (tx) =>
      updateMenuItem(tx, v.menuId, v.lemonade.offerId, { grossPrice: "2.50" }),
    );
    const v2 = await publish(v.menuId);
    prepared.mockClear();
    const stale = await pay(v, [lemonadeLine(v, v1)]);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({
      error: {
        code: "menu.version_changed",
        params: { menus: [{ menuId: v.menuId, liveVersionId: v2 }] },
      },
    });
    expect(versionLookups()).toBe(1);
    prepared.mockRestore();
  });

  it("refuses, as a malformed request, a version of no menu, one that is not an id, and another menu's", async () => {
    const v = await setupLunch();
    await publish(v.menuId);
    const brunch = await withTransaction(suite.db, async (tx) => {
      const menu = await createMenu(tx, { name: "Brunch" });
      await addProductToMenu(tx, { menuId: menu.id, productId: v.burger.productId });
      await offerMenuThroughZone(tx, v.zoneId, menu.id, { displayOrder: 1 });
      return publishWorkingMenu(tx, menu.id);
    });
    const before = await written();
    for (const menuVersionId of [randomUUID(), "not-an-id", 7, brunch]) {
      const response = await pay(v, [
        { ...lemonadeLine(v), menuVersionId } as ReturnType<typeof lemonadeLine>,
      ]);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "menuVersionId" } },
      });
    }
    expect(await written()).toEqual(before);
  });
});

describe("a basket that spans a scheduled activation", () => {
  afterEach(() => vi.useRealTimers());

  it("refuses the old version once the queued one's time passes, prices new lines from it, and leaves recorded lines alone", async () => {
    const start = Math.ceil(Date.now() / 60_000) * 60_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    const v = await setupLunch();
    const v1 = await publish(v.menuId);
    const lineVersions = (where: SQL) =>
      suite.db
        .select({
          menuVersionId: workingOrderLines.menuVersionId,
          gross: workingOrderLines.unitPriceGross,
        })
        .from(workingOrderLines)
        .where(where);

    const early = await pay(v, [lemonadeLine(v, v1)]);
    expect(early.status).toBe(200);
    expect(((await early.json()) as { invoice: { total: string } }).invoice.total).toBe("3.00");
    await withTransaction(suite.db, (tx) =>
      updateMenuItem(tx, v.menuId, v.lemonade.offerId, { grossPrice: "3.50" }),
    );
    const v2 = (
      await withTransaction(suite.db, async (tx) => {
        const { document } = await buildMenuDocument(tx, v.menuId);
        return queueMenuPublication(
          tx,
          v.menuId,
          menuDocumentHash(document),
          new Date(start + 60_000),
          "manager-ana",
        );
      })
    ).versionId;
    const heldId = randomUUID();
    const held = await send(v, "POST", "/api/working-orders", {
      dining: "eat_in",
      id: heldId,
      zoneId: v.zoneId,
      lines: [lemonadeLine(v, v1)],
      label: "Table 5",
    });
    expect(held.status).toBe(200);

    vi.setSystemTime(start + 60_000);
    const before = await written();
    const stale = await pay(v, [lemonadeLine(v, v1)]);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({
      error: {
        code: "menu.version_changed",
        params: { menus: [{ menuId: v.menuId, liveVersionId: v2 }] },
      },
    });
    expect(await written()).toEqual(before);

    const fresh = await pay(v, [lemonadeLine(v)]);
    expect(fresh.status).toBe(200);
    expect(((await fresh.json()) as { invoice: { total: string } }).invoice.total).toBe("3.50");
    const [freshSale] = await suite.db
      .select({ workingOrderId: sales.workingOrderId })
      .from(sales)
      .where(and(eq(sales.seriesId, v.seriesId), eq(sales.total, 350)));
    expect(
      await lineVersions(eq(workingOrderLines.workingOrderId, freshSale!.workingOrderId!)),
    ).toEqual([{ menuVersionId: v2, gross: 350 }]);

    await withTransaction(suite.db, (tx) => activateDueMenuPublications(tx));
    expect(await lineVersions(eq(workingOrderLines.workingOrderId, heldId))).toEqual([
      { menuVersionId: v1, gross: 300 },
    ]);
    const [earlySale] = await suite.db
      .select({ menuVersionId: saleLines.menuVersionId })
      .from(saleLines)
      .innerJoin(sales, eq(sales.id, saleLines.saleId))
      .where(and(eq(sales.seriesId, v.seriesId), eq(sales.total, 300)));
    expect(earlySale!.menuVersionId).toBe(v1);
    const state = await send(v, "GET", `/api/menu-state?zoneId=${v.zoneId}`);
    expect(
      ((await state.json()) as { menus: { menuId: string; versionId: string }[] }).menus,
    ).toEqual([expect.objectContaining({ menuId: v.menuId, versionId: v2 })]);
  });
});

describe("a menu deactivated after it was published", () => {
  it("is no longer offered, and a sale from it is refused with no sale, fiscal record or order written", async () => {
    const v = await setupLunch();
    const v1 = await publish(v.menuId);
    await withTransaction(suite.db, (tx) => deactivateMenu(tx, v.menuId));

    const offers = await send(v, "GET", `/api/service-zones/${v.zoneId}/offers`);
    expect(offers.status).toBe(200);
    expect(await offers.json()).toMatchObject({ defaultMenuId: null, menus: [], offers: [] });

    const before = await written();
    const unversioned = await pay(v, [lemonadeLine(v)]);
    expect(unversioned.status).toBe(400);
    expect(await unversioned.json()).toMatchObject({
      error: { code: "service_zone.offer_not_allowed" },
    });
    const versioned = await pay(v, [lemonadeLine(v, v1)]);
    expect(versioned.status).toBe(409);
    expect(await versioned.json()).toEqual({
      error: {
        code: "menu.version_changed",
        params: { menus: [{ menuId: v.menuId, liveVersionId: null }] },
      },
    });
    expect(await written()).toEqual(before);
  });
});

describe("the extras a line picks are priced from the published version", () => {
  const withLemon = (v: Lunch, menuVersionId?: string) => ({
    ...lemonadeLine(v, menuVersionId),
    extras: [
      { listId: v.extraLemon.listId, picks: [{ productId: v.extraLemon.productId, quantity: 1 }] },
    ],
  });

  it("charges the published price of an extra whose list price changed since", async () => {
    const v = await setupLunch();
    await publish(v.menuId);
    await withTransaction(suite.db, (tx) =>
      updateExtraList(
        tx,
        v.extraLemon.listId,
        {
          name: "Lemon",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: null,
          active: true,
          items: [
            {
              productId: v.extraLemon.productId,
              maxQuantity: 2,
              preselected: false,
              price: "0.90",
            },
          ],
        },
        LOCALE,
      ),
    );
    const response = await pay(v, [withLemon(v)]);
    expect(response.status).toBe(200);
    // 3.00 + the published 0.50, not the list's new 0.90.
    expect(((await response.json()) as { invoice: { total: string } }).invoice.total).toBe("3.50");
  });

  it("refuses an extra made unavailable after publishing", async () => {
    const v = await setupLunch();
    await publish(v.menuId);
    await withTransaction(suite.db, (tx) =>
      updateProduct(tx, v.extraLemon.productId, { available: false }),
    );
    const before = await written();
    const soldOut = await pay(v, [withLemon(v)]);
    expect(soldOut.status).toBe(400);
    expect(await soldOut.json()).toMatchObject({
      error: { code: "extras.invalid", params: { field: "productId" } },
    });
    expect(await written()).toEqual(before);
  });
});

describe("a unit's measure switch reaches the till at the next publish", () => {
  it("serves and judges the published switch until the menu is republished", async () => {
    const v = await setupLunch();
    const unit = await withTransaction(suite.db, async (tx) => {
      const ml = await createUnit(
        tx,
        {
          staffName: "Millilitre",
          staffAbbreviation: "ml",
          name: { es: "Mililitro" },
          abbreviation: { es: "ml" },
          precision: 0,
        },
        LOCALE,
      );
      await assignProductUnit(tx, v.lemonade.productId, ml.id);
      return ml;
    });
    await publish(v.menuId);
    await withTransaction(suite.db, (tx) => updateUnit(tx, unit.id, { measure: true }, LOCALE));

    const lemonadeUnit = async () => {
      const { offers } = (await (
        await send(v, "GET", `/api/service-zones/${v.zoneId}/offers`)
      ).json()) as { offers: { id: string; unit: { id: string; measure?: true } }[] };
      return offers.find((offer) => offer.id === v.lemonade.offerId)!.unit;
    };
    const sell = () =>
      pay(
        v,
        // 250 ml as three lines: a unit without the Measure switch sells whole portions, at most
        // 99 of one dish in one line.
        ["99", "99", "52"].map((quantity) => ({
          menuItemId: v.lemonade.offerId,
          quantity,
          extras: [
            {
              listId: v.extraLemon.listId,
              picks: [{ productId: v.extraLemon.productId, quantity: 1 }],
            },
          ],
        })),
        { tendered: "1000.00" },
      );

    const unpublished = await lemonadeUnit();
    expect(unpublished.id).toBe(unit.id);
    expect(unpublished).not.toHaveProperty("measure");
    const accepted = await sell();
    expect(accepted.status).toBe(200);
    // 250 × 3.00 + 250 × 0.50.
    expect(((await accepted.json()) as { invoice: { total: string } }).invoice.total).toBe(
      "875.00",
    );

    await publish(v.menuId);
    expect((await lemonadeUnit()).measure).toBe(true);
    const before = await written();
    const refused = await sell();
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: {
        code: "extras.unsupported_product",
        params: { productId: v.lemonade.productId, soldBy: "measure" },
      },
    });
    expect(await written()).toEqual(before);
  });
});

describe("an unavailable product keeps its place and cannot be ordered (Review Focus 5)", () => {
  it("serves it marked, and refuses a line for it product.unavailable", async () => {
    const v = await setupLunch();
    const v1 = await publish(v.menuId);
    await withTransaction(suite.db, (tx) =>
      updateProduct(tx, v.burger.productId, { available: false }),
    );
    const offers = (await (
      await send(v, "GET", `/api/service-zones/${v.zoneId}/offers`)
    ).json()) as {
      offers: { id: string; available: boolean }[];
    };
    const availability = new Map(offers.offers.map((offer) => [offer.id, offer.available]));
    expect(availability.get(v.lemonade.offerId)).toBe(true);
    expect(availability.get(v.burger.offerId)).toBe(false);

    const before = await written();
    const refused = await pay(v, [
      {
        menuItemId: v.burger.offerId,
        quantity: "1",
        menuVersionId: v1,
        options: [{ listId: v.preparation.listId, labelId: v.preparation.firstLabelId }],
      },
    ]);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "product.unavailable", params: { productId: v.burger.productId } },
    });
    expect(await written()).toEqual(before);
  });
});

describe("who may order a product on its own (spec §9, D12)", () => {
  /**
   * Bacon — staff, customer and kitchen names all different — offered on its own on Lunch, and as an
   * extra on Burger through a "Toppings" list. Lunch is published once Bacon's setting is written.
   */
  async function withBacon(v: Lunch, ordering: "public" | "staff_only" | "not_sold_separately") {
    const bacon = await withTransaction(suite.db, async (tx) => {
      // Burger's category, which the venue routes to a kitchen station.
      const [{ categoryId }] = await tx
        .select({ categoryId: products.categoryId })
        .from(products)
        .where(eq(products.id, v.burger.productId));
      const bacon = await createProduct(tx, {
        categoryId,
        name: "Bacon",
        customerName: { es: "Crispy bacon" },
        kitchenName: "BCN",
        pricingUnit: "each",
        unitPrice: "2.00",
        ordering,
      });
      const toppings = await createExtraList(
        tx,
        {
          name: "Toppings",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: null,
          active: true,
          items: [{ productId: bacon.id, maxQuantity: 2, preselected: false, price: "1.00" }],
        },
        LOCALE,
      );
      await writeProductModifiers(tx, v.burger.productId, [
        { kind: "options", id: v.preparation.listId },
        { kind: "extras", id: toppings.id },
      ]);

      const offer = await addProductToMenu(tx, { menuId: v.menuId, productId: bacon.id });
      return { productId: bacon.id, offerId: offer.id, toppingsId: toppings.id };
    });
    await publish(v.menuId);
    return bacon;
  }

  const baconLine = (bacon: { offerId: string }) => ({ menuItemId: bacon.offerId, quantity: "1" });
  const burgerWithBacon = (v: Lunch, bacon: { productId: string; toppingsId: string }) => ({
    menuItemId: v.burger.offerId,
    quantity: "1",
    options: [{ listId: v.preparation.listId, labelId: v.preparation.firstLabelId }],
    extras: [{ listId: bacon.toppingsId, picks: [{ productId: bacon.productId, quantity: 1 }] }],
  });

  async function servedOrdering(v: Lunch, offerId: string): Promise<unknown> {
    const served = (await (
      await send(v, "GET", `/api/service-zones/${v.zoneId}/offers`)
    ).json()) as { offers: { id: string; ordering: unknown }[] };
    return served.offers.find((offer) => offer.id === offerId)?.ordering;
  }

  // Staff only is for guest ordering, which does not exist yet, so today every order is a staff
  // order and staff only sells exactly as public does.
  it("sells a staff-only product on its own, on the bill and on the receipt", async () => {
    const v = await setupLunch();
    const bacon = await withBacon(v, "staff_only");
    expect(await servedOrdering(v, bacon.offerId)).toBe("staff_only");
    const response = await pay(v, [baconLine(bacon)]);
    expect(response.status).toBe(200);
    const { invoice: ticket } = (await response.json()) as {
      invoice: {
        total: string;
        lines: { descriptions: Record<string, string> }[];
      };
    };
    expect(ticket.total).toBe("2.00");
    expect(ticket.lines.map((line) => line.descriptions[LOCALE])).toEqual(["Crispy bacon"]);
    const billed = await suite.db
      .select({ name: workingOrderLines.name, kitchenName: workingOrderLines.kitchenName })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.productId, bacon.productId));
    expect(billed).toEqual([{ name: "Bacon", kitchenName: "BCN" }]);
  });

  it("refuses a standalone line for a product not sold separately, writing nothing", async () => {
    const v = await setupLunch();
    const bacon = await withBacon(v, "not_sold_separately");
    // Served, so the till can leave it out of search and still show it as an extra.
    expect(await servedOrdering(v, bacon.offerId)).toBe("not_sold_separately");
    const before = await written();
    const refused = await pay(v, [lemonadeLine(v), baconLine(bacon)]);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "product.not_sold_separately", params: { productId: bacon.productId } },
    });
    expect(await written()).toEqual(before);
  });

  it("still sells a product not sold separately as an extra on another dish", async () => {
    const v = await setupLunch();
    const bacon = await withBacon(v, "not_sold_separately");
    const response = await pay(v, [burgerWithBacon(v, bacon)]);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { invoice: { total: string } }).invoice.total).toBe("10.00");
  });

  // The published version carries the setting, as it carries the price: the till's menu and the
  // server's refusal change together, when the menu is published.
  it("refuses by the published setting, so a change takes effect when the menu is published", async () => {
    const v = await setupLunch();
    const bacon = await withBacon(v, "public");
    await withTransaction(suite.db, (tx) =>
      updateProduct(tx, bacon.productId, { ordering: "not_sold_separately" }),
    );
    expect((await pay(v, [baconLine(bacon)])).status).toBe(200);
    await publish(v.menuId);
    const refused = await pay(v, [baconLine(bacon)]);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      error: { code: "product.not_sold_separately" },
    });
  });

  // A line already stored was already ordered: a later publish stops new standalone lines, not it.
  it("pays and sends a held order's standalone line after a publish makes it not sold separately", async () => {
    const v = await setupLunch();
    const bacon = await withBacon(v, "public");
    const id = randomUUID();
    const parked = await send(v, "POST", "/api/working-orders", {
      dining: "eat_in",
      id,
      zoneId: v.zoneId,
      lines: [baconLine(bacon)],
      label: "Table 5",
    });
    expect(parked.status).toBe(200);
    await withTransaction(suite.db, (tx) =>
      updateProduct(tx, bacon.productId, { ordering: "not_sold_separately" }),
    );
    await publish(v.menuId);
    expect(await servedOrdering(v, bacon.offerId)).toBe("not_sold_separately");
    const [stored] = await suite.db
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, id));

    const paid = await pay(v, [{ workingOrderLineId: stored!.id, ...baconLine(bacon) }], { id });
    expect(paid.status).toBe(200);
    expect(((await paid.json()) as { invoice: { total: string } }).invoice.total).toBe("2.00");
    const tickets = await suite.db
      .select({ lineId: ticketItems.workingOrderLineId })
      .from(ticketItems)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
      .where(eq(workingOrderLines.workingOrderId, id));
    expect(tickets).toEqual([{ lineId: stored!.id }]);
  });

  it("fires and pays a table's held standalone line after a publish makes it not sold separately", async () => {
    const v = await setupLunch();
    const bacon = await withBacon(v, "public");
    // The tables zone in a department of its own, which serves the helper's menu and not Lunch.
    await withTransaction(suite.db, async (tx) => {
      const department = await createDepartment(tx, {
        name: "Tables",
        orderStart: "table",
      });
      const zone = await seedZone(tx, { name: "Test tables" });
      await configureZone(tx, { zoneId: zone!.id, departmentId: department.id });
    });
    const tables = await withTransaction(suite.db, (tx) =>
      offerProducts(tx, { zone: "tables", productIds: [bacon.productId] }),
    );
    const { id: tableId } = await withTransaction(suite.db, (tx) =>
      createTable(tx, { label: "Table 7", zoneId: tables.zoneId }),
    );
    const seat = await send(v, "POST", `/api/tables/${tableId}/seat`, {});
    expect(seat.status).toBe(200);
    const party = (await seat.json()) as { partyId: string; tabId: string; revision: number };
    const held = await send(v, "POST", `/api/parties/${party.partyId}/groups`, {
      submissionId: randomUUID(),
      expectedPartyRevision: party.revision,
      allergy: { party: { answer: "none", guests: [] }, ticks: [] },
      groups: [
        {
          lines: [{ menuItemId: tables.offerFor(bacon.productId), quantity: "1" }],
          release: "hold",
        },
      ],
    });
    expect(held.status).toBe(200);
    const submitted = (await held.json()) as { revision: number; groups: { id: string }[] };
    await withTransaction(suite.db, async (tx) => {
      await updateProduct(tx, bacon.productId, { ordering: "not_sold_separately" });
      await offerProducts(tx, { zone: "tables", productIds: [bacon.productId] });
    });
    const served = (await (
      await send(v, "GET", `/api/service-zones/${tables.zoneId}/offers`)
    ).json()) as { offers: { productId: string; menuId: string; ordering: unknown }[] };
    expect(
      served.offers.find(
        (offer) => offer.productId === bacon.productId && offer.menuId === tables.menuId,
      )?.ordering,
    ).toBe("not_sold_separately");

    // A held group's kitchen item waits unfired: `fired_at` stays empty until the group is fired.
    const ticketed = () =>
      suite.db
        .select({ productId: workingOrderLines.productId, firedAt: ticketItems.firedAt })
        .from(ticketItems)
        .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
        .where(eq(workingOrderLines.workingOrderId, party.tabId));
    expect(await ticketed()).toEqual([{ productId: bacon.productId, firedAt: null }]);

    const fired = await send(
      v,
      "POST",
      `/api/parties/${party.partyId}/groups/${submitted.groups[0]!.id}/fire`,
      { submissionId: randomUUID(), expectedPartyRevision: submitted.revision },
    );
    expect(fired.status).toBe(200);
    const paid = await send(v, "POST", `/api/working-orders/${party.tabId}/payments`, {
      submissionId: randomUUID(),
      method: "cash",
      kind: "share",
      shareOf: 1,
      tendered: "50.00",
      applied: "2.00",
      tip: "0.00",
    });
    expect(paid.status).toBe(200);
    expect(((await paid.json()) as { invoice: { total: string } }).invoice.total).toBe("2.00");
    expect(await ticketed()).toEqual([{ productId: bacon.productId, firedAt: expect.any(String) }]);
  });
});

describe("each fact reaches the till at its own moment (Review Focus 1, server half)", () => {
  it("serves a dish's and its extra's allergens as published, and a product edit only once republished", async () => {
    const v = await setupLunch();
    const milk = { milk: {} };
    const sulphites = { sulphites: {} };
    const save = (allergens: typeof milk | typeof sulphites) =>
      suite.db
        .update(products)
        .set({ allergens })
        .where(inArray(products.id, [v.lemonade.productId, v.extraLemon.productId]));
    const polled = async () => {
      const response = await send(v, "GET", `/api/menu-state?zoneId=${v.zoneId}`);
      expect(response.status).toBe(200);
      return response.json();
    };
    await save(milk);
    await publish(v.menuId);
    const atPublish = await polled();
    await save(sulphites);

    const served = async () => {
      const body = (await (
        await send(v, "GET", `/api/service-zones/${v.zoneId}/offers`)
      ).json()) as {
        offers: {
          id: string;
          allergens: unknown;
          offeredModifiers: { kind: string; items?: { addAllergens: unknown }[] }[];
        }[];
      };
      const lemonade = body.offers.find((offer) => offer.id === v.lemonade.offerId)!;
      const extra = lemonade.offeredModifiers.find((entry) => entry.kind === "extras")!.items![0]!;
      return { dish: lemonade.allergens, extra: extra.addAllergens };
    };
    expect(await served()).toEqual({ dish: milk, extra: milk });
    expect(await polled()).toEqual(atPublish);
    const versionId = await publish(v.menuId);
    expect(await polled()).toMatchObject({ menus: [{ menuId: v.menuId, versionId }] });
    expect(await served()).toEqual({ dish: sulphites, extra: sulphites });
  });
});

describe("GET /api/menu-state", () => {
  type MenuState = {
    menus: { menuId: string; versionId: string }[];
    unavailable: {
      products: string[];
      optionLabels: string[];
    };
    liveFields: string;
    lastOrdersRevision: string;
    setupRevision: string;
  };
  const state = async (v: Lunch, query = `?zoneId=${v.zoneId}`): Promise<MenuState> => {
    const response = await send(v, "GET", `/api/menu-state${query}`);
    expect(response.status).toBe(200);
    return (await response.json()) as MenuState;
  };
  const nothing = { products: [], optionLabels: [] };

  it("lists a product made unavailable without moving the version, and clears it when restored", async () => {
    const v = await setupLunch();
    const v1 = await publish(v.menuId);
    const first = await state(v);
    expect(first).toEqual({
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Always",
        periodOccurrenceKey: expect.any(String),
        nextPeriod: null,
        closedZoneName: null,
        keepOpen: {
          periodId: expect.any(String),
          periodName: "Always",
          endsAt: "05:00",
          running: true,
        },
      },
      menus: [
        {
          menuId: v.menuId,
          versionId: v1,
          orderable: true,
          endedPeriodName: null,
          pricingMenuId: v.menuId,
        },
      ],
      unavailable: nothing,
      defaultMenuId: v.menuId,
      dining: { policy: "eat_in", startsAs: "eat_in" },
      liveFields: expect.any(String),
      lastOrdersRevision: expect.any(String),
      setupRevision: expect.any(String),
    });

    const setBurger = (available: boolean) =>
      withTransaction(suite.db, (tx) => updateProduct(tx, v.burger.productId, { available }));
    await setBurger(false);
    expect(await state(v)).toEqual({
      service: {
        open: true,
        zoneOpen: true,
        periodName: "Always",
        periodOccurrenceKey: expect.any(String),
        nextPeriod: null,
        closedZoneName: null,
        keepOpen: {
          periodId: expect.any(String),
          periodName: "Always",
          endsAt: "05:00",
          running: true,
        },
      },
      menus: [
        {
          menuId: v.menuId,
          versionId: v1,
          orderable: true,
          endedPeriodName: null,
          pricingMenuId: v.menuId,
        },
      ],
      unavailable: { ...nothing, products: [v.burger.productId] },
      defaultMenuId: v.menuId,
      dining: { policy: "eat_in", startsAs: "eat_in" },
      liveFields: first.liveFields,
      lastOrdersRevision: first.lastOrdersRevision,
      setupRevision: first.setupRevision,
    });
    const status = await withTransaction(suite.db, (tx) => menuStatus(tx, [v.menuId]));
    expect(status.get(v.menuId)?.state).toBe("current");
    await setBurger(true);
    expect((await state(v)).unavailable).toEqual(nothing);
  });

  it("lists an unavailable option label and extras product, and clears them", async () => {
    const v = await setupLunch();
    await publish(v.menuId);
    const setFirstLabelAvailable = (available: boolean) =>
      suite.db
        .update(optionLabels)
        .set({ available })
        .where(eq(optionLabels.id, v.preparation.firstLabelId));
    const setLemon = (available: boolean) =>
      withTransaction(suite.db, (tx) => updateProduct(tx, v.extraLemon.productId, { available }));
    await setFirstLabelAvailable(false);
    await setLemon(false);
    expect((await state(v)).unavailable).toEqual({
      products: [v.extraLemon.productId],
      optionLabels: [v.preparation.firstLabelId],
    });
    await setFirstLabelAvailable(true);
    await setLemon(true);
    expect((await state(v)).unavailable).toEqual(nothing);
  });

  it("answers for the default zone when no zone is named, and refuses an unknown zone", async () => {
    const v = await setupLunch();
    const v1 = await publish(v.menuId);
    expect((await state(v, "")).menus).toEqual([
      {
        menuId: v.menuId,
        versionId: v1,
        orderable: true,
        endedPeriodName: null,
        pricingMenuId: v.menuId,
      },
    ]);
    const unknown = await send(v, "GET", `/api/menu-state?zoneId=${randomUUID()}`);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({ error: { code: "service_zone.not_found" } });
  });

  it("refuses a request without a till session", async () => {
    const v = await setupLunch();
    await publish(v.menuId);
    const response = await v.app.request(`/api/menu-state?zoneId=${v.zoneId}`);
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: "session.required" } });
  });
});

describe("the Device Home Page each menu serves", () => {
  const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);
  const zonePathOf = (v: Lunch) => `/api/service-zones/${v.zoneId}/offers`;
  const served = async (v: Lunch, path: string, cookie = v.cookie) => {
    const response = await v.app.request(path, { headers: { cookie } });
    expect(response.status).toBe(200);
    return (await response.json()) as {
      menus: { home: unknown; versionId: string }[];
      offers: { id: string; productId: string }[];
    };
  };
  const menuState = async (v: Lunch) => {
    const response = await send(v, "GET", `/api/menu-state?zoneId=${v.zoneId}`);
    expect(response.status).toBe(200);
    return ((await response.json()) as { menus: unknown[] }).menus;
  };

  it("serves each menu's structure and Device Home Page on both offers routes, and its version alone in the menu state", async () => {
    const v = await setupLunch();
    await app((tx) => updateSection(tx, v.dessertsId, { names: { es: "To finish" } }));
    await app((tx) => addShortcut(tx, v.menuId, { kind: "section", sectionId: v.dessertsId }));
    await app((tx) =>
      editMenuHome(tx, v.menuId, (draft) => {
        draft.order = "menu_first";
      }),
    );
    const versionId = await publish(v.menuId);
    const zonePath = zonePathOf(v);
    const flanOffer = (await served(v, zonePath)).offers.find(
      (offer) => offer.productId === v.flanId,
    )!.id;
    const lunch = {
      id: v.menuId,
      name: "Lunch",
      isDefault: true,
      audience: "customer",
      orderable: true,
      endedPeriodName: null,
      pricingMenuId: v.menuId,
      versionId,
      structure: {
        members: [
          { kind: "product", menuItemId: v.lemonade.offerId, productId: v.lemonade.productId },
          { kind: "product", menuItemId: v.burger.offerId, productId: v.burger.productId },
          {
            kind: "section",
            sectionId: v.dessertsId,
            internalName: "Desserts",
            names: { es: "To finish" },
            image: null,
            color: null,
            members: [{ kind: "product", menuItemId: flanOffer, productId: v.flanId }],
          },
        ],
      },
      home: {
        shortcuts: [{ kind: "section", sectionId: v.dessertsId }],
        order: "menu_first",
      },
    };
    for (const path of [zonePath, "/api/default-service-zone/offers"])
      expect((await served(v, path)).menus).toEqual([lunch]);
    // The session names the device, so a request without the device cookie is served the same.
    for (const path of [zonePath, "/api/default-service-zone/offers"])
      expect((await served(v, path, v.sessionCookie)).menus).toEqual([lunch]);
    expect(await menuState(v)).toEqual([
      {
        menuId: v.menuId,
        versionId,
        orderable: true,
        endedPeriodName: null,
        pricingMenuId: v.menuId,
      },
    ]);
  });

  it("a draft shortcut or display change reaches no device until the menu is published", async () => {
    const v = await setupLunch();
    const published = await publish(v.menuId);
    const before = { shortcuts: [], order: "home_first" };
    await app((tx) => addShortcut(tx, v.menuId, { kind: "section", sectionId: v.dessertsId }));
    await app((tx) =>
      editMenuHome(tx, v.menuId, (draft) => {
        draft.order = "menu_first";
      }),
    );
    for (const path of [zonePathOf(v), "/api/default-service-zone/offers"]) {
      const [menu] = (await served(v, path)).menus;
      expect(menu).toMatchObject({ versionId: published, home: before });
    }
    expect(await menuState(v)).toEqual([
      {
        menuId: v.menuId,
        versionId: published,
        orderable: true,
        endedPeriodName: null,
        pricingMenuId: v.menuId,
      },
    ]);
    const republished = await publish(v.menuId);
    expect(republished).not.toBe(published);
    const after = {
      shortcuts: [{ kind: "section", sectionId: v.dessertsId }],
      order: "menu_first",
    };
    for (const path of [zonePathOf(v), "/api/default-service-zone/offers"]) {
      const [menu] = (await served(v, path)).menus;
      expect(menu).toMatchObject({ versionId: republished, home: after });
    }
    expect(await menuState(v)).toEqual([
      {
        menuId: v.menuId,
        versionId: republished,
        orderable: true,
        endedPeriodName: null,
        pricingMenuId: v.menuId,
      },
    ]);
  });
});

it("sells a product reached only through an included menu at that menu's price", async () => {
  const v = await setupLunch();
  await withTransaction(suite.db, async (tx) => {
    const child = await createMenu(tx, { name: "Drinks" });
    const childRoot = await requireMenuRoot(tx, child.id);
    const parentRoot = await requireMenuRoot(tx, v.menuId);
    const members = await tx.execute<{ id: string }>(
      sql`select id from section_members where section_id=${parentRoot} and product_id=${v.lemonade.productId}`,
    );
    await removeMember(tx, parentRoot, members.rows[0]!.id);
    await addMember(tx, childRoot, { kind: "product", productId: v.lemonade.productId });
    const offers = await tx.execute<{ id: string }>(
      sql`select id from menu_items where menu_id=${child.id} and product_id=${v.lemonade.productId}`,
    );
    await updateMenuItem(tx, child.id, offers.rows[0]!.id, { grossPrice: "3.50" });
    await addMember(tx, parentRoot, { kind: "section", sectionId: childRoot });
  });
  const version = await publish(v.menuId);
  const offers = await suite.db.execute<{ id: string }>(
    sql`select id from menu_items where menu_id=${v.menuId} and product_id=${v.lemonade.productId}`,
  );
  const response = await pay(v, [
    { menuItemId: offers.rows[0]!.id, menuVersionId: version, quantity: "1" },
  ]);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ invoice: { total: "3.50" } });
  const lines = await suite.db.select({ price: saleLines.unitPrice }).from(saleLines);
  expect(lines.map((l) => l.price)).toContain(318);
  const held = await suite.db
    .select({ gross: workingOrderLines.unitPriceGross })
    .from(workingOrderLines);
  expect(held.map((l) => l.gross)).toContain(350);
});

it("refuses format-2 menu reads and a basket payment through the till as a server fault with the venue-reset code", async () => {
  const v = await setupLunch();
  await publish(v.menuId);
  const [row] = await suite.db.select().from(menuVersions).where(eq(menuVersions.menuId, v.menuId));
  const [old] = await suite.db
    .insert(menuVersions)
    .values({
      ...row!,
      id: randomUUID(),
      number: 2,
      document: { ...row!.document, format: 2, home: undefined } as unknown as typeof row.document,
      contentHash: "old-document-hash",
    })
    .returning({ id: menuVersions.id });
  await suite.db
    .update(menuReleases)
    .set({ versionId: old!.id })
    .where(eq(menuReleases.menuId, v.menuId));
  for (const path of [
    `/api/service-zones/${v.zoneId}/offers`,
    "/api/default-service-zone/offers",
    `/api/menu-state?zoneId=${v.zoneId}`,
  ]) {
    const response = await send(v, "GET", path);
    expect(await response.json(), path).toEqual({
      error: { code: "menu.reset_required", params: { menuId: v.menuId } },
    });
    expect(response.status, path).toBe(500);
  }
  const before = await written();
  const payment = await pay(v, [lemonadeLine(v)]);
  expect(await payment.json()).toEqual({
    error: { code: "menu.reset_required", params: { menuId: v.menuId } },
  });
  expect(payment.status).toBe(500);
  expect(await written()).toEqual(before);
});
