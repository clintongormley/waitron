import { css, html, nothing, type TemplateResult } from "lit";
import type { TableState } from "../api/floor-api.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { countText, t } from "../i18n/t.js";
import { watchFirstRead, type FirstReadView } from "../state/first-read.js";
import { detailsHeading } from "../state/floor-today.js";
import {
  firstMenuRead,
  firstOrderRead,
  firstReadNoticeStyles,
} from "../widgets/first-read-notice.js";

export class TableOrderRead {
  #finishRetry?: (bar?: HTMLElement | null) => void;

  retryMenu(retry: (() => void) | undefined) {
    if (!retry) return undefined;
    return () =>
      new Promise<HTMLElement | null | undefined>((resolve) => {
        this.#finishRetry = resolve;
        retry();
      });
  }

  rendered(loading: boolean, menu: FirstReadView | undefined, root: ParentNode): void {
    // The order can still be loading after the menu answers.
    if (!this.#finishRetry || (loading && menu !== "unreachable")) return;
    this.#finishRetry(loading ? undefined : root.querySelector("wt-top-bar"));
    this.#finishRetry = undefined;
  }

  #stop?: () => void;

  constructor(private readonly show: (stage: FirstReadView) => void) {}

  watch(loading: boolean): void {
    this.#stop?.();
    this.show("quiet");
    this.#stop = loading ? watchFirstRead(this.show) : undefined;
  }

  stop(): void {
    this.#finishRetry?.();
    this.#finishRetry = undefined;
    this.#stop?.();
    this.#stop = undefined;
  }
}

export const tableOrderLoadingStyles = [
  firstReadNoticeStyles,
  css`
    .loading-screen {
      box-sizing: border-box;
    }

    :host([wide]) .loading-screen {
      block-size: 100%;
    }

    .loading-screen .browsing {
      background: var(--wt-color-surface);
      overflow: auto;
    }

    .loading-screen:has(> .loading-foot):not([data-embedded]) {
      padding-block-end: 0;
    }

    .loading-foot {
      --wt-form-message-margin: 0 0 var(--wt-space-3);
      margin-block-start: auto;
      position: sticky;
      inset-block-end: 0;
    }

    .loading-foot:has(.form-message) {
      padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--wt-space-4)
        max(calc(var(--wt-space-5) + var(--wt-space-1) / 2), env(safe-area-inset-bottom));
      border-block-start: 1px solid var(--wt-color-border);
      background: var(--wt-color-surface);
    }
  `,
];

export function tableOrderLoading({
  table,
  message,
  menuRead,
  orderRead,
  retry,
  embedded,
  orderId,
  wide,
}: {
  message: TemplateResult | typeof nothing;
  table: TableState | undefined;
  menuRead: FirstReadView | undefined;
  orderRead: FirstReadView;
  retry: (() => void) | undefined;
  embedded: boolean;
  orderId: string | undefined;
  wide: boolean;
}): TemplateResult {
  const guests = table?.party?.guestCount;
  const menu =
    menuRead === undefined
      ? firstMenuRead(orderRead === "quiet" ? "quiet" : "placeholder")
      : html`<till-menu-browser
          data-loading
          .firstRead=${menuRead}
          .retryFirstRead=${retry}
        ></till-menu-browser>`;
  const order = firstOrderRead(
    menuRead === undefined || orderRead === "quiet" ? orderRead : "placeholder",
  );
  return html`
    <section
      class=${wide ? "screen loading-screen columns" : "screen loading-screen"}
      ?data-embedded=${embedded}
      data-order-id=${orderId ?? nothing}
      aria-label=${t("table.title")}
      aria-busy=${menuRead === undefined && (orderRead === "quiet" || orderRead === "placeholder") ? "true" : nothing}
    >
      ${embedded ? nothing : html`<h1 class="order-screen-heading">${t("table.title")}</h1>`}
      <wt-top-bar
        data-order-top-bar
        single-line
        .heading=${table === undefined ? t("table.title") : detailsHeading(table, table.today?.joinName ?? null)}
        .subtitle=${guests == null ? "" : countText(guests, "table.menu_guests", "table.menu_guest")}
      ></wt-top-bar>
      ${
        wide
          ? html`<div class="ordering side-by-side">
              <div class="browsing">${menu}</div>
              <div class="draft-pane">${order}</div>
            </div>`
          : html`${menuRead === undefined ? order : menu}
              <footer class="loading-foot">${message}</footer>`
      }
    </section>
  `;
}
