import { seedWorkingOrder, seedZone } from "@waitron/db/testing/seed.js";
import { floorLabelSuffix } from "./testing/floor-label.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { and, isNotNull, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  diningTables,
  workingOrders,
  floorPlanPlacements,
  floorPlans,
  floorPlanTables,
  tableTypes,
  floorResetTables,
  shortNameColumns,
  floorZones,
  installChangeFeed,
  removeChangeFeed,
  todayColumns,
} from "@waitron/db";
import type { TableRemoval } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { createDepartment, createServiceZone, addFloorPlanSet } from "@waitron/venue-service";
import {
  checkLayoutSave,
  readLayout,
  saveLayout,
  type LayoutRef,
  type ZonePlanSave,
} from "./floor-plan.js";
import { resetZone } from "./floor-today-store.js";
import {
  inTx,
  partyAt,
  seat,
  setupPartyVenue,
  tableRow,
  type PartyVenue,
} from "./testing/party-venue.js";
import { defaultLayout } from "./testing/floor-sets.js";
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

const NOW = new Date("2026-10-10T12:00:00Z");
const NONE: readonly TableRemoval[] = [];
const PLACE = { x: 0, y: 0, width: 8, height: 8, shape: "rect" as const, rotation: 0 };

type SaveEntry = ZonePlanSave["tables"][number];

/** Counter 3 (2 seats), 4 (6) and 5 (4), off the plan, and Long table (10) placed and made of them. */
function longTableEntries(extra: SaveEntry[] = []): SaveEntry[] {
  const part = (key: string, label: string, seats: number): SaveEntry => ({
    key,
    label: fresh(label),
    seats,
    fixed: false,
    placement: null,
    partKeys: [],
  });
  return [
    part("c3", "Counter 3", 2),
    part("c4", "Counter 4", 6),
    part("c5", "Counter 5", 4),
    {
      key: "long",
      label: fresh("Long table"),
      seats: 10,
      fixed: false,
      placement: PLACE,
      partKeys: ["c3", "c4", "c5"],
    },
    ...extra,
  ];
}

/** A fresh table-service zone, so one case's tables never meet another's. */
async function zone(): Promise<string> {
  const id = randomUUID();
  await inTx(v, async (tx) => {
    const [tables] = await tx
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, v.tables.zoneId));
    await seedZone(tx, { id, name: `Zone ${id.slice(0, 8)}` });
    await tx
      .update(floorZones)
      .set({ departmentId: tables!.departmentId })
      .where(eq(floorZones.id, id));
    await tx.update(floorZones).set({ orderStart: "table" }).where(eq(floorZones.id, id));
  });
  return id;
}

/** A name no other case uses: labels are unique across the venue. */
function fresh(label: string): string {
  return `${label}-${floorLabelSuffix()}`;
}

/**
 * Writes a master plan at `revision`, in set `setId` or else the zone's default set; each table
 * follows the live table named, if any.
 */
async function masterOf(
  zoneId: string,
  tables: { label: string; live?: string; place?: boolean }[],
  revision = 1,
  setId?: string,
): Promise<string[]> {
  return inTx(v, async (tx) => {
    const [plan] = await tx
      .insert(floorPlans)
      .values({
        zoneId,
        setId: setId ?? (await defaultLayout(tx, zoneId)).setId,
        revision,
        savedAt: NOW.toISOString(),
      })
      .returning({ id: floorPlans.id });
    const ids: string[] = [];
    for (const table of tables) {
      const [row] = await tx
        .insert(floorPlanTables)
        .values({ zoneId, label: table.label, seats: 4 })
        .returning({ id: floorPlanTables.id });
      ids.push(row!.id);
      if (table.place === true) {
        await tx
          .insert(floorPlanPlacements)
          .values({ planId: plan!.id, planTableId: row!.id, ...PLACE });
      }
      if (table.live !== undefined) {
        await tx
          .update(diningTables)
          .set({ planTableId: row!.id, label: table.label })
          .where(eq(diningTables.id, table.live));
      }
    }
    return ids;
  });
}

async function liveTable(zoneId: string, label: string) {
  return v.table(label, zoneId);
}

async function refusal(promise: Promise<unknown>): Promise<AppError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

function check(zoneId: string, input: ZonePlanSave, removals: readonly TableRemoval[] = NONE) {
  return inTx(v, async (tx) =>
    checkLayoutSave(tx, removals, await defaultLayout(tx, zoneId), input, NOW),
  );
}

async function layoutOf(zoneId: string): Promise<LayoutRef> {
  return inTx(v, (tx) => defaultLayout(tx, zoneId));
}

async function readDefault(zoneId: string) {
  const at = await layoutOf(zoneId);
  return inTx(v, (tx) => readLayout(tx, at));
}

/** The statements `readLayout` takes for a zone whose layout holds `tables` tables. */
async function readCost(tables: number): Promise<number> {
  const z = await zone();
  const at = await layoutOf(z);
  await masterOf(
    z,
    Array.from({ length: tables }, (_, i) => ({ label: fresh(`r${i}`) })),
    1,
    at.setId,
  );
  return inTx(v, async (tx) => {
    const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
    try {
      await readLayout(tx, at);
      return prepare.mock.calls.length;
    } finally {
      prepare.mockRestore();
    }
  });
}

describe("readLayout", () => {
  it("reads a plan in the same statements however many tables it holds", async () => {
    const two = await readCost(2);
    expect(two).toBe(6);
    expect(await readCost(7)).toBe(two);
  });

  it("reads a joined table's parts, and none for a plain table", async () => {
    const z = await zone();
    const at = await layoutOf(z);
    const { ids } = await inTx(v, (tx) =>
      saveLayout(tx, NONE, at, { revision: 0, tables: longTableEntries() }, NOW),
    );
    const plan = await readDefault(z);
    const byId = new Map(plan.tables.map((t) => [t.id, t]));
    expect(byId.get(ids.long!)!.partIds).toEqual([ids.c3, ids.c4, ids.c5]);
    for (const key of ["c3", "c4", "c5"]) expect(byId.get(ids[key]!)!.partIds).toEqual([]);
  });

  it("refuses a zone that does not exist", async () => {
    const zoneId = randomUUID();
    const error = await refusal(inTx(v, (tx) => readLayout(tx, { setId: randomUUID(), zoneId })));
    expect(error.code).toBe("zone.not_found");
    expect(error.params).toEqual({ zoneId });
  });
});

