import { CourseHeadingDragPaint } from "./course-heading-drag-paint.js";
import type { SentReorderDetail } from "./sent-orders.js";

interface HeadingPress {
  id: string;
  heading: HTMLElement;
  expected: SentReorderDetail["expected"];
}

export class HeldHeadingDrag {
  readonly #paint = new CourseHeadingDragPaint();
  #target?: Element;

  move(root: ShadowRoot, press: HeadingPress, x: number, y: number): void {
    this.#paint.move(
      root,
      press.heading.closest("wt-course-heading")!,
      press.heading,
      press.heading.closest("[data-held-group]")!,
      y,
    );
    const drop = this.destination(root, press, x, y);
    if (drop) {
      this.#paint.keepAbove(drop.group.querySelector("ul")!.getBoundingClientRect().top);
    }
    const previous = drop?.group.previousElementSibling;
    const marker =
      drop && !drop.after && previous?.matches("[data-group-reminder]") ? previous : drop?.group;
    if (this.#target !== marker) this.#target?.removeAttribute("data-drop-position");
    this.#target = marker;
    if (drop) marker!.setAttribute("data-drop-position", drop.after ? "after" : "before");
  }

  destination(root: ShadowRoot, press: HeadingPress, x: number, y: number) {
    if (!this.#paint.active) return;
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
    this.#paint.clear();
    this.#target?.removeAttribute("data-drop-position");
    this.#target = undefined;
  }
}
