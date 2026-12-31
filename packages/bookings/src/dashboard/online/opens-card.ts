import { html, nothing } from "lit";
import { type FormFeedback, EMPTY_REQUIRED } from "@waitron/ui";
import { addDays } from "@waitron/venue-service/hours-occurrences";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-input.js";
import {
  calendarDateKey,
  formatBusinessDate,
  formatClockTime,
  formatMonthName,
  formatWeekday,
  formatWeekdayDate,
  type BusinessDayClock,
} from "@waitron/shared";
import { currentLocale } from "@waitron/dashboard-kit";
import { openDates, type Opens } from "../../online/opens.js";
import { t, tf } from "../strings.js";

export function openingPreview(opens: Opens, now: Date, clock: BusinessDayClock) {
  const locale = currentLocale();
  const { furthest, next } = openDates(opens, now, clock);
  if (opens.kind === "daily")
    return tf("booking.until_day", {
      date: formatWeekdayDate(furthest, locale).replaceAll(" ", "\u00a0"),
    });
  const opening = {
    date: formatWeekdayDate(calendarDateKey(next.at, clock.timeZone), locale).replaceAll(
      " ",
      "\u00a0",
    ),
    time: formatClockTime(next.at, clock.timeZone),
  };
  return opens.kind === "weekly"
    ? tf("booking.next_week", {
        ...opening,
        week: formatBusinessDate(next.from, locale).replaceAll(" ", "\u00a0"),
      })
    : tf("booking.next_month", {
        ...opening,
        month: formatMonthName(Number(next.from.slice(5, 7)), locale),
      });
}

const defaults: Record<Opens["kind"], Opens> = {
  daily: { kind: "daily", days: 60 },
  weekly: { kind: "weekly", weekday: 1, at: "10:00", weeks: 4 },
  monthly: { kind: "monthly", day: 1, at: "10:00", months: 1 },
};
type NumberField = "days" | "weeks" | "day";
type Edits = Partial<Record<NumberField, string>>;
type Change = CustomEvent<{ value: string }>;

export function numberError(value: string, min: number, max: number) {
  if (!value) return EMPTY_REQUIRED;
  return /^\d+$/.test(value) && Number(value) >= min && Number(value) <= max
    ? ""
    : tf("booking.range", { min: String(min), max: String(max) });
}

export function opensCard(
  opens: Opens,
  now: Date,
  clock: BusinessDayClock,
  disabled: boolean,
  change: (opens: Opens, edits: Edits) => void,
  edits: Edits = {},
  feedback?: FormFeedback,
  saved: Opens = opens,
) {
  const heading = t("booking.opens");
  const kinds = (["daily", "weekly", "monthly"] as const).map((value) => ({
    value,
    label: t(`booking.${value}`),
  }));
  const weekday = (n: number) => formatWeekday(addDays("2024-01-07", n), currentLocale(), "short");
  const [name, n, min, max]: [NumberField, number, number, number] =
    opens.kind === "daily"
      ? ["days", opens.days, 1, 365]
      : opens.kind === "weekly"
        ? ["weeks", opens.weeks, 2, 52]
        : ["day", opens.day, 1, 31];
  const text = edits[name] ?? String(n);
  const error = numberError(text, min, max);
  const valid = !error && (opens.kind === "daily" || !!opens.at);
  const duration = (value: number, unit: "day" | "week" | "month") => {
    const key =
      value === 1 && unit !== "week"
        ? (`booking.one_${unit}` as const)
        : (`booking.${unit}_unit` as const);
    return value + " " + t(key);
  };
  const summary =
    t(`booking.${opens.kind}`) +
    ": " +
    (opens.kind === "daily"
      ? duration(opens.days, "day")
      : opens.kind === "weekly"
        ? tf("booking.week_summary", {
            span: duration(opens.weeks, "week"),
            day: weekday(opens.weekday),
            time: opens.at,
          })
        : tf("booking.month_summary", {
            span: duration(opens.months, "month"),
            day: String(opens.day),
            time: opens.at,
          }));
  function stepper() {
    const update = ({ detail: { value } }: Change) => {
      feedback?.editNumber(name);
      const next = !numberError(value, min, max) ? { ...opens, [name]: Number(value) } : opens;
      change(next, { ...edits, [name]: value });
    };
    return html`<wt-number-stepper
      required
      name=${name}
      label=${t(name === "day" ? "booking.month_day" : `booking.${name}`)}
      unit=${name === "days" ? t("booking.day_unit") : ""}
      .value=${text}
      .error=${!feedback || feedback.checksNumber(name) ? error : ""}
      @focusout=${() => feedback?.leaveNumber(name)}
      .min=${min}
      .max=${max}
      ?disabled=${disabled}
      .decreaseLabel=${(label: string) => tf("booking.decrease", { label })}
      .increaseLabel=${(label: string) => tf("booking.increase", { label })}
      @wt-change=${update}
    ></wt-number-stepper>`;
  }
  return html`<wt-disclosure card .hasError=${!valid} heading=${heading} .summary=${summary}>
    <wt-segmented-control
      hide-label
      name="kind"
      label=${heading}
      .options=${kinds}
      .value=${opens.kind}
      ?disabled=${disabled}
      @wt-change=${(e: CustomEvent<{ value: Opens["kind"] }>) => change(saved.kind === e.detail.value ? saved : defaults[e.detail.value], {})}
    ></wt-segmented-control>
    ${
      opens.kind === "daily"
        ? nothing
        : html`<div class="date-pair">
            ${
              opens.kind === "weekly"
                ? html`<wt-combobox
                    required
                    name="weekday"
                    label=${t("booking.day")}
                    .value=${String(opens.weekday)}
                    ?disabled=${disabled}
                    .options=${[1, 2, 3, 4, 5, 6, 0].map((n) => ({ value: String(n), label: weekday(n) }))}
                    @wt-change=${(e: Change) => change({ ...opens, weekday: Number(e.detail.value) }, edits)}
                  ></wt-combobox>`
                : stepper()
            }
            <wt-input
              required
              type="time"
              name="at"
              label=${t("booking.time")}
              .value=${opens.at}
              ?disabled=${disabled}
              @wt-change=${(e: Change) => change({ ...opens, at: e.detail.value }, edits)}
            ></wt-input>
          </div>`
    }
    ${opens.kind === "monthly" ? html`<wt-segmented-control name="months" label=${t("booking.months")} .options=${[1, 2, 3].map((n) => ({ value: String(n), label: duration(n, "month") }))} .value=${String(opens.months)} ?disabled=${disabled} @wt-change=${(e: Change) => change({ ...opens, months: Number(e.detail.value) as 1 | 2 | 3 }, edits)}></wt-segmented-control>` : stepper()}
    ${valid ? html`<div class="opening-preview">${openingPreview(opens, now, clock)}</div>` : nothing}
  </wt-disclosure>`;
}
