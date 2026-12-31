import "./errors.js";
import {
  type Transaction,
  workingOrderLines,
  workingOrders,
  standingDeparture,
  unpaidDepartures,
  orderGroups,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import { eq, and, isNull, sql, inArray, ne, or, asc } from "drizzle-orm";
import type { AttendanceRecorder } from "./attendance-capture.js";
import { readLineCancellations } from "./line-service-state.js";
import {
  printedHeldGroups,
  heldPaperStations,
  heldItemsOf,
  correctHoldTickets,
} from "./order-group-hold-paper.js";
import {
  type PartyFireArgs,
  type Firer,
  type GroupSender,
  requireHeldGroup,
  readGroupNumberLabels,
  nextFireKind,
  startGroup,
  recordGroupEvent,
  removeEmptiedHeldGroups,
} from "./order-group-records.js";
import { activeGroupLines } from "./order-group-transfer.js";
import { runServiceCommand, checkAndBumpParty, partyFamily } from "./parties.js";
import {
  normaliseAllergyPatch,
  prepareAllergyRelease,
  assertPartyAllergyAnswered,
} from "./party-allergy.js";
import { refuseEarlierDaysDish } from "./reopened-party-guard.js";
import type { CustomerRequestConfig, OriginConfig, TradingContext } from "./trading-context.js";
import type { OrderAttendance } from "./working-order-context.js";
import { routingOnce } from "./working-order-kitchen-fire.js";
import { fireOrderLines } from "./working-order-kitchen-service.js";
import { clearGroups } from "./working-order-transfer.js";

/**
 * Release a held group: its lines are released bill by bill, in the order the bills were opened,
 * as {@link fireOrderLines} releases them.
 */
export async function fireGroup(
  tx: Transaction,
  cfg: OriginConfig,
  partyId: string,
  groupId: string,
  args: PartyFireArgs,
  firer: Firer = { personId: args.operatorId },
  attendance?: OrderAttendance,
): Promise<{ revision: number }> {
  const routing = routingOnce(tx, new Date());
  if (args.allergy !== undefined) args = { ...args, allergy: normaliseAllergyPatch(args.allergy) };
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    args.submissionId,
    "group.fire",
    {
      partyId,
      groupId,
      operatorId: args.operatorId,
      ...(args.allergy === undefined ? {} : { allergy: args.allergy }),
    },
    async () => {
      const revision = await checkAndBumpParty(tx, partyId, args.expectedPartyRevision, "open");
      await requireHeldGroup(tx, partyId, groupId);
      const active = await activeGroupLines(tx, groupId);
      for (const billId of new Set(active.map((line) => line.workingOrderId)))
        await refuseEarlierDaysDish(tx, cfg, billId);
      await prepareAllergyRelease(
        tx,
        cfg,
        partyId,
        { kind: "group", groupId },
        args.allergy,
        "personId" in firer ? firer.personId : null,
      );
      await releaseGroup(
        tx,
        cfg,
        partyId,
        groupId,
        firer,
        {},
        routing,
        attendance === undefined || "deviceId" in firer
          ? undefined
          : { recorder: attendance.recorder, at: attendance.clock.now().instant.toISOString() },
        active,
      );
      return { revision };
    },
    cfg.madeHereSink,
  );
}
/** Fire the selected held dishes and their extras in a single group. */
export async function fireHeldLine(
  tx: Transaction,
  cfg: OriginConfig,
  partyId: string,
  lineId: string,
  args: PartyFireArgs & { lineIds?: string[] },
  attendance?: OrderAttendance,
): Promise<{ revision: number }> {
  const routing = routingOnce(tx, new Date());
  if (args.allergy !== undefined) args = { ...args, allergy: normaliseAllergyPatch(args.allergy) };
  const named = args.lineIds === undefined ? undefined : [...args.lineIds].sort();
  if (named !== undefined && (!named.includes(lineId) || new Set(named).size !== named.length))
    throw new AppError("management.request_invalid", { field: "lineIds" });
  const lineIds = named ?? [lineId];
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    args.submissionId,
    "group.fire_line",
    {
      partyId,
      lineId,
      ...(named === undefined ? {} : { lineIds: named }),
      operatorId: args.operatorId,
      ...(args.allergy === undefined ? {} : { allergy: args.allergy }),
    },
    async () => {
      const revision = await checkAndBumpParty(tx, partyId, args.expectedPartyRevision, "open");
      const lines = await tx
        .select({
          id: workingOrderLines.id,
          groupId: workingOrderLines.groupId,
          quantity: workingOrderLines.quantity,
          workingOrderId: workingOrderLines.workingOrderId,
          billStatus: workingOrders.status,
          departureId: unpaidDepartures.id,
          state: orderGroups.state,
        })
        .from(workingOrderLines)
        .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
        .innerJoin(orderGroups, eq(orderGroups.id, workingOrderLines.groupId))
        .leftJoin(
          unpaidDepartures,
          and(
            eq(unpaidDepartures.workingOrderId, workingOrders.id),
            standingDeparture(unpaidDepartures),
          ),
        )
        .where(
          and(
            inArray(workingOrderLines.id, lineIds),
            // The NULL-parent index range includes historical top-level dishes.
            isNull(sql`+${workingOrderLines.parentLineId}`),
            inArray(workingOrders.partyId, await partyFamily(tx, partyId)),
            eq(orderGroups.partyId, partyId),
            ne(orderGroups.state, "removed"),
          ),
        )
        .orderBy(asc(workingOrderLines.lineNo));
      const line = lines.find((row) => row.id === lineId);
      if (line === undefined) throw new AppError("group.not_found", { lineId });
      if (line.state !== "held") throw new AppError("group.not_held", { groupId: line.groupId! });
      if (line.billStatus === "abandoned" || line.departureId !== null)
        throw new AppError("tab.not_open", { tabId: line.workingOrderId });
      await refuseEarlierDaysDish(tx, cfg, line.workingOrderId);
      if (
        lines.length !== lineIds.length ||
        lines.some(
          (row) => row.groupId !== line.groupId || row.workingOrderId !== line.workingOrderId,
        )
      )
        throw new AppError("management.request_invalid", { field: "lineIds" });
      const cancelled = await readLineCancellations(tx, lineIds);
      const inactive = lines.find((row) => row.quantity <= (cancelled.get(row.id) ?? 0));
      if (inactive !== undefined)
        throw new AppError("group.line_cancelled", { lineId: inactive.id });
      await prepareAllergyRelease(
        tx,
        cfg,
        partyId,
        { kind: "held-line", lineId, ...(named === undefined ? {} : { lineIds: named }) },
        args.allergy,
        args.operatorId,
      );
      const snapshot =
        attendance === undefined
          ? undefined
          : {
              recorder: attendance.recorder,
              at: attendance.clock.now().instant.toISOString(),
            };
      await releaseLinesOf(
        tx,
        cfg,
        partyId,
        { groupId: line.groupId!, workingOrderId: line.workingOrderId, lineIds },
        args.operatorId,
        { lineId, ...(named === undefined ? {} : { lineIds: named }) },
        routing,
        snapshot,
      );
      return { revision };
    },
    cfg.madeHereSink,
  );
}
type HeldLines = { groupId: string; workingOrderId: string; lineIds: string[] };
/** Take these held dishes and their extras, as they now stand, off their group's HOLD paper. */
export async function takeOffHoldPaper(
  tx: Transaction,
  cfg: TradingContext,
  partyId: string,
  { groupId: source, workingOrderId, lineIds }: HeldLines,
): Promise<void> {
  const printed = (await printedHeldGroups(tx, [source])).get(source);
  if (printed !== undefined) {
    const labels = await readGroupNumberLabels(tx, [partyId]);
    const items = [...(await heldItemsOf(tx, lineIds)).values()].flat();
    await correctHoldTickets(
      tx,
      cfg,
      items.map((item) => ({
        workingOrderId,
        workingOrderLineId: item.workingOrderLineId,
        stationId: item.stationId,
        quantity: item.firedQuantity,
        groupId: source,
        group: printed,
        numberPartyLabel: labels.get(source),
      })),
      { kind: "HOLD CHANGED", direction: "removed" },
    );
  }
}
/** Fire these dishes of one bill, and their extras, out of their held group as a group of their
 * own; the held group's other dishes stay held. `offPaper`: they are already off its HOLD paper. */
