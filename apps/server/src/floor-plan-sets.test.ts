import { floorLabelSuffix } from "./testing/floor-label.js";
import { randomUUID } from "node:crypto";
import { and, isNotNull, isNull, eq, inArray } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  floorPlanPlacements,
  floorPlans,
  floorPlanSets,
  floorResetTables,
  type Transaction,
  todayColumns,
  diningTables,
  floorZones,
} from "@waitron/db";
import type { TableRemoval } from "@waitron/module";
import { createDepartment, createServiceZone, addFloorPlanSet } from "@waitron/venue-service";
import { readLayout, saveLayout, type ZonePlanSave } from "./floor-plan.js";
import { floorPlanSetsFor, layoutCounts } from "./floor-plan-sets.js";
import { floorDeletionFor } from "./floor-delete.js";
import { resetZone } from "./floor-today-store.js";
import { inTx, setupPartyVenue, type PartyVenue } from "./testing/party-venue.js";
import "./errors.js";

let v: PartyVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    v = await setupPartyVenue(db);
  },
});

const NOW = new Date("2026-10-11T12:00:00Z");
const NONE: readonly TableRemoval[] = [];
const PLACE = { x: 0, y: 0, width: 8, height: 8, shape: "rect" as const, rotation: 0 };

type SaveEntry = ZonePlanSave["tables"][number];

function fresh(label: string): string {
  return `${label}-${floorLabelSuffix()}`;
}

function entry(key: string, label: string, extra: Partial<SaveEntry> = {}): SaveEntry {
  return { key, label, seats: 4, fixed: false, placement: PLACE, partKeys: [], ...extra };
}

const sets = () => floorPlanSetsFor();

/** A department with zone Inside and sets Standard (its default) and Dinner. */
async function department() {
  return inTx(v, async (tx) => {
    const dept = await createDepartment(tx, { name: fresh("Dept"), orderStart: "table" });
    const inside = await createServiceZone(tx, {
      name: fresh("Inside"),
      departmentId: dept.id,
      orderStart: "table",
    });
    const standard = await addSet(tx, dept.id, "Standard");
    const dinner = await addSet(tx, dept.id, "Dinner");
    return { departmentId: dept.id, zoneId: inside.id, standard, dinner };
  });
}

async function addSet(tx: Transaction, departmentId: string, name: string): Promise<string> {
  const setId = await addFloorPlanSet(tx, { departmentId, name });
  return setId;
}

function save(setId: string, zoneId: string, input: ZonePlanSave) {
  return inTx(v, (tx) => saveLayout(tx, NONE, { setId, zoneId }, input, NOW));
}

/** Inside's tables 1–12 and the joined table 4+5, placed as `placed` says. */
function inside(placed: readonly string[]) {
  const labels = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "4+5"];
  return labels.map((id) => ({
    id,
    placed: placed.includes(id),
    partOf: id === "4" || id === "5" ? "4+5" : null,
  }));
}

