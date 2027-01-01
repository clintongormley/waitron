import type { Transaction } from "@waitron/db";
import type { ContentTranslationContribution } from "@waitron/module";
import type {
  ContentLanguages,
  LanguageTranslationGaps,
  LanguageTranslationGapCount,
  TranslationGap,
  TranslationGapKind,
  TranslationGapReason,
} from "@waitron/shared";
import { sql } from "drizzle-orm";
import { TRANSLATION_GAP_KINDS as KIND_ORDER } from "@waitron/shared";
import { missingWithoutSuggestion } from "./content-suggestion-store.js";
import { translationGapsQuery } from "./content-translation-candidates.js";
import { outOfDateItems } from "./content-translation-sources.js";
export type {
  LanguageTranslationGaps,
  LanguageTranslationGapCount,
  TranslationGap,
  TranslationGapKind,
  TranslationGapReason,
} from "@waitron/shared";

type GapRow = {
  language: string;
  kind: TranslationGapKind;
  id: string;
  name: string;
  owner: string | null;
  owner_name: string | null;
  reason: TranslationGapReason;
};

export async function listTranslationGapReport(
  tx: Transaction,
  config: ContentLanguages,
  contributions?: readonly ContentTranslationContribution[],
): Promise<LanguageTranslationGaps[]> {
  const result =
    await tx.execute<GapRow>(sql`${translationGapsQuery(config, undefined, contributions)}
    select language, kind, id, name, owner, owner_name,
      case when kind not in ('unit', 'included_menu') and (names is null or names = '{}')
        then 'absent' else 'partial' end as reason from gaps`);
  return config.languages.map((language) => {
    const gaps: TranslationGap[] = result.rows
      .filter((row) => row.language === language)
      .map(({ kind, id, name, reason, owner, owner_name }) => ({
        kind,
        id,
        name,
        reason,
        ...(owner !== null && kind !== "product"
          ? { parent: { id: owner, name: owner_name ?? "" } }
          : {}),
      }));
    gaps.sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
        compare(a.name, b.name) ||
        compare(a.id, b.id),
    );
    return { language, gaps };
  });
}

export async function listTranslationGapCounts(
  tx: Transaction,
  config: ContentLanguages,
  kinds: readonly TranslationGapKind[] = KIND_ORDER,
  contributions?: readonly ContentTranslationContribution[],
  required: string[] = [],
): Promise<LanguageTranslationGapCount[]> {
  const withoutSuggestion = await missingWithoutSuggestion(
    tx,
    { config, required, ...(contributions && { contributions }) },
    kinds,
    sql`gaps.language`,
    sql`gaps.id`,
  );
  const result = await tx.execute<{
    language: string;
    count: number;
    missing: number;
    outOfDate: number | null;
  }>(sql`${translationGapsQuery(config, kinds, contributions)},
      old as (select language, count(*) as total from (${outOfDateItems(config)}) group by language)
    select enabled.value as language, count(gaps.id) as count, old.total as outOfDate,
      count(gaps.id) filter (where ${withoutSuggestion}) as missing
    from json_each(${JSON.stringify(config.languages)}) as enabled
      left join gaps on gaps.language = enabled.value
      left join old on old.language = enabled.value
    group by enabled.key order by enabled.key`);
  return result.rows.map(({ language, count, missing, outOfDate }) => ({
    language,
    count,
    ...(missing !== count && { missing }),
    ...(outOfDate && { outOfDate }),
  }));
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