export async function releaseLinesOf(
  tx: Transaction,
  cfg: OriginConfig | CustomerRequestConfig,
  partyId: string,
  from: HeldLines & { offPaper?: boolean },
  sender: GroupSender,
  detail: Record<string, unknown>,
  routing: ReturnType<typeof routingOnce>,
  attendance?: { recorder: AttendanceRecorder; at: string },
): Promise<void> {
  const { groupId: source, workingOrderId, lineIds } = from;
  const staff = typeof sender === "string";
  if (!from.offPaper) await takeOffHoldPaper(tx, cfg, partyId, from);
  const heldPaper = (await heldPaperStations(tx, [source])).get(source) ?? new Set<string>();
  const kind = (await nextFireKind(tx, partyId)) === "new_order" ? "new_order" : "next_course";
  const groupId = await startGroup(tx, partyId, "fire", sender, kind, {
    at: routing.at.toISOString(),
    by: staff ? { personId: sender } : { personId: null, submittedByCustomer: true },
  });
  await tx
    .update(workingOrderLines)
    .set({ groupId })
    .where(
      or(inArray(workingOrderLines.id, lineIds), inArray(workingOrderLines.parentLineId, lineIds)),
    );
  await fireOrderLines(tx, cfg, workingOrderId, lineIds, { heldPaper }, routing);
  await recordGroupEvent(
    tx,
    {
      partyId,
      groupId,
      ...(staff
        ? { kind: "group.fired", actorId: sender, detail: { ...detail, from: source } }
        : {
            kind: "group.submitted",
            actorId: null,
            detail: { workingOrderId, release: "fire", ...sender, ...detail, from: source },
          }),
    },
    attendance,
  );
  await removeEmptiedHeldGroups(tx, partyId, [source], sender, attendance);
}
/**
 * Before this bill leaves the party: fire its dishes of each held group, in the party's group
 * order, leaving another bill's dishes held, and take its cancelled dishes out of the group.
 */
