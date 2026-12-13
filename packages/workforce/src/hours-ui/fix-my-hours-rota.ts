import { css, html, nothing } from "lit";
import { formatTimeRange } from "@waitron/shared";
import type { AttendanceDayView } from "../attendance-contract.js";
import { openedRows, type FixRow } from "./fix-my-hours-rows.js";
import { hoursText } from "./strings.js";
import { shortAttendanceLabel, storedAttendanceTime } from "./time.js";
import "@waitron/ui/src/components/wt-choice-tile.js";

interface WallTime {
  date: string;
  time: string;
  /** Which of a repeated hour's two times it is, on the day the clocks go back. */
  offset: string;
}

export interface RotaButton {
  range: string;
  /** The indices, among the opened rows, of the clock-in and clock-out rows the button fills. */
  in: number;
  out: number;
  starts: WallTime;
  ends: WallTime;
}

const wall = (at: string, offset: number): WallTime => {
  const stored = storedAttendanceTime(at, offset);
  return { date: stored.slice(0, 10), time: stored.slice(11, 16), offset: String(offset) };
};

const minutes = ({ date, time }: Pick<WallTime, "date" | "time">) =>
  Date.parse(`${date}T${time}:00Z`) / 60_000;

/** An empty time is no distance, so a shift still to be filled is as near as can be. */
const distance = (row: FixRow, rota: WallTime) =>
  row.time ? Math.abs(minutes(row) - minutes(rota)) : 0;

/** The first of the items with the smallest distance. */
const closest = <T>(items: T[], away: (item: T) => number) =>
  items.reduce<T | undefined>(
    (best, item) => (best === undefined || away(item) < away(best) ? item : best),
    undefined,
  );

/**
 * A button per rota shift, filling the clocked-in pair whose opened times are nearest it. A pair
 * with a time in it belongs to its closest rota shift, so any other rota shift nearest it has no
 * button.
 */
export function rotaButtons(
  day: Pick<AttendanceDayView, "date" | "rotaShifts">,
  opened: FixRow[],
): RotaButton[] {
  const pairs = opened.flatMap((row, index) => {
    if (row.kind !== "in") return [];
    const out = opened.findIndex(({ kind, shift }) => kind === "out" && shift === row.shift);
    return out < 0 ? [] : [{ in: index, out }];
  });
  const label = (at: string, offset: number) =>
    shortAttendanceLabel(storedAttendanceTime(at, offset), day.date);
  const rotas = (day.rotaShifts ?? []).map((shift) => ({
    range: formatTimeRange(
      label(shift.startsAt, shift.startsOffsetMinutes),
      label(shift.endsAt, shift.endsOffsetMinutes),
    ),
    starts: wall(shift.startsAt, shift.startsOffsetMinutes),
    ends: wall(shift.endsAt, shift.endsOffsetMinutes),
  }));
  const away = (pair: (typeof pairs)[number], rota: (typeof rotas)[number]) =>
    distance(opened[pair.in]!, rota.starts) + distance(opened[pair.out]!, rota.ends);
  return rotas.flatMap((rota) => {
    const nearest = closest(pairs, (pair) => away(pair, rota));
    if (!nearest) return [];
    const recorded = opened[nearest.in]!.time || opened[nearest.out]!.time;
    if (recorded && closest(rotas, (other) => away(nearest, other)) !== rota) return [];
    return [{ ...rota, ...nearest }];
  });
}

export function rotaPressed(rows: FixRow[], button: RotaButton): boolean {
  const same = (row: FixRow | undefined, rota: WallTime) =>
    row?.date === rota.date && row.time === rota.time && row.offset === rota.offset;
  const opened = openedRows(rows);
  return same(opened[button.in], button.starts) && same(opened[button.out], button.ends);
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
  .rota wt-choice-tile::part(label) {
    font-variant-numeric: tabular-nums;
  }
`;
