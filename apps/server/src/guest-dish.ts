import { isDeepStrictEqual } from "node:util";
import { eq } from "drizzle-orm";
import { saleLineDishes, withTransaction } from "@waitron/db";
import { readExtraSelections, readOptionSelections } from "@waitron/menu";
import { readEditableOrder, bumpRevision } from "./working-order-edit-state.js";
import { applyLineEdits } from "./working-order-line-edits.js";
import { readAsServedAllergens } from "./kitchen-allergy.js";
import { VENUE_SERVICE } from "./modules.js";
import { allergyClashes, canonicalAllergens, AppError, decimalToCents } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { voidTargetOf } from "./adjustments-apply.js";
import { answer, refuse } from "./collection-send.js";
import { guestChoiceDifference, only, refused } from "./guest-order.js";
import {
  missedWarning,
  runTableSubmission,
  tableOrderTarget,
  type TableDeps,
} from "./guest-send.js";
import { guestBillBalance } from "./guest-table.js";
import { tableSummary } from "./guest-visit.js";
import { bodyId, invalid, object } from "./menu-request-fields.js";
import { removeFromLine } from "./working-order-removal.js";

function choices(
  options: ReturnType<typeof readOptionSelections>,
  extras: ReturnType<typeof readExtraSelections>,
) {
  return {
    options: new Set(options),
    extras: new Map(extras.map(({ listId, picks }) => [listId, new Set(picks)])),
  };
}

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
            only(change, [
              "kind",
              "saved",
              "quantity",
              "options",
              "extras",
              "expectedPrice",
              "courseId",
              "warnings",
            ]);
          else {
            only(change, ["kind", "saved"]);
            if (change.kind !== "cancel") invalid("change.kind");
          }
          const at = deps.now();
          const billId = bodyId(body.billId, "billId");
          const { header, partyId } = await tableOrderTarget(tx, deps.ring, pass, at, billId, true);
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
          const saved = object(change.saved, "saved");
          only(saved, ["quantity", "options", "extras"]);
          if (
            saved.quantity !== dish.quantity ||
            !isDeepStrictEqual(
              choices(readOptionSelections(saved.options), readExtraSelections(saved.extras)),
              choices(dish.options, dish.extras),
            )
          )
            refuse(409, "order.changed", { ...refused("choice", lineId), stale: true });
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
            if (change.courseId !== null) invalid("courseId");
            const order = await readEditableOrder(tx, billId);
            const parent = order.parents.find((p) => p.id === lineId);
            if (!parent) refuse(409, "dish.gone", {});
            // Only a first order without a bill can have no party.
            const { guests } = await VENUE_SERVICE.readPartyAllergy(tx, partyId!);
            const avoids = canonicalAllergens(guests.map((g) => g.allergens));
            const clashes = async () =>
              Object.keys(
                allergyClashes(
                  (await readAsServedAllergens(tx, [lineId])).get(lineId) ?? null,
                  avoids,
                ),
              );
            const previous = await clashes();
            const { changed } = await applyLineEdits(
              tx,
              deps.cfg,
              billId,
              order,
              {
                keepRecordedAnswers: true,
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
                if (error.code === "bill.below_advances") refuse(409, "bill.covered", {});
                const difference = guestChoiceDifference(error, lineId);
                if (difference) refuse(409, "order.changed", difference);
              }
              throw error;
            });
            const allergens = (await clashes()).filter((code) => !previous.includes(code));
            const warnings = allergens.length ? [{ key: lineId, allergens }] : [];
            if (missedWarning(change.warnings, warnings))
              refuse(409, "order.changed", {
                total: expectedPrice,
                lines: [{ key: lineId, price: expectedPrice }],
                differences: [],
                warnings,
              });
            if (changed) await bumpRevision(tx, [billId]);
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
              { allowBelowAdvances: true },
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
          if (decimalToCents(result.table.bill.total) < decimalToCents(before.paid))
            refuse(409, "bill.covered", {});
          return { table: result.table };
        },
        "/_order/api/dishes/" + lineId,
      );
    }),
  );
}
