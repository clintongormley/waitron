import { roundedShortfall } from "@waitron/shared/src/i18n/disk-space.js";
import { centsToDecimal, formatRecentMinute } from "@waitron/shared";
import {
  alertMessage as registeredMessage,
  alertWords,
  registerAlertMessages,
  registerAlertWords,
} from "@waitron/dashboard-kit";
import {
  INCLUDED_TIP,
  RECEIPT_ISSUED,
  MISSING,
  MORE_MONEY,
  PAYMENT_STARTED,
  REFUND_STARTED,
  TOOK,
  REFUNDED,
  COUNTED_REFUND,
  REFUND_TWICE,
  REFUND_TIP,
  REFUND_PROVIDER_TIME,
  ALERT_MESSAGES,
  ALERT_WORDS,
  OVERPAID_RECEIPTS,
  SETTLE_OVERPAID,
} from "./alert-messages.js";

import { currentLocale, t } from "./t.js";

export { hasAlertMessage } from "@waitron/dashboard-kit";

registerAlertMessages(ALERT_MESSAGES);
registerAlertWords(ALERT_WORDS);

export function upgradeObstacle(reason: string): string {
  const list = ALERT_WORDS.upgrade_waiting!;
  return alertWords(list.words[reason] ?? list.otherwise, {}, currentLocale());
}

export function alertMessage(
  code: string,
  params: Readonly<Record<string, unknown>>,
  locale?: string,
) {
  if (code === "bill.refund_found") {
    const parts = [
      typeof params.countedBy === "string"
        ? alertWords(COUNTED_REFUND, params, locale)
        : registeredMessage(code, params, locale),
    ];
    if (params.lateOutcome === "twice") parts.push(alertWords(REFUND_TWICE, params, locale));
    if (params.lateOutcome === "tip") parts.push(alertWords(REFUND_TIP, params, locale));
    if (typeof params.at === "string") parts.push(alertWords(REFUND_PROVIDER_TIME, params, locale));
    return parts.join(" ");
  }
  if (code === "invoice_correction.filing_refused" && params.moneyBack === "0.00")
    return registeredMessage(code, { ...params, tipOnly: true }, locale);
  if (code === "upgrade.waiting" && params.reason === "backup")
    return registeredMessage(code, { ...params, backup: true }, locale);
  if (code === "backup.run_stopped" && params.spaceLow === true) {
    const reason = roundedShortfall(
      "backup",
      params.neededBytes,
      params.availableBytes,
      locale ?? currentLocale(),
    );
    if (reason) return `${t("backup.fault.disk_low.first", locale)}. ${reason}`;
  }
  if (code === "bill.returned_payment_conflict" && Array.isArray(params.lines)) {
    const l = locale ?? currentLocale();
    const rows = params.lines.map(
      ({
        orderNumber,
        orderLabel,
        at,
        cents,
        method,
        refunded,
        pending,
        tipCents,
        refundedCents,
        receipt,
      }) => {
        const amount = centsToDecimal(cents);
        const what = pending
          ? alertWords(refunded ? REFUND_STARTED : PAYMENT_STARTED, { amount }, l)
          : alertWords(refunded ? REFUNDED : TOOK, { taken: amount, finished: amount }, l);
        const how = t(
          method === "outside_waitron"
            ? "copied_bills.diff.outside_waitron"
            : method === "cash"
              ? "orders.detail.cash"
              : "orders.detail.card",
          l,
        );
        const tip = tipCents
          ? " " + alertWords(INCLUDED_TIP, { tip: centsToDecimal(tipCents) }, l)
          : "";
        const returned = refundedCents
          ? " " + alertWords(REFUNDED, { finished: centsToDecimal(refundedCents) }, l)
          : "";
        const issued = receipt ? " " + alertWords(RECEIPT_ISSUED, { invoice: receipt }, l) : "";
        return `#${orderNumber} · ${orderLabel ?? t("orders.counter", l)} · ${formatRecentMinute(at, l)} · ${how} · ${what}${tip}${returned}${issued}`;
      },
    );
    if (params.overflow) rows.push(alertWords(MORE_MONEY, {}, l));
    else if (params.more)
      rows.push(t("business_day.conflicts_more", l).replace("{count}", String(params.more)));
    return [alertWords(MISSING, {}, l), ...rows].join("\n");
  }
  const message = registeredMessage(code, params, locale);
  if (code !== "bill.overpaid") return message;
  return [
    message,
    ...(params.allIssued ? [alertWords(OVERPAID_RECEIPTS, params, locale)] : []),
    ...(params.open ? [alertWords(SETTLE_OVERPAID, params, locale)] : []),
  ].join(" ");
}
