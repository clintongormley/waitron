import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  adjustmentEndings,
  adjustmentLines,
  adjustments,
  copyPendingDiscountsToParts,
  insertPendingDiscount,
  type NewPendingDiscount,
} from "@waitron/adjustments";
import { workingOrderLines, type Transaction } from "@waitron/db";

const GIVEN_AGAIN = ["comp", "discount_percent", "discount_amount"] as const;

/** `ids` as one bound value, so the statement's bound values do not grow with the bill. */
const listed = (ids: readonly string[]) =>
  sql`(select value from json_each(${JSON.stringify(ids)}))`;

/**
 * Holds on `toBillId` each comp and discount the printed bill `fromBillId` was invoiced with, on
 * its target's copy (`copyOf`, each line's copy by its id): the same action, percentage, reason,
 * people, note and time, an amount as what its record took off, and a dish's or an extra's stage as
 * its record holds it, naming the record it gives again (plan A1621 D17). A share of another
 * bill's whole-bill discount is held again as a share, with no stage, on the line its record
 * names. A record that came off the bill, ended, is not given again, nor is an amount that took
 * nothing off. A dish's discount over several of its rows is held on each, as giving holds it on
 * each portion of a till row.
 */
export async function giveDiscountsAgain(
  tx: Transaction,
  fromBillId: string,
  toBillId: string,
  copyOf: ReadonlyMap<string, string>,
): Promise<void> {
  const records = await tx
    .select()
    .from(adjustments)
    .where(
      and(
        eq(adjustments.workingOrderId, fromBillId),
        inArray(adjustments.action, [...GIVEN_AGAIN]),
      ),
    )
    .orderBy(sql`${adjustments}.rowid`);
  if (records.length === 0) return;
  const ids = records.map(({ id }) => id);
  const ended = new Set(
    (
      await tx
        .select({ id: adjustmentEndings.adjustmentId })
        .from(adjustmentEndings)
        .where(inArray(adjustmentEndings.adjustmentId, listed(ids)))
    ).map(({ id }) => id),
  );
  const standing = records.filter(
    ({ id, action, reduction }) =>
      !ended.has(id) && !(action === "discount_amount" && reduction === 0),
  );
  const lines = await tx
    .select({
      id: workingOrderLines.id,
      lineNo: workingOrderLines.lineNo,
      name: workingOrderLines.name,
      parentLineId: workingOrderLines.parentLineId,
      setMenuRole: workingOrderLines.setMenuRole,
      setMenuId: workingOrderLines.setMenuId,
    })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, fromBillId));
  const lineOf = new Map(lines.map((line) => [line.id, line]));
  const covered = await tx
    .select({ adjustmentId: adjustmentLines.adjustmentId, lineId: adjustmentLines.lineId })
    .from(adjustmentLines)
    .where(inArray(adjustmentLines.adjustmentId, listed(ids)));
  let position = 0;
  for (const record of standing) {
    const shared = record.sharedFromBillName !== null;
    const given: NewPendingDiscount = {
      action: record.action as (typeof GIVEN_AGAIN)[number],
      percentBp: record.action === "discount_percent" ? record.percentBp : null,
      amount: record.action === "discount_amount" ? record.reduction : null,
      origin: shared ? "bill_share" : "given",
      sharedFromBillName: record.sharedFromBillName,
      sharedFromPercentBp: record.sharedFromPercentBp,
      givenTogether: randomUUID(),
      position: (position += 1),
      reasonId: record.reasonId,
      reasonName: record.reasonName,
      policySnapshot: record.policySnapshot,
      requestedBy: record.requestedBy,
      approvedBy: record.approvedBy,
      note: record.note,
      givenAt: record.createdAt,
      reappliesAdjustmentId: record.id,
    };
    if (record.lineId === null) {
      await insertPendingDiscount(tx, { ...given, workingOrderId: toBillId });
      continue;
    }
    const line = lineOf.get(record.lineId);
    if (line === undefined) continue;
    if (line.setMenuRole === "set_menu" && !shared) {
      await insertPendingDiscount(tx, {
        ...given,
        workingOrderId: toBillId,
        setMenuLineId: copyOf.get(line.id)!,
        setMenuId: line.setMenuId!,
        setMenuName: line.name,
      });
      continue;
    }
    // An extra's own discount is on the extra alone; a dish's covers each of its rows.
    const rows =
      line.parentLineId !== null
        ? [line]
        : [
            line,
            ...covered
              .filter(({ adjustmentId }) => adjustmentId === record.id)
              .map(({ lineId }) => lineOf.get(lineId))
              .filter(
                (row): row is (typeof lines)[number] =>
                  row !== undefined &&
                  row.id !== line.id &&
                  row.parentLineId === null &&
                  row.setMenuRole !== "set_menu",
              )
              .sort((a, b) => a.lineNo - b.lineNo),
          ];
    const carved = record.splits.find(
      ({ from, to }) => to === line.id && !rows.some(({ id }) => id === from),
    );
    const first = copyOf.get(line.id)!;
    const id = await insertPendingDiscount(tx, {
      ...given,
      lineId: first,
      carvedFrom: carved === undefined ? null : (copyOf.get(carved.from) ?? null),
      givenStage: shared ? null : record.stage,
    });
    await copyPendingDiscountsToParts(
      tx,
      rows.slice(1).map((row) => ({ from: first, to: copyOf.get(row.id)! })),
      new Set([id]),
    );
  }
}
