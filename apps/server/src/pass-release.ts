import "./errors.js";
import { and, eq, inArray, or } from "drizzle-orm";
import { profileAllows, type FormFactor } from "@waitron/layouts";
import { AppError, isUuid } from "@waitron/shared";
import { deviceProfiles, devices, nowIso, serviceCommands, ticketItems } from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { captureKitchenActivity } from "./attendance-capture.js";
import { deviceBindingColumns, deviceProfileJoin, toDeviceBinding } from "./device-session.js";
import { requestedItem } from "./kitchen-phase.js";
import { VENUE_SERVICE } from "./modules.js";
import { passScopeOf, readPassCardRows, type PassScope } from "./pass-board.js";
import { passCardRelease, type PassRow, type PassTarget } from "./pass-card.js";
import { enqueueFireCorrections } from "./kitchen-ticket-corrections.js";
import { enqueueKitchenTickets } from "./kitchen-ticket-enqueue.js";
import { inIds } from "./in-ids.js";
import { type FiredItem } from "./kitchen-ticket-items.js";
import { notifyKitchenAllergyDestination } from "./kitchen-allergy.js";
import { heldPaperStations } from "./order-group-hold-paper.js";
import type { TradingContext } from "./trading-context.js";
import { assertSubjectZones, checkKitchenOrderZone } from "./zone-access.js";
import { fingerprint, runServiceCommand, type CommandScope } from "./parties.js";
import type { OrderAttendance } from "./working-order-context.js";

export type PassActor =
  { deviceId: string; personId: null } | { deviceId: string; personId: string; sessionId: string };

export interface PassReleaseAsk {
  submissionId: string;
  undoOf?: string;
  target: PassTarget;
  ticketItemIds: string[];
  expectedContext: string;
}

export interface PassReleaseResult {
  releasedTicketItemIds: string[];
}

const stale = () => new AppError("ticket.pass_context_changed", {});

/** The profile half of the Fire's authority: the first action the profile lacks, or null. */
export function passReleaseRefusal(device: {
  formFactor: FormFactor;
  capabilities: readonly string[];
}): "prepare-orders" | "run-the-pass" | null {
  for (const [allowed, action] of [
    [profileAllows(device, "prepare-orders"), "prepare-orders"],
    [device.capabilities.includes("run-the-pass"), "run-the-pass"],
  ] as const)
    if (!allowed) return action;
  return null;
}

/** D48: authority, then `passReleaseAsk(body)`, then zones, replay and staleness. */
export async function releasePassItems(
  tx: Transaction,
  cfg: TradingContext,
  by: PassActor,
  body: unknown,
  attendance?: OrderAttendance,
): Promise<PassReleaseResult> {
  const [row] = await tx
    .select(deviceBindingColumns)
    .from(devices)
    .innerJoin(deviceProfiles, deviceProfileJoin)
    .where(eq(devices.id, by.deviceId));
  if (row === undefined) throw new AppError("device.unauthorized", {});
  const device = toDeviceBinding(by.deviceId, row);
  if (device.formFactor !== "kds" && by.personId === null)
    throw new AppError("session.required", {});
  const refused = passReleaseRefusal(device);
  if (refused !== null) throw new AppError("device.forbidden_action", { action: refused });
  const screen = (await VENUE_SERVICE.readDeviceKitchenScreens(tx, by.deviceId)).find(
    (candidate) => candidate.kind === "pass",
  );
  if (screen?.available !== true) throw new AppError("device.unauthorized", {});
  const ask = passReleaseAsk(body);
  if (ask.target.kind === "group")
    await assertSubjectZones(tx, device.deviceProfileId, [{ partyId: ask.target.partyId }]);
  else await checkKitchenOrderZone(tx, { device }, ask.target.workingOrderId);

  const asked = [...ask.ticketItemIds].sort();
  const scope: CommandScope =
    ask.target.kind === "group"
      ? { kind: "party", partyId: ask.target.partyId }
      : { kind: "bill", workingOrderId: ask.target.workingOrderId };
  const identity = {
    target: ask.target,
    ticketItemIds: asked,
    expectedContext: ask.expectedContext,
    deviceId: by.deviceId,
    personId: by.personId,
  };
  const passScope = passScopeOf(screen);
  const { undoOf } = ask;
  const { releasedTicketItemIds } = await runServiceCommand<PassReleaseResult>(
    tx,
    scope,
    ask.submissionId,
    "pass.release",
    undoOf === undefined ? identity : { ...identity, undoOf },
    async () => {
      if (undoOf === undefined) return release(tx, cfg, by, passScope, ask, asked, attendance);
      const [record] = await tx
        .select({ result: serviceCommands.result })
        .from(serviceCommands)
        .where(
          and(
            eq(serviceCommands.scopeKind, scope.kind),
            eq(
              serviceCommands.scopeId,
              scope.kind === "party" ? scope.partyId : scope.workingOrderId,
            ),
            eq(serviceCommands.submissionId, undoOf),
            eq(serviceCommands.kind, "pass.release"),
            eq(serviceCommands.fingerprint, fingerprint(identity)),
          ),
        );
      type Fire = Awaited<ReturnType<typeof release>>;
      const move = (record?.result.value as Fire | undefined)?.move;
      if (!move) throw stale();
      const rows = new Map(
        (await readPassCardRows(tx, ask.target)).map((row) => [row.item.id, row]),
      );
      const original = move.before.map((dish) => {
        const row = rows.get(dish.id);
        if (!row || row.item.state !== "queued" || row.firedAt !== move.at) throw stale();
        return { ...row, firedAt: null };
      });
      if (passCardRelease(ask.target, original, passScope).context !== ask.expectedContext)
        throw stale();
      for (const dish of move.before) {
        await tx
          .update(ticketItems)
          .set({ firedAt: null, queuedAt: dish.queuedAt, moveCount: dish.moveCount + 1 })
          .where(eq(ticketItems.id, dish.id));
      }
      await enqueueFireCorrections(tx, cfg, move.jobIds, original);
      await captureKitchenActivity(
        tx,
        attendance,
        by.personId,
        original.map((row) => row.orderId),
        ask.submissionId,
      );
      return { releasedTicketItemIds: [] };
    },
  );
  return { releasedTicketItemIds };
}

