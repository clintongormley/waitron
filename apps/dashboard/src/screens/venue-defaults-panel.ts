import { FirstListRead } from "../widgets/first-list-read.js";
import type { VenueConnectionFailure } from "./venue-settings-screen.js";
import { isUnreachableReadError } from "@waitron/dashboard-kit";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { QueryController } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { VenueDefaults } from "../api/venue-api.js";
import { dashboardQuery } from "../api/live-queries.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { vatRateText } from "../i18n/domain.js";
import { t } from "../i18n/t.js";
import { readAfterSave } from "../widgets/read-after-save.js";
import { settingsCard, settingsCardStyles, settingsRows } from "../widgets/settings-card.js";

type Draft = Pick<VenueDefaults, "defaultTakeawayVatRate">;

@customElement("dashboard-venue-defaults-panel")
export class VenueDefaultsPanel extends LitElement {
  static override styles = [
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    baseStyles,
    settingsCardStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      :host([hidden]) {
        display: none;
      }
      p {
        margin: var(--wt-space-3) 0 0;
      }
      .error {
        color: var(--wt-color-danger);
      }
      form {
        display: grid;
        gap: var(--wt-space-3);
      }
      form > wt-combobox {
        max-width: var(--wt-form-max-width);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) readOnly = false;
  @state() private model?: VenueDefaults;
  @property({ attribute: false }) onConnectionFailure?: VenueConnectionFailure;
  @state() private readError: { error: unknown } | null = null;
  @state() private draft?: Draft;
  @state() private rateError = "";
  @state() private actionError = "";
  @state() private submitting = false;
  #expected?: Draft;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  #generation = 0;
  #retries = new AbortController();
  /** Each read and each save answer takes the next place when it begins (an answer when it
   * arrives); the card shows a value only if its place is later than the one it shows. */
  #places = 0;
  #shownPlace = 0;
  #loadedBefore = false;
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.#setReadError({ error });
    },
    () => {
      this.#setReadError(null);
    },
  );
  constructor() {
    super();
    this.addEventListener("venue-settings-hidden", () => {
      if (this.#scope && saveActionState(this.#scope).unchanged) this.#cancel();
    });
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.#generation++;
    this.#retries = new AbortController();
    this.#registerDraft();
    void this.#load();
  }
  override disconnectedCallback(): void {
    this.#generation++;
    this.#retries.abort();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#setReadError(null);
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("readOnly") && this.readOnly) this.#cancel();
  }
  get #sharedConnection(): boolean {
    return this.onConnectionFailure !== undefined && isUnreachableReadError(this.readError?.error);
  }
  override updated(): void {
    this.hidden = this.model?.takeawayVat === false && (!this.readError || this.#sharedConnection);
  }
  #begin(): void {
    const model = this.model;
    if (!model?.takeawayVat || this.readOnly) return;
    this.#expected = { defaultTakeawayVatRate: model.defaultTakeawayVatRate };
    this.draft = this.#expected;
    this.rateError = "";
    this.actionError = "";
    this.#registerDraft();
  }
  #registerDraft(): void {
    if (!this.isConnected || !this.draft || !this.#expected || this.#scope) return;
    const { coordinator, scope } = draftScopeFor<Draft>(this, {
      id: this,
      current: () => this.draft!,
      snapshot: (value) => ({ ...value }),
      equal: (a, b) => a.defaultTakeawayVatRate === b.defaultTakeawayVatRate,
      restore: () => this.#cancel(),
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit(this.#expected);
  }
  #cancel(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.draft = undefined;
    this.#expected = undefined;
    this.rateError = "";
    this.actionError = "";
  }
  #requestCancel(): void {
    if (this.submitting) return;
    const scope = this.#scope;
    if (!scope || !this.#leave) {
      this.#cancel();
      return;
    }
    void this.#leave.request({
      scopes: [this],
      reason: "cancel",
      proceed: () => {
        if (this.#scope === scope) this.#cancel();
      },
    });
  }
  #adopt(model: VenueDefaults): void {
    if (!this.draft || !this.#scope) return;
    if (!model.takeawayVat) {
      this.#cancel();
      return;
    }
    if (!saveActionState(this.#scope).unchanged) return;
    if (this.#expected?.defaultTakeawayVatRate === model.defaultTakeawayVatRate) return;
    const expected = { defaultTakeawayVatRate: model.defaultTakeawayVatRate };
    this.#expected = expected;
    this.draft = expected;
    this.#scope.commit(expected);
  }
  #change(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (!this.draft || this.submitting) return;
    this.draft = { defaultTakeawayVatRate: event.detail.value };
    this.rateError = "";
    this.actionError = "";
    this.#scope?.changed();
  }
  async #save(): Promise<void> {
    if (this.submitting || !this.draft || !this.#expected) return;
    if (saveActionState(this.#scope).unchanged) return;
    const draft = this.draft;
    this.submitting = true;
    this.rateError = "";
    this.actionError = "";
    try {
      const answer = await this.api.putVenueDefaults(draft);
      this.#shownPlace = ++this.#places;
      this.model = answer;
      if (draft === this.draft) this.#cancel();
      else this.#adopt(answer);
      const answeredAt = this.#places;
      const generation = this.#generation;
      if (this.isConnected)
        void readAfterSave(
          () => this.#reread(),
          () => generation === this.#generation && this.#shownPlace <= answeredAt,
          this.#retries.signal,
        );
    } catch (error) {
      if (draft !== this.draft) return;
      const code = codeOf(error);
      const params = (error as { params?: { field?: unknown; count?: unknown } } | null)?.params;
      const field = params?.field;
      if (code === "product.invalid" && field === "defaultTakeawayVatRate")
        this.rateError = t("menu_settings.takeaway_invalid");
      else this.actionError = codeMessage(code);
      this.submitting = false;
      if (this.rateError) {
        await this.updateComplete;
        await focusFirstInvalid(this.shadowRoot!.querySelector("form")!);
      }
    } finally {
      this.submitting = false;
    }
  }
  #show(place: number, value: VenueDefaults): void {
    if (place <= this.#shownPlace) return;
    this.#shownPlace = place;
    this.model = value;
    this.#setReadError(null);
    this.#adopt(value);
  }
  async #reread(): Promise<boolean> {
    const generation = this.#generation;
    const place = ++this.#places;
    try {
      const value = await (this.api.background ?? this.api).getVenueDefaults();
      if (generation === this.#generation) this.#show(place, value);
      return true;
    } catch (error) {
      if (generation === this.#generation && place > this.#shownPlace)
        this.#setReadError({ error });
      return false;
    }
  }
  #form(model: VenueDefaults) {
    const draft = this.draft!;
    const takeawayRates = [...new Set([...model.vatRates, model.defaultTakeawayVatRate])];
    const saveAction = saveActionState(this.#scope);
    return html`<form
      @submit=${(event: Event) => {
        event.preventDefault();
        void this.#save();
      }}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
    >
      <wt-combobox
        name="defaultTakeawayVatRate"
        label=${t("menu_settings.default_takeaway_vat")}
        required
        search="never"
        .options=${takeawayRates.map((value) => ({ value, label: vatRateText(value) }))}
        .value=${draft.defaultTakeawayVatRate}
        .error=${this.rateError}
        ?disabled=${this.submitting}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change(event)}
      ></wt-combobox>
      <wt-form-actions .error=${this.actionError}>
        <wt-button
          slot="cancel"
          data-test="cancel"
          ?disabled=${this.submitting}
          @click=${() => this.#requestCancel()}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="save"
          variant=${saveAction.variant}
          ?loading=${this.submitting}
          ?disabled=${saveAction.unchanged || this.submitting}
          @click=${() => void this.#save()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </form>`;
  }
  #setReadError(failure: { error: unknown } | null): void {
    this.readError = failure;
    this.onConnectionFailure?.(isUnreachableReadError(failure?.error), () => this.#load());
  }

  async #load(): Promise<void> {
    const generation = this.#generation;
    const query = dashboardQuery(
      this.#loadedBefore ? (this.api.background ?? this.api) : this.api,
      "getVenueDefaults",
      [],
    );
    this.#loadedBefore = true;
    await this.#queries
      .watch(
        "getVenueDefaults",
        {
          ...query,
          key: `${query.key}:venue-defaults-panel`,
          read: async () => {
            const place = ++this.#places;
            return { place, value: await query.read() };
          },
        },
        ({ place, value }) => {
          if (generation === this.#generation) this.#show(place, value);
        },
      )
      .catch(() => {});
  }
  readonly #firstRead = new FirstListRead(this, () => !this.model && !this.readError, {
    reflectWaiting: true,
  });
  override render() {
    const model = this.model;
    const editing = Boolean(this.draft);
    return html`${
      this.readError
        ? this.#sharedConnection
          ? nothing
          : dashboardReadNotice(this.readError.error, () => this.#load())
        : !model
          ? this.#firstRead.render()
          : nothing
    }
    ${
      model?.takeawayVat
        ? settingsCard({
            id: "defaults-card",
            heading: t("venue_settings.card.defaults"),
            editing,
            action:
              editing || this.readOnly
                ? nothing
                : html`<wt-button data-test="edit" @click=${() => this.#begin()}
                    >${t("action.edit")}</wt-button
                  >`,
            body: editing
              ? this.#form(model)
              : html`${settingsRows([
                    {
                      label: t("menu_settings.default_takeaway_vat"),
                      value: vatRateText(model.defaultTakeawayVatRate),
                      dataTest: "saved-defaultTakeawayVatRate",
                    },
                  ])}
                  <p class="settings-note">${t("venue_settings.takeaway_vat_note")}</p>`,
          })
        : nothing
    }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-defaults-panel": VenueDefaultsPanel;
  }
}
