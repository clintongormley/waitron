import type { WtStepSheet } from "./wt-step-sheet.js";

/** Goes on with the fade `from`'s veil is part-way through, if it is, on the layer `to` that takes
 * its place. An animation rather than a transition from `from`'s strength: `to` can have been shown,
 * and its own fade begun, before that strength can be read. */
export function carryVeilOn(from: Element, to: Element): void {
  const fade = from
    .getAnimations({ subtree: true })
    .map((run) => ({ run, effect: run.effect as KeyframeEffect }))
    .find(({ effect }) => effect.target === from && effect.pseudoElement === "::before");
  if (!fade) return;
  const { run, effect } = fade;
  const timing = { ...effect.getTiming(), pseudoElement: "::before" };
  to.animate(effect.getKeyframes(), timing).currentTime = run.currentTime;
}

/** The sheet of the open row menu that `control` is a row of, which stays open under `control`'s own
 * menu or a step opened from it. */
export function openSheetAround(control: Element): WtStepSheet | undefined {
  const around = control.parentElement?.closest("wt-row-actions")?.shadowRoot;
  const sheet = around?.querySelector<WtStepSheet>("wt-step-sheet[action-sheet]");
  return sheet?.open ? sheet : undefined;
}
