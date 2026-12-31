import { compareDecimal, decimal } from "@waitron/shared";
import type { BillUnsent } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { recoveryRefusalOf } from "../widgets/recovery-refusal.js";
import { isPaymentsReceived, refusalOf } from "./bill-payment.js";
import { billUnsentOf } from "./bill-unsent.js";
import type { CounterError, ExcessCause } from "./counter-error.js";
import { DRAFT_REFUSALS, type DraftRefused, type DraftSaveOutcome } from "./draft-sync.js";
import { TABLE_REFUSALS } from "./table-refusals.js";

function setMenuRefusal(error: unknown): CounterError | undefined {
  const refusal = error as
    | {
        code?: unknown;
        dishName?: unknown;
      }
    | null
    | undefined;
  if (typeof refusal?.code !== "string" || !refusal.code.startsWith("set_menu.")) return undefined;
  const { code, dishName } = refusal;
  return { code, dishName };
}

/** An edit refused because a booking's payment is more than it would leave the bill at, with the
 * amounts its sentence names. */
export function overBooking(error: unknown) {
  const refused = error as { code?: string; advances?: string; mealTotal?: string } | undefined;
  if (refused?.code !== "advance.exceeds_bill") return undefined;
  const { code, advances, mealTotal } = refused;
  return { code, advances, mealTotal, reason: "finish" };
}

/** An edit refused because it would leave the bill below the payments on it with their own receipt,
 * with the amount its sentence names. */
export function belowOwnReceipts(error: unknown) {
  const refused = error as { code?: string; advances?: string } | undefined;
  if (refused?.code !== "bill.below_advances") return undefined;
  return { code: refused.code, advances: refused.advances };
}

export function tableWriteError(error: unknown, seatingBooking = false): CounterError {
  const recovery = recoveryRefusalOf(error) ?? overBooking(error) ?? belowOwnReceipts(error);
  if (recovery !== undefined) return recovery;
  const period = periodRefusal(error);
  if (period !== undefined) return period;
  const setMenu = setMenuRefusal(error);
  if (setMenu !== undefined) return setMenu;
  const refused = error as { code?: string; tableId?: unknown } | undefined;
  const code = refused?.code;
  if (code === undefined || !TABLE_REFUSALS.has(code)) return "table.error";
  const nameTable =
    code === "table.needs_moving" ||
    (seatingBooking &&
      (code === "tab.already_open" ||
        code === "table.needs_clearing" ||
        code === "table.taken_off"));
  return nameTable && typeof refused!.tableId === "string"
    ? { code, tableId: refused!.tableId }
    : withDishes(code, error);
}

/** A `station.no_default` refusal keeps the dishes it names, and an `order.dining_fixed` one the
 * way it names, for the sentence that names them. */
function withDishes(
  code: string,
  error: unknown,
): { code: string; dishes?: string; dining?: string } {
  if (code === "bill.refund_confirmed") return refusalOf(error);
  const { dishes, dining } = (error ?? {}) as { dishes?: unknown; dining?: unknown };
  if (code === "order.dining_fixed" && typeof dining === "string") return { code, dining };
  return code === "station.no_default" && typeof dishes === "string" && dishes !== ""
    ? { code, dishes }
    : { code };
}

const TABLE_WARNING_REFUSALS = new Set(["service_zone.not_allowed", "device.forbidden_action"]);

export function tableWarningError(error: unknown): CounterError {
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && TABLE_WARNING_REFUSALS.has(code)
    ? { code }
    : tableWriteError(error);
}

/** Another person holding the bill refuses every save, but a till leaving it with no edit of its
 * own waiting lost nothing. */
export function lostNothing(saved: DraftSaveOutcome, ownEditWaiting: boolean): boolean {
  return !ownEditWaiting && typeof saved === "object" && saved.refused === "draft.taken_over";
}

export function draftRefusalError(
  { refused, ownerName }: DraftRefused,
  unsent = false,
): CounterError {
  if (refused === "draft.taken_over")
    return unsent ? { takenOver: ownerName ?? "", unsent } : { takenOver: ownerName ?? "" };
  if (refused === "draft.out_of_date") return "table.draft_changed_elsewhere";
  if (refused === "product.not_sold_separately" || refused === "tab.not_open")
    return { code: refused };
  return DRAFT_REFUSALS.has(refused) || refused === "session.required"
    ? { code: refused }
    : tableWriteError({ code: refused });
}

