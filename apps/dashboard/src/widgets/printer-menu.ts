import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import { printerDetail, type PrinterPaper } from "@waitron/ui/src/printer-detail.js";
import { currentLocale } from "../i18n/t.js";

/** A main button that opens a menu, and `.print-control.pending`, which holds its place with a
 *  `wt-placeholder` while the menu's rows are read. */
export const menuButtonStyles = css`
  /* The trigger looks like the wt-button it stands in for. */
  wt-row-actions::part(trigger) {
    padding: var(--wt-space-2) var(--wt-space-4);
    border: 1px solid transparent;
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
    font-weight: var(--wt-font-weight-bold);
  }
  wt-row-actions::part(trigger):hover {
    background: var(--wt-color-primary-hover);
  }
  .paper {
    color: var(--wt-color-text-muted);
  }
  .print-control {
    position: relative;
  }
  .print-control.pending wt-button {
    visibility: hidden;
  }
  .print-control wt-placeholder {
    position: absolute;
    inset: 0;
  }
`;

/** Print's menu: a row for each printer, then `here`, which prints from this computer. */
export function printerMenu<P extends { id: string; name: string; paperWidth: PrinterPaper }>(
  label: string,
  test: string,
  printers: readonly P[],
  here: string,
  print: (printer?: P) => void,
) {
  const row = (on: string, words: unknown, press: () => void) =>
    html`<wt-button icon="menu-print" data-test=${`print-label-on-${on}`} @click=${press}
      >${words}</wt-button
    >`;
  const named = ({ name, paperWidth }: P) =>
    html`${name}
      <span class="paper">${printerDetail(currentLocale(), { paper: paperWidth })}</span>`;
  return html`<wt-row-actions data-test=${test} label=${label}>
    <span slot="trigger">${label} ▾</span>
    ${printers.map((printer) => row(printer.id, named(printer), () => print(printer)))}
    ${printers.length ? html`<hr part="menu-divider" />` : nothing}
    ${row("this-computer", here, () => print())}
  </wt-row-actions>`;
}
