import type { BillRefundView } from "../api/payments-api.js";
import { clockTime, fill, t } from "../i18n/t.js";

export function refundLookup(
  refund: Pick<BillRefundView, "provider" | "lastLookupAnswer" | "lastLookupAt">,
  checked: boolean,
  timeZone?: string,
) {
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
  const time = answer && lastLookupAt ? clockTime(Date.parse(lastLookupAt), timeZone) : "";
  return {
    answer,
    title: fill(t(title), { provider: provider === "sumup" ? "SumUp" : (provider ?? "") }),
    when: time
      ? fill(
          t(answer === "unreachable" ? "refund_waiting.tried" : "bill_pay.last_checked").replace(
            " {time}",
            "\u00a0{time}",
          ),
          { time },
        )
      : "",
  };
}
