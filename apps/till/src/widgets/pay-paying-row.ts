import type { WtShareList } from "@waitron/ui";

/** Brings the paying guest's row into view when it changes, as the foot can cover it, leaving a
 * waiter's own scrolling alone otherwise. Returns the paying row's index, -1 for none. */
export const showPayingGuest: (root: ShadowRoot, shown: number, sideways: boolean) => number = (
  root,
  shown,
) => {
  const list = root.querySelector<WtShareList>("[data-quiet-pay] wt-share-list");
  const paying = list?.shares.findIndex(({ state }) => state === "current") ?? -1;
  if (paying === shown || paying < 0) return paying;
  void list!.updateComplete.then(() =>
    list!.shadowRoot!.querySelector('li[aria-current="step"]')?.scrollIntoView({
      block: "nearest",
    }),
  );
  return paying;
};
