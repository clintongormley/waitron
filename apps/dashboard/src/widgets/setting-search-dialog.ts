import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-card.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import type { DashboardSettingCandidate } from "@waitron/dashboard-kit";
import { t } from "../i18n/t.js";
import { dashboardReadNotice } from "./dashboard-read-notice.js";
import type { NavSearchDestination } from "../nav-search.js";

export interface SettingSearchState {
  destination: NavSearchDestination;
  status: "loading" | "choose" | "empty" | "unavailable" | "failed";
  candidates: readonly DashboardSettingCandidate[];
  selected: string;
  error?: unknown;
}

export function renderSettingSearch(
  state: SettingSearchState,
  actions: {
    loading: TemplateResult;
    close(): void;
    select(selected: string): void;
    resolve(selected?: string): unknown;
  },
): TemplateResult {
  return html`<wt-modal
    data-test="setting-search"
    size="compact"
    .open=${true}
    heading=${state.destination.label}
    @wt-close=${(event: Event) => {
      if (event.target === event.currentTarget) actions.close();
    }}
  >
    ${
      state.status === "choose"
        ? html`<wt-combobox
            name="setting-row"
            required
            label=${t("nav.setting_choose")}
            .options=${state.candidates.map((row) => ({ value: row.id, label: row.label }))}
            .value=${state.selected}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              actions.select(event.detail.value);
            }}
          ></wt-combobox>`
        : state.status === "loading"
          ? actions.loading
          : state.status === "empty"
            ? html`<wt-card>${emptyReadMessage(t("nav.setting_empty"))}</wt-card>`
            : state.status === "failed"
              ? dashboardReadNotice(state.error, () => actions.resolve(), t("nav.setting_failed"))
              : html`<p role="status">${t("nav.setting_unavailable")}</p>`
    }
    <wt-form-actions slot="footer">
      <wt-button
        slot="cancel"
        data-test="setting-cancel"
        @click=${(event: Event) => void (event.currentTarget as HTMLElement).closest("wt-modal")?.requestClose("navigation")}
        >${t("action.cancel")}</wt-button
      >
      ${
        state.status === "choose"
          ? html`<wt-button
              data-test="setting-open"
              variant=${state.selected ? "primary" : "secondary"}
              ?disabled=${!state.selected}
              @click=${() => actions.resolve(state.selected)}
              >${t("nav.setting_open")}</wt-button
            >`
          : nothing
      }
    </wt-form-actions>
  </wt-modal>`;
}
