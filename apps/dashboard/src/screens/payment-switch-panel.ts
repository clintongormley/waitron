import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { html, LitElement, nothing } from "lit";
import { property, state } from "lit/decorators.js";
import { draftScopeFor, saveActionState, type DraftScope } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import type { DashboardApi } from "../api/client.js";
import type { PaymentSettingsEdit, PaymentSettingsView } from "../api/payments-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { switchHintStyles, switchWithHint } from "../widgets/switch-hint.js";

type Field = "tipsEnabled" | "testProviders";

export const paymentSwitchStyles = [switchHintStyles, dashboardReadNoticeStyles];

/** A Prepare box alone may switch test accounts on, so a value read elsewhere is sent off. */
function asRead(view: PaymentSettingsView): Omit<PaymentSettingsEdit, "revision"> {
  return {
    tipsEnabled: view.tipsEnabled,
    testProviders: view.testProvidersAvailable && view.testProviders,
  };
}

/**
 * One payment-settings switch with its own Save. The route saves both switches at once, so the
 * save sends the other switch as `asRead` gives it, under the revision read.
 */
export abstract class PaymentSwitchPanel extends LitElement {
  protected abstract readonly field: Field;
  /** Said when a save is refused because the settings changed after they were read. */
  protected abstract readonly conflictKey: StringKey;
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) onConnectionFailure?: (
    failed: boolean,
    retry: () => Promise<void>,
  ) => void;
  @state() protected draft?: boolean;
  @state() protected latest?: PaymentSettingsView;
  @state() private saving = false;
  @state() protected readError: { error: unknown } | null = null;
  @state() private saveError = "";
  #read!: PaymentSettingsView;
  #scope?: DraftScope<boolean>;
  #generation = 0;
  #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.#setReadError({ error });
    },
  );

  override connectedCallback(): void {
    super.connectedCallback();
    this.#watch();
  }

  #watch(): Promise<void> {
    return this.#queries
      .watch("getPaymentSettings", [], (view) => this.#received(view))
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
    this.saveError = "";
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
    this.draft = asRead(view)[this.field];
    if (this.#scope === undefined) {
      const { scope } = draftScopeFor<boolean>(this, {
        id: this,
        current: () => this.draft!,
        snapshot: (draft) => draft,
        equal: (a, b) => a === b,
        restore: (draft) => {
          this.draft = draft;
          this.saveError = "";
        },
      });
      this.#scope = scope;
    }
    this.#scope.commit(this.draft);
  }

  #change(event: CustomEvent<{ checked: boolean }>): void {
    if (this.draft === undefined || this.saving) return;
    this.draft = event.detail.checked;
    this.saveError = "";
    this.#scope?.changed();
    if (!this.#scope?.isDirty() && this.latest) this.#resetDraft(this.latest);
  }

  async #save(): Promise<void> {
    const draft = this.draft;
    if (draft === undefined || this.saving || saveActionState(this.#scope).unchanged) return;
    this.saving = true;
    this.saveError = "";
    const generation = this.#generation;
    try {
      const saved = await this.api.savePaymentSettings({
        ...asRead(this.#read),
        [this.field]: draft,
        revision: this.#read.revision,
      });
      if (generation !== this.#generation) return;
      this.#received(saved);
      this.#resetDraft(this.latest!);
      this.api.liveData?.invalidate([{ type: "settings.payments" }]);
    } catch (error) {
      if (generation !== this.#generation) return;
      this.saveError = codeOf(error);
      if (this.saveError === "settings.out_of_date") {
        try {
          const view = await this.api.getPaymentSettings();
          if (generation !== this.#generation) return;
          this.#received(view);
          this.#resetDraft(this.latest!);
          this.draft = asRead({ ...view, [this.field]: draft })[this.field];
          this.#scope?.changed();
          this.saveError = this.conflictKey;
        } catch (refreshError) {
          if (generation === this.#generation) this.saveError = codeOf(refreshError);
        }
      }
    } finally {
      if (generation === this.#generation) this.saving = false;
    }
  }

  protected get dirty(): boolean {
    return this.#scope?.isDirty() ?? false;
  }

  /** Nothing unless the latest read failed: then what failed, and a control that reads again. */
  protected renderReadError() {
    return this.readError &&
      !(this.onConnectionFailure && isUnreachableReadError(this.readError.error))
      ? html`<div data-test="read-error">
          ${dashboardReadNotice(this.readError.error, () => this.#watch())}
        </div>`
      : nothing;
  }

  protected renderSwitch(label: string, hint: string) {
    return switchWithHint(
      html`<wt-switch
        name=${this.field}
        label=${label}
        description=${hint}
        .checked=${this.draft!}
        ?disabled=${this.saving}
        @wt-change=${(event: CustomEvent<{ checked: boolean }>) => this.#change(event)}
      ></wt-switch>`,
      hint,
    );
  }

  protected renderActions() {
    const action = saveActionState(this.#scope);
    const error = this.saveError;
    const message = error === this.conflictKey ? t(this.conflictKey) : error && codeMessage(error);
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
}