describe("checkLayoutSave", () => {
  /** A zone whose master holds one table followed by a live table, plus an adoptable live table. */
  async function planned() {
    const z = await zone();
    const live = await liveTable(z, fresh("x"));
    const label = fresh("T1");
    const [master] = await masterOf(z, [{ label, live }]);
    const input: ZonePlanSave = {
      revision: 1,
      tables: [
        { id: master!, key: "a", label, seats: 4, fixed: false, placement: PLACE, partKeys: [] },
      ],
    };
    return { z, live, master: master!, input };
  }

  it("refuses a zone that does not exist", async () => {
    const zoneId = randomUUID();
    const error = await refusal(
      inTx(v, (tx) =>
        checkLayoutSave(
          tx,
          NONE,
          { setId: randomUUID(), zoneId },
          { revision: 0, tables: [] },
          NOW,
        ),
      ),
    );
    expect(error.code).toBe("zone.not_found");
  });

  it("refuses a save from an older copy", async () => {
    const { z, input } = await planned();
    const error = await refusal(check(z, { ...input, revision: 0 }));
    expect(error.code).toBe("floor_plan.out_of_date");
    expect(error.params).toEqual({ zoneId: z, revision: 1 });
  });

  it("refuses a first save that is not at revision 0", async () => {
    const z = await zone();
    const error = await refusal(check(z, { revision: 1, tables: [] }));
    expect(error.code).toBe("floor_plan.out_of_date");
    expect(error.params).toEqual({ zoneId: z, revision: 0 });
  });

  it("refuses a name a master table of another zone uses, naming it", async () => {
    const other = await zone();
    const taken = fresh("Taken");
    await masterOf(other, [{ label: taken }]);
    const { z, input } = await planned();
    const save: ZonePlanSave = {
      ...input,
      tables: [
        ...input.tables,
        {
          key: "n",
          label: `  ${taken} `,
          seats: null,
          fixed: false,
          placement: null,
          partKeys: [],
        },
      ],
    };
    const error = await refusal(check(z, save));
    expect(error.code).toBe("table.label_taken");
    expect(error.params).toEqual({ label: taken });
  });

  it("refuses a name a live table outside the plan uses", async () => {
    const other = await zone();
    const taken = fresh("Loose");
    await liveTable(other, taken);
    const { z, input } = await planned();
    const save: ZonePlanSave = {
      ...input,
      tables: [
        ...input.tables,
        { key: "n", label: taken, seats: null, fixed: false, placement: null, partKeys: [] },
      ],
    };
    const error = await refusal(check(z, save));
    expect(error.code).toBe("table.label_taken");
    expect(error.params).toEqual({ label: taken });
  });

  it("compares names as the database does, by exact characters", async () => {
    const other = await zone();
    const taken = fresh("Loose");
    await liveTable(other, taken);
    const { z, input } = await planned();
    const save: ZonePlanSave = {
      ...input,
      tables: [
        ...input.tables,
        {
          key: "n",
          label: taken.toUpperCase(),
          seats: null,
          fixed: false,
          placement: null,
          partKeys: [],
        },
      ],
    };
    await expect(check(z, save)).resolves.toBeUndefined();
  });

  it("refuses a name used twice in the save", async () => {
    const { z, input } = await planned();
    const save: ZonePlanSave = {
      ...input,
      tables: [...input.tables, { ...input.tables[0]!, id: undefined, key: "b" }],
    };
    const error = await refusal(check(z, save));
    expect(error.code).toBe("table.label_taken");
    expect(error.params).toEqual({ label: input.tables[0]!.label });
  });

  it.each([
    ["tables.0.label", { label: "  " }],
    ["tables.0.placement.rotation", { placement: { ...PLACE, rotation: 10 } }],
    ["tables.0.placement.rotation", { placement: { ...PLACE, rotation: 360 } }],
    ["tables.0.placement.x", { placement: { ...PLACE, x: 1000 } }],
    ["tables.0.placement.y", { placement: { ...PLACE, y: -1 } }],
    ["tables.0.placement.width", { placement: { ...PLACE, width: 0 } }],
    ["tables.0.placement.height", { placement: { ...PLACE, height: 100 } }],
    ["tables.0.placement.x", { placement: { ...PLACE, x: 1.5 } }],
    ["tables.0.placement.shape", { placement: { ...PLACE, shape: "oval" } }],
    ["tables.0.seats", { seats: -1 }],
    ["tables.0.seats", { seats: 1000 }],
    ["tables.0.seats", { seats: 2.5 }],
    ["tables.1.key", { key: "a" }],
  ])("refuses %s", async (field, patch) => {
    const { z, master, input } = await planned();
    const resolved: Record<string, unknown> = { ...patch };
    if (resolved.id === "<a master id>") resolved.id = master;
    const entry = { ...input.tables[0]!, ...resolved } as ZonePlanSave["tables"][number];
    const tables =
      field === "tables.1.key"
        ? [input.tables[0]!, { ...entry, id: undefined, label: fresh("other") }]
        : [entry];
    const error = await refusal(check(z, { ...input, tables }));
    expect(error.code).toBe("floor_plan.invalid");
    expect(error.params).toEqual({ field });
  });

  it.each(["id"] as const)("refuses one %s named twice", async (name) => {
    const { z, master, input } = await planned();
    const ref = master;
    const entry = {
      key: "b",
      label: fresh("B"),
      seats: null,
      fixed: false,
      placement: null,
      partKeys: [],
    };
    const save: ZonePlanSave = {
      ...input,
      tables: [
        { ...input.tables[0]!, [name]: ref },
        { ...entry, [name]: ref },
      ],
    };
    const error = await refusal(check(z, save));
    expect(error.code).toBe("floor_plan.invalid");
    expect(error.params).toEqual({ field: `tables.1.${name}` });
  });

  it("refuses an id that is not a master table of this zone", async () => {
    const other = await zone();
    const [foreign] = await masterOf(other, [{ label: fresh("F") }]);
    const { z, input } = await planned();
    const save: ZonePlanSave = {
      ...input,
      tables: [
        ...input.tables,
        {
          id: foreign!,
          key: "f",
          label: fresh("F"),
          seats: null,
          fixed: false,
          placement: null,
          partKeys: [],
        },
      ],
    };
    const error = await refusal(check(z, save));
    expect(error.code).toBe("table.not_found");
    expect(error.params).toEqual({ tableId: foreign });
  });

  it("refuses deleting a table a module still needs", async () => {
    const { z, live, input } = await planned();
    const refuse = vi.fn<TableRemoval["refuse"]>(() =>
      Promise.resolve(new Map([[live, new AppError("table.booked", { tableId: live })]])),
    );
    const removals: TableRemoval[] = [{ refuse, release: vi.fn() }];
    const error = await refusal(check(z, { ...input, tables: [] }, removals));
    expect(error.code).toBe("table.booked");
    expect(refuse).toHaveBeenCalledWith(expect.anything(), [live], NOW);
  });

  it("asks nothing when a deleted master table has no live table", async () => {
    const z = await zone();
    await masterOf(z, [{ label: fresh("Lone") }]);
    const refuse = vi.fn<TableRemoval["refuse"]>();
    await expect(
      check(z, { revision: 1, tables: [] }, [{ refuse, release: vi.fn() }]),
    ).resolves.toBeUndefined();
    expect(refuse).not.toHaveBeenCalled();
  });

  it("accepts deleting a table a party sits at", async () => {
    const { z, live, input } = await planned();
    await seat(v, live);
    await expect(check(z, { ...input, tables: [] })).resolves.toBeUndefined();
  });

  it("lets a re-saved plan keep a name its zone's deleted table still holds", async () => {
    const { z, live, master, input } = await planned();
    const label = input.tables[0]!.label;
    // The first save deleted T1 and added a new T1, written as a save writes it.
    const added = await inTx(v, async (tx) => {
      await tx.update(diningTables).set({ planTableId: null }).where(eq(diningTables.id, live));
      await tx.delete(floorPlanTables).where(eq(floorPlanTables.id, master));
      await tx.update(floorPlans).set({ revision: 2 }).where(eq(floorPlans.zoneId, z));
      const [row] = await tx
        .insert(floorPlanTables)
        .values({ zoneId: z, label, seats: 4 })
        .returning({ id: floorPlanTables.id });
      return row!.id;
    });
    const save: ZonePlanSave = {
      revision: 2,
      tables: [
        { id: added, key: "a", label, seats: 4, fixed: false, placement: null, partKeys: [] },
      ],
    };
    await expect(check(z, save)).resolves.toBeUndefined();
  });

  it("refuses a name another zone's live table still holds, so a swap across zones cannot stall", async () => {
    const a = await zone();
    const b = await zone();
    const p = fresh("P");
    const q = fresh("Q");
    const x = fresh("X");
    const [ma] = await masterOf(a, [{ label: p, live: await liveTable(a, fresh("a")) }]);
    const [mb] = await masterOf(b, [{ label: q, live: await liveTable(b, fresh("b")) }]);
    const entry = { fixed: false, seats: null, placement: null, key: "k", partKeys: [] };
    // First save: zone A's P is renamed X; its live table keeps P until the next reset.
    await expect(
      check(a, { revision: 1, tables: [{ ...entry, id: ma!, label: x }] }),
    ).resolves.toBeUndefined();
    await inTx(v, async (tx) => {
      await tx.update(floorPlanTables).set({ label: x }).where(eq(floorPlanTables.id, ma!));
      await tx.update(floorPlans).set({ revision: 2 }).where(eq(floorPlans.zoneId, a));
    });

    const error = await refusal(
      check(b, { revision: 1, tables: [{ ...entry, id: mb!, label: p }] }),
    );
    expect(error.code).toBe("table.label_taken");
    expect(error.params).toEqual({ label: p });
  });

  it.each<[string, (entries: SaveEntry[]) => SaveEntry[], string]>([
    ["made of one table", (e) => patched(e, "long", { partKeys: ["c3"] }), "tables.3.partKeys"],
    [
      "naming a part twice",
      (e) => patched(e, "long", { partKeys: ["c3", "c3", "c4"] }),
      "tables.3.partKeys",
    ],
    [
      "naming a key not in the save",
      (e) => patched(e, "long", { partKeys: ["c3", "c4", "zz"] }),
      "tables.3.partKeys",
    ],
    [
      "naming itself",
      (e) => patched(e, "long", { partKeys: ["long", "c3", "c4"] }),
      "tables.3.partKeys",
    ],
    ["with a part on the plan", (e) => patched(e, "c4", { placement: PLACE }), "tables.3.partKeys"],
    [
      "with a joined table as a part",
      (e) => [
        ...patched(e, "long", { partKeys: ["c3", "bar"] }),
        { ...unplaced("bar", "Bar"), partKeys: ["c4", "c5"] },
      ],
      "tables.3.partKeys",
    ],
    [
      "sharing a part with another",
      (e) => [
        ...e,
        { ...unplaced("bar", "Bar"), placement: PLACE, partKeys: ["c5", "c6"] },
        unplaced("c6", "Counter 6"),
      ],
      "tables.4.partKeys",
    ],
    ["with no seats", (e) => patched(e, "long", { seats: null }), "tables.3.seats"],
    ["with 0 seats", (e) => patched(e, "long", { seats: 0 }), "tables.3.seats"],
  ])("refuses a joined table %s, naming its field", async (_, vary, field) => {
    const z = await zone();
    const error = await refusal(check(z, { revision: 0, tables: vary(longTableEntries()) }));
    expect({ code: error.code, params: error.params }).toEqual({
      code: "floor_plan.invalid",
      params: { field },
    });
  });
});

