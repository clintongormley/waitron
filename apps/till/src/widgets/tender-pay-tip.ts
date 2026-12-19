import { css, html } from "lit";
import { t } from "../i18n/t.js";
import { pressIfEnabled } from "../state/pad-keys.js";
import { submitOnEnter } from "@waitron/ui";
import { amountEntry } from "./till-amount-entry.js";

/**
 * The card tip with the till keypad under it. Enter in the field presses `action`; the keypad's
 * Enter does too only while `padEnter` answers true, since the key router sends it a hardware
 * Enter pressed while nothing has focus.
 */
/** The tip runs to the screen's edges, so its error starts where its label does. */
export const tipEntryStyles = css`
  .tip-input::after,
  .tip-input::part(error) {
    padding-inline: var(--wt-space-3);
  }
`;

export function tipEntry(
  root: ShadowRoot,
  value: string,
  invalid: boolean,
  action: string,
  padEnter: () => boolean,
  disabled: boolean,
  change: (event: CustomEvent<{ value: string }>) => void,
  compact = false,
) {
  const entry = amountEntry({
    name: "tip",
    compact,
    wideField: compact,
    className: "tip-input",
    label: t("card.tip"),
    value,
    reserveError: t("bill_pay.tip_invalid"),
    error: invalid ? t("bill_pay.tip_invalid") : "",
    disabled,
    change,
    keydown: (event) => submitOnEnter(event, root.querySelector<HTMLElement>(action)),
    enter: () => {
      if (padEnter()) pressIfEnabled(root.querySelector<HTMLElement>(action));
    },
  });
  return html`${entry.field}${entry.pad}`;
}
