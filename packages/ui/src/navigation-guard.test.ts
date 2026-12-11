import { afterEach, expect, it, vi } from "vitest";
import {
  createLeaveCoordinator,
  type LeaveCoordinator,
  type LeaveDecision,
} from "@waitron/ui-core/unsaved-changes";
import { NavigationGuard, observeNavigation } from "./navigation-guard.js";

const originalUrl = location.href;
let guard: NavigationGuard;
let coordinator: LeaveCoordinator;
let stop: (() => void) | undefined;

function fixture() {
  history.replaceState({ marker: "original" }, "", "/guarded/a?dev=1#keep");
  const answers: ((decision: LeaveDecision) => void)[] = [];
  const signals: AbortSignal[] = [];
  const owner = {};
  let value = "saved";
  coordinator = createLeaveCoordinator(
    (_question, signal) =>
      new Promise((resolve) => {
        answers.push(resolve);
        signals.push(signal);
      }),
    window,
  );
  const source = {
    id: owner,
    current: () => value,
    snapshot: (v: string) => v,
    equal: (a: string, b: string) => a === b,
    restore: (v: string) => {
      value = v;
    },
  };
  let scope = coordinator.register(source);
  guard = new NavigationGuard(window, {
    isDirty: () => coordinator.isDirty([owner]),
    request: (proceed, signal) =>
      coordinator.request({ scopes: [owner], reason: "navigation", proceed, signal }),
  });
  const routes: string[] = [];
  const view = document.createElement("output");
  document.body.append(view);
  stop = observeNavigation(window, () => {
    routes.push(new URL(guard.href).pathname);
    view.textContent = new URL(guard.href).pathname;
  });
  view.textContent = "/guarded/a";
  return {
    get scope() {
      return scope;
    },
    register() {
      scope = coordinator.register(source);
    },
    answers,
    signals,
    routes,
    view,
    get value() {
      return value;
    },
    edit(v = "edited") {
      value = v;
      scope.changed();
    },
  };
}

afterEach(() => {
  stop?.();
  stop = undefined;
  guard?.dispose();
  coordinator?.dispose();
  document.querySelectorAll("output").forEach((el) => el.remove());
  vi.restoreAllMocks();
  history.replaceState(null, "", originalUrl);
});

async function idle() {
  await expect.poll(() => guard.write(guard.href)).toBe("proceeded");
}

it("reports a pending navigation only while its decision is outstanding", async () => {
  const f = fixture();
  expect(guard.hasPendingNavigation).toBe(false);
  f.edit();
  const kept = guard.write("/guarded/b");
  expect(guard.hasPendingNavigation).toBe(true);
  f.answers[0]!("keep");
  expect(await kept).toBe("kept");
  expect(guard.hasPendingNavigation).toBe(false);

  const moved = guard.write("/guarded/b");
  expect(guard.hasPendingNavigation).toBe(true);
  f.answers[1]!("discard");
  expect(await moved).toBe("proceeded");
  expect(guard.hasPendingNavigation).toBe(false);
  expect(location.pathname).toBe("/guarded/b");
});

it("says whether the entry being decided is later than the accepted one", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  await guard.write("/guarded/c");
  const seen: boolean[] = [];
  let ask = false;
  const dirty = vi.spyOn(coordinator, "isDirty").mockImplementation(() => {
    if (ask) seen.push(guard.forward);
    return false;
  });
  expect(guard.forward).toBe(false);
  const moved = () =>
    new Promise((resolve) => addEventListener("popstate", resolve, { once: true }));
  ask = true;
  let popped = moved();
  history.back();
  await popped;
  popped = moved();
  history.forward();
  await popped;
  ask = false;
  expect(seen).toEqual([false, true]);
  expect(guard.forward).toBe(false);
  dirty.mockRestore();
  expect(f.routes.at(-1)).toBe("/guarded/c");
});

