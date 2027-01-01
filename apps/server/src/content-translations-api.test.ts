import { mountManagementCourseRoutes } from "./management-courses-routes.js";
import { TOTP_KEY_RING } from "./testing/authenticator.js";
import { suggestionEvidence } from "@waitron/menu/test/suggestion-fixture.js";
import { requireManagementChangeFromOwnPage } from "./own-page.js";
import { outsideCookie } from "./testing/fresh-management-sign-in.js";
import { saveFolder } from "@waitron/menu/test/menu-structure-fixture.js";
import { storedMenuParts } from "@waitron/menu/test/menu-parts.js";
import {
  removeBuiltInPermissionForTest,
  seedPersons,
  setBuiltInRoleForTest,
} from "@waitron/identity/test/person-rows.js";
import { createStaffApp } from "./cloud-remote.js";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  CORE_MIGRATIONS,
  adjustmentReasons,
  contentSuggestions,
  kitchenCourses,
  mediaImages,
  products,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenueSettings, seedTaxpayer } from "@waitron/db/testing/seed.js";
import {
  startManagementSession,
  dashboardSessions,
  registerModulePermissions,
  withPassiveManagementRead,
} from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { HARDWARE_UNITS, TRANSLATION_GAP_KINDS } from "@waitron/shared";
import { readImage, uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import {
  createMenu,
  createProduct,
  listContentSuggestions,
  countOfferedSuggestions,
  readTranslationEditorSettings,
  writeContentLanguages,
  setProductVariants,
  addMember,
  sections,
  optionLists,
  optionLabels,
  extraLists,
  units,
} from "@waitron/menu";
import type {
  TranslationCellEdit,
  TranslationItemPage as TranslationPage,
  TranslationCell as TranslationTarget,
} from "@waitron/menu/src/content-translation-types.js";
type TranslationBatch = { edits: TranslationCellEdit[] };
import { mountMenuApi } from "./menu-api.js";
import { translationContextFor } from "./menu-api-deps.js";
import { ALL_MODULE_PERMISSIONS, ALL_MODULES } from "./modules.js";
import { systemClock } from "./till-backend.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
registerModulePermissions(ALL_MODULE_PERMISSIONS);
const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, fn);
let managerCookie: string;
let managerId: string;
let staffCookie: string;
let http: Hono;
const translationSettings = {
  venueLocale: "es-ES",
  contentLanguageRules: { required: ["es", "ca"], official: [] },
  modules: ALL_MODULES,
};
beforeEach(async () => {
  await seedTaxpayer(suite.db);
  await seedVenueSettings(suite.db);
  await app(async (tx) => {
    for (const role of ["manager", "staff"] as const) {
      const [person] = await seedPersons(tx, { displayName: role, role });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: person!.id,
      });
      const cookie = `${MANAGEMENT_COOKIE}=${session.token}`;
      if (role === "manager") {
        managerCookie = cookie;
        managerId = person!.id;
      } else staffCookie = cookie;
    }
    await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "en", "ca"] });
  });
  http = new Hono();
  http.use(
    "*",
    requireManagementChangeFromOwnPage(
      async (origin) => origin === "https://waitron.local",
      () => {},
    ),
  );
  http.use("/management-api/*", (c, next) =>
    c.req.method === "GET" && c.req.header("x-waitron-live") === "1"
      ? withPassiveManagementRead(next)
      : next(),
  );
  mountMenuApi(
    http,
    {
      clock: systemClock(),
      clockUnconfirmed: () => false,
      db: suite.db,
      ...translationSettings,
    },
    () => {},
  );
});
const path = "/management-api/content-translations";
function send(
  method: "GET" | "PUT" | "PATCH",
  body?: unknown,
  cookie: string | null = managerCookie,
  url = method === "GET" ? path + "?language=en&missing=any" : path,
) {
  return http.request(url, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      "content-type": "application/json",
      origin: "http://localhost",
    },
    ...(method === "GET" || body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function page(query = "", cookie: string | null = managerCookie): Promise<TranslationPage> {
  const params = new URLSearchParams(query.replace(/^\?/, ""));
  if (!params.has("language")) params.append("language", "en");
  if (!params.has("target") && !params.has("missing")) params.append("missing", "any");
  const response = await send("GET", undefined, cookie, path + "?" + params);
  expect(response.status).toBe(200);
  return response.json() as Promise<TranslationPage>;
}
async function batch(
  refs: { kind: TranslationTarget["kind"]; id: string }[],
): Promise<TranslationBatch> {
  const rows: TranslationTarget[] = [];
  for (let i = 0; i < refs.length; i += 50)
    rows.push(
      ...(
        await page(
          "?" +
            new URLSearchParams(refs.slice(i, i + 50).map((r) => ["target", `${r.kind}:${r.id}`])),
        )
      ).rows.flatMap((row) => row.cells.filter((cell) => cell.field === "name")),
    );
  return {
    edits: rows.map((r) => ({
      kind: r.kind,
      id: r.id,
      expected: r.expected,
      language: r.language,
      field: r.field,
      text: `  CLIENT English ${r.kind}  `,
    })),
  };
}
async function many(count: number) {
  const rows = await suite.db
    .insert(units)
    .values(
      Array.from({ length: count }, (_, i) => ({
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { es: `Unit ${i}` },
        abbreviation: { es: `u${i}` },
        precision: 2,
      })),
    )
    .returning();
  return rows.map((r) => ({ kind: "unit" as const, id: r.id }));
}
async function error(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
}
const kinds = [
  "product",
  "variant",
  "option_list",
  "option_label",
  "extra_list",
  "menu",
  "section",
  "included_menu",
  "unit",
] as const;

async function missingCounts() {
  const response = await send(
    "GET",
    undefined,
    managerCookie,
    "/management-api/content-translation-gaps",
  );
  expect(response.status).toBe(200);
  return response.json() as Promise<{ language: string; count: number }[]>;
}

it("counts an unnamed image in each base language and saves its translation as an image revision", async () => {
  const before = await missingCounts();
  const prepared = await samplePreparedImage({ width: 21 });
  const { image } = await app((tx) =>
    uploadImage(tx, { image: prepared, originalFilename: "dessert.png", names: { es: "Dessert" } }),
  );
  await suite.db.update(mediaImages).set({ names: {} }).where(eq(mediaImages.id, image.id));
  expect(await missingCounts()).toEqual(
    before.map(({ language, count }) => ({ language, count: count + 1 })),
  );
  const images = await page("?kind=image&missing=language&missingLanguage=en");
  expect(images.rows).toMatchObject([{ id: image.id, name: "dessert.png", href: "/images" }]);
  const [row] = (await page(`?language=es&target=image:${image.id}`)).rows;
  const [cell] = row!.cells;
  const input = {
    edits: [
      {
        kind: "image",
        id: image.id,
        language: "es",
        field: "name",
        expected: cell!.expected,
        text: "Dessert",
      },
    ],
  };
  expect((await send("PUT", input)).status).toBe(200);
  expect((await send("PUT", input)).status).toBe(200);
  expect(await app((tx) => readImage(tx, image.id))).toMatchObject({
    names: { es: "Dessert" },
    revision: image.revision + 1,
    framing: image.framing,
  });
  expect(await missingCounts()).toEqual(
    before.map(({ language, count }) => ({ language, count: count + Number(language !== "es") })),
  );
});

it("shows an image placeholder in the suggestions", async () => {
  const prepared = await samplePreparedImage({ width: 21 });
  const { image } = await app((tx) =>
    uploadImage(tx, { image: prepared, names: { es: "Dessert" } }),
  );
  await suite.db
    .insert(contentSuggestions)
    .values({ kind: "image", itemId: image.id, placeholder: true });
  const context = translationContextFor({ venueLocale: "es-ES", modules: ALL_MODULES });

  expect(await app((tx) => listContentSuggestions(tx, {}, context))).toMatchObject({
    suggestions: [{ kind: "image", itemId: image.id, placeholder: true }],
  });
});

it("reports the language of an image name that is too long in a mixed-language save", async () => {
  const prepared = await samplePreparedImage({ width: 21 });
  const { image } = await app((tx) =>
    uploadImage(tx, { image: prepared, names: { es: "Dessert" } }),
  );
  const [row] = (await page(`?language=ca&language=en&target=image:${image.id}`)).rows;
  const edits = ["ca", "en"].map((language) => ({
    kind: "image",
    id: image.id,
    language,
    field: "name",
    expected: row!.cells.find((cell) => cell.language === language)!.expected,
    text: language === "ca" ? "Cake" : "x".repeat(201),
  }));
  const response = await send("PUT", { edits });
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: {
      code: "content.translation_refused",
      params: { kind: "image", id: image.id, language: "en", causeCode: "image.invalid_metadata" },
    },
  });
});

