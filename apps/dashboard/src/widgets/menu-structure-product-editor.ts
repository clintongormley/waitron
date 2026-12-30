import { nothing, type LitElement, type PropertyValues } from "lit";
import type { CategorySummary } from "../api/catalog-api.js";
import type { DashboardApi, Product, ProductEditorValue } from "../api/client.js";
import type { MenuSettingsAnswer, MenuStructureNode } from "../api/menu-api.js";
import type { ContentLanguages } from "@waitron/shared";
import { encodePathSegment } from "@waitron/ui";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { productAddress } from "../navigation.js";
import type { MenuStructureAddress } from "../screens/menu-section-address.js";
import { variantEditor } from "../screens/product-variant-address.js";
import {
  knowsEditorProduct,
  ProductEditorDialog,
  type ProductEditorChoices,
} from "./product-editor-dialog.js";

export interface StructureProductEdit {
  productId: string;
  path: string[];
  field?: "image";
}

export function structureEditorInputsChanged(changed: PropertyValues): boolean {
  return [
    "structure",
    "view",
    "products",
    "canEditProducts",
    "menuSettings",
    "contentLanguages",
    "loading",
    "loadError",
    "structureError",
  ].some((key) => changed.has(key));
}

type Lookups = Pick<ProductEditorChoices, "units" | "courses" | "extraLists" | "optionLists">;

interface Effects {
  api(): DashboardApi;
  reloadProducts?(): Promise<void>;
  address?(): MenuStructureAddress;
  savedProduct?(id: string): boolean;
  canExport?(): boolean;
  canReadCourses?(): boolean;
  products(): Product[];
  categories?(): CategorySummary[];
  settings?(): MenuSettingsAnswer | null;
  languages(): ContentLanguages | null;
  failedEdit?(failure: { error: unknown; retry: () => void } | null): void;
  showError(message: string | null): void;
  showAddressError?(code: string): void;
  reportRefusal?(name: string, error: unknown): void;
  refreshProducts(
    product: ProductEditorValue,
    created: boolean,
    current: () => boolean,
  ): Promise<void>;
  draftParent?(): object | undefined;
  returnFocusTo?(path: string[], photo: boolean): void;
  windowClosed?(): void;
}

export class MenuStructureProductEditor {
  readonly #dialog: ProductEditorDialog;
  #lookup: Lookups = { units: [], courses: [], extraLists: [], optionLists: [] };
  #newChoices?: { categories: CategorySummary[]; menuSettings: MenuSettingsAnswer };
  #target: StructureProductEdit | null = null;
  #returning = false;
  #linked: MenuStructureAddress["product"] = null;

