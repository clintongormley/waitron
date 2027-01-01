import { decimal, toScale } from "@waitron/shared";
import type {
  DocumentMember,
  FrozenOffer,
  FrozenOfferedModifier,
  MenuDocument,
} from "@waitron/shared";
import { parseMenuPatch, patchFieldValue } from "@waitron/menu/src/menu-patch.js";
import type { MenuPatchChange, MenuPatchTarget } from "@waitron/menu/src/menu-patch-types.js";
/** `target` is null only for the group holding the extras and options lists. */
export interface PatchTreeNode {
  target: MenuPatchTarget | null;
  label: string;
  children: PatchTreeNode[];
}

const leaf = (target: MenuPatchTarget, label: string): PatchTreeNode => ({
  target,
  label,
  children: [],
});

function memberNodes(document: MenuDocument, members: readonly DocumentMember[]): PatchTreeNode[] {
  return members.flatMap((member): PatchTreeNode[] => {
    if (member.kind === "section")
      return [
        {
          target: { kind: "section", sectionId: member.sectionId },
          label: member.internalName,
          children: memberNodes(document, member.members),
        },
      ];
    if (member.kind !== "product") return [];
    const offer = document.offers[member.menuItemId];
    if (offer === undefined) return [];
    return [
      {
        target: { kind: "offer", menuItemId: member.menuItemId },
        label: offer.name,
        children: offer.variants.map((variant) =>
          leaf(
            { kind: "variant", menuItemId: member.menuItemId, variantId: variant.id },
            variant.name,
          ),
        ),
      },
    ];
  });
}

function* offersInMenuOrder(
  document: MenuDocument,
  members: readonly DocumentMember[],
): Generator<FrozenOffer> {
  for (const member of members)
    if (member.kind === "section") yield* offersInMenuOrder(document, member.members);
    else if (member.kind === "product" && document.offers[member.menuItemId] !== undefined)
      yield document.offers[member.menuItemId]!;
}

/** One node per list however many dishes offer it, in the order the menu first shows one. A dish's
 * copy of an extras list may hold only some of its items, so the node holds every item any copy
 * holds. */
function listNodes(document: MenuDocument): PatchTreeNode[] {
  const lists = new Map<string, { node: PatchTreeNode; seen: Set<string> }>();
  for (const offer of offersInMenuOrder(document, document.root.members))
    for (const list of offer.offeredModifiers as FrozenOfferedModifier[]) {
      const key = `${list.kind}:${list.id}`;
      let entry = lists.get(key);
      if (entry === undefined) {
        entry = {
          node: {
            target: { kind: "list", listKind: list.kind, listId: list.id },
            label: list.name,
            children: [],
          },
          seen: new Set(),
        };
        lists.set(key, entry);
      }
      const children =
        list.kind === "extras"
          ? list.items.map((item) => ({
              id: item.productId,
              node: leaf({ kind: "extra", listId: list.id, productId: item.productId }, item.name),
            }))
          : list.labels.map((label) => ({
              id: label.id,
              node: leaf({ kind: "option_label", listId: list.id, labelId: label.id }, label.name),
            }));
      for (const child of children)
        if (!entry.seen.has(child.id)) {
          entry.seen.add(child.id);
          entry.node.children.push(child.node);
        }
    }
  return [...lists.values()].map((entry) => entry.node);
}

/** The menu in document order, each dish holding its variants, then one group labelled
 * `listsLabel` holding every extras and options list, left out when there is none. */
export function patchTree(document: MenuDocument, listsLabel: string): PatchTreeNode[] {
  const lists = listNodes(document);
  return [
    ...memberNodes(document, document.root.members),
    ...(lists.length === 0 ? [] : [{ target: null, label: listsLabel, children: lists }]),
  ];
}

export function targetKey(target: MenuPatchTarget): string {
  switch (target.kind) {
    case "offer":
      return `offer:${target.menuItemId}`;
    case "variant":
      return `variant:${target.menuItemId}:${target.variantId}`;
    case "extra":
      return `extra:${target.listId}:${target.productId}`;
    case "option_label":
      return `option_label:${target.listId}:${target.labelId}`;
    case "list":
      return `list:${target.listKind}:${target.listId}`;
    case "section":
      return `section:${target.sectionId}`;
  }
}

const TRANSLATED = new Set(["customerName", "names", "description"]);

const changeKeyOf = (change: MenuPatchChange) => `${targetKey(change.target)}/${change.field}`;

export class MenuPatchDraft {
  private readonly staged = new Map<string, MenuPatchChange>();
  /** How many staged changes each target has, by `targetKey`. */
  private readonly perTarget = new Map<string, number>();
  constructor(private readonly document: MenuDocument) {}

  private stage(change: MenuPatchChange): void {
    const target = targetKey(change.target);
    const key = changeKeyOf(change);
    if (!this.staged.has(key)) this.perTarget.set(target, (this.perTarget.get(target) ?? 0) + 1);
    this.staged.set(key, change);
  }

  private unstage(key: string): void {
    const change = this.staged.get(key);
    if (change === undefined) return;
    this.staged.delete(key);
    const target = targetKey(change.target);
    const left = this.perTarget.get(target)! - 1;
    if (left === 0) this.perTarget.delete(target);
    else this.perTarget.set(target, left);
  }

  set(change: MenuPatchChange): void {
    const { target, field } = change;
    const live = patchFieldValue(this.document, target, field);
    let value: unknown;
    try {
      value = parseMenuPatch([change])[0]!.value;
    } catch {
      this.stage(change);
      return;
    }
    if (TRANSLATED.has(field)) {
      const before = (live ?? {}) as Record<string, string>;
      const edits = Object.entries(value as Record<string, string>).filter(
        ([language, text]) => text.trim() !== (before[language] ?? ""),
      );
      if (edits.length) this.stage({ ...change, value: Object.fromEntries(edits) });
      else this.clear(target, field);
    } else if ((field === "price" ? toScale(decimal(value as string), 2) : value) === live)
      this.clear(target, field);
    else this.stage(change);
  }

  clear(target: MenuPatchTarget, field: string): void {
    this.unstage(`${targetKey(target)}/${field}`);
  }

  changes(): MenuPatchChange[] {
    return [...this.staged.values()];
  }

  changed(target: MenuPatchTarget): boolean {
    return this.perTarget.has(targetKey(target));
  }
}
