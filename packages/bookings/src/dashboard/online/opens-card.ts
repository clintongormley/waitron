import { html, nothing } from "lit";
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
    return tf("booking.until_day", { date: formatWeekdayDate(furthest, locale) });
  const opening = {
    date: formatWeekdayDate(calendarDateKey(next.at, clock.timeZone), locale),
    time: formatClockTime(next.at, clock.timeZone),
  };
  return opens.kind === "weekly"
    ? tf("booking.next_week", { ...opening, week: formatBusinessDate(next.from, locale) })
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
type NumberField = "days" | "weeks" | "months" | "day";
type Edits = Partial<Record<NumberField, string>>;
type Change = CustomEvent<{ value: string }>;

export function opensCard(
  opens: Opens,
  now: Date,
  clock: BusinessDayClock,
  disabled: boolean,
  change: (opens: Opens, edits: Edits) => void,
  edits: Edits = {},
) {
  const heading = t("booking.opens");
  const kinds = (["daily", "weekly", "monthly"] as const).map((value) => ({
    value,
    label: t(`booking.${value}`),
  }));
  const weekday = (n: number) => formatWeekday(addDays("2024-01-07", n), currentLocale(), "short");
  const fields: [NumberField, number, number, number][] =
    opens.kind === "daily"
      ? [["days", opens.days, 1, 365]]
      : opens.kind === "weekly"
        ? [["weeks", opens.weeks, 2, 52]]
        : [
            ["day", opens.day, 1, 31],
            ["months", opens.months, 1, 3],
          ];
  const within = (raw: string, min: number, max: number) =>
    /^\d+$/.test(raw) && Number(raw) >= min && Number(raw) <= max;
  const valid =
    fields.every(([name, n, min, max]) => within(edits[name] ?? String(n), min, max)) &&
    (opens.kind === "daily" || !!opens.at);
  const summary = [
    t(`booking.${opens.kind}`),
    ...(opens.kind === "weekly" ? [weekday(opens.weekday)] : []),
    ...(opens.kind === "daily" ? [] : [opens.at]),
    ...fields.map(([name, n]) => t(`booking.${name}`) + ": " + (edits[name] ?? n)),
  ].join(" · ");
  function stepper([name, n, min, max]: (typeof fields)[number]) {
    const text = edits[name] ?? String(n);
    const update = ({ detail: { value } }: Change) => {
      const next = within(value, min, max) ? { ...opens, [name]: Number(value) } : opens;
      change(next, { ...edits, [name]: value });
    };
    return html`<wt-number-stepper
      required
      name=${name}
      label=${t(`booking.${name}`)}
      .value=${text}
      .invalid=${!within(text, min, max)}
      .min=${min}
      .max=${max}
      ?disabled=${disabled}
      .decreaseLabel=${(label: string) => tf("booking.decrease", { label })}
      .increaseLabel=${(label: string) => tf("booking.increase", { label })}
      @wt-change=${update}
    ></wt-number-stepper>`;
  }
  return html`<wt-disclosure card heading=${heading} .summary=${summary}>
    <wt-segmented-control
      hide-label
      name="kind"
      label=${heading}
      .options=${kinds}
      .value=${opens.kind}
      ?disabled=${disabled}
      @wt-change=${(e: CustomEvent<{ value: Opens["kind"] }>) => change(defaults[e.detail.value], {})}
    ></wt-segmented-control>
    ${
      opens.kind === "daily"
        ? nothing
        : html` ${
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
                : stepper(fields[0]!)
            }
            <wt-input
              required
              type="time"
              name="at"
              label=${t("booking.time")}
              .value=${opens.at}
              ?disabled=${disabled}
              @wt-change=${(e: Change) => change({ ...opens, at: e.detail.value }, edits)}
            ></wt-input>`
    }
    ${stepper(fields.at(-1)!)}
    ${valid ? html`<div class="opening-preview">${openingPreview(opens, now, clock)}</div>` : nothing}
  </wt-disclosure>`;
}
