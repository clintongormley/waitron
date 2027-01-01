import { currentLocale } from "@waitron/dashboard-kit";
import { shiftWorkLines } from "@waitron/workforce/hours-time";
import { conflict, keepTimesTogether, onLeave } from "./rota-conflicts.js";
import { itemEditLink } from "@waitron/ui";
import { EVERYONE, compareRoleCards, rotaModel, type Show } from "./rota-model.js";
import { rotaPath } from "./rota-path.js";
import { plannedMinutes } from "@waitron/workforce/contract-hours";
import { capitaliseFirst, formatDayLength, formatTimeRange } from "@waitron/shared";
import { weekContract, type RosterBreach } from "@waitron/workforce/roster-validation";
import { html, nothing, type TemplateResult } from "lit";
import { areaKey, type Slot, type SlotStatus } from "../slots.js";
import type { RotaWeek } from "../staffing-types.js";
import { clockAt } from "@waitron/venue-service/service-range";
import { annualExtra, shiftTime, yearHours, yearTone } from "./rota-format.js";
import {
  breachText,
  rotaBreachText,
  breachTone,
  rulesFirst,
  shiftBreaches,
} from "./rota-warnings.js";
import { t, tf } from "./strings.js";

/** The element a card is drawn in and sends its events from. */
export type CardHost = HTMLElement & {
  week: RotaWeek;
  breaches: RosterBreach[];
  editable: boolean;
  show?: Show;
};
type Shift = RotaWeek["shifts"][number];

/** `uncovered`: each partly uncovered shift's uncovered times, in reading order. */
type CardIndex = {
  shifts: Map<string, Shift>;
  people: Map<string, RotaWeek["people"][number]>;
  breaks: Set<string>;
  over: Set<string>;
  uncovered: Map<string, string[]>;
};
const indexes = new WeakMap<RotaWeek, CardIndex>();

/** Kept for as long as the read is: a read is never changed once drawn. */
function indexOf(week: RotaWeek): CardIndex {
  let index = indexes.get(week);
  if (!index) {
    index = {
      shifts: new Map(week.shifts.map((s) => [s.shiftId, s])),
      people: new Map(week.people.map((p) => [p.personId, p])),
      breaks: new Set(),
      over: new Set(),
      uncovered: new Map(),
    };
    if (week.breakRule.minutes) plannedMinutes(week.shifts, week.breakRule, index.breaks);
    for (const d of week.days)
      for (const a of d.areas) {
        for (const id of a.match.over) index.over.add(id);
        for (const { status } of a.match.slots)
          if (status.kind === "partly_uncovered")
            index.uncovered.set(status.shiftId, [
              ...(index.uncovered.get(status.shiftId) ?? []),
              ...status.uncovered.map((u) =>
                formatTimeRange(clockAt(u.start, d.cutover), clockAt(u.end, d.cutover)),
              ),
            ]);
      }
    indexes.set(week, index);
  }
  return index;
}

export function shiftOf(week: RotaWeek, shiftId: string): Shift {
  return indexOf(week).shifts.get(shiftId)!;
}