  constructor(
    private readonly host: LitElement,
    private readonly effects: Effects,
  ) {
    this.#dialog = new ProductEditorDialog(host, {
      api: effects.api,
      reloadProducts: effects.reloadProducts,
      variantAddress: () => effects.address?.().variants,
      variantLink: (parent, id, action) => this.#variantLink(parent, id, action),
      canExport: effects.canExport,
      canReadCourses: effects.canReadCourses,
      choices: () => this.#choices(),
      clearError: () => effects.showError(null),
      readError: (error) => {
        const target = this.#target;
        if (target && this.#dialog.reading && effects.failedEdit) {
          const fromAddress = this.#linked !== null;
          this.#target = null;
          effects.failedEdit({ error, retry: () => this.open(target, fromAddress) });
        } else effects.showError(codeMessage(codeOf(error)));
      },
      unavailableFromAddress: effects.showAddressError,
      draftParent: effects.draftParent,
      opened: (id, field) => {
        this.#focusTarget();
        const address = effects.address?.();
        if (!address) return;
        const initialField = field === "image" ? field : undefined;
        this.#linked = { id, field: initialField };
        void address.openProduct(id, initialField);
      },
      closed: (alreadyClosed) => {
        this.#target = null;
        this.#returning = true;
        effects.address?.().closeProduct();
        if (alreadyClosed) this.#afterClose();
      },
      afterClose: () => this.#afterClose(),
      saved: effects.refreshProducts,
      lateRefused: (product, error) => {
        if (product !== null) effects.reportRefusal?.(product.name, error);
      },
      changeChoices: async (kind, current) => {
        const api = this.#background();
        if (kind === "unit") {
          const units = await api.listUnits();
          if (current()) this.#lookup.units = units;
        } else if (kind === "extras") {
          const lists = await api.listExtraLists();
          if (current()) this.#lookup.extraLists = lists;
        } else if (kind === "options") {
          const lists = await api.listOptionLists();
          if (current()) this.#lookup.optionLists = lists;
        } else {
          const courses = await api.listCourses();
          if (current()) this.#lookup.courses = courses;
        }
        if (current()) host.requestUpdate();
      },
    });
  }

  #variantLink(parent: string, id: string, action: "edit" | "open"): string | null {
    const address = this.effects.address?.();
    if (!address) return null;
    if (this.effects.savedProduct?.(parent))
      return action === "open" ? address.href("edit-product", id) : null;
    if (action === "open") return productAddress(id);
    const field = address.product?.field === "image" ? "?field=image" : "";
    return `${productAddress(parent)}/${variantEditor}/${encodePathSegment(id)}${field}`;
  }

  #background(): DashboardApi {
    const api = this.effects.api();
    return api.background ?? api;
  }

  #choices(): ProductEditorChoices {
    return {
      ...this.#lookup,
      products: this.effects.products(),
      categories: this.#newChoices?.categories ?? this.effects.categories?.() ?? [],
      menuSettings: this.#newChoices?.menuSettings ?? this.effects.settings?.() ?? null,
      contentLanguages: this.effects.languages(),
    };
  }

  async #readLookups(): Promise<Lookups> {
    const api = this.#background();
    const [units, courses, extraLists, optionLists] = await Promise.all([
      api.listUnits(),
      this.effects.canReadCourses?.() === false ? [] : api.listCourses(),
      api.listExtraLists(),
      api.listOptionLists(),
    ]);
    return { units, courses, extraLists, optionLists };
  }

  async openNew(current: () => boolean, name: string): Promise<void> {
    const api = this.#background();
    const [lookups, categories, menuSettings] = await Promise.all([
      this.#readLookups(),
      api.listCategories(),
      api.getMenuSettings(),
    ]);
    if (!current()) return;
    this.#lookup = lookups;
    this.#newChoices = { categories, menuSettings };
    this.#dialog.openNew(null, name);
  }

  #focusTarget(): void {
    if (this.#target)
      this.effects.returnFocusTo?.(this.#target.path, this.#target.field === "image");
  }

  open(target: StructureProductEdit, fromAddress = false): void {
    this.effects.failedEdit?.(null);
    this.#target = target;
    this.#returning = false;
    const linked = this.#linked;
    void this.#dialog
      .openExisting(target.productId, target.field, {
        fromAddress,
        prepare: async (current) => {
          const lookups = await this.#readLookups();
          if (current()) this.#lookup = lookups;
        },
      })
      .then(() => {
        if (!fromAddress || this.#linked !== linked || this.#target !== target) return;
        if (this.#dialog.open) this.#focusTarget();
        else this.effects.address?.().clearMissing();
      });
  }

  restore(nodes: MenuStructureNode[] | null, allowed: boolean): void {
    const address = this.effects.address?.();
    const next = address?.product ?? null;
    if (next?.id === this.#linked?.id && next?.field === this.#linked?.field) {
      if (next?.variant !== this.#linked?.variant) {
        this.#linked = next;
        this.host.requestUpdate();
      }
      return;
    }
    if (next === null) {
      this.#linked = null;
      this.effects.failedEdit?.(null);
      if (this.#dialog.open || this.#dialog.reading) {
        this.#target = null;
        this.#returning = true;
        this.#dialog.close();
        this.host.requestUpdate();
      }
      return;
    }
    if (nodes === null) return;
    const products = this.effects.products();
    const parent = products.find(
      (product) => product.id === next.id || product.variants.some(({ id }) => id === next.id),
    );
    const path = parent && productPath(nodes, parent.id, next.field === "image");
    const known = knowsEditorProduct(products, next.id);
    if (!allowed || !known || !path) {
      const code = !allowed
        ? "authorization.not_permitted"
        : known
          ? "menu_item.not_found"
          : "product.not_found";
      this.effects.showAddressError?.(code);
      address?.clearMissing();
      return;
    }
    this.#linked = next;
    this.open({ productId: next.id, path, field: next.field }, true);
  }

  get saving(): boolean {
    return this.#dialog.busy;
  }

  cancelRead(): void {
    if (this.#dialog.reading) this.close();
  }

  close(clearAddress = true): void {
    this.effects.failedEdit?.(null);
    this.#target = null;
    this.#returning = false;
    if (this.#dialog.active) this.#dialog.close();
    const address = this.effects.address?.();
    if (clearAddress && this.#linked && address?.product?.id === this.#linked.id)
      address.clearMissing();
    this.#linked = null;
  }

  #afterClose(): void {
    if (!this.#returning) return;
    this.#returning = false;
    this.effects.windowClosed?.();
  }

  render(active: boolean) {
    return active ? this.#dialog.render(this.#choices()) : nothing;
  }
}

function productPath(
  nodes: readonly MenuStructureNode[],
  product: string,
  ownedOnly: boolean,
): string[] | undefined {
  for (const node of nodes) {
    if (ownedOnly && node.includedMenuId) continue;
    if (node.ref.kind === "product" && node.ref.productId === product) return [node.memberId];
    const child = node.children && productPath(node.children, product, ownedOnly);
    if (child) return [node.memberId, ...child];
  }
}
