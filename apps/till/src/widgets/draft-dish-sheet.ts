import { html, type TemplateResult, type nothing } from "lit";
import "@waitron/ui/src/components/wt-row-actions.js";
import type { TillBasket } from "./basket.js";

export interface DraftDishSheetPlacement {
  place: (sheet: HTMLElement) => void;
}

export function draftDishSheet(
  opener: TemplateResult,
  index: number,
  name: string,
  { place }: DraftDishSheetPlacement,
  rows: TemplateResult | typeof nothing = html`<slot name=${`opened-${index}`}></slot>`,
): TemplateResult {
  return html`<wt-row-actions
    data-draft-dish-sheet=${index}
    bottom-sheet
    bottom-only
    focus-sheet
    sheet-label=${name}
    @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      const sheet = event.currentTarget as HTMLElementTagNameMap["wt-row-actions"];
      sheet.toggleAttribute("data-open", event.detail.open);
      if (event.detail.open) {
        place(sheet);
      }
    }}
    >${opener}${rows}</wt-row-actions
  >`;
}

export function reopenDraftDishSheet(basket: TillBasket, index: number): void {
  const selector = `[data-draft-dish-sheet="${index}"]`;
  const sheet =
    basket.renderRoot.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(selector) ??
    basket.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(selector);
  sheet?.show();
}
