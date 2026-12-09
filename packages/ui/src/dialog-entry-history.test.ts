import { ReactiveElement } from "lit";
import { NavigationGuard } from "./navigation-guard.js";
import { UrlStateController, type UrlPathConfig } from "./url-state.js";
import { afterEach, expect, it, onTestFinished } from "vitest";
import { DialogEntryHistory } from "./dialog-entry-history.js";

customElements.define("dialog-history-test-host", class extends ReactiveElement {});

const pathConfig: UrlPathConfig = {
  basePath: "",
  primary: "screen",
  children: { orders: { order: "order", status: "status" } },
};

function setup(dirty = false, redirects = false, path = "/orders") {
  history.replaceState(null, "", path);
  const guard = new NavigationGuard(window, {
    isDirty: () => dirty,
    request: async (proceed) => {
      if (!redirects) return "kept";
      await proceed();
      guard.rewrite("/orders/order/another");
      return "proceeded";
    },
  });
  const host = document.createElement("dialog-history-test-host") as ReactiveElement;
  const url = new UrlStateController(host, () => {}, pathConfig);
  document.body.append(host);
  onTestFinished(() => {
    host.remove();
    guard.dispose();
  });
  return {
    entries: new DialogEntryHistory(url, "order"),
    guard,
    setDirty: (value: boolean) => {
      dirty = value;
    },
  };
}

afterEach(() => {
  history.replaceState(null, "", "/orders");
});

it.each([false, true])(
  "does not own a refused or redirected write (redirect=%s)",
  async (redirects) => {
    const { entries, guard } = setup(true, redirects);
    await entries.push("first");
    expect(location.pathname).toBe(redirects ? "/orders/order/another" : "/orders");
    expect(entries.owns("first")).toBe(false);
    await guard.write("/orders/order/first", true);
    guard.rewrite("/orders/order/first");
    expect(entries.owns("first")).toBe(false);
  },
);

it("owns an accepted push until the browser history session resets", async () => {
  const { entries, guard } = setup();
  await entries.push("first");
  expect(location.pathname).toBe("/orders/order/first");
  expect(entries.owns("first")).toBe(true);
  guard.reset();
  await guard.write("/orders/order/first/status/paid");
  expect(entries.owns("first")).toBe(false);
  await entries.push("second");
  expect(entries.owns("second")).toBe(true);
  const back = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.back();
  await back;
  expect(location.pathname).toBe("/orders/order/first/status/paid");
  expect(entries.owns("first")).toBe(false);
});

it("uses the current history entry when there is no guard", async () => {
  history.replaceState(null, "", "/orders");
  const host = document.createElement("dialog-history-test-host") as ReactiveElement;
  const url = new UrlStateController(host, () => {}, pathConfig);
  document.body.append(host);
  onTestFinished(() => host.remove());
  const entries = new DialogEntryHistory(url, "order");
  await entries.push("first");
  expect(location.pathname).toBe("/orders/order/first");
  expect(entries.owns("first")).toBe(true);
  history.replaceState(null, "", "/orders/order/first");
  expect(entries.owns("first")).toBe(false);
});

it("closes its own entry with Back and keeps the entry for Forward", async () => {
  const { entries, guard } = setup();
  await entries.push("first");
  const closed = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  entries.close("first");
  await closed;
  expect(location.pathname).toBe("/orders");
  expect(guard.position.index).toBe(0);
  history.forward();
  await expect.poll(() => location.pathname).toBe("/orders/order/first");
});

it("writes and closes entries through the replacement screen's controller", async () => {
  history.replaceState(null, "", "/orders");
  const mount = () => {
    const host = document.createElement("dialog-history-test-host") as ReactiveElement;
    const url = new UrlStateController(host, () => {}, pathConfig);
    document.body.append(host);
    onTestFinished(() => host.remove());
    return { host, url };
  };
  let screen = mount();
  const entries = new DialogEntryHistory(() => screen.url, "order");
  await entries.push("first");
  screen.host.remove();
  screen = mount();
  entries.close("first");
  await expect.poll(() => location.pathname).toBe("/orders");
  await entries.push("second");
  expect(location.pathname).toBe("/orders/order/second");
  history.back();
  await expect.poll(() => location.pathname).toBe("/orders");
  history.forward();
  await expect.poll(() => location.pathname).toBe("/orders/order/second");
  entries.close("second");
  await expect.poll(() => location.pathname).toBe("/orders");
});

it("drops a direct address in place and preserves the rest of the address", async () => {
  const { entries, guard } = setup();
  await guard.write("/orders/order/first/status/paid?demo=1#keep", true);
  entries.close("first");
  await expect.poll(() => location.pathname).toBe("/orders/status/paid");
  expect(location.search + location.hash).toBe("?demo=1#keep");
  expect(guard.position.index).toBe(0);
});

it("clears sibling address words while opening and closing an item", async () => {
  const { entries, guard } = setup(false, false, "/orders/status/paid");
  await entries.push("first", ["status"]);
  expect(location.pathname).toBe("/orders/order/first");
  await guard.write("/orders/order/another/status/paid?keep=1", true);
  entries.close("another", ["status"]);
  expect(location.pathname + location.search).toBe("/orders?keep=1");
  expect(guard.position.index).toBe(1);
});

it("retargets an owned entry while keeping Back pointed at the list", async () => {
  const { entries, guard } = setup();
  await entries.push("first");
  await entries.push("second", [], true);
  expect(location.pathname).toBe("/orders/order/second");
  expect(guard.position.index).toBe(1);
  expect(entries.owns("second")).toBe(true);
  expect(entries.owns("first")).toBe(false);
  entries.close("second");
  await expect.poll(() => location.pathname).toBe("/orders");
});

it("closes across the tab and zone steps owned by a list open", async () => {
  const { entries, guard } = setup();
  await entries.writeStep("first", { status: null }, { start: true });
  await entries.writeStep("first", { status: "unpaid" });
  await entries.writeStep("first", { status: "paid" }, { replace: true });
  expect(location.pathname).toBe("/orders/order/first/status/paid");
  expect(guard.position.index).toBe(2);
  entries.close("first", ["status"]);
  await expect.poll(() => location.pathname).toBe("/orders");
  expect(guard.position.index).toBe(0);
});

it("does not claim a tab step when the item opened by a direct link", async () => {
  const { entries, guard } = setup(false, false, "/orders/order/first?keep=1");
  await entries.writeStep("first", { status: "paid" });
  expect(location.pathname).toBe("/orders/order/first/status/paid");
  entries.close("first", ["status"]);
  await expect.poll(() => location.pathname + location.search).toBe("/orders?keep=1");
  expect(guard.position.index).toBe(1);
});

it("keeps the original Close destination after a tab step is refused", async () => {
  const { entries, guard, setDirty } = setup();
  await entries.writeStep("first", {}, { start: true });
  setDirty(true);
  await entries.writeStep("first", { status: "paid" });
  setDirty(false);
  expect(location.pathname).toBe("/orders/order/first");
  entries.close("first", ["status"]);
  await expect.poll(() => location.pathname).toBe("/orders");
  expect(guard.position.index).toBe(0);
});

it("leaves the address alone when asked to close an item that is not open", async () => {
  const { entries, guard } = setup();
  await entries.push("first");
  const index = guard.position.index;
  entries.close("second");
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(location.pathname).toBe("/orders/order/first");
  expect(guard.position.index).toBe(index);
});
