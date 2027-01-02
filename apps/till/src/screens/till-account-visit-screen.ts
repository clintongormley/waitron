import type { TillLiveConnection } from "../api/live-connection.js";
import { clockDepartment } from "../widgets/clock-department.js";
import { baseStyles, TickingClock } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-count-badge.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-initials.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { MyShift } from "../api/attendance-api.js";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import { clockTime, renderInLocale, currentLocale, setLocale, t } from "../i18n/t.js";
import type { SignInClockAction } from "../state/clock-sign-in.js";
import type { TillClockAction } from "../state/clocking.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  floorClockStyles,
  floorOperatorStatus,
  floorShiftActions,
} from "../widgets/floor-clock-controls.js";
import { floorHoursRows, floorMoreRow } from "../widgets/floor-bar.js";
import { floorHoursRowStyles } from "../widgets/floor-menu-layers.js";
import { readTodayShifts, todayShiftBox, todayShiftStyles } from "./till-clock-in-screen.js";
import { TillOwnTime } from "./till-own-time.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";

import {
  accountGroupStyles,
  accountSettingsRows,
  accountTimeRows,
  type OwnAccountSetting,
} from "./till-own-account-editor.js";

type View = "you" | "hours" | "schedule" | OwnAccountSetting;

export interface AccountVisitor extends StaffMember {
  locale: string | null;
  telephone?: string | null;
}

export const visitPanelStyles = css`
  .visit-edge {
    flex: 1;
    min-block-size: 0;
    margin: calc(-1 * var(--wt-page-padding, 0px));
  }
`;

@customElement("till-account-visit")
export class TillAccountVisit extends LitElement {
  static override styles = [
    baseStyles,
    floorClockStyles,
    todayShiftStyles,
    firstReadNoticeStyles,
    actionChoiceStyles,
    floorHoursRowStyles,
    accountGroupStyles,
    css`
      :host {
        display: block;
      }
      till-clock-in-screen {
        block-size: 100dvh;
        background: var(--wt-color-bg);
      }
      :host([kitchen]) till-clock-in-screen {
        max-block-size: 80dvh;
      }
      wt-full-screen-panel::part(body) {
        scroll-padding-block-start: calc(var(--wt-tap-min) + var(--wt-space-3));
        grid-row: 2;
      }
      wt-form-actions[slot="footer"],
      wt-foot-button-bar {
        grid-row: 3;
        --wt-foot-padding-bottom: calc(var(--wt-space-1) + env(safe-area-inset-bottom, 0px));
      }
      main,
      header {
        display: grid;
        gap: var(--wt-space-3);
      }
      main {
        inline-size: min(calc(100% - 2 * var(--wt-space-4)), var(--wt-form-max-width));
        margin: var(--wt-space-4) auto;
      }
      header {
        justify-items: center;
        text-align: center;
      }
      h1,
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      h1 {
        font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1));
        font-weight: var(--wt-font-weight-bold);
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
      .floor-clock-actions {
        padding: 0;
      }
      .account-group {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
        overflow: clip;
      }
      .visit-clock,
      .floor-clock-actions wt-button {
        --wt-tap-min: var(--wt-menu-row-height);
        --wt-action-font-size: var(--wt-font-size-till-action);
      }
      .visit-clock {
        min-block-size: var(--wt-menu-row-height);
      }
      :host([kitchen]) {
        --wt-menu-row-height: var(--wt-till-kitchen-account-row-height);
        --wt-menu-row-label-size: var(--wt-font-size-lg);
      }
      :host([kitchen]) wt-full-screen-panel {
        background: var(--wt-color-surface);
      }
      :host([kitchen]) main {
        inline-size: 100%;
        margin-block-start: 0;
      }
      :host([kitchen]) wt-menu-row::part(label) {
        font-weight: var(--wt-font-weight-bold);
      }
      :host([kitchen]) wt-menu-row {
        --wt-tap-min: var(--wt-menu-row-height);
      }
      :host([kitchen]) .visit-clock,
      :host([kitchen]) .floor-clock-actions wt-button {
        --wt-tap-min: var(--wt-till-kitchen-clock-height);
        min-block-size: var(--wt-till-kitchen-clock-height);
      }
      :host([kitchen]) header {
        grid-template-columns: auto 1fr;
        justify-items: start;
        text-align: start;
        row-gap: 0;
      }
      :host([kitchen]) wt-initials {
        grid-row: span 2;
      }
      .visit-time {
        --wt-visit-schedule-width: var(--wt-form-max-width);
      }
    `,
  ];

