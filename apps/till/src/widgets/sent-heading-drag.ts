import {
  createDragCopy,
  placeDragCopyBelowPointer,
} from "@waitron/ui/src/components/wt-drag-copy.js";

import type { SentReorderDetail } from "./sent-orders.js";

interface HeadingPress {
  id: string;
  heading: HTMLElement;
  expected: SentReorderDetail["expected"];
}

export class HeldHeadingDrag {
  #copy?: HTMLElement;
  #source?: HTMLElement;
  #target?: Element;

  move(root: ShadowRoot, press: HeadingPress, x: number, y: number): void {
    if (!this.#copy) {
      this.#source = press.heading.closest<HTMLElement>("[data-held-group]")!;
      this.#copy = createDragCopy(root, press.heading.textContent!.trim(), { grip: false });
      const { color, font, letterSpacing, textTransform } = getComputedStyle(press.heading);
      const height = `${press.heading.closest("wt-course-heading")!.clientHeight}px`;
      Object.assign(this.#copy.style, { color, font, letterSpacing, textTransform, height });
      this.#source.setAttribute("data-dragging", "");
    }
    const box = this.#source!.getBoundingClientRect();
    const inset = Number.parseFloat(getComputedStyle(this.#copy).getPropertyValue("--wt-space-3"));
    const width = box.width - 2 * inset;
    this.#copy.style.width = `${width}px`;
    placeDragCopyBelowPointer(this.#copy, y, box.left + inset, width);
    const drop = this.destination(root, press, x, y);
    if (drop) {
      const dishes = drop.group.querySelector("ul")!.getBoundingClientRect();
      const overlap = this.#copy.getBoundingClientRect().bottom - dishes.top;
      if (overlap > 0) this.#copy.style.top = `calc(${this.#copy.style.top} - ${overlap}px)`;
    }
    const previous = drop?.group.previousElementSibling;
    const marker =
      drop && !drop.after && previous?.matches("[data-group-reminder]") ? previous : drop?.group;
    if (this.#target !== marker) this.#target?.removeAttribute("data-drop-position");
    this.#target = marker;
    if (drop) marker!.setAttribute("data-drop-position", drop.after ? "after" : "before");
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
