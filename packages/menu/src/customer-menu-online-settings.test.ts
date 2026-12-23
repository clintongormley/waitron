import { customerMenuStyles, menus, withTransaction } from "@waitron/db";
import { seedPerson, seedVenue } from "@waitron/db/testing/seed.js";
import { DEFAULT_CUSTOMER_MENU_PRINT } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMenuDb } from "../test/fixtures.js";
import {
  createMenu,
  duplicateMenu,
  hasOnlineMenu,
  previewMenu,
  queueMenuPublication,
  readCustomerMenuOnlineSettings,
  readCustomerMenuSettings,
  saveCustomerMenuSettings,
  saveCustomerMenuOnlineSettings,
} from "./index.js";
import { liveVersions } from "./menu-publication.js";

const fx = useMenuDb();
const personId = "person-1";
const firstDay = new Date("2026-11-27T10:00:00.000Z");
const nextDay = new Date("2026-11-28T10:00:00.000Z");

beforeEach(async () => {
  await seedVenue(fx.db, { name: "Main" });
  await seedPerson(fx.db, { id: personId, displayName: "Menu manager" });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(firstDay);
});
afterEach(() => vi.useRealTimers());

it("starts a new menu offline, without an address and with large photos", async () => {
  const value = await withTransaction(fx.db, async (tx) => {
    const menu = await createMenu(tx, { name: "Lunch" });
    return readCustomerMenuOnlineSettings(tx, menu.id);
  });

  expect(value).toEqual({ enabled: false, address: null, photos: "large", styleId: null });
});

it("keeps the style and print choices when a menu is copied offline", async () => {
  const styleId = "0193b4cc-984a-7f73-8cab-b5373af6720f";
  const print = {
    ...DEFAULT_CUSTOMER_MENU_PRINT,
    paper: "a5" as const,
    orientation: "landscape" as const,
  };
  const value = await withTransaction(fx.db, async (tx) => {
    const menu = await createMenu(tx, { name: "Lunch" });
    const { hash } = await previewMenu(tx, menu.id);
    await queueMenuPublication(tx, menu.id, hash, nextDay, personId);
    vi.setSystemTime(nextDay);
    await saveCustomerMenuSettings(tx, menu.id, {
      online: { enabled: true, address: "lunch", photos: "small" },
      styleId: null,
      print,
    });
    await tx
      .insert(customerMenuStyles)
      .values({ id: styleId, name: "Terrace", nameKey: "terrace", appearance: {} });
    await tx.update(menus).set({ customerMenuStyleId: styleId }).where(eq(menus.id, menu.id));
    const copy = await duplicateMenu(tx, menu.id, "Lunch copy");
    const [copied] = await tx
      .select({ styleId: menus.customerMenuStyleId })
      .from(menus)
      .where(eq(menus.id, copy.id));
    expect(copied?.styleId).toBe(styleId);
    return readCustomerMenuSettings(tx, copy.id);
  });

  expect(value).toEqual({
    online: { enabled: false, address: null, photos: "small" },
    styleId,
    print,
  });
});

it("reserves an offline menu's address and leaves a refused save unchanged", async () => {
  const otherId = await withTransaction(fx.db, async (tx) => {
    const held = await createMenu(tx, { name: "Lunch" });
    const other = await createMenu(tx, { name: "Dinner" });
    await saveCustomerMenuOnlineSettings(tx, held.id, {
      enabled: false,
      address: "lunch",
      photos: "small",
      styleId: null,
    });
    return other.id;
  });

  await expect(
    withTransaction(fx.db, (tx) =>
      saveCustomerMenuOnlineSettings(tx, otherId, {
        enabled: false,
        address: "lunch",
        photos: "none",
        styleId: null,
      }),
    ),
  ).rejects.toMatchObject({
    code: "customer_menu.address_taken",
    params: { field: "address" },
  });
  expect(await withTransaction(fx.db, (tx) => readCustomerMenuOnlineSettings(tx, otherId))).toEqual(
    { enabled: false, address: null, photos: "large", styleId: null },
  );
});

it.each(["Lunch", "lunch/menu", "lunch\n", "-lunch", "x".repeat(64)])(
  "refuses the invalid address %j even while offline",
  async (address) => {
    await expect(
      withTransaction(fx.db, async (tx) => {
        const menu = await createMenu(tx, { name: "Lunch" });
        await saveCustomerMenuOnlineSettings(tx, menu.id, {
          enabled: false,
          address,
          photos: "large",
          styleId: null,
        });
      }),
    ).rejects.toMatchObject({
      code: "customer_menu.address_invalid",
      params: { field: "address" },
    });
  },
);

