import { editorDefaults } from "./testing/product-editor.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedPhotoMetadata } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { activityLog, CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import { startManagementSession } from "@waitron/identity";
import type { LiveMenu, MenuPatchResult, MenuPreview } from "@waitron/menu";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import type { TradingContext } from "./trading-context.js";
import { mountMenuApi } from "./menu-api.js";
import { seedLegacySellingUnits } from "./testing/seed-units.js";
import "./errors.js";
import { systemClock } from "./till-backend.js";

const PHOTO = `${"b".repeat(64)}.jpg`;

let managerCookie: string;
let staffCookie: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
  setup: async (db) => {
    await seedTaxpayer(db);
    await seedVenue(db, {});
    await seedLegacySellingUnits(db);
    await seedPhotoMetadata(db, { filename: PHOTO, names: { es: "Soup" } });
    const { managerSid, staffSid } = await withTransaction(db, async (tx) => {
      const [manager] = await seedPersons(tx, {
        displayName: "Anna Manager",
        pinHash: fixturePinHash("1234"),
        role: "manager",
      });
      const [staff] = await seedPersons(tx, {
        displayName: "The Clerk",
        pinHash: fixturePinHash("1234"),
        role: "staff",
      });
      const managerSession = await startManagementSession(tx, {
        method: "password",
        personId: manager!.id,
      });
      const staffSession = await startManagementSession(tx, {
        method: "password",
        personId: staff!.id,
      });
      return { managerSid: managerSession.token, staffSid: staffSession.token };
    });
    managerCookie = `${MANAGEMENT_COOKIE}=${managerSid}`;
    staffCookie = `${MANAGEMENT_COOKIE}=${staffSid}`;
  },
});

// Every case shares one database and names its product "Soup"; an active product's name is unique
// across the venue, so the products earlier cases left are renamed first.
beforeEach(async () => {
  await suite.db.execute(
    sql`update products set name = 'earlier test ' || id where name <> 'earlier test ' || id`,
  );
  await suite.db.execute(
    sql`update menus set name = 'earlier test ' || id where name <> 'earlier test ' || id`,
  );
});

const noopLog: Logger = () => {};

function mountApp(): Hono {
  const app = new Hono();
  // No order is ever sent here, so the kitchen correction never reads the trading context.
  mountMenuApi(
    app,
    {
      clock: systemClock(),
      clockUnconfirmed: () => false,
      db: suite.db,
      venueLocale: "es",
      venueCfg: {} as TradingContext,
    },
    noopLog,
  );
  return app;
}

async function send(
  app: Hono,
  method: "POST" | "PATCH" | "GET" | "PUT",
  path: string,
  opts: { body?: unknown; cookie?: string } = {},
): Promise<Response> {
  const headers: Record<string, string> = { cookie: opts.cookie ?? managerCookie };
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  return app.request(path, {
    method,
    headers,
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
}

async function json<T>(response: Response, status: number): Promise<T> {
  expect(response.status).toBe(status);
  return (await response.json()) as T;
}

async function created(app: Hono, path: string, body: unknown): Promise<string> {
  return (await json<{ id: string }>(await send(app, "POST", path, { body }), 201)).id;
}

/** A menu "Lunch" offering a product "Soup", not yet published. */
async function lunchWithSoup(
  app: Hono,
): Promise<{ menuId: string; itemId: string; productId: string }> {
  const menuId = await created(app, "/management-api/menus", { name: "Lunch" });
  const productId = await created(app, "/management-api/products/editor", {
    ...editorDefaults,
    name: "Soup",
    unitPrice: "4.00",
  });
  await json(
    await send(app, "PUT", `/management-api/menus/${menuId}/structure`, {
      body: { rows: [{ id: crypto.randomUUID(), kind: "product", productId }], prices: [] },
    }),
    200,
  );
  const { prices } = await json<{
    prices: { status: number; body: { menuItemId: string; productId: string }[] };
  }>(await send(app, "GET", `/management-api/menus/${menuId}/read?part=prices`), 200);
  expect(prices.status).toBe(200);
  return {
    menuId,
    productId,
    itemId: prices.body.find((row) => row.productId === productId)!.menuItemId,
  };
}

async function publish(app: Hono, menuId: string): Promise<void> {
  const preview = await json<MenuPreview>(
    await send(app, "GET", `/management-api/menus/${menuId}/preview`),
    200,
  );
  await json(
    await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
      body: { expectedHash: preview.hash },
    }),
    200,
  );
}

async function live(app: Hono, menuId: string, cookie?: string): Promise<Response> {
  return send(app, "GET", `/management-api/menus/${menuId}/live`, {
    ...(cookie === undefined ? {} : { cookie }),
  });
}