function patched(entries: SaveEntry[], key: string, patch: Partial<SaveEntry>): SaveEntry[] {
  return entries.map((e) => (e.key === key ? { ...e, ...patch } : e));
}

function unplaced(key: string, label: string): SaveEntry {
  return { key, label: fresh(label), seats: 4, fixed: false, placement: null, partKeys: [] };
}

describe("saveLayout", () => {
  type Entry = ZonePlanSave["tables"][number];

  async function save(zoneId: string, input: ZonePlanSave) {
    const at = await layoutOf(zoneId);
    return inTx(v, (tx) => saveLayout(tx, NONE, at, input, NOW));
  }

  function entry(key: string, label: string, extra: Partial<Entry> = {}): Entry {
    return { key, label, seats: 4, fixed: false, placement: PLACE, partKeys: [], ...extra };
  }

  async function todayOf(tableId: string) {
    const [row] = await inTx(v, (tx) =>
      tx
        .select(todayColumns)
        .from(diningTables)
        .where(and(eq(diningTables.onFloor, true), eq(diningTables.id, tableId))),
    );
    return row;
  }

  async function liveOf(masterId: string) {
    const [row] = await inTx(v, (tx) =>
      tx.select().from(diningTables).where(eq(diningTables.planTableId, masterId)),
    );
    return row;
  }

  async function labelsOf(zoneId: string): Promise<Record<string, string>> {
    const plan = await readDefault(zoneId);
    return Object.fromEntries(plan.tables.map((t) => [t.id!, t.label]));
  }

  /** Everything live about the zone: its tables, their today's rows, its reset rows and day. */
  async function liveStateOf(zoneId: string) {
    return inTx(v, async (tx) => {
      const tables = await tx
        .select()
        .from(diningTables)
        .where(eq(diningTables.zoneId, zoneId))
        .orderBy(asc(diningTables.id));
      const today = await tx
        .select(todayColumns)
        .from(diningTables)
        .where(
          and(
            eq(diningTables.onFloor, true),
            inArray(
              diningTables.id,
              tables.map((t) => t.id),
            ),
          ),
        )
        .orderBy(asc(diningTables.id));
      const reset = await tx
        .select()
        .from(floorResetTables)
        .where(eq(floorResetTables.zoneId, zoneId))
        .orderBy(asc(floorResetTables.id));
      const day = await tx
        .select({
          zoneId: floorZones.id,
          businessDay: floorZones.todayBusinessDay,
          revision: floorZones.todayRevision,
          setId: floorZones.todaySetId,
          layoutRevision: floorZones.todayLayoutRevision,
          occurrence: floorZones.todayOccurrence,
        })
        .from(floorZones)
        .where(and(isNotNull(floorZones.todayBusinessDay), eq(floorZones.id, zoneId)));
      return { tables, today, reset, day };
    });
  }

  /** A zone with live T1 saved as its first plan, plus a new fixed "Bar 1". */
  async function firstSaved() {
    const z = await zone();
    const t1 = fresh("T1");
    const bar = fresh("Bar 1");
    const result = await save(z, {
      revision: 0,
      tables: [
        entry("t1", t1),
        entry("bar", bar, {
          seats: null,
          fixed: true,
          placement: { ...PLACE, x: 20 },
        }),
      ],
    });
    const live = (await liveOf(result.ids.t1!))!.id;
    return { z, t1, bar, live, result };
  }

  async function partsOf(zoneId: string): Promise<Record<string, string[]>> {
    const plan = await readDefault(zoneId);
    return Object.fromEntries(plan.tables.map((t) => [t.id, t.partIds]));
  }

  /** Each entry sent back with its saved id, as the editor sends a plan it read. */
  function asSaved(entries: Entry[], ids: Record<string, string>): Entry[] {
    return entries.map((e) => (ids[e.key] === undefined ? e : { ...e, id: ids[e.key]! }));
  }

  describe("a joined table's parts", () => {
    it("saves Long table made of three tables added in the same save", async () => {
      const z = await zone();
      const { ids } = await save(z, { revision: 0, tables: longTableEntries() });
      expect((await partsOf(z))[ids.long!]).toEqual([ids.c3, ids.c4, ids.c5]);
    });

    it("takes a deleted part out of its joined table", async () => {
      const z = await zone();
      const entries = longTableEntries();
      const { ids } = await save(z, { revision: 0, tables: entries });
      const next = asSaved(entries, ids)
        .filter((e) => e.key !== "c5")
        .map((e) => (e.key === "long" ? { ...e, partKeys: ["c3", "c4"] } : e));
      await save(z, { revision: 1, tables: next });
      const parts = await partsOf(z);
      expect(parts[ids.long!]).toEqual([ids.c3, ids.c4]);
      expect(parts[ids.c5!]).toBeUndefined();
    });

    it("frees the parts of a deleted joined table", async () => {
      const z = await zone();
      const entries = longTableEntries();
      const { ids } = await save(z, { revision: 0, tables: entries });
      await save(z, {
        revision: 1,
        tables: asSaved(entries, ids).filter((e) => e.key !== "long"),
      });
      const partIds = [ids.c3!, ids.c4!, ids.c5!];
      expect(await partsOf(z)).toEqual(Object.fromEntries(partIds.map((id) => [id, []])));
      const rows = await inTx(v, (tx) =>
        tx
          .select()
          .from(floorPlanTables)
          .where(
            and(inArray(floorPlanTables.id, partIds), isNotNull(floorPlanTables.partOfTableId)),
          ),
      );
      expect(rows).toEqual([]);
    });

    it("moves a part between joined tables in one save", async () => {
      const z = await zone();
      const entries = longTableEntries();
      const { ids } = await save(z, { revision: 0, tables: entries });
      const next = [
        ...asSaved(entries, ids).map((e) =>
          e.key === "long" ? { ...e, partKeys: ["c3", "c4"] } : e,
        ),
        entry("c6", fresh("Counter 6"), { placement: null }),
        entry("bar", fresh("Bar"), { placement: { ...PLACE, x: 20 }, partKeys: ["c5", "c6"] }),
      ];
      const second = await save(z, { revision: 1, tables: next });
      const parts = await partsOf(z);
      expect(parts[ids.long!]).toEqual([ids.c3, ids.c4]);
      expect(parts[second.ids.bar!]).toEqual([ids.c5, second.ids.c6]);
      for (const key of ["c3", "c4", "c5", "c6"]) expect(parts[second.ids[key]!]).toEqual([]);
    });

    it("saves the parts in the same statements, however many there are", async () => {
      async function statementsFor(parts: number, groups = 1): Promise<number> {
        const z = await zone();
        await save(z, { revision: 0, tables: [] });
        const keys = Array.from({ length: parts }, (_, i) => `p${i}`);
        const input: ZonePlanSave = {
          revision: 1,
          tables: Array.from({ length: groups }, (_, group) => {
            const members = keys.map((key) => `${group}-${key}`);
            return [
              ...members.map((key) => entry(key, fresh(key), { placement: null })),
              entry(`long${group}`, fresh("Long table"), { seats: 10, partKeys: members }),
            ];
          }).flat(),
        };
        const at = await layoutOf(z);
        const counted = await inTx(v, async (tx) => {
          const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
          try {
            const saved = await saveLayout(tx, NONE, at, input, NOW);
            return { saved, statements: prepare.mock.calls.length };
          } finally {
            prepare.mockRestore();
          }
        });
        const written = await partsOf(z);
        for (let group = 0; group < groups; group++)
          expect(written[counted.saved.ids[`long${group}`]!]).toHaveLength(parts);
        return counted.statements;
      }

      expect(await statementsFor(4)).toBe(await statementsFor(2));
      expect(await statementsFor(2, 3)).toBe(await statementsFor(2));
    });
  });

  it("gives a coming layout working ids before reset, including members but never the join", async () => {
    const z = await zone();
    await save(z, { revision: 0, tables: [] });
    const tables = longTableEntries([
      entry("new", fresh("New"), { placement: { ...PLACE, x: 30 } }),
    ]);
    const { ids } = await save(z, { revision: 1, tables });
    const added = await liveOf(ids.new!);
    expect(added).toMatchObject({ onFloor: false, label: tables[4]!.label });
    expect(await liveOf(ids.c3!)).toMatchObject({ onFloor: false });
    expect(await liveOf(ids.long!)).toBeUndefined();
    await inTx(v, (tx) => resetZone(tx, NONE, z, NOW, "due"));
    expect(await liveOf(ids.new!)).toMatchObject({ id: added!.id, onFloor: true });
  });

  it("keeps an open delivery attached when a hidden table leaves the plan", async () => {
    const z = await zone();
    const label = fresh("Delivery");
    const { ids } = await save(z, { revision: 0, tables: [entry("plain", label)] });
    const table = (await liveOf(ids.plain!))!;
    const order = await inTx(v, (tx) =>
      seedWorkingOrder(tx, { deliveryTableId: table.id, status: "open" }),
    );
    const tables = longTableEntries();
    tables[3] = { ...tables[3]!, id: ids.plain!, label };
    await save(z, { revision: 1, tables });
    await inTx(v, (tx) => resetZone(tx, NONE, z, NOW, "due"));
    expect(await liveOf(ids.plain!)).toMatchObject({ onFloor: false });
    await save(z, { revision: 2, tables: [] });
    const [after] = await inTx(v, (tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, order.id)),
    );
    expect(after!.deliveryTableId).toBe(table.id);
  });

  it("releases a newly planned name when staff correct the zone before reset", async () => {
    const z = await zone();
    await save(z, { revision: 0, tables: [] });
    const tables = [entry("wrong", fresh("Wrong zone"))];
    const { ids } = await save(z, { revision: 1, tables });
    expect(await liveOf(ids.wrong!)).toMatchObject({ onFloor: false });
    await save(z, { revision: 2, tables: [] });
    const moved = await save(await zone(), { revision: 0, tables });
    expect(await liveOf(moved.ids.wrong!)).toMatchObject({ label: tables[0]!.label });
  });

  it("leaves a reused label or short name for reset without delaying other working ids", async () => {
    const z = await zone();
    const label = fresh("Old");
    const shortName = floorLabelSuffix().slice(0, 4);
    const first = await save(z, { revision: 0, tables: [entry("old", label, { shortName })] });
    const { ids } = await save(z, {
      revision: 1,
      tables: [
        entry("old", fresh("Moved"), { id: first.ids.old! }),
        entry("label", label, { placement: { ...PLACE, x: 20 } }),
        entry("short", fresh("Short"), { shortName, placement: { ...PLACE, x: 40 } }),
        entry("free", fresh("Free"), { placement: { ...PLACE, x: 60 } }),
      ],
    });
    expect(await liveOf(ids.label!)).toBeUndefined();
    expect(await liveOf(ids.short!)).toBeUndefined();
    expect(await liveOf(ids.free!)).toMatchObject({ onFloor: false });
    await inTx(v, (tx) => resetZone(tx, NONE, z, NOW, "due"));
    expect(await liveOf(ids.label!)).toMatchObject({ label, onFloor: true });
    expect(await liveOf(ids.short!)).toMatchObject({ shortName, onFloor: true });
  });

  it("inserts the new tables in the same statements, however many there are", async () => {
    async function statementsFor(tables: number): Promise<number> {
      const z = await zone();
      await save(z, { revision: 0, tables: [] });
      const keys = Array.from({ length: tables }, (_, i) => `k${i}`);
      const input: ZonePlanSave = {
        revision: 1,
        tables: keys.map((key) => entry(key, fresh(key))),
      };
      const at = await layoutOf(z);
      const counted = await inTx(v, async (tx) => {
        const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
        try {
          const saved = await saveLayout(tx, NONE, at, input, NOW);
          return { saved, statements: prepare.mock.calls.length };
        } finally {
          prepare.mockRestore();
        }
      });
      const plan = await readDefault(z);
      expect(plan.tables.map((t) => t.id).sort()).toEqual(Object.values(counted.saved.ids).sort());
      return counted.statements;
    }

    expect(await statementsFor(5)).toBe(await statementsFor(2));
  });

  it("publishes no table metadata change when a saved group's placement alone changes", async () => {
    const z = await zone();
    await save(z, { revision: 0, tables: longTableEntries() });
    const at = await layoutOf(z);
    const read = await readDefault(z);
    const input: ZonePlanSave = {
      revision: read.revision,
      tables: read.tables.map((table) => ({
        id: table.id,
        key: table.id,
        label: table.label,
        shortName: table.shortName ?? undefined,
        seats: table.seats,
        fixed: table.fixed,
        placement: table.placement === null ? null : { ...table.placement, x: 30 },
        partKeys: table.partIds,
      })),
    };
    await installChangeFeed(v.db, [{ table: "floor_plan_tables", type: "floor_plan_tables" }]);
    try {
      await inTx(v, async (tx) => {
        await saveLayout(tx, NONE, at, input, NOW);
        expect(tx.all(sql`select payload from change_log`)).toEqual([]);
      });
      expect(await partsOf(z)).toEqual(
        Object.fromEntries(read.tables.map((table) => [table.id, table.partIds])),
      );
      const moved = await readDefault(z);
      expect(moved.tables.find((table) => table.partIds.length > 0)!.placement!.x).toBe(30);
      await inTx(v, async (tx) => {
        input.revision = moved.revision;
        input.tables[0]!.label = fresh("Renamed member");
        await saveLayout(tx, NONE, at, input, NOW);
        expect(tx.all(sql`select payload from change_log`).length).toBeGreaterThan(0);
      });
    } finally {
      await removeChangeFeed(v.db);
    }
  });

  it("accepts the plan it read sent back unchanged, each table with its own live table", async () => {
    const z = await zone();
    const first = await save(z, {
      revision: 0,
      tables: [entry("a", fresh("Trip a")), entry("b", fresh("Trip b"), { placement: null })],
    });
    const read = await readDefault(z);
    expect(read.tables.every((t) => t.id !== null && t.liveTableId !== null)).toBe(true);
    const live = await liveStateOf(z);
    const keyOf = new Map(read.tables.map((t, i) => [t.id!, `k${i}`]));

    const second = await save(z, {
      revision: read.revision,
      tables: read.tables.map((t) => ({
        id: t.id!,
        liveTableId: t.liveTableId!,
        key: keyOf.get(t.id!)!,
        label: t.label,
        seats: t.seats,
        fixed: t.fixed,
        placement: t.placement,
        partKeys: [],
      })),
    });

    expect(second.revision).toBe(first.revision + 1);
    const after = await readDefault(z);
    expect(after.tables).toEqual(read.tables);
    expect(await liveStateOf(z)).toEqual(live);
  });

  it("saves a first plan, links the live tables and builds today's plan", async () => {
    const { z, t1, bar, live, result } = await firstSaved();

    expect(result.revision).toBe(1);
    expect(Object.keys(result.ids).sort()).toEqual(["bar", "t1"]);
    const t1Row = await tableRow(v, live);
    expect(t1Row).toMatchObject({ planTableId: result.ids.t1, label: t1 });
    const barRow = await liveOf(result.ids.bar!);
    expect(barRow).toMatchObject({ zoneId: z, label: bar });
    expect(await todayOf(live)).toMatchObject({ x: 0, seats: 4, fixed: false });
    expect(await todayOf(barRow!.id)).toMatchObject({ x: 20, seats: null, fixed: true });
    const [today] = await inTx(v, (tx) =>
      tx
        .select({
          zoneId: floorZones.id,
          businessDay: floorZones.todayBusinessDay,
          revision: floorZones.todayRevision,
          setId: floorZones.todaySetId,
          layoutRevision: floorZones.todayLayoutRevision,
          occurrence: floorZones.todayOccurrence,
        })
        .from(floorZones)
        .where(and(isNotNull(floorZones.todayBusinessDay), eq(floorZones.id, z))),
    );
    expect(today).toBeDefined();
    const plan = await readDefault(z);
    expect(plan.revision).toBe(1);
    expect(plan.savedAt).toBe(NOW.toISOString());
  });

  it("changes nothing live when a later save moves, renames or deletes a table", async () => {
    const { z, t1, live, result } = await firstSaved();
    const barLive = (await liveOf(result.ids.bar!))!.id;
    const patio = fresh("Patio 1");
    const before = await liveStateOf(z);

    const second = await save(z, {
      revision: 1,
      tables: [entry("t1", patio, { id: result.ids.t1!, placement: { ...PLACE, x: 30 } })],
    });

    expect(second).toEqual({ revision: 2, ids: { t1: result.ids.t1 } });
    // The one expected difference: the deleted Bar 1's live row and reset row lose their master.
    const unlinked = <T extends { id: string; planTableId: string | null }>(
      rows: T[],
      id: string,
    ) => rows.map((row) => (row.id === id ? { ...row, planTableId: null } : row));
    const barReset = before.reset.find((row) => row.tableId === barLive)!;
    expect(barReset.planTableId).toBe(result.ids.bar);
    expect(await liveStateOf(z)).toEqual({
      ...before,
      tables: unlinked(before.tables, barLive),
      reset: unlinked(before.reset, barReset.id),
    });
    expect(before.tables.find((row) => row.id === live)).toMatchObject({
      label: t1,
      planTableId: result.ids.t1,
    });
    expect(before.today.find((row) => row.tableId === live)).toMatchObject({ x: 0 });
    expect(before.today.find((row) => row.tableId === barLive)).toBeDefined();

    await inTx(v, (tx) => resetZone(tx, NONE, z, NOW, "due"));

    expect(await tableRow(v, live)).toMatchObject({ label: patio });
    expect(await todayOf(live)).toMatchObject({ x: 30 });
    const gone = await inTx(v, (tx) =>
      tx.select().from(diningTables).where(eq(diningTables.id, barLive)),
    );
    expect(gone).toEqual([]);
  });

  it("saves a change to one column of a kept table and leaves the other tables as they were", async () => {
    const { z, t1, bar, result } = await firstSaved();
    const mastersOf = () =>
      inTx(v, (tx) =>
        tx
          .select()
          .from(floorPlanTables)
          .where(inArray(floorPlanTables.id, [result.ids.t1!, result.ids.bar!]))
          .orderBy(asc(floorPlanTables.label)),
      );
    const before = await mastersOf();

    await save(z, {
      revision: 1,
      tables: [
        entry("t1", t1, { id: result.ids.t1!, seats: 6 }),
        entry("bar", bar, {
          id: result.ids.bar!,
          seats: null,
          fixed: true,
          placement: { ...PLACE, x: 20 },
        }),
      ],
    });

    const after = await mastersOf();
    const t1Before = before.find((row) => row.id === result.ids.t1)!;
    expect(t1Before.seats).toBe(4);
    expect(after.find((row) => row.id === result.ids.t1)).toEqual({ ...t1Before, seats: 6 });
    expect(after.find((row) => row.id === result.ids.bar)).toEqual(
      before.find((row) => row.id === result.ids.bar),
    );
  });

  it("swaps two tables' names in one save", async () => {
    const z = await zone();
    const [l1, l2] = [fresh("T1"), fresh("T2")];
    const { ids } = await save(z, {
      revision: 0,
      tables: [entry("1", l1), entry("2", l2)],
    });

    await save(z, {
      revision: 1,
      tables: [entry("1", l2, { id: ids["1"] }), entry("2", l1, { id: ids["2"] })],
    });

    expect(await labelsOf(z)).toEqual({ [ids["1"]!]: l2, [ids["2"]!]: l1 });
  });

  it("renames T1 to T9 and adds a new T1 in one save", async () => {
    const z = await zone();
    const [l1, l9] = [fresh("T1"), fresh("T9")];
    const { ids } = await save(z, { revision: 0, tables: [entry("1", l1)] });

    const second = await save(z, {
      revision: 1,
      tables: [entry("1", l9, { id: ids["1"] }), entry("new", l1, { seats: 2, placement: null })],
    });

    expect(second.ids["1"]).toBe(ids["1"]);
    expect(await labelsOf(z)).toEqual({ [ids["1"]!]: l9, [second.ids.new!]: l1 });
    const plan = await readDefault(z);
    expect(plan.tables.find((t) => t.id === second.ids.new)).toMatchObject({
      seats: 2,
      placement: null,
    });
  });

  it("renames a table while another table is named exactly the renamed table's id", async () => {
    const z = await zone();
    const [a, renamed] = [fresh("Id A"), fresh("Id A2")];
    const first = await save(z, { revision: 0, tables: [entry("a", a)] });
    const aId = first.ids.a!;
    const second = await save(z, {
      revision: 1,
      tables: [entry("a", a, { id: aId }), entry("b", aId)],
    });

    await save(z, {
      revision: 2,
      tables: [entry("a", renamed, { id: aId }), entry("b", aId, { id: second.ids.b })],
    });

    expect(await labelsOf(z)).toEqual({ [aId]: renamed, [second.ids.b!]: aId });
  });

  it("renames a table while another table takes the renamed table's id as its new name", async () => {
    const z = await zone();
    const [a, b, renamed] = [fresh("Id B"), fresh("Id B2"), fresh("Id B3")];
    const { ids } = await save(z, {
      revision: 0,
      tables: [entry("a", a), entry("b", b)],
    });

    await save(z, {
      revision: 1,
      tables: [entry("b", ids.a!, { id: ids.b }), entry("a", renamed, { id: ids.a })],
    });

    expect(await labelsOf(z)).toEqual({ [ids.a!]: renamed, [ids.b!]: ids.a });
  });

  it("returns the id of a table whose draft key is __proto__", async () => {
    const z = await zone();
    const result = await save(z, {
      revision: 0,
      tables: [entry("__proto__", fresh("Proto 1")), entry("b", fresh("Proto 2"))],
    });

    expect(Object.hasOwn(result.ids, "__proto__")).toBe(true);
    const plan = await readDefault(z);
    expect(plan.tables.map((t) => t.id)).toContain(result.ids["__proto__"]);
  });

  it("writes nothing when a check refuses", async () => {
    const { z, result } = await firstSaved();
    const before = await readDefault(z);

    const error = await refusal(
      save(z, { revision: 0, tables: [entry("t1", fresh("X"), { id: result.ids.t1 })] }),
    );

    expect(error.code).toBe("floor_plan.out_of_date");
    expect(await readDefault(z)).toEqual(before);
  });

  it("writes nothing when a joined table is refused", async () => {
    const z = await zone();
    const entries = longTableEntries();
    const { ids } = await save(z, { revision: 0, tables: entries });
    const before = await readDefault(z);

    const error = await refusal(
      save(z, {
        revision: 1,
        tables: patched(asSaved(entries, ids), "long", { partKeys: ["c3"] }),
      }),
    );

    expect({ code: error.code, params: error.params }).toEqual({
      code: "floor_plan.invalid",
      params: { field: "tables.3.partKeys" },
    });
    expect(await readDefault(z)).toEqual(before);
  });

  it("deletes a table a party sits at, and the party stays", async () => {
    const { z, t1, bar, live, result } = await firstSaved();
    const { partyId } = await seat(v, live);
    const before = await tableRow(v, live);

    const second = await save(z, {
      revision: 1,
      tables: [entry("bar", bar, { id: result.ids.bar })],
    });

    expect(second.revision).toBe(2);
    expect(await tableRow(v, live)).toEqual({ ...before, planTableId: null });
    expect(before).toMatchObject({ label: t1 });
    expect(await partyAt(v, live)).toBe(partyId);
  });

  it("lets a plan that deleted a table and added one by its name be saved again", async () => {
    const { z, t1, live, result } = await firstSaved();
    const { ids } = await save(z, {
      revision: 1,
      tables: [entry("again", t1, { seats: 6 })],
    });

    const third = await save(z, {
      revision: 2,
      tables: [entry("again", t1, { id: ids.again, seats: 8 })],
    });

    expect(third).toEqual({ revision: 3, ids: { again: ids.again } });
    expect(await tableRow(v, live)).toMatchObject({ label: t1, planTableId: null });
    expect(ids.again).not.toBe(result.ids.t1);
  });

  it("unlinks a pending create's reset row when its master table is deleted", async () => {
    const z = await zone();
    const name = fresh("N");
    const held = await liveTable(z, name);
    await seat(v, held);
    const { ids } = await save(z, { revision: 0, tables: [entry("n", name)] });
    const pending = async () =>
      inTx(v, (tx) =>
        tx
          .select()
          .from(floorResetTables)
          .where(and(eq(floorResetTables.zoneId, z), isNull(floorResetTables.tableId))),
      );
    expect(await pending()).toEqual([
      expect.objectContaining({ planTableId: ids.n, pending: true, label: name }),
    ]);

    await expect(save(z, { revision: 1, tables: [] })).resolves.toEqual({
      revision: 2,
      ids: {},
    });

    expect(await pending()).toEqual([
      expect.objectContaining({ planTableId: null, pending: true, label: name }),
    ]);
  });

  it("stores a placed table's place in floor_plan_placements and none on the table", async () => {
    const z = await zone();
    const placement = { x: 12, y: 34, width: 5, height: 6, shape: "round" as const, rotation: 45 };
    const { ids } = await save(z, {
      revision: 0,
      tables: [entry("p", fresh("Placed"), { placement }), unplaced("s", "Spare")],
    });
    const [plan] = await inTx(v, (tx) =>
      tx.select({ id: floorPlans.id }).from(floorPlans).where(eq(floorPlans.zoneId, z)),
    );
    const placements = await inTx(v, (tx) =>
      tx
        .select()
        .from(floorPlanPlacements)
        .where(inArray(floorPlanPlacements.planTableId, [ids.p!, ids.s!])),
    );
    expect(placements).toEqual([
      { id: expect.any(String), planId: plan!.id, planTableId: ids.p!, ...placement },
    ]);
    const tables = await inTx(v, (tx) =>
      tx
        .select()
        .from(floorPlanTables)
        .where(inArray(floorPlanTables.id, [ids.p!, ids.s!])),
    );
    expect(tables).toHaveLength(2);
    for (const table of tables) {
      expect(table).toMatchObject({ zoneId: z });
    }
  });

  describe("a table's kept size", () => {
    const SIZED = { ...PLACE, width: 2, height: 3 };

    async function tableOf(z: string, id: string) {
      const plan = await readDefault(z);
      return plan.tables.find((t) => t.id === id)!;
    }

    /** Counter 3 saved on the plan at 2 × 3, then saved off it. */
    async function takenOff() {
      const z = await zone();
      const label = fresh("Counter 3");
      const { ids } = await save(z, {
        revision: 0,
        tables: [entry("c3", label, { placement: SIZED })],
      });
      const c3 = ids.c3!;
      await save(z, {
        revision: 1,
        tables: [entry("c3", label, { id: c3, placement: null })],
      });
      return { z, label, c3 };
    }

    it("keeps the width and height of a table taken off the plan", async () => {
      const { z, c3 } = await takenOff();
      const table = await tableOf(z, c3);
      expect(table.keptSize).toEqual({ width: 2, height: 3 });
      expect(table.placement).toBeNull();
    });

    it("keeps the size through later saves while the table stays off the plan", async () => {
      const { z, label, c3 } = await takenOff();
      await save(z, {
        revision: 2,
        tables: [entry("c3", label, { id: c3, placement: null, seats: 6 })],
      });
      const table = await tableOf(z, c3);
      expect(table.seats).toBe(6);
      expect(table.keptSize).toEqual({ width: 2, height: 3 });
    });

    it("drops the kept size once the table is placed again", async () => {
      const { z, label, c3 } = await takenOff();
      await save(z, { revision: 2, tables: [entry("c3", label, { id: c3 })] });
      const table = await tableOf(z, c3);
      expect(table.keptSize).toBeNull();
      expect(table.placement).toEqual(PLACE);
    });

    it("gives a table that was never placed no kept size", async () => {
      const z = await zone();
      const { ids } = await save(z, { revision: 0, tables: [unplaced("n", "Never placed")] });
      expect((await tableOf(z, ids.n!)).keptSize).toBeNull();
    });

    it("deletes a kept size with its table", async () => {
      const { z, c3 } = await takenOff();
      await expect(save(z, { revision: 2, tables: [] })).resolves.toEqual({
        revision: 3,
        ids: {},
      });
      const sizes = await inTx(v, (tx) =>
        tx.select().from(floorPlanPlacements).where(eq(floorPlanPlacements.planTableId, c3)),
      );
      expect(sizes).toEqual([]);
    });

    it("keeps a table's off-plan size in its layout", async () => {
      const { z, c3 } = await takenOff();
      const [plan] = await inTx(v, (tx) =>
        tx.select({ id: floorPlans.id }).from(floorPlans).where(eq(floorPlans.zoneId, z)),
      );
      const sizes = await inTx(v, (tx) =>
        tx.select().from(floorPlanPlacements).where(eq(floorPlanPlacements.planTableId, c3)),
      );
      expect(sizes).toMatchObject([{ planId: plan!.id, width: 2, height: 3 }]);
    });

    it("keeps sizes in the same statements, however many tables leave the plan", async () => {
      async function statementsFor(tables: number): Promise<number> {
        const z = await zone();
        const keys = Array.from({ length: tables }, (_, i) => `k${i}`);
        const labels = keys.map((key) => fresh(key));
        const { ids } = await save(z, {
          revision: 0,
          tables: keys.map((key, i) => entry(key, labels[i]!, { placement: SIZED })),
        });
        const input: ZonePlanSave = {
          revision: 1,
          tables: keys.map((key, i) => entry(key, labels[i]!, { id: ids[key]!, placement: null })),
        };
        const at = await layoutOf(z);
        const statements = await inTx(v, async (tx) => {
          const prepare = vi.spyOn(DatabaseSync.prototype, "prepare");
          try {
            await saveLayout(tx, NONE, at, input, NOW);
            return prepare.mock.calls.filter(([sql]) => sql.includes("floor_plan_placements"))
              .length;
          } finally {
            prepare.mockRestore();
          }
        });
        const plan = await readDefault(z);
        expect(plan.tables.map((t) => t.keptSize)).toEqual(
          keys.map(() => ({ width: 2, height: 3 })),
        );
        return statements;
      }

      expect(await statementsFor(5)).toBe(await statementsFor(2));
    });
  });
});

