import { css, html } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { fill, t } from "../i18n/t.js";
import type { OrderLine } from "../state/working-order.js";
import { lineMarks, notOfferedBadgeStyles } from "./draft-row.js";

export interface FlagChoiceView {
  line: OrderLine;
  index: number;
  /** The dish's name as the row shows it. */
  name: string;
  kept: boolean;
  busy: boolean;
  onRemove: () => void;
  onKeep: () => void;
}

/** Remove and Keep for a flagged unsent row, under a line saying why it is flagged and what each
 * does; once kept, the line that it stays until it can be sent. */
export function renderFlagChoice(view: FlagChoiceView) {
  if (view.kept)
    return html`<span class="flag-kept" data-flag-kept tabindex="-1"
      >${t("table.flag_kept")}</span
    >`;
  const { line, index, name, busy } = view;
  return html`<p class="flag-why" data-flag-why>
      <span class="flag-why-mark" aria-hidden="true">⚠</span>${lineMarks(line)}
      ${line.blocked === "unavailable" ? fill(t("table.flag_sold_out"), { dish: name }) : ""}
      ${t("table.flag_choices")}
    </p>
    <span class="flag-choice" role="group" aria-label=${name}>
      <wt-button
        class="flag-remove"
        variant="secondary"
        data-flag-remove=${index}
        aria-label=${`${t("action.remove")} · ${name}`}
        ?disabled=${busy}
        @click=${view.onRemove}
      >
        ${t("action.remove")}
      </wt-button>
      <wt-button
        variant="secondary"
        data-flag-keep=${index}
        aria-label=${`${t("table.flag_keep")} · ${name}`}
        ?disabled=${busy}
        @click=${view.onKeep}
      >
        ${t("table.flag_keep")}
      </wt-button>
    </span>`;
}

export const flagChoiceStyles = [
  notOfferedBadgeStyles,
  css`
    /* Under the dish panel's note, where the panel's headings start their text. */
    .flag-why {
      margin: 0;
      padding-inline: var(--wt-space-1);
    }

    .flag-why-mark {
      color: var(--wt-color-warning);
    }

    .flag-choice {
      display: flex;
      gap: var(--wt-space-2);
    }

    .flag-remove:not([disabled]) {
      --wt-action-text: var(--wt-color-danger);
    }

    .flag-kept {
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
    }
  `,
];