it.each(["back", "forward"] as const)(
  "indexed %s holds the accepted view for Keep and replays only Discard",
  async (direction) => {
    const f = fixture();
    await guard.write("/guarded/b?dev=1#keep");
    if (direction === "forward") {
      history.back();
      await expect.poll(() => location.pathname).toBe("/guarded/a");
    }
    const accepted = direction === "back" ? "/guarded/b" : "/guarded/a";
    const destination = direction === "back" ? "/guarded/a" : "/guarded/b";
    const published = f.routes.length;
    const push = vi.spyOn(history, "pushState");
    f.edit();
    history[direction]();
    await expect.poll(() => f.answers.length).toBe(1);
    expect(location.pathname).toBe(accepted);
    expect(f.view.textContent).toBe(accepted);
    expect(f.routes).toHaveLength(published);
    f.answers[0]!("keep");
    await idle();
    expect(location.pathname).toBe(accepted);
    expect(f.value).toBe("edited");
    history[direction]();
    await expect.poll(() => f.answers.length).toBe(2);
    f.answers[1]!("discard");
    await expect.poll(() => f.view.textContent).toBe(destination);
    await idle();
    expect(location.pathname).toBe(destination);
    expect(f.routes).toHaveLength(published + 1);
    expect(f.value).toBe("saved");
    expect(push).not.toHaveBeenCalled();
    expect(history.state.marker).toBe("original");
    expect(location.search).toBe("?dev=1");
    expect(location.hash).toBe("#keep");
  },
);

it.each(["back", "forward"] as const)(
  "unindexed %s replaces the traversed entry without guessing a distance",
  async (direction) => {
    const f = fixture();
    const initial = history.state;
    if (direction === "back") {
      history.pushState({ marker: "destination", unrelated: 7 }, "", "/guarded/unknown");
      history.pushState(initial, "", guard.href);
    } else {
      history.pushState({ marker: "destination", unrelated: 7 }, "", "/guarded/unknown");
      const back = new Promise<void>((resolve) =>
        window.addEventListener("popstate", () => resolve(), { once: true }),
      );
      history.back();
      await back;
    }
    guard.reset();
    f.routes.length = 0;
    f.edit();
    const push = vi.spyOn(history, "pushState");
    const go = vi.spyOn(history, "go");
    history[direction]();
    await expect.poll(() => f.answers.length).toBe(1);
    expect(location.pathname).toBe("/guarded/a");
    expect(f.view.textContent).toBe("/guarded/a");
    expect(history.state.marker).toBe("original");
    expect(f.routes).toEqual([]);
    f.answers[0]!("discard");
    await expect.poll(() => f.view.textContent).toBe("/guarded/unknown");
    await idle();
    expect(f.routes).toEqual(["/guarded/unknown"]);
    expect(history.state.marker).toBe("destination");
    expect(history.state.unrelated).toBe(7);
    expect(push).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  },
);

it("Keep on an old-epoch entry stays at the replaced URL without publishing or pushing", async () => {
  const f = fixture();
  const old = history.state;
  history.pushState({ ...old, marker: "destination" }, "", "/guarded/old");
  history.pushState(history.state, "", "/guarded/a?dev=1#keep");
  guard.reset();
  const epoch = history.state.__wtNavigation.epoch;
  f.edit();
  const push = vi.spyOn(history, "pushState");
  history.back();
  await expect.poll(() => f.answers.length).toBe(1);
  expect(location.pathname).toBe("/guarded/a");
  expect(history.state.__wtNavigation.epoch).not.toBe(epoch);
  f.answers[0]!("keep");
  await idle();
  expect(f.routes).toEqual([]);
  expect(f.value).toBe("edited");
  expect(push).not.toHaveBeenCalled();
  expect(location.pathname).toBe("/guarded/a");
});

it("a second Back and a sidebar request cannot replace the first pending destination", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  await guard.write("/guarded/c");
  f.edit();
  history.back();
  await expect.poll(() => f.answers.length).toBe(1);
  const traversed = new Promise<void>((resolve) =>
    window.addEventListener("popstate", () => resolve(), { once: true }),
  );
  history.go(-2);
  await traversed;
  await expect.poll(() => location.pathname).toBe("/guarded/c");
  expect(await guard.write("/guarded/sidebar")).toBe("busy");
  expect(f.answers).toHaveLength(1);
  f.answers[0]!("discard");
  await expect.poll(() => f.view.textContent).toBe("/guarded/b");
  await idle();
  expect(location.pathname).toBe("/guarded/b");
});

