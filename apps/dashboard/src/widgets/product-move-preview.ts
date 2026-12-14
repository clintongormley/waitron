import type { ProductItemsChange } from "@waitron/menu";
import { routingPreviewTable } from "@waitron/venue-service/dashboard/routing-preview";
import type { ProductItemsRoutingPreview } from "@waitron/venue-service/routing";
import { html, nothing, type LitElement } from "lit";
import type { DashboardApi } from "../api/client.js";
import { codeOf } from "../i18n/codes.js";
import { t } from "../i18n/t.js";
import { dashboardReadNotice } from "./dashboard-read-notice.js";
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
  preview: ProductItemsRoutingPreview | null = null;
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
    return (
      this.change() === null ||
      (this.preview !== null && !this.#busy && !this.refusal && !this.#failure)
    );
  }

  /** A new destination's read must not show the previous destination's preview meanwhile. */
  clear(): void {
    this.preview = null;
    this.host.requestUpdate();
  }

  async read(): Promise<void> {
    const read = ++this.#reads;
    const change = this.change();
    if (change === null) this.preview = null;
    this.refusal = "";
    this.#failure = null;
    this.#busy = change !== null;
    this.host.requestUpdate();
    if (change === null) return;
    try {
      const preview = await this.api().previewProductItemsRouting(change);
      if (read === this.#reads) this.preview = preview;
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
    return html`<div data-test="folder-routing-preview">
      ${this.#busy ? this.#firstRead.render() : nothing}
      ${this.preview ? routingPreviewTable(this.preview) : nothing}
      ${
        this.#failure
          ? dashboardReadNotice(
              this.#failure.error,
              () => void this.read(),
              t("folders.preview_error"),
            )
          : nothing
      }
    </div>`;
  }
}
