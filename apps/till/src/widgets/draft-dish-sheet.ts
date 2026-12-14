import { html, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-row-actions.js";

export interface DraftDishSheetPlacement {
  place: () => void;
  floor: Element | null;
}

export function draftDishSheet(
  opener: TemplateResult,
  index: number,
  name: string,
  { place, floor }: DraftDishSheetPlacement,
): TemplateResult {
  return html`<wt-row-actions
    data-draft-dish-sheet=${index}
    bottom-sheet
    focus-sheet
    sheet-label=${name}
    .floor=${floor}
    @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      const sheet = event.currentTarget as HTMLElementTagNameMap["wt-row-actions"];
      sheet.toggleAttribute("data-open", event.detail.open);
      if (event.detail.open) {
        sheet.clear = sheet.closest(".entry");
        place();
      }
    }}
    >${opener}<slot name=${`opened-${index}`}></slot
  ></wt-row-actions>`;
}
