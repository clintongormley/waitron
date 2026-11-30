import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import { rowActionTail, baseStyles, pageTitleStyles } from "@waitron/ui";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-notice.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import type { FloorPlanSetsModel } from "../floor-plan-set-types.js";
import type { VenueServiceApi } from "./client.js";
import type {
  FloorPlanSetDialog,
  FloorPlanSetMode,
  FloorPlanSetSave,
} from "./floor-plan-set-dialog.js";
import "./floor-plan-set-dialog.js";
import "./floor-plan-default-confirmation.js";
import type {
  FloorPlanSetDeleteConfirm,
  FloorPlanSetDeleteDialog,
  FloorPlanSetDeleteImpact,
} from "./floor-plan-set-delete-dialog.js";
import "./floor-plan-set-delete-dialog.js";
import { format } from "./hours-view.js";
import { guideHref } from "./help-guide.js";
import { periodPath, periodsPath } from "./opening-hours-paths.js";
import { PERIOD_COLOUR_TOKENS } from "./period-colour-styles.js";
import { refusalOf } from "./refusal.js";
import { t } from "./strings.js";

type Department = FloorPlanSetsModel["departments"][number];
type FloorPlanSet = Department["sets"][number];
type Zone = Department["zones"][number];
type SetTarget = { departmentId: string; setId: string };
type Deletion = SetTarget & {
  /** The latest impact read; an answer to an earlier one is ignored. */
  generation: number;
  impact?: FloorPlanSetDeleteImpact;
  readError: string;
  busy: boolean;
};

const PAGE = "/floor-plans";

export function layoutPath(setId: string, zoneId: string): string {
  return `/floor-plan/set/${encodeURIComponent(setId)}/zone/${encodeURIComponent(zoneId)}?back=${encodeURIComponent(PAGE)}`;
}

const swatchColours = unsafeCSS(
  Object.entries(PERIOD_COLOUR_TOKENS)
    .map(([colour, { fill }]) => `.swatch[data-colour="${colour}"] { background: ${fill}; }`)
    .join("\n"),
);

