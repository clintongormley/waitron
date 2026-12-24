import "./ways-to-order-dialog.js";
import { dashboardReadError } from "../widgets/dashboard-read-notice.js";
import { baseStyles, pageTitleStyles } from "@waitron/ui";
import { rowLinkColumn } from "@waitron/ui/src/row-activate.js";
import type { UrlStateController } from "@waitron/ui";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { CollectionView, CollectionProvider } from "@waitron/dashboard-kit";
import { formatTimeRange } from "@waitron/shared";
import type { DataTableColumn } from "@waitron/ui";
import type { TableReadError } from "@waitron/ui/src/components/wt-data-table-message.js";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "../widgets/status-dot.js";
import type { DashboardApi } from "../api/client.js";
import { fill, t } from "../i18n/t.js";

@customElement("dashboard-ways-to-order")
export class WaysToOrder extends LitElement {
  @property({ attribute: false }) sharingApi?: DashboardApi;
  @property() venueName = "";
  @property({ type: Boolean }) canOpenCloud = false;
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      h1 {
        margin: 0 0 var(--wt-space-4);
      }
      wt-data-table::part(capacity) {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
    `,
  ];
  @property({ attribute: false }) view: CollectionView | null = null;
  @property({ attribute: false }) readError?: TableReadError;
  @property({ attribute: false }) edit:
    { href: string; open: (opener: HTMLElement) => void } | undefined;

  @property({ attribute: false }) provider?: CollectionProvider;
  @property({ attribute: false }) address?: UrlStateController;
  @property({ type: Boolean }) selected = false;
  #stop?: () => void;
  #opener?: HTMLElement;
  override disconnectedCallback() {
    this.#stop?.();
    this.#stop = undefined;
    super.disconnectedCallback();
  }
  #watch = () => {
    this.#stop?.();
    this.readError = undefined;
    this.#stop = this.provider?.watch((view, error) => {
      if (view) this.view = view;
      this.readError = view
        ? undefined
        : { ...dashboardReadError(error, t("collection.load_failed")), retry: this.#watch };
    });
  };
  override willUpdate(changed: PropertyValues) {
    if (!this.provider) return;
    if (changed.has("provider")) this.view = null;
    if (changed.has("provider") || !this.#stop) this.#watch();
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
  override updated() {
    if (this.view)
      this.renderRoot
        .querySelector("dashboard-collection-dialog")
        ?.show(this.view, this.#opener ?? this);
  }
  override render() {
    const { view, edit } = this;
    const counter = view?.counters.find((c) => c.id === view.doc.zoneId)?.name;
    const periods = view?.periods ?? [];
    const title = t("collection.title");
    const payment = t("collection.prepaid");
    const enabled = view?.doc.enabled;
    const state = html`<dashboard-status-dot
        tone=${enabled ? "success" : "muted"}
      ></dashboard-status-dot
      >${t(enabled ? "collection.active" : "collection.inactive")}`;
    const capacity = view
      ? fill("collection.capacity", {
          limit: String(view.doc.limit),
          minutes: String(view.doc.intervalMinutes),
        })
      : "";
    const times = periods.map((p) => formatTimeRange(p.startsAt, p.endsAt));
    const lines = (values: string[]) =>
      values.length ? values.map((value) => html`<div>${value}</div>`) : "—";
    const columns: DataTableColumn<CollectionView>[] = [
      {
        key: "way",
        label: t("collection.way"),
        cell: () =>
          html`${title}
            <div part="capacity">${phoneRowJoined([counter ?? "", capacity], ", ")}</div>`,
      },
      {
        key: "menu",
        choosable: "shown",
        label: t("menu_preview.pane_menu"),
        cell: () => lines(periods.map((p) => p.menu)),
      },
      { key: "hours", choosable: "shown", label: t("hours.today"), cell: () => lines(times) },
      { key: "payment", choosable: "shown", label: t("collection.payment"), cell: () => payment },
      { key: "state", choosable: "shown", label: t("orders.status"), cell: () => state },
    ];
    if (edit) columns.push(rowLinkColumn(title));
    return html`<h1>${t("nav.ways")}</h1>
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
        .rows=${view ? [view] : []}
        .columns=${columns}
        .loading=${!view && !this.readError}
        .readError=${this.readError}
        .rowKey=${() => "collection"}
        .phoneRow=${() => ({ title, end: state, detail: phoneRowJoined([counter ?? "", capacity, ...periods.map((p, i) => p.menu + " " + times[i]), payment], " · ") })}
        .rowHref=${edit && (() => edit.href)}
        .rowClick=${edit && ((_: CollectionView, opener: HTMLElement) => edit.open(opener))}
        .rowClickLabel=${() => title}
      ></wt-data-table
      >${
        this.provider && this.address && this.selected
          ? html`<dashboard-collection-dialog
              .sharingApi=${this.sharingApi}
              .savedOn=${!!enabled}
              .venueName=${this.venueName}
              .canOpenCloud=${this.canOpenCloud}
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
