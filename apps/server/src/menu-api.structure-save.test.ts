import { sql } from "drizzle-orm";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { activityLog, CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPhotoMetadata, seedVenue } from "@waitron/db/testing/seed.js";
import { startManagementSession } from "@waitron/identity";
import {
  addMember,
  createMenu,
  createProduct,
  createSectionIn,
  deleteProductItems,
  requireMenuRoot,
  menuPrices,
  setProductVariants,
  writeContentLanguages,
} from "@waitron/menu";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountMenuApi } from "./menu-api.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { seedLegacySellingUnits } from "./testing/seed-units.js";
import "./errors.js";
import { systemClock } from "./till-backend.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });
const empty = { rows: [], prices: [] };
const route = (id: string) => "/management-api/menus/" + id + "/structure";

async function fixture() {
  await seedVenue(suite.db, { name: "Main" });
  await seedLegacySellingUnits(suite.db);
  const rows = await withTransaction(suite.db, async (tx) => {
    const [manager, staff] = await seedPersons(tx, [
      { displayName: "Manager", role: "manager", pinHash: fixturePinHash("1234") },
      { displayName: "Clerk", role: "staff", pinHash: fixturePinHash("1234") },
    ]);
    const managerSession = await startManagementSession(tx, {
      method: "password",
      personId: manager!.id,
    });
    const staffSession = await startManagementSession(tx, {
      method: "password",
      personId: staff!.id,
    });
    const lunch = await createMenu(tx, { name: "Lunch" });
    const soup = await createProduct(tx, {
      name: "Soup",
      categoryId: null,
      pricingUnit: "each",
      unitPrice: "4.00",
    });
    const member = await addMember(tx, await requireMenuRoot(tx, lunch.id), {
      kind: "product",
      productId: soup.id,
    });
    return { lunch, soup, member, managerSession, staffSession };
  });
  const app = new Hono();
  mountMenuApi(
    app,
    { clock: systemClock(), clockUnconfirmed: () => false, db: suite.db, venueLocale: "en" },
    () => {},
  );
  const send = (
    method: "GET" | "PUT",
    id: string,
    body?: unknown,
    token = rows.managerSession.token,
  ) =>
    app.request(route(id), {
      method,
      headers: { cookie: MANAGEMENT_COOKIE + "=" + token, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return { ...rows, send };
}

it("an old tab cannot clear Lunch by sending the retired menu shape", async () => {
  const f = await fixture();
  const prices = () => withTransaction(suite.db, (tx) => menuPrices(tx, f.lunch.id));
  const before = await f.send("GET", f.lunch.id);
  const tree = await before.json();
  expect(tree).toMatchObject({ nodes: [{ memberId: f.member.id }] });
  const held = await prices();
  expect(held).toMatchObject([{ productId: f.soup.id }]);
  const response = await f.send("PUT", f.lunch.id, { rootMembers: [], sections: [], prices: [] });
  const after = await f.send("GET", f.lunch.id);
  expect.soft(response.status).toBe(400);
  expect
    .soft(await response.json())
    .toMatchObject({ error: { code: "management.request_invalid" } });
  expect.soft(await after.json()).toEqual(tree);
  expect.soft(await prices()).toEqual(held);
  expect(after.headers.get("x-waitron-menu-revision")).toBe(
    before.headers.get("x-waitron-menu-revision"),
  );
});

it("requires rows for sections and folders for included menus before replacing Lunch", async () => {
  const f = await fixture();
  const before = await (await f.send("GET", f.lunch.id)).json();
  const id = crypto.randomUUID();
  const include = { kind: "include", menuId: crypto.randomUUID(), id };
  for (const [field, row] of [
    [
      "rows",
      {
        kind: "section",
        sectionId: crypto.randomUUID(),
        id,
        internalName: "Starters",
        names: {},
        image: null,
        color: null,
      },
    ],
    ["folder", include],
    ...["no", 0, null, undefined].map(
      (showAsFolder) =>
        ["folder.showAsFolder", { ...include, folder: { showAsFolder, overrides: {} } }] as const,
    ),
    ...[[], null, "Bar", undefined].map(
      (overrides) =>
        ["folder.overrides", { ...include, folder: { showAsFolder: true, overrides } }] as const,
    ),
  ] as const) {
    const response = await f.send("PUT", f.lunch.id, { rows: [row], prices: [] });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "rows.0." + field } },
    });
  }
  expect(await (await f.send("GET", f.lunch.id)).json()).toEqual(before);
});

