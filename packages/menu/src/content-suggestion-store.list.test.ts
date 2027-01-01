import { describe, expect, it } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { contributedImages } from "../test/contributed-images.js";
import { contentSuggestions, optionLabels, optionLists, products } from "@waitron/db";
import { deleteProducts } from "./delete.js";
import { writeContentLanguages } from "./content-languages.js";
import {
  resolveTranslationTargets,
  readTranslationSettings,
} from "./content-translation-targets.js";
import type { TranslationCellEdit } from "./content-translation-types.js";
type TranslationBatch = { edits: TranslationCellEdit[] };
import { resolveTranslationCells } from "./content-translation-cells.js";
import { saveContentTranslations } from "./content-translations.js";
import { BATCH_SIZE } from "./batches.js";
import { pruneSuggestions } from "./content-suggestion-collect.js";
import { recordSuggestionJobReleased, startSuggestionRun } from "./content-suggestion-jobs.js";
import {
  countOfferedSuggestions,
  discardContentSuggestion,
  listContentSuggestions,
  storeSuggestionPage,
  suggestionStale,
} from "./content-suggestion-store.js";
import type { ContentSuggestionQuery, ContentSuggestionView } from "./content-suggestion-types.js";
import {
  addPlainProducts,
  allJobs,
  missingSent,
  context,
  inOrder,
  ref,
  result,
  runningJob,
  seedSuggestionVenue,
  suggestionRows,
  suggestionEvidence,
  suggestionSuite,
  type SuggestionVenue,
} from "../test/suggestion-fixture.js";

import { listTranslationItems, listTranslationReferences } from "./content-translation-pages.js";
import { listTranslationGapCounts } from "./content-translation-report.js";

it("gives a saved form only its own allowed suggestions, excluding stale corrections", async () => {
  const { cheese } = await storedVenue();
  const query = { languages: ["en", "ca"], targets: [{ kind: "product" as const, id: cheese }] };
  const page = await app((tx) => listTranslationItems(tx, query, context, ["product"]));
  expect(page.offers).toEqual([
    expect.objectContaining({ itemId: cheese, language: "en", text: "CLIENT-EN Cheese" }),
  ]);
  const excluded = await app((tx) => listTranslationItems(tx, query, context, ["menu"]));
  expect(excluded.offers ?? []).toEqual([]);
});

it("keeps offered blanks in warnings but out of Missing until discarded", async () => {
  const venue = await storedVenue();
  const { config } = await app((tx) => readTranslationSettings(tx, context));
  const query = { languages: ["en", "es"], show: "missing" as const };
  const missing = () => app((tx) => listTranslationReferences(tx, query, context, ["product"]));
  const counts = () => app((tx) => listTranslationGapCounts(tx, config, ["product"]));
  expect.soft(await missing()).toEqual([]);
  expect.soft(await counts()).toContainEqual({ language: "en", count: 3, missing: 0 });
  const wine = (await page()).suggestions.find(
    (v) => v.itemId === venue.wine && v.language === "en",
  )!;
  await app((tx) => discardContentSuggestion(tx, wine.id));
  expect(await missing()).toEqual([{ kind: "product", id: venue.wine }]);
  expect(await counts()).toContainEqual({ language: "en", count: 3, missing: 1 });
});
const { suite, app } = suggestionSuite();

/** One finished, released job that wrote every missing name, an internal fix for Bread and a fix
 * to Cheese's entered Catalan name. */
async function storedVenue(): Promise<SuggestionVenue> {
  const venue = await seedSuggestionVenue(suite.db);
  const job = await runningJob(suite.db);
  await app(async (tx) => {
    await storeSuggestionPage(
      tx,
      job.id,
      {
        state: "done",
        cursor: 0,
        nextCursor: null,
        failed: [],
        results: [
          result(
            ref(venue.bread),
            { es: "CLIENT-ES Pan", en: "CLIENT-EN Bread" },
            { corrections: [{ field: "internal", wrong: "Bread", right: "Bred" }] },
          ),
          result(ref(venue.wine), {
            ca: "CLIENT-CA Vi",
            es: "CLIENT-ES Vino",
            en: "CLIENT-EN Wine",
          }),
          result(
            ref(venue.cheese),
            { en: "CLIENT-EN Cheese" },
            { corrections: [{ field: "ca", wrong: "Formatge", right: "Formatges" }] },
          ),
        ],
      },
      context,
    );
    await recordSuggestionJobReleased(tx, job.id);
  });
  return venue;
}
const page = (query: ContentSuggestionQuery = {}) =>
  app((tx) => listContentSuggestions(tx, query, context));