function emit(host: CardHost, name: string, detail: unknown) {
  host.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
}
export function personName(week: RotaWeek, shiftId: string) {
  const shift = shiftOf(week, shiftId);
  return indexOf(week).people.get(shift.personId)?.name ?? shift.inactiveName ?? "";
}
function breakLabel(week: RotaWeek) {
  return tf("staffing.rota.break", { length: formatDayLength(week.breakRule.minutes) });
}
function shiftNotes(week: RotaWeek, shiftId: string, showConflicts = true) {
  const shift = shiftOf(week, shiftId);
  const words = showConflicts && conflict(week, shift.personId, shift);
  return html`${shiftWorkLines(shift, currentLocale(), week.timeZone).map((line) => html`<small>${keepTimesTogether(line)}</small>`)}${words ? html`<small class="danger">${keepTimesTogether(words)}</small>` : nothing}${swapNote(week, shiftId)}`;
}
function swapNote(week: RotaWeek, shiftId: string) {
  return week.openSwaps.some((s) => s.fromShiftId === shiftId || s.toShiftId === shiftId)
    ? html`<small>${t("staffing.shift.swap_heading")}</small>`
    : nothing;
}
function cardWarning(week: RotaWeek, breach: RosterBreach) {
  return durationWords(rotaBreachText(week, breach, true));
}
function durationWords(words: string) {
  return words
    .split(/(\d+ (?:h|min)\b)/g)
    .map((part, i) => (i % 2 ? html`<span style="white-space: nowrap">${part}</span>` : part));
}
export function warnings(week: RotaWeek, breaches: RosterBreach[]) {
  return rulesFirst(breaches).map(
    (b) =>
      html`<small class=${breachTone(b)}
        >${b.kind === "limit" ? keepTimesTogether(rotaBreachText(week, b)) : cardWarning(week, b)}</small
      >`,
  );
}
/** A person's warnings about one business day. */
export function dailyBreaches(breaches: RosterBreach[], personId: string, businessDay: string) {
  return breaches.filter(
    (b) =>
      b.kind === "exceeds_daily_max" && b.personId === personId && b.businessDay === businessDay,
  );
}
// An empty result allows extra hours. A missing result says nothing about the limit.
export const UNCHECKED: readonly RosterBreach[] = Object.freeze([]);

export function weeklyExtra(
  breaches: readonly RosterBreach[],
  {
    personId,
    plannedMinutes,
    contractedMinutes,
  }: Pick<RotaWeek["people"][number], "personId" | "plannedMinutes" | "contractedMinutes">,
) {
  if (breaches === UNCHECKED) return;
  for (const breach of breaches) {
    if (breach.personId === personId && breach.kind === "exceeds_weekly_max")
      return { over: true, time: formatDayLength(breach.plannedMinutes - breach.maxMinutes) };
  }
  if (!contractedMinutes || plannedMinutes <= contractedMinutes) return;
  const extra = plannedMinutes - contractedMinutes;
  for (const breach of breaches) {
    if (
      breach.personId === personId &&
      (breach.kind === "part_time_year" || breach.kind === "paid_year")
    )
      return {
        over: true,
        time: formatDayLength(Math.min(extra, breach.extraMinutes - breach.maxMinutes)),
      };
  }
  return { over: false, time: formatDayLength(extra) };
}

function partTimeWarning(
  person: RotaWeek["people"][number],
  rules?: import("@waitron/workforce/work-rules").WorkRulesData,
) {
  const { personId } = person;
  const limit = rules?.partTimeYear?.[personId];
  const year = rules?.yearExtra?.[personId];
  if (!limit || !year) return nothing;
  const extraMinutes = year.usedMinutes;
  if (yearTone(extraMinutes, limit.maxMinutes) !== "warning") return nothing;
  const hours = yearHours(extraMinutes, limit.maxMinutes);
  return html`<small class="warning"
    >${tf("staffing.rota.part_near", { hours: annualExtra(hours) })}</small
  >`;
}

export function weekHours(
  label: string | TemplateResult,
  week: RotaWeek,
  breaches: RosterBreach[],
  person: RotaWeek["people"][number],
  rules?: import("@waitron/workforce/work-rules").WorkRulesData,
) {
  const { personId } = person;
  const weekly = breaches
    .filter((b) => b.personId === personId && "weekStart" in b)
    .sort((a, b) => Number(a.kind === "days_off") - Number(b.kind === "days_off"));
  const result = weeklyExtra(breaches, person);
  const partTime = rules && weekContract(rules, personId, week.week)?.rules.fullTime === false;
  const extra =
    result && !result.over
      ? tf(partTime ? "staffing.rota.part_hours" : "staffing.rota.extra_hours", {
          extra: result.time,
        })
      : "";
  const limit = weekly.find((b) => b.kind === "exceeds_weekly_max");
  return html`<small class="hours"
      >${label}${extra ? ` · ${extra}` : ""}${limit ? html` · <span class="danger" style="display: inline-block">${cardWarning(week, limit)}</span>` : nothing}</small
    >${weekly.map((b) =>
      b.kind === "exceeds_weekly_max"
        ? b.allowance
          ? html`<small class="danger">${durationWords(breachText(b))}</small>`
          : nothing
        : html`<small class="danger">${cardWarning(week, b)}</small>`,
    )}${partTimeWarning(person, rules)}`;
}
function areaNotes(host: CardHost, shiftId: string) {
  const shift = shiftOf(host.week, shiftId);
  const breakNote = html`${indexOf(host.week).breaks.has(shiftId) ? html`<small>${breakLabel(host.week)}</small>` : nothing}`;
  if (host.show?.kind === "area" && shift.inactiveName)
    return html`${breakNote}${shiftNotes(host.week, shiftId, false)}`;
  const daily = dailyBreaches(host.breaches, shift.personId, shift.businessDay);
  return html`${breakNote}${shiftNotes(host.week, shiftId)}${warnings(host.week, [...shiftBreaches(host.breaches, shiftId), ...daily])}`;
}

