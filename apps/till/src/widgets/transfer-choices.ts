import { html } from "lit";
import { t } from "../i18n/t.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";

export function transferChoices(begin: (action: "accept" | "decline") => void) {
  return html`<div class="choices">
    <wt-form-actions
      ><wt-button slot="start" data-accept @click=${() => begin("accept")}
        >${t("department_transfer.accept")}</wt-button
      ><wt-button slot="start" data-decline variant="secondary" @click=${() => begin("decline")}
        >${t("department_transfer.decline")}</wt-button
      ></wt-form-actions
    >
  </div>`;
}
