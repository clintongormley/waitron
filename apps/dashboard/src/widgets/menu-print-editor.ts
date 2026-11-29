import { CUSTOMER_MENU_PRINT_CHOICES, type CustomerMenuPrintPreferences } from "@waitron/shared";
import { html } from "lit";
import { t } from "../i18n/t.js";

export function renderMenuPrintEditor(
  print: CustomerMenuPrintPreferences,
  saving: boolean,
  edit: (change: Partial<CustomerMenuPrintPreferences>) => void,
) {
  return html`<div class="online-settings">
    <div class="online-appearance print-settings">
      ${Object.entries(CUSTOMER_MENU_PRINT_CHOICES).map(([choice, values]) => {
        const key = choice as keyof typeof CUSTOMER_MENU_PRINT_CHOICES;
        return html`<wt-segmented-control
          ?equal-width=${key === "paper"}
          name=${`customer-print-${key}`}
          label=${t(`customer_menu.print_${key}`)}
          .options=${values.map((value) => ({
            value,
            label:
              value === "a3" || value === "a4" || value === "a5"
                ? value.toUpperCase()
                : t(`customer_menu.print_${value}`),
          }))}
          .value=${print[key]}
          .disabled=${saving}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            edit({ [key]: event.detail.value });
          }}
        ></wt-segmented-control>`;
      })}
    </div>
  </div>`;
}
