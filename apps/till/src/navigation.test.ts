import { UrlStateController } from "@waitron/ui";
import type { ReactiveControllerHost } from "lit";
import { expect, it, onTestFinished } from "vitest";
import { tillPath } from "./navigation.js";
import { windowKey } from "./till-history-steps.js";

it.each([
  [{ "till-tab": "floor", "till-zone": "z1" }, "/pos/tabs/floor/zone/z1/window/1"],
  [{ "till-tab": "counter", "till-zone": "zc" }, "/pos/tabs/counter/zone/zc/window/1"],
  [
    { "till-tab": "floor", "till-table": "t4", "till-bill": "wo-4", "till-pane": "menu" },
    "/pos/tabs/floor/table/t4/bill/wo-4/pane/menu/window/1",
  ],
  [
    { "till-tab": "floor", "till-table": "t4", "till-bill": "wo-4", "till-payment": "pay" },
    "/pos/tabs/floor/table/t4/bill/wo-4/payment/pay/window/1",
  ],
  [{ "till-tab": "counter", "till-payment": "split" }, "/pos/tabs/counter/payment/split/window/1"],
])("writes a window's step at the end of the address: %o", (state, address) => {
  const start = location.href;
  const host = Object.assign(document.createElement("div"), {
    addController() {},
    removeController() {},
    requestUpdate() {},
    updateComplete: Promise.resolve(true),
  });
  document.body.append(host);
  const url = new UrlStateController(
    host as unknown as ReactiveControllerHost & HTMLElement,
    () => {},
    tillPath,
  );
  onTestFinished(() => {
    host.remove();
    history.replaceState(null, "", start);
  });

  void url.write(state);
  void url.write({ [windowKey]: "1" });

  expect(location.pathname).toBe(address);
  expect(url.read(windowKey)).toBe("1");
});
