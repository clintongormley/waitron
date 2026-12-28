import type { OpeningHoursModel } from "../menu-timetable-types.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  itemEditLink,
  leftToBrowser,
  rowActionTail,
  rowLinkColumn,
  baseStyles,
  encodePathSegment,
  type DataTableColumn,
} from "@waitron/ui";
import { createLabelComparator, formatAbsoluteDate } from "@waitron/shared";
import { currentLocale, tableNoMatches, t as tableText } from "@waitron/dashboard-kit";
import "@waitron/ui/src/components/wt-data-table.js";
import { type TablePhoneRow } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-button.js";
import {
  type Department,
  type ServiceZone,
  type VenueReadinessIssue,
  type VenueServiceApi,
  type VenueServiceView,
} from "./client.js";
import { format } from "./hours-view.js";
import { t } from "./strings.js";
import { zonePath } from "./zone-paths.js";
import { departmentPeriodsPath } from "./department-periods.js";
import { specialDayPainterPath } from "./opening-hours-paths.js";

export type DepartmentZoneRow =
  | ({ kind: "department"; zoneNames: string | null } & Pick<Department, "id" | "name">)
  | ({ kind: "zone" } & ServiceZone);
const rowHref = (row: DepartmentZoneRow) =>
  row.kind === "department"
    ? `/venue-operations/department/${encodePathSegment(row.id)}`
    : zonePath(row.departmentId, row.id);

function setupIssue(content: unknown) {
  return html`<span part="setup-issue"><span>${content}</span></span>`;
}

export function periodsIssue(departmentId: string) {
  return setupIssue(
    html`${t("venue.readiness.department_no_periods")}
      <a part="link setup-link" href=${departmentPeriodsPath(departmentId)}
        >${t("venue.set_up_periods")}</a
      >`,
  );
}

