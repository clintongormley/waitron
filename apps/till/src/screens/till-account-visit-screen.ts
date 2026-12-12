import { MIN_PIN_LENGTH, SUPPORTED_LOCALES, isValidTelephone } from "@waitron/shared";
import { baseStyles, formMessage, formMessageStyles, TickingClock } from "@waitron/ui";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-count-badge.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-initials.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-language-chooser.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { MyShift } from "../api/attendance-api.js";
import type { TillApi } from "../api/client.js";
import type { StaffMember } from "../api/device-session-api.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import { clockTime, currentLocale, fill, setLocale, t } from "../i18n/t.js";
import type { SignInClockAction } from "../state/clock-sign-in.js";
import type { TillClockAction } from "../state/clocking.js";
import { CountdownController } from "../state/countdown-controller.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import {
  floorClockStyles,
  floorOperatorStatus,
  floorShiftActions,
} from "../widgets/floor-clock-controls.js";
import { floorHoursRows } from "../widgets/floor-bar.js";
import { floorHoursRowStyles } from "../widgets/floor-menu-layers.js";
import "../widgets/numeric-pad.js";
import { readTodayShifts, todayShiftBox, todayShiftStyles } from "./till-clock-in-screen.js";
import { TillOwnTime } from "./till-own-time.js";
import { pinDots, pinDotsStyles } from "../widgets/pin-dots.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";

