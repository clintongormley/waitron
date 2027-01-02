import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { panelReadFailure, tableNoMatches } from "@waitron/dashboard-kit";
import {
  baseStyles,
  UrlStateController,
  encodePathSegment,
  navigationGuardFor,
  rowLinkChevron,
  pageTitleStyles,
  TableRequestController,
  type DataTableColumn,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-data-table.js";
import { formatRecentMinute, isUuid, isCalendarDate } from "@waitron/shared";
import type { DashboardApi } from "../api/client.js";
import type { ActivityPage, ActivityRow } from "../api/staff-api.js";
import { DashboardQueries } from "../api/query-controller.js";
import { currentLocale, pageRangeLabel, t } from "../i18n/t.js";
import { dashboardReadError } from "../widgets/dashboard-read-notice.js";
import { PanelRetry } from "./panel-retry.js";

import { tableFilterSectionStyles } from "@waitron/ui/src/components/wt-data-table-filter-styles.js";
import "@waitron/ui/src/components/wt-date-range-filter.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import { staffRoleHref } from "@waitron/dashboard-modules";
import { staffPersonHref } from "./staff-address.js";
import { accessRoleHref } from "./access-role-address.js";
import { dashboardPath, productAddress } from "../navigation.js";

const groups = [
  "orders",
  "products",
  "staff",
  "logins",
  "settings",
  "downloads",
  "service",
  "box",
] as const;
type Query = { search: string } & Record<string, string>;

@customElement("dashboard-activity-log-screen")
export class ActivityLogScreen extends LitElement {
  static override styles = [
    baseStyles,
    tableFilterSectionStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      p {
        margin: 0 0 var(--wt-space-4);
      }
      wt-data-table::part(entry) {
        vertical-align: middle;
      }
      wt-data-table:not([phone-rows])::part(entry) {
        block-size: calc(var(--wt-tap-min) + var(--wt-space-1) + 1px);
      }
      wt-data-table[phone-rows]::part(entry)::before {
        border-inline-start: 0;
      }
      wt-data-table::part(activity-value) {
        inline-size: max-content;
        display: inline-block;
        max-inline-size: 15ch;
        overflow-wrap: anywhere;
      }
      p,
      wt-data-table::part(activity-detail) {
        color: var(--wt-color-text-muted);
      }
      wt-data-table::part(activity-detail) {
        display: block;
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];
  @property({ attribute: false }) api!: DashboardApi;
  @property({ attribute: false }) canOpen: (screen: string) => boolean = () => false;
  @property({ attribute: false }) permissions: readonly string[] = [];
  @state() private result?: ActivityPage;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    () => this.requestUpdate(),
  );
  #shownQuery?: Query;
  readonly #pages = new TableRequestController<Query>(this, async (query, page) => {
    this.requestUpdate();
    await this.#queries
      .watch(
        "listActivity",
        [{ ...query, locale: currentLocale(), page: String(page) }],
        (value) => {
          if (query !== this.#pages.query) return;
          this.#shownQuery = query;
          this.result = value;
          this.#pages.move(value.page);
        },
      )
      .catch(() => undefined);
  });
  readonly #retry = new PanelRetry(this, "wt-data-table", () => this.#pages.reload());
  @state() private filters: Query = { search: "" };
  @state() private dates?: { from: string; to: string };
  readonly #url = new UrlStateController(this, () => this.#restore(), dashboardPath);

  #restore() {
    if (this.#url.read("dashboard") !== "activity-log") return;
    const who = this.#url.read("who");
    const group = this.#url.read("group");
    const from = this.#url.read("from");
    const to = this.#url.read("to");
    const filters: Query = { search: this.#url.read("q") ?? "" };
    if (who && (who === "box" || who === "guest" || isUuid(who))) filters.who = who;
    if (group && groups.some((key) => key === group)) filters.group = group;
    if (from && to && isCalendarDate(from) && isCalendarDate(to) && from <= to) {
      filters.from = from;
      filters.to = to;
    } else if (this.#url.read("period") === "today") filters.period = "today";
    if (
      filters.from !== this.filters.from ||
      filters.to !== this.filters.to ||
      filters.period !== this.filters.period
    )
      this.dates = filters.from ? { from: filters.from, to: to! } : undefined;
    this.filters = filters;
    this.#pages.setQuery(filters);
  }

  #change(values: Record<string, string | null>, replace = false) {
    const move = this.#url.write(values, replace);
    if (!move) this.#restore();
  }

  #editDate(field: "from" | "to", value: string) {
    const dates = { from: "", to: "", ...this.dates, [field]: value };
    this.dates = dates;
    if (dates.from && dates.to && dates.from <= dates.to) this.#change({ ...dates, period: null });
  }

  #dateFilter() {
    const dates = this.dates;
    const field = (name: "from" | "to") => ({
      name,
      label: t(`sales.${name}`),
      value: dates?.[name] ?? "",
      required: true,
      error:
        name === "to" && dates?.to && dates.to < dates.from ? t("reports.range_backwards") : "",
    });
    return html`<wt-date-range-filter
      slot="toolbar-date"
      heading=${t("activity.when")}
      locale=${currentLocale()}
      chosen=${dates ? "custom" : (this.filters.period ?? "all")}
      .choices=${[
        { key: "all", label: t("activity.days") },
        { key: "today", label: t("reports.this_business_day") },
        { key: "custom", label: t("reports.custom_dates") },
      ]}
      .from=${field("from")}
      .to=${field("to")}
      @wt-date-preset=${(event: CustomEvent<{ key: string }>) => {
        const key = event.detail.key;
        if (key === "custom") this.dates ??= { from: "", to: "" };
        else {
          this.dates = undefined;
          this.#change({ period: key === "today" ? key : null, from: null, to: null });
        }
      }}
      @wt-date-edit=${(event: CustomEvent<{ field: "from" | "to"; value: string }>) => this.#editDate(event.detail.field, event.detail.value)}
    ></wt-date-range-filter>`;
  }

  #panel() {
    const fields = [
      {
        key: "who",
        columnKey: "who",
        label: t("activity.who"),
        options: [
          { value: "", label: t("orders.staff_anyone") },
          ...(this.result?.people ?? []).map(({ id, name }) => ({ value: id, label: name })),
        ],
      },
      {
        key: "group",
        columnKey: "what",
        label: t("activity.what"),
        options: [
          { value: "", label: t("activity.anything") },
          ...groups.map((value) => ({ value, label: t(`activity.${value}`) })),
        ],
      },
    ];
    const tags = fields.flatMap(({ key, columnKey, label, options }) =>
      this.filters[key]
        ? [
            {
              key,
              columnKey,
              label,
              choice:
                options.find((option) => option.value === this.filters[key])?.label ??
                t("orders.staff_unknown"),
              remove: () => this.#change({ [key]: null }),
            },
          ]
        : [],
    );
    const controls = html`<div class="table-filters" slot="filters-start">
      ${fields.map(
        ({ key, label, options }) =>
          html`<div class="filter-section">
            <h3>${label}</h3>
            <wt-combobox
              name=${key}
              label=${label}
              hide-label
              show-empty-option
              ?preserve-order=${key === "group"}
              search=${key === "who" ? "auto" : "always"}
              .value=${this.filters[key] ?? ""}
              .options=${options}
              @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change({ [key]: event.detail.value || null })}
            ></wt-combobox>
          </div>`,
      )}
    </div>`;
    return { tags, controls };
  }
  #href({ target }: ActivityRow) {
    if (!target) return null;
    const { id, kind } = target;
    switch (kind) {
      case "working_order":
        return this.canOpen("orders") ? "/orders/order/" + encodePathSegment(id) : null;
      case "person":
        return this.canOpen("staff") && this.permissions.includes("person.manage")
          ? staffPersonHref(id)
          : null;
      case "access_role":
        return this.canOpen("access-roles") ? accessRoleHref(id) : null;
      case "job_role":
        return this.canOpen("staff-roles") && this.permissions.includes("schedule.manage")
          ? staffRoleHref(id)
          : null;
      case "product":
        return this.canOpen("products") && this.permissions.includes("menu.manage")
          ? productAddress(id)
          : null;
    }
  }

  override render() {
    const panel = this.#panel();
    const failure = this.#queries.failure("listActivity");
    const error =
      failure && panelReadFailure(dashboardReadError(failure.error, t("activity.load_failed")));
    const time = (row: ActivityRow) => formatRecentMinute(row.at, currentLocale());
    const current = failure && this.#shownQuery !== this.#pages.query ? undefined : this.result;
    const columns: DataTableColumn<ActivityRow>[] = [
      {
        key: "when",
        label: t("activity.when"),
        cell: (row) => html`<span part="activity-value">${time(row)}</span>`,
      },
      {
        key: "who",
        label: t("activity.who"),
        cell: (row) => html`<span part="activity-value">${row.who}</span>`,
      },
      {
        key: "what",
        label: t("activity.what"),
        cell: (row) =>
          html`${row.sentence}${row.detail ? html`<span part="activity-detail">${row.detail}</span>` : nothing}`,
      },
      {
        key: "view",
        label: t("nav.setting_open"),
        hideHeadingLabel: true,
        pinned: "end",
        cell: (row) => (this.#href(row) ? rowLinkChevron() : nothing),
      },
    ];
    return html`<h1 tabindex="-1">${t("nav.activity_log")}</h1>
      <p>${t("activity.retention")}</p>
      <wt-data-table
        dense-rows
        wrap-to-fit
        .rowCellParts=${() => "entry"}
        .rowHref=${(row: ActivityRow) => this.#href(row)}
        .rowActivation=${(row: ActivityRow) => (this.#href(row) ? "click" : "none")}
        .rowClick=${(row: ActivityRow) => {
          const href = this.#href(row);
          if (href) void navigationGuardFor(window)?.write(href);
        }}
        .rowClickLabel=${(row: ActivityRow) => t("nav.setting_open") + ": " + row.sentence}
        noMatchesMessage=${tableNoMatches()}
        filtersLabel=${t("table.filters")}
        filtersClearAllLabel=${t("table.filters_clear_all")}
        filtersCloseLabel=${t("table.filters_close")}
        filteredColumnLabel=${t("table.filtered_column")}
        .externalFilterTags=${panel.tags}
        @wt-filters-clear=${() => this.#change({ who: null, group: null })}
        aria-label=${t("nav.activity_log")}
        .columns=${columns}
        .rows=${current?.rows ?? []}
        .rowKey=${(row: ActivityRow) => row.id}
        .phoneRow=${(row: ActivityRow) => ({ title: row.sentence, detail: html`${row.detail ? html`<div>${row.detail}</div>` : nothing}${[row.who, time(row)].filter(Boolean).join(" · ")}` })}
        .serverPaging=${{ page: current?.page ?? 0, pageSize: 50, total: current?.total ?? 0 }}
        .pageRangeLabel=${pageRangeLabel}
        previousPageLabel=${t("table.previous_page")}
        nextPageLabel=${t("table.next_page")}
        @wt-page-change=${(event: CustomEvent<{ page: number }>) => {
          if (this.#queries.failing("listActivity") && this.#pages.page === event.detail.page)
            void this.#pages.reload();
          else this.#pages.move(event.detail.page);
        }}
        .loading=${!current && !failure}
        .loadingMessage=${t("activity.loading")}
        .emptyMessage=${failure ? "" : tableNoMatches()}
        .readError=${error ? { ...error, retry: this.#retry.start } : undefined}
      >
        ${this.#dateFilter()}
        <wt-input
          slot="toolbar-search"
          name="q"
          type="search"
          variant="outlined"
          clear-label=${t("search.clear")}
          placeholder=${t("activity.search")}
          .value=${this.filters.search}
          @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change({ q: event.detail.value || null }, true)}
        ></wt-input>
        ${panel.controls}
      </wt-data-table>`;
  }
}