export function zoneSetup(id: string, issue: VenueReadinessIssue) {
  if (issue.code === "zone.menu_unpublished" && issue.zoneId === id)
    return setupIssue(
      html`${t("venue.readiness.zone_menu_unpublished")}
        <a part="link setup-link" href="/menus">${t("venue.readiness.publish_menu")}</a>`,
    );
  if (issue.code === "zone.menu_empty" && issue.zoneId === id)
    return setupIssue(
      html`${format("venue.readiness.menu_empty", { menu: issue.menuName })}
        <a
          part="link setup-link"
          href=${`/menus/menu/${encodePathSegment(issue.menuId)}/view/structure`}
          aria-label=${format("venue.readiness.add_menu_products", { menu: issue.menuName })}
          >${t("venue.readiness.add_products")}</a
        >`,
    );
  return nothing;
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
        isolation: isolate;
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
      wt-data-table::part(no-zones) {
        color: var(--wt-color-text-muted);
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
      wt-data-table::part(row-menu) {
        margin-block: calc(-1 * var(--wt-space-3)) calc(-1 * var(--wt-space-2));
      }
      [part~="setup-issue"] {
        margin-block-end: var(--wt-space-3);
      }
      [part~="setup-issue"],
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
      [part~="setup-link"],
      wt-data-table::part(setup-link) {
        display: inline-block;
        max-inline-size: 100%;
      }
      [part~="setup-issue"]::before,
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
      wt-data-table[phone-rows]::part(row-menu) {
        margin-block: calc(-1 * var(--wt-space-1));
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
      .unassigned wt-button {
        margin-inline: var(--wt-space-2);
      }
    `,
  ];
  @property({ attribute: false }) api?: VenueServiceApi;
  @state() private hours?: OpeningHoursModel;
  @property({ attribute: false }) hoursFailure?: (failure: { error: unknown } | null) => void;
  #detachHours?: () => void;
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.#detachHours?.();
    this.#detachHours = undefined;
    this.hours = undefined;
    this.hoursFailure?.(null);
    super.disconnectedCallback();
  }
  protected override willUpdate(changed: Map<PropertyKey, unknown>) {
    if (changed.has("api")) {
      this.#detachHours?.();
      this.#detachHours = undefined;
      this.hours = undefined;
      this.hoursFailure?.(null);
    }
    if (this.isConnected && !this.#detachHours)
      this.#detachHours = this.api?.openingHours?.watchOpeningHours(
        (hours) => {
          this.hours = hours;
          this.hoursFailure?.(null);
        },
        (error) => {
          this.hoursFailure?.({ error });
        },
        () => {
          this.hoursFailure?.(null);
        },
      );
  }
  @property({ attribute: false }) viewerHours?: OpeningHoursModel;
  @property({ attribute: false }) zonesFor?: string;
  @property({ attribute: false }) model?: VenueServiceView;
  @property({ attribute: false }) receiptAvailable?: (
    department: Pick<Department, "id" | "name">,
  ) => boolean;

  #emit(
    name: string,
    detail?: { opener?: HTMLElement } & ({ departmentId: string } | { zoneId: string }),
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
                .href=${rowHref(row)}
                data-own-click
                @click=${(event: MouseEvent) => {
                  event.stopPropagation();
                  if (leftToBrowser(event)) return;
                  event.preventDefault();
                  this.#emit("edit-description", { departmentId: row.id });
                }}
                >${t("venue.readiness.department_description")}</wt-button
              >`,
        );
      if (issue.code === "department.no_periods" && issue.departmentId === row.id)
        return periodsIssue(row.id);
    } else {
      return zoneSetup(row.id, issue);
    }
    return nothing;
  }

  #open(row: DepartmentZoneRow, opener?: HTMLElement) {
    const detail = row.kind === "department" ? { departmentId: row.id } : { zoneId: row.id };
    this.#emit(
      row.kind === "department" ? "open-department" : "edit-zone",
      opener ? { ...detail, opener } : detail,
    );
  }
  #nameLine(row: DepartmentZoneRow, notes: unknown = nothing) {
    const name = html`<span part="item-name">${row.name}</span>`;
    return html`<span part="row-name"><span part="name-notes">${name}${notes}</span></span>`;
  }
  #notes(row: DepartmentZoneRow) {
    return (this.model?.readiness ?? [])
      .map((issue) => this.#setup(row, issue))
      .filter((note) => note !== nothing);
  }
  #now(row: DepartmentZoneRow) {
    const hours = this.viewerHours ?? this.hours;
    if (row.kind !== "department" || !hours?.clockReadable) return nothing;
    const department = hours.departments.find(({ id }) => id === row.id);
    if (!department) return nothing;
    if (department.runningPeriodId === null) return t("period.closed_now");
    const period = department.periods.find(({ id }) => id === department.runningPeriodId);
    return period && department.runningPeriodEndsAt
      ? `${period.name} ${format("calendar.until", { time: department.runningPeriodEndsAt })}`
      : nothing;
  }
  #phoneRow(row: DepartmentZoneRow): TablePhoneRow {
    const notes = this.#notes(row);
    const zones =
      row.kind === "department" ? (row.zoneNames ?? t("venue.no_department_zones")) : "";
    const now = this.#now(row);
    return {
      title: this.#nameLine(row),
      detail:
        notes.length || zones || now !== nothing
          ? html`<span part="row-detail"
              >${notes}${zones || nothing}${now === nothing ? nothing : html`<span>${now}</span>`}</span
            >`
          : nothing,
    };
  }
  #actions(row: DepartmentZoneRow) {
    const department = row.kind === "department";
    const detail = department ? { departmentId: row.id } : { zoneId: row.id };
    return html`<wt-row-actions
      part="row-menu"
      data-zone-id=${department ? nothing : row.id}
      label=${`${row.name}: ${t("venue.actions")}`}
    >
      ${itemEditLink({
        test: department ? `open-department-${row.id}` : `edit-zone-${row.id}`,
        href: rowHref(row),
        disabled: false,
        content: t("venue.edit"),
        open: () => this.#open(row),
      })}
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          data-test=${`delete-${row.kind}-${row.id}`}
          @click=${() => {
            this.#emit(department ? "delete-department" : "delete-zone", detail);
          }}
          >${t("venue.delete_dialog")}</wt-button
        >`,
      ])}
    </wt-row-actions>`;
  }

  override render() {
    const model = this.model;
    if (!model && !this.viewerHours) return nothing;
    const compare = createLabelComparator(currentLocale());
    const zonesFor = (id: string) =>
      model!.zones
        .filter(
          (zone) =>
            zone.departmentId === id &&
            zone.active !== false &&
            model!.floorZones.find((floor) => floor.id === zone.id)?.active !== false,
        )
        .sort((a, b) => compare(a.name, b.name))
        .map((zone) => ({ ...zone, kind: "zone" as const }));
    const rows: DepartmentZoneRow[] = this.zonesFor
      ? zonesFor(this.zonesFor)
      : (this.viewerHours ?? model!).departments
          .filter((row) => row.active)
          .map((department) => {
            const zones =
              "zones" in department
                ? [...department.zones].sort((a, b) => compare(a.name, b.name))
                : zonesFor(department.id);
            return {
              ...department,
              kind: "department" as const,
              zoneNames: zones.length ? zones.map((zone) => zone.name).join(", ") : null,
            };
          });
    const columns: DataTableColumn<DepartmentZoneRow>[] = [
      {
        key: "name",
        label: t("venue.list_name"),
        sortValue: (row) => row.name,
        cell: (row) => this.#nameLine(row, this.#notes(row)),
      },
      {
        key: "zones",
        label: t("venue.list_zones"),
        cell: (row) =>
          row.kind === "department"
            ? (row.zoneNames ??
              html`<span part="no-zones">${t("venue.no_department_zones")}</span>`)
            : nothing,
      },
      {
        key: "now",
        label: t("period.now"),
        cell: (row) => this.#now(row),
      },
      this.viewerHours
        ? rowLinkColumn(t("venue.department"))
        : {
            key: "actions",
            label: t("venue.actions"),
            pinned: "end",
            cell: (row) => this.#actions(row),
          },
    ];
    const table = html`<wt-data-table
      viewKey=${this.zonesFor ? nothing : "waitron.venue.departments-zones"}
      customiseColumnsLabel=${tableText("table.customise_columns")}
      aria-label=${t(this.zonesFor ? "venue.list_zones" : "nav.departments_zones")}
      .rows=${rows}
      .columns=${this.zonesFor ? columns.filter(({ key }) => key === "name" || key === "actions") : columns}
      .phoneRow=${(row: DepartmentZoneRow) => this.#phoneRow(row)}
      .rowKey=${(row: DepartmentZoneRow) => `${row.kind}:${row.id}`}
      top-aligned
      .rowClick=${(row: DepartmentZoneRow, opener: HTMLElement) => this.#open(row, opener)}
      .rowHref=${rowHref}
      .rowLinkDraggable=${(row: DepartmentZoneRow) => row.kind === "department"}
      .rowClickLabel=${(row: DepartmentZoneRow) => (this.viewerHours ? row.name : `${t("venue.edit")}: ${row.name}`)}
      .emptyMessage=${t("venue.no_departments")}
      .noMatchesMessage=${tableNoMatches()}
      ><slot name="row-refusal" slot="row-refusal"></slot
    ></wt-data-table>`;
    if (!model)
      return html`<h2 class="toolbar">${t("nav.departments_zones")}</h2>
        <slot></slot>${table}`;
    if (this.zonesFor)
      return html` <div class="toolbar">
          <h2 part="zones-heading">${t("venue.list_zones")}</h2>
          <wt-button
            variant="secondary"
            icon="menu-add"
            data-test=${`add-zone-${this.zonesFor}`}
            @click=${() => this.#emit("add-zone", { departmentId: this.zonesFor! })}
            >${t("venue.add_department_zone")}</wt-button
          >
        </div>
        ${model.readiness.some((issue) => issue.code === "department.no_periods" && issue.departmentId === this.zonesFor) ? periodsIssue(this.zonesFor) : nothing}
        ${rows.length ? table : nothing}`;
    const unassigned = model.readiness
      .filter((issue) => issue.code === "zone.department_missing")
      .sort((a, b) => compare(a.zoneName, b.zoneName));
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
      <slot></slot>
      ${model.readiness.some((issue) => issue.code === "venue.default_station_missing") ? html`<p class="issue" data-test="default-station-missing">${t("venue.readiness.default_station_missing")} <a href="/prep-stations">${t("nav.prep_stations")}</a></p>` : nothing}
      ${model.readiness.map((issue) =>
        issue.code === "special_day.date_shared"
          ? html`<p class="issue" data-test="date-shared">${sharedDateIssue(issue)}</p>`
          : nothing,
      )}
      ${model.departments.length > 0 && model.readiness.some((issue) => issue.code === "venue.department_missing") ? html`<p class="issue" data-test="no-enabled-department">${t("venue.no_enabled_department")}</p>` : nothing}
      ${table}
      ${unassigned.length > 0 ? html`<p class="unassigned" data-test="unassigned-zones">${t("venue.zones_no_department")}: ${unassigned.map((issue, index) => html`${index > 0 ? ", " : nothing}${issue.zoneName}<wt-button variant="secondary" data-test=${`add-zone-to-department-${issue.zoneId}`} aria-label=${`${issue.zoneName}: ${t("venue.add_to_department")}`} @click=${() => this.#emit("add-to-department", { zoneId: issue.zoneId })}>${t("venue.add_to_department")}</wt-button>`)}</p>` : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "departments-list": DepartmentsList;
  }
}
