import { LitElement, css, html, nothing, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { tableNoMatches } from "@waitron/dashboard-kit";
import { subscribeLocalDay } from "@waitron/shared";
import {
  ChangeObserver,
  UrlStateController,
  ListRefusalActions,
  baseStyles,
  pageTitleStyles,
  type DataTableColumn,
  tableTextLinkStyles,
} from "@waitron/ui";
import {
  phoneRowLabelled,
  type PhoneRowSummary,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "@waitron/ui/src/components/wt-tabs.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { dashboardPath } from "../navigation.js";
import { fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { alertMessage, hasAlertMessage } from "../i18n/alerts.js";
import { DashboardQueries } from "../api/query-controller.js";
import type { DashboardApi } from "../api/client.js";
import type { AlertView } from "../api/servers-api.js";
import {
  alertButtons,
  alertButtonTemplates,
  areaLabel,
  filingCaseLink,
  type FilingCaseLink,
  formatAlertTime,
  markAlertHandled,
  openFilingCaseIds,
  renderAlertMessage,
  severityLabel,
  sourceBesideArea,
  unbrokenAlertTime,
  wholeTimesStyles,
} from "../widgets/alert-format.js";
import "../widgets/alert-row.js";

const VIEWS = ["open", "handled"] as const;
type View = (typeof VIEWS)[number];

/** Open and recently handled alerts. Not in the navigation: the banner bell opens it. */
@customElement("dashboard-alerts-screen")
export class AlertsScreen extends LitElement {
  static override styles = [
    baseStyles,
    ListRefusalActions.styles,
    dashboardReadNoticeStyles,
    pageTitleStyles,
    wholeTimesStyles,
    tableTextLinkStyles,
    css`
      :host {
        display: block;
        container-type: inline-size;
        --alerts-label-columns-width: max(
          3 * var(--wt-space-6) + var(--wt-space-4),
          12ch + 3 * var(--wt-space-3)
        );
        --alerts-side-columns-width: calc(
          4 * var(--wt-tap-min) + var(--alerts-label-columns-width)
        );
      }
      [data-first-read-failed] {
        margin-block-end: var(--wt-space-3);
      }
      .title {
        margin: 0 0 var(--wt-space-4);
        color: var(--wt-color-text);
      }
      wt-data-table::part(alert-message) {
        display: block;
        /* Reserve both sides of four cells and the scroll container's border. */
        max-inline-size: min(
          60ch,
          calc(
            60cqi - var(--alerts-label-columns-width) - 8 *
              var(--wt-table-cell-padding-inline, var(--wt-space-3)) - 2px
          )
        );
        overflow-wrap: anywhere;
      }
      [data-test="open-alerts-table"]::part(alert-message) {
        max-inline-size: 60ch;
      }
      wt-data-table::part(alert-actions) {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--wt-space-2);
        inline-size: max-content;
        max-inline-size: 40cqi;
      }
      /* At their own width up to their cap, so the alert's words are what narrows when the open
         table shrinks to its box. */
      wt-data-table::part(alert-area) {
        display: block;
        inline-size: max-content;
        min-inline-size: min-content;
        max-inline-size: max(8ch, calc(100cqi - 60ch - var(--alerts-side-columns-width)));
        overflow-wrap: normal;
      }
      wt-data-table::part(alert-since) {
        display: block;
        inline-size: max-content;
        min-inline-size: min-content;
        max-inline-size: max(5ch, calc(100cqi - 60ch - var(--alerts-side-columns-width)));
        overflow-wrap: normal;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) canOpen: (screen: string) => boolean = () => false;

  @state() private view: View = "open";
  @state() private open: AlertView[] = [];
  @state() private handled: AlertView[] = [];
  @state() private visible: boolean | null = null;
  @state() private openLoading = true;
  @state() private handledLoading = true;
  @state() private openError: { error: unknown } | null = null;
  @state() private handledError: { error: unknown } | null = null;
  @state() private actionError: string | null = null;
  @state() private busyKey: string | null = null;
  // One controller per list: a controller's error callback does not say which query failed.
  readonly #openQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.openError = { error };
      this.openLoading = false;
    },
  );
  readonly #handledQueries = new DashboardQueries(
    this,
    () => this.api,
    (error) => {
      this.handledError = { error };
      this.handledLoading = false;
    },
  );

  readonly #url = new UrlStateController(
    this,
    () => {
      if (this.#url.read("dashboard") !== "alerts") return;
      const view = this.#url.read("view");
      this.view = (VIEWS as readonly string[]).includes(view ?? "") ? (view as View) : "open";
      if (view !== this.view) this.#url.write({ view: this.view }, true);
    },
    dashboardPath,
  );

  constructor() {
    super();
    new ChangeObserver(this, subscribeLocalDay);
  }

  override connectedCallback(): void {
    super.connectedCallback();
    void this.#loadOpen();
    void this.#loadHandled();
  }

  #loadOpen(): Promise<void> {
    return this.#openQueries
      .watch("listAlerts", [], (response) => {
        this.visible = response.visible;
        this.open = response.alerts;
        this.openLoading = false;
        this.openError = null;
      })
      .catch(() => undefined);
  }

  #loadHandled(): Promise<void> {
    return this.#handledQueries
      .watch("listHandledAlerts", [], (response) => {
        this.handled = response.alerts;
        this.handledLoading = false;
        this.handledError = null;
      })
      .catch(() => undefined);
  }

  async #handle(key: string, incidentId: string): Promise<void> {
    this.busyKey = key;
    this.actionError = null;
    try {
      await markAlertHandled(this.api, incidentId);
    } catch (error) {
      this.actionError = codeOf(error);
    } finally {
      this.busyKey = null;
    }
  }

  #onRowHandle = (event: CustomEvent<{ incidentId: string; key: string }>): void => {
    event.stopPropagation();
    void this.#handle(event.detail.key, event.detail.incidentId);
  };

  #alertCell(alert: AlertView, caseLink: FilingCaseLink | undefined): TemplateResult {
    const from = sourceBesideArea(alert);
    return html`<span part="alert-message"
      >${renderAlertMessage(
        alert,
        caseLink,
        (href, label) => html`<a href=${href} part="table-text-link">${label}</a>`,
      )}${
        hasAlertMessage(alert.code) ? nothing : html`<br />${alert.code}`
      }<br />${severityLabel(alert.severity)}${from === "" ? nothing : html` · ${from}`}</span
    >`;
  }

  /** `handled` gives a handled alert's line, and leaves the row without buttons. */
  #phoneRow(handled?: (alert: AlertView) => TemplateResult): PhoneRowSummary<AlertView> {
    const openIds = openFilingCaseIds(this.open);
    return (alert) => ({
      title: html`<dashboard-alert-row
        .alert=${alert}
        .openIds=${openIds}
        .canOpen=${this.canOpen}
        .handled=${handled?.(alert) ?? null}
        ?busy=${this.busyKey === alert.key}
      ></dashboard-alert-row>`,
    });
  }

  #alertText(alert: AlertView, caseLink: FilingCaseLink | undefined): string {
    return [
      caseLink?.message === "alerts.single_filing_case"
        ? ""
        : alertMessage(alert.code, alert.params),
      caseLink === undefined ? "" : fill(caseLink.message, { case: t("alerts.filing_case") }),
      hasAlertMessage(alert.code) ? "" : alert.code,
      severityLabel(alert.severity),
      sourceBesideArea(alert),
    ].join(" ");
  }

  #alertColumn(): DataTableColumn<AlertView> {
    const openIds = openFilingCaseIds(this.open);
    return {
      key: "alert",
      label: t("alerts.col_alert"),
      cell: (a) => this.#alertCell(a, filingCaseLink(a, openIds, this.canOpen)),
      searchValue: (a) => this.#alertText(a, filingCaseLink(a, openIds, this.canOpen)),
    };
  }

  #areaColumn(alerts: AlertView[]): DataTableColumn<AlertView> {
    return {
      key: "area",
      label: t("alerts.col_area"),
      choosable: "shown",
      cell: (a) => html`<span part="alert-area">${areaLabel(a.area)}</span>`,
      searchValue: (a) => areaLabel(a.area),
      filter: {
        label: t("alerts.col_area"),
        allLabel: t("alerts.filter_area_all"),
        multiple: true,
        value: (a) => a.area,
        options: [...new Set(alerts.map((a) => a.area))].map((area) => ({
          value: area,
          label: areaLabel(area),
        })),
      },
    };
  }

  #openColumns(): DataTableColumn<AlertView>[] {
    return [
      this.#alertColumn(),
      this.#areaColumn(this.open),
      {
        key: "since",
        label: t("alerts.col_since"),
        choosable: "shown",
        cell: (a) =>
          a.since === null
            ? nothing
            : html`<time part="alert-since" datetime=${a.since}>${formatAlertTime(a.since)}</time>`,
      },
      {
        key: "buttons",
        label: t("alerts.col_actions"),
        pinned: "end",
        hiddenOnPhone: true,
        cell: (a) => {
          const buttons = alertButtons(a, this.canOpen);
          if (buttons.incidentId === null && buttons.screen === null && !buttons.diagnostics)
            return nothing;
          return html`<span part="alert-actions"
            >${alertButtonTemplates(a, buttons, this.busyKey === a.key)}</span
          >`;
        },
      },
    ];
  }

  #handledText(a: AlertView, time = formatAlertTime): string {
    const when = time(a.handledAt ?? null);
    return a.handledBy == null
      ? fill("alerts.handled_by_box", { time: when })
      : fill("alerts.handled_by", { time: when, person: a.handledBy });
  }

  #handledColumns(): DataTableColumn<AlertView>[] {
    return [
      this.#alertColumn(),
      this.#areaColumn(this.handled),
      {
        key: "handled",
        label: t("alerts.col_handled"),
        choosable: "shown",
        cell: (a) => this.#handledText(a),
        searchValue: (a) => this.#handledText(a),
      },
    ];
  }

  readonly #retry = () =>
    Promise.all([this.openError && this.#loadOpen(), this.handledError && this.#loadHandled()]);

  #readError(failure: { error: unknown } | null) {
    if (!failure) return undefined;
    return {
      ...dashboardReadError(failure.error, t("alerts.load_error")),
      retry: this.#retry,
    };
  }

  readonly #refusals = new ListRefusalActions(this, "[data-test=open-alerts-table]", () => {
    this.actionError = null;
  });

  override render(): TemplateResult {
    if (this.visible === false)
      return html`<h1 class="title">${t("alerts.title")}</h1>
        <p data-test="alerts-no-access">${t("alerts.no_access")}</p>`;
    return html`<h1 class="title">${t("alerts.title")}</h1>
      <wt-tabs
        label=${t("alerts.title")}
        .value=${this.view}
        .items=${[
          { key: "open", label: t("alerts.tab_open") },
          { key: "handled", label: t("alerts.tab_handled") },
        ]}
        @wt-tab-change=${(event: CustomEvent<{ value: string }>) => {
          this.view = event.detail.value as View;
          this.#url.write({ dashboard: "alerts", view: this.view });
        }}
      >
        <div slot="open">
          ${
            this.open.length && this.openError
              ? dashboardReadNotice(this.openError.error, this.#retry, t("alerts.load_error"))
              : nothing
          }
          <wt-data-table
            noMatchesMessage=${tableNoMatches()}
            filterSearchPlaceholder=${t("categories.combobox_search")}
            filterNoResultsLabel=${t("categories.combobox_no_results")}
            filtersLabel=${t("table.filters")}
            filteredColumnLabel=${t("table.filtered_column")}
            filtersClearAllLabel=${t("table.filters_clear_all")}
            filtersCloseLabel=${t("table.filters_close")}
            searchable
            wrap-to-fit
            searchLabel=${t("alerts.search_open")}
            data-test="open-alerts-table"
            viewKey="waitron.alerts.open.table"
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
            aria-label=${t("alerts.tab_open")}
            .rows=${this.open}
            .columns=${this.#openColumns()}
            .phoneRow=${this.#phoneRow()}
            @wt-alert-handle=${this.#onRowHandle}
            .rowKey=${(a: AlertView) => a.key}
            .loading=${this.openLoading}
            .loadingMessage=${t("alerts.loading")}
            .readError=${this.open.length ? undefined : this.#readError(this.openError)}
            .emptyMessage=${t("alerts.none")}
            >${this.#refusals.render(this.actionError === null ? null : codeMessage(this.actionError), t("action.close"), "row-refusal")}</wt-data-table
          >
        </div>
        <div slot="handled">
          <wt-data-table
            noMatchesMessage=${tableNoMatches()}
            filterSearchPlaceholder=${t("categories.combobox_search")}
            filterNoResultsLabel=${t("categories.combobox_no_results")}
            filtersLabel=${t("table.filters")}
            filteredColumnLabel=${t("table.filtered_column")}
            filtersClearAllLabel=${t("table.filters_clear_all")}
            filtersCloseLabel=${t("table.filters_close")}
            searchable
            searchLabel=${t("alerts.search_handled")}
            data-test="handled-alerts-table"
            viewKey="waitron.alerts.handled.table"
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
            aria-label=${t("alerts.tab_handled")}
            .rows=${this.handled}
            .columns=${this.#handledColumns()}
            .phoneRow=${this.#phoneRow((a) => phoneRowLabelled(t("alerts.col_handled"), this.#handledText(a, unbrokenAlertTime).trim()))}
            .rowKey=${(a: AlertView) => a.key}
            .loading=${this.handledLoading}
            .loadingMessage=${t("alerts.loading")}
            .readError=${this.#readError(this.handledError)}
            .emptyMessage=${t("alerts.no_handled")}
          ></wt-data-table>
        </div>
      </wt-tabs>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-alerts-screen": AlertsScreen;
  }
}
