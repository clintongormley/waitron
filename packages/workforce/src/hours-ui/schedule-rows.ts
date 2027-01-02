import { EMPTY_REQUIRED } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { addDay, calendarDateKey, keepTimesTogether } from "@waitron/shared";
import { css, html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { ShiftWork } from "../contract-hours.js";
import type { PersonAbsenceRow, PersonSwapRow } from "../schedule-reads.js";
import type { ShiftTiming } from "../shift-swaps.js";
import { bookingDates, hoursText } from "./strings.js";
import { formatScheduledShift, hasFutureSwapShifts, shiftWorkLines } from "./time.js";

type ScheduleShift = ShiftTiming &
  ShiftWork & { id: string; description: string | null; timeZone?: string };
type ScheduleSwap = Pick<
  PersonSwapRow,
  | "id"
  | "otherPersonName"
  | "direction"
  | "status"
  | "declineReason"
  | "paused"
  | "fromShift"
  | "toShiftId"
  | "toShift"
>;
type ScheduleAbsence = Pick<
  PersonAbsenceRow,
  "id" | "kind" | "startsOn" | "endsOn" | "previousEndsOn" | "status" | "declineReason"
>;

const SWAP_STATUS = {
  requested: "schedule.swap_requested",
  accepted: "schedule.swap_accepted",
  approved: "attendance.approved",
  rejected: "attendance.declined",
} as const;
const ABSENCE_STATUS = {
  requested: "schedule.absence_requested",
  approved: "schedule.absence_approved",
  rejected: "schedule.absence_declined",
  cancelled: "hours.cancelled_leave",
} as const;

/** The half-open `[from, to)` dates to read shifts for. It opens the day before the device's own
 * date, so a shift still running after midnight is read. */
export function scheduleWindow(): { from: string; to: string } {
  const today = calendarDateKey(Date.now());
  return { from: addDay(today, -1), to: addDay(today, 14) };
}

export const scheduleRowStyles = css`
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
  }
  li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    padding: var(--wt-space-2) var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    color: var(--wt-color-text);
  }
  li:has(> .reason) {
    display: grid;
    grid-template-columns: 1fr auto;
    row-gap: var(--wt-space-1);
  }
  .reason {
    display: block;
    grid-column: 1 / -1;
    white-space: pre-line;
  }
  .meta {
    overflow-wrap: anywhere;
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .shift-part {
    display: inline-block;
    max-inline-size: 100%;
  }
`;

export function shiftLabel(shift: ScheduleShift, locale: string): string {
  const { date, timeRange } = formatScheduledShift(shift, locale);
  const time = `${date} ${timeRange}`;
  return shift.description ? `${time} · ${shift.description}` : time;
}

export function shiftRows(
  shifts: readonly ScheduleShift[],
  locale: string,
  empty: (message: string) => unknown = emptyReadMessage,
) {
  const now = Date.now();
  const shown = shifts.filter((shift) => Date.parse(shift.endsAt) > now);
  if (shown.length === 0) return empty(hoursText(locale, "schedule.shifts_empty"));
  return html`<ul>
    ${shown.map(
      (shift) =>
        html`<li class="shift" data-shift=${shift.id} data-test=${`shift-${shift.id}`}>
          <div>
            ${shiftLabel(shift, locale)}
            ${shiftWorkLines(shift, locale, shift.timeZone).map((line) => html`<div class="meta">${keepTimesTogether(line)}</div>`)}
          </div>
        </li>`,
    )}
  </ul>`;
}

const toAnswer = (swap: ScheduleSwap) =>
  swap.direction === "offered_to_me" && swap.status === "requested";

/** Open swaps, and decided ones with a shift still to come, the offers to answer first. */
function shownSwaps(swaps: readonly ScheduleSwap[]) {
  const now = Date.now();
  const shown = swaps.filter(
    (swap) =>
      swap.status === "requested" ||
      swap.status === "accepted" ||
      [swap.fromShift, swap.toShift].some((shift) => shift && Date.parse(shift.startsAt) > now),
  );
  return [...shown.filter(toAnswer), ...shown.filter((swap) => !toAnswer(swap))];
}

function swapShift(shift: ShiftTiming | null, locale: string) {
  if (!shift) return hoursText(locale, "schedule.shift_time_unavailable");
  const { date, timeRange } = formatScheduledShift(shift, locale);
  return html`<span class="shift-part">${date}</span> <span class="shift-part">${timeRange}</span>`;
}

function declineReason(reason: string | undefined, locale: string) {
  return reason
    ? html`<span class="meta reason">${hoursText(locale, "hours.quoted_reason", { reason })}</span>`
    : nothing;
}

/** `paused` is the screen's own sentence for `swap.shift_unavailable`. */
export function swapRows(
  swaps: readonly ScheduleSwap[],
  locale: string,
  { busy, accept, paused }: { busy: boolean; accept: (swapId: string) => void; paused: string },
  empty: (message: string) => unknown = emptyReadMessage,
) {
  const shown = shownSwaps(swaps);
  if (shown.length === 0) return empty(hoursText(locale, "schedule.swaps_empty"));
  return html`<ul>
    ${repeat(
      shown,
      (swap) => swap.id,
      (swap) =>
        html`<li class="swap" data-swap=${swap.id} data-test=${`swap-${swap.id}`}>
          <div>
            ${swap.otherPersonName} ·
            <span class="meta"
              >${hoursText(locale, `schedule.${swap.direction}`)} ·
              ${hoursText(locale, SWAP_STATUS[swap.status])}</span
            >
            ${
              swap.fromShift || !swap.paused
                ? html`<div class="meta">${swapShift(swap.fromShift, locale)}</div>`
                : nothing
            }
            ${
              swap.toShiftId !== null && (swap.toShift || !swap.paused)
                ? html`<div class="meta">
                    ${hoursText(locale, "schedule.return_shift")}:
                    ${swapShift(swap.toShift, locale)}
                  </div>`
                : nothing
            }
            ${swap.paused ? html`<div class="meta">${paused}</div>` : nothing}
            ${declineReason(swap.declineReason, locale)}
          </div>
          ${
            toAnswer(swap) && !swap.paused && hasFutureSwapShifts(swap)
              ? html`<wt-button
                  class="accept"
                  variant="primary"
                  data-test=${`accept-${swap.id}`}
                  ?disabled=${busy}
                  @click=${() => accept(swap.id)}
                  >${hoursText(locale, "attendance.accept")}</wt-button
                >`
              : nothing
          }
        </li>`,
    )}
  </ul>`;
}

export function absenceRows(
  absences: readonly ScheduleAbsence[],
  locale: string,
  empty: (message: string) => unknown = emptyReadMessage,
) {
  if (absences.length === 0) return empty(hoursText(locale, "schedule.absences_empty"));
  return html`<ul>
    ${absences.map(
      (absence) =>
        html`<li class="absence" data-absence=${absence.id} data-test=${`absence-${absence.id}`}>
          <span
            >${hoursText(locale, `schedule.kind.${absence.kind}`)} ·
            ${bookingDates(absence.startsOn, absence.endsOn, locale)}</span
          >
          <span class="meta">${hoursText(locale, ABSENCE_STATUS[absence.status])}</span>
          ${
            absence.previousEndsOn
              ? html`<span class="reason meta"
                  >${hoursText(locale, "hours.leave_before", {
                    dates: bookingDates(absence.startsOn, absence.previousEndsOn, locale),
                  })}</span
                >`
              : nothing
          }
          ${declineReason(absence.declineReason, locale)}
        </li>`,
    )}
  </ul>`;
}

export function coverChecks(draft: {
  fromShiftId: string;
  toPersonId: string;
}): Record<string, string> {
  return {
    ...(draft.fromShiftId === "" && { fromShiftId: EMPTY_REQUIRED }),
    ...(draft.toPersonId === "" && { toPersonId: EMPTY_REQUIRED }),
  };
}

export function absenceChecks(
  { startsOn, endsOn }: { startsOn: string; endsOn: string },
  locale: string,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (startsOn === "") errors.startsOn = EMPTY_REQUIRED;
  if (endsOn === "") errors.endsOn = EMPTY_REQUIRED;
  else if (endsOn < startsOn) errors.endsOn = hoursText(locale, "schedule.absence_to_before_from");
  return errors;
}
