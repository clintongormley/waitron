import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { floorZones, persons, sales, withTransaction, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { mediaImages, uploadImage } from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import {
  addMember,
  addProducts,
  addProductToMenu,
  addSetMenuDishes,
  createExtraList,
  createMenu,
  createOptionList,
  createProduct,
  createSectionIn,
  deleteMenu,
  listMenuPublications,
  menuDocumentHash,
  menuReleases,
  menuStatus,
  menuVersionImages,
  menuVersions,
  previewMenu,
  publishMenu,
  queueMenuPublication,
  readLiveMenu,
  requireMenuRoot,
  updateMenuItem,
  writeProductModifiers,
} from "@waitron/menu";
import type { MenuDocument } from "@waitron/shared";
import { offerMenuThroughZone } from "@waitron/venue-service/testing/zone-menus.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { ConfigurationBundle } from "@waitron/provisioning";
import {
  provisionBillVenue,
  seatedWith,
  send,
  takeCashContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { fixturePinHash } from "./testing/known-secret-hashes.js";
import { practiceVenue, setUpImporting } from "./testing/practice-export.js";
import { useTestProducer } from "./testing/test-producer.js";
import { startVenueDay } from "./testing/venue-day.js";

useTestProducer();
const source = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const target = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const HOUR = 3_600_000;

const inSource = <T>(work: (tx: Transaction) => Promise<T>) => withTransaction(source.db, work);
const inTarget = <T>(work: (tx: Transaction) => Promise<T>) => withTransaction(target.db, work);

/** A practice venue whose tables are offered an unpublished Lunch, no two of its rows sharing a
 * name, price or photo. */
async function lunchVenue() {
  // `provisionBillVenue` moves the clock to this day; the editions' times must be on it too.
  startVenueDay();
  const practice = await practiceVenue(source);
  const [soupPhoto, lemonPhoto, sectionPhoto] = await Promise.all(
    [31, 37, 41].map((width) => samplePreparedImage({ width })),
  );
  const lewis = randomUUID();
  const lunch = await inSource(async (tx) => {
    await tx.insert(persons).values({
      id: lewis,
      displayName: "Lewis",
      displayNameFolded: "lewis",
      email: "lewis@example.test",
      emailFolded: "lewis@example.test",
      pinHash: fixturePinHash("4321"),
    });
    const photo = async (image: typeof soupPhoto, name: string) =>
      (await uploadImage(tx, { image: image!, names: { es: name } }, { fallbackLanguage: "es" }))
        .image.filename;
    const dish = (name: string, unitPrice: string, image?: string) =>
      createProduct(tx, {
        categoryId: null,
        name,
        customerName: { es: `${name} for guests` },
        kitchenName: `${name} for the kitchen`,
        pricingUnit: "each",
        unitPrice,
        image,
      });
    const menu = await createMenu(tx, { name: "Lunch" });
    const soup = await dish("Soup", "6.50", await photo(soupPhoto, "Soup photo"));
    const lemonade = await dish("Lemonade", "3.10");
    const lemon = await dish("Extra lemon", "2.20", await photo(lemonPhoto, "Lemon photo"));
    const flan = await dish("Flan", "4.40");
    const extras = await createExtraList(
      tx,
      {
        name: "Fruit",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: null,
        active: true,
        items: [{ productId: lemon.id, maxQuantity: 2, preselected: false, price: "0.50" }],
      },
      "es",
    );
    const label = (name: string) => ({
      name,
      customerName: null,
      kitchenName: null,
      available: true,
    });
    const options = await createOptionList(
      tx,
      {
        name: "Ice",
        customerName: null,
        kitchenName: null,
        defaultLabelId: null,
        active: true,
        labels: [label("With ice"), label("Without ice")],
      },
      "es",
    );
    await writeProductModifiers(tx, lemonade.id, [
      { kind: "extras", id: extras.id },
      { kind: "options", id: options.id },
    ]);
    const item = await addProductToMenu(tx, { menuId: menu.id, productId: soup.id });
    await addProductToMenu(tx, { menuId: menu.id, productId: lemonade.id });
    const desserts = await createSectionIn(tx, await requireMenuRoot(tx, menu.id), {
      internalName: "Desserts",
      image: await photo(sectionPhoto, "Desserts photo"),
    });
    await addProducts(tx, desserts.id, [flan.id]);
    const [zone] = await tx.select({ id: floorZones.id }).from(floorZones);
    await offerMenuThroughZone(tx, zone!.id, menu.id, { makeDefault: true });
    return { menuId: menu.id, soupItem: item.id };
  });
  const price = (grossPrice: string, db = source.db) =>
    withTransaction(db, (tx) => updateMenuItem(tx, lunch.menuId, lunch.soupItem, { grossPrice }));
  const publish = (personId = practice.administrator, db = source.db) =>
    withTransaction(db, async (tx) => {
      const { hash } = await previewMenu(tx, lunch.menuId);
      return publishMenu(tx, lunch.menuId, hash, personId);
    });
  const queue = (activatesAt: number, at = Date.now()) =>
    inSource(async (tx) => {
      const { hash } = await previewMenu(tx, lunch.menuId);
      return queueMenuPublication(tx, lunch.menuId, hash, new Date(activatesAt), lewis, {
        at: new Date(at),
      });
    });
  const importing = (bundle: ConfigurationBundle) => () =>
    setUpImporting(target, practice.importInto(bundle));
  return { ...practice, ...lunch, lewis, price, publish, queue, importing };
}

const soupPrice = (document: MenuDocument, itemId: string) =>
  Object.values(document.offers).find((offer) => offer.id === itemId)?.unitPrice;

/** What the till's zone offers, from the route it reads. */
async function tillOffers(venue: BillVenue) {
  const answer = await send(
    venue.app,
    venue.cookie,
    "GET",
    `/api/service-zones/${venue.zoneId}/offers`,
  );
  expect(answer.status).toBe(200);
  return answer.json as {
    defaultMenuId: string | null;
    menus: { id: string }[];
    offers: { id: string; menuId: string; unitPrice: string; available: boolean }[];
  };
}

it("sells the published price after an import, keeps the later draft, and publishes it next", async () => {
  const lunch = await lunchVenue();
  await lunch.price("7.05");
  await lunch.publish();
  await lunch.price("7.25");
  const published = await lunch.publish(lunch.lewis);
  await lunch.price("8.00");
  const before = (await inSource((tx) => readLiveMenu(tx, lunch.menuId)))!;
  const bundle = await lunch.exported();
  expect(bundle.tables.menu_versions!.map((row) => row.id)).toEqual([published.versionId]);
  expect(bundle.tables.menu_releases!.map((row) => row.version_id)).toEqual([published.versionId]);
  expect(new Set(bundle.tables.menu_version_images!.map((row) => row.version_id))).toEqual(
    new Set([published.versionId]),
  );

  const venue = await provisionBillVenue(target.db, { apply: lunch.importing(bundle) });
  const till = await tillOffers(venue);
  expect(till.defaultMenuId).toBe(lunch.menuId);
  expect(till.offers.find(({ id }) => id === lunch.soupItem)).toMatchObject({
    menuId: lunch.menuId,
    unitPrice: "7.25",
    available: true,
  });
  await inTarget(async (tx) => {
    expect(await readLiveMenu(tx, lunch.menuId)).toEqual(before);
    expect((await menuStatus(tx, [lunch.menuId])).get(lunch.menuId)).toMatchObject({
      state: "changed",
      version: 2,
    });
    const { document } = await previewMenu(tx, lunch.menuId);
    expect(soupPrice(document, lunch.soupItem)).toBe("8.00");
    const photos = await tx
      .select({ filename: mediaImages.filename })
      .from(menuVersionImages)
      .innerJoin(mediaImages, eq(mediaImages.filename, menuVersionImages.filename))
      .where(eq(menuVersionImages.versionId, published.versionId));
    expect(photos).toHaveLength(3);
  });

  const { tabId } = await seatedWith({ ...venue, offerFor: () => lunch.soupItem }, "Soup");
  await takeCashContribution(venue, tabId, "7.25");
  expect(
    await target.db
      .select({ total: sales.total })
      .from(sales)
      .where(eq(sales.workingOrderId, tabId)),
  ).toEqual([{ total: 725 }]);

  expect(await lunch.publish(venue.adminId, target.db)).toMatchObject({ number: 3 });
  const now = (await inTarget((tx) => readLiveMenu(tx, lunch.menuId)))!;
  expect(soupPrice(now.document, lunch.soupItem)).toBe("8.00");
});

it("keeps who published, giving the exporting person's editions to the new administrator", async () => {
  const lunch = await lunchVenue();
  await lunch.publish();
  await lunch.price("9.10");
  await lunch.queue(Date.now() + 24 * HOUR);
  await lunch.importing(await lunch.exported())();
  const [owner] = await target.db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.displayName, "Alice"));
  expect(owner!.id).not.toBe(lunch.administrator);
  expect(
    await target.db
      .select({ number: menuVersions.number, by: menuVersions.createdBy })
      .from(menuVersions)
      .orderBy(menuVersions.number),
  ).toEqual([
    { number: 1, by: owner!.id },
    { number: 2, by: lunch.lewis },
  ]);
  expect(target.db.all(sql`pragma foreign_key_check`)).toEqual([]);
});

