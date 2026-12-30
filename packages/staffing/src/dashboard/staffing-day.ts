import { currentLocale } from "@waitron/dashboard-kit";
import { capitaliseFirst, formatTimeRange } from "@waitron/shared";
import {
  CopyChooser,
  columnMenu,
  type PaintGridHost,
  joinPlacedRanges,
  type PainterDay,
  type PainterDayRow,
} from "@waitron/venue-service/painter";
import { sameBlocks, copyDay, drawnSpan, lanesWithinRole } from "../block-model.js";
import { blockFitsDay, type StaffingBlock } from "../slots.js";
import { t, tf } from "./strings.js";
import type { StaffingGuideRange, StaffRole } from "../staffing-types.js";
import { formatStaffingBlock } from "./format.js";
import type { StaffingColumn } from "./staffing-grid.js";

export const dayHeading = (label: string) => capitaliseFirst(label, currentLocale());
export function staffingDay(
  column: StaffingColumn,
  label: string,
  day: readonly StaffingBlock[],
  cutover: string,
  roles: readonly StaffRole[],
  edit?: (index: number) => void,
): PainterDay & { title: string; rows: PainterDayRow[]; indices: number[] } {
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
    name: [role?.name, `×\u00a0${block.headcount}`].filter(Boolean).join("\u00a0"),
    times: formatTimeRange(block.startsAt, block.endsAt),
    colour: role?.colour,
    open: edit ? () => edit(index) : undefined,
  }));
  if (!rows.length) rows.push({ name: t("staffing.grid.empty"), muted: true });
  const title = dayHeading(column.label);
  const name = [
    title,
    ...(items.length ? [] : [t("staffing.grid.empty")]),
    ...items.map(({ block, role }) => formatStaffingBlock(block, role?.name).spokenText),
  ].join(", ");
  return {
    key: column.key,
    label,
    title,
    name,
    blocks,
    rows,
    indices: items.map((item) => item.index),
  };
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

export function staffingActions(
  host: PaintGridHost,
  columns: () => readonly StaffingColumn[],
  days: () => ReadonlyMap<string, readonly StaffingBlock[] | null>,
  change: (key: string, blocks: StaffingBlock[] | null, source: string) => void,
  modal = false,
) {
  function apply(key: string, blocks: StaffingBlock[] | null, source = key) {
    if (!sameBlocks(days().get(key), blocks)) change(key, blocks, source);
  }
  const chooser = new CopyChooser(host, {
    modal,
    columns,
    trigger: (key) =>
      host.renderRoot.querySelector<HTMLElement>(
        modal ? ".day-heading wt-row-actions" : `.heading[data-column="${key}"] wt-row-actions`,
      ),
    refusal: (from, to) => {
      const blocks = days().get(from) ?? [];
      for (const key of to) {
        const { label, cutover } = columns().find((column) => column.key === key)!;
        if (cutover !== undefined && blocks.some((block) => !blockFitsDay(block, cutover)))
          return tf("staffing.grid.copy_crosses_start", { date: label });
      }
      return undefined;
    },
    copy: (from, to) => {
      const copied = copyDay(days(), from, to);
      for (const key of to) apply(key, copied.get(key)!, from);
    },
  });
  return {
    chooser,
    menu: ({ key, label }: StaffingColumn, followable: boolean) =>
      columnMenu(
        label,
        {
          copy: columns().length > 1 ? () => void chooser.open(key) : undefined,
          clear: () => apply(key, []),
        },
        followable
          ? [
              {
                icon: "menu-follow-season",
                label: t("staffing.grid.follow_season"),
                select: () => apply(key, null),
              },
            ]
          : [],
      ),
  };
}
