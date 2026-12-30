import { orderLabelFor } from "../state/counter-paid-settlement.js";
import { orderLabel } from "../widgets/order-label.js";
import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { fill, t } from "../i18n/t.js";
import { billActionRow } from "./order-bill-sheet.js";

export interface TransferSource {
  tabId: string;
  label: string;
}

export function transferMenuRow(
  host: HTMLElement,
  detail: TransferSource,
  label: string,
  disabled = false,
) {
  return billActionRow(
    "department_transfer.move",
    () =>
      host.dispatchEvent(
        new CustomEvent("open-transfers", { bubbles: true, composed: true, detail }),
      ),
    { action: "transfers", label, disabled },
  );
}

export function transferMenuLabel(
  tabId: string | undefined,
  sent: readonly DepartmentTransfer[] | undefined,
  jobs: readonly DepartmentTransfer[] = [],
  canSend = true,
) {
  if (tabId === undefined || sent === undefined) return;
  const waiting = sent.find((row) => row.tabId === tabId && row.status === "pending");
  if (!waiting) return canSend ? t("department_transfer.move") : undefined;
  const department = waiting.summary?.destinationDepartmentName ?? waiting.localDestination;
  if (!department) return t("department_transfer.pending");
  return fill(
    t(
      jobs.some((job) => job.id === waiting.id)
        ? "department_transfer.unanswered"
        : "department_transfer.waiting_for",
    ),
    { department },
  );
}

export function transferOrderName(
  summary:
    | Pick<NonNullable<DepartmentTransfer["summary"]>, "orderNumber" | "tabLabel" | "tableLabel">
    | undefined,
) {
  return (
    summary &&
    [
      orderLabelFor(summary.orderNumber).replaceAll(" ", "\u00a0"),
      orderLabel({ label: summary.tabLabel, tableLabel: summary.tableLabel }),
    ]
      .filter(Boolean)
      .join(" · ")
  );
}
