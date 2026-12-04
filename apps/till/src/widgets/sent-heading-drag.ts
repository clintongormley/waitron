import {
  createDragCopy,
  placeDragCopyBelowPointer,
} from "@waitron/ui/src/components/wt-drag-copy.js";
import { scrollAncestors } from "@waitron/ui/src/reorder-table.js";

export interface HeldOrder {
  scope: string;
  billId: string;
  revision: number;
  ids: string[];
}

export function sameHeldOrder(current: HeldOrder | undefined, expected: HeldOrder): boolean {
  return (
    current !== undefined &&
    current.scope === expected.scope &&
    current.billId === expected.billId &&
    current.revision === expected.revision &&
    current.ids.length === expected.ids.length &&
    current.ids.every((id, index) => id === expected.ids[index])
  );
}

export function scrollHeldHeading(host: HTMLElement, dy: number): void {
  const parents = scrollAncestors(host).slice(1);
  for (const target of [...parents, document.scrollingElement]) {
    if (!(target instanceof HTMLElement)) continue;
    if (
      target !== document.scrollingElement &&
      !/auto|scroll/.test(getComputedStyle(target).overflowY)
    )
      continue;
    const before = target.scrollTop;
    target.scrollTop -= dy;
    if (target.scrollTop !== before) return;
  }
}

interface HeadingPress {
  id: string;
  heading: HTMLElement;
  expected: HeldOrder;
}

export class HeldHeadingDrag {
  #copy?: HTMLElement;
  #source?: HTMLElement;
  #target?: HTMLElement;

  move(root: ShadowRoot, press: HeadingPress, x: number, y: number): void {
    if (!this.#copy) {
      this.#source = press.heading.closest<HTMLElement>("[data-held-group]")!;
      this.#copy = createDragCopy(root, press.heading.textContent!.trim(), { grip: false });
      this.#source.setAttribute("data-dragging", "");
    }
    const box = this.#source!.getBoundingClientRect();
    const inset = Number.parseFloat(getComputedStyle(this.#copy).getPropertyValue("--wt-space-3"));
    placeDragCopyBelowPointer(this.#copy, y, box.left + inset, box.width - 2 * inset);
    const drop = this.destination(root, press, x, y);
    if (this.#target !== drop?.group) this.#target?.removeAttribute("data-drop-position");
    this.#target = drop?.group;
    if (drop) drop.group.setAttribute("data-drop-position", drop.after ? "after" : "before");
  }

  destination(root: ShadowRoot, press: HeadingPress, x: number, y: number) {
    if (!this.#copy) return;
    const hit = root.elementFromPoint(x, y);
    const heading =
      hit?.closest<HTMLElement>("[data-group-drag]") ??
      hit?.closest("wt-course-heading")?.querySelector<HTMLElement>("[data-group-drag]");
    if (!heading) return;
    const { ids } = press.expected;
    const index = ids.indexOf(heading.dataset.groupDrag!);
    if (index < 0) return;
    const rect = heading.getBoundingClientRect();
    const after = y >= rect.top + rect.height / 2;
    const gap = index + Number(after);
    const from = ids.indexOf(press.id);
    const to = gap - Number(from < gap);
    if (to !== from)
      return { group: heading.closest<HTMLElement>("[data-held-group]")!, to, after };
  }

  clear(): void {
    this.#source?.removeAttribute("data-dragging");
    this.#target?.removeAttribute("data-drop-position");
    this.#copy?.remove();
    this.#source = this.#target = this.#copy = undefined;
  }
}