it("two rapid Back events keep the first destination and do not create another question", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  await guard.write("/guarded/c");
  f.routes.length = 0;
  f.edit();
  history.back();
  history.back();
  await expect.poll(() => f.answers.length).toBe(1);
  expect(location.pathname).toBe("/guarded/c");
  expect(f.routes).toEqual([]);
  f.answers[0]!("discard");
  await expect.poll(() => f.view.textContent).toBe("/guarded/b");
  await idle();
  expect(f.answers).toHaveLength(1);
  expect(f.routes).toEqual(["/guarded/b"]);
});

it("disposing an earlier guard again cannot remove its replacement or rewrite history", async () => {
  const f = fixture();
  const earlier = guard;
  earlier.dispose();
  guard = new NavigationGuard(window, {
    isDirty: () => coordinator.isDirty([f.scope.id]),
    request: (proceed, signal) =>
      coordinator.request({ scopes: [f.scope.id], reason: "navigation", proceed, signal }),
  });
  f.edit();
  const current = history.state;
  earlier.dispose();
  expect(history.state).toEqual(current);
  const pending = guard.write("/guarded/b");
  expect(f.answers).toHaveLength(1);
  f.answers[0]!("keep");
  expect(await pending).toBe("kept");
  expect(location.pathname).toBe("/guarded/a");
});

it.each(["save", "reset", "disconnect"] as const)(
  "%s makes an outstanding Discard inert",
  async (action) => {
    const f = fixture();
    f.edit();
    const pending = guard.write("/guarded/b");
    expect(f.answers).toHaveLength(1);
    if (action === "save") f.scope.commit("edited");
    else if (action === "reset") guard.reset();
    else guard.dispose();
    expect(f.signals[0]!.aborted).toBe(true);
    f.answers[0]!("discard");
    expect(await pending).toBe("stale");
    expect(f.value).toBe("edited");
    expect(location.pathname).toBe("/guarded/a");
    expect(f.routes).toEqual([]);
  },
);

it("same URL, reverted entry and committed entry skip the question; replacement does not push", async () => {
  const f = fixture();
  f.edit();
  expect(await guard.write(guard.href)).toBe("proceeded");
  f.edit("saved");
  const push = vi.spyOn(history, "pushState");
  await guard.write("/guarded/b", true);
  expect(push).not.toHaveBeenCalled();
  f.edit();
  f.scope.commit("edited");
  await guard.write("/guarded/c");
  expect(f.answers).toEqual([]);
  expect(f.routes).toEqual(["/guarded/b", "/guarded/c"]);
  expect(history.state.marker).toBe("original");
});

it("disconnect removes interception and subscriptions; reconnect starts a new epoch", async () => {
  const f = fixture();
  const epoch = history.state.__wtNavigation.epoch;
  stop!();
  stop = undefined;
  guard.dispose();
  expect(await guard.write("/guarded/b")).toBe("stale");
  guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async (proceed) => {
      await proceed();
      return "proceeded";
    },
  });
  expect(history.state.__wtNavigation.epoch).not.toBe(epoch);
  await guard.write("/guarded/c");
  expect(f.routes).toEqual([]);
});

it("refuses a second adapter and external route without losing the current draft", () => {
  const f = fixture();
  f.edit();
  expect(
    () =>
      new NavigationGuard(window, {
        isDirty: () => false,
        request: async () => "proceeded",
      }),
  ).toThrow("already has a navigation guard");
  expect(() => guard.write("https://example.invalid/elsewhere")).toThrow("stay in this app");
  expect(f.value).toBe("edited");
  expect(location.pathname).toBe("/guarded/a");
});

it("accepts a clean unindexed traversal once and preserves its unrelated state", async () => {
  const f = fixture();
  const initial = history.state;
  history.pushState({ marker: "destination", unrelated: 7 }, "", "/guarded/unknown");
  history.pushState(initial, "", guard.href);
  history.back();
  await expect.poll(() => f.view.textContent).toBe("/guarded/unknown");
  expect(f.answers).toEqual([]);
  expect(f.routes).toEqual(["/guarded/unknown"]);
  expect(history.state.marker).toBe("destination");
  expect(history.state.unrelated).toBe(7);
});

