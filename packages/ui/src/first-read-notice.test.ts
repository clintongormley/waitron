import { render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { firstReadNotice } from "./first-read-notice.js";
import { watchFirstRead } from "./first-read.js";
import { cleanup, mount } from "./test-helpers.js";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

it("reports a slow read, then offers the retry supplied by its screen", async () => {
  const view = await mount("<div></div>");
  const retry = vi.fn();
  const copy = {
    waiting: "Waiting for the box…",
    unreachable: "Can't reach the box",
    connectionHint: "Check the network.",
    retry: "Try again",
  };
  vi.useFakeTimers();
  const stop = watchFirstRead((stage) => render(firstReadNotice(stage, copy, retry), view));
  await vi.advanceTimersByTimeAsync(300);
  expect(view.querySelector("[role=status]")!.textContent!.trim()).toBe("");
  await vi.advanceTimersByTimeAsync(4700);
  expect(view.querySelector("[role=status]")!.textContent).toContain(copy.waiting);
  expect(view.querySelector("[data-first-read-retry]")).toBeNull();
  await vi.advanceTimersByTimeAsync(10_000);
  stop();
  vi.useRealTimers();
  expect(view.querySelector("[role=status]")!.textContent).toContain(copy.connectionHint);
  await userEvent.click(view.querySelector("[data-first-read-retry]")!);
  expect(retry).toHaveBeenCalledOnce();
  render(firstReadNotice("unreachable", copy), view);
  expect(view.querySelector("[data-first-read-retry]")).toBeNull();
});
