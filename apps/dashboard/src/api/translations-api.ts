import { FILE_TIME_LIMIT_MS, type DashboardRequest } from "@waitron/dashboard-kit";
import type {
  DraftSuggestionInput,
  TranslationCellRef,
  TranslationCellPage,
  TranslationQuery,
  TranslationReferenceQuery,
  TranslationRef,
  TranslationItemPage,
  SuggestionRunView,
  ContentSuggestionQuery,
  ContentSuggestionRead,
  TranslationBatch,
  TranslationCell,
} from "@waitron/menu";
import type {
  ContentLanguages,
  ContentLanguageRules,
  LanguageTranslationGapCount,
} from "@waitron/shared";
import type { VenueLanguages } from "./venue-api.js";
import { CatalogApi } from "./catalog-api.js";

export type TranslationLanguageRules = ContentLanguageRules & {
  requiredNote: VenueLanguages["requiredNote"];
};

export class TranslationsApi extends CatalogApi {
  readonly #request: DashboardRequest;
  constructor(request: DashboardRequest) {
    super(request);
    this.#request = request;
  }
  getContentLanguages(): Promise<ContentLanguages> {
    return this.#request<ContentLanguages>("/api/content-languages", "GET");
  }
  getContentLanguageRules(): Promise<TranslationLanguageRules> {
    return this.#request<TranslationLanguageRules>("/management-api/content-language-rules", "GET");
  }
  getContentTranslationGaps(): Promise<LanguageTranslationGapCount[]> {
    return this.#request<LanguageTranslationGapCount[]>(
      "/management-api/content-translation-gaps",
      "GET",
    );
  }
  async getContentTranslationCells(
    cells: readonly TranslationCellRef[],
  ): Promise<TranslationCellPage> {
    const page = await this.#cells(cells.slice(0, 100));
    for (let start = 100; start < cells.length; start += 100) {
      const extra = await this.#cells(cells.slice(start, start + 100));
      if (extra.configuration !== page.configuration)
        throw new Error("Translation cells changed configuration");
      page.cells.push(...extra.cells);
    }
    return page;
  }
  #cells(cells: readonly TranslationCellRef[]): Promise<TranslationCellPage> {
    const params = new URLSearchParams(
      cells.map(({ kind, id, language, field }) => [
        "cell",
        JSON.stringify([kind, id, language, field]),
      ]),
    );
    return this.#request(`/management-api/content-translations/cells?${params}`, "GET");
  }
  getContentTranslationReferences(query: TranslationReferenceQuery): Promise<TranslationRef[]> {
    const params = new URLSearchParams();
    for (const language of query.languages) params.append("language", language);
    params.set("show", query.show);
    if (query.kind !== undefined) params.set("kind", query.kind);
    if (query.search !== undefined) params.set("search", query.search);
    return this.#request(`/management-api/content-translations/references?${params}`, "GET");
  }
  async #readItem(target: TranslationRef, languages: string[]): Promise<TranslationItemPage> {
    const page = await this.getContentTranslationTargets({
      targets: [target],
      languages: languages.slice(0, 8),
    });
    const row = page.rows[0];
    if (!row) return page;
    const fields =
      target.kind === "unit" ? (["name", "abbreviation"] as const) : (["name"] as const);
    const refs = languages
      .slice(8)
      .flatMap((language) => fields.map((field) => ({ ...target, language, field })));
    const extra = await this.getContentTranslationCells(refs);
    if (extra.configuration !== page.configuration)
      throw new Error("Translation cells changed configuration");
    row.cells.push(...extra.cells);
    return page;
  }
  getContentTranslationTargets(query: TranslationQuery): Promise<TranslationItemPage> {
    if ("targets" in query && query.targets.length === 1 && query.languages.length > 8)
      return this.#readItem(query.targets[0]!, query.languages);
    const params = new URLSearchParams();
    for (const code of query.languages) params.append("language", code);
    if ("targets" in query) {
      for (const ref of query.targets) params.append("target", `${ref.kind}:${ref.id}`);
    } else {
      params.append("missing", query.missing.mode);
      if (query.missing.mode === "language")
        params.append("missingLanguage", query.missing.language);
      if (query.kind !== undefined) params.append("kind", query.kind);
      if (query.search !== undefined) params.append("search", query.search);
      if (query.after !== undefined) params.append("after", query.after);
    }
    return this.#request(`/management-api/content-translations?${params}`, "GET");
  }
  suggestDraftNames(
    draft: DraftSuggestionInput,
    signal: AbortSignal,
  ): Promise<{ names: Record<string, string>; placeholder: boolean }> {
    return this.#request("/management-api/content-suggestions/item", "POST", draft, {
      signal,
      timeLimitMs: FILE_TIME_LIMIT_MS,
    });
  }
  startContentSuggestions(): Promise<{ run: SuggestionRunView | null }> {
    return this.#request("/management-api/content-suggestions/jobs", "POST", {});
  }
  getContentSuggestions(query: ContentSuggestionQuery = {}): Promise<ContentSuggestionRead> {
    const params = new URLSearchParams();
    if (query.after !== undefined) params.append("after", query.after);
    if (query.configuration !== undefined) params.append("configuration", query.configuration);
    const suffix = params.size ? `?${params}` : "";
    return this.#request(`/management-api/content-suggestions${suffix}`, "GET");
  }
  discardContentSuggestion(id: string): Promise<{ deleted: string }> {
    return this.#request(
      `/management-api/content-suggestions/${encodeURIComponent(id)}`,
      "DELETE",
      undefined,
      { timeLimitMs: 30_000 },
    );
  }
  saveContentTranslations(batch: TranslationBatch): Promise<{ saved: TranslationCell[] }> {
    return this.#request("/management-api/content-translations", "PUT", batch);
  }
}