it("disconnect during restoration settles the abandoned attempt without opening a question", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  f.routes.length = 0;
  f.edit();
  const go = vi.spyOn(history, "go").mockImplementation(() => {});
  history.back();
  await expect.poll(() => go.mock.calls.length).toBe(1);
  expect(f.answers).toEqual([]);
  guard.dispose();
  await Promise.resolve();
  expect(f.answers).toEqual([]);
  expect(f.routes).toEqual([]);
  expect(f.value).toBe("edited");
});

it("Discard received during a second restoration waits before replaying the original destination", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  await guard.write("/guarded/c");
  f.routes.length = 0;
  f.edit();
  history.back();
  await expect.poll(() => f.answers.length).toBe(1);
  window.addEventListener("popstate", () => f.answers[0]!("discard"), { once: true });
  history.go(-2);
  await expect.poll(() => f.view.textContent).toBe("/guarded/b");
  await idle();
  expect(f.routes).toEqual(["/guarded/b"]);
  expect(f.answers).toHaveLength(1);
});

it.each(["indexed", "unindexed", "earlier-session"] as const)(
  "an unexpected %s report while replaying publishes only the requested destination",
  async (kind) => {
    const f = fixture();
    const earlier = history.state;
    if (kind === "earlier-session") {
      coordinator.forceReset();
      guard.reset();
      f.register();
    }
    const a = history.state;
    await guard.write("/guarded/b");
    const b = history.state;
    await guard.write("/guarded/c");
    f.routes.length = 0;
    f.edit();
    history.back();
    await expect.poll(() => f.answers.length).toBe(1);
    const go = vi.spyOn(history, "go").mockImplementation(() => {});
    f.answers[0]!("discard");
    await expect.poll(() => go.mock.calls.length).toBe(1);
    history.replaceState(
      kind === "indexed" ? a : kind === "unindexed" ? { unrelated: "interruption" } : earlier,
      "",
      "/guarded/a",
    );
    window.dispatchEvent(new PopStateEvent("popstate"));
    if (kind === "indexed") {
      expect(f.routes).toEqual([]);
      expect(go).toHaveBeenLastCalledWith(1);
      history.replaceState(b, "", "/guarded/b");
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
    await idle();
    if (kind === "earlier-session") {
      expect(guard.position).toEqual({ epoch: expect.any(String), index: 0 });
      expect([earlier.__wtNavigation.epoch, a.__wtNavigation.epoch]).not.toContain(
        guard.position.epoch,
      );
      expect(history.state.__wtNavigation).toEqual(guard.position);
    }
    expect(f.routes).toEqual(["/guarded/b"]);
    expect(f.view.textContent).toBe("/guarded/b");
    expect(location.pathname).toBe("/guarded/b");
    expect(f.value).toBe("saved");
  },
);

it("a retained draft does not block a route whose affected scope is clean", async () => {
  const f = fixture();
  guard.dispose();
  guard = new NavigationGuard(window, {
    isDirty: () => coordinator.isDirty(),
    request: (proceed, signal, destination) =>
      coordinator.request({
        scopes: destination?.endsWith("/retained") ? [] : "all",
        reason: "navigation",
        proceed,
        signal,
      }),
  });
  f.edit();
  void guard.write("/guarded/retained");
  await expect.poll(() => location.pathname).toBe("/guarded/retained");
  expect(f.value).toBe("edited");
  expect(f.answers).toHaveLength(0);
});

it("an accepted-route observer can normalize the URL without adding another history entry", async () => {
  const f = fixture();
  stop!();
  stop = observeNavigation(window, () => {
    if (new URL(guard.href).pathname === "/guarded/legacy")
      void guard.write("/guarded/current", true);
  });
  const push = vi.spyOn(history, "pushState");
  f.edit();
  const result = guard.write("/guarded/legacy");
  await expect.poll(() => f.answers.length).toBe(1);
  f.answers[0]!("discard");
  expect(await result).toBe("proceeded");
  expect(location.pathname).toBe("/guarded/current");
  expect(push.mock.calls.map(([, , url]) => new URL(String(url), location.href).pathname)).toEqual([
    "/guarded/legacy",
  ]);
});

it("accepting an entry with a copied position retires the old history epoch", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  await guard.write("/guarded/c");
  const oldEpoch = history.state.__wtNavigation.epoch;
  history.pushState(history.state, "", "/guarded/external");
  f.edit();
  history.back();
  await expect.poll(() => f.answers.length).toBe(1);
  f.answers[0]!("discard");
  await idle();
  expect(history.state.__wtNavigation.epoch).not.toBe(oldEpoch);
  f.edit();
  history.back();
  await expect.poll(() => f.answers.length).toBe(2);
  expect(location.pathname).toBe("/guarded/c");
  f.answers[1]!("keep");
  await idle();
  f.scope.commit(f.value);
  history.forward();
  await expect.poll(() => guard.href).toBe(new URL("/guarded/c", location.origin).href);
  history.forward();
  await expect.poll(() => location.pathname).toBe("/guarded/external");
});

