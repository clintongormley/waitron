import { css, html, nothing } from "lit";
import { TIME_RANGE_SEPARATOR } from "@waitron/shared";
import type { AttendanceDayView } from "../attendance-contract.js";
import type { FixRow } from "./fix-my-hours-rows.js";
import { hoursText } from "./strings.js";
import { shortAttendanceLabel, storedAttendanceTime } from "./time.js";
import "@waitron/ui/src/components/wt-choice-tile.js";

interface WallTime {
  date: string;
  time: string;
}

export interface RotaButton {
  range: string;
  /** The indices of the clock-in and clock-out rows the button fills. */
  in: number;
  out: number;
  starts: WallTime;
  ends: WallTime;
}

const wall = (at: string, offset: number): WallTime => {
  const stored = storedAttendanceTime(at, offset);
  return { date: stored.slice(0, 10), time: stored.slice(11, 16) };
};

const minutes = ({ date, time }: WallTime) => Date.parse(`${date}T${time}:00Z`) / 60_000;

/** An empty time is no distance, so a shift still to be filled is as near as can be. */
const distance = (row: FixRow, rota: WallTime) =>
  row.time ? Math.abs(minutes(row) - minutes(rota)) : 0;

/** One button per rota shift, filling the clocked-in pair whose opened times are nearest it. */
export function rotaButtons(
  day: Pick<AttendanceDayView, "date" | "rotaShifts">,
  opened: FixRow[],
): RotaButton[] {
  const pairs = opened.flatMap((row, index) => {
    if (row.kind !== "in") return [];
    const out = opened.findIndex(({ kind, shift }) => kind === "out" && shift === row.shift);
    return out < 0 ? [] : [{ in: index, out }];
  });
  return (day.rotaShifts ?? []).flatMap((shift) => {
    const starts = wall(shift.startsAt, shift.startsOffsetMinutes);
    const ends = wall(shift.endsAt, shift.endsOffsetMinutes);
    const away = (pair: (typeof pairs)[number]) =>
      distance(opened[pair.in]!, starts) + distance(opened[pair.out]!, ends);
    const nearest = pairs.reduce<(typeof pairs)[number] | undefined>(
      (best, pair) => (!best || away(pair) < away(best) ? pair : best),
      undefined,
    );
    if (!nearest) return [];
    const label = (at: string, offset: number) =>
      shortAttendanceLabel(storedAttendanceTime(at, offset), day.date);
    return [
      {
        range: `${label(shift.startsAt, shift.startsOffsetMinutes)}${TIME_RANGE_SEPARATOR}${label(shift.endsAt, shift.endsOffsetMinutes)}`,
        ...nearest,
        starts,
        ends,
      },
    ];
  });
}

export function rotaPressed(rows: FixRow[], button: RotaButton): boolean {
  const same = (row: FixRow | undefined, rota: WallTime) =>
    row?.date === rota.date && row.time === rota.time;
  return same(rows[button.in], button.starts) && same(rows[button.out], button.ends);
}

export function rotaPills(
  buttons: RotaButton[],
  rows: FixRow[],
  context: { locale: string; disabled: boolean; press(button: RotaButton): void },
) {
  if (!buttons.length) return nothing;
  return html`<div class="rota">
    ${buttons.map(
      (button) =>
        html`<wt-choice-tile
          variant="pill"
          .label=${hoursText(context.locale, "hours.rota_button", { time: button.range })}
          .selected=${rotaPressed(rows, button)}
          .disabled=${context.disabled}
          @click=${() => context.press(button)}
        ></wt-choice-tile>`,
    )}
  </div>`;
}

export const rotaPillStyles = css`
  .rota {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
`;