it("reads course and reason targets and cells with form access alone, keeping menu reads and writes gated", async () => {
  await suite.db.insert(kitchenCourses).values({ id: "first", name: "First course" });
  await suite.db.insert(adjustmentReasons).values({
    id: "broken",
    name: "Broken",
    names: { es: "Broken" },
    kind: "void",
    actions: ["cancel"],
    position: 0,
  });
  const targets = [
    { kind: "course", id: "first" },
    { kind: "adjustment_reason", id: "broken" },
  ] as const;
  const draft = await batch([...targets]);
  await app((tx) => removeBuiltInPermissionForTest(tx, "manager", "menu.manage"));
  for (const { kind, id } of targets) {
    const query = "?language=en&target=" + kind + ":" + id;
    const result = await page(query);
    expect(result.rows).toMatchObject([{ kind, id }]);
    expect(result.kinds).not.toContain("product");
    const cells = new URLSearchParams({ cell: JSON.stringify([kind, id, "en", "name"]) });
    const response = await send("GET", undefined, managerCookie, path + "/cells?" + cells);
    expect(await response.json()).toMatchObject({ cells: [{ kind, id }] });
  }
  for (const kind of TRANSLATION_GAP_KINDS) {
    if (kind === "course" || kind === "adjustment_reason") continue;
    const target = `&target=${kind}:other`;
    const cell = new URLSearchParams({ cell: JSON.stringify([kind, "other", "en", "name"]) });
    const course = new URLSearchParams({ cell: JSON.stringify(["course", "first", "en", "name"]) });
    for (const suffix of [
      "?language=en" + target,
      "?language=en&target=course:first" + target,
      "/cells?" + cell,
      `/cells?${course}&${cell}`,
    ])
      await error(
        await send("GET", undefined, managerCookie, path + suffix),
        403,
        "authorization.not_permitted",
      );
  }
  await error(await send("GET"), 403, "authorization.not_permitted");
  await error(await send("PUT", draft), 403, "authorization.not_permitted");
});

it("saves only the reason's translations and refuses a mixed batch after adjustment access is removed", async () => {
  const { product } = await fixture();
  await suite.db.insert(adjustmentReasons).values({
    id: "broken-plate",
    name: "Broken plate",
    names: { es: "Plate on floor" },
    kind: "void",
    actions: ["cancel"],
    position: 0,
  });
  const reason = { kind: "adjustment_reason", id: "broken-plate" } as const;
  const [original] = await suite.db.select().from(adjustmentReasons);
  const input = await batch([reason]);
  expect((await send("PUT", input)).status).toBe(200);
  expect(await suite.db.select().from(adjustmentReasons)).toEqual([
    { ...original, names: { es: "Plate on floor", en: "CLIENT English adjustment_reason" } },
  ]);
  const mixed = await batch([{ kind: "product", id: product }, reason]);
  mixed.edits[1]!.text = "Changed reason";
  const full = await missingCounts();
  await app((tx) => removeBuiltInPermissionForTest(tx, "manager", "adjustment.manage"));
  expect(await missingCounts()).toEqual(
    full.map(({ language, count }) => ({ language, count: count - Number(language === "ca") })),
  );
  expect((await page("?missing=all")).rows.some(({ kind }) => kind === reason.kind)).toBe(false);
  const direct = new URLSearchParams({ language: "en", target: `${reason.kind}:${reason.id}` });
  await error(
    await send("GET", undefined, managerCookie, `${path}?${direct}`),
    403,
    "authorization.not_permitted",
  );
  const cells = new URLSearchParams({
    cell: JSON.stringify([reason.kind, reason.id, "en", "name"]),
  });
  await error(
    await send("GET", undefined, managerCookie, `${path}/cells?${cells}`),
    403,
    "authorization.not_permitted",
  );
  await error(await send("PUT", mixed), 403, "authorization.not_permitted");
  await error(
    await send("PUT", {
      edits: [
        { ...mixed.edits[1]!, text: "CLIENT English adjustment_reason", suggestionId: "reason" },
      ],
    }),
    403,
    "authorization.not_permitted",
  );
  const [unchanged] = await suite.db.select().from(products).where(eq(products.id, product));
  expect(unchanged!.customerName).toEqual({ es: "CLIENT ES bread" });
});

async function fixture() {
  await seedTaxpayer(suite.db);
  return app(async (tx) => {
    await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "ca", "en"] });
    const menu = await createMenu(tx, {
      name: "STAFF Lunch",
      names: { es: "CLIENT Lunch" },
    });
    const child = await createMenu(tx, {
      name: "STAFF Drinks",
      names: { es: "CLIENT ES drinks" },
    });
    const roots = await storedMenuParts(tx);
    const root = roots.find((row) => row.menuId === menu.id)!.rootSectionId;
    const childRoot = roots.find((row) => row.menuId === child.id)!.rootSectionId;
    const product = await createProduct(tx, {
      categoryId: null,
      unitId: null,
      name: "STAFF Bread",
      kitchenName: "KITCHEN Bread",
      customerName: { es: "CLIENT ES bread" },
      unitPrice: "3.00",
    });
    const [variant] = await setProductVariants(
      tx,
      product.id,
      [
        {
          name: "STAFF Small",
          kitchenName: "KITCHEN Small",
          customerName: { es: "CLIENT ES small" },
          unitPrice: "2.00",
          image: null,
          available: true,
        },
      ],
      "es",
    );
    const [list] = await tx
      .insert(optionLists)
      .values({
        name: "STAFF Doneness",
        kitchenName: "KITCHEN Doneness",
        customerName: { es: "CLIENT Cooking" },
      })
      .returning();
    const [label] = await tx
      .insert(optionLabels)
      .values({
        listId: list!.id,
        name: "STAFF Rare",
        kitchenName: "KITCHEN Rare",
        customerName: { es: "CLIENT Rare" },
        available: false,
      })
      .returning();
    const [extra] = await tx
      .insert(extraLists)
      .values({
        name: "STAFF Sides",
        kitchenName: "KITCHEN Sides",
        customerName: { es: "CLIENT ES side" },
      })
      .returning();
    const member = await addMember(tx, root, { kind: "section", sectionId: childRoot });
    await saveFolder(tx, menu.id, member.id, {
      showAsFolder: false,
      overrides: { names: { ca: "CLIENT CA drinks" }, color: "teal", image: null },
    });
    const [section] = await tx
      .insert(sections)
      .values({ internalName: "STAFF Mains", names: { es: "CLIENT Dishes" }, ownerMenuId: menu.id })
      .returning();
    const [unit] = await tx
      .insert(units)
      .values({
        staffName: "Staff unit",
        staffAbbreviation: "su",
        name: { es: "CLIENT Portion" },
        abbreviation: { es: "ptn" },
        precision: 2,
      })
      .returning();
    return {
      product: product!.id,
      variant: variant!.id,
      option_list: list!.id,
      option_label: label!.id,
      extra_list: extra!.id,
      menu: root,
      section: section!.id,
      included_menu: member.id,
      unit: unit!.id,
      menuId: menu.id,
      childMenuId: child.id,
      childRoot,
    };
  });
}