it("unguarded observers receive the actual traversal event while accepted writes are restores", async () => {
  const reports: (Event | undefined)[] = [];
  stop = observeNavigation(window, (event) => reports.push(event));
  const traversal = new PopStateEvent("popstate");
  window.dispatchEvent(traversal);
  expect(reports).toEqual([traversal]);
  guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async (proceed) => {
      await proceed();
      return "proceeded";
    },
  });
  await guard.write("/guarded/accepted-observer");
  expect(reports).toEqual([traversal, undefined]);
});

it("rewrite replaces the accepted entry's address in place and keeps its history position", async () => {
  const f = fixture();
  await guard.write("/guarded/b?dev=1#keep");
  const position = history.state.__wtNavigation;
  const pushed = vi.spyOn(history, "pushState");
  f.edit();
  expect(guard.rewrite("/guarded/b2?dev=1#keep")).toBe("proceeded");
  expect(f.answers).toEqual([]);
  expect(location.pathname).toBe("/guarded/b2");
  expect(guard.href).toBe(new URL("/guarded/b2?dev=1#keep", location.origin).href);
  expect(history.state.__wtNavigation).toEqual(position);
  expect(history.state.marker).toBe("original");
  expect(pushed).not.toHaveBeenCalled();
  expect(f.routes).toEqual(["/guarded/b", "/guarded/b2"]);
  history.back();
  await expect.poll(() => f.answers.length).toBe(1);
  expect(location.pathname).toBe("/guarded/b2");
  f.answers[0]!("keep");
  await idle();
  expect(location.pathname).toBe("/guarded/b2");
  expect(f.value).toBe("edited");
  history.back();
  await expect.poll(() => f.answers.length).toBe(2);
  f.answers[1]!("discard");
  await expect.poll(() => f.view.textContent).toBe("/guarded/a");
  history.forward();
  await expect.poll(() => location.pathname).toBe("/guarded/b2");
});

it("rewrite answers busy while a leave question is open, and stale once disposed", async () => {
  const f = fixture();
  f.edit();
  void guard.write("/guarded/b");
  expect(guard.rewrite("/guarded/c")).toBe("busy");
  expect(location.pathname).toBe("/guarded/a");
  f.answers[0]!("keep");
  await idle();
  expect(() => guard.rewrite("https://example.invalid/elsewhere")).toThrow("stay in this app");
  guard.dispose();
  expect(guard.rewrite("/guarded/d")).toBe("stale");
  expect(location.pathname).toBe("/guarded/a");
  expect(f.routes).toEqual([]);
});

it("position names the accepted entry's place in history, kept by rewrite and a replacing write", async () => {
  fixture();
  const first = guard.position;
  await guard.write("/guarded/b");
  const pushed = guard.position;
  expect(pushed).toEqual({ epoch: first.epoch, index: first.index + 1 });
  guard.rewrite("/guarded/b2");
  await guard.write("/guarded/b3", true);
  expect(guard.position).toEqual(pushed);
  expect(history.state.__wtNavigation).toEqual(pushed);
});

it("Back to an earlier entry at the same address is undone to the person's place, so Keep leaves Back working", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  await guard.write("/guarded/a?dev=1#keep");
  f.edit();
  history.go(-2);
  await expect.poll(() => f.answers.length).toBe(1);
  f.answers[0]!("keep");
  await idle();
  expect(guard.position.index).toBe(2);
  expect(history.state.__wtNavigation).toEqual(guard.position);
  f.scope.commit(f.value);
  history.back();
  await expect.poll(() => f.view.textContent).toBe("/guarded/b");
});

