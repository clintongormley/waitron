import type { TranslationReferenceQuery } from "@waitron/menu/src/content-translation-types.js";
import type { TranslationBatch } from "@waitron/menu";
import type { ContentLanguages } from "@waitron/shared";
import { contentLanguageCode, isRegionalContentLanguage } from "@waitron/shared";
import type { ContentSuggestionView } from "@waitron/menu/src/content-suggestion-types.js";
import type { ContentSuggestionRead, DashboardApi } from "../api/client.js";
import { TranslationDrafts } from "./content-translations-model.js";

type Suggestions = Pick<DashboardApi, "getContentSuggestions">;

export async function* suggestionPages(api: Suggestions, first: ContentSuggestionRead) {
  let page = first;
  for (;;) {
    yield page;
    if (!page.next) return;
    page = await api.getContentSuggestions({ after: page.next, configuration: page.configuration });
  }
}

export async function openTranslationReview(
  api: Suggestions &
    Pick<
      DashboardApi,
      "getContentTranslationReferences" | "getContentTranslationTargets" | "saveContentTranslations"
    >,
  config: ContentLanguages,
  selected: string[],
  writer: Pick<DashboardApi, "saveContentTranslations"> = api,
  filters: Omit<TranslationReferenceQuery, "languages"> = { show: "review" },
) {
  const languages = [
    config.defaultLanguage,
    ...selected.filter((code) => code !== config.defaultLanguage),
  ];
  // A regional field can inherit a filtered-out base name. Only visible fields may stage suggestions.
  const bases = languages.filter(isRegionalContentLanguage).map(contentLanguageCode);
  const readLanguages = [
    ...new Set([...languages, ...bases.filter((code) => config.languages.includes(code))]),
  ];
  const refs = await api.getContentTranslationReferences({
    languages: selected.length ? selected : [config.defaultLanguage],
    ...filters,
  });
  let offers: ContentSuggestionView[] = [];
  async function loadOffers() {
    const fresh: ContentSuggestionView[] = [];
    for await (const page of suggestionPages(api, await api.getContentSuggestions()))
      fresh.push(...page.suggestions);
    offers = fresh;
  }
  if (refs.length) await loadOffers();
  function offersFor(index: number) {
    const target = refs[index];
    return offers.filter(
      (offer) =>
        offer.kind === target?.kind &&
        offer.itemId === target.id &&
        (!offer.cell || languages.includes(offer.cell.language)),
    );
  }
  return {
    offersFor,
    languages,
    indexOf: (item?: { kind: string; id: string }) =>
      Math.max(
        0,
        refs.findIndex((ref) => ref.kind === item?.kind && ref.id === item.id),
      ),
    target: (index: number) => refs[index],
    total: refs.length,
    async save(batch: TranslationBatch) {
      const result = await writer.saveContentTranslations(batch);
      const dismissed = new Set(batch.edits.map((edit) => edit.suggestionId));
      offers = offers.filter((offer) => !dismissed.has(offer.id));
      return result;
    },
    async read(index: number) {
      const target = refs[index]!;
      const page = await api.getContentTranslationTargets({
        languages: readLanguages,
        targets: [target],
      });
      const item = page.rows[0]!;
      let current = offersFor(index);
      if (
        current.some(
          (offer) =>
            offer.expected &&
            item.cells.some(
              (cell) =>
                cell.language === offer.language &&
                cell.field === offer.cell?.field &&
                cell.expected !== offer.expected,
            ),
        )
      ) {
        await loadOffers();
        current = offersFor(index);
      }
      const drafts = new TranslationDrafts(page.config, item.cells, current);
      return { item, drafts, page };
    },
  };
}