describe("saving a form after undoing a waiting translation", () => {
  async function undo(kind: TranslationTarget["kind"], id: string) {
    const {
      edits: [edit],
    } = await batch([{ kind, id }]);
    const [offer] = await suite.db
      .insert(contentSuggestions)
      .values({
        kind,
        itemId: id,
        language: "en",
        expected: edit!.expected,
        text: "Suggestion",
      })
      .returning();
    return { ...edit!, text: null, suggestionId: offer!.id };
  }

  it("clears the course suggestion even when the name stays blank", async () => {
    mountManagementCourseRoutes(
      http,
      {
        db: suite.db,
        cfg: { nodeId: "box" },
        secureCookies: false,
        rpId: "localhost",
        origin: "http://localhost",
        credentialKeyRing: TOTP_KEY_RING,
      },
      () => {},
    );
    const id = crypto.randomUUID();
    const customerNames = { es: "First" };
    await suite.db.insert(kitchenCourses).values({ id, name: "Staff course", customerNames });
    const reviewedNames = { edits: [await undo("course", id)] };
    const url = "/management-api/courses/" + id;
    const missing = await send("PATCH", { reviewedNames }, managerCookie, url);
    await error(missing, 400, "content.translation_invalid");
    const saved = await send("PATCH", { customerNames, reviewedNames }, managerCookie, url);
    expect(saved.status).toBe(204);
    expect(await suite.db.select().from(contentSuggestions)).toEqual([]);
  });

  it.each(["menu", "set_menu"] as const)("clears the %s root suggestion", async (kind) => {
    const names = { es: "Lunch" };
    const menu = await app((tx) =>
      createMenu(tx, {
        name: "Staff lunch",
        names,
        kind,
        ...(kind === "set_menu" ? { setPrice: "14.00" } : {}),
      }),
    );
    const root = (await app((tx) => storedMenuParts(tx))).find((row) => row.menuId === menu.id)!;
    const reviewedNames = { edits: [await undo(kind, root.rootSectionId)] };
    expect(
      (
        await send(
          "PATCH",
          { names, reviewedNames },
          managerCookie,
          "/management-api/menus/" + menu.id,
        )
      ).status,
    ).toBe(204);
    expect(await suite.db.select().from(contentSuggestions)).toEqual([]);
  });

  it("clears both the section and included folder suggestions on structure Save", async () => {
    const f = await fixture();
    const reviewedNames = {
      edits: [await undo("section", f.section), await undo("included_menu", f.included_menu)],
    };
    const rows = [
      {
        id: crypto.randomUUID(),
        kind: "section",
        sectionId: f.section,
        internalName: "STAFF Mains",
        names: { es: "CLIENT Dishes" },
        image: null,
        color: null,
        rows: [],
      },
      {
        id: f.included_menu,
        kind: "include",
        menuId: f.childMenuId,
        folder: { showAsFolder: true, overrides: { names: { ca: "CLIENT CA drinks" } } },
      },
    ];
    expect(
      (
        await send(
          "PUT",
          { rows, prices: [], reviewedNames },
          managerCookie,
          "/management-api/menus/" + f.menuId + "/structure",
        )
      ).status,
    ).toBe(200);
    expect(await suite.db.select().from(contentSuggestions)).toEqual([]);
  });
});

it("hides course names from menu-only readers and refuses a mixed save after venue access is removed", async () => {
  const { product } = await fixture();
  await suite.db.insert(kitchenCourses).values({ id: "first", name: "STAFF First course" });
  const draft = await batch([
    { kind: "product", id: product },
    { kind: "course", id: "first" },
  ]);
  const full = await missingCounts();
  const [before] = await suite.db.select().from(products).where(eq(products.id, product));
  await app((tx) => removeBuiltInPermissionForTest(tx, "manager", "venue.configure"));

  expect(await missingCounts()).toEqual(
    full.map(({ language, count }) => ({ language, count: count - 1 })),
  );
  await error(
    await send("GET", undefined, managerCookie, path + "?language=en&missing=all&kind=course"),
    403,
    "authorization.not_permitted",
  );
  const menuOnly = await page("?missing=all");
  expect(menuOnly.rows.some(({ kind }) => kind === "course")).toBe(false);
  await error(
    await send("GET", undefined, managerCookie, path + "?language=en&target=course:first"),
    403,
    "authorization.not_permitted",
  );
  const cells = new URLSearchParams({ cell: JSON.stringify(["course", "first", "en", "name"]) });
  await error(
    await send("GET", undefined, managerCookie, path + "/cells?" + cells),
    403,
    "authorization.not_permitted",
  );
  await error(await send("PUT", draft), 403, "authorization.not_permitted");
  expect(await suite.db.select().from(products).where(eq(products.id, product))).toEqual([before]);
});