describe("floor plans without adoption", () => {
  it("reads a zone with live tables and no layout as an empty draft", async () => {
    const z = await zone();
    await liveTable(z, fresh("Unplanned"));
    const { setId } = await layoutOf(z);
    expect(await readDefault(z)).toEqual({
      departmentId: expect.any(String),
      zoneId: z,
      setId,
      setName: "Standard",
      revision: 0,
      savedAt: null,
      tables: [],
    });
  });

  it("does not read a save entry's liveTableId", async () => {
    const z = await zone();
    const other = await zone();
    const live = await liveTable(other, fresh("Other"));
    const label = fresh("New");
    const shortName = `S${floorLabelSuffix().padStart(4, "0")}`;
    const input = {
      revision: 0,
      tables: [
        {
          key: "a",
          liveTableId: live,
          label,
          shortName,
          seats: 4,
          fixed: false,
          placement: PLACE,
          partKeys: [],
        },
      ],
    };
    const at = await layoutOf(z);
    const saved = await inTx(v, (tx) => saveLayout(tx, NONE, at, input, NOW));
    const plan = await readDefault(z);
    expect(plan.tables).toEqual([
      {
        id: saved.ids.a,
        liveTableId: expect.any(String),
        label,
        shortName,
        seats: 4,
        fixed: false,
        placement: PLACE,
        keptSize: null,
        partIds: [],
      },
    ]);
    expect(plan.tables[0]!.liveTableId).not.toBe(live);
    expect((await tableRow(v, live)).zoneId).toBe(other);
    expect((await tableRow(v, live)).planTableId).toBeNull();
  });

  it("allows this zone's unlinked live name but refuses another zone's live and master names", async () => {
    const z = await zone();
    const own = fresh("Own");
    await liveTable(z, own);
    const input = (label: string): ZonePlanSave => ({
      revision: 0,
      tables: [{ key: "a", label, seats: 4, fixed: false, placement: PLACE, partKeys: [] }],
    });
    await expect(check(z, input(own))).resolves.toBeUndefined();
    const other = await zone();
    const held = fresh("Held");
    const master = fresh("Master");
    await liveTable(other, held);
    await masterOf(other, [{ label: master }]);
    for (const label of [held, master]) {
      const error = await refusal(check(z, input(label)));
      expect(error.code).toBe("table.label_taken");
      expect(error.params).toEqual({ label });
    }
  });
});

