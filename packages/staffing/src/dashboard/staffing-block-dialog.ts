import { html } from "lit";
import { shiftWorkFields } from "./shift-work-fields.js";
import {
  workLengths,
  minuteOfServiceDay,
  areaKey,
  blockFitsDay,
  roleWorksIn,
  type AreaRef,
  type StaffingBlock,
} from "../slots.js";
import { STEP_TIME } from "../block-model.js";
import type { StaffRole, StaffingGuideRange } from "../staffing-types.js";
import { hoursActions, hoursFields } from "@waitron/venue-service/painter";
import { areaPicker, headcountField } from "./painter-parts.js";
import { t } from "./strings.js";

type BlockDraft = StaffingBlock & { area: string };

export function blockFields(
  draft: BlockDraft,
  mode: "add" | "changed" | "unchanged",
  areas: readonly { area: AreaRef; name: string }[],
  roles: readonly StaffRole[],
  addRole: () => void,
  update: () => void,
  cutover: string,
  submit: (remove: boolean) => void,
  guides: readonly StaffingGuideRange[] = [],
) {
  const adding = mode === "add";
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
  const tooLong =
    (draft.setupMinutes ?? 0) + (draft.cleanupMinutes ?? 0) >
    minuteOfServiceDay(draft.endsAt, draft.startsAt);
  const inherited = {
    setupMinutes: workLengths({ ...draft, setupMinutes: undefined }, cutover, guides).setupMinutes,
    cleanupMinutes: workLengths({ ...draft, cleanupMinutes: undefined }, cutover, guides)
      .cleanupMinutes,
  };
  const disabled = Boolean(tooLong || mode === "unchanged" || startError || endError || !selected);
  const label = t("staffing.painter.new_staff_role") + "…";
  const changeTime = (edge: "startsAt" | "endsAt", value: string) => {
    draft[edge] = value;
    update();
  };
  return html`
    <div class="block-fields">
      ${areaPicker(choices, draft.area, false, (value) => {
        draft.area = value;
        if (!accepts(areas.find(({ area }) => areaKey(area) === value)!.area))
          draft.staffRoleId = "";
        update();
      })}
      ${
        eligible.length
          ? html`<wt-combobox
              name="staff-role"
              label=${t("staffing.grid.staff_role")}
              searchPlaceholder=${t("staffing.role.search")}
              noResultsLabel=${t("staffing.role.no_results")}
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
      ${hoursFields(draft, cutover, endError, changeTime, { quartersOnly: true, startError })}
      ${shiftWorkFields(
        draft,
        false,
        (patch) => {
          Object.assign(draft, patch);
          for (const key of ["setupNote", "cleanupNote"] as const)
            if (draft[key]?.trim() === "") draft[key] = undefined;
          update();
        },
        inherited,
        tooLong,
      )}
    </div>
    ${hoursActions(adding, disabled, (remove) => {
      if (!remove && disabled) return;
      if (!(draft.setupMinutes ?? inherited.setupMinutes)) draft.setupNote = undefined;
      if (!(draft.cleanupMinutes ?? inherited.cleanupMinutes)) draft.cleanupNote = undefined;
      submit(remove);
    })}
  `;
}
