import { type TemplateResult, css, html } from "lit";
import { t } from "../i18n/t.js";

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
    border-radius: var(--wt-radius-md);
    outline: var(--wt-field-line-width-active) solid var(--wt-color-primary);
    outline-offset: 0;
    box-shadow: var(--wt-shadow-2);
    rotate: -1.5deg;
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
 * The copy of a dragged row that follows the finger, centred across it and hanging below it, so
 * the heading under the finger stays readable; over the bin it sits whole just above the bin, so
 * Remove stays readable. Nothing in it takes focus, and hit-testing passes through it.
 */
export class DraftLift {
  #element?: HTMLElement;
  #below = 0;
  #copyInset = 0;
  #aboveBin = 0;
  #headingGap = 0;
  #at = { x: 0, y: 0 };
  #bin?: Element;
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
    copy.querySelector(".draft-row-grip")!.append(grip);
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
    element.style.width = `${containerWidth(basketRoot.host)}px`;
    element.style.height = `${box.height}px`;
    lines.style.width = `${box.width - 2 * inset}px`;
    lines.style.marginInline = "auto";
    this.#element = element;
    parent.appendChild(element);
    this.#copyInset = copy.getBoundingClientRect().top - element.getBoundingClientRect().top;
    this.move(at);
  }

  move(at: { x: number; y: number }): void {
    this.#at = at;
    this.#place();
  }

  over(bin: Element | undefined, target: Element | undefined): void {
    this.#bin = bin;
    this.#target = target;
    this.#element?.toggleAttribute("over", bin !== undefined);
    this.#place();
  }

  hide(): void {
    this.#element?.remove();
    this.#element = undefined;
    this.#bin = undefined;
    this.#target = undefined;
  }

  #place(): void {
    const element = this.#element;
    if (element === undefined) return;
    const bin = this.#bin?.getBoundingClientRect();
    const x = bin === undefined ? this.#at.x : bin.left + bin.width / 2;
    const box = this.#target?.getBoundingClientRect();
    const overHeading = box !== undefined && this.#at.y >= box.top && this.#at.y <= box.bottom;
    const top =
      bin === undefined
        ? Math.max(
            this.#at.y + this.#below,
            overHeading ? box.bottom - this.#copyInset + this.#headingGap : 0,
          )
        : bin.top - this.#aboveBin - element.offsetHeight;
    element.style.left = `${x - element.offsetWidth / 2}px`;
    element.style.top = `${top}px`;
  }
}

function containerWidth(container: Element): number {
  const style = getComputedStyle(container);
  const edges = ["borderLeftWidth", "paddingLeft", "paddingRight", "borderRightWidth"] as const;
  return edges.reduce(
    (width, edge) => width - Number.parseFloat(style[edge]),
    container.getBoundingClientRect().width,
  );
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
