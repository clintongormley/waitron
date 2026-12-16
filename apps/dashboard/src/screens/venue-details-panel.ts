import { FirstListRead } from "../widgets/first-list-read.js";
import type { VenueConnectionFailure } from "./venue-settings-screen.js";
import {
  formatBusinessDate,
  formatVenueZone,
  isUnreachableReadError,
} from "@waitron/dashboard-kit";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing, type TemplateResult, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type AddressChosenDetail,
  type AddressLookupProvider,
  type ComboboxOption,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-address-lookup.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "./business-day-start-editor.js";
import {
  addressPlaceParts,
  areaOfChosenAddress,
  cloudAddressProvider,
  countryNameFor,
  findAdministrativeArea,
  getCountryPack,
} from "@waitron/country-packs";
import { classifySavedTimeZone, formatAbsoluteTime } from "@waitron/shared";
import { venueZoneLabel } from "../venue-zone-label.js";
import { DashboardQueries } from "../api/query-controller.js";
import { readAfterSave } from "../widgets/read-after-save.js";
import { settingsCard, settingsCardStyles, settingsRows } from "../widgets/settings-card.js";
import type { DashboardApi } from "../api/client.js";
import type {
  VenueDetailsModel,
  VenueDetailValues,
  VenueDetailField,
  VenueDetailPatch,
  VenueClockPreview,
  VenueClockView,
} from "../api/venue-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import type { StringKey } from "../i18n/strings.js";
import {
  VENUE_DETAIL_FIELDS,
  venueDetailPatch,
  venueDetailProblems,
} from "./venue-details-form.js";
import "./bank-account-dialog.js";
import "./legal-name-dialog.js";
import "./registered-address-dialog.js";
import { businessCard, businessCardStyles } from "./venue-business-card.js";
import type { TaxpayerField, VenueIdentityChanged } from "./taxpayer-field-dialog.js";

function withTaxpayerField(
  target: VenueDetailsModel,
  source: VenueDetailsModel,
  field: TaxpayerField,
): VenueDetailsModel {
  switch (field) {
    case "legalName":
      return { ...target, issuer: { ...target.issuer, legalName: source.issuer.legalName } };
    case "taxpayerDomicile":
      return { ...target, taxpayerDomicile: source.taxpayerDomicile };
    case "bankAccount":
      return { ...target, bankAccount: source.bankAccount };
  }
}

const LABELS: Record<VenueDetailField, StringKey> = {
  name: "venue_details.name",
  addressLine1: "venue_details.addressLine1",
  addressLine2: "venue_details.addressLine2",
  postalCode: "venue_details.postalCode",
  city: "venue_details.city",
  province: "venue_details.province",
  timeZone: "venue_details.timeZone",
  dayCutover: "venue_details.dayCutover",
};
const PROBLEMS: Record<string, StringKey> = {
  required: "venue_details.required",
  length: "venue_details.length",
  cutover: "venue_details.cutover",
  time_zone: "venue_details.time_zone",
  postcode: "venue_details.postcode_invalid",
  country_unavailable: "venue_details.geography_context",
};
const REASONS: Record<string, StringKey> = {
  sales: "venue_details.sales",
  orders: "venue_details.orders",
  business_day_history: "venue_details.business_day_history",
  geography_context: "venue_details.geography_context",
};
const nameOf = (field: VenueDetailField) => (field === "name" ? "venueName" : field);
// Always the full date, never "Today": the preview says when a future change takes effect.
const clockMoment = (at: string) => formatAbsoluteTime(at, currentLocale(), { timeZone: "UTC" });
// The box's own reading: the browser's time zone rules may differ from the box's.
const boxReading = (day: string, time: string) => clockMoment(`${day}T${time}Z`);
const AUTOCOMPLETE: Partial<Record<VenueDetailField, string>> = {
  addressLine1: "section-venue address-line1",
  addressLine2: "section-venue address-line2",
  postalCode: "section-venue postal-code",
  city: "section-venue address-level2",
};
/** The fields a chosen address fills; the province is never among them, as the server locks it. */
const SEARCH_FILLS: readonly VenueDetailField[] = [
  "addressLine1",
  "addressLine2",
  "postalCode",
  "city",
];

