import { html, nothing } from "lit";
import { fill, t } from "../i18n/t.js";
import { trackDialog } from "./track-dialog.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import type { OrderLine } from "../state/working-order.js";
import { draftDishText, orderExtraLabel } from "./dish-format.js";
import { lineProductName } from "./product-name.js";
import { optionAnswers } from "./option-snapshot.js";

export function transferLocalCopy(
  copy: { label: string; department?: string; lines: OrderLine[] },
  dismiss: () => void,
) {
  return html`<wt-dialog
    ${trackDialog()}
    data-transfer-local-copy
    .open=${true}
    .dismissible=${false}
    .heading=${t("department_transfer.local_copy")}
  >
    <p>
      ${copy.department ? fill(t("department_transfer.local_copy_message"), { order: copy.label, department: copy.department }) : copy.label}
    </p>
    <ul>
      ${copy.lines.map(
        (line) =>
          html`<li data-local-line>
            ${draftDishText(lineProductName(line.product), line)}
            ${optionAnswers(line.optionSnapshots, { reads: "staff" }).map((answer) => html`<div>${answer}</div>`)}
            ${[...(line.extras ?? []), ...(line.notOfferedExtras ?? [])].map((extra) => html`<div>${orderExtraLabel(line, extra)}</div>`)}
            ${line.note ? html`<div>${line.note}</div>` : nothing}
          </li>`,
      )}
    </ul>
    <wt-form-actions slot="footer"
      ><wt-button data-dismiss-local-copy variant="secondary" @click=${dismiss}
        >${t("unsaved.discard")}</wt-button
      ></wt-form-actions
    >
  </wt-dialog>`;
}
