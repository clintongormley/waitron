import { expect, it } from "vitest";
import type { CancellingItem } from "../state/bill-windows.js";
import { ItemCancellation } from "./item-cancellation.js";

type ItemCancellationHost = ConstructorParameters<typeof ItemCancellation>[0];

const marta = { personId: "m-1", displayName: "Marta" };
function asked(id: number): CancellingItem {
  return {
    id,
    busy: false,
    approval: { choice: { outcome: "remove_charge" }, authorizers: [marta], error: null },
  } as unknown as CancellingItem;
}

/** A host that counts the reads past the stale-prompt checks: any read of `isConnected` means the
 * prompt was taken as the current one. */
function hostShowing(open: CancellingItem) {
  let reads = 0;
  const host = {
    cancellingItem: open,
    get isConnected() {
      reads++;
      return false;
    },
  } as unknown as ItemCancellationHost;
  return { host, reads: () => reads };
}
const pinEvent = () =>
  new CustomEvent<{ personId: string; pin: string }>("override-confirm", {
    detail: { personId: "m-1", pin: "1234" },
  });

it("sends nothing for an old prompt offered for another cancel or another approval", async () => {
  const open = asked(2);
  const { host, reads } = hostShowing(open);
  const cancellation = new ItemCancellation(host);
  await cancellation.onCancelApprover(pinEvent(), asked(1));
  await cancellation.onCancelApprover(pinEvent(), { ...open, approval: { ...open.approval! } });
  expect(reads()).toBe(0);
  expect(host.cancellingItem).toBe(open);

  await cancellation.onCancelApprover(pinEvent(), open);
  expect(reads()).toBeGreaterThan(0);
});
