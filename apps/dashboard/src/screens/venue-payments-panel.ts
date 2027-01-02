import {
  invalidFieldsMessage,
  isUnreachableReadError,
  type VenueConnectionFailure,
} from "@waitron/dashboard-kit";
import { css, html, LitElement, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { requiredMarker } from "@waitron/ui-core/field-styles";
import { DEFAULT_TIP_RATES, formatAbsoluteDate, parseSuggestedTipRates } from "@waitron/shared";
import {
  settingsCard,
  settingsCardStyles,
  settingsRows,
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  fieldFeedbackStyles,
  FormFeedback,
  parseDecimalInput,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-price-input.js";
import type { DashboardApi } from "../api/client.js";
import type { PaymentSettingsView, TipSharing, TipChoice } from "../api/payments-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";

import { FirstListRead } from "../widgets/first-list-read.js";

import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { radioChoiceStyles, renderRadioChoices } from "../widgets/radio-choice-row.js";

type Department = TipSharing["departments"][number];
type TipsDraft = Pick<PaymentSettingsView, "tipsEnabled" | "showTipsImmediately" | "tipRates"> & {
  choice: TipChoice | null;
};

function sameChoice(a: TipChoice | null, b: TipChoice | null) {
  return a?.from === b?.from && sameSharing(a, b);
}

function sameSharing(a: TipChoice | null, b: TipChoice | null) {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.method === b.method &&
      a.personIds.length === b.personIds.length &&
      a.personIds.every((id) => b.personIds.includes(id)))
  );
}

const fieldName = (index: number) => `tipRates.${index}`;
const rateSlots = DEFAULT_TIP_RATES.map((_, index) => index);
const sameSlots = (a: string[], b: string[]) => a.every((value, index) => value === b[index]);

