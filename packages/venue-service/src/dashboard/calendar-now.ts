import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale, readFailure } from "@waitron/dashboard-kit";
import { css, html, nothing, type ReactiveController, type ReactiveControllerHost } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import { businessDayAt, formatClockTime, formatWeekday, zoneDateFormatter } from "@waitron/shared";
import { daysBetween } from "../hours-rules.js";
import type { LocalDate } from "../hours-types.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { OpeningHoursMonth } from "../opening-hours-calendar.js";
import { clockMinutes, rangeInForce, rangeSpanInDay } from "../service-range.js";
import { format } from "./hours-view.js";
import type { OpeningHoursApi } from "./opening-hours-client.js";
import { periodColourStyles } from "./period-colour-styles.js";
import { t } from "./strings.js";
import { monthWeeks } from "./station-show.js";

type Day = OpeningHoursMonth["days"][number];
type Moment = { civilDate: LocalDate; businessDay: LocalDate; time: string };
export type NowMark = { date: LocalDate; minute: number };

function momentAt(model: OpeningHoursModel | undefined, at: Date): Moment | undefined {
  if (!model?.clockReadable) return;
  const clock = model.businessDayClock;
  try {
    const parts = zoneDateFormatter(clock.timeZone).formatToParts(at);
    const part = (name: string) => parts.find(({ type }) => type === name)!.value;
    const civilDate = `${part("year").padStart(4, "0")}-${part("month")}-${part("day")}`;
    const time = formatClockTime(at, clock.timeZone);
    return { civilDate, businessDay: businessDayAt(clock, at), time };
  } catch {
    return undefined;
  }
}

export const calendarNowStyles = [
  periodColourStyles,
  css`
    .now-line {
      container: calendar-now / inline-size;
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--wt-space-2);
      margin-block-end: var(--wt-space-2);
      padding: var(--wt-space-2) var(--wt-space-3);
      border: var(--wt-field-line-width) solid var(--wt-color-border);
      border-radius: var(--wt-radius-md);
      background: var(--wt-color-surface);
      font-size: var(--wt-font-size-md);
    }
    .now-dot,
    .now-swatch {
      display: inline-block;
      inline-size: calc(var(--wt-space-2) + var(--wt-field-line-width-active));
      block-size: calc(var(--wt-space-2) + var(--wt-field-line-width-active));
      border-radius: var(--wt-radius-sm);
      background: var(--period-fill);
    }
    .now-dot {
      margin-inline-end: var(--wt-space-2);
      border-radius: var(--wt-radius-full);
      background: var(--wt-color-primary);
      box-shadow: 0 0 0 var(--wt-field-line-width-active) var(--wt-color-row-selected);
    }
    .now-period {
      display: inline-flex;
      align-items: baseline;
      gap: var(--wt-space-1);
    }
    .now-services > span + span::before {
      content: "·" / "";
      margin-inline: var(--wt-space-2);
      color: var(--wt-color-text-muted);
    }
    @container calendar-now (width < 560px) {
      .now-services > span {
        display: block;
      }
      .now-services > span + span::before {
        display: none;
      }
    }
  `,
];

export const nowMarkStyles = css`
  .track-wrap {
    position: relative;
    display: block;
  }
  .now-mark {
    pointer-events: none;
    position: absolute;
    z-index: 1;
    inset-block: calc(-1 * var(--wt-space-1));
    inline-size: var(--wt-field-line-width-active);
    background: var(--wt-color-text);
  }
`;

export function nowMark(mark: NowMark | undefined, day: Day, scale = day.endMinute) {
  return mark?.date === day.date
    ? html`<span
        class="now-mark"
        data-test="now-mark"
        aria-hidden="true"
        style=${styleMap({ left: `${(Math.max(0, Math.min(mark.minute, day.endMinute)) / scale) * 100}%` })}
      ></span>`
    : nothing;
}

export class CalendarNow implements ReactiveController {
  #timer?: ReturnType<typeof setTimeout>;
  #detach?: () => void;
  #api?: OpeningHoursApi;
  #watched = "";
  #month?: OpeningHoursMonth;
  #failure?: ReturnType<typeof readFailure>;
  #moment?: Moment;
  #day?: Day;
  mark?: NowMark;
  get civilToday(): LocalDate {
    return this.#moment?.civilDate ?? "";
  }

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  hostConnected() {
    const tick = () => {
      this.host.requestUpdate();
      this.#timer = setTimeout(tick, 60_000 - (Date.now() % 60_000));
    };
    tick();
  }

