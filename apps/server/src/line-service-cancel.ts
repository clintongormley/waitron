import { eq } from "drizzle-orm";
import {
  lineServiceCancellations,
  nowIso,
  type orderGroups,
  ticketItems,
  workingOrderLines,
  type Transaction,
} from "@waitron/db";
import { decimal, divideDecimal, multiplyDecimal } from "@waitron/shared";
import type { DishKitchenItem } from "./dish-kitchen.js";
import type { TradingContext } from "./trading-context.js";
import { enqueueCorrectionSlips, enqueueHoldCorrections } from "./kitchen-ticket-corrections.js";
import { holdPaperFor } from "./order-group-hold-paper.js";
import { isStarted } from "./kitchen-ticket-state.js";

type Line = typeof workingOrderLines.$inferSelect;
type Cancellation = typeof lineServiceCancellations.$inferSelect;

export function serviceCancellationFamilies(
  rows: readonly Line[],
  taken: readonly { dish: Line; off: number }[],
  priors: readonly Cancellation[],
) {
  const rowsByDish = new Map<string, Line[]>();
  for (const row of rows) {
    const id = row.parentLineId ?? row.id;
    const family = rowsByDish.get(id) ?? [];
    family.push(row);
    rowsByDish.set(id, family);
  }
  const priorByDish = new Map(priors.map((prior) => [prior.lineId, prior]));
  return taken.map(({ dish, off }) => {
    const prior = priorByDish.get(dish.id);
    const quantity = off + (prior?.quantity ?? 0);
    const shareOf = (row: Line, of: number) =>
      row.id === dish.id
        ? of
        : Number(
            divideDecimal(
              multiplyDecimal(decimal(String(row.quantity)), decimal(String(of))),
              decimal(String(dish.quantity)),
              0,
            ),
          );
    return {
      dish,
      prior,
      quantity,
      family: (rowsByDish.get(dish.id) ?? []).map((row) => ({
        row,
        remaining: row.quantity - shareOf(row, quantity),
        covered: shareOf(row, off),
      })),
    };
  });
}

type Family = ReturnType<typeof serviceCancellationFamilies>[number];

export async function enqueueServiceCancellation(
  tx: Transaction,
  cfg: TradingContext,
  billId: string,
  families: readonly Family[],
  work: ReadonlyMap<string, readonly DishKitchenItem[]>,
  preparationStarted: (dish: Line) => boolean = () => false,
  hold?: {
    groupOf: (dish: Line) => typeof orderGroups.$inferSelect | undefined;
    stationGrouping?: true;
  },
): Promise<void> {
  const corrections = families.flatMap(({ dish, family }) =>
    family.flatMap(({ row, remaining }) => {
      const item = (work.get(dish.id) ?? []).find((item) => item.workingOrderLineId === row.id);
      const corrected =
        item === undefined ? 0 : item.firedQuantity - Math.min(item.firedQuantity, remaining);
      return corrected === 0
        ? []
        : [
            {
              dish,
              requested: item!.requestedAt !== null && item!.firedAt === null,
              requestedAt: item!.requestedAt,
              holdPaperQueued: item!.holdPaperQueued,
              item: {
                workingOrderLineId: row.id,
                stationId: item!.stationId,
                quantity: corrected,
                wasStarted: preparationStarted(dish) || isStarted(item!.state),
                fired: item!.firedAt !== null,
              },
            },
          ];
    }),
  );
  await enqueueCorrectionSlips(
    tx,
    cfg,
    billId,
    corrections.filter(({ item }) => item.fired).map(({ item }) => item),
    "VOID",
    hold?.stationGrouping,
  );
  if (hold === undefined || corrections.length === 0) return;
  const placed = corrections.map(({ dish, ...correction }) => ({
    ...correction,
    group: hold.groupOf(dish),
  }));
  const holdPaper = await holdPaperFor(
    tx,
    placed.flatMap(({ group, requested }) => (requested && group !== undefined ? [group.id] : [])),
  );
  await enqueueHoldCorrections(
    tx,
    cfg,
    billId,
    placed.flatMap(({ group, requested, requestedAt, holdPaperQueued, item }) => {
      if (item.fired) return [];
      if (group === undefined) return requested && holdPaperQueued ? [item] : [];
      if (
        requested &&
        holdPaper(group.id, { stationId: item.stationId, requestedAt, firedAt: null }) === undefined
      )
        return [];
      return [
        {
          ...item,
          group: group.displayNumber,
          ...(group.holdPrintedAt === null ? {} : { holdGroupId: group.id }),
        },
      ];
    }),
    { kind: "HOLD CANCELLED" },
    hold.stationGrouping,
  );
}

export async function writeServiceCancellations(
  tx: Transaction,
  families: readonly Family[],
  operatorId: string | undefined,
  started: boolean,
  cancelledAt = nowIso(),
): Promise<void> {
  for (const { family } of families) {
    for (const { row, remaining } of family) {
      const servedQuantity = Math.min(row.servedQuantity, remaining);
      const servedAt =
        servedQuantity > 0 && servedQuantity === remaining ? (row.servedAt ?? nowIso()) : null;
      if (servedQuantity !== row.servedQuantity || servedAt !== row.servedAt)
        await tx
          .update(workingOrderLines)
          .set({ servedQuantity, servedAt })
          .where(eq(workingOrderLines.id, row.id));
      if (remaining === 0)
        await tx.delete(ticketItems).where(eq(ticketItems.workingOrderLineId, row.id));
      else
        await tx
          .update(ticketItems)
          .set({ quantity: remaining })
          .where(eq(ticketItems.workingOrderLineId, row.id));
    }
  }
  // A returned cancellation has no local staff actor. The schedule records the stop.
  if (operatorId === undefined) return;
  for (const { dish, prior, quantity } of families) {
    const values = {
      quantity,
      cancelledAt,
      wasStarted: prior?.wasStarted === true || started,
      actorId: operatorId,
    };
    await tx
      .insert(lineServiceCancellations)
      .values({ lineId: dish.id, ...values })
      .onConflictDoUpdate({ target: lineServiceCancellations.lineId, set: values });
  }
}
