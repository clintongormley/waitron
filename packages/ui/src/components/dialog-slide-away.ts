import { css } from "lit";
import { endLeaving, layerGone, layerLeaving, leaveLayer } from "../leaving-layer.js";
import type { EscapeMark } from "./escape-mark.js";

/** Where the page sends a sheet that Escape closes (`slideAway`); the frost fades over whatever fade
 * in its page gives it. */
export const slideStyles = css`
  @media (prefers-reduced-motion: no-preference) {
    dialog[data-leaving] {
      translate: var(--wt-dialog-leave-translate, none);
      opacity: var(--wt-dialog-leave-opacity, 1);
      transition-property: translate, opacity;
      transition-duration: var(--wt-duration-move);
      transition-timing-function: ease-in;
    }
    dialog[data-leaving]::backdrop {
      opacity: 0 !important;
      transition: opacity var(--wt-duration-move) ease-in !important;
    }
  }
`;

/** A rising `wt-full-screen-panel` in `host`, or else `dialog` itself, which a sheet's page can give
 * a slide. */
export function dialogSheet(host: HTMLElement, dialog: HTMLDialogElement): HTMLElement {
  return host.querySelector<HTMLElement>("wt-full-screen-panel[rising]") ?? dialog;
}

/** While `dialog` slides away, what settles once it has gone. Otherwise, if `escaped` is on, calls
 * `takeOut`, closes `dialog` now, no longer modal, and keeps it drawn, inert, while its sheet slides
 * away; calls `closed` in a microtask and answers what settles once the sheet has gone. */
export function slideDialogAway(
  host: HTMLElement,
  dialog: HTMLDialogElement,
  escaped: EscapeMark,
  takeOut: () => void,
  closed: () => void,
): Promise<void> | undefined {
  if (dialog && layerLeaving(dialog)) return layerGone(dialog);
  if (!escaped.on || !dialog?.open) return undefined;
  escaped.set(false);
  takeOut();
  dialog.close();
  dialog.popover = "manual";
  dialog.showPopover();
  queueMicrotask(closed);
  const sheet = dialogSheet(host, dialog);
  // Shown again, it would start its slide in afresh, from below.
  for (const run of [...dialog.getAnimations({ subtree: true }), ...sheet.getAnimations()])
    if ([dialog, sheet].some((each) => each === (run.effect as KeyframeEffect).target))
      run.finish();
  leaveLayer(dialog, sheet);
  const gone = layerGone(dialog);
  if (gone) void gone.then(() => dialog.removeAttribute("popover"));
  else dialog.removeAttribute("popover");
  return gone;
}

/** Ends `dialog`'s slide away, if it has one, before it opens again. */
export function endDialogSlide(dialog: HTMLDialogElement): void {
  endLeaving(dialog);
  dialog.removeAttribute("popover");
}