describe("inline translation routes", () => {
  it("a manager saves nine own target ids and retries without changing other columns", async () => {
    const ids = await fixture();
    const refs = kinds.map((kind) => ({ kind, id: ids[kind] }));
    const input = await batch(refs);
    const before = (await suite.db.execute(sql`select * from products order by id`)).rows;
    const result = await send("PUT", input);
    expect(result.status).toBe(200);
    const saved = (await result.json()) as { saved: TranslationTarget[] };
    expect(
      saved.saved.map((r) => ({
        kind: r.kind,
        id: r.id,
        language: r.language,
        field: r.field,
        text: r.text,
      })),
    ).toEqual(
      refs.map((r) => ({ ...r, language: "en", field: "name", text: `CLIENT English ${r.kind}` })),
    );
    expect(
      (
        await page("?" + new URLSearchParams(refs.map((r) => ["target", `${r.kind}:${r.id}`])))
      ).rows.flatMap((row) => row.cells.filter((cell) => cell.field === "name")),
    ).toEqual(saved.saved);
    const after = (await suite.db.execute(sql`select * from products order by id`)).rows;
    expect(
      after.map((r) =>
        Object.fromEntries(Object.entries(r).filter(([key]) => key !== "customer_name")),
      ),
    ).toEqual(
      before.map((r) =>
        Object.fromEntries(Object.entries(r).filter(([key]) => key !== "customer_name")),
      ),
    );
    expect((await send("PUT", input)).status).toBe(200);
    expect((await suite.db.execute(sql`select * from products order by id`)).rows).toEqual(after);
    expect(result.headers.get("x-waitron-menu-revision")).not.toBeNull();
  });
  it("a conflicting target refuses a mixed batch without saving any other target", async () => {
    const ids = await fixture();
    const input = await batch(kinds.map((kind) => ({ kind, id: ids[kind] })));
    await suite.db
      .update(products)
      .set({ customerName: { es: "CLIENT ES bread", en: "Other person's name" } })
      .where(eq(products.id, ids.product));
    const response = await send("PUT", input);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "content.translation_stale",
        params: { kind: "product", id: ids.product, language: "en", field: "name" },
      },
    });
    expect(
      (await page("?target=unit:" + ids.unit)).rows[0]!.cells.find((cell) => cell.field === "name")!
        .text,
    ).toBeNull();
  });
  it("preserves the domain cause and the refused target/field/language", async () => {
    const ids = await fixture();
    await suite.db
      .update(products)
      .set({ customerName: { es: "CLIENT ES bread", "!!": "Invalid key" } })
      .where(eq(products.id, ids.product));
    const input = await batch([{ kind: "product", id: ids.product }]);
    const response = await send("PUT", input);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: {
        code: "content.translation_refused",
        params: {
          causeCode: "content.translation_invalid",
          causeParams: {},
          kind: "product",
          id: ids.product,
          field: "name",
          language: "en",
        },
      },
    });
    await suite.db
      .update(products)
      .set({ customerName: { es: "CLIENT ES bread" } })
      .where(eq(products.id, ids.product));
    expect((await send("PUT", input)).status).toBe(200);
  });
  it.each(["GET", "PUT"] as const)("%s requires a live manager", async (method) => {
    const refs = await many(1);
    const input = await batch(refs);
    await error(await send(method, input, null), 401, "management_session.required");
    await error(await send(method, input, staffCookie), 403, "authorization.not_permitted");
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: "2000-01-01T00:00:00.000Z" })
      .where(eq(dashboardSessions.personId, managerId));
    await error(await send(method, input), 401, "management_session.expired");
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: new Date().toISOString() })
      .where(eq(dashboardSessions.personId, managerId));
    expect((await send(method, method === "PUT" ? input : undefined)).status).toBe(200);
  });
  it.each(["role", "session"] as const)(
    "rechecks %s after body upload inside the write transaction",
    async (change) => {
      const refs = await many(1);
      const input = await batch(refs);
      const raw = JSON.stringify(input);
      const stream = new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            if (change === "role") await setBuiltInRoleForTest(suite.db, managerId, "staff");
            else
              await suite.db
                .update(dashboardSessions)
                .set({ endedAt: new Date().toISOString() })
                .where(eq(dashboardSessions.personId, managerId));
            controller.enqueue(new TextEncoder().encode(raw));
            controller.close();
          },
        },
        { highWaterMark: 0 },
      );
      const req = new Request("http://localhost" + path, {
        method: "PUT",
        headers: { origin: "http://localhost", cookie: managerCookie },
        body: stream,
        duplex: "half",
      } as RequestInit);
      await error(
        await http.request(req),
        change === "role" ? 403 : 401,
        change === "role" ? "authorization.not_permitted" : "management_session.required",
      );
      expect((await suite.db.select().from(units))[0]!.name).toEqual({ es: "Unit 0" });
    },
  );
  it.each(["role", "session"] as const)(
    "GET checks %s after an earlier queued write commits",
    async (change) => {
      let signalStarted!: () => void;
      let releaseWriter!: () => void;
      const started = new Promise<void>((resolve) => {
        signalStarted = resolve;
      });
      const release = new Promise<void>((resolve) => {
        releaseWriter = resolve;
      });
      const earlier = app(async (tx) => {
        signalStarted();
        await release;
        if (change === "role") await setBuiltInRoleForTest(tx, managerId, "staff");
        else
          await tx
            .update(dashboardSessions)
            .set({ endedAt: new Date().toISOString() })
            .where(eq(dashboardSessions.personId, managerId));
      });
      await started;
      const request = send("GET");
      releaseWriter();
      await earlier;
      await error(
        await request,
        change === "role" ? 403 : 401,
        change === "role" ? "authorization.not_permitted" : "management_session.required",
      );
    },
  );
  it("accepts exactly 262144 bytes delivered in chunks without Content-Length", async () => {
    const input = await batch(await many(1));
    const json = JSON.stringify(input);
    const bytes = new TextEncoder().encode(json + " ".repeat(262144 - Buffer.byteLength(json)));
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let start = 0; start < bytes.length; start += 137)
          c.enqueue(bytes.slice(start, start + 137));
        c.close();
      },
    });
    const req = new Request("http://localhost" + path, {
      method: "PUT",
      headers: { origin: "http://localhost", cookie: managerCookie },
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect((await http.request(req)).status).toBe(200);
    expect((await suite.db.select().from(units))[0]!.name).toEqual({
      es: "Unit 0",
      en: "CLIENT English unit",
    });
  });
  it("refuses a missing body and an interrupted upload", async () => {
    await error(await send("PUT"), 400, "content.translation_batch_invalid");
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.error(new Error("Interrupted upload"));
      },
    });
    const req = new Request("http://localhost" + path, {
      method: "PUT",
      headers: { origin: "http://localhost", cookie: managerCookie },
      body: stream,
      duplex: "half",
    } as RequestInit);
    await error(await http.request(req), 400, "content.translation_batch_invalid");
  });
  it("uses a valid cursor to fetch the next ordered page without repeats", async () => {
    const refs = await many(51);
    const first = await page();
    expect(first.rows).toHaveLength(50);
    expect(first.next).not.toBeNull();
    const second = await page("?after=" + encodeURIComponent(first.next!));
    expect(second.rows).toHaveLength(1);
    expect(second.next).toBeNull();
    expect(new Set([...first.rows, ...second.rows].map((r) => r.id))).toEqual(
      new Set(refs.map((r) => r.id)),
    );
  });
  it("GET accepts 50 distinct explicit targets and refuses 51", async () => {
    const refs = await many(51);
    expect(
      (
        await page(
          "?" + new URLSearchParams(refs.slice(0, 50).map((r) => ["target", `unit:${r.id}`])),
        )
      ).rows,
    ).toHaveLength(50);
    await error(
      await send(
        "GET",
        undefined,
        managerCookie,
        path + "?language=en&" + new URLSearchParams(refs.map((r) => ["target", `unit:${r.id}`])),
      ),
      400,
      "content.translation_invalid",
    );
  });
  it("PUT saves 100 distinct targets and refuses 101 atomically", async () => {
    const refs = await many(101);
    const input = await batch(refs);
    await error(await send("PUT", input), 400, "content.translation_batch_invalid");
    expect((await suite.db.select().from(units)).every((r) => r.name.en === undefined)).toBe(true);
    input.edits.pop();
    expect((await send("PUT", input)).status).toBe(200);
    expect((await suite.db.select().from(units)).filter((r) => r.name.en)).toHaveLength(100);
  });
  it.each(["name", "abbreviation"] as const)(
    "%s uses UTF-8 bytes at the 4096/4097 limit",
    async (field) => {
      const refs = await many(1);

      const input = await batch(refs);
      if (field === "abbreviation") {
        const cellResponse = await send(
          "GET",
          undefined,
          managerCookie,
          path +
            "/cells?cell=" +
            encodeURIComponent(JSON.stringify(["unit", refs[0]!.id, "en", "abbreviation"])),
        );
        expect(cellResponse.status).toBe(200);
        const { cells } = (await cellResponse.json()) as { cells: TranslationTarget[] };
        input.edits[0] = {
          kind: "unit",
          id: refs[0]!.id,
          language: "en",
          field: "abbreviation",
          expected: cells[0]!.expected,
          text: "Unused",
        };
      }
      input.edits[0]!.text = "é".repeat(2048);
      const tooLong = structuredClone(input);
      tooLong.edits[0]!.text += "x";
      await error(await send("PUT", tooLong), 400, "content.translation_batch_invalid");
      expect((await send("PUT", input)).status).toBe(200);
    },
  );
  it.each([undefined, "1", "999999"])(
    "counts 262144/262145 actual bytes regardless of Content-Length %s",
    async (length) => {
      const input = await batch(await many(1));
      const json = JSON.stringify(input);
      async function raw(bytes: number) {
        const body = json + " ".repeat(bytes - Buffer.byteLength(json));
        return http.request(path, {
          method: "PUT",
          headers: {
            origin: "http://localhost",
            cookie: managerCookie,
            ...(length ? { "content-length": length } : {}),
          },
          body,
        });
      }
      expect((await raw(262144)).status).toBe(200);
      await error(await raw(262145), 400, "content.translation_batch_invalid");
    },
  );
  it("bounds streamed chunks and cancels after an oversized chunk", async () => {
    const input = await batch(await many(1));
    const json = JSON.stringify(input);
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(json));
        c.enqueue(new Uint8Array(262145).fill(32));
      },
      cancel() {
        cancelled = true;
      },
    });
    const req = new Request("http://localhost" + path, {
      method: "PUT",
      headers: { origin: "http://localhost", cookie: managerCookie, "content-length": "1" },
      body: stream,
      duplex: "half",
    } as RequestInit);
    await error(await http.request(req), 400, "content.translation_batch_invalid");
    expect(cancelled).toBe(true);
    expect((await suite.db.select().from(units))[0]!.name).toEqual({ es: "Unit 0" });
  });
  it.each([
    "?unknown=1",
    "?after=null",
    "?after={}",
    "?after=oops",
    "?after=" + encodeURIComponent('{"kind":"unit","id":"x","extra":true}'),
    "?target=unknown:x",
    "?target=unit",
    "?target=unit",
    "?target=unit:",
    "?target=unit:x&target=unit:x",
    "?target=unit:x&after=oops",
    "?after=oops&after=oops",
  ])("rejects malformed GET query %s", async (query) => {
    await error(
      await send("GET", undefined, managerCookie, path + "?language=en&" + query.slice(1)),
      400,
      "content.translation_invalid",
    );
  });
  it.each(["!!", "es-ES", "fr"])(
    "refuses invalid/noncanonical/disabled language %s",
    async (language) => {
      const refs = await many(1);
      const input = await batch(refs);
      await error(
        await send(
          "GET",
          undefined,
          managerCookie,
          path + "?language=" + encodeURIComponent(language) + "&missing=any",
        ),
        400,
        "content.translation_invalid",
      );
      input.edits[0]!.language = language;
      await error(await send("PUT", input), 400, "content.translation_batch_invalid");
    },
  );
  it.each([null, [], {}, { edits: [] }, { edits: null }, { edits: [null] }])(
    "refuses malformed batch %j",
    async (body) => {
      await error(await send("PUT", body), 400, "content.translation_batch_invalid");
    },
  );
  it.each(["unknown", "null", "kind", "duplicate", "token", "textMissing", "companionNull"])(
    "refuses malformed edits: %s",
    async (fault) => {
      const input = await batch(await many(1));
      const edit = input.edits[0]!;
      const bad: unknown =
        fault === "unknown"
          ? { ...input, extra: true }
          : fault === "null"
            ? { edits: [{ ...edit, extra: true }] }
            : fault === "kind"
              ? { edits: [{ ...edit, kind: "toString" }] }
              : fault === "duplicate"
                ? { edits: [edit, edit] }
                : fault === "token"
                  ? { edits: [{ ...edit, expected: "null" }] }
                  : fault === "textMissing"
                    ? {
                        edits: [
                          Object.fromEntries(
                            Object.entries(edit).filter(([key]) => key !== "text"),
                          ),
                        ],
                      }
                    : { edits: [{ ...edit, defaultText: null }] };
      await error(await send("PUT", bad), 400, "content.translation_batch_invalid");
    },
  );
  it("refuses deleted targets without recreating them", async () => {
    const refs = await many(1);
    const input = await batch(refs);
    await suite.db.delete(units);
    const response = await send("PUT", input);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "content.translation_unavailable",
        params: { ...refs[0], language: "en", field: "name" },
      },
    });
    expect(await suite.db.select().from(units)).toEqual([]);
  });
  it.each(["", "{", "null", "[]"])("refuses non-object JSON %s", async (body) => {
    await error(
      await http.request(path, {
        method: "PUT",
        headers: { origin: "http://localhost", cookie: managerCookie },
        body,
      }),
      400,
      "content.translation_batch_invalid",
    );
  });
});

