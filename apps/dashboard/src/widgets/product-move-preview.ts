import type { ProductItemsChange } from "@waitron/menu";
import {
  routingPreviewStyles,
  routingPreviewTable,
} from "@waitron/venue-service/dashboard/routing-preview";
import type { ProductItemsRoutingPreview } from "@waitron/venue-service/routing";
import { css, html, nothing, type LitElement } from "lit";
import type { DashboardApi } from "../api/client.js";
import { DashboardQueries } from "../api/query-controller.js";
import { codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { refusalText } from "./delete-refusal.js";
import { FirstListRead } from "./first-list-read.js";

const REFUSALS = [
  "category.name_taken",
  "category.parent_cycle",
  "category.not_found",
  "product.not_found",
  "management.request_invalid",
];

export class ProductMovePreview {
  static readonly styles = css`
    ${routingPreviewStyles}
    ${FirstListRead.styles}
    ${dashboardReadNoticeStyles}
    .folder-routing-preview > * {
      margin-block-start: var(--wt-space-4);
    }
  `;
  preview: ProductItemsRoutingPreview | null = null;
  #previewTo: string | null = null;
  refusal = "";
  #busy = false;
  #failure: { error: unknown } | null = null;
  readonly #queries: DashboardQueries;
  readonly #firstRead: FirstListRead;

  constructor(
    private readonly host: LitElement,
    api: () => DashboardApi,
    private readonly change: () => ProductItemsChange | null,
  ) {
    this.#queries = new DashboardQueries(host, api, (error) => {
      this.preview = null;
      const code = codeOf(error, "");
      if (REFUSALS.includes(code))
        this.refusal = refusalText(code, (error as { params?: unknown }).params);
      else this.#failure = { error };
      this.#busy = false;
      host.requestUpdate();
    });
    this.#firstRead = new FirstListRead(host, () => this.#busy);
  }

  get ready(): boolean {
    return this.change() === null || (this.preview !== null && !this.#busy);
  }

  async read(): Promise<void> {
    const change = this.change();
    if (change === null || change.to !== this.#previewTo) this.preview = null;
    if (change === null) {
      this.#queries.release("previewProductItemsRouting");
      this.#busy = false;
      this.refusal = "";
      this.#failure = null;
      this.host.requestUpdate();
      return;
    }
    await this.#queries
      .watchSent(
        "previewProductItemsRouting",
        [change],
        (send) => {
          this.#busy = true;
          this.refusal = "";
          this.#failure = null;
          this.host.requestUpdate();
          return send();
        },
        (preview) => {
          this.preview = preview;
          this.#previewTo = change.to;
          this.#busy = false;
          this.host.requestUpdate();
        },
      )
      .catch(() => undefined);
  }

  render() {
    return html`<div class="folder-routing-preview" data-test="folder-routing-preview">
      ${this.#busy ? this.#firstRead.render() : nothing}
      ${this.preview ? routingPreviewTable(this.preview) : nothing}
      ${
        this.#failure
          ? dashboardReadNotice(this.#failure.error, () => this.read(), t("folders.preview_error"))
          : nothing
      }
    </div>`;
  }
}
