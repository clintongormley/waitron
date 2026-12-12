import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { rowActionTail, baseStyles, encodePathSegment, type DataTableColumn } from "@waitron/ui";
import { formatAbsoluteDate } from "@waitron/shared";
import { currentLocale, tableNoMatches } from "@waitron/dashboard-kit";
import {
  dragCopyStyles,
  dragGapStyles,
  dragTargetBorder,
} from "@waitron/ui/src/components/wt-drag-copy.js";
import "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowLabelled,
  type TablePhoneRow,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import {
  otherActiveDepartments,
  type Department,
  type ServiceZone,
  type VenueReadinessIssue,
  type VenueServiceApi,
  type VenueServiceView,
} from "./client.js";
import { DepartmentsZonesDrag, type ZonePlacement } from "./departments-zones-drag.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";
import { counterZoneRefusal } from "./refusal.js";
import { phoneDepartmentBandStyles } from "./phone-department-band.styles.js";
import { periodsPath, specialDayPainterPath } from "./opening-hours-paths.js";

export type DepartmentZoneRow =
  ({ kind: "department" } & Department) | ({ kind: "zone" } & ServiceZone);
type PolicyField = "orderStart" | "paidWhen";

function setupIssue(content: unknown) {
  return html`<span part="setup-issue"><span>${content}</span></span>`;
}

function sharedDateIssue(issue: Extract<VenueReadinessIssue, { code: "special_day.date_shared" }>) {
  const parts = {
    "{otherLink}": html`<a href=${specialDayPainterPath({ specialDayId: issue.otherSpecialDayId })}
      >${issue.otherSpecialDayName}</a
    >`,
    "{nameLink}": html`<a href=${specialDayPainterPath({ specialDayId: issue.specialDayId })}
      >${issue.specialDayName}</a
    >`,
    "{name}": issue.specialDayName,
    "{date}": formatAbsoluteDate(issue.date, currentLocale()),
  };
  return t("venue.readiness.date_shared")
    .split(/(\{\w+\})/)
    .map((part) => (Object.hasOwn(parts, part) ? parts[part as keyof typeof parts] : part));
}

