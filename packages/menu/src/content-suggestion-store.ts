import { setImmediate } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import type { AcceptedCorrection } from "./content-translation-sources.js";
import type { TranslationTarget } from "./content-translation-targets.js";
import { and, asc, eq, inArray, isNotNull, or, sql, type SQL } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { AppError, TRANSLATION_GAP_KINDS, type TranslationGapKind } from "@waitron/shared";
import { batches, groupBy } from "./batches.js";
import {
  blankName,
  staffTypoGone,
  buildSuggestionJob,
  effectiveNames,
  parseSuggestionRef,
  readLiveItems,
  readSuggestionGaps,
  suggestionRef,
  type NameSource,
  sameNameSource,
  storedNameBaseline,
} from "./content-suggestion-collect.js";
import {
  readSuggestionRun,
  recordSuggestionJobEnded,
  sentInRun,
} from "./content-suggestion-jobs.js";
import type {
  ContentSuggestionPage,
  ContentSuggestionQuery,
  ContentSuggestionView,
  SuggestionResult,
  SuggestionPage,
} from "./content-suggestion-types.js";
import { POSITION, blankTranslationSql } from "./content-translation-candidates.js";
import {
  readTranslationEditorSettings,
  readTranslationSettings,
  resolveTranslationRow,
  type TranslationContext,
  type TranslationSettings,
} from "./content-translation-targets.js";
import {
  TRANSLATION_NAME_BYTES,
  type TranslationRef,
  type TranslationCellEdit,
} from "./content-translation-types.js";
import {
  parseTranslationBaseline,
  translationBaselineReader,
  sameTranslationBaseline,
  type TranslationBaseline,
} from "./content-translation-baseline.js";
import "./errors.js";
import { contentSuggestionJobs, contentSuggestions, sectionMembers } from "@waitron/db";

import { invalidTranslationQuery, translationConfiguration } from "./content-translation-cells.js";

type Fix = SuggestionResult["corrections"][number];
interface PlannedRow {
  language: string | null;
  text: string | null;
  expected: string | null;
  placeholder: boolean;
  fix: Fix | null;
}

type SuggestionKey = readonly [string, string, string | null];

function suggestionKeys(keys: readonly SuggestionKey[]): SQL {
  return sql`(select json_extract(value, '$[0]'), json_extract(value, '$[1]'),
    json_extract(value, '$[2]') from json_each(${JSON.stringify(keys)}))`;
}

function storedIn(keys: readonly SuggestionKey[]): SQL {
  const { kind, itemId, language } = contentSuggestions;
  return sql`(${kind}, ${itemId}, ${language}) in ${suggestionKeys(keys)}`;
}

/** The stored rows `batch` replaces: an item's row in a language, or its own row. */
function replacedBy(batch: readonly { ref: TranslationRef; row: PlannedRow }[]): SQL {
  const own = JSON.stringify(
    batch.filter(({ row }) => row.language === null).map(({ ref }) => [ref.kind, ref.id]),
  );
  const { kind, itemId, language } = contentSuggestions;
  return sql`${storedIn(
    batch
      .filter(({ row }) => row.language !== null)
      .map(({ ref, row }) => [ref.kind, ref.id, row.language] as const),
  )}
    or (${language} is null and (${kind}, ${itemId}) in (select json_extract(value, '$[0]'),
      json_extract(value, '$[1]') from json_each(${own})))`;
}

function emptyRow(language: string | null): PlannedRow {
  return { language, text: null, expected: null, placeholder: false, fix: null };
}

function validFix(fix: Fix, missing: readonly string[], languages: readonly string[]): boolean {
  return (
    (fix.field === "internal" || (languages.includes(fix.field) && !missing.includes(fix.field))) &&
    fix.wrong.trim() !== "" &&
    fix.right.trim() !== "" &&
    fix.wrong !== fix.right.trim()
  );
}

export type PageStored = "stored" | "complete" | "ended" | "stale";

