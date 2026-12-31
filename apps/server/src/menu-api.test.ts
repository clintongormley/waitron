import { outsideManagement } from "./cloud-remote-management.js";
import { holdChartNamingMainBox, signedMembershipDoc } from "./testing/membership-doc-fixture.js";
import { outsideCookie } from "./testing/fresh-management-sign-in.js";
import { createServer } from "node:http";
import { getRequestListener } from "@hono/node-server";
import { storedMenuParts } from "@waitron/menu/test/menu-parts.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  CORE_MIGRATIONS,
  writeNodeMembership,
  settings as settingsTable,
  categories,
  customerMenuStyles,
  dashboardSessions,
  personRoles,
  products,
  productTakeawayVatRates,
  roles,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import { hashPin, startManagementSession } from "@waitron/identity";
import {
  addMember,
  createMenu,
  customItemProduct,
  deleteMenu,
  menuReleases,
  menuVersions,
  readTakeawayVatSchedules,
  sectionMembers,
  setMenuVariants,
  setProductVariants,
} from "@waitron/menu";
import type { MenuPreview, MenuStatus } from "@waitron/menu";
import type { ExtraList, ExtraListRow, OptionList, OptionListRow } from "@waitron/menu";
import { type ContentLanguageRules, type CustomerMenuStyle } from "@waitron/shared";
import type { Logger } from "./logger.js";
import type { TradingContext } from "./trading-context.js";
import { libraryImageName, seedLibraryImages } from "@waitron/menu/test/library-images.js";
import { createStaffApp } from "./cloud-remote.js";
import { mountMenuApi } from "./menu-api.js";
import { mountVenueSettingsApi } from "./venue-settings-api.js";
import { ALL_MODULES } from "./modules.js";
import { venueFiscalSelection } from "@waitron/provisioning";
import { createCourse } from "./kitchen.js";

import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { seedLegacySellingUnits } from "./testing/seed-units.js";
import { retainHttpListener } from "./testing/retained-http-listener.js";
import { readDuringWrite } from "./testing/read-during-write.js";
import "./errors.js";
import { systemClock } from "./till-backend.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";

// The menu ROUTES end to end in-process: the body and id screens and the permission gate. The
// staff refusal over every write route is in `menu-api.full-manifest.test.ts`.
const noopLog: Logger = () => {};

it("does not expose the retired product PATCH route or change a product through it", async () => {
  const app = mountApp();
  const productId = await createNamedProductVia(app, `Retired route ${crypto.randomUUID()}`);
  const before = (await suite.db.execute(sql`select * from products where id = ${productId}`)).rows;
  const response = await send(app, "PATCH", `/management-api/products/${productId}`, {
    body: { name: "Changed through retired route", unitPrice: "99.00" },
  });
  expect(response.status).toBe(404);
  expect(
    (await suite.db.execute(sql`select * from products where id = ${productId}`)).rows,
  ).toEqual(before);
  expect((await send(app, "GET", `/management-api/products/${productId}/editor`)).status).toBe(200);
});

describe("folder selection routes", () => {
  async function folder(app: Hono, name: string, parentId: string | null = null) {
    const response = await send(app, "POST", "/management-api/categories", {
      body: { name, parentId },
    });
    expect(response.status).toBe(201);
    return ((await response.json()) as { id: string }).id;
  }
  async function plantFolder(name: string): Promise<string> {
    const id = crypto.randomUUID();
    await suite.db.insert(categories).values({ id, name });
    return id;
  }
  it("moves a selection, reports its contents, then deletes it", async () => {
    const app = mountApp();
    const parent = await folder(app, "Drinks");
    const child = await folder(app, "Beer");
    expect(
      (
        await send(app, "POST", "/management-api/folders/move", {
          body: { productIds: [], categoryIds: [child], to: parent },
        })
      ).status,
    ).toBe(204);
    const summary = await send(
      app,
      "GET",
      `/management-api/folders/summary?id=${parent}&id=${child}`,
    );
    expect(summary.status).toBe(200);
    expect(await summary.json()).toEqual([
      { id: parent, folders: 1, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
      { id: child, folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
    ]);
    expect(
      (
        await send(app, "POST", "/management-api/folders/delete", {
          body: {
            productIds: [],
            categoryIds: [parent, child],
            contents: "delete",
            shown: [
              { id: parent, folders: 1, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
              { id: child, folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
            ],
          },
        })
      ).status,
    ).toBe(204);
    expect((await send(app, "GET", `/management-api/categories/${child}`)).status).toBe(404);
  });

  it.each(["move_up", "delete"] as const)(
    "summarises and deletes (%s) only the empty one of three top-level categories named Mains",
    async (contents) => {
      const app = mountApp();
      const empty = await folder(app, "Mains");
      // The routes refuse siblings sharing a name, so the other two are written
      // straight into the tables, as data stored before the rule.
      const withActive = await plantFolder("Mains");
      const withInactive = await plantFolder("Mains");
      const make = async (name: string, categoryId: string) => {
        const created = await send(app, "POST", "/management-api/products", {
          body: {
            categoryId,
            name,
            pricingUnit: "each",
            unitPrice: "2",
          },
        });
        expect(created.status).toBe(201);
        return ((await created.json()) as { id: string }).id;
      };
      const steak = await make("Steak", withActive);
      const stew = await make("Stew", withInactive);
      expect(
        (
          await send(app, "POST", "/management-api/folders/delete", {
            body: { productIds: [stew], categoryIds: [], contents: "move_up" },
          })
        ).status,
      ).toBe(204);
      const storedProducts = () =>
        suite.db.all<{ id: string; active: number; categoryId: string }>(sql`
          select id, active, category_id as categoryId
          from products where id in (${steak}, ${stew}) order by id
        `);
      const before = storedProducts();
      expect(before).toEqual(
        [
          { id: steak, active: 1, categoryId: withActive },
          { id: stew, active: 0, categoryId: withInactive },
        ].sort((a, b) => a.id.localeCompare(b.id)),
      );

      const summary = await send(app, "GET", `/management-api/folders/summary?id=${empty}`);
      expect(await summary.json()).toEqual([
        { id: empty, folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
      ]);
      expect(
        (
          await send(app, "POST", "/management-api/folders/delete", {
            body: {
              productIds: [],
              categoryIds: [empty],
              contents,
              shown: [
                { id: empty, folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
              ],
            },
          })
        ).status,
      ).toBe(204);

      const left = (await (await send(app, "GET", "/management-api/categories")).json()) as {
        id: string;
        name: string;
        parentId: string | null;
      }[];
      expect(left.map(({ id, name, parentId }) => ({ id, name, parentId }))).toEqual(
        expect.arrayContaining([
          { id: withActive, name: "Mains", parentId: null },
          { id: withInactive, name: "Mains", parentId: null },
        ]),
      );
      expect(left.some(({ id }) => id === empty)).toBe(false);
      expect(storedProducts()).toEqual(before);
    },
  );

  describe("the counts the client read before deleting", () => {
    const counts = (
      id: string,
      folders = 0,
      activeProducts = 0,
      routes = 0,
      ownRoutes = 0,
      products = activeProducts,
    ) => ({
      id,
      folders,
      products,
      activeProducts,
      routes,
      ownRoutes,
    });
    async function addProduct(app: Hono, categoryId: string, name: string) {
      const created = await send(app, "POST", "/management-api/products", {
        body: {
          categoryId,
          name,
          pricingUnit: "each",
          unitPrice: "2",
        },
      });
      expect(created.status).toBe(201);
      return ((await created.json()) as { id: string }).id;
    }

    it("refuses a delete whose counts have changed with 409 category.contents_changed, deleting nothing", async () => {
      const app = mountApp();
      const parent = await folder(app, "Drinks");
      const child = await folder(app, "Beer", parent);
      await addProduct(app, child, "Lager");
      const response = await send(app, "POST", "/management-api/folders/delete", {
        body: {
          productIds: [],
          categoryIds: [parent],
          contents: "delete",
          shown: [counts(parent, 1, 0, 0)],
        },
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: { code: "category.contents_changed", params: { categoryId: parent } },
      });
      expect((await send(app, "GET", `/management-api/categories/${child}`)).status).toBe(200);
    });

    it("refuses an empty category's delete with 409 category.contents_changed once an inactive product is added to it, leaving the product in place", async () => {
      const app = mountApp();
      const parent = await folder(app, "Desserts");
      const empty = await folder(app, "Cakes", parent);
      const summary = await send(app, "GET", `/management-api/folders/summary?id=${empty}`);
      expect(summary.status).toBe(200);
      const [shown] = (await summary.json()) as Record<string, unknown>[];
      const flan = await addProduct(app, empty, "Flan");
      expect(
        (
          await send(app, "POST", "/management-api/folders/delete", {
            body: { productIds: [flan], categoryIds: [], contents: "move_up" },
          })
        ).status,
      ).toBe(204);
      const response = await send(app, "POST", "/management-api/folders/delete", {
        body: { productIds: [], categoryIds: [empty], contents: "move_up", shown: [shown] },
      });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        error: { code: "category.contents_changed", params: { categoryId: empty } },
      });
      expect((await send(app, "GET", `/management-api/categories/${empty}`)).status).toBe(200);
      expect(
        suite.db.all(sql`select active, category_id from products where id = ${flan}`),
      ).toEqual([{ active: 0, category_id: empty }]);
    });

    it("deletes when the counts shown still hold", async () => {
      const app = mountApp();
      const parent = await folder(app, "Drinks");
      const child = await folder(app, "Beer", parent);
      await addProduct(app, child, "Lager");
      const response = await send(app, "POST", "/management-api/folders/delete", {
        body: {
          productIds: [],
          categoryIds: [parent],
          contents: "delete",
          shown: [counts(parent, 1, 1, 0)],
        },
      });
      expect(response.status).toBe(204);
      expect((await send(app, "GET", `/management-api/categories/${child}`)).status).toBe(404);
    });

    const id = "33333333-3333-4333-8333-333333333333";
    const other = "44444444-4444-4444-8444-444444444444";
    it.each([
      ["missing", { categoryIds: [id] }],
      ["not a list", { categoryIds: [id], shown: counts(id) }],
      ["an entry that is not an object", { categoryIds: [id], shown: [id] }],
      ["a malformed id", { categoryIds: [id], shown: [counts("invalid")] }],
      ["a negative count", { categoryIds: [id], shown: [counts(id, -1)] }],
      ["a fractional count", { categoryIds: [id], shown: [counts(id, 0, 0.5)] }],
      ["a count given as text", { categoryIds: [id], shown: [{ ...counts(id), routes: "0" }] }],
      ["a missing count", { categoryIds: [id], shown: [{ id, folders: 0, activeProducts: 0 }] }],
      [
        "missing the category's own routing rules",
        {
          categoryIds: [id],
          shown: [{ id, folders: 0, products: 0, activeProducts: 0, routes: 0 }],
        },
      ],
      [
        "missing the count of every product, inactive ones included",
        {
          categoryIds: [id],
          shown: [{ id, folders: 0, activeProducts: 0, routes: 0, ownRoutes: 0 }],
        },
      ],
      [
        "a count of every product given as text",
        { categoryIds: [id], shown: [{ ...counts(id), products: "0" }] },
      ],
      [
        "an own count given as text",
        { categoryIds: [id], shown: [{ ...counts(id), ownRoutes: "0" }] },
      ],
      ["a repeated id", { categoryIds: [id, other], shown: [counts(id), counts(id)] }],
      ["a selected category left out", { categoryIds: [id, other], shown: [counts(id)] }],
      [
        "a category that is not selected",
        { categoryIds: [id], shown: [counts(id), counts(other)] },
      ],
      ["a different category", { categoryIds: [id], shown: [counts(other)] }],
    ])("refuses a delete of categories whose shown counts are %s", async (_case, body) => {
      const response = await send(mountApp(), "POST", "/management-api/folders/delete", {
        body: { productIds: [], contents: "delete", ...body },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "shown" } },
      });
    });
  });

  it("answers a cycle with 409 and leaves the selected product where it was", async () => {
    const app = mountApp();
    const parent = await folder(app, "Drinks");
    const child = await folder(app, "Beer", parent);
    const created = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: parent,
        name: "Cola",
        pricingUnit: "each",
        unitPrice: "2",
      },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const refusal = await send(app, "POST", "/management-api/folders/move", {
      body: { productIds: [id], categoryIds: [parent], to: child },
    });
    expect(refusal.status).toBe(409);
    expect(await refusal.json()).toMatchObject({ error: { code: "category.parent_cycle" } });
    const listed = await send(app, "GET", "/management-api/products");
    expect(await listed.json()).toContainEqual(expect.objectContaining({ id, categoryId: parent }));
  });

  it.each(["self", "descendant"])(
    "answers a folder parent edit to its %s with 409 and preserves the tree",
    async (target) => {
      const app = mountApp();
      const parent = await folder(app, "Drinks");
      const child = await folder(app, "Beer", parent);
      const response = await send(app, "PATCH", `/management-api/categories/${parent}`, {
        body: { parentId: target === "self" ? parent : child },
      });
      expect(await response.json()).toMatchObject({ error: { code: "category.parent_cycle" } });
      expect(response.status).toBe(409);
      expect(
        await (await send(app, "GET", `/management-api/categories/${parent}`)).json(),
      ).toMatchObject({
        id: parent,
        parentId: null,
      });
      expect(
        await (await send(app, "GET", `/management-api/categories/${child}`)).json(),
      ).toMatchObject({
        id: child,
        parentId: parent,
      });
    },
  );

  it.each([
    ["move", { productIds: [], categoryIds: [] }, "management.request_invalid", "to"],
    [
      "move",
      { productIds: null, categoryIds: [], to: null },
      "management.request_invalid",
      "productIds",
    ],
    [
      "move",
      { productIds: [], categoryIds: null, to: null },
      "management.request_invalid",
      "categoryIds",
    ],
    [
      "move",
      { productIds: ["invalid"], categoryIds: [], to: null },
      "shared.invalid_id",
      undefined,
    ],
    [
      "move",
      { productIds: [], categoryIds: ["invalid"], to: null },
      "shared.invalid_id",
      undefined,
    ],
    [
      "delete",
      { productIds: [], categoryIds: [], contents: "archive" },
      "management.request_invalid",
      "contents",
    ],
    [
      "delete",
      { productIds: [], categoryIds: [], contents: null },
      "management.request_invalid",
      "contents",
    ],
  ] as const)("validates %s body %j", async (action, body, code, field) => {
    const response = await send(mountApp(), "POST", `/management-api/folders/${action}`, { body });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code, ...(field === undefined ? {} : { params: { field } }) },
    });
  });

  it.each(["productIds", "categoryIds"] as const)("refuses repeated %s", async (field) => {
    const id = crypto.randomUUID();
    const response = await send(mountApp(), "POST", "/management-api/folders/move", {
      body: { productIds: [], categoryIds: [], [field]: [id, id], to: null },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field } },
    });
  });

  it.each(["productIds", "categoryIds"] as const)(
    "refuses %s repeated in capitals",
    async (field) => {
      const id = crypto.randomUUID();
      const response = await send(mountApp(), "POST", "/management-api/folders/move", {
        body: { productIds: [], categoryIds: [], [field]: [id, id.toUpperCase()], to: null },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field } },
      });
    },
  );

  it("deletes a folder named by its id in capitals", async () => {
    const app = mountApp();
    const id = (await folder(app, `Capitals ${crypto.randomUUID()}`)).toUpperCase();
    const response = await send(app, "POST", "/management-api/folders/delete", {
      body: {
        productIds: [],
        categoryIds: [id],
        contents: "delete",
        shown: [{ id, folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 }],
      },
    });
    expect(response.status).toBe(204);
    expect((await send(app, "GET", `/management-api/categories/${id.toLowerCase()}`)).status).toBe(
      404,
    );
  });

  it("validates summary IDs and allows an empty summary", async () => {
    const app = mountApp();
    const bad = await send(app, "GET", "/management-api/folders/summary?id=invalid");
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
    const empty = await send(app, "GET", "/management-api/folders/summary");
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual([]);
  });

  it("answers 400 when a move or delete body names a product or folder that does not exist", async () => {
    const app = mountApp();
    const real = await folder(app, "Drinks");
    const unknown = crypto.randomUUID();
    const shown = [
      { id: unknown, folders: 0, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
    ];
    for (const [action, body, code, params] of [
      [
        "move",
        { productIds: [unknown], categoryIds: [], to: null },
        "product.not_found",
        { productId: unknown },
      ],
      [
        "move",
        { productIds: [], categoryIds: [unknown], to: null },
        "category.not_found",
        { categoryId: unknown },
      ],
      [
        "move",
        { productIds: [], categoryIds: [real], to: unknown },
        "category.not_found",
        { categoryId: unknown },
      ],
      [
        "delete",
        { productIds: [unknown], categoryIds: [], contents: "delete" },
        "product.not_found",
        { productId: unknown },
      ],
      [
        "delete",
        { productIds: [], categoryIds: [unknown], contents: "delete", shown },
        "category.not_found",
        { categoryId: unknown },
      ],
    ] as const) {
      const response = await send(app, "POST", `/management-api/folders/${action}`, { body });
      expect(response.status, `${action} ${JSON.stringify(body)}`).toBe(400);
      expect(await response.json()).toEqual({ error: { code, params } });
    }
    expect(
      await (await send(app, "GET", `/management-api/categories/${real}`)).json(),
    ).toMatchObject({ id: real, parentId: null });
  });

  it("answers 400 for a summary's unknown folder id", async () => {
    const unknown = crypto.randomUUID();
    const response = await send(mountApp(), "GET", `/management-api/folders/summary?id=${unknown}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "category.not_found", params: { categoryId: unknown } },
    });
  });

  it.each(["move", "delete", "summary"] as const)(
    "protects folder %s with manager authorization",
    async (action) => {
      for (const [cookie, status, code] of [
        [null, 401, "management_session.required"],
        [staffCookie, 403, "authorization.not_permitted"],
      ] as const) {
        const response = await send(
          mountApp(),
          action === "summary" ? "GET" : "POST",
          `/management-api/folders/${action}`,
          {
            cookie,
            ...(action === "summary"
              ? {}
              : { body: { productIds: [], categoryIds: [], to: null, contents: "delete" } }),
          },
        );
        expect(response.status).toBe(status);
        expect(await response.json()).toMatchObject({ error: { code } });
      }
    },
  );
});

describe("POST /management-api/products/menus", () => {
  const path = "/management-api/products/menus";

  it("counts menus reached by the first and last products in a selection of 500", async () => {
    const app = mountApp();
    const first = await createMenuVia(app, "First menu in large selection");
    const last = await createMenuVia(app, "Last menu in large selection");
    const firstProduct = await createNamedProductVia(app, "First product in large selection");
    const lastProduct = await createNamedProductVia(app, "Last product in large selection");
    await offerVia(app, first, firstProduct);
    await offerVia(app, last, lastProduct);
    const productIds = [
      firstProduct,
      ...Array.from({ length: 498 }, () => crypto.randomUUID()),
      lastProduct,
    ];

    const held = await retainHttpListener("127.0.0.1", createServer(getRequestListener(app.fetch)));
    try {
      const response = await fetch(`http://${held.host}:${held.port}${path}`, {
        method: "POST",
        body: JSON.stringify({ productIds }),
        headers: { "content-type": "application/json", cookie: managerCookie, connection: "close" },
      });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ menus: 2 });
    } finally {
      await held.close();
    }
  });

  it("answers with the current revision without touching the session", async () => {
    const app = mountApp();
    await createMenuVia(app, "Menu before count preview");
    const revisionHeader = "x-waitron-menu-revision";
    const settingsPath = "/management-api/menu-settings";
    const before = await send(app, "GET", settingsPath);
    const revision = before.headers.get(revisionHeader);
    expect(revision).toEqual(expect.any(String));

    const lastSeenAt = new Date(Date.now() - 60_000).toISOString();
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt })
      .where(eq(dashboardSessions.personId, managerPersonId));

    const response = await send(app, "POST", path, { body: { productIds: [] } });
    expect(response.status).toBe(200);
    expect(response.headers.get(revisionHeader)).toBe(revision);
    const sessions = await suite.db
      .select({ lastSeenAt: dashboardSessions.lastSeenAt })
      .from(dashboardSessions)
      .where(eq(dashboardSessions.personId, managerPersonId));
    expect(sessions).toEqual([{ lastSeenAt }]);
    expect((await send(app, "GET", settingsPath)).headers.get(revisionHeader)).toBe(revision);
  });

  it("counts the menus the products are on, each once", async () => {
    const app = mountApp();
    const first = await createMenuVia(app, `Menus count A ${crypto.randomUUID()}`);
    const second = await createMenuVia(app, `Menus count B ${crypto.randomUUID()}`);
    const onBoth = await createNamedProductVia(app, `On both ${crypto.randomUUID()}`);
    const onOne = await createNamedProductVia(app, `On one ${crypto.randomUUID()}`);
    const onNone = await createNamedProductVia(app, `On none ${crypto.randomUUID()}`);
    await offerVia(app, first, onBoth);
    await offerVia(app, second, onBoth);
    await offerVia(app, first, onOne);
    const count = async (ids: string[]) => {
      const response = await send(app, "POST", path, { body: { productIds: ids } });
      expect(response.status).toBe(200);
      return response.json();
    };
    expect(await count([onBoth])).toEqual({ menus: 2 });
    expect(await count([onOne, onBoth])).toEqual({ menus: 2 });
    expect(await count([onOne])).toEqual({ menus: 1 });
    expect(await count([onNone])).toEqual({ menus: 0 });
    expect(await count([])).toEqual({ menus: 0 });
  });

  it("refuses an id that is not a uuid", async () => {
    const response = await send(mountApp(), "POST", path, {
      body: { productIds: ["invalid"] },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
  });

  it("is refused without a manager session", async () => {
    for (const [cookie, status, code] of [
      [null, 401, "management_session.required"],
      [staffCookie, 403, "authorization.not_permitted"],
    ] as const) {
      const response = await send(mountApp(), "POST", path, {
        body: { productIds: [crypto.randomUUID()] },
        cookie,
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
  });
});

let managerCookie: string;
let managerPersonId: string;
let staffCookie: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
  setup: async (db) => {
    await seedTaxpayer(db);
    await seedLegacySellingUnits(db);

    await seedVenue(db, { name: "Main", invoiceLocales: ["es-ES"] });

    // A MANAGER (holds `menu.manage`) and a STAFF person (holds no `menu.manage`), each with a
    // live management session.
    const { managerSid, staffSid } = await withTransaction(db, async (tx) => {
      const [mgr] = await seedPersons(tx, {
        displayName: "The Manager",
        pinHash: hashPin("1234"),
        role: "manager",
      });
      const [stf] = await seedPersons(tx, {
        displayName: "The Clerk",
        pinHash: hashPin("1234"),
        role: "staff",
      });
      const managerSession = await startManagementSession(tx, {
        method: "password",
        personId: mgr!.id,
      });
      const staffSession = await startManagementSession(tx, {
        method: "password",
        personId: stf!.id,
      });
      managerPersonId = mgr!.id;
      return { managerSid: managerSession.token, staffSid: staffSession.token };
    });
    managerCookie = `${MANAGEMENT_COOKIE}=${managerSid}`;
    staffCookie = `${MANAGEMENT_COOKIE}=${staffSid}`;
  },
});

// Shared rows keep their identities; their menu, category and product names must be free for the next case.
beforeEach(async () => {
  await suite.db.execute(
    sql`update menus set name = 'earlier test ' || id where name <> 'earlier test ' || id`,
  );
  await suite.db.execute(
    sql`update categories set name = 'earlier test ' || id where name <> 'earlier test ' || id`,
  );
  await suite.db.execute(
    sql`update products set name = 'earlier test ' || id where name <> 'earlier test ' || id`,
  );
});

function mountApp(
  venueLocale = "es-ES",
  contentLanguageRules?: ContentLanguageRules,
  contentLanguageNote?: NonNullable<Parameters<typeof mountMenuApi>[1]["contentLanguageNote"]>,
): Hono {
  const app = new Hono();
  mountMenuApi(
    app,
    {
      clock: systemClock(),
      clockUnconfirmed: () => false,
      db: suite.db,

      venueLocale,
      ...(contentLanguageRules === undefined ? {} : { contentLanguageRules }),
      ...(contentLanguageNote === undefined ? {} : { contentLanguageNote }),
    },
    noopLog,
  );
  return app;
}

/** The menu routes beside the venue-defaults route. */
function mountWithVenueDefaults(
  venueLocale = "es-ES",
  contentLanguageRules?: ContentLanguageRules,
): Hono {
  const app = mountApp(venueLocale, contentLanguageRules);
  mountVenueSettingsApi(
    app,
    {
      db: suite.db,
      venueLocale,
      ...(contentLanguageRules === undefined ? {} : { contentLanguageRules }),
      fiscal: venueFiscalSelection(ALL_MODULES, "ES-common").contribution!,
    },
    noopLog,
  );
  return app;
}

async function saveContentLanguages(app: Hono, value: unknown, cookie?: string) {
  const read = await send(app, "GET", "/management-api/venue-languages");
  expect(read.status).toBe(200);
  const { content: expected } = await read.json();
  return send(app, "PUT", "/management-api/venue-languages", {
    cookie,
    body: { content: { expected, value } },
  });
}

/** A live kitchen course of the seeded venue. */
async function seedRouting(): Promise<{ courseId: string }> {
  return withTransaction(suite.db, async (tx) => {
    const course = await createCourse(tx, { name: `Course ${crypto.randomUUID()}` });
    return { courseId: course.id };
  });
}

describe("content-language configuration", () => {
  beforeEach(async () => {
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.contentLanguages', null, '$.defaultContentLanguage', null) where module = 'venue'`,
    );
  });

  it("uses the venue fallback with unset languages and preserves stored names in other languages", async () => {
    const app = mountApp("es-ES");
    const created = await send(app, "POST", "/management-api/menus", {
      body: { name: "Venue fallback menu", names: { en: "Stored English menu" } },
    });
    expect(created.status).toBe(201);
    const { id: menuId } = (await created.json()) as { id: string };
    const disabledEdit = await send(app, "PATCH", `/management-api/menus/${menuId}`, {
      body: { names: { en: "Changed English menu" } },
    });
    expect(disabledEdit.status).toBe(400);
    expect(await disabledEdit.json()).toMatchObject({
      error: { code: "content.translation_invalid" },
    });
    const response = await send(app, "PATCH", `/management-api/menus/${menuId}`, {
      body: { names: { es: "Spanish menu" } },
    });
    expect(response.status).toBe(204);
    const root = await menuRootVia(app, menuId);
    expect(await (await send(app, "GET", `/management-api/sections/${root}`)).json()).toMatchObject(
      {
        names: { en: "Stored English menu", es: "Spanish menu" },
      },
    );
  });

  it("starts from the configured site language and saves additional content languages", async () => {
    const app = mountWithVenueDefaults("en-GB");
    const initial = await send(app, "GET", "/management-api/content-languages");
    expect(initial.status).toBe(200);
    expect(await initial.json()).toEqual({ defaultLanguage: "en", languages: ["en"] });
    const settings = { defaultLanguage: "en", languages: ["en", "fr", "ca"] };
    expect((await saveContentLanguages(app, settings)).status).toBe(200);
    expect(await (await send(app, "GET", "/management-api/content-languages")).json()).toEqual(
      settings,
    );
    expect((await suite.db.select().from(settingsTable))[0]!.updatedBy).toBe(managerPersonId);
  });

  it("switches the default over a partial customer name without copying staff or kitchen text", async () => {
    const app = mountWithVenueDefaults("en-GB");
    const created = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "ES potatoes",
        kitchenName: "KITCHEN POTATOES",
        customerName: { en: "Potatoes" },
        pricingUnit: "each",
        unitPrice: "2.00",
      },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const before = (await suite.db.execute(sql`select * from products where id = ${id}`)).rows;
    const response = await saveContentLanguages(app, {
      defaultLanguage: "es",
      languages: ["en", "es"],
    });
    expect(response.status).toBe(200);
    expect(await (await send(app, "GET", "/management-api/content-languages")).json()).toEqual({
      defaultLanguage: "es",
      languages: ["es", "en"],
    });
    expect((await suite.db.execute(sql`select * from products where id = ${id}`)).rows).toEqual(
      before,
    );
  });

  it("exposes language choices to public content readers without a management session", async () => {
    const app = mountApp("en-GB");
    const response = await send(app, "GET", "/api/content-languages", { cookie: null });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ defaultLanguage: "en", languages: ["en"] });
  });

  it("shares current box addresses only with local readers asking for them", async () => {
    const app = mountApp("en-GB");
    const main = { nodeId: "A", contactUrl: "https://main.test" };
    const spare = { nodeId: "B", contactUrl: "https://spare.test" };
    const route = "/api/content-languages?servers=1";
    const languages = { defaultLanguage: "en", languages: ["en"] };
    const primary = { nodeId: "A", url: main.contactUrl, standing: "serving-primary" };
    await holdChartNamingMainBox(suite.db, main, spare);
    expect(await (await app.request(route)).json()).toEqual({
      ...languages,
      servers: [primary, { nodeId: "B", url: spare.contactUrl, standing: "serving-secondary" }],
    });
    expect(await (await app.request(route, {}, { remoteStaff: true })).json()).toEqual(languages);
    expect(await (await app.request("/api/content-languages")).json()).toEqual(languages);
    await writeNodeMembership(
      suite.db,
      signedMembershipDoc(2, {
        nodes: [
          { ...main, standing: "serving-primary" },
          { ...spare, standing: "evicted" },
        ],
      }),
    );
    expect(await (await app.request(route)).json()).toEqual({ ...languages, servers: [primary] });
  });

  it("reads only committed public languages while a venue write is open", async () => {
    const app = mountWithVenueDefaults("en-GB");
    const read = () => send(app, "GET", "/api/content-languages", { cookie: null });
    const response = await readDuringWrite(
      suite.db,
      (tx) =>
        tx.execute(
          sql`update settings set doc = json_set(doc, '$.contentLanguages', json('["es"]'), '$.defaultContentLanguage', 'es') where module = 'venue'`,
        ),
      read,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ defaultLanguage: "en", languages: ["en"] });
    expect(await (await read()).json()).toEqual({ defaultLanguage: "es", languages: ["es"] });
  });

  it("requires a management session for language choices and has retired the old write route", async () => {
    const app = mountWithVenueDefaults();
    expect(
      (await send(app, "GET", "/management-api/content-languages", { cookie: null })).status,
    ).toBe(401);
    const config = { defaultLanguage: "es", languages: ["es", "fr"] };
    expect(
      (await send(app, "PUT", "/management-api/content-languages", { body: config })).status,
    ).toBe(404);
  });

  it("saves a new product without customer text in the configured default", async () => {
    const app = mountApp("en-GB");
    const product = {
      categoryId: null,
      name: "Bread roll",
      customerName: { fr: "Pain" },
      pricingUnit: "each",
      unitPrice: "2.00",
    };
    const missing = await send(app, "POST", "/management-api/products", { body: product });
    expect(missing.status).toBe(201);
    const saved = (await missing.json()) as { id: string; customerName: unknown };
    expect(saved.customerName).toEqual({ fr: "Pain" });
    const read = await send(app, "GET", `/management-api/products/${saved.id}/editor`);
    expect(read.status).toBe(200);
    expect(((await read.json()) as { customerName: unknown }).customerName).toEqual({ fr: "Pain" });
    expect(
      (
        await send(app, "POST", "/management-api/products", {
          body: { ...product, name: "Bread roll with English text", customerName: { en: "Bread" } },
        })
      ).status,
    ).toBe(201);
  });

  it.each([
    [{ en: " Potatoes ", es: "  " }, { en: "Potatoes" }],
    [{}, null],
    [null, null],
    [{ fr: "FR potatoes" }, { fr: "FR potatoes" }],
  ])(
    "creates optional customer maps through the direct product API: %j",
    async (customerName, expected) => {
      const app = mountWithVenueDefaults("es-ES");
      const configured = await saveContentLanguages(app, {
        defaultLanguage: "es",
        languages: ["es", "en"],
      });
      expect(configured.status).toBe(200);
      const response = await send(app, "POST", "/management-api/products", {
        body: {
          categoryId: null,
          name: "ES potatoes",
          customerName,
          pricingUnit: "each",
          unitPrice: "2.00",
        },
      });
      expect(response.status).toBe(201);
      const created = (await response.json()) as {
        id: string;
        name: string;
        customerName: unknown;
      };
      expect(created.name).toBe("ES potatoes");
      expect(created.customerName).toEqual(expected);
      const read = await send(app, "GET", `/management-api/products/${created.id}/editor`);
      expect(read.status).toBe(200);
      expect(((await read.json()) as { customerName: unknown }).customerName).toEqual(expected);
    },
  );

  it.each([{ EN: "Potatoes" }, { en: "é".repeat(2049) }])(
    "refuses malformed or oversized direct product maps atomically",
    async (customerName) => {
      const app = mountApp("en-GB");
      const before = (await suite.db.execute(sql`select * from products`)).rows;
      const response = await send(app, "POST", "/management-api/products", {
        body: {
          categoryId: null,
          name: "ES potatoes",
          customerName,
          pricingUnit: "each",
          unitPrice: "2.00",
        },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "content.translation_invalid", params: {} },
      });
      expect((await suite.db.execute(sql`select * from products`)).rows).toEqual(before);
    },
  );

  const BARCELONA: ContentLanguageRules = {
    required: ["ca", "es"],
    official: ["es", "ca", "gl", "eu"],
  };

  it("lets a venue with no required language remove any language but its default", async () => {
    const app = mountWithVenueDefaults("es-ES", { required: [], official: BARCELONA.official });
    for (const settings of [
      { defaultLanguage: "es", languages: ["es", "ca", "en"] },
      { defaultLanguage: "es", languages: ["es"] },
    ])
      expect((await saveContentLanguages(app, settings)).status).toBe(200);
  });

  it("answers the venue's content-language rules and area note to a manager", async () => {
    const requiredNote = {
      area: { en: "Catalonia", es: "ES Catalonia" },
      reason: { en: "Required for menus.", es: "Menus required." },
    };
    const response = await send(
      mountApp("es-ES", BARCELONA, requiredNote),
      "GET",
      "/management-api/content-language-rules",
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ...BARCELONA, requiredNote });
  });

  it("answers no rules when none were worked out for the venue", async () => {
    const response = await send(mountApp(), "GET", "/management-api/content-language-rules");
    expect(await response.json()).toEqual({ required: [], official: [], requiredNote: null });
  });

  it("answers the rules only under the content-languages read's authorisation", async () => {
    const app = mountApp("es-ES", BARCELONA);
    expect(
      (await send(app, "GET", "/management-api/content-language-rules", { cookie: null })).status,
    ).toBe(401);
    for (const path of ["content-languages", "content-language-rules"])
      expect(
        (await send(app, "GET", `/management-api/${path}`, { cookie: staffCookie })).status,
        path,
      ).toBe(403);
  });

  it.each([
    null,
    {},
    { defaultLanguage: "es", languages: "es" },
    { defaultLanguage: "es", languages: [4] },
  ])("rejects malformed language configuration %j", async (body) => {
    expect((await saveContentLanguages(mountWithVenueDefaults(), body)).status).toBe(400);
  });
});

