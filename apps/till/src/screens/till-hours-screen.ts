import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import type { HoursSelection, PersonHours } from "../api/client.js";
import type { MyShift } from "../api/attendance-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { FirstReadView } from "../state/first-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "../widgets/first-read-notice.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import {
  attendanceDuration as duration,
  attendanceStatus,
  shortAttendanceTime,
  storedAttendanceTime,
} from "../widgets/attendance-history.js";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-top-bar.js";

function dateAfter(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function inPeriod(date: string, { start, end }: PersonHours["period"]): boolean {
  return date >= start && date < end;
}

function dateWords(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(currentLocale(), { ...options, timeZone: "UTC" }).format(
    new Date(date),
  );
}

function weekLabel({ start, end }: PersonHours["period"]): string {
  const last = dateAfter(end, -1);
  const day = (date: string) =>
    `${dateWords(date, { weekday: "short" })} ${dateWords(date, { day: "numeric" })}`;
  const month = (date: string) => dateWords(date, { month: "short" });
  return `${day(start)}${start.slice(0, 7) === last.slice(0, 7) ? "" : ` ${month(start)}`} – ${day(last)} ${month(last)}`;
}

export const hoursAmountStyles = css`
  wt-amount-block {
    padding: var(--wt-space-4);
    border-radius: var(--wt-radius-lg);
    background: var(--wt-color-surface-lifted);
    text-align: start;
  }
  wt-amount-block::part(amount) {
    font-size: calc(var(--wt-font-size-xl) + var(--wt-space-2));
  }
`;

@customElement("till-hours-screen")
export class TillHoursScreen extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this);
  }
  static override styles = [
    baseStyles,
    hoursAmountStyles,
    firstReadNoticeStyles,
    css`
      :host {
        display: block;
        color: var(--wt-color-text);
      }
      .content {
        margin-inline: auto;
        max-inline-size: var(--wt-form-max-width);
        background: var(--wt-color-bg);
      }
      .controls {
        display: grid;
        gap: var(--wt-space-2);
        padding: var(--wt-space-3) var(--wt-space-4);
      }
      .period,
      .payroll {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-2);
      }
      wt-segmented-control::part(button) {
        font-size: calc(var(--wt-font-size-md) + var(--wt-space-1) / 4);
      }
      .period {
        font-size: var(--wt-menu-row-label-size);
        text-align: center;
        min-block-size: var(--wt-menu-row-height);
      }
      .row {
        display: grid;
        inline-size: 100%;
        grid-template-columns: calc(var(--wt-space-6) + var(--wt-space-3)) minmax(0, 1fr) auto auto;
        align-items: center;
        gap: var(--wt-space-2);
        text-align: start;
        min-block-size: calc(var(--wt-menu-row-height) + var(--wt-space-2));
        padding: var(--wt-space-2) var(--wt-space-4);
        border: 0;
        border-block-start: 1px solid var(--wt-color-border);
        background: var(--wt-color-surface);
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .row:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      .row:disabled {
        cursor: default;
      }
      .line,
      small {
        display: block;
      }
      time,
      .minutes {
        font-variant-numeric: tabular-nums;
      }
      small,
      .payroll,
      .adjustment,
      .row wt-icon {
        color: var(--wt-color-text-muted);
      }
      small,
      .pill,
      .adjustment {
        font-size: var(--wt-font-size-sm);
      }
      .pill {
        display: table;
        margin-block-start: var(--wt-space-1);
        padding-inline: var(--wt-space-2);
        border-radius: var(--wt-radius-md);
        background: var(--wt-color-surface-sunken);
        font-weight: var(--wt-font-weight-bold);
      }
      .automatic {
        background: var(--wt-color-palette-amber);
        color: var(--wt-color-on-palette-amber);
      }
      .working {
        background: var(--wt-color-success);
        color: var(--wt-color-on-success);
      }
      .payroll,
      .adjustment {
        justify-content: start;
        padding-inline: var(--wt-space-4);
      }
      .payroll wt-icon {
        flex: none;
      }
      p {
        margin: 0;
      }
      .note {
        padding: var(--wt-space-2) var(--wt-space-4);
      }
    `,
  ];
  @property({ attribute: false }) view: PersonHours | null = null;
  @property({ attribute: false }) shifts?: MyShift[];
  @property({ type: Boolean }) reading = false;
  @property() firstRead: FirstReadView = "quiet";
  @property({ type: Boolean }) handheld = false;
  @property({ type: Boolean }) blocked = false;
  @property({ type: Boolean }) canRetry = false;
  @property() error = "";
  @property() backLabel = "";
  @state() private selection: HoursSelection = { kind: "week" };
  override willUpdate(changed: PropertyValues): void {
    if (changed.has("view") && this.view) this.selection = { ...this.view.selection };
  }
  #emit(event: Event, type: string, detail: unknown = null): void {
    event.stopPropagation();
    if (!this.isConnected || ((this.reading || this.blocked) && type === "hours-day")) return;
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
  #choose(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    const kind = event.detail.value;
    if (kind !== "week" && kind !== "month") return;
    this.selection = { ...this.selection, kind };
    this.#emit(event, "hours-select", { selection: this.selection });
  }
  #move(event: Event, direction: number): void {
    const date = this.selection.date ?? this.view?.businessDay;
    if (!date) return;
    let next: string;
    if (this.selection.kind === "week") next = dateAfter(date, direction * 7);
    else {
      const value = new Date(`${date}T00:00:00Z`);
      value.setUTCDate(1);
      value.setUTCMonth(value.getUTCMonth() + direction);
      next = value.toISOString().slice(0, 10);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next)) return;
    this.selection = { ...this.selection, date: next };
    this.#emit(event, "hours-select", { selection: this.selection });
  }

  #day(day: PersonHours["days"][number], view: PersonHours) {
    const { date, sessions, approval, workedMinutes } = day;
    const approved = approval?.status === "approved" ? t("hours.approved_inline") : "";
    const lastBreak = sessions.filter((session) => session.breakMinutes > 0).at(-1);
    const shifts = view.openShifts.filter(({ start }) =>
      storedAttendanceTime(start.eventAt, start.offsetMinutes).startsWith(date),
    );
    const items = view.pending.items.filter(
      ({ date: workDate, changes: [first] }) =>
        (workDate ??
          (first && storedAttendanceTime(first.at, first.offsetMinutes).slice(0, 10))) === date,
    );
    const automatic = sessions.some(({ endedAt }) =>
      view.record.entries.some(
        ({ entry, effective, author }) =>
          effective &&
          author.kind === "automatic" &&
          entry.entryKind === "out" &&
          Date.parse(entry.eventAt) === Date.parse(endedAt),
      ),
    );
    return html`<button
      type="button"
      class="row"
      data-day=${date}
      data-fix=${date}
      ?disabled=${this.reading || this.blocked}
      @click=${(event: Event) => this.#emit(event, "hours-day", { date })}
    >
      <span
        ><strong>${dateWords(date, { weekday: "short" })}</strong
        ><small>${dateWords(date, { day: "numeric" })}</small></span
      >
      <span>
        ${sessions.map(
          (session) => html`
            <span class="line"
              >${shortAttendanceTime(session.startedAt, session.startOffsetMinutes, date)} –
              ${shortAttendanceTime(session.endedAt, session.endOffsetMinutes, date)}</span
            >
            ${session.breakMinutes ? html`<small>${fill(t("hours.break_minutes"), { minutes: String(session.breakMinutes) })}${session === lastBreak && approved ? ` · ${approved}` : ""}</small>` : nothing}
          `,
        )}
        ${shifts.map(
          ({ start, breakStart }) =>
            html`<span class="line" data-open-shift>
              ${shortAttendanceTime(start.eventAt, start.offsetMinutes, date)} – ${t("hours.now")}
              ${breakStart ? html`<small>${t("clock.on_break")} · ${shortAttendanceTime(breakStart.eventAt, breakStart.offsetMinutes, date)}</small>` : nothing}
              <span class="pill working">${t("hours.working_now")}</span>
            </span>`,
        )}
        ${sessions.length || shifts.length ? nothing : html`<small>${t("attendance.no_times")}</small>`}
        ${approved && !lastBreak ? html`<small>${approved}</small>` : nothing}
        ${automatic ? html`<span class="pill automatic">${t("hours.automatic_out")}</span>` : nothing}
        ${approval?.status === "pending" ? html`<span class="pill">${t("hours.not_approved")}</span>` : nothing}
        ${items.map(({ status }) => html`<span class="pill">${status === "waiting-manager" ? t("hours.request_waiting") : attendanceStatus(status)}</span>`)}
      </span>
      <strong class="minutes">${duration(workedMinutes).slice(0, -4)}</strong>
      <wt-icon name="chevron-right"></wt-icon>
    </button>`;
  }

  override render() {
    const view = this.view;
    const period = view?.period;
    const days = [...(view?.days ?? [])];
    if (view) {
      for (const { start } of view.openShifts) {
        const date = storedAttendanceTime(start.eventAt, start.offsetMinutes).slice(0, 10);
        if (inPeriod(date, view.period) && !days.some((day) => day.date === date))
          days.push({ date, sessions: [], workedMinutes: 0 });
      }
      days.sort((a, b) => b.date.localeCompare(a.date));
    }
    const rotaMinutes = this.shifts?.reduce(
      (sum, shift) => sum + (Date.parse(shift.endsAt) - Date.parse(shift.startsAt)) / 60_000,
      0,
    );
    const label =
      view && inPeriod(view.businessDay, view.period)
        ? this.selection.kind === "month"
          ? "hours.worked_month"
          : "hours.worked_week"
        : "hours.worked";
    return html`<section class="content">
      <wt-top-bar
        data-back
        .heading=${t("hours.mine")}
        .backLabel=${this.backLabel || t("hours.back")}
        @wt-back=${(event: Event) => this.#emit(event, "back")}
      ></wt-top-bar>
      <div class="controls" aria-busy=${this.reading ? "true" : "false"}>
        <wt-segmented-control
          name="hoursWindow"
          .label=${t("hours.window")}
          hide-label
          equal-width
          .value=${this.selection.kind}
          .options=${[
            { value: "week", label: t("hours.week") },
            { value: "month", label: t("hours.month") },
          ]}
          @wt-change=${this.#choose}
        ></wt-segmented-control>
        <div class="period">
          <wt-button
            data-previous
            variant="ghost"
            icon="chevron-left"
            aria-label=${t("hours.previous")}
            .disabled=${!view && !this.selection.date}
            @click=${(event: Event) => this.#move(event, -1)}
          ></wt-button>
          <strong
            >${
              period
                ? this.selection.kind === "month"
                  ? dateWords(period.start, { month: "long", year: "numeric" })
                  : weekLabel(period)
                : nothing
            }</strong
          >
          <wt-button
            data-next
            variant="ghost"
            icon="chevron-right"
            aria-label=${t("hours.next")}
            .disabled=${!view && !this.selection.date}
            @click=${(event: Event) => this.#move(event, 1)}
          ></wt-button>
        </div>
        ${
          this.error
            ? html`<p role="status">${this.error}</p>
                ${
                  this.canRetry
                    ? html`<wt-button
                        data-retry-response
                        variant="primary"
                        .disabled=${this.reading}
                        @click=${(event: Event) => this.#emit(event, "hours-retry-response")}
                        >${t("attendance.retry_response")}</wt-button
                      >`
                    : html`<wt-button
                        data-refresh
                        variant="secondary"
                        .disabled=${this.reading}
                        @click=${(event: Event) => this.#emit(event, "hours-refresh")}
                        >${t("attendance.retry_read")}</wt-button
                      >`
                }`
            : nothing
        }
        ${
          view
            ? html`<wt-amount-block>
                <span slot="label">${t(label)}</span
                ><span data-total>${duration(view.workedMinutes)}</span>
                ${rotaMinutes === undefined ? nothing : html`<span slot="breakdown" data-rota-total>${fill(t("hours.rota_total"), { time: duration(Math.round(rotaMinutes)) })}</span>`}
              </wt-amount-block>`
            : this.reading && this.firstRead !== "quiet"
              ? html`<div class="first-content-read">
                  <wt-placeholder></wt-placeholder><wt-placeholder></wt-placeholder
                  ><wt-placeholder></wt-placeholder>
                  ${firstReadNotice(this.firstRead, this.handheld, () => this.#emit(new Event("retry"), "hours-refresh"))}
                </div>`
              : nothing
        }
      </div>
      ${view ? days.map((day) => this.#day(day, view)) : nothing}
      ${view?.payrollClosedBefore ? html`<p class="payroll note"><wt-icon name="padlock"></wt-icon>${fill(t("hours.payroll_closed_before"), { date: dateWords(dateAfter(view.payrollClosedBefore, -1), { day: "numeric", month: "long" }) })}</p>` : nothing}
      ${view?.record.closedPeriodImpacts.map(
        (impact) =>
          html`<p class="adjustment note" data-impact=${impact.closureId}>
            ${fill(t("hours.late_change"), {
              before: duration(impact.beforeWorkedMinutes),
              after: duration(impact.afterWorkedMinutes),
              difference: `${impact.deltaWorkedMinutes >= 0 ? "+" : "−"}${duration(Math.abs(impact.deltaWorkedMinutes), true)}`,
            })}
          </p>`,
      )}
    </section>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-hours-screen": TillHoursScreen;
  }
}
