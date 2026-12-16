import { html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import { countText, fill, t } from "../i18n/t.js";

/** Counts are dishes, as `OrderSelection.counts` gives them. */
export interface SelectionFoot {
  readonly removeCount: number;
  readonly sendCount: number;
  readonly removeDisabled: boolean;
  readonly moveDisabled: boolean;
  readonly sendDisabled: boolean;
  readonly sendLoading?: boolean;
  readonly onRemove: () => void;
  readonly onMove: () => void;
  readonly onSend: () => void;
  /** Lines for the foot bar's message slot, above the buttons. */
  readonly message?: TemplateResult | typeof nothing;
}

/** The foot while dishes are ticked: the bin, Move, and Send these taking the rest of the row.
 * Drawn inside a shadow root carrying `orderFootStyles`, which paints `.foot-bar` and its bin. */
export function renderSelectionFoot(foot: SelectionFoot): TemplateResult {
  const run = (action: () => void, off: boolean) => () => {
    if (!off) action();
  };
  return html`<wt-foot-button-bar class="foot-bar" data-selection-foot layout="row">
    ${foot.message ?? nothing}
    <wt-button
      data-draft-remove
      data-selected-bin
      icon="menu-delete"
      aria-label=${fill(t("table.remove_selected"), { n: String(foot.removeCount) })}
      variant="secondary"
      .disabled=${foot.removeDisabled}
      @click=${run(foot.onRemove, foot.removeDisabled)}
    ></wt-button>
    <wt-button
      data-draft-move
      variant="secondary"
      .disabled=${foot.moveDisabled}
      @click=${run(foot.onMove, foot.moveDisabled)}
      >${t("table.move")}</wt-button
    >
    <wt-button
      class="send"
      data-draft-action="fire-selected"
      variant=${foot.sendDisabled && !foot.sendLoading ? "secondary" : "primary"}
      .loading=${foot.sendLoading === true}
      .disabled=${foot.sendDisabled}
      @click=${run(foot.onSend, foot.sendDisabled)}
      >${countText(foot.sendCount, "table.send_these", "table.send_these_one")}</wt-button
    >
  </wt-foot-button-bar>`;
}