it("keeps tomorrow's publication planned, and answers one whose time has passed as live", async () => {
  const lunch = await lunchVenue();
  await lunch.price("7.25");
  await lunch.queue(Date.now() - HOUR, Date.now() - 2 * HOUR);
  await lunch.price("9.10");
  const tomorrow = await lunch.queue(Date.now() + 24 * HOUR);
  const bundle = await lunch.exported();
  expect(bundle.tables.menu_releases!.map((row) => row.state).sort()).toEqual(["live", "queued"]);

  await lunch.importing(bundle)();
  await inTarget(async (tx) => {
    const live = (await readLiveMenu(tx, lunch.menuId))!;
    expect(soupPrice(live.document, lunch.soupItem)).toBe("7.25");
    const { editions } = await listMenuPublications(tx, lunch.menuId);
    expect(editions.filter(({ state }) => state === "queued")).toMatchObject([
      { versionId: tomorrow.versionId, activatesAt: tomorrow.activatesAt },
    ]);
    const then = await readLiveMenu(tx, lunch.menuId, new Date(Date.now() + 25 * HOUR));
    expect(soupPrice(then!.document, lunch.soupItem)).toBe("9.10");
  });
});

it("reads a publication that fell due on its way as live", async () => {
  const lunch = await lunchVenue();
  await lunch.queue(Date.now() - HOUR, Date.now() - 2 * HOUR);
  const bundle = await lunch.exported();
  expect(bundle.tables.menu_releases!.map((row) => row.state)).toEqual(["queued"]);
  const venue = await provisionBillVenue(target.db, { apply: lunch.importing(bundle) });
  expect((await tillOffers(venue)).defaultMenuId).toBe(lunch.menuId);
});