const summary = (views: readonly ContentSuggestionView[]) =>
  inOrder(
    views.map(({ itemId, language, text, placeholder, fix, stale }) => ({
      itemId,
      language,
      text,
      placeholder,
      fix,
      stale,
    })),
  );
const named = (itemId: string, language: string, text: string) => ({
  itemId,
  language,
  text,
  placeholder: false,
  fix: null,
  stale: false,
});

it("lists every enabled language and the item rows", async () => {
  const venue = await storedVenue();
  const listed = await page();
  expect(listed.config).toEqual({ defaultLanguage: "ca", languages: ["ca", "es", "en"] });
  expect(listed.next).toBeNull();
  expect(listed.run).toMatchObject({
    state: "done",
    waiting: 3,
    waitingByLanguage: { ca: 1, es: 2, en: 3 },
  });
  expect(listed.suggestions.every((view) => view.kind === "product")).toBe(true);
  expect(summary(listed.suggestions)).toEqual(
    inOrder([
      {
        itemId: venue.bread,
        language: null,
        text: null,
        placeholder: false,
        fix: { field: "internal", wrong: "Bread", right: "Bred" },
        stale: false,
      },
      named(venue.bread, "es", "CLIENT-ES Pan"),
      named(venue.bread, "en", "CLIENT-EN Bread"),
      named(venue.wine, "ca", "CLIENT-CA Vi"),
      named(venue.wine, "es", "CLIENT-ES Vino"),
      named(venue.wine, "en", "CLIENT-EN Wine"),
      named(venue.cheese, "en", "CLIENT-EN Cheese"),
      {
        itemId: venue.cheese,
        language: "ca",
        text: null,
        placeholder: false,
        fix: { field: "ca", wrong: "Formatge", right: "Formatges" },
        stale: true,
      },
    ]),
  );
  expect((await page()).suggestions.map((view) => view.language).sort()).toEqual([
    "ca",
    "ca",
    "en",
    "en",
    "en",
    "es",
    "es",
    null,
  ]);
});

it("matches a pending base suggestion to its editor cell after a regional language is enabled", async () => {
  const venue = await storedVenue();
  await app((tx) =>
    writeContentLanguages(tx, { defaultLanguage: "ca", languages: ["ca", "es", "en", "en-GB"] }),
  );
  const listed = await page();
  const suggestion = listed.suggestions.find(
    ({ itemId, language }) => itemId === venue.bread && language === "en",
  )!;
  const editor = await app((tx) =>
    resolveTranslationCells(
      tx,
      [{ kind: "product", id: venue.bread, language: "en", field: "name" }],
      context,
    ),
  );
  expect(listed.config.languages).toContain("en-GB");
  expect(listed.configuration).toBe(editor.configuration);
  expect(suggestion).toMatchObject({
    text: "CLIENT-EN Bread",
    stale: false,
    expected: editor.cells[0]!.expected,
  });
});

it("lists 100 suggestions a page, by dish", async () => {
  const venue = await seedSuggestionVenue(suite.db);
  const ids = await app(async (tx) => {
    const created = await addPlainProducts(tx, venue.menuId, 120);
    await tx.insert(contentSuggestions).values(
      created.map((itemId) => ({
        kind: "product" as const,
        itemId,
        language: "en",
        text: "CLIENT-EN Tapa",
        expected: "{}",
      })),
    );
    return created;
  });
  const first = await page();
  expect(first.suggestions).toHaveLength(100);
  expect(first.next).toBe(`product:${[...ids].sort()[99]!}`);
  const second = await page({ after: first.next!, configuration: first.configuration });
  expect(second.suggestions).toHaveLength(20);
  expect(second.next).toBeNull();
  expect([...first.suggestions, ...second.suggestions].map((view) => view.itemId).sort()).toEqual(
    [...ids].sort(),
  );
});

it("refuses a single-language filter with content.translation_invalid", async () => {
  await seedSuggestionVenue(suite.db);
  await expect(page({ language: "fr" } as never)).rejects.toMatchObject({
    code: "content.translation_invalid",
  });
});

it("a language added after the job leaves the suggestions current", async () => {
  const venue = await storedVenue();
  await app((tx) =>
    writeContentLanguages(tx, { defaultLanguage: "ca", languages: ["ca", "es", "en", "fr"] }),
  );
  const [stored] = await app((tx) =>
    tx
      .select()
      .from(contentSuggestions)
      .where(
        and(eq(contentSuggestions.itemId, venue.bread), eq(contentSuggestions.language, "es")),
      ),
  );
  const { targets } = await app((tx) =>
    resolveTranslationTargets(tx, "es", [{ kind: "product", id: venue.bread }], context),
  );
  expect(stored!.expected).not.toBe(targets[0]!.target.expected);
  const { suggestions } = await page();
  expect(
    suggestions.find((view) => view.itemId === venue.bread && view.language === "es"),
  ).toMatchObject({
    text: "CLIENT-ES Pan",
    stale: false,
  });
  expect(suggestions.filter((view) => view.text !== null).every((view) => !view.stale)).toBe(true);
});