it("an archived product and variant accept explicit translation fixes through HTTP without unrelated writes", async () => {
  const ids = await fixture();
  await app(async (tx) => {
    await tx.update(products).set({ active: false }).where(eq(products.id, ids.product));
    await tx.update(products).set({ active: false }).where(eq(products.id, ids.variant));
  });
  const before = await suite.db.select().from(products).orderBy(products.id);
  const refs = [
    { kind: "product" as const, id: ids.product },
    { kind: "variant" as const, id: ids.variant },
  ];
  const named = await page(
    "?" + new URLSearchParams(refs.map((ref) => ["target", `${ref.kind}:${ref.id}`])),
  );
  expect(
    named.rows.map((row) => [
      row.kind,
      row.id,
      row.cells[0]!.eligible,
      row.cells[0]!.unavailableReason,
    ]),
  ).toEqual([
    ["product", ids.product, true, null],
    ["variant", ids.variant, true, null],
  ]);
  const response = await send("PUT", await batch(refs));
  expect(response.status).toBe(200);
  const output = (await response.json()) as { saved: TranslationTarget[] };
  expect(output.saved.map((row) => [row.kind, row.id, row.text])).toEqual([
    ["product", ids.product, "CLIENT English product"],
    ["variant", ids.variant, "CLIENT English variant"],
  ]);
  const after = await suite.db.select().from(products).orderBy(products.id);
  expect(after).toEqual(
    before.map((row) => {
      const kind = refs.find((ref) => ref.id === row.id)?.kind;
      return kind
        ? { ...row, customerName: { ...row.customerName, en: `CLIENT English ${kind}` } }
        : row;
    }),
  );
  expect((await page()).rows.map((row) => row.id)).not.toContain(ids.product);
  expect((await page()).rows.map((row) => row.id)).not.toContain(ids.variant);
});

