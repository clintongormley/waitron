import { type TemplateResult, css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-icon.js";
import type { DeviceProfile } from "../api/devices-api.js";
import { fill, t } from "../i18n/t.js";
import { renderGroupError } from "./device-profile-switch-group.js";
import { radioChoiceStyles, renderRadioChoices } from "./radio-choice-row.js";

export const devicePairingStyles = [
  radioChoiceStyles,
  css`
    .pair-fields > wt-input {
      --wt-field-max-width: none;
    }
    .pair-match {
      --wt-action-native-icon-color: var(--wt-color-success);
      display: flex;
      align-items: center;
      gap: var(--wt-space-2);
      margin: 0;
      color: var(--wt-color-success);
      font-weight: var(--wt-font-weight-bold);
    }
    .pair-choices {
      display: grid;
      gap: var(--wt-space-2);
      min-inline-size: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
    .pair-choices legend {
      margin-block-end: var(--wt-space-2);
      padding: 0;
      font-weight: var(--wt-font-weight-bold);
    }
    .pair-choices .radio-choice:has([aria-invalid="true"]) {
      border-color: var(--wt-color-danger);
    }
  `,
];

export function renderPairMatch(number: string | undefined) {
  return number === undefined
    ? nothing
    : html`<p class="pair-match" role="status" data-test="pair-match">
        <wt-icon name="check" size="lg" aria-hidden="true"></wt-icon>
        ${fill("devices.join_match_confirmed", { number })}
      </p>`;
}

export function renderPairProfileChoices(
  profiles: readonly DeviceProfile[],
  selected: string,
  error: string,
  disabled: boolean,
  onChoice: (value: string) => void,
): TemplateResult {
  return html`<fieldset class="pair-choices" data-test="pair-profile">
    <legend>${t("devices.join_profile_question")}</legend>
    ${renderGroupError("pair-profile", error)}
    ${renderRadioChoices({
      name: "profileId",
      selected,
      choices: profiles.map(({ id, name, formFactor }) => ({
        value: id,
        label: name,
        hint: t(`device_profiles.kind.${formFactor}`),
      })),
      errorId: error ? "pair-profile-error" : undefined,
      disabled,
      boxed: true,
      required: true,
      onChoice,
    })}
  </fieldset>`;
}
