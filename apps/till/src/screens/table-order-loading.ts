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
  #stop?: () => void;

  constructor(private readonly show: (stage: FirstReadView) => void) {}

  watch(loading: boolean): void {
    this.stop();
    this.show("quiet");
    this.#stop = loading ? watchFirstRead(this.show) : undefined;
  }

  stop(): void {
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

    .loading-screen:not([data-embedded]) {
      min-block-size: 100dvh;
    }

    .loading-screen:has(> .loading-foot):not([data-embedded]) {
      padding-block-end: 0;
    }

    .loading-foot {
      --wt-form-message-margin: 0 0 var(--wt-space-3);
      margin-block-start: auto;
      position: sticky;
      inset-block-end: 0;
      padding: calc(var(--wt-space-2) + var(--wt-space-1) / 2) var(--wt-space-4)
        max(calc(var(--wt-space-5) + var(--wt-space-1) / 2), env(safe-area-inset-bottom));
      border-block-start: 1px solid var(--wt-color-border);
      background: var(--wt-color-surface);
    }

    .loading-foot wt-button {
      display: block;
    }

    .loading-foot wt-button::part(button) {
      inline-size: 100%;
      min-block-size: calc(var(--wt-tap-min) + var(--wt-space-2));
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
  backLabel,
  back,
  wide,
}: {
  message: TemplateResult | typeof nothing;
  table: TableState | undefined;
  menuRead: FirstReadView | undefined;
  orderRead: FirstReadView;
  retry: (() => void) | undefined;
  embedded: boolean;
  orderId: string | undefined;
  backLabel: string;
  back(): void;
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
      class="screen loading-screen"
      ?data-embedded=${embedded}
      data-order-id=${orderId ?? nothing}
      aria-label=${t("table.title")}
      aria-busy=${menuRead === undefined && (orderRead === "quiet" || orderRead === "placeholder") ? "true" : nothing}
    >
      ${embedded ? nothing : html`<h1 class="order-screen-heading">${t("table.title")}</h1>`}
      <wt-top-bar
        data-order-top-bar
        single-line
        ?data-beside=${wide}
        .heading=${table === undefined ? t("table.title") : detailsHeading(table, table.today?.joinName ?? null)}
        .subtitle=${guests == null ? "" : countText(guests, "table.menu_guests", "table.menu_guest")}
        .backLabel=${backLabel}
        @wt-back=${back}
      ></wt-top-bar>
      ${
        wide
          ? html`<div class="ordering side-by-side">
              <div class="browsing">${menu}</div>
              <div class="draft-pane">${order}</div>
            </div>`
          : html`${menuRead === undefined ? order : menu}
              <footer class="loading-foot">
                ${message}
                <wt-button variant="secondary" disabled>${t("table.view_menu")}</wt-button>
              </footer>`
      }
    </section>
  `;
}
