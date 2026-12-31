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
    Pick<DashboardApi, "getContentTranslationReferences" | "getContentTranslationTargets">,
  config: ContentLanguages,
  selected: string[],
) {
  const languages = [
    config.defaultLanguage,
    ...selected.filter((code) => code !== config.defaultLanguage),
  ];
  const refs = await api.getContentTranslationReferences({ languages, show: "review" });
  const offers: ContentSuggestionView[] = [];
  if (refs.length) {
    for await (const page of suggestionPages(api, await api.getContentSuggestions()))
      offers.push(...page.suggestions);
  }
  return {
    total: refs.length,
    async read(index: number) {
      const target = refs[index]!;
      const page = await api.getContentTranslationTargets({ languages, targets: [target] });
      const item = page.rows[0]!;
      const drafts = new TranslationDrafts(
        page.config,
        item.cells,
        offers.filter((offer) => offer.kind === target.kind && offer.itemId === target.id),
      );
      return { item, drafts, required: page.required };
    },
  };
}