describe("short names", () => {
  // Counted, never random: a random name could match one already claimed in this file's shared
  // database, and no label here starts with "#", so no proposed short name can either.
  let shortCount = 0;
  const short = () => `#${(shortCount++).toString(36).padStart(4, "0")}`;
  let nextDigits = 1000;
  const digits = () => String(nextDigits++);

  function entry(key: string, label: string, extra: Partial<SaveEntry> = {}): SaveEntry {
    return { key, label, seats: 4, fixed: false, placement: PLACE, partKeys: [], ...extra };
  }

  async function save(zoneId: string, input: ZonePlanSave) {
    const at = await layoutOf(zoneId);
    return inTx(v, (tx) => saveLayout(tx, NONE, at, input, NOW));
  }

  async function shortNamesOf(zoneId: string): Promise<Map<string, string | null>> {
    const plan = await readDefault(zoneId);
    return new Map(plan.tables.map((t) => [t.id, t.shortName]));
  }

  async function masterHolding(shortName: string): Promise<string> {
    const other = await zone();
    const label = fresh("Holder");
    const [id] = await masterOf(other, [{ label }]);
    await inTx(v, (tx) =>
      tx.update(floorPlanTables).set({ shortName }).where(eq(floorPlanTables.id, id!)),
    );
    return label;
  }

  async function liveHolding(shortName: string | null, label = fresh("Live")): Promise<string> {
    const other = await zone();
    const id = await liveTable(other, label);
    await inTx(v, (tx) =>
      tx.update(diningTables).set(shortNameColumns(shortName)).where(eq(diningTables.id, id)),
    );
    return label;
  }

  it("fills a new table's short name from its name when the save sends none", async () => {
    const z = await zone();
    const d = digits();
    const { ids } = await save(z, { revision: 0, tables: [entry("a", `Q ${d}`)] });
    expect((await shortNamesOf(z)).get(ids.a!)).toBe(`Q${d}`);
  });

  it("refuses a sent short name holding + that the table did not already have", async () => {
    const z = await zone();
    const error = await refusal(
      check(z, { revision: 0, tables: [entry("a", fresh("Plus"), { shortName: "1+2" })] }),
    );
    expect(error.code).toBe("floor_plan.invalid");
    expect(error.params).toEqual({ field: "tables.0.shortName" });
  });

  it("keeps a short name holding + that the table already had", async () => {
    const z = await zone();
    const label = fresh("Joined");
    const { ids } = await save(z, {
      revision: 0,
      tables: [entry("a", label, { shortName: short() })],
    });
    const joined = `${digits()}+`;
    await inTx(v, (tx) =>
      tx.update(floorPlanTables).set({ shortName: joined }).where(eq(floorPlanTables.id, ids.a!)),
    );
    await save(z, {
      revision: 1,
      tables: [entry("a", label, { id: ids.a!, shortName: joined, seats: 6 })],
    });
    expect((await shortNamesOf(z)).get(ids.a!)).toBe(joined);
  });

  it("proposes a short name without + for a new table whose name holds one", async () => {
    const z = await zone();
    const d = digits();
    // Read as one word, "1000+" would give "100".
    const { ids } = await save(z, { revision: 0, tables: [entry("a", `${d}+`)] });
    expect((await shortNamesOf(z)).get(ids.a!)).toBe(d);
  });

  it("refuses a new table whose name holds + when its proposal is taken", async () => {
    const z = await zone();
    const d = digits();
    await masterHolding(`Q${d}`);
    const error = await refusal(check(z, { revision: 0, tables: [entry("a", `Q+${d}`)] }));
    expect(error.code).toBe("floor_plan.invalid");
    expect(error.params).toEqual({ field: "tables.0.shortName" });
  });

  it("keeps a sent short name and reads it back", async () => {
    const z = await zone();
    const s = short();
    const { ids } = await save(z, {
      revision: 0,
      tables: [entry("a", fresh("Sent"), { shortName: ` ${s} ` })],
    });
    expect((await shortNamesOf(z)).get(ids.a!)).toBe(s);
  });

  it("keeps a stored short name when the save sends none and the name is unchanged", async () => {
    const z = await zone();
    const s = short();
    const label = fresh("Kept");
    const { ids } = await save(z, {
      revision: 0,
      tables: [entry("a", label, { shortName: s })],
    });
    await save(z, { revision: 1, tables: [entry("a", label, { id: ids.a!, seats: 6 })] });
    expect((await shortNamesOf(z)).get(ids.a!)).toBe(s);
  });

  it("a sent short name does not take an untouched table's stored one", async () => {
    const z = await zone();
    const s = short();
    const label = fresh("A");
    const { ids } = await save(z, {
      revision: 0,
      tables: [entry("a", label, { shortName: s })],
    });
    const error = await refusal(
      check(z, {
        revision: 1,
        tables: [entry("a", label, { id: ids.a! }), entry("b", fresh("B"), { shortName: s })],
      }),
    );
    expect(error.code).toBe("table.short_name_taken");
    expect(error.params).toEqual({ shortName: s, takenBy: label, field: "shortName" });
  });

  it("refuses a short name another zone's plan table or live table uses, ignoring case", async () => {
    const z = await zone();
    for (const holding of [masterHolding, liveHolding]) {
      const suffix = floorLabelSuffix().padStart(4, "0");
      const takenBy = await holding(`s${suffix}`);
      const sent = `S${suffix}`;
      const error = await refusal(
        check(z, { revision: 0, tables: [entry("a", fresh("New"), { shortName: sent })] }),
      );
      expect(error.code).toBe("table.short_name_taken");
      expect(error.params).toEqual({ shortName: sent, takenBy, field: "shortName" });
    }
  });

  it("names the plan table when a plan table and a live table both hold the short name", async () => {
    const other = await zone();
    const s = short();
    const planLabel = fresh("Plan");
    const [planId] = await masterOf(other, [{ label: planLabel }]);
    const live = await liveTable(other, fresh("Live"));
    await inTx(v, async (tx) => {
      await tx.update(floorPlanTables).set({ shortName: s }).where(eq(floorPlanTables.id, planId!));
      await tx.update(diningTables).set(shortNameColumns(s)).where(eq(diningTables.id, live));
    });
    const error = await refusal(
      check(await zone(), {
        revision: 0,
        tables: [entry("a", fresh("New"), { shortName: s })],
      }),
    );
    expect(error.code).toBe("table.short_name_taken");
    expect(error.params).toEqual({ shortName: s, takenBy: planLabel, field: "shortName" });
  });

  it("counts another zone's table with no short name by its full name", async () => {
    const d = digits();
    const takenBy = await liveHolding(null, `Q${d}`);
    const z = await zone();
    const { ids } = await save(z, { revision: 0, tables: [entry("a", `Q ${d}`)] });
    expect((await shortNamesOf(z)).get(ids.a!)).toBeNull();
    const error = await refusal(
      check(await zone(), {
        revision: 0,
        tables: [entry("a", fresh("New"), { shortName: `q${d}` })],
      }),
    );
    expect(error.code).toBe("table.short_name_taken");
    expect(error.params).toEqual({ shortName: `q${d}`, takenBy, field: "shortName" });
  });

  it("allows this zone's own live table's short name", async () => {
    const z = await zone();
    const s = short();
    const own = await liveTable(z, fresh("Own"));
    await inTx(v, (tx) =>
      tx.update(diningTables).set(shortNameColumns(s)).where(eq(diningTables.id, own)),
    );
    await expect(
      check(z, { revision: 0, tables: [entry("a", fresh("New"), { shortName: s })] }),
    ).resolves.toBeUndefined();
  });

  it("a rename with none sent takes the new name's proposal; one with its short name sent keeps it", async () => {
    const z = await zone();
    const [sa, sb] = [short(), short()];
    const { ids } = await save(z, {
      revision: 0,
      tables: [
        entry("a", fresh("A"), { shortName: sa }),
        entry("b", fresh("B"), { shortName: sb }),
      ],
    });
    const d = digits();
    await save(z, {
      revision: 1,
      tables: [
        entry("a", `Q ${d}`, { id: ids.a! }),
        entry("b", fresh("Renamed"), { id: ids.b!, shortName: sb }),
      ],
    });
    const names = await shortNamesOf(z);
    expect(names.get(ids.a!)).toBe(`Q${d}`);
    expect(names.get(ids.b!)).toBe(sb);
  });

  it("a short-name change alone moves the revision of the zone's other layouts", async () => {
    const d = await inTx(v, async (tx) => {
      const dept = await createDepartment(tx, { name: fresh("Dept") });
      const inside = await createServiceZone(tx, {
        name: fresh("Inside"),
        departmentId: dept.id,
      });
      const setIds: string[] = [];
      for (const name of ["Standard", "Dinner"]) {
        const row = { id: await addFloorPlanSet(tx, { departmentId: dept.id, name }) };
        setIds.push(row!.id);
      }
      return { zoneId: inside.id, standard: setIds[0]!, dinner: setIds[1]! };
    });
    const saveIn = (input: ZonePlanSave) =>
      inTx(v, (tx) => saveLayout(tx, NONE, { setId: d.standard, zoneId: d.zoneId }, input, NOW));
    const dinnerRevision = async () =>
      (await inTx(v, (tx) => readLayout(tx, { setId: d.dinner, zoneId: d.zoneId }))).revision;
    const label = fresh("Shared");
    const { ids } = await saveIn({
      revision: 0,
      tables: [entry("a", label, { shortName: short() })],
    });
    const before = await dinnerRevision();
    await saveIn({
      revision: 1,
      tables: [entry("a", label, { id: ids.a!, shortName: short() })],
    });
    expect(await dinnerRevision()).toBe(before + 1);
  });

  it("saves a table with none when its proposal is taken", async () => {
    const d = digits();
    await masterHolding(`Q${d}`);
    const z = await zone();
    const { ids } = await save(z, { revision: 0, tables: [entry("a", `Q ${d}`)] });
    expect((await shortNamesOf(z)).get(ids.a!)).toBeNull();
  });

  describe("a new name another zone's table shows as its short name", () => {
    // Four characters, so the name proposes itself as its short name.
    let next = 0;
    const tight = () => `Z${String(next++).padStart(3, "0")}`;

    /** Zone B, saved with Terrace holding `shortName`. */
    async function terraceHolding(shortName: string) {
      const zoneB = await zone();
      const terrace = fresh("Terrace");
      const { ids } = await save(zoneB, {
        revision: 0,
        tables: [entry("t", terrace, { shortName })],
      });
      return { zoneB, terrace, terraceId: ids.t! };
    }

    it("refuses adding it, naming the holder, and writes nothing", async () => {
      const s = tight();
      const { terrace } = await terraceHolding(s);
      const zoneA = await zone();
      const error = await refusal(save(zoneA, { revision: 0, tables: [entry("a", s)] }));
      expect(error.code).toBe("table.label_taken");
      expect(error.params).toEqual({ label: s, takenBy: terrace });
      const plan = await readDefault(zoneA);
      expect(plan.revision).toBe(0);
      expect(plan.tables).toEqual([]);
    });

    it("refuses adding a name another zone's table with no short name shows, ignoring case", async () => {
      const s = tight();
      const takenBy = await liveHolding(null, s.toLowerCase());
      const error = await refusal(check(await zone(), { revision: 0, tables: [entry("a", s)] }));
      expect(error.code).toBe("table.label_taken");
      expect(error.params).toEqual({ label: s, takenBy });
    });

    it("refuses renaming a table to it", async () => {
      const s = tight();
      const { terrace } = await terraceHolding(s);
      const zoneA = await zone();
      const label = fresh("Window");
      const { ids } = await save(zoneA, { revision: 0, tables: [entry("a", label)] });
      const before = await readDefault(zoneA);
      const error = await refusal(
        save(zoneA, { revision: 1, tables: [entry("a", ` ${s} `, { id: ids.a! })] }),
      );
      expect(error.code).toBe("table.label_taken");
      expect(error.params).toEqual({ label: s, takenBy: terrace });
      expect(await readDefault(zoneA)).toEqual(before);
    });

    it("does not refuse a table already stored under it that the save leaves as it is", async () => {
      const s = tight();
      const zoneA = await zone();
      const [id] = await masterOf(zoneA, [{ label: s }]);
      await masterHolding(s);
      const { ids } = await save(zoneA, {
        revision: 1,
        tables: [entry("a", s, { id: id!, seats: 6 })],
      });
      expect(ids.a).toBe(id);
      expect((await shortNamesOf(zoneA)).get(id!)).toBeNull();
    });

    it("accepts adding it when no other table holds it, and gives it as the short name", async () => {
      const s = tight();
      const zoneA = await zone();
      const { ids } = await save(zoneA, { revision: 0, tables: [entry("a", s)] });
      expect((await shortNamesOf(zoneA)).get(ids.a!)).toBe(s);
    });

    it("leaves the holder's short name in place for its own zone's next save", async () => {
      const s = tight();
      const { zoneB, terrace, terraceId } = await terraceHolding(s);
      const error = await refusal(save(await zone(), { revision: 0, tables: [entry("a", s)] }));
      expect(error.code).toBe("table.label_taken");
      await save(zoneB, {
        revision: 1,
        tables: [entry("t", terrace, { id: terraceId, seats: 6 })],
      });
      expect((await shortNamesOf(zoneB)).get(terraceId)).toBe(s);
    });
  });
});