it("tracks the original main name across a change of main language", async () => {
  const { bread } = await storedVenue();
  await app((tx) =>
    writeContentLanguages(tx, { defaultLanguage: "es", languages: ["ca", "es", "en"] }),
  );
  expect((await page()).run?.waiting).toBe(3);
  expect(await app((tx) => startSuggestionRun(tx, context))).toBeNull();
  await app((tx) =>
    tx
      .update(products)
      .set({ customerName: { ca: "New bread" } })
      .where(eq(products.id, bread)),
  );
  expect((await page()).run?.waiting).toBe(2);
  await app((tx) => startSuggestionRun(tx, context));
  expect(missingSent((await app(allJobs))[0]!.sent)).toEqual({ [ref(bread)]: ["es", "en"] });
});

it.each(["staff", "main", "older suggestion"])(
  "requests fresh names after a change to the source: %s",
  async (change) => {
    const { bread } = await storedVenue();
    await app(async (tx) => {
      if (change === "older suggestion") {
        const rows = await tx.select().from(contentSuggestions);
        for (const row of rows.filter((row) => row.itemId === bread && row.text)) {
          const evidence = JSON.parse(row.expected!) as Record<string, unknown>;
          delete evidence.staffName;
          await tx
            .update(contentSuggestions)
            .set({ expected: JSON.stringify(evidence) })
            .where(eq(contentSuggestions.id, row.id));
        }
      } else
        await tx
          .update(products)
          .set(
            change === "staff" ? { name: "STAFF Roll" } : { customerName: { ca: "CLIENT Roll" } },
          )
          .where(eq(products.id, bread));
    });
    const listed = await page();
    expect(
      listed.suggestions
        .filter((view) => view.itemId === bread && view.text)
        .map((view) => view.stale),
    ).toEqual([true, true]);
    expect(listed.run?.waiting).toBe(2);
    await app((tx) => startSuggestionRun(tx, context));
    expect(missingSent((await app(allJobs))[0]!.sent)).toEqual({ [ref(bread)]: ["es", "en"] });
  },
);

it("keeps sibling suggestions when a blank main name is filled and leaves typed names alone", async () => {
  const { wine } = await storedVenue();
  await app((tx) =>
    tx
      .update(products)
      .set({ customerName: { ca: "New main", en: "Typed" } })
      .where(eq(products.id, wine)),
  );
  expect(
    (await page()).suggestions.find((view) => view.itemId === wine && view.language === "es")
      ?.stale,
  ).toBe(false);
  await app((tx) =>
    tx.update(products).set({ name: "STAFF Red wine" }).where(eq(products.id, wine)),
  );
  await app((tx) => startSuggestionRun(tx, context));
  expect(missingSent((await app(allJobs))[0]!.sent)).toEqual({ [ref(wine)]: ["es"] });
  expect(
    (await suite.db.select().from(products).where(eq(products.id, wine)))[0]!.customerName,
  ).toEqual({ ca: "New main", en: "Typed" });
});

it("marks a suggestion stale once that item's text in that language changes, and only then", async () => {
  const venue = await storedVenue();
  await app((tx) =>
    tx
      .update(products)
      .set({ customerName: { ca: "CLIENT-CA Pa", en: "CLIENT-EN Bread typed" } })
      .where(eq(products.id, venue.bread)),
  );
  const english = (await page()).suggestions;
  expect(
    english.find((view) => view.itemId === venue.bread && view.language === "en"),
  ).toMatchObject({
    stale: true,
  });
  const spanish = (await page()).suggestions;
  expect(
    spanish.find((view) => view.itemId === venue.bread && view.language === "es"),
  ).toMatchObject({
    stale: false,
  });
});

it("a suggestion for a deleted product is neither listed nor kept by the next run", async () => {
  const venue = await storedVenue();
  await app((tx) => deleteProducts(tx, [venue.wine]));
  const listed = (await page()).suggestions.map((view) => view.itemId);
  expect(listed).not.toContain(venue.wine);
  expect(listed).toContain(venue.bread);
  await app((tx) => startSuggestionRun(tx, context));
  const rows = await app(suggestionRows);
  expect(rows.map((row) => row.itemId)).not.toContain(venue.wine);
  expect(rows.filter((row) => row.itemId === venue.bread)).toHaveLength(3);
});

