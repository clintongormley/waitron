import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { devices } from "./schema/devices.js";
import { menus } from "./schema/menus.js";
import { afterEach, describe, expect, it } from "vitest";
import type { ResourceChange } from "@waitron/shared";
import { installChangeFeed } from "./change-feed.js";
import { noteChange, subscribeToChanges } from "./change-log.js";
import { CORE_CHANGE_SOURCES } from "./classification.js";
import { CORE_MIGRATIONS } from "./migrations.js";
import { withTransaction } from "./tenancy.js";
import type { Transaction } from "./client.js";
import { seedDevice, seedTaxpayer, seedVenue } from "./testing/seed.js";
import { useVenueDb } from "./testing/venue-db.js";

async function insertMenu(tx: Transaction): Promise<string> {
  const id = randomUUID();
  await tx.insert(menus).values({ id, name: id });
  return id;
}

describe("the change log", () => {
  // One venue file and one handle. The change triggers write their row in the caller's own
  // transaction and `withTransaction` reads it back on the same connection, so nothing here
  // crosses a connection and there is no second session to keep in the dark.
  const suite = useVenueDb({
    migrations: [CORE_MIGRATIONS],
    setup: (db) => installChangeFeed(db, CORE_CHANGE_SOURCES),
  });

  const unsubscribes: (() => void)[] = [];
  afterEach(() => {
    while (unsubscribes.length > 0) unsubscribes.pop()!();
  });

  /** Subscribes for the duration of one test and returns the list the listener appends to. */
  function collect(): ResourceChange[] {
    const seen: ResourceChange[] = [];
    unsubscribes.push(subscribeToChanges((change) => seen.push(change)));
    return seen;
  }

  it("publishes a change only after the transaction commits", async () => {
    const seen = collect();
    let id = "";
    await withTransaction(suite.db, async (tx) => {
      id = await insertMenu(tx);
      // Still open: a listener that had already seen this would be reporting a change that the
      // rollback case below proves may never happen.
      expect(seen).toEqual([]);
    });
    expect(seen).toEqual([{ resources: [{ type: "menus", id }] }]);
  });

  it("publishes nothing when the transaction rolls back", async () => {
    const seen = collect();
    await expect(
      withTransaction(suite.db, async (tx) => {
        await insertMenu(tx);
        throw new Error("deliberate");
      }),
    ).rejects.toThrow("deliberate");
    expect(seen).toEqual([]);
  });

  it("publishes an explicit resource notice with its payload after commit", async () => {
    const seen = collect();
    await withTransaction(suite.db, async (tx) => {
      await noteChange(tx, { resources: [{ type: "menu_released", id: "release-1" }] });
      expect(seen).toEqual([]);
    });
    expect(seen).toEqual([{ resources: [{ type: "menu_released", id: "release-1" }] }]);
  });

  it("stops delivering to a listener that has unsubscribed", async () => {
    const seen = collect();
    const dropped: ResourceChange[] = [];
    const unsubscribe = subscribeToChanges((change) => dropped.push(change));
    unsubscribe();
    await withTransaction(suite.db, async (tx) => {
      await insertMenu(tx);
    });
    // `seen` is the control: the change WAS delivered, to the listener still registered.
    expect(seen).toHaveLength(1);
    expect(dropped).toEqual([]);
  });

  it.each([
    ["last seen", { lastSeenAt: "2027-01-02T10:00:00.000Z" }, "devices.seen"],
    [
      "battery",
      { batteryLevel: 40, batteryCharging: true, batteryReportedAt: "2027-01-02T10:00:00.000Z" },
      "devices.seen",
    ],
    ["name", { label: "Bar till" }, "devices"],
    [
      "name and last seen together",
      { label: "Bar till", lastSeenAt: "2027-01-02T10:00:00.000Z" },
      "devices",
    ],
    ["active mark", { active: false }, "devices"],
  ])("publishes the right type when a device's %s is written", async (_what, values, type) => {
    await seedTaxpayer(suite.db);
    await seedVenue(suite.db);
    const { deviceId } = await withTransaction(suite.db, (tx) => seedDevice(tx));
    const seen = collect();
    await withTransaction(suite.db, async (tx) => {
      await tx.update(devices).set(values).where(eq(devices.id, deviceId));
    });
    const notice = { resources: [{ type, id: deviceId }] };
    expect(seen).toEqual([notice, notice]); // An update announces the old row, then the new one.
  });
});
