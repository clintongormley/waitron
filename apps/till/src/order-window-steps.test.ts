import {
  NavigationGuard,
  navigationGuardFor,
  type NavigationLeave,
  type WtDialog,
} from "@waitron/ui";
import type { ReactiveControllerHost } from "lit";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { OrderWindowSteps, OWN_MOVE_WAIT_MS, type WindowStepsHost } from "./order-window-steps.js";

/** Window steps over a page that takes them, the address showing none unless `overrides` say. */
function stepsWith(overrides: Partial<WindowStepsHost> = {}): OrderWindowSteps {
  const host = { addController() {}, removeController() {}, requestUpdate() {} };
  return new OrderWindowSteps(host as unknown as ReactiveControllerHost, {
    takesWindowSteps: () => true,
    overPay: () => false,
    shown: () => 0,
    push() {},
    replace() {},
    writing: () => false,
    ...overrides,
  });
}

/** The page's guard asking `steps` first, and telling it each arrival; disposed, and the address
 * put back, when the test finishes. */
function guarded(
  steps: OrderWindowSteps,
  leave: NavigationLeave = { isDirty: () => false, request: async () => "kept" },
): NavigationGuard {
  const start = location.href;
  const guard = new NavigationGuard(window, steps.before(leave));
  const arrived = () => steps.arrived();
  addEventListener("popstate", arrived);
  onTestFinished(() => {
    removeEventListener("popstate", arrived);
    // A step check still due would run against the next case's guard.
    steps.hostDisconnected();
    guard.dispose();
    history.replaceState(null, "", start);
  });
  return guard;
}

/** Window steps over Pay at `/pay`, with a window's step written above it. */
async function overPay(
  shown: () => number,
  leave?: NavigationLeave,
  overrides: Partial<WindowStepsHost> = {},
) {
  const steps = stepsWith({ overPay: () => true, shown, ...overrides });
  const guard = guarded(steps, leave);
  await guard.write("/pay");
  const pay = guard.position.index;
  await guard.write("/pay/window/1");
  return { steps, guard, pay };
}

