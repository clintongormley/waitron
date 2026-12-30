import { formatTimeRange } from "@waitron/shared";
import {
  joinPlacedRanges,
  type PainterDay,
  type PainterDayRow,
} from "@waitron/venue-service/painter";
import { drawnSpan, lanesWithinRole } from "../block-model.js";
import type { StaffingBlock } from "../slots.js";
import { t, tf } from "./strings.js";
import type { StaffingGuideRange, StaffRole } from "../staffing-types.js";
import { formatStaffingBlock } from "./format.js";
import type { StaffingColumn } from "./staffing-grid.js";

export function staffingDay(
  column: StaffingColumn,
  label: string,
  day: readonly StaffingBlock[],
  cutover: string,
  roles: readonly StaffRole[],
  edit?: (index: number) => void,
): PainterDay & { title: string; rows: PainterDayRow[] } {
  const lanes = lanesWithinRole(day, cutover);
  const items = day
    .map((block, index) => {
      const role = roles.find((r) => r.id === block.staffRoleId);
      return { block, index, role, ...drawnSpan(block, cutover) };
    })
    .sort((a, b) => a.start - b.start);
  const blocks = items.map(({ start, end, role, index }) => ({
    start,
    end,
    colour: role?.colour ?? ("grey" as const),
    ...lanes[index]!,
  }));
  const rows: PainterDayRow[] = items.map(({ block, role, index }) => ({
    name: [role?.name, `×${block.headcount}`].filter(Boolean).join(" "),
    times: formatTimeRange(block.startsAt, block.endsAt),
    colour: role?.colour,
    open: edit ? () => edit(index) : undefined,
  }));
  if (!rows.length) rows.push({ name: t("staffing.grid.empty"), muted: true });
  const title = column.label;
  const name = [
    title,
    ...(items.length ? [] : [t("staffing.grid.empty")]),
    ...items.map(({ block, role }) => formatStaffingBlock(block, role?.name).spokenText),
  ].join(", ");
  return { key: column.key, label, title, name, blocks, rows };
}

export function serviceTimes(
  guides: readonly StaffingGuideRange[],
  cutover: string,
  station: boolean,
) {
  if (!guides.length) return t(station ? "staffing.grid.no_orders" : "staffing.grid.closed");
  const hours = joinPlacedRanges(guides.map((g) => ({ ...g, ...drawnSpan(g, cutover) })))
    .map((g) => formatTimeRange(g.startsAt, g.endsAt))
    .join(" · ");
  return tf(station ? "staffing.grid.orders" : "staffing.grid.open", { hours });
}