describe("the missing-translations report", () => {
  const PATH = "/management-api/content-translation-gaps";

  beforeEach(async () => {
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.contentLanguages', null, '$.defaultContentLanguage', null) where module = 'venue'`,
    );
  });

  it("answers a manager each enabled language's gaps under the saved configuration", async () => {
    const app = mountWithVenueDefaults("es-ES");
    const settings = { defaultLanguage: "es", languages: ["es", "ca", "en"] };
    expect((await saveContentLanguages(app, settings)).status).toBe(200);
    const beforeCountResponse = await send(app, "GET", PATH);
    expect(beforeCountResponse.status).toBe(200);
    const beforeCounts = (await beforeCountResponse.json()) as {
      language: string;
      count: number;
    }[];
    const created = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "STAFF Bread gap report",
        customerName: { es: "CLIENT-ES Tomato bread" },
        kitchenName: "KITCHEN Bread",
        pricingUnit: "each",
        unitPrice: "3",
      },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    const response = await send(app, "GET", PATH);
    expect(response.status).toBe(200);
    const report = (await response.json()) as { language: string; count: number }[];
    expect(report.map((entry) => entry.language)).toEqual(["es", "ca", "en"]);
    const stored = await suite.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, id));
    expect(stored).toEqual([{ id }]);
    expect(report).toEqual(
      beforeCounts.map(({ language, count }) => ({
        language,
        count: count + (language === "es" ? 0 : 1),
      })),
    );
  });

  it("answers the report only under the content-languages read's authorisation", async () => {
    const app = mountApp("es-ES");
    expect((await send(app, "GET", PATH, { cookie: null })).status).toBe(401);
    expect((await send(app, "GET", PATH, { cookie: staffCookie })).status).toBe(403);
  });
});

/** JSON POST/PATCH helper with the manager cookie unless overridden. */
async function send(
  app: Hono,
  method: "POST" | "PATCH" | "GET" | "DELETE" | "PUT",
  path: string,
  opts: { body?: unknown; cookie?: string | null } = {},
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const cookie = opts.cookie === undefined ? managerCookie : opts.cookie;
  if (cookie !== null) headers["cookie"] = cookie;
  return app.request(path, {
    method,
    headers,
    ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
  });
}

async function createMenuVia(app: Hono, name: string): Promise<string> {
  const res = await send(app, "POST", "/management-api/menus", { body: { name } });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

interface MenuPriceRow {
  menuItemId: string;
  productId: string;
  override: string | null;
  effectivePrice: string;
  available: boolean;
}

async function menuPricesVia(app: Hono, menuId: string): Promise<MenuPriceRow[]> {
  const res = await send(app, "GET", `/management-api/menus/${menuId}/read?part=prices`);
  expect(res.status).toBe(200);
  const result = (await res.json()) as { prices: { status: number; body: MenuPriceRow[] } };
  expect(result.prices.status).toBe(200);
  return result.prices.body;
}

/** The top-level list the menu was created with. */
async function menuRootVia(app: Hono, menuId: string): Promise<string> {
  const structure = await send(app, "GET", `/management-api/menus/${menuId}/structure`);
  return ((await structure.json()) as { rootSectionId: string }).rootSectionId;
}

async function offerVia(
  app: Hono,
  menuId: string,
  productId: string,
  grossPrice: string | null = null,
): Promise<string> {
  const rootSectionId = await menuRootVia(app, menuId);
  const member = await send(app, "POST", `/management-api/sections/${rootSectionId}/members`, {
    body: { ref: { kind: "product", productId } },
  });
  expect(member.status).toBe(201);
  const itemId = (await menuPricesVia(app, menuId)).find(
    (row) => row.productId === productId,
  )!.menuItemId;
  if (grossPrice !== null) {
    const priced = await send(app, "PATCH", `/management-api/menus/${menuId}/items/${itemId}`, {
      body: { grossPrice },
    });
    expect(priced.status).toBe(204);
  }
  return itemId;
}

async function createCategoryVia(app: Hono, name: string): Promise<string> {
  const res = await send(app, "POST", "/management-api/categories", { body: { name } });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function createNamedProductVia(app: Hono, name: string): Promise<string> {
  const res = await send(app, "POST", "/management-api/products", {
    body: {
      categoryId: null,
      name: name,
      pricingUnit: "each",
      unitPrice: "1.00",
    },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe("product deletion route boundaries", () => {
  beforeEach(async () => {
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.contentLanguages', null, '$.defaultContentLanguage', null) where module = 'venue'`,
    );
  });

  async function deleteThroughFolders(app: Hono, productId: string) {
    const response = await send(app, "POST", "/management-api/folders/delete", {
      body: { productIds: [productId], categoryIds: [], contents: "delete" },
    });
    expect(response.status).toBe(204);
  }

  async function publishedProduct(app: Hono) {
    const name = `Archive dish ${crypto.randomUUID()}`;
    const productId = await createNamedProductVia(app, name);
    const menuName = `Archive menu ${crypto.randomUUID()}`;
    const menuId = await createMenuVia(app, menuName);
    await offerVia(app, menuId, productId);
    const preview = await send(app, "GET", `/management-api/menus/${menuId}/preview`);
    expect(preview.status).toBe(200);
    const { hash } = (await preview.json()) as MenuPreview;
    const published = await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
      body: { expectedHash: hash },
    });
    expect(published.status).toBe(200);
    return { productId, name, menuId, menuName };
  }

  it("answers an editor restore of a deleted product with 409 product.deleted", async () => {
    const app = mountApp();
    const productId = await createNamedProductVia(app, `Archived ${crypto.randomUUID()}`);
    await deleteThroughFolders(app, productId);
    expect(
      (
        await suite.db.execute(
          sql`select person_id from activity_log where kind = 'product.deleted' and subject_id = ${productId}`,
        )
      ).rows,
    ).toEqual([{ person_id: managerPersonId }]);
    const response = await saveEditorFixture(app, productId, { active: true });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "product.deleted", params: { productId } },
    });
    expect(
      (await suite.db.execute(sql`select active from products where id = ${productId}`)).rows,
    ).toEqual([{ active: 0 }]);
  });

  it.each(["editor", "folders", "preview"] as const)(
    "answers a %s deletion on a published menu with 409 and its menu name",
    async (route) => {
      const app = mountApp();
      const { productId, name, menuId, menuName } = await publishedProduct(app);
      const response =
        route === "preview"
          ? await send(app, "POST", "/management-api/products/menus", {
              body: { productIds: [productId], checkDelete: true },
            })
          : route === "editor"
            ? await saveEditorFixture(app, productId, { active: false })
            : await send(app, "POST", "/management-api/folders/delete", {
                body: { productIds: [productId], categoryIds: [], contents: "delete" },
              });
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: {
          code: "product.on_live_menu",
          params: {
            products: [{ id: productId, name }],
            menus: [{ id: menuId, name: menuName }],
          },
        },
      });
      expect(
        (await suite.db.execute(sql`select active from products where id = ${productId}`)).rows,
      ).toEqual([{ active: 1 }]);
    },
  );

  it("deletes through the editor while preserving its stored disabled course", async () => {
    const app = mountApp();
    const productId = await createNamedProductVia(app, `Course archive ${crypto.randomUUID()}`);
    const { courseId } = await seedRouting();
    expect((await saveEditorFixture(app, productId, { courseId })).status).toBe(200);
    await suite.db.execute(sql`update kitchen_courses set active = false where id = ${courseId}`);
    const response = await saveEditorFixture(app, productId, { active: false });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: productId, active: false, courseId });
    expect(
      (
        await suite.db.execute(
          sql`select person_id from activity_log where kind = 'product.deleted' and subject_id = ${productId}`,
        )
      ).rows,
    ).toEqual([{ person_id: managerPersonId }]);
    expect(
      (await suite.db.execute(sql`select active, course_id from products where id = ${productId}`))
        .rows,
    ).toEqual([{ active: 0, course_id: courseId }]);
  });

  it("answers an extras-list create naming a deleted product with 409 product.deleted", async () => {
    const app = mountApp();
    const productId = await createNamedProductVia(app, `Archived extra ${crypto.randomUUID()}`);
    await deleteThroughFolders(app, productId);
    const response = await send(app, "POST", "/management-api/modifiers/extras", {
      body: { name: "Archived extras", items: [{ productId }] },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "product.deleted", params: { productId, field: "items.0.productId" } },
    });
  });
});

describe("mountMenuApi — menus", () => {
  it("POST /management-api/menus creates one (201)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/menus", {
      body: { name: "Summer menu" },
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      id: string;
      name: string;
      active: boolean;
    };
    expect(body.name).toBe("Summer menu");
    expect(body.active).toBe(true);
    expect(body).not.toHaveProperty("version");
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("POST /management-api/menus with a missing/non-string name → management.request_invalid 400", async () => {
    const missing = await send(mountApp(), "POST", "/management-api/menus", { body: {} });
    expect(missing.status).toBe(400);
    expect((await missing.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });

    const nonString = await send(mountApp(), "POST", "/management-api/menus", {
      body: { name: 123 },
    });
    expect(nonString.status).toBe(400);
  });

  it.each(["", "   "])(
    "POST /management-api/menus with a blank name %j → management.request_invalid 400, no menu written",
    async (name) => {
      const count = async () =>
        (await suite.db.execute<{ n: number }>(sql`select count(*) as n from menus`)).rows[0]!.n;
      const before = await count();
      const res = await send(mountApp(), "POST", "/management-api/menus", { body: { name } });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "name" } },
      });
      expect(await count()).toBe(before);
    },
  );

  it.each(["create", "rename"] as const)(
    "refuses a taken menu name on %s with the name field and no writes",
    async (mode) => {
      const app = mountApp();
      await createMenuVia(app, "Unique held menu");
      const other = await createMenuVia(app, "Unique other menu");
      const before = await (await send(app, "GET", "/management-api/menus")).json();
      const response = await send(
        app,
        mode === "create" ? "POST" : "PATCH",
        mode === "create" ? "/management-api/menus" : `/management-api/menus/${other}`,
        { body: { name: "  UNIQUE HELD MENU  " } },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({
        error: { code: "menu.name_taken", params: { field: "name" } },
      });
      expect(await (await send(app, "GET", "/management-api/menus")).json()).toEqual(before);
    },
  );

  it("POST /management-api/menus unauthenticated → 401", async () => {
    const res = await send(mountApp(), "POST", "/management-api/menus", {
      body: { name: "No cookie" },
      cookie: null,
    });
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management_session.required" },
    });
  });

  it("POST /management-api/menus as a staff-role session → 403 authorization.not_permitted", async () => {
    const res = await send(mountApp(), "POST", "/management-api/menus", {
      body: { name: "Refused" },
      cookie: staffCookie,
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
  });

  it("GET /management-api/menus lists them (200)", async () => {
    const app = mountApp();
    await createMenuVia(app, "Listable menu");
    const res = await send(app, "GET", "/management-api/menus");
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { name: string }[];
    expect(rows.some((r) => r.name === "Listable menu")).toBe(true);
  });

  it("GET /management-api/menus unauthenticated → 401", async () => {
    const res = await send(mountApp(), "GET", "/management-api/menus", { cookie: null });
    expect(res.status).toBe(401);
  });

  const duplicatePath = (id: string) => `/management-api/menus/${id}/duplicate`;
  const menuCount = async () =>
    (await suite.db.execute<{ n: number }>(sql`select count(*) as n from menus`)).rows[0]!.n;

  it("POST /management-api/menus/:id/duplicate answers 201 with the copy, which GET then lists", async () => {
    const app = mountApp();
    const source = await createMenuVia(app, "Duplicable lunch");
    const res = await send(app, "POST", duplicatePath(source), {
      body: { name: "Duplicable lunch (copy)" },
    });
    expect(res.status).toBe(201);
    const copy = (await res.json()) as { id: string; name: string; active: boolean };
    expect(copy).toMatchObject({ name: "Duplicable lunch (copy)", active: true });
    expect(copy.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(copy.id).not.toBe(source);
    const rows = (await (await send(app, "GET", "/management-api/menus")).json()) as {
      id: string;
      name: string;
    }[];
    expect(rows.find((r) => r.id === copy.id)?.name).toBe("Duplicable lunch (copy)");
    expect(rows.find((r) => r.id === source)?.name).toBe("Duplicable lunch");
  });

  it("refuses a copy name already held by another menu with an inline name refusal", async () => {
    const app = mountApp();
    const source = await createMenuVia(app, "Copy source");
    await createMenuVia(app, "Taken copy name");
    const before = await menuCount();
    const response = await send(app, "POST", duplicatePath(source), {
      body: { name: "  tAKEN COPY NAME  " },
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "menu.name_taken", params: { field: "name" } },
    });
    expect(await menuCount()).toBe(before);
    const rows = await (await send(app, "GET", "/management-api/menus")).json();
    expect(rows).toContainEqual(expect.objectContaining({ id: source, name: "Copy source" }));
  });

  it("POST /management-api/menus/:id/duplicate unauthenticated → 401, nothing written", async () => {
    const app = mountApp();
    const source = await createMenuVia(app, "Unauthenticated source");
    const before = await menuCount();
    const res = await send(app, "POST", duplicatePath(source), {
      body: { name: "Copy" },
      cookie: null,
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "management_session.required" } });
    expect(await menuCount()).toBe(before);
  });

  it("POST /management-api/menus/:id/duplicate as a staff-role session → 403 authorization.not_permitted, nothing written", async () => {
    const app = mountApp();
    const source = await createMenuVia(app, "Staff source");
    const before = await menuCount();
    const res = await send(app, "POST", duplicatePath(source), {
      body: { name: "Copy" },
      cookie: staffCookie,
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    expect(await menuCount()).toBe(before);
  });

  it("POST /management-api/menus/:id/duplicate of an unknown menu → 404 menu.not_found, nothing written", async () => {
    const before = await menuCount();
    const missing = crypto.randomUUID();
    const res = await send(mountApp(), "POST", duplicatePath(missing), {
      body: { name: "Copy" },
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({
      error: { code: "menu.not_found", params: { menuId: missing } },
    });
    expect(await menuCount()).toBe(before);
  });

  it("POST /management-api/menus/:id/duplicate with a malformed id → 400 shared.invalid_id, nothing written", async () => {
    const before = await menuCount();
    const res = await send(mountApp(), "POST", duplicatePath("bad-id"), { body: { name: "Copy" } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "shared.invalid_id", params: { kind: "MenuId", value: "bad-id" } },
    });
    expect(await menuCount()).toBe(before);
  });

  it.each([undefined, 123, "", "   "])(
    "POST /management-api/menus/:id/duplicate with the name %j → 400 management.request_invalid, nothing written",
    async (name) => {
      const app = mountApp();
      const source = await createMenuVia(app, "Blank-name source");
      const before = await menuCount();
      const res = await send(app, "POST", duplicatePath(source), { body: { name } });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "name" } },
      });
      expect(await menuCount()).toBe(before);
    },
  );
});

describe("mountMenuApi — the venue's menus", () => {
  beforeEach(async () => {
    await suite.db.execute(sql`update menus set is_default = 0`);
  });

  const defaultPath = () => "/management-api/venue-default-menu";

  it("PUT default-menu sets the default (204)", async () => {
    const app = mountApp();
    const house = await createMenuVia(app, "House");
    const day = await createMenuVia(app, "Daily");
    await send(app, "PUT", defaultPath(), { body: { menuId: house } });
    const res = await send(app, "PUT", defaultPath(), { body: { menuId: day } });
    expect(res.status).toBe(204);
    const rows = await suite.db.execute<{ menu_id: string }>(
      sql`select id as menu_id from menus where is_default = 1`,
    );
    expect(rows.rows).toEqual([{ menu_id: day }]);
  });

  it("no longer answers the old /management-api/venue/default-menu path", async () => {
    const app = mountApp();
    const house = await createMenuVia(app, "House");
    const res = await send(app, "PUT", "/management-api/venue/default-menu", {
      body: { menuId: house },
    });
    expect(res.status).toBe(404);
    const rows = await suite.db.execute<{ menu_id: string }>(
      sql`select id as menu_id from menus where is_default = 1`,
    );
    expect(rows.rows).toEqual([]);
  });

  it("answers 409 when a set menu is named as the default or in ordinary prices", async () => {
    const app = mountApp();
    const { id } = await withTransaction(suite.db, (tx) =>
      createMenu(tx, {
        name: "Lunch set",
        kind: "set_menu",
        setPrice: "14.00",
      }),
    );
    const refusal = { error: { code: "set_menu.wrong_place", params: { menuId: id } } };
    const response = await send(app, "PUT", defaultPath(), { body: { menuId: id } });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual(refusal);
    const read = await send(app, "GET", `/management-api/menus/${id}/read?part=prices`);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ prices: { status: 409, body: refusal } });
  });

  it("PUT default-menu with a missing/non-string menuId → management.request_invalid 400", async () => {
    const app = mountApp();
    const res = await send(app, "PUT", defaultPath(), { body: {} });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "menuId" } },
    });
  });

  it("PUT default-menu with a valid-but-nonexistent menuId → menu.not_found 400", async () => {
    const app = mountApp();
    const res = await send(app, "PUT", defaultPath(), {
      body: { menuId: "00000000-0000-0000-0000-000000000000" },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "menu.not_found" } });
  });
});

describe("mountMenuApi — categories", () => {
  it("POST /management-api/categories creates one (201)", async () => {
    const res = await send(mountApp(), "POST", "/management-api/categories", {
      body: { name: " ES drinks " },
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      id: string;
      name: string;
      parentId: string | null;
    };
    expect(body).toMatchObject({ name: "ES drinks", parentId: null });
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("POST /management-api/categories under a parent that does not exist → 400 category.not_found", async () => {
    const missing = crypto.randomUUID();
    const res = await send(mountApp(), "POST", "/management-api/categories", {
      body: { name: `Orphan ${crypto.randomUUID()}`, parentId: missing },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "category.not_found", params: { categoryId: missing } },
    });
  });

  it("refuses a translated-object category name", async () => {
    const res = await send(mountApp(), "POST", "/management-api/categories", {
      body: { name: { en: "Drinks" } },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });
  });

  it("refuses a blank category name on create and on rename with category.invalid (400)", async () => {
    const app = mountApp();
    const blank = await send(app, "POST", "/management-api/categories", { body: { name: "  " } });
    expect(blank.status).toBe(400);
    expect(await blank.json()).toMatchObject({
      error: { code: "category.invalid", params: { field: "name" } },
    });
    const id = await createCategoryVia(app, "Kept");
    const renamed = await send(app, "PATCH", `/management-api/categories/${id}`, {
      body: { name: "" },
    });
    expect(renamed.status).toBe(400);
    expect(await renamed.json()).toMatchObject({
      error: { code: "category.invalid", params: { field: "name" } },
    });
  });

  it("POST /management-api/categories with a missing name → management.request_invalid 400", async () => {
    const res = await send(mountApp(), "POST", "/management-api/categories", { body: {} });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "name" } },
    });
  });

  it("GET /management-api/categories lists them (200)", async () => {
    const app = mountApp();
    await send(app, "POST", "/management-api/categories", {
      body: { name: "Puddings" },
    });
    const res = await send(app, "GET", "/management-api/categories");
    expect(res.status).toBe(200);
    const rows = (await res.json()) as { name: string }[];
    expect(rows.some((r) => r.name === "Puddings")).toBe(true);
  });
});

describe("unique category and product names", () => {
  // The database is shared by every describe here, so each name carries a tag of its own.
  const tag = () => crypto.randomUUID().slice(0, 8);
  async function refused(response: Response, code: string, params: Record<string, unknown>) {
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code, params } });
  }

  it("answers a duplicate sibling category on create, rename and move with category.name_taken (409)", async () => {
    const app = mountApp();
    const name = `Mains ${tag()}`;
    const first = await createCategoryVia(app, name);
    await refused(
      await send(app, "POST", "/management-api/categories", {
        body: { name: ` ${name.toUpperCase()} ` },
      }),
      "category.name_taken",
      { field: "name", name: name.toUpperCase() },
    );
    const other = await createCategoryVia(app, `Other ${tag()}`);
    await refused(
      await send(app, "PATCH", `/management-api/categories/${other}`, { body: { name } }),
      "category.name_taken",
      { field: "name", name },
    );
    const holder = await createCategoryVia(app, `Holder ${tag()}`);
    const nested = await send(app, "POST", "/management-api/categories", {
      body: { name, parentId: holder },
    });
    expect(nested.status).toBe(201);
    const nestedId = ((await nested.json()) as { id: string }).id;
    await refused(
      await send(app, "POST", "/management-api/folders/move", {
        body: { productIds: [], categoryIds: [nestedId], to: null },
      }),
      "category.name_taken",
      { field: "name", name },
    );
    await refused(
      await send(app, "POST", "/management-api/folders/delete", {
        body: {
          productIds: [],
          categoryIds: [holder],
          contents: "move_up",
          shown: [
            { id: holder, folders: 1, products: 0, activeProducts: 0, routes: 0, ownRoutes: 0 },
          ],
        },
      }),
      "category.name_taken",
      { field: "name", name },
    );
    expect((await send(app, "GET", `/management-api/categories/${first}`)).status).toBe(200);
  });

  it("refuses duplicate Active product names on create and rename, and refuses reactivation of an archived duplicate", async () => {
    const app = mountApp();
    const name = `ES coffee ${tag()}`;
    await createNamedProductVia(app, name);
    const body = {
      categoryId: null,
      name: name.toLowerCase(),
      pricingUnit: "each",
      unitPrice: "1.00",
    };
    await refused(
      await send(app, "POST", "/management-api/products", { body }),
      "product.name_taken",
      { field: "name", name: name.toLowerCase() },
    );
    const other = await createNamedProductVia(app, `Tea ${tag()}`);
    await refused(await saveEditorFixture(app, other, { name }), "product.name_taken", {
      field: "name",
      name,
    });
    const inactive = await send(app, "POST", "/management-api/products", {
      body: { ...body, active: false },
    });
    expect(inactive.status).toBe(201);
    const inactiveId = ((await inactive.json()) as { id: string }).id;
    const restore = await saveEditorFixture(app, inactiveId, { active: true });
    expect(restore.status).toBe(409);
    expect(await restore.json()).toEqual({
      error: { code: "product.deleted", params: { productId: inactiveId } },
    });
  });

  it("refuses sibling variant clashes while accepting a variant named like another product", async () => {
    const app = mountApp();
    const name = `Water ${tag()}`;
    await createNamedProductVia(app, name);
    const unitId = (
      await suite.db.execute<{ id: string }>(sql`select id from units where seed_key = 'each'`)
    ).rows[0]!.id;
    const variant = (variantName: string) => ({
      name: variantName,
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: null,
      available: true,
      active: true,
    });
    const body = {
      name: `Soft drink ${tag()}`,
      customerName: null,
      description: null,
      kitchenName: null,
      image: null,
      unitId,
      unitPrice: "2.00",
      active: true,
      available: true,
      ordering: "public",
      takeawayVatRate: "21.00",
      variants: [variant(name), variant(name.toLowerCase())],
      categoryId: null,
      modifiers: [],
      allergens: null,
      dietaryDeclarations: [],
    };
    const path = `/management-api/products/editor`;
    await refused(await send(app, "POST", path, { body }), "product.name_taken", {
      field: "variants.1.name",
      name: name.toLowerCase(),
    });
    const accepted = await send(app, "POST", path, {
      body: { ...body, variants: [variant(`ES small ${tag()}`), variant(name)] },
    });
    expect(accepted.status).toBe(201);
    const saved = (await accepted.json()) as { id: string };
    const editor = await send(app, "GET", `/management-api/products/${saved.id}/editor`);
    expect(editor.status).toBe(200);
    expect(await editor.json()).toMatchObject({
      variants: [{ name: expect.any(String) }, { name }],
    });
  });
});

describe("mountMenuApi — labels", () => {
  it("has no labels routes", async () => {
    const app = mountApp();
    const productId = await createNamedProductVia(app, "Stout");
    for (const [method, path] of [
      ["GET", "/management-api/labels"],
      ["POST", "/management-api/labels"],
      // Not a uuid, so a surviving handler would refuse it with 400 before any lookup.
      ["PATCH", "/management-api/labels/not-a-uuid"],
      ["DELETE", "/management-api/labels/not-a-uuid"],
      ["GET", `/management-api/products/${productId}/labels`],
      ["PUT", `/management-api/products/${productId}/labels`],
    ] as const) {
      const body = method === "GET" || method === "DELETE" ? {} : { body: { name: "X" } };
      const res = await send(app, method, path, body);
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });

  it("refuses a product editor save that still carries labelIds", async () => {
    const app = mountApp();
    const productId = await createNamedProductVia(app, "Cider");
    const editorPath = `/management-api/products/${productId}/editor`;
    const value = (await (await send(app, "GET", editorPath)).json()) as Record<string, unknown>;
    expect(value).not.toHaveProperty("labelIds");
    expect((await send(app, "PUT", editorPath, { body: value })).status).toBe(200);
    const res = await send(app, "PUT", editorPath, { body: { ...value, labelIds: [] } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "labelIds" } },
    });
  });
});

describe("dashboard product availability", () => {
  const path = "/management-api/products/availability";
  const productId = crypto.randomUUID();

  it("requires menu management permission to change availability", async () => {
    for (const [cookie, status, code] of [
      [null, 401, "management_session.required"],
      [staffCookie, 403, "authorization.not_permitted"],
    ] as const) {
      const response = await send(mountApp(), "PUT", path, {
        cookie,
        body: { productIds: [productId], available: false },
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
  });

  it.each([
    [null, "productIds"],
    [[productId], "productIds"],
    [{ productIds: [], available: false }, "productIds"],
    [{ productIds: [productId, productId], available: false }, "productIds"],
    [{ productIds: [productId, productId.toUpperCase()], available: false }, "productIds"],
    [{ productIds: [1], available: false }, "productIds"],
    [{ productIds: [productId] }, "available"],
    [{ productIds: [productId], available: null }, "available"],
  ])("refuses an invalid availability body %j", async (body, field) => {
    const response = await send(mountApp(), "PUT", path, { body });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field } },
    });
  });

  it("distinguishes a malformed product ID from an unknown ID", async () => {
    const app = mountApp();
    const malformed = await send(app, "PUT", path, {
      body: { productIds: ["not-a-uuid"], available: false },
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      error: { code: "shared.invalid_id", params: { kind: "ProductId", value: "not-a-uuid" } },
    });
    const unknown = await send(app, "PUT", path, {
      body: { productIds: [productId], available: false },
    });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({
      error: { code: "product.not_found", params: { productId } },
    });
  });

  it("leaves the first product available when the batch's next product is deleted", async () => {
    const app = mountApp();
    const first = await createNamedProductVia(app, "Available tea");
    const deleted = await createNamedProductVia(app, "Deleted tea");
    const deletion = await send(app, "POST", "/management-api/folders/delete", {
      body: { productIds: [deleted], categoryIds: [], contents: "delete" },
    });
    expect(deletion.status).toBe(204);
    const response = await send(app, "PUT", path, {
      body: { productIds: [first, deleted], available: false },
    });
    expect(response.status).toBe(409);
    expect(response.headers.has("x-waitron-menu-revision")).toBe(false);
    expect(await response.json()).toEqual({
      error: { code: "product.deleted", params: { productId: deleted } },
    });
    const unknown = await send(app, "PUT", path, {
      body: { productIds: [deleted, productId], available: false },
    });
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toEqual({
      error: { code: "product.not_found", params: { productId } },
    });
    const stored = await send(app, "GET", "/management-api/products");
    expect(stored.headers.get("x-waitron-menu-revision")).toBe(
      deletion.headers.get("x-waitron-menu-revision"),
    );
    expect(await stored.json()).toContainEqual(
      expect.objectContaining({ id: first, available: true }),
    );
  });
});

