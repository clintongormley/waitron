import { departmentPeriodsPath } from "./department-periods.js";
import {
  currentLocale,
  isUnreachableReadError,
  panelReadFailure,
  readFailure,
  t as tableText,
} from "@waitron/dashboard-kit";
import { parentLink, parentLinkStyles } from "@waitron/ui/src/parent-link.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { CalendarColour } from "@waitron/shared";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  itemEditLink,
  rowActionTail,
  DialogEntryHistory,
  ListRefusalActions,
  baseStyles,
  leaveCoordinatorFor,
  navigationGuardFor,
  UrlStateController,
  type DataTableColumn,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowJoined,
  phoneRowLabelled,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import type { PeriodFloorPlans } from "../floor-plan-set-types.js";
import type { OpeningHoursModel } from "../menu-timetable-types.js";
import type { PaintedIn } from "../period-delete.js";
import { format, formatLocale } from "./hours-view.js";
import {
  hoursPath,
  painterOrigin,
  seasonPainterPath,
  specialDayPainterPath,
} from "./opening-hours-paths.js";
import type { OpeningHoursApi, PeriodDeleteImpact } from "./opening-hours-client.js";
import type { PeriodDeleteDialog } from "./period-delete-dialog.js";
import { PeriodEditing } from "./period-editing.js";
import { guideHref } from "./help-guide.js";
import { periodHours, periodHoursDays, type PeriodHours } from "./period-hours-summary.js";
import { periodsListStyles } from "./periods-list.styles.js";
import { seasonWeek } from "./season-choice.js";
import { seasonTints } from "./season-tint.js";
import { refusalOf } from "./refusal.js";
import { RetryFocus } from "./retry-focus.js";
import { t } from "./strings.js";
import "./period-delete-dialog.js";

type Department = OpeningHoursModel["departments"][number];
type Period = Department["periods"][number];
type ListedPeriod = Period & {
  departmentId: string;
  zones: Department["zones"];
  hours: PeriodHours[];
  running: boolean;
};
type DepartmentPeriods = { department: Department; periods: ListedPeriod[] };
export type PeriodRow = ListedPeriod;

type Deletion = {
  period: Period;
  /** The latest impact read; an answer to an earlier one is ignored. */
  generation: number;
  /** The delete sends this impact's clock revision. */
  impact?: PeriodDeleteImpact;
  readError: string;
  readUnreachable?: boolean;
  busy: boolean;
};

@customElement("periods-list")
export class PeriodsList extends LitElement {
  static override styles = [
    baseStyles,
    parentLinkStyles,
    ListRefusalActions.styles,
    firstReadNoticeStyles,
    periodsListStyles,
  ];