/** D47, D49 to D52: the staleness checks, the write, the paper and the person's kitchen work. */
async function release(
  tx: Transaction,
  cfg: TradingContext,
  by: PassActor,
  passScope: PassScope,
  ask: PassReleaseAsk,
  asked: readonly string[],
  attendance: OrderAttendance | undefined,
) {
  const cardRows = await readPassCardRows(tx, ask.target);
  const offered = passCardRelease(ask.target, cardRows, passScope);
  if (
    offered.context === null ||
    offered.context !== ask.expectedContext ||
    asked.length !== offered.ticketItemIds.length ||
    asked.some((id, index) => id !== offered.ticketItemIds[index])
  )
    throw stale();

  const before = await tx
    .select({
      id: ticketItems.id,
      queuedAt: ticketItems.queuedAt,
      moveCount: ticketItems.moveCount,
    })
    .from(ticketItems)
    .where(inIds(ticketItems.id, asked));
  const at = nowIso();
  const released = await tx
    .update(ticketItems)
    .set({ firedAt: at, queuedAt: at })
    .where(and(inArray(ticketItems.id, offered.ticketItemIds), requestedItem()))
    .returning({ id: ticketItems.id });
  if (released.length !== offered.ticketItemIds.length) throw stale();
  const jobIds = await printRelease(tx, cfg, ask.target, cardRows, offered.ticketItemIds);
  const releasedIds = new Set(offered.ticketItemIds);
  await captureKitchenActivity(
    tx,
    attendance,
    by.personId,
    cardRows.filter((row) => releasedIds.has(row.item.id)).map((row) => row.orderId),
    ask.submissionId,
  );
  return { releasedTicketItemIds: offered.ticketItemIds, move: { before, at, jobIds } };
}

/** One ticket per bill at each output (D50). Read after the release stamp so allergy notices lose HOLD. */
async function printRelease(
  tx: Transaction,
  cfg: TradingContext,
  target: PassTarget,
  cardRows: readonly PassRow[],
  releasedIds: readonly string[],
): Promise<string[]> {
  const jobIds: string[] = [];
  const ids = new Set(releasedIds);
  const groupIds = target.kind === "group" ? [target.groupId] : [];
  const recorded = [...(await heldPaperStations(tx, groupIds)).values()].flatMap((at) => [...at]);
  // A dish fired alone out of a held group is in a new group, which has no HOLD paper recorded.
  const onPaper = await tx
    .select({ lineId: ticketItems.workingOrderLineId })
    .from(ticketItems)
    .where(
      and(
        inIds(ticketItems.id, releasedIds),
        or(eq(ticketItems.holdPaperQueued, true), inIds(ticketItems.stationId, recorded)),
      ),
    );
  const fire = { heldLines: new Set(onPaper.map((item) => item.lineId)) };
  const byOrder = new Map<string, FiredItem[]>();
  for (const row of cardRows) {
    if (!ids.has(row.item.id)) continue;
    const items = byOrder.get(row.orderId) ?? [];
    items.push({
      workingOrderLineId: row.lineId,
      stationId: row.stationId,
      quantity: row.remaining,
    });
    byOrder.set(row.orderId, items);
  }
  for (const [orderId, items] of byOrder)
    await enqueueKitchenTickets(tx, cfg, orderId, items, { fire, jobIds });
  await notifyKitchenAllergyDestination(tx, cfg, releasedIds);
  return jobIds;
}

const invalid = (field: string) => new AppError("management.request_invalid", { field });

function uuid(value: unknown): string | null {
  return typeof value === "string" && isUuid(value) ? value.toLowerCase() : null;
}

function target(value: unknown): PassTarget {
  if (typeof value === "object" && value !== null) {
    const ask = value as Record<string, unknown>;
    if (ask.kind === "group") {
      const [partyId, groupId] = [uuid(ask.partyId), uuid(ask.groupId)];
      if (partyId !== null && groupId !== null) return { kind: "group", partyId, groupId };
    } else if (ask.kind === "bill") {
      const workingOrderId = uuid(ask.workingOrderId);
      if (workingOrderId !== null) return { kind: "bill", workingOrderId };
    }
  }
  throw invalid("target");
}

/** The ask's shape only (D48 step 3). */
export function passReleaseAsk(body: unknown): PassReleaseAsk {
  const ask = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const ids = Array.isArray(ask.ticketItemIds) ? ask.ticketItemIds.map(uuid) : [];
  if (ids.length === 0 || ids.includes(null) || new Set(ids).size !== ids.length)
    throw invalid("ticketItemIds");
  const passTarget = target(ask.target);
  if (typeof ask.expectedContext !== "string" || !/^[0-9a-f]{64}$/.test(ask.expectedContext))
    throw invalid("expectedContext");
  const submissionId = uuid(ask.submissionId);
  if (submissionId === null) throw invalid("submissionId");
  const undoOf = ask.undoOf === undefined ? undefined : uuid(ask.undoOf);
  if (undoOf === null) throw invalid("undoOf");
  return {
    submissionId,
    ...(undoOf === undefined ? {} : { undoOf }),
    target: passTarget,
    ticketItemIds: ids as string[],
    expectedContext: ask.expectedContext,
  };
}
