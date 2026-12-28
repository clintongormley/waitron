import { UrlStateController } from "@waitron/ui";
import type { ReactiveControllerHost } from "lit";
import { expect, it, onTestFinished } from "vitest";
import { isTillDestination, reopenedBillKind, reopenedBillOf, tillPath } from "./navigation.js";
import { windowKey } from "./till-history-steps.js";

it.each([
  [{ "till-tab": "floor", "till-zone": "z1" }, "/app/tabs/floor/zone/z1/window/1"],
  [{ "till-tab": "counter", "till-zone": "zc" }, "/app/tabs/counter/zone/zc/window/1"],
  [
    { "till-tab": "floor", "till-table": "t4", "till-bill": "wo-4", "till-pane": "menu" },
    "/app/tabs/floor/table/t4/bill/wo-4/pane/menu/window/1",
  ],
  [
    { "till-tab": "floor", "till-table": "t4", "till-bill": "wo-4", "till-payment": "pay" },
    "/app/tabs/floor/table/t4/bill/wo-4/payment/pay/window/1",
  ],
  [{ "till-tab": "counter", "till-payment": "split" }, "/app/tabs/counter/payment/split/window/1"],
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

it("a reopened bill's own screen names its bill in the address, and only that one does", () => {
  const kind = reopenedBillKind("wo-7");
  expect(isTillDestination(kind)).toBe(true);
  expect(reopenedBillOf(kind)).toBe("wo-7");
  for (const other of ["find-bill", "reopened-bill-", undefined])
    expect(reopenedBillOf(other)).toBeUndefined();
  expect(isTillDestination("reopened-bill-")).toBe(false);
});
