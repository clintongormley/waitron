import { LitElement, html } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { CollectionView } from "@waitron/dashboard-kit";
import { formatTimeRange } from "@waitron/shared";
import type { DataTableColumn } from "@waitron/ui";
import type { TableReadError } from "@waitron/ui/src/components/wt-data-table-message.js";
import { phoneRowJoined } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import "@waitron/ui/src/components/wt-data-table.js";
import "../widgets/status-dot.js";
import { t } from "../i18n/t.js";

@customElement("dashboard-ways-to-order")
export class WaysToOrder extends LitElement {
  @property({ attribute: false }) view: CollectionView | null = null;
  @property({ attribute: false }) readError?: TableReadError;
  @property({ attribute: false }) edit:
    { href: string; open: (opener: HTMLElement) => void } | undefined;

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
      >${t(enabled ? "collection.on" : "collection.off")}`;
    const schedule = periods.map((p) => p.menu + " " + formatTimeRange(p.startsAt, p.endsAt));
    const columns: DataTableColumn<CollectionView>[] = [
      { key: "way", label: t("collection.way"), cell: () => title },
      { key: "counter", label: t("collection.counter"), cell: () => counter ?? "—" },
      {
        key: "hours",
        label: t("hours.today"),
        cell: () => (schedule.length ? schedule.map((line) => html`<div>${line}</div>`) : "—"),
      },
      { key: "payment", label: t("collection.payment"), cell: () => payment },
      { key: "state", label: t("orders.status"), cell: () => state },
    ];
    return html`<wt-data-table
      .rows=${view ? [view] : []}
      .columns=${columns}
      .loading=${!view && !this.readError}
      .readError=${this.readError}
      .rowKey=${() => "collection"}
      .phoneRow=${() => ({ title, end: state, detail: phoneRowJoined([counter ?? "", ...schedule, payment], " · ") })}
      .rowHref=${edit && (() => edit.href)}
      .rowClick=${edit && ((_: CollectionView, opener: HTMLElement) => edit.open(opener))}
      .rowClickLabel=${() => title}
    ></wt-data-table>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-ways-to-order": WaysToOrder;
  }
}