type View = "you" | "hours" | "schedule" | "pin" | "language" | "phone";
const pinPrompts = ["visit.current_pin", "visit.new_pin", "visit.repeat_pin"] as const;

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
    formMessageStyles,
    floorClockStyles,
    todayShiftStyles,
    pinDotsStyles,
    firstReadNoticeStyles,
    actionChoiceStyles,
    floorHoursRowStyles,
    css`
      :host {
        display: block;
      }
      wt-full-screen-panel::part(body) {
        grid-row: 2;
      }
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
      header,
      .pin {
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
      .group {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
      button[data-my-hours]:focus-visible {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      .floor-clock-actions {
        padding: 0;
      }
      .visit-clock,
      .floor-clock-actions wt-button {
        --wt-tap-min: var(--wt-menu-row-height);
        --wt-action-font-size: var(--wt-menu-row-label-size);
      }
      .visit-clock {
        min-block-size: var(--wt-menu-row-height);
      }
      .pin {
        inline-size: min(calc(100% - 2 * var(--wt-space-4)), var(--wt-till-form-column-width));
      }
      .pin-back::part(heading) {
        visibility: hidden;
      }
      .pin-status {
        margin-block: var(--wt-space-4);
        block-size: var(--wt-till-pin-status-height);
        inline-size: 100%;
        overflow: auto;
      }
      .pin-status .form-message {
        margin-block-end: 0;
        text-align: center;
      }
      .pin .pad-wrap,
      .pin-next {
        inline-size: 100%;
      }
      .visit-time {
        --wt-visit-top-bar-position: sticky;
        --wt-visit-schedule-width: var(--wt-form-max-width);
      }
    `,
  ];

  @property({ attribute: false }) api!: TillApi;
  @property({ attribute: false }) person!: AccountVisitor;
  @state() private staff: StaffMember[] = [];
  @property({ attribute: false }) done!: (pinChanged?: true) => void;
  @property({ type: Boolean }) clockingAvailable = true;
  @state() private view: View = "you";
  @state() private attendancePage = false;
  #clockPage: SignInClockAction | false = false;
  @state() private shifts: readonly MyShift[] = [];
  @state() private telephone: string | null = null;
  @state() private draft = "";
  @state() private error = "";
  @state() private phoneError = "";
  @state() private busy = false;
  @state() private pinStep = 0;
  #preparedPins: string[] = [];
  #previousLocale = "";
  readonly #now = new TickingClock(this);
  readonly #throttle = new CountdownController(this);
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
    clockPage: () => this.#clockPage,
    setClockPage: (page) => (this.#clockPage = page),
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
    if (this.person.locale) setLocale(this.person.locale);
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
    this.#preparedPins = [];
    this.draft = "";
    if (this.#previousLocale && this.#previousLocale !== currentLocale())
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
    if (this.busy) return;
    this.#time.stopHours();
    this.error = this.phoneError = "";
    this.draft = view === "phone" ? (this.telephone ?? "") : "";
    this.#preparedPins = [];
    this.pinStep = 0;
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

  async #save(write: () => Promise<void>, phone = false): Promise<void> {
    if (this.busy) return;
    this.error = this.phoneError = "";
    this.busy = true;
    try {
      await write();
      if (!this.isConnected) return;
      this.busy = false;
      this.#open("you");
    } catch (error) {
      if (!this.isConnected) return;
      const { code, retryAfterSeconds } = error as { code?: string; retryAfterSeconds?: number };
      if (phone && code === "person.telephone_invalid") this.phoneError = t("visit.phone_invalid");
      else
        this.error =
          code === "pin.invalid" || code === "pin.throttled"
            ? t(code)
            : codeMessage(code ?? "server.internal");
      if (this.view === "pin") {
        this.pinStep = 0;
        this.draft = "";
        this.#preparedPins = [];
        if (code === "pin.throttled") this.#throttle.start(retryAfterSeconds ?? 1);
      }
    } finally {
      this.busy = false;
    }
  }

  #nextPin(): void {
    if (this.draft.length < MIN_PIN_LENGTH || this.busy || this.#throttle.remaining > 0) return;
    if (this.pinStep < 2) {
      this.#preparedPins.push(this.draft);
      this.pinStep++;
      this.draft = this.error = "";
    } else if (this.draft !== this.#preparedPins[1]) {
      this.pinStep = 1;
      this.#preparedPins.length = 1;
      this.error = t("visit.pin_mismatch");
      this.draft = "";
    } else {
      const [current, pin] = this.#preparedPins;
      void this.#save(async () => {
        await this.api.putPin(current!, pin!);
        if (this.isConnected) this.done(true);
      });
    }
  }

  #backFromPin(): void {
    if (this.busy) return;
    if (this.pinStep === 0) this.#open("you");
    else {
      this.#preparedPins.length = --this.pinStep;
      this.draft = this.error = "";
    }
  }

  #row(label: StringKey, view: View, value = "", divider = false) {
    return html`<wt-menu-row
      action
      chevron
      ?divider=${divider}
      .label=${t(label)}
      .value=${value}
      @click=${() => this.#open(view)}
    ></wt-menu-row>`;
  }

  #you() {
    const clock = this.#time.clockState;
    const state = clock?.state;
    const language =
      SUPPORTED_LOCALES.find(({ code }) => code === currentLocale())?.label ?? currentLocale();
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
      <div class="group">
        ${this.clockingAvailable ? floorHoursRows(this.#time.hoursBusy, this.#time.checkTimesCount, () => this.#open("hours")) : nothing}${this.#row("schedule.open", "schedule")}
      </div>
      <div class="group">
        ${this.#row("visit.change_pin", "pin", "", true)}${this.#row("shell.language", "language", language, true)}
        ${this.#row("visit.phone", "phone", this.telephone ?? "")}
      </div>
    </main>`;
  }

  #panel(content: unknown, footer = false) {
    return html`<wt-full-screen-panel>
      ${content}
      ${
        footer
          ? html`<wt-foot-button-bar slot="footer">
              <wt-button slot="link" data-visit-done variant="ghost" @click=${() => this.done()}
                >${t("login.visit_done")}</wt-button
              >
            </wt-foot-button-bar>`
          : nothing
      }
    </wt-full-screen-panel>`;
  }

  #editor(heading: string, content: unknown, pin = false) {
    return this.#panel(
      html`<wt-top-bar
          slot="header"
          class=${pin ? "pin-back" : nothing}
          .heading=${heading}
          .backLabel=${t("action.back")}
          .backDisabled=${this.busy}
          @wt-back=${pin ? () => this.#backFromPin() : () => this.#open("you")}
        ></wt-top-bar>
        <main class=${pin ? "pin" : nothing}>${content}</main>`,
    );
  }

  override render() {
    switch (this.view) {
      case "you":
        return this.#panel(
          this.attendancePage
            ? html`${this.#time.renderAttendanceEditors()}${this.#time.renderQuestions(this.#time.attendanceMessage(true))}`
            : html`${this.#time.renderClockOut()}${this.#you()}`,
          !this.attendancePage,
        );
      case "hours":
        return this.#panel(
          html`<div class="visit-time">
            ${this.#time.renderAttendanceEditors()}${this.#time.renderHours(t("action.back"))}
          </div>`,
        );
      case "schedule":
        return this.#panel(
          html`<till-schedule-screen
            class="visit-time"
            .api=${this.api}
            .staff=${this.staff}
            .operatorPersonId=${this.person.personId}
            .backKey=${"action.back"}
            @back-to-counter=${(event: Event) => {
              event.stopPropagation();
              this.#open("you");
            }}
          ></till-schedule-screen>`,
        );
      case "language":
        return this.#editor(
          t("shell.language"),
          html`<wt-language-chooser
              layout="group"
              .label=${t("shell.language")}
              active=${currentLocale()}
              .loadLocales=${() => this.api.getLocales().then((answer) => answer.locales)}
              @wt-locale-selected=${(event: CustomEvent<{ code: string }>) => {
                event.stopPropagation();
                const { code } = event.detail;
                void this.#save(async () => {
                  await this.api.putLocale(code);
                  if (this.isConnected) setLocale(code);
                });
              }}
            ></wt-language-chooser
            >${formMessage(this.error)}`,
        );
      case "phone": {
        const draft = this.draft.trim();
        return this.#editor(
          t("visit.phone"),
          html`<wt-input
              type="tel"
              name="telephone"
              label=${t("visit.phone")}
              .value=${this.draft}
              .error=${this.phoneError}
              @focusout=${() => {
                const value = this.draft.trim();
                if (value && !isValidTelephone(value)) this.phoneError = t("visit.phone_invalid");
              }}
              @wt-change=${(event: CustomEvent<{ value: string }>) => {
                this.draft = event.detail.value;
                this.phoneError = "";
              }}
            ></wt-input>
            ${formMessage(this.error)}
            <wt-button
              variant="primary"
              .loading=${this.busy}
              .disabled=${draft === (this.telephone ?? "") || (draft !== "" && !isValidTelephone(draft))}
              @click=${() =>
                void this.#save(async () => {
                  this.telephone = (await this.api.putTelephone(draft || null)).telephone;
                }, true)}
              >${t("visit.save")}</wt-button
            >`,
        );
      }
      case "pin":
        return this.#editor(
          "",
          html`<h1>${t(pinPrompts[this.pinStep]!)}</h1>
            <p class="muted">${fill(t("visit.pin_step"), { step: String(this.pinStep + 1) })}</p>
            <div class="pin-status">
              ${pinDots(this.draft, Boolean(this.error))}${formMessage(this.error)}
              ${this.#throttle.remaining > 0 ? html`<span aria-hidden="true">${fill(t("login.throttled"), { n: String(this.#throttle.remaining) })}</span>` : nothing}
            </div>
            <div class="pad-wrap" ?inert=${this.busy || this.#throttle.remaining > 0}>
              <till-numeric-pad
                mode="pin"
                .value=${this.draft}
                @wt-change=${(event: CustomEvent<{ value: string }>) => {
                  this.draft = event.detail.value;
                  this.error = "";
                }}
                @pad-enter=${() => pressIfEnabled(this.renderRoot.querySelector(".pin-next"))}
                @pad-escape=${() => this.#backFromPin()}
              ></till-numeric-pad>
            </div>
            <wt-button
              class="pin-next"
              variant="primary"
              .loading=${this.busy}
              .disabled=${this.draft.length < MIN_PIN_LENGTH || this.#throttle.remaining > 0}
              @click=${() => this.#nextPin()}
              >${t(this.pinStep === 2 ? "visit.save" : "visit.next")}</wt-button
            >`,
          true,
        );
    }
  }
}