export async function releaseHeldWorkOf(
  tx: Transaction,
  cfg: OriginConfig,
  partyId: string,
  billId: string,
  operatorId: string,
  attendance?: OrderAttendance,
): Promise<void> {
  const serviceDish = isNull(sql`+${workingOrderLines.parentLineId}`);
  const held = await tx
    .selectDistinct({
      id: orderGroups.id,
      position: orderGroups.position,
      createdAt: orderGroups.createdAt,
    })
    .from(orderGroups)
    .innerJoin(workingOrderLines, eq(workingOrderLines.groupId, orderGroups.id))
    .where(
      and(
        eq(orderGroups.partyId, partyId),
        eq(orderGroups.state, "held"),
        eq(workingOrderLines.workingOrderId, billId),
        serviceDish,
      ),
    )
    .orderBy(asc(orderGroups.position), asc(orderGroups.createdAt), asc(orderGroups.id));
  if (held.length === 0) return;
  const recorded =
    attendance === undefined
      ? undefined
      : { recorder: attendance.recorder, at: attendance.clock.now().instant.toISOString() };
  const routing = routingOnce(tx, new Date());
  for (const group of held) {
    const active = await activeGroupLines(tx, group.id);
    const leaving = active.filter((line) => line.workingOrderId === billId);
    if (leaving.length > 0 && leaving.length === active.length) {
      await releaseGroup(
        tx,
        cfg,
        partyId,
        group.id,
        { personId: operatorId },
        {},
        routing,
        recorded,
        active,
      );
      continue;
    }
    if (leaving.length > 0) {
      await assertPartyAllergyAnswered(tx, partyId);
      const lineIds = leaving.map((line) => line.id);
      await releaseLinesOf(
        tx,
        cfg,
        partyId,
        { groupId: group.id, workingOrderId: billId, lineIds },
        operatorId,
        { lineIds },
        routing,
        recorded,
      );
    }
    const lines = await tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(
        and(
          eq(workingOrderLines.groupId, group.id),
          serviceDish,
          eq(workingOrderLines.workingOrderId, billId),
        ),
      );
    await clearGroups(
      tx,
      lines.map((line) => line.id),
    );
    await removeEmptiedHeldGroups(tx, partyId, [group.id], operatorId, recorded);
  }
}
/**
 * Release a held group's lines bill by bill, in the order the bills were opened, as
 * {@link fireOrderLines} releases them, and record it fired. The caller has checked the group is
 * held.
 */
async function releaseGroup(
  tx: Transaction,
  cfg: OriginConfig,
  partyId: string,
  groupId: string,
  firer: Firer,
  detail: Record<string, unknown>,
  routing = routingOnce(tx, new Date()),
  attendance?: { recorder: AttendanceRecorder; at: string },
  active?: Awaited<ReturnType<typeof activeGroupLines>>,
): Promise<void> {
  active ??= await activeGroupLines(tx, groupId);
  if (active.length === 0) throw new AppError("management.request_invalid", { field: "groupId" });
  await assertPartyAllergyAnswered(tx, partyId);
  const byOrder = new Map<string, string[]>();
  for (const line of active) {
    byOrder.set(line.workingOrderId, [...(byOrder.get(line.workingOrderId) ?? []), line.id]);
  }
  // The record, not the setting: a ticket at a station recorded as having the group's HOLD paper is
  // marked FIRE.
  const fire = { heldPaper: (await heldPaperStations(tx, [groupId])).get(groupId) ?? new Set() };
  // Every bill in this group must use the same station snapshot at the release instant.
  await routing();
  for (const [orderId, lineIds] of byOrder) {
    await fireOrderLines(tx, cfg, orderId, lineIds, fire, routing);
  }
  const firstFood = (await nextFireKind(tx, partyId)) === "new_order";
  await tx
    .update(orderGroups)
    .set({
      state: "fired",
      ...(firstFood ? { requestKind: "new_order" as const } : {}),
      firedAt: routing.at.toISOString(),
      remindAt: null,
      ...("deviceId" in firer
        ? { firedBy: null, firedByDeviceId: firer.deviceId }
        : { firedBy: firer.personId, firedByDeviceId: null }),
    })
    .where(eq(orderGroups.id, groupId));
  await recordGroupEvent(
    tx,
    {
      partyId,
      groupId,
      kind: "group.fired",
      detail,
      ...("deviceId" in firer ? { actorDeviceId: firer.deviceId } : { actorId: firer.personId }),
    },
    attendance,
  );
}
