import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  encodePathSegment,
  itemEditLink,
  navigationGuardFor,
  rowActionTail,
  UrlStateController,
} from "@waitron/ui";
import { ItemAddress } from "@waitron/ui/src/item-address.js";
import { readFailure } from "@waitron/dashboard-kit";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import type { VenueServiceApi, TableType } from "./client.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";
import "./table-type-dialog.js";
import { deleteDialog } from "./table-type-delete-dialog.js";
import { refusalOf } from "./refusal.js";

@customElement("wt-table-types-section")
export class TableTypesSection extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: grid;
        gap: var(--wt-space-3);
        margin-top: var(--wt-space-5);
        max-inline-size: var(--wt-form-max-width);
        min-width: 0;
      }
      h3 {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        text-transform: uppercase;
      }
      :host > wt-button {
        justify-self: start;
      }
    `,
  ];
  @property({ attribute: false }) api!: VenueServiceApi;
  @property() departmentId!: string;
  @property({ attribute: false }) draftParent?: object;
  @property({ type: Boolean }) readOnly = false;
  @property({ type: Boolean }) pageReadFailed = false;
  @property({ attribute: false }) unavailable!: (message?: string) => void;
  @state() private rows?: TableType[];
  @state() private failure?: { error: unknown };
  @state() private edit?: TableType | "add";
  @state() private deletion?: TableType;
  private stop?: () => void;
  readonly #url = new UrlStateController(this, () => this.restore(), {
    basePath: "",
    primary: "dashboard",
    children: {
      "venue-operations": { department: "department", view: "view", "table-type": "table-type" },
    },
  });
  readonly #address = new ItemAddress(this.#url, "venue-operations", "table-type");
  override connectedCallback() {
    super.connectedCallback();
    this.stop = this.api.watchTableTypes(
      this.departmentId,
      (rows) => {
        this.rows = rows;
        this.restore();
      },
      (error) => {
        this.failure = { error };
      },
      () => {
        this.failure = undefined;
      },
    );
  }
  override disconnectedCallback() {
    this.stop?.();
    super.disconnectedCallback();
  }
  private restore() {
    const id = this.#address.id;
    if (!this.rows || this.edit === "add" || this.edit?.id === id) return;
    this.edit = this.readOnly ? undefined : this.rows.find((row) => row.id === id);
    if (id && !this.edit) {
      this.unavailable(t(this.readOnly ? "special.view_denied" : "types.gone"));
      void this.#address.clear(id);
    }
  }
  private href(row: TableType) {
    return `/venue-operations/department/${encodePathSegment(this.departmentId)}/view/floor-plans/table-type/${encodePathSegment(row.id)}`;
  }
  private open(row: TableType) {
    this.unavailable();
    void this.#address.open(row.id).then(() => this.restore());
  }
  private close() {
    const row = this.edit;
    this.edit = undefined;
    if (row && row !== "add" && !navigationGuardFor(window)?.hasPendingNavigation)
      void this.#address.close(row.id);
  }
  private actions(row: TableType) {
    return html`<wt-row-actions label=${t("venue.actions") + " " + row.name}>
      ${itemEditLink({ test: "edit-type", disabled: false, content: t("venue.edit") + "…", href: this.href(row), open: () => this.open(row) })}
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          @click=${() => {
            this.unavailable();
            this.deleteError = "";
            this.deletion = row;
          }}
          >${t("venue.delete_dialog")}</wt-button
        >`,
      ])}
    </wt-row-actions>`;
  }
  @state() private deleting = false;
  @state() private deleteError = "";
  private async deleteType(row: TableType) {
    if (this.deleting || row.tables || this.readOnly) return;
    this.deleting = true;
    try {
      await this.api.deleteTableType(row.id);
      this.deletion = undefined;
      this.api.rereadTableTypes();
    } catch (error) {
      const { code, params } = refusalOf(error);
      if (
        code === "table_type.in_use" &&
        typeof params?.tables === "number" &&
        typeof params.name === "string"
      ) {
        this.deletion = { ...row, name: params.name, tables: params.tables };
        this.api.rereadTableTypes();
      } else
        this.deleteError = t(code === "table_type.not_found" ? "types.gone" : "menu.save_error");
    } finally {
      this.deleting = false;
    }
  }
  override render() {
    const columns: DataTableColumn<TableType>[] = [
      { key: "name", label: t("floor_plans.name"), cell: (r) => r.name },
      { key: "seats", numeric: true, label: t("types.seats"), cell: (r) => String(r.seats) },
      { key: "tables", numeric: true, label: t("types.tables"), cell: (r) => String(r.tables) },
    ];
    if (!this.readOnly)
      columns.push({
        key: "actions",
        label: t("venue.actions"),
        pinned: "end",
        cell: (r) => this.actions(r),
      });
    return html`<h3>${t("types.title")}</h3>
      <wt-data-table
        ?hidden=${this.pageReadFailed && this.failure && !this.rows?.length}
        aria-label=${t("types.title")}
        .columns=${columns}
        .rows=${this.rows ?? []}
        .loading=${!this.rows && !this.failure}
        .readError=${this.failure && !this.pageReadFailed ? { ...readFailure(this.failure.error, t("types.load"), ""), retry: () => this.api.rereadTableTypes() } : undefined}
        .emptyMessage=${t("types.empty")}
        .phoneRow=${(r: TableType) => ({ title: r.name, detail: format(r.seats === 1 ? "types.place" : "types.places", { n: String(r.seats) }), end: format(r.tables === 1 ? "types.one" : "types.count", { n: String(r.tables) }) })}
        .rowKey=${(r: TableType) => r.id}
        .rowClick=${this.readOnly ? undefined : (r: TableType) => this.open(r)}
        .rowHref=${this.readOnly ? undefined : (r: TableType) => this.href(r)}
        .rowClickLabel=${(r: TableType) => t("venue.edit") + " " + r.name}
      ></wt-data-table>
      ${
        this.readOnly
          ? nothing
          : html`
              <wt-button
                variant="secondary"
                icon="menu-add"
                @click=${() => {
                  this.unavailable();
                  this.edit = "add";
                }}
                >${t("types.add")}</wt-button
              >
              ${
                this.deletion
                  ? deleteDialog(
                      this.deletion,
                      this.deleting,
                      this.deleteError,
                      () => {
                        this.deletion = undefined;
                      },
                      (row) => this.deleteType(row),
                    )
                  : nothing
              }
              ${
                this.edit
                  ? keyed(
                      this.edit,
                      html`<wt-table-type-dialog
                        .request=${this.api.request}
                        .departmentId=${this.departmentId}
                        .draftParent=${this.draftParent}
                        .type=${this.edit === "add" ? undefined : this.edit}
                        @wt-close=${this.close}
                        @wt-table-type-saved=${() => {
                          this.close();
                          this.api.rereadTableTypes();
                        }}
                      ></wt-table-type-dialog>`,
                    )
                  : nothing
              }
            `
      }`;
  }
}
