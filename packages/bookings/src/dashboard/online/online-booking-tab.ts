import "@waitron/ui/src/components/wt-switch.js";
import { css, html, LitElement, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  codeMessage,
  codeOf,
  currentLocale,
  isUnreachableReadError,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import { baseStyles, draftScopeFor, saveActionState, type DraftScope } from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import {
  calendarViewPath,
  keepPainterOrigin,
} from "@waitron/venue-service/dashboard/opening-hours-paths";
import type { OnlineBookingSettings } from "../../online/settings.js";
import type { readProfileList } from "../../online/profiles.js";
import { t } from "../strings.js";
import { bookingPageCard } from "./booking-page-card.js";
import { opensCard } from "./opens-card.js";
import { profileList, profileListStyles } from "./profile-list.js";
import { seasonWarnings } from "./season-warnings.js";
import { timeLimitsCard } from "./time-limits-card.js";

type View = { revision: number; doc: OnlineBookingSettings };
type Hours = {
  businessDayClock: Parameters<typeof opensCard>[2];
  seasons: Parameters<typeof seasonWarnings>[0];
};
type Profiles = Awaited<ReturnType<typeof readProfileList>>;
type Draft = {
  doc: OnlineBookingSettings;
  opening: Parameters<typeof opensCard>[5];
  limits: Parameters<typeof timeLimitsCard>[3];
};

@customElement("online-booking-tab")
export class OnlineBookingTab extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    profileListStyles,
    css`
      :host {
        display: grid;
        gap: var(--wt-space-4);
      }
      wt-number-stepper {
        display: grid;
        --wt-stepper-field-width: 100%;
      }
      wt-disclosure > * + * {
        margin-block-start: var(--wt-space-3);
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property() departmentId = "";
  @property() language = "";
  @property({ attribute: false }) bookingUrl?: (language: string) => Promise<string | undefined>;
  @property() publicUrl?: string;
  @property({ type: Boolean }) readOnly = false;
  @state() private draft?: Draft;
  @state() private failure?: unknown;
  @property({ attribute: false }) hasPhone!: () => Promise<boolean>;
  @property({ attribute: false }) confirmOff?: (
    open: boolean,
    title: string,
    close: () => void,
    save: () => void,
    off: boolean,
    description: string,
  ) => unknown;
  @state() private confirming = false;
  @state() private saving = false;
  @state() private error = "";
  private scope?: DraftScope<Draft>;
  private hours!: Hours;
  private profiles!: Profiles["profiles"];
  private view!: View;
  private generation = 0;
  private get base() {
    return "/management-api/bookings/departments/" + encodeURIComponent(this.departmentId);
  }
  override connectedCallback() {
    super.connectedCallback();
    void this.load();
  }
  override disconnectedCallback() {
    super.disconnectedCallback();
    this.generation++;
    this.scope?.dispose();
    this.scope = undefined;
    this.draft = undefined;
  }
  private async load() {
    const generation = ++this.generation;
    this.failure = undefined;
    void this.bookingUrl?.(this.language)
      .catch(() => undefined)
      .then((url) => {
        if (generation === this.generation) this.publicUrl = url;
      });
    try {
      const [view, { profiles }, hours] = await Promise.all([
        this.request<View>(this.base + "/settings", "GET"),
        this.request<Profiles>(this.base + "/profiles", "GET"),
        this.request<Hours>("/management-api/venue-service/opening-hours", "GET", undefined, {
          passive: true,
        }),
      ]);
      if (generation !== this.generation) return;
      this.hours = hours;
      this.profiles = profiles;
      this.view = view;
      this.draft = { doc: view.doc, opening: {}, limits: {} };
      if (!this.readOnly)
        this.scope = draftScopeFor<Draft>(this, {
          id: this,
          current: () => this.draft!,
          snapshot: (d) => d,
          equal: (a, b) =>
            JSON.stringify(a.doc) === JSON.stringify(b.doc) &&
            [a, b].every(
              (d) =>
                Object.entries(d.opening ?? {}).every(
                  ([key, value]) => String(Reflect.get(d.doc.opens, key)) === value,
                ) && Object.values(d.limits ?? {}).every((value) => /^\d+$/.test(value)),
            ),
          restore: (d) => {
            this.draft = d;
            this.error = "";
          },
        }).scope;
    } catch (error) {
      if (generation === this.generation) this.failure = error;
    }
  }
  private edit(change: Partial<OnlineBookingSettings>, fields: Partial<Draft> = {}) {
    if (!this.scope || this.saving) return;
    this.draft = { ...this.draft!, ...fields, doc: { ...this.draft!.doc, ...change } };
    this.error = "";
    this.scope.changed();
  }
  protected override updated() {
    if (!this.readOnly)
      this.dispatchEvent(
        new CustomEvent("footer-change", { detail: {}, bubbles: true, composed: true }),
      );
  }
  private get invalid() {
    return (
      [...this.renderRoot.querySelectorAll("wt-number-stepper")].some(
        (s) =>
          !/^\d+$/.test(s.value) ||
          Number(s.value) < s.min ||
          (s.max !== null && Number(s.value) > s.max),
      ) || this.renderRoot.querySelector("wt-input")?.value === ""
    );
  }
  private async save(confirmed = false) {
    const scope = this.scope;
    if (!scope?.isDirty() || this.saving || this.invalid) return;
    const doc = { ...this.draft!.doc };
    if (!confirmed && this.view.doc.enabled && !doc.enabled) {
      this.confirming = true;
      return;
    }
    delete doc.address;
    this.saving = true;
    try {
      if (doc.enabled && !this.view.doc.enabled) {
        const phone = await this.hasPhone();
        if (scope !== this.scope) return;
        if (!phone) {
          this.error = t("booking.no_phone");
          return;
        }
      }
      const saved = await this.request<View>(this.base + "/settings", "PUT", {
        doc,
        expectedRevision: this.view.revision,
      });
      if (scope !== this.scope) return;
      this.view = saved;
      this.draft = { doc: saved.doc, opening: {}, limits: {} };
      scope.commit(this.draft);
    } catch (error) {
      if (scope === this.scope) this.error = codeMessage(codeOf(error));
    } finally {
      this.saving = false;
    }
  }
  renderFooter() {
    if (!this.scope || this.readOnly) return nothing;
    const action = saveActionState(this.scope);
    return html`<wt-form-actions .error=${this.error}>
      <wt-button
        slot="cancel"
        variant="secondary"
        ?disabled=${this.saving}
        @click=${() => {
          this.draft = { doc: this.view.doc, opening: {}, limits: {} };
          this.error = "";
          this.scope?.changed();
        }}
        >${t("action.cancel")}</wt-button
      >
      <wt-button
        data-test="save"
        variant=${action.variant}
        ?loading=${this.saving}
        ?disabled=${this.saving || action.unchanged || this.invalid}
        @click=${() => void this.save()}
        >${t("action.save")}</wt-button
      >
    </wt-form-actions>`;
  }
  protected override render() {
    if (this.failure)
      return firstReadNotice(
        isUnreachableReadError(this.failure)
          ? "unreachable"
          : { failed: codeMessage(codeOf(this.failure)) },
        readStateCopy(currentLocale()),
        () => void this.load(),
        true,
      );
    if (!this.draft) return nothing;
    const { doc, opening, limits } = this.draft;
    const { businessDayClock: clock, seasons } = this.hours;
    const now = new Date();
    const disabled = this.readOnly || this.saving;
    const painted = this.profiles.flatMap((p) => p.painted?.seasons ?? []);
    const paint = (season?: string) =>
      keepPainterOrigin(
        new URL(
          calendarViewPath("online", {
            ...(season ? { season } : {}),
            department: this.departmentId,
          }),
          location.href,
        ),
        new URL(location.href),
      ).href;
    const url =
      this.publicUrl && doc.address
        ? this.publicUrl + "/" + encodeURIComponent(doc.address)
        : this.publicUrl;
    return html`<wt-switch
        label=${t("booking.enable")}
        .checked=${doc.enabled}
        ?disabled=${disabled}
        @wt-change=${({ detail }: CustomEvent<{ checked: boolean }>) => this.edit({ enabled: detail.checked })}
      ></wt-switch>
      ${this.confirmOff?.(
        this.confirming,
        t("booking.turn_off"),
        () => (this.confirming = false),
        () => void this.save(true),
        true,
        t("booking.keep_existing"),
      )}
      ${seasonWarnings(seasons, painted, doc.opens, now, clock, paint)}
      ${profileList(this.departmentId, this.profiles, this.readOnly, paint(), !!painted.length)}
      ${opensCard(doc.opens, now, clock, disabled, (opens, opening) => this.edit({ opens }, { opening }), opening)}
      ${timeLimitsCard(doc, disabled, (name, value) => this.edit({ [name]: Number(value) }, { limits: { ...limits, [name]: value } }), limits)}
      ${bookingPageCard(doc.message[this.language] ?? "", url, disabled, (value) => this.edit({ message: { ...doc.message, [this.language]: value } }))}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "online-booking-tab": OnlineBookingTab;
  }
}