async function patch(app: Hono, menuId: string, body: unknown, cookie?: string): Promise<Response> {
  return send(app, "POST", `/management-api/menus/${menuId}/patch`, {
    body,
    ...(cookie === undefined ? {} : { cookie }),
  });
}

const price = (itemId: string, value: string) => ({
  target: { kind: "offer", menuItemId: itemId },
  field: "price",
  value,
});

function revisionOf(response: Response): { epoch: string; sequence: number } {
  return JSON.parse(response.headers.get("x-waitron-menu-revision")!) as {
    epoch: string;
    sequence: number;
  };
}

async function publicationTables() {
  return {
    versions: await suite.db.all(sql`select * from menu_versions order by id`),
    images: await suite.db.all(sql`select * from menu_version_images order by version_id`),
    publications: await suite.db.all(sql`select * from menu_releases order by menu_id`),
  };
}

describe("reading and patching a menu's live version", () => {
  it("answers null before the first publish and the live document after it", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    expect(await json(await live(app, menuId), 200)).toBeNull();
    await publish(app, menuId);
    const answer = await json<LiveMenu>(await live(app, menuId), 200);
    expect(answer).toMatchObject({ versionId: expect.any(String), number: 1 });
    expect(answer.document.offers[itemId]).toMatchObject({ unitPrice: "4.00" });
  });

  it("puts a patch live and answers the new number", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const read = await live(app, menuId);
    const revisionBefore = revisionOf(read);
    await json<LiveMenu>(read, 200);
    const res = await patch(app, menuId, {
      changes: [price(itemId, "4.50"), price(crypto.randomUUID(), "6")],
    });
    const revisionAfter = revisionOf(res);
    expect(revisionAfter.epoch).toBe(revisionBefore.epoch);
    expect(revisionAfter.sequence).toBeGreaterThan(revisionBefore.sequence);
    const result = await json<MenuPatchResult>(res, 200);
    expect(result).toEqual({
      versionId: expect.any(String),
      number: 2,
      requeued: [],
      skipped: [1],
    });
    const after = await json<LiveMenu>(await live(app, menuId), 200);
    expect(after).toMatchObject({ versionId: result.versionId, number: 2 });
    expect(
      (await suite.db.select().from(activityLog)).filter((row) => row.data.menuId === menuId),
    ).toMatchObject([
      {
        subjectId: after.document.offers[itemId]!.productId,
        data: { from: "4.00", to: "4.50", live: true },
      },
    ]);
    expect(after.document.offers[itemId]).toMatchObject({ unitPrice: "4.50" });
  });

  it("reads the live version whatever the venue's zone even with scheduled differences", async () => {
    const app = mountApp();
    const { menuId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const setSoup = (column: "kitchen_name" | "allergens", value: string) =>
      suite.db.execute(
        sql`update products set ${sql.identifier(column)} = ${value} where name = 'Soup'`,
      );
    await setSoup("kitchen_name", "SOUP");
    const preview = await json<MenuPreview>(
      await send(app, "GET", `/management-api/menus/${menuId}/preview`),
      200,
    );
    await json(
      await send(app, "POST", `/management-api/menus/${menuId}/publications`, {
        body: { expectedHash: preview.hash, activatesAt: { date: "2099-01-05", time: "09:00" } },
      }),
      201,
    );
    const setVenueZone = (timeZone: string) =>
      suite.db.execute(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${timeZone}) where module = 'business_day'`,
      );
    await setVenueZone("Mars/Olympus");
    try {
      const liveBefore = await json<LiveMenu>(await live(app, menuId), 200);
      await setSoup("allergens", '{"milk":{}}');
      expect(await json(await live(app, menuId), 200)).toEqual(liveBefore);
      expect(Object.keys(liveBefore).sort()).toEqual(["document", "number", "since", "versionId"]);
    } finally {
      await setVenueZone("Europe/Madrid");
    }
  });

  it("Patch cannot change declarations, even alongside a price", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const setAllergens = (allergens: string) =>
      suite.db.execute(
        sql`update products set allergens = ${allergens} where name = 'Soup' and id in
          (select product_id from menu_items where menu_id = ${menuId})`,
      );
    await setAllergens('{"milk":{}}');
    const declarations = {
      target: { kind: "offer", menuItemId: itemId },
      field: "declarations",
      value: "product",
    };
    const body = {
      changes: [price(itemId, "4.50"), declarations],
    };
    const before = await publicationTables();
    expect(await json(await patch(app, menuId, body), 400)).toMatchObject({
      error: { code: "menu_patch.invalid", params: { change: 1, field: "field" } },
    });
    expect(await publicationTables()).toEqual(before);
    await json(
      await patch(app, menuId, {
        changes: [price(itemId, "4.60")],
      }),
      200,
    );
    const after = await json<LiveMenu>(await live(app, menuId), 200);
    expect(after.document.offers[itemId]).toMatchObject({ unitPrice: "4.60", allergens: null });
  });

  it("merges translated text against the venue's language when none are saved", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const result = await json<MenuPatchResult>(
      await patch(app, menuId, {
        changes: [
          {
            target: { kind: "offer", menuItemId: itemId },
            field: "customerName",
            value: { es: "Soup of the day" },
          },
        ],
      }),
      200,
    );
    expect(result.number).toBe(2);
    const after = await json<LiveMenu>(await live(app, menuId), 200);
    expect(after.document.offers[itemId]!.customerName).toMatchObject({ es: "Soup of the day" });
  });

  it("accepts a picture from the media library and records it for the new version", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const result = await json<MenuPatchResult>(
      await patch(app, menuId, {
        changes: [{ target: { kind: "offer", menuItemId: itemId }, field: "image", value: PHOTO }],
      }),
      200,
    );
    expect(
      await suite.db.all(
        sql`select filename from menu_version_images where version_id = ${result.versionId}`,
      ),
    ).toEqual([{ filename: PHOTO }]);
  });

  it("refuses a picture deleted from the media library, saying the library no longer holds it", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const deleted = `${"d".repeat(64)}.jpg`;
    await seedPhotoMetadata(suite.db, { filename: deleted, names: { es: "Deleted" } });
    await suite.db.execute(sql`delete from media_images where filename = ${deleted}`);
    const before = await publicationTables();
    expect(
      await json(
        await patch(app, menuId, {
          changes: [
            price(itemId, "4.50"),
            { target: { kind: "offer", menuItemId: itemId }, field: "image", value: deleted },
          ],
        }),
        400,
      ),
    ).toEqual({
      error: {
        code: "menu_patch.invalid",
        params: { change: 1, field: "image", reason: "image.not_found" },
      },
    });
    expect(await publicationTables()).toEqual(before);
  });

  it("refuses a session without the menu permission, writing nothing", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const before = await publicationTables();
    const refused = [
      await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
        body: { expectedHash: "x" },
        cookie: staffCookie,
      }),
      await live(app, menuId, staffCookie),
      await patch(app, menuId, { changes: [price(itemId, "4.50")] }, staffCookie),
    ];
    for (const res of refused)
      expect(await json(res, 403)).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    expect(await publicationTables()).toEqual(before);
  });

  it("refuses an id that names no menu as not found, writing nothing", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const before = await publicationTables();
    const missing = crypto.randomUUID();
    const refused = [
      await live(app, missing),
      await patch(app, missing, {
        changes: [price(itemId, "4.50")],
      }),
    ];
    for (const res of refused)
      expect(await json(res, 404)).toMatchObject({
        error: { code: "menu.not_found", params: { menuId: missing } },
      });
    expect(await publicationTables()).toEqual(before);
  });

  it("refuses a malformed change, writing nothing", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const before = await publicationTables();
    for (const change of [null, 7, "declarations", { field: "price", value: "5.00" }])
      expect(
        await json(await patch(app, menuId, { changes: [price(itemId, "4.50"), change] }), 400),
      ).toEqual({
        error: { code: "menu_patch.invalid", params: { change: 1, field: "target" } },
      });
    expect(await publicationTables()).toEqual(before);
  });

  it("refuses a body without a list of changes, writing nothing", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const before = await publicationTables();
    for (const changes of [undefined, null, "changes", price(itemId, "4.50")])
      expect(await json(await patch(app, menuId, { changes }), 400)).toEqual({
        error: { code: "management.request_invalid", params: { field: "changes" } },
      });
    expect(await publicationTables()).toEqual(before);
  });

  it("refuses a menu that was never published, writing nothing", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    const before = await publicationTables();
    expect(await json(await patch(app, menuId, { changes: [price(itemId, "4.50")] }), 409)).toEqual(
      { error: { code: "menu_patch.not_published", params: { menuId } } },
    );
    expect(await publicationTables()).toEqual(before);
  });

  it("refuses a malformed menu id", async () => {
    const app = mountApp();
    expect(await json(await live(app, "not-a-uuid"), 400)).toMatchObject({
      error: { code: "shared.invalid_id", params: { kind: "MenuId" } },
    });
    expect(await json(await patch(app, "not-a-uuid", { changes: [] }), 400)).toMatchObject({
      error: { code: "shared.invalid_id", params: { kind: "MenuId" } },
    });
  });

  it("skips a dish id its menu only inherits, leaving every object's prototype alone", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const base = await json<LiveMenu>(await live(app, menuId), 200);
    const before = await publicationTables();
    const holders = [
      Object.prototype,
      Object,
      Object.prototype.hasOwnProperty,
    ] as unknown as Record<string, unknown>[];
    try {
      for (const inherited of ["__proto__", "constructor", "hasOwnProperty"])
        expect(
          await json(
            await patch(app, menuId, {
              changes: [
                price(itemId, "4"),
                {
                  target: { kind: "offer", menuItemId: inherited },
                  field: "kitchenName",
                  value: "Everywhere",
                },
              ],
            }),
            200,
          ),
        ).toMatchObject({
          versionId: base.versionId,
          skipped: [1],
        });
      expect(({} as Record<string, unknown>).kitchenName).toBeUndefined();
      expect(holders.map((holder) => Object.hasOwn(holder, "kitchenName"))).toEqual([
        false,
        false,
        false,
      ]);
      expect(await publicationTables()).toEqual(before);
    } finally {
      for (const holder of holders) delete holder.kitchenName;
    }
  });

  it("gives each refusal from the patch its own status, writing nothing", async () => {
    const app = mountApp();
    const { menuId, itemId } = await lunchWithSoup(app);
    await publish(app, menuId);
    const base = await json<LiveMenu>(await live(app, menuId), 200);
    const before = await publicationTables();

    expect(await json(await patch(app, menuId, { changes: [price(itemId, "4")] }), 200)).toEqual({
      versionId: base.versionId,
      number: 1,
      requeued: [],
      skipped: [],
    });
    expect(
      await json(
        await patch(app, menuId, {
          changes: [
            { target: { kind: "offer", menuItemId: itemId }, field: "allergens", value: [] },
          ],
        }),
        400,
      ),
    ).toMatchObject({
      error: { code: "menu_patch.invalid", params: { change: 0, field: "field" } },
    });
    expect(
      await json(
        await patch(app, menuId, {
          changes: [
            {
              target: { kind: "offer", menuItemId: itemId },
              field: "image",
              value: `${"c".repeat(64)}.jpg`,
            },
          ],
        }),
        400,
      ),
    ).toMatchObject({
      error: { code: "menu_patch.invalid", params: { change: 0, field: "image" } },
    });
    expect(await publicationTables()).toEqual(before);
  });
});

it("keeps live dish, extra and variant prices separate in the log", async () => {
  const app = mountApp();
  const { menuId, productId } = await lunchWithSoup(app);
  const { extraList } = await json<{ extraList: { id: string } }>(
    await send(app, "POST", "/management-api/modifiers/extras", {
      body: { name: "Sides", items: [{ productId, price: "1.00" }] },
    }),
    201,
  );
  const meal = await created(app, "/management-api/products/editor", {
    ...editorDefaults,
    name: "Meal",
    unitPrice: "6.00",
    modifiers: [{ kind: "extras", id: extraList.id }],
    variants: [
      {
        name: "Large",
        unitPrice: "7.00",
        active: true,
        available: true,
        customerName: null,
        kitchenName: null,
        image: null,
      },
    ],
  });
  await json(
    await send(app, "PUT", `/management-api/menus/${menuId}/structure`, {
      body: {
        rows: [productId, meal].map((id) => ({
          id: crypto.randomUUID(),
          kind: "product",
          productId: id,
        })),
        prices: [],
      },
    }),
    200,
  );
  await publish(app, menuId);
  const { document } = await json<LiveMenu>(await live(app, menuId), 200);
  const offers = Object.entries(document.offers);
  const [menuItemId, offer] = offers.find(([, row]) => row.productId === meal)!;
  const variantId = offer.variants[0]!.id;
  await json(
    await patch(app, menuId, {
      changes: [
        price(offers.find(([, row]) => row.productId === productId)![0], "4.50"),
        {
          target: { kind: "extra", listId: extraList.id, productId },
          field: "price",
          value: "1.50",
        },
        { target: { kind: "variant", menuItemId, variantId }, field: "price", value: "8.00" },
      ],
    }),
    200,
  );
  expect(
    (await suite.db.select().from(activityLog)).filter((row) => row.data.menuId === menuId),
  ).toMatchObject([
    { subjectId: productId, data: { from: "4.00", to: "4.50" } },
    { subjectId: productId, data: { extraId: extraList.id, from: "1.00", to: "1.50" } },
    { subjectId: variantId, data: { from: "7.00", to: "8.00" } },
  ]);
});
