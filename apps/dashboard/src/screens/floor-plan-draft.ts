import {
  SHORT_NAME_MAX,
  createLabelComparator,
  proposeShortName,
  refusesShortNamePlus,
  shortNameKey,
  shortNameLength,
} from "@waitron/shared";
import { NEW_TABLE_SIZE, clampToGrid, firstFreeSpot } from "@waitron/ui";
import type { PlanPlacement } from "../api/client.js";
import type { FloorPlan, FloorPlanSave } from "../api/venue-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";

/** The most seats a table may hold. */
export const MAX_SEATS = 999;

export interface DraftTable {
  key: string;
  id: string | null;
  liveTableId: string | null;
  label: string;
  shortName: string;
  typeId?: string;
  /** For ordinary tables the count is for display and joined-table suggestions only. */
  seats: number | null;
  fixed: boolean;
  placement: PlanPlacement | null;
  /** A joined table's part keys, possibly too few; null for a table that is not a joined table. */
  parts: readonly string[] | null;
  /** Read from the plan and never sent: the server works out a kept size itself. */
  keptSize: { width: number; height: number } | null;
  /** The plan's stored short name, never sent: a "+" stored before the check is kept untouched. */
  savedShortName?: string;
}

export interface FloorPlanDraft {
  tables: DraftTable[];
}

/** A panel or dialog's new draft for the page; changes sharing a `mergeKey` make one undo step. */
export interface FloorPlanChange {
  draft: FloorPlanDraft;
  mergeKey?: string;
}

export function sendChange(host: EventTarget, draft: FloorPlanDraft, mergeKey?: string): void {
  host.dispatchEvent(
    new CustomEvent<FloorPlanChange>("floor-plan-change", {
      detail: mergeKey === undefined ? { draft } : { draft, mergeKey },
      bubbles: true,
      composed: true,
    }),
  );
}

export function tableName(table: Pick<DraftTable, "label"> | undefined): string {
  return table?.label.trim() || t("floor_plan_editor.unnamed");
}

export const seatCount = (seats: number) =>
  seats === 1
    ? t("floor_plan_editor.seat_count_one")
    : fill("floor_plan_editor.seat_count", { count: String(seats) });

type TablePatch = Partial<
  Pick<DraftTable, "label" | "shortName" | "typeId" | "seats" | "fixed" | "placement">
>;

export function draftFromPlan(plan: FloorPlan): FloorPlanDraft {
  return {
    tables: plan.tables.map((t) => ({
      key: t.id,
      id: t.id,
      liveTableId: t.liveTableId,
      label: t.label,
      shortName: t.shortName ?? proposeShortName(t.label),
      ...(t.typeId ? { typeId: t.typeId } : {}),
      seats: t.seats,
      fixed: t.fixed,
      placement: t.placement === null ? null : { ...t.placement },
      parts: t.partIds.length === 0 ? null : [...t.partIds],
      keptSize: t.keptSize === null ? null : { ...t.keptSize },
      ...(t.shortName === null ? {} : { savedShortName: t.shortName }),
    })),
  };
}

export function saveFromDraft(revision: number, draft: FloorPlanDraft): FloorPlanSave {
  return {
    revision,
    tables: draft.tables.map((t) => ({
      ...(t.id !== null ? { id: t.id } : {}),
      key: t.key,
      label: t.label,
      shortName: t.shortName.trim(),
      ...(t.parts === null ? { typeId: t.typeId } : { seats: t.seats }),
      fixed: t.fixed,
      placement: t.placement,
      partKeys: t.parts === null ? [] : [...t.parts],
    })),
  };
}

export function rekeyWith(ids: Readonly<Record<string, string>>): (key: string) => string {
  return (key) => (Object.hasOwn(ids, key) ? ids[key]! : key);
}

/** After a save: each key the answer names becomes that master id, as key and id. */
export function rekeyDraft(
  draft: FloorPlanDraft,
  ids: Readonly<Record<string, string>>,
): FloorPlanDraft {
  const rekey = rekeyWith(ids);
  return {
    tables: draft.tables.map((t) => {
      const parts = t.parts === null ? null : t.parts.map(rekey);
      return Object.hasOwn(ids, t.key)
        ? { ...t, key: ids[t.key]!, id: ids[t.key]!, parts }
        : { ...t, parts };
    }),
  };
}

