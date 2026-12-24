import { dishKitchenItems } from "./dish-kitchen.js";
import { enqueueCorrectionSlips } from "./kitchen-ticket-corrections.js";
import { correctHoldTickets, correctJoin } from "./order-group-hold-paper.js";
import { eq, or, inArray } from "drizzle-orm";
import { ticketItems, workingOrderLines, saleLineDishes, withTransaction } from "@waitron/db";
import { readExtraSelections, readOptionSelections } from "@waitron/menu";
import { readEditableOrder, bumpRevision } from "./working-order-edit-state.js";
import { applyLineEdits } from "./working-order-line-edits.js";
import { AppError, decimalToCents } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { answer, refuse } from "./collection-send.js";
import { guestChoiceDifference, only } from "./guest-order.js";
import { runTableSubmission, tableOrderTarget, type TableDeps } from "./guest-send.js";
import { heldCourseGroups, guestBillBalance } from "./guest-table.js";
import { tableSummary } from "./guest-visit.js";
import { bodyId, invalid, object } from "./menu-request-fields.js";
import { holdCancellations, partyAfterEdit, removeFromLine } from "./working-order-removal.js";

export function changeGuestDish(
  deps: TableDeps & { serving: () => boolean },
  pass: string,
  lineId: string,
  value: unknown,
  language?: string,
) {
  return answer(() =>
    withTransaction(deps.db, async (tx) => {
      if (!deps.serving()) refuse(503, "venue.unavailable", {});
      return runTableSubmission(
        tx,
        pass,
        value,
        async (body) => {
          only(body, ["submissionId", "billId", "change"]);
          const change = object(body.change, "change");
          if (change.kind === "edit")
            only(change, ["kind", "quantity", "options", "extras", "expectedPrice", "courseId"]);
          else {
            only(change, ["kind"]);
            if (change.kind !== "cancel") invalid("change.kind");
          }
          const at = deps.now();
          const { billId, header, partyId } = await tableOrderTarget(
            tx,
            deps.ring,
            pass,
            at,
            bodyId(body.billId, "billId"),
            true,
          );
          const before = await guestBillBalance(
            tx,
            { billId, number: null, name: null },
            at,
            header.place,
          );
          const dish = before.courses
            .flatMap((course) => course.dishes)
            .find((d) => d.lineId === lineId);
          if (!dish) refuse(409, "dish.gone", {});
          if (
            dish.money !== "owed" ||
            (
              await tx
                .select({ id: saleLineDishes.dishLineId })
                .from(saleLineDishes)
                .where(eq(saleLineDishes.dishLineId, lineId))
                .limit(1)
            ).length
          )
            refuse(409, "dish.paid", {});
          if (!dish.canChange) refuse(409, "dish.started", { state: dish.state });
          if (change.kind === "edit") {
            const { quantity, expectedPrice } = change;
            if (
              typeof quantity !== "number" ||
              !Number.isInteger(quantity) ||
              quantity < 1 ||
              quantity > dish.quantity
            )
              invalid("quantity");
            if (typeof expectedPrice !== "string" || !/^\d+\.\d{2}$/.test(expectedPrice))
              invalid("expectedPrice");
            const moving = change.courseId !== null;
            if (moving) {
              const courseId = bodyId(change.courseId, "courseId");
              const groupId = (await heldCourseGroups(tx, partyId)).get(courseId);
              if (!groupId || !dish.moveTo.some((c) => c.courseId === courseId))
                refuse(409, "course.sent", {});
              const row = (await readRows(tx, billId)).find((r) => r.id === lineId);
              if (!row) refuse(409, "dish.gone", {});
              const target = voidTargetOf(row);
              const work = await dishKitchenItems(tx, [lineId]);
              const items = work.get(lineId) ?? [];
              await enqueueCorrectionSlips(
                tx,
                deps.cfg,
                billId,
                items
                  .filter((i) => i.firedAt !== null)
                  .map((i) => ({
                    workingOrderLineId: i.workingOrderLineId,
                    stationId: i.stationId,
                    quantity: i.firedQuantity,
                    wasStarted: false,
                  })),
                "RECALLED",
              );
              await correctHoldTickets(
                tx,
                deps.cfg,
                await holdCancellations(tx, billId, [target], work),
                { kind: "HOLD CHANGED", direction: "removed" },
              );
              await tx
                .update(workingOrderLines)
                .set({ courseId, groupId })
                .where(
                  or(eq(workingOrderLines.id, lineId), eq(workingOrderLines.parentLineId, lineId)),
                );
              if (items.length)
                await tx
                  .update(ticketItems)
                  .set({ courseId, firedAt: null, requestedAt: null, holdPaperQueued: false })
                  .where(
                    inArray(
                      ticketItems.id,
                      items.map((i) => i.ticketItemId),
                    ),
                  );
              await correctJoin(tx, deps.cfg, [{ groupId, lineIds: [lineId] }]);
              await partyAfterEdit(tx, billId, target.groupId ? [target.groupId] : [], {
                source: "customer",
                deviceId: null,
              });
            }
            const order = await readEditableOrder(tx, billId);
            const parent = order.parents.find((p) => p.id === lineId);
            if (!parent) refuse(409, "dish.gone", {});
            const { changed } = await applyLineEdits(
              tx,
              deps.cfg,
              billId,
              order,
              {
                edits: [
                  {
                    parent,
                    intent: {
                      quantity: String(quantity),
                      note: parent.note,
                      options: { set: readOptionSelections(change.options) },
                      extras: { set: readExtraSelections(change.extras) },
                    },
                  },
                ],
                removed: [],
                fresh: [],
              },
              undefined,
            ).catch((error: unknown) => {
              if (error instanceof AppError) {
                const difference = guestChoiceDifference(error, lineId);
                if (difference) refuse(409, "order.changed", difference);
              }
              throw error;
            });
            if (changed || moving) await bumpRevision(tx, [billId], "fixed-online-allowed");
          } else {
            const row = (await readRows(tx, billId)).find((r) => r.id === lineId);
            if (!row) refuse(409, "dish.gone", {});
            await removeFromLine(
              tx,
              deps.cfg,
              billId,
              voidTargetOf(row),
              null,
              { source: "customer", deviceId: null },
              undefined,
              false,
              "VOID",
              { allowBelowAdvances: true, paymentMode: "fixed-online-allowed" },
            );
          }
          const result = await tableSummary(deps.ring)(tx, pass, at, billId, language);
          if ("error" in result || !result.table.bill) refuse(409, "bill.closed", { billId });
          if (change.kind === "edit") {
            const updated = result.table.bill.courses
              .flatMap((c) => c.dishes)
              .find((d) => d.lineId === lineId);
            if (!updated) refuse(409, "dish.gone", {});
            const { price } = updated;
            if (price !== change.expectedPrice)
              refuse(409, "order.changed", {
                total: price,
                lines: [{ key: lineId, price }],
                differences: [{ key: lineId, what: "price", now: price }],
                warnings: [],
              });
          }
          if (
            decimalToCents(result.table.bill.total) <
            decimalToCents(before.paid) + decimalToCents(before.waiting)
          )
            refuse(409, "bill.covered", {});
          return { table: result.table };
        },
        "/_order/api/dishes/" + lineId,
      );
    }),
  );
}
