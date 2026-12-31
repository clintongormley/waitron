import { seedPhotoMetadata } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { CORE_MIGRATIONS, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedTaxpayer, seedVenue } from "@waitron/db/testing/seed.js";
import { hashPin, startManagementSession } from "@waitron/identity";
import type { DocumentMember, MenuPreview, MenuStructureNode } from "@waitron/menu";

import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { mountMenuApi } from "./menu-api.js";
import { seedLegacySellingUnits } from "./testing/seed-units.js";
import "./errors.js";
import { systemClock } from "./till-backend.js";

const PHOTO = `${"a".repeat(64)}.jpg`;
const NOT_IN_LIBRARY = `${"b".repeat(64)}.jpg`;

let managerCookie: string;
let staffCookie: string;

const suite = useVenueDb({
  resetPerTest: false,
  migrations: [CORE_MIGRATIONS],
  timeoutMs: 60_000,
  setup: async (db) => {
    await seedTaxpayer(db);
    await seedLegacySellingUnits(db);
    await seedVenue(db, {
      name: "Main",
      invoiceLocales: ["es-ES"],
      timeZone: "Europe/Madrid",
    });
    await seedPhotoMetadata(db, { filename: PHOTO, names: { es: "Copas" } });
    const { managerSid, staffSid } = await withTransaction(db, async (tx) => {
      const [manager] = await seedPersons(tx, {
        displayName: "Anna Manager",
        pinHash: hashPin("1234"),
        role: "manager",
      });
      const [staff] = await seedPersons(tx, {
        displayName: "The Clerk",
        pinHash: hashPin("1234"),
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

const noopLog: Logger = () => {};

function mountApp(): Hono {
  const app = new Hono();
  mountMenuApi(
    app,
    {
      clock: systemClock(),
      clockUnconfirmed: () => false,
      db: suite.db,

      venueLocale: "es-ES",
    },
    noopLog,
  );
  return app;
}

async function send(
  app: Hono,
  method: "POST" | "PUT" | "GET",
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

async function created(app: Hono, path: string, body: unknown): Promise<{ id: string }> {
  return json<{ id: string }>(await send(app, "POST", path, { body }), 201);
}

async function structureOf(
  app: Hono,
  menuId: string,
): Promise<{ rootSectionId: string; nodes: MenuStructureNode[] }> {
  return json(await send(app, "GET", `/management-api/menus/${menuId}/structure`), 200);
}

async function lunchIncludingDrinks(app: Hono) {
  const tag = crypto.randomUUID();
  const lunchId = (await created(app, "/management-api/menus", { name: `Lunch ${tag}` })).id;
  const drinksId = (
    await created(app, "/management-api/menus", {
      name: `Drinks staff ${tag}`,
      names: { es: "Bebidas de la carta", en: "Drinks list" },
    })
  ).id;
  const include = { id: crypto.randomUUID(), kind: "include", menuId: drinksId };
  const save = (folder: unknown, cookie = managerCookie) =>
    send(app, "PUT", `/management-api/menus/${lunchId}/structure`, {
      cookie,
      body: { rows: [{ ...include, folder }], prices: [] },
    });
  const folder = async () =>
    (await structureOf(app, lunchId)).nodes.find((node) => node.memberId === include.id)!.folder;
  expect(await json(await save({ showAsFolder: true, overrides: {} }), 200)).toEqual({
    dropped: [],
  });
  return { lunchId, drinksId, save, folder };
}

describe("saving a menu with an included folder", () => {
  it("reads back the switch and overrides a manager saves", async () => {
    const f = await lunchIncludingDrinks(mountApp());
    for (const folder of [
      { showAsFolder: false, overrides: {} },
      {
        showAsFolder: true,
        overrides: { names: { es: "Copas y refrescos" }, color: "teal", image: null },
      },
    ]) {
      expect(await json(await f.save(folder), 200)).toEqual({ dropped: [] });
      expect(await f.folder()).toEqual(folder);
    }
    const blank = { showAsFolder: true, overrides: { names: { es: " " } } };
    expect(await json(await f.save(blank), 200)).toEqual({ dropped: [] });
    expect(await f.folder()).toEqual({ showAsFolder: true, overrides: {} });
  });

  it("refuses staff and signed-out changes without changing the folder", async () => {
    const f = await lunchIncludingDrinks(mountApp());
    const edit = { showAsFolder: false, overrides: { color: "teal" } };
    expect(await json(await f.save(edit, staffCookie), 403)).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
    expect(await json(await f.save(edit, ""), 401)).toMatchObject({
      error: { code: "management_session.required" },
    });
    expect(await f.folder()).toEqual({ showAsFolder: true, overrides: {} });
  });

  it("names the invalid folder field and keeps the stored settings", async () => {
    const f = await lunchIncludingDrinks(mountApp());
    for (const [overrides, field] of [
      [{ shown: true }, "overrides"],
      [{ names: "x" }, "names"],
      [{ names: { es: 5 } }, "names"],
      [{ image: 3 }, "image"],
      [{ color: false }, "color"],
      [{ internalName: "Bar" }, "overrides"],
      [{ names: null }, "names"],
      [{ names: 5, image: 3 }, "names"],
      [{ image: 3, color: false }, "image"],
      [{ color: "#aabbcc" }, "color"],
      [{ image: NOT_IN_LIBRARY }, "image"],
    ] as const) {
      expect(await json(await f.save({ showAsFolder: false, overrides }), 400)).toEqual({
        error: { code: "menu_section.invalid", params: { field: "rows.0.folder." + field } },
      });
    }
    expect(await f.folder()).toEqual({ showAsFolder: true, overrides: {} });
  });

  it("shows a folder photo from the library in the preview", async () => {
    const app = mountApp();
    const f = await lunchIncludingDrinks(app);
    const folder = { showAsFolder: true, overrides: { image: PHOTO } };
    expect(await json(await f.save(folder), 200)).toEqual({ dropped: [] });
    expect(await f.folder()).toEqual(folder);
    const preview = await json<MenuPreview>(
      await send(app, "GET", `/management-api/menus/${f.lunchId}/preview`),
      200,
    );
    const include = preview.document.root.members.find(
      (member): member is Extract<DocumentMember, { kind: "section" }> =>
        member.kind === "section" && member.includedMenu?.id === f.drinksId,
    )!;
    expect(include).toMatchObject({
      image: PHOTO,
      fixed: { image: PHOTO },
      names: { es: "Bebidas de la carta", en: "Drinks list" },
    });
    expect(include.direct).toBeUndefined();
  });
});
