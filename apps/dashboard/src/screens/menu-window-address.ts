import { DialogEntryHistory, navigationGuardFor, type UrlStateController } from "@waitron/ui";
import type { MenuSummary } from "../api/menu-api.js";
import { menuPatchPath, venueDefaultStyle } from "../navigation.js";
import type { MenuCustomerStyleDialog } from "../widgets/menu-customer-style-dialog.js";
import { childNavigationScopes, withoutChild } from "./child-editor-address.js";

const patchKey = "patch";
const itemKey = "patch-item";

const styleKey = "style";
const styleEditKey = "style-edit";
const styleWords = ["style", "edit"];
export const clearCustomerStyle = { [styleKey]: null, [styleEditKey]: null };

export function namesCustomerStyle(url: UrlStateController): boolean {
  return Object.keys(clearCustomerStyle).some((key) => url.read(key) !== null);
}

/** Clears the words in place, which asks nothing about unsaved work. */
export function dropCustomerStyle(url: UrlStateController): void {
  const guard = navigationGuardFor(window);
  if (!guard) return void url.write(clearCustomerStyle, true);
  const address = new URL(guard.href);
  address.pathname = withoutChild(address.pathname, ...styleWords);
  guard.rewrite(address);
}

export function customerStyleWindow(root: ParentNode) {
  return root.querySelector<MenuCustomerStyleDialog>("dashboard-menu-customer-style-dialog");
}

/** What leaving asks about when only the style window's words change. */
export function customerStyleScopes(destination: URL, root: ParentNode) {
  return childNavigationScopes(destination, styleWords, () => customerStyleWindow(root));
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

export interface CustomerStyleTarget {
  /** Null for the venue default. */
  styleId: string | null;
  rename: boolean;
}

/** The style open in the Customer menu style window, on Menus and on Set menus. Every change is
 * left out while the address is not this menu's Customer menu tab. */
export class CustomerStyleAddress {
  readonly #history: DialogEntryHistory;
  /** The words last acted on, so a redraw before Close has changed the address does not reopen. */
  #seen: string | null = null;

  constructor(
    private readonly url: UrlStateController,
    private readonly menuId: () => string,
    private readonly check: () => void,
  ) {
    this.#history = new DialogEntryHistory(url, styleKey);
  }

  get #here(): boolean {
    const set = this.url.read("dashboard") === "set-menus";
    return (
      this.url.read(set ? "setMenu" : "menu") === this.menuId() &&
      this.url.read("view") === (set ? "customer" : "customer-menu")
    );
  }

  read(): CustomerStyleTarget | null {
    const style = this.#here ? this.url.read(styleKey) : null;
    if (style === null) return null;
    return {
      styleId: style === venueDefaultStyle ? null : style,
      rename: this.url.read(styleEditKey) === "rename",
    };
  }

  open(styleId: string | null): boolean {
    if (!this.#here) return false;
    this.#seen = null;
    void this.#history.push(styleId ?? venueDefaultStyle, [styleEditKey]);
    this.check();
    return true;
  }

  /** Follows the window within its own history entry. */
  show({ styleId, rename }: CustomerStyleTarget): void {
    if (this.read() === null) return;
    void this.#history.writeStep(
      styleId ?? venueDefaultStyle,
      { [styleEditKey]: rename ? "rename" : null },
      { replace: true },
    );
  }

  close(): void {
    const target = this.read();
    if (target) void this.#history.close(target.styleId ?? venueDefaultStyle, [styleEditKey]);
  }

  /** undefined leaves the window as it is, null closes it. */
  restore(ready: boolean): CustomerStyleTarget | null | undefined {
    const target = this.read();
    const words = target && JSON.stringify(target);
    if (words === this.#seen || (target && !ready)) return undefined;
    this.#seen = words;
    return target;
  }
}
