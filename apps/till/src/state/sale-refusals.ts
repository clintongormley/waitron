import { isNetworkFailure } from "../api/client.js";
import { NO_BOX_ANSWERING } from "../api/server-router.js";
import type { StringKey } from "../i18n/strings.js";
import { clockReadingOf } from "../i18n/t.js";
import { recoveryRefusalOf } from "../widgets/recovery-refusal.js";
import {
  cardMachineRefused,
  isPaymentInFlight,
  isPaymentsReceived,
  isTakePaymentRefusal,
  refusedBeforeRoute,
} from "./bill-payment.js";
import { billUnsentOf, type UnsentRefusal } from "./bill-unsent.js";
import type { CounterError } from "./counter-error.js";
import {
  MEAL_END_REFUSALS,
  isPermanentSaleRefusal,
  refusedBeforeLookup,
} from "./meal-end-refusals.js";
import { overLimitOf, settleRefusalOf, tableWriteError } from "./refusal-errors.js";
import { seatingRefusalOf } from "./seating-refusal.js";

/**
 * A refused Print the bill as said, the party and not-served refusals aside. Nobody approves Print
 * the bill, so a refused permission is the signed-in person's own.
 *
 * `meal_end.refused`, `meal_end.cannot_file` and a takeover's words say nothing was printed, which
 * the server's own refusal can say: its transaction rolled back or never began. `server.internal` is
 * not such a refusal: the client also names any failed response without Waitron's error body that
 * way. Nor is anything while the bill is `uncertain`: an earlier send got no answer and can still
 * issue its ticket after this one is refused, so words saying none was issued give way to the warning.
 */
export function mealEndError(error: unknown, uncertain: boolean): CounterError {
  const refusal = (error ?? {}) as {
    code?: unknown;
    reason?: unknown;
    clockAt?: unknown;
    offsetMinutes?: unknown;
    ownerName?: unknown;
  };
  const code = typeof refusal.code === "string" ? refusal.code : undefined;
  if (uncertain && refusedBeforeLookup(error)) return "meal_end.unconfirmed";
  if (code === "draft.taken_over")
    return uncertain
      ? "meal_end.unconfirmed"
      : { printTakenOver: typeof refusal.ownerName === "string" ? refusal.ownerName : "" };
  if (code === "authorization.not_permitted") return "take_payment.not_permitted";
  if (code === "device_profile.not_admitted") return "meal_end.not_admitted";
  if (code === "session.not_open") return { code: "session.required" };
  if (code === "venue.time_zone_not_ready")
    return typeof refusal.reason === "string" ? { code, reason: refusal.reason } : { code };
  if (code === "clock.unusable") {
    const reading = clockReadingOf(refusal);
    return reading === undefined ? { code } : { clockUnusable: reading };
  }
  if (isPermanentSaleRefusal(error)) {
    if (uncertain) return "meal_end.unconfirmed";
    return code === "sale.number_reused" ? "meal_end.refused" : "meal_end.cannot_file";
  }
  const overLimit = overLimitOf(error);
  if (overLimit !== undefined) return overLimit;
  const said =
    code !== undefined && MEAL_END_REFUSALS.has(code) ? { code } : tableWriteError(error);
  if (said !== "table.error") return said;
  return code === undefined || code === "server.internal" || uncertain
    ? "meal_end.unconfirmed"
    : "meal_end.refused";
}

/** After an earlier send of the same sale or refund that got no answer, a refusal given before any
 * route ran leaves its outcome unknown. */
export function unknownAfterRefusalBeforeRoute(
  error: unknown,
  earlierUnanswered: boolean,
): boolean {
  return earlierUnanswered && refusedBeforeRoute(error);
}

export function wholeTabErrorOf(
  error: unknown,
  tender: { manualCard: boolean },
  earlierUnanswered = false,
): CounterError {
  if (unknownAfterRefusalBeforeRoute(error, earlierUnanswered)) return "sale.unconfirmed";
  if (cardMachineRefused(error)) return "other_card.removed";
  const saleRefusal = saleRefusalOf(error, tender);
  if (saleRefusal !== undefined) return saleRefusal;
  return isPaymentsReceived(error) ? "bill.pay_with_bill_payments" : settlingErrorOf(error);
}

export function seatingError(error: unknown): CounterError {
  if (isPermanentSaleRefusal(error)) return "place.refused";
  const said = seatingRefusalOf(error) ?? overLimitOf(error);
  if (said !== undefined) return said;
  const code = (error as { code?: string } | undefined)?.code;
  return code !== undefined && MEAL_END_REFUSALS.has(code) ? { code } : tableWriteError(error);
}

