import { css } from "lit";
import { endLeaving, layerGone, layerLeaving, leaveLayer } from "../leaving-layer.js";
import type { EscapeMark } from "./escape-mark.js";
import type { WtDialog } from "./wt-dialog.js";

/** Where the page sends a sheet that Escape closes (`WtDialog.slideAway`); the frost fades over
 * whatever fade in its page gives it. */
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

/** The work of `WtDialog.slideAway`: `takeOut` runs just before `dialog` closes, and `closed` in a
 * microtask after, unless closing took the window off the page: its native `close` event reports it. */
export function slideDialogAway(
  host: WtDialog,
  dialog: HTMLDialogElement | null,
  escaped: EscapeMark,
  takeOut: () => void,
  closed: () => void,
): Promise<void> | undefined {
  if (dialog && layerLeaving(dialog)) return layerGone(dialog);
  if (!escaped.on || !dialog?.open) return undefined;
  escaped.set(false);
  const takenOut = host.open;
  takeOut();
  dialog.close();
  // Closing hands focus back, and a focus handler may have taken the window off the page.
  if (!dialog.isConnected) return undefined;
  dialog.popover = "manual";
  // Showing a dialog takes focus into it, from where closing it has just put it, unless it is inert.
  // A page taking its window out places focus itself: there focus goes in and is dropped as it leaves,
  // or stays in a newer modal window.
  dialog.inert = !takenOut;
  dialog.showPopover();
  dialog.inert = false;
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
