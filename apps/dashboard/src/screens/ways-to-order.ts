import "./ways-to-order-dialog.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import type { UrlStateController } from "@waitron/ui";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property } from "lit/decorators.js";
import type { CollectionView, CollectionProvider } from "@waitron/dashboard-kit";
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
      this.view = view;
      this.readError = view
        ? undefined
        : { message: codeMessage(codeOf(error)), retry: this.#watch };
    });
  };
  override willUpdate(changed: PropertyValues) {
    if (!this.provider) return;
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
