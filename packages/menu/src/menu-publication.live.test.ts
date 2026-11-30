import { eq } from "drizzle-orm";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { beforeEach, afterEach, expect, it } from "vitest";
import { installChangeFeed, products, subscribeToChanges, withTransaction } from "@waitron/db";
import { useMenuDb } from "../test/fixtures.js";
import { menusFixture } from "../test/menus-fixture.js";
import { MENU_CHANGE_SOURCES } from "./classification.js";
import { previewMenu, publishMenu } from "./menu-publication.js";
import { activateDueMenuPublications, queueMenuPublication } from "./menu-schedule.js";
import { createMenu, updateMenuDetails, updateProduct } from "./operations.js";
import { addSetMenuDishes } from "./set-menus.js";
import { addMember, removeMember } from "./sections.js";
import * as menu from "./index.js";

// A file of its own: the triggers `installChangeFeed` puts on the suite's database stay there for
// every later test in the file.
const fx = useMenuDb();
beforeEach(async () => {
  await seedPerson(fx.db, { id: "person-1", displayName: "Test person-1" });
  await seedPerson(fx.db, { id: "manager-ana", displayName: "Test manager-ana" });
});

let unsubscribe = (): void => {};
afterEach(() => unsubscribe());

it("announces a publish to live subscribers, so another tab's menu status refreshes", async () => {
  const f = await menusFixture(fx.db);
  await installChangeFeed(fx.db, MENU_CHANGE_SOURCES);
  const types = new Set<string>();
  unsubscribe = subscribeToChanges((change) => {
    for (const resource of change.resources) types.add(resource.type);
  });
  const { hash } = await withTransaction(fx.db, (tx) => previewMenu(tx, f.lunch));
  expect(types).toEqual(new Set());
  await withTransaction(fx.db, (tx) => publishMenu(tx, f.lunch, hash, "person-1"));
  expect(types).toContain("menu_releases");
  expect(types).toContain("menu_versions");
});

it("announces an activation to live subscribers, so a menu that went live by schedule refreshes", async () => {
  const f = await menusFixture(fx.db);
  await installChangeFeed(fx.db, MENU_CHANGE_SOURCES);
  const queuedAt = new Date("2026-10-07T08:00:00.000Z");
  const activatesAt = new Date("2026-10-08T06:00:00.000Z");
  const first = await withTransaction(fx.db, (tx) => previewMenu(tx, f.lunch));
  await withTransaction(fx.db, (tx) =>
    publishMenu(tx, f.lunch, first.hash, "person-1", { at: queuedAt }),
  );
  await withTransaction(fx.db, (tx) => updateProduct(tx, f.soup, { unitPrice: "5.50" }));
  const second = await withTransaction(fx.db, (tx) => previewMenu(tx, f.lunch));
  await withTransaction(fx.db, (tx) =>
    queueMenuPublication(tx, f.lunch, second.hash, activatesAt, "manager-ana", { at: queuedAt }),
  );
  const types = new Set<string>();
  unsubscribe = subscribeToChanges((change) => {
    for (const resource of change.resources) types.add(resource.type);
  });
  await withTransaction(fx.db, (tx) => activateDueMenuPublications(tx, activatesAt));
  expect(types).toEqual(new Set(["menu_releases"]));
});

it("chooses the newest live copy, including due releases, and breaks simultaneous releases by menu id", async () => {
  const f = await menusFixture(fx.db);
  const [first, second, due, removed] = [1, 2, 3, 4].map(
    (day) => new Date(Date.UTC(2026, 10, day, 12)),
  ) as [Date, Date, Date, Date];
  await withTransaction(fx.db, async (tx) => {
    const set = await createMenu(tx, { name: "Daily set", kind: "set_menu", setPrice: "14.00" });
    await tx.update(products).set({ courseId: f.course }).where(eq(products.id, f.soup));
    await addSetMenuDishes(tx, set.id, [{ productId: f.soup, excludedVariantIds: [] }]);
    const ref = { kind: "set_menu", menuId: set.id } as const;
    const lunch = await addMember(tx, f.lunchRoot, ref);
    const dinner = await addMember(tx, f.dinnerRoot, ref);
    const publish = async (id: string, at: Date) =>
      publishMenu(tx, id, (await previewMenu(tx, id)).hash, "person-1", { at });
    const read = async (at: Date) => (await menu.readLiveSetMenu(tx, set.id, at))?.terms.price;
    await queueMenuPublication(
      tx,
      f.lunch,
      (await previewMenu(tx, f.lunch)).hash,
      due,
      "person-1",
      { at: first },
    );
    await updateMenuDetails(tx, set.id, { setPrice: "16.00" });
    await publish(f.dinner, second);
    expect(await read(second)).toBe("16.00");
    expect(await read(due)).toBe("14.00");
    await removeMember(tx, f.lunchRoot, lunch.id);
    expect(await read(due)).toBe("14.00");
    await publish(f.lunch, removed);
    expect(await read(removed)).toBe("16.00");
    const again = await addMember(tx, f.lunchRoot, ref);
    await updateMenuDetails(tx, set.id, { setPrice: "18.00" });
    await publish(f.lunch, removed);
    await updateMenuDetails(tx, set.id, { setPrice: "20.00" });
    await publish(f.dinner, removed);
    expect(await read(removed)).toBe(f.lunch < f.dinner ? "18.00" : "20.00");
    await removeMember(tx, f.dinnerRoot, dinner.id);
    await removeMember(tx, f.lunchRoot, again.id);
    await publish(f.dinner, removed);
    await publish(f.lunch, removed);
    expect(await read(removed)).toBeUndefined();
  });
});
