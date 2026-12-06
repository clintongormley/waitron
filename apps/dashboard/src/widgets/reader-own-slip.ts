import { html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-switch.js";
import { t } from "../i18n/t.js";
import { switchWithHint } from "./switch-hint.js";

/** The Edit reader dialog's "Prints its own slip" switch, its hint under the label. */
export function readerOwnSlip(
  checked: boolean,
  disabled: boolean,
  changed: (checked: boolean, control: HTMLElement) => void,
): TemplateResult {
  const hint = t("payments.prints_own_slip_hint");
  return switchWithHint(
    html`<wt-switch
      name="prints-own-slip-automatically"
      data-test="reader-own-slip"
      label=${t("payments.prints_own_slip")}
      description=${hint}
      .checked=${checked}
      ?disabled=${disabled}
      @wt-change=${(event: CustomEvent<{ checked: boolean }>) =>
        changed(event.detail.checked, event.currentTarget as HTMLElement)}
    ></wt-switch>`,
    hint,
    "reader-own-slip-hint",
  );
}
