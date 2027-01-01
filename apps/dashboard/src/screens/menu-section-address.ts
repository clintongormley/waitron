import {
  DialogEntryHistory,
  encodePathSegment,
  navigationGuardFor,
  type UrlStateController,
} from "@waitron/ui";
import type { MenuStructure, MenuStructureNode } from "../api/menu-api.js";
import type { MenuStructureDraft } from "../widgets/menu-structure-draft.js";
import { clearCustomerStyle } from "./menu-window-address.js";
import {
  ProductVariantAddress,
  variantEditor,
  variantNavigationScopes,
} from "./product-variant-address.js";

const sectionEditor = "edit-section";
const placementEditor = "edit-placement";
const productEditor = "edit-product";
const productField = "product-field";
const editorKeys = [sectionEditor, placementEditor, productEditor] as const;
type EditorKey = (typeof editorKeys)[number];
type FolderEditorKey = Exclude<EditorKey, typeof productEditor>;
type Editor = { key: EditorKey; id: string; field?: "image"; variant?: string };
const clearEditors = {
  [sectionEditor]: null,
  [placementEditor]: null,
  [productEditor]: null,
  [productField]: null,
  [variantEditor]: null,
};
export const clearStructureAddress = {
  section: null,
  "price-filter": null,
  patch: null,
  "patch-item": null,
  ...clearCustomerStyle,
  ...clearEditors,
};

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

export function listIdOf(
  structure: MenuStructure | null,
  trail: MenuStructureNode[],
): string | null {
  const last = trail.at(-1);
  return last?.ref.kind === "section" ? last.ref.sectionId : (structure?.rootSectionId ?? null);
}

/** Every place `listId` appears in the structure, as that place's nodes. */
export function placesOf(structure: MenuStructure | null, listId: string): MenuStructureNode[][] {
  if (!structure) return [];
  if (listId === structure.rootSectionId) return [structure.nodes];
  const find = (nodes: readonly MenuStructureNode[]): MenuStructureNode[] | undefined => {
    for (const node of nodes) {
      if (node.ref.kind !== "section" || node.includedMenuId) continue;
      if (node.ref.sectionId === listId) return node.children ?? [];
      const found = find(node.children ?? []);
      if (found) return found;
    }
    return undefined;
  };
  const found = find(structure.nodes);
  return found ? [found] : [];
}

export function structurePath(
  menu: string,
  section: string | null,
  filter: "clashes" | null,
  editor: Editor | null,
): string {
  return (
    `/menus/menu/${encodePathSegment(menu)}/view/structure` +
    (section === null ? "" : `/section/${encodePathSegment(section)}`) +
    (filter === null ? "" : `/filter/${filter}`) +
    (editor === null ? "" : `/${editor.key}/${encodePathSegment(editor.id)}`) +
    (editor?.field === "image" ? `/${productField}/image` : "") +
    (editor?.variant === undefined ? "" : `/${variantEditor}/${encodePathSegment(editor.variant)}`)
  );
}

function withoutEditor(pathname: string): string {
  const parts = pathname.split("/");
  for (let index = parts.length - 2; index >= 2; index--) {
    if (index % 2 === 0 && Object.hasOwn(clearEditors, parts[index]!)) parts.splice(index, 2);
  }
  return parts.join("/");
}

export class MenuStructureAddress {
  readonly variants: ProductVariantAddress;
  readonly #history: Record<EditorKey, DialogEntryHistory>;
  #linked: Editor | null = null;

  constructor(private readonly url: UrlStateController) {
    this.variants = new ProductVariantAddress(url, productEditor);
    this.#history = {
      [sectionEditor]: new DialogEntryHistory(url, sectionEditor),
      [placementEditor]: new DialogEntryHistory(url, placementEditor),
      [productEditor]: new DialogEntryHistory(url, productEditor),
    };
  }

  get editor(): Editor | null {
    for (const key of editorKeys) {
      const id = this.url.read(key);
      if (id !== null) {
        const field = key === productEditor && this.url.read(productField) === "image";
        const variant = key === productEditor ? this.variants.read(id) : null;
        return { key, id, field: field ? "image" : undefined, variant: variant ?? undefined };
      }
    }
    return null;
  }

  get needsNormalization(): boolean {
    const field = this.url.read(productField);
    return (
      editorKeys.filter((key) => this.url.read(key) !== null).length > 1 ||
      (field !== null && this.editor?.field !== field) ||
      (this.url.read(variantEditor) !== null && this.editor?.key !== productEditor)
    );
  }

  fields(keep: boolean) {
    const editor = keep ? this.editor : null;
    return editor
      ? {
          ...clearEditors,
          [editor.key]: editor.id,
          [productField]: editor.field ?? null,
          [variantEditor]: editor.variant ?? null,
        }
      : clearEditors;
  }

  href(key: EditorKey, id: string, field?: "image"): string | null {
    const menu = this.url.read("menu");
    if (menu === null || this.url.read("view") !== "structure") return null;
    return structurePath(
      menu,
      this.url.read("section"),
      this.url.read("price-filter") === "clashes" ? "clashes" : null,
      { key, id, field },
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

  open(key: FolderEditorKey, id: string): Promise<void> {
    return this.#history[key].push(
      id,
      Object.keys(clearEditors).filter((other) => other !== key),
    );
  }

  async close(key: EditorKey): Promise<void> {
    const editor = this.editor;
    if (editor?.key === key) await this.#history[key].close(editor.id);
  }

  get product(): Pick<Editor, "id" | "field" | "variant"> | null {
    const editor = this.editor;
    return this.url.read("view") === "structure" && editor?.key === productEditor ? editor : null;
  }

  openProduct(id: string, field: "image" | undefined): Promise<void> {
    const history = this.#history[productEditor];
    const current = this.product;
    return history.writeStep(
      id,
      { ...clearEditors, [productField]: field ?? null },
      { start: current === null, replace: current !== null && !history.owns(current.id) },
    );
  }

  closeProduct(): void {
    const current = this.product;
    if (current) void this.#history[productEditor].close(current.id, [productField, variantEditor]);
  }

  clearMissing(): void {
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
  restore(
    draft: MenuStructureDraft,
    missing: (key: FolderEditorKey) => void,
  ): Editor | null | undefined {
    const editor = this.url.read("view") === "structure" ? this.editor : null;
    if (editor === null || editor.key === productEditor) {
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
      this.clearMissing();
      return null;
    }
    if (alreadyOpen) return undefined;
    return (this.#linked = editor);
  }

  scopes(destination: URL, root: ParentNode): readonly object[] | undefined {
    if (this.url.read("dashboard") !== "menus" || this.url.read("view") !== "structure")
      return undefined;
    const variantScopes = variantNavigationScopes(destination, root);
    if (variantScopes !== undefined) return variantScopes;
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
        '[data-test="section-form"], [data-test="include-folder-form"], dashboard-product-editor',
      ),
    ).filter((form) => form.open);
  }
}
