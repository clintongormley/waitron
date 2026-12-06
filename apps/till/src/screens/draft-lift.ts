import { dragCopyPaint } from "@waitron/ui/src/components/wt-drag-copy.js";
import { type TemplateResult, css, html } from "lit";
import { t } from "../i18n/t.js";
import type { TillDragBin } from "../widgets/drag-bin.js";

/** Drawn over a lifted row, in its own shadow root beside the basket's styles. */
const LIFT_STYLES = css`
  :host {
    position: fixed;
    z-index: 3;
    pointer-events: none;
  }
  .order-lines {
    display: grid;
  }
  /* As specific as the basket's row rule, which would otherwise keep its inset line in place of the
     shadow. */
  :host .order-lines > .entry.draft-row {
    ${dragCopyPaint}
    outline-offset: 0;
  }
  :host([over]) .order-lines > .entry.draft-row {
    outline-color: var(--wt-color-danger);
  }
  .draft-row-grip {
    --wt-action-native-icon-color: var(--wt-color-text-muted);
  }
  /* The tick box's column is empty in the copy, so the quantity follows the grip. */
  :host .draft-row > .draft-row-open {
    grid-column: 2 / 4;
  }
`;

/**
 * The copy of a dragged row follows the finger vertically, staying inside the basket, so
 * the heading under the finger stays readable; over the bin it sits whole just above the bin, so
 * Remove stays readable. Nothing in it takes focus, and hit-testing passes through it.
 */
export class DraftLift {
  #element?: HTMLElement;
  #below = 0;
  #copyInset = 0;
  #copyBottom = 0;
  #aboveBin = 0;
  #headingGap = 0;
  #at = { x: 0, y: 0 };
  #bin: TillDragBin | null = null;
  #target?: Element;

  show(parent: Node, row: Element, at: { x: number; y: number }): void {
    this.hide();
    const box = row.getBoundingClientRect();
    const element = document.createElement("div");
    element.setAttribute("data-draft-lift", "");
    element.setAttribute("aria-hidden", "true");
    element.inert = true;
    const root = element.attachShadow({ mode: "open" });
    const basketRoot = row.getRootNode() as ShadowRoot;
    root.adoptedStyleSheets = [...basketRoot.adoptedStyleSheets, LIFT_STYLES.styleSheet!];
    const lines = document.createElement("div");
    lines.className = "order-lines";
    const copy = row.cloneNode(true) as Element;
    copy.removeAttribute("data-draft-dragging");
    copy.removeAttribute("data-last-added");
    copy.querySelector(".draft-row-lead")?.remove();
    for (const node of copy.querySelectorAll("[data-draft-row]")) {
      node.removeAttribute("data-draft-row");
      node.removeAttribute("data-line-detail");
    }
    // Nothing is assigned to the copy's slots, so the grip slot shows this fallback instead.
    const grip = document.createElement("wt-icon");
    grip.setAttribute("name", "column-grip");
    grip.setAttribute("size", "lg");
    copy.querySelector(".draft-row-grip")?.append(grip);
    lines.append(copy);
    root.append(lines);
    // The basket's styles make the lift their size container too, so it takes the basket's width
    // and the copy sits inset inside it: the copy's rows then lay out as the basket's do.
    const tokens = getComputedStyle(row);
    this.#headingGap = Number.parseFloat(tokens.getPropertyValue("--wt-space-1"));
    const inset = this.#headingGap * 2.5;
    // Clears half a one-line course heading and the copy's tilt.
    this.#below = Number.parseFloat(tokens.getPropertyValue("--wt-space-6"));
    this.#aboveBin = inset;
    const basket = row.closest("till-basket") ?? basketRoot.host;
    const content = basket.getBoundingClientRect();
    const edges = getComputedStyle(basket);
    const left = Number.parseFloat(edges.borderLeftWidth) + Number.parseFloat(edges.paddingLeft);
    const right = Number.parseFloat(edges.borderRightWidth) + Number.parseFloat(edges.paddingRight);
    element.style.left = `${content.left + left}px`;
    element.style.width = `${content.width - left - right}px`;
    element.style.height = `${box.height}px`;
    lines.style.width = `${box.width - 2 * inset}px`;
    lines.style.marginInline = "auto";
    this.#element = element;
    parent.appendChild(element);
    const copyBox = copy.getBoundingClientRect();
    const liftTop = element.getBoundingClientRect().top;
    this.#copyInset = copyBox.top - liftTop;
    this.#copyBottom = copyBox.bottom - liftTop;
    this.move(at);
  }

  move(at: { x: number; y: number }): void {
    this.#at = at;
    this.#place();
  }

  over(bin: TillDragBin | null, target: Element | undefined, removing: boolean): void {
    this.#bin = bin;
    this.#target = target;
    this.#element?.toggleAttribute("over", removing);
    this.#place();
  }

  hide(): void {
    this.#element?.remove();
    this.#element = undefined;
    this.#bin = null;
    this.#target = undefined;
  }

  #place(): void {
    const element = this.#element;
    if (element === undefined) return;
    const bin = this.#bin?.getBoundingClientRect();
    const box = this.#target?.getBoundingClientRect();
    const overHeading = box !== undefined && this.#at.y >= box.top && this.#at.y <= box.bottom;
    const top = Math.max(
      this.#at.y + this.#below,
      overHeading ? box.bottom - this.#copyInset + this.#headingGap : 0,
    );
    const above = bin ? bin.top - this.#aboveBin - element.offsetHeight : Infinity;
    const contentTop = this.#bin?.contentTop;
    const near =
      contentTop === undefined ? above : contentTop - this.#copyBottom - this.#headingGap;
    element.style.top = `${element.hasAttribute("over") ? above : Math.min(top, near)}px`;
  }
}

/** The drop target after the last course: dropping here starts a held course at the end. */
export function draftNewCourse(): TemplateResult {
  return html`<div class="draft-new-course" data-draft-new-course aria-hidden="true">
    <wt-icon name="menu-add" size="lg"></wt-icon>${t("table.new_course")}
  </div>`;
}

export const draftNewCourseStyles = css`
  .draft-new-course {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: calc(var(--wt-space-1) * 1.5);
    box-sizing: border-box;
    min-height: calc(var(--wt-tap-min) + var(--wt-space-1));
    margin: calc(var(--wt-space-1) * 2.5) var(--wt-space-3);
    /* The list's row gap already stands above it. */
    margin-top: calc(var(--wt-space-1) * 2.5 - var(--wt-space-3));
    border: var(--wt-field-line-width-active) dashed var(--wt-color-border);
    border-radius: calc(var(--wt-radius-sm) * 2.5);
    color: var(--wt-color-primary-text);
    --wt-action-native-icon-color: currentColor;
    font-weight: var(--wt-font-weight-bold);
  }
  .draft-new-course[dropping] {
    border-color: var(--wt-color-primary);
    background: var(--wt-color-surface-lifted);
  }
`;