it("leaves a menu that was never published unpublished", async () => {
  const lunch = await lunchVenue();
  const bundle = await lunch.exported();
  expect(bundle.tables.menu_versions).toEqual([]);
  await lunch.importing(bundle)();
  expect(await inTarget((tx) => readLiveMenu(tx, lunch.menuId))).toBeNull();
});

it("leaves an edition behind whole when a set menu it sells was deleted since, and offers none of it", async () => {
  const lunch = await lunchVenue();
  const other = await inSource(async (tx) => {
    const { id } = await createMenu(tx, { name: "Snacks" });
    const { hash } = await previewMenu(tx, id);
    return { id, ...(await publishMenu(tx, id, hash, lunch.lewis)) };
  });
  await inSource(async (tx) => {
    const fish = await createProduct(tx, {
      categoryId: null,
      name: "Fish",
      pricingUnit: "each",
      unitPrice: "11.30",
    });
    const course = randomUUID();
    await tx.run(
      sql`insert into kitchen_courses (id, name, display_order, created_at)
        values (${course}, 'Mains', 1, '2026-12-01T00:00:00.000Z')`,
    );
    await tx.run(sql`update products set course_id = ${course} where id = ${fish.id}`);
    const daily = await createMenu(tx, { kind: "set_menu", name: "Daily", setPrice: "14.00" });
    await addSetMenuDishes(tx, daily.id, [{ productId: fish.id, excludedVariantIds: [] }]);
    const root = await requireMenuRoot(tx, lunch.menuId);
    await addMember(tx, root, { kind: "set_menu", menuId: daily.id });
    const { hash } = await previewMenu(tx, lunch.menuId);
    const { versionId } = await publishMenu(tx, lunch.menuId, hash, lunch.lewis);
    const [row] = await tx.select().from(menuVersions).where(eq(menuVersions.id, versionId));
    expect(Object.keys(row!.document.setMenus!)).toEqual([daily.id]);
    await deleteMenu(tx, daily.id, lunch.lewis);
  });

  const bundle = await lunch.exported();
  expect(bundle.tables.menu_versions!.map((row) => row.id)).toEqual([other.versionId]);
  expect(bundle.tables.menu_releases!.map((row) => row.version_id)).toEqual([other.versionId]);
  expect(bundle.tables.menu_version_images).toEqual([]);
  const venue = await provisionBillVenue(target.db, { apply: lunch.importing(bundle) });
  expect(await inTarget((tx) => readLiveMenu(tx, lunch.menuId))).toBeNull();
  expect(await inTarget((tx) => readLiveMenu(tx, other.id))).toMatchObject({ number: 1 });
  const till = await tillOffers(venue);
  expect(till.menus.map(({ id }) => id)).not.toContain(lunch.menuId);
  expect(till.offers.map(({ id }) => id)).not.toContain(lunch.soupItem);
  await expect(seatedWith({ ...venue, offerFor: () => lunch.soupItem }, "Soup")).rejects.toThrow(
    "ordering answered 400",
  );
});

