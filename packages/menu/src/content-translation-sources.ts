import { translationSources, type Transaction, type TranslationSourceRow } from "@waitron/db";
import type { ContentLanguages, TranslationGapKind } from "@waitron/shared";
import { and, eq, sql, type SQL } from "drizzle-orm";
import { blankTranslationSql, LIVE_CANDIDATE } from "./content-translation-candidates.js";
import type { TranslationCellEdit, TranslationCellRef } from "./content-translation-types.js";

const STORED_KINDS: Partial<Record<TranslationGapKind, TranslationSourceRow["kind"]>> = {
  variant: "product",
  menu: "section",
  set_menu: "section",
};
const key = (cell: TranslationCellRef) =>
  JSON.stringify([STORED_KINDS[cell.kind] ?? cell.kind, cell.id, cell.field, cell.language]);

function storedFor(cells: readonly TranslationCellRef[]): SQL {
  const { kind, itemId, field, language } = translationSources;
  return sql`(${kind}, ${itemId}, ${field}, ${language}) in (
    select json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'),
      json_extract(value, '$[3]')
    from json_each(${`[${cells.map(key).join()}]`}))`;
}

const storedKind = (column: SQL) =>
  sql`case ${column} ${sql.join(
    Object.entries(STORED_KINDS).map(([kind, table]) => sql`when ${kind} then ${table}`),
    sql` `,
  )} else ${column} end`;

/** Joins each requested cell (`r`) to the names it was last right beside. */
export const JOIN_SOURCES = sql`left join translation_sources s on s.kind = ${storedKind(sql`r.kind`)}
  and s.item_id = r.id and s.field = r.field and s.language = r.language`;

/** One row per language and out-of-date item, read from the query's `candidates`. */
export function outOfDateItems({ defaultLanguage }: ContentLanguages): SQL {
  const main = `$."${defaultLanguage}"`;
  return sql`select distinct language, kind, id from (
      select s.language, c.kind, c.id, s.made_from, '$."' || s.language || '"' as own,
        case s.field when 'name' then c.names else c.abbreviations end as texts
      from translation_sources s cross join (
        select kind, id, names, abbreviations, ${storedKind(sql`kind`)} as stored from candidates
        where ${LIVE_CANDIDATE}
      ) c on c.id = s.item_id and c.stored = s.kind
    ) where json_extract(made_from, own) = json_extract(texts, own)
      and json_extract(made_from, ${main}) <> json_extract(texts, ${main})
      and not ${blankTranslationSql(sql`json_extract(made_from, ${main})`)}
      and not ${blankTranslationSql(sql`json_extract(texts, ${main})`)}`;
}

/**
 * A saved translation is right beside today's main text, also when it was saved unchanged. An
 * edit that still has a suggestion's id only dismisses that suggestion, so its row stays.
 */
export async function clearSavedSources(
  tx: Transaction,
  edits: readonly TranslationCellEdit[],
): Promise<void> {
  const settled = edits.filter((edit) => edit.suggestionId === undefined);
  if (settled.length) await tx.delete(translationSources).where(storedFor(settled));
}

export interface AcceptedCorrection {
  kind: TranslationGapKind;
  id: string;
  language: string;
  wrong: string;
  right: string;
}

/** Runs after the corrected names are written, because that write makes the rows. */
export async function advanceCorrectedSources(
  tx: Transaction,
  corrections: readonly AcceptedCorrection[],
): Promise<void> {
  if (!corrections.length) return;
  const { kind, itemId, field, madeFrom } = translationSources;
  const fixes = sql`json_each(${JSON.stringify(
    corrections.map((fix) => ({ ...fix, kind: STORED_KINDS[fix.kind] ?? fix.kind })),
  )})`;
  await tx
    .update(translationSources)
    .set({
      madeFrom: sql`json_patch(${madeFrom}, (
        select json_group_object(value ->> 'language', value ->> 'right') from ${fixes}
        where value ->> 'kind' = ${kind} and value ->> 'id' = ${itemId}
          and json_extract(${madeFrom}, '$."' || (value ->> 'language') || '"') = value ->> 'wrong'))`,
    })
    .where(
      and(
        eq(field, "name"),
        sql`(${kind}, ${itemId}) in (select value ->> 'kind', value ->> 'id' from ${fixes})`,
      ),
    );
}

/** The old main language was nobody's translation, so its rows would mark it out of date wrongly. */
export async function clearOldMainLanguageSources(
  tx: Transaction,
  before: string | undefined,
  after: string,
): Promise<void> {
  if (before !== undefined && before !== after)
    await tx.delete(translationSources).where(eq(translationSources.language, before));
}

/** The delete trigger cannot tell an included menu taken out of its menu from a save, which adds the
 * same id again, so it leaves rows for both. */
export async function pruneRemovedFolderSources(tx: Transaction): Promise<void> {
  await tx
    .delete(translationSources)
    .where(
      and(
        eq(translationSources.kind, "included_menu"),
        sql`${translationSources.itemId} not in (select id from section_members)`,
      ),
    );
}
