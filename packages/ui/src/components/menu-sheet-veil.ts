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
