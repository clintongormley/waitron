import { addMonths } from "@waitron/venue-service/dashboard/calendar-grid";
import type { SumLine } from "@waitron/ui";
import { html, nothing } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { addDay, formatDateRange, formatDayLength } from "@waitron/shared";
import type { HoursOwed } from "@waitron/workforce/hours-owed";
import { tf, t } from "./strings.js";

export type Balance = Pick<HoursOwed, "totalMinutes" | "owed">;
export type TimeOff = ReadonlyMap<string, Balance>;

const duration = (minutes: number) => formatDayLength(minutes).replaceAll(" ", "\u00a0");

export function deadlines(balance: Balance, today?: string) {
  const sums = new Map<string, number>();
  for (const { minutes, by } of balance.owed) {
    if (by) sums.set(by, (sums.get(by) ?? 0) + minutes);
  }
  return [...sums.keys()].sort().map((by) => ({
    by,
    minutes: sums.get(by)!,
    date: formatDateRange(by, by, currentLocale(), !!today && by.slice(0, 4) !== today.slice(0, 4)),
    time: duration(sums.get(by)!),
  }));
}

export function lateTimeOff(minutes: number, time: string, date: string) {
  return tf(minutes === 60 || minutes === 1 ? "staffing.year.late_one" : "staffing.year.late", {
    time,
    date,
  });
}

export function underName(balance: Balance | undefined, monday: string, today: string) {
  if (!balance) return nothing;
  const last = addDay(monday, 28);
  return deadlines(balance, today)
    .filter((d) => d.by < today || d.by <= last)
    .map(
      ({ by, date, time, minutes }) =>
        html`<small class=${by < today ? "danger" : "warning"}
          >${by < today ? lateTimeOff(minutes, time, date) : tf("staffing.off.by", { date, time })}</small
        >`,
    );
}

export function pickerBalance(balance?: Balance) {
  if (!balance) return nothing;
  const time = duration(Math.abs(balance.totalMinutes));
  const [first] = deadlines(balance);
  if (balance.totalMinutes < 0) return html`<small>${tf("staffing.off.make_up", { time })}</small>`;
  if (!first) return html`<small>${tf("staffing.off.total", { time })}</small>`;
  return html`<small
    >${tf(first.time === time ? "staffing.off.all" : "staffing.off.some", { time, part: first.time, date: first.date })}</small
  >`;
}

export function weeklyBalance(today: string, monday: string, balance?: Balance) {
  if (!balance?.totalMinutes) return nothing;
  const time = duration(Math.abs(balance.totalMinutes));
  if (balance.totalMinutes < 0)
    return html`<div class="muted">${tf("staffing.off.make_up", { time })}</div>`;
  const last = addDay(monday, 28);
  const title = t("staffing.off.title");
  const lines: SumLine[] = [];
  let previous: string | undefined;
  let minutes = 0;
  for (const entry of deadlines(balance, today)) {
    const { by, date } = entry;
    const tone = by < today ? "danger" : by <= last ? "warning" : undefined;
    const grouped = !tone && previous && addMonths(previous.slice(0, 7), 1) === by.slice(0, 7);
    if (grouped) lines.pop();
    minutes = entry.minutes + (grouped ? minutes : 0);
    previous = tone ? undefined : by;
    lines.push({
      label: tf(
        grouped
          ? "staffing.off.monthly"
          : tone === "danger"
            ? "staffing.off.late"
            : "staffing.off.until",
        { date },
      ),
      value: duration(minutes),
      tone,
    });
  }
  return html`<h3>${title}</h3>
    <wt-sum-lines
      label=${title}
      .lines=${lines}
      total-label=${t("staffing.year.total")}
      total=${time}
    ></wt-sum-lines>`;
}
