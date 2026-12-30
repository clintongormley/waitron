import { html } from "lit";
import { areaKey, blockFitsDay, roleWorksIn, type AreaRef, type StaffingBlock } from "../slots.js";
import { sameBlock, STEP_TIME } from "../block-model.js";
import type { StaffRole } from "../staffing-types.js";
import { hoursActions, hoursFields } from "@waitron/venue-service/painter";
import { areaPicker, headcountField } from "./painter-parts.js";
import { t } from "./strings.js";

type BlockDraft = StaffingBlock & { area: string };

export function blockFields(
  draft: BlockDraft,
  original: BlockDraft | undefined,
  areas: readonly { area: AreaRef; name: string }[],
  roles: readonly StaffRole[],
  addRole: () => void,
  update: () => void,
  cutover: string,
  submit: (remove: boolean) => void,
) {
  const adding = !original;
  const unchanged = original?.area === draft.area && sameBlock(original, draft);
  const startError = STEP_TIME.test(draft.startsAt) ? "" : t("staffing.shift.invalid_startsAt");
  const endError =
    !STEP_TIME.test(draft.endsAt) || (!startError && !blockFitsDay(draft, cutover))
      ? t("staffing.shift.invalid_endsAt")
      : "";
  const role = roles.find((r) => r.id === draft.staffRoleId);
  const accepts = (area: AreaRef) => !role || roleWorksIn(role.worksIn, area);
  const choices = adding
    ? areas
    : areas.filter(({ area }) => areaKey(area) === draft.area || accepts(area));
  const current = areas.find(({ area }) => areaKey(area) === draft.area)!;
  const eligible = roles.filter((r) => roleWorksIn(r.worksIn, current.area));
  const selected = eligible.find((r) => r.id === draft.staffRoleId);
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
            .value=${selected?.id ?? ""}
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
      endError,
      (edge, value) => {
        draft[edge] = value;
        update();
      },
      { quartersOnly: true, startError },
    )}
    ${hoursActions(adding, Boolean(unchanged || startError || endError || !selected), submit)}
  `;
}
