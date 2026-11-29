import { html, nothing, type TemplateResult } from "lit";
import type { WtDialog } from "@waitron/ui";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import type { MealEndUnservedDish } from "../api/floor-api.js";
import { t } from "../i18n/t.js";
import { unservedDishText } from "../widgets/dish-format.js";
import { trackDialog } from "../widgets/track-dialog.js";

export function tableBillPrintPanel(choice: {
  subtitle: string;
  notice: string;
  dishes: readonly MealEndUnservedDish[];
  refusal: string | null;
  servedToast: TemplateResult | typeof nothing;
  markServed?: { disabled: boolean; send: () => void };
  printAnyway: { disabled: boolean; send: () => void };
  decline: () => void;
}): TemplateResult {
  const title = t("bill.print");
  return html`<wt-dialog
    ${trackDialog()}
    data-bill-print-panel
    full-screen
    dismiss-on-backdrop
    open
    .ariaLabel=${title}
    @wt-back=${(event: Event) => void (event.currentTarget as WtDialog).requestClose("navigation")}
    @wt-close=${(event: Event) => {
      if (event.target === event.currentTarget) choice.decline();
    }}
  >
    <wt-full-screen-panel data-meal-end-unserved .bodyLabel=${title}>
      <wt-top-bar
        slot="header"
        .heading=${title}
        .subtitle=${choice.subtitle}
        .backLabel=${t("action.back")}
      ></wt-top-bar>
      <div class="table-action-body" role="alert">
        <span class="print-explanation">${choice.notice}</span>
        <h3 class="table-action-list-label" id="print-unserved-heading">
          ${t("meal_end.unserved_heading")}
        </h3>
      </div>
      <ul class="meal-end-unserved" aria-labelledby="print-unserved-heading">
        ${choice.dishes.map(
          (dish) =>
            html`<li data-unserved-dish>
              <span>${unservedDishText(dish)}</span>
              <small
                >${t(dish.released ? "meal_end.sent_to_kitchen" : "meal_end.still_held")}</small
              >
            </li>`,
        )}
      </ul>
      <div slot="footer">
        ${choice.servedToast}
        ${
          choice.refusal === null
            ? nothing
            : html`<p class="table-action-message" role="alert" data-print-choice-refusal>
                ${choice.refusal}
              </p>`
        }
        <wt-foot-button-bar>
          ${
            choice.markServed === undefined
              ? nothing
              : html`<wt-button
                  data-mark-served
                  .disabled=${choice.markServed.disabled}
                  @click=${choice.markServed.send}
                  >${t("meal_end.mark_served")}</wt-button
                >`
          }
          <wt-button
            data-print-anyway
            variant="primary"
            .disabled=${choice.printAnyway.disabled}
            @click=${choice.printAnyway.send}
            >${t("meal_end.print_anyway")}</wt-button
          >
        </wt-foot-button-bar>
      </div>
    </wt-full-screen-panel>
  </wt-dialog>`;
}
