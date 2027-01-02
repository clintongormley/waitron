import type { ContentLanguages } from "@waitron/shared";
import { unitPresentation } from "@waitron/menu/src/unit-presentation.js";
import { html, nothing } from "lit";
import type { Unit } from "../api/catalog-api.js";
import { t } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-modal.js";

export const REASSIGN_EACH = "__each__";

export function unitMovePicker(state: {
  open: boolean;
  busy: boolean;
  error: string;
  target: string;
  units: readonly Unit[];
  source: string | null;
  locale: string;
  languages: ContentLanguages;
  choose: (value: string) => void;
  close: () => void;
  submit: () => void;
}) {
  const placeholder = t("units.change_unit_placeholder");
  const collator = new Intl.Collator(state.locale, { sensitivity: "base" });
  return html`<wt-modal
    size="compact"
    data-test="move-unit-dialog"
    .open=${state.open}
    heading=${t("units.change_unit")}
    .dismissible=${!state.busy}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      if (event.target === event.currentTarget && state.open) state.close();
    }}
  >
    ${
      state.open
        ? html`<wt-combobox
            data-test="reassign-unit"
            name="reassign-unit"
            autofocus
            required
            label=${t("folders.destination")}
            search="auto"
            placeholder=${placeholder}
            searchPlaceholder=${t("categories.combobox_search")}
            noResultsLabel=${t("categories.combobox_no_results")}
            .options=${[
              { value: "", label: placeholder },
              { value: REASSIGN_EACH, fixed: true, label: t("units.change_unit_each") },
              ...state.units
                .filter((unit) => unit.id !== state.source)
                .map((unit) => ({
                  value: unit.id,
                  label: unitPresentation(unit, state.locale, state.languages).name,
                }))
                .sort((a, b) => collator.compare(a.label, b.label)),
            ]}
            .disabled=${state.busy}
            .value=${state.target}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              state.choose(event.detail.value);
            }}
          ></wt-combobox>`
        : nothing
    }
    <wt-form-actions slot="footer" .error=${state.error}>
      <wt-button
        slot="cancel"
        variant="secondary"
        data-test="cancel-unit-move"
        ?disabled=${state.busy}
        @click=${(event: Event) => {
          const modal = (event.currentTarget as HTMLElement).closest("wt-modal");
          void modal?.requestClose("cancel");
        }}
        >${t("action.cancel")}</wt-button
      >
      <wt-button
        data-test="change-unit"
        variant=${state.target === "" ? "secondary" : "primary"}
        ?disabled=${state.target === ""}
        ?loading=${state.busy}
        @click=${state.submit}
        >${t("units.move")}</wt-button
      >
    </wt-form-actions>
  </wt-modal>`;
}
