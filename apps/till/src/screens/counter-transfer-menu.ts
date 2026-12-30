import type { DepartmentTransfer } from "../api/department-transfers-api.js";
import { fill, t } from "../i18n/t.js";

export function transferMenuLabel(
  tabId: string | undefined,
  sent: readonly DepartmentTransfer[] | undefined,
  jobs: readonly DepartmentTransfer[] = [],
  canSend = true,
) {
  if (tabId === undefined || sent === undefined) return;
  const waiting = sent.find((row) => row.tabId === tabId && row.status === "pending");
  if (!waiting) return canSend ? t("department_transfer.move") : undefined;
  if (!waiting.summary) return t("department_transfer.pending");
  return fill(
    t(
      jobs.some((job) => job.id === waiting.id)
        ? "department_transfer.unanswered"
        : "department_transfer.waiting_for",
    ),
    { department: waiting.summary.destinationDepartmentName },
  );
}
