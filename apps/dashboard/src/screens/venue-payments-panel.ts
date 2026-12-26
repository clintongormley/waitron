import { isUnreachableReadError, type VenueConnectionFailure } from "@waitron/dashboard-kit";
import { css, html, LitElement, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { DEFAULT_TIP_RATES, parseSuggestedTipRates } from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  fieldFeedbackStyles,
  FormFeedback,
  parseDecimalInput,
  saveActionState,
  submitOnEnter,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-price-input.js";
import type { DashboardApi } from "../api/client.js";
import type { PaymentSettingsView, TipSharing } from "../api/payments-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";

import { FirstListRead } from "../widgets/first-list-read.js";
import { settingsCard, settingsCardStyles } from "../widgets/settings-card.js";

type TipsDraft = Pick<PaymentSettingsView, "tipsEnabled" | "tipRates">;

const fieldName = (index: number) => `tipRates.${index}`;
const rateSlots = DEFAULT_TIP_RATES.map((_, index) => index);
const sameSlots = (a: string[], b: string[]) => a.every((value, index) => value === b[index]);

@customElement("dashboard-venue-payments-panel")
export class VenuePaymentsPanel extends LitElement {
  static override styles = [
    baseStyles,
    settingsCardStyles,
    dashboardReadNoticeStyles,
    FirstListRead.styles,
    fieldFeedbackStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .suggested-tips {
        margin-inline-start: calc(var(--wt-tap-min) + var(--wt-space-3));
      }
      .rate-fields {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, calc(5.5 * var(--wt-text-control-font-size))));
        gap: var(--wt-space-2);
        margin-block-start: var(--wt-space-1);
      }
      .rate-fields wt-price-input::part(field) {
        display: grid;
        grid-template-rows: minmax(0, 1fr);
        grid-template-columns: minmax(0, 1fr) max-content;
      }
      .rate-fields wt-price-input::part(amount) {
        min-inline-size: 0;
        max-inline-size: 100%;
        padding-inline: 0;
      }
      .rate-fields wt-price-input::part(unit) {
        padding-inline: 0;
      }
      .tips-hint {
        margin: var(--wt-space-1) 0 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .sharing {
        border-block-start: 1px solid var(--wt-color-border);
        padding-block-start: var(--wt-space-3);
      }
      .sharing p {
        color: var(--wt-color-text-muted);
        margin: var(--wt-space-2) 0 0;
      }
      .body {
        display: grid;
        gap: var(--wt-space-3);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) onConnectionFailure?: VenueConnectionFailure;
  @state() private draft?: TipsDraft;
  @state() private sharing?: TipSharing | null;
  @state() private latest?: PaymentSettingsView;
  @state() private saving = false;
  @state() private readError: { error: unknown } | null = null;
  @state() private saveError = "";
  @state() private fieldError?: { field: string; code: string };
  readonly #feedback = new FormFeedback(this);
  #read!: PaymentSettingsView;
  #scope?: DraftScope<TipsDraft>;
  #generation = 0;
  #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.#setReadError({ error });
    },
  );
  readonly #firstRead = new FirstListRead(this, () => this.draft === undefined && !this.readError, {
    reflectWaiting: true,
  });

  override connectedCallback(): void {
    super.connectedCallback();
    this.#watch();
  }

  #watch(): Promise<void> {
    return this.#queries
      .watchSent(
        "getPaymentSettings",
        [],
        (read) => Promise.all([read(), this.api.tipSharing()]),
        ([view, sharing]) => {
          this.sharing = sharing;
          this.#received(view);
        },
      )
      .catch(() => {});
  }

  #setReadError(failure: { error: unknown } | null): void {
    this.readError = failure;
    this.onConnectionFailure?.(isUnreachableReadError(failure?.error), () =>
      this.retryConnectionRead(),
    );
  }

  retryConnectionRead(): Promise<void> {
    return isUnreachableReadError(this.readError?.error) ? this.#watch() : Promise.resolve();
  }

  override disconnectedCallback(): void {
    this.#generation++;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.latest = this.draft = undefined;
    this.saving = false;
    this.#setReadError(null);
    this.#clearErrors();
    super.disconnectedCallback();
  }

  #received(view: PaymentSettingsView): void {
    if (this.latest !== undefined && view.revision < this.latest.revision) return;
    this.latest = view;
    this.#setReadError(null);
    if (!this.saving && !this.#scope?.isDirty()) this.#resetDraft(view);
  }

  #resetDraft(view: PaymentSettingsView): void {
    this.#read = view;
    this.draft = {
      tipsEnabled: view.tipsEnabled,
      tipRates: rateSlots.map((i) => view.tipRates[i] ?? ""),
    };
    if (this.#scope === undefined) {
      const { scope } = draftScopeFor<TipsDraft>(this, {
        id: this,
        current: () => this.draft!,
        snapshot: (draft) => draft,
        equal: (a, b) =>
          a.tipsEnabled === b.tipsEnabled && (!a.tipsEnabled || sameSlots(a.tipRates, b.tipRates)),
        restore: (draft) => {
          this.draft = draft;
          this.#clearErrors();
        },
      });
      this.#scope = scope;
    }
    this.#scope.commit(this.draft);
  }

  #clearErrors(): void {
    this.#feedback.reset();
    this.fieldError = undefined;
    this.saveError = "";
  }

  #change(draft: TipsDraft): void {
    if (this.saving) return;
    this.draft = draft;
    this.#clearErrors();
    this.#scope?.changed();
    if (!this.#scope?.isDirty() && this.latest) this.#resetDraft(this.latest);
  }

  #refuseRate(field: string, code: string): void {
    this.fieldError = { field, code };
    this.#feedback.newRefusal(field);
    void this.#feedback.focus(this.renderRoot);
  }

  async #save(): Promise<void> {
    const draft = this.draft;
    if (draft === undefined || this.saving || saveActionState(this.#scope).unchanged) return;
    this.#clearErrors();
    const rates = draft.tipsEnabled
      ? draft.tipRates.map((rate) => parseDecimalInput(rate) ?? rate.trim())
      : null;
    const parsed = rates === null ? null : parseSuggestedTipRates(rates);
    if (parsed?.ok === false) {
      this.#refuseRate(fieldName(parsed.index ?? 0), parsed.code);
      return;
    }
    this.saving = true;
    const generation = this.#generation;
    try {
      const saved = await this.api.savePaymentSettings({
        ...(rates === null ? { tipsEnabled: false } : { tipsEnabled: true, tipRates: rates }),
        revision: this.#read.revision,
      });
      if (generation !== this.#generation) return;
      this.#received(saved);
      this.#resetDraft(this.latest!);
      this.api.liveData?.invalidate([{ type: "settings.payments" }]);
    } catch (error) {
      if (generation !== this.#generation) return;
      const code = codeOf(error);
      const field = fieldOf(error);
      if (draft.tipsEnabled && rateSlots.some((i) => fieldName(i) === field)) {
        this.#refuseRate(field, code);
        return;
      }
      this.saveError = code;
      if (code === "settings.out_of_date") {
        try {
          const editedRates = draft.tipRates.some(
            (rate, index) => rate !== (this.#read.tipRates[index] ?? ""),
          );
          const view = await this.api.getPaymentSettings();
          if (generation !== this.#generation) return;
          this.#received(view);
          this.#resetDraft(this.latest!);
          this.draft = { ...draft, tipRates: editedRates ? draft.tipRates : this.draft!.tipRates };
          this.#scope?.changed();
          this.saveError = "venue_settings.payments_refreshed";
        } catch (refreshError) {
          if (generation === this.#generation) this.saveError = codeOf(refreshError);
        }
      }
    } finally {
      if (generation === this.#generation) this.saving = false;
    }
  }

  private get dirty(): boolean {
    return this.#scope?.isDirty() ?? false;
  }

  /** Nothing unless the latest read failed: then what failed, and a control that reads again. */
  private renderReadError() {
    return this.readError &&
      !(this.onConnectionFailure && isUnreachableReadError(this.readError.error))
      ? html`<div data-test="read-error">
          ${dashboardReadNotice(this.readError.error, () => this.#watch())}
        </div>`
      : nothing;
  }

  private renderRates(draft: TipsDraft) {
    const error = this.fieldError;
    return html`<div
      class="suggested-tips"
      role="group"
      aria-labelledby="tips-label"
      aria-describedby=${error ? "tips-error tips-hint" : "tips-hint"}
    >
      <div id="tips-label">${t("venue_settings.tip_rates_label")}</div>
      <div class="rate-fields">
        ${rateSlots.map(
          (index) =>
            html`<wt-price-input
              name=${fieldName(index)}
              label=${fill("venue_settings.tip_rate", { number: String(index + 1) })}
              hide-label
              fixed-unit
              unit="%"
              variant="outlined"
              decimal-locale=${currentLocale()}
              .value=${draft.tipRates[index]!}
              ?invalid=${error?.field === fieldName(index)}
              ?keep-editing=${error?.field === fieldName(index)}
              ?disabled=${this.saving}
              @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector("wt-form-actions wt-button"))}
              @wt-change=${(event: CustomEvent<{ value: string }>) =>
                this.#change({
                  ...draft,
                  tipRates: draft.tipRates.map((rate, i) =>
                    i === index ? event.detail.value : rate,
                  ),
                })}
            ></wt-price-input>`,
        )}
      </div>
      ${
        error && this.#feedback.shows(error.field)
          ? html`<p id="tips-error" class="error" role="alert">
              ${
                error.code === "management.request_invalid"
                  ? t("venue_settings.tip_rate_invalid")
                  : codeMessage(error.code)
              }
            </p>`
          : nothing
      }
      <p class="tips-hint" id="tips-hint">${t("venue_settings.tip_rates_hint")}</p>
    </div>`;
  }

  private renderActions() {
    const action = saveActionState(this.#scope);
    const error = this.saveError;
    const message =
      error === "venue_settings.payments_refreshed" ? t(error) : error && codeMessage(error);
    return html`<wt-form-actions .error=${message}>
      <wt-button
        variant=${action.variant}
        ?disabled=${action.unchanged || this.saving}
        ?loading=${this.saving}
        @click=${() => void this.#save()}
        >${t("action.save")}</wt-button
      >
    </wt-form-actions>`;
  }

  override render() {
    return html`${this.renderReadError()}
    ${
      this.draft === undefined
        ? this.readError
          ? nothing
          : this.#firstRead.render()
        : settingsCard({
            id: "payments-card",
            heading: t("venue_settings.card.payments"),
            action: nothing,
            editing: this.dirty,
            body: html`<div class="body">
              <wt-switch
                name="tipsEnabled"
                label=${t("venue_settings.tips_label")}
                .checked=${this.draft.tipsEnabled}
                ?disabled=${this.saving}
                @wt-change=${(event: CustomEvent<{ checked: boolean }>) => this.#change({ ...this.draft!, tipsEnabled: event.detail.checked })}
              ></wt-switch>
              ${this.draft.tipsEnabled ? this.renderRates(this.draft) : nothing}
              ${
                this.sharing === null
                  ? html`<div class="sharing">
                      <strong>${t("venue_settings.tip_sharing")}</strong>
                      <p>${t("venue_settings.no_clock_in")}</p>
                    </div>`
                  : nothing
              }
              ${this.renderActions()}
            </div>`,
          })
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-payments-panel": VenuePaymentsPanel;
  }
}