  @property({ attribute: false }) live?: TillLiveConnection;
  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) person!: AccountVisitor;
  @state() private staff: StaffMember[] = [];
  @property({ attribute: false }) done!: (pinConfirmation?: string) => void;
  @property({ type: Boolean }) clockingAvailable = true;
  @state() private view: View = "you";
  @state() private attendancePage = false;
  @state() private clockPage: SignInClockAction | false = false;
  @state() private shifts: readonly MyShift[] = [];
  @state() private telephone: string | null = null;
  #previousLocale = "";
  @property({ type: Boolean, reflect: true }) kitchen = false;
  @state() private visitLocale?: string;
  readonly #now = new TickingClock(this);
  readonly #time = new TillOwnTime(this, {
    api: () => this.api,
    operatorSession: () => 0,
    signIn: () => 0,
    operatorPersonId: () => this.person.personId,
    operatorName: () => this.person.displayName,
    live: () => undefined,
    drill: () => (this.view === "hours" ? { kind: "hours" } : undefined),
    hoursAllowed: () => this.clockingAvailable,
    router: () => undefined,
    staff: () => this.staff,
    clockPage: () => this.clockPage,
    setClockPage: (page) => (this.clockPage = page),
    setAttendancePage: (page) => (this.attendancePage = page),
    logout: async () => this.done(),
    openHours: () => (this.view = "hours"),
    popDrill: () => this.#open("you"),
    closeDrill: () => this.#open("you"),
    requestLeave: (proceed) => void proceed(),
    loadFloorAfterClockPrompt: () => undefined,
  });

  #clockAction(action: TillClockAction): void {
    void this.#time.onClockAction(new CustomEvent("clock-action", { detail: { action } }));
  }

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#previousLocale = currentLocale();
    if (this.kitchen) this.visitLocale = this.person.locale ?? currentLocale();
    else if (this.person.locale) setLocale(this.person.locale);
    this.telephone = this.person.telephone ?? null;
    if (this.person.telephone === undefined) void this.#loadPhone();
    if (this.clockingAvailable) {
      this.#time.startAttendance(this.person.personId, 0, 0);
      this.#time.startClocking(this.person.personId, 0, 0, false);
    }
    void readTodayShifts(this.api)
      .then((shifts) => {
        if (this.isConnected) this.shifts = shifts;
      })
      .catch(() => undefined);
  }

  override disconnectedCallback(): void {
    this.#time.stopClocking();
    if (!this.kitchen && this.#previousLocale && this.#previousLocale !== currentLocale())
      setLocale(this.#previousLocale);
    super.disconnectedCallback();
  }

  async #loadPhone(): Promise<void> {
    try {
      const answer = await this.api.resume(this.person.personId);
      if (
        this.isConnected &&
        this.view !== "phone" &&
        answer.visit &&
        answer.telephone !== undefined
      )
        this.telephone = answer.telephone;
    } catch {
      /* An account setting still reports its own save refusal. */
    }
  }

  #open(view: View): void {
    this.#time.stopHours();
    if (this.view === "department" && view === "you")
      requestAnimationFrame(() =>
        this.renderRoot
          .querySelector("[data-tip-department]")
          ?.shadowRoot?.querySelector("button")
          ?.focus(),
      );
    this.view = view;
    if (view === "hours") this.#time.openHours();
    if (view === "schedule" || view === "hours")
      void this.api
        .listStaff({ everyone: true })
        .then((staff) => {
          if (this.isConnected) this.staff = staff;
        })
        .catch(() => undefined);
  }

  #you() {
    const clock = this.#time.clockState;
    const state = clock?.state;
    const message = this.#time.attendanceMessage();
    return html`<main>
      <header>
        <wt-initials
          size="lg"
          .name=${this.person.displayName}
          .locale=${currentLocale()}
        ></wt-initials>
        <h1>${this.person.displayName}</h1>
        ${
          state === "out"
            ? html`<p class="muted">${t("clock.not_clocked_in")}</p>`
            : clock
              ? floorOperatorStatus(clock, this.#now.now)
              : this.clockingAvailable
                ? html`<p aria-hidden="true">&nbsp;</p>`
                : nothing
        }
      </header>
      ${todayShiftBox(this.shifts, this.#now.now)}
      ${
        state === "out"
          ? html`<wt-button
              class="visit-clock"
              variant="primary"
              .disabled=${this.#time.clockActionBusy}
              @click=${() => this.#clockAction("in")}
              >${t("clock.in")} · ${clockTime(this.#now.now)}</wt-button
            >`
          : state
            ? floorShiftActions(state, this.#time.clockActionBusy, (action) =>
                this.#clockAction(action),
              )
            : this.clockingAvailable && !message
              ? html`<wt-placeholder class="visit-clock"></wt-placeholder>`
              : nothing
      }
      ${
        message
          ? firstReadNotice(
              this.#time.clockReadUnreachable ? "unreachable" : { failed: message },
              readStateCopy(currentLocale()),
              () => this.#time.refreshClock(),
              true,
            )
          : nothing
      }
      ${clockDepartment(clock, this.#time.clockActionBusy, () => this.#open("department"))}
      ${accountTimeRows(
        this.clockingAvailable
          ? floorHoursRows(this.#time.hoursBusy, this.#time.checkTimesCount, () =>
              this.#open("hours"),
            )
          : nothing,
        floorMoreRow(t("schedule.open"), () => this.#open("schedule"), { className: "schedule" }),
      )}
      ${accountSettingsRows((view) => this.#open(view), this.telephone)}
    </main>`;
  }

  #panel(content: unknown, footer = false) {
    return html`<wt-full-screen-panel>
      ${content}
      ${
        footer && this.kitchen
          ? html`<wt-form-actions slot="footer">
              <wt-button data-visit-done variant="secondary" @click=${() => this.done()}
                >${t("login.visit_done")}</wt-button
              >
            </wt-form-actions>`
          : footer
            ? html`<wt-foot-button-bar slot="footer">
                <wt-button slot="link" data-visit-done variant="ghost" @click=${() => this.done()}
                  >${t("login.visit_done")}</wt-button
                >
              </wt-foot-button-bar>`
            : nothing
      }
    </wt-full-screen-panel>`;
  }

  override render() {
    return renderInLocale(this.visitLocale, () => this.#content());
  }

  #content() {
    switch (this.view) {
      case "you":
        if (this.clockPage && !this.attendancePage) return this.#time.renderClockIn(this.clockPage);
        return this.#panel(
          this.attendancePage
            ? html`${this.#time.renderAttendanceEditors()}${this.#time.renderQuestions(this.#time.attendanceMessage(true))}`
            : html`${this.#time.renderClockOut()}${this.#you()}`,
          !this.attendancePage,
        );
      case "hours":
        return this.#panel(
          html`<div class="visit-time">
            ${this.#time.renderAttendanceEditors()}${this.#time.renderHours(t("action.back"), this.visitLocale)}
          </div>`,
        );
      case "schedule":
        return this.#panel(
          html`<till-schedule-screen
            .live=${this.live}
            class="visit-time"
            .api=${this.api}
            .visitLocale=${this.visitLocale}
            .staff=${this.staff}
            .operatorPersonId=${this.person.personId}
            .backKey=${"action.back"}
            @back-to-counter=${(event: Event) => {
              event.stopPropagation();
              this.#open("you");
            }}
          ></till-schedule-screen>`,
        );
      default:
        return html`<till-own-account-editor
          .time=${this.#time}
          .api=${this.api}
          .view=${this.view}
          .visitLocale=${this.visitLocale}
          .localeSaved=${(code: string) => (this.kitchen ? (this.visitLocale = code) : setLocale(code))}
          .telephone=${this.telephone}
          .done=${() => this.#open("you")}
          .phoneSaved=${(phone: string | null) => (this.telephone = phone)}
          .pinChanged=${() => this.done(t("visit.pin_changed", this.visitLocale))}
        ></till-own-account-editor>`;
    }
  }
}
