import { html } from "lit";
import { t } from "../i18n/t.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { submitOnEnter } from "@waitron/ui";
import { amountEntry } from "./till-amount-entry.js";

/** The card tip with the till keypad under it; Enter presses `action`. */
export function tipEntry(
  root: ShadowRoot,
  value: string,
  invalid: boolean,
  action: string,
  change: (event: CustomEvent<{ value: string }>) => void,
) {
  const entry = amountEntry({
    name: "tip",
    className: "tip-input",
    label: t("card.tip"),
    value,
    error: invalid ? t("bill_pay.tip_invalid") : "",
    change,
    keydown: (event) => submitOnEnter(event, root.querySelector<HTMLElement>(action)),
    enter: () => pressIfEnabled(root.querySelector<HTMLElement>(action)),
  });
  return html`${entry.field}${entry.pad}`;
}
