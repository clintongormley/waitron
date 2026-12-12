import { navigationGuardFor, type WtDialog } from "@waitron/ui";
import { LitElement } from "lit";
import { expect, it, onTestFinished, vi } from "vitest";
import { TillNavigation, type TillNavigationScreen } from "./till-navigation.js";

class NavigationHost extends LitElement {}
customElements.define("test-till-navigation-host", NavigationHost);

async function openIn(parent: Node): Promise<WtDialog> {
  const dialog: WtDialog = document.createElement("wt-dialog");
  parent.appendChild(dialog);
  dialog.open = true;
  await dialog.updateComplete;
  onTestFinished(async () => {
    dialog.open = false;
    await dialog.updateComplete;
    dialog.remove();
  });
  return dialog;
}

/** The Counter's Pay at `/pos/tabs/counter/payment/pay`, with one window open over it and its
 * step shown, and a spy on history moves from then on. */
async function windowOverCounterPay() {
  const start = location.href;
  history.replaceState(null, "", "/pos/tabs/counter");
  const screen = new Proxy({ inShell: () => true } as Partial<TillNavigationScreen>, {
    get: (own, key: keyof TillNavigationScreen) => own[key] ?? (() => undefined),
  }) as TillNavigationScreen;
  const host = document.createElement("test-till-navigation-host") as NavigationHost;
  const navigation = new TillNavigation(host, screen, {
    isDirty: () => false,
    request: async () => "proceeded",
  });
  document.body.append(host);
  onTestFinished(() => {
    host.remove();
    history.replaceState(null, "", start);
  });
  navigation.openPay("b1", "counter");
  expect(location.pathname).toBe("/pos/tabs/counter/payment/pay");
  const pay = document.createElement("till-bill-pay-dialog");
  document.body.append(pay);
  onTestFinished(() => pay.remove());
  await openIn(pay.attachShadow({ mode: "open" }));
  await openIn(document.body);
  await expect
    .poll(() => [navigationGuardFor(window)?.hasPendingNavigation, location.pathname])
    .toEqual([false, "/pos/tabs/counter/payment/pay/window/1"]);
  const go = vi.spyOn(history, "go");
  onTestFinished(() => go.mockRestore());
  return { navigation, go };
}

it.each([
  [
    "Back from the Counter's collect stage",
    (n: TillNavigation, otherwise: () => void) => n.backFromCounterCollect(otherwise),
  ],
  [
    "Back from a found document",
    (n: TillNavigation, otherwise: () => void) => n.backFromFoundDocument(false, otherwise),
  ],
])(
  "%s is not a Pay move: on a window's step over Pay with nothing to go back to, it moves no history and runs its fallback",
  async (_, call) => {
    const { navigation, go } = await windowOverCounterPay();
    const otherwise = vi.fn();

    expect(call(navigation, otherwise)).toBe(false);

    expect(otherwise).toHaveBeenCalledOnce();
    expect(go).not.toHaveBeenCalled();
  },
);

it("a Pay move on a window's step over Pay, with nothing to go back to, first goes back to Pay's entry and runs its fallback there", async () => {
  const { navigation, go } = await windowOverCounterPay();
  const otherwise = vi.fn(() => location.pathname);

  navigation.backFromPayChild("cash", otherwise);

  await expect
    .poll(() => otherwise.mock.results)
    .toEqual([{ type: "return", value: "/pos/tabs/counter/payment/pay" }]);
  expect(go.mock.calls).toEqual([[-1]]);
});