it("a till move undone while a leave question is open does not let the next Back past a window", async () => {
  const order = document.createElement("div");
  const dialog: WtDialog = document.createElement("wt-dialog");
  order.append(dialog);
  document.body.append(order);
  onTestFinished(() => order.remove());
  const steps = stepsWith();
  let dirty = false;
  let answer: (() => void) | undefined;
  const guard = guarded(steps, {
    isDirty: () => dirty,
    request: () => new Promise((resolve) => (answer = () => resolve("kept"))),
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
  const steps = stepsWith({ shown: () => 1 });
  const guard = guarded(steps);
  const held = vi.spyOn(history, "go").mockImplementation(() => {});
  onTestFinished(() => held.mockRestore());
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

  const closedWindows = (steps: OrderWindowSteps) => steps.schedule();
  const toPageEntry = (steps: OrderWindowSteps) => steps.toPageEntry(() => true);
  const eachRemoval = it.each([
    ["closed windows' steps", closedWindows],
    ["a return to the page's entry", toPageEntry],
  ] as const);

  /** `count` steps above /order with no window open, all but one of them removed and the till's
   * last move held: `moves` holds each move the till asks for, until the test makes it. */
  async function allButOneRemoved(count = 2, remove = closedWindows) {
    const steps = stepsWith({ shown: () => Number(/window\/(\d)$/.exec(path())?.[1] ?? 0) });
    const guard = guarded(steps);
    const moves: (number | undefined)[] = [];
    const held = vi.spyOn(history, "go").mockImplementation((delta) => void moves.push(delta));
    onTestFinished(() => held.mockRestore());
    await guard.write("/menu");
    await guard.write("/order");
    for (let step = 1; step <= count; step++) await guard.write(`/order/window/${step}`);
    remove(steps);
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

  eachRemoval(
    "%s: work waiting for the removal runs once, after the last step",
    async (_, remove) => {
      const { steps, moves, ranAt } = await allButOneRemoved(2, remove);

      go(moves.shift());

      await expect.poll(() => ranAt).toEqual(["/order"]);
      expect(steps.removal()).toBeUndefined();
      expect(moves).toEqual([]);
    },
  );

  eachRemoval(
    "%s: a Forward between the two moves does not take the till past the order",
    async (_, remove) => {
      const { moves, ranAt } = await allButOneRemoved(2, remove);

      history.forward();
      await expect.poll(path).toBe("/order/window/2");
      expect(moves).toEqual([-1]);
      go(moves.shift());
      await expect.poll(() => [path(), moves]).toEqual(["/order/window/1", [-1]]);
      go(moves.shift());

      await expect.poll(() => ranAt).toEqual(["/order"]);
      await pastTheRetry();
      expect(moves).toEqual([]);
    },
  );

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

it("a return to the page's entry from a window's step goes back over the steps shown, and what waits on it runs once there", async () => {
  let shown = 1;
  const { steps, guard, pay } = await overPay(() => shown);
  const ran: number[] = [];

  steps.toPageEntry(() => true);
  steps.afterRemoval(() => ran.push(guard.position.index));
  expect(ran).toEqual([]);
  shown = 0;
  await expect.poll(() => ran).toEqual([pay]);
  expect(location.pathname).toBe("/pay");
});

it.each([
  ["a return to the page's entry with no window's step shown", 0, true],
  ["a return to the page's entry that no longer applies", 1, false],
  ["a call on a window's step with no return to the page's entry", 1, undefined],
])("%s runs at once, moving nothing", async (_, shown, applies) => {
  const { steps } = await overPay(() => shown);
  const go = vi.spyOn(history, "go").mockImplementation(() => {});
  onTestFinished(() => go.mockRestore());
  const ran = vi.fn();

  if (applies !== undefined) steps.toPageEntry(() => applies);
  steps.afterRemoval(ran);

  expect(ran).toHaveBeenCalledOnce();
  expect(go).not.toHaveBeenCalled();
});

it("a return to the page's entry asked for while a Back is being decided waits until it is, then goes back from the entry kept", async () => {
  const onWindow = () => navigationGuardFor(window)!.href.endsWith("/window/1");
  let keep: (() => void) | undefined;
  const { steps, guard, pay } = await overPay(() => (onWindow() ? 1 : 0), {
    isDirty: onWindow,
    request: () => new Promise((resolve) => (keep = () => resolve("kept"))),
  });
  const go = vi.spyOn(history, "go");
  onTestFinished(() => go.mockRestore());
  history.back();
  await expect.poll(() => go.mock.calls).toEqual([[1]]);
  const ran: number[] = [];

  steps.toPageEntry(() => true);
  steps.afterRemoval(() => ran.push(guard.position.index));
  await expect.poll(() => keep).toBeDefined();
  expect([ran, go.mock.calls]).toEqual([[], [[1]]]);
  keep!();

  await expect.poll(() => ran).toEqual([pay]);
  expect(go.mock.calls).toEqual([[1], [-1]]);
  expect(location.pathname).toBe("/pay");
});

it("a return to the page's entry asked for while a Back is being decided, and no longer applying once it is, runs what waits on it at the entry kept, moving nothing more", async () => {
  const onWindow = () => navigationGuardFor(window)!.href.endsWith("/window/1");
  let keep: (() => void) | undefined;
  const { steps, guard, pay } = await overPay(
    () => (onWindow() ? 1 : 0),
    {
      isDirty: onWindow,
      request: () => new Promise((resolve) => (keep = () => resolve("kept"))),
    },
    // No window is open here, so the step check would remove the window's step itself; this case
    // is about the return alone.
    { takesWindowSteps: () => false },
  );
  const go = vi.spyOn(history, "go");
  onTestFinished(() => go.mockRestore());
  history.back();
  await expect.poll(() => go.mock.calls).toEqual([[1]]);
  let applies = true;
  const ran: number[] = [];

  steps.toPageEntry(() => applies);
  steps.afterRemoval(() => ran.push(guard.position.index));
  await expect.poll(() => keep).toBeDefined();
  expect(ran).toEqual([]);
  applies = false;
  keep!();

  await expect.poll(() => ran).toEqual([pay + 1]);
  expect(go.mock.calls).toEqual([[1]]);
  expect(location.pathname).toBe("/pay/window/1");
});