function nameEvidence(target: TranslationTarget, source?: NameSource): string {
  return JSON.stringify({
    staffName: source?.staffName,
    sourceLanguage: source?.sourceLanguage,
    ...(JSON.parse(target.expected) as Record<string, unknown>),
    effectiveDefaultText: source ? source.effectiveDefaultText : target.effectiveDefaultText,
    field: "name",
  });
}

/**
 * Stores one page of a job's results, only at the job's saved position. The last page also finishes
 * the job and, in the same transaction, inserts the run's next job, so a run never has a moment with
 * no active job between two of its jobs. A last page that leaves an item of the job unaccounted for,
 * or leaves a count of accounted items other than Cloud's total, ends the job failed instead, and
 * Cloud is not told the walk is complete.
 */
export async function storeSuggestionPage(
  tx: Transaction,
  jobId: string,
  page: SuggestionPage,
  context: TranslationContext,
  now: Date = new Date(),
): Promise<PageStored> {
  const [job] = await tx
    .select()
    .from(contentSuggestionJobs)
    .where(eq(contentSuggestionJobs.id, jobId));
  if (!job || job.state !== "running") return "stale";
  // Null until the first page is stored; the last page writes null back, but by then the job is no
  // longer running.
  if ((job.collectCursor ?? 0) !== page.cursor) return "stale";
  const settings = await readTranslationSettings(tx, context);
  const { languages } = settings.config;
  const collected = new Set(job.collectedRefs);
  const failed = new Set(
    page.failed.filter((key) => Object.hasOwn(job.sent, key) && !collected.has(key)),
  );
  const answered = new Map<string, { ref: TranslationRef; result: SuggestionResult }>();
  let dropped = 0;
  for (const result of page.results) {
    const ref = Object.hasOwn(job.sent, result.ref) ? parseSuggestionRef(result.ref) : null;
    if (!ref || collected.has(result.ref) || failed.has(result.ref) || answered.has(result.ref))
      dropped += 1;
    else answered.set(result.ref, { ref, result });
  }
  const current = await readLiveItems(
    tx,
    [...answered.values()].map(({ ref }) => ref),
    settings,
  );
  const planned = new Map<string, { ref: TranslationRef; rows: Map<string | null, PlannedRow> }>();
  for (const [key, { ref, result }] of answered) {
    const { missing, source } = job.sent[key]!;
    const live = current.get(key);
    const entry = live?.entry;
    const submitted = JSON.parse(source) as NameSource & {
      owners: unknown;
      structure: unknown;
    };
    const sameItem =
      !!entry &&
      isDeepStrictEqual(submitted.owners, entry.target.owners) &&
      isDeepStrictEqual(submitted.structure, entry.structure);
    const sourceMatches = sameItem && submitted.staffName === entry.target.name;
    const rows = new Map<string | null, PlannedRow>();
    let usable = result.placeholder;
    for (const [language, name] of Object.entries(result.names)) {
      const trimmed = name.trim();
      if (
        !missing.includes(language) ||
        !trimmed ||
        Buffer.byteLength(trimmed, "utf8") > TRANSLATION_NAME_BYTES
      ) {
        dropped += 1;
        continue;
      }
      usable = true;
      if (
        !live ||
        !sameItem ||
        !sameNameSource(submitted, entry, settings) ||
        !languages.includes(language)
      ) {
        dropped += 1;
        continue;
      }
      const target = resolveTranslationRow(live.row, language, settings).target;
      if (!blankName(target.effectiveSelectedText)) {
        dropped += 1;
        continue;
      }
      rows.set(language, {
        ...emptyRow(language),
        text: trimmed,
        expected: nameEvidence(target, submitted),
      });
    }
    const effective: Record<string, string> = entry ? effectiveNames(entry) : {};
    for (const fix of result.corrections) {
      if (!validFix(fix, missing, languages)) {
        dropped += 1;
        continue;
      }
      usable = true;
      const language = fix.field === "internal" ? null : fix.field;
      const entered = language === null || !blankName(effective[language]);
      if (!entry || (language !== null && !sourceMatches) || !entered || rows.has(language)) {
        dropped += 1;
        continue;
      }
      const target =
        language === null ? null : resolveTranslationRow(live!.row, language, settings).target;
      rows.set(language, {
        ...emptyRow(language),
        fix,
        expected: target?.effectiveSelectedText === fix.wrong ? nameEvidence(target) : null,
      });
    }
    if (result.placeholder) {
      if (entry)
        rows.set(null, {
          ...(rows.get(null) ?? emptyRow(null)),
          placeholder: true,
          expected: JSON.stringify({ staffName: submitted.staffName }),
        });
      else dropped += 1;
    }
    if (usable) planned.set(key, { ref, rows });
    else failed.add(key);
  }
  const storing = [...planned.values()].flatMap(({ ref, rows }) =>
    [...rows.values()].map((row) => ({ ref, row })),
  );
  for (const batch of batches(storing)) {
    await tx.delete(contentSuggestions).where(replacedBy(batch));
    await tx.insert(contentSuggestions).values(
      batch.map(({ ref, row }) => ({
        jobId,
        kind: ref.kind,
        itemId: ref.id,
        language: row.language,
        text: row.text,
        expected: row.expected,
        placeholder: row.placeholder,
        fixField: row.fix?.field ?? null,
        fixWrong: row.fix?.wrong ?? null,
        fixRight: row.fix?.right.trim() ?? null,
        createdAt: now.toISOString(),
      })),
    );
  }
  const collectedRefs = [...new Set([...job.collectedRefs, ...answered.keys(), ...failed])];
  const failedRefs = [...new Set([...job.failedRefs, ...failed])].sort();
  const accounted = new Set(collectedRefs);
  const complete =
    Object.keys(job.sent).every((key) => accounted.has(key)) && collectedRefs.length === job.total;
  const last = page.nextCursor === null;
  const limitReached = page.reason === "limit_reached";
  await tx
    .update(contentSuggestionJobs)
    .set({
      collectCursor: page.nextCursor,
      collectedRefs,
      failedRefs,
      dropped: job.dropped + dropped,
      ...(last && complete
        ? {
            state: page.state,
            ...(limitReached ? { failure: "limit" as const } : {}),
            finishedAt: now.toISOString(),
            failed: failedRefs.length,
            done: Object.keys(job.sent).length - failedRefs.length,
          }
        : {}),
    })
    .where(eq(contentSuggestionJobs.id, jobId));
  if (!last) return "stored";
  if (!complete) {
    await recordSuggestionJobEnded(tx, jobId, "failed", "rejected", now, { abandon: true });
    return "ended";
  }
  const sent = await sentInRun(tx, job.runId);
  // The month's spending cap stopped this job, so Cloud would refuse the next one; a next job with
  // no item would be refused too (see buildSuggestionJob).
  const built = limitReached
    ? null
    : await buildSuggestionJob(tx, context, sent, await readSuggestionGaps(tx, context, settings));
  const next = built && built.included > 0 ? built : null;
  const runTotal = sent.size + (next ? Object.keys(next.sent).length + next.remaining : 0);
  if (next)
    await tx.insert(contentSuggestionJobs).values({
      runId: job.runId,
      position: job.position + 1,
      state: "submitting",
      body: next.body,
      sent: next.sent,
      createdAt: now.toISOString(),
    });
  await tx
    .update(contentSuggestionJobs)
    .set({ runTotal })
    .where(and(eq(contentSuggestionJobs.runId, job.runId), eq(contentSuggestionJobs.position, 1)));
  return "complete";
}

