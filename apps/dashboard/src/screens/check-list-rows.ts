import { isUnreachableReadError } from "@waitron/dashboard-kit";
import type { StuckTenderRefundRow } from "../api/tender-refund-types.js";
import type {
  HeldPaymentRow,
  StuckBillPaymentRow,
  StuckBillRefundRow,
} from "../api/payments-api.js";
import { codeOf } from "../i18n/codes.js";
import type { CheckListRead } from "./check-list-read.js";

export type CheckRow =
  StuckBillPaymentRow | StuckBillRefundRow | StuckTenderRefundRow | HeldPaymentRow;

/** A bill refund also names the bill payment it refunds. */
export function checkRowId(row: CheckRow): string {
  if ("refundId" in row) return row.refundId;
  if ("billPaymentId" in row) return row.billPaymentId;
  return "paymentId" in row ? row.paymentId : row.id;
}

/** After a reply that does not say whether the box acted (a gateway's failure page reads as
 * `server.internal`), reads the row's list again: `goneCode` once the row is no longer in it. */
export async function afterLostReply(
  error: unknown,
  list: Pick<CheckListRead, "load" | "failure"> & { readonly rows: readonly CheckRow[] | null },
  row: CheckRow,
  goneCode: string,
): Promise<unknown> {
  if (!isUnreachableReadError(error) && codeOf(error) !== "server.internal") return error;
  await list.load(true);
  const listed = list.rows?.some((other) => checkRowId(other) === checkRowId(row));
  return list.failure || listed ? error : { code: goneCode };
}

/** The row whose Check is out, and where its list showed it. */
export interface PressedCheck {
  readonly list: CheckListRead["name"];
  readonly row: CheckRow;
  readonly index: number;
}

type CheckList = Pick<CheckListRead, "name" | "rows">;

export function pressedCheck(list: CheckList, row: CheckRow): PressedCheck {
  const index = (list.rows as readonly CheckRow[]).findIndex(
    (other) => checkRowId(other) === checkRowId(row),
  );
  return { list: list.name, row, index };
}

/** The list's rows with the pressed row put back: the box leaves a refund out while it checks it. */
export function withPressedRow<R>(
  list: { readonly name: CheckListRead["name"]; readonly rows: readonly R[] | null },
  pressed: PressedCheck | null,
): readonly R[] | null {
  const { rows } = list;
  if (!rows || pressed?.list !== list.name) return rows;
  const id = checkRowId(pressed.row);
  if (rows.some((row) => checkRowId(row as CheckRow) === id)) return rows;
  return [...rows.slice(0, pressed.index), pressed.row as R, ...rows.slice(pressed.index)];
}