@customElement("dashboard-venue-details-panel")
export class VenueDetailsPanel extends LitElement {
  static override styles = [
    FirstListRead.styles,
    dashboardReadNoticeStyles,
    baseStyles,
    settingsCardStyles,
    businessCardStyles,
    css`
      :host {
        display: grid;
        gap: var(--wt-space-5);
        min-width: 0;
      }
      /* Its dialog opens in the top layer; out of the grid's flow it adds no second gap between cards. */
      dashboard-legal-name-dialog,
      dashboard-registered-address-dialog,
      dashboard-bank-account-dialog {
        display: block;
        position: absolute;
      }
      form {
        display: grid;
        gap: var(--wt-space-3);
      }
      .fields {
        display: grid;
        gap: var(--wt-space-3);
        min-width: 0;
      }
      .fields > .field,
      .fields > .pair {
        max-width: var(--wt-form-max-width);
      }
      .pair {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
        gap: var(--wt-space-3);
      }
      .field {
        min-width: 0;
      }
      .address-line + .address-line {
        margin-block-start: var(--wt-space-1);
      }
      .lock-reason {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        max-width: var(--wt-form-max-width);
      }
      .province-label {
        position: relative;
        padding-inline-end: calc(var(--wt-help-badge-target) / 2 + var(--wt-space-1));
      }
      @media (max-width: 48rem) {
        .pair {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      .warnings {
        padding: var(--wt-space-3);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        max-width: var(--wt-field-max-width);
      }
      .error {
        color: var(--wt-color-danger);
      }
    `,
  ];
  @property({ attribute: false }) section: "business" | "venue" = "venue";
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) lateRefusalFor?: (key: StringKey) => () => void;
  @property({ attribute: false }) readOnly = false;
  @property({ attribute: false }) addressProvider?: AddressLookupProvider;
  @state() private registeredAddressProvider?: AddressLookupProvider;
  #registeredAddressLoad?: Promise<AddressLookupProvider | undefined>;
  @state() private cloudAddressProvider?: AddressLookupProvider;
  @state() private addressAttribution?: string;
  @state() private model?: VenueDetailsModel;
  @state() private draft?: VenueDetailValues;
  @state() private submitting = false;
  @state() private errors: Partial<Record<VenueDetailField, string>> = {};
  readonly #feedback = new FormFeedback(this);
  @state() private actionError = "";
  @property({ attribute: false }) onConnectionFailure?: VenueConnectionFailure;
  @state() private readError: { error: unknown } | null = null;
  @state() private acknowledged = "";
  @state() private clockPreview?: VenueClockPreview;
  @state() private clockError = "";
  /** Why the address search's last chosen address was not copied. */
  @state() private refusedAddress?: "country" | "province";
  #clockKey = "";
  #previewSequence = 0;
  #expected?: VenueDetailValues;
  #generation = 0;
  #retries = new AbortController();
  /** Each read and each save takes the next place when it is sent, a dialog's answer when it
   * arrives; the card shows a value only if its place is later than the one it shows. A dialog's
   * answer is shown for its own field only, and a read or save sent before that answer arrived
   * leaves that field as the answer set it. A business-day answer takes its place when it arrives,
   * since the panel does not see when it was sent, so it leaves every answered field as shown and
   * the read after it brings any later change. */
  #places = 0;
  #shownPlace = 0;
  #answeredPlaces: Partial<Record<TaxpayerField, number>> = {};
  #scope?: DraftScope<VenueDetailValues>;
  #leave?: LeaveCoordinator;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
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
      this.renderRoot.querySelector("dashboard-legal-name-dialog")?.dismiss();
      this.renderRoot.querySelector("dashboard-registered-address-dialog")?.dismiss();
      this.renderRoot.querySelector("dashboard-bank-account-dialog")?.dismiss();
      if (this.#scope && saveActionState(this.#scope).unchanged) this.#cancel();
    });
  }
  override connectedCallback(): void {
    super.connectedCallback();
    this.#generation += 1;
    this.#retries = new AbortController();
    this.#registerDraft();
    void this.#load();
  }
  override disconnectedCallback(): void {
    this.#generation += 1;
    this.#retries.abort();
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#previewSequence += 1;
    this.#clockKey = "";
    this.clockPreview = undefined;
    this.#setReadError(null);
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has("readOnly") && this.readOnly) this.#cancel();
  }
  #setReadError(failure: { error: unknown } | null): void {
    this.readError = failure;
    this.onConnectionFailure?.(isUnreachableReadError(failure?.error), () => this.#load());
  }

  async #load(): Promise<boolean> {
    const generation = this.#generation;
    try {
      await this.#queries.watchSent(
        "getVenueDetails",
        [],
        async (read) => {
          const place = ++this.#places;
          return { place, model: await read() };
        },
        ({ place, model }) => {
          if (generation !== this.#generation) return;
          this.#show(place, model);
          this.#setReadError(null);
          this.#refreshPreview();
        },
        { scope: this.section },
      );
      return true;
    } catch (error) {
      if (generation === this.#generation) this.#setReadError({ error });
      return false;
    }
  }
  /** Call as an answer arrives: a send-time generation would stop the retries after a reconnect. */
  #readAfterAnswer(): void {
    const answeredAt = this.#places;
    const generation = this.#generation;
    void readAfterSave(
      () => this.#load(),
      () => generation === this.#generation && this.#shownPlace <= answeredAt,
      this.#retries.signal,
    );
  }
  #show(place: number, model: VenueDetailsModel): void {
    if (place <= this.#shownPlace) return;
    this.#shownPlace = place;
    const before = this.model;
    let shown = model;
    for (const [field, answered] of Object.entries(this.#answeredPlaces))
      if (before && answered > place)
        shown = withTaxpayerField(shown, before, field as TaxpayerField);
    this.model = shown;
  }
  #showBusinessDayAnswer(model: VenueDetailsModel): void {
    let shown = model;
    if (this.model)
      for (const field of Object.keys(this.#answeredPlaces))
        shown = withTaxpayerField(shown, this.model, field as TaxpayerField);
    this.#show(++this.#places, shown);
  }
  #showAnswer(field: TaxpayerField, model: VenueDetailsModel): void {
    if (!this.model) return;
    this.#answeredPlaces[field] = ++this.#places;
    this.model = withTaxpayerField(this.model, model, field);
  }
  async #loadAddressProvider(): Promise<AddressLookupProvider | undefined> {
    if (this.model?.issuer.country !== "ES") return;
    const api = this.api;
    return cloudAddressProvider(
      (operation) => api.addressLookup(operation),
      () => (currentLocale() === "es-ES" ? "es" : "en"),
    ).catch(() => undefined);
  }
  #openRegisteredAddress(stored: string): void {
    this.renderRoot.querySelector("dashboard-registered-address-dialog")?.show(stored);
    this.registeredAddressProvider = undefined;
    const pending = this.addressProvider ? undefined : this.#loadAddressProvider();
    this.#registeredAddressLoad = pending;
    void pending?.then((provider) => {
      if (this.isConnected && this.#registeredAddressLoad === pending)
        this.registeredAddressProvider = provider;
    });
  }
  #begin(): void {
    if (!this.model || this.readOnly) return;
    this.#expected = { ...this.model.details };
    this.draft = { ...this.model.details };
    this.refusedAddress = undefined;
    this.addressAttribution = undefined;
    this.errors = {};
    this.#feedback.reset();
    this.actionError = "";
    this.acknowledged = "";
    this.#registerDraft();
    this.cloudAddressProvider = undefined;
    if (
      this.addressProvider ||
      SEARCH_FILLS.some((field) => this.model!.policy[field].decision === "refuse")
    )
      return;
    const scope = this.#scope;
    void this.#loadAddressProvider().then((provider) => {
      if (scope && this.#scope === scope) this.cloudAddressProvider = provider;
    });
  }
  #registerDraft(): void {
    if (!this.isConnected || !this.draft || !this.#expected || this.#scope) return;
    const { coordinator, scope } = draftScopeFor<VenueDetailValues>(this, {
      id: this,
      current: () => this.draft!,
      snapshot: (value) => ({ ...value }),
      equal: (a, b) => Object.keys(venueDetailPatch(a, b)).length === 0,
      restore: (value) => {
        this.#cancelAddressSearch();
        this.addressAttribution = undefined;
        this.draft = value;
        this.errors = {};
        this.actionError = "";
        this.#feedback.reset();
        this.acknowledged = "";
        this.#refreshPreview();
      },
    });
    this.#leave = coordinator;
    this.#scope = scope;
    scope.commit(this.#expected);
  }
  #requestCancel(): void {
    if (this.submitting || !this.isConnected) return;
    const scope = this.#scope;
    if (!scope || !this.#leave) {
      this.#cancel();
      return;
    }
    void this.#leave.request({
      scopes: [this],
      reason: "cancel",
      proceed: () => {
        if (this.isConnected && this.#scope === scope) this.#cancel();
      },
    });
  }
  #cancel(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.draft = undefined;
    this.#expected = undefined;
    this.refusedAddress = undefined;
    this.errors = {};
    this.actionError = "";
    this.#feedback.reset();
    this.acknowledged = "";
    this.#previewSequence += 1;
    this.#clockKey = "";
    this.clockPreview = undefined;
    this.clockError = "";
  }
  #patch() {
    return this.#expected && this.draft ? venueDetailPatch(this.#expected, this.draft) : {};
  }
  #problems(patch = this.#patch()): ReturnType<typeof venueDetailProblems> {
    return venueDetailProblems(patch, this.model?.issuer.country);
  }
  #clockChanges(patch: VenueDetailPatch): boolean {
    return patch.timeZone !== undefined || patch.dayCutover !== undefined;
  }
  #reviewRequired(patch: VenueDetailPatch): boolean {
    return patch.province !== undefined || this.#clockChanges(patch);
  }
  #previewKey(): string {
    const patch = this.#patch();
    if (
      !this.model ||
      !this.draft ||
      !this.#clockChanges(patch) ||
      Object.keys(this.#problems(patch)).length > 0
    )
      return "";
    return JSON.stringify([
      this.model.details.timeZone,
      this.model.details.dayCutover,
      patch.timeZone ?? this.model.details.timeZone,
      patch.dayCutover ?? this.model.details.dayCutover.slice(0, 5),
    ]);
  }
  #previewReady(): boolean {
    return !this.#previewKey() || (!!this.clockPreview && this.#clockKey === this.#previewKey());
  }
  #refreshPreview(force = false): void {
    const key = this.#previewKey();
    if (!force && key === this.#clockKey) return;
    this.#clockKey = key;
    this.clockPreview = undefined;
    this.clockError = "";
    this.acknowledged = "";
    const sequence = ++this.#previewSequence;
    if (!key) return;
    const patch = this.#patch();
    void this.api
      .getVenueClockPreview({
        timeZone: patch.timeZone ?? this.model!.details.timeZone,
        dayCutover: patch.dayCutover ?? this.model!.details.dayCutover.slice(0, 5),
      })
      .then((preview) => {
        if (sequence !== this.#previewSequence) return;
        this.clockPreview = preview;
      })
      .catch((error: unknown) => {
        if (sequence === this.#previewSequence) this.clockError = codeMessage(codeOf(error));
      });
  }
  #clockView(clock: VenueClockView | null, proposed: boolean): TemplateResult {
    return html`<div data-test=${proposed ? "clock-proposed" : "clock-current"}>
      <strong
        >${t(proposed ? "venue_details.proposed_clock" : "venue_details.current_clock")}</strong
      >
      ${
        clock
          ? html`<dl>
                <dt>${t("venue_details.timeZone")}</dt>
                <dd>${venueZoneLabel(this.model!.issuer.country, clock.timeZone)}</dd>
                <dt>${t("venue_details.dayCutover")}</dt>
                <dd>${clock.dayCutover}</dd>
                <dt>${t("venue_details.local_time")}</dt>
                <dd>${boxReading(clock.civilDate, clock.timeOfDay)}</dd>
                <dt>${t("venue_details.business_day")}</dt>
                <dd>${formatBusinessDate(clock.businessDay)}</dd>
              </dl>
              <p>${t("venue_details.transitions")}</p>
              ${
                clock.transitions.length
                  ? clock.transitions.map(
                      (change) =>
                        html`<dl>
                          <dt>${t("venue_details.resolved_cutover")}</dt>
                          <dd>${boxReading(change.civilDate, change.boundaryTime)}</dd>
                        </dl>`,
                    )
                  : html`<p>${t("venue_details.no_transitions")}</p>`
              }`
          : html`<p>${t("venue_details.clock_unavailable")}</p>`
      }
    </div>`;
  }
  #utcTransitions(clock: VenueClockView | null, heading: StringKey) {
    if (!clock?.transitions.length) return nothing;
    return html`<strong>${t(heading)}</strong> ${clock.transitions.map(
        (change) =>
          html`<dl>
            <dt>${t("venue_details.clock_change")}</dt>
            <dd>${clockMoment(change.at)}</dd>
            <dt>${t("venue_details.resolved_cutover")}</dt>
            <dd>${clockMoment(change.boundaryAt)}</dd>
          </dl>`,
      )}`;
  }
  #renderClockPreview(): TemplateResult | typeof nothing {
    if (!this.#previewKey()) return nothing;
    const preview = this.clockPreview;
    if (!preview)
      return html`<div>
        ${
          this.clockError
            ? html`<p role="alert" class="error" data-test="clock-error">${this.clockError}</p>
                <wt-button data-test="preview-retry" @click=${() => this.#refreshPreview(true)}
                  >${t("venue_details.retry_preview")}</wt-button
                >`
            : this.#previewRead.render("clock-preview-loading")
        }
      </div>`;
    const { archive, cloud } = preview.backupDeadlines;
    return html`<div data-test="clock-preview">
      ${this.#clockView(preview.current, false)}${this.#clockView(preview.proposed, true)}
      <p>${t("venue_details.cutover_mapping")}</p>
      <wt-disclosure heading=${t("venue_details.times_in_utc")}>
        <p>${t("venue_details.preview_at")} ${clockMoment(preview.at)}</p>
        ${this.#utcTransitions(preview.current, "venue_details.current_clock")}
        ${this.#utcTransitions(preview.proposed, "venue_details.proposed_clock")}
        <dl>
          <dt>${t("venue_details.archive_deadline")}</dt>
          <dd>${archive ? clockMoment(archive) : t("venue_details.no_deadline")}</dd>
          <dt>${t("venue_details.cloud_deadline")}</dt>
          <dd>${cloud ? clockMoment(cloud) : t("venue_details.no_deadline")}</dd>
        </dl>
      </wt-disclosure>
    </div>`;
  }
  #needsAcknowledgement(patch: VenueDetailPatch): boolean {
    return (
      this.#reviewRequired(patch) &&
      (!this.#previewReady() || this.acknowledged !== JSON.stringify(patch))
    );
  }
  async #acknowledge(patch: VenueDetailPatch, current: () => boolean): Promise<void> {
    if (!current() || !this.#previewReady()) return;
    this.acknowledged = JSON.stringify(patch);
    await this.updateComplete;
    if (current()) this.renderRoot.querySelector<HTMLElement>("[data-test=save]")?.focus();
  }
  #change(field: VenueDetailField, event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    if (SEARCH_FILLS.includes(field)) {
      if (field !== "addressLine1") this.#cancelAddressSearch();
      this.addressAttribution = undefined;
    }
    this.#apply({ [field]: event.detail.value });
  }
  /** So an address still on its way cannot overwrite what the person typed or restored. */
  #cancelAddressSearch(): void {
    this.renderRoot.querySelector("wt-address-lookup")?.cancelSearch();
  }
  #addressChosen(event: CustomEvent<AddressChosenDetail>): void {
    event.stopPropagation();
    if (!this.draft || !this.model || this.readOnly || this.submitting) return;
    const address = event.detail.address;
    const country = this.model.issuer.country;
    const pack = getCountryPack(country);
    const chosen = pack && areaOfChosenAddress(pack, address);
    const current = pack && findAdministrativeArea(pack, this.draft.province ?? "");
    if (address.countryCode !== country) this.refusedAddress = "country";
    else if (chosen && chosen.code !== current?.code) this.refusedAddress = "province";
    else {
      this.refusedAddress = undefined;
      this.addressAttribution = address.attribution;
      const [addressLine1 = "", ...rest] = address.lines;
      this.#apply({
        addressLine1,
        // The venue's own line 2 (a unit, a floor) stays unless the address brings one.
        ...(rest.length > 0 ? { addressLine2: rest.join(", ") } : {}),
        postalCode: address.postalCode,
        city: address.locality,
      });
    }
  }
  #apply(values: Partial<Record<VenueDetailField, string>>): void {
    if (!this.draft || this.readOnly || this.submitting) return;
    const previousPatch = JSON.stringify(this.#patch());
    this.draft = { ...this.draft, ...values };
    this.#scope?.changed();
    if (JSON.stringify(this.#patch()) !== previousPatch) this.acknowledged = "";
    const next = this.#problems();
    const errors = { ...this.errors };
    for (const field of Object.keys(values) as VenueDetailField[]) delete errors[field];
    if (this.#feedback.attempted) {
      for (const key of VENUE_DETAIL_FIELDS) {
        if (next[key]) errors[key] = t(PROBLEMS[next[key]]!);
      }
    }
    this.errors = errors;
    this.#refreshPreview();
  }
  async #save(): Promise<void> {
    if (this.submitting || this.readOnly || !this.draft || !this.#expected) return;
    if (saveActionState(this.#scope).unchanged) return;
    const patch = this.#patch();
    const problems = this.#problems(patch);
    this.#feedback.press();
    if (Object.keys(problems).length > 0) {
      this.errors = Object.fromEntries(
        Object.entries(problems).map(([field, problem]) => [field, t(PROBLEMS[problem]!)]),
      );
      this.actionError = "";
      await this.#feedback.focus(this.renderRoot);
      return;
    }
    if (this.#needsAcknowledgement(patch)) return;
    const place = ++this.#places;
    const draft = this.draft;
    this.submitting = true;
    this.errors = {};
    this.actionError = "";
    try {
      const result = await this.api.patchVenueDetails({ changes: patch, expected: this.#expected });
      this.#show(place, result.model);
      if (draft === this.draft) this.#cancel();
      this.api.liveData?.invalidate([{ type: "settings.venue" }]);
    } catch (error) {
      if (draft !== this.draft) return;
      const code = codeOf(error);
      const params =
        typeof error === "object" && error !== null
          ? (error as { params?: Record<string, unknown> }).params
          : undefined;
      const field = params?.field;
      const message =
        code === "venue.detail_changed"
          ? t("venue_details.changed")
          : code === "venue.detail_locked"
            ? t(REASONS[String(params?.reason)] ?? "venue_details.read_only")
            : code === "venue.detail_invalid"
              ? t(PROBLEMS[String(params?.reason)] ?? "venue_details.invalid")
              : code === "venue.detail_read_only"
                ? t("venue_details.read_only")
                : codeMessage(code);
      this.#feedback.newRefusal();
      if (
        typeof field === "string" &&
        VENUE_DETAIL_FIELDS.includes(field as VenueDetailField) &&
        this.shadowRoot!.querySelector(`[name="${nameOf(field as VenueDetailField)}"]`)
      ) {
        this.errors = { [field]: message };
        this.submitting = false;
        await this.#feedback.focus(this.renderRoot);
      } else this.actionError = message;
      return;
    } finally {
      this.submitting = false;
    }
    if (this.isConnected) this.#readAfterAnswer();
  }
  #lockReason(field: VenueDetailField): TemplateResult | typeof nothing {
    const policy = this.model!.policy[field];
    if (policy.decision !== "refuse" || (field === "province" && this.#isLockedRow(field)))
      return nothing;
    return html`<p class="lock-reason" id=${`reason-${field}`} data-test=${`reason-${field}`}>
      ${policy.reasons.flatMap((reason) => (REASONS[reason] ? [t(REASONS[reason]!)] : [])).join(" ")}
    </p>`;
  }
  #address(details: VenueDetailValues): TemplateResult[] {
    const { addressLine1, addressLine2, postalCode, city, province } = details;
    const place = addressPlaceParts(
      { postalCode: postalCode ?? "", city: city ?? "", province: province ?? "" },
      getCountryPack(this.model!.issuer.country),
    );
    const lines: TemplateResult[] = [];
    if (addressLine1)
      lines.push(
        html`<div class="address-line" data-test="saved-addressLine1">${addressLine1}</div>`,
      );
    if (addressLine2) lines.push(html`<div class="address-line">${addressLine2}</div>`);
    for (const line of place) lines.push(html`<div class="address-line">${line}</div>`);
    return lines.length ? lines : [html`<div>${t("venue_details.unset")}</div>`];
  }
  #timeZoneChoice(value: string) {
    const { issuer, timeZones } = this.model!;
    const options = timeZones.map<ComboboxOption>((zone) => ({
      value: zone,
      label: venueZoneLabel(issuer.country, zone),
    }));
    const listedZone = (value: string) => {
      const saved = classifySavedTimeZone(value);
      if (saved.kind !== "valid") return undefined;
      return timeZones.find((id) => {
        const zone = classifySavedTimeZone(id);
        return zone.kind === "valid" && zone.timeZone === saved.timeZone;
      });
    };
    const selected = listedZone(value);
    const current = this.#expected!.timeZone;
    const listedCurrent = value === current ? selected : listedZone(current);
    if (listedCurrent === undefined)
      options.unshift({
        value: current,
        label: fill("venue_details.time_zone_current", { zone: formatVenueZone(current) }),
        disabled: value === current,
      });
    return { value: selected ?? value, options };
  }
  #field(field: VenueDetailField): TemplateResult {
    const expected = this.#expected;
    const generation = this.#generation;
    const change = (event: CustomEvent<{ value: string }>) => {
      if (this.isConnected && expected === this.#expected && generation === this.#generation)
        this.#change(field, event);
    };
    const value = this.draft![field] ?? "";
    const reason = this.#lockReason(field);
    const label = t(LABELS[field]);
    if (this.#isLockedRow(field))
      return html`<div>
        ${settingsRows([
          {
            label:
              field === "province"
                ? html`<span class="province-label"
                    >${label}<wt-help-tooltip
                      mode="help-mode"
                      aria-label=${fill("help.badge_label", { part: label })}
                      guide-href=${guideHref("venue.address")}
                      guide-label=${t("help.guide_link")}
                      >${t("venue_details.province_help")}</wt-help-tooltip
                    ></span
                  >`
                : label,
            value:
              (field === "timeZone" ? formatVenueZone(value) : value) || t("venue_details.unset"),
            dataTest: `locked-${field}`,
            describedBy: reason === nothing ? undefined : `reason-${field}`,
          },
        ])}${reason}
      </div>`;
    const required =
      field !== "addressLine2" &&
      (this.#expected![field] !== null || this.#patch()[field] !== undefined);
    if (field === "addressLine1")
      return html`<div class="field">${this.#street(value, required, change)} ${reason}</div>`;
    if (field === "timeZone") {
      const choice = this.#timeZoneChoice(value);
      return html`<div class="field">
        <wt-combobox
          name="timeZone"
          label=${t(LABELS[field])}
          search="auto"
          preserve-order
          .value=${choice.value}
          .options=${choice.options}
          ?required=${required}
          ?disabled=${this.submitting}
          .error=${this.errors[field] ?? ""}
          @wt-change=${change}
        ></wt-combobox>
        ${reason}
      </div>`;
    }
    return html`<div class="field">
      ${
        field === "province"
          ? html`<wt-combobox
              name="province"
              label=${t(LABELS[field])}
              .value=${value}
              .options=${this.model!.provinces.map((province) => ({ value: province.name, label: province.name }))}
              ?required=${required}
              ?disabled=${this.submitting}
              .error=${this.errors[field] ?? ""}
              @wt-change=${change}
            ></wt-combobox>`
          : html`<wt-input
              name=${nameOf(field)}
              autocomplete=${AUTOCOMPLETE[field] ?? nothing}
              label=${t(LABELS[field])}
              .value=${value}
              ?required=${required}
              ?disabled=${this.submitting}
              .error=${this.errors[field] ?? ""}
              @wt-change=${change}
            ></wt-input>`
      }
      ${reason}
    </div>`;
  }
  #isLockedRow(field: VenueDetailField): boolean {
    return this.model!.policy[field].decision === "refuse" && this.#patch()[field] === undefined;
  }
  #street(
    value: string,
    required: boolean,
    change: (event: CustomEvent<{ value: string }>) => void,
  ): TemplateResult {
    const model = this.model!;
    const locked = SEARCH_FILLS.some((field) => model.policy[field].decision === "refuse");
    return html`<wt-address-lookup
      name="addressLine1"
      autocomplete=${AUTOCOMPLETE.addressLine1}
      label=${t(LABELS.addressLine1)}
      .value=${value}
      ?required=${required}
      .error=${this.errors.addressLine1 ?? ""}
      .appliedAttribution=${this.addressAttribution}
      .provider=${locked ? undefined : (this.addressProvider ?? this.cloudAddressProvider)}
      country-code=${model.issuer.country}
      .ignoredSearchWords=${getCountryPack(model.issuer.country)?.addressSearchIgnoredWords}
      @wt-change=${change}
      unavailable-label=${t("venue_details.address_lookup.unavailable")}
      .message=${
        this.refusedAddress === "country"
          ? fill("venue_details.address_lookup.other_country", {
              country: countryNameFor(model.issuer.country, currentLocale()),
            })
          : this.refusedAddress === "province"
            ? t("venue_details.address_lookup.other_province")
            : ""
      }
      ?disabled=${this.submitting}
      @wt-address-chosen=${(event: CustomEvent<AddressChosenDetail>) => this.#addressChosen(event)}
    ></wt-address-lookup>`;
  }
  #fields(): TemplateResult {
    const pair = !this.#isLockedRow("postalCode") && !this.#isLockedRow("city");
    const field = (name: VenueDetailField) => this.#field(name);
    return html`<div class="fields">
      ${field("name")} ${field("addressLine1")} ${field("addressLine2")}
      ${
        pair
          ? html`<div class="pair">${field("postalCode")} ${field("city")}</div>`
          : html`${field("postalCode")} ${field("city")}`
      }
      ${field("province")} ${field("timeZone")}
    </div>`;
  }
  readonly #firstRead = new FirstListRead(this, () => !this.model && !this.readError, {
    reflectWaiting: true,
  });
  readonly #previewRead = new FirstListRead(
    this,
    () => !this.clockPreview && !this.clockError && this.#previewKey() !== "",
  );
  override render(): TemplateResult {
    const model = this.model;
    const expected = this.#expected;
    const generation = this.#generation;
    const current = () =>
      this.isConnected && expected === this.#expected && generation === this.#generation;
    const changeBusiness = (open: (shown: VenueDetailsModel) => void) => () => {
      if (current() && this.model) open(this.model);
    };
    const saveAction = saveActionState(this.#scope);
    const patch = this.#patch();
    const invalid = Object.keys(this.#problems(patch)).length > 0;
    const showWarnings = Object.keys(this.errors).length === 0;
    const needsAcknowledgement = !invalid && this.#needsAcknowledgement(patch);
    const identityChanged =
      (field: TaxpayerField) => (event: CustomEvent<VenueIdentityChanged>) => {
        if (generation === this.#generation) {
          this.#showAnswer(field, event.detail.model);
          this.#readAfterAnswer();
        }
      };
    const identityStale = () => {
      if (generation === this.#generation) this.#readAfterAnswer();
    };
    const formError = this.#feedback.message(
      { request: this.actionError, ...this.errors },
      new Set(Object.keys(this.errors)),
      invalidFieldsMessage,
    );
    return html`${
      this.readError &&
      !formError &&
      !(this.onConnectionFailure && isUnreachableReadError(this.readError.error))
        ? dashboardReadNotice(this.readError.error, () => this.#load())
        : nothing
    }
    ${
      !model
        ? this.readError
          ? nothing
          : this.#firstRead.render()
        : this.section === "business"
          ? html` ${businessCard(
                model,
                this.readOnly
                  ? undefined
                  : {
                      legalName: changeBusiness((shown) =>
                        this.renderRoot
                          .querySelector("dashboard-legal-name-dialog")
                          ?.show(shown.issuer.legalName),
                      ),
                      registeredAddress: changeBusiness((shown) =>
                        this.#openRegisteredAddress(shown.taxpayerDomicile ?? ""),
                      ),
                      bankAccount: changeBusiness((shown) =>
                        this.renderRoot.querySelector("dashboard-bank-account-dialog")?.show({
                          iban: shown.bankAccount?.iban ?? "",
                          bankName: shown.bankAccount?.bankName ?? "",
                        }),
                      ),
                    },
              )}
              <dashboard-legal-name-dialog
                .api=${this.api}
                .lateRefusalFor=${this.lateRefusalFor}
                @venue-identity-changed=${identityChanged("legalName")}
                @venue-identity-stale=${identityStale}
              ></dashboard-legal-name-dialog>
              <dashboard-registered-address-dialog
                .api=${this.api}
                .addressProvider=${this.addressProvider ?? this.registeredAddressProvider}
                .countryCode=${model.issuer.country}
                .venueAddress=${model.details}
                .lateRefusalFor=${this.lateRefusalFor}
                @venue-identity-changed=${identityChanged("taxpayerDomicile")}
                @venue-identity-stale=${identityStale}
              ></dashboard-registered-address-dialog>
              <dashboard-bank-account-dialog
                .api=${this.api}
                .lateRefusalFor=${this.lateRefusalFor}
                @venue-identity-changed=${identityChanged("bankAccount")}
                @venue-identity-stale=${identityStale}
              ></dashboard-bank-account-dialog>`
          : html`
              ${settingsCard({
                id: "venue-card",
                heading: t("venue_settings.card.venue"),
                editing: Boolean(this.draft && !this.readOnly),
                action:
                  this.draft || this.readOnly
                    ? nothing
                    : html`<wt-button
                        data-test="edit"
                        @click=${() => {
                          if (current()) this.#begin();
                        }}
                        >${t("action.edit")}</wt-button
                      >`,
                body:
                  this.draft && !this.readOnly
                    ? html`<form
                        @submit=${(event: Event) => {
                          event.preventDefault();
                          if (current()) void this.#save();
                        }}
                        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
                      >
                        ${this.#fields()}
                        ${
                          showWarnings && this.#reviewRequired(patch)
                            ? html`<div class="warnings" data-test="warnings">
                                <strong>${t("venue_details.review")}</strong>
                                ${this.#clockChanges(patch) ? html`<p>${t("venue_details.clock_warning")}</p>` : nothing}
                                ${this.#renderClockPreview()}
                                ${
                                  !invalid && this.acknowledged !== JSON.stringify(patch)
                                    ? html`<wt-button
                                        data-test="acknowledge"
                                        ?disabled=${this.submitting || !this.#previewReady()}
                                        @click=${() => void this.#acknowledge(patch, current)}
                                        >${t("venue_details.acknowledge")}</wt-button
                                      >`
                                    : nothing
                                }
                              </div>`
                            : nothing
                        }
                        <wt-form-actions .error=${formError}>
                          <wt-button
                            slot="cancel"
                            data-test="cancel"
                            ?disabled=${this.submitting}
                            @click=${() => {
                              if (current()) this.#requestCancel();
                            }}
                            >${t("action.cancel")}</wt-button
                          >
                          <wt-button
                            data-test="save"
                            variant=${saveAction.variant}
                            ?disabled=${
                              saveAction.unchanged ||
                              this.submitting ||
                              needsAcknowledgement ||
                              (this.#feedback.attempted && invalid)
                            }
                            @click=${() => {
                              if (current()) void this.#save();
                            }}
                            >${t("action.save")}</wt-button
                          >
                        </wt-form-actions>
                      </form>`
                    : settingsRows([
                        {
                          label: t(LABELS.name),
                          value: model.details.name,
                          dataTest: "saved-name",
                        },
                        {
                          label: t("venue_details.address"),
                          value: this.#address(model.details),
                          dataTest: "address",
                        },
                        {
                          label: t(LABELS.timeZone),
                          value: formatVenueZone(model.details.timeZone),
                          dataTest: "saved-timeZone",
                        },
                      ]),
              })}
              <dashboard-business-day-start-editor
                .api=${this.api}
                .model=${model.businessDayClock}
                .readOnly=${this.readOnly}
                @saved=${(event: CustomEvent<VenueDetailsModel>) => {
                  event.stopPropagation();
                  this.#showBusinessDayAnswer(event.detail);
                  this.#readAfterAnswer();
                }}
              ></dashboard-business-day-start-editor>
            `
    }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-details-panel": VenueDetailsPanel;
  }
}
