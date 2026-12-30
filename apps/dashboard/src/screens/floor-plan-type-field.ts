import { html, nothing, type LitElement } from "lit";
import { live } from "lit/directives/live.js";
import { makeT, type DashboardRequest } from "@waitron/dashboard-kit";
import "@waitron/venue-service/dashboard/table-type-dialog";
import "@waitron/ui/src/components/wt-combobox.js";
import { t } from "../i18n/t.js";
import type { PlanType } from "../api/venue-api.js";

export const typeText = makeT<"types.gone" | "types.add">();

export class TypeField {
  private adding = false;
  constructor(
    private host: LitElement & {
      types: readonly PlanType[];
      departmentId: string;
      request?: DashboardRequest;
    },
  ) {}

  render(id: string, error: string, parent: object | undefined, choose: (type: PlanType) => void) {
    const host = this.host;
    const toggle = (open: boolean) => {
      this.adding = open;
      host.requestUpdate();
    };
    return html`<wt-combobox
        name="typeId"
        search="never"
        required
        label=${t("floor_plan_editor.type")}
        .value=${live(id)}
        .error=${error}
        .options=${[...host.types.map((row) => ({ value: row.id, label: row.name })), { value: "add", label: typeText("types.add") + "…" }]}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          const value = event.detail.value;
          if (value === "add") return toggle(true);
          const row = host.types.find((type) => type.id === value);
          if (row) choose(row);
        }}
      ></wt-combobox>
      ${
        !this.adding
          ? nothing
          : html`<wt-table-type-dialog
              .request=${host.request}
              .departmentId=${host.departmentId}
              .draftParent=${parent}
              @wt-close=${(event: Event) => {
                event.stopPropagation();
                toggle(false);
              }}
              @wt-table-type-saved=${(event: CustomEvent<PlanType>) => {
                host.types = [...host.types, event.detail];
                toggle(false);
                choose(event.detail);
              }}
            ></wt-table-type-dialog>`
      }`;
  }
}
