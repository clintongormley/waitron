import { live } from "lit/directives/live.js";
import { html } from "lit";
import { MENU_TRANSLATION_KINDS, type ContentLanguages } from "@waitron/shared";
import type { TranslationReferenceQuery } from "@waitron/menu/src/content-translation-types.js";
import { t } from "../i18n/t.js";
import { formatCount } from "./content-suggestions-bar.js";

export function translationFilters(
  config: ContentLanguages,
  { languages, show, kind, search }: TranslationReferenceQuery,
  kinds: readonly NonNullable<TranslationReferenceQuery["kind"]>[] = MENU_TRANSLATION_KINDS,
  total: number | undefined,
  disabled: boolean,
  name: (code: string) => string,
  change: (update: Partial<TranslationReferenceQuery>) => void,
) {
  const choices = config.languages.filter((code) => code !== config.defaultLanguage);
  const values = choices.filter((code) => languages.includes(code));
  const all = t("translations.languages_all");
  const summary = !values.length
    ? t("translations.languages_none")
    : values.length === choices.length
      ? all
      : values.length > 1
        ? `${name(values[0]!)} +${values.length - 1}`
        : "";
  return html`<div class="review-filters">
    <wt-combobox
      multiple
      label=${t("venue_languages.title")}
      .options=${choices.map((value) => ({ value, label: name(value), ...(choices.length === 1 ? { valueLabel: all } : {}) }))}
      .values=${values}
      .selectedValuesLabel=${summary}
      ?disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
        event.stopPropagation();
        (event.currentTarget as HTMLElementTagNameMap["wt-combobox"]).values = values;
        change({ languages: event.detail.values });
      }}
    ></wt-combobox>
    <wt-combobox
      name="show"
      label=${t("translations.show")}
      .value=${show}
      .options=${(["review", "missing", "everything"] as const).map((value) => ({
        value,
        label:
          t(`translations.filter_${value}`) +
          (value === show && total !== undefined ? ` (${formatCount(total)})` : ""),
      }))}
      ?disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ value: TranslationReferenceQuery["show"] }>) => {
        event.stopPropagation();
        (event.currentTarget as HTMLElementTagNameMap["wt-combobox"]).value = show;
        change({ show: event.detail.value });
      }}
    ></wt-combobox>
    <wt-combobox
      name="kind"
      searchPlaceholder=${t("categories.combobox_search")}
      noResultsLabel=${t("categories.combobox_no_results")}
      label=${t("content_gaps.kind")}
      .value=${kind ?? ""}
      show-empty-option
      .options=${[{ value: "", label: t("content_gaps.kind_all") }, ...kinds.map((value) => ({ value, label: t(`content_gaps.kind_${value}`) }))]}
      ?disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ value: TranslationReferenceQuery["kind"] }>) => {
        event.stopPropagation();
        (event.currentTarget as HTMLElementTagNameMap["wt-combobox"]).value = kind ?? "";
        change({ kind: event.detail.value });
      }}
    ></wt-combobox>
    <wt-input
      name="search"
      type="search"
      variant="outlined"
      clear-label=${t("search.clear")}
      label=${t("content_gaps.search")}
      placeholder=${t("categories.combobox_search")}
      hide-label
      .value=${live(search ?? "")}
      ?disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        event.stopPropagation();
        change({ search: event.detail.value });
      }}
    ></wt-input>
  </div>`;
}

export function translationFilter(
  disabled: boolean,
  name: string,
  value: string,
  label: string,
  options: { value: string; label: string }[],
  change: (value: string) => void,
) {
  return html`<wt-combobox
    name=${name}
    label=${label}
    .value=${value}
    .options=${options}
    ?show-empty-option=${options.some((option) => option.value === "")}
    searchPlaceholder=${t("categories.combobox_search")}
    noResultsLabel=${t("categories.combobox_no_results")}
    ?disabled=${disabled}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      change(event.detail.value);
    }}
  ></wt-combobox>`;
}