it("starting a run prunes suggestions for names that were filled elsewhere", async () => {
  const venue = await storedVenue();
  await app(async (tx) => {
    await tx
      .update(products)
      .set({ customerName: { ca: "CLIENT-CA Pa", es: "CLIENT-ES Pan del editor" } })
      .where(eq(products.id, venue.bread));
    await tx
      .update(products)
      .set({
        customerName: {
          ca: "CLIENT-CA Formatge",
          es: "CLIENT-ES Queso",
          en: "CLIENT-EN Cheese typed",
        },
      })
      .where(eq(products.id, venue.cheese));
  });
  await app((tx) => startSuggestionRun(tx, context));
  expect(await app(suggestionRows)).toEqual(
    inOrder([
      {
        itemId: venue.bread,
        language: null,
        text: null,
        placeholder: false,
        fix: { field: "internal", wrong: "Bread", right: "Bred" },
      },
      {
        itemId: venue.bread,
        language: "en",
        text: "CLIENT-EN Bread",
        placeholder: false,
        fix: null,
      },
      { itemId: venue.wine, language: "ca", text: "CLIENT-CA Vi", placeholder: false, fix: null },
      { itemId: venue.wine, language: "es", text: "CLIENT-ES Vino", placeholder: false, fix: null },
      { itemId: venue.wine, language: "en", text: "CLIENT-EN Wine", placeholder: false, fix: null },
      {
        itemId: venue.cheese,
        language: "ca",
        text: null,
        placeholder: false,
        fix: { field: "ca", wrong: "Formatge", right: "Formatges" },
      },
    ]),
  );
});

it("pruning deletes every suggestion that is no longer needed, past one statement's batch", async () => {
  const venue = await storedVenue();
  await app(async (tx) => {
    const filled = await addPlainProducts(tx, venue.menuId, BATCH_SIZE + 1);
    await tx.insert(contentSuggestions).values(
      filled.map((itemId) => ({
        kind: "product" as const,
        itemId,
        language: "en",
        text: "CLIENT-EN Tapa",
        expected: "{}",
      })),
    );
    await tx
      .update(products)
      .set({ customerName: { ca: "CLIENT-CA Tapa", es: "CLIENT-ES Tapa", en: "CLIENT-EN Tapa" } })
      .where(inArray(products.id, filled));
  });
  const before = (await app(suggestionRows)).filter((row) =>
    [venue.bread, venue.wine, venue.cheese].includes(row.itemId),
  );
  await app((tx) => pruneSuggestions(tx, context));
  expect(await app(suggestionRows)).toEqual(before);
});

it("discarding a suggestion deletes it, and discarding it again is content.suggestion_not_found", async () => {
  const venue = await storedVenue();
  const [row] = await app((tx) =>
    tx
      .select()
      .from(contentSuggestions)
      .where(
        and(eq(contentSuggestions.itemId, venue.bread), eq(contentSuggestions.language, "es")),
      ),
  );
  await app((tx) => discardContentSuggestion(tx, row!.id));
  expect(
    (await app(suggestionRows)).filter((r) => r.itemId === venue.bread).map((r) => r.language),
  ).toEqual([null, "en"]);
  await expect(app((tx) => discardContentSuggestion(tx, row!.id))).rejects.toMatchObject({
    code: "content.suggestion_not_found",
    params: { suggestionId: row!.id },
  });
});

