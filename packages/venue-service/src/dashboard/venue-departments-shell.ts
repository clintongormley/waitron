import { RetryFocus } from "./retry-focus.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import {
  currentLocale,
  readFailure,
  panelReadFailure,
  type DashboardPanelRenderer,
} from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { cache } from "lit/directives/cache.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  decodePathSegment,
  DialogEntryHistory,
  navigationGuardFor,
  UrlStateController,
} from "@waitron/ui";
import type { VenueServiceApi, VenueServiceModel, VenueServiceView } from "./client.js";
import { t } from "./strings.js";
import { closeLinkedPainter } from "./opening-hours-paths.js";
import "./departments-list.js";
import "./department-page.js";
import {
  offeredDepartmentTabs,
  offersReceiptEditor,
  type DepartmentTab,
  type ReceiptEditorPanel,
} from "./department-settings.js";
import "./zone-edit-dialog.js";
import "./department-dialogs.js";
import type { DepartmentDialog } from "./department-dialogs.js";

type EditorTarget = { departmentId?: string; zoneId?: string };
type EditorOrigin = { kind: "department" | "zone"; id: string; row?: boolean };
const editorWords = ["view", "zone", "period", "rename"] as const;

type View =
  "settings" | "service" | "tables" | "transfers" | "zones" | "periods" | "floor-plans" | "receipt";
type EditorAddressChange = {
  period?: string | null;
  department?: string;
  view?: View | null;
  zone?: string | null;
};
const tabOf = (view: View | null): DepartmentTab | undefined =>
  view === "settings" || view === null
    ? "details"
    : view === "floor-plans" ||
        view === "periods" ||
        view === "service" ||
        view === "tables" ||
        view === "transfers" ||
        view === "receipt"
      ? view
      : undefined;

export function resolveDepartmentTab(
  url: UrlStateController,
  departments: readonly { active: boolean; id: string }[],
) {
  const view = url.read("view");
  if (
    url.read("dashboard") !== "venue-operations" ||
    url.read("department") ||
    (view !== "periods" && view !== "floor-plans")
  )
    return false;
  const active = departments.filter((row) => row.active);
  void url.write(
    active.length === 1
      ? { department: active[0]!.id }
      : { view: null, period: null, rename: null },
    true,
  );
  return true;
}

export function venueReadPanel(
  failure: { error: unknown } | null,
  retry: () => void,
  hours?: { error: unknown } | null,
  subject = t("venue.load_error"),
) {
  const panel = panelReadFailure(
    failure ? readFailure(failure.error, subject, "") : undefined,
    hours ? readFailure(hours.error, t("opening.load_error"), "") : undefined,
  );
  if (!panel) return nothing;
  return firstReadNotice(
    panel.unreachable ? "unreachable" : { failed: panel.message },
    readStateCopy(currentLocale()),
    retry,
    true,
  );
}

