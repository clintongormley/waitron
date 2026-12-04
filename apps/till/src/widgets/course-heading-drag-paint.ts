import { css } from "lit";
import {
  createDragCopy,
  dragCopyStyles,
  dragGapStyles,
  dragTargetBorder,
  placeDragCopyBelowPointer,
} from "@waitron/ui/src/components/wt-drag-copy.js";

export const courseHeadingDragStyles = css`
  ${dragCopyStyles}
  .drag-copy {
    --drag-copy-pointer-gap: var(--wt-space-6);
  }
  [data-course-drag-source] {
    position: relative;
    visibility: hidden;
  }
  [data-course-drag-source]::before {
    ${dragGapStyles}
    visibility: visible;
  }
  [data-drop-position]::after {
    content: "";
    position: absolute;
    inset-inline: calc(var(--wt-space-2) + var(--sent-reminder-bleed, 0px));
    border-block-start: ${dragTargetBorder};
    pointer-events: none;
  }
  [data-drop-position="before"]::after {
    top: 0;
  }
  [data-drop-position="after"]::after {
    bottom: 0;
  }
`;

export class CourseHeadingDragPaint {
  #copy?: HTMLElement;
  #source?: HTMLElement;

  get active(): boolean {
    return this.#copy !== undefined;
  }

  move(
    root: ShadowRoot,
    heading: HTMLElement,
    title: HTMLElement,
    group: Element,
    y: number,
  ): void {
    if (this.#source !== heading) {
      this.clear();
      this.#source = heading;
      this.#copy = createDragCopy(root, title.textContent!.trim(), { grip: false });
      const { color, font, letterSpacing, textTransform } = getComputedStyle(title);
      Object.assign(this.#copy.style, { color, font, letterSpacing, textTransform });
      heading.setAttribute("data-course-drag-source", "");
    }
    const copy = this.#copy!;
    if (copy.style.height === "") copy.style.height = `${heading.clientHeight}px`;
    const box = group.getBoundingClientRect();
    const inset = Number.parseFloat(getComputedStyle(copy).getPropertyValue("--wt-space-3"));
    const width = box.width - 2 * inset;
    copy.style.width = `${width}px`;
    placeDragCopyBelowPointer(copy, y, box.left + inset, width);
  }

  keepAbove(edge: number, overlapBottom = Infinity): void {
    const copy = this.#copy!;
    const { top, bottom } = copy.getBoundingClientRect();
    if (bottom > edge && top < overlapBottom) {
      copy.style.top = `calc(${copy.style.top} - ${bottom - edge}px)`;
    }
  }

  placeTitleBelow(edge: number): void {
    const copy = this.#copy!;
    copy.style.height = "";
    const offset = edge - copy.getBoundingClientRect().top;
    copy.style.top = `calc(${copy.style.top} + ${offset}px)`;
  }

  clear(): void {
    this.#source?.removeAttribute("data-course-drag-source");
    this.#copy?.remove();
    this.#source = this.#copy = undefined;
  }
}
