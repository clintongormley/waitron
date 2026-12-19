import { WAITRON_CHOICES } from "@waitron/ui-core/theme";
import { mountThemesApi } from "./themes-api.js";
import {
  CORE_MIGRATIONS,
  customerMenuStyles,
  kitchenCourses,
  products,
  withTransaction,
} from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  addMember,
  addSetMenuDishes,
  createMenu,
  previewMenu,
  publishMenu,
  requireMenuRoot,
} from "@waitron/menu";
import { uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { expect, it } from "vitest";
import { mountMenuApi } from "./menu-api.js";
import { customerMenuTestFont } from "./testing/customer-menu-font.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { systemClock } from "./till-backend.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS], timeoutMs: 60_000 });
const styleId = "0193b4cc-984a-7f73-8cab-b5373af6720f";
const print = {
  paper: "a5",
  orientation: "landscape",
  photos: "large",
  allergens: "words",
  pageColor: "white",
  layout: "one-column",
  sections: [],
};
const settings = { styleId, online: { enabled: true, address: "lunch", photos: "small" }, print };

async function fixture(withSet = false) {
  await seedVenue(suite.db, { name: "Main" });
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
    await tx.insert(customerMenuStyles).values([
      { name: "Default", nameKey: "default", appearance: {}, isDefault: true },
      { id: styleId, name: "Terrace", nameKey: "terrace", appearance: {} },
    ]);
    const menu = await createMenu(tx, { name: "Lunch" });
    const unpublished = await createMenu(tx, { name: "Dinner" });
    const set = withSet
      ? await createMenu(tx, {
          name: "Lunch set",
          names: { en: "Two courses" },
          kind: "set_menu",
          setPrice: "18.00",
        })
      : undefined;
    if (set) {
      const [course] = await tx.insert(kitchenCourses).values({ name: "Starters" }).returning();
      const [dish] = await tx
        .insert(products)
        .values({
          name: "Soup",
          customerName: { en: "Tomato soup" },
          unitPrice: 500,
          courseId: course!.id,
        })
        .returning();
      const root = await requireMenuRoot(tx, menu.id);
      await addMember(tx, root, { kind: "product", productId: dish!.id });
      await addSetMenuDishes(tx, set.id, [{ productId: dish!.id, excludedVariantIds: [] }]);
      await addMember(tx, root, { kind: "set_menu", menuId: set.id });
    }
    const { hash } = await previewMenu(tx, menu.id);
    await publishMenu(tx, menu.id, hash, manager!.id);
    return { menu, unpublished, set, managerSession, staffSession };
  });
  const app = new Hono();
  mountMenuApi(
    app,
    { clock: systemClock(), clockUnconfirmed: () => false, db: suite.db, venueLocale: "en" },
    () => {},
  );
  return {
    managerToken: rows.managerSession.token,
    staffToken: rows.staffSession.token,
    readFont(hash: string, token = rows.managerSession.token) {
      return app.request(`/management-api/media/fonts/${hash}.woff2`, {
        headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
      });
    },
    setId: rows.set?.id,
    unpublishedId: rows.unpublished.id,
    send(
      method: "GET" | "PUT" | "POST" | "PATCH",
      body?: unknown,
      token = rows.managerSession.token,
      resource = "customer-settings",
      menuId = rows.menu.id,
    ) {
      return app.request(`/management-api/menus/${menuId}/${resource}`, {
        method,
        headers: { cookie: MANAGEMENT_COOKIE + "=" + token, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    },
  };
}

it("saves settings and reads the same value through the management API", async () => {
  const f = await fixture();
  const saved = await f.send("PUT", settings);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual(settings);
  const read = await f.send("GET");
  expect(read.status).toBe(200);
  expect(read.headers.get("cache-control")).toBe("no-store");
  expect(await read.json()).toEqual(settings);
});

it("starts a set in Card and saves its own paper and style settings", async () => {
  const f = await fixture(true);
  const request = (method: "GET" | "PUT", body?: unknown, resource?: string) =>
    f.send(method, body, undefined, resource, f.setId);
  expect(await (await request("GET")).json()).toMatchObject({ print: { layout: "card" } });
  const refusedOnline = await request("PUT", settings);
  expect(refusedOnline.status).toBe(409);
  expect(await refusedOnline.json()).toMatchObject({ error: { code: "set_menu.wrong_place" } });
  const save = { ...settings, online: { enabled: false, address: null, photos: "small" } };
  const refusedLayout = await request("PUT", {
    ...save,
    print: { ...print, layout: "side-panel" },
  });
  expect(refusedLayout.status).toBe(400);
  expect(await refusedLayout.json()).toMatchObject({ error: { params: { field: "print" } } });
  const styled = await request(
    "PUT",
    { styleId, appearance: { headingFont: "serif" } },
    "customer-style",
  );
  expect(styled.status).toBe(200);
  expect((await request("PUT", save)).status).toBe(200);
  expect(await (await request("GET")).json()).toEqual({
    styleId,
    print,
    online: { enabled: false, address: null, photos: "large" },
  });
  const preview = await request("GET", undefined, "customer-preview?mode=print");
  const body = await preview.json();
  expect(body).toMatchObject({ state: "published", appearance: { headingFont: "serif" } });
  expect(body.menu.name).toBe("Two courses");
  expect(body.menu.members).toHaveLength(1);
  const [section] = body.menu.members;
  expect(section.printSectionId).toBe(f.setId);
  expect(section.members).toMatchObject([
    {
      kind: "set_menu",
      name: "Two courses",
      price: "18.00",
      lines: [{ courses: ["Starters"], choices: [{ name: "Tomato soup" }] }],
    },
  ]);
});

it("requires menu management permission for reads and writes", async () => {
  const f = await fixture();
  for (const [method, body] of [
    ["GET", undefined],
    ["PUT", settings],
  ] as const) {
    const response = await f.send(method, body, f.staffToken);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  }
});

it.each([
  [{ ...settings, online: { ...settings.online, enabled: "true" } }, "enabled"],
  [{ ...settings, online: { ...settings.online, address: ["lunch"] } }, "address"],
  [{ ...settings, online: { ...settings.online, photos: ["small"] } }, "photos"],
  [{ ...settings, styleId: "missing" }, "styleId"],
  [{ ...settings, styleId: "0193b4cc-984a-7f73-8cab-b5373af6721f" }, "styleId"],
  [{ ...settings, online: { enabled: false, photos: "small" } }, "address"],
  [{ ...settings, print: { ...print, sections: [{ id: "some-section" }] } }, "print"],
  [null, "body"],
])("refuses an invalid request body %j", async (body, field) => {
  const f = await fixture();
  const response = await f.send("PUT", body);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({
    error: { code: "management.request_invalid", params: { field } },
  });
});

it("keeps the saved print and Online settings if the next save cannot apply", async () => {
  const f = await fixture();
  const save = (value: unknown) => f.send("PUT", value, undefined, undefined, f.unpublishedId);
  const saved = { ...settings, online: { ...settings.online, enabled: false } };
  expect((await save(saved)).status).toBe(200);
  const refused = await save({ ...settings, print: { ...print, paper: "a3" } });
  expect(refused.status).toBe(409);
  expect(await refused.json()).toMatchObject({ error: { code: "customer_menu.not_published" } });
  const read = await f.send("GET", undefined, undefined, undefined, f.unpublishedId);
  expect(await read.json()).toEqual(saved);
});

it("returns an unpublished print preview and preserves the published Online answer", async () => {
  const f = await fixture();
  const unpublished = await f.send(
    "GET",
    undefined,
    undefined,
    "customer-preview?mode=print",
    f.unpublishedId,
  );
  expect(await unpublished.json()).toEqual({ state: "unpublished" });
  const online = await f.send("GET", undefined, undefined, "customer-preview");
  const printed = await f.send("GET", undefined, undefined, "customer-preview?mode=print");
  const answer = await online.json();
  expect(answer).toEqual({
    state: "published",
    appearance: {},
    menu: { name: "Lunch", language: "en", languages: ["en"], members: [] },
  });
  expect(await printed.json()).toEqual(answer);
});

it("saves a new style for this menu without changing its other settings", async () => {
  const f = await fixture();
  expect((await f.send("PUT", settings)).status).toBe(200);
  const appearance = { pageColor: "#1f2928", textColor: "#f5f1e7" };
  const copy = { styleId, name: "Late service", appearance };
  const denied = await f.send("POST", copy, f.staffToken, "customer-style");
  expect(denied.status).toBe(403);
  expect(await denied.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  const response = await f.send("POST", copy, undefined, "customer-style");
  expect(response.status).toBe(201);
  const created = await response.json();
  expect(created).toMatchObject({ name: "Late service", appearance, isDefault: false });
  expect(created.id).not.toBe(styleId);
  const duplicate = await f.send(
    "POST",
    { ...copy, name: "  LATE SERVICE " },
    undefined,
    "customer-style",
  );
  expect(await duplicate.json()).toMatchObject({
    error: { code: "customer_menu.style_name_taken", params: { field: "name" } },
  });
  expect(await (await f.send("GET")).json()).toEqual({ ...settings, styleId: created.id });
});

it("saves a library logo, uses a replacement for a style copy, and removes it from that copy", async () => {
  const f = await fixture();
  expect((await f.send("PUT", settings)).status).toBe(200);
  const prepared = await samplePreparedImage({ width: 43 });
  const { image } = await withTransaction(suite.db, (tx) =>
    uploadImage(tx, { image: prepared, names: { en: "Logo" } }),
  );
  const preparedReplacement = await samplePreparedImage({ width: 47 });
  const { image: replacement } = await withTransaction(suite.db, (tx) =>
    uploadImage(tx, { image: preparedReplacement, names: { en: "Replacement logo" } }),
  );
  const appearance = {
    logoImage: image.filename,
    uppercaseNames: true,
    dishLines: false,
    textFont: "noto-sans",
  };
  const save = (body: unknown, method: "PUT" | "POST" = "PUT") =>
    f.send(method, body, undefined, "customer-style");
  const saved = await save({ styleId, appearance });
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({ appearance });
  const preview = await f.send("GET", undefined, undefined, "customer-preview?mode=print");
  expect(await preview.json()).toMatchObject({
    printPhotos: {
      [image.filename]: {
        square: `/media/renditions/v1/${image.filename}/square/5000-5000-100.webp`,
        display: `/media/renditions/v1/${image.filename}/display/5000-5000-100.webp`,
      },
    },
  });
  const draftPreview = await f.send(
    "GET",
    undefined,
    undefined,
    `customer-preview?mode=print&logo=${replacement.filename}`,
  );
  expect(await draftPreview.json()).toMatchObject({
    printPhotos: {
      [replacement.filename]: {
        display: `/media/renditions/v1/${replacement.filename}/display/5000-5000-100.webp`,
      },
    },
  });
  const copiedAppearance = { ...appearance, logoImage: replacement.filename };
  const copied = await save({ styleId, name: "Garden", appearance: copiedAppearance }, "POST");
  expect(copied.status).toBe(201);
  const copy = await copied.json();
  expect(copy).toMatchObject({ appearance: copiedAppearance });
  const refusal = await save({
    styleId: copy.id,
    appearance: { logoImage: `${"a".repeat(64)}.webp` },
  });
  expect(refusal.status).toBe(400);
  expect(await refusal.json()).toMatchObject({
    error: { code: "management.request_invalid", params: { field: "logoImage" } },
  });
  const removed = await save({ styleId: copy.id, appearance: { ...appearance, logoImage: null } });
  expect(removed.status).toBe(200);
  const styles = await (await f.send("GET", undefined, undefined, "customer-style")).json();
  expect(
    styles.find((style: { id: string }) => style.id === copy.id).appearance,
  ).not.toHaveProperty("logoImage");
  expect(styles.find((style: { id: string }) => style.id === styleId)).toMatchObject({
    appearance,
  });
});

it("shares uploaded bytes across styles until the last reference is removed", async () => {
  const f = await fixture();
  const { hash, name, bytes } = customerMenuTestFont();
  const font = { name, base64: bytes.toString("base64") };
  const save = (body: unknown, method: "PUT" | "POST" = "PUT", token?: string) =>
    f.send(method, body, token, "customer-style");
  const denied = await save({ styleId, appearance: { headingFontFile: {} } }, "PUT", f.staffToken);
  expect(denied.status).toBe(403);
  const saved = await save({ styleId, appearance: { headingFontFile: font } });
  expect(saved.status).toBe(200);
  const reference = { hash, name: font.name };
  expect(await saved.json()).toMatchObject({ appearance: { headingFontFile: reference } });
  const copied = await save(
    { styleId, name: "Garden", appearance: { textFontFile: font, headingFontFile: null } },
    "POST",
  );
  expect(copied.status).toBe(201);
  const copy = await copied.json();
  expect(copy.appearance).toEqual({ textFontFile: reference });
  expect(suite.db.all(sql`select hash from media_fonts`)).toEqual([{ hash }]);

  expect((await f.readFont(hash, f.staffToken)).status).toBe(403);
  const asset = await f.readFont(hash);
  expect(asset.headers.get("content-type")).toBe("font/woff2");
  expect(asset.headers.get("cache-control")).toBe("private, max-age=31536000, immutable");
  expect(Buffer.from(await asset.arrayBuffer())).toEqual(bytes);

  expect((await save({ styleId, appearance: { headingFontFile: null } })).status).toBe(200);
  expect((await f.readFont(hash)).status).toBe(200);
  expect((await save({ styleId: copy.id, appearance: { textFontFile: null } })).status).toBe(200);
  expect((await f.readFont(hash)).status).toBe(404);
});

it("keeps a shared font when deleting a style and drops it with the last style", async () => {
  const f = await fixture();
  const { hash, name, bytes } = customerMenuTestFont();
  const font = { name, base64: bytes.toString("base64") };
  const resource = "customer-style";
  const remove = (id: string) =>
    f.send("PATCH", { action: "delete", styleId: id }, undefined, resource);
  const saved = await f.send(
    "PUT",
    { styleId, appearance: { headingFontFile: font } },
    undefined,
    resource,
  );
  expect(saved.status).toBe(200);
  const copy = await f.send(
    "POST",
    { styleId, name: "Garden", appearance: {} },
    undefined,
    resource,
  );
  expect(copy.status).toBe(201);
  const { id } = await copy.json();

  expect((await remove(styleId)).status).toBe(200);
  expect((await f.readFont(hash)).status).toBe(200);
  expect((await f.send("PUT", { ...settings, styleId: null })).status).toBe(200);
  expect((await remove(id)).status).toBe(200);
  expect((await f.readFont(hash)).status).toBe(404);
});

it("refuses an invalid uploaded font at its picker", async () => {
  const f = await fixture();
  const refused = await f.send(
    "PUT",
    {
      styleId,
      appearance: { textFontFile: { name: "Broken.woff2", base64: "YmFk" } },
    },
    undefined,
    "customer-style",
  );
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({
    error: { code: "management.request_invalid", params: { field: "textFontFile" } },
  });
});

it("requires menu management permission to rename a style and keeps folded names unique", async () => {
  const f = await fixture();
  const patch = (name: string, token?: string) =>
    f.send("PATCH", { action: "rename", styleId, name }, token, "customer-style");
  const denied = await patch("Garden", f.staffToken);
  expect(denied.status).toBe(403);
  expect(await denied.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  const saved = await patch(" Garden ");
  expect(saved.status, await saved.clone().text()).toBe(200);
  expect(await saved.json()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: styleId, name: "Garden", appearance: {} }),
    ]),
  );
  const duplicate = await patch(" DEFAULT ");
  expect(duplicate.status).toBe(409);
  expect(await duplicate.json()).toMatchObject({
    error: { code: "customer_menu.style_name_taken", params: { field: "name" } },
  });
});

