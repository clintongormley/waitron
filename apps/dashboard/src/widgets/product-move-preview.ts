import type { ProductItemsChange } from "@waitron/menu";
import {
  routingPreviewStyles,
  routingPreviewTable,
} from "@waitron/venue-service/dashboard/routing-preview";
import type { ProductItemsRoutingPreview } from "@waitron/venue-service/routing";
import { css, html, nothing, type LitElement } from "lit";
import type { DashboardApi } from "../api/client.js";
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
  #reads = 0;
  readonly #firstRead: FirstListRead;

  constructor(
    private readonly host: LitElement,
    private readonly api: () => DashboardApi,
    private readonly change: () => ProductItemsChange | null,
  ) {
    this.#firstRead = new FirstListRead(host, () => this.#busy);
  }

  get ready(): boolean {
    return this.change() === null || (this.preview !== null && !this.#busy);
  }

  async read(): Promise<void> {
    const read = ++this.#reads;
    const change = this.change();
    // A read for another destination must not show the previous destination's table meanwhile.
    if (change === null || change.to !== this.#previewTo) this.preview = null;
    this.refusal = "";
    this.#failure = null;
    this.#busy = change !== null;
    this.host.requestUpdate();
    if (change === null) return;
    try {
      const preview = await this.api().previewProductItemsRouting(change);
      if (read === this.#reads) {
        this.preview = preview;
        this.#previewTo = change.to;
      }
    } catch (error) {
      if (read !== this.#reads) return;
      this.preview = null;
      const code = codeOf(error, "");
      if (REFUSALS.includes(code))
        this.refusal = refusalText(code, (error as { params?: unknown }).params);
      else this.#failure = { error };
    } finally {
      if (read === this.#reads) {
        this.#busy = false;
        this.host.requestUpdate();
      }
    }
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