/** After a save: each table the save sent holds, as its stored short name, the one it sent. */
export function withSentShortNames(draft: FloorPlanDraft, sent: FloorPlanDraft): FloorPlanDraft {
  const sentNames = new Map(sent.tables.map((t) => [t.key, t.shortName.trim()]));
  return {
    tables: draft.tables.map((t) => {
      const savedShortName = sentNames.get(t.key);
      return savedShortName === undefined ? t : { ...t, savedShortName };
    }),
  };
}

/** The server stores labels and short names trimmed; a table sent with either padded takes the
 *  trimmed one, while it still holds what was sent. */
export function trimLabels(draft: FloorPlanDraft, sent: FloorPlanDraft = draft): FloorPlanDraft {
  const padded = new Map(
    sent.tables.flatMap((t) =>
      t.label === t.label.trim() && t.shortName === t.shortName.trim() ? [] : [[t.key, t] as const],
    ),
  );
  if (padded.size === 0) return draft;
  return {
    ...draft,
    tables: draft.tables.map((t) => {
      const was = padded.get(t.key);
      if (was === undefined) return t;
      const label = was.label === t.label ? t.label.trim() : t.label;
      const shortName = was.shortName === t.shortName ? t.shortName.trim() : t.shortName;
      return label === t.label && shortName === t.shortName ? t : { ...t, label, shortName };
    }),
  };
}

/** Each table keyed as in `from` takes its live table from there; the same draft when none moves. */
export function withLiveTables(draft: FloorPlanDraft, from: FloorPlanDraft): FloorPlanDraft {
  const live = new Map(from.tables.map((t) => [t.key, t.liveTableId]));
  let moved = false;
  const tables = draft.tables.map((t) => {
    const liveTableId = live.get(t.key);
    if (liveTableId == null || liveTableId === t.liveTableId) return t;
    moved = true;
    return { ...t, liveTableId };
  });
  return moved ? { ...draft, tables } : draft;
}

function sameParts(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === null || b === null) return a === b;
  const set = new Set(a);
  return set.size === new Set(b).size && b.every((key) => set.has(key));
}

function sameTable(a: DraftTable, b: DraftTable): boolean {
  if (
    a.id !== b.id ||
    a.liveTableId !== b.liveTableId ||
    a.label !== b.label ||
    a.shortName !== b.shortName ||
    a.typeId !== b.typeId ||
    a.seats !== b.seats ||
    a.fixed !== b.fixed ||
    !sameParts(a.parts, b.parts)
  ) {
    return false;
  }
  const p = a.placement;
  const q = b.placement;
  if (p === null || q === null) return p === q;
  return (
    p.x === q.x &&
    p.y === q.y &&
    p.width === q.width &&
    p.height === q.height &&
    p.shape === q.shape &&
    p.rotation === q.rotation
  );
}

/** Same tables by key with the same values. */
export function sameDraft(a: FloorPlanDraft, b: FloorPlanDraft): boolean {
  if (a.tables.length !== b.tables.length) return false;
  const byKey = new Map(b.tables.map((t) => [t.key, t]));
  for (const t of a.tables) {
    const other = byKey.get(t.key);
    if (other === undefined || !sameTable(t, other)) return false;
  }
  return true;
}

export type DraftProblem =
  | "label_missing"
  | "label_repeated"
  | "short_name_missing"
  | "short_name_too_long"
  | "short_name_plus"
  | "short_name_repeated"
  | "table_type_required"
  | "parts_too_few";

export interface DraftCheck {
  key: string;
  problem: DraftProblem;
  /** short_name_repeated: the other table's name, and this table's short name. */
  takenBy?: string;
  shortName?: string;
}

export function checkDraft(draft: FloorPlanDraft): DraftCheck | null {
  const seen = new Set<string>();
  const shortNames = new Map<string, DraftTable>();
  for (const t of draft.tables) {
    const label = t.label.trim();
    if (label === "") return { key: t.key, problem: "label_missing" };
    if (seen.has(label)) return { key: t.key, problem: "label_repeated" };
    seen.add(label);
    const shortName = t.shortName.trim();
    if (shortName === "") return { key: t.key, problem: "short_name_missing" };
    if (shortNameLength(shortName) > SHORT_NAME_MAX)
      return { key: t.key, problem: "short_name_too_long" };
    if (refusesShortNamePlus(shortName, t.savedShortName))
      return { key: t.key, problem: "short_name_plus" };
    const earlier = shortNames.get(shortNameKey(shortName));
    if (earlier !== undefined)
      return {
        key: t.key,
        problem: "short_name_repeated",
        takenBy: tableName(earlier),
        shortName,
      };
    shortNames.set(shortNameKey(shortName), t);
    if (t.parts === null && !t.typeId) return { key: t.key, problem: "table_type_required" };
    if (t.parts !== null && t.parts.length < 2) return { key: t.key, problem: "parts_too_few" };
  }
  return null;
}