describe("mountMenuApi — products", () => {
  it("GET /management-api/products lists active top-level products", async () => {
    const app = mountApp();
    const res = await send(app, "GET", `/management-api/products`);
    expect(res.status).toBe(200);
    const stored = suite.db.all<{ id: string }>(
      sql`select id from products where parent_id is null and active order by id`,
    );
    expect(((await res.json()) as { id: string }[]).map(({ id }) => id).sort()).toEqual(
      stored.map(({ id }) => id),
    );
  });

  it("offers one product on two menus with independent section and price", async () => {
    const app = mountApp();
    const upstairsMenuId = await createMenuVia(app, "Upstairs drinks");
    const downstairsMenuId = await createMenuVia(app, "Downstairs drinks");
    const createdProduct = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Negroni",
        customerName: { en: "Negroni", es: "Negroni" },
        pricingUnit: "each",
        unitPrice: "0.00",
      },
    });
    const productId = ((await createdProduct.json()) as { id: string }).id;

    const upstairsItemId = await offerVia(app, upstairsMenuId, productId, "11.00");
    const downstairsItemId = await offerVia(app, downstairsMenuId, productId, "9.00");

    expect((await menuPricesVia(app, upstairsMenuId))[0]).toMatchObject({
      productId,
      override: "11.00",
    });
    expect((await menuPricesVia(app, downstairsMenuId))[0]).toMatchObject({
      productId,
      override: "9.00",
    });

    expect(
      (
        await send(
          app,
          "PATCH",
          `/management-api/menus/${upstairsMenuId}/items/${upstairsItemId}`,
          { body: { grossPrice: "12.50" } },
        )
      ).status,
    ).toBe(204);
    expect((await menuPricesVia(app, upstairsMenuId))[0]!.override).toBe("12.50");
    expect(await menuPricesVia(app, downstairsMenuId)).toMatchObject([
      { menuItemId: downstairsItemId, override: "9.00" },
    ]);
  });

  it("creates a product with no menu through the editor", async () => {
    const app = mountApp();
    const response = await send(app, "POST", "/management-api/products/editor", {
      body: await editorBody(app, { name: "Menu-free tea" }),
    });
    expect(response.status).toBe(201);
    const saved = await response.json();
    expect(saved).toMatchObject({ name: "Menu-free tea" });
    const listed = await send(app, "GET", "/management-api/products");
    expect(await listed.json()).toContainEqual(expect.objectContaining({ id: saved.id }));
  });

  it("POST /management-api/menus/:id/product-editor answers 404", async () => {
    const response = await send(
      mountApp(),
      "POST",
      `/management-api/menus/${crypto.randomUUID()}/product-editor`,
      { body: {} },
    );
    expect(response.status).toBe(404);
  });

  it("GET /management-api/menus/:id/products answers 404", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Former product owner");
    expect((await send(app, "GET", `/management-api/menus/${menuId}/products`)).status).toBe(404);
  });

  it("GET /management-api/menus/:id/products for a missing menu also answers 404", async () => {
    const res = await send(
      mountApp(),
      "GET",
      `/management-api/menus/${crypto.randomUUID()}/products`,
    );
    expect(res.status).toBe(404);
  });

  it("POST /management-api/products creates a product without a menu", async () => {
    const res = await send(mountApp(), "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Stray",
        pricingUnit: "each",
        unitPrice: "3",
      },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ name: "Stray", unitPrice: "3.00" });
  });

  it("POST /management-api/products naming a category that does not exist → 400 category.not_found", async () => {
    const app = mountApp();
    const missing = crypto.randomUUID();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: missing,
        name: "Stray",
        pricingUnit: "each",
        unitPrice: "3",
      },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "category.not_found", params: { categoryId: missing } },
    });
  });

  it("GET /management-api/menus/:id/products with a non-uuid id answers 404", async () => {
    const res = await send(mountApp(), "GET", "/management-api/menus/not-a-uuid/products");
    expect(res.status).toBe(404);
  });

  it("POST /management-api/products creates one and lists it back (201 → the Product shape)", async () => {
    const app = mountApp();
    await seedLibraryImages(suite.db, "abc.png");
    const catRes = await send(app, "POST", "/management-api/categories", {
      body: { name: "ES coffees" },
    });
    const categoryId = ((await catRes.json()) as { id: string }).id;

    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId,
        name: "ES black coffee",
        customerName: { es: "ES milky coffee" },
        pricingUnit: "each",
        unitPrice: "1.20",
        allergens: { milk: {} },
        image: libraryImageName("abc.png"),
      },
    });
    expect(res.status).toBe(201);
    const product = (await res.json()) as {
      id: string;
      categoryId: string | null;
      name: string;
      customerName: Record<string, string> | null;
      unitPrice: string;
      pricingUnit: string;
      active: boolean;
      allergens: unknown;
      image: string | null;
    };
    expect(product).not.toHaveProperty("primaryCategoryId");
    expect(product).toMatchObject({
      categoryId,
      name: "ES black coffee",
      customerName: { es: "ES milky coffee" },
      unitPrice: "1.20",
      pricingUnit: "each",
      active: true,
      allergens: { milk: {} },
      image: libraryImageName("abc.png"),
    });

    const list = await send(app, "GET", `/management-api/products`);
    expect(list.status).toBe(200);
    const rows = (await list.json()) as { id: string }[];
    const listed = rows.find((r) => r.id === product.id);
    expect(listed).toMatchObject({ categoryId });
    expect(listed).not.toHaveProperty("primaryCategoryId");
  });

  it("round-trips the complete product editor through its canonical routes", async () => {
    const app = mountApp("es-ES");
    const menuId = await createMenuVia(app, "Editor menu");
    const unitId = (
      await suite.db.execute<{ id: string }>(sql`select id from units where seed_key = 'each'`)
    ).rows[0]!.id;
    const category = await send(app, "POST", "/management-api/categories", {
      body: { name: "ES coffees" },
    });
    const categoryId = ((await category.json()) as { id: string }).id;
    const optionList = await send(app, "POST", "/management-api/modifiers/options", {
      body: { name: "Note", labels: [{ name: "No sugar" }] },
    });
    const optionListId = ((await optionList.json()) as { optionList: { id: string } }).optionList
      .id;
    const value = {
      name: "ES coffee",
      customerName: { es: "Freshly ground ES coffee" },
      description: { es: "Freshly ground" },
      kitchenName: "COFFEE BAR",
      image: null,
      unitId,
      unitPrice: "2.00",
      active: true,
      available: true,
      ordering: "public",
      takeawayVatRate: "21.00",
      variants: [
        {
          name: "Double",
          customerName: { es: "Double portion" },
          kitchenName: "DBL",
          image: null,
          unitPrice: "3.25",
          available: true,
          active: true,
        },
        {
          name: "Single",
          customerName: null,
          kitchenName: null,
          image: null,
          unitPrice: "2.00",
          available: true,
          active: true,
        },
      ],
      categoryId,
      modifiers: [{ kind: "options", id: optionListId }],
      allergens: {},
      dietaryDeclarations: ["vegetarian", "halal"],
    };
    const created = await send(app, "POST", `/management-api/products/editor`, {
      body: value,
    });
    expect(created.status).toBe(201);
    const saved = (await created.json()) as { id: string; variants: { id: string }[] };
    expect(saved).toMatchObject(value);
    const read = await send(app, "GET", `/management-api/products/${saved.id}/editor`);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual({ ...saved, declarationMenus: [] });
    const offerId = await offerVia(app, menuId, saved.id);
    await withTransaction(suite.db, (tx) =>
      setMenuVariants(tx, offerId, [{ variantId: saved.variants[0]!.id, price: "4.10" }], menuId),
    );
    // A variant follows its parent onto the menu; it is never put there on its own.
    const rootSectionId = await menuRootVia(app, menuId);
    const variantOffer = await send(
      app,
      "POST",
      `/management-api/sections/${rootSectionId}/members`,
      { body: { ref: { kind: "product", productId: saved.variants[0]!.id } } },
    );
    expect(variantOffer.status).toBe(400);
    expect(await variantOffer.json()).toMatchObject({
      error: { code: "menu_section.membership_invalid" },
    });
    const preview = await send(app, "GET", `/management-api/menus/${menuId}/preview`);
    expect(
      ((await preview.json()) as { document: { offers: Record<string, { variants: unknown[] }> } })
        .document.offers[offerId]!.variants,
    ).toEqual([
      expect.objectContaining({ id: saved.variants[0]!.id, unitPrice: "4.10", menuPrice: "4.10" }),
      expect.objectContaining({ id: saved.variants[1]!.id, unitPrice: "2.00", menuPrice: null }),
    ]);
    await withTransaction(suite.db, (tx) => setMenuVariants(tx, offerId, [], menuId));
    const updated = await send(app, "PUT", `/management-api/products/${saved.id}/editor`, {
      body: { ...value, available: false, kitchenName: null, variants: [] },
    });
    expect(updated.status).toBe(200);
    // Left out of the body, both variants are kept, Inactive, and read back so.
    expect(await updated.json()).toMatchObject({
      available: false,
      kitchenName: null,
      variants: [
        { id: saved.variants[0]!.id, active: false },
        { id: saved.variants[1]!.id, active: false },
      ],
    });
  });

  it("a product request with repeated allergen kinds stores them once", async () => {
    const app = mountApp();
    const body = await editorBody(app, { allergens: { gluten: { kinds: ["wheat", "wheat"] } } });
    const created = await send(app, "POST", "/management-api/products/editor", { body });
    expect(created.status).toBe(201);
    const value = (await created.json()) as { id: string; allergens: unknown };
    expect(value.allergens).toEqual({ gluten: { kinds: ["wheat"] } });
    const updated = await send(app, "PUT", `/management-api/products/${value.id}/editor`, { body });
    expect(updated.status).toBe(200);
    expect(((await updated.json()) as { allergens: unknown }).allergens).toEqual({
      gluten: { kinds: ["wheat"] },
    });
  });

  describe("the menus a save leaves holding the old allergens", () => {
    async function publishedDish(app: Hono) {
      const body = await editorBody(app, { allergens: {} });
      const created = await send(app, "POST", "/management-api/products/editor", { body });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as { id: string };
      const menuName = `Declared ${crypto.randomUUID()}`;
      const menuId = await createMenuVia(app, menuName);
      await offerVia(app, menuId, id);
      const preview = await send(app, "GET", `/management-api/menus/${menuId}/preview`);
      const { hash } = (await preview.json()) as MenuPreview;
      const published = await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
        body: { expectedHash: hash },
      });
      expect(published.status).toBe(200);
      return { id, body, menuId, menuName };
    }

    it("the editor save answers declarationMenus", async () => {
      const app = mountApp();
      const { id, body, menuId, menuName } = await publishedDish(app);
      const updated = await send(app, "PUT", `/management-api/products/${id}/editor`, {
        body: { ...body, allergens: { milk: {} } },
      });
      expect(updated.status).toBe(200);
      expect(await updated.json()).toMatchObject({
        id,
        allergens: { milk: {} },
        declarationMenus: [{ menuId, name: menuName, live: true, queued: [] }],
      });
    });

    it("reopens a product with the live menus still showing its previous allergens", async () => {
      const app = mountApp();
      const { id, body, menuId, menuName } = await publishedDish(app);
      const url = `/management-api/products/${id}/editor`;
      const changed = { ...body, allergens: { milk: {} } };
      expect((await send(app, "PUT", url, { body: changed })).status).toBe(200);
      const price = await send(app, "PUT", url, { body: { ...changed, unitPrice: "2.50" } });
      expect(await price.json()).toMatchObject({ declarationMenus: [] });
      const read = await send(app, "GET", url);
      expect(await read.json()).toMatchObject({
        id,
        unitPrice: "2.50",
        allergens: { milk: {} },
        declarationMenus: [{ menuId, name: menuName, live: true, queued: [] }],
      });
    });

    it("answers [] for a save of the price alone", async () => {
      const app = mountApp();
      const { id, body } = await publishedDish(app);
      const updated = await send(app, "PUT", `/management-api/products/${id}/editor`, {
        body: { ...body, unitPrice: "2.50" },
      });
      expect(updated.status).toBe(200);
      expect(await updated.json()).toMatchObject({ id, unitPrice: "2.50", declarationMenus: [] });
    });

    it("compares the product's variants too: a scheduled variant copy holding a third value is not stillOld", async () => {
      const app = mountApp();
      const variant = {
        name: "Declared glass",
        customerName: null,
        kitchenName: null,
        image: null,
        unitPrice: "3.00",
        available: true,
        active: true,
      };
      const created = await send(app, "POST", "/management-api/products/editor", {
        body: await editorBody(app, { allergens: {}, variants: [variant] }),
      });
      expect(created.status).toBe(201);
      const saved = (await created.json()) as { id: string; variants: { id: string }[] };
      const variantId = saved.variants[0]!.id;
      const saveWith = async (productId: string, allergens: Record<string, object>) => {
        const read = await send(app, "GET", `/management-api/products/${productId}/editor`);
        const body = (await read.json()) as Record<string, unknown>;
        const put = await send(app, "PUT", `/management-api/products/${productId}/editor`, {
          body: { ...body, allergens },
        });
        expect(put.status).toBe(200);
        return (await put.json()) as { declarationMenus: unknown };
      };
      await saveWith(variantId, { fish: {} });
      const menuId = await createMenuVia(app, `Declared ${crypto.randomUUID()}`);
      await offerVia(app, menuId, saved.id);
      const preview = await send(app, "GET", `/management-api/menus/${menuId}/preview`);
      const { hash } = (await preview.json()) as MenuPreview;
      const scheduled = await send(app, "POST", `/management-api/menus/${menuId}/publications`, {
        body: { expectedHash: hash, activatesAt: { date: "2099-01-01", time: "00:30" } },
      });
      expect(scheduled.status).toBe(201);
      const { versionId } = (await scheduled.json()) as { versionId: string };
      await saveWith(variantId, { eggs: {} });

      const answer = await saveWith(saved.id, { milk: {} });
      expect(answer.declarationMenus).toEqual([
        expect.objectContaining({
          menuId,
          live: false,
          queued: [
            {
              versionId,
              stillOld: false,
              activatesAt: "2098-12-31T23:30:00.000Z",
              local: { date: "2099-01-01", time: "00:30", offset: "+01:00", repeated: false },
            },
          ],
        }),
      ]);

      const [clock] = (
        await suite.db.execute<{ timeZone: string }>(
          sql`select json_extract(doc, '$.timeZone') as timeZone from settings where module = 'business_day'`,
        )
      ).rows;
      const setZone = (zone: string) =>
        suite.db.execute(
          sql`update settings set doc = json_set(doc, '$.timeZone', ${zone}) where module = 'business_day'`,
        );
      await setZone("Invalid/Zone");
      try {
        const fallback = await saveWith(saved.id, { mustard: {} });
        expect(fallback.declarationMenus).toEqual([
          expect.objectContaining({
            menuId,
            queued: [
              expect.objectContaining({
                versionId,
                local: {
                  date: "2098-12-31",
                  time: "23:30",
                  offset: "+00:00",
                  repeated: false,
                  utcFallback: true,
                },
              }),
            ],
          }),
        ]);
      } finally {
        await setZone(clock!.timeZone);
      }
    });
  });

  /** The smallest body the editor parser accepts, plus whatever a test wants on top. */
  async function editorBody(
    app: Hono,
    extra: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>> {
    const unitId = (
      await suite.db.execute<{ id: string }>(sql`select id from units where seed_key = 'each'`)
    ).rows[0]!.id;
    void app;
    return {
      name: "Routed dish",
      customerName: null,
      description: null,
      kitchenName: null,
      image: null,
      unitId,
      unitPrice: "2.00",
      active: true,
      available: true,
      ordering: "public",
      takeawayVatRate: "21.00",
      variants: [],
      categoryId: null,
      modifiers: [],
      allergens: null,
      dietaryDeclarations: [],
      ...extra,
    };
  }

  // A variant is a `products` row. Its own page (the editor routes) reads and writes it, and the
  // live menus' correction takes its id, since its save lists the menus whose live or scheduled
  // versions still differ; every other management route that reads or writes a product by id
  // answers exactly what it answers for an id that names nothing.
  it("refuses a variant's id on every product-by-id route but its own page and the live menus' correction, and accepts its parent's", async () => {
    const app = mountApp("es-ES");
    const variant = {
      name: "Wine glass",
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: "3.25",
      available: true,
      active: true,
    };
    const created = await send(app, "POST", `/management-api/products/editor`, {
      body: await editorBody(app, { name: "Wine", variants: [variant] }),
    });
    expect(created.status).toBe(201);
    const parent = (await created.json()) as { id: string; variants: { id: string }[] };
    const variantId = parent.variants[0]!.id;
    const variantRow = async () =>
      (
        await suite.db.execute<{ category_id: string | null }>(
          sql`select category_id from products where id = ${variantId}`,
        )
      ).rows[0];

    const readVariant = await send(app, "GET", `/management-api/products/${variantId}/editor`);
    expect(readVariant.status).toBe(200);
    expect(await readVariant.json()).toMatchObject({ id: variantId, parentId: parent.id });
    expect((await send(app, "GET", `/management-api/products/${parent.id}/editor`)).status).toBe(
      200,
    );

    // A variant offers its parent's lists and has no variants of its own.
    const saveVariant = await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
      // No unit, which a variant's body refuses before its variants.
      body: await editorBody(app, {
        name: "Wine glass",
        unitId: null,
        variants: [variant],
      }),
    });
    expect(saveVariant.status).toBe(400);
    expect(await saveVariant.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "variants" } },
    });
    expect(
      (await suite.db.execute(sql`select id from products where parent_id = ${variantId}`)).rows,
    ).toEqual([]);

    expect(await variantRow()).toEqual({ category_id: null });

    const saveParent = await send(app, "PUT", `/management-api/products/${parent.id}/editor`, {
      body: await editorBody(app, { name: "Wine", variants: [variant] }),
    });
    expect(saveParent.status).toBe(200);

    // No menu offers Wine, so the correction reaches no kitchen and never reads the context.
    const correcting = new Hono();
    mountMenuApi(
      correcting,
      {
        clock: systemClock(),
        clockUnconfirmed: () => false,
        db: suite.db,
        venueLocale: "es-ES",
        venueCfg: {} as TradingContext,
      },
      noopLog,
    );
    const correct = (productId: string) =>
      send(correcting, "POST", `/management-api/products/${productId}/live-declarations`, {
        body: { queued: [] },
      });
    for (const productId of [variantId, parent.id]) {
      const corrected = await correct(productId);
      expect(corrected.status).toBe(200);
      expect(await corrected.json()).toEqual({ menus: [] });
    }
    const missing = crypto.randomUUID();
    const unknown = await correct(missing);
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({
      error: { code: "product.not_found", params: { productId: missing } },
    });
  });

  /** A parent product with one variant, each with three different names of its own. */
  async function parentWithVariant(app: Hono): Promise<{
    parentId: string;
    variantId: string;
    categoryId: string;
    ownCategoryId: string;
  }> {
    const categoryId = await createCategoryVia(app, `ES coffees ${crypto.randomUUID()}`);
    const ownCategoryId = await createCategoryVia(app, `Singles ${crypto.randomUUID()}`);
    const created = await send(app, "POST", `/management-api/products/editor`, {
      body: await editorBody(app, {
        name: "ES coffee",
        customerName: { es: "ES house coffee" },
        kitchenName: "COFFEE",
        description: { es: "Natural roast" },
        unitPrice: "2.00",
        categoryId,
        allergens: { milk: {} },
        dietaryDeclarations: ["vegan"],
        variants: [
          {
            name: "ES double coffee",
            customerName: { es: "House double" },
            kitchenName: "DOUBLE",
            image: null,
            unitPrice: "2.40",
            available: true,
            active: true,
          },
        ],
      }),
    });
    expect(created.status).toBe(201);
    const parent = (await created.json()) as { id: string; variants: { id: string }[] };
    return {
      parentId: parent.id,
      variantId: parent.variants[0]!.id,
      categoryId,
      ownCategoryId,
    };
  }

  it("keeps a product's own colour when its category is recoloured, and clears it through the editor", async () => {
    const app = mountApp("es-ES");
    const { parentId, categoryId } = await parentWithVariant(app);
    const listedColor = async () =>
      (
        (await (await send(app, "GET", "/management-api/products")).json()) as {
          id: string;
          color: string | null;
        }[]
      ).find((product) => product.id === parentId)!.color;
    expect((await saveEditorFixture(app, parentId, { color: "blue" })).status).toBe(200);
    expect(await listedColor()).toBe("blue");
    const recoloured = await send(app, "PATCH", `/management-api/categories/${categoryId}`, {
      body: { color: "red" },
    });
    expect(recoloured.status).toBe(200);
    expect(await listedColor()).toBe("blue");
    expect((await saveEditorFixture(app, parentId, { color: null })).status).toBe(200);
    expect(await listedColor()).toBeNull();
  });

  it("reads a variant's own page: its own names, its blanks blank, its parent's values beside", async () => {
    const app = mountApp("es-ES");
    const { parentId, variantId, categoryId } = await parentWithVariant(app);
    const read = await send(app, "GET", `/management-api/products/${variantId}/editor`);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({
      id: variantId,
      parentId,
      name: "ES double coffee",
      customerName: { es: "House double" },
      kitchenName: "DOUBLE",
      description: null,
      unitPrice: "2.40",
      categoryId: null,
      allergens: null,
      dietaryDeclarations: null,
      modifiers: [],
      variants: [],
      inherited: {
        name: "ES coffee",
        description: { es: "Natural roast" },
        unitPrice: "2.00",
        categoryId,
        allergens: { milk: {} },
        dietaryDeclarations: ["vegan"],
      },
    });
  });

  it("saves a variant's override, and a blank returns the field to inheriting", async () => {
    const app = mountApp("es-ES");
    const { variantId } = await parentWithVariant(app);
    const { courseId } = await seedRouting();
    const read = (await (
      await send(app, "GET", `/management-api/products/${variantId}/editor`)
    ).json()) as Record<string, unknown>;
    const value = read;
    const stored = async () =>
      (
        await suite.db.execute<Record<string, unknown>>(
          sql`select unit_price, category_id, allergens
              from products where id = ${variantId}`,
        )
      ).rows[0];
    const blank = {
      unit_price: null,
      category_id: null,
      allergens: null,
    };

    const kept = await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
      body: value,
    });
    expect(kept.status).toBe(200);
    expect(await stored()).toEqual({ ...blank, unit_price: 240 });
    const blankPrice = await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
      body: { ...value, unitPrice: null },
    });
    expect(blankPrice.status).toBe(200);
    expect(await blankPrice.json()).toMatchObject({ unitPrice: null, inherited: value.inherited });
    expect(await stored()).toEqual(blank);

    const overridden = await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
      body: {
        ...value,
        unitPrice: "2.60",
        allergens: { eggs: {} },
        courseId,
      },
    });
    expect(overridden.status).toBe(200);
    expect(await overridden.json()).toMatchObject({
      unitPrice: "2.60",
      allergens: { eggs: {} },
      courseId,
    });
    expect(await stored()).toEqual({
      unit_price: 260,
      category_id: null,
      allergens: JSON.stringify({ eggs: {} }),
    });

    const cleared = await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
      body: { ...value, unitPrice: null, courseId: null },
    });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toEqual({ ...read, unitPrice: null, declarationMenus: [] });
    expect(await stored()).toEqual(blank);
  });

  describe("a variant holding a category of its own, stored before a variant always took its parent's", () => {
    async function withStoredCategory(app: Hono) {
      const seeded = await parentWithVariant(app);
      const plantCategory = () =>
        suite.db.execute(
          sql`update products set category_id = ${seeded.ownCategoryId} where id = ${seeded.variantId}`,
        );
      await plantCategory();
      const storedCategory = async () =>
        (
          await suite.db.execute<{ category_id: string | null }>(
            sql`select category_id from products where id = ${seeded.variantId}`,
          )
        ).rows[0]!.category_id;
      return { ...seeded, plantCategory, storedCategory };
    }

    it("clears its own stored value on save, and refuses restoring it after archive", async () => {
      const app = mountApp("es-ES");
      const { variantId, categoryId, ownCategoryId, plantCategory, storedCategory } =
        await withStoredCategory(app);
      const value = (await (
        await send(app, "GET", `/management-api/products/${variantId}/editor`)
      ).json()) as Record<string, unknown>;
      expect(value).toMatchObject({
        categoryId: null,
        inherited: { categoryId },
      });
      const put = (active: boolean) =>
        send(app, "PUT", `/management-api/products/${variantId}/editor`, {
          body: { ...value, active },
        });
      const removed = await put(true);
      expect(removed.status).toBe(200);
      expect(await removed.json()).toMatchObject({ active: true, categoryId: null });
      expect(await storedCategory()).toBeNull();
      expect((await put(false)).status).toBe(200);
      await plantCategory();
      expect(await storedCategory()).toBe(ownCategoryId);
      const restored = await put(true);
      expect(restored.status).toBe(409);
      expect(await restored.json()).toEqual({
        error: { code: "product.deleted", params: { productId: variantId } },
      });
      expect(await storedCategory()).toBe(ownCategoryId);
    });

    it("refuses a save naming a category of its own, and keeps the row as it was", async () => {
      const app = mountApp("es-ES");
      const { variantId, ownCategoryId, storedCategory } = await withStoredCategory(app);
      const value = (await (
        await send(app, "GET", `/management-api/products/${variantId}/editor`)
      ).json()) as Record<string, unknown>;
      const refused = await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
        body: { ...value, categoryId: ownCategoryId },
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: "product.invalid", params: { field: "categoryId" } },
      });
      expect(await storedCategory()).toBe(ownCategoryId);
    });
  });

  describe("a variant holding a unit of its own, stored before a variant always took its parent's", () => {
    async function withStoredUnit(app: Hono) {
      const seeded = await parentWithVariant(app);
      const kgUnitId = (
        await suite.db.execute<{ id: string }>(sql`select id from units where seed_key = 'kg'`)
      ).rows[0]!.id;
      const plantUnit = async () => {
        await suite.db.execute(
          sql`update products set unit_id = ${kgUnitId} where id = ${seeded.variantId}`,
        );
      };
      await plantUnit();
      const storedUnit = async () =>
        (
          await suite.db.execute<{ unit_id: string | null }>(
            sql`select unit_id from products
                where products.id = ${seeded.variantId}`,
          )
        ).rows[0]!;
      return { ...seeded, kgUnitId, plantUnit, storedUnit };
    }

    it("clears its own stored value on save, and refuses restoring it after archive", async () => {
      const app = mountApp("es-ES");
      const { variantId, kgUnitId, plantUnit, storedUnit } = await withStoredUnit(app);
      const value = (await (
        await send(app, "GET", `/management-api/products/${variantId}/editor`)
      ).json()) as { unitId: string | null; inherited: { unitId: string | null } };
      expect(value.unitId).toBeNull();
      expect(value.inherited.unitId).not.toBeNull();
      expect(value.inherited.unitId).not.toBe(kgUnitId);
      const put = (active: boolean) =>
        send(app, "PUT", `/management-api/products/${variantId}/editor`, {
          body: { ...value, active },
        });
      const removed = await put(true);
      expect(removed.status).toBe(200);
      expect(await removed.json()).toMatchObject({ active: true, unitId: null });
      expect(await storedUnit()).toEqual({ unit_id: null });
      expect((await put(false)).status).toBe(200);
      await plantUnit();
      expect(await storedUnit()).toEqual({ unit_id: kgUnitId });
      const restored = await put(true);
      expect(restored.status).toBe(409);
      expect(await restored.json()).toEqual({
        error: { code: "product.deleted", params: { productId: variantId } },
      });
      expect(await storedUnit()).toEqual({ unit_id: kgUnitId });
    });

    it("refuses a save naming a unit of its own, and keeps the row as it was", async () => {
      const app = mountApp("es-ES");
      const { variantId, kgUnitId, storedUnit } = await withStoredUnit(app);
      const value = (await (
        await send(app, "GET", `/management-api/products/${variantId}/editor`)
      ).json()) as Record<string, unknown>;
      const refused = await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
        body: { ...value, unitId: kgUnitId },
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: "product.invalid", params: { field: "unitId" } },
      });
      expect(await storedUnit()).toEqual({ unit_id: kgUnitId });
    });
  });

  it("keeps an archived variant through the parent's page, and refuses restoring it", async () => {
    const app = mountApp("es-ES");
    const { parentId } = await parentWithVariant(app);
    type Editor = { variants: Record<string, unknown>[] };
    const read = async () =>
      (await (
        await send(app, "GET", `/management-api/products/${parentId}/editor`)
      ).json()) as Editor;
    const put = (body: Record<string, unknown>) =>
      send(app, "PUT", `/management-api/products/${parentId}/editor`, { body });
    const flags = (value: Editor) => value.variants.map(({ name, active }) => ({ name, active }));
    const shortVariant = {
      name: "Short ES coffee",
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: null,
      available: true,
      active: false,
    };
    const parent = await read();
    expect((await put({ ...parent, variants: [...parent.variants, shortVariant] })).status).toBe(
      200,
    );
    const saved = await read();
    expect(flags(saved)).toEqual([
      { name: "ES double coffee", active: true },
      { name: "Short ES coffee", active: false },
    ]);

    expect((await put(saved)).status).toBe(200);
    expect(flags(await read())).toEqual(flags(saved));

    const noActive = { ...saved.variants[1] };
    delete noActive.active;
    const refused = await put({ ...saved, variants: [saved.variants[0], noActive] });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "variants.1.active" } },
    });

    const restored = await put({
      ...saved,
      variants: [saved.variants[0], { ...saved.variants[1], active: true }],
    });
    expect(restored.status).toBe(409);
    expect(await restored.json()).toEqual({
      error: {
        code: "product.deleted",
        params: { productId: saved.variants[1]!.id, field: "variants.1.active" },
      },
    });
    expect(flags(await read())).toEqual(flags(saved));
  });

  it("saves incomplete names on newly active and inactive variants without a default companion", async () => {
    const app = mountApp("es-ES");
    const { parentId } = await parentWithVariant(app);
    const parent = (await (
      await send(app, "GET", `/management-api/products/${parentId}/editor`)
    ).json()) as { variants: Record<string, unknown>[] };
    const french = {
      name: "Short ES coffee",
      customerName: { fr: "FR short coffee" },
      kitchenName: null,
      image: null,
      unitPrice: null,
      available: true,
    };
    const put = (active: boolean) =>
      send(app, "PUT", `/management-api/products/${parentId}/editor`, {
        body: { ...parent, variants: [...parent.variants, { ...french, active }] },
      });
    expect((await put(false)).status).toBe(200);
    const saved = await put(true);
    expect(saved.status).toBe(200);
    const reread = await (
      await send(app, "GET", `/management-api/products/${parentId}/editor`)
    ).json();
    expect(
      reread.variants.find(
        (variant: { active: boolean; name: string }) =>
          variant.active && variant.name === "Short ES coffee",
      ),
    ).toMatchObject({ customerName: { fr: "FR short coffee" }, active: true });
  });

  it("reads an archived variant without the default language, and refuses either save state", async () => {
    const app = mountApp("es-ES");
    const { parentId } = await parentWithVariant(app);
    const editor = async (id: string) =>
      (await (await send(app, "GET", `/management-api/products/${id}/editor`)).json()) as {
        variants: { id: string; name: string }[];
      } & Record<string, unknown>;
    const activeVariant = (await editor(parentId)).variants[0]!.id;
    const untranslated = await send(
      app,
      "PUT",
      `/management-api/products/${activeVariant}/editor`,
      {
        body: {
          ...(await editor(activeVariant)),
          customerName: { fr: "ES coffee double" },
          active: true,
        },
      },
    );
    expect(untranslated.status).toBe(400);
    expect(await untranslated.json()).toMatchObject({
      error: { code: "content.translation_invalid" },
    });
    const parent = await editor(parentId);
    const french = {
      name: "Short ES coffee",
      customerName: { fr: "FR short coffee" },
      kitchenName: null,
      image: null,
      unitPrice: null,
      available: true,
      active: false,
    };
    expect(
      (
        await send(app, "PUT", `/management-api/products/${parentId}/editor`, {
          body: { ...parent, variants: [...parent.variants, french] },
        })
      ).status,
    ).toBe(200);
    const { id } = (await editor(parentId)).variants.find(
      ({ name }) => name === "Short ES coffee",
    )!;
    const own = await editor(id);
    const put = (active: boolean) =>
      send(app, "PUT", `/management-api/products/${id}/editor`, {
        body: { ...own, active },
      });
    expect(own).toMatchObject({ customerName: { fr: "FR short coffee" }, active: false });
    for (const active of [false, true]) {
      const refused = await put(active);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toEqual({
        error: { code: "product.deleted", params: { productId: id } },
      });
    }
    expect(await editor(id)).toEqual(own);
  });

  it("lists each active variant with its own price and its effective price, VAT and category", async () => {
    const app = mountApp("es-ES");
    const { parentId, variantId, categoryId, ownCategoryId } = await parentWithVariant(app);
    // ES double coffee sets its own price (2.40, where the parent's is 2.00) and here its own takeaway
    // rate (4.00, where the parent's is 21.00), and holds a stored category of its own, which it
    // never reports; Short ES coffee, added Inactive, leaves all three blank.
    const own = (await (
      await send(app, "GET", `/management-api/products/${variantId}/editor`)
    ).json()) as Record<string, unknown>;
    expect(
      (
        await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
          body: { ...own, takeawayVatRate: "4.00" },
        })
      ).status,
    ).toBe(200);
    await suite.db.execute(
      sql`update products set category_id = ${ownCategoryId} where id = ${variantId}`,
    );
    const parent = (await (
      await send(app, "GET", `/management-api/products/${parentId}/editor`)
    ).json()) as { variants: unknown[] } & Record<string, unknown>;
    const shortVariant = {
      name: "Short ES coffee",
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice: null,
      available: true,
      active: false,
    };
    expect(
      (
        await send(app, "PUT", `/management-api/products/${parentId}/editor`, {
          body: { ...parent, variants: [...parent.variants, shortVariant] },
        })
      ).status,
    ).toBe(200);

    const listed = (await (await send(app, "GET", "/management-api/products")).json()) as {
      id: string;
      unitPrice: string;
      variants: unknown[];
    }[];
    const row = listed.find((product) => product.id === parentId)!;
    expect(row).toMatchObject({ unitPrice: "2.00" });
    expect(row).not.toHaveProperty("vatClass");
    expect(row.variants).toEqual([
      expect.objectContaining({
        id: variantId,
        name: "ES double coffee",
        active: true,
        unitPrice: "2.40",
        allergensInherited: true,
        effective: {
          allergens: { milk: {} },
          unitPrice: "2.40",
          takeawayVatRate: "4.00",
          categoryId,
          courseId: null,
        },
      }),
    ]);
  });

  it("lists a product's course, and each variant's own course beside the course it is fired in", async () => {
    const app = mountApp("es-ES");
    const { courseId: parentCourseId } = await seedRouting();
    const { courseId: variantCourseId } = await seedRouting();
    const created = await send(app, "POST", `/management-api/products/editor`, {
      body: await editorBody(app, {
        name: "Soup",
        unitPrice: "5.00",
        courseId: parentCourseId,
        variants: ["Small soup", "Large soup"].map((name) => ({
          name,
          customerName: null,
          kitchenName: null,
          image: null,
          unitPrice: null,
          available: true,
          active: true,
        })),
      }),
    });
    expect(created.status).toBe(201);
    const parent = (await created.json()) as { id: string; variants: { id: string }[] };
    const [inheritingId, overridingId] = parent.variants.map((variant) => variant.id);
    expect(
      (await saveEditorFixture(app, overridingId!, { courseId: variantCourseId })).status,
    ).toBe(200);

    const listed = await send(app, "GET", `/management-api/products`);
    expect(listed.status).toBe(200);
    const row = ((await listed.json()) as { id: string; courseId: string | null }[]).find(
      (product) => product.id === parent.id,
    )!;
    expect(row).toMatchObject({
      courseId: parentCourseId,
      variants: [
        { id: inheritingId, courseId: null, effective: { courseId: parentCourseId } },
        { id: overridingId, courseId: variantCourseId, effective: { courseId: variantCourseId } },
      ],
    });
  });

  it("saves the parent's page back unchanged after its variant's price was blanked", async () => {
    const app = mountApp("es-ES");
    const { parentId, variantId } = await parentWithVariant(app);
    const value = (await (
      await send(app, "GET", `/management-api/products/${variantId}/editor`)
    ).json()) as Record<string, unknown>;
    expect(
      (
        await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
          body: { ...value, unitPrice: null },
        })
      ).status,
    ).toBe(200);
    const parent = (await (
      await send(app, "GET", `/management-api/products/${parentId}/editor`)
    ).json()) as { variants: { unitPrice: string | null }[] };
    expect(parent.variants.map((variant) => variant.unitPrice)).toEqual([null]);
    const saved = await send(app, "PUT", `/management-api/products/${parentId}/editor`, {
      body: parent,
    });
    expect(saved.status).toBe(200);
    expect(
      ((await saved.json()) as typeof parent).variants.map((variant) => variant.unitPrice),
    ).toEqual([null]);
    expect(
      (
        await suite.db.execute<{ unit_price: number | null }>(
          sql`select unit_price from products where id = ${variantId}`,
        )
      ).rows,
    ).toEqual([{ unit_price: null }]);
  });

  it.each(["vatClass", "unitPrice"] as const)(
    "refuses a blank %s on a product with no parent",
    async (field) => {
      const app = mountApp("es-ES");
      const { parentId } = await parentWithVariant(app);
      const refused = await send(app, "PUT", `/management-api/products/${parentId}/editor`, {
        body: await editorBody(app, { [field]: null }),
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: "product.invalid", params: { field } },
      });
    },
  );

  it("refuses a body whose parent is not the stored one (V10)", async () => {
    const app = mountApp("es-ES");
    const { parentId, variantId } = await parentWithVariant(app);
    const value = (await (
      await send(app, "GET", `/management-api/products/${variantId}/editor`)
    ).json()) as Record<string, unknown>;
    const invalidParent = {
      error: { code: "product.invalid", params: { field: "parentId" } },
    };
    for (const [id, body] of [
      [variantId, { ...value, parentId: crypto.randomUUID() }],
      [variantId, { ...value, parentId: null }],
      [parentId, await editorBody(app, { parentId: variantId })],
    ] as const) {
      const refused = await send(app, "PUT", `/management-api/products/${id}/editor`, { body });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject(invalidParent);
    }
    const create = await send(app, "POST", `/management-api/products/editor`, {
      body: await editorBody(app, { parentId }),
    });
    expect(create.status).toBe(400);
    expect(await create.json()).toMatchObject(invalidParent);
  });

  it("refuses attached lists on a variant, which offers its parent's", async () => {
    const app = mountApp("es-ES");
    const { variantId } = await parentWithVariant(app);
    const value = (await (
      await send(app, "GET", `/management-api/products/${variantId}/editor`)
    ).json()) as Record<string, unknown>;
    const refused = await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
      body: { ...value, modifiers: [{ kind: "extras", id: crypto.randomUUID() }] },
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "modifiers" } },
    });
  });

  // The editor writes Active and Available as two separate states. Each save sets the
  // two to DIFFERENT values, so a route that writes one flag into the other column fails.
  it("writes Active and Available as two states through the editor routes", async () => {
    const app = mountApp("es-ES");
    const created = await send(app, "POST", `/management-api/products/editor`, {
      body: await editorBody(app, { active: true, available: false }),
    });
    expect(created.status).toBe(201);
    const saved = (await created.json()) as { id: string };
    expect(saved).toMatchObject({ active: true, available: false });

    const withoutActive = await editorBody(app);
    delete withoutActive.active;
    const refused = await send(app, "PUT", `/management-api/products/${saved.id}/editor`, {
      body: withoutActive,
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "active" } },
    });

    const available = await send(app, "PUT", `/management-api/products/${saved.id}/editor`, {
      body: await editorBody(app, { active: true, available: true }),
    });
    expect(available.status).toBe(200);
    expect(await available.json()).toMatchObject({ active: true, available: true });

    const updated = await send(app, "PUT", `/management-api/products/${saved.id}/editor`, {
      body: await editorBody(app, { active: false, available: true }),
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ active: false, available: true });
    const read = await send(app, "GET", `/management-api/products/${saved.id}/editor`);
    expect(await read.json()).toMatchObject({ active: false, available: true });
    const listed = await send(app, "GET", `/management-api/products`);
    expect(await listed.json()).not.toContainEqual(expect.objectContaining({ id: saved.id }));
  });

  it("keeps an Unavailable product on the menu's price list, and takes an Inactive one off it", async () => {
    const app = mountApp("es-ES");
    const menuId = await createMenuVia(app, "Management offers");
    const create = async (name: string): Promise<string> => {
      const created = await send(app, "POST", `/management-api/products/editor`, {
        body: await editorBody(app, { name }),
      });
      return ((await created.json()) as { id: string }).id;
    };
    const unavailableId = await create("Routed dish");
    const inactiveId = await create("Chips");
    const unavailableOffer = await offerVia(app, menuId, unavailableId, "4.50");
    const inactiveOffer = await offerVia(app, menuId, inactiveId, "4.50");
    const listed = async (): Promise<string[]> =>
      (await menuPricesVia(app, menuId)).map(({ menuItemId }) => menuItemId);
    const availability = async (): Promise<[string, boolean][]> =>
      (await menuPricesVia(app, menuId)).map(({ menuItemId, available }) => [
        menuItemId,
        available,
      ]);

    const soldOut = await send(app, "PUT", `/management-api/products/${unavailableId}/editor`, {
      body: await editorBody(app, { name: "Routed dish", active: true, available: false }),
    });
    expect(soldOut.status).toBe(200);
    expect(await listed()).toEqual([unavailableOffer, inactiveOffer]);
    expect(await availability()).toEqual([
      [unavailableOffer, false],
      [inactiveOffer, true],
    ]);

    const deleted = await send(app, "PUT", `/management-api/products/${inactiveId}/editor`, {
      body: await editorBody(app, { name: "Chips", active: false, available: true }),
    });
    expect(deleted.status).toBe(200);
    expect(await listed()).toEqual([unavailableOffer]);
    expect(await availability()).toEqual([[unavailableOffer, false]]);
  });

  it("creates a product with its kitchen course in one save", async () => {
    const app = mountApp("es-ES");
    const { courseId } = await seedRouting();
    const created = await send(app, "POST", `/management-api/products/editor`, {
      body: await editorBody(app, { courseId }),
    });
    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({ courseId });
  });

  it("saves the kitchen course on the editor PUT and reads it back", async () => {
    const app = mountApp("es-ES");
    const { courseId } = await seedRouting();
    const created = await send(app, "POST", `/management-api/products/editor`, {
      body: await editorBody(app),
    });
    const productId = ((await created.json()) as { id: string }).id;

    const updated = await send(app, "PUT", `/management-api/products/${productId}/editor`, {
      body: await editorBody(app, { name: "Routed dish renamed", courseId }),
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ name: "Routed dish renamed", courseId });
    const read = await send(app, "GET", `/management-api/products/${productId}/editor`);
    expect(await read.json()).toMatchObject({ courseId });
  });

  it("rolls the whole product back when the save names an absent course", async () => {
    const app = mountApp("es-ES");
    const created = await send(app, "POST", `/management-api/products/editor`, {
      body: await editorBody(app),
    });
    const productId = ((await created.json()) as { id: string }).id;
    const beforeValue = await (
      await send(app, "GET", `/management-api/products/${productId}/editor`)
    ).json();
    const missing = crypto.randomUUID();
    const rejected = await send(app, "PUT", `/management-api/products/${productId}/editor`, {
      body: await editorBody(app, { name: "Unsaved", unitPrice: "9.99", courseId: missing }),
    });
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toMatchObject({ error: { code: "course.not_found" } });
    const after = await send(app, "GET", `/management-api/products/${productId}/editor`);
    expect(await after.json()).toEqual(beforeValue);
  });

  it("answers 400 when an editor body names a folder or course that does not exist, and 404 when the path names a missing product", async () => {
    const app = mountApp("es-ES");
    const created = await send(app, "POST", `/management-api/products/editor`, {
      body: await editorBody(app),
    });
    expect(created.status).toBe(201);
    const productId = ((await created.json()) as { id: string }).id;
    const create = `/management-api/products/editor`;
    const update = `/management-api/products/${productId}/editor`;
    const folder = crypto.randomUUID();
    const course = crypto.randomUUID();
    for (const [method, path, extra, status, code, params] of [
      ["POST", create, { categoryId: folder }, 400, "category.not_found", { categoryId: folder }],
      ["PUT", update, { categoryId: folder }, 400, "category.not_found", { categoryId: folder }],
      ["POST", create, { courseId: course }, 400, "course.not_found", { courseId: course }],
      [
        "POST",
        create,
        { courseId: "not-a-course" },
        400,
        "course.not_found",
        { courseId: "not-a-course" },
      ],
      [
        "PUT",
        update,
        { courseId: "not-a-course" },
        400,
        "course.not_found",
        { courseId: "not-a-course" },
      ],
      [
        "PUT",
        `/management-api/products/${course}/editor`,
        {},
        404,
        "product.not_found",
        { productId: course },
      ],
    ] as const) {
      const response = await send(app, method, path, {
        body: await editorBody(app, { name: `Dish ${crypto.randomUUID()}`, ...extra }),
      });
      expect(response.status, `${method} ${path} ${JSON.stringify(extra)}`).toBe(status);
      expect(await response.json()).toEqual({ error: { code, params } });
    }
  });

  it("POST /management-api/products with active:false → 201 and the created product is inactive", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "No sellable yet",
        pricingUnit: "each",
        unitPrice: "1.00",
        active: false,
      },
    });
    expect(res.status).toBe(201);
    expect((await res.json()) as { active: boolean }).toMatchObject({ active: false });
  });

  it("POST /management-api/products with available:false → 201, a sold-out product that stays active", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Sold out",
        pricingUnit: "each",
        unitPrice: "1.00",
        available: false,
      },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ active: true, available: false });
  });

  it("POST /management-api/products stores a takeaway rate and lists it back", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Cola",
        pricingUnit: "each",
        unitPrice: "1.50",
        takeawayVatRate: "21.00",
      },
    });
    expect(res.status).toBe(201);
    const product = (await res.json()) as { id: string; takeawayVatRate: string };
    expect(product.takeawayVatRate).toBe("21.00");
    const stored = await suite.db.execute<{ starts_on: string | null; rate: number }>(
      sql`select starts_on, rate from product_takeaway_vat_rates where product_id = ${product.id}`,
    );
    expect(stored.rows).toEqual([{ starts_on: null, rate: 2100 }]);
    const listed = (await (await send(app, "GET", "/management-api/products")).json()) as {
      id: string;
      takeawayVatRate: string;
    }[];
    expect(listed.find((row) => row.id === product.id)!.takeawayVatRate).toBe("21.00");
  });

  it("POST /management-api/products refuses a takeaway rate the area does not offer", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Cola",
        pricingUnit: "each",
        unitPrice: "1.50",
        takeawayVatRate: "5.00",
      },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "takeawayVatRate" } },
    });
  });

  it("POST /management-api/products refuses the retired takeaway class", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Cola",
        pricingUnit: "each",
        unitPrice: "1.50",
        takeawayVatClass: "general",
      },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "takeawayVatClass" } },
    });
  });

  it("POST /management-api/products refuses the retired eat-in class and saves nothing", async () => {
    const app = mountApp();
    const name = `Retired class ${crypto.randomUUID()}`;
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name,
        pricingUnit: "each",
        unitPrice: "1.50",
        vatClass: "reduced",
      },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "vatClass" } },
    });
    const stored = await suite.db.execute(sql`select id from products where name = ${name}`);
    expect(stored.rows).toEqual([]);
  });

  it.each(["POST", "PUT"] as const)(
    "%s on the product editor refuses a body naming the retired eat-in class",
    async (method) => {
      const app = mountApp();
      const body = {
        name: `Editor class ${crypto.randomUUID()}`,
        customerName: null,
        description: null,
        kitchenName: null,
        image: null,
        unitId: null,
        unitPrice: "2.00",
        active: true,
        available: true,
        ordering: "public",
        takeawayVatRate: "21.00",
        variants: [],
        categoryId: null,
        modifiers: [],
        allergens: null,
        dietaryDeclarations: [],
        color: null,
      };
      const created = await send(app, "POST", "/management-api/products/editor", { body });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as { id: string };
      const path =
        method === "POST"
          ? "/management-api/products/editor"
          : `/management-api/products/${id}/editor`;
      const res = await send(app, method, path, {
        body: {
          ...body,
          ...(method === "POST" ? { name: `${body.name} 2` } : {}),
          vatClass: "general",
        },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "product.invalid", params: { field: "vatClass" } },
      });
    },
  );

  it("POST /management-api/products with active:true (and with it omitted) → an active product", async () => {
    const app = mountApp();
    const explicit = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Explicitly active",
        pricingUnit: "each",
        unitPrice: "1.00",
        active: true,
      },
    });
    expect(explicit.status).toBe(201);
    expect((await explicit.json()) as { active: boolean }).toMatchObject({ active: true });
    // Omitting `active` creates an active product.
    const omitted = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Active by default",
        pricingUnit: "each",
        unitPrice: "1.00",
      },
    });
    expect(omitted.status).toBe(201);
    expect((await omitted.json()) as { active: boolean }).toMatchObject({ active: true });
  });

  it("POST /management-api/products carries ordering, defaulting to public", async () => {
    const app = mountApp();
    const referenced = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Ingredient only",
        pricingUnit: "each",
        unitPrice: "1.00",
        ordering: "not_sold_separately",
      },
    });
    expect(referenced.status).toBe(201);
    const referencedBody = (await referenced.json()) as { id: string; ordering: string };
    expect(referencedBody).toMatchObject({ ordering: "not_sold_separately" });
    // Omitting ordering preserves the column default.
    const omitted = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Sellable by default",
        pricingUnit: "each",
        unitPrice: "1.00",
      },
    });
    expect(omitted.status).toBe(201);
    expect((await omitted.json()) as { ordering: string }).toMatchObject({ ordering: "public" });
  });

  describe.each([["POST", "/management-api/products"]] as const)(
    "%s /management-api/products",
    (method, template) => {
      async function sendOrdering(fields: Record<string, unknown>) {
        const app = mountApp();
        const created = await send(app, "POST", "/management-api/products", {
          body: {
            categoryId: null,
            name: "Base",
            pricingUnit: "each",
            unitPrice: "1.00",
          },
        });
        const productId = ((await created.json()) as { id: string }).id;
        const path = template.replace(":id", productId);
        const body =
          method === "POST"
            ? {
                categoryId: null,
                name: "Malformed",
                pricingUnit: "each",
                unitPrice: "1.00",
                ...fields,
              }
            : fields;
        const before = await (await send(app, "GET", "/management-api/products")).json();
        expect(before).toContainEqual(
          expect.objectContaining({ id: productId, name: "Base", ordering: "public" }),
        );
        const res = await send(app, method, path, { body });
        const list = await send(app, "GET", "/management-api/products");
        return { res, products: await list.json(), before };
      }

      it.each(["secret", "Public", "", true, null, 1])(
        "rejects the ordering %j → management.request_invalid 400, writing nothing",
        async (ordering) => {
          const { res, products, before } = await sendOrdering({ ordering });
          expect(res.status).toBe(400);
          expect(
            (await res.json()) as { error: { code: string; params: { field: string } } },
          ).toMatchObject({
            error: { code: "management.request_invalid", params: { field: "ordering" } },
          });
          expect(products).toEqual(before);
        },
      );

      // `ordering` replaced it; ignoring it would tell a caller still sending it that it was saved.
      it.each([true, false])(
        "rejects the retired soldAlone (%j) → management.request_invalid 400",
        async (soldAlone) => {
          const { res } = await sendOrdering({ soldAlone });
          expect(res.status).toBe(400);
          expect(
            (await res.json()) as { error: { code: string; params: { field: string } } },
          ).toMatchObject({
            error: { code: "management.request_invalid", params: { field: "soldAlone" } },
          });
        },
      );
    },
  );

  it("POST /management-api/products with a missing required field → management.request_invalid 400", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "No price",
        pricingUnit: "each",
        // unitPrice omitted
      },
    });
    expect(res.status).toBe(400);
    expect(
      (await res.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "unitPrice" } },
    });
  });

  it.each([
    ["explicit_null", null, "allergen.invalid_code"],
    ["invalid_code", { notacode: { presence: "contains" } }, "allergen.invalid_code"],
    ["kinds_required", { gluten: {} }, "allergen.kinds_required"],
    ["invalid_kind", { nuts: { kinds: ["wheat"] } }, "allergen.invalid_kind"],
  ])(
    "POST /management-api/products with a bad allergen (%s) → %s 400",
    async (_label, allergens, code) => {
      const app = mountApp();
      const res = await send(app, "POST", "/management-api/products", {
        body: {
          categoryId: null,
          name: "Bad allergen",
          pricingUnit: "each",
          unitPrice: "1.00",
          allergens,
        },
      });
      expect(res.status).toBe(400);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({
        error: { code },
      });
    },
  );

  it("POST /management-api/products with a valid dietOverride → 201", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Falafel",
        pricingUnit: "each",
        unitPrice: "5.00",
        dietOverride: { vegan: "no", halal: "yes", addContains: ["meat"] },
      },
    });
    expect(res.status).toBe(201);
    // The management product read exposes the staff override distinctly (the diet twin of
    const list = await send(app, "GET", `/management-api/products`);
    const { id } = await res.json();
    const products = (await list.json()) as { id: string; dietOverride: unknown }[];
    expect(products.find((product) => product.id === id)!.dietOverride).toEqual({
      vegan: "no",
      halal: "yes",
      addContains: ["meat"],
    });
  });

  it.each([
    ["a bad label", { vegan: "maybe" }, "diet.invalid_label"],
    ["a non-contains-tag addContains", { addContains: ["plant"] }, "diet.invalid_contains_tag"],
    ["an unknown addContains", { addContains: ["wombat"] }, "diet.invalid_contains_tag"],
    [
      "a conflicting overlay",
      { addContains: ["meat"], removeContains: ["meat"] },
      "diet.add_remove_conflict",
    ],
  ])(
    "POST /management-api/products with %s in dietOverride → %s 400",
    async (_label, dietOverride, code) => {
      const app = mountApp();
      const res = await send(app, "POST", "/management-api/products", {
        body: {
          categoryId: null,
          name: "x",
          pricingUnit: "each",
          unitPrice: "1.00",
          dietOverride,
        },
      });
      expect(res.status).toBe(400);
      expect((await res.json()) as { error: { code: string } }).toMatchObject({ error: { code } });
    },
  );

  it("POST /management-api/products with a non-object dietOverride → management.request_invalid 400", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "x",
        pricingUnit: "each",
        unitPrice: "1.00",
        dietOverride: "nope",
      },
    });
    expect(res.status).toBe(400);
    expect(
      (await res.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "dietOverride" } },
    });
  });
});