export function profileZoneRefusal(error: unknown): { code: string } | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "device_profile.no_service_zone" || code === "service_zone.not_allowed"
    ? { code }
    : undefined;
}

/** The device's profile refusing a zone's offers says so in its own words; any other failure to
 * read them is a load failure. */
export function zoneLoadError(error: unknown): CounterError {
  return profileZoneRefusal(error) ?? "service_zone.load_error";
}

/** A refused take-over: the drafts have been read again, so each says what changed. */
export function takeOverRefusalError(code: string): CounterError {
  if (code === "draft.out_of_date" || code === "draft.taken_over") return "table.take_over_changed";
  if (code === "draft.not_found") return "table.take_over_gone";
  if (code === "draft.already_submitted") return "table.take_over_sent";
  return tableWriteError({ code });
}

/** Refusals of a tab-line or group command, shown in their code's own words: each says what the
 * operator can still do. */
const LINE_REFUSALS = new Set([
  "product.unavailable",
  "product.variant_unavailable",
  "product.not_sold_separately",
  "extras.unsupported_product",
  "ticket.already_started",
  "ticket.already_fired",
  "ticket.already_served",
  "ticket.not_sent",
  "ticket.made_here",
  "working_order.already_collected",
  "route.station_inactive",
  "station.not_found",
  "tab.serve_quantity_invalid",
  "group.not_held",
  "group.not_waiting",
  "group.not_found",
  "group.line_held",
  "group.line_cancelled",
  "submission.id_reused",
]);

export function isGroupGone(error: unknown): boolean {
  const code = (error as { code?: string } | undefined)?.code;
  return code === "group.not_held" || code === "group.not_found";
}

export function lineWriteError(error: unknown): CounterError {
  const code = (error as { code?: string } | undefined)?.code;
  return code !== undefined && LINE_REFUSALS.has(code) ? { code } : tableWriteError(error);
}

/** Refusals the counter shows in their own words (`codeMessage`), because each says what the
 * generic "try again" does not: what to do next, or, for `device.profile_changed`, that no card was
 * charged. */
const ACTIONABLE_REFUSALS = new Set([
  "device.unauthorized",
  "tab.portions_too_many",
  "fiscal.fingerprint_mismatch",
  "fiscal.chain_handed_over",
  "bill.unsent_dishes",
  "service_zone.closed",
  "device.forbidden_action",
  "device.profile_changed",
  "order.payment_in_flight",
  "product.unavailable",
  "product.variant_unavailable",
  "product.not_sold_separately",
  "extras.unsupported_product",
  "sale.total_exceeds_simplified_limit",
  "department.operation_description_required",
  "sale.department_missing",
  "storage.disk_full",
  "clock.unconfirmed",
  "menu_period.ended",
  "station.no_default",
  "order.dining_fixed",
  "order.dining_locked",
  "bill.reopened",
  "bill.reopened_away",
  "bill.not_overpaid",
  "bill.overpaid_changed",
  "bill.refund_confirmed",
  "bill.refund_in_progress",
]);

/** A refusal for passing the simplified-invoice limit that names the limit, as the server sends it. */
export function overLimitOf(error: unknown): { overLimit: string } | undefined {
  const refusal = error as { code?: string; limit?: unknown } | undefined;
  return refusal?.code === "sale.total_exceeds_simplified_limit" &&
    typeof refusal.limit === "string"
    ? { overLimit: refusal.limit }
    : undefined;
}

export function settleRefusalOf(error: unknown):
  | { overLimit: string }
  | { unsentBill: BillUnsent }
  | {
      code:
        | "sale.empty_basket"
        | "department.operation_description_required"
        | "sale.department_missing"
        | "bill.unsent_dishes"
        | "draft.out_of_date"
        | "draft.taken_over";
    }
  | undefined {
  const unsent = billUnsentOf(error);
  if (unsent !== undefined) return { unsentBill: unsent };
  const code = (error as { code?: string } | undefined)?.code;
  if (
    code === "sale.empty_basket" ||
    code === "department.operation_description_required" ||
    code === "sale.department_missing" ||
    code === "bill.unsent_dishes" ||
    code === "draft.out_of_date" ||
    code === "draft.taken_over"
  )
    return { code };
  return overLimitOf(error);
}