/** The short name a rename leaves: the new name's proposal while it was the old one's. */
export function followName(shortName: string, oldLabel: string, newLabel: string): string {
  return shortName === proposeShortName(oldLabel) ? proposeShortName(newLabel) : shortName;
}

function mapTable(
  draft: FloorPlanDraft,
  key: string,
  change: (table: DraftTable) => DraftTable,
): FloorPlanDraft {
  if (!draft.tables.some((t) => t.key === key)) return draft;
  return { ...draft, tables: draft.tables.map((t) => (t.key === key ? change(t) : t)) };
}

export function patchTable(draft: FloorPlanDraft, key: string, patch: TablePatch): FloorPlanDraft {
  const copied =
    patch.placement === undefined || patch.placement === null
      ? patch
      : { ...patch, placement: { ...patch.placement } };
  return mapTable(draft, key, (t) => ({ ...t, ...copied }));
}

export function renameTable(draft: FloorPlanDraft, key: string, label: string): FloorPlanDraft {
  return mapTable(draft, key, (t) => ({
    ...t,
    label,
    shortName: followName(t.shortName, t.label, label),
  }));
}

export function changePlacement(
  draft: FloorPlanDraft,
  key: string,
  change: Partial<PlanPlacement>,
): FloorPlanDraft {
  return mapTable(draft, key, (t) =>
    t.placement === null ? t : { ...t, placement: { ...t.placement, ...change } },
  );
}

/** Puts a spare table at `at` as given, overlaps included, or else at the first free spot; with
 *  none it returns `draft` itself, which the tables list reads as no room. A joined table takes its
 *  parts off in the same change, and a part whose joined table stands is not placed: a layout never
 *  places both. */
export function placeTable(draft: FloorPlanDraft, key: string, at?: PlanPlacement): FloorPlanDraft {
  const table = draft.tables.find((t) => t.key === key);
  if (table === undefined || table.placement !== null) return draft;
  if (joinedTableOf(draft, key)?.placement != null) return draft;
  const parts = new Set(table.parts ?? []);
  const place = (placement: PlanPlacement): FloorPlanDraft => ({
    ...draft,
    tables: draft.tables.map((t) =>
      t.key === key
        ? { ...t, placement: { ...placement } }
        : parts.has(t.key) && t.placement !== null
          ? { ...t, placement: null }
          : t,
    ),
  });
  if (at !== undefined) return place(at);
  const size = table.keptSize ?? { width: NEW_TABLE_SIZE, height: NEW_TABLE_SIZE };
  const placed = draft.tables.flatMap((t) =>
    t.placement === null || t.key === key || parts.has(t.key) ? [] : [t.placement],
  );
  const spot = firstFreeSpot(placed, size);
  if (spot === null) return draft;
  return place({
    x: clampToGrid(spot.x),
    y: clampToGrid(spot.y),
    width: size.width,
    height: size.height,
    shape: "rect",
    rotation: 0,
  });
}

export function joinedTableOf(draft: FloorPlanDraft, key: string): DraftTable | undefined {
  return draft.tables.find((t) => t.parts?.includes(key) === true);
}

/** Deleting a part takes it out of its joined table; a joined table's own delete frees its parts. */
export function deleteTable(draft: FloorPlanDraft, key: string): FloorPlanDraft {
  if (!draft.tables.some((t) => t.key === key)) return draft;
  return {
    ...draft,
    tables: draft.tables.flatMap((t) => {
      if (t.key === key) return [];
      if (t.parts?.includes(key) !== true) return [t];
      return [{ ...t, parts: t.parts.filter((part) => part !== key) }];
    }),
  };
}

/** Puts a table back, as given, after the others. A part re-joins the joined table that held it
 *  in `opened` when that table is in the draft and no other joined table holds the part, off the
 *  layout when that joined table stands; a joined table keeps only the parts `freeTables` would
 *  still offer it. */