describe("mountMenuApi — product request-shape screens", () => {
  const productBase = {
    categoryId: null,
    name: "x",
    pricingUnit: "each",
    unitPrice: "1.00",
  };

  it.each([
    ["categoryId", { ...productBase, categoryId: 123 }],
    ["name", { ...productBase, name: 123 }],
    ["name", { ...productBase, name: "   " }],
    ["customerName", { ...productBase, customerName: "nope" }],
    ["customerName", { ...productBase, customerName: ["arr"] }],
    ["customerName", { ...productBase, customerName: { es: 5 } }],
    ["pricingUnit", { ...productBase, pricingUnit: 5 }],
    ["vatClass", { ...productBase, vatClass: 5 }],
    ["image", { ...productBase, image: 5 }],
    ["active", { ...productBase, active: "nope" }],
    ["available", { ...productBase, available: "nope" }],
  ])(
    "POST /products rejects a wrong-typed %s → management.request_invalid 400",
    async (field, body) => {
      const res = await send(mountApp(), "POST", "/management-api/products", { body });
      expect(res.status).toBe(400);
      expect(
        (await res.json()) as { error: { code: string; params: { field: string } } },
      ).toMatchObject({ error: { code: "management.request_invalid", params: { field } } });
    },
  );

  it("POST /products rejects an unknown legacy pricingUnit", async () => {
    const res = await send(mountApp(), "POST", "/management-api/products", {
      body: { ...productBase, pricingUnit: "portion" },
    });
    expect(res.status).toBe(400);
    // The unknown-legacy-value rejection is `createProduct`'s own domain check (`operations.ts`), so it
    // throws the menu-owned `product.invalid`, not the route screen's `management.request_invalid`.
    expect(await res.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "pricingUnit" } },
    });
  });
});

describe("mountMenuApi — null request bodies map to the route's own 4xx, never a 500", () => {
  it("POST /menus null body → 400 management.request_invalid", async () => {
    const res = await send(mountApp(), "POST", "/management-api/menus", { body: null });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "management.request_invalid" },
    });
  });

  it("POST /categories null body → 400 management.request_invalid", async () => {
    const res = await send(mountApp(), "POST", "/management-api/categories", { body: null });
    expect(res.status).toBe(400);
  });

  it("POST /products null body → 400 management.request_invalid", async () => {
    const res = await send(mountApp(), "POST", "/management-api/products", { body: null });
    expect(res.status).toBe(400);
    expect(
      (await res.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "categoryId" } },
    });
  });

  // `readJsonBody` coerces a malformed body to `{}` too. Sent raw — `send` would JSON.stringify a
  // valid body.
  it("POST /products with a malformed body → 400 (never a 500)", async () => {
    const app = mountApp();
    const headers = { "content-type": "application/json", cookie: managerCookie };

    const post = await app.request("/management-api/products", {
      method: "POST",
      headers,
      body: "{ not json",
    });
    expect(post.status).toBe(400);
    expect(
      (await post.json()) as { error: { code: string; params: { field: string } } },
    ).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "categoryId" } },
    });
  });
});

async function saveEditorFixture(app: Hono, productId: string, changes: Record<string, unknown>) {
  const read = await send(app, "GET", `/management-api/products/${productId}/editor`);
  expect(read.status).toBe(200);
  return send(app, "PUT", `/management-api/products/${productId}/editor`, {
    body: { ...((await read.json()) as Record<string, unknown>), ...changes },
  });
}

async function createProductVia(app: Hono): Promise<string> {
  const res = await send(app, "POST", "/management-api/products", {
    body: {
      categoryId: null,
      name: "Dish with lists",
      pricingUnit: "each",
      unitPrice: "5.00",
    },
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

describe("mountMenuApi — attaching extras and options lists to products", () => {
  // A product body carries one ordered `modifiers` list, each entry naming a KIND (`extras` or
  // `options`) and a list id, written to `product_modifiers`. Two of the cases below are about the
  // two flat fields it replaced: they are refused by name, never ignored.
  async function createOptionsListVia(
    app: Hono,
    body: Record<string, unknown>,
  ): Promise<OptionList> {
    const res = await send(app, "POST", "/management-api/modifiers/options", { body });
    expect(res.status).toBe(201);
    return ((await res.json()) as { optionList: OptionList }).optionList;
  }

  async function createExtrasListVia(app: Hono, name: string): Promise<ExtraList> {
    const productId = await createProductVia(app);
    const res = await send(app, "POST", "/management-api/modifiers/extras", {
      body: { name, items: [{ productId }] },
    });
    expect(res.status).toBe(201);
    return ((await res.json()) as { extraList: ExtraList }).extraList;
  }

  /** The product's attachment list as the menu read hands it back. */
  async function readModifiers(app: Hono, productId: string) {
    const res = await send(app, "GET", `/management-api/products`);
    expect(res.status).toBe(200);
    const products = (await res.json()) as { id: string; modifiers: unknown }[];
    return products.find((product) => product.id === productId)?.modifiers;
  }

  it("creates a product with an ordered mix of extras and options, and reads it back in order", async () => {
    const app = mountApp();
    const options = await createOptionsListVia(app, {
      name: "Steak doneness",
      labels: [{ name: "Rare" }],
    });
    const extras = await createExtrasListVia(app, "Sauces");
    // Options FIRST, so the read-back proves the stored order is the body's and not the two tables'.
    const modifiers = [
      { kind: "options", id: options.id },
      { kind: "extras", id: extras.id },
    ];
    const createRes = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Sirloin",
        pricingUnit: "each",
        unitPrice: "18.00",
        modifiers,
      },
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; modifiers: unknown };
    expect(created.modifiers).toEqual(modifiers);
    expect(await readModifiers(app, created.id)).toEqual(modifiers);
  });

  it("answers the 201 with the list as STORED, not as sent, when a list id arrives in upper case", async () => {
    // `writeProductModifiers` lower-cases every list id before it writes, so a 201 echoing the
    // request would disagree with the caller's next read. The `expect(created).not.toEqual(sent)`
    // line is the control: it fails if the fixture stops being upper-cased.
    const app = mountApp();
    const options = await createOptionsListVia(app, {
      name: "Cooking",
      labels: [{ name: "Rare" }],
    });
    const sent = [{ kind: "options", id: options.id.toUpperCase() }];
    const createRes = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "Fillet steak",
        pricingUnit: "each",
        unitPrice: "21.00",
        modifiers: sent,
      },
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; modifiers: unknown };
    expect(created.modifiers).not.toEqual(sent);
    expect(created.modifiers).toEqual([{ kind: "options", id: options.id }]);
    expect(await readModifiers(app, created.id)).toEqual(created.modifiers);
  });

  it("POST /products refuses an attachment naming no stored list", async () => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "x",
        pricingUnit: "each",
        unitPrice: "1.00",
        modifiers: [{ kind: "extras", id: "11111111-1111-4111-8111-111111111111" }],
      },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "modifiers.0.id" } },
    });
  });

  it.each([
    ["not an array", { modifiers: "list" }],
    ["a non-object element", { modifiers: [123] }],
    ["an element with no kind", { modifiers: [{ id: "11111111-1111-4111-8111-111111111111" }] }],
    [
      "an element with an unknown kind",
      { modifiers: [{ kind: "sauces", id: "11111111-1111-4111-8111-111111111111" }] },
    ],
    ["an element with no id", { modifiers: [{ kind: "extras" }] }],
  ])(
    "POST /products rejects %s → management.request_invalid 400 naming modifiers",
    async (_label, extra) => {
      const app = mountApp();
      const res = await send(app, "POST", "/management-api/products", {
        body: {
          categoryId: null,
          name: "x",
          pricingUnit: "each",
          unitPrice: "1.00",
          ...extra,
        },
      });
      expect(res.status).toBe(400);
      expect(
        (await res.json()) as { error: { code: string; params: { field: string } } },
      ).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "modifiers" } },
      });
    },
  );

  it.each(["modifierIds", "optionGroupIds", "menuId"])(
    "POST /products refuses the legacy %s field, naming it",
    async (legacy) => {
      // Naming the legacy field, not `modifiers`: a caller still on the old contract needs to be told
      // which of its fields is the one that went away.
      const app = mountApp();
      const res = await send(app, "POST", "/management-api/products", {
        body: {
          categoryId: null,
          name: "x",
          pricingUnit: "each",
          unitPrice: "1.00",
          [legacy]: [],
        },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: legacy } },
      });
    },
  );

  it("POST /products rejects a malformed uuid in modifiers → shared.invalid_id 400", async () => {
    // Same treatment `requireUuidParam` gives a path id.
    const app = mountApp();
    const modifiers = [{ kind: "extras", id: "not-a-uuid" }];
    const res = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name: "x",
        pricingUnit: "each",
        unitPrice: "1.00",
        modifiers,
      },
    });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "shared.invalid_id" },
    });
  });
});

/**
 * Option lists over the management API. What the CRUD itself does is proven in the menu package
 * (`packages/menu/src/options.test.ts`); what is proven HERE is the request/response boundary —
 * the status codes, the `{ optionList }` / `{ optionLists }` envelopes, the uuid screen and the
 * permission gate.
 */
describe("mountMenuApi — option lists", () => {
  // Every describe in this file shares one database (`resetPerTest: false`), so a content-language
  // configuration another describe left behind would decide what `createOptionList` demands of the
  // customer-facing name maps below. Emptying the table puts `readContentLanguages` on the mounted
  // venue locale, `es` — the one language every map here fills.
  beforeEach(async () => {
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.contentLanguages', null, '$.defaultContentLanguage', null) where module = 'venue'`,
    );
  });

  /**
   * Staff, customer-facing and kitchen name are DIFFERENT text at both levels, so a response reading
   * the wrong one of the three cannot pass these assertions (CLAUDE.md §3).
   */
  const doneness = () => ({
    name: "Steak doneness",
    customerName: { es: "ES how cooked?" },
    kitchenName: "COOK",
    labels: [
      { name: "Rare", customerName: { es: "ES rare" }, kitchenName: "LOW" },
      { name: "Medium", customerName: { es: "ES medium" }, kitchenName: "MID" },
    ],
  });

  async function createListVia(app: Hono, body: Record<string, unknown>): Promise<OptionList> {
    const res = await send(app, "POST", "/management-api/modifiers/options", { body });
    expect(res.status).toBe(201);
    return ((await res.json()) as { optionList: OptionList }).optionList;
  }

  it("POST creates a list (201) carrying all three names, with the labels in body order", async () => {
    const list = await createListVia(mountApp(), doneness());
    expect(list).toMatchObject({
      name: "Steak doneness",
      customerName: { es: "ES how cooked?" },
      kitchenName: "COOK",
      active: true,
    });
    expect(list.defaultLabelId).toBeNull();
    expect(list.labels.map((label) => label.name)).toEqual(["Rare", "Medium"]);
    expect(list.labels[0]).toMatchObject({
      customerName: { es: "ES rare" },
      kitchenName: "LOW",
      available: true,
    });
  });

  it("GET /management-api/modifiers/options lists them", async () => {
    const app = mountApp();
    const list = await createListVia(app, { ...doneness(), name: "Listed list" });
    const productId = await createNamedProductVia(app, `Steak ${crypto.randomUUID()}`);
    const attached = await saveEditorFixture(app, productId, {
      modifiers: [{ kind: "options", id: list.id }],
    });
    expect(attached.status).toBe(200);
    const res = await send(app, "GET", "/management-api/modifiers/options");
    expect(res.status).toBe(200);
    const { optionLists } = (await res.json()) as { optionLists: OptionListRow[] };
    const row = optionLists.find((entry) => entry.id === list.id)!;
    expect(row).toMatchObject({
      name: "Listed list",
      labels: [{ name: "Rare" }, { name: "Medium" }],
    });
    expect(row.usage).toEqual({ products: 1 });
  });

  it("GET /management-api/modifiers/options/:id reads one back", async () => {
    const app = mountApp();
    const list = await createListVia(app, { ...doneness(), name: "Read list" });
    const res = await send(app, "GET", `/management-api/modifiers/options/${list.id}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      optionList: {
        id: list.id,
        name: "Read list",
        kitchenName: "COOK",
        labels: [{ name: "Rare" }, { name: "Medium" }],
      },
    });
  });

  it("PATCH replaces the list — a relabel and a reorder come back in the new order", async () => {
    const app = mountApp();
    const list = await createListVia(app, { ...doneness(), name: "Reordered list" });
    const [first, second] = list.labels;
    const res = await send(app, "PATCH", `/management-api/modifiers/options/${list.id}`, {
      body: {
        name: "Reordered and renamed list",
        customerName: { es: "ES medium?" },
        kitchenName: "COOK2",
        labels: [
          {
            id: second!.id,
            name: "Medium",
            customerName: { es: "ES medium" },
            kitchenName: "MID",
          },
          {
            id: first!.id,
            name: "Blue",
            customerName: { es: "Very rare" },
            kitchenName: "RAW",
          },
        ],
      },
    });
    expect(res.status).toBe(200);
    const { optionList } = (await res.json()) as { optionList: OptionList };
    expect(optionList.name).toBe("Reordered and renamed list");
    expect(optionList.labels.map((label) => [label.id, label.name])).toEqual([
      [second!.id, "Medium"],
      [first!.id, "Blue"],
    ]);
  });

  it("disables an options list without changing its labels or product links", async () => {
    const app = mountApp();
    const list = await createListVia(app, doneness());
    const productId = await createNamedProductVia(app, "Steak with doneness options");
    expect(
      (await saveEditorFixture(app, productId, { modifiers: [{ kind: "options", id: list.id }] }))
        .status,
    ).toBe(200);
    const path = `/management-api/modifiers/options/${list.id}`;
    for (const body of [{ active: true }, { active: false, name: "Incomplete edit" }]) {
      const refused = await send(app, "PATCH", path, { body });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: { code: "options.invalid" } });
    }
    const disabled = await send(app, "PATCH", path, { body: { active: false } });
    expect(disabled.status).toBe(200);
    expect(await disabled.json()).toEqual({ optionList: { ...list, active: false } });
    const saved = await send(app, "GET", path);
    expect(await saved.json()).toEqual({ optionList: { ...list, active: false } });
    const dependants = await send(app, "GET", `${path}/dependants`);
    expect(await dependants.json()).toEqual({
      dependants: { products: [{ id: productId, name: "Steak with doneness options" }] },
    });
  });

  it("DELETE answers { ok: true } and the list is then gone", async () => {
    const app = mountApp();
    const list = await createListVia(app, { ...doneness(), name: "Deleted list" });
    const res = await send(app, "DELETE", `/management-api/modifiers/options/${list.id}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const gone = await send(app, "GET", `/management-api/modifiers/options/${list.id}`);
    expect(gone.status).toBe(404);
    expect(await gone.json()).toMatchObject({ error: { code: "options.not_found" } });
  });

  it("refuses an invalid body with 400 and the domain code, naming the field", async () => {
    const app = mountApp();
    for (const [body, field] of [
      [{ name: "   ", labels: [{ name: "Rare" }] }, "name"],
      // An ACTIVE list with no available label cannot be answered, so the contract refuses it.
      [{ name: "No labels", labels: [] }, "labels"],
      [{ name: "Extra key", labels: [{ name: "Rare" }], nope: 1 }, "optionList.nope"],
    ] as const) {
      const res = await send(app, "POST", "/management-api/modifiers/options", { body });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "options.invalid", params: { field } },
      });
    }
  });

  it("gates every option-list route and refuses an id naming no list", async () => {
    const app = mountApp();
    const list = await createListVia(app, { ...doneness(), name: "Watched list" });
    const collection = "/management-api/modifiers/options";
    const path = `${collection}/${list.id}`;
    // Every gated route, as [method, path, body]. Each route is checked BOTH ways, so a route missing
    // one of the two refusals cannot hide behind a sibling that has it.
    const routes: ["GET" | "POST" | "PATCH" | "DELETE", string, unknown?][] = [
      ["GET", collection],
      ["POST", collection, doneness()],
      ["GET", path],
      ["PATCH", path, doneness()],
      ["PATCH", path, { active: false }],
      ["DELETE", path],
      ["GET", `${path}/dependants`],
    ];
    for (const [method, routePath, body] of routes) {
      for (const [cookie, status, code] of [
        [null, 401, "management_session.required"],
        [staffCookie, 403, "authorization.not_permitted"],
      ] as const) {
        const res = await send(app, method, routePath, {
          cookie,
          ...(body === undefined ? {} : { body }),
        });
        expect(res.status, `${method} ${routePath}`).toBe(status);
        expect(await res.json()).toMatchObject({ error: { code } });
      }
    }
    for (const malformed of [`${collection}/not-a-uuid`, `${collection}/not-a-uuid/dependants`]) {
      const res = await send(app, "GET", malformed);
      expect(res.status, malformed).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
    }
    const absentId = "22222222-2222-4222-8222-222222222222";
    const absentPath = `${collection}/${absentId}`;
    for (const absent of [
      await send(app, "GET", absentPath),
      await send(app, "PATCH", absentPath, { body: { active: false } }),
    ]) {
      expect(absent.status).toBe(404);
      expect(await absent.json()).toMatchObject({
        error: { code: "options.not_found", params: { optionListId: absentId } },
      });
    }
  });

  it("previews what deleting a list would touch", async () => {
    const app = mountApp();
    const list = await createListVia(app, { ...doneness(), name: "List with dependants" });
    const res = await send(app, "GET", `/management-api/modifiers/options/${list.id}/dependants`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ dependants: { products: [] } });
  });
});

/**
 * Extras lists over the management API. What the CRUD itself does is proven in the menu package
 * (`packages/menu/src/extras.test.ts`); what is proven HERE is the request/response boundary —
 * the status codes, the `{ extraList }` / `{ extraLists }` envelopes, the uuid screen, the venue's
 * fallback language reaching the write, and the permission gate. The sibling suite for option lists
 * is directly above.
 */
