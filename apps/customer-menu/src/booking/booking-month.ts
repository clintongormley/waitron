import {
  addDay,
  formatDayNumber,
  formatMonthTitle,
  formatSpokenDate,
  formatWeekday,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { html } from "lit";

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
  return html`<div class="booking-month">
      <button
        type="button"
        aria-label=${words.previous}
        ?disabled=${month <= today.slice(0, 7)}
        @click=${() => show(previous)}
      >
        ‹
      </button>
      <strong tabindex="-1">${formatMonthTitle(month, locale)}</strong>
      <button
        type="button"
        aria-label=${words.next}
        ?disabled=${options.locked || next > options.furthest.slice(0, 7)}
        @click=${() => show(next)}
      >
        ›
      </button>
      <button type="button" ?disabled=${!available.includes(today)} @click=${() => choose(today)}>
        ${words.today}
      </button>
    </div>
    <div class="booking-calendar">
      ${Array.from({ length: 7 }, (_, i) => html`<span>${formatWeekday(addDay(monday, i), locale, "narrow")}</span>`)}
      ${Array.from({ length: offset }, () => html`<span></span>`)} ${days}
    </div>`;
}
