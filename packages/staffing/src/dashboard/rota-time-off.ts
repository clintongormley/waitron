import { html, nothing } from "lit";
import { currentLocale } from "@waitron/dashboard-kit";
import { addDay, formatDateRange, formatDayLength } from "@waitron/shared";
import type { HoursOwed } from "@waitron/workforce/hours-owed";
import { tf, t } from "./strings.js";

export type Balance = Pick<HoursOwed, "totalMinutes" | "owed">;
export type TimeOff = ReadonlyMap<string, Balance>;

const duration = (minutes: number) => formatDayLength(minutes).replaceAll(" ", "\u00a0");

export function deadlines(balance: Balance) {
  const sums = new Map<string, number>();
  for (const { minutes, by } of balance.owed) {
    if (by) sums.set(by, (sums.get(by) ?? 0) + minutes);
  }
  return [...sums.keys()].sort().map((by) => ({
    by,
    date: formatDateRange(by, by, currentLocale(), false),
    time: duration(sums.get(by)!),
  }));
}

export function underName(balance: Balance | undefined, monday: string) {
  if (!balance) return nothing;
  const last = addDay(monday, 28);
  return deadlines(balance)
    .filter((d) => d.by <= last)
    .map(
      ({ date, time }) =>
        html`<small class="warning owed">${tf("staffing.off.by", { date, time })}</small>`,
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

export function weeklyBalance(monday: string, balance?: Balance) {
  if (!balance) return nothing;
  const time = duration(Math.abs(balance.totalMinutes));
  if (balance.totalMinutes < 0)
    return html`<div class="hours muted">${tf("staffing.off.make_up", { time })}</div>`;
  const last = addDay(monday, 28);
  return html`<div class="hours"><span>${t("staffing.off.title")}</span> <span>${time}</span></div>
    ${deadlines(balance).map(({ by, date, time }) => html`<div class=${by <= last ? "hours warning" : "hours muted"}><span>${tf("staffing.off.until", { date })}</span> <span>${time}</span></div>`)}`;
}
