import { itemEditLink } from "@waitron/ui";
import { rotaPath } from "./rota-path.js";
import type { RotaWarnings } from "./client.js";
import { EVERYONE, type Layout, peopleShown, type Show } from "./rota-model.js";
import { css, html } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { compareNamedLabels, conjunctionListParts } from "@waitron/shared";
import { plannedMinutes } from "@waitron/workforce/contract-hours";
import { weekStartOf, type RosterBreach } from "@waitron/workforce/roster-validation";
import type { RotaWeek } from "../staffing-types.js";
import { dateLabel, gridDayLabel } from "./format.js";
import { conflicts, keepTimesTogether, otherShift } from "./rota-conflicts.js";
import { rotaBreachText, breachTone } from "./rota-warnings.js";
import { t, tf } from "./strings.js";

export const warningListStyles = css`
  .person-warnings {
    overflow-wrap: anywhere;
  }
  .person-warnings :is(a, button) {
    color: inherit;
    text-decoration: underline;
  }
  .person-warnings[data-actions] :is(li, .whole-line, button) {
    display: block;
    align-content: center;
    min-block-size: var(--wt-tap-min);
  }
  .person-warnings button {
    text-decoration-style: dotted;
    background: none;
    padding: 0;
    border: 0;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .person-warnings ul {
    list-style: none;
    padding: 0;
    margin: var(--wt-space-1) 0 0;
    color: var(--wt-color-danger);
  }
  .person-warnings li.warning {
    color: var(--wt-color-warning);
  }
  .person-warnings + .person-warnings {
    margin-top: var(--wt-space-4);
  }
  .person-warnings[data-actions] + .person-warnings {
    margin-top: var(--wt-space-6);
  }
  .person-warnings:not([data-actions]) li + li {
    margin-top: var(--wt-space-1);
  }
`;

export interface WarningActions {
  around: RotaWarnings["around"];
  by: Layout;
  shift(id: string, week: string, area: string): void;
  hours(person: RotaWeek["people"][number]): void;
}

