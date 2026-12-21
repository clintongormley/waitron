import { html, nothing } from "lit";
import { repeat } from "lit/directives/repeat.js";
import type { WtRowActions } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import type { NamedBillMenu } from "../state/table-set-menu-bill.js";
import { tableMenuSubheading } from "../widgets/floor-table-menu.js";
import { tableActionIcon } from "../widgets/table-party-actions.js";

export interface SetMenuDiscountChoice extends NamedBillMenu {
  description: string;
}

export function setMenuDiscountPicker(
  choices: readonly SetMenuDiscountChoice[],
  fromMenu: (event: Event, choose: () => void) => void,
  discount: (lineId: string, name: string) => void,
) {
  if (choices.length === 0) return nothing;
  const key = "table.discount_set_menu";
  const label = t(key);
  const heading = label.replace(/…$/, "");
  return html`<wt-row-actions
    align="start"
    class="table-action-sheet"
    data-set-menu-discount-picker
    data-keep-open
    bottom-sheet
    panel
    label=${label}
    sheet-label=${heading}
  >
    <button slot="opener" type="button" data-row-choice>
      <wt-menu-row label=${label} chevron>${tableActionIcon(key)}</wt-menu-row>
    </button>
    ${tableMenuSubheading(heading)}
    ${repeat(
      choices,
      ({ menu }) => menu.key,
      ({ menu, name, description }) =>
        html`<button
          type="button"
          data-row-choice
          data-discount-menu-key=${menu.key}
          @click=${(event: Event) => {
            const billMenu = (event.currentTarget as HTMLElement).closest<WtRowActions>(
              "[data-table-menu]",
            );
            fromMenu(event, () => {
              billMenu?.hide({ restoreFocus: true });
              discount(menu.key, name);
            });
          }}
        >
          <wt-menu-row
            label=${name}
            .description=${description}
            .value=${formatMoney(menu.amount, currentLocale())}
            chevron
          ></wt-menu-row>
        </button>`,
    )}
  </wt-row-actions>`;
}