  hostDisconnected() {
    clearTimeout(this.#timer);
    this.#follow(undefined, "");
  }

  follow(
    api: OpeningHoursApi,
    model: OpeningHoursModel | undefined,
    visibleKey: string,
    visible?: OpeningHoursMonth,
  ) {
    this.#moment = momentAt(model, new Date());
    const date = this.#moment?.businessDay ?? "";
    const month = date.slice(0, 7);
    const [first, last] = visibleKey && date ? monthWeeks(visibleKey) : ["", ""];
    this.#follow(api, first <= date && date <= last ? "" : month);
    const read = visibleKey && visible?.month === visibleKey ? visible : undefined;
    this.#day =
      read?.days.find((day) => day.date === date) ??
      this.#month?.days?.find((day) => day.date === date);
    this.mark =
      this.#day && this.#moment
        ? {
            date,
            minute:
              daysBetween(date, this.#moment.civilDate) * 1440 +
              clockMinutes(this.#moment.time) -
              clockMinutes(this.#day.dayCutover),
          }
        : undefined;
  }

  #follow(api: OpeningHoursApi | undefined, month: string, retry = false) {
    if (!retry && this.#api === api && this.#watched === month) return;
    this.#detach?.();
    this.#detach = undefined;
    this.#api = api;
    this.#watched = month;
    if (!retry) {
      this.#month = undefined;
      this.#failure = undefined;
    }
    if (!api || !month) return;
    this.#detach = api.watchMonth(
      month,
      (model) => {
        this.#month = model;
        this.#failure = undefined;
        this.host.requestUpdate();
      },
      (error) => {
        this.#failure = readFailure(error, t("opening.load_error"), "");
        this.host.requestUpdate();
      },
      () => {},
    );
  }

  render(model: OpeningHoursModel, departmentId: string, stationsOnly: boolean) {
    const moment = this.#moment;
    if (!moment) return nothing;
    const active = model.departments.filter(({ active }) => active);
    const chosen = active.find(({ id }) => id === departmentId);
    const departments = chosen ? [chosen] : active;
    return html`<div class="now-line" data-test="calendar-now">
      <strong
        ><span class="now-dot" aria-hidden="true"></span>${format("calendar.now", {
          day: formatWeekday(moment.civilDate, currentLocale(), "short"),
          time: moment.time,
        })}</strong
      >
      ${
        !stationsOnly && this.#failure && this.#watched
          ? firstReadNotice(
              this.#failure.unreachable ? "unreachable" : { failed: this.#failure.message },
              readStateCopy(currentLocale()),
              () => this.#follow(this.#api, this.#watched, true),
              true,
            )
          : nothing
      }
      <span class="now-services" role="status">
        ${
          stationsOnly
            ? nothing
            : this.#day && this.mark
              ? departments.map((department) =>
                  this.#service(department, this.#day!, this.mark!.minute),
                )
              : nothing
        }
      </span>
    </div>`;
  }

  #service(department: OpeningHoursModel["departments"][number], day: Day, minute: number) {
    const ranges =
      day.departments.find(({ departmentId }) => departmentId === department.id)?.ranges ?? [];
    const running = rangeInForce(ranges, minute, day.dayCutover, day);
    const period = department.periods.find(({ id }) => id === running?.periodId);
    const end = running && rangeSpanInDay(running, day).end;
    const next = ranges.find((range) => {
      const span = rangeSpanInDay(range, day);
      return span.start < span.end && (end == null ? span.start > minute : span.start === end);
    });
    const nextPeriod = department.periods.find(({ id }) => id === next?.periodId);
    const namedPeriod = (entry: NonNullable<typeof period>, active: boolean) =>
      html`<span class="now-period">
        <span class="now-swatch" data-colour=${entry.colour} aria-hidden="true"></span>
        ${active ? html`<strong>${entry.name}</strong>` : entry.name}
      </span>`;
    return html`<span
      >${department.name}:
      ${
        running && period
          ? html`${namedPeriod(period, true)}
            ${format("calendar.until", { time: running.endsAt })}${
              nextPeriod ? html`, ${t("calendar.then")} ${namedPeriod(nextPeriod, false)}` : nothing
            }`
          : next
            ? format("calendar.opens", { time: next.startsAt })
            : t("calendar.closed_today")
      }
    </span>`;
  }
}