export const HAND_OVER_REFUSALS = new Set([
  "working_order.already_collected",
  "working_order.not_settled",
  "ticket.not_fired",
  "submission.id_reused",
  "storage.disk_full",
]);

/** Refusals naming a line the table's offers can mark once they are read again. */
export const UNSELLABLE_LINE_REFUSALS = new Set([
  "product.unavailable",
  "product.variant_unavailable",
  "product.not_sold_separately",
]);

function periodRefusal(error: unknown): CounterError | undefined {
  const { code, menuId } = (error ?? {}) as { code?: unknown; menuId?: unknown };
  if (code === "menu_period.last_orders") return { code };
  if (code !== "menu_period.not_running") return undefined;
  return { code, ...(typeof menuId === "string" ? { menuId } : {}) };
}

export function tipOnAdvance(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === "bill.below_advances";
}

export function counterError(error: unknown, fallback: StringKey): CounterError {
  const recovery = recoveryRefusalOf(error);
  if (recovery !== undefined) return recovery;
  const unsent = billUnsentOf(error);
  if (unsent !== undefined) return { unsentBill: unsent };
  const period = periodRefusal(error);
  if (period !== undefined) return period;
  if (isPaymentsReceived(error)) return "bill.pay_with_bill_payments";
  const setMenu = setMenuRefusal(error);
  if (setMenu !== undefined) return setMenu;
  const overLimit = overLimitOf(error);
  if (overLimit !== undefined) return overLimit;
  const code = (error as { code?: string } | undefined)?.code;
  if (code === "invoice_delivery.email_unavailable") return { code, printedInstead: true };
  return code !== undefined && ACTIONABLE_REFUSALS.has(code) ? withDishes(code, error) : fallback;
}

export function discardError(error: unknown): CounterError {
  const recovery = recoveryRefusalOf(error);
  if (recovery !== undefined) return recovery;
  if (isPaymentsReceived(error)) return "held.discard_holds_money";
  const code = (error as { code?: string } | undefined)?.code;
  if (code === "draft.taken_over") return "held.discard_editing";
  if (code === "bill.unsent_dishes") return "held.discard_unsent";
  if (code === "working_order.not_open" || code === "working_order.not_found") return "held.stale";
  return code === "fiscal.fingerprint_mismatch" ||
    code === "fiscal.chain_handed_over" ||
    code === "order.payment_in_flight" ||
    code === "bill.refund_in_progress" ||
    code === "storage.disk_full" ||
    code === "clock.unconfirmed" ||
    code === "draft.out_of_date"
    ? { code }
    : "held.park_error";
}

export function refusedBillIn(error: unknown): { billId?: string } {
  const billId = (error as { workingOrderId?: unknown }).workingOrderId;
  return typeof billId === "string" ? { billId } : {};
}

/** A table refusal as said: one that would leave the bill owing less than it has received names
 * by how much, with the offer to give that back first. */
export function billWriteError(error: unknown, cause: ExcessCause = "move"): CounterError {
  const refused = error as { code?: unknown; excess?: unknown } | undefined;
  return refused?.code === "bill.received_exceeds_total" && typeof refused.excess === "string"
    ? { excess: refused.excess, ...(cause === "move" ? {} : { cause }) }
    : tableWriteError(error);
}

export function isPartyOutOfDate(error: unknown): boolean {
  return (error as { code?: string } | undefined)?.code === "party.out_of_date";
}

/** A Counter bill holding payments: what it still owes, or once it is overpaid, `bill.overpaid`
 * when `reportOverpaid` and nothing otherwise. */
export function billPaymentsNotice(
  outstanding: string,
  reportOverpaid: boolean,
): CounterError | undefined {
  return compareDecimal(decimal(outstanding), decimal("0")) < 0
    ? reportOverpaid
      ? { code: "bill.overpaid" }
      : undefined
    : { billPayments: outstanding };
}
