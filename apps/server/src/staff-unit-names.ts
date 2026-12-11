import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { units, workingOrderLines, type Transaction } from "@waitron/db";
import { readSavedContentLanguages } from "@waitron/menu";
import { unitPresentation } from "@waitron/menu/src/unit-presentation.js";
import { resolveEnabledContentText } from "@waitron/shared";

type Words = Record<string, string>;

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