/** A drawer refusal the operator can act on keeps its own sentence; anything else is a retry. */
export function drawerError(code: string | undefined): StringKey | { code: string } {
  if (code === "storage.disk_full" || code === NO_BOX_ANSWERING) return { code };
  return code === "drawer.not_attached" ? code : "drawer.error";
}

/** `manualCard`: the tender is a card already charged on a terminal the box does not talk to. */
export function saleRefusalOf(
  error: unknown,
  tender: { manualCard: boolean },
):
  | Extract<
      StringKey,
      | "tender.tip_not_recorded"
      | "sale.disk_full"
      | "sale.disk_full_manual_card"
      | "sale.chain_handed_over_manual_card"
      | "sale.invoice_changed_manual_card"
      | "sale.charged_disk_full"
      | "sale.charged_clock_unusable"
      | "sale.charged_clock_unconfirmed"
      | "sale.clock_unconfirmed"
    >
  | UnsentRefusal
  | { code: string; recoveryUrl?: string; manualCard?: true }
  | { clockUnusable: { clockAt: string; offsetMinutes: number } }
  | undefined {
  if (tender.manualCard) {
    const unsentBill = billUnsentOf(error);
    if (unsentBill) return { unsentBill, manualCard: true };
  }
  const recovery = recoveryRefusalOf(error);
  if (recovery !== undefined)
    return { ...recovery, ...(tender.manualCard ? { manualCard: true as const } : {}) };
  const refusal = error as
    | {
        code?: string;
        reason?: unknown;
        clockAt?: unknown;
        offsetMinutes?: unknown;
      }
    | undefined;
  switch (refusal?.code) {
    case "bill.tip_not_allowed":
      return tender.manualCard ? "tender.tip_not_recorded" : undefined;
    case "fiscal.taxpayer_domicile_missing":
      return tender.manualCard ? { code: refusal.code, manualCard: true } : { code: refusal.code };
    case "sale.full_invoice_unavailable":
    case "fiscal.fingerprint_mismatch":
      return { code: refusal.code };
    case "invoice.choice_changed":
      return tender.manualCard ? "sale.invoice_changed_manual_card" : { code: refusal.code };
    case "handover.stepping_down":
    case "fiscal.chain_handed_over":
      return tender.manualCard ? "sale.chain_handed_over_manual_card" : { code: refusal.code };
    // The router refuses before fetching, so the terminal charge can still be recorded.
    case NO_BOX_ANSWERING:
      return { code: NO_BOX_ANSWERING };
    case "storage.disk_full":
      return tender.manualCard ? "sale.disk_full_manual_card" : "sale.disk_full";
    case "sale.charged_not_recorded":
      return refusal.reason === "disk_full"
        ? "sale.charged_disk_full"
        : refusal.reason === "clock_unusable"
          ? "sale.charged_clock_unusable"
          : refusal.reason === "clock_unconfirmed"
            ? "sale.charged_clock_unconfirmed"
            : { code: "sale.charged_not_recorded" };
    case "clock.unusable": {
      const reading = clockReadingOf(refusal);
      return reading === undefined ? { code: "clock.unusable" } : { clockUnusable: reading };
    }
    case "clock.unconfirmed":
      return "sale.clock_unconfirmed";
    default:
      return undefined;
  }
}

export function profileRefusalOf(
  error: unknown,
): { code: "device.cash_not_allowed" | "device.forbidden_action" } | undefined {
  const code = (error as { code?: unknown } | undefined)?.code;
  return code === "device.cash_not_allowed" || code === "device.forbidden_action"
    ? { code }
    : undefined;
}

export function reprintErrorKey(error: unknown): CounterError {
  const code = (error as { code?: string } | undefined)?.code;
  return code === "storage.disk_full" ||
    code === "receipt.no_printer" ||
    code === "receipt.printer_unavailable"
    ? { code }
    : "reprint.error";
}

/** What a refused payment says once `saleRefusalOf` and any check of the site's own have passed it by. */
export function settlingErrorOf(
  error: unknown,
):
  | Extract<
      StringKey,
      | "sale.refused"
      | "sale.unconfirmed"
      | "take_payment.not_permitted"
      | "sale.payment_in_flight"
      | "sale.error"
    >
  | NonNullable<ReturnType<typeof settleRefusalOf>> {
  return isPermanentSaleRefusal(error)
    ? "sale.refused"
    : isNetworkFailure(error)
      ? "sale.unconfirmed"
      : isTakePaymentRefusal(error)
        ? "take_payment.not_permitted"
        : isPaymentInFlight(error)
          ? "sale.payment_in_flight"
          : (settleRefusalOf(error) ?? "sale.error");
}

/** Bill payments use `pay` for a reader capability refusal. */
export function isReaderRefusal(error: unknown): boolean {
  const refused = error as { code?: string; action?: unknown } | undefined;
  return refused?.code === "device.forbidden_action" && refused.action === "pay";
}
