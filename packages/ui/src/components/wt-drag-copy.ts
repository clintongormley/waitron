import { css } from "lit";
import "./wt-icon.js";

export const dragCopyPaint = css`
  border-radius: var(--wt-radius-md);
  outline: var(--wt-field-line-width-active) solid var(--wt-color-primary);
  background: var(--wt-color-surface);
  box-shadow: var(--wt-shadow-2);
  rotate: -1.5deg;
`;

export const dragGapBorder = css`
  border: var(--wt-field-line-width-active) dashed var(--wt-color-border);
  border-radius: var(--wt-radius-md);
`;

export const dragTargetBorder = css`var(--wt-field-line-width-active) dashed var(--wt-color-primary)`;

export const dragGapStyles = css`
  content: "";
  position: absolute;
  inset: var(--wt-space-1) var(--wt-space-2);
  left: calc(var(--wt-space-2) + var(--drag-row-left, 0px));
  right: calc(var(--wt-space-2) + var(--drag-row-right, var(--drag-gap-end, 0px)));
  ${dragGapBorder}
  background: var(--wt-color-bg);
  pointer-events: none;
`;

export const dragCopyStyles = css`
  .drag-copy {
    position: fixed;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    box-sizing: border-box;
    padding: var(--wt-space-1) var(--wt-space-3);
    ${dragCopyPaint}
    color: var(--wt-color-text);
    overflow-wrap: anywhere;
    pointer-events: none;
  }
  .drag-copy wt-icon {
    flex: none;
  }
  .drag-copy[data-whole-tile] {
    display: grid;
    padding: 0;
    background: transparent;
  }
  [data-drag-gap="tile"]::after {
    ${dragGapStyles}
    inset: 0;
  }
`;

export function createDragCopy(
  parent: ShadowRoot | HTMLElement,
  label: string,
  { grip = true } = {},
): HTMLElement {
  const copy = document.createElement("div");
  copy.className = "drag-copy";
  copy.setAttribute("aria-hidden", "true");
  copy.inert = true;
  if (grip) {
    const icon = document.createElement("wt-icon");
    icon.name = "grip";
    copy.append(icon);
  }
  const text = document.createElement("span");
  text.textContent = label;
  copy.append(text);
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

export function placeDragCopyBelowPointer(
  copy: HTMLElement,
  y: number,
  left: number,
  maxWidth: number,
): void {
  copy.style.left = `${left}px`;
  copy.style.maxWidth = `${maxWidth}px`;
  copy.style.top = `calc(${y}px + var(--drag-copy-pointer-gap, var(--wt-space-5)))`;
}

// A pinned cell can stay in view when the row extends beyond the table's scroll area.
export function fitDragRowPaint(row: HTMLElement): number {
  const scroll = row.closest<HTMLElement>(".scroll")!;
  const box = row.getBoundingClientRect();
  const viewportLeft = scroll.getBoundingClientRect().left + scroll.clientLeft;
  row.style.setProperty("--drag-row-left", `${Math.max(0, viewportLeft - box.left)}px`);
  row.style.setProperty(
    "--drag-row-right",
    `${Math.max(0, box.right - viewportLeft - scroll.clientWidth)}px`,
  );
  return Math.max(box.left, viewportLeft);
}
