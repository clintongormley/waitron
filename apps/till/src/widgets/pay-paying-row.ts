import type { WtShareList } from "@waitron/ui";

/** On a phone on its side the guests sit beside the amount with little room above the foot, so the
 * paying guest's row is brought into view when it changes, leaving a waiter's own scrolling alone
 * otherwise. Returns the paying row's index, -1 for none. */
export function showPayingGuest(root: ShadowRoot, shown: number, sideways: boolean): number {
  const list = root.querySelector<WtShareList>("[data-quiet-pay] wt-share-list");
  const paying = list?.shares.findIndex(({ state }) => state === "current") ?? -1;
  if (paying === shown || paying < 0 || !sideways) return paying;
  void list!.updateComplete.then(() =>
    list!.shadowRoot!.querySelector('li[aria-current="step"]')?.scrollIntoView({
      block: "nearest",
    }),
  );
  return paying;
}
