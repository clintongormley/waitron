import type { SQL } from "drizzle-orm";
import type { SelectedFields } from "drizzle-orm/sqlite-core";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, stampDeployment, withNodeTransaction } from "@waitron/db";
import type { Database } from "@waitron/db";
import { NODE_MIGRATIONS, setNodeMode, setPrimaryRoleTx, setSingletonRole } from "@waitron/node-db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createDeploymentHolders, refreshDeploymentHolders } from "./deployment-holders.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS, NODE_MIGRATIONS],
  timeoutMs: 60_000,
});

const NODE = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

let db: Database;
beforeAll(() => {
  db = suite.db;
});

describe("refreshDeploymentHolders", () => {
  it("re-reads both axes from the database into the holder", async () => {
    await stampDeployment(db, "preproduction");
    await setNodeMode({ venue: db, node: suite.node }, NODE, "primary", "promote");
    await setSingletonRole({ venue: db, node: suite.node }, NODE, "secondary", "fenced"); // a local secondary: (primary, secondary)

    // A holder built from a STALE snapshot...
    const holders = createDeploymentHolders("mirror", "primary");
    expect(holders.mode.current).toBe("mirror");
    expect(holders.singletonRole.current).toBe("primary");

    await refreshDeploymentHolders(suite.node, NODE, holders);
    expect(holders.mode.current).toBe("primary");
    expect(holders.singletonRole.current).toBe("secondary");

    // ...and it tracks a subsequent write.
    await setSingletonRole({ venue: db, node: suite.node }, NODE, "primary", "fenced");
    await refreshDeploymentHolders(suite.node, NODE, holders);
    expect(holders.singletonRole.current).toBe("primary");
  });

  it("publishes a coherent role when promotion commits during the refresh", async () => {
    const node = suite.node;
    await stampDeployment(db, "preproduction");
    await setNodeMode({ venue: db, node }, NODE, "mirror", "adopt");

    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let written = false;
    const promoting = withNodeTransaction(node, async (tx) => {
      await setPrimaryRoleTx(tx, NODE, "promote");
      written = true;
      await held;
    });

    // Let only the first role read see the old row. A second query would see the committed promotion.
    let firstReadStarted = false;
    const nodeDuringPromotion = new Proxy(node, {
      get(target, property, receiver) {
        if (property !== "select" || firstReadStarted) {
          return Reflect.get(target, property, receiver) as unknown;
        }
        firstReadStarted = true;
        return (fields: SelectedFields) => ({
          from: (table: Parameters<ReturnType<typeof target.select>["from"]>[0]) => ({
            where: async (condition: SQL | undefined) => {
              const rows = await target.select(fields).from(table).where(condition);
              release();
              await promoting;
              return rows;
            },
          }),
        });
      },
    });
    const holders = createDeploymentHolders("primary", "secondary");
    try {
      await Promise.race([vi.waitFor(() => expect(written).toBe(true)), promoting]);
      await refreshDeploymentHolders(nodeDuringPromotion, NODE, holders);
      expect([holders.mode.current, holders.singletonRole.current]).toEqual([
        "mirror",
        "secondary",
      ]);
    } finally {
      release();
      await promoting;
    }
    await refreshDeploymentHolders(node, NODE, holders);
    expect([holders.mode.current, holders.singletonRole.current]).toEqual(["primary", "primary"]);
  });
});