describe("mountMenuApi — extras lists", () => {
  // The same shared-database insurance the option-list block above takes, and for the same reason:
  // a content-language configuration another describe left behind would decide what
  // `createExtraList` demands of the customer-facing name map. Emptying the table puts
  // `readContentLanguages` on the mounted venue locale.
  beforeEach(async () => {
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.contentLanguages', null, '$.defaultContentLanguage', null) where module = 'venue'`,
    );
  });

  /** Two products a list can offer. Each gets a menu of its own; only the ids matter here. */
  async function twoProducts(app: Hono): Promise<[string, string]> {
    return [
      await createNamedProductVia(app, `Aioli ${crypto.randomUUID()}`),
      await createNamedProductVia(app, `Hot sauce ${crypto.randomUUID()}`),
    ];
  }

  /**
   * Staff, customer-facing and kitchen name are DIFFERENT text, so a response reading the wrong one
   * of the three cannot pass these assertions (CLAUDE.md §3). The two items differ in every field a
   * response could confuse — quantity cap, preselection and price — for the same reason.
   */
  const sauces = (productIds: string[]) => ({
    name: "Sauces",
    customerName: { es: "Any sauce?" },
    kitchenName: "SAUCE",
    minPicks: 0,
    maxPicks: 2,
    items: productIds.map((productId, index) => ({
      productId,
      maxQuantity: index + 1,
      preselected: index === 0,
      price: index === 0 ? "0.50" : null,
    })),
  });

  async function createListVia(app: Hono, body: Record<string, unknown>): Promise<ExtraList> {
    const res = await send(app, "POST", "/management-api/modifiers/extras", { body });
    expect(res.status).toBe(201);
    return ((await res.json()) as { extraList: ExtraList }).extraList;
  }

  it("shows a manager the extras lists using a product and refuses staff", async () => {
    const app = mountApp();
    const [aioli] = await twoProducts(app);
    const list = await createListVia(app, sauces([aioli]));
    const path = `/management-api/products/${aioli}/extra-usage`;

    const response = await send(app, "GET", path);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      {
        productId: aioli,
        productName: expect.stringContaining("Aioli"),
        lists: [{ id: list.id, name: "Sauces", menus: [] }],
      },
    ]);
    expect((await send(app, "GET", path, { cookie: staffCookie })).status).toBe(403);
  });

  it("POST creates a list (201) with all three names, its bounds and its items in body order", async () => {
    const app = mountApp();
    const [aioli, hotSauce] = await twoProducts(app);
    const list = await createListVia(app, sauces([aioli, hotSauce]));
    expect(list).toMatchObject({
      name: "Sauces",
      customerName: { es: "Any sauce?" },
      kitchenName: "SAUCE",
      minPicks: 0,
      maxPicks: 2,
      active: true,
    });
    expect(
      list.items.map((item) => [item.productId, item.maxQuantity, item.preselected, item.price]),
    ).toEqual([
      [aioli, 1, true, "0.50"],
      [hotSauce, 2, false, null],
    ]);
  });

  it("GET /management-api/modifiers/extras lists them", async () => {
    const app = mountApp();
    const [aioli] = await twoProducts(app);
    const list = await createListVia(app, { ...sauces([aioli]), name: "Listed list" });
    const productId = await createNamedProductVia(app, `ES potatoes ${crypto.randomUUID()}`);
    const attached = await saveEditorFixture(app, productId, {
      modifiers: [{ kind: "extras", id: list.id }],
    });
    expect(attached.status).toBe(200);
    const res = await send(app, "GET", "/management-api/modifiers/extras");
    expect(res.status).toBe(200);
    const { extraLists } = (await res.json()) as { extraLists: ExtraListRow[] };
    const row = extraLists.find((entry) => entry.id === list.id)!;
    expect(row).toMatchObject({
      name: "Listed list",
      kitchenName: "SAUCE",
      items: [{ productId: aioli, price: "0.50" }],
    });
    expect(row.usage).toEqual({ products: 1 });
  });

  it("GET /management-api/modifiers/extras/:id reads one back", async () => {
    const app = mountApp();
    const [aioli, hotSauce] = await twoProducts(app);
    const list = await createListVia(app, { ...sauces([aioli, hotSauce]), name: "Read list" });
    const res = await send(app, "GET", `/management-api/modifiers/extras/${list.id}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      extraList: {
        id: list.id,
        name: "Read list",
        customerName: { es: "Any sauce?" },
        kitchenName: "SAUCE",
        items: [{ productId: aioli }, { productId: hotSauce }],
      },
    });
  });

  it("PATCH replaces the list — a rename, a reorder and a reprice come back in the new order", async () => {
    const app = mountApp();
    const [aioli, hotSauce] = await twoProducts(app);
    const list = await createListVia(app, { ...sauces([aioli, hotSauce]), name: "Reordered list" });
    const [first, second] = list.items;
    const res = await send(app, "PATCH", `/management-api/modifiers/extras/${list.id}`, {
      body: {
        name: "Reordered and renamed list",
        customerName: { es: "Two sauces?" },
        kitchenName: "SAUCE2",
        minPicks: 1,
        maxPicks: 3,
        items: [
          { id: second!.id, productId: hotSauce, maxQuantity: 4, preselected: true, price: "1.25" },
          { id: first!.id, productId: aioli, maxQuantity: 1, preselected: false, price: null },
        ],
      },
    });
    expect(res.status).toBe(200);
    const { extraList } = (await res.json()) as { extraList: ExtraList };
    expect(extraList).toMatchObject({
      name: "Reordered and renamed list",
      customerName: { es: "Two sauces?" },
      kitchenName: "SAUCE2",
      minPicks: 1,
      maxPicks: 3,
    });
    expect(extraList.items.map((item) => [item.id, item.productId, item.price])).toEqual([
      [second!.id, hotSauce, "1.25"],
      [first!.id, aioli, null],
    ]);
  });

  it("disables an extras list and preserves a held portion after the product becomes Each", async () => {
    const app = mountApp();
    const weighed = await send(app, "POST", "/management-api/products", {
      body: { categoryId: null, name: "Weighed extra", pricingUnit: "weight", unitPrice: "8.00" },
    });
    expect(weighed.status).toBe(201);
    const { id } = (await weighed.json()) as { id: string };
    const list = await createListVia(app, {
      ...sauces([]),
      items: [{ productId: id, portion: "0.125" }],
    });
    expect(list.items[0]?.portion).toBe("0.125");
    const productId = await createProductVia(app);
    expect(
      (await saveEditorFixture(app, productId, { modifiers: [{ kind: "extras", id: list.id }] }))
        .status,
    ).toBe(200);
    const each = await saveEditorFixture(app, id, { unitId: null });
    expect(each.status).toBe(200);
    expect(await each.json()).toMatchObject({ unitId: null });
    const path = `/management-api/modifiers/extras/${list.id}`;
    const disabled = await send(app, "PATCH", path, { body: { active: false } });
    expect(disabled.status).toBe(200);
    expect(await disabled.json()).toEqual({ extraList: { ...list, active: false } });
    const saved = await send(app, "GET", path);
    expect(await saved.json()).toEqual({ extraList: { ...list, active: false } });
    const dependants = await send(app, "GET", `${path}/dependants`);
    expect(await dependants.json()).toEqual({
      dependants: { products: [{ id: productId, name: "Dish with lists" }] },
    });
  });

  it("DELETE answers { ok: true } and the list is then gone", async () => {
    const app = mountApp();
    const [aioli] = await twoProducts(app);
    const list = await createListVia(app, { ...sauces([aioli]), name: "Deleted list" });
    const res = await send(app, "DELETE", `/management-api/modifiers/extras/${list.id}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const gone = await send(app, "GET", `/management-api/modifiers/extras/${list.id}`);
    expect(gone.status).toBe(404);
    expect(await gone.json()).toMatchObject({ error: { code: "extras.not_found" } });
  });

  it("refuses an invalid body with 400 and the domain code, naming the field", async () => {
    const app = mountApp();
    const [aioli] = await twoProducts(app);
    const item = { productId: aioli };
    for (const [body, field] of [
      [{ name: "   ", items: [item] }, "name"],
      // An ACTIVE list with no product cannot be answered, so the contract refuses it.
      [{ name: "No products", items: [] }, "items"],
      // The cap below the floor: the contract names the cap, the field a manager just raised.
      [{ name: "Cap below floor", minPicks: 2, maxPicks: 1, items: [item] }, "maxPicks"],
      [{ name: "Extra key", items: [item], nope: 1 }, "extraList.nope"],
      [
        { name: "Made-up product", items: [{ productId: "not-a-product-uuid" }] },
        "items.0.productId",
      ],
    ] as const) {
      const res = await send(app, "POST", "/management-api/modifiers/extras", { body });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "extras.invalid", params: { field } },
      });
    }
  });

  it("saves incomplete customer names with the venue's own default, on create and update", async () => {
    const app = mountWithVenueDefaults("fr-FR");
    expect(
      (await saveContentLanguages(app, { defaultLanguage: "fr", languages: ["fr", "es"] })).status,
    ).toBe(200);
    const [aioli] = await twoProducts(app);
    const created = await send(app, "POST", "/management-api/modifiers/extras", {
      body: sauces([aioli]),
    });
    expect(created.status).toBe(201);
    const first = ((await created.json()) as { extraList: ExtraList }).extraList;
    expect(first.customerName).toEqual({ es: "Any sauce?" });
    const list = await createListVia(app, {
      ...sauces([aioli]),
      customerName: { fr: "Une sauce ?" },
    });
    const patched = await send(app, "PATCH", `/management-api/modifiers/extras/${list.id}`, {
      body: sauces([aioli]),
    });
    expect(patched.status).toBe(200);
    const saved = ((await patched.json()) as { extraList: ExtraList }).extraList;
    expect(saved.customerName).toEqual({ es: "Any sauce?" });
    expect(saved.name).toBe("Sauces");
    expect(saved.kitchenName).toBe("SAUCE");
    expect(saved.items.map((item) => item.productId)).toEqual([aioli]);
  });

  it("gates every extras-list route and refuses an id naming no list", async () => {
    const app = mountApp();
    const [aioli] = await twoProducts(app);
    const list = await createListVia(app, { ...sauces([aioli]), name: "Watched list" });
    const collection = "/management-api/modifiers/extras";
    const path = `${collection}/${list.id}`;
    // Every gated route, as [method, path, body] — the table the option-list block above uses. Each
    // route is checked BOTH ways, so a route missing one of the two refusals cannot hide behind a
    // sibling that has it.
    const routes: ["GET" | "POST" | "PATCH" | "DELETE", string, unknown?][] = [
      ["GET", collection],
      ["POST", collection, sauces([aioli])],
      ["GET", path],
      ["PATCH", path, sauces([aioli])],
      ["PATCH", path, { active: false }],
      ["DELETE", path],
      ["GET", `${path}/dependants`],
    ];
    for (const [method, routePath, body] of routes) {
      for (const [cookie, status, code] of [
        [null, 401, "management_session.required"],
        [staffCookie, 403, "authorization.not_permitted"],
      ] as const) {
        const res = await send(app, method, routePath, {
          cookie,
          ...(body === undefined ? {} : { body }),
        });
        expect(res.status, `${method} ${routePath}`).toBe(status);
        expect(await res.json()).toMatchObject({ error: { code } });
      }
    }
    const malformed = `${collection}/not-a-uuid`;
    for (const [method, routePath, body] of [
      ["GET", malformed],
      ["PATCH", malformed, sauces([aioli])],
      ["DELETE", malformed],
      ["GET", `${malformed}/dependants`],
    ] as ["GET" | "PATCH" | "DELETE", string, unknown?][]) {
      const res = await send(app, method, routePath, {
        ...(body === undefined ? {} : { body }),
      });
      expect(res.status, `${method} ${routePath}`).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
    }
    // A well-formed id naming no list, on each of the four `:id` routes — the read reaches
    // `getExtraList`, the update and the delete reach `assertExtraListForWrite`, the preview reaches
    // `assertExtraList`, and all four must answer 404 rather than the boundary's 400 default. The
    // PATCH body is a VALID one, or the contract would refuse it before the list is looked up.
    const absentId = "33333333-3333-4333-8333-333333333333";
    const absentPath = `${collection}/${absentId}`;
    for (const [method, routePath, body] of [
      ["GET", absentPath],
      ["PATCH", absentPath, sauces([aioli])],
      ["PATCH", absentPath, { active: false }],
      ["DELETE", absentPath],
      ["GET", `${absentPath}/dependants`],
    ] as ["GET" | "PATCH" | "DELETE", string, unknown?][]) {
      const absent = await send(app, method, routePath, {
        ...(body === undefined ? {} : { body }),
      });
      expect(absent.status, `${method} ${routePath}`).toBe(404);
      expect(await absent.json()).toMatchObject({
        error: { code: "extras.not_found", params: { extraListId: absentId } },
      });
    }
  });

  it("previews what deleting a list would touch — the products carrying it", async () => {
    const app = mountApp();
    const [aioli] = await twoProducts(app);
    const list = await createListVia(app, { ...sauces([aioli]), name: "List with dependants" });
    const productId = await createProductVia(app);
    const attached = await saveEditorFixture(app, productId, {
      modifiers: [{ kind: "extras", id: list.id }],
    });
    expect(attached.status).toBe(200);
    const res = await send(app, "GET", `/management-api/modifiers/extras/${list.id}/dependants`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      dependants: { products: [{ id: productId, name: "Dish with lists" }] },
    });
  });
});

describe("mountMenuApi — extras lists and products with variants", () => {
  type Editor = Record<string, unknown> & { variants: { id: string; name: string }[] };
  const editor = async (app: Hono, id: string) =>
    (await (await send(app, "GET", `/management-api/products/${id}/editor`)).json()) as Editor;
  const glassVariant = (active: boolean) => ({
    name: "Wine glass",
    customerName: null,
    kitchenName: null,
    image: null,
    unitPrice: null,
    available: true,
    active,
  });

  it("includes an inherited variant's extras list in its parent's unit-change usage", async () => {
    const app = mountApp();
    const parentId = await createNamedProductVia(app, `Wine ${crypto.randomUUID()}`);
    const created = await send(app, "PUT", `/management-api/products/${parentId}/editor`, {
      body: { ...(await editor(app, parentId)), variants: [glassVariant(true)] },
    });
    expect(created.status).toBe(200);
    const variantId = ((await created.json()) as Editor).variants[0]!.id;
    const list = await send(app, "POST", "/management-api/modifiers/extras", {
      body: { name: "Wine extras", items: [{ productId: variantId }] },
    });
    expect(list.status).toBe(201);
    const { extraList } = (await list.json()) as { extraList: ExtraList };

    const response = await send(app, "GET", `/management-api/products/${parentId}/extra-usage`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      {
        productId: variantId,
        productName: "Wine glass",
        lists: [{ id: extraList.id, name: "Wine extras", menus: [] }],
      },
    ]);

    const [each] = (
      await suite.db.execute<{ id: string }>(sql`select id from units where seed_key = 'each'`)
    ).rows;
    await suite.db.execute(sql`update products set unit_id = ${each!.id} where id = ${variantId}`);
    const after = await send(app, "GET", `/management-api/products/${parentId}/extra-usage`);
    expect(after.status).toBe(200);
    expect(await after.json()).toEqual([
      {
        productId: variantId,
        productName: "Wine glass",
        lists: [{ id: extraList.id, name: "Wine extras", menus: [] }],
      },
    ]);
  });

  it("answers 400 extras.product_has_variants to a list naming a product with an Active variant, on create and on update", async () => {
    const app = mountApp();
    const breadId = await createNamedProductVia(app, `Bread ${crypto.randomUUID()}`);
    const wineId = await createNamedProductVia(app, `Wine ${crypto.randomUUID()}`);
    const withVariant = await send(app, "PUT", `/management-api/products/${wineId}/editor`, {
      body: { ...(await editor(app, wineId)), variants: [glassVariant(true)] },
    });
    expect(withVariant.status).toBe(200);
    const refusal = {
      error: {
        code: "extras.product_has_variants",
        params: { field: "items.1.productId", productId: wineId },
      },
    };

    const created = await send(app, "POST", "/management-api/modifiers/extras", {
      body: { name: "Sides", items: [{ productId: breadId }, { productId: wineId }] },
    });
    expect(created.status).toBe(400);
    expect(await created.json()).toEqual(refusal);

    const list = await send(app, "POST", "/management-api/modifiers/extras", {
      body: { name: "Sides", items: [{ productId: breadId }] },
    });
    expect(list.status).toBe(201);
    const { extraList } = (await list.json()) as { extraList: ExtraList };
    const updated = await send(app, "PATCH", `/management-api/modifiers/extras/${extraList.id}`, {
      body: { name: "Sides", items: [{ productId: breadId }, { productId: wineId }] },
    });
    expect(updated.status).toBe(400);
    expect(await updated.json()).toEqual(refusal);
  });

  it("answers 409 product.offered_as_extra to an Active variant on a product a list offers, naming the list", async () => {
    const app = mountApp();
    const beerId = await createNamedProductVia(app, `Stout ${crypto.randomUUID()}`);
    const list = await send(app, "POST", "/management-api/modifiers/extras", {
      body: { name: "ES drinks extra", items: [{ productId: beerId }] },
    });
    expect(list.status).toBe(201);
    const { extraList } = (await list.json()) as { extraList: ExtraList };
    const extraLists = [{ id: extraList.id, name: "ES drinks extra" }];
    const parent = await editor(app, beerId);

    const fromParent = await send(app, "PUT", `/management-api/products/${beerId}/editor`, {
      body: { ...parent, variants: [glassVariant(true)] },
    });
    expect(fromParent.status).toBe(409);
    expect(await fromParent.json()).toEqual({
      error: {
        code: "product.offered_as_extra",
        params: { field: "variants.0.active", extraLists },
      },
    });

    const inactive = await send(app, "PUT", `/management-api/products/${beerId}/editor`, {
      body: { ...parent, variants: [glassVariant(false)] },
    });
    expect(inactive.status).toBe(200);
    const variantId = ((await inactive.json()) as Editor).variants[0]!.id;
    const fromOwnPage = await send(app, "PUT", `/management-api/products/${variantId}/editor`, {
      body: { ...(await editor(app, variantId)), active: true },
    });
    expect(fromOwnPage.status).toBe(409);
    expect(await fromOwnPage.json()).toEqual({
      error: { code: "product.deleted", params: { productId: variantId } },
    });

    expect(
      (await suite.db.execute(sql`select active from products where id = ${variantId}`)).rows,
    ).toEqual([{ active: 0 }]);
  });
});

describe("menu name edits", () => {
  it("renames a menu in place and validates name, identity and permission", async () => {
    const app = mountApp();
    const id = await createMenuVia(app, "Lunch");
    const path = `/management-api/menus/${id}`;
    expect((await send(app, "PATCH", path, { body: { name: "Dinner" } })).status).toBe(204);
    const rows = await (await send(app, "GET", "/management-api/menus")).json();
    expect(rows).toEqual(expect.arrayContaining([expect.objectContaining({ id, name: "Dinner" })]));
    expect((await send(app, "PATCH", path, { body: { name: "Wrong" }, cookie: null })).status).toBe(
      401,
    );
    expect(
      (await send(app, "PATCH", path, { body: { name: "Wrong" }, cookie: staffCookie })).status,
    ).toBe(403);
    for (const name of ["", "  ", 4, null])
      expect((await send(app, "PATCH", path, { body: { name } })).status).toBe(400);
    expect(
      (await send(app, "PATCH", "/management-api/menus/bad-id", { body: { name: "Wrong" } }))
        .status,
    ).toBe(400);
    expect(
      (
        await send(app, "PATCH", `/management-api/menus/${crypto.randomUUID()}`, {
          body: { name: "Wrong" },
        })
      ).status,
    ).toBe(404);
  });
});

describe("all menu structures", () => {
  it("returns the listed menus and their structures in one authorised answer", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, `Aggregate ${crypto.randomUUID()}`);
    const setMenu = await withTransaction(suite.db, (tx) =>
      createMenu(tx, {
        name: `Set menu ${crypto.randomUUID()}`,
        kind: "set_menu",
        setPrice: "14.00",
      }),
    );
    const expectedMenus = (await (await send(app, "GET", "/management-api/menus")).json()) as {
      id: string;
    }[];
    const expected = [];
    for (const menu of expectedMenus)
      expected.push({
        menu: Object.fromEntries(Object.entries(menu).filter(([key]) => key !== "heldBy")),
        structure: await (
          await send(app, "GET", `/management-api/menus/${menu.id}/structure`)
        ).json(),
      });
    const response = await send(app, "GET", "/management-api/menus/structures");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(expected);
    expect(expectedMenus.map(({ id }) => id)).toEqual(expect.arrayContaining([menuId, setMenu.id]));
  });

  it("requires a manager session before returning any structures", async () => {
    const app = mountApp();
    for (const [cookie, status, code] of [
      [null, 401, "management_session.required"],
      [staffCookie, 403, "authorization.not_permitted"],
    ] as const) {
      const response = await send(app, "GET", "/management-api/menus/structures", { cookie });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
  });
});

describe("a menu's structure", () => {
  it("creates a menu with its top level, and reads what the top level holds", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Structured menu");
    const path = `/management-api/menus/${menuId}/structure`;
    expect((await send(app, "GET", path, { cookie: null })).status).toBe(401);
    expect((await send(app, "GET", path, { cookie: staffCookie })).status).toBe(403);
    const empty = await send(app, "GET", path);
    expect(empty.status).toBe(200);
    const { rootSectionId, nodes, root } = (await empty.json()) as {
      root: {
        internalName: string;
        names: Record<string, string>;
        image: string | null;
        color: string | null;
      };
      rootSectionId: string;
      nodes: unknown[];
    };
    expect(nodes).toEqual([]);
    const [shell] = await storedMenuParts(suite.db, menuId);
    expect(shell).toMatchObject({ menuId, rootSectionId });
    expect(root).toMatchObject({ names: {}, image: null, color: null });

    const productId = await createNamedProductVia(app, `Offered ${crypto.randomUUID()}`);
    const drinksName = `Drinks ${crypto.randomUUID()}`;
    const drinksMenu = await createMenuVia(app, drinksName);
    const drinks = { id: await menuRootVia(app, drinksMenu) };
    const members = `/management-api/sections/${rootSectionId}/members`;
    const onRoot = await send(app, "POST", members, {
      body: { ref: { kind: "section", sectionId: drinks.id } },
    });
    expect(onRoot.status).toBe(201);
    const item = await send(app, "POST", members, {
      body: { ref: { kind: "product", productId } },
    });
    expect(item.status).toBe(201);
    expect(((await (await send(app, "GET", path)).json()) as { nodes: unknown[] }).nodes).toEqual([
      {
        memberId: ((await onRoot.json()) as { id: string }).id,
        ref: { kind: "section", sectionId: drinks.id },
        internalName: drinksName,
        names: {},
        image: null,
        color: null,
        ownerMenuId: drinksMenu,
        includedMenuId: drinksMenu,
        folder: { showAsFolder: true, overrides: {} },
        children: [],
      },
      { memberId: ((await item.json()) as { id: string }).id, ref: { kind: "product", productId } },
    ]);

    expect(
      (await send(app, "GET", `/management-api/menus/${crypto.randomUUID()}/structure`)).status,
    ).toBe(404);
    expect((await send(app, "GET", "/management-api/menus/bad-id/structure")).status).toBe(400);
  });

  it("takes a product off a menu's top level, and then adds it again on the same row", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Removed menu");
    const productId = await createNamedProductVia(app, `Offered ${crypto.randomUUID()}`);
    const itemId = await offerVia(app, menuId, productId, "2.00");
    const structure = (await (
      await send(app, "GET", `/management-api/menus/${menuId}/structure`)
    ).json()) as { rootSectionId: string; nodes: { memberId: string }[] };
    const members = `/management-api/sections/${structure.rootSectionId}/members`;
    expect((await send(app, "DELETE", `${members}/${structure.nodes[0]!.memberId}`)).status).toBe(
      204,
    );
    expect(await menuPricesVia(app, menuId)).toEqual([]);
    const again = await send(app, "POST", members, {
      body: { ref: { kind: "product", productId } },
    });
    expect(again.status).toBe(201);
    expect(await menuPricesVia(app, menuId)).toMatchObject([
      { menuItemId: itemId, override: null },
    ]);
  });
});

it.each([
  ["POST", "sections/:id/sections"],
  ["GET", "sections/:id"],
  ["PATCH", "sections/:id"],
  ["DELETE", "sections/:id"],
  ["GET", "sections/:id/members"],
  ["POST", "sections/:id/members"],
  ["POST", "sections/:id/members/move-in"],
  ["POST", "section-members/remove"],
  ["POST", "sections/delete"],
  ["PUT", "sections/:id/members/:member/position"],
  ["PUT", "sections/:id/members/:member/folder"],
  ["POST", "sections/:id/members/:member/replace"],
] as const)("blocks %s %s remotely", (method, route) => {
  const url =
    "/management-api/" +
    route.replace(":id", crypto.randomUUID()).replace(":member", crypto.randomUUID());
  expect(outsideManagement(method, url)).toBe(false);
});

it("allows adding products and removing a dish remotely", () => {
  const members = `/management-api/sections/${crypto.randomUUID()}/members`;
  expect(outsideManagement("POST", `${members}/products`)).toBe(true);
  expect(outsideManagement("DELETE", `${members}/${crypto.randomUUID()}`)).toBe(true);
});

it.each([
  ["GET", "/prices", undefined],
  ["GET", "/items/:item/variants", undefined],
  ["PUT", "/items/:item/variants", { variants: [] }],
  ["PATCH", "/items/:item/variants/:variant", { price: null }],
] as const)("returns 404 for the retired %s menu request %s", async (method, path, body) => {
  const menuId = crypto.randomUUID();
  const resource = path
    .replace(":item", crypto.randomUUID())
    .replace(":variant", crypto.randomUUID());
  const response = await send(mountApp(), method, `/management-api/menus/${menuId}${resource}`, {
    body,
  });
  expect(response.status).toBe(404);
  expect(await response.text()).toBe("404 Not Found");
});

describe("a menu's prices", () => {
  it("lists each product the menu reaches with its own price, the menu's override and the price charged", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Priced menu");
    const name = `Offered ${crypto.randomUUID()}`;
    const product = await send(app, "POST", "/management-api/products", {
      body: {
        categoryId: null,
        name,
        customerName: { en: `${name} (customer)`, es: `${name} (ES customer)` },
        pricingUnit: "each",
        unitPrice: "1.00",
      },
    });
    expect(product.status).toBe(201);
    const productId = ((await product.json()) as { id: string }).id;
    // This route takes no kitchen name, so it is written to the row.
    await suite.db.execute(
      sql`update products set kitchen_name = ${`${name} (kitchen)`} where id = ${productId}`,
    );
    const items = `/management-api/menus/${menuId}/items`;
    const itemId = await offerVia(app, menuId, productId, "1.40");
    const path = `/management-api/menus/${menuId}/read?part=prices`;
    expect((await send(app, "GET", path, { cookie: null })).status).toBe(401);
    expect((await send(app, "GET", path, { cookie: staffCookie })).status).toBe(403);
    expect(await menuPricesVia(app, menuId)).toEqual([
      {
        menuItemId: itemId,
        combined: {
          productId,
          price: {
            state: "decided",
            value: "1.40",
            source: { kind: "own" },
            otherwise: {
              state: "decided",
              value: "1.00",
              source: { kind: "product" },
              otherwise: null,
            },
          },
          variants: [],
        },
        productId,
        name,
        categoryId: null,
        placements: [[]],
        override: "1.40",
        effectivePrice: "1.40",
        available: true,
        variants: [],
      },
    ]);
    // "Use product price" clears the override, and the row then charges the product's own price.
    expect(
      (await send(app, "PATCH", `${items}/${itemId}`, { body: { grossPrice: null } })).status,
    ).toBe(204);
    expect(await menuPricesVia(app, menuId)).toMatchObject([
      { menuItemId: itemId, override: null, effectivePrice: "1.00" },
    ]);

    const unknown = await send(
      app,
      "GET",
      `/management-api/menus/${crypto.randomUUID()}/read?part=prices`,
    );
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toMatchObject({
      prices: { status: 404, body: { error: { code: "menu.not_found" } } },
    });
    const bad = await send(app, "GET", "/management-api/menus/bad-id/read?part=prices");
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({
      error: { code: "shared.invalid_id", params: { kind: "MenuId", value: "bad-id" } },
    });
  });
});

