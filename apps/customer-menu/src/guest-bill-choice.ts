import { PARTY_NAME_MAX, type guestMenuWords } from "@waitron/shared";
import { html, nothing } from "lit";
import type { CustomerMenuPage } from "./customer-menu-page.js";
import { chooseOwn } from "./guest-first-order.js";

export function billSheet(
  page: CustomerMenuPage,
  { text, language }: ReturnType<typeof guestMenuWords>,
) {
  const pass = page.orderPass;
  if (page.billDraft === undefined || !pass || !page.table || page.table.movedAlone) return nothing;
  const name = page.billDraft.trim();
  const dismiss = async (started = false) => {
    page.billDraft = undefined;
    await page.updateComplete;
    page.shadowRoot
      ?.querySelector<HTMLElement>(
        started ? ".bill-list [aria-expanded]" : ".bill-list wt-button[icon=menu-add]",
      )
      ?.focus();
  };
  return html`<wt-step-sheet
    open
    modal
    class="bill-sheet"
    focus-sheet
    lang=${language}
    .heading=${text.ownBill}
    @wt-step-sheet-dismiss=${() => dismiss()}
  >
    <wt-input
      required
      .error=${page.billInvalid && !name ? text.nameRequired! : ""}
      label=${text.billGuest}
      .maxlength=${PARTY_NAME_MAX}
      .value=${page.billDraft}
      @wt-change=${(event: CustomEvent<{ value: string }>) => {
        page.billDraft = event.detail.value;
      }}
    ></wt-input>
    <p class="bill-stays">${text.billStays}</p>
    <wt-button
      variant="primary"
      ?disabled=${page.billInvalid && !name}
      @click=${() => {
        if (!name) {
          page.billInvalid = true;
          page.shadowRoot?.querySelector<HTMLElement>(".bill-sheet wt-input")?.focus();
          return;
        }
        chooseOwn(pass, name);
        void dismiss(true);
        page.chooseBill = false;
        page.table = { ...page.table!, bill: undefined };
        page.onTableChange?.(false, true);
      }}
      >${text.startBill}</wt-button
    ></wt-step-sheet
  >`;
}