export function warningList(
  week: RotaWeek,
  breaches: readonly RosterBreach[],
  show: Show = { kind: "everyone" },
  actions?: WarningActions,
) {
  const shown = new Map(peopleShown(week, show).map((p) => [p.personId, p.name]));
  if (show.kind === "everyone")
    for (const shift of week.shifts)
      if (shift.inactiveName) shown.set(shift.personId, shift.inactiveName);
  // The list combines identical limits, but each affected day needs its own dot.
  const brokenDays = new Set<string>();
  for (const breach of breaches)
    if (
      "businessDay" in breach &&
      breachTone(breach) === "danger" &&
      (show.kind === "everyone" || shown.has(breach.personId))
    )
      brokenDays.add(breach.businessDay);
  let count = 0;
  let wishes = 0;
  const groups = new Map<
    string,
    {
      id: string;
      name: string;
      lines: ReturnType<typeof html>[];
      preferences: ReturnType<typeof html>[];
    }
  >();
  const targets = new Map([...(actions?.around ?? []), ...week.shifts].map((s) => [s.shiftId, s]));
  function link(text: string, id: string | undefined, grouped = false) {
    const shift = id && targets.get(id);
    const content = keepTimesTogether(text);
    if (!actions || !shift) return content;
    const monday = week.shifts.some((s) => s.shiftId === id)
      ? week.week
      : weekStartOf(shift.businessDay);
    const area = show.kind === "area" ? show.key : EVERYONE;
    return itemEditLink({
      test: "warning-shift",
      className: grouped ? undefined : "whole-line",
      disabled: false,
      content: html`${content}`,
      href: rotaPath("week", { week: monday, area, by: actions.by, shift: shift.shiftId }),
      open: () => actions.shift(shift.shiftId, monday, area),
    });
  }
  function hours(text: string, id: string) {
    const content = keepTimesTogether(text);
    const person = week.people.find((p) => p.personId === id);
    return actions && person
      ? html`<button type="button" aria-haspopup="dialog" @click=${() => actions.hours(person)}>
          ${content}
        </button>`
      : content;
  }
  function add(id: string, line: string | ReturnType<typeof html>, tone = "danger") {
    if (show.kind === "area" && !shown.has(id)) return;
    count++;
    if (tone === "warning") wishes++;
    let group = groups.get(id);
    if (!group) {
      group = { id, name: shown.get(id) ?? "", lines: [], preferences: [] };
      groups.set(id, group);
    }
    (tone === "warning" ? group.preferences : group.lines).push(
      html`<li class=${tone}>${line}</li>`,
    );
  }
  const day = (b: RosterBreach) => ("businessDay" in b ? b.businessDay : "");
  const shiftLine = (shift: RotaWeek["shifts"][number], words: string) =>
    [dateLabel(shift.businessDay), otherShift(week, shift), words].join(" · ");
  const ordered = [...breaches].sort((a, b) => day(a).localeCompare(day(b)));
  type Line = { breach: RosterBreach; words: string; days: Map<string, string> };
  const lines = new Map<string | number, Line>();
  for (const [index, breach] of ordered.entries()) {
    const words = rotaBreachText(week, breach);
    const key = breach.kind === "limit" ? JSON.stringify([breach.personId, words]) : index;
    const line = lines.get(key) ?? { breach, words, days: new Map<string, string>() };
    if (breach.kind === "limit") {
      const current = targets.get(line.days.get(breach.businessDay) ?? "");
      const shift = targets.get(breach.shiftId);
      if (!current || (shift && shift.startsAt < current.startsAt))
        line.days.set(breach.businessDay, breach.shiftId);
    }
    lines.set(key, line);
  }
  for (const { breach, words, days } of lines.values()) {
    if (days.size) {
      const locale = currentLocale();
      const labels = [...days.keys()].map((date, i, all) =>
        (date.slice(0, 7) === all[i + 1]?.slice(0, 7)
          ? gridDayLabel(date)
          : dateLabel(date)
        ).replaceAll(" ", "\u00a0"),
      );
      const prefix = words.replace(/\.$/, "") + " · ";
      const ids = [...days.values()];
      let i = 0;
      const line =
        days.size === 1
          ? link(prefix + labels[0], ids[0])
          : html`${keepTimesTogether(prefix)}${conjunctionListParts(labels, locale.startsWith("en") ? "en-GB" : locale).map((part) => (part.type === "literal" ? part.value : link(part.value, ids[i++], true)))}`;
      add(breach.personId, line, breachTone(breach));
      continue;
    }
    if (breach.kind === "exceeds_weekly_max") {
      const shifts = week.shifts
        .filter(
          (s) => s.personId === breach.personId && weekStartOf(s.businessDay) === breach.weekStart,
        )
        .sort((a, b) => a.businessDay.localeCompare(b.businessDay));
      const minutes = plannedMinutes(shifts, week.breakRule);
      let left = breach.maxMinutes;
      for (const shift of shifts) {
        left -= minutes.get(shift.shiftId)!;
        if (left >= 0) continue;
        if (shown.has(breach.personId) || show.kind === "everyone")
          brokenDays.add(shift.businessDay);
        add(breach.personId, hours(dateLabel(shift.businessDay) + " · " + words, breach.personId));
        break;
      }
      if (left < 0) continue;
    }
    if (breach.kind === "exceeds_daily_max") {
      const first = week.shifts
        .filter((s) => s.personId === breach.personId && s.businessDay === breach.businessDay)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
      add(breach.personId, link(words, first?.shiftId));
      continue;
    }
    const shift =
      "shiftId" in breach &&
      (breach.kind.startsWith("split_") ||
        breach.kind === "days_in_row" ||
        breach.kind === "stretch_too_long" ||
        breach.kind === "short_notice" ||
        breach.kind === "night" ||
        breach.kind === "outside_contract")
        ? week.shifts.find((s) => s.shiftId === breach.shiftId)
        : undefined;
    const text = shift ? shiftLine(shift, words) : words;
    const line =
      "shiftId" in breach
        ? link(text, breach.shiftId)
        : breach.kind === "days_off" || breach.kind === "full_time_month"
          ? keepTimesTogether(text)
          : hours(text, breach.personId);
    add(breach.personId, line, breachTone(breach));
  }
  for (const shift of week.shifts) {
    const { leave, overlapping } = conflicts(week, shift.personId, shift);
    const line = (words: string) =>
      add(shift.personId, link(shiftLine(shift, words), shift.shiftId));
    if (leave) line(t("staffing.rota.leave"));
    for (const other of overlapping)
      if (shift.shiftId < other.shiftId)
        line(tf("staffing.rota.also", { times: otherShift(week, other) }));
  }
  const list = [...groups.values()]
    .sort((a, b) => compareNamedLabels(a, b, currentLocale()))
    .map(
      ({ name, lines, preferences }) => html`
        <div class="person-warnings" ?data-actions=${!!actions}>
          <strong>${name}</strong>
          <ul>
            ${lines}${preferences}
          </ul>
        </div>
      `,
    );
  return { count, list, shown, wishes, brokenDays };
}
