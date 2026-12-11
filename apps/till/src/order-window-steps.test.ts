import { NavigationGuard, type WtDialog } from "@waitron/ui";
import type { ReactiveControllerHost } from "lit";
import { expect, it, onTestFinished } from "vitest";
import { OrderWindowSteps } from "./order-window-steps.js";

it("a till move undone while a leave question is open does not let the next Back past a window", async () => {
  const start = location.href;
  const order = document.createElement("div");
  const dialog: WtDialog = document.createElement("wt-dialog");
  order.append(dialog);
  document.body.append(order);
  const host = { addController() {}, removeController() {}, requestUpdate() {} };
  const back = new OrderWindowSteps(host as unknown as ReactiveControllerHost, {
    overOrder: () => true,
    shown: () => 0,
    push() {},
    replace() {},
    writing: () => false,
  });
  let dirty = false;
  let answer: (() => void) | undefined;
  const guard = new NavigationGuard(
    window,
    back.before({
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
  back.go(-1);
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