const SUGGESTION_PAGE = 100;
function readToken(
  token: string,
  parse: typeof parseTranslationBaseline,
): TranslationBaseline | null {
  try {
    const value = JSON.parse(token) as TranslationBaseline;
    return parse({
      ...value.ref,
      language: value.language,
      field: value.field,
      expected: token,
      text: null,
    } as TranslationCellEdit);
  } catch {
    return null;
  }
}

export function suggestionStale(
  stored: string,
  current: string,
  parse = parseTranslationBaseline,
): boolean {
  const before = readToken(stored, parse);
  const after = readToken(current, parse);
  if (
    !before ||
    !after ||
    before.field !== "name" ||
    after.field !== "name" ||
    !after.config.languages.includes(after.language)
  )
    return true;
  return !sameTranslationBaseline(
    {
      ...before,
      config: after.config,
      required: after.required,
      defaultText: after.defaultText,
      inheritedDefaultText: after.inheritedDefaultText,
      effectiveDefaultText: after.effectiveDefaultText,
    },
    after,
  );
}

function itemKey(view: { kind: TranslationGapKind; itemId: string }) {
  return suggestionRef({ kind: view.kind, id: view.itemId });
}

async function projectSuggestions(
  tx: Transaction,
  rows: (typeof contentSuggestions.$inferSelect)[],
  settings: TranslationSettings,
): Promise<ContentSuggestionView[]> {
  const { config } = settings;
  const parse = translationBaselineReader();
  const refs = new Map<string, TranslationRef>();
  for (const row of rows) refs.set(itemKey(row), { kind: row.kind, id: row.itemId });
  const live = await readLiveItems(tx, [...refs.values()], settings);
  const suggestions: ContentSuggestionView[] = [];
  for (const row of rows) {
    if (row.text !== null && !config.languages.includes(row.language!)) continue;
    const item = live.get(itemKey(row));
    if (!item) continue;
    const resolved = resolveTranslationRow(
      item.row,
      row.language ?? config.defaultLanguage,
      settings,
    ).target;
    const target = row.language === null ? null : resolved;
    const corrected = staffTypoGone(row, resolved.name);
    if (corrected && !row.placeholder) continue;
    const languageFix = row.fixField !== null && row.fixField !== "internal";
    const evidence = target === null ? null : nameEvidence(target);
    const baseline =
      row.text !== null && row.expected
        ? storedNameBaseline(row.expected, item.entry, settings)
        : row.expected;
    const view: Omit<ContentSuggestionView, "offered"> = {
      id: row.id,
      kind: row.kind,
      itemId: row.itemId,
      item: {
        name: resolved.name,
        ...(resolved.parent ? { parent: resolved.parent } : {}),
      },
      language: row.language,
      text: row.text,
      placeholder: row.placeholder,
      cell:
        row.language === null
          ? null
          : { kind: row.kind, id: row.itemId, language: row.language, field: "name" },
      expected: target?.eligible && config.languages.includes(row.language!) ? evidence : null,
      // The three fix columns are set together or not at all (content_suggestions_fix_ck).
      fix:
        row.fixField === null || corrected
          ? null
          : { field: row.fixField, wrong: row.fixWrong!, right: row.fixRight! },
      // A row with text has a language and `expected` (content_suggestions_text_language_ck,
      // content_suggestions_name_ck).
      stale:
        (row.text !== null || languageFix) &&
        (baseline === null ||
          target === null ||
          (languageFix && target.effectiveSelectedText !== row.fixWrong) ||
          suggestionStale(baseline, evidence!, parse)),
    };
    suggestions.push({
      ...view,
      offered:
        !!target?.eligible &&
        !!view.expected &&
        !view.placeholder &&
        !view.stale &&
        (view.fix
          ? view.fix.field === view.language && !blankName(target.selectedText)
          : !blankName(view.text) && blankName(target.effectiveSelectedText)),
    });
  }
  for (const [key, group] of groupBy(suggestions, itemKey)) {
    const { kind } = group[0]!;
    const accepts = settings.contributions?.find((c) => c.kind === kind)?.acceptsSuggestion;
    if (!accepts) continue;
    const names = { ...live.get(key)!.entry.names };
    // A blank main name is saved with the other languages. Optional corrections may be off.
    const main = group.find((v) => v.offered && !v.fix && v.language === config.defaultLanguage);
    if (main) names[config.defaultLanguage] = main.text!;
    for (const view of group) {
      if (!view.offered) continue;
      const text = view.fix?.right ?? view.text!;
      view.offered = accepts({ ...names, [view.language!]: text }, config);
    }
  }
  return suggestions;
}