it("requires an address to go online", async () => {
  await expect(
    withTransaction(fx.db, async (tx) => {
      const menu = await createMenu(tx, { name: "Lunch" });
      await saveCustomerMenuOnlineSettings(tx, menu.id, {
        enabled: true,
        address: null,
        photos: "large",
        styleId: null,
      });
    }),
  ).rejects.toMatchObject({
    code: "customer_menu.address_invalid",
    params: { field: "address" },
  });
});

it("allows enabling a due edition without publishing another edition", async () => {
  const { menuId, edition } = await withTransaction(fx.db, async (tx) => {
    const menu = await createMenu(tx, { name: "Lunch" });
    const { hash } = await previewMenu(tx, menu.id);
    const edition = await queueMenuPublication(tx, menu.id, hash, nextDay, personId);
    return { menuId: menu.id, edition };
  });
  const settings = {
    enabled: true,
    address: "3-course-lunch",
    photos: "none",
    styleId: null,
  } as const;
  const save = () =>
    withTransaction(fx.db, (tx) => saveCustomerMenuOnlineSettings(tx, menuId, settings));

  await expect(save()).rejects.toMatchObject({ code: "customer_menu.not_published" });
  vi.setSystemTime(nextDay);
  await expect(save()).resolves.toEqual(settings);
  const live = await withTransaction(fx.db, async (tx) => {
    expect(await readCustomerMenuOnlineSettings(tx, menuId)).toEqual(settings);
    return (await liveVersions(tx, [menuId], "format")).get(menuId);
  });
  expect(live?.versionId).toBe(edition.versionId);
});

const dailyMenu = { name: "Daily menu", kind: "set_menu", setPrice: "14.00" } as const;

it("saves a set menu's print layout and refuses to read it as an online menu", async () => {
  const print = { ...DEFAULT_CUSTOMER_MENU_PRINT, layout: "card" as const };
  const { menuId, saved } = await withTransaction(fx.db, async (tx) => {
    const menu = await createMenu(tx, dailyMenu);
    const saved = await saveCustomerMenuSettings(tx, menu.id, {
      online: { enabled: false, address: null, photos: "large" },
      styleId: null,
      print,
    });
    return { menuId: menu.id, saved };
  });

  expect(saved).toEqual({
    online: { enabled: false, address: null, photos: "large" },
    styleId: null,
    print,
  });
  await expect(
    withTransaction(fx.db, (tx) => readCustomerMenuOnlineSettings(tx, menuId)),
  ).rejects.toMatchObject({ code: "set_menu.wrong_place", params: { menuId } });
});

it.each([
  ["going online", { enabled: true, address: null, photos: "large" }, DEFAULT_CUSTOMER_MENU_PRINT],
  [
    "an address",
    { enabled: false, address: "daily", photos: "large" },
    DEFAULT_CUSTOMER_MENU_PRINT,
  ],
  ["no print choices", { enabled: false, address: null, photos: "large" }, undefined],
] as const)("refuses a set menu %s", async (_, online, print) => {
  await expect(
    withTransaction(fx.db, async (tx) => {
      const menu = await createMenu(tx, dailyMenu);
      await saveCustomerMenuSettings(tx, menu.id, { online, styleId: null, print: print! });
    }),
  ).rejects.toMatchObject({ code: "set_menu.wrong_place" });
});

it("refuses a print layout only ordinary menus offer on a set menu", async () => {
  await expect(
    withTransaction(fx.db, async (tx) => {
      const menu = await createMenu(tx, dailyMenu);
      await saveCustomerMenuSettings(tx, menu.id, {
        online: { enabled: false, address: null, photos: "large" },
        styleId: null,
        print: { ...DEFAULT_CUSTOMER_MENU_PRINT, layout: "price-list" as const },
      });
    }),
  ).rejects.toMatchObject({ code: "management.request_invalid", params: { field: "print" } });
});

it.each([
  ["marked online", { onlineEnabled: true }, true],
  ["not marked online", { onlineEnabled: false }, false],
  ["marked online but deleted", { onlineEnabled: true, active: false }, false],
])("says whether a menu is online when it is %s", async (_name, values, expected) => {
  await withTransaction(fx.db, (tx) => createMenu(tx, { name: "Lunch" }));
  await fx.db.update(menus).set({ onlineAddress: "lunch", ...values });
  expect(await hasOnlineMenu(fx.db)).toBe(expected);
});