describe("publishing a menu", () => {
  const HASH = /^[0-9a-f]{64}$/;

  /** A new menu offering one new product at a menu price of 2.00. */
  async function menuWithProduct(
    app: Hono,
  ): Promise<{ menuId: string; itemId: string; name: string; productId: string }> {
    const menuId = await createMenuVia(app, `Published menu ${crypto.randomUUID()}`);
    const name = `Offered ${crypto.randomUUID()}`;
    const productId = await createNamedProductVia(app, name);
    return { menuId, itemId: await offerVia(app, menuId, productId, "2.00"), name, productId };
  }

  async function preview(app: Hono, menuId: string): Promise<MenuPreview> {
    const res = await send(app, "GET", `/management-api/menus/${menuId}/preview`);
    expect(res.status).toBe(200);
    return (await res.json()) as MenuPreview;
  }

  async function status(app: Hono, menuId: string): Promise<MenuStatus> {
    const res = await send(app, "GET", `/management-api/menus/${menuId}/status`);
    expect(res.status).toBe(200);
    return (await res.json()) as MenuStatus;
  }

  async function versionsOf(menuId: string) {
    return suite.db
      .select({ number: menuVersions.number, publishedBy: menuVersions.createdBy })
      .from(menuVersions)
      .where(eq(menuVersions.menuId, menuId))
      .orderBy(menuVersions.number);
  }

  it("saves the default customer appearance and refreshes a published preview without republishing", async () => {
    const app = mountApp();
    const { menuId } = await menuWithProduct(app);
    const other = await createMenuVia(app, "Evening menu");
    const set = await withTransaction(suite.db, (tx) =>
      createMenu(tx, { name: "Chef's lunch", kind: "set_menu", setPrice: "14.00" }),
    );
    const removed = await withTransaction(suite.db, async (tx) => {
      const archived = await createMenu(tx, {
        name: "Archived set menu",
        kind: "set_menu",
        setPrice: "12.00",
      });
      await deleteMenu(tx, archived.id, managerPersonId);
      return archived.id;
    });
    await suite.db.insert(customerMenuStyles).values({
      name: "Default",
      nameKey: "default",
      isDefault: true,
      appearance: {},
    });
    const { hash } = await preview(app, menuId);
    const published = await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
      body: { expectedHash: hash },
    });
    expect(published.status).toBe(200);
    await published.json();
    const before = await versionsOf(menuId);

    const path = `/management-api/menus/${menuId}/customer-style`;
    const initial = await send(app, "GET", path);
    expect(initial.status).toBe(200);
    const [style] = (await initial.json()) as CustomerMenuStyle[];
    expect(style).toMatchObject({
      name: "Default",
      appearance: {},
      affectedMenus: expect.arrayContaining([{ id: other, name: "Evening menu" }]),
    });
    const affectedIds = style!.affectedMenus.map(({ id }) => id);
    expect(affectedIds).not.toContain(menuId);
    expect(affectedIds).not.toContain(removed);
    expect(affectedIds).toContain(set.id);
    const appearance = { pageColor: "#fbf7ef", headingFont: "serif" };
    const saved = await send(app, "PUT", path, { body: { styleId: style!.id, appearance } });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ appearance });
    const online = await send(app, "GET", `/management-api/menus/${menuId}/customer-preview`);
    expect(online.status).toBe(200);
    expect(await online.json()).toMatchObject({ state: "published", appearance });
    expect(await versionsOf(menuId)).toEqual(before);
  });

  it("refuses customer style edits without menu permission and rejects an unknown style field", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Customer style permissions");
    const path = `/management-api/menus/${menuId}/customer-style`;
    const styleId = "0193b4cc-984a-7f73-8cab-b5373af6720f";
    for (const method of ["GET", "PUT"] as const) {
      const denied = await send(app, method, path, {
        cookie: staffCookie,
        ...(method === "PUT" && { body: { styleId, appearance: {} } }),
      });
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({
        error: { code: "authorization.not_permitted" },
      });
    }
    const invalid = await send(app, "PUT", path, {
      body: { styleId, appearance: { logo: `${"a".repeat(64)}.webp` } },
    });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "logo" } },
    });
  });

  it("lists the saved online address only for an enabled regular menu", async () => {
    const app = mountApp();
    const { menuId } = await menuWithProduct(app);
    const offline = await createMenuVia(app, "Offline menu");
    const { id: set } = await withTransaction(suite.db, (tx) =>
      createMenu(tx, { name: "Set without an address", kind: "set_menu", setPrice: "14.00" }),
    );
    const { hash } = await preview(app, menuId);
    const path = `/management-api/menus/${menuId}`;
    expect(
      (await send(app, "POST", `${path}/publish`, { body: { expectedHash: hash } })).status,
    ).toBe(200);
    for (const [id, address, enabled] of [
      [menuId, "lunch", true],
      [offline, "dinner", false],
    ] as const) {
      expect(
        (
          await send(app, "PUT", `/management-api/menus/${id}/customer-settings`, {
            body: {
              styleId: null,
              online: { address, enabled, photos: "none" },
              print: {
                paper: "a4",
                orientation: "portrait",
                photos: "none",
                allergens: "icons",
                pageColor: "style",
                layout: "one-column",
                sections: [],
              },
            },
          })
        ).status,
      ).toBe(200);
    }
    const rows = (await (await send(app, "GET", "/management-api/menus")).json()) as {
      id: string;
      onlineAddress?: string;
    }[];
    expect(rows.find(({ id }) => id === menuId)?.onlineAddress).toBe("lunch");
    expect(rows.find(({ id }) => id === offline)).not.toHaveProperty("onlineAddress");
    expect(rows.find(({ id }) => id === set)).not.toHaveProperty("onlineAddress");
  });

  it("serves the published customer page while a different price is being edited", async () => {
    const app = mountApp();
    const { menuId, itemId, name } = await menuWithProduct(app);
    const path = `/management-api/menus/${menuId}/customer-preview?language=ja`;
    const unpublished = await send(app, "GET", path);
    expect(unpublished.status).toBe(200);
    expect(unpublished.headers.get("cache-control")).toBe("no-store");
    expect(await unpublished.json()).toEqual({ state: "unpublished" });

    const { hash } = await preview(app, menuId);
    expect(
      (
        await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
          body: { expectedHash: hash },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await send(app, "PATCH", `/management-api/menus/${menuId}/items/${itemId}`, {
          body: { grossPrice: "2.50" },
        })
      ).status,
    ).toBe(204);

    const staffOrigin = "https://staff.example.test";
    const staff = createStaffApp(app, async () => staffOrigin);
    const published = await send(staff, "GET", `${staffOrigin}${path}`, {
      cookie: await outsideCookie(suite.db, managerPersonId),
    });
    expect(published.status).toBe(200);
    expect(published.headers.get("cache-control")).toBe("no-store");
    expect(await published.json()).toMatchObject({
      state: "published",
      menu: {
        language: "es",
        members: [{ name, price: { min: "2.00", max: "2.00" }, unit: "" }],
      },
    });
  });

  it("keeps a published customer extra's default and declaration after draft edits", async () => {
    const app = mountApp();
    const { menuId, productId } = await menuWithProduct(app);
    const extra = await createNamedProductVia(app, `Dressing ${crypto.randomUUID()}`);
    expect((await saveEditorFixture(app, extra, { allergens: { mustard: {} } })).status).toBe(200);
    const listBody = {
      name: `Dressings ${crypto.randomUUID()}`,
      customerName: { es: "Dressings" },
      items: [{ productId: extra, preselected: true }],
    };
    const created = await send(app, "POST", "/management-api/modifiers/extras", { body: listBody });
    expect(created.status).toBe(201);
    const { extraList } = (await created.json()) as { extraList: ExtraList };
    const attached = await saveEditorFixture(app, productId, {
      modifiers: [{ kind: "extras", id: extraList.id }],
    });
    expect(attached.status).toBe(200);
    const { hash } = await preview(app, menuId);
    const published = await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
      body: { expectedHash: hash },
    });
    expect(published.status).toBe(200);

    expect((await saveEditorFixture(app, extra, { allergens: { milk: {} } })).status).toBe(200);
    const changed = await send(app, "PATCH", `/management-api/modifiers/extras/${extraList.id}`, {
      body: {
        ...listBody,
        items: [{ id: extraList.items[0]!.id, productId: extra, preselected: false }],
      },
    });
    expect(changed.status).toBe(200);

    const response = await send(app, "GET", `/management-api/menus/${menuId}/customer-preview`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      state: "published",
      menu: {
        members: [{ modifiers: [{ items: [{ preselected: true, allergens: { mustard: {} } }] }] }],
      },
    });
  });

  it("shows an included price clash in prices and refuses publication without a version", async () => {
    const app = mountApp();
    const child = await createMenuVia(app, `Drinks ${crypto.randomUUID()}`);
    const parent = await createMenuVia(app, `Evening ${crypto.randomUUID()}`);
    const productId = await createNamedProductVia(app, `Lager ${crypto.randomUUID()}`);
    await offerVia(app, child, productId, "2.00");
    await offerVia(app, parent, productId);
    const childRoot = await menuRootVia(app, child);
    const parentRoot = await menuRootVia(app, parent);
    const included = await send(app, "POST", `/management-api/sections/${parentRoot}/members`, {
      body: { ref: { kind: "section", sectionId: childRoot } },
    });
    expect(included.status).toBe(201);
    const rows = await menuPricesVia(app, parent);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          productId,
          combined: expect.objectContaining({
            price: {
              state: "clash",
              candidates: [
                expect.objectContaining({ value: "1.00" }),
                expect.objectContaining({ value: "2.00" }),
              ],
            },
          }),
        }),
      ]),
    );
    const proposed = await preview(app, parent);
    expect(proposed.clashes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ productId, field: "price", variantId: null }),
      ]),
    );
    const refused = await send(app, "POST", `/management-api/menus/${parent}/publish`, {
      body: { expectedHash: proposed.hash },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "menu.clashes_unresolved", params: { menuId: parent, count: 1 } },
    });
    expect(await versionsOf(parent)).toEqual([]);
  });

  it("answers 409 when a full menu holds a set menu with publishing problems", async () => {
    const app = mountApp();
    const full = await createMenuVia(app, "Full menu");
    const root = await menuRootVia(app, full);
    const set = await withTransaction(suite.db, async (tx) => {
      const draft = await createMenu(tx, {
        name: "Empty set menu",
        kind: "set_menu",
        setPrice: "14.00",
      });
      await addMember(tx, root, { kind: "set_menu", menuId: draft.id });
      return draft.id;
    });
    const proposed = await preview(app, full);
    const refused = await send(app, "POST", `/management-api/menus/${full}/publish`, {
      body: { expectedHash: proposed.hash },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "set_menu.not_publishable", params: { menuId: set, count: 2 } },
    });
  });

  it("previews, publishes and reports a menu as unpublished, current, then changed", async () => {
    const app = mountApp();
    const { menuId, itemId, name, productId } = await menuWithProduct(app);
    expect(await status(app, menuId)).toEqual({ state: "unpublished", clashes: 0 });

    const first = await preview(app, menuId);
    expect(first.hash).toMatch(HASH);
    expect(first.live).toBeNull();
    expect(first.changes).toEqual([
      expect.objectContaining({ kind: "product_added", name, under: [], source: "this_menu" }),
    ]);
    expect(first.warnings).toEqual([
      { kind: "allergens_unreviewed", products: [{ id: productId, name, parentName: null }] },
    ]);
    expect(first.status).toEqual({ state: "unpublished", clashes: 0 });
    expect(first.document).toMatchObject({ menuId, menuName: expect.any(String) });
    expect(first.document.root.members).toEqual([
      { kind: "product", menuItemId: itemId, productId: expect.any(String) },
    ]);
    expect(first.document.offers[itemId]).toMatchObject({ name, grossPrice: "2.00" });

    const publish = `/management-api/menus/${menuId}/publish`;
    const published = await send(app, "POST", publish, { body: { expectedHash: first.hash } });
    expect(published.status).toBe(200);
    const one = (await published.json()) as { versionId: string; number: number };
    expect(one).toEqual({
      versionId: expect.any(String),
      number: 1,
      publishedAt: expect.any(String),
    });
    expect(await versionsOf(menuId)).toEqual([{ number: 1, publishedBy: managerPersonId }]);
    expect(await status(app, menuId)).toEqual({
      state: "current",
      clashes: 0,
      version: 1,
      publishedAt: expect.any(String),
      hash: first.hash,
    });
    const current = await status(app, menuId);
    expect(await preview(app, menuId)).toEqual({
      clashes: [],
      setMenuProblems: [],
      hash: first.hash,
      changes: [],
      warnings: [
        { kind: "allergens_unreviewed", products: [{ id: productId, name, parentName: null }] },
      ],
      status: current,
      document: first.document,
      live: { versionId: one.versionId, document: first.document },
    });

    expect(
      (
        await send(app, "PATCH", `/management-api/menus/${menuId}/items/${itemId}`, {
          body: { grossPrice: "2.50" },
        })
      ).status,
    ).toBe(204);
    expect(await status(app, menuId)).toMatchObject({ state: "changed", clashes: 0, version: 1 });
    const second = await preview(app, menuId);
    expect(second.hash).not.toBe(first.hash);
    expect(second.live).toEqual({ versionId: one.versionId, document: first.document });
    expect(second.changes).toEqual([
      expect.objectContaining({ kind: "price_changed", name, from: "2.00", to: "2.50" }),
    ]);
    expect(second.status).toEqual({ ...current, state: "changed", clashes: 0 });
    const again = await send(app, "POST", publish, { body: { expectedHash: second.hash } });
    expect(again.status).toBe(200);
    const two = (await again.json()) as { versionId: string; number: number };
    expect(two.number).toBe(2);
    expect(two.versionId).not.toBe(one.versionId);
    const [live] = await suite.db
      .select({ versionId: menuReleases.versionId })
      .from(menuReleases)
      .where(sql`${menuReleases.menuId} = ${menuId} and ${menuReleases.state} = 'live'`);
    expect(live).toEqual({ versionId: two.versionId });
    expect(await status(app, menuId)).toMatchObject({ state: "current", clashes: 0, version: 2 });
  });

  it.each([false, true])(
    "keeps preview targets and live facts together after a shared edit (included %s)",
    async (included) => {
      const app = mountApp();
      const menuId = await createMenuVia(app, `Preview parent ${crypto.randomUUID()}`);
      const ownerId = included
        ? await createMenuVia(app, `Preview child ${crypto.randomUUID()}`)
        : menuId;
      const productId = await createNamedProductVia(app, `Frozen dish ${crypto.randomUUID()}`);
      await offerVia(app, ownerId, productId);
      const sectionIds: string[] = [];
      if (included) {
        const childRoot = await menuRootVia(app, ownerId);
        sectionIds.push(childRoot);
        expect(
          (
            await send(
              app,
              "POST",
              `/management-api/sections/${await menuRootVia(app, menuId)}/members`,
              {
                body: { ref: { kind: "section", sectionId: childRoot } },
              },
            )
          ).status,
        ).toBe(201);
      }
      const priceRows = await menuPricesVia(app, menuId);
      const itemId = priceRows.find((row) => row.productId === productId)!.menuItemId;
      const initial = await preview(app, menuId);
      const published = await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
        body: { expectedHash: initial.hash },
      });
      expect(published.status).toBe(200);
      const version = (await published.json()) as { versionId: string; number: number };
      const current = await preview(app, menuId);
      expect(current.live).toEqual({ versionId: version.versionId, document: initial.document });
      expect((await saveEditorFixture(app, productId, { unitPrice: "3.75" })).status).toBe(200);
      const updated = await preview(app, menuId);
      expect(updated.live).toEqual(current.live);
      expect(updated.hash).not.toBe(current.hash);
      expect(updated.document.offers[itemId]!.unitPrice).toBe("3.75");
      expect(updated.changes).toEqual([
        expect.objectContaining({
          id: expect.any(String),
          kind: "price_changed",
          productId,
          from: "1.00",
          to: "3.75",
          targets: {
            before: [
              {
                kind: "product",
                sectionIds,
                menuItemId: itemId,
                productId,
                field: { kind: "price" },
              },
            ],
            after: [
              {
                kind: "product",
                sectionIds,
                menuItemId: itemId,
                productId,
                field: { kind: "price" },
              },
            ],
          },
        }),
      ]);
      const versions = await versionsOf(menuId);
      const pointer = await suite.db
        .select()
        .from(menuReleases)
        .where(sql`${menuReleases.menuId} = ${menuId} and ${menuReleases.state} = 'live'`);
      const refused = await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
        body: { expectedHash: current.hash },
      });
      expect(refused.status).toBe(409);
      expect(await refused.json()).toEqual({
        error: { code: "menu.changed_since_preview", params: { menuId } },
      });
      expect(await versionsOf(menuId)).toEqual(versions);
      expect(
        await suite.db.select().from(menuReleases).where(eq(menuReleases.menuId, menuId)),
      ).toEqual(pointer);
      expect((await preview(app, menuId)).changes.map((change) => change.id)).toEqual(
        updated.changes.map((change) => change.id),
      );
      expect(
        (
          await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
            body: { expectedHash: updated.hash },
          })
        ).status,
      ).toBe(200);
      expect((await versionsOf(menuId)).map((row) => row.number)).toEqual([1, 2]);
    },
  );

  it("refuses a hash from before the latest edit and writes nothing", async () => {
    const app = mountApp();
    const { menuId, itemId } = await menuWithProduct(app);
    const stale = (await preview(app, menuId)).hash;
    await send(app, "PATCH", `/management-api/menus/${menuId}/items/${itemId}`, {
      body: { grossPrice: "3.00" },
    });
    const refused = await send(app, "POST", `/management-api/menus/${menuId}/publish`, {
      body: { expectedHash: stale },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: "menu.changed_since_preview", params: { menuId } },
    });
    expect(await versionsOf(menuId)).toEqual([]);
    expect(await status(app, menuId)).toEqual({ state: "unpublished", clashes: 0 });
  });

  it("answers a publish of an unchanged menu with its live version, writing nothing", async () => {
    const app = mountApp();
    const { menuId } = await menuWithProduct(app);
    const { hash } = await preview(app, menuId);
    const publish = `/management-api/menus/${menuId}/publish`;
    const first = await send(app, "POST", publish, { body: { expectedHash: hash } });
    expect(first.status).toBe(200);
    const live = (await first.json()) as { versionId: string; number: number };
    const again = await send(app, "POST", publish, { body: { expectedHash: hash } });
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual(live);
    expect(await versionsOf(menuId)).toEqual([{ number: 1, publishedBy: managerPersonId }]);
  });

  it("warns about a shortcut that publishing keeps as an empty slot", async () => {
    const app = mountApp();
    const { menuId, name, productId: offeredId } = await menuWithProduct(app);
    const offMenu = `Off menu ${crypto.randomUUID()}`;
    const productId = await createNamedProductVia(app, offMenu);
    const [details] = await storedMenuParts(suite.db, menuId).then((rows) =>
      rows.map((row) => ({ homeSectionId: row.homeSectionId })),
    );
    await suite.db
      .insert(sectionMembers)
      .values({ sectionId: details!.homeSectionId, position: 0, productId });
    expect((await preview(app, menuId)).warnings).toEqual([
      { kind: "shortcut_missing", name: offMenu },
      { kind: "allergens_unreviewed", products: [{ id: offeredId, name, parentName: null }] },
    ]);
  });

  it("answers every ordinary menu's status in one request", async () => {
    const app = mountApp();
    const published = await menuWithProduct(app);
    const { hash } = await preview(app, published.menuId);
    await send(app, "POST", `/management-api/menus/${published.menuId}/publish`, {
      body: { expectedHash: hash },
    });
    const unpublished = await menuWithProduct(app);
    await withTransaction(suite.db, (tx) =>
      createMenu(tx, {
        name: "No own publication",
        kind: "set_menu",
        setPrice: "14",
      }),
    );
    const path = "/management-api/menus/status";
    const anonymous = await send(app, "GET", path, { cookie: null });
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({
      error: { code: "management_session.required" },
    });
    const staff = await send(app, "GET", path, { cookie: staffCookie });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    const res = await send(app, "GET", path);
    expect(res.status).toBe(200);
    const all = (await res.json()) as Record<string, MenuStatus>;
    expect(all[published.menuId]).toEqual({
      state: "current",
      clashes: 0,
      version: 1,
      publishedAt: expect.any(String),
      hash,
    });
    expect(all[unpublished.menuId]).toEqual({ state: "unpublished", clashes: 0 });
    const menus = (await (await send(app, "GET", "/management-api/menus")).json()) as {
      id: string;
      kind: string;
    }[];
    expect(Object.keys(all).sort()).toEqual(
      menus
        .filter(({ kind }) => kind === "menu")
        .map(({ id }) => id)
        .sort(),
    );
  });

  it.each(["status", "preview"])(
    "refuses GET …/%s without a manager, or for no menu",
    async (tail) => {
      const app = mountApp();
      const { menuId } = await menuWithProduct(app);
      const path = `/management-api/menus/${menuId}/${tail}`;
      const anonymous = await send(app, "GET", path, { cookie: null });
      expect(anonymous.status).toBe(401);
      expect(await anonymous.json()).toMatchObject({
        error: { code: "management_session.required" },
      });
      const staff = await send(app, "GET", path, { cookie: staffCookie });
      expect(staff.status).toBe(403);
      expect(await staff.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
      const missing = crypto.randomUUID();
      const unknown = await send(app, "GET", `/management-api/menus/${missing}/${tail}`);
      expect(unknown.status).toBe(404);
      expect(await unknown.json()).toMatchObject({
        error: { code: "menu.not_found", params: { menuId: missing } },
      });
      const bad = await send(app, "GET", `/management-api/menus/bad-id/${tail}`);
      expect(bad.status).toBe(400);
      expect(await bad.json()).toMatchObject({
        error: { code: "shared.invalid_id", params: { kind: "MenuId", value: "bad-id" } },
      });
    },
  );

  it("refuses a publish without a manager, for no menu, or without a hash", async () => {
    const app = mountApp();
    const { menuId } = await menuWithProduct(app);
    const { hash } = await preview(app, menuId);
    const path = `/management-api/menus/${menuId}/publish`;
    const body = { expectedHash: hash };
    const anonymous = await send(app, "POST", path, { body, cookie: null });
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({
      error: { code: "management_session.required" },
    });
    const staff = await send(app, "POST", path, { body, cookie: staffCookie });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    const missing = crypto.randomUUID();
    const unknown = await send(app, "POST", `/management-api/menus/${missing}/publish`, {
      body,
    });
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({
      error: { code: "menu.not_found", params: { menuId: missing } },
    });
    const bad = await send(app, "POST", "/management-api/menus/bad-id/publish", { body });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: { code: "shared.invalid_id" } });
    for (const refusedBody of [{}, { expectedHash: 4 }, { expectedHash: null }, null]) {
      const res = await send(app, "POST", path, { body: refusedBody });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "expectedHash" } },
      });
    }
    const malformed = await app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: managerCookie },
      body: "{ not json",
    });
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "expectedHash" } },
    });
    expect(await versionsOf(menuId)).toEqual([]);
  });
});

it.each([
  ["DELETE", "/management-api/categories/00000000-0000-0000-0000-000000000001"],
  ["GET", "/management-api/categories/00000000-0000-0000-0000-000000000001/dependants"],
  ["GET", "/management-api/categories/00000000-0000-0000-0000-000000000001/products"],
  ["POST", "/management-api/categories/00000000-0000-0000-0000-000000000001/products"],
  ["PUT", "/management-api/products/00000000-0000-0000-0000-000000000001/categories"],
] as const)("retired Categories route %s %s answers 404", async (method, path) => {
  const app = mountApp("en-GB");
  const response = await send(app, method, path, method === "GET" ? {} : { body: {} });
  expect(response.status).toBe(404);
  expect(await response.text()).toBe("404 Not Found");
});

it("authors a hierarchy and requires a session to read it", async () => {
  const app = mountApp("en-GB");
  await suite.db.execute(
    sql`update settings set doc = json_set(doc, '$.contentLanguages', null, '$.defaultContentLanguage', null) where module = 'venue'`,
  );
  const created = await send(app, "POST", "/management-api/categories", {
    body: { name: "Food", parentId: null },
  });
  expect(created.status).toBe(201);
  const category = (await created.json()) as { id: string };
  const path = `/management-api/categories/${category.id}`;
  expect(await (await send(app, "GET", path)).json()).toEqual({
    id: category.id,
    name: "Food",
    parentId: null,
    color: null,
  });
  const cycle = await send(app, "PATCH", path, { body: { parentId: category.id } });
  expect(cycle.status).toBe(409);
  expect(await cycle.json()).toMatchObject({ error: { code: "category.parent_cycle" } });
  const response = await send(app, "POST", "/management-api/products", {
    body: {
      categoryId: null,
      name: "Toast",
      unitPrice: "2",
      pricingUnit: "each",
    },
  });
  expect(response.status).toBe(201);
  expect((await send(app, "GET", path, { cookie: null })).status).toBe(401);
});

it("creates a category holding its colour, and refuses a colour of the wrong type or spelling", async () => {
  const app = mountApp("en-GB");
  const created = await send(app, "POST", "/management-api/categories", {
    body: { name: "Food", color: "red" },
  });
  expect(created.status).toBe(201);
  const category = (await created.json()) as { id: string };
  expect(category).toEqual({ id: category.id, name: "Food", parentId: null, color: "red" });
  const path = `/management-api/categories/${category.id}`;
  const wrongType = await send(app, "PATCH", path, { body: { color: 5 } });
  expect(wrongType.status).toBe(400);
  expect(await wrongType.json()).toMatchObject({
    error: { code: "management.request_invalid", params: { field: "color" } },
  });
  const wrongSpelling = await send(app, "PATCH", path, { body: { color: "redd" } });
  expect(wrongSpelling.status).toBe(400);
  expect(await wrongSpelling.json()).toMatchObject({
    error: { code: "category.invalid", params: { field: "color" } },
  });
  expect(await (await send(app, "GET", path)).json()).toMatchObject({ color: "red" });
});

// A menu price is a plain decimal the product editor would accept (`isProductPrice`,
// `packages/menu/src/price-limits.ts`): never negative (owner ruling, 2026-09-21), and never
// rounded to fit. The scope matters, because a corrective invoice's prices are deliberately
// negative elsewhere in the tree. This block pins the two routes that screen the body themselves;
// the next pins a sample of those that refuse through their own checks.
describe("a menu price outside the product editor's rule is refused at the request boundary", () => {
  const refusedPrices = ["-1.00", "1.999", "12345678901", "007", "-0.00", "1,00"];
  const productBody = {
    categoryId: null,
    name: "Priced product",
    pricingUnit: "each",
  };

  it.each(refusedPrices)(
    "POST /management-api/products refuses unitPrice %s and stores no row",
    async (unitPrice) => {
      const app = mountApp();
      const before = await (await send(app, "GET", "/management-api/products")).json();
      const res = await send(app, "POST", "/management-api/products", {
        body: { ...productBody, unitPrice },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "product.invalid", params: { field: "unitPrice" } },
      });
      expect(await (await send(app, "GET", "/management-api/products")).json()).toEqual(before);
    },
  );

  it.each([
    ["0", "0.00"],
    ["0.5", "0.50"],
    ["9999999999.99", "9999999999.99"],
  ])("POST /management-api/products still saves unitPrice %s, as %s", async (unitPrice, stored) => {
    const app = mountApp();
    const res = await send(app, "POST", "/management-api/products", {
      body: { ...productBody, name: `Edge ${unitPrice}`, unitPrice },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ unitPrice: stored });
  });

  it.each(refusedPrices)(
    "the menu-item write refuses grossPrice %s and keeps the stored price",
    async (grossPrice) => {
      const app = mountApp();
      const menuId = await createMenuVia(app, "Refused menu price menu");
      const productId = await createNamedProductVia(app, `Offered ${crypto.randomUUID()}`);
      const itemId = await offerVia(app, menuId, productId, "2.50");

      const res = await send(app, "PATCH", `/management-api/menus/${menuId}/items/${itemId}`, {
        body: { grossPrice },
      });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "product.invalid", params: { field: "grossPrice" } },
      });
      expect((await menuPricesVia(app, menuId))[0]).toMatchObject({
        override: "2.50",
        effectivePrice: "2.50",
      });
    },
  );

  it.each([
    ["0", "0.00"],
    ["0.5", "0.50"],
    ["9999999999.99", "9999999999.99"],
  ])("the menu-item write still saves grossPrice %s, as %s", async (grossPrice, stored) => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Edge menu price menu");
    const productId = await createNamedProductVia(app, `Offered ${crypto.randomUUID()}`);
    const itemId = await offerVia(app, menuId, productId);

    const res = await send(app, "PATCH", `/management-api/menus/${menuId}/items/${itemId}`, {
      body: { grossPrice },
    });
    expect(res.status).toBe(204);
    expect((await menuPricesVia(app, menuId))[0]).toMatchObject({
      override: stored,
      effectivePrice: stored,
    });
  });

  it("the menu-item write refuses a price on a product with variants", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Variant menu price menu");
    const productId = await createNamedProductVia(app, `Offered ${crypto.randomUUID()}`);
    const itemId = await offerVia(app, menuId, productId);
    await withTransaction(suite.db, (tx) =>
      setProductVariants(
        tx,
        productId,
        [
          {
            name: "Glass",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "2.00",
            available: true,
          },
        ],
        "en",
      ),
    );

    const res = await send(app, "PATCH", `/management-api/menus/${menuId}/items/${itemId}`, {
      body: { grossPrice: "3.00" },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "menu_item.has_variants", params: { menuItemId: itemId } },
    });
  });

  it("the menu-item write takes a blank grossPrice as the product's own price", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Blank menu price menu");
    // The product's own price is 1.00, so a blank menu price must charge exactly that.
    const productId = await createNamedProductVia(app, `Offered ${crypto.randomUUID()}`);
    const items = `/management-api/menus/${menuId}/items`;
    const offer = async () => (await menuPricesVia(app, menuId))[0]!;

    const itemId = await offerVia(app, menuId, productId);
    expect(await offer()).toMatchObject({ override: null, effectivePrice: "1.00" });

    expect(
      (await send(app, "PATCH", `${items}/${itemId}`, { body: { grossPrice: "2.50" } })).status,
    ).toBe(204);
    expect(await offer()).toMatchObject({ override: "2.50", effectivePrice: "2.50" });
    expect(
      (await send(app, "PATCH", `${items}/${itemId}`, { body: { grossPrice: null } })).status,
    ).toBe(204);
    expect(await offer()).toMatchObject({ override: null, effectivePrice: "1.00" });

    // A value of the wrong type is still refused, and changes nothing.
    const wrongPatch = await send(app, "PATCH", `${items}/${itemId}`, {
      body: { grossPrice: 2.5 },
    });
    expect(wrongPatch.status).toBe(400);
    expect(await wrongPatch.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "grossPrice" } },
    });
    expect(await offer()).toMatchObject({ override: null, effectivePrice: "1.00" });
  });
});

// Menu write routes that refuse a negative through `isProductPrice`
// (`packages/menu/src/price-limits.ts`), whose pattern carries no sign. Pinned at the ROUTE,
// which the package tests on the operations behind them cannot cover. This is the set that was
// checked, not a claim that no other route carries a price.
describe("menu routes whose own checks refuse a negative price", () => {
  it("the product-editor and extras-list writes each answer their own 400", async () => {
    const app = mountApp();
    const unitId = (
      await suite.db.execute<{ id: string }>(sql`select id from units where seed_key = 'each'`)
    ).rows[0]!.id;
    const variant = (name: string, unitPrice: string) => ({
      name,
      customerName: null,
      kitchenName: null,
      image: null,
      unitPrice,
      available: true,
      active: true,
    });
    const editor = {
      name: "With variants",
      customerName: null,
      description: null,
      kitchenName: null,
      image: null,
      unitId,
      unitPrice: "2.00",
      active: true,
      available: true,
      ordering: "public",
      takeawayVatRate: "21.00",
      variants: [variant("A", "2.00"), variant("B", "3.00")],
      categoryId: null,
      modifiers: [],
      allergens: {},
      dietaryDeclarations: [],
    };
    const editorPath = `/management-api/products/editor`;

    const badProductPrice = await send(app, "POST", editorPath, {
      body: { ...editor, unitPrice: "-1.00", variants: [] },
    });
    expect(badProductPrice.status).toBe(400);
    expect(await badProductPrice.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "unitPrice" } },
    });

    const badVariantPrice = await send(app, "POST", editorPath, {
      body: { ...editor, variants: [variant("A", "-1.00"), variant("B", "3.00")] },
    });
    expect(badVariantPrice.status).toBe(400);
    expect(await badVariantPrice.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "variants.0.unitPrice" } },
    });

    const saved = (await (await send(app, "POST", editorPath, { body: editor })).json()) as {
      id: string;
    };
    const badEditorUpdate = await send(app, "PUT", `/management-api/products/${saved.id}/editor`, {
      body: { ...editor, unitPrice: "-1.00", variants: [] },
    });
    expect(badEditorUpdate.status).toBe(400);
    expect(await badEditorUpdate.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "unitPrice" } },
    });

    // An extras list may not offer a product with Active variants, so the list writes name one
    // without any.
    const plain = (await (
      await send(app, "POST", editorPath, {
        body: { ...editor, name: "Without variants", variants: [] },
      })
    ).json()) as { id: string };
    const badExtra = await send(app, "POST", "/management-api/modifiers/extras", {
      body: { name: "Extras", items: [{ productId: plain.id, price: "-1.00", maxQuantity: 1 }] },
    });
    expect(badExtra.status).toBe(400);
    expect(await badExtra.json()).toMatchObject({
      error: { code: "extras.invalid", params: { field: "items.0.price" } },
    });

    // The extras list UPDATE, and a negative VARIANT price on the editor UPDATE.
    const goodExtra = await send(app, "POST", "/management-api/modifiers/extras", {
      body: {
        name: "Good extras",
        items: [{ productId: plain.id, price: "1.00", maxQuantity: 1 }],
      },
    });
    expect(goodExtra.status).toBe(201);
    const extraListId = ((await goodExtra.json()) as { extraList: { id: string } }).extraList.id;
    const badExtraPatch = await send(
      app,
      "PATCH",
      `/management-api/modifiers/extras/${extraListId}`,
      {
        body: {
          name: "Good extras",
          items: [{ productId: plain.id, price: "-1.00", maxQuantity: 1 }],
        },
      },
    );
    expect(badExtraPatch.status).toBe(400);
    expect(await badExtraPatch.json()).toMatchObject({
      error: { code: "extras.invalid", params: { field: "items.0.price" } },
    });

    const badEditorVariant = await send(app, "PUT", `/management-api/products/${saved.id}/editor`, {
      body: { ...editor, variants: [variant("A", "-1.00"), variant("B", "3.00")] },
    });
    expect(badEditorVariant.status).toBe(400);
    expect(await badEditorVariant.json()).toMatchObject({
      error: { code: "product.invalid", params: { field: "variants.0.unitPrice" } },
    });
  });
});

