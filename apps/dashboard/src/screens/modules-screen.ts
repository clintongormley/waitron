import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  ListRefusalActions,
  rowActionTail,
  rowLinkChevron,
  baseStyles,
  pageTitleStyles,
  DialogEntryHistory,
  draftScopeFor,
  encodePathSegment,
  itemEditLink,
  navigationGuardFor,
  UrlStateController,
  type DataTableColumn,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-row-actions.js";
import "@waitron/ui/src/components/wt-placeholder.js";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import { firstReadNotice, firstReadNoticeBaseStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import "@waitron/ui/src/components/wt-toast.js";
import { CARD_PROVIDER_PANELS, MODULE_LABEL_KEYS } from "@waitron/dashboard-modules";
import {
  registerCatalogue,
  tableNoMatches,
  t as text,
  type CardProviderPanel,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { PaymentProviderRow, ReaderRow } from "../api/payments-api.js";
import type { ModuleRow } from "../api/servers-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { dashboardPath } from "../navigation.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { guideHref } from "../help-guide.js";
import { FirstListRead } from "../widgets/first-list-read.js";

export const CARD_PROVIDERS_PATH = "/modules/view/card-providers/state/all";
export const CARD_PROVIDERS_FROM_READERS_PATH = `${CARD_PROVIDERS_PATH}/return-to/card-readers`;

@customElement("dashboard-modules-screen")
export class ModulesScreen extends LitElement {
  static override styles = [
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
    baseStyles,
    pageTitleStyles,
    firstReadNoticeBaseStyles,
    css`
      :host {
        display: block;
      }
      h1 {
        margin: 0;
      }
      .toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
        margin-bottom: var(--wt-space-4);
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        margin-bottom: var(--wt-space-4);
      }
      .configuration {
        width: calc(var(--wt-tap-min) * 8);
        max-width: calc(90vw - var(--wt-space-5) * 2);
      }
      .error {
        color: var(--wt-color-danger);
      }
      wt-data-table::part(provider-configuration-loading) {
        block-size: var(--wt-font-size-sm);
        inline-size: calc(2 * var(--wt-space-6));
      }
      wt-data-table:not([phone-rows])::part(switch-reason) {
        color: var(--wt-color-text-muted);
        display: block;
        font-size: var(--wt-font-size-sm);
      }
      wt-data-table::part(disconnect-notice) {
        max-width: min(300px, calc(100vw - 4 * var(--wt-space-4)));
      }
      a {
        color: var(--wt-color-primary-text);
      }
    `,
  ];
  @property({ type: Boolean }) canManageProviders = false;
  @property({ type: Boolean }) canManageModules = false;
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) panels: readonly CardProviderPanel[] = CARD_PROVIDER_PANELS;
  @state() private menu?: ModuleRow[];
  @state() private providers?: PaymentProviderRow[];
  @state() private readers?: ReaderRow[];
  @state() private readersError: { error: unknown } | null = null;
  @state() private disconnectError = "";
  @state() private armedDisconnectId: string | null = null;
  @state() private refusedDisconnectId: string | null = null;
  @state() private menuError: { error: unknown } | null = null;
  @state() private providersError: { error: unknown } | null = null;
  readonly #providerRead = new FirstListRead(this, () => !this.providers && !this.providersError);
  @state() private category = "all";
  @state() private filter = "enabled";
  @state() private busy = false;
  @state() private editor?: ModuleRow;
  @state() private providerLinkUnavailable = false;
  readonly #savedLinkRefusal = new ListRefusalActions(
    this,
    'wt-data-table[viewKey="waitron.modules.table"]',
    () => {
      this.providerLinkUnavailable = false;
    },
  );
  @state() private switching?: ModuleRow;
  @state() private switchError = "";
  @state() private readerNames: string[] = [];
  #scope?: DraftScope<null>;
  #leave?: LeaveCoordinator;
  #opener?: HTMLElement;
  #closing?: { id: string; saved: boolean };
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  readonly #providerEntry = new DialogEntryHistory(this.#url, "provider");
  readonly #menuQuery = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.menuError = { error };
    },
  );
  readonly #providerQuery = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.providersError = { error };
    },
  );
  readonly #readerQuery = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.readersError = { error };
    },
  );
  override connectedCallback(): void {
    super.connectedCallback();
    for (const panel of this.panels) registerCatalogue(panel.strings);
    void this.#load();
  }
  override disconnectedCallback(): void {
    this.#scope?.dispose();
    super.disconnectedCallback();
  }
  async #load(): Promise<void> {
    this.armedDisconnectId = null;
    await Promise.all([
      this.#menuQuery.watch("listModules", [], (rows) => {
        this.menu = rows;
        this.menuError = null;
        this.#restoreAddress();
      }),
      this.#providerQuery.watch(
        "listPaymentProviders",
        [],
        (rows) => {
          this.providers = rows;
          this.providersError = null;
          if (
            !rows.some(
              (row) => row.providerId === this.armedDisconnectId && row.state === "connected",
            )
          )
            this.armedDisconnectId = null;
        },
        { passive: true },
      ),
      this.#readerQuery.watch(
        "listReaders",
        [],
        (rows) => {
          this.readers = rows;
          this.readersError = null;
        },
        { passive: true },
      ),
    ]).catch(() => undefined);
  }
  #onDisconnect(providerId: string): void {
    if (this.busy) return;
    this.refusedDisconnectId = null;
    if (this.readers?.some((reader) => reader.provider === providerId && reader.active)) {
      this.armedDisconnectId = null;
      this.refusedDisconnectId = providerId;
      return;
    }
    if (this.armedDisconnectId === providerId) {
      this.armedDisconnectId = null;
      void this.#disconnect(providerId);
    } else this.armedDisconnectId = providerId;
  }
  async #disconnect(providerId: string): Promise<void> {
    this.busy = true;
    this.disconnectError = "";
    try {
      try {
        await this.api.disconnectPaymentProvider(providerId);
      } catch (error) {
        if (codeOf(error) !== "payment.provider_in_use") throw error;
        this.refusedDisconnectId = providerId;
      }
      await this.#load();
    } catch (error) {
      this.disconnectError = codeOf(error);
    } finally {
      this.busy = false;
    }
  }
  #filters(category: string, filter: string): void {
    this.#savedLinkRefusal.clear();
    this.category = category;
    this.filter = filter;
    this.#url.write({ dashboard: "modules", view: category, state: filter });
  }
  #name(row: ModuleRow): string {
    const key =
      row.category === "card-provider"
        ? this.panels.find((panel) => panel.providerId === row.id)?.displayNameKey
        : MODULE_LABEL_KEYS[row.id];
    return key ? text(key) : row.id;
  }
  #providerHref(row: ModuleRow): string {
    const view = this.#url.read("view");
    const state = this.#url.read("state");
    return (
      `/modules/provider/${encodePathSegment(row.id)}` +
      (view === null ? "" : `/view/${encodePathSegment(view)}`) +
      (state === null ? "" : `/state/${encodePathSegment(state)}`)
    );
  }
  #openProvider(row: ModuleRow, opener: HTMLElement): void {
    this.#opener = opener;
    void this.#providerEntry.push(row.id);
    // The standalone screen writes synchronously; the dashboard restores accepted moves.
    if (!navigationGuardFor(window)) this.#restoreAddress();
  }
  #restoreAddress(): void {
    if (this.#url.read("dashboard") !== "modules") return;
    this.category = this.#url.read("view") === "card-providers" ? "card-providers" : "all";
    const state = this.#url.read("state");
    this.filter = state === "disabled" || state === "all" ? state : "enabled";
    const id = this.#url.read("provider");
    if (this.#closing) {
      if (id === this.#closing.id) return;
      const { saved } = this.#closing;
      this.#closing = undefined;
      if (saved && id === null) this.#afterSave();
    }
    if (this.editor && this.editor.id !== id) this.#clearEditor();
    if (id === null || this.editor || !this.menu || this.menuError) return;
    const provider = this.menu.find((row) => row.id === id && this.#hasPanel(row));
    if (provider) {
      this.providerLinkUnavailable = false;
      this.#configure(provider);
    } else {
      this.providerLinkUnavailable = true;
      void this.#url.write({ provider: null }, true);
    }
  }
  #configure(row: ModuleRow): void {
    const { coordinator, scope } = draftScopeFor(this, {
      id: this,
      current: () => null,
      snapshot: (value) => value,
      equal: () => true,
      restore() {},
    });
    this.#scope = scope;
    this.#leave = coordinator;
    this.editor = row;
  }
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#leave ||
    (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  #clearEditor(): void {
    this.editor = undefined;
    this.#scope?.dispose();
    this.#scope = undefined;
    const opener = this.#opener;
    this.#opener = undefined;
    void this.updateComplete.then(() => {
      if (!this.editor) opener?.focus();
    });
  }
  #saved(): void {
    this.renderRoot.querySelector<WtDialog>("wt-dialog")?.closeAfter("saved");
    this.#closed(true);
  }
  #closed(saved = false): void {
    const id = this.editor?.id;
    if (!id) return;
    this.#clearEditor();
    if (navigationGuardFor(window)?.hasPendingNavigation) return;
    if (this.#providerEntry.owns(id)) {
      this.#closing = { id, saved };
      this.#providerEntry.close(id);
    } else if (saved && this.#url.read("returnTo") === "card-readers") {
      void this.#returnToCardReaders();
    } else {
      void this.#providerEntry.close(id);
      if (saved) void this.#load();
    }
  }
  #afterSave(): void {
    if (this.#url.read("returnTo") === "card-readers") void this.#returnToCardReaders();
    else void this.#load();
  }
  async #returnToCardReaders(): Promise<void> {
    const guard = navigationGuardFor(window);
    if (guard) {
      // Leave the list behind so Back cannot reopen Configure or send someone to Card readers again.
      const url = new URL(guard.href);
      url.pathname = url.pathname.replace(/\/(?:provider|return-to)\/[^/]+/g, "");
      guard.rewrite(url);
    } else this.#url.write({ provider: null, returnTo: null }, true);
    const left = await this.#url.write({ dashboard: "payments", view: null, state: null });
    if (left !== undefined && left !== "proceeded") await this.#load();
  }
  async #switchProvider(): Promise<void> {
    const row = this.switching;
    if (!row || this.busy) return;
    this.busy = true;
    this.switchError = "";
    this.readerNames = [];
    try {
      const current = this.menu?.find(
        (entry) => entry.id === row.id && entry.category === row.category,
      );
      if (row.category === "module")
        await this.api.setModuleState(row.id, !row.enabled, current?.revision ?? row.revision ?? 0);
      else
        await this.api.setPaymentProviderState(
          row.id,
          !row.enabled,
          current?.revision ?? row.revision ?? 0,
        );
      if (row.category === "module") this.#filters(this.category, "all");
      this.switching = undefined;
      void this.#load();
    } catch (error) {
      this.switchError = codeOf(error);
      const names = (error as { params?: { readerNames?: unknown } } | null)?.params?.readerNames;
      this.readerNames = Array.isArray(names)
        ? names.filter((name): name is string => typeof name === "string")
        : [];
      if (this.switchError === "settings.out_of_date") await this.#load();
    } finally {
      this.busy = false;
    }
  }
  #configuration(row: ModuleRow): string {
    if (row.category === "module") return "";
    if (this.providersError) return text("modules.configuration_unavailable");
    if (this.providers === undefined) return "";
    return text(
      this.providers.find((provider) => provider.providerId === row.id)?.state === "connected"
        ? "modules.configured"
        : "modules.needs_setup",
    );
  }
  #stateLabel(row: ModuleRow): string {
    return text(row.enabled ? "modules.enabled" : "modules.disabled");
  }
  #restartPending(row: ModuleRow) {
    return row.applied !== undefined && row.applied !== row.enabled
      ? html`<span part="switch-reason">${text("modules.restart_pending")}</span>`
      : nothing;
  }
  #configurationCell(row: ModuleRow) {
    return row.category === "card-provider" && this.#providerRead.view !== "quiet"
      ? html`<wt-placeholder part="provider-configuration-loading"></wt-placeholder>`
      : this.#configuration(row);
  }
  #phoneRow(row: ModuleRow) {
    return {
      title: this.#name(row),
      end: this.#stateLabel(row),
      detail: phoneRowJoined([this.#restartPending(row), this.#configurationCell(row)], " · "),
    };
  }
  #columns(rows: readonly ModuleRow[]): DataTableColumn<ModuleRow>[] {
    return [
      {
        key: "name",
        label: text("modules.name"),
        cell: (row) => this.#name(row),
        searchValue: (row) => this.#name(row),
      },
      {
        key: "state",
        choosable: "shown",
        label: text("modules.state"),
        cell: (row) => html`${this.#stateLabel(row)}${this.#restartPending(row)}`,
      },
      {
        key: "configuration",
        choosable: "shown",
        label: text("modules.configuration"),
        cell: (row) => this.#configurationCell(row),
        searchValue: (row) => this.#configuration(row),
      },
      {
        key: "actions",
        label: t("staff.actions"),
        hideHeadingLabel: !rows.some((row) =>
          row.category === "module"
            ? this.canManageModules
            : this.#providerConnected(row) || this.#canSwitchProvider(row),
        ),
        pinned: "end",
        cell: (row) =>
          row.category === "module" && this.canManageModules
            ? html`<wt-row-actions label=${this.#name(row)}
                ><wt-button
                  icon=${row.enabled ? "menu-disable" : "menu-invite"}
                  data-test=${`switch-${row.id}`}
                  @click=${() => {
                    this.switching = row;
                    this.switchError = "";
                  }}
                  >${text(row.enabled ? "modules.turn_off" : "modules.turn_on")}</wt-button
                ></wt-row-actions
              >`
            : row.category === "card-provider"
              ? this.#providerActions(row)
              : nothing,
      },
    ];
  }
  #hasPanel(row: ModuleRow): boolean {
    return (
      row.category === "card-provider" && this.panels.some((panel) => panel.providerId === row.id)
    );
  }
  #providerConnected(row: ModuleRow): boolean {
    return (
      this.providers?.some(
        (provider) => provider.providerId === row.id && provider.state === "connected",
      ) ?? false
    );
  }
  #canSwitchProvider(row: ModuleRow): boolean {
    return (
      this.#hasPanel(row) &&
      this.canManageProviders &&
      this.menu?.find((module) => module.id === "payments" && module.category === "module")
        ?.enabled !== false
    );
  }
  #providerActions(row: ModuleRow) {
    const panel = this.#hasPanel(row);
    const connected = this.#providerConnected(row);
    if (!panel && !connected) return nothing;
    const canSwitch = this.#canSwitchProvider(row);
    if (panel && !canSwitch && !connected) return rowLinkChevron();
    const switchModule = canSwitch
      ? html`<wt-button
          icon=${row.enabled ? "menu-disable" : "menu-invite"}
          data-test=${`switch-${row.id}`}
          @click=${() => {
            this.switching = row;
            this.switchError = "";
            this.readerNames = [];
          }}
          >${text(row.enabled ? "modules.turn_off" : "modules.turn_on")}</wt-button
        >`
      : nothing;
    return html`<wt-row-actions
      label=${this.#name(row)}
      @click=${(event: Event) => {
        const menu = event.currentTarget as HTMLElement;
        if (
          event
            .composedPath()
            .some(
              (node) =>
                node instanceof HTMLElement &&
                node.matches('button[part~="trigger"]') &&
                node.getRootNode() === menu.shadowRoot,
            )
        )
          this.armedDisconnectId = null;
      }}
    >
      ${
        panel
          ? itemEditLink({
              test: `configure-${row.id}`,
              href: this.#providerHref(row),
              disabled: false,
              icon: "menu-settings",
              content: text("modules.configure"),
              open: (link) =>
                this.#openProvider(
                  row,
                  link.closest("wt-row-actions")?.shadowRoot?.querySelector("button") ?? link,
                ),
            })
          : nothing
      }
      ${row.enabled ? nothing : switchModule}
      ${rowActionTail(panel, [
        row.enabled ? switchModule : nothing,
        connected
          ? html`<wt-button
                icon="menu-disconnect"
                data-keep-open
                data-test=${`disconnect-${row.id}`}
                variant="danger"
                data-armed=${this.armedDisconnectId === row.id ? "true" : nothing}
                ?disabled=${this.busy}
                @click=${() => this.#onDisconnect(row.id)}
                >${t(this.armedDisconnectId === row.id ? "payments.disconnect_confirm" : "payments.disconnect")}</wt-button
              >
              <wt-toast
                part="disconnect-notice"
                data-test=${`disconnect-notice-${row.id}`}
                tone="error"
                .open=${this.refusedDisconnectId === row.id}
                .message=${codeMessage("payment.provider_in_use")}
                .closeLabel=${t("action.close")}
                @wt-close=${() => {
                  this.refusedDisconnectId = null;
                }}
              ></wt-toast>`
          : nothing,
      ])}
    </wt-row-actions>`;
  }
  override render() {
    const readError = this.menuError || this.providersError || this.readersError;
    const editor = this.editor;
    const panel =
      editor?.category === "card-provider"
        ? this.panels.find((panel) => panel.providerId === editor.id)
        : undefined;
    const rows = this.menu?.filter(
      (row) =>
        (this.category !== "card-providers" || row.category === "card-provider") &&
        (this.filter === "all" || row.enabled === (this.filter === "enabled")),
    );
    return html`
      <div class="toolbar">
        <h1>${text("nav.modules")}</h1>
        <wt-button data-test="add-module" @click=${() => this.#filters(this.category, "disabled")}
          >${text("modules.add")}</wt-button
        >
      </div>
      <div class="filters">
        <wt-combobox
          name="category"
          stable-width
          label=${text("modules.category")}
          .value=${this.category}
          .options=${[
            { value: "all", label: text("modules.all_categories") },
            { value: "card-providers", label: text("modules.providers") },
          ]}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#filters(event.detail.value, this.filter)}
        ></wt-combobox>
        <wt-combobox
          name="state"
          stable-width
          label=${text("modules.state")}
          .value=${this.filter}
          .options=${["enabled", "disabled", "all"].map((value) => ({ value, label: text(`modules.${value}`) }))}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#filters(this.category, event.detail.value)}
        ></wt-combobox>
      </div>
      ${this.disconnectError ? html`<p class="error" role="alert">${codeMessage(this.disconnectError)}</p>` : nothing}
      ${readError ? dashboardReadNotice(readError.error, () => this.#load()) : nothing}
      ${
        rows || !this.menuError
          ? html`<wt-data-table
              aria-label=${text("nav.modules")}
              viewKey="waitron.modules.table"
              customiseColumnsLabel=${t("table.customise_columns")}
              customiseLabel=${t("table.customise")}
              restoreColumnsLabel=${t("table.restore_columns")}
              doneLabel=${t("table.done")}
              moveColumnLabel=${t("table.move_column")}
              showColumnLabel=${t("table.show_column")}
              hideColumnLabel=${t("table.hide_column")}
              alwaysShownColumnLabel=${t("table.column_always_shown")}
              lastShownColumnLabel=${t("table.column_last_shown")}
              columnPositionLabel=${t("table.column_position")}
              searchable
              searchLabel=${text("modules.search")}
              .emptyMessage=${tableNoMatches()}
              noMatchesMessage=${tableNoMatches()}
              .rows=${rows ?? []}
              .loading=${rows === undefined}
              .loadingMessage=${text("modules.loading")}
              .columns=${this.#columns(rows ?? [])}
              .phoneRow=${(row: ModuleRow) => this.#phoneRow(row)}
              .rowKey=${(row: ModuleRow) => `${row.category}:${row.id}`}
              .rowClick=${(row: ModuleRow, opener: HTMLElement) => this.#openProvider(row, opener)}
              .rowHref=${(row: ModuleRow) => (this.#hasPanel(row) ? this.#providerHref(row) : null)}
              .rowActivation=${(row: ModuleRow) => (this.#hasPanel(row) ? "click" : "none")}
              .rowClickLabel=${(row: ModuleRow) => `${text("modules.configure")}: ${this.#name(row)}`}
              .wrapToFit=${true}
              >${this.#savedLinkRefusal.render(
                this.providerLinkUnavailable ? text("modules.provider_link_unavailable") : null,
                t("action.close"),
                "row-refusal",
              )}</wt-data-table
            >`
          : nothing
      }
      ${
        this.providers === undefined &&
        !this.providersError &&
        rows?.some((row) => row.category === "card-provider")
          ? firstReadNotice(
              this.#providerRead.view,
              readStateCopy(currentLocale()),
              undefined,
              true,
            )
          : nothing
      }
      <p><a href=${guideHref("modules.set-up")}>${text("modules.guide")}</a></p>
      ${
        this.switching
          ? html`<wt-dialog
              .open=${true}
              heading=${`${text(this.switching.enabled ? "modules.turn_off" : "modules.turn_on")}: ${this.#name(this.switching)}`}
              .dismissible=${!this.busy}
              @wt-close=${() => {
                this.switching = undefined;
              }}
            >
              <p>
                ${text(this.switching.category === "module" ? `modules.${this.switching.id === "workforce-es" ? "workforce_es" : this.switching.id}_explanation` : this.switching.enabled ? "modules.off_explanation" : "modules.on_explanation")}
              </p>
              ${
                this.switchError && this.switching.category === "card-provider"
                  ? html`<p class="error" role="alert" data-test="provider-state-error">
                      ${this.switchError === "payment.provider_in_use" ? text("modules.remove_readers") : codeMessage(this.switchError)}
                      ${this.readerNames.join(", ")}
                      ${this.switchError === "payment.provider_in_use" ? html`<a data-test="remove-readers" href="/payments">${text("modules.open_readers")}</a>` : nothing}
                    </p>`
                  : nothing
              }
              <wt-form-actions
                slot="footer"
                error=${this.switching.category === "module" && this.switchError ? codeMessage(this.switchError) : ""}
                ><wt-button
                  slot="cancel"
                  variant="secondary"
                  ?disabled=${this.busy}
                  @click=${() => {
                    this.switching = undefined;
                  }}
                  >${t("action.cancel")}</wt-button
                ><wt-button
                  variant="primary"
                  data-test="confirm-provider-state"
                  ?loading=${this.busy}
                  ?disabled=${this.busy}
                  @click=${() => void this.#switchProvider()}
                  >${text(this.switching.enabled ? "modules.turn_off" : "modules.turn_on")}</wt-button
                ></wt-form-actions
              >
            </wt-dialog>`
          : nothing
      }
      ${
        editor && panel
          ? html`<wt-dialog
              .open=${true}
              heading=${`${text("modules.configure")}: ${this.#name(editor)}`}
              .dismissible=${!this.busy}
              .beforeClose=${this.#beforeClose}
              @wt-close=${() => this.#closed()}
            >
              <div class="configuration">
                ${panel.renderConnectForm({
                  request: this.request,
                  onConnected: () => this.#saved(),
                  actions: {
                    saveLabel: t("action.save"),
                    cancelLabel: t("action.cancel"),
                    onCancel: () => {
                      void this.renderRoot
                        .querySelector<WtDialog>("wt-dialog")
                        ?.requestClose("cancel");
                    },
                    onBusy: (busy) => {
                      this.busy = busy;
                    },
                  },
                })}
              </div>
            </wt-dialog>`
          : nothing
      }
    `;
  }
}