@customElement("departments-list")
export class DepartmentsList extends LitElement {
  static override styles = [
    baseStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      .toolbar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        margin-block-end: var(--wt-space-4);
      }
      h2 {
        margin: 0;
      }
      .issue,
      .unassigned {
        margin-block: var(--wt-space-3);
        overflow-wrap: anywhere;
      }
      a,
      wt-data-table::part(link) {
        color: var(--wt-color-primary-text);
      }
      a:focus-visible,
      wt-data-table::part(link):focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      wt-data-table::part(dragging) {
        position: relative;
        isolation: isolate;
      }
      wt-data-table::part(dragging)::after {
        ${dragGapStyles}
        z-index: 3;
      }
      wt-data-table::part(dragging-cell) {
        opacity: 0;
      }
      wt-data-table::part(keyboard-drag-grip) {
        position: relative;
        z-index: 4;
      }
      wt-data-table::part(zone-drop-space) {
        padding: 0;
        border: 0;
        vertical-align: bottom;
        pointer-events: none;
      }
      wt-data-table::part(zone-drop-line) {
        margin-inline-start: var(--wt-space-4);
        border-block-start: ${dragTargetBorder};
      }
      .visually-hidden {
        position: absolute;
        inline-size: 1px;
        block-size: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      ${dragCopyStyles}
      wt-data-table::part(department-cell) {
        --wt-table-row-background: var(--wt-color-bg);
      }
      wt-data-table::part(department-name) {
        font-weight: var(--wt-font-weight-bold);
      }
      wt-data-table::part(row-name) {
        display: flex;
        align-items: flex-start;
        gap: var(--wt-space-1);
        max-inline-size: 100%;
      }
      wt-data-table::part(name-notes) {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        min-inline-size: 0;
      }
      wt-data-table::part(item-name) {
        display: inline-block;
        max-inline-size: var(--wt-cell-name-max-width);
        overflow-wrap: anywhere;
      }
      wt-data-table::part(zone-grip),
      wt-data-table::part(row-menu) {
        margin-block: calc(-1 * var(--wt-space-3)) calc(-1 * var(--wt-space-2));
      }
      wt-data-table::part(zone-grip) {
        --wt-action-native-icon-color: var(--wt-color-text-muted);
        display: grid;
        place-items: center;
        flex: none;
        margin-inline-start: calc(-1 * var(--wt-space-3));
        cursor: grab;
        background: none;
        border: 0;
        min-width: var(--wt-tap-min);
        min-height: var(--wt-tap-min);
        font: inherit;
        touch-action: none;
      }
      wt-data-table::part(zone-grip):focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
      wt-data-table::part(inherited) {
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(setup-issue) {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        gap: var(--wt-space-2);
        max-inline-size: calc(2 * var(--wt-cell-name-max-width));
        margin-block-start: var(--wt-space-1);
        color: var(--wt-color-text);
        font-size: var(--wt-font-size-md);
        white-space: normal;
        overflow-wrap: anywhere;
      }
      /* Its own line when it does not fit beside the note, wrapping only when wider than that line. */
      wt-data-table::part(setup-link) {
        display: inline-block;
        max-inline-size: 100%;
      }
      wt-data-table::part(setup-issue)::before {
        content: "";
        --note-dot-size: calc(var(--wt-space-2) + var(--wt-space-1) / 2);
        inline-size: var(--note-dot-size);
        block-size: var(--note-dot-size);
        margin-block-start: calc((1lh - var(--note-dot-size)) / 2);
        border-radius: var(--wt-radius-full);
        background: var(--wt-color-warning);
      }
      /* As tall as its words plus the gap above a note, so it lines up with the dot and leaves the
         name above it pressable. */
      wt-data-table::part(setup-button) {
        --wt-tap-min: 0;
        --wt-action-border: 0;
        --wt-action-padding: var(--wt-space-1) 0;
        --wt-action-text-align: start;
        margin-block: calc(-1 * var(--wt-space-1));
      }
      ${phoneDepartmentBandStyles}
      wt-data-table[phone-rows]::part(row-menu) {
        margin-block-start: calc(-1 * var(--wt-space-2));
      }
      wt-data-table[phone-rows]::part(zone-menu) {
        margin-block: calc(-1 * var(--wt-space-1));
      }
      /* The tall handle must not push a one-line zone's details away from its name. */
      wt-data-table[phone-rows]::part(zone-grip) {
        margin-block-end: calc(-1 * var(--wt-space-4));
      }
      /* The card's edge can clip an outward ring, and the next row's cells can cover it. */
      wt-data-table[phone-rows]::part(zone-grip):focus-visible,
      wt-data-table[phone-rows]::part(row-menu-trigger):focus-visible {
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      wt-data-table[phone-rows]::part(item-name),
      wt-data-table[phone-rows]::part(setup-issue) {
        max-inline-size: none;
      }
      wt-data-table[phone-rows]::part(setup-issue) {
        margin-block-start: 0;
      }
      wt-data-table[phone-rows]::part(row-detail) {
        display: grid;
        gap: var(--wt-space-1);
        line-height: normal;
      }
      /* The handle's width, so a zone's details start under its name. */
      wt-data-table[phone-rows]::part(zone-detail) {
        margin-inline-start: calc(var(--wt-tap-min) - var(--wt-space-3) + var(--wt-space-1));
      }
      .unassigned wt-button {
        margin-inline: var(--wt-space-2);
      }
    `,
  ];
  @state() private moving = new Set<string>();
  private moveFocus = "";
  @state() private moveFailure = "";
  @state() private moveAnnouncement = "";
  private generation = {};
  private readonly drag = new DepartmentsZonesDrag(
    () => this.shadowRoot?.querySelector("wt-data-table")?.shadowRoot ?? undefined,
    () => this.shadowRoot!,
    () => this.model,
    (zoneId, placement, keyboard) => void this.move(zoneId, placement, keyboard),
    (zone, department, index, total) => {
      this.moveAnnouncement = format("venue.zone_position", {
        zone,
        department,
        index: String(index),
        total: String(total),
      });
    },
  );
  private async move(zoneId: string, placement: ZonePlacement, keyboard: boolean) {
    if (!this.api || this.moving.has(zoneId) || !this.isConnected) return;
    const generation = this.generation;
    this.moving = new Set([...this.moving, zoneId]);
    this.moveFailure = "";
    if (keyboard) this.moveFocus = zoneId;
    try {
      await this.api.configureZone(zoneId, placement);
      if (this.isConnected && this.generation === generation)
        this.#emit("zone-moved", { zoneId, focus: keyboard && this.moveFocus === zoneId });
    } catch (error) {
      if (this.isConnected && this.generation === generation)
        this.moveFailure =
          counterZoneRefusal(error, "departmentId") ??
          ((error as { code?: string } | undefined)?.code === "zone.profile_in_use"
            ? t("venue.move_zone_profile_in_use")
            : t("venue.save_error"));
    } finally {
      if (this.generation === generation) {
        if (this.moveFocus === zoneId) this.moveFocus = "";
        const moving = new Set(this.moving);
        moving.delete(zoneId);
        this.moving = moving;
      }
    }
  }
  @property({ attribute: false }) api?: VenueServiceApi;
  override disconnectedCallback() {
    this.drag.dispose();
    this.generation = {};
    this.moving = new Set();
    super.disconnectedCallback();
  }
  protected override willUpdate() {
    this.drag.reconcile();
  }
  @property({ attribute: false }) model?: VenueServiceView;
  @property({ attribute: false }) receiptAvailable?: (department: Department) => boolean;

  #emit(
    name: string,
    detail?: { opener?: HTMLElement } & (
      { departmentId: string } | { zoneId: string; focus?: boolean }
    ),
  ) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  #setup(row: DepartmentZoneRow, issue: VenueReadinessIssue) {
    if (row.kind === "department") {
      if (
        issue.code === "department.operation_description_required" &&
        issue.departmentId === row.id
      )
        return setupIssue(
          this.receiptAvailable?.(row) === false
            ? t("venue.readiness.department_description")
            : html`<wt-button
                part="setup-button"
                variant="link"
                data-test=${`description-setup-${row.id}`}
                @click=${(event: Event) => {
                  event.stopPropagation();
                  this.#emit("edit-description", { departmentId: row.id });
                }}
                >${t("venue.readiness.department_description")}</wt-button
              >`,
        );
      if (issue.code === "department.no_periods" && issue.departmentId === row.id)
        return setupIssue(
          html`${t("venue.readiness.department_no_periods")}
            <a part="link setup-link" href=${periodsPath}>${t("venue.set_up_periods")}</a>`,
        );
    } else {
      if (issue.code === "zone.menu_unpublished" && issue.zoneId === row.id)
        return setupIssue(
          html`${t("venue.readiness.zone_menu_unpublished")}
            <a part="link setup-link" href="/menus">${t("venue.readiness.publish_menu")}</a>`,
        );
      if (issue.code === "zone.menu_empty" && issue.zoneId === row.id)
        return setupIssue(
          html`${format("venue.readiness.menu_empty", { menu: issue.menuName })}
            <a
              part="link setup-link"
              href=${`/menus/menu/${encodePathSegment(issue.menuId)}/view/structure`}
              aria-label=${format("venue.readiness.add_menu_products", { menu: issue.menuName })}
              >${t("venue.readiness.add_products")}</a
            >`,
        );
    }
    return nothing;
  }

  #open(row: DepartmentZoneRow, opener: HTMLElement) {
    if (row.kind === "zone" && this.moving.has(row.id)) return;
    this.#emit(
      row.kind === "department" ? "open-department" : "edit-zone",
      row.kind === "department" ? { departmentId: row.id, opener } : { zoneId: row.id, opener },
    );
  }
  #zoneOverride(zoneId: string, field: PolicyField) {
    return this.model!.salePolicies.zones.find((policy) => policy.zoneId === zoneId)?.[field];
  }
  #value(row: DepartmentZoneRow, field: PolicyField): string {
    const departmentId = row.kind === "department" ? row.id : row.departmentId;
    const department = this.model!.salePolicies.departments.find(
      (policy) => policy.departmentId === departmentId,
    );
    const own = row.kind === "zone" ? this.#zoneOverride(row.id, field) : undefined;
    const defaults = { orderStart: "counter", paidWhen: "prepay" };
    return own ?? department?.[field] ?? defaults[field];
  }
  /** The setting's words, null where a zone follows its department, undefined where it does not apply. */
  #policyText(row: DepartmentZoneRow, field: PolicyField, rows: readonly DepartmentZoneRow[]) {
    if (field === "paidWhen" && this.#value(row, "orderStart") === "table") {
      const counterZone =
        row.kind === "department" &&
        rows.some(
          (other) =>
            other.kind === "zone" &&
            other.departmentId === row.id &&
            this.#value(other, "orderStart") === "counter",
        );
      if (!counterZone) return undefined;
    }
    if (row.kind === "zone" && this.#zoneOverride(row.id, field) == null) return null;
    const labels = {
      table: "venue.table_service",
      counter: "venue.counter_service",
      prepay: "venue.paid_before_preparation",
      ticket_then_pay: "venue.paid_at_collection",
    } as const;
    return t(labels[this.#value(row, field) as keyof typeof labels]);
  }
  #policy(row: DepartmentZoneRow, field: PolicyField, rows: readonly DepartmentZoneRow[]) {
    const text = this.#policyText(row, field, rows);
    if (text === undefined) return nothing;
    return text === null
      ? html`<span part="inherited">—</span>`
      : html`<span part="policy">${text}</span>`;
  }
  #nameLine(row: DepartmentZoneRow, notes: unknown = nothing) {
    const name = html`<span
      part=${row.kind === "department" ? "item-name department-name" : "item-name"}
      >${row.name}</span
    >`;
    return html`<span part="row-name"
      >${
        row.kind === "zone"
          ? html`<button
              part="zone-grip"
              data-own-click
              data-test=${`zone-grip-${row.id}`}
              aria-label=${format("venue.reorder_zone", { zone: row.name })}
              ?disabled=${this.moving.has(row.id) && this.moveFocus !== row.id}
              aria-disabled=${this.moving.has(row.id) ? "true" : nothing}
              @pointerdown=${(event: PointerEvent) => {
                if (!this.moving.has(row.id)) this.drag.start(event, row.id);
              }}
              @keydown=${(event: KeyboardEvent) => {
                if (!this.moving.has(row.id)) this.drag.key(event, row.id);
              }}
            >
              <wt-icon name="grip" size="lg"></wt-icon>
            </button>`
          : nothing
      }<span part="name-notes">${name}${notes}</span></span
    >`;
  }
  #notes(row: DepartmentZoneRow) {
    return this.model!.readiness.map((issue) => this.#setup(row, issue)).filter(
      (note) => note !== nothing,
    );
  }
  #phoneRow(row: DepartmentZoneRow, rows: readonly DepartmentZoneRow[]): TablePhoneRow {
    const notes = this.#notes(row);
    const service = this.#policyText(row, "orderStart", rows);
    const payment = this.#policyText(row, "paidWhen", rows);
    const line =
      service && payment
        ? html`${service} ·
          ${
            this.#value(row, "orderStart") === "table"
              ? phoneRowLabelled(t("venue.list_counter_payment"), payment)
              : payment
          }`
        : service || payment;
    return {
      title: this.#nameLine(row),
      detail:
        notes.length || line
          ? html`<span part=${row.kind === "zone" ? "row-detail zone-detail" : "row-detail"}
              >${notes}${line ? html`<span part="policy-line">${line}</span>` : nothing}</span
            >`
          : nothing,
    };
  }
  #actions(row: DepartmentZoneRow) {
    const department = row.kind === "department";
    const actions = department
      ? [
          {
            icon: "menu-edit",
            key: `open-department-${row.id}`,
            label: t("venue.edit"),
            event: "open-department",
          },
          {
            icon: "menu-add",
            key: `add-zone-${row.id}`,
            label: t("venue.add_department_zone"),
            event: "add-zone",
          },
        ]
      : [
          {
            icon: "menu-edit",
            key: `edit-zone-${row.id}`,
            label: t("venue.edit"),
            event: "edit-zone",
          },
          ...(otherActiveDepartments(this.model!.departments, row.departmentId).length > 0
            ? [
                {
                  icon: "menu-move",
                  key: `move-to-department-${row.id}`,
                  label: t("venue.move_to_department_dialog"),
                  event: "move-to-department",
                },
              ]
            : []),
        ];
    const detail = department ? { departmentId: row.id } : { zoneId: row.id };
    return html`<wt-row-actions
      part=${department ? "row-menu" : "row-menu zone-menu"}
      exportparts="trigger: row-menu-trigger"
      data-zone-id=${department ? nothing : row.id}
      label=${`${row.name}: ${t("venue.actions")}`}
      align="end"
    >
      ${actions.map(
        (action) =>
          html`<wt-button
            icon=${action.icon}
            data-test=${action.key}
            ?disabled=${!department && this.moving.has(row.id)}
            @click=${() => {
              if (department || !this.moving.has(row.id)) this.#emit(action.event, detail);
            }}
            >${action.label}</wt-button
          >`,
      )}
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          data-test=${`delete-${row.kind}-${row.id}`}
          ?disabled=${!department && this.moving.has(row.id)}
          @click=${() => {
            if (department || !this.moving.has(row.id))
              this.#emit(department ? "delete-department" : "delete-zone", detail);
          }}
          >${t("venue.delete_dialog")}</wt-button
        >`,
      ])}
    </wt-row-actions>`;
  }

  override render() {
    const model = this.model;
    if (!model) return nothing;
    const rows: DepartmentZoneRow[] = model.departments
      .filter((row) => row.active)
      .flatMap((department) => [
        { ...department, kind: "department" as const },
        ...model.zones
          .filter(
            (zone) =>
              zone.departmentId === department.id &&
              zone.active !== false &&
              model.floorZones.find((floor) => floor.id === zone.id)?.active !== false,
          )
          .map((zone) => ({ ...zone, kind: "zone" as const })),
      ]);
    const columns: DataTableColumn<DepartmentZoneRow>[] = [
      {
        key: "name",
        label: t("venue.list_name"),
        sortValue: (row) => row.name,
        cell: (row) => this.#nameLine(row, this.#notes(row)),
      },
      {
        key: "orderStart",
        label: t("venue.list_service"),
        cell: (row) => this.#policy(row, "orderStart", rows),
      },
      {
        key: "paidWhen",
        label: t("venue.list_counter_payment"),
        help: {
          label: t("venue.list_counter_payment_help_label"),
          text: t("venue.list_counter_payment_help"),
        },
        cell: (row) => this.#policy(row, "paidWhen", rows),
      },
      {
        key: "actions",
        label: t("venue.actions"),
        pinned: "end",
        cell: (row) => this.#actions(row),
      },
    ];
    const unassigned = model.readiness.filter((issue) => issue.code === "zone.department_missing");
    return html`
      <div class="toolbar">
        <h2>${t("nav.departments_zones")}</h2>
        <wt-button
          variant="primary"
          icon="menu-add"
          data-test="add-department"
          @click=${() => this.#emit("add-department")}
          >${t("venue.add_department")}</wt-button
        >
      </div>
      ${model.readiness.some((issue) => issue.code === "venue.default_station_missing") ? html`<p class="issue" data-test="default-station-missing">${t("venue.readiness.default_station_missing")} <a href="/prep-stations">${t("nav.prep_stations")}</a></p>` : nothing}
      ${model.readiness.map((issue) =>
        issue.code === "special_day.date_shared"
          ? html`<p class="issue" data-test="date-shared">${sharedDateIssue(issue)}</p>`
          : nothing,
      )}
      ${model.departments.length > 0 && model.readiness.some((issue) => issue.code === "venue.department_missing") ? html`<p class="issue" data-test="no-enabled-department">${t("venue.no_enabled_department")}</p>` : nothing}
      ${this.moveFailure ? html`<p role="alert">${this.moveFailure}</p>` : nothing}
      <span class="visually-hidden" role="status">${this.moveAnnouncement}</span>
      <wt-data-table
        viewKey="waitron.venue.departments-zones"
        aria-label=${t("nav.departments_zones")}
        .rows=${rows}
        .columns=${columns}
        .phoneRow=${(row: DepartmentZoneRow) => this.#phoneRow(row, rows)}
        .rowKey=${(row: DepartmentZoneRow) => `${row.kind}:${row.id}`}
        .rowParent=${(row: DepartmentZoneRow) => (row.kind === "zone" ? `department:${row.departmentId}` : null)}
        hide-tree-spacer
        top-aligned
        .rowCollapsible=${() => false}
        .rowKeepsChildOrder=${() => true}
        .rowCellParts=${(row: DepartmentZoneRow) => (row.kind === "department" ? "department-cell" : "")}
        .rowClick=${(row: DepartmentZoneRow, opener: HTMLElement) => this.#open(row, opener)}
        .rowHref=${(row: DepartmentZoneRow) =>
          row.kind === "department"
            ? `/venue-operations/department/${encodePathSegment(row.id)}`
            : `/venue-operations/department/${encodePathSegment(row.departmentId)}/view/zones/zone/${encodePathSegment(row.id)}`}
        .rowLinkDraggable=${false}
        .rowClickLabel=${(row: DepartmentZoneRow) => `${t("venue.edit")}: ${row.name}`}
        .emptyMessage=${t("venue.no_departments")}
        .noMatchesMessage=${tableNoMatches()}
        ><slot name="row-refusal" slot="row-refusal"></slot
      ></wt-data-table>
      ${unassigned.length > 0 ? html`<p class="unassigned" data-test="unassigned-zones">${t("venue.zones_no_department")}: ${unassigned.map((issue, index) => html`${index > 0 ? ", " : nothing}${issue.zoneName}<wt-button variant="secondary" data-test=${`add-zone-to-department-${issue.zoneId}`} aria-label=${`${issue.zoneName}: ${t("venue.add_to_department")}`} @click=${() => this.#emit("add-to-department", { zoneId: issue.zoneId })}>${t("venue.add_to_department")}</wt-button>`)}</p>` : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "departments-list": DepartmentsList;
  }
}
