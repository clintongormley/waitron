import type { WtShareList } from "@waitron/ui";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";

/** Brings the paying guest's row into view when it changes or the phone is turned, as the foot can
 * cover it, leaving a waiter's own scrolling alone otherwise. Returns what `shown` is next time. */
export function showPayingGuest(root: ShadowRoot, shown: string): string {
  const list = root.querySelector<WtShareList>("[data-quiet-pay] wt-share-list");
  const paying = list?.shares.findIndex(({ state }) => state === "current") ?? -1;
  const key = `${paying} ${matchMedia(LANDSCAPE_PHONE).matches}`;
  if (key === shown || paying < 0) return key;
  void list!.updateComplete.then(() =>
    list!.shadowRoot!.querySelector('li[aria-current="step"]')?.scrollIntoView({
      block: "nearest",
    }),
  );
  return key;
}
