import type { ReactiveControllerHost } from "lit";
import type { DashboardApi, Product } from "../api/client.js";
import type { CategorySummary, ProductSelection } from "../api/catalog-api.js";
import { codeOf } from "../i18n/codes.js";
import { activeProductIdsInCategories } from "./category-form.js";
import type { ProductAvailabilityChange } from "./product-tree-availability.js";

type AvailabilityHost = HTMLElement &
  ReactiveControllerHost & {
    api: DashboardApi;
    products: Product[];
    categories: CategorySummary[];
    availabilitySaved?: (ids: readonly string[], available: boolean) => void;
  };

/** The browser's selection, read when a selection-bar action starts. */
export interface ProductSelectionSource {
  keys(): readonly string[];
  /** Changes whenever the selection is replaced rather than ticked. */
  version(): number;
  /** Whether the bar's actions may start: selecting, with no move or delete in progress. */
  ready(): boolean;
  keep(keys: string[]): void;
}

/** The products a selection-bar action changes, taken when it starts. */
export interface SelectedProducts {
  ids: string[];
  hasCategories: boolean;
  version: number;
  /** Unticks what was selected when the action started, unless the selection was replaced since. */
  clear(): void;
}

export function productSelectionOf(keys: readonly string[]): ProductSelection {
  return {
    productIds: keys.filter((key) => !key.startsWith("folder:")),
    categoryIds: keys.filter((key) => key.startsWith("folder:")).map((key) => key.slice(7)),
  };
}

export interface ProductAvailabilityRefusal {
  batch: boolean;
  name: string | undefined;
  error: unknown;
}

export type ProductBatchNotice =
  | ProductAvailabilityRefusal
  | { refusalWords: () => string }
  | { count: number; available: boolean }
  /** `words` is called each time the notice is drawn, so it follows a change of language. */
  | { words: () => string; recordingId?: string };

export class ProductAvailabilityActions {
  pending: ReadonlyMap<string, boolean> = new Map();
  batch: boolean | null = null;
  refusal: (ProductAvailabilityRefusal & { id: string }) | null = null;
  batchNotice: ProductBatchNotice | null = null;
  /** The selection the batch notice and progress belong to; once it is replaced, progress and any
   * notice but a recorded correction's stop showing. */
  selectionVersion?: number;

  constructor(
    private readonly host: AvailabilityHost,
    private readonly selection: ProductSelectionSource,
  ) {}

  /** The selected products and the active products in selected categories, each once. */
  ids(keys: readonly string[] = this.selection.keys()): string[] {
    const { productIds, categoryIds } = productSelectionOf(keys);
    return [
      ...new Set([
        ...productIds,
        ...activeProductIdsInCategories(categoryIds, this.host.products, this.host.categories),
      ]),
    ];
  }

  /** Null while the bar's actions may not start or nothing would change. */
  selected(): SelectedProducts | null {
    const keys = [...this.selection.keys()];
    const ids = this.ids(keys);
    if (!this.selection.ready() || !ids.length) return null;
    const version = this.selection.version();
    return {
      ids,
      hasCategories: productSelectionOf(keys).categoryIds.length > 0,
      version,
      clear: () => {
        if (!this.host.isConnected || version !== this.selection.version()) return;
        const submitted = new Set(keys);
        this.selection.keep(this.selection.keys().filter((key) => !submitted.has(key)));
      },
    };
  }

  /** Shows `notice` for the selection `version` names. */
  notify(notice: ProductBatchNotice, version: number): void {
    this.selectionVersion = version;
    if ("refusalWords" in notice) this.refusal = null;
    this.batchNotice = notice;
    this.host.requestUpdate();
  }

  async markSelected(available: boolean): Promise<void> {
    const chosen = this.selected();
    if (!chosen) return;
    if (this.batch === null) this.selectionVersion = chosen.version;
    if (await this.changeSelected(chosen.ids, available, chosen.hasCategories)) chosen.clear();
  }

  /** With `keepRecorded`, a recorded correction's notice stays: it goes only on its own Close or
   * when another notice replaces it. */
  dismissBatchNotice(keepRecorded = false): void {
    if (!this.batchNotice || (keepRecorded && "recordingId" in this.batchNotice)) return;
    this.batchNotice = null;
    this.host.requestUpdate();
  }

  /** The notice to draw: a recorded correction's whatever the selection, any other only while
   * `selecting` the selection it belongs to. */
  noticeFor(selecting: boolean, selectionVersion: number): ProductBatchNotice | null {
    const notice = this.batchNotice;
    if (notice !== null && "recordingId" in notice) return notice;
    return selecting && this.selectionVersion === selectionVersion ? notice : null;
  }

  async changeOne({ id, name, available }: ProductAvailabilityChange): Promise<void> {
    if (this.pending.has(id)) return;
    this.refusal = null;
    await this.#save(
      [id],
      available,
      () => this.host.api.setProductAvailability(id, available),
      (error) => (this.refusal = { batch: false, id, name, error }),
    );
  }

  async changeSelected(
    ids: string[],
    available: boolean,
    hasCategories: boolean,
  ): Promise<boolean> {
    if (this.batch !== null || ids.some((id) => this.pending.has(id))) return false;
    const selected = new Set(ids);
    const names = new Map(
      this.host.products.filter(({ id }) => selected.has(id)).map(({ id, name }) => [id, name]),
    );
    this.batch = available;
    try {
      const saved = await this.#save(
        ids,
        available,
        () => this.host.api.setProductsAvailability(ids, available),
        (error) => {
          const code = codeOf(error);
          if (code === "product.deleted" || code === "product.not_found")
            this.host.api.liveData?.invalidate([{ type: "products" }]);
          const productId = (error as { params?: { productId?: string } })?.params?.productId;
          this.refusal = null;
          this.batchNotice = {
            batch: true,
            name: productId === undefined ? undefined : names.get(productId),
            error,
          };
        },
      );
      if (saved && this.refusal && selected.has(this.refusal.id)) this.refusal = null;
      if (saved && hasCategories) this.batchNotice = { count: ids.length, available };
      return saved;
    } finally {
      this.batch = null;
      this.host.requestUpdate();
    }
  }

  async #save(
    ids: readonly string[],
    available: boolean,
    write: () => Promise<void>,
    refuse: (error: unknown) => void,
  ): Promise<boolean> {
    const pending = new Map(this.pending);
    for (const id of ids) pending.set(id, available);
    this.pending = pending;
    this.dismissBatchNotice(true);
    this.host.requestUpdate();
    try {
      await write();
      if (this.host.isConnected) this.host.availabilitySaved?.(ids, available);
      return true;
    } catch (error) {
      if (this.host.isConnected) refuse(error);
      return false;
    } finally {
      const remaining = new Map(this.pending);
      for (const id of ids) remaining.delete(id);
      this.pending = remaining;
      this.host.requestUpdate();
    }
  }
}