describe("layoutCounts", () => {
  it("counts Inside's Standard layout: 1–12 placed, 4+5 off", () => {
    expect(
      layoutCounts(inside(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"])),
    ).toEqual({ onPlan: 12, spare: 0 });
  });

  it("counts Inside's Dinner layout: 4+5 placed, 4 and 5 off", () => {
    expect(
      layoutCounts(inside(["1", "2", "3", "4+5", "6", "7", "8", "9", "10", "11", "12"])),
    ).toEqual({ onPlan: 11, spare: 0 });
  });

  it("counts a placed part of a placed joined table once", () => {
    expect(layoutCounts(inside(["4+5", "4", "5"]))).toEqual({ onPlan: 1, spare: 10 });
  });

  it("counts Inside's Private party layout: 4+5, 1, 2 and 3 placed", () => {
    expect(layoutCounts(inside(["4+5", "1", "2", "3"]))).toEqual({ onPlan: 4, spare: 7 });
  });

  it("counts an unplaced part of a joined table that has come apart as a spare", () => {
    expect(layoutCounts(inside(["4"]))).toEqual({ onPlan: 1, spare: 11 });
  });

  it("counts an unplaced joined table with no placed part as one spare", () => {
    expect(layoutCounts(inside([]))).toEqual({ onPlan: 0, spare: 11 });
  });

  it("counts the Terrace's Standard layout: T1–T10 of 16", () => {
    const tables = Array.from({ length: 16 }, (_, i) => ({
      id: `T${i + 1}`,
      placed: i < 10,
      partOf: null,
    }));
    expect(layoutCounts(tables)).toEqual({ onPlan: 10, spare: 6 });
  });
});

describe("the floor plan sets port", () => {
  it("creates an empty set", async () => {
    const d = await department();
    const setId = await inTx(v, (tx) =>
      addFloorPlanSet(tx, { departmentId: d.departmentId, name: "Empty" }),
    );
    const rows = await inTx(v, (tx) =>
      tx.select().from(floorPlanSets).where(eq(floorPlanSets.id, setId)),
    );
    expect(rows).toEqual([
      { id: setId, departmentId: d.departmentId, name: "Empty", isDefault: false },
    ]);
    const layouts = await inTx(v, (tx) =>
      tx.select().from(floorPlans).where(eq(floorPlans.setId, setId)),
    );
    expect(layouts).toEqual([]);
  });

  it("copies a set's layouts", async () => {
    const d = await department();
    const { ids } = await save(d.dinner, d.zoneId, {
      revision: 0,
      tables: [entry("a", fresh("1")), entry("b", fresh("2"), { placement: { ...PLACE, x: 20 } })],
    });
    const first = await inTx(v, (tx) => readLayout(tx, { setId: d.dinner, zoneId: d.zoneId }));
    await save(d.dinner, d.zoneId, {
      revision: first.revision,
      tables: first.tables.map((t) => ({
        id: t.id,
        key: t.id,
        label: t.label,
        seats: t.seats,
        fixed: t.fixed,
        placement: t.id === ids.a ? null : { ...PLACE, x: 30 },
        partKeys: [],
      })),
    });
    const dinner = await inTx(v, (tx) => readLayout(tx, { setId: d.dinner, zoneId: d.zoneId }));
    expect(dinner.revision).toBeGreaterThan(1);
    expect(dinner.tables.find((t) => t.id === ids.a)!.keptSize).toEqual({ width: 8, height: 8 });

    const bar = await inTx(v, (tx) =>
      createServiceZone(tx, {
        name: fresh("Bar"),
        departmentId: d.departmentId,
        orderStart: "table",
      }),
    );
    await save(d.dinner, bar.id, { revision: 0, tables: [] });

    const late = await inTx(v, async (tx) => {
      const setId = await addSet(tx, d.departmentId, "Late");
      await sets().copyLayouts(tx, d.dinner, setId);
      return setId;
    });

    const copied = await inTx(v, (tx) => readLayout(tx, { setId: late, zoneId: d.zoneId }));
    expect(copied.revision).toBe(1);
    expect(copied.tables).toEqual(dinner.tables);
    expect(
      (await inTx(v, (tx) => readLayout(tx, { setId: d.dinner, zoneId: d.zoneId }))).tables,
    ).toEqual(dinner.tables);
    const emptyCopy = await inTx(v, (tx) => readLayout(tx, { setId: late, zoneId: bar.id }));
    expect(emptyCopy).toMatchObject({ revision: 1, tables: [] });
  });

  it("copies each zone's layout onto that zone, in statements that do not grow with the zones", async () => {
    const statementsToCopy = async (zoneCount: number) => {
      const d = await department();
      const zoneIds = [d.zoneId];
      for (let i = 1; i < zoneCount; i++)
        zoneIds.push(
          (
            await inTx(v, (tx) =>
              createServiceZone(tx, {
                name: fresh("Room"),
                departmentId: d.departmentId,
                orderStart: "table",
              }),
            )
          ).id,
        );
      for (const [i, zoneId] of zoneIds.entries()) {
        await save(d.dinner, zoneId, {
          revision: 0,
          tables: [
            entry("a", fresh(`A${i}`), { placement: { ...PLACE, x: 10 * i } }),
            entry("b", fresh(`B${i}`), { placement: { ...PLACE, y: 10 * i } }),
          ],
        });
        const saved = await inTx(v, (tx) => readLayout(tx, { setId: d.dinner, zoneId }));
        await save(d.dinner, zoneId, {
          revision: saved.revision,
          tables: saved.tables.map((t, n) => ({
            id: t.id,
            key: t.id,
            label: t.label,
            seats: t.seats,
            fixed: t.fixed,
            placement: n === 0 ? null : { ...PLACE, x: 5 + i },
            partKeys: [],
          })),
        });
      }
      const { late, statements } = await inTx(v, async (tx) => {
        const setId = await addSet(tx, d.departmentId, "Late");
        const session = (
          tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
        ).session;
        const spy = vi.spyOn(session, "prepareQuery");
        try {
          await sets().copyLayouts(tx, d.dinner, setId);
          return { late: setId, statements: spy.mock.calls.length };
        } finally {
          spy.mockRestore();
        }
      });
      for (const zoneId of zoneIds) {
        const source = await inTx(v, (tx) => readLayout(tx, { setId: d.dinner, zoneId }));
        const copied = await inTx(v, (tx) => readLayout(tx, { setId: late, zoneId }));
        expect(copied.revision).toBe(1);
        expect(copied.tables).toEqual(source.tables);
        expect(source.tables.some((t) => t.keptSize !== null)).toBe(true);
      }
      return statements;
    };
    expect(await statementsToCopy(3)).toBe(await statementsToCopy(1));
  });

  it("refuses a copy from or to a set that does not exist", async () => {
    const d = await department();
    const unknown = randomUUID();
    for (const [from, to] of [
      [unknown, d.dinner],
      [d.dinner, unknown],
    ] as const) {
      await expect(inTx(v, (tx) => sets().copyLayouts(tx, from, to))).rejects.toMatchObject({
        code: "floor_plan_set.not_found",
        params: { setId: unknown },
      });
    }
  });

  it("reads each zone's table count and each layout's revision and counts", async () => {
    const d = await department();
    const { ids } = await save(d.dinner, d.zoneId, {
      revision: 0,
      tables: [
        entry("a", fresh("1")),
        entry("b", fresh("2")),
        entry("c", fresh("3"), { placement: null }),
      ],
    });
    await inTx(v, async (tx) => {
      const [plan] = await tx
        .select()
        .from(floorPlans)
        .where(and(eq(floorPlans.zoneId, d.zoneId), eq(floorPlans.setId, d.dinner)));
      await tx.insert(floorPlanPlacements).values({
        planId: plan!.id,
        planTableId: ids.c!,
        width: 4,
        height: 6,
      });
    });
    const empty = await inTx(v, (tx) =>
      addFloorPlanSet(tx, { departmentId: d.departmentId, name: "Empty" }),
    );
    const other = await inTx(v, (tx) =>
      createServiceZone(tx, {
        name: fresh("Bar"),
        departmentId: d.departmentId,
        orderStart: "table",
      }),
    );

    const read = await inTx(v, (tx) =>
      sets().readLayouts(
        tx,
        [d.zoneId, other.id],
        [
          { setId: d.dinner, zoneId: d.zoneId },
          { setId: d.dinner, zoneId: other.id },
          { setId: empty, zoneId: d.zoneId },
          { setId: empty, zoneId: other.id },
        ],
      ),
    );

    expect([...read.tableCounts]).toEqual([
      [d.zoneId, 3],
      [other.id, 0],
    ]);
    expect(read.layouts).toEqual([
      { setId: d.dinner, zoneId: d.zoneId, revision: 1, onPlan: 2, spare: 1 },
      { setId: d.dinner, zoneId: other.id, revision: 0, onPlan: 0, spare: 0 },
      { setId: empty, zoneId: d.zoneId, revision: 0, onPlan: 0, spare: 3 },
      { setId: empty, zoneId: other.id, revision: 0, onPlan: 0, spare: 0 },
    ]);
    expect(await inTx(v, (tx) => sets().readLayouts(tx, [d.zoneId], []))).toEqual({
      tableCounts: new Map([[d.zoneId, 3]]),
      layouts: [],
    });
    expect(await inTx(v, (tx) => sets().readLayouts(tx, [], []))).toEqual({
      tableCounts: new Map(),
      layouts: [],
    });
  });

  it("counts a zone's tables, joined ones included, without reading parts when asked for no layout", async () => {
    const d = await department();
    await save(d.dinner, d.zoneId, {
      revision: 0,
      tables: [
        entry("a", fresh("1"), { placement: null }),
        entry("b", fresh("2"), { placement: null }),
        entry("ab", fresh("1+2"), { partKeys: ["a", "b"] }),
      ],
    });
    const read = await inTx(v, async (tx) => {
      const session = (
        tx as unknown as { session: { prepareQuery: (...args: never[]) => unknown } }
      ).session;
      const spy = vi.spyOn(session, "prepareQuery");
      try {
        const counts = await sets().readLayouts(tx, [d.zoneId], []);
        return {
          counts,
          sql: spy.mock.calls.map(([q]) => (q as unknown as { sql: string }).sql),
        };
      } finally {
        spy.mockRestore();
      }
    });
    expect(read.counts).toEqual({ tableCounts: new Map([[d.zoneId, 3]]), layouts: [] });
    expect(read.sql.filter((q) => q.includes("part_of_table_id"))).toEqual([]);
  });

  it("reads only the layouts of the pairs asked for", async () => {
    const d = await department();
    await save(d.dinner, d.zoneId, {
      revision: 0,
      tables: [entry("a", fresh("1")), entry("b", fresh("2"), { placement: null })],
    });
    const empty = await inTx(v, (tx) =>
      addFloorPlanSet(tx, { departmentId: d.departmentId, name: "Empty" }),
    );
    const other = await inTx(v, (tx) =>
      createServiceZone(tx, {
        name: fresh("Bar"),
        departmentId: d.departmentId,
        orderStart: "table",
      }),
    );

    const read = await inTx(v, (tx) =>
      sets().readLayouts(
        tx,
        [d.zoneId, other.id],
        [
          { setId: empty, zoneId: other.id },
          { setId: d.dinner, zoneId: d.zoneId },
        ],
      ),
    );

    expect([...read.tableCounts]).toEqual([
      [d.zoneId, 2],
      [other.id, 0],
    ]);
    expect(read.layouts).toEqual([
      { setId: empty, zoneId: other.id, revision: 0, onPlan: 0, spare: 0 },
      { setId: d.dinner, zoneId: d.zoneId, revision: 1, onPlan: 1, spare: 1 },
    ]);
  });

  it("lists zones showing today's set by name even when saved positions disagree", async () => {
    const d = await department();
    const patio = await inTx(v, async (tx) => {
      const zone = await createServiceZone(tx, {
        name: fresh("Patio"),
        departmentId: d.departmentId,
        orderStart: "table",
      });
      await tx.update(floorZones).set({ displayOrder: -1 }).where(eq(floorZones.id, zone.id));
      return zone;
    });
    for (const zoneId of [d.zoneId, patio.id]) {
      await save(d.dinner, zoneId, { revision: 0, tables: [entry("a", fresh("1"))] });
      await inTx(v, (tx) =>
        resetZone(tx, NONE, zoneId, NOW, { setId: d.dinner, occurrence: null }),
      );
    }
    expect(await inTx(v, (tx) => sets().zonesShowing(tx, d.dinner))).toEqual([d.zoneId, patio.id]);
    expect(await inTx(v, (tx) => sets().zonesShowing(tx, d.standard))).toEqual([]);
  });

  it("removes a set and nulls today's record", async () => {
    const d = await department();
    await save(d.dinner, d.zoneId, {
      revision: 0,
      tables: [entry("a", fresh("1")), entry("b", fresh("2"))],
    });
    const dinner = await inTx(v, (tx) => readLayout(tx, { setId: d.dinner, zoneId: d.zoneId }));
    await save(d.dinner, d.zoneId, {
      revision: dinner.revision,
      tables: dinner.tables.map((t, i) => ({
        id: t.id,
        key: t.id,
        label: t.label,
        seats: t.seats,
        fixed: t.fixed,
        placement: i === 0 ? null : t.placement,
        partKeys: [],
      })),
    });
    await inTx(v, (tx) =>
      resetZone(tx, NONE, d.zoneId, NOW, { setId: d.dinner, occurrence: null }),
    );
    const before = await inTx(v, async (tx) => {
      const reset = await tx
        .select()
        .from(floorResetTables)
        .where(eq(floorResetTables.zoneId, d.zoneId));
      const live = await tx
        .select(todayColumns)
        .from(diningTables)
        .where(eq(diningTables.onFloor, true));
      return { reset, live };
    });
    expect(before.reset.length).toBe(2);
    const plans = await inTx(v, (tx) =>
      tx.select({ id: floorPlans.id }).from(floorPlans).where(eq(floorPlans.setId, d.dinner)),
    );
    const planIds = plans.map((p) => p.id);
    expect(
      await inTx(v, (tx) =>
        tx
          .select()
          .from(floorPlanPlacements)
          .where(
            and(inArray(floorPlanPlacements.planId, planIds), isNotNull(floorPlanPlacements.x)),
          ),
      ),
    ).toHaveLength(1);

    await inTx(v, async (tx) => {
      await floorDeletionFor(NONE).removeSets(tx, [d.dinner]);
    });

    const after = await inTx(v, async (tx) => ({
      sets: await tx.select().from(floorPlanSets).where(eq(floorPlanSets.id, d.dinner)),
      plans: await tx.select().from(floorPlans).where(eq(floorPlans.setId, d.dinner)),
      placements: await tx
        .select()
        .from(floorPlanPlacements)
        .where(and(inArray(floorPlanPlacements.planId, planIds), isNotNull(floorPlanPlacements.x))),
      sizes: await tx
        .select()
        .from(floorPlanPlacements)
        .where(and(inArray(floorPlanPlacements.planId, planIds), isNull(floorPlanPlacements.x))),
      today: await tx
        .select({
          zoneId: floorZones.id,
          businessDay: floorZones.todayBusinessDay,
          revision: floorZones.todayRevision,
          setId: floorZones.todaySetId,
          layoutRevision: floorZones.todayLayoutRevision,
          occurrence: floorZones.todayOccurrence,
        })
        .from(floorZones)
        .where(and(isNotNull(floorZones.todayBusinessDay), eq(floorZones.id, d.zoneId))),
      reset: await tx.select().from(floorResetTables).where(eq(floorResetTables.zoneId, d.zoneId)),
      live: await tx.select(todayColumns).from(diningTables).where(eq(diningTables.onFloor, true)),
      standard: await tx.select().from(floorPlans).where(eq(floorPlans.setId, d.standard)),
    }));
    expect(after.sets).toEqual([]);
    expect(after.plans).toEqual([]);
    expect(after.placements).toEqual([]);
    expect(after.sizes).toEqual([]);
    expect(after.today).toHaveLength(1);
    expect(after.today[0]!.setId).toBeNull();
    expect(after.reset).toEqual(before.reset);
    expect(after.live).toEqual(before.live);
    expect(after.standard).toHaveLength(1);
  });

  it("removes nothing for no sets", async () => {
    const d = await department();
    await inTx(v, (tx) => floorDeletionFor(NONE).removeSets(tx, []));
    const rows = await inTx(v, (tx) =>
      tx.select().from(floorPlanSets).where(eq(floorPlanSets.id, d.standard)),
    );
    expect(rows).toHaveLength(1);
  });
});
