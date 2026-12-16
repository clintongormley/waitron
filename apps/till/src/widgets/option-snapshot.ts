// Deep-import the menu leaf: the `@waitron/menu` barrel would pull drizzle and the DB layer
// into the browser bundle.
import {
  optionSnapshotLabels,
  staffOptionSnapshotLabels,
} from "@waitron/menu/src/option-snapshot-labels.js";
import type { OptionSnapshot } from "@waitron/shared";

/**
 * Which name a screen reads: the kitchen screen and the pass read the kitchen name, the basket and
 * table screen the staff name.
 */
export type OptionReader = { reads: "kitchen" } | { reads: "staff" };

/**
 * One `<list>: <label>` line per frozen options answer. The wording rules live in
 * `packages/menu/src/option-snapshot-labels.ts`.
 *
 * Extras are not here: each pick is its own priced child line.
 */
export function optionAnswers(
  snapshots: readonly OptionSnapshot[] | undefined,
  reader: OptionReader,
): string[] {
  if (snapshots === undefined) return [];
  switch (reader.reads) {
    case "kitchen":
      return optionSnapshotLabels(snapshots);
    case "staff":
      return staffOptionSnapshotLabels(snapshots);
  }
}

/** Short staff names for a dish's second line. */
export function optionNames(snapshots: readonly OptionSnapshot[] = []): string[] {
  return snapshots.map(({ labelName }) => Object.values(labelName)[0] ?? "").filter(Boolean);
}

export function staffDishDetails(
  extras: string[],
  snapshots: readonly OptionSnapshot[] | undefined,
): string[] {
  return [...extras, ...optionAnswers(snapshots, { reads: "staff" })];
}

export function savedDishChoices(
  snapshots: readonly OptionSnapshot[] | undefined,
  extraNames: readonly string[],
): string[] {
  return [...optionNames(snapshots), ...extraNames];
}
