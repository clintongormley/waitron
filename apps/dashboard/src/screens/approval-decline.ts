import { DeclineDialog } from "@waitron/ui/src/decline-dialog.js";
import type { ReactiveControllerHost } from "lit";
import { TIME_RANGE_SEPARATOR } from "@waitron/shared";
import { t } from "../i18n/t.js";

export function declineTime(date: string, times: string) {
  return (
    date.replaceAll(" ", "\u00a0") +
    " · " +
    times
      .replaceAll(TIME_RANGE_SEPARATOR, "\u2060" + TIME_RANGE_SEPARATOR + "\u2060")
      .replaceAll(" (", "\u00a0(")
  );
}

export class ApprovalDecline extends DeclineDialog {
  constructor(host: ReactiveControllerHost & HTMLElement) {
    super(
      host,
      () => t("action.cancel"),
      () => t("approvals.confirm_decline"),
    );
  }
}
