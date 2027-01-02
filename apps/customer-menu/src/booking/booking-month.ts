import {
  addDay,
  formatDayNumber,
  formatMonthTitle,
  formatSpokenDate,
  formatWeekday,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { periodStepper, periodStepperStyles } from "@waitron/ui/src/period-stepper.js";
import { html } from "lit";

let titles = { key: "", list: [] as string[] };

// periodStepper redraws its hidden titles whenever the array changes.
function monthTitles(today: string, furthest: string, locale: string): readonly string[] {
  const key = [today.slice(0, 7), furthest.slice(0, 7), locale].join();
  if (titles.key !== key) {
    const list = [];
    const last = furthest.slice(0, 7);
    for (let m = today.slice(0, 7); m <= last; m = addDay(m + "-01", 31).slice(0, 7))
      list.push(formatMonthTitle(m, locale));
    titles = { key, list };
  }
  return titles.list;
}

export function bookingDays(options: {
  locale: string;
  today: string;
  furthest: string;
  selected: string;
  locked?: boolean;
  available: readonly string[];
  words: { today: string; more: string; previous: string; next: string };
  month: string | undefined;
  show(month: string): void;
  choose(day: string): void;
}) {
  const { today, selected, available, locale, words, month, show, choose } = options;
  function dayButton(day: string, label: string) {
    return html`<wt-choice-tile
      centered
      check-position="hidden"
      label=${label}
      accessible-name=${(day === today ? words.today + ", " : "") + formatSpokenDate(day, locale)}
      ?selected=${day === selected}
      ?disabled=${!available.includes(day)}
      @click=${() => choose(day)}
    ></wt-choice-tile>`;
  }
  if (!month) {
    const days = available.slice(0, 7);
    if (!days.includes(selected)) {
      if (days.length === 7) days.pop();
      days.push(selected);
      days.sort();
    }
    return html`<div class="booking-days">
      ${days.map((day) => dayButton(day, day === today ? words.today : formatWeekday(day, locale, "short") + " " + formatDayNumber(day, locale)))}
      <button type="button" @click=${() => show((selected || today).slice(0, 7))}>
        ${words.more}
      </button>
    </div>`;
  }
  const first = month + "-01";
  const previous = addDay(first, -1).slice(0, 7);
  const next = addDay(first, 31).slice(0, 7);
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const monday = addDay(first, -offset);
  const days = [];
  for (let day = first; day.startsWith(month); day = addDay(day, 1))
    days.push(dayButton(day, formatDayNumber(day, locale)));
  return html`<style>
      ${periodStepperStyles.cssText}
    </style>
    <div class="booking-month">
      ${periodStepper({
        title: html`<strong tabindex="-1" aria-live="polite"
          >${formatMonthTitle(month, locale)}</strong
        >`,
        candidates: monthTitles(today, options.furthest, locale),
        previousLabel: words.previous,
        nextLabel: words.next,
        previousDisabled: month <= today.slice(0, 7),
        nextDisabled: options.locked || next > options.furthest.slice(0, 7),
        onStep: (by) => show(by < 0 ? previous : next),
        todayLabel: words.today,
        todayDisabled: !available.includes(today),
        onToday: () => choose(today),
      })}
    </div>
    <div class="booking-calendar">
      ${Array.from({ length: 7 }, (_, i) => html`<span>${formatWeekday(addDay(monday, i), locale, "narrow")}</span>`)}
      ${Array.from({ length: offset }, () => html`<span></span>`)} ${days}
    </div>`;
}
