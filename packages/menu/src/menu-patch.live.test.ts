import { seedPerson } from "@waitron/db/testing/seed.js";
import { asc, eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  mediaImages,
  menuReleases,
  menuVersionImages,
  menuVersions,
  withTransaction,
  type Transaction,
} from "@waitron/db";
import { useMenuDb } from "../test/fixtures.js";
import { libraryImageName } from "../test/library-images.js";
import { menusFixture, offerOf, type MenusFixture } from "../test/menus-fixture.js";
import {
  liveVersions,
  menuStatus,
  patchLiveMenu,
  previewMenu,
  publishMenu,
  readLiveMenu,
} from "./menu-publication.js";
import {
  activateDueMenuPublications,
  listMenuPublications,
  queueMenuPublication,
} from "./menu-schedule.js";
import { createMenu, updateMenuItem, updateProduct } from "./operations.js";
import { setProductVariants } from "./variants.js";
import { writeContentLanguages } from "./content-languages.js";

const fx = useMenuDb();
beforeEach(async () => {
  await seedPerson(fx.db, { id: "manager-ana", displayName: "Test manager-ana" });
  await seedPerson(fx.db, { id: "person-1", displayName: "Test person-1" });
});

const app = <T>(fn: (tx: Transaction) => Promise<T>) => withTransaction(fx.db, fn);

