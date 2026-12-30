import { html } from "lit";
import { seatCount } from "./floor-plan-draft.js";
import { live } from "lit/directives/live.js";
import { makeT, type DashboardRequest } from "@waitron/dashboard-kit";
import "@waitron/venue-service/dashboard/table-type-dialog";
import "@waitron/ui/src/components/wt-combobox.js";
import { t } from "../i18n/t.js";
import type { PlanType } from "../api/venue-api.js";

export const typeText = makeT<"types.gone" | "types.add">();

export function typeField(
  types: readonly PlanType[],
  id: string,
  error: string,
  choose: (row: PlanType) => void,
  add: () => void,
) {
  return html`<wt-combobox
    name="typeId"
    search="never"
    required
    label=${t("floor_plan_editor.type")}
    .value=${live(id)}
    .error=${error}
    .options=${[...types.map((row) => ({ value: row.id, label: row.name, description: seatCount(row.seats) })), { value: "add", label: typeText("types.add") + "…", action: true }]}
    @wt-combobox-action=${add}
    @wt-change=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      const row = types.find((type) => type.id === event.detail.value);
      if (row) choose(row);
    }}
  ></wt-combobox>`;
}

export function typeDialog(
  request: DashboardRequest | undefined,
  departmentId: string,
  parent: object | undefined,
  close: (row?: PlanType) => void,
) {
  return html`<wt-table-type-dialog
    .request=${request}
    .departmentId=${departmentId}
    .draftParent=${parent}
    @wt-close=${(event: Event) => {
      event.stopPropagation();
      close();
    }}
    @wt-table-type-saved=${(event: CustomEvent<PlanType>) => close(event.detail)}
  ></wt-table-type-dialog>`;
}