describe("mountMenuApi — sections", () => {
  interface Member {
    id: string;
    position: number;
    ref: { kind: "product"; productId: string } | { kind: "section"; sectionId: string };
  }
  interface Section {
    id: string;
    internalName: string;
    names: Record<string, string>;
    image: string | null;
    color: string | null;
    members: Member[];
  }
  const json = async <T>(response: Response, status: number): Promise<T> => {
    expect(response.status).toBe(status);
    return (await response.json()) as T;
  };
  async function createSectionVia(app: Hono, internalName: string): Promise<Section> {
    const menuId = await createMenuVia(app, internalName);
    const root = await menuRootVia(app, menuId);
    return json<Section>(await send(app, "GET", `/management-api/sections/${root}`), 200);
  }
  const product = (productId: string) => ({ kind: "product", productId });
  const section = (sectionId: string) => ({ kind: "section", sectionId });

  it("creates, reads, updates and deletes an owned section", async () => {
    const app = mountApp();
    const name = `ES drinks ${crypto.randomUUID()}`;
    const menuId = await createMenuVia(app, "Owner");
    const root = await menuRootVia(app, menuId);
    const { id } = await json<{ id: string }>(
      await send(app, "POST", `/management-api/sections/${root}/sections`, {
        body: { internalName: ` ${name} `, names: { es: "ES drinks" }, color: "teal" },
      }),
      201,
    );
    const created = await json<Section>(
      await send(app, "GET", `/management-api/sections/${id}`),
      200,
    );
    expect(created).toEqual({
      id: created.id,
      internalName: name,
      names: { es: "ES drinks" },
      image: null,
      color: "teal",
      members: [],
    });
    const path = `/management-api/sections/${created.id}`;
    expect(await json(await send(app, "GET", path), 200)).toEqual(created);
    const updated = await json<Section>(
      await send(app, "PATCH", path, { body: { internalName: `${name} 2`, color: null } }),
      200,
    );
    expect(updated).toEqual({ ...created, internalName: `${name} 2`, color: null });
    expect((await send(app, "DELETE", path)).status).toBe(204);
    const gone = await send(app, "GET", path);
    expect(gone.status).toBe(404);
    expect(await gone.json()).toMatchObject({
      error: { code: "menu_section.not_found", params: { sectionId: created.id } },
    });
  });

  it("adds, lists, moves, replaces and removes members of an included menu", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, `Menu ${crypto.randomUUID()}`);
    const root = await menuRootVia(app, menuId);
    const drinks = await createSectionVia(app, `ES drinks ${crypto.randomUUID()}`);
    const beer = await createSectionVia(app, `Beers ${crypto.randomUUID()}`);
    const water = await createNamedProductVia(app, "Water");
    const juice = await createNamedProductVia(app, "Juice");
    const lager = await createNamedProductVia(app, "Lager");
    const members = `/management-api/sections/${drinks.id}/members`;

    const first = await json<Member>(
      await send(app, "POST", members, { body: { ref: product(water) } }),
      201,
    );
    expect(first).toEqual({ id: first.id, position: 0, ref: product(water) });
    const nested = await json<Member>(
      await send(app, "POST", members, { body: { ref: section(beer.id), position: 0 } }),
      201,
    );
    expect(nested.position).toBe(0);
    expect(
      await json(
        await send(app, "POST", `${members}/products`, { body: { productIds: [water, juice] } }),
        200,
      ),
    ).toEqual({ added: 1 });
    const listed = await json<Member[]>(await send(app, "GET", members), 200);
    expect(listed.map((member) => member.ref)).toEqual([
      section(beer.id),
      product(water),
      product(juice),
    ]);
    const moved = await json<Member[]>(
      await send(app, "PUT", `${members}/${nested.id}/position`, { body: { to: 2 } }),
      200,
    );
    expect(moved.map((member) => member.ref)).toEqual([
      product(water),
      product(juice),
      section(beer.id),
    ]);
    const replaced = await json<Member>(
      await send(app, "POST", `${members}/${first.id}/replace`, { body: { ref: product(lager) } }),
      200,
    );
    expect(replaced).toEqual({ id: first.id, position: 0, ref: product(lager) });
    expect((await send(app, "DELETE", `${members}/${replaced.id}`)).status).toBe(204);
    expect(
      (await json<Member[]>(await send(app, "GET", members), 200)).map((member) => member.ref),
    ).toEqual([product(juice), section(beer.id)]);

    await json(
      await send(app, "POST", `/management-api/sections/${root}/members`, {
        body: { ref: section(drinks.id) },
      }),
      201,
    );
    const included = await json<{ includedBy: { id: string }[] }>(
      await send(
        app,
        "GET",
        `/management-api/menus/${(await suite.db.execute<{ owner: string }>(sql`select owner_menu_id as owner from sections where id=${drinks.id}`)).rows[0]!.owner}/structure`,
      ),
      200,
    );
    expect(included.includedBy.map((menu) => menu.id)).toContain(menuId);
  });

  it("answers a refused member write with its code and status", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, `Menu ${crypto.randomUUID()}`);
    const root = await menuRootVia(app, menuId);
    const a = await createSectionVia(app, `A ${crypto.randomUUID()}`);
    const b = await createSectionVia(app, `B ${crypto.randomUUID()}`);
    const water = await createNamedProductVia(app, "Water");
    const members = (id: string) => `/management-api/sections/${id}/members`;
    await json(await send(app, "POST", members(a.id), { body: { ref: section(b.id) } }), 201);
    await json(await send(app, "POST", members(a.id), { body: { ref: product(water) } }), 201);
    for (const [path, body, status, code] of [
      [members(b.id), { ref: section(a.id) }, 409, "menu_section.member_cycle"],
      [members(a.id), { ref: product(water) }, 409, "menu_section.member_duplicate"],
      [members(a.id), { ref: section(a.id) }, 409, "menu_section.member_cycle"],
      [
        members(a.id),
        { ref: product("11111111-1111-4111-8111-111111111111") },
        400,
        "menu_section.membership_invalid",
      ],
      [
        `${members(a.id)}/products`,
        { productIds: ["11111111-1111-4111-8111-111111111111"] },
        400,
        "menu_section.membership_invalid",
      ],
      [members(a.id), { ref: product(water), position: -1 }, 400, "menu_section.invalid"],
      [members(crypto.randomUUID()), { ref: product(water) }, 404, "menu_section.not_found"],
    ] as const) {
      const response = await send(app, "POST", path, { body });
      expect(response.status, code).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    const blank = await send(app, "POST", `/management-api/sections/${root}/sections`, {
      body: { internalName: "  " },
    });
    expect(blank.status).toBe(400);
    expect(await blank.json()).toMatchObject({
      error: { code: "menu_section.invalid", params: { field: "internalName" } },
    });
    const owned = await send(app, "DELETE", `/management-api/sections/${root}`);
    expect(owned.status).toBe(409);
    expect(await owned.json()).toMatchObject({ error: { code: "menu_section.wrong_role" } });
    const unknownMember = crypto.randomUUID();
    const missing = await send(app, "DELETE", `${members(a.id)}/${unknownMember}`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({
      error: {
        code: "menu_section.not_found",
        params: { sectionId: a.id, memberId: unknownMember },
      },
    });
    const unknownList = crypto.randomUUID();
    const unlisted = await send(app, "GET", members(unknownList));
    expect(unlisted.status).toBe(404);
    expect(await unlisted.json()).toMatchObject({
      error: { code: "menu_section.not_found", params: { sectionId: unknownList } },
    });
  });

  it("moves several members into one list and removes several at once", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, `Menu ${crypto.randomUUID()}`);
    const root = await menuRootVia(app, menuId);
    const members = (id: string) => `/management-api/sections/${id}/members`;
    const owned = async (name: string) =>
      (
        await json<{ id: string }>(
          await send(app, "POST", `/management-api/sections/${root}/sections`, {
            body: { internalName: `${name} ${crypto.randomUUID()}` },
          }),
          201,
        )
      ).id;
    const add = async (list: string, productId: string) =>
      (
        await json<Member>(
          await send(app, "POST", members(list), { body: { ref: product(productId) } }),
          201,
        )
      ).id;
    const refs = async (list: string) =>
      (await json<Member[]>(await send(app, "GET", members(list)), 200)).map(({ ref }) => ref);
    const a = await owned("A");
    const b = await owned("B");
    const water = await createNamedProductVia(app, "Water");
    const juice = await createNamedProductVia(app, "Juice");
    const tea = await createNamedProductVia(app, "Tea");
    const waterMember = await add(a, water);
    const juiceMember = await add(b, juice);
    expect(await refs(root)).toEqual([section(a), section(b)]);

    const moved = await json<Member[]>(
      await send(app, "POST", `${members(root)}/move-in`, {
        body: {
          members: [
            { listId: a, memberId: waterMember },
            { listId: b, memberId: juiceMember },
          ],
          position: 1,
        },
      }),
      200,
    );
    expect(moved.map(({ ref }) => ref)).toEqual([
      section(a),
      product(water),
      product(juice),
      section(b),
    ]);
    expect(moved.map(({ position }) => position)).toEqual([0, 1, 2, 3]);
    expect(moved[1]!.id).toBe(waterMember);
    expect(await refs(root)).toEqual(moved.map(({ ref }) => ref));
    expect(await refs(a)).toEqual([]);
    expect(await refs(b)).toEqual([]);

    const atEnd = await json<Member[]>(
      await send(app, "POST", `${members(b)}/move-in`, {
        body: { members: [{ listId: root, memberId: waterMember }] },
      }),
      200,
    );
    expect(atEnd.map(({ ref }) => ref)).toEqual([product(water)]);

    const teaMember = await add(a, tea);
    expect(
      (
        await send(app, "POST", "/management-api/section-members/remove", {
          body: {
            members: [
              { listId: b, memberId: waterMember },
              { listId: a, memberId: teaMember },
            ],
          },
        })
      ).status,
    ).toBe(204);
    expect(await refs(a)).toEqual([]);
    expect(await refs(b)).toEqual([]);
    expect(await refs(root)).toEqual([section(a), product(juice), section(b)]);
  });

  async function ownedSectionVia(app: Hono, listId: string): Promise<string> {
    const { id } = await json<{ id: string }>(
      await send(app, "POST", `/management-api/sections/${listId}/sections`, {
        body: { internalName: `S ${crypto.randomUUID()}` },
      }),
      201,
    );
    return id;
  }

  it("deletes several owned sections in one request and marks the menu revision", async () => {
    const app = mountApp();
    const root = await menuRootVia(app, await createMenuVia(app, `Menu ${crypto.randomUUID()}`));
    const a = await ownedSectionVia(app, root);
    const b = await ownedSectionVia(app, root);
    const kept = await ownedSectionVia(app, root);
    const response = await send(app, "POST", "/management-api/sections/delete", {
      body: { sectionIds: [a, b] },
    });
    expect(response.status).toBe(204);
    expect(JSON.parse(response.headers.get("x-waitron-menu-revision") ?? "null")).toEqual({
      epoch: expect.any(String),
      sequence: expect.any(Number),
    });
    for (const id of [a, b]) {
      const gone = await send(app, "GET", `/management-api/sections/${id}`);
      expect(gone.status).toBe(404);
      expect(await gone.json()).toMatchObject({
        error: { code: "menu_section.not_found", params: { sectionId: id } },
      });
    }
    const left = await json<Member[]>(
      await send(app, "GET", `/management-api/sections/${root}/members`),
      200,
    );
    expect(left.map(({ ref, position }) => [ref, position])).toEqual([[section(kept), 0]]);
  });

  it("answers a refused bulk section delete with its code and keeps every section", async () => {
    const app = mountApp();
    const root = await menuRootVia(app, await createMenuVia(app, `Menu ${crypto.randomUUID()}`));
    const a = await ownedSectionVia(app, root);
    const unknown = crypto.randomUUID();
    for (const [sectionIds, status, code, params] of [
      [[a, unknown], 400, "menu_section.not_found", { sectionId: unknown }],
      [[a, root], 400, "menu_section.wrong_role", { sectionId: root, role: "menu_root" }],
    ] as const) {
      const response = await send(app, "POST", "/management-api/sections/delete", {
        body: { sectionIds },
      });
      expect(response.status, code).toBe(status);
      expect(await response.json()).toEqual({ error: { code, params } });
      expect(response.headers.get("x-waitron-menu-revision")).toBeNull();
    }
    expect((await send(app, "GET", `/management-api/sections/${a}`)).status).toBe(200);
    expect((await send(app, "GET", `/management-api/sections/${root}`)).status).toBe(200);
  });

  it("answers a refused bulk member write with its code and status", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, `Menu ${crypto.randomUUID()}`);
    const root = await menuRootVia(app, menuId);
    const members = (id: string) => `/management-api/sections/${id}/members`;
    const { id: a } = await json<{ id: string }>(
      await send(app, "POST", `/management-api/sections/${root}/sections`, {
        body: { internalName: `A ${crypto.randomUUID()}` },
      }),
      201,
    );
    const juice = await createNamedProductVia(app, "Juice");
    const juiceInRoot = await json<Member>(
      await send(app, "POST", members(root), { body: { ref: product(juice) } }),
      201,
    );
    await json(await send(app, "POST", members(a), { body: { ref: product(juice) } }), 201);
    const aInRoot = (await json<Member[]>(await send(app, "GET", members(root)), 200)).find(
      ({ ref }) => ref.kind === "section" && ref.sectionId === a,
    )!;
    const before = await json<Member[]>(await send(app, "GET", members(root)), 200);
    const moveIn = (list: string) => `${members(list)}/move-in`;
    const remove = "/management-api/section-members/remove";
    for (const [path, body, status, code] of [
      [
        moveIn(a),
        { members: [{ listId: root, memberId: aInRoot.id }] },
        409,
        "menu_section.member_cycle",
      ],
      [
        moveIn(a),
        { members: [{ listId: root, memberId: juiceInRoot.id }] },
        409,
        "menu_section.member_duplicate",
      ],
      [
        moveIn(a),
        { members: [{ listId: root, memberId: crypto.randomUUID() }] },
        404,
        "menu_section.not_found",
      ],
      [
        moveIn(root),
        { members: [{ listId: root, memberId: juiceInRoot.id }], position: -1 },
        400,
        "menu_section.invalid",
      ],
      [
        remove,
        { members: [{ listId: root, memberId: aInRoot.id }] },
        400,
        "menu_section.wrong_role",
      ],
      [
        remove,
        { members: [{ listId: root, memberId: crypto.randomUUID() }] },
        400,
        "menu_section.not_found",
      ],
      [
        remove,
        { members: [{ listId: crypto.randomUUID(), memberId: juiceInRoot.id }] },
        400,
        "menu_section.not_found",
      ],
    ] as const) {
      const response = await send(app, "POST", path, { body });
      expect(response.status, code).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    expect(await json<Member[]>(await send(app, "GET", members(root)), 200)).toEqual(before);
  });

  it("screens every section body's shape and ids", async () => {
    const app = mountApp();
    const s = await createSectionVia(app, `S ${crypto.randomUUID()}`);
    const id = s.id;
    const member = crypto.randomUUID();
    const uuid = "11111111-1111-4111-8111-111111111111";
    const cases: [method: "POST" | "PATCH" | "PUT", path: string, body: unknown, field: string][] =
      [
        ["POST", `/management-api/sections/${id}/sections`, {}, "internalName"],
        ["POST", `/management-api/sections/${id}/sections`, { internalName: 7 }, "internalName"],
        [
          "POST",
          `/management-api/sections/${id}/sections`,
          { internalName: "X", names: "x" },
          "names",
        ],
        [
          "POST",
          `/management-api/sections/${id}/sections`,
          { internalName: "X", names: { en: 5 } },
          "names",
        ],
        ["PATCH", `/management-api/sections/${id}`, { names: { en: "Ok", es: null } }, "names"],
        [
          "POST",
          `/management-api/sections/${id}/sections`,
          { internalName: "X", image: 7 },
          "image",
        ],
        [
          "POST",
          `/management-api/sections/${id}/sections`,
          { internalName: "X", color: 7 },
          "color",
        ],
        ["PATCH", `/management-api/sections/${id}`, { internalName: 7 }, "internalName"],
        ["PATCH", `/management-api/sections/${id}`, { names: [] }, "names"],
        ["POST", `/management-api/sections/${id}/members`, {}, "ref"],
        ["POST", `/management-api/sections/${id}/members`, { ref: { kind: "x" } }, "ref"],
        [
          "POST",
          `/management-api/sections/${id}/members`,
          { ref: { kind: "product", productId: 7 } },
          "ref",
        ],
        [
          "POST",
          `/management-api/sections/${id}/members`,
          { ref: { kind: "section", sectionId: 7 } },
          "ref",
        ],
        [
          "POST",
          `/management-api/sections/${id}/members`,
          { ref: { kind: "product", productId: uuid }, position: "0" },
          "position",
        ],
        ["POST", `/management-api/sections/${id}/members/products`, {}, "productIds"],
        [
          "POST",
          `/management-api/sections/${id}/members/products`,
          { productIds: "nope" },
          "productIds",
        ],
        [
          "POST",
          `/management-api/sections/${id}/members/products`,
          { productIds: [uuid, 7] },
          "productIds",
        ],
        ["PUT", `/management-api/sections/${id}/members/${member}/position`, {}, "to"],
        ["POST", `/management-api/sections/${id}/members/${member}/replace`, {}, "ref"],
        ["POST", "/management-api/sections/delete", {}, "sectionIds"],
        ["POST", "/management-api/sections/delete", { sectionIds: "nope" }, "sectionIds"],
        ["POST", "/management-api/sections/delete", { sectionIds: [uuid, 7] }, "sectionIds"],
        ["POST", "/management-api/sections/delete", { sectionIds: [] }, "sectionIds"],
        ["POST", "/management-api/sections/delete", { sectionIds: [uuid, uuid] }, "sectionIds"],
        ...[
          `/management-api/sections/${id}/members/move-in`,
          "/management-api/section-members/remove",
        ].flatMap((path): [method: "POST", path: string, body: unknown, field: string][] => [
          ["POST", path, {}, "members"],
          ["POST", path, { members: [] }, "members"],
          ["POST", path, { members: "nope" }, "members"],
          ["POST", path, { members: [7] }, "members"],
          ["POST", path, { members: [{ listId: id }] }, "members"],
          ["POST", path, { members: [{ listId: 7, memberId: uuid }] }, "members"],
          ["POST", path, { members: [{ listId: id, memberId: 7 }] }, "members"],
          [
            "POST",
            path,
            {
              members: [
                { listId: id, memberId: uuid },
                { listId: id, memberId: uuid },
              ],
            },
            "members",
          ],
        ]),
        [
          "POST",
          `/management-api/sections/${id}/members/move-in`,
          { members: [{ listId: id, memberId: uuid }], position: "0" },
          "position",
        ],
      ];
    for (const [method, path, body, field] of cases) {
      const response = await send(app, method, path, { body });
      expect(response.status, `${method} ${path} ${JSON.stringify(body)}`).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field } },
      });
    }
    // A malformed id inside a body is refused as the categories' product list refuses one.
    const idCases: [method: "POST", path: string, body: unknown, kind: string][] = [
      [
        "POST",
        `/management-api/sections/${id}/members`,
        { ref: { kind: "product", productId: "nope" } },
        "ProductId",
      ],
      [
        "POST",
        `/management-api/sections/${id}/members`,
        { ref: { kind: "section", sectionId: "nope" } },
        "SectionId",
      ],
      [
        "POST",
        `/management-api/sections/${id}/members/${member}/replace`,
        { ref: { kind: "section", sectionId: "nope" } },
        "SectionId",
      ],
      [
        "POST",
        `/management-api/sections/${id}/members/products`,
        { productIds: [uuid, "nope"] },
        "ProductId",
      ],
      [
        "POST",
        `/management-api/sections/${id}/members/move-in`,
        { members: [{ listId: "nope", memberId: uuid }] },
        "SectionId",
      ],
      [
        "POST",
        "/management-api/section-members/remove",
        { members: [{ listId: uuid, memberId: "nope" }] },
        "SectionMemberId",
      ],
      ["POST", "/management-api/sections/delete", { sectionIds: [uuid, "nope"] }, "SectionId"],
    ];
    for (const [method, path, body, kind] of idCases) {
      const response = await send(app, method, path, { body });
      expect(response.status, `${method} ${path} ${JSON.stringify(body)}`).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "shared.invalid_id", params: { kind, value: "nope" } },
      });
    }
    for (const path of [
      "/management-api/sections/nope",
      "/management-api/sections/nope/members",
      `/management-api/sections/${id}/members/nope`,
    ]) {
      const method = path.endsWith("/nope") && path.includes("/members/") ? "DELETE" : "GET";
      expect((await send(app, method, path)).status, path).toBe(400);
    }
  });

  it("requires a management session and refuses staff on every section route", async () => {
    const app = mountApp();
    const id = (await createSectionVia(app, `Gate ${crypto.randomUUID()}`)).id;
    const owned = await ownedSectionVia(app, id);
    const member = crypto.randomUUID();
    const routes: [
      method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
      path: string,
      body?: unknown,
    ][] = [
      ["POST", `/management-api/sections/${id}/sections`, { internalName: "X" }],
      ["GET", `/management-api/sections/${id}`],
      ["PATCH", `/management-api/sections/${id}`, { internalName: "X" }],
      ["DELETE", `/management-api/sections/${owned}`],
      ["GET", `/management-api/sections/${id}/members`],
      [
        "POST",
        `/management-api/sections/${id}/members`,
        { ref: product("11111111-1111-4111-8111-111111111111") },
      ],
      ["POST", `/management-api/sections/${id}/members/products`, { productIds: [] }],
      ["DELETE", `/management-api/sections/${id}/members/${member}`],
      ["PUT", `/management-api/sections/${id}/members/${member}/position`, { to: 0 }],
      ["POST", `/management-api/sections/${id}/members/${member}/replace`, { ref: section(id) }],
      ["PUT", `/management-api/sections/${id}/members/${member}/folder`, { showAsFolder: false }],
      [
        "POST",
        `/management-api/sections/${id}/members/move-in`,
        { members: [{ listId: id, memberId: member }] },
      ],
      [
        "POST",
        "/management-api/section-members/remove",
        { members: [{ listId: id, memberId: member }] },
      ],
      ["POST", "/management-api/sections/delete", { sectionIds: [owned] }],
    ];
    for (const [method, path, body] of routes) {
      const options = body === undefined ? {} : { body };
      expect((await send(app, method, path, { ...options, cookie: null })).status, path).toBe(401);
      expect(
        (await send(app, method, path, { ...options, cookie: staffCookie })).status,
        path,
      ).toBe(403);
    }
    // Nothing was written by the refused requests.
    expect(
      (await json<Section>(await send(app, "GET", `/management-api/sections/${id}`), 200))
        .internalName,
    ).toMatch(/^Gate /);
    expect((await send(app, "GET", `/management-api/sections/${owned}`)).status).toBe(200);
  });
});

describe("mountMenuApi — Device Home Page", () => {
  interface Tile {
    memberId: string;
    position: number;
    ref: { kind: "product"; productId: string } | { kind: "section"; sectionId: string };
    name: string;
    reachable: boolean;
  }
  interface Home {
    homeSectionId: string;
    shortcuts: Tile[];
    order: string;
  }
  const json = async <T>(response: Response, status: number): Promise<T> => {
    expect(response.status).toBe(status);
    return (await response.json()) as T;
  };
  const product = (productId: string) => ({ kind: "product" as const, productId });
  const homeOf = (menuId: string) => `/management-api/menus/${menuId}/home`;
  const displayOf = (menuId: string) => `/management-api/menus/${menuId}/home-display`;
  const shortcutsOf = (menuId: string) => `/management-api/menus/${menuId}/home/shortcuts`;

  async function menuWithTargets(app: Hono) {
    const menuId = await createMenuVia(app, `Home ${crypto.randomUUID()}`);
    const soupName = `Soup ${crypto.randomUUID()}`;
    const soup = await createNamedProductVia(app, soupName);
    const elsewhere = await createNamedProductVia(app, `Elsewhere ${crypto.randomUUID()}`);
    await offerVia(app, menuId, soup);
    const drinksName = `Drinks ${crypto.randomUUID()}`;
    const { rootSectionId } = await json<{ rootSectionId: string }>(
      await send(app, "GET", `/management-api/menus/${menuId}/structure`),
      200,
    );
    const drinks = await json<{ id: string }>(
      await send(app, "POST", `/management-api/sections/${rootSectionId}/sections`, {
        body: { internalName: drinksName },
      }),
      201,
    );
    const [details] = await storedMenuParts(suite.db, menuId).then((rows) =>
      rows.map((row) => ({ homeSectionId: row.homeSectionId })),
    );
    return {
      menuId,
      soup,
      soupName,
      elsewhere,
      drinks: drinks.id,
      drinksName,
      rootSectionId,
      homeSectionId: details!.homeSectionId,
    };
  }

  it("reads a menu's Device Home Page", async () => {
    const app = mountApp();
    const m = await menuWithTargets(app);
    expect(await json<Home>(await send(app, "GET", homeOf(m.menuId)), 200)).toEqual({
      homeSectionId: m.homeSectionId,
      shortcuts: [],
      order: "home_first",
    });
  });

  it("saves the ordered Device Home Page and advances its read revision", async () => {
    const app = mountApp();
    const m = await menuWithTargets(app);
    const path = homeOf(m.menuId);
    const before = await send(app, "GET", path);
    const beforeRevision = JSON.parse(before.headers.get("x-waitron-menu-revision")!);
    const memberId = crypto.randomUUID();
    const response = await send(app, "PUT", path, {
      body: { order: "menu_first", shortcuts: [{ memberId, ref: product(m.soup) }] },
    });
    expect(await json(response, 200)).toEqual({
      homeSectionId: m.homeSectionId,
      order: "menu_first",
      shortcuts: [
        {
          memberId,
          position: 0,
          ref: product(m.soup),
          name: m.soupName,
          reachable: true,
          missingName: null,
        },
      ],
      dropped: [],
    });
    const revision = JSON.parse(response.headers.get("x-waitron-menu-revision")!);
    expect(revision).toEqual({ ...beforeRevision, sequence: beforeRevision.sequence + 1 });
    expect((await send(app, "GET", path)).headers.get("x-waitron-menu-revision")).toBe(
      response.headers.get("x-waitron-menu-revision"),
    );
  });

  it("applies the menu permission to the whole-page Save", async () => {
    const app = mountApp();
    const id = await createMenuVia(app, "Private Home");
    const body = { order: "menu_first", shortcuts: [] };
    expect((await send(app, "PUT", homeOf(id), { body, cookie: null })).status).toBe(401);
    const refusal = await send(app, "PUT", homeOf(id), { body, cookie: staffCookie });
    expect(await json(refusal, 403)).toMatchObject({
      error: { code: "authorization.not_permitted", params: { permission: "menu.manage" } },
    });
  });

  it("refuses a set menu's Device Home Page Save", async () => {
    const app = mountApp();
    const set = await json<{ id: string }>(
      await send(app, "POST", "/management-api/menus", {
        body: { name: "Lunch set", kind: "set_menu", setPrice: "20.00" },
      }),
      201,
    );
    const refusal = await send(app, "PUT", homeOf(set.id), {
      body: { order: "menu_first", shortcuts: [] },
    });
    expect(await json(refusal, 409)).toMatchObject({
      error: { code: "set_menu.wrong_place", params: { menuId: set.id } },
    });
  });

  it("no longer serves the five single-change Device Home Page routes", async () => {
    const app = mountApp();
    const id = await createMenuVia(app, "Home Save");
    const shortcuts = shortcutsOf(id);
    const member = crypto.randomUUID();
    const order = { order: "menu_first" };
    const ref = { ref: product(crypto.randomUUID()) };
    const results = await Promise.all([
      send(app, "PATCH", displayOf(id), { body: order }),
      send(app, "POST", shortcuts, { body: ref }),
      send(app, "POST", `${shortcuts}/${member}/replace`, { body: ref }),
      send(app, "DELETE", `${shortcuts}/${member}`),
      send(app, "PUT", `${shortcuts}/${member}/position`, { body: { to: 0 } }),
    ]);
    expect(results.map(({ status }) => status)).toEqual([404, 404, 404, 404, 404]);
  });

  it("no longer serves the named layout routes", async () => {
    const app = mountApp();
    const m = await menuWithTargets(app);
    const layout = `/management-api/home-layouts/${m.homeSectionId}`;
    const member = crypto.randomUUID();
    for (const [method, path] of [
      ["GET", `/management-api/menus/${m.menuId}/home-layouts`],
      ["PUT", `/management-api/menus/${m.menuId}/default-home-layout`],
      ["POST", `${layout}/duplicate`],
      ["PATCH", layout],
      ["POST", `${layout}/tiles`],
      ["POST", `${layout}/tiles/${member}/replace`],
      ["DELETE", `${layout}/tiles/${member}`],
      ["PUT", `${layout}/tiles/${member}/position`],
    ] as const) {
      const response = await send(app, method, path, method === "GET" ? {} : { body: {} });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
  });
});

it("refuses the retired menu-item active and offered fields, writing nothing", async () => {
  const app = mountApp();
  const menuId = await createMenuVia(app, "Retired switches");
  const productId = await createNamedProductVia(app, `Offer ${crypto.randomUUID()}`);
  const itemId = await offerVia(app, menuId, productId, "2.00");
  const path = `/management-api/menus/${menuId}/items/${itemId}`;
  for (const active of [false, true, null]) {
    const refused = await send(app, "PATCH", path, { body: { active } });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "active" } },
    });
  }
  for (const body of [
    { offered: false },
    { offered: null },
    { grossPrice: "3.00", offered: true },
  ]) {
    const refused = await send(app, "PATCH", path, { body });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "offered" } },
    });
  }
  expect((await menuPricesVia(app, menuId))[0]!.override).toBe("2.00");
});

describe("owned section routes", () => {
  it("creates an owned section in a list and carries menu presentation", async () => {
    const app = mountApp("en");
    const created = await send(app, "POST", "/management-api/menus", {
      body: { name: "Internal menu", names: { en: "Guests menu" }, color: "blue" },
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const root = await menuRootVia(app, id);
    const child = await send(app, "POST", `/management-api/sections/${root}/sections`, {
      body: { internalName: "Internal child", names: { en: "Guest child" }, position: 0 },
    });
    expect(child.status).toBe(201);
    const { id: sectionId } = (await child.json()) as { id: string };
    const details = await send(app, "GET", `/management-api/sections/${sectionId}`);
    expect(await details.json()).toMatchObject({
      internalName: "Internal child",
      names: { en: "Guest child" },
    });
    expect(await (await send(app, "GET", `/management-api/sections/${root}`)).json()).toMatchObject(
      { names: { en: "Guests menu" }, color: "blue" },
    );
    expect(
      (
        await send(app, "PATCH", `/management-api/menus/${id}`, {
          body: { names: { en: "Updated guest menu" } },
        })
      ).status,
    ).toBe(204);
    expect(await (await send(app, "GET", `/management-api/sections/${root}`)).json()).toMatchObject(
      { names: { en: "Updated guest menu" } },
    );
  });
});

it("refuses format-2 menus through management status, preview and publish routes", async () => {
  const app = mountApp();
  const menuId = await createMenuVia(app, "Old published menu");
  const path = `/management-api/menus/${menuId}`;
  const preview = await send(app, "GET", `${path}/preview`);
  expect(preview.status).toBe(200);
  const { hash } = (await preview.json()) as MenuPreview;
  expect(
    (await send(app, "POST", `${path}/publish`, { body: { expectedHash: hash } })).status,
  ).toBe(200);
  const [row] = await suite.db.select().from(menuVersions).where(eq(menuVersions.menuId, menuId));
  const [old] = await suite.db
    .insert(menuVersions)
    .values({
      ...row!,
      id: crypto.randomUUID(),
      number: 2,
      document: { ...row!.document, format: 2, home: undefined } as unknown as typeof row.document,
      contentHash: "old-document-hash",
    })
    .returning({ id: menuVersions.id });
  await suite.db
    .update(menuReleases)
    .set({ versionId: old!.id })
    .where(sql`${menuReleases.menuId} = ${menuId} and ${menuReleases.state} = 'live'`);
  try {
    for (const [method, route] of [
      ["GET", "/management-api/menus/status"],
      ["GET", `${path}/status`],
      ["GET", `${path}/preview`],
      ["POST", `${path}/publish`],
    ] as const) {
      const response = await send(app, method!, route!, {
        body: method === "POST" ? { expectedHash: hash } : undefined,
      });
      expect(await response.json(), route).toEqual({
        error: { code: "menu.reset_required", params: { menuId } },
      });
      expect(response.status, route).toBe(500);
    }
    expect(
      (await suite.db.select().from(menuVersions).where(eq(menuVersions.menuId, menuId))).length,
    ).toBe(2);
  } finally {
    await suite.db
      .update(menuReleases)
      .set({ versionId: row!.id })
      .where(sql`${menuReleases.menuId} = ${menuId} and ${menuReleases.state} = 'live'`);
  }
});

describe("shared menu reads", () => {
  it("returns this menu's explicit prices together with its structure", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Priced structure");
    const productId = await createNamedProductVia(app, `Offered ${crypto.randomUUID()}`);
    await offerVia(app, menuId, productId, "3.40");

    const read = await send(
      app,
      "GET",
      `/management-api/menus/${menuId}/read?part=structure&part=prices`,
    );

    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({
      structure: { status: 200, body: { nodes: [{ ref: { kind: "product", productId } }] } },
      prices: { status: 200, body: [{ productId, override: "3.40" }] },
    });
  });

  it("refuses staff before reading any part", async () => {
    const app = mountApp();
    const id = await createMenuVia(app, "Manager only");
    const response = await send(
      app,
      "GET",
      `/management-api/menus/${id}/read?part=structure&part=home&part=preview`,
      { cookie: staffCookie },
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: { code: "authorization.not_permitted", params: { permission: "menu.manage" } },
    });
  });

  it("rejects a malformed menu id before reading its parts", async () => {
    const response = await send(mountApp(), "GET", "/management-api/menus/nope/read?part=home");
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "shared.invalid_id", params: { kind: "MenuId", value: "nope" } },
    });
  });

  it("carries each missing menu refusal with its HTTP status", async () => {
    const id = crypto.randomUUID();
    const response = await send(
      mountApp(),
      "GET",
      `/management-api/menus/${id}/read?part=structure&part=home&part=status&part=preview`,
    );
    expect(response.status).toBe(200);
    const { revision, ...parts } = await response.json();
    expect(revision).toEqual({ epoch: expect.any(String), sequence: expect.any(Number) });
    expect(parts).toEqual(
      Object.fromEntries(
        ["structure", "home", "status", "preview"].map((part) => [
          part,
          {
            status: 404,
            body: { error: { code: "menu.not_found", params: { menuId: id } } },
          },
        ]),
      ),
    );
  });

  it("returns current home settings alongside publication status", async () => {
    const app = mountApp();
    const id = await createMenuVia(app, "Edited home");
    const path = `/management-api/menus/${id}`;
    expect(
      (
        await send(app, "PUT", `${path}/home`, {
          body: { order: "menu_first", shortcuts: [] },
        })
      ).status,
    ).toBe(200);
    const response = await send(app, "GET", `${path}/read?part=home&part=status`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      home: { status: 200, body: { order: "menu_first" } },
      status: { status: 200, body: { state: "unpublished", clashes: 0 } },
    });
  });

  it("returns home and structure even when the publication requires a reset", async () => {
    const app = mountApp();
    const id = await createMenuVia(app, "Old publication with usable editor");
    const path = `/management-api/menus/${id}`;
    const preview = (await (await send(app, "GET", `${path}/preview`)).json()) as MenuPreview;
    expect(
      (await send(app, "POST", `${path}/publish`, { body: { expectedHash: preview.hash } })).status,
    ).toBe(200);
    const [row] = await suite.db.select().from(menuVersions).where(eq(menuVersions.menuId, id));
    const [old] = await suite.db
      .insert(menuVersions)
      .values({
        ...row!,
        id: crypto.randomUUID(),
        number: 2,
        document: {
          ...row!.document,
          format: 2,
          home: undefined,
        } as unknown as typeof row.document,
        contentHash: "old-editor-document-hash",
      })
      .returning({ id: menuVersions.id });
    await suite.db
      .update(menuReleases)
      .set({ versionId: old!.id })
      .where(sql`${menuReleases.menuId} = ${id} and ${menuReleases.state} = 'live'`);
    try {
      const response = await send(
        app,
        "GET",
        `${path}/read?part=structure&part=home&part=preview&part=status`,
      );
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.structure).toMatchObject({
        status: 200,
        body: { root: { internalName: "Old publication with usable editor" } },
      });
      expect(body.home).toMatchObject({ status: 200, body: { shortcuts: [] } });
      const refusal = {
        status: 500,
        body: { error: { code: "menu.reset_required", params: { menuId: id } } },
      };
      expect(body.preview).toEqual(refusal);
      expect(body.status).toEqual(refusal);
    } finally {
      await suite.db
        .update(menuReleases)
        .set({ versionId: row!.id })
        .where(sql`${menuReleases.menuId} = ${id} and ${menuReleases.state} = 'live'`);
    }
  });

  it("returns structure, home and preview from one authorised request", async () => {
    const app = mountApp();
    const id = await createMenuVia(app, "Shared menu");
    const path = `/management-api/menus/${id}`;
    const response = await send(app, "GET", `${path}/read?part=structure&part=home&part=preview`);
    expect(response.status).toBe(200);
    const body = await response.json();
    for (const part of ["structure", "home", "preview"]) {
      const single = await send(app, "GET", `${path}/${part}`);
      expect(body[part]).toEqual({ status: 200, body: await single.json() });
    }
    expect(Object.keys(body)).toEqual(["structure", "home", "preview", "revision"]);
    expect(body.revision).toEqual({ epoch: expect.any(String), sequence: expect.any(Number) });
  });

  it.each(["", "?part=unknown", "?part=home&part=home"])(
    "refuses an invalid shared read selection %s",
    async (query) => {
      const app = mountApp();
      const id = await createMenuVia(app, "Selection");
      const response = await send(app, "GET", `/management-api/menus/${id}/read${query}`);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: {
          code: "management.request_invalid",
          params: { field: "part" },
        },
      });
    },
  );

  it("requires a management session before reading any part", async () => {
    const app = mountApp();
    const id = await createMenuVia(app, "Private");
    const response = await send(app, "GET", `/management-api/menus/${id}/read?part=home`, {
      cookie: null,
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: { code: "management_session.required", params: {} },
    });
  });
});

it("marks shared snapshots with the menu write revision they include", async () => {
  const app = mountApp();
  const id = await createMenuVia(app, "Revision menu");
  const path = `/management-api/menus/${id}`;
  const before = await send(app, "GET", `${path}/read?part=home`);
  const old = await before.json();
  expect(old.revision).toEqual({ epoch: expect.any(String), sequence: expect.any(Number) });
  const write = await send(app, "PUT", `${path}/home`, {
    body: { order: "menu_first", shortcuts: [] },
  });
  expect(write.status).toBe(200);
  const committed = JSON.parse(write.headers.get("x-waitron-menu-revision") ?? "null");
  expect(committed.epoch).toBe(old.revision.epoch);
  expect(committed.sequence).toBeGreaterThan(old.revision.sequence);
  const after = await send(app, "GET", `${path}/read?part=home`);
  expect(await after.json()).toMatchObject({
    revision: committed,
    home: { status: 200, body: { order: "menu_first" } },
  });
  const refused = await send(app, "PUT", `${path}/home`, {
    body: { order: ["menu_first"], shortcuts: [] },
  });
  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({
    error: { code: "management.request_invalid", params: { field: "order" } },
  });
  expect(refused.headers.get("x-waitron-menu-revision")).toBeNull();
  const unchanged = await send(app, "GET", `${path}/read?part=home`);
  expect((await unchanged.json()).revision).toEqual(committed);
});

