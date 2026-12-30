import { css, html, nothing, type TemplateResult } from "lit";
import type { DirectiveResult } from "lit/directive.js";
import { ref } from "lit/directives/ref.js";
import { WtSwitch } from "../components/wt-switch.js";
import "../components/wt-button.js";
import { billMoneyWords } from "../i18n/bill-money-strings.js";

function focusConfirmation(toggle?: Element) {
  if (toggle instanceof WtSwitch) void toggle.updateComplete.then(() => toggle.focus());
}

export function terminalStep(state: {
  locale: string;
  total: string;
  confirmed: boolean;
  recordOnly?: boolean;
  attempted: boolean;
  sending: boolean;
  pinHint?: string;
  pressGuard?: DirectiveResult;
  cancelSlot?: "cancel";
  backLabel: string;
  confirm: (checked: boolean) => void;
  back: () => void;
  record: () => void;
}) {
  const { total } = state;
  const words = billMoneyWords(state.locale);
  const missing = state.attempted && !state.confirmed;
  const body = html`<div class="body-step" data-terminal>
    ${state.recordOnly ? nothing : html`<p class="heading">${words["give_back.terminal_heading"]}</p>`}
    <p class="total">${total}</p>
    ${state.recordOnly ? nothing : html`<p>${words["give_back.terminal_explain"].replace("{amount}", () => total)}</p>`}
    <div class="terminal-confirmation">
      <wt-switch
        name="terminal-done"
        required
        .invalid=${missing}
        ${missing ? ref(focusConfirmation) : nothing}
        .label=${words["give_back.terminal_done"].replace("{amount}", () => total)}
        .checked=${state.confirmed}
        .disabled=${state.sending}
        @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
          event.stopPropagation();
          state.confirm(event.detail.checked);
        }}
      ></wt-switch>
    </div>
    ${state.pinHint ? html`<p class="muted">${state.pinHint}</p>` : nothing}
  </div>`;
  return {
    body,
    footer: {
      main: html`<wt-button
        variant="primary"
        data-record
        ${state.pressGuard ?? nothing}
        .loading=${state.sending}
        .disabled=${state.sending || missing}
        @click=${state.record}
        >${words["give_back.terminal_record"]}</wt-button
      >`,
      others: [
        html`<wt-button
          variant="secondary"
          slot=${state.cancelSlot ?? nothing}
          data-terminal-back
          .disabled=${state.sending}
          @click=${state.back}
          >${state.backLabel}</wt-button
        >`,
      ],
    },
  };
}

/** A direct footer row hands its refusal to the dialog, above the refund notes. */
export function refundFooter(actions: TemplateResult): TemplateResult {
  return html`<div
    slot="footer"
    style="width: 100%; --wt-form-message-margin: 0 0 var(--wt-space-3)"
  >
    ${actions}
  </div>`;
}

export const refundStepStyles = css`
  legend,
  .heading {
    font-weight: var(--wt-font-weight-bold);
    margin-bottom: var(--wt-space-2);
  }
  [data-left][slot="above"],
  [data-left-room],
  [data-remainder] {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-md);
    margin: 0 0 var(--wt-space-2);
    text-align: center;
  }
  .body-step {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }
  .total {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }
`;
