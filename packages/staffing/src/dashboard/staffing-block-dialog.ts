import { html } from "lit";
import { areaKey, roleWorksIn, type AreaRef, type StaffingBlock } from "../slots.js";
import type { StaffRole } from "../staffing-types.js";
import { hoursFields } from "@waitron/venue-service/painter";
import { areaPicker, headcountField } from "./painter-parts.js";
import { t } from "./strings.js";

export function blockFields(
  draft: StaffingBlock & { area: string },
  adding: boolean,
  areas: readonly { area: AreaRef; name: string }[],
  roles: readonly StaffRole[],
  addRole: () => void,
  update: () => void,
  cutover: string,
) {
  const role = roles.find((r) => r.id === draft.staffRoleId);
  const accepts = (area: AreaRef) => !role || roleWorksIn(role.worksIn, area);
  const choices = adding ? areas : areas.filter(({ area }) => accepts(area));
  const current = areas.find(({ area }) => areaKey(area) === draft.area)!;
  const eligible = roles.filter((r) => roleWorksIn(r.worksIn, current.area));
  const label = t("staffing.painter.new_staff_role") + "…";
  return html`
    ${areaPicker(choices, draft.area, false, (value) => {
      draft.area = value;
      if (!accepts(areas.find(({ area }) => areaKey(area) === value)!.area)) draft.staffRoleId = "";
      update();
    })}
    ${
      eligible.length
        ? html`<wt-combobox
            name="staff-role"
            label=${t("staffing.grid.staff_role")}
            .options=${[...eligible.map((r) => ({ value: r.id, label: r.name })), { value: "add", label, action: true }]}
            .value=${draft.staffRoleId}
            required
            preserve-order
            @wt-combobox-action=${() => addRole()}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              draft.staffRoleId = event.detail.value;
              update();
            }}
          ></wt-combobox>`
        : html`<p>${t("staffing.painter.no_eligible_roles")}</p>
            <wt-button variant="secondary" @click=${() => addRole()}>${label}</wt-button>`
    }
    ${headcountField({
      headcount: () => draft.headcount,
      setHeadcount: (value) => {
        draft.headcount = value;
        update();
      },
    })}
    ${hoursFields(
      draft,
      cutover,
      "",
      (edge, value) => {
        draft[edge] = value;
        update();
      },
      { quartersOnly: true },
    )}
  `;
}
