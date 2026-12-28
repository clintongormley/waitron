import { css, html, LitElement, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { baseStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-toast.js";
import { zoneServiceOptions } from "./service-settings-fields.js";
import type { ZoneDraft, zoneRefusal } from "./department-zones.js";
import { periodsIssue, setupIssueStyles, zoneSetup } from "./departments-list.js";
import type { VenueServiceView } from "./client.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";

@customElement("department-zone-rows")
export class DepartmentZoneRows extends LitElement {
  static override styles = [
    baseStyles,
    setupIssueStyles,
    css`
      :host {
        display: grid;
        gap: var(--wt-space-5);
        container-type: inline-size;
      }
      :host > wt-button {
        justify-self: start;
      }
      h2 {
        margin: 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        text-transform: uppercase;
      }
      .rows[hidden] {
        display: none;
      }
      .rows {
        display: grid;
        row-gap: var(--wt-space-5);
        column-gap: var(--wt-space-3);
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .row {
        display: grid;
        grid-column: 1/-1;
        grid-template-columns: subgrid;
        gap: var(--wt-space-3);
        align-items: start;
      }
      wt-banner,
      [part="setup-issue"] {
        grid-column: 1/-1;
      }
      a {
        color: var(--wt-color-primary-text);
      }
      .action {
        grid-area: 1/-2;
        justify-self: end;
        margin-block-start: calc((var(--wt-field-height) - var(--wt-tap-min)) / 2);
      }
      wt-segmented-control {
        grid-column: 1/-1;
      }
      @container (min-width: 34rem) {
        .rows {
          grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) auto;
        }
        wt-segmented-control {
          grid-column: 2;
        }
      }
    `,
  ];
  @property({ attribute: false }) model?: VenueServiceView;
  @property() departmentId = "";
  @property({ attribute: false }) rows: ZoneDraft[] = [];
  @property({ type: Boolean }) attempted = false;
  @property({ attribute: false }) refusal?: ReturnType<typeof zoneRefusal>;
  @property({ type: Boolean }) disabled = false;
  clearUndo() {
    this.removal = undefined;
  }
  private removal?: { row: ZoneDraft; index: number };

  private change(rows: ZoneDraft[], removal?: typeof this.removal) {
    this.removal = removal;
    this.rows = rows;
    this.dispatchEvent(
      new CustomEvent("zones-change", { detail: { rows }, bubbles: true, composed: true }),
    );
  }
  private async insert(row: ZoneDraft, index: number) {
    const rows = [...this.rows];
    rows.splice(index, 0, row);
    this.change(rows);
    await this.updateComplete;
    this.renderRoot.querySelectorAll("wt-input")[index]?.focus();
  }
  renderUndo() {
    if (!this.removal) return nothing;
    const { row, index } = this.removal;
    const name = row.name.trim();
    return html`<wt-toast
      slot="above"
      variant="bar"
      open
      .duration=${0}
      .message=${name ? format("venue.zone_removed", { name }) : t("venue.unnamed_zone_removed")}
    >
      <button slot="action" type="button" @click=${() => void this.insert(row, index)}>
        ${t("venue.undo")}
      </button>
    </wt-toast>`;
  }
  override render() {
    return html`
      <h2>${t("venue.list_zones")}</h2>

      ${this.model?.readiness.some((issue) => issue.code === "department.no_periods" && issue.departmentId === this.departmentId) ? periodsIssue(this.departmentId) : nothing}
      <section class="rows" ?hidden=${!this.rows.length}>
        ${this.rows.map((row, index) => {
          const error = this.refusal?.index === index ? this.refusal : undefined;
          const edit = (event: CustomEvent, patch: Partial<ZoneDraft>) => {
            event.stopPropagation();
            this.change(this.rows.map((value, i) => (i === index ? { ...row, ...patch } : value)));
          };
          return html`<div class="row">
            <wt-input
              name="zoneName"
              ?disabled=${this.disabled}
              .error=${error?.field === "name" ? error.message : ""}
              required
              label=${t("venue.zone_name")}
              .value=${row.name}
              .invalid=${this.attempted && !row.name.trim()}
              @wt-change=${(e: CustomEvent<{ value: string }>) => edit(e, { name: e.detail.value })}
            ></wt-input>
            <wt-segmented-control
              name="orderStart"
              ?disabled=${this.disabled}
              .error=${error?.field === "orderStart" ? error.message : ""}
              required
              label=${t("venue.zone_service")}
              .options=${zoneServiceOptions("details")}
              .value=${row.orderStart ?? ""}
              .invalid=${this.attempted && !row.orderStart}
              @wt-change=${(e: CustomEvent<{ value: "table" | "counter" }>) => edit(e, { orderStart: e.detail.value })}
            ></wt-segmented-control>
            ${
              row.id
                ? html`<wt-row-actions data-zone-id=${row.id} class="action" label=${row.name}>
                    <wt-button
                      ?disabled=${this.disabled}
                      data-action="delete"
                      icon="menu-delete"
                      variant="danger"
                      aria-label=${t("venue.delete_dialog") + " " + row.name}
                      @click=${(event: Event) => this.dispatchEvent(new CustomEvent("delete-zone", { detail: { zoneId: row.id, opener: (event.currentTarget as HTMLElement).closest("wt-row-actions")?.shadowRoot?.querySelector("button") }, bubbles: true, composed: true }))}
                      >${t("venue.delete_dialog")}</wt-button
                    >
                  </wt-row-actions>`
                : html`<wt-button
                    ?disabled=${this.disabled}
                    class="action"
                    variant="secondary"
                    data-test="remove-zone"
                    @click=${() => {
                      this.change(
                        this.rows.filter((_, i) => i !== index),
                        { row, index },
                      );
                      this.renderRoot.querySelector<HTMLElement>("[data-test=add-zone]")?.focus();
                    }}
                    >${t("routing.remove_line")}</wt-button
                  >`
            }
            ${
              row.id &&
              row.orderStart === "table" &&
              this.model?.collectionZoneIds?.includes(row.id)
                ? html`<wt-banner tone="warning" style="border-radius: var(--wt-radius-md)"
                    ><span slot="message" style="font-weight: var(--wt-font-weight-normal)"
                      >${t("venue.delete_item_collection_off")}</span
                    ></wt-banner
                  >`
                : nothing
            }
            ${row.id ? this.model?.readiness.map((issue) => zoneSetup(row.id!, issue)) : nothing}
          </div>`;
        })}
      </section>
      <wt-button
        ?disabled=${this.disabled}
        variant="secondary"
        icon="menu-add"
        data-test="add-zone"
        @click=${() => void this.insert({ name: "", orderStart: null, paidWhen: null, collectionNumber: null }, this.rows.length)}
        >${t("venue.add_department_zone")}</wt-button
      >
    `;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "department-zone-rows": DepartmentZoneRows;
  }
}
