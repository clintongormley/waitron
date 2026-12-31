import { billPayBalance, type BillMoneyBalance } from "./balance.js";
import { calendarDateKey, formatClockTime, formatRecentMinute } from "@waitron/shared";
import { billMoneyWords, fill } from "../i18n/bill-money-strings.js";

export interface RefundDecision {
  countedBy?: string;
  countedAt?: string;
  recordedBy?: string;
  recordedAt?: string;
  sentAt?: string;
  boxTime?: string;
  lastLookupAt?: string;
  lastLookupAnswer?: "none" | "pending" | "ambiguous" | "unreachable" | null;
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

export function refundCount(name: string, at: string, locale: string, timeZone?: string) {
  return fill(billMoneyWords(locale)["refund_waiting.history_counted"], {
    name,
    time: recentRefundTime(at, locale, timeZone),
  });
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
      message: refundCount(refund.countedBy, refund.countedAt, locale, timeZone),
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

export function refundAvailableAt(refund: RefundDecision) {
  const minute = Date.parse(refund.sentAt!) + 60000;
  return refund.lastLookupAt && Date.parse(refund.lastLookupAt) >= minute ? 0 : minute;
}

export function refundLookup(
  refund: RefundDecision,
  checked: boolean,
  locale: string,
  timeZone?: string,
) {
  const words = billMoneyWords(locale);
  const { provider, lastLookupAnswer, lastLookupAt } = refund;
  const answer = lastLookupAnswer === undefined ? "unreachable" : lastLookupAnswer;
  const title =
    answer === "pending"
      ? "refund_waiting.making"
      : answer === "unreachable"
        ? "refund_waiting.offline"
        : answer === "none"
          ? checked
            ? "refund_waiting.still"
            : "refund_waiting.missing"
          : "refund_waiting.unclear";
  const time = answer && lastLookupAt ? recentRefundTime(lastLookupAt, locale, timeZone) : "";
  return {
    answer,
    title: fill(words[title], { provider: provider === "sumup" ? "SumUp" : (provider ?? "") }),
    when: time
      ? fill(
          words[
            answer === "unreachable" ? "refund_waiting.tried" : "bill_pay.last_checked"
          ].replace(" {time}", "\u00a0{time}"),
          { time: time.replaceAll(" ", "\u00a0") },
        )
      : "",
  };
}

export function refundLookupNote(
  refund: RefundDecision & { state: string },
  locale: string,
  timeZone?: string,
  checked = true,
) {
  if (
    !waitingForSumUp(refund) ||
    !refund.lastLookupAnswer ||
    refundAvailableAt(refund) > (refund.boxTime ? Date.parse(refund.boxTime) : Date.now())
  )
    return "";
  const { title, when } = refundLookup(refund, checked, locale, timeZone);
  return [title, when].filter(Boolean).join("\n");
}