export async function* offeredSuggestions(
  tx: Transaction,
  settings: TranslationSettings,
  kinds: readonly TranslationGapKind[],
  target?: TranslationRef,
) {
  const rows = await tx
    .select()
    .from(contentSuggestions)
    .where(
      and(
        inArray(contentSuggestions.kind, kinds),
        isNotNull(contentSuggestions.language),
        target && eq(contentSuggestions.kind, target.kind),
        target && eq(contentSuggestions.itemId, target.id),
      ),
    );
  const groups = groupBy(rows, itemKey);
  for (const batch of batches([...groups.values()])) {
    yield (await projectSuggestions(tx, batch.flat(), settings)).filter((view) => view.offered);
    await setImmediate();
  }
}

export async function missingWithoutSuggestion(
  tx: Transaction,
  settings: TranslationSettings,
  kinds: readonly TranslationGapKind[],
  language: SQL,
  itemId: SQL,
): Promise<SQL> {
  const offered: SuggestionKey[] = [];
  for await (const batch of offeredSuggestions(tx, settings, kinds)) {
    for (const view of batch) {
      if (!view.fix) offered.push([view.kind, view.itemId, view.language!]);
    }
  }
  if (!offered.length) return sql`1`;
  // A suggested unit name cannot fill its missing abbreviation.
  return sql`((kind = 'unit' and ${blankTranslationSql(sql`json_extract(abbreviations, '$."' || ${language} || '"')`)})
    or (kind, ${itemId}, ${language}) not in ${suggestionKeys(offered)})`;
}

