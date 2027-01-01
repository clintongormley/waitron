import { RetryFocus } from "./retry-focus.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import {
  routingMoveList,
  routingPreviewTable,
  routingPreviewStyles,
  previewFrom,
  previewTo,
  previewPeriodNames,
} from "./routing-preview.js";
import {
  QueryController,
  readFailure,
  codeOf,
  currentLocale,
  isUnreachableReadError,
} from "@waitron/dashboard-kit";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  rowActionTail,
  baseStyles,
  DialogEntryHistory,
  encodePathSegment,
  itemEditLink,
  pageTitleStyles,
  leaveCoordinatorFor,
  leftToBrowser,
  navigationGuardFor,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  UrlStateController,
} from "@waitron/ui";
import { keyed } from "lit/directives/keyed.js";
import "@waitron/ui/src/components/wt-tabs.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import {
  cellKey,
  selectRoutingCell,
  targetKey,
  type CellAddress,
  type RouteTarget,
  type RoutingModel,
  type RoutingSelectionRules,
} from "../routing.js";
import {
  DEFAULT_ROUTE_ADDRESS,
  type RoutingChange,
  type RoutingMove,
  type StationTimes,
} from "../routing-types.js";
import { format } from "./hours-view.js";
import { listOf } from "./painter-labels.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import type {
  PassCoverageGap,
  PrepStation,
  PrepStationsApi,
  PrepStationsView,
} from "./routing-client.js";
import "./routing-grid.js";
import {
  cellPeriodLines,
  routeCellAt,
  routeCellWord,
  routingLookups,
  rowInModel,
  type CellPeriodLines,
} from "./routing-grid-model.js";
import type { RoutingCellChange, RoutingPending, RoutingRefusal } from "./routing-grid.js";
import { t } from "./strings.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import "./station-table.js";
import {
  refusalOf,
  type StationEditorStation,
  type StationEditorSubmission,
  type StationRefusal,
} from "./station-editor.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import {
  DEFAULT_READY_WARNING_AFTER_MINUTES,
  DEFAULT_STATION_THRESHOLDS,
  firstUnusedStationColour,
} from "@waitron/shared";
import { DEFAULT_CELL_PATH, stationDeleteCopy, stationDeleteError } from "./station-delete-copy.js";
import type { StationDeleteImpact } from "../station-delete-settings.js";

type StationAction = {
  stationId: string;
  impact: StationDeleteImpact | null;
  routesChecked: boolean;
  loading: boolean;
  readError: string;
  readUnreachable?: boolean;
  actionError: string;
  busy: boolean;
};

const PREP_TABS = ["stations", "routing"] as const;
type PrepTab = (typeof PREP_TABS)[number];
const sameAddress = (a: CellAddress, b: CellAddress) => cellKey(a) === cellKey(b);
const stationHref = (id: string) => `/prep-stations/view/stations/station/${encodePathSegment(id)}`;

function screenDevices(devices: PrepStationsView["devices"], stationId: string) {
  const shown = devices.filter(
    (device) =>
      device.active &&
      device.kitchenScreens.some(
        (screen) =>
          screen.available &&
          screen.stations.some((slot) => slot.id === stationId && slot.available),
      ),
  );
  return shown.length === 0
    ? t("prep.none")
    : shown.map(
        (device) =>
          html`<a
            part="devices-link"
            data-test="screen-device"
            href=${`/devices/device/${encodeURIComponent(device.id)}`}
            >${device.label}</a
          >`,
      );
}