it("a replay interrupted at another indexed entry goes on by the distance from where it landed", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  const b = history.state;
  await guard.write("/guarded/c");
  const c = history.state;
  await guard.write("/guarded/d");
  f.routes.length = 0;
  f.edit();
  history.back();
  await expect.poll(() => f.answers.length).toBe(1);
  const go = vi.spyOn(history, "go").mockImplementation(() => {});
  f.answers[0]!("discard");
  await expect.poll(() => go.mock.calls.length).toBe(1);
  history.replaceState(b, "", "/guarded/b");
  window.dispatchEvent(new PopStateEvent("popstate"));
  expect(go).toHaveBeenLastCalledWith(1);
  history.replaceState(c, "", "/guarded/c");
  window.dispatchEvent(new PopStateEvent("popstate"));
  await idle();
  expect(f.routes).toEqual(["/guarded/c"]);
});

it("after a session suspension, Back to pages from before it starts a new history, asked or not", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  await guard.write("/guarded/c");
  const before = guard.position.epoch;
  coordinator.forceReset();
  guard.reset();
  f.register();
  history.back();
  await expect.poll(() => f.view.textContent).toBe("/guarded/b");
  expect(guard.position).toEqual({ epoch: expect.any(String), index: 0 });
  expect(guard.position.epoch).not.toBe(before);
  expect(history.state.__wtNavigation).toEqual(guard.position);
  const clean = guard.position.epoch;
  f.edit();
  history.back();
  await expect.poll(() => f.answers.length).toBe(1);
  f.answers[0]!("discard");
  await expect.poll(() => f.view.textContent).toBe("/guarded/a");
  await idle();
  expect(guard.position).toEqual({ epoch: expect.any(String), index: 0 });
  expect([before, clean]).not.toContain(guard.position.epoch);
  expect(history.state.__wtNavigation).toEqual(guard.position);
});

it("after a session suspension, Back to the same address from before it is replaced in place, so Keep leaves Back working", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  await guard.write("/guarded/a?dev=1#keep");
  coordinator.forceReset();
  guard.reset();
  f.register();
  f.edit();
  history.go(-2);
  await expect.poll(() => f.answers.length).toBe(1);
  f.answers[0]!("keep");
  await idle();
  expect(history.state.__wtNavigation).toEqual(guard.position);
  f.scope.commit(f.value);
  await guard.write("/guarded/c");
  f.edit("edited again");
  history.back();
  await expect.poll(() => f.answers.length).toBe(2);
  f.answers[1]!("keep");
  await idle();
  expect(location.pathname).toBe("/guarded/c");
  f.scope.commit(f.value);
  history.back();
  await expect.poll(() => f.view.textContent).toBe("/guarded/a");
});

it("a session suspended after Discard, while Back during an edited write is still being undone, writes nothing", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  f.routes.length = 0;
  f.edit();
  const result = guard.write("/guarded/c");
  await expect.poll(() => f.answers.length).toBe(1);
  const go = vi.spyOn(history, "go").mockImplementation(() => {});
  const push = vi.spyOn(history, "pushState");
  history.back();
  await expect.poll(() => go.mock.calls.length).toBe(1);
  expect(go).toHaveBeenLastCalledWith(1);
  expect(new URL(guard.href).pathname).toBe("/guarded/b");
  f.answers[0]!("discard");
  await new Promise((resolve) => setTimeout(resolve));
  coordinator.forceReset();
  guard.reset();
  await result;
  expect(push).not.toHaveBeenCalled();
  expect(f.routes).toEqual([]);
  expect(location.pathname).toBe("/guarded/a");
});

it("after a Discarded Back is replayed, the next edited leave asks again", async () => {
  const f = fixture();
  await guard.write("/guarded/b");
  f.edit();
  history.back();
  await expect.poll(() => f.answers.length).toBe(1);
  f.answers[0]!("discard");
  await expect.poll(() => f.view.textContent).toBe("/guarded/a");
  f.edit("edited again");
  void guard.write("/guarded/c");
  await expect.poll(() => f.answers.length).toBe(2);
});