export async function countOfferedSuggestions(
  tx: Transaction,
  settings: TranslationSettings,
  kinds: readonly TranslationGapKind[] = TRANSLATION_GAP_KINDS,
) {
  const items = new Set<string>();
  const waitingByLanguage: Record<string, number> = {};
  for await (const batch of offeredSuggestions(tx, settings, kinds)) {
    for (const view of batch) {
      items.add(itemKey(view));
      // The store holds at most one row per item and language.
      const language = view.language!;
      waitingByLanguage[language] = (waitingByLanguage[language] ?? 0) + 1;
    }
  }
  return { waiting: items.size, waitingByLanguage };
}

export async function listContentSuggestions(
  tx: Transaction,
  query: ContentSuggestionQuery,
  context: TranslationContext,
  kinds: readonly TranslationGapKind[] = TRANSLATION_GAP_KINDS,
): Promise<ContentSuggestionPage> {
  if (
    query === null ||
    typeof query !== "object" ||
    Array.isArray(query) ||
    Object.keys(query).some((key) => !["after", "configuration"].includes(key)) ||
    (Object.hasOwn(query, "after") &&
      (typeof query.after !== "string" ||
        !query.after.trim() ||
        query.configuration === undefined)) ||
    (Object.hasOwn(query, "configuration") &&
      (typeof query.configuration !== "string" || !query.configuration))
  )
    invalidTranslationQuery();
  const settings = await readTranslationEditorSettings(tx, context);
  const { config, required } = settings;
  const configuration = translationConfiguration(settings);
  if (query.configuration !== undefined && query.configuration !== configuration)
    throw new AppError("content.translation_stale", { scope: "configuration" });
  const { kind, itemId, language } = contentSuggestions;
  const after = query.after === undefined ? undefined : parseSuggestionRef(query.after);
  if (after === null) invalidTranslationQuery();
  const read = await tx
    .select()
    .from(contentSuggestions)
    .where(
      and(
        inArray(kind, kinds),
        after &&
          sql`(${POSITION}, ${itemId}) > (${TRANSLATION_GAP_KINDS.indexOf(after.kind)}, ${after.id})`,
      ),
    )
    .orderBy(POSITION, asc(itemId), asc(language))
    .limit(SUGGESTION_PAGE + 1);
  // A dish the page cannot hold whole opens the next one.
  const cut = read[SUGGESTION_PAGE];
  const rows = cut
    ? read.filter((row) => row.kind !== cut.kind || row.itemId !== cut.itemId)
    : read;
  const last = rows.at(-1);
  const suggestions = await projectSuggestions(tx, rows, settings);
  const run = query.after === undefined ? await readSuggestionRun(tx, kinds) : undefined;
  if (run) Object.assign(run, await countOfferedSuggestions(tx, settings, kinds));
  return {
    config,
    required,
    configuration,
    ...(run === undefined ? {} : { run }),
    suggestions,
    next: cut && last ? suggestionRef({ kind: last.kind, id: last.itemId }) : null,
  };
}

