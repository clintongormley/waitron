import { html, nothing } from "lit";
import { createRef, ref } from "lit/directives/ref.js";
import { departmentChoice } from "@waitron/workforce/department-choice";
import type { TillClockState } from "../api/attendance-api.js";
import { t } from "../i18n/t.js";
import { trackDialog } from "./track-dialog.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";

export function clockDepartment(
  clock: TillClockState | null,
  busy: boolean,
  change: (id: string | null) => void,
) {
  if (!clock?.tipDepartments || clock.state === "out") return nothing;
  const { tipDepartments, currentTipDepartment: current } = clock;
  const all = t(tipDepartments.length === 2 ? "clock.both" : "clock.all");
  const value = current === null ? all : tipDepartments.find((d) => d.id === current)?.name;
  const dialog = createRef<HTMLElementTagNameMap["wt-dialog"]>();
  const close = () => {
    dialog.value!.open = false;
  };
  return html`<div class="account-group" data-keep-open>
    <wt-menu-row
      action
      chevron
      data-tip-department
      data-keep-open
      .label=${t("clock.department")}
      .value=${value ?? clock.currentTipDepartmentName ?? ""}
      .disabled=${busy}
      @click=${() => {
        dialog.value!.open = true;
      }}
    ></wt-menu-row>
    <wt-dialog ${ref(dialog)} ${trackDialog()} full-screen .ariaLabel=${t("clock.department")}>
      <wt-full-screen-panel>
        <wt-top-bar
          slot="header"
          .heading=${t("clock.department")}
          .backLabel=${t("action.back")}
          @wt-back=${close}
        ></wt-top-bar>
        <div style="display:grid;gap:var(--wt-space-2);padding:var(--wt-space-4)">
          ${departmentChoice(
            tipDepartments,
            all,
            current,
            (id) => {
              close();
              if (id !== current) change(id);
            },
            busy,
          )}
        </div>
      </wt-full-screen-panel>
    </wt-dialog>
  </div>`;
}
