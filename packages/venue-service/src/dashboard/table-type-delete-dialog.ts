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
  return html`<wt-modal
    open
    size="compact"
    heading=${format("season.delete_heading", { name })}
    .dismissible=${!busy}
    @wt-close=${close}
  >
    <p>
      ${tables ? format(tables === 1 ? "types.used_one" : "types.used", { name, n: String(tables) }) : t("venue.delete_irreversible")}
    </p>
    <wt-form-actions slot="footer" .error=${error}>
      <wt-button slot="cancel" variant="secondary" ?disabled=${busy} @click=${close}
        >${t(tables ? "venue.close_notice" : "venue.cancel")}</wt-button
      >
      ${tables ? nothing : html`<wt-button variant="danger" ?loading=${busy} ?disabled=${busy} @click=${() => remove(row)}>${t("venue.delete")}</wt-button>`}
    </wt-form-actions></wt-modal
  >`;
}