describe("bounded multilingual translation HTTP contract", () => {
  const cellsUrl = (cells: readonly unknown[]) =>
    path + "/cells?" + new URLSearchParams(cells.map((cell) => ["cell", JSON.stringify(cell)]));
  it("saves and clears one regional name without replacing its base or other regional names", async () => {
    const { product: id } = await fixture();
    const names = { ca: "Bread", en: "Roll", "en-US": "Bun" };
    await app(async (tx) => {
      await writeContentLanguages(tx, {
        defaultLanguage: "ca",
        languages: ["ca", "es", "en", "en-GB", "en-US"],
      });
      await tx.update(products).set({ customerName: names }).where(eq(products.id, id));
    });
    const query = `?language=en-GB&target=product:${id}`;
    const [row] = (await page(query)).rows;
    const [cell] = row!.cells;
    expect(cell).toMatchObject({ language: "en-GB", text: null, eligible: true });
    const edit = {
      kind: "product",
      id,
      language: "en-GB",
      field: "name",
      expected: cell!.expected,
      text: "Bap",
    };
    const write = { edits: [edit] };
    expect((await send("PUT", write)).status).toBe(200);
    expect((await send("PUT", write)).status).toBe(200);
    const read = await send(
      "GET",
      undefined,
      managerCookie,
      cellsUrl([["product", id, "en-GB", "name"]]),
    );
    expect(read.status).toBe(200);
    const [saved] = ((await read.json()) as { cells: TranslationTarget[] }).cells;
    expect(saved!.text).toBe("Bap");
    const stored = () =>
      suite.db.select({ names: products.customerName }).from(products).where(eq(products.id, id));
    expect(await stored()).toEqual([{ names: { ...names, "en-GB": "Bap" } }]);
    expect(
      (await send("PUT", { edits: [{ ...edit, expected: saved!.expected, text: null }] })).status,
    ).toBe(200);
    expect(await stored()).toEqual([{ names }]);
    for (const language of ["en-gb", "en-AU"]) {
      await error(
        await send("GET", undefined, managerCookie, `${path}?language=${language}&missing=all`),
        400,
        "content.translation_invalid",
      );
    }
    await error(
      await send(
        "GET",
        undefined,
        managerCookie,
        `${path}?language=en-GB&missing=language&missingLanguage=en-GB`,
      ),
      400,
      "content.translation_invalid",
    );
    await suite.db
      .update(products)
      .set({ customerName: { ...names, es: "Bread" } })
      .where(eq(products.id, id));
    expect(
      (await page("?language=en-GB&kind=product&missing=any")).rows.map((item) => item.id),
    ).not.toContain(id);
  });
  it.each([false, true])(
    "saves and clears a regional photo name with base name present: %s",
    async (hasBaseName) => {
      const names = { es: "Sweet", ...(hasBaseName ? { en: "Dessert" } : {}) };
      const prepared = await samplePreparedImage({ width: 21 });
      const { image } = await app(async (tx) => {
        await writeContentLanguages(tx, {
          defaultLanguage: "es",
          languages: ["es", "en", "en-GB", "ca"],
        });
        return uploadImage(tx, {
          image: prepared,
          originalFilename: "dessert.png",
          names,
        });
      });
      const query = `?language=en-GB&target=image:${image.id}`;
      const cell = async () => (await page(query)).rows[0]!.cells[0]!;
      const edit = { kind: "image", id: image.id, language: "en-GB", field: "name" };
      const save = async (expected: string, text: string | null) =>
        expect((await send("PUT", { edits: [{ ...edit, expected, text }] })).status).toBe(200);
      const storedNames = async () => (await app((tx) => readImage(tx, image.id))).names;
      const blank = await cell();
      expect(blank).toMatchObject({ text: null, eligible: true });
      await save(blank.expected, "Pudding");
      const saved = await cell();
      expect(saved.text).toBe("Pudding");
      expect(await storedNames()).toEqual({ ...names, "en-GB": "Pudding" });
      await save(saved.expected, null);
      expect(await storedNames()).toEqual(names);
    },
  );
  it("reads both fields across languages without substituting their distinct staff fallbacks", async () => {
    const [unit] = await many(1);
    const result = await page("?language=en&language=es&target=unit:" + unit!.id);
    expect(result.config).toEqual({ defaultLanguage: "es", languages: ["es", "en", "ca"] });
    expect(result.required).toEqual(["ca", "es"]);
    expect(result.configuration).toBe(
      JSON.stringify({
        defaultLanguage: "es",
        languages: ["ca", "en", "es"],
        required: ["ca", "es"],
      }),
    );
    expect(
      result.rows[0]!.cells.map((cell) => [
        cell.language,
        cell.field,
        cell.text,
        cell.staffText,
        cell.eligible,
      ]),
    ).toEqual([
      ["en", "name", null, "Staff unit", true],
      ["en", "abbreviation", null, "su", true],
      ["es", "name", "Unit 0", "Staff unit", true],
      ["es", "abbreviation", "u0", "su", true],
    ]);
  });
  it("saves a name and Undo together, keeping a replacement on retry", async () => {
    const [unit] = await many(1);
    const {
      edits: [name],
    } = await batch([unit!]);
    const offered = {
      kind: "unit" as const,
      itemId: unit!.id,
      language: "en",
      text: "Portion",
      expected: name!.expected,
    };
    await suite.db.insert(contentSuggestions).values({ ...offered, id: "first" });
    const response = await send(
      "GET",
      undefined,
      managerCookie,
      cellsUrl([["unit", unit!.id, "ca", "name"]]),
    );
    const {
      cells: [other],
    } = (await response.json()) as { cells: TranslationTarget[] };
    const input = {
      edits: [
        { ...name!, text: null, suggestionId: "first" },
        { ...name!, language: "ca", expected: other!.expected, text: "Serving" },
      ],
    };
    for (const suggestionId of [" ", 42, "£".repeat(131072)]) {
      await error(
        await send("PUT", { edits: [{ ...input.edits[0], suggestionId }] }),
        400,
        "content.translation_batch_invalid",
      );
    }
    const saved = await send("PUT", input);
    expect(saved.status).toBe(200);
    expect(await suite.db.select().from(contentSuggestions)).toEqual([]);
    expect(await suite.db.select().from(units)).toMatchObject([
      { name: { es: "Unit 0", ca: "Serving" } },
    ]);
    await suite.db.insert(contentSuggestions).values({ ...offered, id: "next" });
    expect(await (await send("PUT", input)).json()).toEqual(await saved.json());
    expect(await suite.db.select().from(contentSuggestions)).toMatchObject([{ id: "next" }]);
  });

  it("one PUT replaces multiple languages and unit fields and can retry its exact submitted body", async () => {
    const [unit] = await many(1);
    const response = await send(
      "GET",
      undefined,
      managerCookie,
      cellsUrl([
        ["unit", unit!.id, "es", "name"],
        ["unit", unit!.id, "en", "name"],
        ["unit", unit!.id, "en", "abbreviation"],
      ]),
    );
    expect(response.status).toBe(200);
    const { cells } = (await response.json()) as { cells: TranslationTarget[] };
    const input = {
      edits: cells.map(({ kind, id, language, field, expected }) => ({
        kind,
        id,
        language,
        field,
        expected,
        text: language === "es" ? null : field === "name" ? "CLIENT portion" : "portion",
      })),
    };
    const saved = await send("PUT", input);
    expect(saved.status).toBe(200);
    const first = (await saved.json()) as { saved: TranslationTarget[] };
    expect(first.saved.map((cell) => [cell.language, cell.field, cell.text])).toEqual([
      ["es", "name", null],
      ["en", "name", "CLIENT portion"],
      ["en", "abbreviation", "portion"],
    ]);
    const retried = await send("PUT", input);
    expect(retried.status).toBe(200);
    expect(await retried.json()).toEqual(first);
    const [row] = await suite.db.select().from(units);
    expect(row).toMatchObject({
      name: { en: "CLIENT portion" },
      abbreviation: { es: "u0", en: "portion" },
      staffName: "Staff unit",
      staffAbbreviation: "su",
      precision: 2,
    });
  });
  it("reads 100 distinct cells and refuses the 101st and duplicate cells", async () => {
    const refs = await many(51);
    const cells = refs.flatMap((ref) => [
      [ref.kind, ref.id, "en", "name"],
      [ref.kind, ref.id, "en", "abbreviation"],
    ]);
    const accepted = await send("GET", undefined, managerCookie, cellsUrl(cells.slice(0, 100)));
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as { cells: TranslationTarget[] }).cells).toHaveLength(100);
    for (const invalid of [cells.slice(0, 101), [cells[0], cells[0]]])
      await error(
        await send("GET", undefined, managerCookie, cellsUrl(invalid)),
        400,
        "content.translation_invalid",
      );
  });
  it.each([
    "",
    "?cell=null",
    "?cell={}",
    "?cell=[]",
    "?cell=oops",
    "?cell=" + encodeURIComponent('["unit","id","en","name","extra"]'),
    "?cell=" + encodeURIComponent('["product","id","en","abbreviation"]'),
    "?cell=" + encodeURIComponent('["unit","id","es-es","name"]'),
    "?language=en",
    "?unknown=1",
  ])("rejects malformed cell query %s", async (query) => {
    await error(
      await send("GET", undefined, managerCookie, path + "/cells" + query),
      400,
      "content.translation_invalid",
    );
  });
  it("retains disabled and missing cells explicitly, and refuses saving the disabled field with its exact identity", async () => {
    const [unit] = await many(1);
    const uri = cellsUrl([
      ["unit", unit!.id, "en", "abbreviation"],
      ["unit", "removed", "en", "name"],
    ]);
    const before = await send(
      "GET",
      undefined,
      managerCookie,
      cellsUrl([["unit", unit!.id, "en", "abbreviation"]]),
    );
    expect(before.status).toBe(200);
    const cell = ((await before.json()) as { cells: TranslationTarget[] }).cells[0]!;
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "ca"] }),
    );
    const result = await send("GET", undefined, managerCookie, uri);
    expect(result.status).toBe(200);
    expect(
      ((await result.json()) as { cells: TranslationTarget[] }).cells.map((cell) => [
        cell.id,
        cell.eligible,
        cell.unavailableReason,
        cell.staffText,
      ]),
    ).toEqual([
      [unit!.id, false, "language_disabled", "su"],
      ["removed", false, "missing", null],
    ]);
    const refusal = await send("PUT", {
      edits: [
        {
          kind: cell.kind,
          id: cell.id,
          language: cell.language,
          field: cell.field,
          expected: cell.expected,
          text: "changed",
        },
      ],
    });
    expect(refusal.status).toBe(409);
    expect(await refusal.json()).toEqual({
      error: {
        code: "content.translation_unavailable",
        params: { kind: "unit", id: unit!.id, language: "en", field: "abbreviation" },
      },
    });
    expect((await suite.db.select().from(units))[0]!.abbreviation).toEqual({ es: "u0" });
  });
  it.each([
    "?missing=unknown",
    "?missing=language",
    "?missing=any&missingLanguage=en",
    "?missing=language&missingLanguage=en&missingLanguage=en",
    "?missing=all&missing=any",
    "?missing=all&kind=unit&kind=product",
    "?missing=all&search=x&search=y",
    "?target=unit:x&missing=all",
    "?missing=all&waitingFixes=1",
    "?missing=any&waitingFixes=1",
    "?missing=all&waitingFixes=true",
    "?missing=all&waitingFixes=1&waitingFixes=1",
    "?language=en",
    "?language=es-ES",
    "?language=!!",
    "?missing=all&search=" + "x".repeat(201),
  ])("rejects invalid multilingual page query %s", async (query) => {
    await error(
      await send("GET", undefined, managerCookie, path + "?language=en&" + query.slice(1)),
      400,
      "content.translation_invalid",
    );
  });
  it("binds a cursor to configuration and its filters and projects independent missing-language filters", async () => {
    await many(51);
    const first = await page("?language=es&missing=language&missingLanguage=en&kind=unit");
    expect(first.rows).toHaveLength(50);
    expect(first.next).not.toBeNull();
    expect(first.rows[0]!.cells.every((cell) => cell.language === "es")).toBe(true);
    await error(
      await send(
        "GET",
        undefined,
        managerCookie,
        path + "?language=es&missing=all&kind=unit&after=" + encodeURIComponent(first.next!),
      ),
      400,
      "content.translation_invalid",
    );
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "ca", languages: ["es", "en", "ca"] }),
    );
    const changed = await send(
      "GET",
      undefined,
      managerCookie,
      path +
        "?language=es&missing=language&missingLanguage=en&kind=unit&after=" +
        encodeURIComponent(first.next!),
    );
    expect(changed.status).toBe(409);
    expect(await changed.json()).toEqual({
      error: { code: "content.translation_stale", params: { scope: "configuration" } },
    });
  });
  it.each(["https://waitron.local", "https://192.168.10.135"])(
    "saves from %s but refuses a different port",
    async (address) => {
      const body = JSON.stringify(await batch(await many(1)));
      const write = (origin: string) =>
        http.request(address + path, {
          method: "PUT",
          headers: { cookie: managerCookie, origin },
          body,
        });
      await error(await write(address + ":444"), 403, "management.origin_refused");
      expect((await suite.db.select().from(units))[0]!.name).toEqual({ es: "Unit 0" });
      expect((await write(address)).status).toBe(200);
      expect((await suite.db.select().from(units))[0]!.name).toEqual({
        es: "Unit 0",
        en: "CLIENT English unit",
      });
    },
  );
  it("accepts a tool without browser headers", async () => {
    const response = await http.request(path, {
      method: "PUT",
      headers: { cookie: managerCookie },
      body: JSON.stringify(await batch(await many(1))),
    });
    expect(response.status).toBe(200);
  });
  it("page/cell/count background GETs do not renew the management session, and a successful Save does", async () => {
    const [unit] = await many(1);
    const input = await batch([unit!]);
    const old = new Date(Date.now() - 60000).toISOString();
    await suite.db
      .update(dashboardSessions)
      .set({ lastSeenAt: old })
      .where(eq(dashboardSessions.personId, managerId));
    for (const route of [
      path + "?language=en&missing=any",
      cellsUrl([["unit", unit!.id, "en", "name"]]),
      "/management-api/content-translation-gaps",
    ]) {
      expect(
        (await http.request(route, { headers: { cookie: managerCookie, "x-waitron-live": "1" } }))
          .status,
      ).toBe(200);
      expect(
        (
          await suite.db
            .select()
            .from(dashboardSessions)
            .where(eq(dashboardSessions.personId, managerId))
        )[0]!.lastSeenAt,
      ).toBe(old);
    }
    expect((await send("PUT", input)).status).toBe(200);
    expect(
      (
        await suite.db
          .select()
          .from(dashboardSessions)
          .where(eq(dashboardSessions.personId, managerId))
      )[0]!.lastSeenAt,
    ).not.toBe(old);
  });
  it("returns only per-language gap counts and counts a unit once when both fields are absent", async () => {
    await many(1);
    const response = await send(
      "GET",
      undefined,
      managerCookie,
      "/management-api/content-translation-gaps",
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([
      { language: "es", count: 0 },
      { language: "en", count: 1 },
      { language: "ca", count: 1 },
    ]);
  });
  it("lists a venue's own unit for translation and none of Waitron's five", async () => {
    const [own] = await many(1);
    await suite.db.insert(units).values(
      HARDWARE_UNITS.map((hardwareUnit) => ({
        staffName: `Built-in ${hardwareUnit}`,
        staffAbbreviation: hardwareUnit,
        name: { es: `Built-in ${hardwareUnit}` },
        abbreviation: { es: hardwareUnit },
        precision: 3,
        hardwareUnit,
      })),
    );

    expect((await page("?language=ca")).rows.map(({ kind, id }) => ({ kind, id }))).toEqual([own]);
    expect(await missingCounts()).toEqual([
      { language: "es", count: 0 },
      { language: "en", count: 1 },
      { language: "ca", count: 1 },
    ]);
  });
  it("refuses a save that names a built-in unit, changing nothing", async () => {
    const refs = await many(2);
    const [own, builtIn] = refs;
    const input = await batch(refs);
    await suite.db.update(units).set({ hardwareUnit: "kg" }).where(eq(units.id, builtIn!.id));
    const before = await suite.db.select().from(units).orderBy(units.id);

    const response = await send("PUT", input);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: {
        code: "content.translation_unavailable",
        params: { ...builtIn, language: "en", field: "name" },
      },
    });
    expect(await suite.db.select().from(units).orderBy(units.id)).toEqual(before);

    const ownOnly = { edits: input.edits.filter(({ id }) => id === own!.id) };
    expect((await send("PUT", ownOnly)).status).toBe(200);
  });
  it.each(["GET", "PUT"] as const)("retires the single-language %s route", async (method) => {
    expect(
      (
        await send(
          method,
          method === "PUT" ? { edits: [] } : undefined,
          managerCookie,
          path + "/en",
        )
      ).status,
    ).toBe(404);
  });
});