function shiftLink(
  host: CardHost,
  shift: string,
  content: TemplateResult,
  kind?: string,
  slot?: string,
  by = "role",
) {
  const area = host.show?.kind === "area" ? host.show.key : EVERYONE;
  return itemEditLink({
    test: "edit-shift",
    className: "card",
    data: { shift, kind, slot },
    href: rotaPath("week", { week: host.week.week, area, by, shift }),
    disabled: false,
    content,
    open: () => emit(host, "edit-shift", { shiftId: shift }),
  });
}

/** An area's shift card: the given content, then its swap note and warnings. */
export function areaCard(host: CardHost, shiftId: string, content: unknown, kind?: string) {
  return host.editable
    ? shiftLink(host, shiftId, html`${content}${areaNotes(host, shiftId)}`, kind)
    : html`<div class="card" data-shift=${shiftId} data-kind=${kind ?? nothing}>
        ${content}${areaNotes(host, shiftId)}
      </div>`;
}

export function roleCards(
  host: CardHost & { show: Show },
  day: RotaWeek["days"][number],
  roleId: string,
) {
  const { week, show } = host;
  const areas = rotaModel(week, show, "role").roleAreas.get(roleId)!;
  const cards: { start: number; end: number; name: string; card: TemplateResult }[] = [];
  for (const { area, match } of day.areas) {
    const key = areaKey(area);
    if (!areas.has(key)) continue;
    const label =
      areas.size > 1
        ? html`<small>${week.areas.find((a) => areaKey(a.area) === key)?.name}</small>`
        : nothing;
    for (const { slot, status } of match.slots)
      if (slot.staffRoleId === roleId)
        cards.push({
          start: slot.start,
          end: slot.end,
          name: status.kind === "unfilled" ? "" : personName(week, status.shiftId),
          card: slotCard(host, slot, status, day.cutover, label),
        });
    for (const id of match.over) {
      const shift = shiftOf(week, id);
      if (shift.staffRoleId === roleId)
        cards.push({
          start: shift.start,
          end: shift.end,
          name: personName(week, id),
          card: overCard(host, shift, label),
        });
    }
  }
  return cards.sort(compareRoleCards).map((c) => c.card);
}

/** A slot in an area: dashed with "Fill" while unfilled, else its time and person. */
export function slotCard(
  host: CardHost,
  slot: Slot,
  status: SlotStatus,
  cutover: string,
  label: TemplateResult | typeof nothing,
) {
  const assigned =
    status.kind === "unfilled"
      ? html`·
          <strong>${t(host.editable ? "staffing.rota.fill" : "staffing.rota.unfilled")}</strong
          >${label}`
      : html` <strong>${personName(host.week, status.shiftId)}</strong>${label}
          ${status.kind === "partly_uncovered" ? html`<small class="danger">${tf("staffing.rota.uncovered", { times: status.uncovered.map((u) => formatTimeRange(clockAt(u.start, cutover), clockAt(u.end, cutover))).join(", ") })}</small>` : nothing}
          ${status.outsideRole ? html`<small class="warning">${t("staffing.rota.outside_role")}</small>` : nothing}
          ${areaNotes(host, status.shiftId)}`;
  const content = html`<span>${formatTimeRange(slot.startsAt, slot.endsAt)}</span> ${assigned}`;
  if (!host.editable)
    return html`<div class="card" data-kind=${status.kind} data-slot=${slot.key}>${content}</div>`;
  if (status.kind !== "unfilled")
    return shiftLink(host, status.shiftId, content, status.kind, slot.key);
  return html`<button
    class="card"
    data-kind=${status.kind}
    data-slot=${slot.key}
    @click=${(e: Event) => emit(host, "pick-slot", { slot, anchor: e.currentTarget as HTMLElement })}
  >
    ${content}
  </button>`;
}

