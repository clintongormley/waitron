import { html, nothing } from "lit";
import { formatTimeRange } from "@waitron/shared";
import { dateLabel } from "./format.js";
import { areaKey, type AreaRef } from "../slots.js";
import type { RotaWeek } from "../staffing-types.js";
import { shiftTime } from "./rota-format.js";
import { t, tf } from "./strings.js";

type Assignment = { businessDay: string; start: number; end: number; shiftId?: string };

export function areaName(week: RotaWeek, area: AreaRef | null) {
  return (
    week.areas.find((a) => area && areaKey(a.area) === areaKey(area))?.name ??
    t("staffing.rota.not_in_slot")
  );
}
export function otherShift(week: RotaWeek, shift: RotaWeek["shifts"][number]) {
  return [shiftTime(shift), areaName(week, shift.area)].join(" · ");
}
export function onLeave(week: RotaWeek, personId: string, businessDay: string) {
  return week.absences.some(
    (a) => a.personId === personId && a.startsOn <= businessDay && a.endsOn >= businessDay,
  );
}

export function conflicts(week: RotaWeek, personId: string, assignment: Assignment) {
  const { businessDay, shiftId } = assignment;
  const cutover =
    week.days.find((d) => d.businessDay === businessDay)?.cutover ?? week.days[0]!.cutover;
  const dayStart = Date.parse(businessDay + "T" + cutover + ":00Z");
  const start = dayStart + assignment.start * 60000;
  const end = dayStart + assignment.end * 60000;
  const leave = onLeave(week, personId, businessDay);
  const overlapping = week.shifts.filter(
    (s) =>
      s.shiftId !== shiftId &&
      s.personId === personId &&
      Date.parse(s.startsAt) + s.startsOffsetMinutes * 60000 < end &&
      Date.parse(s.endsAt) + s.endsOffsetMinutes * 60000 > start,
  );
  return { leave, overlapping };
}

export function conflict(week: RotaWeek, personId: string, assignment: Assignment, picker = false) {
  const { leave, overlapping } = conflicts(week, personId, assignment);
  return [
    leave && t("staffing.rota.leave"),
    overlapping.length > 0 &&
      tf(picker ? "staffing.rota.working" : "staffing.rota.also", {
        times: overlapping.map((s) => (picker ? shiftTime(s) : otherShift(week, s))).join(", "),
      }),
  ]
    .filter(Boolean)
    .join(" · ");
}

export function assignmentQuestion(
  week: RotaWeek,
  personId: string,
  assignment: Assignment & {
    area: AreaRef | null;
    staffRoleId: string;
    startsAt: string;
    endsAt: string;
  },
  swap = false,
) {
  const { leave, overlapping } = conflicts(week, personId, assignment);
  if (!leave && !overlapping.length && !swap) return;
  const name = week.people.find((p) => p.personId === personId)?.name ?? "";
  const shift = [
    dateLabel(assignment.businessDay),
    areaName(week, assignment.area),
    week.staffRoles.find((r) => r.id === assignment.staffRoleId)?.name,
    formatTimeRange(assignment.startsAt, assignment.endsAt),
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    heading:
      leave || overlapping.length
        ? tf("staffing.rota.give", { name })
        : t("staffing.shift.swap_heading"),
    body: html`<p>${shift}</p>
      ${leave ? html`<p>${t("staffing.rota.away")}</p>` : nothing}
      ${overlapping.map((s) => html`<p>${tf("staffing.rota.already", { times: otherShift(week, s) })}</p>`)}
      ${swap ? html`<p>${t("staffing.shift.swap_changed")}</p>` : nothing}`,
  };
}

export function confirmAssignment(
  question: NonNullable<ReturnType<typeof assignmentQuestion>>,
  fill: boolean,
  cancel: () => void,
  accept: () => void,
) {
  return html`<wt-modal open size="compact" heading=${question.heading} @wt-close=${cancel}>
    ${question.body}
    <wt-form-actions slot="footer">
      <wt-button
        slot="cancel"
        variant="secondary"
        data-test="keep"
        @click=${(event: Event) => void (event.currentTarget as HTMLElement).closest("wt-modal")!.requestClose("cancel")}
        >${t("staffing.role.cancel")}</wt-button
      >
      <wt-button variant="primary" data-test=${fill ? "confirm-fill" : "confirm"} @click=${accept}
        >${t(fill ? "staffing.rota.fill" : "staffing.role.save")}</wt-button
      >
    </wt-form-actions>
  </wt-modal>`;
}

export { keepTimesTogether } from "@waitron/shared";