describe("saving a name", () => {
  it.each([
    ["Bread", true, "ordinary"],
    ["New recipe", false, "ordinary"],
    ["Bread", true, "main changed"],
    ["Bread", true, "trailing space"],
    ["Bread", false, "older source"],
    ["Bread", false, "withdrawn correction"],
    ["Bread", true, "other source language"],
  ] as const)(
    "after saving %s and Catalan, keeps French only for the offered correction (%s, %s)",
    async (text, keep, scenario) => {
      const { bread } = await seedSuggestionVenue(suite.db, { es: "Bred" });
      await app((tx) =>
        writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "ca", "fr"] }),
      );
      const job = await runningJob(suite.db);
      await app(async (tx) => {
        await storeSuggestionPage(
          tx,
          job.id,
          {
            state: "done",
            cursor: 0,
            nextCursor: null,
            failed: [],
            results: [
              result(
                ref(bread),
                { ca: "CA bread", fr: "FR bread" },
                {
                  corrections: [
                    {
                      field: "es",
                      wrong: "Bred",
                      right: scenario === "trailing space" ? "Bread " : "Bread",
                    },
                  ],
                },
              ),
            ],
          },
          context,
        );
        await recordSuggestionJobReleased(tx, job.id);
      });
      if (scenario === "main changed")
        await app((tx) =>
          writeContentLanguages(tx, { defaultLanguage: "ca", languages: ["es", "ca", "fr"] }),
        );
      const waiting = async () =>
        (await page()).suggestions.filter((row) => row.itemId === bread && row.offered);
      const before = await waiting();
      expect(before.map((row) => row.language).sort()).toEqual(["ca", "es", "fr"]);
      expect(before.find((row) => row.language === "es")!.fix!.right).toBe("Bread");
      if (scenario === "withdrawn correction")
        await suite.db
          .update(contentSuggestions)
          .set({ expected: null })
          .where(eq(contentSuggestions.id, before.find((row) => row.language === "es")!.id));
      if (scenario === "older source" || scenario === "other source language") {
        const french = (await suite.db.select().from(contentSuggestions)).find(
          (r) => r.itemId === bread && r.language === "fr",
        )!;
        await suite.db
          .update(contentSuggestions)
          .set({
            expected: JSON.stringify({
              ...(JSON.parse(french.expected!) as object),
              ...(scenario === "older source"
                ? { effectiveDefaultText: "Cake" }
                : { sourceLanguage: "ca" }),
            }),
          })
          .where(eq(contentSuggestions.id, french.id));
      }
      const edits = before
        .filter((row) => row.language !== "fr")
        .map((row) => ({
          ...row.cell!,
          expected: row.expected!,
          text:
            row.language === "es" ? text : scenario === "other source language" ? "Bred" : row.text,
        }));
      await app((tx) => saveContentTranslations(tx, { edits }, context));
      await app((tx) => startSuggestionRun(tx, context));
      expect(missingSent((await app(allJobs))[0]!.sent)[ref(bread)]).toEqual(
        keep ? undefined : ["fr"],
      );
      expect((await waiting()).map((row) => row.id)).toEqual(
        keep ? [before.find((row) => row.language === "fr")!.id] : [],
      );
    },
  );

  async function saveWine(id: string): Promise<TranslationBatch> {
    return app(async (tx) => {
      const { cells } = await resolveTranslationCells(
        tx,
        [
          { kind: "product", id, language: "es", field: "name" },
          { kind: "product", id, language: "ca", field: "name" },
        ],
        context,
      );
      return {
        edits: cells.map(({ kind, id, language, field, expected }) => ({
          kind,
          id,
          language,
          field,
          expected,
          text: language === "es" ? "CLIENT-ES Vino de la casa" : "CLIENT-CA Vi de la casa",
        })),
      };
    });
  }
  const wineLanguages = async (venue: SuggestionVenue) =>
    (await app(suggestionRows))
      .filter((row) => row.itemId === venue.wine)
      .map((row) => row.language);

  it("deletes its suggestion and its default companion's", async () => {
    const venue = await storedVenue();
    const request = await saveWine(venue.wine);
    await app((tx) => saveContentTranslations(tx, request, context));
    expect(await wineLanguages(venue)).toEqual(["en"]);
  });

  it("deletes each saved item's suggestions in the saved languages, and nothing else", async () => {
    const venue = await storedVenue();
    const request = await app(async (tx) => {
      const refs = [venue.bread, venue.wine, venue.cheese].flatMap((id) => [
        { kind: "product" as const, id, language: "es", field: "name" as const },
        ...(id === venue.wine
          ? [{ kind: "product" as const, id, language: "ca", field: "name" as const }]
          : []),
      ]);
      const { cells } = await resolveTranslationCells(tx, refs, context);
      const { targets } = await resolveTranslationTargets(
        tx,
        "es",
        [venue.bread, venue.wine, venue.cheese].map((id) => ({ kind: "product" as const, id })),
        context,
      );
      return {
        edits: cells.map(({ kind, id, language, field, expected }) => ({
          kind,
          id,
          language,
          field,
          expected,
          text:
            language === "ca"
              ? "CLIENT-CA Vi de la casa"
              : `CLIENT-ES ${targets.find((entry) => entry.target.id === id)!.target.name}`,
        })),
      };
    });
    await app((tx) => saveContentTranslations(tx, request, context));
    const languages = async (itemId: string) =>
      (await app(suggestionRows)).filter((row) => row.itemId === itemId).map((row) => row.language);
    expect(await languages(venue.bread)).toEqual([null, "en"]);
    expect(await languages(venue.wine)).toEqual(["en"]);
    expect(await languages(venue.cheese)).toEqual(["ca", "en"]);
  });

  it("deletes a suggestion that arrived before a retried save", async () => {
    const venue = await storedVenue();
    const request = await saveWine(venue.wine);
    await app((tx) => saveContentTranslations(tx, request, context));
    await app((tx) =>
      tx.insert(contentSuggestions).values({
        kind: "product",
        itemId: venue.wine,
        language: "es",
        text: "CLIENT-ES Vino",
        expected: "{}",
      }),
    );
    expect(await wineLanguages(venue)).toEqual(["en", "es"]);
    await app((tx) => saveContentTranslations(tx, request, context));
    expect(await wineLanguages(venue)).toEqual(["en"]);
  });

  it("puts both suggestions back when the transaction around the save fails after it", async () => {
    const venue = await storedVenue();
    const request = await saveWine(venue.wine);
    await expect(
      app(async (tx) => {
        await saveContentTranslations(tx, request, context);
        expect((await suggestionRows(tx)).filter((row) => row.itemId === venue.wine)).toHaveLength(
          1,
        );
        throw new Error("refused after the save");
      }),
    ).rejects.toThrow("refused after the save");
    expect(await wineLanguages(venue)).toEqual(["ca", "en", "es"]);
    const [wine] = await app((tx) => tx.select().from(products).where(eq(products.id, venue.wine)));
    expect(wine!.customerName).toBeNull();
  });
});