const NOW = new Date("2026-10-07T08:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const day = (date: number) => new Date(`2026-10-${String(date).padStart(2, "0")}T06:00:00.000Z`);
const ANA = "manager-ana";

let f: MenusFixture;
let v1: string;

async function hashOf(menuId: string): Promise<string> {
  return (await app((tx) => previewMenu(tx, menuId))).hash;
}

async function setSoup(unitPrice: string): Promise<void> {
  await app((tx) => updateProduct(tx, f.soup, { unitPrice }));
}

async function queue(activatesAt: Date) {
  const hash = await hashOf(f.lunch);
  return app((tx) => queueMenuPublication(tx, f.lunch, hash, activatesAt, ANA, { at: NOW }));
}

async function publish(menuId: string, at = NOW) {
  const hash = await hashOf(menuId);
  return app((tx) => publishMenu(tx, menuId, hash, "person-1", { at }));
}

async function lemonadeItem(menuId = f.lunch): Promise<string> {
  return app((tx) => offerOf(tx, menuId, f.lemonade));
}

async function soupItem(): Promise<string> {
  return app((tx) => offerOf(tx, f.lunch, f.soup));
}

/** A price patch on Soup, a dish without variants. */
async function priceChange(price: string) {
  return [
    { target: { kind: "offer", menuItemId: await soupItem() }, field: "price", value: price },
  ];
}

/** A price patch on Lager, which Lunch prices at 3.80 of its own. */
async function lagerPriceChange(price: string) {
  const menuItemId = await app((tx) => offerOf(tx, f.lunch, f.lager));
  return [{ target: { kind: "offer", menuItemId }, field: "price", value: price }];
}

function patch(changes: unknown, at = NOW, menuId = f.lunch) {
  return app((tx) => patchLiveMenu(tx, menuId, changes, ANA, { at }));
}

/** Every row of the four publication tables, in a stable order. */
async function publicationTables() {
  return {
    versions: await fx.db.select().from(menuVersions).orderBy(asc(menuVersions.id)),
    images: await fx.db
      .select()
      .from(menuVersionImages)
      .orderBy(asc(menuVersionImages.versionId), asc(menuVersionImages.filename)),
    publications: await fx.db.select().from(menuReleases).orderBy(asc(menuReleases.menuId)),
    schedule: await fx.db.select().from(menuReleases).orderBy(asc(menuReleases.versionId)),
  };
}

/** Runs `fn` in one transaction and answers the SQL of every statement it prepared. */
async function statements<T>(fn: (tx: Transaction) => Promise<T>) {
  return app(async (tx) => {
    const session = (
      tx as unknown as { session: { prepareQuery: (q: { sql: string }) => unknown } }
    ).session;
    const prepared = vi.spyOn(session, "prepareQuery");
    await fn(tx);
    const sql = prepared.mock.calls.map(([query]) => query.sql);
    prepared.mockRestore();
    return sql;
  });
}

const writtenTables = (statements: readonly string[]) =>
  statements.flatMap((text) => {
    const match = /^\s*(?:insert into|update|delete from)\s+"(\w+)"/i.exec(text);
    return match === null ? [] : [match[1]!];
  });

async function refuses(attempt: () => Promise<unknown>, expected: object) {
  const before = await publicationTables();
  await expect(attempt()).rejects.toMatchObject(expected);
  expect(await publicationTables()).toEqual(before);
}

async function versionRow(versionId: string) {
  const [row] = await fx.db.select().from(menuVersions).where(eq(menuVersions.id, versionId));
  return row!;
}

async function scheduleRow(versionId: string) {
  const [row] = await fx.db
    .select({
      versionId: menuReleases.versionId,
      menuId: menuReleases.menuId,
      state: menuReleases.state,
      activatesAt: menuReleases.activatesAt,
      cancelledAt: menuReleases.cancelledAt,
      cancelledBy: menuReleases.cancelledBy,
      queuedAt: menuVersions.createdAt,
      queuedBy: menuVersions.createdBy,
    })
    .from(menuReleases)
    .innerJoin(menuVersions, eq(menuVersions.id, menuReleases.versionId))
    .where(eq(menuReleases.versionId, versionId));
  return row!;
}

beforeEach(async () => {
  f = await menusFixture(fx.db);
  await app(async (tx) =>
    updateMenuItem(tx, f.lunch, await offerOf(tx, f.lunch, f.lager), { grossPrice: "3.80" }),
  );
  v1 = (await publish(f.lunch)).versionId;
});

describe("patchLiveMenu", () => {
  it("puts the patch live at once under the next number", async () => {
    const item = await app((tx) => offerOf(tx, f.lunch, f.lager));
    const later = new Date(NOW.getTime() + 60_000);
    const result = await patch(await lagerPriceChange("5.5"), later);
    expect(result).toEqual({ versionId: expect.any(String), number: 2, requeued: [], skipped: [] });

    const live = await app((tx) => readLiveMenu(tx, f.lunch, later));
    expect(live).toMatchObject({
      versionId: result.versionId,
      number: 2,
      since: later.toISOString(),
    });
    expect(live!.document.offers[item]).toMatchObject({ unitPrice: "5.50", grossPrice: "5.50" });
    const row = await versionRow(result.versionId);
    expect(row).toMatchObject({ menuId: f.lunch, createdAt: later, createdBy: ANA });
    expect(row.document).toEqual(live!.document);
    const [pointer] = await fx.db
      .select()
      .from(menuReleases)
      .where(sql`${menuReleases.menuId} = ${f.lunch} and ${menuReleases.state} = 'live'`);
    expect(pointer).toMatchObject({ versionId: result.versionId, activatesAt: later });
  });

  it("prices a dish whose live copy has no variants, though its product has gained one since", async () => {
    const item = await app((tx) => offerOf(tx, f.lunch, f.lager));
    await app((tx) =>
      setProductVariants(
        tx,
        f.lager,
        [
          {
            name: "Pint",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "5.00",
            available: true,
          },
        ],
        "en",
      ),
    );
    const result = await patch(await lagerPriceChange("5.5"));
    const live = await app((tx) => readLiveMenu(tx, f.lunch));
    expect(live!.versionId).toBe(result.versionId);
    expect(live!.document.offers[item]).toMatchObject({
      unitPrice: "5.50",
      grossPrice: "5.50",
      variants: [],
    });
  });

  it("readLiveMenu answers nothing for a menu never published, and the clock's live version", async () => {
    expect(await app((tx) => readLiveMenu(tx, f.dinner))).toBeNull();
    expect(await app((tx) => readLiveMenu(tx, f.lunch))).toMatchObject({
      versionId: v1,
      number: 1,
      since: NOW.toISOString(),
    });
  });

  it("readLiveMenu refuses an id that names no menu", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    await expect(app((tx) => readLiveMenu(tx, missing))).rejects.toMatchObject({
      code: "menu.not_found",
      params: { menuId: missing },
    });
  });

  it("leaves the products and the working menu untouched", async () => {
    const before = await hashOf(f.lunch);
    await patch(await priceChange("5.5"));
    expect(await hashOf(f.lunch)).toBe(before);
  });

  it("leaves the menu marked changed under the patch's number when nothing else changed", async () => {
    const statusOf = async () => (await app((tx) => menuStatus(tx, [f.lunch]))).get(f.lunch);
    expect(await statusOf()).toMatchObject({ state: "current", version: 1 });
    const result = await patch(await priceChange("5.5"));
    const live = (await app((tx) => liveVersions(tx, [f.lunch], "format"))).get(f.lunch)!;
    expect(await statusOf()).toEqual({
      state: "changed",
      clashes: 0,
      version: result.number,
      publishedAt: NOW.toISOString(),
      hash: live.contentHash,
    });
    expect(live.contentHash).not.toBe(await hashOf(f.lunch));
  });

  it("leaves every other menu's live version untouched", async () => {
    await publish(f.dinner);
    const dinnerBefore = (await app((tx) => liveVersions(tx, [f.dinner], "document"))).get(
      f.dinner,
    )!;
    await patch(await priceChange("5.5"));
    const dinnerAfter = (await app((tx) => liveVersions(tx, [f.dinner], "document"))).get(
      f.dinner,
    )!;
    expect(dinnerAfter.versionId).toBe(dinnerBefore.versionId);
    expect(dinnerAfter.contentHash).toBe(dinnerBefore.contentHash);
    expect(dinnerAfter.document).toEqual(dinnerBefore.document);
  });

  it("moves every queued version after the patch with the same date and content", async () => {
    await setSoup("5.50");
    const first = await queue(day(8));
    await setSoup("6.00");
    const second = await queue(day(9));
    const originals = [await versionRow(first.versionId), await versionRow(second.versionId)];
    const originalSchedules = [
      await scheduleRow(first.versionId),
      await scheduleRow(second.versionId),
    ];

    const later = new Date(NOW.getTime() + 60_000);
    const result = await patch(await priceChange("5.5"), later);
    expect(result.number).toBe(4);
    expect(result.requeued).toEqual([
      { versionId: expect.any(String), number: 5, activatesAt: day(8).toISOString() },
      { versionId: expect.any(String), number: 6, activatesAt: day(9).toISOString() },
    ]);

    const listed = await app((tx) => listMenuPublications(tx, f.lunch, later));
    expect(listed.live).toMatchObject({ versionId: result.versionId, number: 4 });
    const queued = listed.editions.filter((edition) => edition.state === "queued");
    expect(queued).toEqual([
      expect.objectContaining({
        versionId: result.requeued[0]!.versionId,
        number: 5,
        activatesAt: day(8).toISOString(),
        queuedAt: NOW.toISOString(),
        contentHash: originals[0]!.contentHash,
      }),
      expect.objectContaining({
        versionId: result.requeued[1]!.versionId,
        number: 6,
        activatesAt: day(9).toISOString(),
        queuedAt: NOW.toISOString(),
        contentHash: originals[1]!.contentHash,
      }),
    ]);

    for (const [index, original] of originals.entries()) {
      const copy = await versionRow(result.requeued[index]!.versionId);
      expect(copy).toMatchObject({
        menuId: f.lunch,
        document: original.document,
        contentHash: original.contentHash,
        createdAt: original.createdAt,
        createdBy: original.createdBy,
      });
      expect(await scheduleRow(copy.id)).toMatchObject({
        menuId: f.lunch,
        state: "queued",
        activatesAt: originalSchedules[index]!.activatesAt,
        queuedAt: originals[index]!.createdAt,
        queuedBy: originals[index]!.createdBy,
        cancelledAt: null,
        cancelledBy: null,
      });
      expect(await scheduleRow(original.id)).toMatchObject({
        state: "cancelled",
        cancelledAt: later,
        cancelledBy: ANA,
      });
    }
  });

  it("a re-queued version still goes live at its date", async () => {
    await setSoup("5.50");
    const first = await queue(day(8));
    const original = await versionRow(first.versionId);
    const result = await patch(await priceChange("5.5"));

    const { activated } = await app((tx) => activateDueMenuPublications(tx, day(8)));
    expect(activated).toEqual([
      { menuId: f.lunch, versionId: result.requeued[0]!.versionId, number: 4 },
    ]);
    const live = await app((tx) => readLiveMenu(tx, f.lunch, day(8)));
    expect(live).toMatchObject({ number: 4, since: day(8).toISOString() });
    expect(live!.document).toEqual(original.document);
  });

  it("applies the last correction over a newer correction", async () => {
    await patch(await priceChange("5.5"));
    const result = await patch(await priceChange("6"));
    expect(result.number).toBe(3);
    const live = await app((tx) => readLiveMenu(tx, f.lunch));
    expect(live!.document.offers[await soupItem()]!.unitPrice).toBe("6.00");
  });

  it("corrects the edition due at save and skips a missing photo target and a variant-priced dish", async () => {
    await setSoup("5.50");
    await queue(day(8));
    const result = await patch(
      [
        { target: { kind: "offer", menuItemId: "gone" }, field: "image", value: "gone.jpg" },
        ...(await lagerPriceChange("6")),
        { target: { kind: "offer", menuItemId: await lemonadeItem() }, field: "price", value: "4" },
      ],
      day(8),
    );
    expect(result.skipped).toEqual([0, 2]);
    const live = await app((tx) => readLiveMenu(tx, f.lunch, day(8)));
    expect(live!.number).toBe(3);
    expect(live!.document.offers[await soupItem()]!.unitPrice).toBe("5.50");
    const lager = await app((tx) => offerOf(tx, f.lunch, f.lager));
    expect(live!.document.offers[lager]!.unitPrice).toBe("6.00");
  });

  it("keeps the live and scheduled versions when everything is identical or skipped", async () => {
    await setSoup("5.50");
    await queue(day(8));
    const before = await publicationTables();
    const current = { versionId: v1, number: 1, requeued: [] };
    const target = { kind: "offer", menuItemId: await lemonadeItem() };
    expect(await patch([{ target, field: "name", value: "Lemonade" }])).toEqual({
      ...current,
      skipped: [],
    });
    expect(await patch([{ target, field: "price", value: "4" }])).toEqual({
      ...current,
      skipped: [0],
    });
    expect(await publicationTables()).toEqual(before);
  });

  describe("refuses, writing nothing", () => {
    it("a menu id that names no menu", async () => {
      const missing = "00000000-0000-4000-8000-000000000000";
      await refuses(async () => patch(await priceChange("5.5"), NOW, missing), {
        code: "menu.not_found",
        params: { menuId: missing },
      });
    });

    it("a menu never published", async () => {
      await refuses(async () => patch(await priceChange("5.5"), NOW, f.dinner), {
        code: "menu_patch.not_published",
        params: { menuId: f.dinner },
      });
    });

    it("a set menu", async () => {
      const set = await app((tx) =>
        createMenu(tx, { name: "Lunch set", kind: "set_menu", setPrice: "20" }),
      );
      await refuses(async () => patch(await priceChange("5.5"), NOW, set.id), {
        code: "menu_patch.not_published",
        params: { menuId: set.id },
      });
    });

    it("a picture the library does not hold, under the picture field", async () => {
      const picture = libraryImageName("lemon.jpg");
      expect(
        await fx.db.select().from(mediaImages).where(eq(mediaImages.filename, picture)),
      ).toEqual([]);
      const item = await lemonadeItem();
      const target = { kind: "offer", menuItemId: item };
      const soup = { kind: "offer", menuItemId: await soupItem() };
      await refuses(
        () =>
          patch([
            { target: soup, field: "price", value: "5.5" },
            { target, field: "image", value: picture },
          ]),
        {
          code: "menu_patch.invalid",
          params: { change: 1, field: "image", reason: "image.not_found" },
        },
      );
    });
  });

  it("takes a picture away without asking the library", async () => {
    const item = await lemonadeItem();
    const soup = await soupItem();
    const result = await patch([
      { target: { kind: "offer", menuItemId: item }, field: "image", value: null },
      { target: { kind: "offer", menuItemId: soup }, field: "price", value: "5.5" },
    ]);
    expect(result.number).toBe(2);
    const live = await app((tx) => readLiveMenu(tx, f.lunch));
    expect(live!.document.offers[item]).toMatchObject({ image: null });
    expect(live!.document.offers[soup]).toMatchObject({ unitPrice: "5.50" });
  });

  it("merges translations against the venue's saved content languages", async () => {
    const target = { kind: "offer", menuItemId: await lemonadeItem() };
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es", "fr"] }),
    );
    await patch([
      {
        target,
        field: "customerName",
        value: { en: "Lemonade", es: "Limonada", fr: "Citronnade" },
      },
    ]);
    await app((tx) =>
      writeContentLanguages(tx, { defaultLanguage: "en", languages: ["en", "es"] }),
    );
    await patch([{ target, field: "customerName", value: { en: "Fresh lemonade", es: "" } }]);
    const live = await app((tx) => readLiveMenu(tx, f.lunch));
    expect(live!.document.offers[target.menuItemId]!.customerName).toEqual({
      en: "Fresh lemonade",
      fr: "Citronnade",
    });
  });

  it("keeps other languages when no content languages are saved", async () => {
    const target = { kind: "offer", menuItemId: await lemonadeItem() };
    await patch([{ target, field: "customerName", value: { es: "Limonada" } }]);
    const live = await app((tx) => readLiveMenu(tx, f.lunch));
    expect(live!.document.offers[target.menuItemId]!.customerName).toEqual({
      en: "Lemonade for guests",
      es: "Limonada",
    });
  });

  it("writes only the publication tables", async () => {
    await setSoup("5.50");
    await queue(day(8));
    const changes = await priceChange("5.5");
    const written = await statements((tx) => patchLiveMenu(tx, f.lunch, changes, ANA));
    expect(written.filter((sql) => sql.includes('from "menus"'))).toHaveLength(1);
    const tables = new Set(writtenTables(written));
    expect(tables.has("menu_versions")).toBe(true);
    expect(tables.has("menu_releases")).toBe(true);
    for (const table of tables)
      expect(["menu_versions", "menu_version_images", "menu_releases", "menu_releases"]).toContain(
        table,
      );
  });
});
