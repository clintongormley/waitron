import {
  DialogEntryHistory,
  encodePathSegment,
  navigationGuardFor,
  type UrlStateController,
} from "@waitron/ui";
import type { MenuStructureNode } from "../api/menu-api.js";
import type { MenuStructureDraft } from "../widgets/menu-structure-draft.js";

const sectionEditor = "edit-section";
const placementEditor = "edit-placement";
type EditorKey = typeof sectionEditor | typeof placementEditor;
type Editor = { key: EditorKey; id: string };
const editorKeys = [sectionEditor, placementEditor] as const;
const clearEditors = { [sectionEditor]: null, [placementEditor]: null };
export const clearStructureAddress = { section: null, "price-filter": null, ...clearEditors };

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
  editor: Editor | null,
): string {
  return (
    `/menus/menu/${encodePathSegment(menu)}/view/structure` +
    (section === null ? "" : `/section/${encodePathSegment(section)}`) +
    (filter === null ? "" : `/filter/${filter}`) +
    (editor === null ? "" : `/${editor.key}/${encodePathSegment(editor.id)}`)
  );
}

function withoutEditor(pathname: string): string {
  const parts = pathname.split("/");
  for (let index = parts.length - 2; index >= 2; index--) {
    if (index % 2 === 0 && (parts[index] === sectionEditor || parts[index] === placementEditor))
      parts.splice(index, 2);
  }
  return parts.join("/");
}

export class MenuStructureAddress {
  readonly #history: Record<EditorKey, DialogEntryHistory>;
  #linked: Editor | null = null;

  constructor(private readonly url: UrlStateController) {
    this.#history = {
      [sectionEditor]: new DialogEntryHistory(url, sectionEditor),
      [placementEditor]: new DialogEntryHistory(url, placementEditor),
    };
  }

  get editor(): Editor | null {
    for (const key of editorKeys) {
      const id = this.url.read(key);
      if (id !== null) return { key, id };
    }
    return null;
  }

  get hasBothEditors(): boolean {
    return editorKeys.every((key) => this.url.read(key) !== null);
  }

  fields(keep: boolean) {
    const editor = keep ? this.editor : null;
    return editor ? { ...clearEditors, [editor.key]: editor.id } : clearEditors;
  }

  href(key: EditorKey, id: string): string | null {
    const menu = this.url.read("menu");
    if (menu === null || this.url.read("view") !== "structure") return null;
    return structurePath(
      menu,
      this.url.read("section"),
      this.url.read("price-filter") === "clashes" ? "clashes" : null,
      { key, id },
    );
  }

  rewrite(menu: string, section: string | null, filter: "clashes" | null): void {
    const guard = navigationGuardFor(window);
    if (!guard) {
      void this.url.write({ section, "price-filter": filter, ...this.fields(true) }, true);
      return;
    }
    const next = new URL(guard.href);
    const pathname = structurePath(menu, section, filter, this.editor);
    if (next.pathname === pathname) return;
    next.pathname = pathname;
    guard.rewrite(next);
  }

  open(key: EditorKey, id: string): Promise<void> {
    return this.#history[key].push(
      id,
      editorKeys.filter((other) => other !== key),
    );
  }

  async close(key: EditorKey): Promise<void> {
    const editor = this.editor;
    if (editor?.key === key) await this.#history[key].close(editor.id);
  }

  #clearMissing(): void {
    const guard = navigationGuardFor(window);
    if (!guard) {
      void this.url.write(clearEditors, true);
      return;
    }
    const next = new URL(guard.href);
    next.pathname = withoutEditor(next.pathname);
    guard.rewrite(next);
  }

  /** undefined leaves the current form alone, null closes a form opened by its address. */
  restore(draft: MenuStructureDraft, missing: (key: EditorKey) => void): Editor | null | undefined {
    const editor = this.url.read("view") === "structure" ? this.editor : null;
    if (editor === null) {
      if (this.#linked === null) return undefined;
      this.#linked = null;
      return null;
    }
    if (draft.structure === null) return undefined;
    const { key, id } = editor;
    const alreadyOpen = this.#linked?.key === key && this.#linked.id === id;
    const available =
      key === sectionEditor
        ? draft.hasSavedSection(id) &&
          ownedSections(draft.structure.nodes).some(({ sectionId }) => sectionId === id)
        : (alreadyOpen || draft.hasSavedPlacement(id)) && draft.includePlacement(id) !== undefined;
    if (!available) {
      missing(key);
      this.#linked = null;
      this.#clearMissing();
      return null;
    }
    if (alreadyOpen) return undefined;
    return (this.#linked = editor);
  }

  scopes(destination: URL, root: ParentNode): readonly object[] | undefined {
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
    return Array.from(
      root.querySelectorAll<HTMLElement & { open: boolean }>(
        '[data-test="section-form"], [data-test="include-folder-form"]',
      ),
    ).filter((form) => form.open);
  }
}
