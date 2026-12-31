import "@waitron/ui/src/components/wt-modal.js";
import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-input.js";
import { t } from "../i18n/t.js";

export const onlineAddressStyles = css`
  .online-address {
    display: grid;
    align-items: start;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--wt-space-2);
  }
  .online-address[data-host] {
    grid-template-columns: minmax(0, max-content) minmax(calc(2 * var(--wt-tap-min)), 1fr);
  }
  .online-address p {
    margin: 0;
    display: flex;
    align-items: center;
    min-block-size: var(--wt-field-height);
    padding-block: calc(var(--wt-space-3) + var(--wt-font-size-sm)) var(--wt-space-2);
    font-size: var(--wt-text-control-font-size);
    color: var(--wt-color-text-muted);
    overflow-wrap: anywhere;
  }
  @media (pointer: fine) {
    .online-address p {
      font-size: var(--wt-field-text-font-size-fine);
    }
  }
  .online-address wt-input {
    grid-column: 2;
    min-inline-size: 0;
  }
`;

export function onlineAddressInput(
  name: string,
  value: string,
  required: boolean,
  saving: boolean,
  error: string,
  edit: (value: string) => void,
  prefix?: string,
  example = t("customer_menu.address_example"),
) {
  return html`<div class="online-address" ?data-host=${!!prefix}>
    ${prefix ? html`<p>${prefix}</p>` : nothing}
    <wt-input
      name=${name}
      label=${t("customer_menu.address")}
      placeholder=${example}
      autocorrect="off"
      spellcheck="false"
      autocapitalize="none"
      autocomplete="off"
      .value=${value}
      .required=${required}
      .disabled=${saving}
      .error=${error}
      @wt-change=${(event: CustomEvent<{ value: string }>) => edit(event.detail.value)}
    ></wt-input>
  </div>`;
}

export function onlineLinkConfirmation(
  open: boolean,
  heading: string,
  close: () => void,
  save: () => void,
  turnOff = false,
  description = t("customer_menu.old_links_stop"),
) {
  return html`<wt-modal
    size="compact"
    .open=${open}
    heading=${heading}
    description=${description}
    @wt-close=${() => close()}
  >
    <wt-form-actions slot="footer">
      <wt-button slot="cancel" variant="secondary" autofocus @click=${() => close()}>
        ${t(turnOff ? "action.cancel" : "customer_menu.keep_live_link")}
      </wt-button>
      <wt-button
        variant="danger"
        @click=${() => {
          close();
          save();
        }}
        >${t(turnOff ? "cloud.turn_off" : "action.save")}</wt-button
      >
    </wt-form-actions>
  </wt-modal>`;
}
