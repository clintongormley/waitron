import {
  type Transaction,
  nowIso,
  serviceCommands,
  ticketItems,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { AppError } from "@waitron/shared";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { captureKitchenActivity } from "./attendance-capture.js";
import { liveKitchenDish } from "./kitchen-ticket-state.js";
import type { Firer } from "./order-group-records.js";
import { canonicalJson, fingerprint, recordedCommand, runServiceCommand } from "./parties.js";
import type { CommandScope } from "./parties.js";
import type { OrderAttendance } from "./working-order-context.js";

export async function readUndoCommand(
  tx: Transaction,
  scope: CommandScope,
  submissionId: string,
  kind: string,
  identity: Record<string, unknown>,
) {
  const match = and(
    recordedCommand(scope, submissionId),
    eq(serviceCommands.kind, kind),
    eq(serviceCommands.fingerprint, fingerprint(identity)),
  );
  const [record] = await tx
    .select({ result: serviceCommands.result })
    .from(serviceCommands)
    .where(match);
  return record?.result.value;
}

export interface ReadyCommand {
  submissionId: string;
  undoOf?: string;
}

type Target = { partyId: string; groupId: string } | { workingOrderId: string };

function dishes(tx: Transaction, target: Target) {
  return tx
    .select({
      id: ticketItems.id,
      station: ticketItems.stationId,
      line: ticketItems.workingOrderLineId,
      orderId: workingOrderLines.workingOrderId,
      served: workingOrderLines.servedQuantity,
      madeHere: ticketItems.madeHere,
      collected: workingOrders.collectedAt,
      quantity: ticketItems.quantity,
      ordered: workingOrderLines.quantity,
      firedAt: ticketItems.firedAt,
      preparingAt: ticketItems.preparingAt,
      readyAt: ticketItems.readyAt,
      state: ticketItems.state,
      moveCount: ticketItems.moveCount,
    })
    .from(ticketItems)
    .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
    .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
    .where(
      and(
        isNotNull(ticketItems.firedAt),
        "groupId" in target ? undefined : liveKitchenDish(),
        "groupId" in target
          ? eq(workingOrderLines.groupId, target.groupId)
          : and(
              eq(workingOrderLines.workingOrderId, target.workingOrderId),
              isNull(workingOrderLines.groupId),
            ),
      ),
    );
}
type Dish = Awaited<ReturnType<typeof dishes>>[number];
type Move = { before: Dish[]; readyAt: string };

async function reverse(tx: Transaction, target: Target, move: Move) {
  const current = new Map((await dishes(tx, target)).map((row) => [row.id, row]));
  for (const dish of move.before) {
    const expected = {
      ...dish,
      state: "ready",
      readyAt: move.readyAt,
      moveCount: dish.moveCount + 1,
    };
    const actual = current.get(dish.id);
    if (!actual || canonicalJson(actual) !== canonicalJson(expected))
      throw new AppError("ticket.invalid_transition", { ticketItemId: dish.id });
  }
  for (const dish of move.before) {
    await tx
      .update(ticketItems)
      .set({ state: dish.state, readyAt: dish.readyAt, moveCount: dish.moveCount + 2 })
      .where(eq(ticketItems.id, dish.id));
  }
}

export async function passReady(
  tx: Transaction,
  target: Target,
  command: ReadyCommand,
  actor: Firer | null,
  attendance?: OrderAttendance,
  checkGroup?: () => Promise<number>,
) {
  const group = "partyId" in target;
  const scope = group
    ? { kind: "party" as const, partyId: target.partyId }
    : { kind: "bill" as const, ...target };
  const kind = group ? "group.ready" : "bill.ready";
  const identity = { ...target, actor };
  const { undoOf, submissionId } = command;
  const result = await runServiceCommand(
    tx,
    scope,
    submissionId,
    kind,
    undoOf === undefined ? identity : { ...identity, undoOf },
    async () => {
      const revision = await checkGroup?.();
      const capture = (rows: Dish[]) =>
        captureKitchenActivity(
          tx,
          attendance,
          actor && "personId" in actor ? actor.personId : undefined,
          rows.map((row) => row.orderId),
          group ? `party:${target.partyId}:${submissionId}` : undefined,
        );
      if (undoOf !== undefined) {
        const value = await readUndoCommand(tx, scope, undoOf, kind, identity);
        const move = (value as { move?: Move } | undefined)?.move;
        if (!move?.before.length)
          throw new AppError("management.request_invalid", { field: "undoOf" });
        await reverse(tx, target, move);
        await capture(move.before);
        return { revision };
      }
      const before = (await dishes(tx, target)).filter((row) => row.state !== "ready");
      const readyAt = nowIso();
      if (before.length) {
        await tx
          .update(ticketItems)
          .set({ state: "ready", readyAt, moveCount: sql`${ticketItems.moveCount} + 1` })
          .where(
            inArray(
              ticketItems.id,
              before.map((row) => row.id),
            ),
          );
        await capture(before);
      }
      return { revision, move: { before, readyAt } };
    },
  );
  return result.revision;
}