it("keeps a shared snapshot's revision with its data when a write commits before the response", async () => {
  const app = mountApp();
  const id = await createMenuVia(app, "Snapshot response race");
  const path = `/management-api/menus/${id}`;
  const before = await (await send(app, "GET", `${path}/read?part=home`)).json();
  const lock = suite.db.withWriteLock.bind(suite.db);
  let intervene = true;
  let savedRevision: unknown;
  const boundary = vi.spyOn(suite.db, "withWriteLock").mockImplementation(async (work) => {
    const result = await lock(work);
    if (intervene) {
      intervene = false;
      const write = await send(app, "PUT", `${path}/home`, {
        body: { order: "menu_first", shortcuts: [] },
      });
      expect(write.status).toBe(200);
      savedRevision = JSON.parse(write.headers.get("x-waitron-menu-revision") ?? "null");
    }
    return result;
  });
  try {
    const response = await send(app, "GET", `${path}/read?part=home`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      revision: before.revision,
      home: { status: 200, body: { order: "home_first" } },
    });
    expect(savedRevision).toEqual({
      epoch: before.revision.epoch,
      sequence: before.revision.sequence + 1,
    });
    const after = await send(app, "GET", `${path}/read?part=home`);
    expect(await after.json()).toMatchObject({
      revision: savedRevision,
      home: { status: 200, body: { order: "menu_first" } },
    });
  } finally {
    boundary.mockRestore();
  }
});

/** Spain's pickable takeaway rates: the ones its VAT return can report. */
const SPAIN_PICKABLE = ["0.00", "4.00", "10.00", "21.00"];

describe("menu settings routes", () => {
  it("no longer serves a VAT-default write, and still serves the read and the colour write", async () => {
    const app = mountApp();
    const retired = await send(app, "PUT", "/management-api/menu-settings", {
      body: { defaultProductVatClass: "reduced" },
    });
    expect(retired.status).toBe(404);
    const colour = await send(app, "PUT", "/management-api/menu-settings/default-color", {
      body: { color: null },
    });
    expect(colour.status).toBe(200);
    expect((await send(app, "GET", "/management-api/menu-settings")).status).toBe(200);
  });

  it("answers whether the venue's region charges takeaway its own VAT rate (A1522)", async () => {
    const app = mountApp();
    const takeawayVat = async () =>
      (await (await send(app, "GET", "/management-api/menu-settings")).json()).takeawayVat;
    expect(await takeawayVat()).toBe(true);
    await suite.db.execute(sql`update taxpayer set country = 'GB'`);
    await suite.db.execute(
      sql`update settings set doc = json_set(doc, '$.fiscalTerritory', 'GB-vat') where module = 'venue'`,
    );
    try {
      expect(await takeawayVat()).toBe(false);
    } finally {
      await suite.db.execute(sql`update taxpayer set country = 'ES'`);
      await suite.db.execute(
        sql`update settings set doc = json_set(doc, '$.fiscalTerritory', 'ES-common') where module = 'venue'`,
      );
    }
    expect(await takeawayVat()).toBe(true);
  });

  it("answers takeawayVat to a role holding menu.manage without venue.view (A1522)", async () => {
    const cookie = await withTransaction(suite.db, async (tx) => {
      const [person] = await seedPersons(tx, {
        displayName: "Menu Editor",
        pinHash: hashPin("1234"),
        role: "staff",
      });
      const [role] = await tx
        .insert(roles)
        .values({ name: "Menu only", nameFolded: "menu only", permissions: ["menu.manage"] })
        .returning({ id: roles.id });
      await tx.insert(personRoles).values({ personId: person!.id, roleId: role!.id });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: person!.id,
      });
      return `${MANAGEMENT_COOKIE}=${session.token}`;
    });
    const app = mountWithVenueDefaults();
    expect((await send(app, "GET", "/management-api/venue-defaults", { cookie })).status).toBe(403);
    const read = await send(app, "GET", "/management-api/menu-settings", { cookie });
    expect(read.status).toBe(200);
    expect((await read.json()).takeawayVat).toBe(true);
  });

  it("answers the dine-in rate in force on the venue's date, with the pickable takeaway rates", async () => {
    const loaded = await send(mountApp(), "GET", "/management-api/menu-settings");
    expect(loaded.status).toBe(200);
    expect(await loaded.json()).toEqual({
      defaultTakeawayVatRate: "10.00",
      defaultColor: null,
      takeawayVat: true,
      vatRates: SPAIN_PICKABLE,
      dineInVatRate: "10.00",
      takeawayVatToday: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it("answers takeawayVatToday from the menu API's clock while the time waits", async () => {
    const app = new Hono();
    mountMenuApi(
      app,
      {
        db: suite.db,
        clock: clockAtIso("2031-06-15T10:00:00.000Z"),
        clockUnconfirmed: () => true,
        venueLocale: "es-ES",
      },
      noopLog,
    );
    const loaded = await send(app, "GET", "/management-api/menu-settings");
    expect(loaded.status).toBe(200);
    expect(await loaded.json()).toMatchObject({ takeawayVatToday: "2031-06-15" });
  });

  it("answers the undated dine-in rate while the saved time zone is broken", async () => {
    const setZone = (zone: string) =>
      suite.db.execute(
        sql`update settings set doc = json_set(doc, '$.timeZone', ${zone}) where module = 'business_day'`,
      );
    const [saved] = (
      await suite.db.execute(
        sql`select json_extract(doc, '$.timeZone') as zone from settings where module = 'business_day'`,
      )
    ).rows as { zone: string }[];
    await setZone("Invalid/Zone");
    try {
      const loaded = await send(mountApp(), "GET", "/management-api/menu-settings");
      expect(loaded.status).toBe(200);
      expect(await loaded.json()).toMatchObject({ dineInVatRate: "10.00", takeawayVatToday: null });
    } finally {
      await setZone(saved!.zone);
    }
  });

  it("refuses the retired new-product VAT class on the venue defaults and saves nothing", async () => {
    const app = mountWithVenueDefaults();
    const stored = async () =>
      (await suite.db.execute(sql`select doc, revision from settings where module = 'menu'`)).rows;
    const before = await stored();
    for (const body of [
      { defaultProductVatClass: "reduced" },
      { defaultProductVatClass: "reduced", defaultTakeawayVatRate: "4.00" },
    ]) {
      const refused = await send(app, "PUT", "/management-api/venue-defaults", { body });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "body" } },
      });
    }
    expect(await stored()).toEqual(before);
    const read = await send(app, "GET", "/management-api/venue-defaults");
    expect(await read.json()).not.toHaveProperty("defaultProductVatClass");
  });

  it("records who saved the venue's defaults", async () => {
    const app = mountWithVenueDefaults();
    const saved = await send(app, "PUT", "/management-api/venue-defaults", {
      body: { defaultTakeawayVatRate: "10.00" },
    });
    expect(saved.status).toBe(200);
    expect(
      (
        await suite.db.execute(sql`
      select s.updated_by, a.person_id from settings s join activity_log a on a.subject_id = s.module
      where s.module = 'menu' and a.kind = 'settings.saved' order by a.rowid desc limit 1
    `)
      ).rows,
    ).toEqual([{ updated_by: managerPersonId, person_id: managerPersonId }]);
  });

  it("saves the venue's takeaway rate for new products, and a new product starts at it", async () => {
    const app = mountWithVenueDefaults();
    const before = await send(app, "GET", "/management-api/menu-settings");
    expect(await before.json()).toMatchObject({
      defaultTakeawayVatRate: "10.00",
      vatRates: SPAIN_PICKABLE,
    });
    try {
      const saved = await send(app, "PUT", "/management-api/venue-defaults", {
        body: { defaultTakeawayVatRate: "4.00" },
      });
      expect(saved.status).toBe(200);
      expect((await saved.json()).defaultTakeawayVatRate).toBe("4.00");
      const loaded = await send(app, "GET", "/management-api/menu-settings");
      expect((await loaded.json()).defaultTakeawayVatRate).toBe("4.00");
      const created = await send(app, "POST", "/management-api/products", {
        body: {
          categoryId: null,
          name: "Cheese",
          pricingUnit: "each",
          unitPrice: "6",
        },
      });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as { id: string };
      const schedules = await withTransaction(suite.db, (tx) => readTakeawayVatSchedules(tx, [id]));
      expect(schedules.get(id)).toEqual([{ from: null, rate: "4.00" }]);
    } finally {
      // The save refuses null, so the stored default is cleared directly.
      await suite.db.execute(
        sql`update settings set doc = json_set(doc, '$.defaultTakeawayVatRate', null) where module = 'menu'`,
      );
    }
    const stored = await suite.db.execute<{ rate: string | null }>(
      sql`select json_extract(doc, '$.defaultTakeawayVatRate') as rate from settings where module = 'menu'`,
    );
    expect(stored.rows).toEqual([{ rate: null }]);
  });

  it.each(["5.00", "3.00", "4", null, 4])(
    "refuses a takeaway rate for new products of %j and keeps the saved one",
    async (defaultTakeawayVatRate) => {
      const app = mountWithVenueDefaults();
      const refused = await send(app, "PUT", "/management-api/venue-defaults", {
        body: { defaultTakeawayVatRate },
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({
        error: { code: "product.invalid", params: { field: "defaultTakeawayVatRate" } },
      });
      const loaded = await send(app, "GET", "/management-api/menu-settings");
      expect((await loaded.json()).defaultTakeawayVatRate).toBe("10.00");
    },
  );

  it.each(["GET", "PUT"] as const)("refuses unauthenticated and staff %s", async (method) => {
    const app = mountWithVenueDefaults();
    const body = method === "PUT" ? { defaultTakeawayVatRate: "4.00" } : undefined;
    const path =
      method === "PUT" ? "/management-api/venue-defaults" : "/management-api/menu-settings";
    const anonymous = await send(app, method, path, {
      cookie: null,
      body,
    });
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({
      error: { code: "management_session.required" },
    });
    const staff = await send(app, method, path, {
      cookie: staffCookie,
      body,
    });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  });

  it("saves, reloads and clears the venue default colour", async () => {
    const app = mountWithVenueDefaults();
    const saved = await send(app, "PUT", "/management-api/menu-settings/default-color", {
      body: { color: "red" },
    });
    expect(saved.status).toBe(200);
    expect(await saved.json()).toEqual({
      defaultTakeawayVatRate: "10.00",
      defaultColor: "red",
    });
    const loaded = await send(app, "GET", "/management-api/menu-settings");
    expect(await loaded.json()).toEqual({
      defaultTakeawayVatRate: "10.00",
      defaultColor: "red",
      takeawayVat: true,
      vatRates: SPAIN_PICKABLE,
      dineInVatRate: "10.00",
      takeawayVatToday: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });

    expect(
      (
        await suite.db.execute(sql`
      select s.updated_by, a.person_id from settings s join activity_log a on a.subject_id = s.module
      where s.module = 'menu' and a.kind = 'settings.saved' order by a.rowid desc limit 1
    `)
      ).rows,
    ).toEqual([{ updated_by: managerPersonId, person_id: managerPersonId }]);
    const cleared = await send(app, "PUT", "/management-api/menu-settings/default-color", {
      body: { color: null },
    });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toEqual({
      defaultTakeawayVatRate: "10.00",
      defaultColor: null,
    });
    const reloaded = await send(app, "GET", "/management-api/menu-settings");
    expect(await reloaded.json()).toEqual({
      defaultTakeawayVatRate: "10.00",
      defaultColor: null,
      takeawayVat: true,
      vatRates: SPAIN_PICKABLE,
      dineInVatRate: "10.00",
      takeawayVatToday: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it("refuses a hex code for the venue default colour", async () => {
    const app = mountApp();
    const response = await send(app, "PUT", "/management-api/menu-settings/default-color", {
      body: { color: "#b12525" },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "category.invalid", params: { field: "color" } },
    });
  });

  it.each([{ color: 5 }, {}])("refuses a default colour body %j", async (body) => {
    const app = mountApp();
    const response = await send(app, "PUT", "/management-api/menu-settings/default-color", {
      body,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "color" } },
    });
  });

  it("refuses an unauthenticated or staff default colour save", async () => {
    const app = mountApp();
    const path = "/management-api/menu-settings/default-color";
    const body = { color: "red" };
    const anonymous = await send(app, "PUT", path, { cookie: null, body });
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({
      error: { code: "management_session.required" },
    });
    const staff = await send(app, "PUT", path, { cookie: staffCookie, body });
    expect(staff.status).toBe(403);
    expect(await staff.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
    const loaded = await send(app, "GET", "/management-api/menu-settings");
    expect(await loaded.json()).toMatchObject({ defaultColor: null });
  });
});

describe("customer menu preview permissions", () => {
  it("limits customer previews to managers and active regular menus", async () => {
    const app = mountApp();
    const menuId = await createMenuVia(app, "Preview permissions");
    const removed = await createMenuVia(app, "Removed preview");
    expect(
      (
        await send(app, "POST", `/management-api/menus/${removed}/delete`, {
          body: { replacements: {} },
        })
      ).status,
    ).toBe(204);
    const { id: set } = await withTransaction(suite.db, (tx) =>
      createMenu(tx, { name: "Set without an online page", kind: "set_menu", setPrice: "14.00" }),
    );
    for (const [id, cookie, status, code] of [
      [menuId, null, 401, "management_session.required"],
      [menuId, staffCookie, 403, "authorization.not_permitted"],
      ["bad-id", managerCookie, 400, "shared.invalid_id"],
      [crypto.randomUUID(), managerCookie, 404, "menu.not_found"],
      [removed, managerCookie, 409, "menu.deleted"],
      [set, managerCookie, 409, "set_menu.wrong_place"],
    ] as const) {
      const response = await send(app, "GET", `/management-api/menus/${id}/customer-preview`, {
        cookie,
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
  });
});

describe("the product editor's save of a takeaway rate", () => {
  const day = "2026-03-17";
  const mountOn = (iso: string, clockUnconfirmed = false) => {
    const app = new Hono();
    mountMenuApi(
      app,
      {
        db: suite.db,
        clock: clockAtIso(iso),
        clockUnconfirmed: () => clockUnconfirmed,
        venueLocale: "es-ES",
      },
      noopLog,
    );
    return app;
  };
  let onDay: Hono;
  let nextDay: Hono;
  let waiting: Hono;
  beforeEach(() => {
    onDay = mountOn(`${day}T10:00:00.000Z`);
    nextDay = mountOn("2026-03-18T10:00:00.000Z");
    waiting = mountOn(`${day}T10:00:00.000Z`, true);
  });
  const editorPath = (id: string) => `/management-api/products/${id}/editor`;
  const readEditor = async (id: string) =>
    (await (await send(onDay, "GET", editorPath(id))).json()) as Record<string, unknown> & {
      variants: { id: string }[];
    };
  const rowsOf = async (id: string) =>
    (
      await suite.db.execute<{ starts_on: string | null; rate: number }>(
        sql`select starts_on, rate from product_takeaway_vat_rates where product_id = ${id} order by starts_on`,
      )
    ).rows.map((row) => [row.starts_on, row.rate]);
  const createProduct = async (app = onDay) => {
    const unitId = (
      await suite.db.execute<{ id: string }>(sql`select id from units where seed_key = 'each'`)
    ).rows[0]!.id;
    const created = await send(app, "POST", "/management-api/products/editor", {
      body: {
        name: `Takeaway dated ${crypto.randomUUID()}`,
        customerName: null,
        description: null,
        kitchenName: null,
        image: null,
        unitId,
        unitPrice: "2.00",
        active: true,
        available: true,
        ordering: "public",
        takeawayVatRate: "21.00",
        variants: [
          {
            name: "Small",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: null,
            available: true,
            active: true,
          },
        ],
        categoryId: null,
        modifiers: [],
        allergens: null,
        dietaryDeclarations: [],
        color: null,
      },
    });
    expect(created.status).toBe(201);
    return readEditor(((await created.json()) as { id: string }).id);
  };

  it("dates a changed rate from the menu API's clock", async () => {
    const product = await createProduct();
    const saved = await send(onDay, "PUT", editorPath(product.id as string), {
      body: { ...product, takeawayVatRate: "10.00" },
    });
    expect(saved.status).toBe(200);
    expect(await rowsOf(product.id as string)).toEqual([
      [null, 2100],
      [day, 1000],
    ]);
  });

  it("answers 409 product.takeaway_vat_changed for a change made against a rate that has moved", async () => {
    const product = await createProduct();
    await suite.db
      .insert(productTakeawayVatRates)
      .values({ productId: product.id as string, startsOn: day, rate: 1000 });
    const refused = await send(onDay, "PUT", editorPath(product.id as string), {
      body: { ...product, takeawayVatRate: "4.00" },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: {
        code: "product.takeaway_vat_changed",
        params: { productId: product.id, field: "takeawayVatRate", rate: "10.00" },
      },
    });
  });

  it("answers 409 product.takeaway_vat_history for a variant whose own rate differed on an earlier day", async () => {
    const variantId = (await createProduct()).variants[0]!.id;
    const opened = await readEditor(variantId);
    expect(
      (
        await send(onDay, "PUT", editorPath(variantId), {
          body: { ...opened, takeawayVatRate: "4.00" },
        })
      ).status,
    ).toBe(200);
    const changed = await readEditor(variantId);
    const refused = await send(nextDay, "PUT", editorPath(variantId), {
      body: { ...changed, takeawayVatRate: null },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: {
        code: "product.takeaway_vat_history",
        params: {
          productId: variantId,
          field: "takeawayVatRate",
          reason: "own_rate_before_today",
          productRate: "21.00",
        },
      },
    });
  });

  it("reads the rate in force on the menu API's day, so a save from that read is judged against the same day", async () => {
    const product = await createProduct();
    const id = product.id as string;
    // In force on the clock's day, 17 March, but not on the process's date, which is later.
    await suite.db.insert(productTakeawayVatRates).values([
      { productId: id, startsOn: day, rate: 1000 },
      { productId: id, startsOn: "2026-03-18", rate: 400 },
    ]);
    const opened = await readEditor(id);
    expect(opened).toMatchObject({ takeawayVatRate: "10.00", takeawayVatRateWas: "10.00" });
    const untouched = await send(onDay, "PUT", editorPath(id), {
      body: { ...opened, name: `Renamed ${crypto.randomUUID()}` },
    });
    expect(untouched.status).toBe(200);
    expect(await untouched.json()).toMatchObject({ takeawayVatRateWas: "10.00" });
    expect(await rowsOf(id)).toEqual([
      [null, 2100],
      [day, 1000],
      ["2026-03-18", 400],
    ]);
    const changed = await send(onDay, "PUT", editorPath(id), {
      body: { ...opened, takeawayVatRate: "21.00" },
    });
    expect(changed.status).toBe(200);
    expect(await rowsOf(id)).toEqual([
      [null, 2100],
      ["2026-03-18", 400],
    ]);
  });

  it("lists the rate in force on the menu API's day, the rate the editor opens with", async () => {
    const product = await createProduct();
    const id = product.id as string;
    // In force on the clock's day, 17 March, but not on the process's date, which is later.
    await suite.db.insert(productTakeawayVatRates).values([
      { productId: id, startsOn: day, rate: 1000 },
      { productId: id, startsOn: "2026-03-18", rate: 400 },
    ]);
    const listed = (await (await send(onDay, "GET", "/management-api/products")).json()) as {
      id: string;
      takeawayVatRate: string;
    }[];
    expect(listed.find((row) => row.id === id)?.takeawayVatRate).toBe("10.00");
  });

  it("answers 404 product.not_found to the editor read and the extra-usage read of a hidden custom-item product", async () => {
    const hidden = await withTransaction(suite.db, async (tx) => [
      await customItemProduct(tx, 1000),
      await customItemProduct(tx, null),
    ]);
    for (const productId of hidden)
      for (const path of [
        editorPath(productId),
        `/management-api/products/${productId}/extra-usage`,
      ]) {
        const response = await send(onDay, "GET", path);
        expect(response.status).toBe(404);
        expect(await response.json()).toEqual({
          error: { code: "product.not_found", params: { productId } },
        });
      }
  });

  it("answers 409 clock.unconfirmed for a rate change while the time waits, and saves an edit that writes none", async () => {
    const product = await createProduct();
    const refused = await send(waiting, "PUT", editorPath(product.id as string), {
      body: { ...product, takeawayVatRate: "10.00" },
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "clock.unconfirmed" } });
    expect(await rowsOf(product.id as string)).toEqual([[null, 2100]]);
    const renamed = await send(waiting, "PUT", editorPath(product.id as string), {
      body: { ...product, name: `Renamed ${crypto.randomUUID()}` },
    });
    expect(renamed.status).toBe(200);
  });

  it("creates a product while the time waits, its first rate written with no start day", async () => {
    const product = await createProduct(waiting);
    expect(await rowsOf(product.id as string)).toEqual([[null, 2100]]);
  });

  it("saves a rename of a product with a dated rate while the time waits, when it sends back the rate it read", async () => {
    const product = await createProduct();
    const id = product.id as string;
    await suite.db
      .insert(productTakeawayVatRates)
      .values({ productId: id, startsOn: "2026-03-10", rate: 1000 });
    const opened = await readEditor(id);
    expect(opened.takeawayVatRateWas).toBe("10.00");
    const renamed = await send(waiting, "PUT", editorPath(id), {
      body: { ...opened, name: `Renamed ${crypto.randomUUID()}` },
    });
    expect(renamed.status).toBe(200);
    expect(await rowsOf(id)).toEqual([
      [null, 2100],
      ["2026-03-10", 1000],
    ]);
  });
});

describe("scheduling and removing a product's takeaway VAT change", () => {
  const today = "2026-03-17";
  const later = "2026-04-01";
  const schedulePath = "/management-api/products/takeaway-vat";
  const removePath = (id: string, from: string, rate?: string) =>
    `/management-api/products/${id}/takeaway-vat-changes/${from}${rate === undefined ? "" : `?rate=${rate}`}`;
  const mountOn = (clockUnconfirmed = false) => {
    const app = new Hono();
    mountMenuApi(
      app,
      {
        db: suite.db,
        clock: clockAtIso(`${today}T10:00:00.000Z`),
        clockUnconfirmed: () => clockUnconfirmed,
        venueLocale: "es-ES",
      },
      noopLog,
    );
    return app;
  };
  const rowsOf = async (id: string) =>
    (
      await suite.db.execute<{ starts_on: string | null; rate: number }>(
        sql`select starts_on, rate from product_takeaway_vat_rates where product_id = ${id} order by starts_on`,
      )
    ).rows.map((row) => [row.starts_on, row.rate]);

  it("schedules a change for a later day and removes it, answering the product's rates", async () => {
    const app = mountOn();
    const first = await createNamedProductVia(app, `Scheduled ${crypto.randomUUID()}`);
    const second = await createNamedProductVia(app, `Scheduled ${crypto.randomUUID()}`);
    const before = await rowsOf(first);
    const scheduled = await send(app, "PUT", schedulePath, {
      body: { productIds: [first, second], rate: "4.00", from: later },
    });
    expect(scheduled.status).toBe(204);
    expect(await rowsOf(first)).toEqual([...before, [later, 400]]);
    expect((await rowsOf(second)).at(-1)).toEqual([later, 400]);
    const editor = await send(app, "GET", `/management-api/products/${first}/editor`);
    expect(await editor.json()).toMatchObject({
      takeawayVatRate: "10.00",
      takeawayVatChanges: [{ from: later, rate: "4.00" }],
    });

    const replaced = await send(app, "PUT", schedulePath, {
      body: { productIds: [first], rate: "21.00", from: later, seen: "4.00" },
    });
    expect(replaced.status).toBe(200);
    expect(await replaced.json()).toEqual({
      takeawayVatRate: "10.00",
      takeawayVatRateWas: "10.00",
      takeawayVatChanges: [{ from: later, rate: "21.00" }],
    });

    const removed = await send(app, "DELETE", removePath(first, later, "21.00"));
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({
      takeawayVatRate: "10.00",
      takeawayVatRateWas: "10.00",
      takeawayVatChanges: [],
    });
    expect(await rowsOf(first)).toEqual(before);
  });

  it("answers 409 product.takeaway_vat_change_gone when the change seen is no longer stored", async () => {
    const app = mountOn();
    const id = await createNamedProductVia(app, `Gone ${crypto.randomUUID()}`);
    expect(
      (
        await send(app, "PUT", schedulePath, {
          body: { productIds: [id], rate: "4.00", from: later },
        })
      ).status,
    ).toBe(200);
    const rows = await rowsOf(id);
    const stale = await send(app, "PUT", schedulePath, {
      body: { productIds: [id], rate: "21.00", from: later, seen: null },
    });
    expect(stale.status).toBe(409);
    expect(await stale.json()).toEqual({
      error: {
        code: "product.takeaway_vat_change_gone",
        params: { productId: id, from: later, reason: "changed" },
      },
    });
    const wrongRate = await send(app, "DELETE", removePath(id, later, "10.00"));
    expect(wrongRate.status).toBe(409);
    expect(await wrongRate.json()).toMatchObject({
      error: { code: "product.takeaway_vat_change_gone", params: { reason: "changed" } },
    });
    const started = await send(app, "DELETE", removePath(id, today, "4.00"));
    expect(started.status).toBe(409);
    expect(await started.json()).toMatchObject({
      error: { code: "product.takeaway_vat_change_gone", params: { reason: "started" } },
    });
    expect(await rowsOf(id)).toEqual(rows);
  });

  it("schedules for a product named by its id in capitals", async () => {
    const app = mountOn();
    const id = await createNamedProductVia(app, `Capitals ${crypto.randomUUID()}`);
    const scheduled = await send(app, "PUT", schedulePath, {
      body: { productIds: [id.toUpperCase()], rate: "4.00", from: later },
    });
    expect(scheduled.status).toBe(200);
    expect((await rowsOf(id)).at(-1)).toEqual([later, 400]);
  });

  it("removes a change for a product named by its id in capitals", async () => {
    const app = mountOn();
    const id = await createNamedProductVia(app, `Capitals ${crypto.randomUUID()}`);
    const before = await rowsOf(id);
    const scheduled = await send(app, "PUT", schedulePath, {
      body: { productIds: [id], rate: "4.00", from: later },
    });
    expect(scheduled.status).toBe(200);
    expect(await rowsOf(id)).toEqual([...before, [later, 400]]);
    const removed = await send(app, "DELETE", removePath(id.toUpperCase(), later, "4.00"));
    expect(removed.status).toBe(200);
    expect(await removed.json()).toMatchObject({ takeawayVatChanges: [] });
    expect(await rowsOf(id)).toEqual(before);
  });

  it("refuses the editor's request for a change from the venue's day, writing nothing", async () => {
    const app = mountOn();
    const id = await createNamedProductVia(app, `From today ${crypto.randomUUID()}`);
    const rows = await rowsOf(id);
    const refused = await send(app, "PUT", schedulePath, {
      body: { productIds: [id], rate: "4.00", from: today, seen: null },
    });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: { code: "product.invalid", params: { field: "takeawayVatFrom" } },
    });
    expect(await rowsOf(id)).toEqual(rows);
  });

  it("requires menu management permission to schedule or remove", async () => {
    const app = mountOn();
    const id = await createNamedProductVia(app, `Permission ${crypto.randomUUID()}`);
    expect(
      (
        await send(app, "PUT", schedulePath, {
          body: { productIds: [id], rate: "4.00", from: later },
        })
      ).status,
    ).toBe(200);
    const rows = await rowsOf(id);
    for (const [cookie, status, code] of [
      [null, 401, "management_session.required"],
      [staffCookie, 403, "authorization.not_permitted"],
    ] as const) {
      const scheduled = await send(app, "PUT", schedulePath, {
        cookie,
        body: { productIds: [id], rate: "21.00", from: later, seen: "4.00" },
      });
      expect(scheduled.status).toBe(status);
      expect(await scheduled.json()).toMatchObject({ error: { code } });
      const removed = await send(app, "DELETE", removePath(id, later, "4.00"), { cookie });
      expect(removed.status).toBe(status);
      expect(await removed.json()).toMatchObject({ error: { code } });
    }
    expect(await rowsOf(id)).toEqual(rows);
  });

  const productId = crypto.randomUUID();
  const other = crypto.randomUUID();
  it.each([
    [null, "productIds"],
    [[productId], "productIds"],
    [{ rate: "4.00", from: later }, "productIds"],
    [{ productIds: [], rate: "4.00", from: later }, "productIds"],
    [{ productIds: [productId, productId], rate: "4.00", from: later }, "productIds"],
    [{ productIds: [productId, productId.toUpperCase()], rate: "4.00", from: later }, "productIds"],
    [{ productIds: [1], rate: "4.00", from: later }, "productIds"],
    [{ productIds: [productId], from: later }, "rate"],
    [{ productIds: [productId], rate: 4, from: later }, "rate"],
    [{ productIds: [productId], rate: "4.00" }, "from"],
    [{ productIds: [productId], rate: "4.00", from: 20260401 }, "from"],
    [{ productIds: [productId], rate: "4.00", from: later, seen: 4 }, "seen"],
    [{ productIds: [productId, other], rate: "4.00", from: later, seen: null }, "seen"],
    [{ productIds: [productId, other], rate: "4.00", from: later, seen: "4.00" }, "seen"],
    [{ productIds: [productId], rate: "4.00", from: later, seen: "abc" }, "seen"],
    [{ productIds: [productId], rate: "4.00", from: later, seen: "" }, "seen"],
  ])("refuses a malformed schedule body %j", async (body, field) => {
    const response = await send(mountOn(), "PUT", schedulePath, { body });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field } },
    });
  });

  it.each(["abc", ""])(
    "refuses a malformed seen rate %j on a day holding a change, and writes nothing",
    async (seen) => {
      const app = mountOn();
      const id = await createNamedProductVia(app, `Malformed seen ${crypto.randomUUID()}`);
      const body = { productIds: [id], rate: "4.00", from: later };
      expect((await send(app, "PUT", schedulePath, { body })).status).toBe(200);
      const rows = await rowsOf(id);
      const refused = await send(app, "PUT", schedulePath, {
        body: { ...body, rate: "21.00", seen },
      });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "seen" } },
      });
      expect(await rowsOf(id)).toEqual(rows);
    },
  );

  it("compares a seen or removed rate exactly: 4.004 is refused and keeps a 4.00 change, 4 and 4.0 match it", async () => {
    const app = mountOn();
    const id = await createNamedProductVia(app, `Exact rate ${crypto.randomUUID()}`);
    const body = { productIds: [id], rate: "4.00", from: later };
    expect((await send(app, "PUT", schedulePath, { body })).status).toBe(200);
    const rows = await rowsOf(id);
    expect(rows.at(-1)).toEqual([later, 400]);

    const seenOff = await send(app, "PUT", schedulePath, {
      body: { ...body, rate: "21.00", seen: "4.004" },
    });
    expect(seenOff.status).toBe(400);
    expect(await seenOff.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "seen" } },
    });
    const removedOff = await send(app, "DELETE", removePath(id, later, "4.004"));
    expect(removedOff.status).toBe(400);
    expect(await removedOff.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "rate" } },
    });
    const rateOff = await send(app, "PUT", schedulePath, {
      body: { ...body, rate: "4.004", seen: "4.00" },
    });
    expect(rateOff.status).toBe(400);
    expect(await rateOff.json()).toEqual({
      error: { code: "product.invalid", params: { field: "takeawayVatRate" } },
    });
    expect(await rowsOf(id)).toEqual(rows);

    const replaced = await send(app, "PUT", schedulePath, {
      body: { ...body, rate: "21.00", seen: "4" },
    });
    expect(replaced.status).toBe(200);
    expect((await rowsOf(id)).at(-1)).toEqual([later, 2100]);
    const removed = await send(app, "DELETE", removePath(id, later, "21.0"));
    expect(removed.status).toBe(200);
    expect(await rowsOf(id)).toEqual(rows.slice(0, -1));
  });

  it("refuses a removal without the rate it saw, or with a malformed product id", async () => {
    const app = mountOn();
    const noRate = await send(app, "DELETE", removePath(productId, later));
    expect(noRate.status).toBe(400);
    expect(await noRate.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "rate" } },
    });
    const id = await createNamedProductVia(app, `Malformed rate ${crypto.randomUUID()}`);
    expect(
      (
        await send(app, "PUT", schedulePath, {
          body: { productIds: [id], rate: "4.00", from: later },
        })
      ).status,
    ).toBe(200);
    const rows = await rowsOf(id);
    for (const rate of ["abc", ""]) {
      for (const target of [id, productId]) {
        const refused = await send(app, "DELETE", removePath(target, later, rate));
        expect(refused.status).toBe(400);
        expect(await refused.json()).toEqual({
          error: { code: "management.request_invalid", params: { field: "rate" } },
        });
      }
    }
    expect(await rowsOf(id)).toEqual(rows);
    const malformed = await send(app, "DELETE", removePath("not-a-uuid", later, "4.00"));
    expect(malformed.status).toBe(400);
    expect(await malformed.json()).toEqual({
      error: { code: "shared.invalid_id", params: { kind: "ProductId", value: "not-a-uuid" } },
    });
  });

  it("answers an unknown product as not found: 400 when the body names it, 404 when the path does", async () => {
    const app = mountOn();
    const scheduled = await send(app, "PUT", schedulePath, {
      body: { productIds: [productId], rate: "4.00", from: later },
    });
    expect(scheduled.status).toBe(400);
    expect(await scheduled.json()).toEqual({
      error: { code: "product.not_found", params: { productId } },
    });
    const removed = await send(app, "DELETE", removePath(productId, later, "4.00"));
    expect(removed.status).toBe(404);
    expect(await removed.json()).toEqual({
      error: { code: "product.not_found", params: { productId } },
    });
  });

  it("answers 409 clock.unconfirmed on both routes while the start waits for its time, and writes nothing", async () => {
    const id = await createNamedProductVia(mountOn(), `Waiting ${crypto.randomUUID()}`);
    expect(
      (
        await send(mountOn(), "PUT", schedulePath, {
          body: { productIds: [id], rate: "4.00", from: later },
        })
      ).status,
    ).toBe(200);
    const rows = await rowsOf(id);
    const waiting = mountOn(true);
    const scheduled = await send(waiting, "PUT", schedulePath, {
      body: { productIds: [id], rate: "21.00", from: "2026-05-01" },
    });
    expect(scheduled.status).toBe(409);
    expect(await scheduled.json()).toEqual({ error: { code: "clock.unconfirmed", params: {} } });
    const removed = await send(waiting, "DELETE", removePath(id, later, "4.00"));
    expect(removed.status).toBe(409);
    expect(await removed.json()).toEqual({ error: { code: "clock.unconfirmed", params: {} } });
    expect(await rowsOf(id)).toEqual(rows);
  });
});
