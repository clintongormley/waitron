import type { ComboboxOption } from "@waitron/ui/src/components/wt-combobox.js";
import { currentLocale } from "@waitron/dashboard-kit";
import { createLabelComparator } from "@waitron/shared";
import { HOLDS_TABLES } from "../holds-tables.js";
import { t, tf } from "./strings.js";
import type { Booking, DashboardTable, NamedTable } from "./client.js";

/** What the Table list holds as chosen: nothing while Waitron chooses, one zone it keeps to, a
 * person's own tables, or `NO_TABLE`. */
export type TableChoice = string[];

const ZONE = "zone:";
/** Staff chose the table, and the booking holds none now. */
const NO_TABLE = "none";

export function choiceZone(choice: TableChoice): string | null {
  return choice[0]?.startsWith(ZONE) ? choice[0].slice(ZONE.length) : null;
}

export function waitronChooses(choice: TableChoice): boolean {
  return choice.length === 0 || choiceZone(choice) !== null;
}

export const holdsNoTable = (choice: TableChoice): boolean => choice[0] === NO_TABLE;

/** A removed table leaves only its name, without an id. */
export function hasAssignedTable(booking: Pick<Booking, "tables">): boolean {
  return booking.tables.some(({ id }) => id !== null);
}

/** A booking or a guest's request whose party has not come. */
export function isComing({ status }: Pick<Booking, "status">): boolean {
  return HOLDS_TABLES.some((holds) => holds === status);
}

export function keepsTables(booking: Pick<Booking, "status">): boolean {
  return isComing(booking) || booking.status === "seated";
}

/** The tables to show a booking at: none while it waits with only removed ones. */
export function shownTables(booking: Pick<Booking, "status" | "tables">): Booking["tables"] {
  return isComing(booking) && !hasAssignedTable(booking) ? [] : booking.tables;
}

export function storedChoice(booking: Booking | null): TableChoice {
  if (booking?.chosenBy === "waitron")
    return booking.wantedZoneId ? [`${ZONE}${booking.wantedZoneId}`] : [];
  if (booking?.chosenBy === "person" && !hasAssignedTable(booking)) return [NO_TABLE];
  return booking?.tables.flatMap(({ id }) => id ?? []) ?? [];
}

export function sentChoice(choice: TableChoice): {
  tables?: string[] | null;
  zoneId?: string | null;
} {
  if (holdsNoTable(choice)) return {};
  return { tables: waitronChooses(choice) ? null : choice, zoneId: choiceZone(choice) };
}

/** What the closed list says when saving gives none of the tables staff chose, but others. */
export function chosenInstead(choice: TableChoice, given: readonly NamedTable[]): string {
  if (waitronChooses(choice) || holdsNoTable(choice)) return "";
  if (!given.length || given.some(({ id }) => choice.includes(id))) return "";
  return `${t("booking.table_waitron")}: ${given.map(({ name }) => name).join(", ")}`;
}

/** `others` are tables to name that today's floor does not hold; `chosen` are the ones Waitron
 * would give the booking now, named only on the row in `choice`; `wanted` is the zone it was saved
 * to keep to, listed even when no other booking could ask for it; `noTable` offers
 * "No table", for a booking saved that way, read as "Waitron chooses: 12" while it is in `choice` and
 * `chosen` names a table; closed tables and their zones are left out, but for what is chosen and
 * `wanted`. */
export function tableOptions(
  tables: readonly DashboardTable[],
  choice: TableChoice,
  others: readonly NamedTable[],
  chosen: readonly NamedTable[],
  wanted: string | null,
  noTable: boolean,
  closedTables: readonly string[],
): ComboboxOption[] {
  const offered = tables.filter(({ orderStart }) => orderStart !== "counter");
  const names = chosen.map(({ name }) => name).join(", ");
  const waitron = (value: string, label: string): ComboboxOption => ({
    value,
    label,
    valueLabel: names && value === (choice[0] ?? "") ? `${label}: ${names}` : label,
    fixed: true,
    exclusive: true,
  });
  const zones = new Map<string, string>();
  for (const { zoneId, zone } of offered) if (zone) zones.set(zoneId, zone);
  const zoneLines = zones.size > 1 ? zones : new Map<string, string>();
  const compare = createLabelComparator(currentLocale());
  if (wanted !== null && !zoneLines.has(wanted))
    zoneLines.set(wanted, tables.find(({ zoneId }) => zoneId === wanted)?.zone ?? "");
  for (const { id, zoneId } of offered)
    if (closedTables.includes(id) && zoneId !== wanted && zoneId !== choiceZone(choice))
      zoneLines.delete(zoneId);
  const open = ({ id }: { id: string }) => choice.includes(id) || !closedTables.includes(id);
  return [
    ...(noTable
      ? [
          {
            ...waitron(NO_TABLE, t("booking.table_none")),
            ...(names &&
              holdsNoTable(choice) && { valueLabel: `${t("booking.table_waitron")}: ${names}` }),
          },
        ]
      : []),
    waitron("", t("booking.table_waitron")),
    ...[...zoneLines]
      .sort(([, a], [, b]) => compare(a, b))
      .map(([id, zone]) =>
        waitron(
          `${ZONE}${id}`,
          zone ? tf("booking.table_waitron_in", { zone }) : t("booking.table_waitron"),
        ),
      ),
    ...offered.filter(open).map(({ id, label, seats }) => ({
      value: id,
      label: seats
        ? `${label} · ${seats === 1 ? t("booking.one_seat") : tf("booking.seats", { count: String(seats) })}`
        : label,
      valueLabel: label,
    })),
    ...others
      .filter(({ id }) => !offered.some((table) => table.id === id))
      .filter(open)
      .map(({ id, name }) => ({ value: id, label: name })),
  ];
}