describe("suggestionStale", () => {
  const token = (fields: Record<string, unknown> = {}) =>
    JSON.stringify({
      ref: { kind: "product", id: "p1" },
      language: "es",
      field: "name",
      structure: {
        role: "product",
        active: true,
        ownerActive: true,
        rootMatched: true,
        parentRole: null,
        childActive: true,
      },
      inheritedSelectedText: null,
      inheritedDefaultText: null,
      owners: { kind: "product", parentId: null },
      selectedText: null,
      defaultText: "CLIENT-CA Pa",
      effectiveSelectedText: null,
      effectiveDefaultText: "CLIENT-CA Pa",
      config: { defaultLanguage: "ca", languages: ["ca", "es"] },
      required: [],
      ...fields,
    });

  it("ignores the language list, the required languages and the default language's text", () => {
    expect(
      suggestionStale(
        token(),
        token({
          config: { defaultLanguage: "ca", languages: ["ca", "en", "es"] },
          required: ["ca"],
          defaultText: "CLIENT-CA Pa nou",
          effectiveDefaultText: "CLIENT-CA Pa nou",
        }),
      ),
    ).toBe(false);
  });
  it.each(["selectedText", "effectiveSelectedText", "inheritedSelectedText"])(
    "is stale once %s changes",
    (key) => {
      expect(suggestionStale(token(), token({ [key]: "CLIENT-ES Pan" }))).toBe(true);
    },
  );
  it("is stale once the owner, the item or the language changes", () => {
    expect(suggestionStale(token(), token({ owners: { kind: "variant", parentId: "p0" } }))).toBe(
      true,
    );
    expect(suggestionStale(token(), token({ ref: { kind: "product", id: "p2" } }))).toBe(true);
    expect(suggestionStale(token(), token({ language: "en" }))).toBe(true);
  });
  it.each(["", "not json", "null", "[]", "3"])(
    "treats a token that is not an object (%j) as stale",
    (bad) => {
      expect(suggestionStale(bad, token())).toBe(true);
      expect(suggestionStale(token(), bad)).toBe(true);
    },
  );
});

it("carries the current staff name and parent editor for notes outside the translation page", async () => {
  await seedSuggestionVenue(suite.db);
  const ids = await app(async (tx) => {
    const [list] = await tx
      .insert(optionLists)
      .values({ name: "STAFF Doneness", customerName: { ca: "CLIENT Punt" } })
      .returning();
    const [label] = await tx
      .insert(optionLabels)
      .values({ listId: list!.id, name: "STAFF Rrae", customerName: { ca: "CLIENT Poc" } })
      .returning();
    await tx
      .insert(contentSuggestions)
      .values({ kind: "option_label", itemId: label!.id, language: null, placeholder: true });
    return { list: list!.id, label: label!.id };
  });
  const first = (await page()).suggestions.find((view) => view.itemId === ids.label)!;
  expect(first.cell).toBeNull();
  expect(first.item).toEqual({
    name: "STAFF Rrae",
    parent: { id: ids.list, name: "STAFF Doneness" },
  });
  await app(async (tx) => {
    await tx.update(optionLabels).set({ name: "STAFF Rare" }).where(eq(optionLabels.id, ids.label));
  });
  expect((await page()).suggestions.find((view) => view.id === first.id)?.item).toEqual({
    name: "STAFF Rare",
    parent: { id: ids.list, name: "STAFF Doneness" },
  });
});