it("uses the configured dashboard origin when a development proxy serves HTTP over a TLS upstream", async () => {
  const input = await batch(await many(1));
  const upstream = new Hono();
  upstream.use(
    "*",
    requireManagementChangeFromOwnPage(
      async (origin) => origin === "http://localhost:5191",
      () => {},
    ),
  );
  mountMenuApi(
    upstream,
    {
      clock: systemClock(),
      clockUnconfirmed: () => false,
      db: suite.db,
      venueLocale: "es-ES",
      contentLanguageRules: { required: ["es", "ca"], official: [] },
    },
    () => {},
  );
  const url = "https://localhost:5191/management-api/content-translations";
  const request = (origin: string) =>
    upstream.request(url, {
      method: "PUT",
      headers: { cookie: managerCookie, origin },
      body: JSON.stringify(input),
    });
  await error(await request("https://localhost:5192"), 403, "management.origin_refused");
  const accepted = await request("http://localhost:5191");
  expect(accepted.status).toBe(200);
  expect((await suite.db.select().from(units))[0]!.name).toEqual({
    es: "Unit 0",
    en: "CLIENT English unit",
  });
});
it("the retained-cell read requires a live menu manager", async () => {
  const route = path + "/cells?cell=" + encodeURIComponent('["unit","missing","en","name"]');
  await error(await send("GET", undefined, null, route), 401, "management_session.required");
  await error(await send("GET", undefined, staffCookie, route), 403, "authorization.not_permitted");
  expect((await send("GET", undefined, managerCookie, route)).status).toBe(200);
});

it("refuses an unknown cell parameter alongside an otherwise valid retained-cell read", async () => {
  const [unit] = await many(1);
  const uri =
    path + "/cells?cell=" + encodeURIComponent(JSON.stringify(["unit", unit!.id, "en", "name"]));
  expect((await send("GET", undefined, managerCookie, uri)).status).toBe(200);
  await error(
    await send("GET", undefined, managerCookie, uri + "&unknown=1"),
    400,
    "content.translation_invalid",
  );
});
it("projects eight languages and refuses nine without reducing the enabled language configuration", async () => {
  const languages = ["es", "en", "ca", "fr", "de", "it", "pt", "eu", "gl"];
  await app((tx) => writeContentLanguages(tx, { defaultLanguage: "es", languages }));
  const [unit] = await many(1);
  const uri = (codes: string[]) =>
    path +
    "?" +
    new URLSearchParams([
      ...codes.map((code) => ["language", code]),
      ["target", `unit:${unit!.id}`],
    ]);
  const response = await send("GET", undefined, managerCookie, uri(languages.slice(0, 8)));
  expect(response.status).toBe(200);
  const page = (await response.json()) as TranslationPage;
  expect(page.config.languages).toEqual(languages);
  expect(page.rows[0]!.cells.map(({ language, field }) => [language, field])).toEqual(
    languages.slice(0, 8).flatMap((language) => [
      [language, "name"],
      [language, "abbreviation"],
    ]),
  );
  await error(
    await send("GET", undefined, managerCookie, uri(languages)),
    400,
    "content.translation_invalid",
  );
});