  @property({ attribute: false }) api!: OpeningHoursApi;
  @property({ type: Boolean }) readOnly = false;
  @property({ attribute: false }) draftParent?: object;
  @property({ attribute: false }) pageReadFailed = false;
  @property() departmentId = "";
  private get activeDepartments() {
    return (this.model?.departments ?? []).filter((d) => d.active && d.id === this.departmentId);
  }
  @state() private model?: OpeningHoursModel;
  @state() private painted?: Map<string, PaintedIn>;
  @state() private readError?: { error: unknown };
  @state() private paintedInError?: { error: unknown };
  @state() private periodNotice?: "period.link_unavailable" | "period.edit_not_allowed";
  readonly #linkRefusal = new ListRefusalActions(this, ".periods", () => {
    this.periodNotice = undefined;
  });
  private editOpener?: HTMLElement;
  private closingPeriod?: string;
  private periods = new PeriodEditing(this, {
    api: () => this.api,
    model: () => this.model!,
    chose: () => {},
    chooseDepartment: true,
    page: true,
    onClose: () => {
      if (this.hiddenTab) this.showList();
      else if (this.address === "new") this.navigate(null, true);
      else if (this.address) void this.closeSavedPeriod(this.address);
    },
    onCreated: (periodId, departmentId) => this.openSavedPeriod(periodId, departmentId),
    readOnly: () => this.readOnly,
    draftParent: () => this.draftParent ?? this,
    keepFloorPlans: true,
  });
  @state() private address: string | null = null;
  get openPeriod() {
    return this.address;
  }
  private readonly url = new UrlStateController(this, () => this.restoreAddress(), {
    basePath: "",
    primary: "dashboard",
    children: {
      "venue-operations": { department: "department", view: "view", period: "period" },
    },
  });
  private readonly editHistory = new DialogEntryHistory(this.url, "period");
  private navigate(id: "new" | null, replace = !!painterOrigin(new URL(location.href))) {
    void Promise.resolve(this.url.write({ period: id }, replace)).then(() => this.restoreAddress());
  }
  private get listPath() {
    return departmentPeriodsPath(this.departmentId);
  }
  private get back() {
    return encodeURIComponent(this.listPath);
  }
  private periodHoursHref(seasonId: string, departmentId: string, periodId: string) {
    return `${seasonPainterPath({ seasonId, departmentId, paint: periodId })}?back=${this.back}`;
  }
  private get hiddenTab() {
    return this.url.read("view") !== "periods";
  }
  private openSavedPeriod(periodId: string, departmentId: string) {
    if (this.hiddenTab) return this.showList();
    const season = this.currentSeason();
    if (!season || leaveCoordinatorFor(this)?.isDirty()) {
      this.navigate(null, true);
      return;
    }
    const href = this.periodHoursHref(season.id, departmentId, periodId);
    const guard = navigationGuardFor(window);
    if (guard) void guard.write(href, true);
    else history.replaceState(history.state, "", href);
  }
  private restoreAddress() {
    if (
      this.url.read("dashboard") !== "venue-operations" ||
      this.url.read("department") !== this.departmentId ||
      this.hiddenTab
    )
      return;
    const id = this.url.read("period");
    if (!this.model || (id !== null && id === this.closingPeriod)) return;
    this.closingPeriod = undefined;
    const department = this.activeDepartments[0];
    const period = department?.periods.find((p) => p.id === id);
    const missing = id === "new" ? !department : !period;
    if (id !== null && (this.readOnly || missing)) {
      this.periods.dismiss();
      this.showList();
      if (id === "new") this.navigate(null, true);
      else {
        this.periodNotice = this.readOnly ? "period.edit_not_allowed" : "period.link_unavailable";
        void this.closeSavedPeriod(id);
      }
      return;
    }
    if (id === this.address && (id === null || this.periods.editing)) return;
    this.periods.dismiss();
    if (id === null) this.showList();
    else {
      this.address = id;
      this.periodNotice = undefined;
      this.periods.open(department ?? null, period);
    }
  }
  private showList() {
    this.address = null;
    const opener = this.editOpener;
    this.editOpener = undefined;
    if (opener) void this.focusEditOpener(opener);
  }
  private async closeSavedPeriod(id: string) {
    if (this.closingPeriod === id) return;
    this.closingPeriod = id;
    // Let the removed editor unregister its draft before the guarded history move.
    await this.updateComplete;
    const outcome = await this.editHistory.close(id, []);
    if (outcome && outcome !== "proceeded" && this.closingPeriod === id) {
      this.closingPeriod = undefined;
      this.showList();
      return;
    }
    this.restoreAddress();
  }
  private async focusEditOpener(opener: HTMLElement) {
    await this.updateComplete;
    if (this.address === null && opener.getClientRects().length) opener.focus();
  }
  @state() private deleting?: Deletion;
  private detach?: () => void;
  private paintedDetach?: () => void;

  constructor() {
    super();
    new RetryFocus(this, "h2, .intro");
  }
  protected override willUpdate(changed: PropertyValues<this>) {
    if (!changed.has("readOnly")) return;
    if (this.readOnly) this.restoreAddress();
    else if (this.periodNotice === "period.edit_not_allowed") this.periodNotice = undefined;
  }
  override connectedCallback() {
    super.connectedCallback();
    this.detach = this.api.watchOpeningHours(
      (model) => {
        this.model = model;
        this.readError = undefined;
        this.followDeletion();
        this.restoreAddress();
      },
      (error) => {
        this.readError = { error };
      },
      () => {
        this.readError = undefined;
      },
    );
    this.paintedDetach = this.api.watchPaintedIn(
      (rows) => {
        this.painted = new Map(rows.map(({ periodId, ...painted }) => [periodId, painted]));
        this.paintedInError = undefined;
        this.rereadImpact();
      },
      (error) => {
        this.paintedInError = { error };
      },
      () => {
        this.paintedInError = undefined;
      },
    );
    this.periods.watchFloorPlans();
  }
  override disconnectedCallback() {
    this.detach?.();
    this.paintedDetach?.();
    this.detach = undefined;
    this.paintedDetach = undefined;
    super.disconnectedCallback();
  }

  private lookups?: {
    model: OpeningHoursModel;
    tints: Map<string, CalendarColour>;
    menuNames: Map<string, string>;
  };
  /** Season tints and menu names, worked out once per model rather than once per row. */
  private lookup() {
    const model = this.model!;
    if (this.lookups?.model !== model)
      this.lookups = {
        model,
        tints: seasonTints(model.seasons),
        menuNames: new Map(model.menus.map(({ id, name }) => [id, name])),
      };
    return this.lookups;
  }
  private menuName(id: string) {
    return this.lookup().menuNames.get(id) ?? id;
  }
  private currentSeason() {
    const model = this.model;
    return model?.seasons.find(({ id }) => id === model.currentSeasonId) ?? model?.seasons[0];
  }
  private hoursSpans(spans: readonly string[], prefix = "") {
    return spans.map(
      (span, index) =>
        html`${index === 0 ? nothing : " "}<span part="hours-span"
            >${index === 0 ? prefix : ""}${span}${index < spans.length - 1 ? "," : ""}</span
          >`,
    );
  }
  private hoursCell(row: ListedPeriod, phone = false) {
    if (row.hours.length > 3) return html`<span part="muted">${t("period.hours_vary")}</span>`;
    if (row.hours.length)
      return phone
        ? row.hours.map(
            (run, index) =>
              html`${index === 0 ? nothing : " "}${this.hoursSpans(
                run.spans,
                `${index === 0 ? "" : "· "}${periodHoursDays(run)} `,
              )}`,
          )
        : row.hours.map(
            (run) =>
              html`<span part="hours-line"
                ><span part="hours-label muted">${periodHoursDays(run)}</span>
                <span>${this.hoursSpans(run.spans)}</span></span
              >`,
          );
    const painted = this.painted?.get(row.id);
    if (!painted) return nothing;
    if (painted.seasons.length || painted.specialDays.length) return "—";
    const season = this.readOnly ? undefined : this.currentSeason();
    if (this.paintedInError && !season) return nothing;
    return html`${
      this.paintedInError ? nothing : html`<span part="muted">${t("period.no_hours")}</span>`
    }${
      season
        ? html` <a
            part="set-hours"
            href=${this.periodHoursHref(season.id, row.departmentId, row.id)}
            >${t("period.set_hours")}</a
          >`
        : nothing
    }`;
  }
  private paintedInCell(row: ListedPeriod, phone = false) {
    const painted = this.painted?.get(row.id);
    if (!painted) return nothing;
    if (!painted.seasons.length && !painted.specialDays.length)
      return phone || this.paintedInError
        ? nothing
        : html`<span part="not-painted muted">${t("period.not_painted")}</span>`;
    const { tints } = this.lookup();
    return html`<span part="chips"
      >${painted.seasons.map(
        (season) =>
          html`<a
            part=${`chip tint-${tints.get(season.id) ?? "grey"}`}
            data-painted-in
            aria-label=${format("period.open_in_season", { period: row.name, season: season.name })}
            href=${`${seasonPainterPath({ seasonId: season.id, departmentId: row.departmentId })}?back=${this.back}`}
            >${season.name}</a
          >`,
      )}${painted.specialDays.map(
        (day) =>
          html`<a
            part="chip special-day"
            data-painted-in
            aria-label=${format("period.open_on_day", { period: row.name, day: day.name })}
            href=${`${specialDayPainterPath({ specialDayId: day.id })}?back=${this.back}`}
            >${day.name}</a
          >`,
      )}</span
    >`;
  }
  /** Each department offering a floor plan, by id, with its sets; others are absent. */
  private planned?: {
    floorPlans: PeriodFloorPlans;
    departments: Map<string, PeriodFloorPlans["departments"][number]>;
  };
  private plannedDepartments() {
    const floorPlans = this.periods.floorPlans;
    if (!floorPlans) return undefined;
    if (this.planned?.floorPlans !== floorPlans)
      this.planned = {
        floorPlans,
        departments: new Map(
          floorPlans.departments.map((department) => [department.id, department]),
        ),
      };
    return this.planned.departments;
  }
  private floorPlanCell(row: PeriodRow) {
    const sets = this.plannedDepartments()?.get(row.departmentId)?.sets ?? [];
    if (row.floorPlanSetId === null) {
      const inherited = sets.find(({ isDefault }) => isDefault);
      return inherited ? html`<span part="muted">${inherited.name}</span>` : "—";
    }
    return sets.find(({ id }) => id === row.floorPlanSetId)?.name ?? "—";
  }
  private actions(row: PeriodRow) {
    return html`<wt-row-actions label=${`${row.name}: ${t("menu.actions")}`}>
      ${itemEditLink({
        test: "edit-period",
        href: departmentPeriodsPath(this.departmentId, row.id),
        disabled: false,
        content: t("venue.edit"),
        open: (link) => void this.edit(row, link.closest("wt-row-actions")!),
      })}
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          data-test="delete-period"
          aria-label=${format("period.delete_row_action", { name: row.name })}
          @click=${() => this.askDelete(row)}
          >${t("prep.delete_dialog")}</wt-button
        >`,
      ])}
    </wt-row-actions>`;
  }

  private async edit(row: PeriodRow, opener?: HTMLElement) {
    if (this.deleting || this.readOnly) return;
    if (painterOrigin(new URL(location.href))) await this.url.write({ period: row.id }, true);
    else await this.editHistory.push(row.id);
    this.restoreAddress();
    if (this.address === row.id) this.editOpener = opener;
  }

  private swatch(row: ListedPeriod) {
    return html`<span part=${`swatch colour-${row.colour}`} data-colour=${row.colour}></span>`;
  }
  private menus(row: ListedPeriod, phone = false) {
    const staff = phone && this.staffMenus(row);
    return phoneRowJoined(
      [
        this.menuName(row.menuId),
        ...(row.zoneMenus ?? []).map(({ zoneId, menuId }) => {
          const zone = row.zones.find(({ id }) => id === zoneId);
          const label = zone?.name ?? zoneId;
          return phone
            ? phoneRowLabelled(label, this.menuName(menuId))
            : label + ": " + this.menuName(menuId);
        }),
        staff ? phoneRowLabelled(t("opening.staff_menus"), staff) : nothing,
      ],
      phone ? " · " : ", ",
    );
  }
  private staffMenus(row: ListedPeriod): string {
    return row.staffMenuIds.map((id) => this.menuName(id)).join(", ");
  }
  private nowMark(row: ListedPeriod) {
    return row.running ? html`<span part="now">${t("period.now")}</span>` : nothing;
  }
  /** The one panel's words for this page's reads: an unreachable box first, else the first
   *  read that failed. */
  #failure() {
    const failures = [
      { read: this.readError, subject: t("period.load_error") },
      { read: this.paintedInError, subject: t("period.painted_in_error") },
      { read: this.periods.floorPlansFailure, subject: t("period.floor_plans_load_error") },
      {
        read: this.address
          ? this.renderRoot.querySelector("period-dialog")?.lastOrderFailure
          : undefined,
        subject: t("period.last_orders_read_failed"),
      },
    ].flatMap(({ read, subject }) => (read ? [readFailure(read.error, subject, "")] : []));
    return panelReadFailure(...failures);
  }
  readonly #reread = () => {
    this.api.rereadWatches();
  };
  #renderFailure(failure: ReturnType<typeof readFailure> | undefined) {
    if (!failure) return nothing;
    return html`<div class="read-notice" data-test="read-error">
      ${firstReadNotice(
        failure.unreachable ? "unreachable" : { failed: failure.message },
        readStateCopy(currentLocale()),
        this.#reread,
        true,
      )}
    </div>`;
  }
  #renderLinkRefusal() {
    return this.#linkRefusal.render(
      this.address === null && this.periodNotice ? t(this.periodNotice) : null,
      t("venue.close_notice"),
      "row-refusal",
    );
  }
  private phoneRow(row: PeriodRow) {
    const hours = this.hoursCell(row, true);
    return {
      title: html`<span part="period-name"
        >${this.swatch(row)}<span part="name">${row.name}</span></span
      >`,
      end: row.running ? this.nowMark(row) : undefined,
      detail: html`${hours === nothing ? nothing : html`<span part="phone-hours">${hours}</span>`}
        <span part="phone-menus">${this.menus(row, true)}</span>
        ${this.paintedInCell(row, true)}`,
    };
  }

  override render() {
    const model = this.model;
    const failure = this.#failure();
    const season = this.currentSeason();
    const groups = this.activeDepartments.map((department) => {
      const week = seasonWeek(department.seasonWeeks, season?.id ?? "");
      return {
        department,
        periods: department.periods.map((period): ListedPeriod => ({
          ...period,
          departmentId: department.id,
          zones: department.zones,
          hours: periodHours(week, period.id),
          running: model?.clockReadable === true && department.runningPeriodId === period.id,
        })),
      };
    });
    const deletion = model && !this.readOnly ? this.renderDeletion(groups, season?.name) : nothing;
    const panelInWindow = deletion !== nothing && !!this.deleting?.readError;
    const inTable = this.address === null && groups.length === 0 && this.readError !== undefined;
    const pagePanel =
      this.pageReadFailed || inTable || panelInWindow ? nothing : this.#renderFailure(failure);
    const rows = groups.flatMap(({ periods }) => periods);
    const columns: DataTableColumn<PeriodRow>[] = [
      {
        key: "period",
        label: t("period.column.period"),
        cell: (row) => {
          return html`<span part="period-name"
              >${this.swatch(row)}<span part=${row.running ? "name running-name" : "name"}
                >${row.name}</span
              ></span
            >${this.nowMark(row)}`;
        },
      },
      {
        key: "hours",
        choosable: "shown",
        label: season
          ? format(
              season.id === model?.currentSeasonId ? "period.hours_in_now" : "period.hours_in",
              { season: season.name },
            )
          : t("period.hours"),
        cell: (row) => this.hoursCell(row),
      },
      {
        key: "customerMenu",
        choosable: "shown",
        label: t("period.customer_menu"),
        cell: (row) => this.menus(row),
      },
      {
        key: "staffMenus",
        choosable: "shown",
        label: t("opening.staff_menus"),
        cell: (row) => this.staffMenus(row) || "—",
      },
      ...(this.plannedDepartments()?.size
        ? [
            {
              key: "floorPlan",
              choosable: "shown",
              label: t("period.floor_plan"),
              cell: (row: PeriodRow) => this.floorPlanCell(row),
            } satisfies DataTableColumn<PeriodRow>,
          ]
        : []),
      {
        key: "paintedIn",
        choosable: "shown",
        label: t("period.painted_in"),
        cell: (row) => this.paintedInCell(row),
      },
      ...(this.readOnly
        ? []
        : [
            {
              key: "actions",
              label: t("menu.actions"),
              pinned: "end",
              cell: (row: PeriodRow) => this.actions(row),
            } satisfies DataTableColumn<PeriodRow>,
          ]),
    ];
    const heading = this.address
      ? this.address === "new"
        ? t("period.add")
        : rows.find((p) => p.id === this.address)?.name
      : t("period.title");
    const help = html`<wt-help-tooltip
      placement="inline"
      mode="help-mode"
      aria-label=${t("period.help")}
      guide-href=${guideHref("periods")}
      guide-label=${t("period.guide")}
      >${t("period.explain")}</wt-help-tooltip
    >`;
    const intro = html`<p class="intro">
      ${t(this.readOnly ? "period.viewer_calendar_before" : "period.calendar_before")}<a
        href=${hoursPath()}
        >${t("period.calendar_link")}</a
      >${t("period.calendar_after")}${help}
    </p>`;
    const back = () => void this.shadowRoot!.querySelector("period-dialog")!.requestClose();
    const toolbar = html`<div class="toolbar">
      ${
        !this.address
          ? intro
          : html`<div>
              ${parentLink({ href: this.listPath, label: t("period.title"), landmark: t("period.title"), back })}
              <div class="title"><h2>${heading}</h2></div>
            </div>`
      }
      ${
        this.readOnly || this.address
          ? nothing
          : html`<wt-button
              data-test="add-period"
              ?disabled=${!model || !groups.length}
              @click=${() => this.model && !this.deleting && this.navigate("new")}
              >${t("period.add_button")}</wt-button
            >`
      }
    </div>`;
    if (!this.address && !rows.length && this.readError && (this.pageReadFailed || !inTable))
      return html`${toolbar}${pagePanel}`;
    return html`${toolbar} ${this.address === null ? nothing : pagePanel}
      <div class="periods" ?hidden=${this.address !== null}>
        ${this.address === null ? pagePanel : nothing}
        <wt-data-table
          wrap-to-fit
          lang=${formatLocale()}
          aria-label=${t("period.title")}
          viewKey="waitron.periods.table"
          customiseColumnsLabel=${tableText("table.customise_columns")}
          customiseLabel=${tableText("table.customise")}
          restoreColumnsLabel=${tableText("table.restore_columns")}
          doneLabel=${tableText("table.done")}
          moveColumnLabel=${tableText("table.move_column")}
          showColumnLabel=${tableText("table.show_column")}
          hideColumnLabel=${tableText("table.hide_column")}
          alwaysShownColumnLabel=${tableText("table.column_always_shown")}
          lastShownColumnLabel=${tableText("table.column_last_shown")}
          columnPositionLabel=${tableText("table.column_position")}
          .columns=${columns}
          .phoneRow=${(row: PeriodRow) => this.phoneRow(row)}
          .emptyMessage=${t("period.no_periods")}
          .rows=${rows}
          .loading=${!model && !inTable}
          .readError=${inTable && !this.pageReadFailed ? { ...failure!, retry: this.#reread } : undefined}
          .rowKey=${(row: PeriodRow) => `period:${row.id}`}
          .rowCellParts=${(row: PeriodRow) => (this.readOnly && row.running ? "running-cell" : "")}
          .rowHref=${(row: PeriodRow) =>
            !this.readOnly ? departmentPeriodsPath(this.departmentId, row.id) : null}
          .rowClick=${this.readOnly ? undefined : (row: PeriodRow, opener: HTMLElement) => this.edit(row, opener)}
          .rowClickLabel=${(row: PeriodRow) => format("painter.edit_period", { name: row.name })}
          .rowActivation=${() => "click"}
          >${this.#renderLinkRefusal()}</wt-data-table
        >
      </div>
      ${model && !this.readOnly ? this.periods.render(true) : nothing} ${deletion}`;
  }

  /** Closes the delete dialog once its period is gone, else reads what deleting it changes again
   *  through `rereadImpact`. */
  private followDeletion() {
    const deletion = this.deleting;
    if (!deletion) return;
    const period = this.activeDepartments
      .flatMap(({ periods }) => periods)
      .find(({ id }) => id === deletion.period.id);
    if (!period) {
      this.deleting = undefined;
      return;
    }
    deletion.period = period;
    this.rereadImpact();
  }
  private rereadImpact() {
    if (this.deleting) void this.readImpact(this.deleting, true);
  }

  private askDelete(period: Period) {
    if (this.readOnly || !this.isConnected || !this.model || this.deleting || this.periods.editing)
      return;
    const deletion: Deletion = { period, generation: 0, readError: "", busy: false };
    this.deleting = deletion;
    void this.readImpact(deletion);
  }

  /** `automatic` for a read the person did not start, which is passive session activity. */
  private async readImpact(deletion: Deletion, automatic = false) {
    const generation = ++deletion.generation;
    const current = () => this.deleting === deletion && deletion.generation === generation;
    let impact: PeriodDeleteImpact;
    try {
      impact = await this.api.readPeriodDeleteImpact(deletion.period.id, { passive: automatic });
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

  private async confirmDelete(
    event: CustomEvent<{ periodId: string; replacementPeriodId: string | null }>,
  ) {
    event.stopPropagation();
    const deletion = this.deleting;
    const component = event.currentTarget as PeriodDeleteDialog;
    if (
      !deletion?.impact ||
      deletion.busy ||
      this.readOnly ||
      !this.isConnected ||
      component !== this.renderRoot.querySelector("period-delete-dialog") ||
      event.detail.periodId !== deletion.period.id
    )
      return;
    deletion.busy = true;
    component.refusal = undefined;
    this.requestUpdate();
    try {
      await this.api.deletePeriod(
        deletion.period.id,
        event.detail.replacementPeriodId,
        deletion.impact.clockRevision,
      );
    } catch (error) {
      if (this.deleting !== deletion || !this.isConnected) return;
      component.refusal = refusalOf(error);
      if (component.refusal.code === "hours.clock_changed") {
        // Delete waits for an impact read begun after the refusal, and sends its revision.
        deletion.impact = undefined;
        deletion.readError = "";
        void this.readImpact(deletion, true);
      }
      return;
    } finally {
      deletion.busy = false;
      this.requestUpdate();
    }
    if (this.deleting === deletion) this.deleting = undefined;
    this.api.rereadWatches();
  }

  private renderDeletion(groups: DepartmentPeriods[], season: string | undefined): unknown {
    const deletion = this.deleting;
    if (!deletion) return nothing;
    const group = groups.find(({ periods }) => periods.some(({ id }) => id === deletion.period.id));
    if (!group) return nothing;
    return keyed(
      deletion,
      html`<period-delete-dialog
        .open=${true}
        .period=${deletion.period}
        .schedule=${{
          department: group.department.name,
          season,
          seasonCount: this.model!.seasons.length,
          hours: group.periods.find(({ id }) => id === deletion.period.id)!.hours,
        }}
        .impact=${deletion.impact}
        .readError=${deletion.readError}
        .readUnreachable=${deletion.readUnreachable === true}
        .busy=${deletion.busy}
        @period-delete-confirm=${(
          event: CustomEvent<{ periodId: string; replacementPeriodId: string | null }>,
        ) => void this.confirmDelete(event)}
        @period-delete-retry=${(event: Event) => {
          event.stopPropagation();
          if (this.deleting === deletion && !deletion.busy) void this.readImpact(deletion);
        }}
        @period-delete-close=${(event: Event) => {
          event.stopPropagation();
          if (this.deleting === deletion && !deletion.busy) this.deleting = undefined;
        }}
      ></period-delete-dialog>`,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "periods-list": PeriodsList;
  }
}