it.each([
  ["Bre", "Bread"],
  ["Bread", "Bred"],
])(
  "stops showing a corrected staff typo (%s to %s) in the notes before pruning",
  async (fixWrong, fixRight) => {
    const { bread, cheese } = await storedVenue();
    await app((tx) =>
      tx
        .update(contentSuggestions)
        .set({ fixWrong, fixRight })
        .where(eq(contentSuggestions.fixField, "internal")),
    );
    await app((tx) =>
      tx
        .update(products)
        .set({ name: `STAFF ${fixRight} ${fixWrong}` })
        .where(eq(products.id, bread)),
    );
    expect((await page()).suggestions).toContainEqual(
      expect.objectContaining({
        itemId: bread,
        fix: { field: "internal", wrong: fixWrong, right: fixRight },
      }),
    );
    await app((tx) =>
      tx
        .update(products)
        .set({ name: `STAFF ${fixRight}` })
        .where(eq(products.id, bread)),
    );
    const notes = await page();
    expect
      .soft(notes.suggestions.filter((row) => row.fix || row.placeholder).map((row) => row.itemId))
      .toEqual([cheese]);
    expect
      .soft((await page()).suggestions.some((row) => row.fix?.field === "internal"))
      .toBe(false);
    expect
      .soft((await page()).suggestions)
      .not.toContainEqual(expect.objectContaining({ itemId: bread, language: null }));
    await app((tx) => pruneSuggestions(tx, context));
    expect(await app(suggestionRows)).not.toContainEqual(
      expect.objectContaining({ itemId: bread, language: null }),
    );
  },
);

it("prunes an unrelated typo without dropping a current placeholder on the same row", async () => {
  const { bread } = await storedVenue();
  await app(async (tx) => {
    await tx
      .update(contentSuggestions)
      .set({
        placeholder: true,
        expected: JSON.stringify({ staffName: "STAFF Bread" }),
        fixWrong: "Braed",
      })
      .where(eq(contentSuggestions.fixField, "internal"));
  });
  const note = async () =>
    (await page()).suggestions.find((row) => row.itemId === bread && row.language === null);
  expect.soft(await note()).toMatchObject({ placeholder: true, fix: null });
  await app((tx) => pruneSuggestions(tx, context));
  expect(
    (await app(suggestionRows)).find((row) => row.itemId === bread && row.language === null),
  ).toMatchObject({ placeholder: true, fix: null });
});

it("counts only offered names, including surviving earlier-run text", async () => {
  const venue = await seedSuggestionVenue(suite.db);
  const job = await runningJob(suite.db);
  await app((tx) =>
    storeSuggestionPage(
      tx,
      job.id,
      {
        state: "done",
        cursor: 0,
        nextCursor: null,
        failed: [],
        results: [result(ref(venue.bread), { es: "CLIENT Bread" })],
      },
      context,
    ),
  );
  const ids = await app((tx) => addPlainProducts(tx, venue.menuId, 7));
  const cells = (
    await app((tx) =>
      resolveTranslationCells(
        tx,
        ids.map((id) => ({ kind: "product", id, language: "en", field: "name" })),
        context,
      ),
    )
  ).cells;
  await app(async (tx) => {
    await tx.update(contentSuggestions).set({ jobId: null });
    await tx.insert(contentSuggestions).values(
      cells.map((cell, index) => ({
        kind: "product" as const,
        itemId: cell.id,
        language: "en",
        text: index === 6 ? "   " : "CLIENT Name",
        expected: index === 0 ? "{}" : suggestionEvidence(cell, "ca"),
        placeholder: index === 4,
        ...(index === 5 ? { fixField: "en", fixWrong: "Old", fixRight: "New" } : {}),
      })),
    );
    await tx.update(products).set({ active: false }).where(eq(products.id, ids[1]!));
    await tx.delete(products).where(eq(products.id, ids[2]!));
    await tx
      .update(products)
      .set({ customerName: { ca: "CLIENT Default", en: "CLIENT Filled" } })
      .where(eq(products.id, ids[3]!));
    await tx.insert(contentSuggestions).values({
      kind: "product",
      itemId: venue.cheese,
      language: "fr",
      text: "CLIENT Disabled",
      expected: "{}",
    });
  });
  const before = await page();
  expect(before.run).toMatchObject({ waiting: 1, waitingByLanguage: { es: 1 } });
  expect(before.suggestions.filter((row) => row.offered)).toMatchObject([
    { itemId: venue.bread, language: "es", text: "CLIENT Bread" },
  ]);
  await app((tx) =>
    tx
      .update(products)
      .set({ customerName: { ca: "CLIENT Default", es: "CLIENT Filled" } })
      .where(eq(products.id, venue.bread)),
  );
  const after = await page();
  expect(after.run).toMatchObject({ waiting: 0 });
  expect(after.suggestions.filter((row) => row.offered)).toEqual([]);
});