it("returns the drops and advances the same revision used by the structure read", async () => {
  const f = await fixture();
  await withTransaction(suite.db, (tx) =>
    deleteProductItems(tx, { productIds: [f.soup.id], categoryIds: [] }, "delete"),
  );
  const before = await f.send("GET", f.lunch.id);
  const response = await f.send("PUT", f.lunch.id, {
    ...empty,
    rows: [{ id: f.member.id, ...f.member.ref }],
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    dropped: [{ memberId: f.member.id, reason: "deleted" }],
  });
  const revision = JSON.parse(before.headers.get("x-waitron-menu-revision")!);
  const next = JSON.parse(response.headers.get("x-waitron-menu-revision")!);
  expect(next).toEqual({ epoch: revision.epoch, sequence: revision.sequence + 1 });
  const after = await f.send("GET", f.lunch.id);
  expect(after.headers.get("x-waitron-menu-revision")).toBe(
    response.headers.get("x-waitron-menu-revision"),
  );
});

it("saves a complete draft through the HTTP request", async () => {
  const f = await fixture();
  const image = "a".repeat(64) + ".jpg";
  await seedPhotoMetadata(suite.db, { filename: image, names: { en: "Lunch" } });
  const { variant, includedRoot, includedId, set } = await withTransaction(suite.db, async (tx) => {
    const [variant] = await setProductVariants(
      tx,
      f.soup.id,
      [
        {
          name: "Small",
          customerName: null,
          kitchenName: null,
          image: null,
          unitPrice: "3",
          available: true,
        },
      ],
      "en",
    );
    const included = await createMenu(tx, { name: "Drinks" });
    return {
      includedId: included.id,
      variant: variant!,
      includedRoot: await requireMenuRoot(tx, included.id),
      set: await createMenu(tx, { name: "Lunch Set", kind: "set_menu", setPrice: "20" }),
    };
  });
  const id = crypto.randomUUID();
  const memberId = (last: number) => "abcdef00-0000-4000-8000-00000000000" + last;
  const included = { kind: "section", sectionId: includedRoot };
  const setRef = { kind: "set_menu", menuId: set.id };
  const folder = {
    showAsFolder: false,
    overrides: { names: { en: "Drinks Specials" }, color: null },
  };
  const presentation = {
    internalName: "Mains",
    names: { en: "Main courses" },
    image,
    color: "teal",
  };
  const response = await f.send("PUT", f.lunch.id, {
    rows: [
      {
        id: memberId(3).toUpperCase(),
        kind: "section",
        sectionId: id.toUpperCase(),
        ...presentation,
        rows: [{ id: f.member.id, ...f.member.ref }],
      },
      { id: memberId(2), kind: "include", menuId: includedId, folder },
      { id: memberId(1), ...setRef },
    ],
    prices: [{ productId: f.soup.id, variantId: variant.id, price: "2.50" }],
  });
  expect(response.status).toBe(200);
  const after = await f.send("GET", f.lunch.id.toUpperCase());
  expect(after.status).toBe(200);
  expect(await after.json()).toMatchObject({
    nodes: [
      {
        ...presentation,
        memberId: memberId(3),
        children: [{ memberId: f.member.id, ref: f.member.ref }],
      },
      { ref: included, folder },
      { ref: setRef },
    ],
  });
  const prices = await withTransaction(suite.db, (tx) => menuPrices(tx, f.lunch.id));
  expect(await suite.db.select().from(activityLog)).toContainEqual(
    expect.objectContaining({
      subjectId: variant.id,
      data: expect.objectContaining({ from: "3.00", to: "2.50" }),
    }),
  );
  expect(prices).toMatchObject([{ variants: [{ variantId: variant.id, price: "2.50" }] }]);
});

