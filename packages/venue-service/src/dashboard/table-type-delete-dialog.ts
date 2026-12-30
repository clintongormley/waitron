import "@waitron/ui/src/components/wt-delete-dialog.js";
import { namedDeleteCopy } from "./service-delete-copy.js";
import { html, nothing } from "lit";
import { format } from "./hours-view.js";
import { t } from "./strings.js";
import type { TableType } from "./client.js";

export function deleteDialog(
  row: TableType,
  busy: boolean,
  error: string,
  close: () => void,
  remove: (row: TableType) => void,
) {
  const { tables, name } = row;
  const copy = namedDeleteCopy(format("season.delete_heading", { name }));
  if (tables) copy.cancel = t("venue.close_notice");
  return html`<wt-delete-dialog
    open
    .impact=${{ target: row, refusals: [], ends: [], removes: [] }}
    .copy=${copy}
    .closeOnly=${tables > 0}
    .submitting=${busy}
    .actionError=${error}
    @wt-close=${close}
    @wt-delete-confirm=${() => remove(row)}
  >
    ${tables ? html`<p slot="blocked-detail">${format(tables === 1 ? "types.used_one" : "types.used", { name, n: String(tables) })}</p>` : nothing}
  </wt-delete-dialog>`;
}