it("refuses a type from another department even with the same seat count", async () => {
  await inTx(v, async (tx) => {
    const other = await createDepartment(tx, { name: fresh("Other") });
    const [type] = await tx.select().from(tableTypes).where(eq(tableTypes.departmentId, other.id));
    const at = await defaultLayout(tx, v.tables.zoneId);
    const { revision } = await readLayout(tx, at);
    await expect(
      checkLayoutSave(
        tx,
        [],
        at,
        {
          revision,
          tables: [
            {
              key: "a",
              label: fresh("A"),
              typeId: type!.id,
              seats: type!.seats,
              fixed: false,
              placement: null,
              partKeys: [],
            },
          ],
        },
        NOW,
      ),
    ).rejects.toMatchObject({ code: "table_type.not_found", params: { typeId: type!.id } });
  });
});

it("refuses a department type on a joined table with its own seat count", async () => {
  await inTx(v, async (tx) => {
    const dept = await createDepartment(tx, { name: fresh("Joined") });
    const zone = await createServiceZone(tx, { departmentId: dept.id, name: fresh("Room") });
    const [type] = await tx.select().from(tableTypes).where(eq(tableTypes.departmentId, dept.id));
    const at = await defaultLayout(tx, zone.id);
    const tables = longTableEntries();
    tables[3]!.typeId = type!.id;
    await expect(checkLayoutSave(tx, [], at, { revision: 0, tables }, NOW)).rejects.toMatchObject({
      code: "floor_plan.invalid",
      params: { field: "tables.3.typeId" },
    });
  });
});
