import { eq } from "drizzle-orm";
import { saleLineDishes, withTransaction } from "@waitron/db";
import { decimalToCents } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { answer, refuse } from "./collection-send.js";
import { only } from "./guest-order.js";
import { runTableSubmission, tableOrderTarget, type TableDeps } from "./guest-send.js";
import { guestBillBalance } from "./guest-table.js";
import { tableSummary } from "./guest-visit.js";
import { bodyId, invalid, object } from "./menu-request-fields.js";
import { removeFromLine } from "./working-order-removal.js";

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
          only(change, ["kind"]);
          if (change.kind !== "cancel") invalid("change.kind");
          const at = deps.now();
          const { billId, header } = await tableOrderTarget(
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
            { allowBelowAdvances: true },
          );
          const result = await tableSummary(deps.ring)(tx, pass, at, billId, language);
          if ("error" in result || !result.table.bill) refuse(409, "bill.closed", { billId });
          if (decimalToCents(result.table.bill.total) < decimalToCents(before.paid))
            refuse(409, "bill.covered", {});
          return { table: result.table };
        },
        "/_order/api/dishes/" + lineId,
      );
    }),
  );
}
