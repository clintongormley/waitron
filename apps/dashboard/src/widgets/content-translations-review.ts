import type { TranslationBatch } from "@waitron/menu";
import type { ContentLanguages } from "@waitron/shared";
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
) {
  const languages = [
    config.defaultLanguage,
    ...selected.filter((code) => code !== config.defaultLanguage),
  ];
  const refs = await api.getContentTranslationReferences({ languages, show: "review" });
  let offers: ContentSuggestionView[] = [];
  if (refs.length) {
    for await (const page of suggestionPages(api, await api.getContentSuggestions()))
      offers.push(...page.suggestions);
  }
  return {
    languages,
    total: refs.length,
    async save(batch: TranslationBatch) {
      const result = await writer.saveContentTranslations(batch);
      const dismissed = new Set(batch.edits.map((edit) => edit.suggestionId));
      offers = offers.filter((offer) => !dismissed.has(offer.id));
      return result;
    },
    async read(index: number) {
      const target = refs[index]!;
      const page = await api.getContentTranslationTargets({ languages, targets: [target] });
      const item = page.rows[0]!;
      const drafts = new TranslationDrafts(
        page.config,
        item.cells,
        offers.filter((offer) => offer.kind === target.kind && offer.itemId === target.id),
      );
      return { item, drafts, page, required: page.required };
    },
  };
}
