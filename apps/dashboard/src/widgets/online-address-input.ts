import { html } from "lit";
import "@waitron/ui/src/components/wt-input.js";
import { t } from "../i18n/t.js";

export function onlineAddressInput(
  name: string,
  value: string,
  required: boolean,
  saving: boolean,
  error: string,
  edit: (value: string) => void,
) {
  return html`<wt-input
    name=${name}
    label=${t("customer_menu.address")}
    placeholder=${t("customer_menu.address_example")}
    autocorrect="off"
    spellcheck="false"
    autocapitalize="none"
    autocomplete="off"
    .value=${value}
    .required=${required}
    .disabled=${saving}
    .error=${error}
    @wt-change=${(event: CustomEvent<{ value: string }>) => edit(event.detail.value)}
  ></wt-input>`;
}
