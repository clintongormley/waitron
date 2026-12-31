import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import "@waitron/ui/src/components/wt-modal.js";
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
import "./booking-profile-screen.js";
import { bookingProfilePath, bookingTabPath } from "./booking-profile-path.js";
import {
  DialogEntryHistory,
  ListRefusalActions,
  UrlStateController,
  navigationGuardFor,
  FormFeedback,
  submitOnEnter,
  baseStyles,
  draftScopeFor,
  saveActionState,
  type DraftScope,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-form-actions.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { OnlineBookingSettings } from "../../online/booking-settings.js";
import type { BookingProfile } from "../../online/profile.js";
import type { PaintedWhere } from "../../online/booking-settings.js";
import { t } from "../strings.js";
import { bookingPageCard } from "./booking-page-card.js";
import { opensCard } from "./opens-card.js";
import { profileList, profileListStyles } from "./profile-list.js";
import { seasonWarnings } from "./season-warnings.js";
import { timeLimitsCard } from "./time-limits-card.js";

type View = { revision: number; doc: OnlineBookingSettings };
type Hours = {
  departments: readonly {
    id: string;
    zones: readonly { id: string; name: string }[];
    periods: readonly { name: string; colour: string }[];
  }[];
  businessDayClock: Parameters<typeof opensCard>[2];
  seasons: Parameters<typeof seasonWarnings>[0];
};
type Profiles = {
  mostGuests: number;
  profiles: (BookingProfile & { painted: PaintedWhere | null })[];
};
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
    FirstListRead.styles,
    ListRefusalActions.styles,
    profileListStyles,
    css`
      :host {
        max-inline-size: var(--wt-form-max-width);
        display: grid;
        gap: var(--wt-space-4);
      }
      .limits,
      .date-pair {
        display: grid;
        gap: var(--wt-space-3);
      }
      .date-pair {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
      @media (min-width: 720px) {
        wt-disclosure > wt-number-stepper {
          width: calc((100% - var(--wt-space-3)) / 2);
        }
        .limits {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      .opening-preview {
        font-size: var(--wt-font-size-sm);
        color: var(--wt-color-text-muted);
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
  @property() staleMessage = "";
  @property() departmentId = "";
  @property() language = "";
  @property({ attribute: false }) bookingUrl?: (language: string) => Promise<string | undefined>;
  @property() publicUrl?: string;
  @property({ type: Boolean }) readOnly = false;
  @state() private draft?: Draft;
  @state() private failure?: unknown;
  private readonly firstRead = new FirstListRead(this, () => !this.draft && !this.failure, {
    locale: currentLocale,
  });
  @property({ attribute: false }) ensurePhone!: (phone?: string) => Promise<boolean>;
  @property({ attribute: false }) phoneError!: (phone: string) => string;
  @state() private phone?: string;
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
  private list!: Profiles;
  @state() private address = "";
  private readonly url = new UrlStateController(
    this,
    () => {
      const next = new URL(navigationGuardFor(window)?.href ?? location.href).pathname;
      if (!next.startsWith("/venue-operations/")) return;
      const returning = this.editing && next === bookingTabPath(this.departmentId);
      this.address = next;
      if (returning) void this.focusOpener();
    },
    {
      basePath: "",
      primary: "dashboard",
      children: {
        "venue-operations": { department: "department", view: "view", profile: "profile" },
      },
    },
  );
  private readonly edits = new DialogEntryHistory(this.url, "profile");
  private readonly additions = this.addHistory();
  private addHistory() {
    const tabPath = () => bookingTabPath(this.departmentId);
    return new DialogEntryHistory(
      new UrlStateController(this, () => undefined, {
        get basePath() {
          return tabPath();
        },
        primary: "action",
        children: {},
      }),
      "action",
    );
  }
  private reloadOnReturn = false;
  private opener?: { id: string | undefined; menu: boolean };
  private openProfile = (id: string | undefined, menu: boolean) => {
    this.opener = { id, menu };
    this.missing = false;
    if (id === undefined) void this.additions.push("new");
    else void this.edits.push(id);
  };
  private async focusOpener() {
    if (this.reloadOnReturn) {
      this.reloadOnReturn = false;
      await this.load();
    }
    await this.updateComplete;
    const { id, menu } = this.opener ?? {};
    const link = [...this.renderRoot.querySelectorAll<HTMLAnchorElement>(".profiles li > a")].find(
      (a) => a.pathname === bookingProfilePath(this.departmentId, id),
    );
    const target = menu ? link?.parentElement?.querySelector("wt-row-actions") : link;
    (target ?? this.renderRoot.querySelector<HTMLElement>(".profiles wt-button"))?.focus();
  }
  @state() private missing = false;
  private readonly refusal = new ListRefusalActions(this, ".profiles", () => {
    this.missing = false;
  });
  private get editing() {
    return this.address.startsWith(bookingTabPath(this.departmentId) + "/");
  }
  private get selectedProfile() {
    return this.list.profiles.find(
      (p) => bookingProfilePath(this.departmentId, p.id) === this.address,
    );
  }
  private profileEditor() {
    const profile = this.selectedProfile;
    if (!profile && (this.address !== bookingProfilePath(this.departmentId) || this.readOnly))
      return nothing;
    const department = this.hours.departments.find((d) => d.id === this.departmentId);
    return html`<booking-profile-screen
      .departmentId=${this.departmentId}
      .request=${this.request}
      .profile=${profile ?? null}
      .zones=${department?.zones ?? []}
      .capacity=${this.list.mostGuests}
      .colourUsers=${[...this.list.profiles.filter((p) => p !== profile), ...(department?.periods ?? [])]}
      .disabled=${this.readOnly}
      @profile-close=${(event: CustomEvent<boolean>) => this.closeProfile(event.detail)}
    ></booking-profile-screen>`;
  }
  private closeProfile(reload: boolean) {
    this.reloadOnReturn = reload;
    const id = this.url.read("profile");
    if (id !== null) void this.edits.close(id);
    else if (this.additions.owns("new")) void this.additions.close("new");
    else void this.url.write({}, true);
  }
  private view!: View;
  private generation = 0;
  private readonly feedback = new FormFeedback(this);
  @state() private checkedPhone = false;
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
      const [view, list, hours] = await Promise.all([
        this.request<View>(this.base + "/settings", "GET"),
        this.request<Profiles>(this.base + "/profiles", "GET"),
        this.request<Hours>("/management-api/venue-service/opening-hours", "GET", undefined, {
          passive: true,
        }),
      ]);
      if (generation !== this.generation) return;
      this.hours = hours;
      this.list = list;
      this.view = view;
      this.draft = { doc: view.doc, opening: {}, limits: {} };
      if (!this.readOnly)
        this.scope = draftScopeFor<Draft>(this, {
          id: this,
          current: () => this.draft!,
          snapshot: (d) => d,
          equal: (a, b) =>
            JSON.stringify({ ...a.doc, message: undefined }) ===
              JSON.stringify({ ...b.doc, message: undefined }) &&
            a.doc.message[this.language] === b.doc.message[this.language] &&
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
    if (this.draft && this.editing && !this.selectedProfile && this.address === location.pathname) {
      const adding = this.address === bookingProfilePath(this.departmentId);
      if (!adding || this.readOnly) {
        this.missing = !adding;
        void this.url.write({ profile: null }, true);
      }
    }
    if (!this.readOnly)
      this.dispatchEvent(
        new CustomEvent("footer-change", { detail: {}, bubbles: true, composed: true }),
      );
  }
  private get invalid() {
    return [...this.renderRoot.querySelectorAll("wt-disclosure")].some((card) => card.hasError);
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
        const ready = await this.ensurePhone(this.phone?.trim());
        if (scope !== this.scope) return;
        if (!ready) {
          this.checkedPhone = false;
          this.phone = "";
          return;
        }
      }
      this.phone = undefined;
      const saved = await this.request<View>(this.base + "/settings", "PUT", {
        doc,
        expectedRevision: this.view.revision,
      });
      if (scope !== this.scope) return;
      this.feedback.reset();
      this.view = saved;
      this.draft = { doc: saved.doc, opening: {}, limits: {} };
      scope.commit(this.draft);
    } catch (error) {
      if (scope !== this.scope) return;
      if (codeOf(error) === "settings.out_of_date") {
        try {
          const fresh = await this.request<View>(this.base + "/settings", "GET");
          if (scope !== this.scope) return;
          const previous = this.view.doc;
          const merged = { ...fresh.doc };
          for (const key of [
            "enabled",
            "opens",
            "lastBookingMinutes",
            "lastChangeMinutes",
            "lateMinutes",
          ] as const) {
            if (JSON.stringify(previous[key]) !== JSON.stringify(doc[key]))
              Object.assign(merged, { [key]: doc[key] });
          }
          if (previous.message[this.language] !== doc.message[this.language])
            merged.message = this.message(fresh.doc.message, doc.message[this.language] ?? "");
          const limits = { ...this.draft!.limits };
          for (const key of ["lastBookingMinutes", "lastChangeMinutes", "lateMinutes"] as const)
            if (previous[key] === doc[key]) delete limits[key];
          this.view = fresh;
          this.draft = { doc: merged, opening: {}, limits };
          scope.commit({ doc: fresh.doc, opening: {}, limits: {} });
          scope.changed();
          this.error = this.staleMessage;
          return;
        } catch (failure) {
          if (scope === this.scope) this.error = codeMessage(codeOf(failure));
          return;
        }
      }
      this.error = codeMessage(codeOf(error));
    } finally {
      this.saving = false;
    }
  }
  private message(original: Record<string, string>, value: string) {
    const message = { ...original };
    if (value) message[this.language] = value;
    else delete message[this.language];
    return message;
  }
  private phonePrompt() {
    if (this.phone === undefined) return nothing;
    const value = this.phone.trim();
    const error = value ? this.phoneError(value) : "";
    const cancel = () => {
      this.phone = undefined;
      this.error = "";
    };
    return html`<wt-modal open size="compact" heading=${t("booking.no_phone")} @wt-close=${cancel}>
      <wt-input
        autofocus
        required
        type="tel"
        label=${t("booking.contact_phone")}
        .value=${this.phone}
        .error=${this.checkedPhone ? error : ""}
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector("wt-modal[open] wt-button:not([slot])"))}
        ?disabled=${this.saving}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          this.phone = e.detail.value;
          this.error = "";
        }}
      ></wt-input>
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button slot="cancel" variant="secondary" ?disabled=${this.saving} @click=${cancel}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          ?disabled=${!value || this.saving}
          ?loading=${this.saving}
          @click=${() => {
            this.checkedPhone = true;
            if (!error) void this.save();
          }}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions></wt-modal
    >`;
  }
  renderFooter() {
    if (!this.scope || this.readOnly || this.editing) return nothing;
    const action = saveActionState(this.scope);
    return html`<wt-form-actions .error=${this.phone === undefined ? this.error : ""}>
      <wt-button
        slot="cancel"
        variant="secondary"
        ?disabled=${this.saving}
        @click=${() => {
          this.feedback.reset();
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
          : { failed: t("booking.online_failed") },
        readStateCopy(currentLocale()),
        () => void this.load(),
        true,
      );
    if (!this.draft) return this.firstRead.render();
    if (this.editing) return this.profileEditor();
    const { doc, opening, limits } = this.draft;
    const { businessDayClock: clock, seasons } = this.hours;
    const now = new Date();
    const disabled = this.readOnly || this.saving;
    const painted = this.list.profiles.flatMap((p) => (p.painted ? [p.painted] : []));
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
      ${this.phonePrompt()}
      ${profileList(this.list.profiles, !!painted.length, this.departmentId, this.readOnly ? undefined : this.openProfile, this.refusal.render(this.missing ? codeMessage("booking_profile.not_found") : null, t("action.close")))}
      ${seasonWarnings(
        seasons,
        painted.flatMap((p) => p.seasons),
        doc.opens,
        now,
        clock,
        !!painted.length,
        this.readOnly ? undefined : this.departmentId,
      )}
      ${opensCard(doc.opens, now, clock, disabled, (opens, opening) => this.edit({ opens }, { opening }), opening, this.feedback, this.view.doc.opens)}
      ${timeLimitsCard(doc, disabled, (name, value) => this.edit({ [name]: Number(value) }, { limits: { ...limits, [name]: value } }), limits, this.feedback, this.view.doc.lastChangeMinutes)}
      ${bookingPageCard(doc.message[this.language] ?? "", this.view.doc.enabled ? url : undefined, disabled, (value) => this.edit({ message: this.message(doc.message, value) }))}`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "online-booking-tab": OnlineBookingTab;
  }
}
