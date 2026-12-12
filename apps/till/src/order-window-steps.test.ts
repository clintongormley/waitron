import { NavigationGuard, type WtDialog } from "@waitron/ui";
import type { ReactiveControllerHost } from "lit";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { OrderWindowSteps, OWN_MOVE_WAIT_MS } from "./order-window-steps.js";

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

describe("while closed windows' steps are being removed one at a time", () => {
  const go = history.go.bind(history);
  const path = () => location.pathname;
  /** Longer than the till waits after a Forward before asking for its move again. */
  const pastTheRetry = () => new Promise((resolve) => setTimeout(resolve, OWN_MOVE_WAIT_MS + 150));

  /** `count` steps above /order with no window open, all but one of them removed and the till's
   * last move held: `moves` holds each move the till asks for, until the test makes it. */
  async function allButOneRemoved(count = 2) {
    const start = location.href;
    const host = { addController() {}, removeController() {}, requestUpdate() {} };
    const steps = new OrderWindowSteps(host as unknown as ReactiveControllerHost, {
      takesWindowSteps: () => true,
      shown: () => Number(/window\/(\d)$/.exec(path())?.[1] ?? 0),
      push() {},
      replace() {},
      writing: () => false,
    });
    const guard = new NavigationGuard(
      window,
      steps.before({ isDirty: () => false, request: async () => "kept" }),
    );
    const arrived = () => void steps.arrived();
    addEventListener("popstate", arrived);
    const moves: (number | undefined)[] = [];
    const held = vi.spyOn(history, "go").mockImplementation((delta) => void moves.push(delta));
    onTestFinished(() => {
      held.mockRestore();
      removeEventListener("popstate", arrived);
      steps.hostDisconnected();
      guard.dispose();
      history.replaceState(null, "", start);
    });
    await guard.write("/menu");
    await guard.write("/order");
    for (let step = 1; step <= count; step++) await guard.write(`/order/window/${step}`);
    steps.schedule();
    await expect.poll(() => moves).toEqual([-1]);
    const ranAt: string[] = [];
    steps.afterRemoval(() => ranAt.push(path()));
    for (let step = count - 1; step > 0; step--) {
      go(moves.shift());
      await expect.poll(() => [path(), moves]).toEqual([`/order/window/${step}`, [-1]]);
    }
    expect(ranAt).toEqual([]);
    return { steps, moves, ranAt };
  }

  it("work waiting for the removal runs once, after the last step", async () => {
    const { steps, moves, ranAt } = await allButOneRemoved();

    go(moves.shift());

    await expect.poll(() => ranAt).toEqual(["/order"]);
    expect(steps.removal()).toBeUndefined();
    expect(moves).toEqual([]);
  });

  it("a Forward between the two moves does not take the till past the order", async () => {
    const { moves, ranAt } = await allButOneRemoved();

    history.forward();
    await expect.poll(path).toBe("/order/window/2");
    expect(moves).toEqual([-1]);
    go(moves.shift());
    await expect.poll(() => [path(), moves]).toEqual(["/order/window/1", [-1]]);
    go(moves.shift());

    await expect.poll(() => ranAt).toEqual(["/order"]);
    await pastTheRetry();
    expect(moves).toEqual([]);
  });

  it("a Forward after two of three moves asks for no move of its own either", async () => {
    const { moves } = await allButOneRemoved(3);

    history.forward();

    await expect.poll(path).toBe("/order/window/2");
    expect(moves).toEqual([-1]);
  });

  it("a till that leaves the page after such a Forward asks for no further move", async () => {
    const { steps, moves, ranAt } = await allButOneRemoved();
    moves.shift();
    history.forward();
    await expect.poll(path).toBe("/order/window/2");

    steps.hostDisconnected();

    await pastTheRetry();
    expect(moves).toEqual([]);
    expect(ranAt).toEqual([]);
  });

  it("a Forward the browser runs instead of the till's move does not leave the removal unfinished", async () => {
    const { moves, ranAt } = await allButOneRemoved();
    moves.shift();

    history.forward();
    await expect.poll(path).toBe("/order/window/2");
    await expect.poll(() => moves).toEqual([-1]);
    go(moves.shift());
    await expect.poll(() => [path(), moves]).toEqual(["/order/window/1", [-1]]);
    go(moves.shift());

    await expect.poll(() => ranAt).toEqual(["/order"]);
  });
});
