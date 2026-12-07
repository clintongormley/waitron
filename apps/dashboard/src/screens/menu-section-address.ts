import {
  DialogEntryHistory,
  encodePathSegment,
  navigationGuardFor,
  type UrlStateController,
} from "@waitron/ui";
import type { MenuStructureNode } from "../api/menu-api.js";
import type { MenuStructureDraft } from "../widgets/menu-structure-draft.js";

export const clearStructureAddress = { section: null, "price-filter": null, "edit-section": null };

export function ownedSections(
  nodes: readonly MenuStructureNode[],
  trail: readonly MenuStructureNode[] = [],
): { sectionId: string; trail: MenuStructureNode[] }[] {
  const seen = new Set<string>();
  return nodes
    .flatMap((node) => {
      if (node.includedMenuId || node.ref.kind !== "section") return [];
      const here = [...trail, node];
      return [
        { sectionId: node.ref.sectionId, trail: here },
        ...ownedSections(node.children ?? [], here),
      ];
    })
    .filter(({ sectionId }) => !seen.has(sectionId) && !!seen.add(sectionId));
}

function structurePath(
  menu: string,
  section: string | null,
  filter: "clashes" | null,
  editor: string | null,
): string {
  return (
    `/menus/menu/${encodePathSegment(menu)}/view/structure` +
    (section === null ? "" : `/section/${encodePathSegment(section)}`) +
    (filter === null ? "" : `/filter/${filter}`) +
    (editor === null ? "" : `/edit-section/${encodePathSegment(editor)}`)
  );
}

function withoutEditor(pathname: string): string {
  const parts = pathname.split("/");
  for (let index = 2; index + 1 < parts.length; index += 2)
    if (parts[index] === "edit-section") {
      parts.splice(index, 2);
      break;
    }
  return parts.join("/");
}

export class MenuSectionAddress {
  readonly #history: DialogEntryHistory;
  #linked: string | null = null;

  constructor(private readonly url: UrlStateController) {
    this.#history = new DialogEntryHistory(url, "edit-section");
  }

  get id(): string | null {
    return this.url.read("edit-section");
  }

  href(id: string): string | null {
    const menu = this.url.read("menu");
    if (menu === null || this.url.read("view") !== "structure") return null;
    return structurePath(
      menu,
      this.url.read("section"),
      this.url.read("price-filter") === "clashes" ? "clashes" : null,
      id,
    );
  }

  rewrite(menu: string, section: string | null, filter: "clashes" | null): void {
    const guard = navigationGuardFor(window);
    if (!guard) {
      void this.url.write({ section, "price-filter": filter }, true);
      return;
    }
    const next = new URL(guard.href);
    const pathname = structurePath(menu, section, filter, this.id);
    if (next.pathname === pathname) return;
    next.pathname = pathname;
    guard.rewrite(next);
  }

  open(id: string): Promise<void> {
    return this.#history.push(id);
  }

  async close(): Promise<void> {
    const id = this.id;
    if (id !== null) await this.#history.close(id);
  }

  #clearMissing(): void {
    const guard = navigationGuardFor(window);
    if (!guard) {
      void this.url.write({ "edit-section": null }, true);
      return;
    }
    const next = new URL(guard.href);
    next.pathname = withoutEditor(next.pathname);
    guard.rewrite(next);
  }

  /** undefined leaves the current form alone, null closes a form opened by its address. */
  restore(draft: MenuStructureDraft, missing: () => void): string | null | undefined {
    const id = this.url.read("view") === "structure" ? this.id : null;
    if (id === null) {
      if (this.#linked === null) return undefined;
      this.#linked = null;
      return null;
    }
    if (draft.structure === null) return undefined;
    if (
      !draft.hasSavedSection(id) ||
      !ownedSections(draft.structure.nodes).some(({ sectionId }) => sectionId === id)
    ) {
      missing();
      this.#linked = null;
      this.#clearMissing();
      return null;
    }
    if (id === this.#linked) return undefined;
    return (this.#linked = id);
  }

  scopes(destination: URL, form: object | null | undefined): readonly object[] | undefined {
    if (this.url.read("dashboard") !== "menus" || this.url.read("view") !== "structure")
      return undefined;
    const current = new URL(navigationGuardFor(window)?.href ?? location.href);
    if (
      destination.origin !== current.origin ||
      destination.search !== current.search ||
      destination.hash !== current.hash ||
      destination.pathname === current.pathname ||
      withoutEditor(destination.pathname) !== withoutEditor(current.pathname)
    )
      return undefined;
    return form ? [form] : [];
  }
}
