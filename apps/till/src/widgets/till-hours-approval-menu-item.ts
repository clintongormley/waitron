import { html, nothing } from "lit";
import { t } from "../i18n/t.js";

export function hoursApprovalMenuItem(count: number | undefined, open: () => void) {
  if (count === undefined) return nothing;
  const label = count ? `${t("hours.approval")} · ${count}` : t("hours.approval");
  return html`<wt-button icon="menu-hours" class="hours-approval" @click=${open}
    >${label}</wt-button
  >`;
}
