import { DialogEntryHistory, navigationGuardFor, type UrlStateController } from "@waitron/ui";
import type { MenuSummary } from "../api/menu-api.js";
import { menuPatchPath } from "../navigation.js";

const patchKey = "patch";
const itemKey = "patch-item";

export const clearCustomerStyle = { style: null, "style-edit": null };

export function namesCustomerStyle(url: UrlStateController): boolean {
  return Object.keys(clearCustomerStyle).some((key) => url.read(key) !== null);
}

interface PatchRestored {
  menu: { id: string; name: string } | null;
  refusal: "menus.unavailable" | "menus.link_unavailable" | null;
}

/** The Menus list's live menu window, open while the address names its menu. */
export class MenuPatchAddress {
  readonly #history: DialogEntryHistory;
  /** Kept until the address drops it, so a list read after Close does not reopen the window. */
  #opened: string | null = null;

  constructor(
    private readonly url: UrlStateController,
    private readonly check: () => void,
  ) {
    this.#history = new DialogEntryHistory(url, patchKey);
  }

  open(id: string): void {
    void this.#history.push(id);
    this.#checkUnguarded();
  }

  close(id: string): void {
    void this.#history.close(id, [itemKey]);
    this.#checkUnguarded();
  }

  clear(): void {
    this.#opened = null;
    if (this.url.read(patchKey) !== null)
      void this.url.write({ [patchKey]: null, [itemKey]: null }, true);
  }

  /** undefined leaves the window as it is; `menus` is null until the list can be judged. */
  restore(menus: readonly MenuSummary[] | null): PatchRestored | undefined {
    const id = this.url.read(patchKey);
    if (id === this.#opened || (id !== null && menus === null)) return undefined;
    this.#opened = id;
    if (id === null) return { menu: null, refusal: null };
    const menu = menus!.find((listed) => listed.id === id && listed.active);
    if (menu && menu.kind !== "set_menu") return { menu: { id, name: menu.name }, refusal: null };
    this.clear();
    return { menu: null, refusal: menu ? "menus.unavailable" : "menus.link_unavailable" };
  }

  /** Without a guard, writing the address tells nobody. */
  #checkUnguarded(): void {
    if (!navigationGuardFor(window)) this.check();
  }
}

/** The item shown in the live menu window; an address naming another menu is left alone. */
export class MenuPatchItemAddress {
  constructor(private readonly url: UrlStateController) {}

  read(menuId: string): string | null {
    return this.url.read(patchKey) === menuId ? this.url.read(itemKey) : null;
  }

  /** Rewrites the address in place, which asks nothing about the window's unsaved changes. */
  follow(menuId: string, item: string | null): void {
    if (this.url.read(patchKey) !== menuId || this.url.read(itemKey) === item) return;
    const guard = navigationGuardFor(window);
    const next = new URL(guard?.href ?? location.href);
    next.pathname = menuPatchPath(menuId, item ?? undefined);
    if (guard) guard.rewrite(next);
    else history.replaceState(history.state, "", next);
  }
}
