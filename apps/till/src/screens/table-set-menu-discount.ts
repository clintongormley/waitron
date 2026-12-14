import { html, nothing } from "lit";
import type { WtRowActions } from "@waitron/ui";
import { formatMoney } from "@waitron/shared";
import { currentLocale, t } from "../i18n/t.js";
import { namedBillMenus, type BillMenu } from "../state/table-set-menu-bill.js";
import { tableActionIcon } from "../widgets/table-party-actions.js";

export function setMenuDiscountPicker(
  menus: readonly BillMenu[],
  fromMenu: (event: Event, choose: () => void) => void,
  discount: (lineId: string, name: string) => void,
) {
  const groups = new Map<string, BillMenu[]>();
  for (const menu of menus) {
    const group = groups.get(menu.kind) ?? [];
    group.push(menu);
    groups.set(menu.kind, group);
  }
  const choices = [...groups.values()].flatMap(namedBillMenus).filter(({ menu }) => menu.saved);
  if (choices.length === 0) return nothing;
  const key = "table.discount_set_menu";
  const label = t(key);
  return html`<wt-row-actions
    class="table-action-sheet"
    data-set-menu-discount
    data-keep-open
    bottom-sheet
    panel
    label=${label}
    sheet-heading=${label}
  >
    <button slot="opener" type="button" data-row-choice>
      <wt-menu-row label=${label} chevron>${tableActionIcon(key)}</wt-menu-row>
    </button>
    ${choices.map(
      ({ menu, name }) =>
        html`<button
          type="button"
          data-row-choice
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
            .value=${formatMoney(menu.amount, currentLocale())}
            chevron
          ></wt-menu-row>
        </button>`,
    )}
  </wt-row-actions>`;
}