@customElement("dashboard-venue-payments-panel")
export class VenuePaymentsPanel extends LitElement {
  static override styles = [
    baseStyles,
    radioChoiceStyles,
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
      .required-label {
        color: var(--wt-color-danger);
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
      .sharing wt-menu-row {
        --wt-menu-row-padding-start: 0;
        --wt-menu-row-padding-end: 0;
        --wt-menu-row-height: calc(var(--wt-tap-min) + var(--wt-space-3));
      }
      .sharing wt-menu-row + wt-menu-row {
        border-block-start: 1px solid var(--wt-color-border);
      }
      .tip-fields wt-input {
        max-inline-size: var(--wt-date-field-max-width);
      }
      .tip-fields {
        display: grid;
        padding-block-start: var(--wt-space-5);
        gap: var(--wt-space-3);
        min-width: 0;
      }
      .tip-fields [role="radiogroup"]:not(:has(.tip-method)) {
        margin-block-end: calc(-1 * var(--wt-space-3));
      }
      wt-modal .tip-fields {
        padding-block-start: var(--wt-space-3);
      }
      .tip-method {
        margin-block-end: var(--wt-space-3);
        margin-block-start: calc(-1 * var(--wt-space-3));
        margin-inline-start: calc(var(--wt-space-4) + var(--wt-space-3));
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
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
  @property({ attribute: false }) canConfigure = false;
  @state() private draft?: TipsDraft;
  @state() private sharing?: TipSharing | null;
  @state() private latest?: PaymentSettingsView;
  @state() private saving = false;
  @state() private readError: { error: unknown } | null = null;
  @state() private saveError = "";
  @state() private fieldError?: { field: string; code: string };
  readonly #rateFeedback = new FormFeedback(this);
  readonly #feedback = new FormFeedback(this);
  @state() private editor?: { department: Department; choice: TipChoice | null; error: string };
  #departmentScope?: DraftScope<TipChoice | null>;
  #beforeClose?: (reason: LeaveReason) => Promise<boolean>;
  #datedChoice?: TipChoice;
  #initialChoice: TipChoice | null = null;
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
        (read) => Promise.all([read(), this.canConfigure ? this.api.tipSharing() : undefined]),
        ([view, sharing]) => {
          if (!this.saving && !this.editor && !this.#scope?.isDirty()) this.sharing = sharing;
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
    this.#closeDepartment();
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
    this.#rateFeedback.reset();
    this.#read = view;
    this.#initialChoice =
      this.sharing?.departments.length === 1 ? this.sharing.departments[0]!.choice : null;
    this.draft = {
      choice: this.#initialChoice,
      tipsEnabled: view.tipsEnabled,
      showTipsImmediately: view.showTipsImmediately,
      tipRates: rateSlots.map((i) => view.tipRates[i] ?? ""),
    };
    if (this.#scope === undefined) {
      const { scope } = draftScopeFor<TipsDraft>(this, {
        id: this,
        current: () => this.draft!,
        snapshot: (draft) => draft,
        equal: (a, b) =>
          sameChoice(a.choice, b.choice) &&
          a.tipsEnabled === b.tipsEnabled &&
          (!a.tipsEnabled ||
            (a.showTipsImmediately === b.showTipsImmediately && sameSlots(a.tipRates, b.tipRates))),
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
    this.#rateFeedback.reset();
    this.#feedback.reset();
    this.fieldError = undefined;
    this.saveError = "";
  }

  #change(draft: TipsDraft): void {
    if (this.saving) return;
    if (!draft.tipsEnabled) this.#rateFeedback.reset();
    if (sameChoice(draft.choice, this.#initialChoice)) this.#feedback.reset();
    this.draft = draft;
    this.fieldError = undefined;
    this.saveError = "";
    this.#scope?.changed();
    if (!this.#scope?.isDirty() && this.latest) this.#resetDraft(this.latest);
  }

  #refuseField(field: string, code: string): void {
    this.fieldError = { field, code };
    this.#feedback.newRefusal(field);
    void this.#feedback.focus(this.renderRoot);
  }

  #rates(draft: TipsDraft) {
    return draft.tipsEnabled
      ? draft.tipRates.map((rate) => parseDecimalInput(rate) ?? rate.trim())
      : null;
  }

  #rateError(draft: TipsDraft) {
    const rates = this.#rates(draft);
    if (!rates) return;
    const parsed = parseSuggestedTipRates(rates);
    if (parsed.ok) return;
    const field = fieldName(parsed.index ?? 0);
    const missing = parsed.code === "payment.tip_rates_required";
    if (missing ? this.#rateFeedback.attempted : this.#rateFeedback.checksNumber(field))
      return { field, code: parsed.code };
  }

  async #save(): Promise<void> {
    const draft = this.draft;
    if (draft === undefined || this.saving || saveActionState(this.#scope).unchanged) return;
    this.#clearErrors();
    this.#rateFeedback.press();
    const rates = this.#rates(draft);
    if (this.#rateError(draft)) {
      if (!sameChoice(draft.choice, this.#initialChoice)) this.#feedback.press();
      void this.#feedback.focus(this.renderRoot);
      return;
    }
    const choice = draft.choice;
    let changeChoice = sameChoice(choice, this.#initialChoice) ? null : choice;
    if (changeChoice && !this.#validChoice(changeChoice)) return;
    this.saving = true;
    const generation = this.#generation;
    try {
      if (changeChoice) {
        const department = this.sharing!.departments[0]!;
        const saved = await this.api.saveTipSharing({
          departmentId: department.id,
          original: this.#initialChoice,
          ...changeChoice,
        });
        if (generation !== this.#generation) return;
        changeChoice = null;
        this.#savedChoice(department, saved);
        this.#resetDraft(this.#read);
        this.draft = { ...draft, choice: saved.choice };
        this.#scope?.changed();
        if (!this.dirty) return;
      }
      const saved = await this.api.savePaymentSettings({
        ...(rates === null
          ? { tipsEnabled: false }
          : { tipsEnabled: true, showTipsImmediately: draft.showTipsImmediately, tipRates: rates }),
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
      if (changeChoice && this.#choiceRefusal(error)) return;
      if (draft.tipsEnabled && rateSlots.some((i) => fieldName(i) === field)) {
        this.#refuseField(field, code);
        return;
      }
      this.saveError = code;
      if (code === "settings.out_of_date") {
        if (changeChoice) return await this.#refreshSharing();
        try {
          const editedTiming = draft.showTipsImmediately !== this.#read.showTipsImmediately;
          const editedRates = draft.tipRates.some(
            (rate, index) => rate !== (this.#read.tipRates[index] ?? ""),
          );
          const view = await this.api.getPaymentSettings();
          if (generation !== this.#generation) return;
          this.#received(view);
          this.#resetDraft(this.latest!);
          this.draft = {
            ...draft,
            choice: this.#initialChoice,
            showTipsImmediately: editedTiming
              ? draft.showTipsImmediately
              : this.draft!.showTipsImmediately,
            tipRates: editedRates ? draft.tipRates : this.draft!.tipRates,
          };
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

  #displayedRateError(draft: TipsDraft) {
    return (
      this.#rateError(draft) ??
      (rateSlots.some((i) => fieldName(i) === this.fieldError?.field) ? this.fieldError : undefined)
    );
  }

  private renderRates(draft: TipsDraft) {
    const error = this.#displayedRateError(draft);
    const missing = error?.code === "payment.tip_rates_required";
    return html`<div
      class="suggested-tips"
      role="group"
      aria-labelledby="tips-label"
      aria-describedby=${error && !missing ? "tips-required tips-error tips-hint" : "tips-required tips-hint"}
    >
      <span hidden id="tips-required">${t("content_languages.required")}</span>
      <div id="tips-label" class=${missing ? "required-label" : ""}>
        ${t("venue_settings.tip_rates_label")}${requiredMarker(true)}
      </div>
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
              ?invalid=${missing || error?.field === fieldName(index)}
              ?keep-editing=${error?.field === fieldName(index)}
              ?disabled=${this.saving}
              @focusout=${() => this.#rateFeedback.leaveNumber(fieldName(index))}
              @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector("wt-form-actions wt-button"))}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                this.#rateFeedback.editNumber(fieldName(index));
                this.#change({
                  ...draft,
                  tipRates: draft.tipRates.map((rate, i) =>
                    i === index ? event.detail.value : rate,
                  ),
                });
              }}
            ></wt-price-input>`,
        )}
      </div>
      ${
        error && !missing && this.#feedback.shows(error.field)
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

  private renderTipTiming(draft: TipsDraft) {
    return html`<wt-segmented-control
      class="suggested-tips"
      name="showTipsImmediately"
      label=${t("venue_settings.show_tips")}
      ?disabled=${this.saving}
      .value=${draft.showTipsImmediately ? "now" : "ask"}
      .options=${[
        { value: "ask", label: t("venue_settings.tips_ask") },
        { value: "now", label: t("venue_settings.tips_now") },
      ]}
      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change({ ...draft, showTipsImmediately: event.detail.value === "now" })}
    ></wt-segmented-control>`;
  }

  #choiceRefusal(error: unknown) {
    const field = fieldOf(error);
    if (field !== "personIds" && field !== "from") return false;
    this.#refuseField(field, codeOf(error));
    return true;
  }

  #invalidChoice(choice: TipChoice | null) {
    return (
      !!choice && (!choice.personIds.length || !choice.from || choice.from > this.sharing!.today)
    );
  }

  #validChoice(choice: TipChoice) {
    if (!this.#invalidChoice(choice)) return true;
    this.#feedback.press();
    void this.#feedback.focus(this.renderRoot);
    return false;
  }

  async #refreshSharing() {
    const generation = this.#generation;
    try {
      const sharing = await this.api.tipSharing();
      if (generation !== this.#generation) return;
      this.#closeDepartment();
      this.sharing = sharing;
      const draft = this.draft!;
      this.#resetDraft(this.#read);
      this.draft = { ...draft, choice: this.#initialChoice };
      this.#scope?.changed();
      this.saveError = "venue_settings.payments_refreshed";
    } catch (error) {
      if (generation !== this.#generation) return;
      if (this.editor) this.editor = { ...this.editor, error: codeMessage(codeOf(error)) };
      else this.saveError = codeOf(error);
    }
  }

  #savedChoice(department: Department, saved: Pick<Department, "choice" | "first">) {
    const sharing = this.sharing!;
    this.sharing = {
      ...sharing,
      departments: sharing.departments.map((d) =>
        d.id === department.id ? { ...d, ...saved } : d,
      ),
    };
  }

  #openDepartment(department: Department) {
    if (this.saveError === "venue_settings.payments_refreshed") this.saveError = "";
    this.editor = { department, choice: department.choice, error: "" };
    const { scope, coordinator } = draftScopeFor<TipChoice | null>(this, {
      id: department,
      current: () => this.editor!.choice,
      snapshot: (c) => c,
      equal: sameChoice,
      restore: () => this.#closeDepartment(),
    });
    this.#departmentScope = scope;
    scope.commit(department.choice);
    this.#beforeClose = async (reason) =>
      !coordinator ||
      (await coordinator.request({ scopes: [department], reason, proceed() {} })) === "proceeded";
  }

  #closeDepartment() {
    this.#departmentScope?.dispose();
    this.#departmentScope = undefined;
    this.#beforeClose = undefined;
    this.#feedback.reset();
    this.editor = undefined;
    this.fieldError = undefined;
  }

  async #saveDepartment() {
    const editor = this.editor;
    if (!editor?.choice || this.saving || !this.#validChoice(editor.choice)) return;
    this.saving = true;
    try {
      const saved = await this.api.saveTipSharing({
        departmentId: editor.department.id,
        original: editor.department.choice,
        ...editor.choice,
      });
      if (this.editor !== editor) return;
      this.#savedChoice(editor.department, saved);
      this.#departmentScope?.commit(saved.choice);
      this.renderRoot.querySelector("wt-modal")?.closeAfter("saved");
    } catch (error) {
      if (this.editor !== editor) return;
      if (this.#choiceRefusal(error)) return;
      if (codeOf(error) === "settings.out_of_date") return await this.#refreshSharing();
      this.editor = { ...editor, error: codeMessage(codeOf(error)) };
    } finally {
      if (this.isConnected) this.saving = false;
    }
  }

  private summary(choice: TipChoice | null) {
    if (!choice) return t("venue_settings.tip_unset");
    const count = choice.personIds.length;
    const people =
      count === 1
        ? t("venue_settings.tip_one")
        : fill("venue_settings.tip_count", { n: String(count) });
    return t(`venue_settings.tip_${choice.method}`) + " · " + people;
  }

  private renderDepartments(sharing: TipSharing) {
    const editor = this.editor;
    const action = saveActionState(this.#departmentScope);
    return html`<div class="sharing">
      <strong>${t("venue_settings.tip_sharing")}</strong>
      ${sharing.departments.map((d) => html`<wt-menu-row action chevron .label=${d.name} .value=${this.summary(d.choice)} ?disabled=${this.saving} @click=${() => this.#openDepartment(d)}></wt-menu-row>`)}
      ${
        editor
          ? html`<wt-modal
              size="compact"
              .open=${true}
              heading=${fill("venue_settings.tip_department", { department: editor.department.name })}
              .dismissible=${!this.saving}
              .beforeClose=${this.#beforeClose}
              @wt-close=${(e: Event) => {
                if (e.target === e.currentTarget) {
                  e.stopPropagation();
                  this.#closeDepartment();
                }
              }}
            >
              ${this.renderChoice(sharing, editor.choice, (choice) => {
                this.editor = { ...editor, choice, error: "" };
                this.fieldError = undefined;
                this.#departmentScope?.changed();
              })}
              <wt-form-actions slot="footer" .error=${editor.error}>
                <wt-button
                  slot="cancel"
                  ?disabled=${this.saving}
                  @click=${() => void this.renderRoot.querySelector("wt-modal")?.requestClose("cancel")}
                  >${t("action.cancel")}</wt-button
                >
                <wt-button
                  variant=${action.variant}
                  ?disabled=${action.unchanged || this.saving || (this.#feedback.attempted && this.#invalidChoice(editor.choice))}
                  ?loading=${this.saving}
                  @click=${() => void this.#saveDepartment()}
                  >${t("action.save")}</wt-button
                >
              </wt-form-actions>
            </wt-modal>`
          : nothing
      }
    </div>`;
  }

  private renderChoice(
    sharing: TipSharing,
    choice: TipChoice | null,
    change: (next: TipChoice) => void,
  ) {
    const original = this.editor ? this.editor.department.choice : this.#initialChoice;
    const first = (this.editor?.department ?? sharing.departments[0]!).first;
    const changed = choice && !sameSharing(choice, original);
    const editedDate = first && choice === this.#datedChoice;
    const editSharing = (next: TipChoice) => {
      if (editedDate) this.#datedChoice = next;
      change(!editedDate && original && sameSharing(next, original) ? original : next);
    };
    const from = choice && (changed || editedDate) ? choice.from : sharing.today;
    const disabled = this.saving;
    return html`<div class="tip-fields">
      <div role="radiogroup" aria-label=${t("venue_settings.tip_sharing")}>
        ${renderRadioChoices({
          name: "tipMethod",
          disabled,
          selected: !choice ? "" : choice.method === "own" ? "own" : "shared",
          choices: [
            { value: "own", label: t("venue_settings.tip_own"), hint: "" },
            { value: "shared", label: t("venue_settings.tip_shared"), hint: "" },
          ],
          onChoice: (value) =>
            editSharing({
              method: value === "own" ? "own" : "hours",
              from,
              personIds: choice?.personIds ?? [],
            }),
        })}
        ${
          choice && choice.method !== "own"
            ? html`<div class="tip-method">
                <wt-segmented-control
                  name="shares"
                  label=${t("venue_settings.tip_shares")}
                  ?disabled=${disabled}
                  .value=${choice.method}
                  .options=${[
                    { value: "hours", label: t("venue_settings.tip_hours") },
                    { value: "equal", label: t("venue_settings.tip_equal") },
                  ]}
                  @wt-change=${(e: CustomEvent<{ value: "hours" | "equal" }>) => editSharing({ ...choice, from, method: e.detail.value })}
                ></wt-segmented-control>
              </div>`
            : nothing
        }
      </div>
      ${
        choice
          ? html`
              <wt-combobox
                name="personIds"
                multiple
                required
                search="auto"
                ?disabled=${disabled}
                label=${t("venue_settings.tip_people")}
                placeholder=${t("venue_settings.tip_nobody")}
                searchPlaceholder=${t("categories.combobox_search")}
                noResultsLabel=${t("categories.combobox_no_results")}
                .options=${sharing.people.filter((p) => !p.pending || original?.personIds.includes(p.id)).map((p) => ({ value: p.id, label: p.displayName }))}
                .values=${choice.personIds}
                .error=${this.#feedback.attempted && !choice.personIds.length ? EMPTY_REQUIRED : this.fieldError?.field === "personIds" ? codeMessage(this.fieldError.code) : ""}
                @wt-change=${(e: CustomEvent<{ values: string[] }>) => editSharing({ ...choice, from, personIds: e.detail.values })}
              ></wt-combobox>
              ${
                changed || first
                  ? html`<wt-input
                      name="from"
                      type="date"
                      required
                      ?disabled=${disabled}
                      label=${t("venue_settings.tip_from")}
                      .value=${choice.from}
                      .badInputMessage=${t("attendance_export.invalid_date")}
                      .error=${this.#feedback.attempted && !choice.from ? EMPTY_REQUIRED : this.#feedback.attempted && choice.from > sharing.today ? t("venue_settings.tip_future") : this.fieldError?.field === "from" ? t("attendance_export.invalid_date") : ""}
                      @wt-change=${(e: CustomEvent<{ value: string }>) => {
                        this.#datedChoice = { ...choice, from: e.detail.value };
                        change(this.#datedChoice);
                      }}
                    ></wt-input>`
                  : settingsRows([
                      {
                        label: t("venue_settings.tip_from"),
                        dataTest: "saved-tip-from",
                        value: formatAbsoluteDate(choice.from, currentLocale()),
                      },
                    ])
              }
            `
          : nothing
      }
    </div>`;
  }

  private renderActions() {
    const action = saveActionState(this.#scope);
    const error = this.saveError;
    const message =
      error === "venue_settings.payments_refreshed" ? t(error) : error && codeMessage(error);
    const draft = this.draft!;
    const fields = new Set<string>();
    if (draft.tipsEnabled && this.sharing?.departments.length === 1) {
      if (this.#displayedRateError(draft)) fields.add("tipRates");
      if (this.fieldError && !this.editor) fields.add(this.fieldError.field.split(".")[0]!);
      const choice = draft.choice;
      if (this.#feedback.attempted && choice) {
        if (!choice.personIds.length) fields.add("personIds");
        if (!choice.from || choice.from > this.sharing.today) fields.add("from");
      }
    }
    return html`<wt-form-actions
      .error=${this.#feedback.message({ request: message }, fields, invalidFieldsMessage)}
    >
      <wt-button
        variant=${action.variant}
        ?disabled=${action.unchanged || this.saving || !!this.#rateError(this.draft!) || (this.#feedback.attempted && this.#invalidChoice(this.draft!.choice))}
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
              ${this.draft.tipsEnabled ? html`${this.renderRates(this.draft)}${this.renderTipTiming(this.draft)}` : nothing}
              ${
                this.sharing === null
                  ? html`<div class="sharing">
                      <strong>${t("venue_settings.tip_sharing")}</strong>
                      <p>${t("venue_settings.no_clock_in")}</p>
                    </div>`
                  : this.sharing?.departments.length === 1
                    ? html`<div class="sharing">
                        <strong>${t("venue_settings.tip_sharing")}</strong>
                        ${this.renderChoice(this.sharing, this.draft.choice, (choice) => this.#change({ ...this.draft!, choice }))}
                      </div>`
                    : nothing
              }
              ${this.renderActions()}
              ${this.sharing && this.sharing.departments.length > 1 ? this.renderDepartments(this.sharing) : nothing}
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
