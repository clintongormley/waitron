import { holdReason } from "../i18n/a4-holds.js";
import type { StringKey } from "../i18n/strings.js";
import type { OrderDeliveries, OrderDeliveryAttempt } from "../api/orders-api.js";
import { fill, t } from "../i18n/t.js";

export function deliveryWords(
  attempt: OrderDeliveryAttempt | null,
  mayHaveArrived: boolean,
): string {
  if (attempt === null) return t("orders.detail.delivery_none");
  if (attempt.lateSuccess && !mayHaveArrived) return t("orders.detail.delivery_late_success");
  const hold = attempt.printerHold;
  switch (attempt.status) {
    case "queued":
      return t(
        attempt.medium === "a4"
          ? "orders.detail.delivery_waiting_office"
          : attempt.medium === "receipt"
            ? "orders.detail.delivery_waiting_receipt"
            : "orders.detail.delivery_sending",
      );
    case "sending": {
      if (hold === null) return t("orders.detail.delivery_sending");
      const reason = holdReason(hold);
      return reason === undefined
        ? t("orders.detail.delivery_held_no_reason")
        : fill("orders.detail.delivery_held", { reason });
    }
    case "sent":
      return t(`orders.detail.delivery_sent_${attempt.medium}`);
    case "failed":
      return t(mayHaveArrived ? "orders.detail.delivery_unknown" : "orders.detail.delivery_failed");
    case "unknown":
      return t(
        hold === null ? "orders.detail.delivery_unknown" : "orders.detail.delivery_unknown_held",
      );
  }
}

export function attemptLine(
  attempt: OrderDeliveryAttempt,
  mayExport: boolean,
  when: string,
): string {
  const parts = [
    when,
    t(`orders.detail.medium_${attempt.medium}`),
    t(`orders.detail.designation_${attempt.designation}`),
    t(
      attempt.lateSuccess
        ? "orders.detail.outcome_late_success"
        : attempt.status === "sending" && attempt.printerHold !== null
          ? "orders.detail.outcome_held"
          : `orders.detail.outcome_${attempt.status}`,
    ),
  ];
  if (attempt.personId !== null)
    parts.push(
      fill("orders.detail.requested_by", {
        name: attempt.personName ?? t("orders.staff_unknown"),
      }),
    );
  if (mayExport && attempt.invoiceRecipientEmail !== undefined)
    parts.push(
      fill("orders.detail.delivery_email_address", { address: attempt.invoiceRecipientEmail }),
    );
  return parts.join(" · ");
}

export function emailLabel(status: OrderDeliveries): StringKey {
  // Not from the resend offer, which the server withholds after `mail.address_refused`.
  const ended = status.current?.status === "failed" || status.current?.status === "unknown";
  if (!status.originalCompleted && status.current?.medium === "email" && ended) {
    return "orders.email_other";
  }
  return status.actions.email?.designation === "duplicate" ? "orders.email_copy" : "orders.email";
}
