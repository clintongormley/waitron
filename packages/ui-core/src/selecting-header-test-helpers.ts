import "../test/row-actions-stand-in.js";
import { mountThemed, type Theme } from "./a11y-helpers.js";
import type { SelectingAction, WtSelectingHeader } from "./components/wt-selecting-header.js";

export const moveAvailableDelete: readonly SelectingAction[] = [
  { id: "move", label: "Move to…" },
  { id: "available", label: "Mark available" },
  { id: "delete", label: "Delete", destructive: true },
];
export const fourActions: readonly SelectingAction[] = [
  ...moveAvailableDelete.slice(0, 2),
  { id: "unavailable", label: "Mark unavailable" },
  ...moveAvailableDelete.slice(2),
];

/** An open dashboard bar in a pane `width` px wide, once it has folded; `state` replaces any of
 * its properties before it is first drawn open. A test that names which actions fold at a width
 * draws in `PHONE_FONT`: CI's own font is wider. */
export async function selectionBar(
  width: number,
  state: Partial<WtSelectingHeader> = {},
  theme?: Theme,
  fontFamily?: string,
): Promise<WtSelectingHeader> {
  const el = (await mountThemed(
    '<wt-selecting-header layout="dashboard">',
    theme,
  )) as WtSelectingHeader;
  el.parentElement!.style.inlineSize = `${width}px`;
  if (fontFamily) el.parentElement!.style.setProperty("--wt-font-family", fontFamily);
  Object.assign(el, {
    label: "2 selected",
    cancelLabel: "Cancel",
    moreLabel: "More actions",
    actions: moveAvailableDelete,
    open: true,
    ...state,
  });
  await el.updateComplete;
  return el;
}

export const part = (el: Element, selector: string): HTMLElement =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;
export const place = (el: Element, selector: string): DOMRect =>
  part(el, selector).getBoundingClientRect();
export const more = "wt-row-actions";
