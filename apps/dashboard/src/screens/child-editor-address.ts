import {
  DialogEntryHistory,
  encodePathSegment,
  navigationGuardFor,
  type UrlStateController,
} from "@waitron/ui";

function currentAddress(): URL {
  return new URL(navigationGuardFor(window)?.href ?? location.href);
}

export function withoutChild(pathname: string, ...childKeys: string[]): string {
  const parts = pathname.split("/");
  for (let index = parts.length - 2; index >= 2; index--) {
    if (index % 2 === 0 && childKeys.includes(parts[index]!)) parts.splice(index, 2);
  }
  return parts.join("/");
}

export class ChildEditorAddress {
  readonly #history: DialogEntryHistory;

  constructor(
    private readonly url: UrlStateController,
    private readonly parentKey: string,
    private readonly childKey: string,
    private readonly syncStandalone?: () => void,
  ) {
    this.#history = new DialogEntryHistory(url, childKey);
  }

  read(parent: string | null): string | null {
    return parent !== null && this.url.read(this.parentKey) === parent
      ? this.url.read(this.childKey)
      : null;
  }

  href(parent: string, id: string): string | null {
    if (this.url.read(this.parentKey) !== parent) return null;
    const url = currentAddress();
    url.pathname = `${withoutChild(url.pathname, this.childKey)}/${this.childKey}/${encodePathSegment(id)}`;
    return `${url.pathname}${url.search}${url.hash}`;
  }

  open(id: string): void {
    void this.#history.push(id);
    if (!navigationGuardFor(window)) this.syncStandalone?.();
  }

  close(id: string): void {
    void this.#history.close(id);
    if (!navigationGuardFor(window)) this.syncStandalone?.();
  }

  reject(id: string): void {
    // Replacing an owned child entry would leave two identical parent addresses in history.
    if (this.#history.owns(id)) this.close(id);
    else this.clear();
  }

  clear(): void {
    if (this.url.read(this.childKey) === null) return;
    const guard = navigationGuardFor(window);
    if (!guard) {
      void this.url.write({ [this.childKey]: null }, true);
      this.syncStandalone?.();
      return;
    }
    const url = currentAddress();
    url.pathname = withoutChild(url.pathname, this.childKey);
    guard.rewrite(url);
  }
}

type EditorForm = HTMLElement & { open: boolean };

/** `childKeys` are the words as the address writes them. */
export function childNavigationScopes(
  destination: URL,
  childKeys: string | readonly string[],
  findForms: () => EditorForm | readonly EditorForm[] | null | undefined,
): readonly object[] | undefined {
  const keys = [childKeys].flat();
  const current = currentAddress();
  if (
    destination.origin !== current.origin ||
    destination.search !== current.search ||
    destination.hash !== current.hash ||
    destination.pathname === current.pathname ||
    withoutChild(destination.pathname, ...keys) !== withoutChild(current.pathname, ...keys)
  )
    return undefined;
  return [findForms() ?? []].flat().filter((form) => form.open);
}