@customElement("dashboard-prep-stations-screen")
export class PrepStationsScreen extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    baseStyles,
    FirstListRead.styles,
    firstReadNoticeStyles,
    routingPreviewStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      wt-tabs::part(tablist) {
        flex-wrap: wrap;
      }
      wt-tabs::part(tab-actions) {
        max-width: 50%;
      }
      /* Where the strip is too narrow for the button's words, they wrap instead of being cut off. */
      [slot="actions"] {
        width: auto;
      }
      h1 {
        margin: 0;
      }
      .toolbar,
      .actions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
      .toolbar {
        justify-content: space-between;
        margin-bottom: var(--wt-space-4);
      }
      [data-test="routing-preview"] {
        --wt-modal-compact-width: calc(var(--wt-space-6) * 20);
      }
      :host > [data-test="pass-coverage"],
      [slot] > [data-test="pass-coverage"],
      [slot] > [data-first-read-failed] {
        margin-bottom: var(--wt-space-3);
      }
      .warning {
        color: var(--wt-color-warning);
      }
      .warning a {
        color: var(--wt-color-primary-text);
      }
    `,
  ];
  constructor() {
    super();
    new RetryFocus(this);
  }
  @property({ attribute: false }) api!: PrepStationsApi;
  @state() private view?: PrepStationsView;
  readonly #firstRead = new FirstListRead(
    this,
    () => !this.view && !this.#queries.failing("routing"),
    { locale: currentLocale },
  );
  @state() private busy = false;
  @state() private stationAction?: StationAction;
  @state() private tab: PrepTab = "stations";
  /** The station the editor opened for; `token` tells one opening from the next. */
  @state() private stationEdit?: {
    token: object;
    station: StationEditorStation;
    unlisted?: boolean;
    inheritedPrinters?: boolean;
  };
  @state() private stationEditBusy = false;
  @state() private stationEditRefusal?: StationRefusal;
  #pendingLinkedSave?: Promise<void>;

  blocksNavigation(): false | Promise<void> {
    return this.#pendingLinkedSave ?? false;
  }
  /** Holds navigation until `write` settles, including a cell choice's preview. */
  async #holdNavigation(write: Promise<void>) {
    this.#pendingLinkedSave ??= write;
    try {
      await write;
    } finally {
      if (this.#pendingLinkedSave === write) this.#pendingLinkedSave = undefined;
    }
  }
  readonly #url = new UrlStateController(
    this,
    () => {
      if (this.#url.read("dashboard") !== "prep-stations") return;
      const requested = this.#url.read("view");
      this.tab = PREP_TABS.find((tab) => tab === requested) ?? "stations";
      const id = requested === "stations" ? this.#url.read("station") : null;
      const cell = requested === "routing" ? this.#url.read("cell") : null;
      if (cell !== this.#addressCell) {
        this.#addressCell = this.#linkedCell = cell;
        // Another cell's editor replaces this one; closing it first would clear the new address.
        if (cell === null) this.#closeCellEditor();
        this.requestUpdate();
      }
      this.#url.write({ dashboard: "prep-stations", view: this.tab, station: id, cell }, true);
      if (id === this.#addressStation) return;
      this.#linkedStation = this.#addressStation = id;
      if (id !== null) {
        if (this.view) this.#openLinkedStation();
      } else if (this.#linkedEdit && this.#linkedEdit === this.stationEdit?.token) {
        this.#clearStationEditor();
      }
    },
    {
      basePath: "",
      primary: "dashboard",
      children: {
        "prep-stations": { view: "view", station: "station", cell: "cell" },
        "*": { view: "view" },
      },
    },
  );
  readonly #stationHistory = new DialogEntryHistory(this.#url, "station");
  #stationOpener?: HTMLElement;
  @state() private stationFailure = "";
  readonly #stationRefusals = new ListRefusalActions(this, "prep-station-table", () => {
    this.stationFailure = "";
  });
  #linkedStation: string | null = null;
  #addressStation: string | null = null;
  readonly #cellHistory = new DialogEntryHistory(this.#url, "cell");
  @state() private routeFailure = "";
  readonly #routeRefusals = new ListRefusalActions(this, "venue-routing-grid", () => {
    this.routeFailure = "";
  });
  /** The word of the cell the address names, and that word until its editor opens. */
  #addressCell: string | null = null;
  #linkedCell: string | null = null;
  /** The opening a link made, whose closing takes the station back out of the address. */
  #linkedEdit?: object;
  #clearStationAddress() {
    this.#linkedStation = this.#addressStation = null;
    this.#url.write({ station: null }, true);
  }
  #openLinkedStation() {
    const id = this.#linkedStation;
    if (id === null) return;
    this.#linkedStation = null;
    if (this.stationEdit?.station.id === id) {
      this.#linkedEdit = this.stationEdit.token;
      return;
    }
    const station = this.view?.stations.find((each) => each.active && each.id === id);
    if (station && !this.stationEdit) {
      this.stationFailure = "";
      this.#editStation(station);
      this.#linkedEdit = this.stationEdit!.token;
    } else {
      if (!this.stationEdit) this.stationFailure = t("prep.station_link_unavailable");
      this.#clearStationAddress();
    }
  }
  /** A cell choice whose route-change preview is open. */
  @state() private pending?: {
    change: RoutingChange;
    moves: RoutingMove[];
    save: () => Promise<unknown>;
    isCurrent: () => boolean;
  };
  /** The grid shows this choice at its address until the preview or save settles. */
  @state() private cellChoice: RoutingPending | null = null;
  @state() private cellRefusal: RoutingRefusal | null = null;
  /**
   * The refusal `#dropChoice` set, which a refresh that puts its row and zone back in the grid
   * clears.
   */
  #droppedRefusal?: RoutingRefusal;
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    () => {},
  );
  @state() private passCoverage: PassCoverageGap[] = [];
  /** Its own controller, so its failure never shows `prep.load_error` and the routing's recovery never clears it. */
  readonly #coverageQueries = new QueryController(
    this,
    () => this.api.liveData,
    () => {},
  );
  #cellScope?: DraftScope<string>;
  #cellScopeOwner?: object;
  /** A confirmed choice whose refresh is open: it keeps its committed scope until that settles. */
  #cellRefreshing?: object;
  /** A written choice the grid keeps showing until a read replaces the model. */
  #writtenChoice?: RoutingPending;
  #cellRun = 0;
  #stationEditRun = 0;
  #stationActionIdentity?: object;
  readonly #impactQueries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      const action = this.stationAction;
      if (!action) return;
      if (codeOf(error) === "station.not_found" && !action.busy) {
        this.#stationGone(action.stationId);
        return;
      }
      const readUnreachable = isUnreachableReadError(error);
      this.stationAction = {
        ...action,
        loading: false,
        readUnreachable,
        readError: readUnreachable
          ? readStateCopy(currentLocale()).unreachable
          : t("prep.delete_load_error"),
      };
    },
  );
  #leave?: LeaveCoordinator;

  /** Dirty from the moment a choice's preview opens until Confirm saves it or Cancel drops it. */
  #syncCellDraft(): void {
    const pending = this.pending;
    if (!pending) {
      if (this.#cellScopeOwner !== this.#cellRefreshing) this.#releaseCellScope();
      return;
    }
    if (this.#cellScopeOwner === pending) return;
    this.#releaseCellScope();
    const saved = targetKey(this.#savedCell(pending.change.address));
    const chosen = targetKey(pending.change.target);
    let held = false;
    this.#cellScopeOwner = pending;
    this.#leave ??= leaveCoordinatorFor(this);
    this.#cellScope = this.#leave?.register({
      id: pending,
      current: () => (held ? chosen : saved),
      snapshot: (value) => value,
      equal: (a, b) => a === b,
      restore: () => {
        held = false;
        if (this.pending === pending) {
          this.pending = undefined;
          this.cellChoice = null;
        }
      },
    });
    held = true;
    this.#cellScope?.changed();
  }
  #releaseCellScope(): void {
    this.#cellScope?.dispose();
    this.#cellScope = undefined;
    this.#cellScopeOwner = undefined;
  }
  #leaveCell(reason: LeaveReason, proceed: () => void): void {
    const scope = this.#cellScope;
    if (this.busy) return;
    if (!scope) {
      proceed();
      return;
    }
    void this.#leave!.request({
      scopes: [scope.id],
      reason,
      proceed: () => {
        if (this.isConnected && !this.busy) proceed();
      },
    });
  }

  #loaded = false;
  protected override willUpdate(changed: PropertyValues<this>) {
    if (!this.isConnected) return;
    if (
      this.pending?.change.address.row.kind === "no_category" &&
      !this.busy &&
      !this.#addressShown(this.pending.change.address)
    ) {
      this.#dropChoice(this.pending.change.address);
      this.pending = undefined;
    }
    this.#syncCellDraft();
    const changedState = changed as Map<PropertyKey, unknown>;
    if (changedState.has("view") && this.#writtenChoice !== undefined) {
      if (this.cellChoice === this.#writtenChoice) this.cellChoice = null;
      this.#writtenChoice = undefined;
    }
    if (changedState.has("tab")) {
      this.cellRefusal = null;
      this.routeFailure = "";
      this.#closeCellEditor();
    }
  }
  protected override updated() {
    const word = this.#linkedCell;
    if (!this.view || this.tab !== "routing" || word === null) return;
    this.#linkedCell = null;
    const { routing } = this.view;
    const address = routeCellAt(routing, word);
    const denied =
      address !== undefined &&
      sameAddress(address, DEFAULT_ROUTE_ADDRESS) &&
      !routing.canMakeDefault;
    if (address !== undefined && !denied) {
      this.routeFailure = "";
      this.renderRoot.querySelector("venue-routing-grid")!.openCell(address);
      return;
    }
    this.routeFailure = t(denied ? "special.view_denied" : "routing.target_unavailable");
    this.#addressCell = null;
    this.#closeCellEditor();
    void this.#url.write({ cell: null }, true);
  }
  #cellOpened(address: CellAddress) {
    this.routeFailure = "";
    if (this.#url.read("dashboard") !== "prep-stations") return;
    this.#addressCell = routeCellWord(address);
    void this.#cellHistory.push(this.#addressCell);
  }
  #closeCellAddress() {
    const word = this.#addressCell;
    if (word === null) return;
    // A choice being saved, or one dropped with its row or zone, is not reported here.
    const dropped = this.cellRefusal === this.#droppedRefusal ? this.cellRefusal : null;
    const told = this.cellChoice ?? dropped;
    if (!(told && routeCellWord(told.address) === word) && !routeCellAt(this.view!.routing, word))
      this.routeFailure = t("routing.target_unavailable");
    // A held Back takes the cell out of the address itself; closing it too would go back twice.
    if (!navigationGuardFor(window)?.hasPendingNavigation) void this.#cellHistory.close(word);
    // A standalone address replacement doesn't notify the screen.
    if (this.#url.read("cell") === null) this.#addressCell = null;
  }
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
    void this.#load({ coverage: true });
  }
  override disconnectedCallback() {
    this.#cellRun++;
    if (this.pending !== undefined || this.cellChoice !== null || this.stationAction !== undefined)
      this.busy = false;
    this.#closeStationAction();
    // A pending Add owns its opening until the server answers with the station's id.
    if (this.stationEdit?.station.id !== "") this.stationEditBusy = false;
    this.pending = undefined;
    this.cellChoice = null;
    this.cellRefusal = null;
    this.#writtenChoice = undefined;
    this.#cellRefreshing = undefined;
    this.#releaseCellScope();
    this.#leave = undefined;
    super.disconnectedCallback();
  }
  async #loadPassCoverage() {
    try {
      await this.#coverageQueries.watch(
        "pass-coverage",
        {
          key: "venue-service:pass-coverage",
          dependencies: QUERY_DEPENDENCIES["pass-coverage"].map((type) => ({ type })),
          refreshMs: 60_000,
          quietWhileConnected: true,
          read: () => this.api.readPassCoverage(),
        },
        (gaps) => {
          this.passCoverage = gaps;
        },
      );
    } catch {
      // The controller keeps the failure for the coverage panel.
    }
  }
  #passCoverageWarning() {
    const failed = this.#coverageQueries.failure("pass-coverage");
    if (failed) {
      const failure = readFailure(failed.error, t("prep.pass_gap_error"), "");
      return html`<section data-test="pass-coverage">
        ${firstReadNotice(
          failure.unreachable ? "unreachable" : { failed: failure.message },
          readStateCopy(currentLocale()),
          () => this.#loadPassCoverage(),
          true,
        )}
      </section>`;
    }
    if (this.passCoverage.length === 0) return nothing;
    const activeZones = (this.view?.zones ?? []).filter((zone) => zone.active !== false);
    const everywhere = new Map<string, string>();
    if (activeZones.length >= 2) {
      const gapZones = new Map<string, Set<string | null>>();
      for (const gap of this.passCoverage)
        gapZones.set(gap.stationId, (gapZones.get(gap.stationId) ?? new Set()).add(gap.zoneId));
      for (const gap of this.passCoverage)
        if (activeZones.every((zone) => gapZones.get(gap.stationId)!.has(zone.id)))
          everywhere.set(gap.stationId, everywhere.get(gap.stationId) ?? gap.stationName);
    }
    const zones = new Map<
      string | null,
      { zoneId: string | null; zoneName: string; stations: string[] }
    >();
    for (const gap of this.passCoverage) {
      if (gap.zoneId !== null && everywhere.has(gap.stationId)) continue;
      const zone = zones.get(gap.zoneId) ?? {
        zoneId: gap.zoneId,
        zoneName: gap.zoneName ?? "",
        stations: [],
      };
      zone.stations.push(gap.stationName);
      zones.set(gap.zoneId, zone);
    }
    type Line = {
      key: "prep.pass_gap_every_zone" | "prep.pass_gap_no_zone" | "prep.pass_gap";
      zoneName: string;
      stations: string[];
    };
    const lines: Line[] = [];
    if (everywhere.size > 0)
      lines.push({
        key: "prep.pass_gap_every_zone",
        zoneName: "",
        stations: [...everywhere.values()],
      });
    for (const { zoneId, zoneName, stations } of zones.values())
      lines.push({
        key: zoneId === null ? "prep.pass_gap_no_zone" : "prep.pass_gap",
        zoneName,
        stations,
      });
    return html`<section data-test="pass-coverage" class="warning" role="status">
      ${lines.map(({ key, zoneName, stations }) => {
        const values: Record<string, string> = { stations: listOf(stations), zone: zoneName };
        // Split before filling, so a name holding "{devices}" stays text.
        const [before = "", after = ""] = t(key)
          .split("{devices}")
          .map((part) =>
            part.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole),
          );
        return html`<p>${before}<a href="/devices">${t("prep.devices")}</a>${after}</p>`;
      })}
    </section>`;
  }
  /** `coverage` only for a change that can alter the pass coverage's answer (D104's tables). */
  async #load({ coverage = false, retry = false } = {}) {
    if (coverage) void this.#loadPassCoverage();
    try {
      let initial = retry || !this.#loaded;
      this.#loaded = true;
      await this.#queries.watch(
        "routing",
        {
          key: "venue-service:routing",
          dependencies: QUERY_DEPENDENCIES.routing.map((type) => ({ type })),
          refreshMs: 60_000,
          read: () => {
            const api = initial ? this.api : (this.api.background ?? this.api);
            initial = false;
            return api.load();
          },
        },
        (value) => {
          this.view = value;
          const edit = this.stationEdit;
          if (edit?.station.id) {
            const listed = value.stations.some(
              ({ active, id }) => active && id === edit.station.id,
            );
            if (listed && edit.unlisted) this.stationEdit = { ...edit, unlisted: false };
            if (!listed && !edit.unlisted) {
              if (this.#linkedEdit === edit.token)
                this.stationFailure = t("prep.station_link_unavailable");
              this.#closeStationEditor();
              this.stationEditBusy = false;
              this.#stationEditRun++;
            }
          }
          this.#openLinkedStation();
          if (
            this.cellRefusal !== null &&
            this.cellRefusal === this.#droppedRefusal &&
            this.#addressShown(this.cellRefusal.address)
          )
            this.cellRefusal = null;
        },
      );
    } catch {
      // QueryController keeps the failure for both tabs.
    }
  }
  #stationName(id: string): string {
    return (
      this.view?.routing.stations.find((s) => s.id === id)?.name ??
      this.view?.stations.find((s) => s.id === id)?.name ??
      id
    );
  }
  #targetName(target: RouteTarget): string {
    return target.kind === "no_preparation"
      ? t("prep.no_preparation")
      : this.#stationName(target.stationId);
  }
  /** The grid's open editor closes once its choice is written. */
  #closeCellEditor(): void {
    this.renderRoot.querySelector("venue-routing-grid")?.closeEditor();
  }
  /** Whether the grid still draws this coordinate: a refresh can remove its zone or its row. */
  #addressShown({ row, zoneId }: CellAddress): boolean {
    const model = this.view?.routing;
    if (!model) return false;
    if (zoneId !== null && !model.zones.some((zone) => zone.id === zoneId)) return false;
    return rowInModel(model, row);
  }
  #savedCell(address: CellAddress): RouteTarget | null {
    return this.view?.routing.cells.find((cell) => sameAddress(cell, address))?.target ?? null;
  }
  async #chooseCell({ address, target, periods }: RoutingCellChange) {
    if (this.busy || this.pending) return;
    const isDefault = sameAddress(address, DEFAULT_ROUTE_ADDRESS);
    if (isDefault && target?.kind !== "station") return;
    const run = ++this.#cellRun;
    const isCurrent = () => this.isConnected && this.#cellRun === run;
    this.cellChoice = periods === undefined ? { address, target } : { address, target, periods };
    this.cellRefusal = null;
    if (isDefault && target?.kind === "station") {
      await this.#preview(
        { kind: "default", address: DEFAULT_ROUTE_ADDRESS, target },
        () => this.api.setDefaultStation(target.stationId),
        isCurrent,
      );
      return;
    }
    await this.#preview(
      periods === undefined
        ? { kind: "cell", address, target }
        : { kind: "cell", address, target, periods },
      () =>
        periods === undefined
          ? this.api.setCell(address, target)
          : this.api.setCell(address, target, periods),
      isCurrent,
    );
  }
  /** A product's own choice, or one that moves nothing, is saved at once; otherwise its preview asks first. */
  async #preview(change: RoutingChange, save: () => Promise<unknown>, isCurrent: () => boolean) {
    this.busy = true;
    this.stationFailure = "";
    let moves: RoutingMove[];
    try {
      moves = await this.api.preview(change);
    } catch (error) {
      if (!isCurrent()) return;
      this.#refuseCell(change.address, error);
      this.busy = false;
      return;
    }
    if (!isCurrent()) return;
    this.busy = false;
    const pending = { change, moves, save, isCurrent };
    if (moves.length > 0 && change.address.row.kind !== "product") this.pending = pending;
    else if (this.#addressShown(change.address)) await this.#saveCell(pending);
    else this.#dropChoice(change.address);
  }
  /** A refresh removed the choice's row or zone before it could be saved. */
  #dropChoice(address: CellAddress): void {
    this.cellChoice = null;
    this.#dropDraft(address);
  }
  /**
   * A refresh removed the row or zone of a choice, or of the open editor's unsaved changes. The All
   * categories row is always drawn, so only its zone can be gone.
   */
  #dropDraft(address: CellAddress): void {
    const { row, zoneId } = address;
    const zoneGone =
      zoneId !== null && !this.view?.routing.zones.some((zone) => zone.id === zoneId);
    this.cellRefusal = this.#droppedRefusal = {
      address,
      message: t(
        zoneGone
          ? "routing.dropped_zone"
          : row.kind === "category"
            ? "routing.dropped_category"
            : row.kind === "product"
              ? "routing.dropped_product"
              : "routing.dropped_no_category",
      ),
    };
  }
  #refuseCell(address: CellAddress, error: unknown): void {
    this.cellChoice = null;
    this.cellRefusal = {
      address,
      message: t(
        codeOf(error) === "route.station_inactive" ? "prep.station_disabled" : "prep.save_error",
      ),
      ...refusalOf(error),
    };
  }
  async #saveCell(pending: NonNullable<PrepStationsScreen["pending"]>) {
    if (this.busy) return;
    this.busy = true;
    try {
      await pending.save();
    } catch (error) {
      if (!pending.isCurrent()) return;
      this.#refuseCell(pending.change.address, error);
      this.pending = undefined;
      this.busy = false;
      return;
    }
    if (!pending.isCurrent()) return;
    this.#closeCellEditor();
    if (this.#cellScopeOwner === pending) this.#cellScope?.commit(targetKey(pending.change.target));
    this.#cellRefreshing = pending;
    this.pending = undefined;
    this.#writtenChoice = this.cellChoice ?? undefined;
    // Not awaited: Back waits for the write, never for this read.
    void this.#load().finally(() => {
      if (this.#cellRefreshing === pending) {
        this.#cellRefreshing = undefined;
        if (this.#cellScopeOwner === pending) this.#releaseCellScope();
      }
      if (pending.isCurrent()) this.busy = false;
    });
  }
  async #confirmRouting() {
    const pending = this.pending;
    if (pending && this.#addressShown(pending.change.address)) await this.#saveCell(pending);
  }
  #cancelRouting() {
    if (this.busy) return;
    this.#releaseCellScope();
    this.pending = undefined;
    this.cellChoice = null;
  }
  async #openSavedStation(station: PrepStation, opener: HTMLElement) {
    if (this.busy) return;
    if (this.#url.read("dashboard") === "prep-stations") {
      await this.#stationHistory.push(station.id);
      if (!this.isConnected || this.#url.read("station") !== station.id) return;
      if (this.#addressStation !== station.id) {
        this.#linkedStation = this.#addressStation = station.id;
        this.#openLinkedStation();
      }
    } else {
      this.#editStation(station);
    }
    if (this.stationEdit?.station.id === station.id) this.#stationOpener = opener;
  }
  #clearStationEditor() {
    this.stationEdit = undefined;
    this.#linkedEdit = undefined;
    const opener = this.#stationOpener;
    this.#stationOpener = undefined;
    if (opener) {
      void this.updateComplete.then(() => {
        if (opener.isConnected && !this.stationEdit) opener.focus();
      });
    }
  }
  #closeStationEditor() {
    const edit = this.stationEdit;
    const id = edit && this.#linkedEdit === edit.token ? edit.station.id : undefined;
    this.#clearStationEditor();
    if (id === undefined || this.#url.read("station") !== id) return;
    if (!navigationGuardFor(window)?.hasPendingNavigation) {
      void this.#stationHistory.close(id);
      // A standalone address replacement doesn't notify the screen.
      if (this.#url.read("station") === null) this.#addressStation = null;
    }
  }
  #editStation(station: PrepStation) {
    this.#openStationEditor({ ...station, printerIds: this.#printersOf(station.id) });
  }
  #openStationEditor(station: StationEditorStation, inheritedPrinters = false) {
    this.#stationRefusals.clear();
    this.stationEditBusy = false;
    this.stationEditRefusal = undefined;
    this.stationEdit = { token: {}, station, inheritedPrinters };
  }
  #stationMenu(station: PrepStation) {
    return html`<wt-row-actions
      data-station-id=${station.id}
      data-test=${`station-menu-${station.id}`}
      label=${format("prep.row_actions", { name: station.name })}
    >
      ${itemEditLink({
        test: `edit-${station.id}`,
        href: stationHref(station.id),
        disabled: this.busy,
        content: t("venue.edit"),
        open: (link) => {
          const menu = link.closest("wt-row-actions")!;
          menu.hide();
          void this.#openSavedStation(station, menu);
        },
      })}
      ${rowActionTail(true, [
        html`<wt-button
          icon="menu-delete"
          variant="danger"
          data-test=${`delete-${station.id}`}
          ?disabled=${this.busy}
          @click=${() => void this.#openStationAction(station.id)}
          >${t("prep.delete_dialog")}</wt-button
        >`,
      ])}
    </wt-row-actions>`;
  }
  #stationOutputs(view: PrepStationsView) {
    return Object.fromEntries(
      view.stations.map((station) => {
        const printers = this.#printersOf(station.id).map(
          (id) => view.printers.find((printer) => printer.id === id)?.name ?? id,
        );
        return [
          station.id,
          {
            printedOn: printers.join(", ") || t("prep.no_printer"),
            shownOn: screenDevices(view.devices, station.id),
          },
        ];
      }),
    );
  }
  #printersOf(stationId: string): string[] {
    return this.view!.stationPrinters.filter((row) => row.stationId === stationId).map(
      (row) => row.printerId,
    );
  }
  async #saveStationEdit(
    token: object,
    sender: HTMLElementTagNameMap["prep-station-editor"],
    detail: StationEditorSubmission,
  ) {
    const edit = this.stationEdit;
    if (!edit || !this.isConnected || edit.token !== token || this.stationEditBusy) return;
    const run = ++this.#stationEditRun;
    const creating = "create" in detail;
    const current = () =>
      (creating || this.isConnected) &&
      this.stationEdit?.token === token &&
      this.#stationEditRun === run;
    this.stationEditBusy = true;
    this.stationEditRefusal = undefined;
    try {
      if (creating) {
        const { id } = await this.api.createStation(detail.create);
        if (!current()) return;
        this.stationEdit = {
          ...edit,
          station: {
            ...edit.station,
            ...detail.create,
            printerIds: detail.create.printerIds ?? [],
            id,
          },
          unlisted: true,
        };
      } else await this.api.updateStation(edit.station.id, detail);
    } catch (error) {
      if (!current()) return;
      if (edit.station.id && codeOf(error) === "station.not_found") {
        this.#stationGone(edit.station.id);
        this.stationEditBusy = false;
        this.stationFailure = t("prep.station_link_unavailable");
        void this.#load({ coverage: true });
        return;
      }
      this.stationEditRefusal = refusalOf(error);
      this.stationEditBusy = false;
      if (this.isConnected && this.stationEditRefusal?.code === "printer.not_found")
        void this.#load();
      return;
    }
    if (!current()) return;
    this.stationEditBusy = false;
    if (!this.isConnected) return;
    await this.updateComplete;
    const shown = this.renderRoot.querySelector("prep-station-editor");
    // A render while the screen was away removes the editor, so its return draws a new one that
    // never sent this save and cannot answer saved(); that one closes unless the person has
    // changed it since.
    if (shown === sender ? shown.saved() : shown?.dirty === false) this.#closeStationEditor();
    void this.#load({ coverage: true });
  }
  #stationEditor() {
    const edit = this.stationEdit;
    if (!edit || !this.view) return nothing;
    const station = this.view.stations.find((candidate) => candidate.id === edit.station.id);
    const { token } = edit;
    // The load reads the printers through a route that needs hardware.manage, so a loaded editable
    // screen's person holds it; a refusal of it still lands under Printers.
    const canManagePrinters = true;
    return keyed(
      token,
      html`<prep-station-editor
        .open=${true}
        .busy=${this.stationEditBusy}
        .station=${station ? { ...station, printerIds: this.#printersOf(station.id) } : edit.station}
        .adding=${edit.station.id === ""}
        .inheritedPrinters=${edit.inheritedPrinters ?? false}
        .printers=${this.view.printers}
        .stations=${this.#colourUsers()}
        .canManagePrinters=${canManagePrinters}
        .refusal=${this.stationEditRefusal}
        @station-save=${async (event: CustomEvent<StationEditorSubmission>) => {
          event.stopPropagation();
          const write = this.#saveStationEdit(
            token,
            event.currentTarget as HTMLElementTagNameMap["prep-station-editor"],
            event.detail,
          );
          await (this.#linkedEdit === token ? this.#holdNavigation(write) : write);
        }}
        @station-close=${(event: Event) => {
          event.stopPropagation();
          if (this.stationEdit?.token === token) this.#closeStationEditor();
        }}
      ></prep-station-editor>`,
    );
  }
  #colourUsers() {
    return (this.view?.stations ?? [])
      .filter((station) => station.active)
      .map(({ id, name, colour }) => ({ id, name, colour }));
  }
  #printersOnEveryStation(): string[] {
    const view = this.view!;
    const active = view.stations.filter((station) => station.active);
    if (active.length === 0) return [];
    const lists = active.map((station) => this.#printersOf(station.id));
    return view.printers
      .filter((printer) => printer.active !== false)
      .map((printer) => printer.id)
      .filter((id) => lists.every((list) => list.includes(id)));
  }
  #openStation() {
    const printerIds = this.#printersOnEveryStation();
    this.stationFailure = "";
    this.#openStationEditor(
      {
        id: "",
        name: "",
        colour: firstUnusedStationColour(this.#colourUsers().map(({ colour }) => colour)),
        printerIds,
        active: true,
        isDefault: false,
        showsRestOfOrder: false,
        printMovedSlips: true,
        ticketGrouping: "combined",
        printHeldWork: false,
        waitsForPass: false,
        bumpMode: "line",
        changesAfterSending: "held-or-waiting",
        whenClosedSendsTo: null,
        ...DEFAULT_STATION_THRESHOLDS,
        readyWarningAfterMinutes: DEFAULT_READY_WARNING_AFTER_MINUTES,
      },
      printerIds.length > 0,
    );
  }
  #times(id: string): StationTimes | undefined {
    return this.view?.routing.stationTimes.find((row) => row.stationId === id);
  }
  #stationNote(station: PrepStation) {
    const times = this.#times(station.id);
    if (!times) return nothing;
    if (!this.view?.routing.clockReadable) return t("prep.station_clock_unreadable");
    if (times.status.why !== "closed_by_hand") return nothing;
    return format("prep.station_closed_today", {
      station: times.closedSendsTo
        ? this.#stationName(times.closedSendsTo)
        : t("prep.station_no_replacement"),
    });
  }
  #closeStationAction() {
    this.#impactQueries.release("delete-impact");
    this.stationAction = undefined;
    this.#stationActionIdentity = undefined;
  }
  #stationGone(id: string) {
    if (this.stationEdit?.station.id === id) this.#closeStationEditor();
    if (this.view)
      this.view = {
        ...this.view,
        stations: this.view.stations.filter((station) => station.id !== id),
      };
    if (this.stationAction?.stationId === id) this.#closeStationAction();
  }
  async #openStationAction(id: string) {
    if (this.busy || this.stationAction?.busy) return;
    const previous = this.#stationActionIdentity;
    if (this.stationEdit?.station.id === id) {
      const opening = this.stationEdit.token;
      const modal = this.renderRoot
        .querySelector("prep-station-editor")
        ?.shadowRoot?.querySelector("wt-modal");
      if (modal && !(await modal.requestClose("navigation"))) return;
      if (this.stationEdit && this.stationEdit.token !== opening) return;
      this.#closeStationEditor();
    }
    if (!this.isConnected || previous !== this.#stationActionIdentity) return;
    this.#closeStationAction();
    this.#stationActionIdentity = {};
    this.stationAction = {
      stationId: id,
      impact: null,
      routesChecked: false,
      loading: true,
      readError: "",
      actionError: "",
      busy: false,
    };
    this.#readStationImpact(this.#stationActionIdentity);
  }
  #readStationImpact(identity: object | undefined) {
    const action = this.stationAction;
    if (!action || action.busy || identity !== this.#stationActionIdentity) return;
    this.stationAction = { ...action, loading: true, readError: "" };
    let initial = true;
    void this.#impactQueries
      .watch(
        "delete-impact",
        {
          key: `venue-service:station-delete-impact:${action.stationId}`,
          dependencies: QUERY_DEPENDENCIES["station-delete-impact"].map((type) => ({ type })),
          read: () => {
            const api = initial ? this.api : (this.api.background ?? this.api);
            initial = false;
            return this.stationAction?.routesChecked
              ? api.getStationDeleteImpact(action.stationId, false)
              : api.getStationDeleteImpact(action.stationId);
          },
        },
        (impact) => {
          if (!this.isConnected || identity !== this.#stationActionIdentity || !this.stationAction)
            return;
          if (impact.target.id !== action.stationId) throw new Error("Unexpected station");
          const routes = this.stationAction.impact?.routes ?? impact.routes;
          this.stationAction = {
            ...this.stationAction,
            impact: routes === undefined ? impact : { ...impact, routes },
            routesChecked: this.stationAction.routesChecked || impact.refusals.length === 0,
            loading: false,
            readError: "",
          };
        },
      )
      .catch(() => undefined);
  }
  async #followDeleteLink(event: MouseEvent) {
    if (leftToBrowser(event)) return;
    const url = new URL((event.currentTarget as HTMLAnchorElement).href);
    const guard = navigationGuardFor(window);
    const defaultCell = url.pathname === DEFAULT_CELL_PATH;
    if (!guard && !defaultCell) return;
    event.preventDefault();
    const identity = this.#stationActionIdentity;
    if (guard && (await guard.write(url)) !== "proceeded") return;
    if (!this.isConnected || identity !== this.#stationActionIdentity) return;
    this.#closeStationAction();
    if (defaultCell) {
      if (!guard)
        this.#url.write({
          dashboard: "prep-stations",
          view: "routing",
          station: null,
          cell: "default",
        });
      this.#addressCell = this.#linkedCell = "default";
      this.tab = "routing";
      this.requestUpdate();
    }
  }
  async #deleteStation(id: string, identity: object | undefined) {
    const action = this.stationAction;
    if (
      !this.isConnected ||
      identity !== this.#stationActionIdentity ||
      !action ||
      action.stationId !== id ||
      action.busy ||
      action.loading ||
      action.readError ||
      !action.impact ||
      action.impact.target.id !== id ||
      action.impact.refusals.length
    )
      return;
    this.stationAction = { ...action, busy: true, actionError: "" };
    try {
      await this.api.deleteStation(id);
    } catch (error) {
      if (!this.isConnected || identity !== this.#stationActionIdentity || !this.stationAction)
        return;
      if (codeOf(error) === "station.not_found") {
        this.#stationGone(id);
        this.stationFailure = t("prep.station_link_unavailable");
        void this.#load({ coverage: true });
      } else {
        this.stationAction = {
          ...this.stationAction,
          busy: false,
          actionError: stationDeleteError(error),
        };
        if (
          ["station.is_default", "station.screen_in_use", "station.work_in_progress"].includes(
            codeOf(error),
          )
        )
          this.#readStationImpact(identity);
      }
      return;
    }
    if (!this.isConnected || identity !== this.#stationActionIdentity) return;
    this.#stationGone(id);
    await this.#load({ coverage: true });
  }
  #sentenceLookups:
    | {
        model: RoutingModel;
        locale: string;
        rules: RoutingSelectionRules;
        lines: ReturnType<typeof cellPeriodLines>;
      }
    | undefined;
  /** "Drinks, Terrace: this changes Bar to Kitchen (Lunch: Bar)." — the cell before and after. */
  #cellSentence(change: RoutingChange): string {
    const model = this.view!.routing;
    if (change.kind === "default") {
      return format("routing.preview_change", {
        row: t("routing.all_categories"),
        zone: t("routing.every_zone"),
        from:
          model.defaultStationId === null
            ? t("routing.no_station")
            : this.#stationName(model.defaultStationId),
        to: this.#targetName(change.target),
      });
    }
    const locale = currentLocale();
    if (this.#sentenceLookups?.model !== model || this.#sentenceLookups.locale !== locale) {
      const lookups = routingLookups(model);
      this.#sentenceLookups = {
        model,
        locale,
        rules: lookups.rules,
        lines: cellPeriodLines(model, (target) => this.#targetName(target), lookups),
      };
    }
    const { rules, lines } = this.#sentenceLookups;
    const { row, zoneId } = change.address;
    const product =
      row.kind === "product" ? model.products.find((p) => p.id === row.productId) : undefined;
    const categoryId = product?.categoryId ?? null;
    const before = selectRoutingCell(rules, row, zoneId, categoryId).target;
    const after =
      change.target ?? selectRoutingCell(rules, row, zoneId, categoryId, { skipOwn: true }).target;
    const stored = model.cells.find((cell) => sameAddress(cell, change.address))?.periods ?? [];
    const value = (target: RouteTarget | null, { lines }: CellPeriodLines) => {
      const station = target === null ? t("routing.no_station") : this.#targetName(target);
      return lines.length === 0
        ? station
        : format("routing.preview_value_lines", {
            station,
            lines: lines.map((line) => line.text).join("; "),
          });
    };
    return format("routing.preview_change", {
      row: this.#rowName(row),
      zone:
        zoneId === null
          ? t("routing.every_zone")
          : (model.zones.find((zone) => zone.id === zoneId)?.name ?? zoneId),
      from: value(before, lines(row, zoneId)),
      to: value(
        after,
        lines(row, zoneId, { target: change.target, periods: change.periods ?? stored }),
      ),
    });
  }
  #rowName(row: RoutingChange["address"]["row"]): string {
    const model = this.view!.routing;
    return row.kind === "all"
      ? t("routing.all_categories")
      : row.kind === "no_category"
        ? t("routing.no_category")
        : row.kind === "category"
          ? (model.categories.find((c) => c.id === row.categoryId)?.name ?? row.categoryId)
          : (model.products.find((p) => p.id === row.productId)?.name ?? row.productId);
  }
  #periodNames(periodIds: readonly string[]): string {
    return previewPeriodNames(this.view!.routing.periods, periodIds);
  }
  #moveFrom(move: RoutingMove): string {
    return previewFrom(move, (target) => this.#targetName(target));
  }
  #moveTo(move: RoutingMove): string {
    return previewTo(move, (target) => this.#targetName(target));
  }
  /**
   * One sentence per zone, periods, from and to, counting products: a variant counts as its
   * product, and an extra once whatever dishes carry it.
   */
  #moveSummary(moves: readonly RoutingMove[], row: RoutingChange["address"]["row"]): string[] {
    const zoneOrder = new Map(this.view!.routing.zones.map((zone, index) => [zone.id, index]));
    const groups = new Map<
      string,
      { move: RoutingMove; periods: string | null; products: Set<string> }
    >();
    for (const move of moves) {
      const periods = move.periodIds ? this.#periodNames(move.periodIds) : null;
      const key = JSON.stringify([
        move.zoneId,
        move.periodIds ? [...move.periodIds].sort() : null,
        move.from,
        move.to,
        move.to === null && move.toNoReplacement,
      ]);
      const group = groups.get(key) ?? { move, periods, products: new Set<string>() };
      group.products.add(move.variantOf?.productId ?? move.productId);
      groups.set(key, group);
    }
    const zoneRank = ({ move }: { move: RoutingMove }) =>
      move.zoneId === null ? -1 : (zoneOrder.get(move.zoneId) ?? zoneOrder.size);
    return [...groups.values()]
      .sort(
        (a, b) =>
          zoneRank(a) - zoneRank(b) ||
          Number(a.periods !== null) - Number(b.periods !== null) ||
          this.#moveFrom(a.move).localeCompare(this.#moveFrom(b.move)) ||
          this.#moveTo(a.move).localeCompare(this.#moveTo(b.move)),
      )
      .map(({ move, periods, products }) =>
        format(
          products.size === 1
            ? periods === null
              ? "prep.preview_group_one"
              : "prep.preview_group_one_during"
            : periods === null
              ? "prep.preview_group_many"
              : "prep.preview_group_many_during",
          {
            row: this.#rowName(row),
            zone: move.zoneName ?? t("routing.every_zone"),
            from: this.#moveFrom(move),
            to: this.#moveTo(move),
            count: String(products.size),
            periods: periods ?? "",
          },
        ),
      );
  }
  #previewDialog() {
    const pending = this.pending;
    if (!pending) return nothing;
    const unavailable = !this.#addressShown(pending.change.address);
    return html`<wt-modal
      size="compact"
      open
      .dismissible=${!this.busy}
      data-test="routing-preview"
      heading=${t("prep.preview_title")}
      @wt-close=${() => this.#cancelRouting()}
    >
      <p>${this.#cellSentence(pending.change)}</p>
      ${this.#moveSummary(pending.moves, pending.change.address.row).map(
        (sentence) => html`<p data-test="preview-group">${sentence}</p>`,
      )}
      <wt-disclosure heading=${t("prep.preview_show_products")}>
        ${routingPreviewTable({ moves: pending.moves, stations: [...this.view!.routing.stations, ...this.view!.stations], periods: this.view!.routing.periods })}
      </wt-disclosure>
      <wt-form-actions slot="footer" .error=${unavailable ? t("routing.target_unavailable") : ""}
        ><wt-button
          slot="cancel"
          variant="secondary"
          data-test="cancel-routing"
          ?disabled=${this.busy}
          @click=${() => this.#cancelRouting()}
          >${t("prep.cancel")}</wt-button
        ><wt-button
          data-test="confirm-routing"
          variant="primary"
          ?disabled=${this.busy || unavailable}
          @click=${() => void this.#holdNavigation(this.#confirmRouting())}
          >${t("prep.confirm")}</wt-button
        ></wt-form-actions
      >
    </wt-modal>`;
  }
  #stationActionDialog() {
    const action = this.stationAction;
    if (!action) return nothing;
    const identity = this.#stationActionIdentity;
    return keyed(
      identity,
      html`<wt-delete-dialog
        data-test="delete-station-dialog"
        .open=${true}
        .impact=${action.impact}
        .loading=${action.loading}
        .submitting=${action.busy}
        .readError=${action.readError}
        .readUnreachable=${action.readUnreachable === true}
        .actionError=${action.actionError}
        .copy=${stationDeleteCopy(
          action.impact?.target.name ?? this.#stationName(action.stationId),
          action.impact,
          (event) => void this.#followDeleteLink(event),
        )}
        @wt-delete-confirm=${(event: CustomEvent<{ id: string }>) => {
          event.stopPropagation();
          void this.#deleteStation(event.detail.id, identity);
        }}
        @wt-delete-retry=${(event: Event) => {
          event.stopPropagation();
          this.#readStationImpact(identity);
        }}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (identity === this.#stationActionIdentity && !this.stationAction?.busy)
            this.#closeStationAction();
        }}
      >
        ${
          action.impact?.routes?.moves.length && !action.impact.refusals.length
            ? html`<div slot="station-moves">${routingMoveList(action.impact.routes)}</div>`
            : nothing
        }
      </wt-delete-dialog>`,
    );
  }
  override render() {
    if (!this.isConnected) return nothing;
    const failed = this.#queries.failure("routing");
    const failure = failed && readFailure(failed.error, t("prep.load_error"), "");
    const coverage = this.#coverageQueries.failure("pass-coverage");
    const shared = failure?.unreachable && coverage && isUnreachableReadError(coverage.error);
    const retry = async () => {
      await Promise.all([this.#load({ retry: true }), shared && this.#loadPassCoverage()]);
    };
    const routingPanel = failure
      ? firstReadNotice(
          failure.unreachable ? "unreachable" : { failed: failure.message },
          readStateCopy(currentLocale()),
          retry,
          true,
        )
      : nothing;
    const panel = html`${coverage && !shared ? this.#passCoverageWarning() : nothing}${routingPanel}`;
    const source = this.view;
    const view = source && {
      ...source,
      stations: source.stations.filter((station) => station.active),
    };
    return html`<div class="toolbar">
        <h1>${t("prep.title")}</h1>
      </div>
      ${coverage ? nothing : this.#passCoverageWarning()}${
        view
          ? html`<wt-tabs
              label=${t("prep.title")}
              .value=${this.tab}
              .items=${PREP_TABS.map((key) => ({ key, label: t(`prep.tab.${key}`) }))}
              @wt-tab-change=${(event: CustomEvent<{ value: string }>) => {
                if (event.target !== event.currentTarget) return;
                const tab = PREP_TABS.find((tab) => tab === event.detail.value);
                if (!tab || tab === this.tab) return;
                (event.currentTarget as HTMLElementTagNameMap["wt-tabs"]).value = this.tab;
                const proceed = () => {
                  this.tab = tab;
                  this.#url.write({
                    dashboard: "prep-stations",
                    view: tab,
                    station: null,
                    cell: null,
                  });
                };
                if (this.pending) this.#leaveCell("navigation", proceed);
                else proceed();
              }}
            >
              ${
                this.tab !== "stations"
                  ? nothing
                  : html`<div slot="actions">
                      <wt-button
                        @click=${() => this.#openStation()}
                        data-test="new-station"
                        variant="primary"
                        >${t("prep.add_station")}</wt-button
                      >
                    </div>`
              }
              <div slot="stations">
                ${this.tab === "stations" ? panel : nothing}
                <prep-station-table
                  .stations=${view.stations}
                  .disabled=${this.busy}
                  .stationHref=${stationHref}
                  @station-edit=${(
                    event: CustomEvent<{ station: PrepStation; opener: HTMLElement }>,
                  ) => void this.#openSavedStation(event.detail.station, event.detail.opener)}
                  .actions=${Object.fromEntries(view.stations.map((station) => [station.id, this.#stationMenu(station)]))}
                  .outputs=${this.#stationOutputs(view)}
                  .statusNotes=${Object.fromEntries(
                    view.stations.map((station) => {
                      const status = this.#stationNote(station);
                      return [station.id, status === nothing ? "" : status];
                    }),
                  )}
                  >${this.#stationRefusals.render(
                    this.stationFailure,
                    t("venue.close_notice"),
                    "row-refusal",
                  )}</prep-station-table
                >
              </div>
              <div slot="routing">
                ${this.tab === "routing" ? panel : nothing}
                ${
                  view.routing.defaultStationId === null
                    ? html`<p data-test="default-repair">
                        ${t("routing.default_missing")}
                        ${view.routing.canMakeDefault ? t("routing.default_repair") : nothing}
                      </p>`
                    : nothing
                }
                <venue-routing-grid
                  .model=${view.routing}
                  .pending=${this.cellChoice}
                  .refusal=${this.cellRefusal}
                  @routing-cell-change=${(event: CustomEvent<RoutingCellChange>) =>
                    void this.#holdNavigation(this.#chooseCell(event.detail))}
                  @routing-draft-lost=${(event: CustomEvent<{ address: CellAddress }>) =>
                    this.#dropDraft(event.detail.address)}
                  @routing-cell-open=${(event: CustomEvent<{ address: CellAddress }>) =>
                    this.#cellOpened(event.detail.address)}
                  @routing-editor-close=${this.#closeCellAddress}
                  >${this.#routeRefusals.render(
                    this.routeFailure,
                    t("venue.close_notice"),
                    "row-refusal",
                  )}</venue-routing-grid
                >
              </div>
            </wt-tabs>`
          : html`${panel}${failure ? nothing : this.#firstRead.render()}`
      }${this.#previewDialog()}${this.#stationActionDialog()}${this.#stationEditor()}`;
  }
}
