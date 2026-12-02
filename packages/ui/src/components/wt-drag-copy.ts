import { css } from "lit";
import "./wt-icon.js";

export const dragCopyStyles = css`
  .drag-copy {
    position: fixed;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    box-sizing: border-box;
    padding: var(--wt-space-1) var(--wt-space-3);
    border-radius: var(--wt-radius-md);
    outline: var(--wt-field-line-width-active) solid var(--wt-color-primary);
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    box-shadow: var(--wt-shadow-2);
    rotate: -1.5deg;
    overflow-wrap: anywhere;
    pointer-events: none;
  }
  .drag-copy wt-icon {
    flex: none;
  }
`;

export const dragGapStyles = css`
  content: "";
  position: absolute;
  inset: var(--wt-space-1) var(--wt-space-2);
  right: calc(var(--wt-space-2) + var(--drag-gap-end, 0px));
  border: var(--wt-field-line-width-active) dashed var(--wt-color-border);
  border-radius: var(--wt-radius-md);
  background: var(--wt-color-bg);
  pointer-events: none;
`;

export function createDragCopy(parent: ShadowRoot | HTMLElement, label: string): HTMLElement {
  const copy = document.createElement("div");
  copy.className = "drag-copy";
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  const icon = document.createElement("wt-icon");
  icon.name = "grip";
  const text = document.createElement("span");
  text.textContent = label;
  copy.append(icon, text);
  parent.append(copy);
  return copy;
}

export function placeDragCopy(
  copy: HTMLElement,
  y: number,
  bounds: DOMRectReadOnly,
  width: number,
  height: number,
): void {
  copy.style.left = `${bounds.left}px`;
  copy.style.width = `${Math.min(width, bounds.width)}px`;
  copy.style.height = `${height}px`;
  copy.style.top = `${Math.max(bounds.top, Math.min(y - height / 2, bounds.bottom - height))}px`;
}
