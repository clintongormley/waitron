import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { createLabelComparator } from "@waitron/shared";
import { baseStyles, focusFirstInvalid } from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-spinner.js";
import type { PeriodDeleteImpact } from "./opening-hours-client.js";
import type { Refusal } from "./refusal.js";
import { format, formatLocale } from "./hours-view.js";
import { periodHoursDays, type PeriodHours } from "./period-hours-summary.js";
import { t } from "./strings.js";
import { clockChangeConflictText } from "./clock-change-conflict.js";

const hasHours = (impact: PeriodDeleteImpact) => impact.seasons.length + impact.specialDays > 0;
const offersReplacement = (impact: PeriodDeleteImpact) =>
  impact.replacements.length > 0 && hasHours(impact);
type Choice = "replace" | "close";

@customElement("period-delete-dialog")
export class PeriodDeleteDialog extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
      }
      .body {
        display: grid;
        gap: var(--wt-space-3);
        padding-block: var(--wt-space-3);
      }
      p {
        margin: 0;
      }
      .hint {
        color: var(--wt-color-text-muted);
      }
      .hours-run {
        display: inline-block;
        max-inline-size: 100%;
      }
      fieldset {
        display: grid;
        gap: var(--wt-space-2);
        margin: 0;
        min-inline-size: 0;
        padding: 0;
        border: 0;
      }
      legend {
        padding: 0;
        margin-block-end: var(--wt-space-2);
        font-weight: var(--wt-font-weight-bold);
      }
      .choice {
        display: grid;
        gap: var(--wt-space-2);
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
      }
      .choice:has(input:checked) {
        border-color: var(--wt-color-primary);
        background: var(--wt-color-row-selected);
      }
      .choice label {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        cursor: pointer;
        font-weight: var(--wt-font-weight-bold);
      }
      input[type="radio"] {
        appearance: none;
        box-sizing: border-box;
        flex: none;
        inline-size: 20px;
        block-size: 20px;
        margin: 0;
        border: 2px solid var(--wt-color-text-muted);
        border-radius: var(--wt-radius-full);
        cursor: inherit;
      }
      input[type="radio"]:checked {
        border: 6px solid var(--wt-color-primary);
        background: var(--wt-color-surface);
      }
      input[type="radio"]:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      input[type="radio"]:disabled {
        opacity: var(--wt-opacity-disabled);
        cursor: default;
      }
      @media (forced-colors: active) {
        input[type="radio"],
        input[type="radio"]:checked {
          appearance: auto;
          border: revert;
          background: revert;
        }
      }
      .status {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        margin: 0;
        padding-block: var(--wt-space-3);
      }
      .status:empty {
        padding-block: 0;
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) period?: { id: string; name: string };
  @property({ attribute: false }) schedule!: {
    department: string;
    season?: string;
    seasonCount: number;
    hours: readonly PeriodHours[];
  };
  /** Undefined while it loads, including while a clock reread keeps the choice. */
  @property({ attribute: false }) impact?: PeriodDeleteImpact;
  @property() readError = "";
  @property({ type: Boolean }) busy = false;
  @property({ attribute: false }) refusal?: Refusal;
  @state() private choice?: Choice;
  @state() private replacement = "";
  private periodId?: string;

  protected override willUpdate(changed: PropertyValues<this>) {
    if (this.period?.id !== this.periodId) {
      this.periodId = this.period?.id;
      this.choice = undefined;
      this.replacement = "";
    }
    if (
      changed.has("impact") &&
      this.impact &&
      (!offersReplacement(this.impact) ||
        (this.replacement !== "" &&
          !this.impact.replacements.some((entry) => entry.id === this.replacement)))
    ) {
      this.choice = undefined;
      this.replacement = "";
    }
  }
  protected override updated(changed: PropertyValues<this>): void {
    if (
      (changed.has("refusal") || changed.has("busy")) &&
      this.open &&
      !this.busy &&
      this.fieldError()
    )
      void focusFirstInvalid(this.renderRoot);
  }
  private emit(name: string, detail: unknown = {}) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  private get replacementName(): string {
    return this.impact?.replacements.find((entry) => entry.id === this.replacement)?.name ?? "";
  }
  private choiceHint(impact: PeriodDeleteImpact): string {
    if (!offersReplacement(impact) || this.choice === "close") return "";
    if (!this.choice) return t("period.delete_choose");
    return this.replacementName ? "" : t("period.delete_choose_replacement");
  }
  /** The refusal worded for under Replace with, or "" when it names no field here. */
  private fieldError(): string {
    const refusal = this.refusal;
    if (refusal?.params?.field !== "replacementPeriodId") return "";
    if (refusal.code === "menu_period.invalid") return t("period.replace_invalid");
    return "";
  }
  private bottomError(): string {
    const refusal = this.refusal;
    if (!refusal || (this.readError && !this.impact)) return this.readError;
    if (this.fieldError()) return this.readError;
    switch (refusal.code) {
      case "hours.clock_changed":
        return t("period.delete_clock_changed");
      case "hours.clock_change_conflict":
        return clockChangeConflictText(refusal)!;
      case "menu_period.not_found":
        return t("menu.period_gone");
      case "department.not_found":
        return t("menu.department_gone");
    }
    return t("menu.save_error");
  }
  private summary(impact: PeriodDeleteImpact, name: string) {
    const { department, season, seasonCount, hours } = this.schedule;
    const language = formatLocale();
    const list = new Intl.ListFormat(language);
    const seasons =
      impact.seasons.length === 4 && seasonCount === 4
        ? t("period.delete_all_seasons")
        : impact.seasons.length
          ? format("period.delete_in_seasons", { seasons: list.format(impact.seasons) })
          : "";
    const specialDays = impact.specialDays
      ? format(
          impact.specialDays === 1
            ? "period.delete_special_days_one"
            : "period.delete_special_days",
          { count: String(impact.specialDays) },
        )
      : "";
    const where = list.format([seasons, specialDays].filter(Boolean));
    const targets = [...impact.routing.stations].sort(createLabelComparator(language));
    if (impact.routing.noPreparation) targets.push(t("prep.no_preparation"));
    const values = { name, department, where };
    const summary = !hasHours(impact)
      ? html`<p>${t("period.delete_nothing")}</p>`
      : offersReplacement(impact)
        ? html`<p>${format("period.delete_open_in", values)}</p>`
        : html`<p>
            ${format("period.delete_only_period", values)}
            <strong>${format("period.delete_only_closes", values)}</strong
            >${format("period.delete_only_where", values)}
          </p>`;
    return html`${summary}
    ${
      season && hours.length && impact.seasons.includes(season)
        ? html`<p>
            ${season}:
            ${
              hours.length > 3
                ? t("period.hours_vary")
                : list
                    .formatToParts(
                      hours.map((run) => `${periodHoursDays(run)} ${run.spans.join(", ")}`),
                    )
                    .map((part) =>
                      part.type === "element"
                        ? html`<span class="hours-run">${part.value}</span>`
                        : part.value,
                    )
            }
          </p>`
        : nothing
    }
    ${
      targets.length
        ? html`<p>
            ${format(
              offersReplacement(impact) ? "period.delete_routing_either" : "period.delete_routing",
              {
                targets: list.format(targets),
              },
            )}
          </p>`
        : nothing
    }
    ${
      hasHours(impact) && !offersReplacement(impact)
        ? html`<p class="hint">${format("period.delete_only_hint", values)}</p>`
        : nothing
    }`;
  }
  private selectChoice(choice: Choice) {
    if (this.busy) return;
    this.choice = choice;
    if (choice === "close") {
      this.replacement = "";
      if (this.fieldError()) this.refusal = undefined;
    }
  }
  private choices(impact: PeriodDeleteImpact, hint: string) {
    if (!offersReplacement(impact)) return nothing;
    const replacement = this.replacementName;
    return html`<fieldset ?disabled=${this.busy}>
        <legend>${t("period.delete_choice")}</legend>
        <div class="choice">
          <label for="transfer-hours">
            <input
              id="transfer-hours"
              name="deletedPeriodHours"
              type="radio"
              .checked=${this.choice === "replace"}
              @change=${() => this.selectChoice("replace")}
            />
            ${t("period.delete_transfer")}
          </label>
          <wt-combobox
            name="replacementPeriodId"
            search="never"
            hide-label
            label=${t("period.replace_with")}
            placeholder=${t("period.replace_pick")}
            .value=${this.replacement}
            .options=${impact.replacements.map((entry) => ({ value: entry.id, label: entry.name }))}
            .error=${this.fieldError()}
            ?disabled=${this.busy}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              if (this.busy) return;
              if (this.fieldError()) this.refusal = undefined;
              this.replacement = event.detail.value;
              this.selectChoice("replace");
            }}
          ></wt-combobox>
          ${
            replacement
              ? html`<p class="hint">${format("period.delete_takes", { replacement })}</p>`
              : nothing
          }
        </div>
        <div class="choice">
          <label for="close-hours">
            <input
              id="close-hours"
              name="deletedPeriodHours"
              type="radio"
              aria-describedby="close-hours-hint"
              .checked=${this.choice === "close"}
              @change=${() => this.selectChoice("close")}
            />
            ${format("period.delete_close", { department: this.schedule.department })}
          </label>
          <p class="hint" id="close-hours-hint">${t("period.delete_closed_hint")}</p>
        </div>
      </fieldset>
      ${hint ? html`<p class="hint" id="delete-choice-hint">${hint}</p>` : nothing}`;
  }
  override render(): unknown {
    if (!this.open || !this.period) return nothing;
    const period = this.period;
    const impact = this.impact;
    const hint = impact ? this.choiceHint(impact) : "";
    const disabled = !impact || Boolean(hint) || this.busy;
    const closesDepartment = impact && hasHours(impact) && !impact.replacements.length;
    const status =
      impact || this.readError
        ? nothing
        : html`<wt-spinner size="sm" decorative></wt-spinner>${t("period.delete_loading")}`;
    return html`<wt-modal
      open
      size="compact"
      heading=${format("opening.delete_confirm", { name: period.name })}
      .dismissible=${!this.busy}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (this.busy) return;
        this.open = false;
        this.emit("period-delete-close");
      }}
    >
      <p class="status" role="status">${status}</p>
      ${
        impact
          ? html`<div class="body" data-test="body">
              ${this.summary(impact, period.name)}${this.choices(impact, hint)}
            </div>`
          : nothing
      }
      <wt-form-actions slot="footer" .error=${this.bottomError()}>
        <wt-button
          slot="cancel"
          data-test="cancel-delete"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => {
            if (!this.busy) void this.shadowRoot!.querySelector("wt-modal")?.requestClose("cancel");
          }}
          >${t("prep.cancel")}</wt-button
        >
        ${
          this.readError
            ? html`<wt-button
                slot="secondary"
                data-test="retry-delete"
                variant="secondary"
                @click=${() => this.emit("period-delete-retry")}
                >${t("period.delete_retry")}</wt-button
              >`
            : nothing
        }
        <wt-button
          data-test="confirm-delete"
          variant=${impact && !hint ? "danger" : "secondary"}
          aria-describedby=${hint ? "delete-choice-hint" : nothing}
          .ariaDescription=${hint || null}
          ?disabled=${disabled}
          ?loading=${this.busy}
          @click=${() => {
            if (!this.impact || this.choiceHint(this.impact) || this.busy) return;
            this.emit("period-delete-confirm", {
              periodId: period.id,
              replacementPeriodId: this.choice === "replace" ? this.replacement : null,
            });
          }}
          >${
            closesDepartment
              ? format("period.delete_only_action", {
                  department: this.schedule.department,
                  name: period.name,
                })
              : format("period.delete_named", { name: period.name })
          }</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "period-delete-dialog": PeriodDeleteDialog;
  }
}
