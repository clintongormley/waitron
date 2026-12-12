import { NavigationGuard, type WtDialog } from "@waitron/ui";
import type { ReactiveControllerHost } from "lit";
import { expect, it, onTestFinished, vi } from "vitest";
import { OrderWindowSteps } from "./order-window-steps.js";

it("a till move undone while a leave question is open does not let the next Back past a window", async () => {
  const start = location.href;
  const order = document.createElement("div");
  const dialog: WtDialog = document.createElement("wt-dialog");
  order.append(dialog);
  document.body.append(order);
  const host = { addController() {}, removeController() {}, requestUpdate() {} };
  const steps = new OrderWindowSteps(host as unknown as ReactiveControllerHost, {
    takesWindowSteps: () => true,
    shown: () => 0,
    push() {},
    replace() {},
    writing: () => false,
  });
  let dirty = false;
  let answer: (() => void) | undefined;
  const guard = new NavigationGuard(
    window,
    steps.before({
      isDirty: () => dirty,
      request: () => new Promise((resolve) => (answer = () => resolve("kept"))),
    }),
  );
  onTestFinished(() => {
    guard.dispose();
    order.remove();
    history.replaceState(null, "", start);
  });
  await guard.write("/first");
  await guard.write("/second");
  const second = guard.href;

  dirty = true;
  history.back();
  await expect.poll(() => answer).toBeDefined();
  const undone = new Promise<void>((resolve) => {
    let pops = 0;
    const count = () => {
      if (++pops < 2) return;
      removeEventListener("popstate", count);
      resolve();
    };
    addEventListener("popstate", count);
  });
  steps.go(-1);
  await undone;
  answer!();
  await expect.poll(() => guard.hasPendingNavigation).toBe(false);
  expect(location.href).toBe(second);

  dirty = false;
  dialog.open = true;
  await dialog.updateComplete;
  history.back();
  await expect.poll(() => dialog.open).toBe(false);
  await expect.poll(() => guard.hasPendingNavigation).toBe(false);
  expect(location.href).toBe(second);
  expect(guard.href).toBe(second);
});

it("a till that leaves the page while a window's step is being removed settles whoever waits for it, running nothing", async () => {
  const start = location.href;
  const host = { addController() {}, removeController() {}, requestUpdate() {} };
  const steps = new OrderWindowSteps(host as unknown as ReactiveControllerHost, {
    takesWindowSteps: () => true,
    shown: () => 1,
    push() {},
    replace() {},
    writing: () => false,
  });
  const guard = new NavigationGuard(
    window,
    steps.before({ isDirty: () => false, request: async () => "kept" }),
  );
  const held = vi.spyOn(history, "go").mockImplementation(() => {});
  onTestFinished(() => {
    held.mockRestore();
    guard.dispose();
    history.replaceState(null, "", start);
  });
  await guard.write("/order");
  await guard.write("/order/window/1");
  steps.schedule();
  await expect.poll(() => held.mock.calls).toEqual([[-1]]);
  const removal = steps.removal();
  const ran = vi.fn();
  steps.afterRemoval(ran);

  steps.hostDisconnected();

  await expect(removal).resolves.toBe(false);
  expect(ran).not.toHaveBeenCalled();
});
