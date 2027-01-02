import { peopleShown, type Show } from "./rota-model.js";
import { css, html } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { compareNamedLabels, conjunctionList } from "@waitron/shared";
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
  .person-warnings li + li {
    margin-top: var(--wt-space-1);
  }
`;

export function warningList(
  week: RotaWeek,
  breaches: readonly RosterBreach[],
  show: Show = { kind: "everyone" },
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
  function add(id: string, line: string, tone = "danger") {
    if (show.kind === "area" && !shown.has(id)) return;
    count++;
    if (tone === "warning") wishes++;
    let group = groups.get(id);
    if (!group) {
      group = { id, name: shown.get(id) ?? "", lines: [], preferences: [] };
      groups.set(id, group);
    }
    (tone === "warning" ? group.preferences : group.lines).push(
      html`<li class=${tone}>${keepTimesTogether(line)}</li>`,
    );
  }
  const day = (b: RosterBreach) => ("businessDay" in b ? b.businessDay : "");
  const shiftLine = (shift: RotaWeek["shifts"][number], words: string) =>
    [dateLabel(shift.businessDay), otherShift(week, shift), words].join(" · ");
  const ordered = [...breaches].sort((a, b) => day(a).localeCompare(day(b)));
  type Line = { breach: RosterBreach; words: string; days: Set<string> };
  const lines = new Map<string | number, Line>();
  for (const [index, breach] of ordered.entries()) {
    const words = rotaBreachText(week, breach);
    const key = breach.kind === "limit" ? JSON.stringify([breach.personId, words]) : index;
    const line = lines.get(key) ?? { breach, words, days: new Set<string>() };
    if (breach.kind === "limit") line.days.add(breach.businessDay);
    lines.set(key, line);
  }
  for (const { breach, words, days } of lines.values()) {
    if (days.size) {
      const locale = currentLocale();
      const labels = [...days].map((date, i, all) =>
        (date.slice(0, 7) === all[i + 1]?.slice(0, 7)
          ? gridDayLabel(date)
          : dateLabel(date)
        ).replaceAll(" ", "\u00a0"),
      );
      const when = conjunctionList(labels, locale.startsWith("en") ? "en-GB" : locale);
      add(breach.personId, words.replace(/\.$/, "") + " · " + when, breachTone(breach));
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
        add(breach.personId, dateLabel(shift.businessDay) + " · " + words);
        break;
      }
      if (left < 0) continue;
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
    add(breach.personId, shift ? shiftLine(shift, words) : words, breachTone(breach));
  }
  for (const shift of week.shifts) {
    const { leave, overlapping } = conflicts(week, shift.personId, shift);
    const line = (words: string) => add(shift.personId, shiftLine(shift, words));
    if (leave) line(t("staffing.rota.leave"));
    for (const other of overlapping)
      if (shift.shiftId < other.shiftId)
        line(tf("staffing.rota.also", { times: otherShift(week, other) }));
  }
  const list = [...groups.values()]
    .sort((a, b) => compareNamedLabels(a, b, currentLocale()))
    .map(
      ({ name, lines, preferences }) => html`
        <div class="person-warnings">
          <strong>${name}</strong>
          <ul>
            ${lines}${preferences}
          </ul>
        </div>
      `,
    );
  return { count, list, shown, wishes, brokenDays };
}
