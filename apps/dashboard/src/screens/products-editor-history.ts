import { encodePathSegment, navigationGuardFor, type UrlStateController } from "@waitron/ui";
import { dashboardPath, productAddress } from "../navigation.js";
import { variantEditor } from "./product-variant-address.js";

export interface ProductsEditorAddress {
  productId: string | null;
  field?: string;
}

const entryMarker = "__wtProductsEditor";

function editorPath({ productId }: ProductsEditorAddress): string {
  return productId === null ? "editor/new" : `product/${encodePathSegment(productId)}`;
}

function editorKey(address: ProductsEditorAddress | null): string {
  return address === null ? "" : `${editorPath(address)}?${address.field ?? ""}`;
}

export class ProductsEditorHistory {
  #current = "";
  #deferred: ProductsEditorAddress | null = null;
  #epoch: string | undefined;
  readonly #pushed = new Map<number, string>();
  readonly #owner = crypto.randomUUID();

  constructor(private readonly url: UrlStateController) {}

  accept(editorOpen: boolean): ProductsEditorAddress | null | undefined {
    const address = this.#read();
    const key = editorKey(address);
    const deferred = this.#deferred;
    this.#deferred = null;
    if (key === this.#current) {
      if (editorOpen && deferred) this.push(deferred);
      return undefined;
    }
    this.#current = key;
    return address;
  }

  push(address: ProductsEditorAddress): void {
    const dashboard = this.url.read("dashboard");
    // Profile owns the address while the retained Products screen can finish an editor read.
    if (dashboard === "profile") this.#deferred = address;
    if (dashboard !== "products") return;
    const guard = navigationGuardFor(window);
    const url = new URL(guard?.href ?? location.href);
    const category = this.url.read("category");
    if (address.productId === null) {
      url.pathname = `${dashboardPath.basePath}/products/editor/new`;
      if (category !== null) url.pathname += `/category/${encodePathSegment(category)}`;
    } else {
      url.pathname = `${dashboardPath.basePath}${productAddress(address.productId, category)}`;
    }
    if (address.field) url.searchParams.set("field", address.field);
    else url.searchParams.delete("field");
    if (url.href === (guard?.href ?? location.href)) return;

    const before = this.#current;
    const key = editorKey(address);
    // A clean guarded write publishes immediately, while the dialog is already opening.
    this.#current = key;
    if (guard) {
      void guard.write(url);
      if (guard.href !== url.href) {
        this.#current = before;
        return;
      }
      const { epoch, index } = guard.position;
      if (epoch !== this.#epoch) this.#pushed.clear();
      else for (const entry of this.#pushed.keys()) if (entry >= index) this.#pushed.delete(entry);
      this.#epoch = epoch;
      this.#pushed.set(index, key);
    } else {
      history.pushState(
        { ...Object(history.state), [entryMarker]: { owner: this.#owner, key } },
        "",
        url,
      );
    }
  }

  close({ replace = false } = {}): void {
    this.#deferred = null;
    if (this.url.read("dashboard") !== "products") return;
    const address = this.#read();
    if (!replace && address !== null && this.#owns(editorKey(address))) {
      history.back();
    } else {
      void this.url.write({ product: null, editor: null, [variantEditor]: null }, true, ["field"]);
      this.#current = editorKey(this.#read());
    }
  }

  #read(): ProductsEditorAddress | null {
    const productId = this.url.read("product");
    if (productId !== null) {
      const field = new URL(navigationGuardFor(window)?.href ?? location.href).searchParams.get(
        "field",
      );
      return { productId, field: field === "image" ? field : undefined };
    }
    return this.url.read("editor") === "new" ? { productId: null } : null;
  }

  #owns(key: string): boolean {
    const position = navigationGuardFor(window)?.position;
    if (position) return position.epoch === this.#epoch && this.#pushed.get(position.index) === key;
    const entry = history.state?.[entryMarker];
    return entry?.owner === this.#owner && entry.key === key;
  }
}