/** A shift beyond its area's slots for its staff role. */
export function overCard(host: CardHost, s: Shift, label: TemplateResult | typeof nothing) {
  return areaCard(
    host,
    s.shiftId,
    html`${shiftTime(s)} <strong>${personName(host.week, s.shiftId)}</strong>${label}<small
        >${t("staffing.rota.over")}</small
      >`,
    "over",
  );
}

/** A shift in no slot, saying when it belongs to the week before or after. */
export function notInSlotCard(host: CardHost, n: { shiftId: string; outsideWeek: boolean }) {
  const s = shiftOf(host.week, n.shiftId);
  return areaCard(
    host,
    n.shiftId,
    html`${shiftTime(s)}
      <strong>${personName(host.week, n.shiftId)}</strong
      >${n.outsideWeek ? html`<small class="note">${t(s.businessDay < host.week.week ? "staffing.rota.previous_week" : "staffing.rota.next_week")}</small>` : nothing}`,
  );
}

/** A shift card in Person: the staff role's colour, time, "Area · Role" and warnings. */
export function personShiftCard(host: CardHost, shift: Shift): TemplateResult {
  const week = host.week;
  const area = week.areas.find((a) => shift.area && areaKey(a.area) === areaKey(shift.area));
  const staffRole = week.staffRoles.find((r) => r.id === shift.staffRoleId);
  const overflow = shift.businessDay < week.week || shift.businessDay > week.days[6]!.businessDay;
  const index = indexOf(week);
  const over = index.over.has(shift.shiftId);
  const uncovered = index.uncovered.get(shift.shiftId) ?? [];
  const content = html`<span
      >${staffRole ? html`<span class="swatch" data-colour=${staffRole.colour}></span>` : nothing}${shiftTime(shift)}</span
    ><small
      >${area?.name ?? t("staffing.rota.not_in_slot")}${staffRole && staffRole.name !== area?.name ? ` · ${staffRole.name}` : ""}${index.breaks.has(shift.shiftId) ? ` · ${breakLabel(week)}` : ""}</small
    >
    ${overflow ? html`<small>${t(shift.businessDay < week.week ? "staffing.rota.previous_week" : "staffing.rota.next_week")}</small>` : nothing}
    ${over ? html`<small>${t("staffing.rota.over")}</small>` : nothing}
    ${uncovered.length > 0 ? html`<small class="danger">${tf("staffing.rota.uncovered", { times: uncovered.join(", ") })}</small>` : nothing}
    ${staffRole && !index.people.get(shift.personId)?.staffRoleIds.includes(staffRole.id) ? html`<small class="warning">${t("staffing.rota.outside_role")}</small>` : nothing}
    ${shiftNotes(week, shift.shiftId)}
    ${warnings(week, shiftBreaches(host.breaches, shift.shiftId))}`;
  const kind = over ? "over" : uncovered.length > 0 ? "partly_uncovered" : nothing;
  return host.editable
    ? shiftLink(
        host,
        shift.shiftId,
        content,
        kind === nothing ? undefined : kind,
        undefined,
        "person",
      )
    : html`<div class="card" data-shift=${shift.shiftId} data-kind=${kind}>${content}</div>`;
}

/** A person's shifts drawn on a day: those of that business day, and those in no slot there. */
export function leaveLabel(week: RotaWeek, personId: string, businessDay: string) {
  return onLeave(week, personId, businessDay)
    ? html`<small>${capitaliseFirst(t("staffing.rota.leave"), currentLocale())}</small>`
    : nothing;
}

export function personDayShifts(week: RotaWeek, personId: string, day: RotaWeek["days"][number]) {
  return week.shifts.filter(
    (s) =>
      s.personId === personId &&
      (s.businessDay === day.businessDay || day.notInSlot.some((n) => n.shiftId === s.shiftId)),
  );
}