it.each(["menu", "theme"])("keeps a shared face when the %s drops it first", async (first) => {
  const f = await fixture();
  const { hash, name, bytes } = customerMenuTestFont();
  const fontFile = { name, base64: bytes.toString("base64") };
  const setFont = (textFontFile: typeof fontFile | null) =>
    f.send("PUT", { styleId, appearance: { textFontFile } }, undefined, "customer-style");
  expect((await setFont(fontFile)).status).toBe(200);
  const app = new Hono();
  mountThemesApi(app, { db: suite.db }, () => {});
  const headers = {
    cookie: MANAGEMENT_COOKIE + "=" + f.managerToken,
    "content-type": "application/json",
  };
  const theme = { ...WAITRON_CHOICES, text: { family: "font-" + hash } };
  const create = (body: unknown) =>
    app.request("/management-api/themes", {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  const draft = { name: "Terrace", theme };
  expect((await create(draft)).status).toBe(400);
  const created = await create({ ...draft, fontFile });
  expect(created.status).toBe(201);
  const { id } = await created.json();
  const dropTheme = () =>
    app.request("/management-api/themes/" + id, { method: "DELETE", headers });
  const dropMenu = () => setFont(null);
  const [one, two] =
    first === "menu" ? ([dropMenu, dropTheme] as const) : ([dropTheme, dropMenu] as const);
  expect((await one()).status).toBe(200);
  expect(suite.db.all(sql`select hash from media_fonts`)).toEqual([{ hash }]);
  expect((await two()).status).toBe(200);
  expect(suite.db.all(sql`select hash from media_fonts`)).toEqual([]);
});

it("previews only a saved theme's font with venue configuration rights alone", async () => {
  const f = await fixture();
  const { hash, name, bytes } = customerMenuTestFont();
  const app = new Hono();
  mountThemesApi(app, { db: suite.db }, () => {});
  const cookie = MANAGEMENT_COOKIE + "=" + f.managerToken;
  const res = await app.request("/management-api/themes", {
    method: "POST",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify({
      name: "Court",
      theme: { ...WAITRON_CHOICES, text: { family: "font-" + hash } },
      fontFile: { name, base64: bytes.toString("base64") },
    }),
  });
  const { id } = await res.json();
  const preview = (token: string, file = hash) =>
    app.request(`/management-api/themes/${id}/fonts/${file}.woff2`, {
      headers: { cookie: MANAGEMENT_COOKIE + "=" + token },
    });
  await suite.db.execute(
    sql`update roles set permissions = '["venue.configure"]' where built_in_key='manager'`,
  );
  expect((await f.readFont(hash)).status).toBe(403);
  expect.soft((await preview(f.staffToken)).status).toBe(403);
  expect((await preview(f.managerToken, "0".repeat(64))).status).toBe(404);
  const font = await preview(f.managerToken);
  expect(font.status).toBe(200);
  expect(font.headers.get("content-type")).toBe("font/woff2");
  expect(new Uint8Array(await font.arrayBuffer())).toEqual(new Uint8Array(bytes));
});
