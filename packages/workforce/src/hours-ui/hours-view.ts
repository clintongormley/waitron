import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  baseStyles,
  formMessage,
  formMessageStyles,
  cardFrameStyles,
  itemEditLink,
  periodStepper,
  periodStepperStyles,
  periodTitlePlaceholder,
  pressLinkOnSpace,
} from "@waitron/ui";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  holdRetryFocus,
} from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import {
  formatAbsoluteDate,
  formatDayAndMonth,
  formatDayLength,
  formatDayNumber,
  formatWeekday,
  formatMonthTitle,
  formatDateRange,
  TIME_RANGE_SEPARATOR,
} from "@waitron/shared";
import type { HoursSelection, PersonHours } from "../attendance-contract.js";
import { attendanceStatusKey, hoursText, type hoursViewEnglish } from "./strings.js";
import { shortAttendanceTime, storedAttendanceTime } from "./time.js";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-segmented-control.js";

type StringKey = keyof typeof hoursViewEnglish;
type RotaShift = { startsAt: string; endsAt: string };

function dateAfter(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function inPeriod(date: string, { start, end }: PersonHours["period"]): boolean {
  return date >= start && date < end;
}

function weekLabel(locale: string, { start, end }: PersonHours["period"]): string {
  return formatDateRange(start, dateAfter(end, -1), locale);
}

const titleCandidates = new Map<string, readonly string[]>();

/** The week and month titles of one sample year in `locale`, so ‹ › and Today stay put while
 *  stepping. */
function periodTitles(locale: string): readonly string[] {
  let titles = titleCandidates.get(locale);
  if (!titles) {
    titles = [
      ...Array.from({ length: 53 }, (_, index) => {
        const start = dateAfter("2025-12-29", index * 7);
        return weekLabel(locale, { start, end: dateAfter(start, 7) });
      }),
      ...Array.from({ length: 12 }, (_, index) =>
        formatMonthTitle(`2026-${String(index + 1).padStart(2, "0")}`, locale),
      ),
    ];
    titleCandidates.set(locale, titles);
  }
  return titles;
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

@customElement("workforce-hours-view")
export class HoursView extends LitElement {
  static override styles = [
    baseStyles,
    formMessageStyles,
    firstReadNoticeStyles,
    periodStepperStyles,
    hoursAmountStyles,
    css`
      :host {
        display: block;
        container: hours-view / inline-size;
        color: var(--wt-color-text);
      }
      /* A week across two months fits on one line on a phone only one size smaller. */
      @container hours-view (max-width: 499px) {
        .fixed-title {
          --wt-period-title-font-size: var(--wt-font-size-md);
        }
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
      :host([dashboard]) .content {
        container: hours / inline-size;
        max-inline-size: none;
        background: transparent;
      }
      :host([dashboard]) .controls {
        gap: var(--wt-space-4);
        padding-inline: 0;
        padding-block-end: var(--wt-space-4);
      }
      .window {
        position: relative;
        display: grid;
        gap: var(--wt-space-2);
      }
      :host([dashboard]) .days {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
      }
      :host([dashboard]) .row:first-child {
        border-block-start: 0;
      }
      /* The focus ring follows these corners, so it stays inside the box's. */
      .row:first-child {
        border-start-start-radius: inherit;
        border-start-end-radius: inherit;
      }
      .row:last-child {
        border-end-start-radius: inherit;
        border-end-end-radius: inherit;
      }
      .period,
      .payroll {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      wt-segmented-control::part(button) {
        font-size: calc(var(--wt-font-size-md) + var(--wt-space-1) / 4);
      }
      .period {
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
        text-decoration: none;
        cursor: pointer;
      }
      .row:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      .row:disabled,
      .row[aria-disabled="true"] {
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
      .payroll wt-icon,
      .row wt-icon {
        color: var(--wt-color-text-muted);
      }
      small,
      .adjustment {
        font-size: var(--wt-font-size-sm);
      }
      wt-lozenge {
        display: flex;
        inline-size: fit-content;
        margin-block-start: calc(var(--wt-space-1) * 1.5);
      }
      .payroll,
      .adjustment {
        justify-content: start;
        padding-inline: var(--wt-space-4);
      }
      .payroll wt-icon {
        flex: none;
      }
      :host([dashboard]) .row {
        grid-template-columns: calc(var(--wt-space-6) + var(--wt-space-5)) minmax(0, 1fr) auto auto;
      }
      @container hours (min-width: 500px) {
        .window {
          grid-template-columns: minmax(calc(var(--wt-tap-min) * 3.5), 32%) minmax(0, 1fr);
          align-items: center;
        }
        :host([dashboard]) .row {
          grid-template-columns:
            calc(var(--wt-tap-min) + var(--wt-space-5)) minmax(0, 1fr)
            auto auto;
          font-size: var(--wt-font-size-md);
          min-block-size: calc(var(--wt-tap-min) + var(--wt-space-5));
          padding: var(--wt-space-4) var(--wt-space-5);
        }
      }
      p {
        margin: 0;
      }
      .note {
        padding: var(--wt-space-2) var(--wt-space-4);
      }
      @media (min-width: 800px) {
        :host(:not([dashboard])) .content {
          padding-block-end: calc(2 * var(--wt-space-3));
        }
        :host(:not([dashboard])) .controls {
          padding: calc(2 * var(--wt-space-3)) 0 var(--wt-space-4);
        }
        :host(:not([dashboard])) .days {
          ${cardFrameStyles}
          padding: 0;
          border-radius: calc(var(--wt-radius-md) + var(--wt-space-1));
        }
        :host(:not([dashboard])) .row:first-child {
          border-block-start: 0;
        }
      }
    `,
  ];
  @property({ attribute: false }) view: PersonHours | null = null;
  @property({ attribute: false }) shifts?: readonly RotaShift[];
  /** Makes each day a link to the address it returns. */
  @property({ attribute: false }) dayHref?: (date: string) => string;
  @property() locale = "en-GB";
  @property({ type: Boolean, attribute: "dashboard", reflect: true }) dashboard = false;
  @property({ type: Boolean }) selectionBlocked = false;
  @property({ type: Boolean }) reading = false;
  @property({ attribute: false }) showPeriodPlaceholder = false;
  @property({ type: Boolean }) blocked = false;
  @property({ type: Boolean }) canRetry = false;
  @property() error = "";
  @property({ type: Boolean }) actionFailure = false;
  @property({ type: Boolean }) readUnreachable = false;
  @property({ attribute: false }) retryRead?: () => Promise<void>;
  @state() private selection: HoursSelection = { kind: "week" };
  override willUpdate(changed: PropertyValues): void {
    if (changed.has("view") && this.view) this.selection = { ...this.view.selection };
  }
  #t(key: StringKey, values?: Record<string, string>): string {
    return hoursText(this.locale, key, values);
  }
  protected renderLoading(): ReturnType<typeof html> | typeof nothing {
    return nothing;
  }
  protected emit(event: Event, type: string, detail: unknown = null): void {
    event.stopPropagation();
    this.send(type, detail);
  }
  protected send(type: string, detail: unknown = null): void {
    if (!this.isConnected || ((this.reading || this.blocked) && type === "hours-day")) return;
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }
  #retryRead(event: Event): void {
    const retryRead = this.retryRead;
    if (!retryRead) return this.emit(event, "hours-refresh");
    event.stopPropagation();
    if (!this.isConnected || this.reading) return;
    const keepFocus = holdRetryFocus(event.currentTarget as Element);
    const settled = () => keepFocus?.();
    void retryRead().then(settled, settled);
  }
  #choose(event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    const kind = event.detail.value;
    if (this.selectionBlocked || (kind !== "week" && kind !== "month")) return;
    this.selection = { ...this.selection, kind };
    this.emit(event, "hours-select", { selection: this.selection });
  }
  #today(): void {
    if (this.selectionBlocked || (!this.selection.date && this.reading)) return;
    this.selection = { kind: this.selection.kind };
    this.send("hours-select", { selection: this.selection });
  }
  #move(direction: number): void {
    const date = this.selection.date ?? this.view?.businessDay;
    if (!date || this.selectionBlocked) return;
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
    this.send("hours-select", { selection: this.selection });
  }

  #day(day: PersonHours["days"][number], view: PersonHours) {
    const { date, sessions, approval, workedMinutes } = day;
    const locale = this.locale;
    const approved = approval?.status === "approved" ? this.#t("hours.approved_inline") : "";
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
    const disabled = this.reading || this.blocked;
    const content = html`<span
        ><strong>${formatWeekday(date, locale, "short")}</strong
        ><small
          >${this.dashboard ? formatDayAndMonth(date, locale) : formatDayNumber(date, locale)}</small
        ></span
      >
      <span>
        ${sessions.map(
          (session) => html`
            <span class="line"
              >${shortAttendanceTime(session.startedAt, session.startOffsetMinutes, date)}${TIME_RANGE_SEPARATOR}${shortAttendanceTime(session.endedAt, session.endOffsetMinutes, date)}</span
            >
            ${session.breakMinutes ? html`<small>${this.#t("hours.break_minutes", { minutes: String(session.breakMinutes) })}${session === lastBreak && approved ? ` · ${approved}` : ""}</small>` : nothing}
          `,
        )}
        ${shifts.map(
          ({ start, breakStart }) =>
            html`<span class="line" data-open-shift>
              ${shortAttendanceTime(start.eventAt, start.offsetMinutes, date)}${TIME_RANGE_SEPARATOR}${this.#t("hours.now")}
              ${breakStart ? html`<small>${this.#t("clock.on_break")} · ${shortAttendanceTime(breakStart.eventAt, breakStart.offsetMinutes, date)}</small>` : nothing}
              <wt-lozenge tone="success" wrap>${this.#t("hours.working_now")}</wt-lozenge>
            </span>`,
        )}
        ${sessions.length || shifts.length ? nothing : html`<small>${this.#t("attendance.no_times")}</small>`}
        ${approved && !lastBreak ? html`<small>${approved}</small>` : nothing}
        ${automatic ? html`<wt-lozenge tone="warning" wrap>${this.#t("hours.automatic_out")}</wt-lozenge>` : nothing}
        ${approval?.status === "pending" ? html`<wt-lozenge tone="neutral" wrap>${this.#t("hours.not_approved")}</wt-lozenge>` : nothing}
        ${items.map(({ status }) => html`<wt-lozenge tone="neutral" wrap>${status === "waiting-manager" ? this.#t("hours.request_waiting") : this.#t(attendanceStatusKey(status))}</wt-lozenge>`)}
      </span>
      <strong class="minutes">${formatDayLength(workedMinutes)}</strong>
      <wt-icon name="chevron-right"></wt-icon>`;
    if (this.dayHref)
      return itemEditLink({
        test: "hours-day",
        className: "row",
        data: { day: date, fix: date },
        href: this.dayHref(date),
        disabled,
        content,
        open: () => this.send("hours-day", { date }),
      });
    return html`<button
      type="button"
      class="row"
      data-day=${date}
      data-fix=${date}
      ?disabled=${disabled}
      @click=${(event: Event) => this.emit(event, "hours-day", { date })}
    >
      ${content}
    </button>`;
  }

  override render() {
    const view = this.view;
    const period = view?.period;
    const todayDisabled = this.selectionBlocked || (this.dashboard && this.reading);
    const stepDisabled = todayDisabled || (!view && !this.selection.date);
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
      <div class="controls" aria-busy=${this.reading ? "true" : "false"}>
        <div class="window">
          <wt-segmented-control
            name="hoursWindow"
            .label=${this.#t("hours.window")}
            hide-label
            equal-width
            .value=${this.selection.kind}
            .disabled=${this.selectionBlocked}
            .options=${[
              { value: "week", label: this.#t("hours.week") },
              { value: "month", label: this.#t("hours.month") },
            ]}
            @wt-change=${this.#choose}
          ></wt-segmented-control>
          <div class="period">
            ${periodStepper({
              title: html`<strong
                >${
                  period
                    ? this.selection.kind === "month"
                      ? formatMonthTitle(period.start.slice(0, 7), this.locale)
                      : weekLabel(this.locale, period)
                    : this.showPeriodPlaceholder
                      ? periodTitlePlaceholder
                      : nothing
                }</strong
              >`,
              candidates: periodTitles(this.locale),
              previousLabel: this.#t("hours.previous"),
              nextLabel: this.#t("hours.next"),
              previousDisabled: stepDisabled,
              nextDisabled: stepDisabled,
              onStep: (step) => this.#move(step),
              todayLabel: this.#t("hours.today"),
              todayDisabled,
              onToday: () => this.#today(),
            })}
          </div>
          <slot name="refusal"></slot>
        </div>
        ${
          this.error && (this.canRetry || this.actionFailure)
            ? html`${formMessage(this.error)}
              ${
                this.canRetry
                  ? html`<wt-button
                      data-retry-response
                      variant="primary"
                      .disabled=${this.reading}
                      @click=${(event: Event) => this.emit(event, "hours-retry-response")}
                      >${this.#t("attendance.retry_response")}</wt-button
                    >`
                  : html`<wt-button
                      data-check-hours-response
                      variant="secondary"
                      .disabled=${this.reading}
                      @click=${(event: Event) => this.#retryRead(event)}
                      >${this.#t("attendance.retry_read")}</wt-button
                    >`
              }`
            : this.error
              ? firstReadNotice(
                  this.readUnreachable ? "unreachable" : { failed: this.error },
                  readStateCopy(this.locale),
                  this.retryRead ?? ((event) => this.emit(event, "hours-refresh")),
                  true,
                  this.reading,
                )
              : nothing
        }
        <slot name="read-error"></slot>
        ${
          view
            ? html`<wt-amount-block>
                <span slot="label">${this.#t(label)}</span
                ><span data-total>${formatDayLength(view.workedMinutes)}</span>
                ${rotaMinutes === undefined ? nothing : html`<span slot="breakdown" data-rota-total>${this.#t("hours.rota_total", { time: formatDayLength(Math.round(rotaMinutes)) })}</span>`}
              </wt-amount-block>`
            : this.reading && !this.error
              ? this.renderLoading()
              : nothing
        }
      </div>
      ${view && days.length ? html`<div class="days" @keydown=${pressLinkOnSpace}>${days.map((day) => this.#day(day, view))}</div>` : nothing}
      ${view?.payrollClosedBefore ? html`<p class="payroll note"><wt-icon name="padlock"></wt-icon>${this.#t("hours.payroll_closed_before", { date: formatAbsoluteDate(dateAfter(view.payrollClosedBefore, -1), this.locale) })}</p>` : nothing}
      ${view?.record.closedPeriodImpacts.map(
        (impact) =>
          html`<p class="adjustment note" data-impact=${impact.closureId}>
            ${this.#t("hours.late_change", {
              before: formatDayLength(impact.beforeWorkedMinutes),
              after: formatDayLength(impact.afterWorkedMinutes),
              difference: `${impact.deltaWorkedMinutes >= 0 ? "+" : ""}${formatDayLength(impact.deltaWorkedMinutes)}`,
            })}
          </p>`,
      )}
    </section>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "workforce-hours-view": HoursView;
  }
}
