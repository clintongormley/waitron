import {
  supplementAmount,
  underSetMenus as groupRows,
  type SetMenuPayEntry as Entry,
} from "@waitron/ui/src/bill-money/set-menu-rows.js";
import { html, type TemplateResult } from "lit";
import { formatMoney, type Decimal } from "@waitron/shared";
import "@waitron/ui/src/components/wt-dish-pick-row.js";
import { currentLocale } from "../i18n/t.js";
import type { PayLine } from "./bill-pay-dialog.js";
import { dishQuantityText } from "./dish-format.js";
export { setMenuPayRowStyles } from "@waitron/ui/src/bill-money/set-menu-rows.js";

type SetMenuOfLine = NonNullable<PayLine["setMenu"]>;

export type SetMenuPayEntry = Entry<PayLine[], SetMenuOfLine>;

export function underSetMenus(groups: readonly PayLine[][]): SetMenuPayEntry[] {
  return groupRows(
    groups,
    (group) => group[0]!.setMenu,
    (menu) => menu.lineId,
  );
}

export function setMenuHeadingRow(menu: SetMenuOfLine, highlighted = false): TemplateResult {
  return html`<wt-dish-pick-row
    data-set-menu
    .displayOnly=${true}
    ?highlighted=${highlighted}
    .label=${dishQuantityText(menu.name, menu.quantity)}
    .amount=${formatMoney(menu.total, currentLocale())}
  ></wt-dish-pick-row>`;
}

/** A set-menu dish's amount: none when the menu covers it, else what it adds with a leading +. */
export const setMenuDishAmount = (total: Decimal): string =>
  supplementAmount(total, currentLocale());