it("uses the staff origin for remote translation saves and refuses another origin", async () => {
  const input = await batch(await many(1));
  const local = new Hono();
  local.use(
    "*",
    requireManagementChangeFromOwnPage(
      async (origin) => origin === "https://venue.test",
      () => {},
    ),
  );
  mountMenuApi(
    local,
    {
      clock: systemClock(),
      clockUnconfirmed: () => false,
      db: suite.db,
      venueLocale: "es-ES",
      contentLanguageRules: { required: ["es", "ca"], official: [] },
    },
    () => {},
  );
  const cookie = await outsideCookie(suite.db, managerId);
  const staff = createStaffApp(local, async () => "https://staff.example.test");
  const request = (origin: string) =>
    staff.request("https://staff.example.test/management-api/content-translations", {
      method: "PUT",
      headers: { cookie, origin },
      body: JSON.stringify(input),
    });
  await error(await request("https://attacker.test"), 403, "management.origin_refused");
  expect((await request("https://staff.example.test")).status).toBe(200);
  expect((await suite.db.select().from(units))[0]!.name).toEqual({
    es: "Unit 0",
    en: "CLIENT English unit",
  });
});

it.each([
  [null, 4, ["unit"]],
  ["Dessert", 201, ["unit", "es"]],
  ["Dessert", 200, ["unit", "ca", "es"]],
] as const)(
  "offers only image names that can save alongside other names (%s, %i)",
  async (main, size, offered) => {
    const prepared = await samplePreparedImage({ width: 21 });
    const { image } = await app((tx) =>
      uploadImage(tx, { image: prepared, names: { es: "Dessert" } }),
    );
    await suite.db
      .update(mediaImages)
      .set({ names: { en: "Cake" } })
      .where(eq(mediaImages.id, image.id));
    const [unit] = await many(1);
    const context = translationContextFor(translationSettings);
    const [item] = (await page("?language=en&target=unit:" + unit!.id)).rows;
    const [photo] = (await page("?language=ca&language=es&target=image:" + image.id)).rows;
    const rows = [
      item!.cells.find((c) => c.field === "name")!,
      ...photo!.cells.filter((c) => main || c.language !== "es"),
    ];
    await suite.db.insert(contentSuggestions).values(
      rows.map((cell) => ({
        kind: cell.kind,
        itemId: cell.id,
        language: cell.language,
        expected: suggestionEvidence(cell, "es"),
        text: cell.kind === "unit" ? "Piece" : cell.language === "ca" ? "x".repeat(size) : main!,
      })),
    );
    const { suggestions } = await app((tx) => listContentSuggestions(tx, {}, context));
    expect(suggestions).toHaveLength(rows.length);
    const edits = suggestions
      .filter((s) => s.offered)
      .map((s) => ({ ...s.cell!, expected: s.expected!, text: s.text! }));
    expect(edits.map((e) => (e.kind === "unit" ? "unit" : e.language)).sort()).toEqual(
      [...offered].sort(),
    );
    if (size === 200) {
      // Sort 999 deleted images before this one so a cut at 1,000 rows splits its two names.
      const missing = { kind: "image", language: "ca", expected: "{}", text: "Cake" } as const;
      const filler = Array.from({ length: 999 }, (_, i) => ({ ...missing, itemId: "!" + i }));
      await suite.db.insert(contentSuggestions).values(filler);
      const settings = await app((tx) => readTranslationEditorSettings(tx, context));
      const count = await countOfferedSuggestions(suite.db, settings, ["image"]);
      expect(count).toEqual({ waiting: 1, waitingByLanguage: { ca: 1, es: 1 } });
    }
    const response = await send("PUT", { edits });
    expect(response.ok, await response.text()).toBe(true);
    const [saved] = await suite.db.select().from(units).where(eq(units.id, unit!.id));
    expect(saved!.name.en).toBe("Piece");
  },
);

describe("ordered translation references", () => {
  const read = (query: string) =>
    send("GET", undefined, managerCookie, path + "/references?" + query);

  it("returns all matching items in order beyond a page, with only the permitted kinds", async () => {
    const languages = ["es", "en", "ca", "fr", "de", "it", "pt", "eu", "gl"];
    await app((tx) => writeContentLanguages(tx, { defaultLanguage: "es", languages }));
    const refs = await many(51);
    await suite.db.insert(kitchenCourses).values({ id: "first", name: "Staff course" });
    await app((tx) => removeBuiltInPermissionForTest(tx, "manager", "venue.configure"));
    const all = await read("show=everything&language=" + languages.join("&language="));
    expect(all.status).toBe(200);
    expect(await all.json()).toEqual([...refs].sort((a, b) => (a.id < b.id ? -1 : 1)));
    expect(await (await read("show=missing&language=es")).json()).toEqual([]);
    expect(
      await (await read("show=missing&language=es&language=gl&kind=unit&search=Unit%2049")).json(),
    ).toEqual([refs[49]]);
    await error(
      await read("show=review&language=en&kind=course"),
      403,
      "authorization.not_permitted",
    );
  });

  it("matches the offered languages once per item, excluding stale suggestions", async () => {
    const [unit] = await many(1);
    const [item] = (await page("?language=en&language=ca&target=unit:" + unit!.id)).rows;
    await suite.db.insert(contentSuggestions).values(
      item!.cells
        .filter((c) => c.field === "name")
        .map((cell) => ({
          kind: cell.kind,
          itemId: cell.id,
          language: cell.language,
          text: "Piece",
          expected: suggestionEvidence(cell, "es"),
        })),
    );
    const both = "show=review&language=en&language=ca";
    const response = await read(both);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([unit]);
    expect(await (await read("show=review&language=es")).json()).toEqual([]);
    await suite.db
      .update(units)
      .set({ name: { es: "Changed" } })
      .where(eq(units.id, unit!.id));
    expect(await (await read(both)).json()).toEqual([]);
  });

  it("finds out-of-date items by kind, search and permission", async () => {
    const refs = await many(3);
    const course = { kind: "course", id: "first" };
    await suite.db
      .insert(kitchenCourses)
      .values({ id: course.id, name: "Staff course", customerNames: { es: "One", en: "First" } });
    for (const ref of refs)
      await suite.db
        .update(units)
        .set({ name: { es: "One", en: "Piece" } })
        .where(eq(units.id, ref.id));
    const old = refs.slice(0, 2).sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const ref of old)
      await suite.db
        .update(units)
        .set({ name: { es: ref === refs[0] ? "Two" : "Three", en: "Piece" } })
        .where(eq(units.id, ref.id));
    await suite.db.update(kitchenCourses).set({ customerNames: { es: "Two", en: "First" } });
    const found = async (query = "") =>
      (await read("show=outdated&language=en&language=ca" + query)).json();
    expect(await found()).toEqual([...old, course]);
    expect(await found("&kind=unit")).toEqual(old);
    expect(await found("&search=Two&kind=unit")).toEqual([refs[0]]);
    expect(await (await read("show=outdated&language=ca")).json()).toEqual([]);
    await app((tx) => removeBuiltInPermissionForTest(tx, "manager", "venue.configure"));
    expect(await found()).toEqual(old);
  });

  it.each([
    "show=other&language=en",
    "show=review&language=fr",
    "show=review&language=en&after=x",
    "show=review&language=en&show=missing",
  ])("refuses %s", async (query) => {
    await error(await read(query), 400, "content.translation_invalid");
  });
});
