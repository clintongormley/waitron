import "./ways-to-order-dialog.js";
import { dashboardReadError, dashboardReadNoticeStyles } from "../widgets/dashboard-read-notice.js";
import { baseStyles, navigationGuardFor, pageTitleStyles } from "@waitron/ui";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { rowLinkColumn } from "@waitron/ui/src/row-activate.js";
import type { UrlStateController } from "@waitron/ui";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  panelReadFailure,
  type CollectionProvider,
  type CollectionView,
  type TableCodesProvider,
  type TableCodesPayment,
  type TableCodesView,
} from "@waitron/dashboard-kit";
import { formatTimeRange } from "@waitron/shared";
import type { DataTableColumn } from "@waitron/ui";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "../widgets/status-dot.js";
import type { StatusDotTone } from "../widgets/status-dot.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { PanelRetry } from "./panel-retry.js";
import { takingOrders, needsCloud, watchZones } from "./table-codes-page.js";

const TABLES_PATH = "/ways-to-order/way/tables";

type WayName = "tables" | "collection";

interface Way {
  name: WayName;
  title: string;
  place: string | TemplateResult | symbol;
  menus: string[];
  times: string[];
  /** The menus and their times on a phone's row. */
  today: string[];
  payment: string[];
  status: [StatusDotTone, string];
  link?: { href: string; open: (opener: HTMLElement) => void };
}

const TABLES_LINK = {
  href: TABLES_PATH,
  open: () => {
    const navigation = navigationGuardFor(window);
    void navigation?.write(new URL(TABLES_PATH, navigation.href));
  },
};