it("serves queued event-loop work before an offered count completes", async () => {
  await storedVenue();
  const settings = await app((tx) => readTranslationSettings(tx, context));
  let served = false;
  const pending = countOfferedSuggestions(suite.db, settings);
  setImmediate(() => {
    served = true;
  });
  expect(await pending).toEqual({ waiting: 3, waitingByLanguage: { ca: 1, es: 2, en: 3 } });
  expect(served).toBe(true);
});

it("counts offered items once across languages while a new job runs", async () => {
  const venue = await storedVenue();
  await app((tx) => addPlainProducts(tx, venue.menuId, 1));
  await runningJob(suite.db);
  expect((await page()).run).toMatchObject({
    state: "running",
    waiting: 3,
    waitingByLanguage: { ca: 1, es: 2, en: 3 },
  });
});

describe("suggestions for names another module contributes", () => {
  const TERRACE = { ca: "CLIENT-CA Terrassa", en: "CLIENT-EN Terrrace" };
  const TOO_LONG = "x".repeat(201);
  /** Accepts a set of names with a main-language one and none past 200 characters, as the media
   * module does. */
  const images = contributedImages(
    () => sql`select 'beach' as id, 'STAFF Beach' as name, null as names
      union all select 'terrace', 'STAFF Terrace', ${JSON.stringify(TERRACE)}`,
    {
      acceptsSuggestion: (names, config) =>
        !!names[config.defaultLanguage] && Object.values(names).every((name) => name.length <= 200),
    },
  );
  const withImages = { ...context, contributions: [images] };

  async function suggest(
    rows: {
      id: string;
      language: string;
      text?: string;
      fix?: { wrong: string; right: string };
    }[],
  ) {
    await seedSuggestionVenue(suite.db);
    return app(async (tx) => {
      const { cells } = await resolveTranslationCells(
        tx,
        rows.map(({ id, language }) => ({ kind: "image", id, language, field: "name" })),
        withImages,
      );
      await tx.insert(contentSuggestions).values(
        rows.map(({ id, language, text, fix }, i) => ({
          kind: "image" as const,
          itemId: id,
          language,
          text: text ?? null,
          // A correction is stored without the staff name and source language a new name carries.
          expected: fix ? cells[i]!.expected : suggestionEvidence(cells[i]!, "ca"),
          ...(fix ? { fixField: language, fixWrong: fix.wrong, fixRight: fix.right } : {}),
        })),
      );
      const { suggestions } = await listContentSuggestions(tx, {}, withImages);
      return suggestions.map(({ itemId, language, offered }) => [itemId, language, offered]);
    });
  }

  it("does not offer a name the module would refuse to save", async () => {
    expect(
      await suggest([
        { id: "beach", language: "ca", text: "CLIENT-CA Platja" },
        { id: "beach", language: "es", text: TOO_LONG },
      ]),
    ).toEqual([
      ["beach", "ca", true],
      ["beach", "es", false],
    ]);
  });

  it("offers another language's name beside the main name offered with it, and not without it", async () => {
    expect(
      await suggest([
        { id: "beach", language: "ca", text: "CLIENT-CA Platja" },
        { id: "beach", language: "en", text: "CLIENT-EN Beach" },
      ]),
    ).toEqual([
      ["beach", "ca", true],
      ["beach", "en", true],
    ]);
    await app((tx) => tx.delete(contentSuggestions).where(eq(contentSuggestions.language, "ca")));
    const { suggestions } = await app((tx) => listContentSuggestions(tx, {}, withImages));
    expect(suggestions).toMatchObject([{ itemId: "beach", language: "en", offered: false }]);
  });

  it("offers a spelling correction only when the module accepts the corrected name", async () => {
    expect(
      await suggest([
        { id: "terrace", language: "ca", fix: { wrong: TERRACE.ca, right: TOO_LONG } },
        { id: "terrace", language: "en", fix: { wrong: TERRACE.en, right: "CLIENT-EN Terrace" } },
      ]),
    ).toEqual([
      ["terrace", "ca", false],
      ["terrace", "en", true],
    ]);
  });
});
