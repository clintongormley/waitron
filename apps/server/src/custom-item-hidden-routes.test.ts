import {
  CORE_MIGRATIONS,
  menuItems,
  products,
  productTakeawayVatRates,
  sectionMembers,
  withTransaction,
} from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  addMember,
  createMenu,
  createProduct,
  customItemProduct,
  requireMenuRoot,
} from "@waitron/menu";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { mountMenuApi } from "./menu-api.js";
import { sessionHolding } from "./testing/session-holding.js";
import { systemClock } from "./till-backend.js";
import "./errors.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });

async function fixture() {
  await seedVenue(suite.db);
  const { cookie } = await sessionHolding(suite.db, ["menu.manage"]);
  const app = new Hono();
  mountMenuApi(
    app,
    { clock: systemClock(), clockUnconfirmed: () => false, db: suite.db, venueLocale: "en" },
    () => {},
  );
  const ids = await withTransaction(suite.db, async (tx) => {
    const hidden = await customItemProduct(tx, null);
    const soup = await createProduct(tx, {
      name: "Soup",
      categoryId: null,
      pricingUnit: "each",
      unitPrice: "4.00",
    });
    const stew = await createProduct(tx, {
      name: "Stew",
      categoryId: null,
      pricingUnit: "each",
      unitPrice: "6.00",
    });
    const lunch = await createMenu(tx, { name: "Lunch" });
    const dinner = await createMenu(tx, { name: "Dinner" });
    const dinnerRoot = await requireMenuRoot(tx, dinner.id);
    const stewMember = await addMember(tx, dinnerRoot, { kind: "product", productId: stew.id });
    const setMenu = await createMenu(tx, {
      name: "Daily set",
      kind: "set_menu",
      setPrice: "14.00",
    });
    return {
      hidden,
      soup: soup.id,
      stew: stew.id,
      lunch: lunch.id,
      lunchRoot: await requireMenuRoot(tx, lunch.id),
      dinnerRoot,
      stewMember: stewMember.id,
      setMenu: setMenu.id,
    };
  });
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const snapshot = () =>
    withTransaction(suite.db, async (tx) => ({
      row: (await tx.select().from(products).where(eq(products.id, ids.hidden)))[0],
      rates: await tx
        .select()
        .from(productTakeawayVatRates)
        .where(eq(productTakeawayVatRates.productId, ids.hidden)),
      members: await tx
        .select()
        .from(sectionMembers)
        .where(eq(sectionMembers.productId, ids.hidden)),
      items: await tx.select().from(menuItems).where(eq(menuItems.productId, ids.hidden)),
    }));
  return { ...ids, send, snapshot };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;

async function answer(response: Response) {
  const text = await response.text();
  return { status: response.status, body: text === "" ? null : (JSON.parse(text) as unknown) };
}

/** The hidden product's answer, the same request's answer for an id that names no product (with
 * that id written back as the hidden one's), and the ordinary product's status. */
async function compare(
  f: Fixture,
  request: (productId: string) => Response | Promise<Response>,
  ordinaryId = f.soup,
) {
  const before = await f.snapshot();
  const hidden = await answer(await request(f.hidden));
  const unknownId = crypto.randomUUID();
  const unknown = await answer(await request(unknownId));
  expect(await f.snapshot()).toEqual(before);
  const ordinary = (await request(ordinaryId)).status;
  return {
    hidden,
    unknown: JSON.parse(JSON.stringify(unknown).replaceAll(unknownId, f.hidden)) as unknown,
    ordinary,
  };
}

async function editorBody(f: Fixture, productId: string): Promise<Record<string, unknown>> {
  const response = await f.send("GET", `/management-api/products/${productId}/editor`);
  expect(response.status).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

describe("a hidden product answers a management write as an id that names no product", () => {
  it("refuses a change through the product editor and writes nothing", async () => {
    const f = await fixture();
    const template = await editorBody(f, f.soup);
    const result = await compare(f, (id) =>
      f.send("PUT", `/management-api/products/${id}/editor`, { ...template, name: "Renamed" }),
    );
    expect(result.hidden).toEqual(result.unknown);
    expect(result.hidden).toMatchObject({
      status: 404,
      body: { error: { code: "product.not_found" } },
    });
    expect(result.ordinary).toBe(200);
  });

  it("refuses a takeaway VAT rate through the product editor and writes nothing", async () => {
    const f = await fixture();
    const template = await editorBody(f, f.soup);
    const result = await compare(f, (id) =>
      f.send("PUT", `/management-api/products/${id}/editor`, {
        ...template,
        takeawayVatRate: template.takeawayVatRate === "10.00" ? "21.00" : "10.00",
      }),
    );
    expect(result.hidden).toEqual(result.unknown);
    expect(result.hidden).toMatchObject({ status: 404 });
    expect(result.ordinary).toBe(200);
  });

  it("refuses a delete through the product editor and through Delete, and writes nothing", async () => {
    const f = await fixture();
    const template = await editorBody(f, f.soup);
    const editor = await compare(f, (id) =>
      f.send("PUT", `/management-api/products/${id}/editor`, { ...template, active: false }),
    );
    expect(editor.hidden).toEqual(editor.unknown);
    expect(editor.hidden).toMatchObject({ status: 404 });
    expect(editor.ordinary).toBe(200);
    const deleted = await compare(
      f,
      (id) =>
        f.send("POST", "/management-api/folders/delete", {
          productIds: [id],
          categoryIds: [],
          contents: "delete",
        }),
      f.stew,
    );
    expect(deleted.hidden).toEqual(deleted.unknown);
    expect(deleted.hidden).toMatchObject({ body: { error: { code: "product.not_found" } } });
    expect(deleted.ordinary).toBe(204);
  });

  it("refuses availability and a move into a folder, and writes nothing", async () => {
    const f = await fixture();
    const availability = await compare(f, (id) =>
      f.send("PUT", "/management-api/products/availability", {
        productIds: [id],
        available: false,
      }),
    );
    expect(availability.hidden).toEqual(availability.unknown);
    expect(availability.hidden).toMatchObject({ body: { error: { code: "product.not_found" } } });
    expect(availability.ordinary).toBe(204);
    const moved = await compare(f, (id) =>
      f.send("POST", "/management-api/folders/move", {
        productIds: [id],
        categoryIds: [],
        to: null,
      }),
    );
    expect(moved.hidden).toEqual(moved.unknown);
    expect(moved.hidden).toMatchObject({ body: { error: { code: "product.not_found" } } });
    expect(moved.ordinary).toBe(204);
  });

  it("drops its menu row and price just like an unknown product", async () => {
    const f = await fixture();
    const memberId = crypto.randomUUID();
    const result = await compare(f, (id) =>
      f.send("PUT", `/management-api/menus/${f.lunch}/structure`, {
        rows: [{ id: memberId, kind: "product", productId: id }],
        prices: [],
      }),
    );
    expect(result.hidden).toEqual(result.unknown);
    expect(result.hidden).toEqual({
      status: 200,
      body: { dropped: [{ memberId, reason: "deleted" }] },
    });
    expect(result.ordinary).toBe(200);
    const priced = await compare(f, (id) =>
      f.send("PUT", `/management-api/menus/${f.lunch}/structure`, {
        rows: [],
        prices: [{ productId: id, price: "5.00" }],
      }),
    );
    expect(priced.hidden).toEqual(priced.unknown);
    expect(priced.hidden).toEqual({
      status: 200,
      body: { dropped: [{ productId: f.hidden, reason: "deleted" }] },
    });
  });

  it("refuses adding it to a section, one or several at a time, and writes nothing", async () => {
    const f = await fixture();
    const one = await compare(f, (id) =>
      f.send("POST", `/management-api/sections/${f.lunchRoot}/members`, {
        ref: { kind: "product", productId: id },
      }),
    );
    expect(one.hidden).toEqual(one.unknown);
    expect(one.hidden).toMatchObject({
      status: 400,
      body: { error: { code: "menu_section.membership_invalid" } },
    });
    expect(one.ordinary).toBe(201);
    const several = await compare(
      f,
      (id) =>
        f.send("POST", `/management-api/sections/${f.lunchRoot}/members/products`, {
          productIds: [id],
        }),
      f.stew,
    );
    expect(several.hidden).toEqual(several.unknown);
    expect(several.hidden).toMatchObject({
      status: 400,
      body: { error: { code: "menu_section.membership_invalid" } },
    });
    expect(several.ordinary).toBe(200);
  });

  it("refuses it as the replacement for a section member and writes nothing", async () => {
    const f = await fixture();
    const result = await compare(f, (id) =>
      f.send("POST", `/management-api/sections/${f.dinnerRoot}/members/${f.stewMember}/replace`, {
        ref: { kind: "product", productId: id },
      }),
    );
    expect(result.hidden).toEqual(result.unknown);
    expect(result.hidden).toMatchObject({
      status: 400,
      body: { error: { code: "menu_section.membership_invalid" } },
    });
    expect(result.ordinary).toBe(200);
  });

  it("refuses it as a set menu's dish and writes nothing", async () => {
    const f = await fixture();
    const result = await compare(f, (id) =>
      f.send("POST", `/management-api/menus/${f.setMenu}/set-menu/dishes`, {
        dishes: [{ productId: id, excludedVariantIds: [] }],
      }),
    );
    expect(result.hidden).toEqual(result.unknown);
    expect(result.hidden).toMatchObject({
      status: 400,
      body: { error: { code: "menu_section.membership_invalid" } },
    });
    expect(result.ordinary).toBe(200);
  });
});
