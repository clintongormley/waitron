import { layerGone, layerLeaving } from "../leaving-layer.js";
import { renderedParent } from "../tabbable.js";
import type { WtStepSheet } from "./wt-step-sheet.js";

/** Goes on with the fade `from`'s veil is part-way through, if it is, on the layer `to` that takes
 * its place; a veil fading out comes back in from the strength it had. An animation rather than a
 * transition from `from`'s strength: `to` can have been shown, and its own fade begun, before that
 * strength can be read. */
export function carryVeilOn(from: Element, to: Element): void {
  const fade = from
    .getAnimations({ subtree: true })
    .map((run) => ({ run, effect: run.effect as KeyframeEffect }))
    .find(({ effect }) => effect.target === from && effect.pseudoElement === "::before");
  if (!fade) return;
  const { run, effect } = fade;
  const timing = { ...effect.getTiming(), pseudoElement: "::before" };
  if (layerLeaving(from)) {
    const { opacity } = getComputedStyle(from, "::before");
    to.animate({ opacity: [opacity, "1"] }, { ...timing, easing: "ease-out" });
  } else to.animate(effect.getKeyframes(), timing).currentTime = run.currentTime;
}

/** While a fade `carryVeilOn` gave `layer` runs, the browser starts no fade of the veil as the
 * layer closes. Turns that fade into the fade out, from the strength the veil has and timed as
 * `sheet`'s slide away, until the layer has gone; ends it at once where nothing slides. */
export function fadeCarriedVeilOut(layer: HTMLElement, sheet: Element): void {
  const carried = layer.getAnimations({ subtree: true }).find((run) => {
    const effect = run.effect as KeyframeEffect;
    return (
      !(run instanceof CSSTransition) &&
      effect.target === layer &&
      effect.pseudoElement === "::before"
    );
  });
  if (!carried) return;
  const slide = sheet.getAnimations()[0]?.effect?.getTiming();
  const gone = layerGone(layer);
  if (!slide || !gone) return carried.cancel();
  const { opacity } = getComputedStyle(layer, "::before");
  (carried.effect as KeyframeEffect).setKeyframes({ opacity: [opacity, "0"] });
  carried.effect!.updateTiming({ duration: Number(slide.duration), easing: slide.easing });
  carried.currentTime = 0;
  void gone.then(() => carried.cancel());
}

/** The sheet of the open row menu that `menu` is a row of, which stays open under `menu`'s own. */
export function openSheetAround(menu: Element): WtStepSheet | undefined {
  const around = menu.parentElement?.closest("wt-row-actions")?.shadowRoot;
  const sheet = around?.querySelector<WtStepSheet>("wt-step-sheet[action-sheet]");
  return sheet?.open ? sheet : undefined;
}

/** Whether `node`, inside `area`, is drawn in a sheet opened from there, such as a menu's own. */
export function inOwnSheet(node: Node, area: Node): boolean {
  for (let at = renderedParent(node); at && at !== area; at = renderedParent(at))
    if ((at as Element).localName === "wt-step-sheet") return true;
  return false;
}