it("keeps the draft translations when the folder is switched off and the language returns", async () => {
  const f = await fixture();
  const languages = (languages: string[]) =>
    withTransaction(suite.db, (tx) =>
      writeContentLanguages(tx, { defaultLanguage: "en", languages }),
    );
  await languages(["en", "fr"]);
  const menu = await withTransaction(suite.db, (tx) => createMenu(tx, { name: "Wine" }));
  const section = {
    kind: "section",
    id: crypto.randomUUID(),
    sectionId: crypto.randomUUID(),
    internalName: "Drinks",
    image: null,
    color: null,
    rows: [],
  };
  const include = { id: crypto.randomUUID(), kind: "include", menuId: menu.id };
  const save = (names: Record<string, string>, folder: unknown) =>
    f.send("PUT", f.lunch.id, {
      rows: [
        { ...section, names },
        { ...include, folder },
      ],
      prices: [],
    });
  expect(
    (
      await save(
        { fr: "Later section" },
        {
          showAsFolder: true,
          overrides: { names: { fr: "Later folder", en: "Wine" }, color: "blue" },
        },
      )
    ).status,
  ).toBe(200);
  await languages(["en"]);
  const names = { en: "New section title", fr: "Old section translation" };
  const folder = { showAsFolder: false, overrides: { names: { fr: "Old folder translation" } } };
  expect((await save(names, folder)).status).toBe(200);
  const read = async () =>
    (
      (await (await f.send("GET", f.lunch.id)).json()) as {
        nodes: { names: unknown; folder: unknown }[];
      }
    ).nodes;
  expect(await read()).toMatchObject([{ names }, { folder }]);
  await languages(["en", "fr"]);
  const saved = await read();
  expect(saved[0]?.names).toEqual(names);
  expect(saved[1]?.folder).toEqual(folder);
});

it("requires permission to write the menu", async () => {
  const f = await fixture();
  const response = await f.send("PUT", f.lunch.id, empty, f.staffSession.token);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
});

it("refuses an absent target but names missing rows and prices in a successful save", async () => {
  const f = await fixture();
  const missing = crypto.randomUUID();
  const absent = await f.send("PUT", missing, empty);
  expect(absent.status).toBe(404);
  expect(await absent.json()).toMatchObject({ error: { code: "menu.not_found" } });
  const rows = [
    { id: crypto.randomUUID(), kind: "set_menu", menuId: missing },
    {
      id: crypto.randomUUID(),
      kind: "include",
      menuId: missing,
      folder: { showAsFolder: true, overrides: {} },
    },
    { id: crypto.randomUUID(), kind: "product", productId: missing },
  ];
  const response = await f.send("PUT", f.lunch.id, {
    rows: [...rows, { id: f.member.id, ...f.member.ref }],
    prices: [
      { productId: missing, price: "5" },
      { productId: f.soup.id, variantId: missing, price: "4" },
    ],
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    dropped: [
      ...rows.map(({ id }) => ({ memberId: id, reason: "deleted" })),
      { productId: missing, reason: "deleted" },
      { productId: f.soup.id, variantId: missing, reason: "deleted" },
    ],
  });
  expect(await (await f.send("GET", f.lunch.id)).json()).toMatchObject({
    nodes: [{ memberId: f.member.id }],
  });
});