export async function discardContentSuggestion(
  tx: Transaction,
  id: string,
  kinds: readonly TranslationGapKind[] = TRANSLATION_GAP_KINDS,
): Promise<void> {
  const deleted = await tx
    .delete(contentSuggestions)
    .where(and(eq(contentSuggestions.id, id), inArray(contentSuggestions.kind, kinds)))
    .returning({ id: contentSuggestions.id });
  if (deleted.length === 0)
    throw new AppError("content.suggestion_not_found", { suggestionId: id });
}

// A spelling correction preserves the meaning of translations made from the old spelling.
// Check the offer against the live names before the save replaces them.
export async function advanceCorrectionSources(
  tx: Transaction,
  edits: readonly TranslationCellEdit[],
  settings: TranslationSettings,
): Promise<AcceptedCorrection[]> {
  const accepted: AcceptedCorrection[] = [];
  const names = edits.filter((edit) => edit.field === "name" && edit.text !== null);
  if (!names.length) return accepted;
  const s = contentSuggestions;
  const fixes = await tx
    .select()
    .from(s)
    .where(
      and(
        isNotNull(s.fixRight),
        storedIn(names.map(({ kind, id, language }) => [kind, id, language] as const)),
      ),
    );
  if (!fixes.length) return accepted;
  for (const view of await projectSuggestions(tx, fixes, settings)) {
    if (!view.offered || !view.fix) continue;
    const corrected = view.fix.right.trim();
    if (
      !names.some(
        (edit) =>
          edit.kind === view.kind &&
          edit.id === view.itemId &&
          edit.language === view.language &&
          edit.text === corrected,
      )
    )
      continue;
    accepted.push({
      kind: view.kind,
      id: view.itemId,
      language: view.language!,
      wrong: view.fix.wrong,
      right: corrected,
    });
    const folders = tx
      .select({ id: sectionMembers.id })
      .from(sectionMembers)
      .where(
        and(
          eq(sectionMembers.childSectionId, view.itemId),
          sql`json_extract(${sectionMembers.folderNames}, '$."' || ${view.language} || '"') is null`,
        ),
      );
    await tx
      .update(s)
      .set({
        expected: sql`json_set(${s.expected}, '$.effectiveDefaultText', ${corrected})`,
      })
      .where(
        and(
          or(
            and(eq(s.kind, view.kind), eq(s.itemId, view.itemId)),
            view.kind === "menu"
              ? and(eq(s.kind, "included_menu"), inArray(s.itemId, folders))
              : undefined,
          ),
          isNotNull(s.text),
          sql`json_extract(${s.expected}, '$.sourceLanguage') = ${view.language}`,
          sql`json_extract(${s.expected}, '$.effectiveDefaultText') = ${view.fix.wrong}`,
        ),
      );
  }
  return accepted;
}

export async function deleteSavedCellSuggestions(
  tx: Transaction,
  cells: readonly TranslationCellEdit[],
): Promise<void> {
  const names = cells.filter((cell) => cell.field === "name" && !cell.suggestionId);
  // A retry can arrive after another run has filled the same cell.
  const s = contentSuggestions;
  for (const cell of cells) {
    if (!cell.suggestionId) continue;
    await tx
      .delete(s)
      .where(
        and(
          eq(s.id, cell.suggestionId),
          eq(s.kind, cell.kind),
          eq(s.itemId, cell.id),
          eq(s.language, cell.language),
        ),
      );
  }
  if (!names.length) return;
  await tx
    .delete(contentSuggestions)
    .where(storedIn(names.map((cell) => [cell.kind, cell.id, cell.language] as const)));
}
