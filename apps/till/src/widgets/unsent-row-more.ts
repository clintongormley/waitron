import { type TemplateResult, html, nothing } from "lit";
import { t } from "../i18n/t.js";
import { sentQuantityText } from "./dish-format.js";
import { CHOICES, type DishFactsView, type SheetExtra, dishFacts } from "./sent-dish-sheet.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";

/** Discount… on the dish. */
export interface UnsentRowChoice {
  action: "comp";
  /** The row's place (`data-comp-line`). */
  place: string;
  /** Who the choice is for, said after its word to assistive technology. */
  name: string;
  act: () => void;
}

export interface UnsentRowMoreView<E extends SheetExtra> extends Pick<
  DishFactsView<E>,
  "row" | "line" | "extraLine" | "quantity" | "price"
> {
  choices: readonly UnsentRowChoice[];
  /** The dish's lines, which the ⋮ carries as `data-comp-dish` so a discount's sheet is drawn
   * beside it on a wide till and hands focus back to it. */
  lineIds: readonly string[];
  /** What the sheet stays above on a wide till. */
  floor?: Element | null;
  /** Keeps the sheet, and the frost behind it, to the order column, as it opens or closes. */
  place?: () => void;
}

export function choice({ action, place, name, act }: UnsentRowChoice) {
  const { icon, words } = CHOICES[action];
  return html`<button
    type="button"
    data-row-choice
    data-sent-action
    data-comp-line=${place}
    aria-label=${`${t(words)} · ${name}`}
    @click=${act}
  >
    <wt-icon name=${icon} size="lg" aria-hidden="true"></wt-icon>
    <wt-menu-row label=${t(words)} chevron></wt-menu-row>
  </button>`;
}

/** A dish not yet sent: its ⋮, whose sheet has the sent dish sheet's top without its caption, then
 * its choices. Nothing when it has no choices. The holder's styles take `actionChoiceStyles`, then
 * `dishSheetStyles`, and the holder sets its `clear` to the dish's row once both are drawn. */
export function unsentRowMore<E extends SheetExtra>(
  view: UnsentRowMoreView<E>,
): TemplateResult | typeof nothing {
  if (view.choices.length === 0) return nothing;
  const name = view.row.name;
  return html`<wt-row-actions
    data-unsent-more
    data-comp-dish=${view.lineIds.join(" ")}
    bottom-sheet
    focus-sheet
    .floor=${view.floor ?? null}
    label=${t("table.sent_more").replace("{name}", name)}
    @wt-row-actions-toggle=${view.place}
    sheet-label=${`${sentQuantityText(view.row, view.quantity)} ${name}`}
    >${dishFacts(view)}${view.choices.map(choice)}</wt-row-actions
  >`;
}
