import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  QueryController,
  isUnreachableReadError,
  type VenueConnectionFailure,
} from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import type { HoursApi, MonthCloseSettings } from "../api/hours.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { settingsCard, settingsCardStyles, settingsRows } from "../widgets/settings-card.js";

const validCloseGrace = (value: string) => /^(?:[0-9]|10)$/.test(value);

@customElement("dashboard-venue-staff-hours-panel")
export class VenueStaffHoursPanel extends LitElement {
  static override styles = [
    baseStyles,
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    settingsCardStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      :host([hidden]) {
        display: none;
      }
      .close-grace {
        display: grid;
        gap: var(--wt-space-3);
      }
      wt-number-stepper {
        max-width: var(--wt-form-max-width);
      }
    `,
  ];
  @property({ attribute: false }) api!: HoursApi;
  @property({ attribute: false }) onConnectionFailure?: VenueConnectionFailure;
  @state() private model?: MonthCloseSettings | null;
  @state() private readError: unknown;
  @state() private draft?: string;
  @state() private actionError = "";
  @state() private saving = false;
  readonly #feedback = new FormFeedback(this);
  #scope?: DraftScope<string>;
  #leave?: LeaveCoordinator;
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => this.#failure(error),
    () => this.#failure(undefined),
  );
  readonly #firstRead = new FirstListRead(this, () => this.model === undefined && !this.readError, {
    reflectWaiting: true,
  });
  constructor() {
    super();
    this.addEventListener("venue-settings-hidden", () => {
      if (this.#scope && saveActionState(this.#scope).unchanged) this.#cancel();
    });
  }
  override connectedCallback() {
    super.connectedCallback();
    void this.#load();
  }
  override disconnectedCallback() {
    this.#cancel();
    this.#failure(undefined);
    super.disconnectedCallback();
  }
  #failure(error: unknown) {
    this.readError = error;
    this.onConnectionFailure?.(isUnreachableReadError(error), () => this.#load());
  }
  #load() {
    return this.#queries
      .watch("month-close", this.api.monthCloseQuery(), (model) => {
        this.model = model;
        if (!model) this.#cancel();
        else if (this.#scope && saveActionState(this.#scope).unchanged) {
          this.draft = String(model.graceDays);
          this.#scope.commit(this.draft);
        }
      })
      .catch(() => {});
  }
  get #sharedFailure() {
    return this.onConnectionFailure !== undefined && isUnreachableReadError(this.readError);
  }
  override updated() {
    this.hidden = this.model === null && (!this.readError || this.#sharedFailure);
  }
  #begin() {
    if (!this.model || this.#scope) return;
    this.draft = String(this.model.graceDays);
    const { scope, coordinator } = draftScopeFor<string>(this, {
      id: this,
      current: () => this.draft!,
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: () => this.#cancel(),
    });
    this.#scope = scope;
    this.#leave = coordinator;
  }
  #cancel() {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.draft = undefined;
    this.#feedback.reset();
    this.actionError = "";
    this.saving = false;
  }
  async #save() {
    const scope = this.#scope;
    const draft = this.draft;
    if (!scope || this.saving || draft === undefined || saveActionState(scope).unchanged) return;
    this.#feedback.press();
    if (!validCloseGrace(draft)) {
      await this.#feedback.focus(this.renderRoot.querySelector(".close-grace")!);
      return;
    }
    this.saving = true;
    this.actionError = "";
    const graceDays = Number(draft);
    try {
      await this.api.saveCloseGraceDays(graceDays);
    } catch (error) {
      if (this.#scope === scope) {
        this.saving = false;
        this.actionError = codeMessage(codeOf(error));
      }
      return;
    }
    if (this.#scope !== scope || !this.model) return;
    this.model = { ...this.model, graceDays };
    scope.commit(draft);
    this.#cancel();
    await this.#load();
  }
  #form(grace: string) {
    const check = grace ? this.#feedback.checksNumber("days") : this.#feedback.attempted;
    const error =
      !check || validCloseGrace(grace)
        ? ""
        : grace
          ? t("hours.close_grace_invalid")
          : EMPTY_REQUIRED;
    const action = saveActionState(this.#scope);
    return html`<div
      class="close-grace"
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-save-close-grace]"))}
    >
      <wt-number-stepper
        name="closeGraceDays"
        min="0"
        max="10"
        unit=${t(grace === "1" ? "hours.close_grace_one" : "hours.close_grace_unit")}
        .decreaseLabel=${(label: string) => fill("action.decrease", { label })}
        .increaseLabel=${(label: string) => fill("action.increase", { label })}
        required
        .label=${t("hours.close_grace")}
        .value=${grace}
        @focusout=${() => this.#feedback.leaveNumber("days")}
        .error=${error}
        .disabled=${this.saving}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          this.#feedback.editNumber("days");
          this.draft = event.detail.value;
          this.actionError = "";
          this.#scope?.changed();
        }}
      ></wt-number-stepper>
      ${this.#holidayNote()}
      <wt-form-actions .error=${this.actionError}>
        <wt-button
          slot="cancel"
          .disabled=${this.saving}
          @click=${() => void this.#leave?.request({ scopes: [this], reason: "cancel", proceed: () => this.#cancel() })}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-save-close-grace
          variant=${action.variant}
          .disabled=${this.saving || action.unchanged || !!error}
          .loading=${this.saving}
          @click=${() => void this.#save()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </div>`;
  }
  #holidayNote() {
    return this.model?.holidayCoverageComplete
      ? nothing
      : html`<p class="settings-note">${t("hours.close_holiday_coverage")}</p>`;
  }
  override render() {
    const model = this.model;
    const editing = this.draft !== undefined;
    return html`${this.readError ? (this.#sharedFailure ? nothing : dashboardReadNotice(this.readError, () => this.#load())) : model === undefined ? this.#firstRead.render() : nothing}
    ${
      model
        ? settingsCard({
            id: "staff-hours-card",
            heading: t("hours.staff_hours"),
            editing,
            action: editing
              ? nothing
              : html`<wt-button data-test="edit" @click=${() => this.#begin()}
                  >${t("action.edit")}</wt-button
                >`,
            body: html`${
              this.draft !== undefined
                ? this.#form(this.draft)
                : settingsRows([
                    {
                      label: t("hours.close_grace"),
                      value: `${model.graceDays} ${t(model.graceDays === 1 ? "hours.close_grace_one" : "hours.close_grace_unit")}`,
                      dataTest: "saved-close-grace",
                    },
                  ])
            }
            ${editing ? nothing : this.#holidayNote()}`,
          })
        : nothing
    }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-staff-hours-panel": VenueStaffHoursPanel;
  }
}