@customElement("dashboard-ways-to-order")
export class WaysToOrder extends LitElement {
  static override styles = [
    baseStyles,
    dashboardReadNoticeStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      h1 {
        margin: 0 0 var(--wt-space-4);
      }
      .read-failure {
        margin-block-end: var(--wt-space-3);
      }
      wt-data-table::part(place) {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];
  @property({ attribute: false }) view: CollectionView | null = null;
  @property({ attribute: false }) edit:
    { href: string; open: (opener: HTMLElement) => void } | undefined;

  @property({ attribute: false }) provider?: CollectionProvider;
  @property({ attribute: false }) tableCodes?: TableCodesProvider;
  @property({ attribute: false }) address?: UrlStateController;
  @property({ type: Boolean }) selected = false;
  @state() private payment?: TableCodesPayment;
  @state() private tablesView: TableCodesView | null = null;
  @state() private failures: Partial<Record<WayName, { error: unknown }>> = {};
  readonly #stops: Partial<Record<WayName, () => void>> = {};
  readonly #retry = new PanelRetry(this, "wt-data-table, .read-failure", () =>
    Promise.all((Object.keys(this.failures) as WayName[]).map((way) => this.#watch(way))),
  );
  #opener?: HTMLElement;
  override disconnectedCallback() {
    this.#stop("collection");
    this.#stop("tables");
    super.disconnectedCallback();
  }
  #stop(way: WayName) {
    this.#stops[way]?.();
    delete this.#stops[way];
  }
  /** Settles at the watch's first answer, or when it stops without one. */
  #watch(way: WayName): Promise<void> {
    this.#stop(way);
    return new Promise((settle) => {
      const answered = (failure?: { error: unknown }) => {
        this.#fail(way, failure);
        settle();
      };
      const stop =
        way === "collection"
          ? this.provider!.watch((view, error) => {
              if (view) this.view = view;
              answered(view ? undefined : { error });
            })
          : watchZones(
              this.tableCodes!,
              (view, error) => {
                if (view) this.tablesView = view;
                answered(view && !error ? undefined : { error });
              },
              (payment) => {
                this.payment = payment;
              },
            );
      this.#stops[way] = () => {
        stop();
        settle();
      };
    });
  }
  override willUpdate(changed: PropertyValues) {
    if (changed.has("provider")) {
      this.view = null;
      this.#forget("collection");
    }
    if (changed.has("tableCodes")) {
      this.payment = undefined;
      this.tablesView = null;
      this.#forget("tables");
    }
    if (this.tableCodes && !this.#stops.tables) void this.#watch("tables");
    if (!this.provider) return;
    if (!this.#stops.collection) void this.#watch("collection");
    const address = this.address;
    this.edit = address
      ? {
          href: "/ways-to-order/way/collection",
          open: async (opener) => {
            this.#opener = opener;
            await address.write({ way: "collection" });
            this.selected = address.read("way") === "collection";
          },
        }
      : undefined;
  }
  #forget(way: WayName) {
    this.#stop(way);
    this.#fail(way);
  }
  #fail(way: WayName, failure?: { error: unknown }) {
    const failures = { ...this.failures };
    delete failures[way];
    this.failures = failure ? { ...failures, [way]: failure } : failures;
  }
  override updated() {
    if (this.view)
      this.renderRoot
        .querySelector("dashboard-collection-dialog")
        ?.show(this.view, this.#opener ?? this);
  }
  #tablesWay({ address, zones }: TableCodesView): Way {
    const on = zones.filter(takingOrders(this.payment));
    const hours = on.map((zone) => zone.hours.map((h) => formatTimeRange(h.startsAt, h.endsAt)));
    const times = hours.some((zone) => zone.join() !== hours[0]!.join())
      ? [t("table_codes.opening_hours")]
      : (hours[0] ?? []);
    return {
      name: "tables",
      title: t("table_codes.title"),
      place: on.map((zone) => zone.name).join(", "),
      menus: [t("table_codes.table_menu")],
      times,
      today: [t("table_codes.table_menu"), times.join(", ")],
      payment: [
        ...(!on.length || on.some((zone) => !zone.paidBeforeSending)
          ? [t("table_codes.at_end")]
          : []),
        ...(on.some((zone) => zone.paidBeforeSending) ? [t("collection.prepaid")] : []),
      ],
      status: !on.length
        ? ["muted", t("collection.inactive")]
        : needsCloud(address)
          ? ["hollow", t("table_codes.needs_cloud")]
          : ["success", t("collection.active")],
      link: TABLES_LINK,
    };
  }
  #collectionWay({ doc, counters, periods }: CollectionView): Way {
    const times = periods.map((p) => formatTimeRange(p.startsAt, p.endsAt));
    const capacity = fill("collection.capacity", {
      limit: String(doc.limit),
      minutes: String(doc.intervalMinutes),
    });
    return {
      name: "collection",
      title: t("collection.title"),
      place: phoneRowJoined(
        [counters.find((c) => c.id === doc.zoneId)?.name ?? "", capacity],
        ", ",
      ),
      menus: periods.map((p) => p.menu),
      times,
      today: periods.map((p, i) => `${p.menu} ${times[i]}`),
      payment: [t("collection.prepaid")],
      status: doc.enabled
        ? ["success", t("collection.active")]
        : ["muted", t("collection.inactive")],
      link: this.edit,
    };
  }
  #failure() {
    const { collection, tables } = this.failures;
    return panelReadFailure(
      collection &&
        dashboardReadError(
          collection.error,
          t(this.tableCodes && !tables ? "collection.read_failed" : "collection.load_failed"),
        ),
      tables && dashboardReadError(tables.error, t("table_codes.load_failed")),
    );
  }
  override render() {
    const ways: Way[] = [];
    if (this.tablesView) ways.push(this.#tablesWay(this.tablesView));
    if (this.view) ways.push(this.#collectionWay(this.view));
    const failure = this.#failure();
    const pending =
      (!!this.provider && !this.view && !this.failures.collection) ||
      (!!this.tableCodes && !this.tablesView && !this.failures.tables);
    const allFailed =
      (!this.provider || !!this.failures.collection) &&
      (!this.tableCodes || !!this.failures.tables);
    const state = ({ status: [tone, text] }: Way) =>
      html`<dashboard-status-dot tone=${tone}></dashboard-status-dot>${text}`;
    const lines = (values: string[]) =>
      values.length ? values.map((value) => html`<div>${value}</div>`) : "—";
    const columns: DataTableColumn<Way>[] = [
      {
        key: "way",
        label: t("collection.way"),
        cell: ({ title, place }) =>
          html`${title} ${place && html`<div part="place">${place}</div>`}`,
      },
      {
        key: "menu",
        choosable: "shown",
        label: t("menu_preview.pane_menu"),
        cell: ({ menus }) => lines(menus),
      },
      {
        key: "hours",
        choosable: "shown",
        label: t("hours.today"),
        cell: ({ times }) => lines(times),
      },
      {
        key: "payment",
        choosable: "shown",
        label: t("collection.payment"),
        cell: ({ payment }) => lines(payment),
      },
      { key: "state", choosable: "shown", label: t("orders.status"), cell: state },
    ];
    const linked = ways.some(({ link }) => link);
    if (linked) columns.push(rowLinkColumn(t("collection.way")));
    return html`<h1>${t("nav.ways")}</h1>
      ${failure && !allFailed ? html`<div class="read-failure">${firstReadNotice(failure.unreachable ? "unreachable" : { failed: failure.message }, readStateCopy(currentLocale()), this.#retry.start, true, this.#retry.out)}</div>` : nothing}
      <wt-data-table
        aria-label=${t("nav.ways")}
        viewKey="waitron.ways-to-order.table"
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
        .rows=${ways}
        .columns=${columns}
        .loading=${pending}
        .readError=${allFailed && failure ? { ...failure, retry: this.#retry.start } : undefined}
        .rowKey=${({ name }: Way) => name}
        .phoneRow=${(way: Way) => ({ title: way.title, end: state(way), detail: phoneRowJoined([way.place, ...way.today, way.payment.join(", ")], " · ") })}
        .rowHref=${linked ? ({ link }: Way) => link?.href ?? null : undefined}
        .rowClick=${linked ? ({ link }: Way, opener: HTMLElement) => link?.open(opener) : undefined}
        .rowClickLabel=${({ title }: Way) => title}
      ></wt-data-table
      >${
        this.provider && this.address && this.selected
          ? html`<dashboard-collection-dialog
              .read=${this.provider.read}
              .save=${this.provider.save}
              @closed=${() => {
                this.selected = false;
                void this.address?.write({ way: null }, true);
              }}
            ></dashboard-collection-dialog>`
          : nothing
      }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-ways-to-order": WaysToOrder;
  }
}
