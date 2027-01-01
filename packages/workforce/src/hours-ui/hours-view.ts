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
import { firstName } from "./correction-versions.js";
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
import type { HoursSelection, ManagerHours, PersonHours } from "../attendance-contract.js";
import {
  attendanceStatusKey,
  hoursDifferenceText,
  hoursText,
  type hoursViewEnglish,
} from "./strings.js";
import { rotaRangeLabel, shortAttendanceTime, storedAttendanceTime } from "./time.js";
import "@waitron/ui/src/components/wt-amount-block.js";
import "@waitron/ui/src/components/wt-button.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-card.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-segmented-control.js";

const filteredShift = Symbol("filtered shift");

type StringKey = keyof typeof hoursViewEnglish;
type RotaShift = { startsAt: string; endsAt: string };

function changedWorkDate(
  view: PersonHours,
  entry: PersonHours["record"]["entries"][number]["entry"],
) {
  const at = Date.parse(entry.eventAt);
  const session = view.record.sessions.find(
    ({ startedAt, endedAt }) => Date.parse(startedAt) < at && at <= Date.parse(endedAt),
  );
  return session?.workDate ?? storedAttendanceTime(entry.eventAt, entry.offsetMinutes).slice(0, 10);
}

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
    emptyReadMessageStyles,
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
      .manager-list {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--wt-space-4);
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
      :host([dashboard]) .row.manager {
        position: relative;
        align-items: start;
        min-block-size: calc(var(--wt-tap-min) + var(--wt-space-1));
        padding: var(--wt-space-3) var(--wt-space-3) var(--wt-space-3) var(--wt-space-4);
      }
      .manager .facts,
      .manager .shifts,
      .manager .shift {
        min-inline-size: 0;
        display: grid;
        gap: var(--wt-space-1);
        overflow-wrap: anywhere;
      }
      .manager .shift + .shift {
        margin-block-start: var(--wt-space-2);
      }
      .manager .shift {
        justify-items: start;
      }
      .manager .empty-day {
        font-size: var(--wt-font-size-md);
      }
      .rota {
        color: var(--wt-color-text-muted);
      }
      .rota .range {
        display: inline-block;
        max-inline-size: 100%;
      }
      .manager wt-lozenge {
        margin: 0;
        max-inline-size: 100%;
      }
      .row.same {
        border-block-start-color: transparent;
      }
      .same::before {
        content: "";
        position: absolute;
        inset-block-start: -1px;
        inset-inline: calc(
            var(--wt-space-4) + var(--wt-space-6) + var(--wt-space-5) + var(--wt-space-2)
          )
          0;
        border-block-start: 1px solid var(--wt-color-border);
      }
      .same > span:first-child {
        opacity: 0;
        block-size: 0;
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
        .manager .facts:has(> strong) {
          grid-template-columns: 160px minmax(0, 1fr);
          column-gap: var(--wt-space-3);
          align-items: start;
        }
        .same::before {
          inset-inline-start: calc(
            var(--wt-space-4) + var(--wt-tap-min) + var(--wt-space-5) + var(--wt-space-2)
          );
        }
        .manager .shifts,
        .manager .shift {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: var(--wt-space-3) var(--wt-space-2);
        }
        .manager .shift:has(~ .shift) {
          flex-basis: 100%;
        }
        .manager .shift:not(:has(~ .shift)) {
          display: contents;
        }
        .manager .shift + .shift {
          margin: 0;
        }
        .manager .shifts small:not(.empty-day) {
          order: 1;
          flex-basis: 100%;
          margin-block-start: calc(-1 * var(--wt-space-2));
        }
        .manager .shifts wt-lozenge {
          margin-block: calc(-1 * var(--wt-space-1));
        }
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
  @property({ attribute: false }) manager?: {
    people: ManagerHours["people"];
    personId?: string;
    onlyDifferences?: boolean;
    monthly?: boolean;
    pendingSickLeave?: string;
    absenceKindName: (kind: string) => string;
    time?: (view: PersonHours, at: string, offset: number, date: string) => string;
    href: (personId: string, date: string) => string;
  };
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

  #managerDays(manager: NonNullable<HoursView["manager"]>) {
    const rows = manager.people
      .filter((person) => !manager.personId || person.personId === manager.personId)
      .flatMap(({ hours, displayName }) =>
        hours.days
          .filter((day) => day.date <= hours.businessDay)
          .map((day) => ({ day, hours, displayName })),
      )
      .sort(
        (a, b) =>
          b.day.date.localeCompare(a.day.date) ||
          a.displayName.localeCompare(b.displayName, this.locale),
      );
    let previous = "";
    let filtered = false;
    const links = [];
    for (const { day, hours, displayName } of rows) {
      const row = this.#day(day, hours, displayName, previous === day.date);
      if (row === filteredShift) {
        filtered = true;
        continue;
      }
      if (row === nothing) continue;
      links.push(row);
      previous = day.date;
    }
    const message = filtered
      ? manager.monthly
        ? "hours.no_differences_month"
        : "hours.no_differences_period"
      : manager.monthly
        ? "hours.empty_month"
        : "hours.empty_period";
    return html`
      ${
        !manager.personId && (filtered || links.length)
          ? html`<wt-switch
              .label=${this.#t("hours.only_differences")}
              .checked=${manager.onlyDifferences !== false}
              .disabled=${this.blocked || this.reading}
              @wt-change=${(event: CustomEvent<{ checked: boolean }>) => this.emit(event, "hours-filter", event.detail.checked)}
            ></wt-switch>`
          : nothing
      }
      ${
        links.length
          ? html`<div class="days" @keydown=${pressLinkOnSpace}>${links}</div>`
          : html`<wt-card>${emptyReadMessage(this.#t(message))}</wt-card>`
      }
    `;
  }

  #day(day: PersonHours["days"][number], view: PersonHours, name?: string, same = false) {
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
    const manager = this.manager;
    const waiting =
      manager &&
      (items.some((item) => item.status === "waiting-worker") ||
        view.pending.prompts.some((prompt) => {
          if (prompt.kind !== "missing-times") return false;
          const shift = prompt.subject;
          return (
            (shift?.kind === "rota-shift"
              ? storedAttendanceTime(shift.startsAt, shift.startsOffsetMinutes).slice(0, 10)
              : (prompt.workDate ?? prompt.businessDay)) === date
          );
        }));
    const comparisons = manager ? (day.comparison?.shifts ?? []) : [];
    const missed =
      day.leave?.status === "approved" && !sessions.length
        ? []
        : comparisons.filter((shift) => shift.startedAt === null && shift.rota);
    const differs = comparisons.some((shift) => shift.differences.length);
    const closed = manager && view.closures.find((closure) => inPeriod(date, closure.period));
    const changed =
      closed &&
      view.record.closedPeriodImpacts.some((impact) => impact.closureId === closed.closureId) &&
      view.record.entries.some(
        ({ entry, effective, closedPeriodIds }) =>
          effective &&
          closedPeriodIds.includes(closed.closureId) &&
          Date.parse(entry.recordedAt) > Date.parse(closed.closedAt) &&
          changedWorkDate(view, entry) === date,
      );
    const leave = manager && day.leave ? manager.absenceKindName(day.leave.kind) : undefined;
    const requested = day.leave?.status === "requested";
    if (
      manager &&
      !manager.personId &&
      !differs &&
      !waiting &&
      !items.length &&
      !automatic &&
      !changed &&
      !requested
    ) {
      if (!(sessions.length || shifts.length || comparisons.some((shift) => shift.rota)))
        return nothing;
      if (manager.onlyDifferences !== false) return filteredShift;
    }
    const tone = approved || closed ? "neutral" : "warning";
    const marks = (differences: (typeof comparisons)[number]["differences"]) =>
      differences.map(
        (difference) =>
          html`<wt-lozenge tone=${tone} wrap
            >${hoursDifferenceText(locale, difference)}</wt-lozenge
          >`,
      );
    const marksAt = (start: string, end?: string) =>
      comparisons.flatMap((shift) =>
        marks(
          shift.differences.filter(({ kind }) =>
            kind === "early"
              ? end && shift.endedAt && Date.parse(shift.endedAt) === Date.parse(end)
              : shift.startedAt && Date.parse(shift.startedAt) === Date.parse(start),
          ),
        ),
      );
    const disabled = this.reading || this.blocked;
    const shiftLine = (line: ReturnType<typeof html>) =>
      manager ? html`<span class="shift">${line}</span>` : line;
    const time = (at: string, offset: number) =>
      manager?.time
        ? html`<time datetime=${at} title=${storedAttendanceTime(at, offset)}
            >${manager.time(view, at, offset, date)}</time
          >`
        : shortAttendanceTime(at, offset, date);
    const details = html`
      ${sessions.map((session) =>
        shiftLine(html`
          <span class="line"
            >${time(session.startedAt, session.startOffsetMinutes)}${TIME_RANGE_SEPARATOR}${time(session.endedAt, session.endOffsetMinutes)}</span
          >
          ${marksAt(session.startedAt, session.endedAt)}
          ${session.breakMinutes ? html`<small>${this.#t("hours.break_minutes", { minutes: String(session.breakMinutes) })}${!manager && session === lastBreak && approved ? ` · ${approved}` : ""}</small>` : nothing}
        `),
      )}
      ${shifts.map(
        ({ start, breakStart }) =>
          html`<span class="line shift" data-open-shift>
            <span
              >${time(start.eventAt, start.offsetMinutes)}${TIME_RANGE_SEPARATOR}${this.#t("hours.now")}</span
            >
            ${breakStart ? html`<small>${this.#t("clock.on_break")} · ${time(breakStart.eventAt, breakStart.offsetMinutes)}</small>` : nothing}
            <wt-lozenge tone="success" wrap>${this.#t("hours.working_now")}</wt-lozenge>
            ${marksAt(start.eventAt)}
          </span>`,
      )}
      ${missed.map(
        (shift) =>
          html`<span class="shift"
            ><span class="rota"
              >${this.#t("hours.rota_day")}
              <span class="range">${rotaRangeLabel(shift.rota!, date)}</span></span
            >${marks(shift.differences)}</span
          >`,
      )}
      ${
        leave && requested
          ? html`<wt-lozenge tone="warning" wrap
              >${day.leave?.kind === "sick_leave" && manager?.pendingSickLeave ? manager.pendingSickLeave : this.#t(day.leave?.kind === "holiday" ? "hours.holiday_waiting" : "hours.leave_waiting", { kind: leave })}</wt-lozenge
            >`
          : sessions.length || shifts.length || missed.length
            ? nothing
            : html`<small class="empty-day"
                >${leave ?? this.#t(manager && !items.length ? "hours.no_shift" : "attendance.no_times")}</small
              >`
      }
      ${changed ? html`<wt-lozenge tone="neutral" wrap>${this.#t("hours.after_close")}</wt-lozenge>` : nothing}
      ${!manager && approved && !lastBreak ? html`<small>${approved}</small>` : nothing}
      ${automatic ? html`<wt-lozenge tone=${manager ? tone : "warning"} wrap>${this.#t("hours.automatic_out")}</wt-lozenge>` : nothing}
      ${approval?.status === "pending" ? html`<wt-lozenge tone="neutral" wrap>${this.#t("hours.not_approved")}</wt-lozenge>` : nothing}
      ${waiting && name ? html`<wt-lozenge tone="neutral" wrap>${this.#t("hours.waiting_for_worker", { name: firstName(name) })}</wt-lozenge>` : nothing}
      ${items.map(({ status }) => {
        if (manager && status === "waiting-worker") return nothing;
        const key =
          status === "waiting-manager"
            ? manager
              ? "hours.awaiting_approval"
              : "hours.request_waiting"
            : attendanceStatusKey(status, !manager);
        return html`<wt-lozenge tone=${manager ? tone : "neutral"} wrap
          >${this.#t(key)}</wt-lozenge
        >`;
      })}
      ${manager && approved ? html`<small>${approved}</small>` : nothing}
    `;
    const content = html`<span
        ><strong>${formatWeekday(date, locale, "short")}</strong
        ><small
          >${this.dashboard ? formatDayAndMonth(date, locale) : formatDayNumber(date, locale)}</small
        ></span
      >
      <span class="facts">
        ${name && !manager?.personId ? html`<strong>${name}</strong>` : nothing}
        ${manager ? html`<span class="shifts">${details}</span>` : details}
      </span>
      <strong class="minutes"
        >${manager && !sessions.length ? nothing : formatDayLength(workedMinutes)}</strong
      >
      <wt-icon name="chevron-right"></wt-icon>`;
    if (manager)
      return itemEditLink({
        test: "hours-day",
        className: same ? "row manager same" : "row manager",
        data: { day: date, target: view.personId },
        href: manager.href(view.personId, date),
        disabled,
        content,
        open: () => this.send("hours-day", { personId: view.personId, date }),
      });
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

  #total(view: PersonHours, label: StringKey, rotaMinutes?: number, manager = false) {
    const soFar = manager && inPeriod(view.businessDay, view.period);
    return html`<wt-amount-block>
        <span slot="label">${this.#t(label)}</span
        ><span data-total>${formatDayLength(view.workedMinutes)}</span>
        ${rotaMinutes === undefined ? nothing : html`<span slot="breakdown" data-rota-total>${this.#t(soFar ? "hours.rota_so_far" : "hours.rota_total", { time: formatDayLength(Math.round(rotaMinutes)) })}</span>`}
        ${
          manager
            ? view.record.closedPeriodImpacts.map(({ beforeWorkedMinutes, deltaWorkedMinutes }) =>
                deltaWorkedMinutes === 0
                  ? nothing
                  : html`<span slot="breakdown"
                      ><br />${this.#t(
                        deltaWorkedMinutes > 0 ? "hours.close_added" : "hours.close_removed",
                        {
                          time: formatDayLength(beforeWorkedMinutes),
                          more: formatDayLength(Math.abs(deltaWorkedMinutes)),
                        },
                      )}</span
                    >`,
              )
            : nothing
        } </wt-amount-block
      ><slot name="balance"></slot>`;
  }
  override render() {
    if (this.manager) {
      const { people, personId, monthly } = this.manager;
      const person = people.find((p) => p.personId === personId)?.hours;
      const rota = person?.days.reduce(
        (sum, day) =>
          day.date <= person.businessDay ? sum + (day.comparison?.plannedMinutes ?? 0) : sum,
        0,
      );
      return html`<section class="content manager-list">
        ${person ? this.#total(person, monthly && inPeriod(person.businessDay, person.period) ? "hours.worked_month" : "hours.worked", rota, true) : nothing}
        ${this.#managerDays(this.manager)}
      </section>`;
    }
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
            ? this.#total(view, label, rotaMinutes)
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

export type { HoursTotals, PersonHoursTotals } from "../hours-totals-types.js";
export { owedToday, paidHoursWarning, totalsContent, totalsStyles } from "./hours-totals-dialog.js";

export { balanceCard, holidayCarry, totalsModal } from "./hours-balance.js";