@customElement("venue-departments-shell")
export class VenueDepartmentsShell extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    ListRefusalActions.styles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      departments-list > [data-first-read-failed] {
        margin-bottom: var(--wt-space-3);
      }
      nav {
        margin-block-end: var(--wt-space-3);
        color: var(--wt-color-primary-text);
      }
      a {
        color: var(--wt-color-primary-text);
      }
      a:focus-visible {
        outline: var(--wt-focus-ring);
        outline-offset: var(--wt-focus-offset);
      }
    `,
  ];
  @property({ attribute: false }) renderPanel?: DashboardPanelRenderer;
  @property({ attribute: false }) api!: VenueServiceApi;
  @property({ attribute: false }) model!: VenueServiceView;
  @state() private departmentId = "";
  @state() private view: View = "settings";
  @state() private unknownView: string | null = null;
  @state() private zone = "";
  @state() private dialog?: DepartmentDialog;
  @state() private busy = false;
  @property({ attribute: false }) readFailure: { error: unknown } | null = null;
  @property({ attribute: false }) retry!: () => Promise<void>;
  @state() private loadError: { error: unknown } | null = null;
  @state() private hoursError: { error: unknown } | null = null;
  @state() private missing?: "department" | "zone";
  readonly #listRefusals = new ListRefusalActions(this, "departments-list", () => {
    this.missing = undefined;
  });
  readonly #publishSaved = (answer: VenueServiceModel): void => {
    this.model = { ...this.model, ...answer };
    this.dispatchEvent(
      new CustomEvent("model-change", {
        detail: { model: this.model },
        bubbles: true,
        composed: true,
      }),
    );
  };
  #generation = {};
  #refreshAgain = false;
  #refreshActive?: Promise<boolean>;
  #opener?: HTMLElement;
  #editorOrigin?: EditorOrigin;
  #detailsOrigin?: EditorOrigin;
  #refreshOnClose = false;
  #closeTraversal?: AbortController;
  constructor() {
    super();
    new RetryFocus(this, () => this.listHeading());
  }
  async listHeading() {
    await this.updateComplete;
    const page = this.renderRoot.querySelector("department-page");
    if (page) {
      await page.updateComplete;
      return page.shadowRoot?.querySelector("h1");
    }
    const list = this.renderRoot.querySelector("departments-list");
    await list?.updateComplete;
    return list?.shadowRoot?.querySelector("h2");
  }
  override disconnectedCallback() {
    this.#generation = {};
    this.#refreshAgain = false;
    this.#refreshActive = undefined;
    this.#refreshOnClose = false;
    this.#closeTraversal?.abort();
    this.#closeTraversal = undefined;
    this.#editorOrigin = undefined;
    this.#detailsOrigin = undefined;
    this.busy = false;
    super.disconnectedCallback();
  }
  protected override willUpdate(changed: PropertyValues) {
    if (changed.has("model")) this.loadError = null;
    this.#offer = this.#offerFor(this.#openDepartment());
    if (this.#targetChanged(changed)) {
      this.missing = !this.#offer
        ? "department"
        : this.view === "zones" && this.zone && !this.#openZoneModel()
          ? "zone"
          : undefined;
    }
  }
  #targetChanged(changed: PropertyValues) {
    return (
      this.model &&
      this.departmentId &&
      (changed.has("model") ||
        changed.has("departmentId") ||
        changed.has("view") ||
        changed.has("zone"))
    );
  }
  protected override updated(changed: PropertyValues) {
    this.setAttribute("aria-busy", String(this.busy));
    if ((this.missing || (this.view === "zones" && !this.zone)) && this.#targetChanged(changed)) {
      const { departmentId, view, zone } = this;
      queueMicrotask(() => {
        if (
          this.isConnected &&
          this.departmentId === departmentId &&
          this.view === view &&
          this.zone === zone
        )
          void this.#closeEditor();
      });
      return;
    }
    const tab = tabOf(this.view);
    if (
      !this.#replacingTab &&
      tab &&
      this.#offer &&
      (this.unknownView !== null || !this.#offer.tabs.includes(tab))
    ) {
      this.#replacingTab = true;
      void this.#navigate({ view: null }, true).finally(() => (this.#replacingTab = false));
    }
  }
  #replacingTab = false;
  /** The open department's receipt editor and offered tabs, as of the latest update. */
  #offer?: { receiptEditor: ReceiptEditorPanel; tabs: DepartmentTab[] };
  #offerFor(department?: { id: string; name: string }) {
    if (!department) return undefined;
    const receiptEditor = this.renderPanel?.("department-receipt", {
      id: department.id,
      name: department.name,
    });
    return {
      receiptEditor,
      tabs: offeredDepartmentTabs(this.model, department.id, offersReceiptEditor(receiptEditor)),
    };
  }
  #openDepartment() {
    return this.model?.departments.find((row) => row.id === this.departmentId && row.active);
  }
  #openZoneModel() {
    return this.model?.zones.find(
      (row) =>
        row.id === this.zone &&
        row.departmentId === this.departmentId &&
        row.active !== false &&
        this.model.floorZones.find((floor) => floor.id === row.id)?.active !== false,
    );
  }
  /** `[]` lets an address write move between the open department's offered tabs without asking. */
  navigationScopes(destination: URL): readonly object[] | undefined {
    const current = new URL(navigationGuardFor(window)?.href ?? location.href);
    const tab = tabOf(this.view);
    if (
      destination.origin !== current.origin ||
      destination.search !== current.search ||
      destination.hash !== current.hash ||
      !tab ||
      !this.#openDepartment()
    )
      return undefined;
    const parts = destination.pathname.split("/");
    if (parts[1] !== "venue-operations") return undefined;
    const pairs = new Map<string, string>();
    for (let i = 2; i < parts.length; i += 2) {
      if (parts[i + 1] === undefined || pairs.has(parts[i]!)) return undefined;
      try {
        pairs.set(parts[i]!, decodePathSegment(parts[i + 1]!));
      } catch {
        return undefined;
      }
    }
    const view = pairs.get("view") ?? null;
    pairs.delete("view");
    const next = tabOf(view as View | null);
    const period = pairs.get("period") ?? null;
    if (next === "floor-plans") pairs.delete("rename");
    if (next === "periods") pairs.delete("period");
    if (!(
      pairs.size === 1 &&
      pairs.get("department") === this.departmentId &&
      next &&
      this.#offer?.tabs.includes(next)
    ))
      return undefined;
    const settings = this.shadowRoot
      ?.querySelector("department-page")
      ?.shadowRoot?.querySelector("department-settings");
    const floor = settings?.shadowRoot?.querySelector("dashboard-floor-plans-screen");
    if (floor && floor.shadowRoot?.querySelector("dashboard-floor-plan-set-dialog")) return [floor];
    const list = settings?.periods;
    return next === "periods" && list && list.openPeriod !== period ? [list] : [];
  }
  #current(generation: object) {
    return this.isConnected && this.#generation === generation;
  }
  #openDialog(
    event: CustomEvent<{ departmentId?: string; zoneId?: string; opener?: HTMLElement }>,
  ) {
    event.stopPropagation();
    if (this.busy || this.dialog || !this.model) return;
    const kind = event.type as DepartmentDialog["kind"];
    let dialog: DepartmentDialog;
    if (kind === "add-department") dialog = { kind };
    else if (kind === "add-zone") {
      const department = this.model.departments.find(
        (row) => row.id === (event.detail.departmentId ?? this.departmentId),
      );
      if (!department?.active) return;
      dialog = { kind, departmentId: department.id };
    } else if (kind === "delete-department") {
      const row = this.model.departments.find((row) => row.id === event.detail.departmentId);
      if (!row || row.active === false) return;
      dialog = { kind, row };
    } else {
      const row = this.model.floorZones.find((row) => row.id === event.detail.zoneId);
      if (!row || row.active === false) return;
      dialog = { kind, row };
    }
    const list =
      event
        .composedPath()
        .find(
          (node): node is HTMLElementTagNameMap["departments-list"] =>
            node instanceof HTMLElement && node.localName === "departments-list",
        ) ?? this.shadowRoot?.querySelector("departments-list");
    const table = list?.shadowRoot?.querySelector("wt-data-table");
    if (kind === "add-department")
      this.#opener =
        list?.shadowRoot?.querySelector<HTMLElement>("[data-test=add-department]") ?? undefined;
    else if (kind === "add-zone")
      this.#opener =
        list?.shadowRoot?.querySelector<HTMLElement>(
          `[data-test="add-zone-${CSS.escape(event.detail.departmentId ?? this.departmentId)}"]`,
        ) ?? undefined;
    else if (kind === "add-to-department")
      this.#opener =
        list?.shadowRoot?.querySelector<HTMLElement>(
          `[data-test="add-zone-to-department-${CSS.escape(event.detail.zoneId!)}"]`,
        ) ?? undefined;
    else {
      const key = kind;
      const action = kind.endsWith("department")
        ? table?.shadowRoot?.querySelector<HTMLElement>(
            `[data-test="${key}-${CSS.escape(event.detail.departmentId!)}"]`,
          )
        : table?.shadowRoot?.querySelector<HTMLElement>(
            `[data-test="${kind}-${CSS.escape(event.detail.zoneId!)}"]`,
          );
      this.#opener =
        event.detail.opener ??
        action?.closest("wt-row-actions")?.shadowRoot?.querySelector<HTMLButtonElement>("button") ??
        undefined;
    }
    if (kind === "add-department" || kind === "add-zone") this.missing = undefined;
    this.dialog = dialog;
  }
  async #closeDialog() {
    const opener = this.#opener;
    const dialog = this.dialog;
    this.dialog = undefined;
    this.#opener = undefined;
    await this.updateComplete;
    await this.#returnFocus(opener, dialog);
  }
  async #returnFocus(opener?: HTMLElement, dialog?: DepartmentDialog) {
    const path = location.pathname;
    const generation = this.#generation;
    const list = this.shadowRoot?.querySelector("departments-list");
    await list?.updateComplete;
    if (!this.#current(generation) || this.busy || this.dialog || location.pathname !== path)
      return;
    const root = opener?.getRootNode();
    const zoneId = root instanceof ShadowRoot ? root.host.getAttribute("data-zone-id") : null;
    const sameRow = zoneId === null || (dialog && "row" in dialog && zoneId === dialog.row.id);
    const target =
      opener?.isConnected && sameRow
        ? opener
        : (list?.shadowRoot?.querySelector<HTMLElement>("[data-test=add-department]") ??
          this.shadowRoot?.querySelector<HTMLElement>("nav a"));
    target?.focus();
  }
  async #refresh(generation: object): Promise<boolean> {
    if (this.#refreshActive) {
      this.#refreshAgain = true;
      return this.#refreshActive;
    }
    const run = async () => {
      let success: boolean;
      do {
        this.#refreshAgain = false;
        success = await this.#readRefresh(generation);
      } while (this.#refreshAgain && this.#current(generation));
      return success;
    };
    const pending = run();
    this.#refreshActive = pending;
    try {
      return await pending;
    } finally {
      if (this.#refreshActive === pending) this.#refreshActive = undefined;
    }
  }
  async #readRefresh(generation: object) {
    const snapshot = this.model;
    try {
      const model = await (this.api.background ?? this.api).load();
      if (!this.#current(generation)) return false;
      if (this.model === snapshot) {
        this.model = model;
        this.dispatchEvent(
          new CustomEvent("model-change", { detail: { model }, bubbles: true, composed: true }),
        );
      }
      this.loadError = null;
      return true;
    } catch (error) {
      if (this.#current(generation) && this.model === snapshot) this.loadError = { error };
      return false;
    }
  }
  async #gone(event: Event) {
    event.stopPropagation();
    if (this.busy) return;
    const generation = this.#generation;
    this.busy = true;
    await this.#closeDialog();
    await this.#refresh(generation);
    if (this.#current(generation)) this.busy = false;
  }
  #written(event: Event) {
    event.stopPropagation();
    return this.#refreshAfterWrite();
  }
  async #refreshAfterWrite() {
    if (this.busy) {
      this.#refreshAgain = true;
      await this.#refreshActive;
      return;
    }
    const generation = this.#generation;
    this.busy = true;
    await this.#refresh(generation);
    if (this.#current(generation)) this.busy = false;
  }
  async #saved(event: CustomEvent<{ departmentId?: string; zoneId?: string }>) {
    event.stopPropagation();
    if (this.busy) return;
    const generation = this.#generation;
    const dialog = this.dialog;
    const opener = this.#opener;
    const path = location.pathname;
    let focusPath = path;
    this.busy = true;
    await this.#closeDialog();
    const refreshed = await this.#refresh(generation);
    if (refreshed && this.#current(generation) && location.pathname === path) {
      if (dialog?.kind === "add-department" && event.detail.departmentId) {
        await this.#navigate({ department: event.detail.departmentId, view: null, zone: null });
        focusPath = location.pathname;
      } else if (event.detail.zoneId && this.departmentId && this.view === "zones") {
        const zone = this.model.zones.find(
          (row) => row.id === event.detail.zoneId && row.departmentId === this.departmentId,
        );
        const selected =
          zone?.id ?? this.model.zones.find((row) => row.departmentId === this.departmentId)?.id;
        await this.#navigate({ view: "zones", zone: selected ?? null }, true);
        focusPath = location.pathname;
      }
    }
    if (this.#current(generation)) {
      this.busy = false;
      await this.updateComplete;
      if (!this.#current(generation) || location.pathname !== focusPath) return;
      if (dialog?.kind === "add-department" && event.detail.departmentId === this.departmentId)
        await this.#focusDepartment(this.departmentId);
      else if (dialog?.kind === "delete-zone" && this.departmentId)
        await this.#restoreFocus(undefined, false, this.departmentId);
      else await this.#returnFocus(opener, dialog);
    }
  }
  readonly #url = new UrlStateController(this, () => this.#restore(), {
    basePath: "",
    primary: "dashboard",
    children: {
      "venue-operations": {
        department: "department",
        view: "view",
        zone: "zone",
        period: "period",
        rename: "rename",
      },
    },
  });
  readonly #history = new DialogEntryHistory(this.#url, "department");
  #restore() {
    if (this.#url.read("dashboard") !== "venue-operations") return;
    const previous = this.departmentId;
    const previousZone = this.zone;
    const fromDetails = this.view === "settings";
    this.departmentId = this.#url.read("department") ?? "";
    const view = this.#url.read("view");
    this.view =
      view === "zones" ||
      view === "receipt" ||
      view === "service" ||
      view === "floor-plans" ||
      view === "periods" ||
      view === "tables" ||
      view === "transfers"
        ? view
        : "settings";
    this.unknownView = this.view === "settings" ? view : null;
    this.zone = this.#url.read("zone") ?? "";
    if (fromDetails && this.departmentId === previous && this.view === "zones" && this.zone)
      this.#detailsOrigin = { kind: "zone", id: this.zone, row: true };
    else if (this.#detailsOrigin && previousZone !== this.zone) {
      const origin = this.#detailsOrigin;
      this.#detailsOrigin = undefined;
      if (this.departmentId === previous && this.view === "settings") {
        void this.#restoreFocus(origin, this.#refreshOnClose, previous);
        this.#refreshOnClose = false;
      }
    }
    if (this.departmentId) {
      if (this.departmentId !== previous) this.#editorOrigin = undefined;
    } else {
      if (
        !resolveDepartmentTab(this.#url, this.model.departments) &&
        (this.#url.read("view") || this.#url.read("zone"))
      )
        void this.#url.write({ view: null, zone: null, period: null, rename: null }, true);
      if (previous) {
        const origin = this.#editorOrigin;
        const refresh = this.#refreshOnClose;
        this.#editorOrigin = undefined;
        this.#refreshOnClose = false;
        void this.#restoreFocus(origin, refresh);
      }
    }
  }
  async #navigate(changes: EditorAddressChange, replace = false) {
    const id = changes.department ?? this.departmentId;
    if (id)
      await this.#history.writeStep(
        id,
        { period: null, rename: null, ...changes },
        { start: !this.departmentId, replace },
      );
    else await this.#url.write(changes, replace);
    if (this.isConnected) this.#restore();
  }
  async #open(event: CustomEvent<{ departmentId: string; opener?: HTMLElement }>) {
    event.stopPropagation();
    const generation = this.#generation;
    const { departmentId: id, opener } = event.detail;
    if (!this.model?.departments.some((row) => row.id === id && row.active)) return;
    await this.#navigate({ department: id, view: null, zone: null });
    if (this.#current(generation) && this.departmentId === id && tabOf(this.view)) {
      this.#editorOrigin = { kind: "department", id, row: !!opener };
      await this.#focusDepartment(id);
    }
  }
  async #focusDepartment(id: string) {
    const heading = await this.listHeading();
    if (heading && this.departmentId === id) focusAsHeading(heading);
  }
  async #openZone(event: CustomEvent<{ zoneId: string; opener?: HTMLElement }>) {
    event.stopPropagation();
    const zone = this.model.zones.find(
      (row) => row.id === event.detail.zoneId && row.active !== false,
    );
    if (!zone) return;
    const generation = this.#generation;
    const fromDetails = this.departmentId === zone.departmentId && this.view === "settings";
    await this.#navigate({ department: zone.departmentId, view: "zones", zone: zone.id });
    if (!this.#current(generation) || this.zone !== zone.id || this.view !== "zones") return;
    if (event.type === "edit-zone") {
      const origin = { kind: "zone" as const, id: zone.id, row: !!event.detail.opener };
      if (fromDetails) this.#detailsOrigin = origin;
      else this.#editorOrigin = origin;
    }
  }
  async #openDescription(event: CustomEvent<{ departmentId: string }>) {
    this.#listRefusals.clear();
    event.stopPropagation();
    const generation = this.#generation;
    const id = event.detail.departmentId;
    await this.#navigate({ department: id, view: null, zone: null });
    if (!this.#current(generation) || this.departmentId !== id || tabOf(this.view) !== "details")
      return;
    this.#editorOrigin = { kind: "department", id };
    await this.updateComplete;
    await this.shadowRoot?.querySelector("department-page")?.focusDescription();
  }
  async #tabChange(event: CustomEvent<{ tab: DepartmentTab; replace: boolean }>) {
    event.stopPropagation();
    if (!tabOf(this.view) || !this.#openDepartment()) return;
    const form = event.composedPath()[0] as HTMLElementTagNameMap["department-settings"];
    await this.#navigate(
      {
        view: event.detail.tab === "details" ? null : event.detail.tab,
        zone: null,
        period: event.detail.tab === "periods" ? (form.periods?.openPeriod ?? null) : null,
      },
      event.detail.replace,
    );
    const tab = tabOf(this.view);
    if (this.isConnected && tab && form.tab !== tab) form.tab = tab;
  }
  #editorClosed(event: CustomEvent<EditorTarget>, saved = false) {
    event.stopPropagation();
    if (
      (event.detail.zoneId && event.detail.zoneId !== this.zone) ||
      (event.detail.departmentId && event.detail.departmentId !== this.departmentId)
    )
      return;
    if (event.type === "gone") this.missing = event.detail.zoneId ? "zone" : "department";
    if (saved) this.#refreshOnClose = true;
    void this.#closeEditor(event.type !== "gone");
  }
  async #closeEditor(toOpener = false) {
    if (this.#closeTraversal) return;
    if (toOpener && this.#detailsOrigin) {
      this.#awaitBack();
      history.back();
      return;
    }
    if (this.#history.owns(this.departmentId)) {
      this.#awaitBack();
      await this.#history.close(this.departmentId, editorWords);
    } else if (toOpener && this.#closeToOpener()) return;
    else if (this.#url.read("department") === this.departmentId)
      await this.#url.write(
        { department: null, view: null, zone: null, period: null, rename: null },
        true,
        ["back"],
      );
    if (this.isConnected && !navigationGuardFor(window)) this.#restore();
  }
  #awaitBack() {
    const traversal = new AbortController();
    this.#closeTraversal = traversal;
    // The address stays on the editor until Back arrives, so a live removal can ask to close again.
    window.addEventListener("popstate", () => (this.#closeTraversal = undefined), {
      once: true,
      signal: traversal.signal,
    });
  }
  /** Leaves an editor opened by a link for the page its address names as the way back. */
  #closeToOpener() {
    const guard = navigationGuardFor(window);
    let replaced = false;
    const closed = closeLinkedPainter(new URL(guard?.href ?? location.href), (opener) => {
      replaced = true;
      if (guard) void guard.write(opener, true);
      else history.replaceState(history.state, "", opener);
    });
    if (closed && !replaced) this.#awaitBack();
    return closed;
  }
  async #restoreFocus(origin: EditorOrigin | undefined, refresh: boolean, departmentId = "") {
    const generation = this.#generation;
    const href = navigationGuardFor(window)?.href ?? location.href;
    const atDestination = () =>
      this.#current(generation) &&
      this.departmentId === departmentId &&
      (navigationGuardFor(window)?.href ?? location.href) === href;
    await this.updateComplete;
    if (!atDestination()) return;
    if (refresh) await this.#refreshAfterWrite();
    const editor = this.shadowRoot?.querySelector("department-page");
    await editor?.updateComplete;
    const form = editor?.shadowRoot?.querySelector("department-settings");
    await form?.updateComplete;
    if (departmentId && atDestination() && !this.busy) {
      form?.shadowRoot
        ?.querySelector("department-zone-rows")
        ?.shadowRoot?.querySelector<HTMLElement>("[data-test=add-zone]")
        ?.focus();
      return;
    }
    const list = this.shadowRoot?.querySelector("departments-list");
    await list?.updateComplete;
    const table = list?.shadowRoot?.querySelector("wt-data-table");
    await table?.updateComplete;
    if (!atDestination() || this.busy) return;
    const row = origin
      ? table?.shadowRoot?.querySelector(
          `[data-row-key="${CSS.escape(`${origin.kind}:${origin.id}`)}"]`,
        )
      : undefined;
    const menu =
      origin && !origin.row
        ? row
            ?.querySelector(
              `[data-test="${origin.kind === "department" ? "open-department" : "edit-zone"}-${CSS.escape(origin.id)}"]`,
            )
            ?.closest("wt-row-actions")
        : undefined;
    await menu?.updateComplete;
    if (!atDestination() || this.busy) return;
    (
      (origin?.row
        ? row?.querySelector<HTMLElement>(".row-activate")
        : menu?.shadowRoot?.querySelector<HTMLButtonElement>("button")) ??
      list?.shadowRoot?.querySelector<HTMLElement>(
        departmentId ? "[data-test^=add-zone-]" : "[data-test=add-department]",
      )
    )?.focus();
  }
  #editorSaved(event: CustomEvent<EditorTarget>) {
    this.#editorClosed(event, true);
  }
  #content(): unknown {
    if (!this.model) return nothing;
    const department = this.#openDepartment();
    const zone = this.#openZoneModel();
    const onPage = department && this.view !== "zones";
    const failure = this.loadError ?? this.readFailure;
    const hours = onPage ? null : this.hoursError;
    const notice = venueReadPanel(
      failure,
      () => {
        if (hours) this.api.openingHours.rereadWatches();
        if (failure) {
          if (onPage) {
            this.api.openingHours.rereadWatches();
            this.api.rereadFloorPlanSets();
          }
          void this.retry();
        }
      },
      hours,
    );
    // Detach the list while editing, retaining the sorted rows and their focus targets.
    const list = onPage
      ? nothing
      : html`<departments-list
          .api=${this.api}
          .hoursFailure=${(failure: { error: unknown } | null) => {
            this.hoursError = failure;
          }}
          .model=${this.model}
          .receiptAvailable=${(row: { id: string; name: string }) => offersReceiptEditor(this.renderPanel?.("department-receipt", row))}
          @open-department=${this.#open}
          @edit-description=${this.#openDescription}
        >
          ${notice}
          ${this.#listRefusals.render(
            this.missing
              ? t(
                  this.missing === "department"
                    ? "venue.department_link_unavailable"
                    : "venue.zone_not_found",
                )
              : null,
            t("venue.close_notice"),
            "row-refusal",
          )}
        </departments-list>`;
    return html` ${cache(list)}${onPage ? notice : nothing}
    ${
      department
        ? this.view === "zones"
          ? zone
            ? keyed(
                zone.id,
                html`<zone-edit-dialog
                  .api=${this.api}
                  .model=${this.model}
                  .zoneId=${zone.id}
                  .refreshing=${this.busy}
                  @closed=${this.#editorClosed}
                  @gone=${this.#editorClosed}
                  @saved=${this.#editorSaved}
                  @written=${this.#written}
                ></zone-edit-dialog>`,
              )
            : nothing
          : keyed(
              department.id,
              html`<department-page
                .pageReadFailed=${!!failure}
                data-own-click
                .api=${this.api}
                .publishSaved=${this.#publishSaved}
                .model=${this.model}
                .departmentId=${department.id}
                .refreshing=${this.busy}
                .tab=${tabOf(this.view) ?? "details"}
                .receiptEditor=${this.#offer?.receiptEditor}
                @department-tab-change=${this.#tabChange}
                @closed=${this.#editorClosed}
                @gone=${this.#editorClosed}
                @saved=${this.#editorSaved}
                @written=${this.#written}
              ></department-page>`,
            )
        : nothing
    }`;
  }
  override render() {
    return html`<div
        @add-department=${this.#openDialog}
        @delete-department=${this.#openDialog}
        @add-zone=${this.#openDialog}
        @add-to-department=${this.#openDialog}
        @delete-zone=${this.#openDialog}
        @saved=${this.#saved}
        @edit-zone=${this.#openZone}
        @zone-change=${this.#openZone}
        ?inert=${this.busy}
      >
        ${this.#content()}
      </div>
      <department-dialogs
        .api=${this.api}
        .model=${this.model}
        .dialog=${this.dialog}
        .opener=${this.#opener ?? null}
        @gone=${this.#gone}
        .refreshing=${this.busy}
        @saved=${this.#saved}
        @written=${this.#written}
        @closed=${(event: Event) => {
          event.stopPropagation();
          void this.#closeDialog();
        }}
      ></department-dialogs>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "venue-departments-shell": VenueDepartmentsShell;
  }
}
