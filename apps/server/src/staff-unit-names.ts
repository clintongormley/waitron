import { takesExtras, type ExtrasUnit } from "@waitron/menu/src/unit-extras.js";
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { units, workingOrderLines, type Transaction } from "@waitron/db";
import { EACH_UNIT_ID, readContentLanguages, readSavedContentLanguages } from "@waitron/menu";
import { isCountedInEach } from "@waitron/orders-sales/receipt-figures.js";
import { unitPresentation } from "@waitron/menu/src/unit-presentation.js";
import { FALLBACK_LOCALE, resolveEnabledContentText, type HardwareUnit } from "@waitron/shared";

type Words = Record<string, string>;

/** A measured amount's unit on a staff screen; only Waitron's own units have a code. */
export interface StaffUnit {
  unitName: Words;
  hardwareUnit?: HardwareUnit;
}

export const unitCode = (
  hardwareUnit: HardwareUnit | null | undefined,
): Pick<StaffUnit, "hardwareUnit"> => (hardwareUnit ? { hardwareUnit } : {});

/**
 * The words a staff screen shows for the units of `lineIds`: a line's saved word first, then the
 * unit's words in the menu's other languages. A line is absent, and shows its saved words alone,
 * when it is sold in Each, no word was saved, its unit is gone, or the unit's word in the saved
 * language has changed. For display only: paper, receipts and sales read the saved words.
 */
export async function readStaffUnitNames(
  tx: Transaction,
  lineIds: readonly string[],
): Promise<Map<string, Words>> {
  if (lineIds.length === 0) return new Map();
  const rows = await tx
    .select({
      lineId: workingOrderLines.id,
      saved: workingOrderLines.unitName,
      name: units.name,
      abbreviation: units.abbreviation,
      staffName: units.staffName,
      staffAbbreviation: units.staffAbbreviation,
    })
    .from(workingOrderLines)
    .innerJoin(units, eq(units.id, workingOrderLines.unitId))
    .where(
      and(
        inArray(
          workingOrderLines.id,
          sql`(select value from json_each(${JSON.stringify(lineIds)}))`,
        ),
        isNotNull(workingOrderLines.unitName),
        eq(workingOrderLines.soldInEach, false),
      ),
    );
  if (rows.length === 0) return new Map();
  const languages = (await readSavedContentLanguages(tx))?.languages ?? [];
  const inOnly = (language: string) => ({ defaultLanguage: language, languages: [language] });
  return new Map(
    rows.flatMap(({ lineId, saved, ...unit }): [string, Words][] => {
      const [first] = Object.entries(saved!);
      if (first === undefined) return [];
      const [language, word] = first;
      if (unitPresentation(unit, language, inOnly(language)).abbreviation !== word) return [];
      const others = languages
        .filter((other) => !Object.hasOwn(saved!, other))
        .map((other) => [other, resolveEnabledContentText(unit.abbreviation, other, inOnly(other))])
        .filter(([, text]) => text !== "");
      return [[lineId, { ...saved!, ...Object.fromEntries(others) }]];
    }),
  );
}

export const staffUnitColumns = {
  unitName: workingOrderLines.unitName,
  hardwareUnit: workingOrderLines.hardwareUnit,
  soldInEach: workingOrderLines.soldInEach,
  countAsPortions: workingOrderLines.countAsPortions,
};

interface StaffLine {
  id: string;
  parentLineId?: string | null;
  unitName: Words | null;
  hardwareUnit: HardwareUnit | null;
  soldInEach: boolean | null;
  countAsPortions: boolean;
}

// An extra's per-dish count belongs to its parent. Its own sale unit decides whether it is measured.
export function staffDishUnit(
  line: StaffLine | typeof workingOrderLines.$inferInsert,
): StaffUnit | null {
  return line.unitName == null ||
    line.soldInEach ||
    (line.parentLineId == null && line.countAsPortions)
    ? null
    : { unitName: line.unitName, ...unitCode(line.hardwareUnit) };
}

type DraftUnit = { id: string; hardwareUnit: HardwareUnit | null } & ExtrasUnit &
  Parameters<typeof unitPresentation>[0];

export async function draftDishUnits(tx: Transaction) {
  const config = await readContentLanguages(tx, FALLBACK_LOCALE);
  return (unit: DraftUnit | null | undefined, extra = false): Partial<StaffUnit> => {
    if (!unit || (extra ? unit.id === EACH_UNIT_ID : takesExtras(unit))) return {};
    return {
      unitName: Object.fromEntries(
        config.languages.map((language) => [
          language,
          unitPresentation(unit, language, config).abbreviation,
        ]),
      ),
      ...unitCode(unit.hardwareUnit),
    };
  };
}

export function pricedDishUnit(line: Parameters<typeof staffDishUnit>[0]): Partial<StaffUnit> {
  return staffDishUnit(line) ?? {};
}

/** A receipt line's unit; it keeps no mark of a sale in Each, so its words are read. */
export function filedLineUnit(
  line: Pick<StaffLine, "unitName" | "hardwareUnit">,
  quantity: string,
): Partial<StaffUnit> {
  return line.unitName === null || isCountedInEach(line.unitName, quantity)
    ? {}
    : { unitName: line.unitName, ...unitCode(line.hardwareUnit) };
}

export async function readStaffDishUnits(tx: Transaction, lines: readonly StaffLine[]) {
  const saved = new Map<string, StaffUnit>();
  const translatable: string[] = [];
  for (const line of lines) {
    const unit = staffDishUnit(line);
    if (unit === null) continue;
    saved.set(line.id, unit);
    if (line.soldInEach === false) translatable.push(line.id);
  }
  const names = await readStaffUnitNames(tx, translatable);
  for (const [id, unitName] of names) saved.set(id, { ...saved.get(id), unitName });
  return saved;
}