export function restoreTable(
  draft: FloorPlanDraft,
  table: DraftTable,
  opened: FloorPlanDraft,
): FloorPlanDraft {
  if (draft.tables.some((t) => t.key === table.key)) return draft;
  const free = new Set(freeTables(draft).map((t) => t.key));
  const parts = table.parts === null ? null : table.parts.filter((part) => free.has(part));
  const heldBy = joinedTableOf(opened, table.key)?.key;
  const rejoins = heldBy !== undefined && joinedTableOf(draft, table.key) === undefined;
  const joinedStands = rejoins && draft.tables.find((t) => t.key === heldBy)?.placement != null;
  const placement = table.placement === null || joinedStands ? null : { ...table.placement };
  const tables = draft.tables.map((t) =>
    rejoins && t.key === heldBy && t.parts !== null ? { ...t, parts: [...t.parts, table.key] } : t,
  );
  return { ...draft, tables: [...tables, { ...table, placement, parts }] };
}

export function addTables(
  draft: FloorPlanDraft,
  tables: {
    label: string;
    shortName?: string;
    typeId?: string;
    seats: number | null;
    fixed: boolean;
  }[],
  nextKey: () => string,
): FloorPlanDraft {
  return {
    ...draft,
    tables: [
      ...draft.tables,
      ...tables.map((t) => ({
        key: nextKey(),
        id: null,
        liveTableId: null,
        label: t.label,
        shortName: t.shortName ?? proposeShortName(t.label),
        ...(t.typeId ? { typeId: t.typeId } : {}),
        seats: t.seats,
        fixed: t.fixed,
        placement: null,
        parts: null,
        keptSize: null,
      })),
    ],
  };
}

export function addJoinedTable(
  draft: FloorPlanDraft,
  table: { label: string; shortName?: string; seats: number | null; parts: readonly string[] },
  nextKey: () => string,
): FloorPlanDraft {
  return {
    ...draft,
    tables: [
      ...draft.tables,
      {
        key: nextKey(),
        id: null,
        liveTableId: null,
        label: table.label,
        shortName: table.shortName ?? proposeShortName(table.label),
        seats: table.seats,
        fixed: false,
        placement: null,
        parts: [...table.parts],
        keptSize: null,
      },
    ],
  };
}

export function setParts(
  draft: FloorPlanDraft,
  key: string,
  parts: readonly string[],
): FloorPlanDraft {
  return mapTable(draft, key, (t) => ({ ...t, parts: [...parts] }));
}

/** Tables a joined table may be made of: off the plan, not joined tables, and in no joined table
 *  but `joinedKey`. */
export function freeTables(draft: FloorPlanDraft, joinedKey?: string): DraftTable[] {
  const compare = createLabelComparator(currentLocale());
  return draft.tables
    .filter((t) => {
      if (t.placement !== null || t.parts !== null) return false;
      const heldBy = joinedTableOf(draft, t.key);
      return heldBy === undefined || heldBy.key === joinedKey;
    })
    .sort((a, b) => compare(tableName(a), tableName(b)));
}

export function madeOfText(names: readonly string[]): string {
  return [...names].sort(createLabelComparator(currentLocale())).join(", ");
}

/** The marked table keeps its mark while it fails at all, even when `checkDraft` blames another. */
export function tableProblem(draft: FloorPlanDraft, key: string): DraftCheck | null {
  const table = draft.tables.find((t) => t.key === key);
  if (table === undefined) return null;
  const label = table.label.trim();
  if (label === "") return { key, problem: "label_missing" };
  if (draft.tables.some((t) => t.key !== key && t.label.trim() === label))
    return { key, problem: "label_repeated" };
  const shortName = table.shortName.trim();
  if (shortName === "") return { key, problem: "short_name_missing" };
  if (shortNameLength(shortName) > SHORT_NAME_MAX) return { key, problem: "short_name_too_long" };
  if (refusesShortNamePlus(shortName, table.savedShortName))
    return { key, problem: "short_name_plus" };
  const holder = draft.tables.find(
    (t) => t.key !== key && shortNameKey(t.shortName.trim()) === shortNameKey(shortName),
  );
  if (holder !== undefined)
    return { key, problem: "short_name_repeated", takenBy: tableName(holder), shortName };
  if (table.parts === null && !table.typeId) return { key, problem: "table_type_required" };
  return table.parts !== null && table.parts.length < 2 ? { key, problem: "parts_too_few" } : null;
}
