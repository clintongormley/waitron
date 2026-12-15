import { noChange, nothing } from "lit";
import { AsyncDirective, type ChildPart, directive } from "lit/async-directive.js";
import { setCommittedValue } from "lit/directive-helpers.js";
import type { WtDialog, WtRowActions, WtStepSheet } from "@waitron/ui";
import { menuLayerOf } from "@waitron/ui/src/components/menu-panel-placement.js";
import { layerGone, layerLeaving } from "@waitron/ui/src/leaving-layer.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";

export abstract class HeldAsItGoes extends AsyncDirective {
  /** What settles once the sheet `part` concerns has slid away; nothing if it has gone. */
  protected abstract leave(part: ChildPart): Promise<void> | undefined;
  #gone: Promise<void> | undefined;
  #goneWhileDisconnected = false;

  render(content: unknown): unknown {
    return content;
  }

  override update(part: ChildPart, [content]: [unknown]): unknown {
    const stale = this.#goneWhileDisconnected;
    this.#goneWhileDisconnected = false;
    if (content !== nothing) {
      // Shown again before the last one had gone: drawn afresh, as it is once that has.
      if (this.#gone || stale) setCommittedValue(part);
      this.#gone = undefined;
      return content;
    }
    if (this.#gone) return noChange;
    const gone = (this.#gone = this.leave(part));
    if (gone === undefined) return nothing;
    void gone.then(() => {
      if (this.#gone !== gone) return;
      this.#gone = undefined;
      // A part taken out of the page by a redraw has no place left to clear, and throws if asked.
      if (this.isConnected) this.setValue(nothing);
      else this.#goneWhileDisconnected = true;
    });
    return noChange;
  }

  protected override reconnected(): void {
    if (!this.#goneWhileDisconnected) return;
    this.#goneWhileDisconnected = false;
    this.setValue(nothing);
  }
}

/** The `wt-row-actions` showing what `part` draws, directly or through the slot its first element
 * is given to; none when `part` draws nothing. */
function sheetShowing(part: ChildPart): WtRowActions | null {
  const own = (part.parentNode as Element).closest<WtRowActions>("wt-row-actions");
  if (own) return own;
  let at = part.startNode!.nextSibling;
  while (at !== part.endNode && !(at instanceof Element)) at = at!.nextSibling;
  if (at === part.endNode) return null;
  return (at as Element).assignedSlot?.closest<WtRowActions>("wt-row-actions") ?? null;
}

class HeldAsItLeaves extends HeldAsItGoes {
  #closes = false;

  override render(content: unknown, closes = false): unknown {
    this.#closes = closes;
    return content;
  }

  override update(part: ChildPart, [content, closes]: [unknown, boolean?]): unknown {
    this.render(content, closes);
    return super.update(part, [content]);
  }

  protected override leave(part: ChildPart) {
    const sheet = sheetShowing(part);
    const layer = menuLayerOf(sheet);
    if (layer === null) return undefined;
    if (this.#closes && !layerLeaving(layer)) sheet!.hide();
    return layerGone(layer);
  }
}

/** What a `wt-row-actions` sheet holds, directly or through a slot it passes on, for an owner that
 * gives it `nothing` as soon as it closes: the last content stays until the sheet has slid away.
 * With `closes`, content going while its sheet is still open starts that sheet's slide, for an
 * owner whose content goes when the order's state changes, before anything closes the sheet. */
export const heldAsItLeaves = directive(HeldAsItLeaves);

class LeavingSheet extends HeldAsItGoes {
  protected override leave(part: ChildPart) {
    const drawn: Element[] = [];
    for (let at = part.startNode!.nextSibling; at !== part.endNode; at = at!.nextSibling)
      if (at instanceof Element) drawn.push(at);
    const [host, ...beside] = drawn;
    const own = "wt-step-sheet, wt-row-actions";
    const sheet = (host?.matches(own) ? host : host?.shadowRoot?.querySelector(own)) as
      WtStepSheet | WtRowActions | null | undefined;
    const layer = menuLayerOf(sheet ?? null);
    // A modal sheet, or what draws a window, has no layer of its own: its window slides, and only
    // when Escape closed it.
    const window =
      layer === null
        ? ([host, host?.shadowRoot, sheet?.shadowRoot]
            .map((at) =>
              at instanceof Element && at.matches("wt-dialog")
                ? at
                : at?.querySelector("wt-dialog"),
            )
            .find((each) => each) as WtDialog | null | undefined)
        : undefined;
    if (!host || (!window && layer === null)) return undefined;
    // Closing would hand focus back, which is the owner's to place, as for a sheet taken out.
    const focused = deepActiveElement();
    if (composedContains(host, focused)) (focused as HTMLElement).blur();
    const gone = window ? window.slideAway() : (sheet!.hide(), layerGone(layer!));
    if (gone === undefined) return undefined;
    // Not a window that goes at once: closed off the page, it would report its own close.
    if (window) sheet?.hide();
    host.toggleAttribute("inert", true);
    for (const each of beside) each.remove();
    return gone;
  }
}

/** A step sheet or menu sheet, or the element drawing one, whose owner takes it out by drawing
 * `nothing`: the sheet closes at once, and stays in the page, inert, until it has slid away.
 * Anything the owner draws after it, a manager's PIN window, goes at once. A window
 * (`wt-dialog`), or what draws one, slides away only when Escape closed it. */
export const leavingSheet = directive(LeavingSheet);
