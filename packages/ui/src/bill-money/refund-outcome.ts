import { billPayBalance, type BillMoneyBalance } from "./balance.js";
import { calendarDateKey, formatClockTime, formatRecentMinute } from "@waitron/shared";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";

export interface RefundDecision {
  countedBy?: string;
  countedAt?: string;
  recordedBy?: string;
  recordedAt?: string;
  sentAt?: string;
  provider?: string;
  returned?: string;
}

export function recentRefundTime(at: string, locale: string, timeZone?: string): string {
  const now = new Date();
  return calendarDateKey(at, timeZone) === calendarDateKey(now, timeZone)
    ? formatClockTime(Date.parse(at), timeZone, locale)
    : formatRecentMinute(at, locale, { now, timeZone }).replaceAll(" ", "\u00a0");
}

export function refundMayStillArrive(refund: RefundDecision) {
  return refund.sentAt && Date.now() - Date.parse(refund.sentAt) < 7 * 86400000;
}

export function waitingForSumUp(refund: RefundDecision & { state: string }) {
  return refund.state === "pending" && refund.provider === "sumup" && !!refund.sentAt;
}

export function staffBillBalance(balance: BillMoneyBalance | null, locale: string) {
  const waiting = balance?.payments.flatMap((p) => p.refunds?.filter(waitingForSumUp) ?? []);
  return billPayBalance(
    balance,
    locale,
    undefined,
    waiting,
    fill(billMoneyWords(locale)["refund_waiting.row"], { provider: "SumUp" }),
  );
}

export function refundOutcome(
  refund: RefundDecision & { state: string; createdAt: string },
  locale: string,
  timeZone?: string,
  note = "",
) {
  const words = billMoneyWords(locale);
  const t = (key: keyof typeof words) => words[key];
  if (refund.countedBy && refund.countedAt) {
    return {
      at: refund.createdAt,
      counted: true,
      message: fill(t("refund_waiting.history_counted"), {
        name: refund.countedBy,
        time: recentRefundTime(refund.countedAt, locale, timeZone),
      }),
      note: [refundMayStillArrive(refund) && t("refund_waiting.history_risk"), note]
        .filter(Boolean)
        .join("\n"),
    };
  }
  if (refund.recordedBy && refund.recordedAt) {
    const decision = {
      name: refund.recordedBy,
      time: recentRefundTime(refund.recordedAt, locale, timeZone),
    };
    if (refund.state === "failed")
      return {
        at: refund.createdAt,
        message: fill(t("refund_waiting.recorded_failed"), decision),
        note,
      };
    return {
      at: refund.createdAt,
      note: [fill(t("refund_waiting.recorded"), decision), note].filter(Boolean).join("\n"),
    };
  }
  if (refund.provider === "sumup" && refund.sentAt) {
    if (refund.state === "pending") {
      return {
        message: fill(t("refund_waiting.history_waiting"), { provider: "SumUp" }),
        note,
      };
    }
    if (refund.state === "completed")
      return {
        at: refund.createdAt,
        note: [t("refund_waiting.confirmed"), note].filter(Boolean).join("\n"),
      };
    if (refund.state === "failed" && !refund.returned)
      return { at: refund.createdAt, note, message: t("refund_waiting.not_refunded") };
  }
  return { note };
}
