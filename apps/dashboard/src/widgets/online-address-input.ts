import "@waitron/ui/src/components/wt-modal.js";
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

export function onlineLinkConfirmation(
  open: boolean,
  heading: string,
  close: () => void,
  save: () => void,
) {
  return html`<wt-modal
    size="compact"
    .open=${open}
    heading=${heading}
    description=${t("customer_menu.old_links_stop")}
    @wt-close=${() => close()}
  >
    <wt-form-actions slot="footer">
      <wt-button slot="cancel" variant="secondary" autofocus @click=${() => close()}>
        ${t("customer_menu.keep_live_link")}
      </wt-button>
      <wt-button
        variant="danger"
        @click=${() => {
          close();
          save();
        }}
        >${t("action.save")}</wt-button
      >
    </wt-form-actions>
  </wt-modal>`;
}