it.each<[string, (document: MenuDocument) => object, boolean]>([
  ["changed by hand", (d) => ({ ...d, menuName: "Changed" }), false],
  ["in another format", (d) => ({ ...d, format: 8 }), true],
  ["naming another menu", (d) => ({ ...d, menuId: randomUUID() }), true],
])("refuses an edition %s, and leaves no venue", async (_what, change, hashed) => {
  const lunch = await lunchVenue();
  await lunch.publish();
  const bundle = await lunch.exported();
  const row = bundle.tables.menu_versions![0]!;
  const document = change(JSON.parse(String(row.document)) as MenuDocument) as MenuDocument;
  row.document = JSON.stringify(document);
  if (hashed) row.content_hash = menuDocumentHash(document);
  await expect(lunch.importing(bundle)()).rejects.toMatchObject({
    code: "setup.request_invalid",
    params: { field: "menu_versions.document" },
  });
  expect(target.db.all(sql`select 1 from nodes`)).toEqual([]);
});

it("leaves no venue after an import cut off between an edition and its release, then imports it", async () => {
  const lunch = await lunchVenue();
  const { versionId } = await lunch.publish();
  const bundle = await lunch.exported();
  target.db.run(
    sql.raw(`create trigger cut_off before insert on menu_releases
      when exists (select 1 from menu_versions where id = new.version_id)
      begin select raise(abort, 'cut off before the release'); end`),
  );
  try {
    await expect(lunch.importing(bundle)()).rejects.toThrow("cut off before the release");
  } finally {
    target.db.run(sql`drop trigger cut_off`);
  }
  const [{ file }] = target.db.all<{ file: string }>(
    sql`select file from pragma_database_list where name = 'main'`,
  ) as [{ file: string }];
  const reopened = new DatabaseSync(file, { readOnly: true });
  try {
    for (const name of ["taxpayer", "nodes", ...Object.keys(bundle.tables)])
      expect(reopened.prepare(`select count(*) as n from "${name}"`).get(), name).toEqual({ n: 0 });
  } finally {
    reopened.close();
  }

  await lunch.importing(bundle)();
  expect(
    await target.db
      .select({ id: menuReleases.versionId, state: menuReleases.state })
      .from(menuReleases),
  ).toEqual([{ id: versionId, state: "live" }]);
});
