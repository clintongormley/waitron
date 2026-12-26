import type { TillOwnTime } from "./till-own-time.js";
import { departmentChoice } from "@waitron/workforce/department-choice";
import { shiftFor } from "@waitron/workforce/shift-for";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { formMessage, formMessageStyles } from "@waitron/ui/src/components/wt-form-actions.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { formatTimeRange } from "@waitron/shared";
import { shortAttendanceLabel } from "@waitron/workforce/hours-time";
import { TickingClock, baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { MyShift, TillClockState } from "../api/attendance-api.js";
import type { TillApi } from "../api/client.js";
import { clockTime, currentLocale, renderInLocale, elapsedAgo, fill, t } from "../i18n/t.js";
import type { SignInClockAction } from "@waitron/workforce/attendance-contract";
import { clockMessage } from "../state/clock-sign-in.js";
import type { ClockingSnapshot } from "../state/clocking.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { storedAttendanceTime, withHourArticle } from "../widgets/attendance-history.js";
import { localIsoDate, scheduleWindow } from "./till-schedule-screen.js";

export const signInClockLayout = css`
  .app:has(> :is(till-clock-in-screen, workforce-attendance-questions)) {
    --wt-foot-padding-bottom: calc(var(--wt-space-1) + env(safe-area-inset-bottom, 0px));
    height: calc(100% + 2 * var(--wt-page-padding, 0px));
    margin: calc(-1 * var(--wt-page-padding, 0px));
  }
`;

export function renderClockInScreen(
  signIn: number,
  api: TillApi,
  displayName: string,
  action: SignInClockAction,
  snapshot: ClockingSnapshot,
  canSkip: boolean,
  time: TillOwnTime,
) {
  return keyed(
    signIn,
    html`<till-clock-in-screen
      .locale=${currentLocale()}
      .api=${api}
      .displayName=${displayName}
      .busy=${snapshot.busy}
      .reading=${snapshot.reading}
      .action=${action}
      .clockState=${snapshot.state}
      .breakStart=${snapshot.state?.breakStart ?? null}
      .canAct=${snapshot.state?.state === (action === "in" ? "out" : "on_break")}
      .error=${clockMessage(snapshot)}
      .readFailure=${snapshot.error === "read"}
      .readUnreachable=${snapshot.readUnreachable === true}
      .canSkip=${canSkip}
      .retryRead=${() => time.refreshClock()}
      @clock-in=${(event: CustomEvent<{ tipDepartment: string | null } | null>) => void time.onClockAction(new CustomEvent("clock-action", { detail: { action: "in" as const, ...event.detail } }))}
      @cancel-clock-in=${() => void time.cancelClockIn()}
      @skip-clock-in=${() => void time.cancelClockIn(true)}
      @retry-clock-read=${(event: Event) => {
        event.stopPropagation();
        void time.refreshClock();
      }}
    ></till-clock-in-screen>`,
  );
}

function todayShiftLabel(shifts: readonly MyShift[], now: number): string | undefined {
  const today = localIsoDate(new Date(now));
  const shift = shiftFor(
    shifts,
    now,
    (row) => storedAttendanceTime(row.startsAt, row.startsOffsetMinutes).slice(0, 10) === today,
  );
  if (!shift) return undefined;
  const start = storedAttendanceTime(shift.startsAt, shift.startsOffsetMinutes);
  const end = storedAttendanceTime(shift.endsAt, shift.endsOffsetMinutes);
  const range = formatTimeRange(start.slice(11, 16), shortAttendanceLabel(end, start.slice(0, 10)));
  return `${range}${shift.description ? ` · ${shift.description}` : ""}`;
}

export const todayShiftStyles = css`
  .details {
    inline-size: min(100%, var(--wt-form-max-width));
    padding: var(--wt-space-3) var(--wt-space-4);
    background: var(--wt-color-surface-lifted);
    border-radius: calc(var(--wt-radius-md) + var(--wt-space-1) / 2);
    text-align: start;
  }
  .details strong {
    font-size: var(--wt-font-size-lg);
    font-variant-numeric: tabular-nums;
  }
`;

export async function readTodayShifts(api: Pick<TillApi, "listMyShifts">) {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const { from, to } = scheduleWindow(yesterday, 2);
  const shifts = await api.listMyShifts(from, to);
  return [...shifts].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

export function todayShiftBox(shifts: readonly MyShift[], now: number) {
  const label = todayShiftLabel(shifts, now);
  return label === undefined
    ? nothing
    : html`<div class="details" data-rota>
        <p>${t("clock.shift_today")}</p>
        <strong>${label}</strong>
      </div>`;
}

@customElement("till-clock-in-screen")
export class TillClockInScreen extends LitElement {
  readonly #clock = new TickingClock(this);
  #shiftRequested = false;
  @state() private shifts: readonly MyShift[] = [];

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    formMessageStyles,
    baseStyles,
    FirstListRead.styles,
    firstReadNoticeStyles,
    todayShiftStyles,
    css`
      :host {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-block-size: 0;
      }
      main {
        flex: 1;
        display: grid;
        align-content: safe center;
        justify-items: center;
        gap: var(--wt-space-4);
        padding: var(--wt-space-5);
        overflow: auto;
        text-align: center;
        overflow-wrap: break-word;
      }
      h1,
      p {
        margin: 0;
      }
      h1 {
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
        text-wrap: balance;
      }
      main > [role="status"],
      .details {
        inline-size: min(100%, calc(var(--wt-till-clock-in-width) * 0.8));
      }
      .details {
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
      }
      .departments {
        --wt-menu-row-label-size: var(--wt-menu-row-default-label-size);
        display: grid;
        gap: var(--wt-space-2);
        inline-size: min(100%, calc(var(--wt-till-clock-in-width) * 0.8));
        text-align: start;
        color: var(--wt-color-text-muted);
      }
      .details p {
        font-size: var(--wt-font-size-md);
        color: var(--wt-color-text-muted);
      }
      .details strong {
        font-size: var(--wt-font-size-till-action);
      }
      wt-foot-button-bar {
        --wt-foot-action-font-size: var(--wt-font-size-till-action);
        --wt-foot-content-max-width: var(--wt-till-clock-in-width);
      }
      [slot="link"] {
        --wt-action-text: var(--wt-color-text);
        --wt-action-font-size: var(--wt-font-size-till-action);
      }
    `,
  ];

  @property({ attribute: false }) api?: Pick<TillApi, "listMyShifts">;
  @property({ attribute: false }) clockState?: TillClockState | null;
  @state() private choice?: string | null;
  @property() locale?: string;
  @property() action: SignInClockAction = "in";
  @property() displayName = "";
  @property({ attribute: false }) breakStart: TillClockState["breakStart"] = null;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) reading = false;
  @property({ type: Boolean }) canAct = true;
  @property() error = "";
  @property({ type: Boolean }) readFailure = false;
  @property({ type: Boolean }) readUnreachable = false;
  @property({ attribute: false }) retryRead?: () => Promise<void>;
  /** Offers I'm not working in place of Not now: true while this sign-in's till-use record is held
   * back, or unknown to the till. */
  @property({ type: Boolean }) canSkip = true;

  protected override updated(): void {
    const api = this.api;
    if (!api || this.#shiftRequested || this.reading || !this.canAct || this.action !== "in")
      return;
    this.#shiftRequested = true;
    void this.#readShifts(api);
  }

  async #readShifts(api: Pick<TillApi, "listMyShifts">): Promise<void> {
    try {
      const shifts = await readTodayShifts(api);
      if (this.isConnected && this.api === api) this.shifts = shifts;
    } catch {
      // The roster is optional here, so its refusal leaves Clock in available.
    }
  }

  #emit(type: string, detail: unknown = null): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #details() {
    if (this.action === "break-end") {
      const start = this.breakStart;
      if (!start) return nothing;
      const age = elapsedAgo(Date.parse(start.eventAt), this.#clock.now);
      return html`<div class="details">
        <p>${withHourArticle("clock.break_since", start.eventAt, start.offsetMinutes)}</p>
        <strong
          ><time datetime=${start.eventAt}
            >${storedAttendanceTime(start.eventAt, start.offsetMinutes).slice(11, 16)}</time
          >
          · ${age}</strong
        >
      </div>`;
    }
    return todayShiftBox(this.shifts, this.#clock.now);
  }

  readonly #pendingRead = new FirstListRead(this, () => this.reading && !this.error, {
    locale: () => this.locale ?? currentLocale(),
  });

  override render() {
    return renderInLocale(this.locale, () => this.#content());
  }

  #content() {
    const departments = this.action === "in" && this.clockState?.tipDepartments;
    const choice = this.choice === undefined ? this.clockState?.lastTipDepartment : this.choice;
    const ready =
      !this.reading &&
      this.canAct &&
      (!departments || choice === null || departments.some((d) => d.id === choice));
    const endingBreak = this.action === "break-end";
    const action = t(endingBreak ? "clock.break_end" : "clock.in");
    const name = this.displayName.trim().split(/\s+/u, 1)[0] ?? "";
    return html`
      <main>
        <h1>
          ${name ? fill(t(endingBreak ? "clock.welcome_back" : "clock.hello"), { name }) : action}
        </h1>
        ${
          departments
            ? html`<div class="departments" role="group" aria-label=${t("clock.department")}>
                ${t("clock.department")}
                ${departmentChoice(departments, t(departments.length === 2 ? "clock.both" : "clock.all"), choice, (id) => (this.choice = id), this.busy)}
              </div>`
            : this.#details()
        }
        ${
          this.error && this.readFailure
            ? firstReadNotice(
                this.readUnreachable ? "unreachable" : { failed: this.error },
                readStateCopy(currentLocale()),
                this.retryRead ?? (() => this.#emit("retry-clock-read")),
                true,
                this.busy || this.reading,
              )
            : !this.error && this.reading
              ? html`<div role="status" aria-label=${t("clock.reading")}>
                  ${firstReadNotice(this.#pendingRead.view, readStateCopy(currentLocale()), undefined, true)}
                </div>`
              : nothing
        }
      </main>
      <wt-foot-button-bar>
        ${this.error && !this.readFailure ? formMessage(this.error, "message") : nothing}
        <wt-button
          ?data-clock-in=${!endingBreak}
          ?data-end-break=${endingBreak}
          variant=${ready || this.busy ? "primary" : "secondary"}
          .loading=${this.busy}
          .disabled=${!ready || this.busy}
          @click=${() => (endingBreak ? this.#emit("clock-action", { action: "break-end" }) : this.#emit("clock-in", departments ? { tipDepartment: choice } : null))}
          >${action} · ${clockTime(this.#clock.now)}</wt-button
        >
        ${this.error && !this.readFailure ? html`<wt-button data-check-clock-response variant="secondary" .disabled=${this.busy || this.reading} @click=${() => this.#emit("retry-clock-read")}>${t("clock.retry")}</wt-button>` : nothing}
        ${
          this.canSkip && this.canAct && !endingBreak && !this.readFailure
            ? html`<wt-button
                data-skip-clock-in
                slot="link"
                variant="ghost"
                .disabled=${this.busy}
                @click=${() => this.#emit("skip-clock-in")}
                >${t("clock.not_working")}</wt-button
              >`
            : html`<wt-button
                data-cancel
                slot="link"
                variant="ghost"
                .disabled=${this.busy}
                @click=${() => this.#emit("cancel-clock-in")}
                >${t("clock.not_now")}</wt-button
              >`
        }
      </wt-foot-button-bar>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "till-clock-in-screen": TillClockInScreen;
  }
}
