import { peopleShown, type Show } from "./rota-model.js";
import { css, html } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { compareNamedLabels, conjunctionList } from "@waitron/shared";
import type { RosterBreach } from "@waitron/workforce/roster-validation";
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
  let count = 0;
  let preferencesOnly = true;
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
    if (tone !== "warning") preferencesOnly = false;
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
  const dates = new Map<string, Set<string>>();
  const lines = ordered.flatMap<{ breach: RosterBreach; words: string; days?: Set<string> }>(
    (breach) => {
      const words = rotaBreachText(week, breach);
      if (breach.kind !== "limit") return [{ breach, words }];
      const key = JSON.stringify([breach.personId, words]);
      const previous = dates.get(key);
      if (previous) {
        previous.add(breach.businessDay);
        return [];
      }
      const days = new Set([breach.businessDay]);
      dates.set(key, days);
      return [{ breach, words, days }];
    },
  );
  for (const { breach, words, days } of lines) {
    if (days) {
      const locale = currentLocale();
      const labels = [...days].map((date, i, all) =>
        (date.slice(0, 7) === all[i + 1]?.slice(0, 7)
          ? gridDayLabel(date)
          : dateLabel(date)
        ).replaceAll(" ", "\u00a0"),
      );
      const when = conjunctionList(labels, locale.startsWith("en") ? "en-GB" : locale);
      add(breach.personId, words + " " + when, breachTone(breach));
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
  const list = [...groups.values()].sort(compareNamedLabels).map(
    ({ name, lines, preferences }) => html`
      <div class="person-warnings">
        <strong>${name}</strong>
        <ul>
          ${lines}${preferences}
        </ul>
      </div>
    `,
  );
  return { count, list, shown, preferencesOnly };
}
