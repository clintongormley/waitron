import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { workingOrderLines, workingOrders, type Transaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { applyAdjustment, type ApproverPin, type CheckedApprover } from "./adjustments-apply.js";
import { readRows, standInRow, type Row } from "./adjustment-rows.js";
import type { BillEditExpected } from "./order-drafts.js";
import { checkPartyRevision, partyFamily, partyRevision, runServiceCommand } from "./parties.js";
import { requireReopenedBillParty } from "./reopened-party-guard.js";
import { assertTabOpen } from "./stored-order-lines.js";
import type { TillSaleResult } from "./till-sale.js";
import type { TradingAdmission } from "./trading-admission.js";
import type { TradingContext } from "./trading-context.js";
import { readOrderRevision, type OrderAttendance } from "./working-order-context.js";
import "./errors.js";

export interface DiscountDish {
  lineId: string;
  /** Every portion line of one till row, `lineId` among them. */
  lineIds?: string[];
}

export interface DiscountItemsAsk {
  submissionId: string;
  /** The bill every dish is on. */
  expectedEdit: BillEditExpected;
  expectedPartyRevision: number;
  expectedBillRevision: number;
  reasonId: string;
  action: "comp" | "discount_percent";
  percentBp?: number;
  note?: string;
  approver?: ApproverPin;
  dishes: DiscountDish[];
}

export type DiscountItemsCommand = Omit<DiscountItemsAsk, "approver"> & {
  admission: TradingAdmission;
  approver?: CheckedApprover;
};

export interface DiscountItemsAnswer {
  revision: number;
  billRevision: number;
  invoice?: TillSaleResult;
}

/** Refuses, as `management.request_invalid` on `lineIds`, portions that are not one till row. */
async function requireOneRow(
  tx: Transaction,
  billId: string,
  { lineId, lineIds }: Required<DiscountDish>,
  rows?: readonly Row[],
): Promise<void> {
  await standInRow(
    tx,
    billId,
    { lineId, lineIds, action: "comp" },
    rows ?? (await readRows(tx, billId)),
  );
}

/** Every dish `ask` names, in line order and each row's portions too, once the bill is this
 * party's or a linked one's, open, at both revisions, and each dish a dish line of it that is not
 * a whole set menu and is still one till row where it names one. Reads only. */
async function requireDiscountable(
  tx: Transaction,
  partyId: string,
  ask: DiscountItemsCommand,
): Promise<DiscountDish[]> {
  const { billId } = ask.expectedEdit;
  const billRevision = await assertTabOpen(tx, billId);
  const [bill] = await tx
    .select({ partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  if (
    bill!.partyId !== partyId &&
    (bill!.partyId === null || !(await partyFamily(tx, partyId)).includes(bill!.partyId))
  )
    throw new AppError("bill.other_party", { workingOrderId: billId });
  await checkPartyRevision(tx, partyId, ask.expectedPartyRevision, "any");
  if (billRevision !== ask.expectedBillRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: billId,
      revision: billRevision,
    });
  const rows = await readRows(tx, billId);
  const rowOf = new Map(rows.map((row) => [row.id, row]));
  const lineNo = (id: string) => rowOf.get(id)!.lineNo;
  const dishes: DiscountDish[] = [];
  for (const { lineId, lineIds } of ask.dishes) {
    for (const id of lineIds ?? [lineId]) {
      const row = rowOf.get(id);
      if (row === undefined || row.parentLineId !== null)
        throw new AppError("tab.line_not_found", { tabId: billId, lineId: id });
      if (row.setMenuRole === "set_menu") throw new AppError("set_menu.worked_out_by_bill", {});
    }
    if (lineIds === undefined) {
      dishes.push({ lineId });
      continue;
    }
    await requireOneRow(tx, billId, { lineId, lineIds }, rows);
    dishes.push({ lineId, lineIds: [...lineIds].sort((a, b) => lineNo(a) - lineNo(b)) });
  }
  return dishes.sort((a, b) => lineNo(a.lineId) - lineNo(b.lineId));
}

/** Whether the row's portions still make one till row: discounting an earlier dish can move one of
 * them into a set menu. */
async function stillOneRow(
  tx: Transaction,
  billId: string,
  dish: Required<DiscountDish>,
): Promise<boolean> {
  try {
    await requireOneRow(tx, billId, dish);
    return true;
  } catch (error) {
    if (
      !(error instanceof AppError) ||
      error.code !== "management.request_invalid" ||
      (error.params as { field?: string }).field !== "lineIds"
    )
      throw error;
    return false;
  }
}

/** The portions among `ids` still on the bill, in the order given. */
async function stillOnBill(tx: Transaction, billId: string, ids: readonly string[]) {
  const here = await tx
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(and(eq(workingOrderLines.workingOrderId, billId), inArray(workingOrderLines.id, ids)));
  const known = new Set(here.map(({ id }) => id));
  return ids.filter((id) => known.has(id));
}

/** Gives every dish `ask` names the same Free or percentage discount, each judged with the ones
 * before it already held; a refusal undoes them all with the caller's transaction. `complete` runs
 * once, after the last dish. */
export async function discountItems(
  tx: Transaction,
  cfg: TradingContext,
  partyId: string,
  ask: DiscountItemsCommand,
  operatorId: string,
  attendance: OrderAttendance | undefined,
  policy: {
    fallbackLocale: string;
    complete: (billId: string) => Promise<TillSaleResult | null>;
  },
): Promise<DiscountItemsAnswer> {
  const { billId } = ask.expectedEdit;
  return runServiceCommand(
    tx,
    { kind: "party", partyId },
    ask.submissionId,
    "adjustment.discount-items",
    {
      partyId,
      dishes: ask.dishes
        .map((dish) =>
          dish.lineIds === undefined ? dish : { ...dish, lineIds: [...dish.lineIds].sort() },
        )
        .sort((a, b) => (a.lineId < b.lineId ? -1 : 1)),
      action: ask.action,
      percentBp: ask.percentBp,
      expectedEdit: ask.expectedEdit,
      operatorId,
      reasonId: ask.reasonId,
      note: ask.note,
      approverId: ask.approver?.personId,
    },
    async () => {
      const give = async ({ lineId, lineIds }: DiscountDish) => {
        await applyAdjustment(
          tx,
          cfg,
          {
            admission: ask.admission,
            orderId: billId,
            expectedEdit: ask.expectedEdit,
            expectedRevision: await readOrderRevision(tx, billId),
            lineId,
            ...(lineIds === undefined ? {} : { lineIds }),
            reasonId: ask.reasonId,
            action: ask.action,
            ...(ask.percentBp === undefined ? {} : { percentBp: ask.percentBp }),
            note: ask.note ?? null,
            operatorId,
            submissionId: createHash("sha256")
              .update(JSON.stringify([ask.submissionId, lineId]))
              .digest("hex"),
            ...(ask.approver === undefined ? {} : { approver: ask.approver }),
          },
          policy.fallbackLocale,
          attendance,
        );
      };
      for (const { lineId, lineIds } of await requireDiscountable(tx, partyId, ask)) {
        if (lineIds === undefined || (await stillOneRow(tx, billId, { lineId, lineIds }))) {
          await give({ lineId, ...(lineIds === undefined ? {} : { lineIds }) });
          continue;
        }
        for (const id of await stillOnBill(tx, billId, lineIds)) await give({ lineId: id });
      }
      const invoice = await policy.complete(billId);
      return {
        revision: await partyRevision(tx, partyId),
        billRevision: await readOrderRevision(tx, billId),
        ...(invoice === null ? {} : { invoice }),
      };
    },
    cfg.madeHereSink,
    (inner, id) => requireReopenedBillParty(inner, id, billId),
  );
}
