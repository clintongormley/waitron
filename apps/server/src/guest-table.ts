import { readPaymentsSettings } from "@waitron/payments";
import { readBillBalance } from "./bill-balance.js";
import { eq, sql } from "drizzle-orm";
import { diningTables, parties, floorZones, tableMerges, type Transaction } from "@waitron/db";
import type { FloorAnnotator } from "@waitron/module";
import { AppError } from "@waitron/shared";
import { readLiveDocuments } from "@waitron/menu";
import { VENUE_SERVICE } from "./modules.js";
import { tableCondition } from "./working-order-table-state.js";

export async function currentGuestMenu(tx: Transaction, zoneId: string, at: Date) {
  const running = await VENUE_SERVICE.resolveZoneMainMenu(tx, zoneId, at);
  const current = running && (await readLiveDocuments(tx, [running])).get(running);
  const state = !current
    ? "outside_hours"
    : (await VENUE_SERVICE.closedZoneIdsAt(tx, at, [zoneId])).has(zoneId)
      ? "area_closed"
      : "open";
  return { running, current, state } as const;
}

export async function guestTableHeader(
  tx: Transaction,
  visit: { tableId: string; partyId: string | null },
  at: Date,
  hours: (zoneId: string) => Promise<"open" | "area_closed" | "outside_hours"> = async (zoneId) =>
    (await currentGuestMenu(tx, zoneId, at)).state,
  booking?: NonNullable<FloorAnnotator["seating"]>["read"],
) {
  const [row] = await tx
    .select({
      allergyAnswer: parties.allergyAnswer,
      billRequestedAt: parties.billRequestedAt,
      callingAt: diningTables.callingAt,
      comingAt: diningTables.onMyWayAt,
      place: floorZones.id,
      area: floorZones.name,
      mode: floorZones.tableOrdering,
      label: diningTables.label,
      today: diningTables.todayName,
      group: tableMerges.name,
      mergeId: diningTables.mergeId,
      needsClearingSince: diningTables.needsClearingSince,
    })
    .from(diningTables)
    .innerJoin(floorZones, eq(floorZones.id, diningTables.zoneId))
    .leftJoin(parties, visit.partyId === null ? sql`false` : eq(parties.id, visit.partyId))
    .leftJoin(tableMerges, eq(tableMerges.id, diningTables.mergeId))
    .where(eq(diningTables.id, visit.tableId));
  if (!row) throw new AppError("table.not_found", { tableId: visit.tableId });
  const { tablePayFirst } = await VENUE_SERVICE.resolveZoneContext(tx, row.place);
  const header = (state: string, bookedFor: string | null = null) => ({
    place: row.place,
    table: { name: row.group ?? row.today ?? row.label, area: row.area },
    payFirst: tablePayFirst,
    askGuests: row.mode === "off" || row.allergyAnswer === null,
    billRequested: row.mode !== "off" && row.billRequestedAt !== null,
    call:
      state === "menu_only" || state === "outside_hours" || state === "area_closed"
        ? "not_offered"
        : row.callingAt
          ? "calling"
          : row.comingAt
            ? "coming"
            : "none",
    ordering: { state, bookedFor },
  });
  if (row.mode === "off") return header("menu_only");
  const service = await hours(row.place);
  if (service !== "open") return header(service);
  const members =
    row.mergeId === null
      ? [{ id: visit.tableId, needsClearingSince: row.needsClearingSince }]
      : await tx
          .select({ id: diningTables.id, needsClearingSince: diningTables.needsClearingSince })
          .from(diningTables)
          .where(eq(diningTables.mergeId, row.mergeId));
  const times: string[] = [];
  for (const member of members) {
    if (tableCondition({ ...member, held: visit.partyId !== null }) === "needs_clearing")
      return header("to_clear");
    const due = await booking?.(tx, at, member.id);
    if (due) times.push(due.time);
  }
  if (times.length) return header("booked_soon", times.sort()[0]);
  return header(row.mode === "once_seated" && visit.partyId === null ? "not_seated" : "open");
}

export async function guestBillBalance(
  tx: Transaction,
  { billId, number, name }: { billId: string; number: number | null; name: string | null },
  now: Date,
) {
  const { total, received, reserved, outstanding } = await readBillBalance(tx, billId, { now });
  const { doc } = await readPaymentsSettings(tx);
  return {
    billId,
    number,
    name,
    total,
    paid: received,
    waiting: reserved,
    owed: outstanding,
    tips: doc.tipsEnabled ? { percents: doc.tipRates.map(Number) } : null,
    split: null,
    payments: [],
  };
}
