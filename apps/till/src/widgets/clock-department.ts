import { html, nothing } from "lit";
import type { TillClockState } from "../api/attendance-api.js";
import { t } from "../i18n/t.js";
export function clockDepartment(clock: TillClockState | null, busy: boolean, open: () => void) {
  if (!clock?.tipDepartments || clock.state === "out") return nothing;
  const { tipDepartments, currentTipDepartment: current } = clock;
  const all = t(tipDepartments.length === 2 ? "clock.both" : "clock.all");
  const value = current === null ? all : tipDepartments.find((d) => d.id === current)?.name;
  return html`<div class="account-group" data-keep-open>
    <wt-menu-row
      action
      chevron
      data-tip-department
      data-keep-open
      .label=${t("clock.department")}
      .value=${value ?? clock.currentTipDepartmentName ?? ""}
      .disabled=${busy}
      @click=${open}
    ></wt-menu-row>
  </div>`;
}