@customElement("dashboard-floor-plans-screen")
export class FloorPlansScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
        min-width: 0;
        container-type: inline-size;
      }
      .layout-probe {
        block-size: 0;
      }
      @container (width >= 600px) {
        .layout-probe {
          display: none;
        }
      }
      .title,
      .department-heading,
      .set-heading {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      .title wt-help-tooltip[data-help-on] {
        position: static;
        margin: 0;
        flex: none;
      }
      h1,
      h2,
      h3 {
        margin: 0;
      }
      .lead {
        max-inline-size: 72ch;
        margin-block: var(--wt-space-4) var(--wt-space-5);
      }
      a {
        color: var(--wt-color-primary-text);
        text-underline-offset: calc(var(--wt-space-1) / 2);
      }
      section {
        margin-block-end: var(--wt-space-5);
      }
      .department-heading,
      .set-heading {
        justify-content: space-between;
      }
      .department-heading {
        margin-block-end: var(--wt-space-2);
      }
      .department-heading h2 {
        font-size: var(--wt-font-size-lg);
        overflow-wrap: anywhere;
      }
      .department-heading wt-button {
        flex: none;
      }
      .grid,
      .card,
      .skeleton-grid {
        background: var(--wt-color-surface);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
      }
      .grid {
        overflow-x: auto;
      }
      table {
        width: 100%;
        border-spacing: 0;
        min-inline-size: calc(200px + 220px * var(--floor-plan-set-count));
        table-layout: fixed;
      }
      th,
      td {
        border-block-end: 1px solid var(--wt-color-border);
        border-inline-end: 1px solid var(--wt-color-border);
        text-align: start;
        overflow-wrap: anywhere;
      }
      tr > :last-child {
        border-inline-end: 0;
      }
      tbody tr:last-child > * {
        border-block-end: 0;
      }
      th {
        padding-inline: var(--wt-space-4);
        font-weight: var(--wt-font-weight-medium);
      }
      th:first-child {
        inline-size: 200px;
      }
      thead th {
        padding-block: var(--wt-space-2);
      }
      thead th:first-child {
        vertical-align: bottom;
        padding-block-end: var(--wt-space-3);
      }
      td {
        padding: 0;
      }
      .periods-cell,
      .card .periods {
        padding: var(--wt-space-3) var(--wt-space-4);
      }
      .set-heading {
        min-block-size: var(--wt-tap-min);
      }
      th .set-heading wt-row-actions {
        margin-inline-end: calc(-1 * var(--wt-space-3));
      }
      .set-title {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-1) var(--wt-space-2);
        font-size: var(--wt-font-size-md);
        font-weight: var(--wt-font-weight-bold);
        overflow-wrap: anywhere;
      }
      .default {
        border: 1px solid var(--wt-color-field-line);
        border-radius: var(--wt-radius-sm);
        padding: calc(var(--wt-space-1) / 2) calc(var(--wt-space-1) * 1.5);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .summary-label {
        font-size: var(--wt-font-size-sm);
        font-weight: var(--wt-font-weight-bold);
      }
      .muted,
      .summary-label,
      .lead,
      .empty {
        color: var(--wt-color-text-muted);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-1);
      }
      .chip {
        display: inline-flex;
        align-items: center;
        max-inline-size: 100%;
        min-block-size: calc(var(--wt-space-4) + var(--wt-space-3));
        gap: var(--wt-space-2);
        padding-inline: var(--wt-space-2);
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        font-size: var(--wt-font-size-sm);
        text-decoration: none;
        color: var(--wt-color-text);
        overflow-wrap: anywhere;
      }
      .chip[href]:hover {
        text-decoration: underline;
      }
      .swatch {
        flex: none;
        inline-size: var(--wt-space-3);
        block-size: var(--wt-space-3);
        border-radius: calc(var(--wt-radius-sm) * 0.75);
      }
      .zone-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-block-size: var(--wt-menu-row-height);
        gap: var(--wt-space-2);
        padding: var(--wt-space-1) var(--wt-space-4);
        box-sizing: border-box;
        color: var(--wt-color-text);
        text-decoration: none;
        overflow-wrap: anywhere;
      }
      a.zone-row:hover,
      td:has(> a.zone-row:hover) {
        background: var(--wt-color-surface-lifted-subtle);
      }
      .zone-row wt-icon {
        flex: none;
        inline-size: var(--wt-space-4);
        block-size: var(--wt-space-4);
        color: var(--wt-color-text-muted);
      }
      a.zone-row:hover wt-icon {
        color: var(--wt-color-primary-text);
      }
      .zone-row:focus-visible,
      .grid:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      td:has(> a.zone-row) {
        position: relative;
      }
      td > a.zone-row::after {
        content: "";
        position: absolute;
        inset: 0;
      }
      td > a.zone-row:focus-visible {
        outline: none;
      }
      td > a.zone-row:focus-visible::after {
        outline: var(--wt-focus-ring);
        outline-offset: calc(-1 * var(--wt-focus-offset));
      }
      .cards {
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        gap: var(--wt-space-3);
      }
      .card .set-heading {
        padding: var(--wt-space-1) var(--wt-space-2) 0 var(--wt-space-4);
      }
      .card .summary-label {
        margin: 0 0 var(--wt-space-2);
      }
      .card .zone-row {
        border-block-start: 1px solid var(--wt-color-border);
      }
      .card .zone-row:last-child {
        border-radius: 0 0 var(--wt-radius-lg) var(--wt-radius-lg);
      }
      .card .zone-name {
        font-weight: var(--wt-font-weight-medium);
      }
      .card .count {
        margin-inline-start: auto;
        text-align: end;
      }
      .empty {
        margin: 0;
        border: 1px dashed var(--wt-color-field-line);
        border-radius: var(--wt-radius-lg);
        padding: var(--wt-space-3) var(--wt-space-4);
      }
      .read-notice {
        display: block;
        max-inline-size: 760px;
        margin-block-end: var(--wt-space-4);
        border: 1px solid var(--wt-color-danger-pulse-dim);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-notice-danger-tint);
        padding: var(--wt-space-3) var(--wt-space-4);
      }
      .notice-content {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
      }
      .notice-content wt-icon {
        color: var(--wt-color-danger);
        flex: none;
        inline-size: var(--wt-font-size-lg);
        block-size: var(--wt-font-size-lg);
      }
      .notice-content wt-button {
        flex: none;
        margin-inline-start: auto;
      }
      .skeleton-heading {
        inline-size: min(100%, 180px);
        block-size: var(--wt-space-4);
        margin-block-end: var(--wt-space-3);
      }
      .skeleton-grid {
        display: grid;
        grid-template-columns: min(200px, 33.33%) repeat(2, minmax(0, 1fr));
      }
      .skeleton-cell {
        display: flex;
        align-items: center;
        min-block-size: var(--wt-menu-row-height);
        padding-inline: var(--wt-space-4);
      }
      .skeleton-cell:not(:nth-child(3n)) {
        border-inline-end: 1px solid var(--wt-color-border);
      }
      .skeleton-cell:nth-child(-n + 9) {
        border-block-end: 1px solid var(--wt-color-border);
      }
      .skeleton-cell wt-placeholder {
        inline-size: min(100%, 120px);
        block-size: var(--wt-space-3);
      }
      .skeleton-cell:nth-child(odd) wt-placeholder {
        inline-size: min(100%, 70px);
      }
      ${swatchColours}
    `,
  ];
  @property({ attribute: false }) api!: VenueServiceApi;
  @property({ type: Boolean }) readOnly = false;
  @state() private model?: FloorPlanSetsModel;
  @state() private readError = "";
  @state() private editing?: {
    mode: FloorPlanSetMode;
    set?: { id: string; name: string };
    department: Department;
  };
  @state() private narrow?: boolean;
  private sizeObserver?: ResizeObserver;
  @state() private busy = false;
  @state() private confirmingDefault?: SetTarget;
  @state() private defaultError = "";
  @state() private deleting?: Deletion;
  @state() private actionError = "";
  private detach?: () => void;

  override connectedCallback() {
    super.connectedCallback();
    void this.updateComplete.then(() => {
      if (!this.isConnected) return;
      const probe = this.renderRoot.querySelector(".layout-probe")!;
      this.sizeObserver ??= new ResizeObserver(() => this.chooseLayout(probe));
      this.sizeObserver.observe(probe);
      this.chooseLayout(probe);
    });
    this.detach = this.api.watchFloorPlanSets(
      (model) => {
        this.model = model;
        if (this.deleting && !this.liveSet(model, this.deleting)) this.deleting = undefined;
        if (this.confirmingDefault) {
          const live = this.liveSet(model, this.confirmingDefault);
          if (!live || live.set.isDefault) this.confirmingDefault = undefined;
        }
      },
      () => {
        this.readError = t("floor_plans.load_error");
      },
      () => {
        this.readError = "";
      },
    );
  }
  override disconnectedCallback() {
    this.detach?.();
    this.detach = undefined;
    this.sizeObserver?.disconnect();
    super.disconnectedCallback();
  }

  private chooseLayout(probe: Element) {
    const narrow = getComputedStyle(probe).display !== "none";
    if (narrow === this.narrow) return;
    const root = this.shadowRoot!;
    const heading = root.activeElement
      ?.closest(".grid, .cards")
      ?.closest("section")
      ?.querySelector("h2");
    this.narrow = narrow;
    if (heading)
      void this.updateComplete.then(() => {
        if (heading.isConnected && !root.activeElement) heading.focus({ preventScroll: true });
      });
  }

  private setName(set: FloorPlanSet) {
    return html`${set.name}${
      set.isDefault ? html` <span class="default">${t("floor_plans.default")}</span>` : nothing
    }`;
  }

  private periods(set: FloorPlanSet) {
    if (!set.usedBy.length) return html`<span class="muted">${t("floor_plans.not_used")}</span>`;
    return html`<div class="chips">
      ${set.usedBy.map((period) => {
        const content = html`<span
            class="swatch"
            data-colour=${period.colour}
            aria-hidden="true"
          ></span
          ><span>${period.name}</span>`;
        return this.readOnly
          ? html`<span class="chip">${content}</span>`
          : html`<a class="chip" href=${periodPath(period.id)}>${content}</a>`;
      })}
    </div>`;
  }

  private zoneRow(department: Department, set: FloorPlanSet, zone: Zone, showZone = false) {
    const { onPlan, spare } = set.layouts.find((layout) => layout.zoneId === zone.id)!;
    const count = !zone.tableCount
      ? t("floor_plans.no_tables")
      : onPlan
        ? format("floor_plans.on_plan", { n: String(onPlan) })
        : t("floor_plans.none_on_plan");
    const spareText =
      zone.tableCount && spare ? format("floor_plans.spare", { m: String(spare) }) : "";
    const content = html` ${showZone ? html`<span class="zone-name">${zone.name}</span>` : nothing}
      <span class=${onPlan ? "count" : "count muted"}
        >${count}${spareText ? html` <span class="muted">${spareText}</span>` : nothing}</span
      >`;
    if (this.readOnly) return html`<div class="zone-row">${content}</div>`;
    return html`<a
      class="zone-row"
      href=${layoutPath(set.id, zone.id)}
      aria-label=${format(showZone ? "floor_plans.card_layout" : "floor_plans.zone_layout", {
        department: department.name,
        zone: zone.name,
        set: set.name,
        counts: spareText ? `${count} ${spareText}` : count,
      })}
      >${content}<wt-icon name="chevron-right" aria-hidden="true"></wt-icon
    ></a>`;
  }

  private grid(department: Department, headingId: string) {
    const { sets, zones } = department;
    return html`<div class="grid" role="region" aria-labelledby=${headingId} tabindex="0">
      <table
        aria-labelledby=${headingId}
        style=${styleMap({ "--floor-plan-set-count": String(sets.length) })}
      >
        <thead>
          <tr>
            <th scope="col" class="summary-label">${t("floor_plans.zone")}</th>
            ${repeat(
              sets,
              (set) => set.id,
              (set) =>
                html`<th scope="col" aria-labelledby=${`floor-plan-set-${set.id}`}>
                  <div class="set-heading">
                    <span class="set-title" id=${`floor-plan-set-${set.id}`}
                      >${this.setName(set)}</span
                    >
                    ${this.actions(department, set)}
                  </div>
                </th>`,
            )}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" class="summary-label">${t("period.title")}</th>
            ${repeat(
              sets,
              (set) => set.id,
              (set) => html`<td class="periods-cell">${this.periods(set)}</td>`,
            )}
          </tr>
          ${repeat(
            zones,
            (zone) => zone.id,
            (zone) =>
              html`<tr>
                <th scope="row">${zone.name}</th>
                ${repeat(
                  sets,
                  (set) => set.id,
                  (set) => html`<td>${this.zoneRow(department, set, zone)}</td>`,
                )}
              </tr>`,
          )}
        </tbody>
      </table>
    </div>`;
  }

  private cards(department: Department) {
    return html`<div class="cards">
      ${repeat(
        department.sets,
        (set) => set.id,
        (set) =>
          html` <article class="card">
            <div class="set-heading">
              <h3 class="set-title">${this.setName(set)}</h3>
              ${this.actions(department, set)}
            </div>
            <div class="periods">
              <p class="summary-label">${t("period.title")}</p>
              ${this.periods(set)}
            </div>
            ${repeat(
              department.zones,
              (zone) => zone.id,
              (zone) => this.zoneRow(department, set, zone, true),
            )}
          </article>`,
      )}
    </div>`;
  }

  private department(department: Department) {
    const headingId = `floor-plans-${department.id}`;
    const hasZones = department.zones.length > 0;
    return html`<section>
      <div class="department-heading">
        <h2 id=${headingId} tabindex="-1">${department.name}</h2>
        ${
          hasZones && !this.readOnly
            ? html`<wt-button
                variant="secondary"
                size="sm"
                icon="menu-add"
                data-test="add-set"
                @click=${() => this.edit("add", department)}
                >${t("floor_plans.add_set")}</wt-button
              >`
            : nothing
        }
      </div>
      ${
        !hasZones
          ? html`<p class="empty">
              ${format("floor_plans.no_zones", { department: department.name })}
              ${
                this.readOnly
                  ? nothing
                  : html`<a
                      href=${`/venue-operations/department/${encodeURIComponent(department.id)}`}
                      >${t("floor_plans.change_order_start")}</a
                    >`
              }
            </p>`
          : !department.sets.length
            ? html`<p class="empty">
                ${t(this.readOnly ? "floor_plans.no_sets" : "floor_plans.add_first_set")}
              </p>`
            : this.narrow
              ? this.cards(department)
              : this.grid(department, headingId)
      }
    </section>`;
  }

  private actions(department: Department, floorPlanSet: FloorPlanSet) {
    if (this.readOnly) return nothing;
    const set = { id: floorPlanSet.id, name: floorPlanSet.name };
    return html`<wt-row-actions
      data-set-id=${set.id}
      label=${format("floor_plans.set_actions", {
        set: set.name,
        department: department.name,
        actions: t("venue.actions"),
      })}
      align="end"
    >
      <wt-button
        icon="menu-rename"
        data-test="rename-set"
        @click=${() => this.edit("rename", department, set)}
        >${t("floor_plans.rename")}</wt-button
      >
      <wt-button
        icon="menu-copy"
        data-test="copy-set"
        @click=${() => this.edit("copy", department, set)}
        >${t("floor_plans.copy")}</wt-button
      >
      ${
        floorPlanSet.isDefault
          ? nothing
          : html`<wt-button
                icon="menu-default"
                data-test="make-default-set"
                @click=${() => this.askDefault({ departmentId: department.id, setId: set.id })}
                >${t("floor_plans.make_default")}</wt-button
              >${rowActionTail(true, [
                html`<wt-button
                  icon="menu-delete"
                  variant="danger"
                  data-test="delete-set"
                  @click=${() => this.askDelete(department.id, set.id)}
                  >${t("floor_plans.delete")}</wt-button
                >`,
              ])}`
      }
    </wt-row-actions>`;
  }

  private askDefault(target: SetTarget) {
    if (
      !this.model ||
      this.readOnly ||
      this.busy ||
      this.editing ||
      this.deleting ||
      this.confirmingDefault
    )
      return;
    const live = this.liveSet(this.model, target);
    if (!live || live.set.isDefault) return;
    this.actionError = "";
    if (live.department.sets.some(({ usedBy }) => usedBy.some((period) => period.followsDefault))) {
      this.defaultError = "";
      this.confirmingDefault = target;
    } else {
      void this.makeDefault(target);
    }
  }

  private async makeDefault(target: SetTarget, confirmed = false) {
    if (this.readOnly || this.busy || !this.isConnected) return;
    if (confirmed && this.confirmingDefault !== target) return;
    this.busy = true;
    this.defaultError = "";
    try {
      await this.api.makeDefaultFloorPlanSet(target.setId);
    } catch (error) {
      const message =
        refusalOf(error).code === "floor_plan_set.not_found"
          ? t("floor_plans.set_gone")
          : t("menu.save_error");
      if (!confirmed) this.actionError = message;
      else if (this.confirmingDefault === target) this.defaultError = message;
      return;
    } finally {
      this.busy = false;
    }
    if (this.confirmingDefault === target) this.confirmingDefault = undefined;
    this.api.rereadFloorPlanSets();
  }

  private renderDefaultConfirmation() {
    const target = this.confirmingDefault;
    const live = target && this.model && this.liveSet(this.model, target);
    if (!target || !live) return nothing;
    const periods = live.department.sets.flatMap(({ usedBy }) => usedBy);
    return html`<dashboard-floor-plan-default-confirmation
      .setName=${live.set.name}
      .followers=${periods.filter((period) => period.followsDefault).map(({ name }) => name)}
      .assigned=${periods.filter((period) => !period.followsDefault).map(({ name }) => name)}
      .busy=${this.busy}
      .error=${this.defaultError}
      @floor-plan-default-confirm=${() => void this.makeDefault(target, true)}
      @floor-plan-default-cancel=${() => {
        if (this.confirmingDefault === target && !this.busy) this.confirmingDefault = undefined;
      }}
    ></dashboard-floor-plan-default-confirmation>`;
  }

  private liveSet(model: FloorPlanSetsModel, target: SetTarget) {
    const department = model.departments.find(({ id }) => id === target.departmentId);
    const set = department?.sets.find(({ id }) => id === target.setId);
    return department && set ? { department, set } : undefined;
  }

  private askDelete(departmentId: string, setId: string) {
    if (
      this.readOnly ||
      !this.isConnected ||
      this.busy ||
      this.editing ||
      this.deleting ||
      this.confirmingDefault
    )
      return;
    this.actionError = "";
    const deletion: Deletion = { departmentId, setId, generation: 0, readError: "", busy: false };
    this.deleting = deletion;
    void this.readImpact(deletion);
  }

  private async readImpact(deletion: Deletion) {
    const generation = ++deletion.generation;
    const current = () => this.deleting === deletion && deletion.generation === generation;
    let impact: FloorPlanSetDeleteImpact;
    try {
      impact = await this.api.readFloorPlanSetDeleteImpact(deletion.setId);
    } catch {
      if (current()) {
        deletion.readError = t("period.delete_read_error");
        this.requestUpdate();
      }
      return;
    }
    if (!current()) return;
    deletion.impact = impact;
    deletion.readError = "";
    this.requestUpdate();
  }

  private async confirmDelete(event: CustomEvent<FloorPlanSetDeleteConfirm>) {
    event.stopPropagation();
    const deletion = this.deleting;
    const dialog = event.currentTarget as FloorPlanSetDeleteDialog;
    if (!deletion?.impact || deletion.busy || this.readOnly || !this.isConnected) return;
    if (event.detail.setId !== deletion.setId) return;
    deletion.busy = true;
    dialog.refusal = undefined;
    this.requestUpdate();
    try {
      await this.api.deleteFloorPlanSet(deletion.setId, event.detail.replaceWith);
    } catch (error) {
      if (this.deleting === deletion) dialog.refusal = refusalOf(error);
      return;
    } finally {
      deletion.busy = false;
      this.requestUpdate();
    }
    if (this.deleting === deletion) this.deleting = undefined;
    this.api.rereadFloorPlanSets();
  }

  private renderDeletion() {
    const deletion = this.deleting;
    const live = deletion && this.model && this.liveSet(this.model, deletion);
    if (!deletion || !live) return nothing;
    const sets = live.department.sets;
    const defaultSet = sets.find(({ isDefault }) => isDefault);
    return keyed(
      deletion,
      html`<dashboard-floor-plan-set-delete-dialog
        .open=${true}
        .set=${{ id: live.set.id, name: live.set.name }}
        .defaultSet=${defaultSet && { id: defaultSet.id, name: defaultSet.name }}
        .replacements=${sets
          .filter(({ id, isDefault }) => !isDefault && id !== deletion.setId)
          .map(({ id, name }) => ({ id, name }))}
        .impact=${deletion.impact}
        .readError=${deletion.readError}
        .busy=${deletion.busy}
        @floor-plan-set-delete-confirm=${(event: CustomEvent<FloorPlanSetDeleteConfirm>) =>
          void this.confirmDelete(event)}
        @floor-plan-set-delete-retry=${(event: Event) => {
          event.stopPropagation();
          if (this.deleting === deletion && !deletion.busy) void this.readImpact(deletion);
        }}
        @floor-plan-set-delete-close=${(event: Event) => {
          event.stopPropagation();
          if (this.deleting === deletion && !deletion.busy) this.deleting = undefined;
        }}
      ></dashboard-floor-plan-set-delete-dialog>`,
    );
  }

  private edit(mode: FloorPlanSetMode, department: Department, set?: { id: string; name: string }) {
    if (
      this.readOnly ||
      !this.model ||
      this.busy ||
      this.editing ||
      this.deleting ||
      this.confirmingDefault
    )
      return;
    this.actionError = "";
    this.editing = { mode, set, department };
  }

  private async save(event: CustomEvent<FloorPlanSetSave>) {
    event.stopPropagation();
    const editing = this.editing;
    const dialog = event.currentTarget as FloorPlanSetDialog;
    if (!editing || this.busy || !this.isConnected) return;
    const detail = event.detail;
    this.busy = true;
    dialog.refusal = undefined;
    try {
      if (detail.mode === "add")
        await this.api.createFloorPlanSet({
          departmentId: detail.departmentId,
          name: detail.name,
          ...(detail.fromSetId === undefined ? {} : { fromSetId: detail.fromSetId }),
        });
      else if (detail.mode === "rename")
        await this.api.renameFloorPlanSet(detail.setId, detail.name);
      else await this.api.copyFloorPlanSet(detail.setId, detail.name);
    } catch (error) {
      if (this.editing === editing) dialog.refusal = refusalOf(error);
      return;
    } finally {
      this.busy = false;
    }
    if (this.editing === editing && dialog.commitSubmitted()) this.editing = undefined;
    this.api.rereadFloorPlanSets();
  }

  private renderDialog() {
    const editing = this.editing;
    if (!editing || !this.model) return nothing;
    const department = this.model.departments.find(({ id }) => id === editing.department.id);
    const unavailable = !department
      ? t("venue.department_not_found")
      : editing.mode === "add" && department.zones.length === 0
        ? format("floor_plans.no_zones", { department: department.name })
        : "";
    return keyed(
      editing,
      html`<dashboard-floor-plan-set-dialog
        .open=${true}
        .busy=${this.busy}
        .mode=${editing.mode}
        .set=${editing.set}
        .department=${department ?? editing.department}
        .unavailable=${unavailable}
        @floor-plan-set-save=${(event: CustomEvent<FloorPlanSetSave>) => void this.save(event)}
        @floor-plan-set-close=${(event: Event) => {
          event.stopPropagation();
          if (this.editing === editing && !this.busy) this.editing = undefined;
        }}
      ></dashboard-floor-plan-set-dialog>`,
    );
  }

  private loading() {
    return html`<div aria-hidden="true">
      <wt-placeholder class="skeleton-heading"></wt-placeholder>
      <div class="skeleton-grid">
        ${Array.from(
          { length: 12 },
          (_, i) =>
            html`<div class="skeleton-cell">
              ${
                i === 0
                  ? html`<span class="summary-label">${t("floor_plans.zone")}</span>`
                  : html`<wt-placeholder></wt-placeholder>`
              }
            </div>`,
        )}
      </div>
    </div>`;
  }

  override render() {
    const model = this.model;
    return html`<div class="layout-probe" aria-hidden="true"></div>
      <div class="title">
        <h1>${t("floor_plans.title")}</h1>
        <wt-help-tooltip
          mode="help-mode"
          aria-label=${t("floor_plans.help_label")}
          guide-href=${guideHref("floor-plans")}
          guide-label=${t("floor_plans.guide")}
          >${t("floor_plans.help")}</wt-help-tooltip
        >
      </div>
      <p class="lead">
        ${t("floor_plans.lead")
          .split(/(\{periods\})/)
          .map((part) =>
            part === "{periods}" ? html`<a href=${periodsPath}>${t("period.title")}</a>` : part,
          )}
      </p>
      ${
        this.readError
          ? html`<wt-notice class="read-notice" duration="0" role="alert" data-test="read-error">
              <span class="notice-content">
                <wt-icon name="menu-report" aria-hidden="true"></wt-icon>
                <span>${this.readError}</span>
                <wt-button
                  variant="secondary"
                  size="sm"
                  @click=${() => this.api.rereadFloorPlanSets()}
                  >${t("floor_plans.try_now")}</wt-button
                >
              </span>
            </wt-notice>`
          : nothing
      }
      ${this.actionError ? html`<p role="alert" data-test="action-error">${this.actionError}</p>` : nothing}
      ${
        model && this.narrow !== undefined
          ? model.departments.length
            ? repeat(
                model.departments,
                (department) => department.id,
                (department) => this.department(department),
              )
            : html`<p data-test="no-departments">${t("menu.no_departments")}</p>`
          : this.readError
            ? nothing
            : this.loading()
      }
      ${this.readOnly ? nothing : this.renderDialog()}
      ${this.readOnly ? nothing : this.renderDefaultConfirmation()}
      ${this.readOnly ? nothing : this.renderDeletion()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-floor-plans-screen": FloorPlansScreen;
  }
}