it("refuses another menu's section and a menu of the wrong kind, and changes nothing", async () => {
  const f = await fixture();
  const { dinner, section, set } = await withTransaction(suite.db, async (tx) => {
    const dinner = await createMenu(tx, { name: "Dinner" });
    return {
      dinner,
      section: await createSectionIn(tx, await requireMenuRoot(tx, dinner.id), {
        internalName: "Mains",
      }),
      set: await createMenu(tx, { name: "Lunch Set", kind: "set_menu", setPrice: "20" }),
    };
  });
  const structures = async () => [
    await (await f.send("GET", f.lunch.id)).json(),
    await (await f.send("GET", set.id)).json(),
  ];
  const before = await structures();
  const id = crypto.randomUUID();
  const drafted = { internalName: "Mains", names: {}, image: null, color: null, rows: [] };
  const folder = { showAsFolder: true, overrides: {} };
  const refusals = [
    [
      f.lunch.id,
      [{ id, kind: "section", sectionId: section.id, ...drafted }],
      400,
      "menu_section.wrong_role",
      { sectionId: section.id, role: "section", field: "rows.0.sectionId" },
    ],
    [
      f.lunch.id,
      [{ id, kind: "set_menu", menuId: dinner.id }],
      400,
      "set_menu.not_found",
      { menuId: dinner.id, field: "rows.0.menuId" },
    ],
    [
      f.lunch.id,
      [{ id, kind: "include", menuId: set.id, folder }],
      409,
      "set_menu.wrong_place",
      { menuId: set.id, field: "rows.0.menuId" },
    ],
    [set.id, [], 409, "set_menu.wrong_place", { menuId: set.id }],
  ] as const;
  for (const [menuId, rows, status, code, params] of refusals) {
    const response = await f.send("PUT", menuId, { rows, prices: [] });
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code, params } });
  }
  expect(await structures()).toEqual(before);
});

it("accepts an explicitly empty menu", async () => {
  const f = await fixture();
  expect((await f.send("PUT", f.lunch.id, empty)).status).toBe(200);
  expect(await (await f.send("GET", f.lunch.id)).json()).toMatchObject({ nodes: [] });
});

it("rolls back the arrangement and leaves the revision unchanged when a price is refused", async () => {
  const f = await fixture();
  const before = await f.send("GET", f.lunch.id);
  const response = await f.send("PUT", f.lunch.id, {
    ...empty,
    prices: [{ productId: f.soup.id, price: "not a price" }],
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: { code: "product.invalid", params: { field: "prices.0.price" } },
  });
  const after = await f.send("GET", f.lunch.id);
  expect(await after.json()).toEqual(await before.json());
  expect(after.headers.get("x-waitron-menu-revision")).toBe(
    before.headers.get("x-waitron-menu-revision"),
  );
});

it("records setting and clearing an override against the price charged", async () => {
  const f = await fixture();
  const rows = [{ id: f.member.id, ...f.member.ref }];
  for (const prices of [[{ productId: f.soup.id, price: "5.00" }], []]) {
    expect((await f.send("PUT", f.lunch.id, { rows, prices })).status).toBe(200);
  }
  const entries = (await suite.db.select().from(activityLog)).filter(
    (row) => row.subjectId === f.soup.id,
  );
  expect(entries).toMatchObject([
    { data: { menuId: f.lunch.id, from: "4.00", to: "5.00" } },
    { data: { menuId: f.lunch.id, from: "5.00", to: "4.00" } },
  ]);
});

it("rolls a price back when its activity cannot be recorded", async () => {
  const f = await fixture();
  await suite.db.run(
    sql`CREATE TRIGGER refuse_price_log BEFORE INSERT ON activity_log WHEN NEW.kind = 'product.price_changed' BEGIN SELECT RAISE(ABORT, 'log unavailable'); END`,
  );
  try {
    const response = await f.send("PUT", f.lunch.id, {
      rows: [{ id: f.member.id, ...f.member.ref }],
      prices: [{ productId: f.soup.id, price: "5.00" }],
    });
    expect(response.status).toBe(500);
    expect(await withTransaction(suite.db, (tx) => menuPrices(tx, f.lunch.id))).toMatchObject([
      { effectivePrice: "4.00" },
    ]);
  } finally {
    await suite.db.run(sql`DROP TRIGGER refuse_price_log`);
  }
});
