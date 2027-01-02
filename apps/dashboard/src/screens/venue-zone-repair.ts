import { FirstListRead } from "../widgets/first-list-read.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { formatBusinessDate, formatVenueZone } from "@waitron/dashboard-kit";
import { formatAbsoluteTime } from "@waitron/shared";
import {
  fitButtonRow,
  settingsCardStyles,
  settingsRows,
  baseStyles,
  pageTitleStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { DashboardApi } from "../api/client.js";
import type { TradingAdmissionView, ZoneRepairView } from "../api/venue-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { guideHref } from "../help-guide.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";

export function zoneRepairActions(canConfigure: boolean, logout: () => void) {
  return html`${
      !canConfigure
        ? html`<p data-test="zone-sign-in-explanation">${t("zone_repair.sign_in_explanation")}</p>`
        : nothing
    }
    <div class="button-row" ${fitButtonRow()}>
      <wt-button data-exit data-test="zone-logout" variant="secondary" @click=${logout}
        >${t("action.logout")}</wt-button
      >
      ${
        !canConfigure
          ? html`<wt-button data-test="zone-sign-in" @click=${logout}
              >${t("zone_repair.sign_in")}</wt-button
            >`
          : nothing
      }
    </div>`;
}

@customElement("dashboard-venue-zone-repair")
export class VenueZoneRepair extends LitElement {
  static override styles = [
    FirstListRead.styles,
    baseStyles,
    pageTitleStyles,
    dashboardReadNoticeStyles,
    settingsCardStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        max-width: var(--wt-form-max-width);
      }
      .settings-card {
        display: grid;
        gap: var(--wt-space-3);
      }
      a {
        color: var(--wt-color-primary-text);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ type: Boolean }) canConfigure = false;
  @property({ attribute: false }) admission: TradingAdmissionView = { state: "unchecked" };
  @property() sessionKey = "";
  @property({ attribute: false }) reload: () => void = () => location.reload();
  @state() private view?: ZoneRepairView;
  @state() private busy = false;
  @state() private loading = false;
  @state() private complete = false;
  @state() private ready = false;
  @state() private uncertain = false;
  @state() private loadError: { error: unknown } | null = null;
  @state() private actionError = "";
  #generation = 0;
  #read = 0;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override willUpdate(changed: PropertyValues): void {
    if (
      changed.has("api") ||
      changed.has("canConfigure") ||
      changed.has("sessionKey") ||
      (changed.has("admission") &&
        (changed.get("admission") as TradingAdmissionView | undefined)?.state !==
          this.admission.state)
    ) {
      this.#generation++;
      this.#read++;
      this.view = undefined;
      this.busy = false;
      this.uncertain = false;
      this.actionError = "";
      this.loadError = null;
      this.ready = false;
      this.complete = this.admission.state === "restart_required";
      if (this.#readable) void this.#loadStatus();
    }
  }
  override connectedCallback(): void {
    super.connectedCallback();
    // The first update starts the first read.
    if (this.hasUpdated && this.#readable) {
      this.busy = false;
      this.uncertain = this.view !== undefined;
      void this.#loadStatus();
    }
  }
  override disconnectedCallback(): void {
    this.#generation++;
    this.#read++;
    super.disconnectedCallback();
  }
  get #readable(): boolean {
    return this.canConfigure && !this.complete && this.admission.state !== "unchecked";
  }
  #active(generation: number): boolean {
    return this.isConnected && generation === this.#generation && this.canConfigure;
  }
  #acceptSaved(ready = false): void {
    this.ready ||= ready;
    this.complete = true;
    this.uncertain = false;
  }
  async #loadStatus(): Promise<void> {
    const generation = this.#generation,
      read = ++this.#read;
    this.loading = true;
    this.loadError = null;
    try {
      let view: ZoneRepairView;
      try {
        view = await this.api.getVenueZoneRepair();
      } catch (error) {
        if ((error as { status?: number } | null)?.status === 404) {
          const session = await this.api.getMe();
          if (!this.#active(generation) || read !== this.#read) return;
          const state = session.tradingAdmission?.state;
          if (state === "ready" || state === "restart_required") {
            this.#acceptSaved(state === "ready");
            return;
          }
        }
        throw error;
      }
      if (!this.#active(generation) || read !== this.#read) return;
      this.view = view;
      this.uncertain = false;
      this.loading = false;
      if (
        !view.eligible ||
        view.category === "valid" ||
        view.admission.state === "restart_required"
      )
        this.#acceptSaved(view.admission.state === "ready");
    } catch (error) {
      if (this.#active(generation) && read === this.#read) this.loadError = { error };
    } finally {
      if (this.#active(generation) && read === this.#read) this.loading = false;
    }
  }
  async #confirm(): Promise<void> {
    const timeZone = this.view?.suggestion;
    if (!timeZone || !this.view?.preview || !this.canConfigure || this.complete || this.#blocked)
      return;
    const generation = this.#generation;
    this.busy = true;
    this.actionError = "";
    try {
      await this.api.confirmVenueZone({
        timeZone,
        expectedClockRevision: this.view.clockRevision,
        confirmed: true,
      });
      if (!this.#active(generation)) return;
      this.#read++;
      this.#acceptSaved();
      await this.#loadStatus();
    } catch (error) {
      if (!this.#active(generation)) return;
      const code = codeOf(error);
      this.actionError = codeMessage(code);
      if (
        code === "connection.failed" ||
        code === "connection.timed_out" ||
        code === "server.internal" ||
        code === "venue.time_zone_repair_not_needed" ||
        code === "venue.business_day_changed"
      ) {
        this.uncertain = true;
        await this.#loadStatus();
      }
    } finally {
      if (this.#active(generation)) this.busy = false;
    }
  }
  readonly #firstRead = new FirstListRead(this, () => this.loading && !this.view);
  get #blocked(): boolean {
    return this.busy || this.loading || this.uncertain;
  }
  #repair() {
    const { suggestion, preview } = this.view!;
    if (!suggestion || !preview)
      return this.loadError
        ? nothing
        : dashboardReadNotice(
            undefined,
            () => this.#loadStatus(),
            t("zone_repair.preview_load_failed"),
          );
    return html`<div class="settings-card">
      ${settingsRows([
        {
          label: t("zone_repair.zone"),
          value: formatVenueZone(suggestion),
          dataTest: "zone",
        },
        {
          label: t("zone_repair.local_time"),
          // The box's own reading: the browser's time zone rules may differ from the box's.
          value: formatAbsoluteTime(`${preview.civilDate}T${preview.timeOfDay}Z`, currentLocale(), {
            timeZone: "UTC",
          }),
          dataTest: "local-time",
        },
        {
          label: t("venue_settings.card.business_day"),
          value: formatBusinessDate(preview.businessDay),
          dataTest: "business-day",
        },
        {
          label: t("venue_details.dayCutover"),
          value: preview.dayCutover,
          dataTest: "business-day-start",
        },
      ])}
      <wt-form-actions error=${this.actionError}>
        <wt-button
          data-test="confirm"
          variant="primary"
          ?disabled=${this.#blocked}
          @click=${() => void this.#confirm()}
          >${t("zone_repair.confirm")}</wt-button
        >
      </wt-form-actions>
    </div>`;
  }
  override render() {
    return html`<h1>${t("zone_repair.heading")}</h1>
      ${!this.complete && this.admission.state !== "unchecked" ? html`<p>${t("zone_repair.explanation")}</p>` : nothing}
      ${
        this.complete
          ? html`<p role="status" data-test="restart">
                ${t(this.ready ? "zone_repair.ready" : "venue.time_zone_restart")}
              </p>
              <wt-button variant="secondary" data-test="reload" @click=${() => this.reload()}
                >${t("zone_repair.reload")}</wt-button
              >`
          : nothing
      }
      ${this.admission.state === "unchecked" ? html`<p role="status">${t("venue.time_zone_wait")}</p>` : nothing}
      ${this.loadError ? html`<div data-test="load-error">${dashboardReadNotice(this.loadError.error, this.canConfigure ? () => this.#loadStatus() : undefined, t("zone_repair.load_failed"))}</div>` : nothing}
      ${!this.loadError && this.uncertain && this.canConfigure ? html`<wt-button data-test="retry-status" variant="secondary" ?disabled=${this.loading} @click=${() => void this.#loadStatus()}>${t("zone_repair.check_status")}</wt-button>` : nothing}
      ${this.loading && !this.view ? this.#firstRead.render("zone-status-loading") : nothing}
      ${this.canConfigure && this.view?.eligible && !this.complete ? this.#repair() : nothing}
      ${this.canConfigure ? html`<p><a href=${guideHref("venue.time-zone")}>${t("zone_repair.guide")}</a></p>` : nothing}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-zone-repair": VenueZoneRepair;
  }
}
