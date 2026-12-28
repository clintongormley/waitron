import { floorPlanGridStyles } from "./floor-plan-grid.styles.js";
import { ItemAddress } from "@waitron/ui/src/item-address.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import { LitElement, css, html, nothing, unsafeCSS } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import { repeat } from "lit/directives/repeat.js";
import { styleMap } from "lit/directives/style-map.js";
import {
  CALENDAR_COLOUR_TOKENS,
  encodePathSegment,
  itemEditLink,
  UrlStateController,
  rowActionTail,
  rowLinkChevron,
  baseStyles,
  pageTitleStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-lozenge.js";
import "@waitron/ui/src/components/wt-data-table.js";
import type { DataTableColumn } from "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneJoinedRowInset,
  type PhoneRowSummary,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import {
  PhoneRowLayout,
  phoneRowLayoutProbe,
  phoneRowLayoutStyles,
} from "@waitron/ui/src/phone-row-layout.js";
import { navigationGuardFor } from "@waitron/ui/src/navigation-guard.js";
import { currentLocale, isUnreachableReadError, readFailure } from "@waitron/dashboard-kit";
import { watchFirstRead, type FirstReadView } from "@waitron/ui/src/first-read.js";
import {
  firstReadNotice,
  firstReadNoticeStyles,
  listReadShapes,
} from "@waitron/ui/src/first-read-notice.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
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
import { departmentPeriodsPath } from "./department-periods.js";

import { refusalOf } from "./refusal.js";
import { t } from "./strings.js";
import { layoutPath } from "./zone-paths.js";

type Department = FloorPlanSetsModel["departments"][number];
type FloorPlanSet = Department["sets"][number];
type Zone = Department["zones"][number];
type SetRow = { set: FloorPlanSet; zone?: Zone };
type SetTarget = { departmentId: string; setId: string };
type Deletion = SetTarget & {
  /** The latest impact read; an answer to an earlier one is ignored. */
  generation: number;
  impact?: FloorPlanSetDeleteImpact;
  readError: string;
  readUnreachable?: boolean;
  busy: boolean;
};

const swatchColours = unsafeCSS(
  Object.entries(CALENDAR_COLOUR_TOKENS)
    .map(([colour, { fill }]) => `.swatch[data-colour="${colour}"] { background: ${fill}; }`)
    .join("\n"),
);

@customElement("dashboard-floor-plans-screen")
export class FloorPlansScreen extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    baseStyles,
    floorPlanGridStyles,
    pageTitleStyles,
    firstReadNoticeStyles,
    emptyReadMessageStyles,
    phoneRowLayoutStyles,
    css`
      .list-refusal {
        inset-block-start: var(--wt-tabs-sticky-height, 0px);
      }
      :host {
        isolation: isolate;
        display: block;
        min-width: 0;
      }
      wt-data-table::part(zone-row-content) {
        display: block;
        ${phoneJoinedRowInset}
        font-weight: var(--wt-font-weight-normal);
      }
      .title,
      .department-heading,
      .set-heading {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
      }
      h1,
      h2 {
        margin: 0;
      }
      .lead {
        max-inline-size: 72ch;
        margin-block: var(--wt-space-4) var(--wt-space-5);
      }
      .lead a,
      .empty > a,
      .chip,
      .zone-row {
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
      .department-heading:has(.lead) {
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        margin-block-end: var(--wt-space-4);
      }
      .department-heading .lead {
        margin: 0;
        color: var(--wt-color-text-muted);
      }
      .department-heading h2 {
        font-size: var(--wt-font-size-lg);
        overflow-wrap: anywhere;
      }
      .department-heading wt-button {
        flex: none;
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
      .empty {
        border: 1px solid var(--wt-color-border);
        border-radius: var(--wt-radius-lg);
        background: var(--wt-color-surface);
        padding-inline: var(--wt-space-4);
        text-align: center;
      }
      .empty > a {
        display: inline-block;
        margin-block-end: var(--wt-space-4);
      }
      .read-notice {
        margin-block-end: var(--wt-space-4);
      }
      ${swatchColours}
    `,
  ];
  @property({ attribute: false }) api!: VenueServiceApi;
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) pageReadFailed = false;
  @property() departmentId?: string;
  private get page() {
    return this.departmentId === undefined
      ? "/floor-plans"
      : `/venue-operations/department/${encodePathSegment(this.departmentId)}/view/floor-plans`;
  }
  @state() private model?: FloorPlanSetsModel;
  @state() private readError: { error: unknown } | null = null;
  @state() private firstRead: FirstReadView = "quiet";
  private stopFirstRead?: () => void;
  @state() private editing?: {
    mode: FloorPlanSetMode;
    set?: { id: string; name: string };
    department: Department;
  };
  readonly #layout = new PhoneRowLayout(
    this,
    (focused) =>
      focused.closest(".grid, wt-data-table")?.closest("section")?.querySelector("h2, .lead") ??
      null,
  );
  @state() private busy = false;
  @state() private confirmingDefault?: SetTarget;
  @state() private defaultError = "";
  @state() private deleting?: Deletion;
  @state() private actionError?: { departmentId?: string; message: string };
  // The heading wrapper comes first for Close focus. Its siblings carry the list actions.
  readonly #refusals = new ListRefusalActions(
    this,
    ":is(section:has(.list-refusal), .list-refusal ~ section) > *",
    () => {
      this.actionError = undefined;
    },
  );
  private refusal(department?: Department, slot?: string) {
    return this.actionError && this.actionError.departmentId === department?.id
      ? this.#refusals.render(this.actionError.message, t("venue.close_notice"), slot)
      : nothing;
  }
  readonly #url = new UrlStateController(this, () => this.restoreRename(), {
    basePath: "",
    primary: "dashboard",
    children: {
      "floor-plans": { rename: "rename" },
      "venue-operations": { department: "department", view: "view", rename: "rename" },
    },
  });
  readonly #standalone = new ItemAddress(this.#url, "floor-plans", "rename");
  readonly #embedded = new ItemAddress(this.#url, "venue-operations", "rename");
  get #rename() {
    return this.departmentId === undefined ? this.#standalone : this.#embedded;
  }
  #pendingRename?: Promise<void>;
  blocksNavigation() {
    return this.#pendingRename?.catch(() => {}) ?? false;
  }

  private restoreRename() {
    const id = this.#rename.id;
    if (this.editing?.mode === "rename") {
      if (this.editing.set?.id === id) return;
      this.editing = undefined;
    }
    if (id === null || !this.model) return;
    if (this.editing || this.confirmingDefault || this.deleting || this.busy) {
      void this.#rename.clear(id);
      return;
    }
    const department = this.model.departments.find((d) => d.sets.some((set) => set.id === id));
    const set = department?.sets.find((set) => set.id === id);
    if (!this.readOnly && department?.zones.length && set) {
      this.edit("rename", department, set);
      return;
    }
    const unavailable = set ? "floor_plans.no_service_zones" : "floor_plans.set_gone";
    this.actionError = {
      message: t(this.readOnly ? "floor_plans.rename_not_allowed" : unavailable),
    };
    void this.#rename.clear(id);
  }

  private async closeEdit() {
    const id = this.editing?.mode === "rename" && this.editing.set?.id;
    this.editing = undefined;
    if (id) {
      await this.updateComplete;
      void this.#rename.close(id);
    }
  }

  private detach?: () => void;

  override connectedCallback() {
    super.connectedCallback();
    if (!this.model && !this.readError) {
      this.firstRead = "quiet";
      this.stopFirstRead = watchFirstRead((stage) => (this.firstRead = stage));
    }
    this.detach = this.api.watchFloorPlanSets(
      (model) => {
        this.stopFirstRead?.();
        const first = !this.model;
        this.model =
          this.departmentId === undefined
            ? model
            : {
                ...model,
                departments: model.departments.filter((d) => d.id === this.departmentId),
              };
        if (first) this.restoreRename();
        if (this.deleting && !this.liveSet(model, this.deleting)) this.deleting = undefined;
        if (this.confirmingDefault) {
          const live = this.liveSet(model, this.confirmingDefault);
          if (!live || live.set.isDefault) this.confirmingDefault = undefined;
        }
      },
      (error) => {
        this.stopFirstRead?.();
        this.readError = { error };
      },
      () => {
        this.readError = null;
      },
    );
  }
  override disconnectedCallback() {
    this.stopFirstRead?.();
    this.stopFirstRead = undefined;
    this.detach?.();
    this.detach = undefined;
    super.disconnectedCallback();
  }

  private defaultMark(set: FloorPlanSet) {
    return set.isDefault ? html`<wt-lozenge>${t("floor_plans.default")}</wt-lozenge>` : nothing;
  }

  private periods(department: Department, set: FloorPlanSet) {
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
          : html`<a class="chip" href=${departmentPeriodsPath(department.id, period.id)}
              >${content}</a
            >`;
      })}
    </div>`;
  }

  private zoneCounts(set: FloorPlanSet, zone: Zone) {
    const { onPlan, spare } = set.layouts.find((layout) => layout.zoneId === zone.id)!;
    const count = !zone.tableCount
      ? t("floor_plans.no_tables")
      : onPlan
        ? format("floor_plans.on_plan", { n: String(onPlan) })
        : t("floor_plans.none_on_plan");
    const spareText =
      zone.tableCount && spare ? format("floor_plans.spare", { m: String(spare) }) : "";
    return { onPlan, count, spareText };
  }

  private zoneLinkLabel(department: Department, set: FloorPlanSet, zone: Zone) {
    const { count, spareText } = this.zoneCounts(set, zone);
    return format("floor_plans.zone_layout", {
      department: department.name,
      zone: zone.name,
      set: set.name,
      counts: spareText ? `${count} ${spareText}` : count,
    });
  }

  private zoneRow(department: Department, set: FloorPlanSet, zone: Zone) {
    const { onPlan, count, spareText } = this.zoneCounts(set, zone);
    const content = html`<span class=${onPlan ? "count" : "count muted"}
      >${count}${spareText ? html` <span class="muted">${spareText}</span>` : nothing}</span
    >`;
    if (this.readOnly) return html`<div class="zone-row">${content}</div>`;
    return html`<a
      class="zone-row"
      href=${layoutPath(set.id, zone.id, this.page)}
      aria-label=${this.zoneLinkLabel(department, set, zone)}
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
                      >${set.name} ${this.defaultMark(set)}</span
                    >
                    ${this.actions(department, set)}
                  </div>
                </th>`,
            )}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" class="summary-label">
              ${this.refusal(department)}${t("period.title")}
            </th>
            ${repeat(
              sets,
              (set) => set.id,
              (set) => html`<td class="periods-cell">${this.periods(department, set)}</td>`,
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

  private phoneSets(department: Department) {
    const { sets, zones } = department;
    const rows = sets.flatMap<SetRow>((set) => [{ set }, ...zones.map((zone) => ({ set, zone }))]);
    const columns: DataTableColumn<SetRow>[] = [
      { key: "set", label: t("floor_plans.set"), cell: ({ set, zone }) => zone?.name ?? set.name },
    ];
    if (!this.readOnly)
      columns.push({
        key: "actions",
        label: t("venue.actions"),
        pinned: "end",
        cell: ({ set, zone }) => (zone ? rowLinkChevron() : this.actions(department, set)),
      });
    const phoneRow: PhoneRowSummary<SetRow> = ({ set, zone }) => {
      if (zone) {
        const { count, spareText } = this.zoneCounts(set, zone);
        return {
          title: html`<span part="zone-row-content">${zone.name}</span>`,
          detail: html`<span part="zone-row-content"
            >${count}${spareText ? ` ${spareText}` : ""}</span
          >`,
        };
      }
      const periods = set.usedBy.map(({ name }) => name).join(", ") || t("floor_plans.not_used");
      const zoneSummary = zones.map(
        (zone) => `${zone.name}\u00a0(${this.zoneCounts(set, zone).onPlan})`,
      );
      return {
        title: set.name,
        end: this.defaultMark(set),
        detail: format("floor_plans.phone_summary", { periods, zones: zoneSummary.join(", ") }),
        disclosure: {
          label:
            zones.length === 1
              ? t("floor_plans.one_zone")
              : format("floor_plans.zone_count", { n: String(zones.length) }),
          description: set.name,
        },
      };
    };
    return html`<wt-data-table
      class="phone-row-table"
      aria-label=${department.name}
      initiallyCollapsed
      .rows=${rows}
      .columns=${columns}
      .emptyMessage=${t(this.readOnly ? "floor_plans.no_sets" : "floor_plans.add_first_set")}
      .phoneRow=${phoneRow}
      .rowKey=${({ set, zone }: SetRow) => (zone ? layoutPath(set.id, zone.id, this.page) : set.id)}
      .rowParent=${({ set, zone }: SetRow) => (zone ? set.id : null)}
      .rowJoinsParent=${({ zone }: SetRow) => zone !== undefined}
      .rowActivation=${({ zone }: SetRow) => (zone && !this.readOnly ? "click" : "none")}
      .rowHref=${({ set, zone }: SetRow) => (zone ? layoutPath(set.id, zone.id, this.page) : null)}
      .rowClick=${({ set, zone }: SetRow) => {
        if (!zone) return;
        const href = layoutPath(set.id, zone.id, this.page);
        const guard = navigationGuardFor(window);
        if (guard) void guard.write(href);
        else location.assign(href);
      }}
      .rowClickLabel=${({ set, zone }: SetRow) => (zone ? this.zoneLinkLabel(department, set, zone) : "")}
      >${this.refusal(department, "row-refusal")}</wt-data-table
    >`;
  }

  private help() {
    return html`<wt-help-tooltip
      mode="help-mode"
      placement="inline"
      aria-label=${t("floor_plans.help_label")}
      guide-href=${guideHref("floor-plans")}
      guide-label=${t("floor_plans.guide")}
      >${t("floor_plans.help")}</wt-help-tooltip
    >`;
  }

  private lead(id?: string) {
    return html`<p class="lead" id=${id ?? nothing} tabindex="-1">
      ${t(this.readOnly ? "floor_plans.viewer_lead" : "floor_plans.lead")
        .split(/(\{periods\})/)
        .map((part) =>
          part === "{periods}"
            ? html`<a href=${departmentPeriodsPath(this.departmentId)}>${t("period.title")}</a>`
            : part,
        )}
      ${id ? this.help() : nothing}
    </p>`;
  }

  private department(department: Department) {
    const headingId = `floor-plans-${department.id}`;
    const hasZones = department.zones.length > 0;
    return html`<section>
      <div class="department-heading">
        ${this.departmentId === undefined ? html`<h2 id=${headingId} tabindex="-1">${department.name}</h2>` : this.lead(headingId)}
        ${
          hasZones && !this.readOnly
            ? html`<wt-button
                variant="secondary"
                size=${this.departmentId === undefined ? "sm" : nothing}
                icon=${this.departmentId === undefined ? "menu-add" : nothing}
                data-test="add-set"
                @click=${() => this.edit("add", department)}
                >${t("floor_plans.add_set")}</wt-button
              >`
            : nothing
        }
      </div>
      ${
        !hasZones
          ? html`<div class="empty">
              ${emptyReadMessage(format("floor_plans.no_zones", { department: department.name }))}
              ${
                this.readOnly
                  ? nothing
                  : html`<a
                      href=${`/venue-operations/department/${encodeURIComponent(department.id)}/view/service`}
                      >${t("floor_plans.change_order_start")}</a
                    >`
              }
            </div>`
          : this.#layout.narrow
            ? this.phoneSets(department)
            : !department.sets.length
              ? html`<div class="empty">
                  ${emptyReadMessage(t(this.readOnly ? "floor_plans.no_sets" : "floor_plans.add_first_set"))}
                </div>`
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
    >
      ${itemEditLink({
        test: "rename-set",
        icon: "menu-rename",
        content: t("floor_plans.rename"),
        href: `${this.page}/rename/${encodePathSegment(set.id)}`,
        disabled: this.busy,
        open: () => void this.#rename.open(set.id).then(() => this.restoreRename()),
      })}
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
    this.#refusals.clear();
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
      if (!confirmed) this.actionError = { departmentId: target.departmentId, message };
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
    this.#refusals.clear();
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
    } catch (error) {
      if (current()) {
        deletion.readUnreachable = isUnreachableReadError(error);
        deletion.readError = deletion.readUnreachable
          ? readStateCopy(currentLocale()).unreachable
          : t("period.delete_read_error");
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
        .readUnreachable=${deletion.readUnreachable === true}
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
    this.#refusals.clear();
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
        await (this.#pendingRename = this.api.renameFloorPlanSet(detail.setId, detail.name));
      else await this.api.copyFloorPlanSet(detail.setId, detail.name);
    } catch (error) {
      if (this.editing === editing) dialog.refusal = refusalOf(error);
      return;
    } finally {
      this.#pendingRename = undefined;
      this.busy = false;
    }
    if (this.editing === editing && dialog.commitSubmitted()) void this.closeEdit();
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
        .draftParent=${this}
        .open=${true}
        .busy=${this.busy}
        .mode=${editing.mode}
        .set=${editing.set}
        .department=${department ?? editing.department}
        .unavailable=${unavailable}
        @floor-plan-set-save=${(event: CustomEvent<FloorPlanSetSave>) => void this.save(event)}
        @floor-plan-set-close=${(event: Event) => {
          event.stopPropagation();
          if (this.editing === editing && !this.busy) void this.closeEdit();
        }}
      ></dashboard-floor-plan-set-dialog>`,
    );
  }

  override render() {
    const model = this.model;
    const copy = readStateCopy(currentLocale());
    const failure =
      !this.pageReadFailed &&
      this.readError &&
      readFailure(this.readError.error, t("floor_plans.load_error"), "");
    return html`${phoneRowLayoutProbe}
    ${
      this.departmentId === undefined
        ? html`<div class="title">
              <h1>${t("floor_plans.title")}</h1>
              ${this.help()}
            </div>
            ${this.lead()}`
        : nothing
    }
    ${
      failure
        ? html`<div class="read-notice" data-test="read-error">
            ${firstReadNotice(
              failure.unreachable ? "unreachable" : { failed: failure.message },
              copy,
              () => this.api.rereadFloorPlanSets(),
              true,
            )}
          </div>`
        : nothing
    }
    ${this.refusal()}
    ${
      model && this.#layout.narrow !== undefined
        ? model.departments.length
          ? repeat(
              model.departments,
              (department) => department.id,
              (department) => this.department(department),
            )
          : html`<div class="empty" data-test="no-departments">
              ${emptyReadMessage(t("menu.no_departments"))}
            </div>`
        : this.readError
          ? nothing
          : html`<div class="first-content-read">
              ${this.firstRead === "quiet" ? nothing : listReadShapes()}
              ${firstReadNotice(this.firstRead, copy)}
            </div>`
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
