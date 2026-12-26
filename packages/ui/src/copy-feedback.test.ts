import type { ReactiveControllerHost } from "lit";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CopyFeedback } from "./copy-feedback.js";

const requestUpdate = vi.fn();
const addController = vi.fn();
const host = { requestUpdate, addController } as unknown as ReactiveControllerHost;
const write = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  vi.useFakeTimers();
  write.mockReset().mockResolvedValue();
  vi.spyOn(navigator.clipboard, "writeText").mockImplementation(write);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("says a target is copied for two seconds from its last copy", async () => {
  const copies = new CopyFeedback(host);
  expect(addController).toHaveBeenCalledExactlyOnceWith(copies);
  expect(copies.copied("link")).toBeUndefined();
  expect(await copies.copy("https://one.example", "link")).toBe(true);
  expect(write).toHaveBeenCalledExactlyOnceWith("https://one.example");
  expect([copies.copied("link"), copies.copied("embed")]).toEqual([true, undefined]);
  vi.advanceTimersByTime(1500);
  await copies.copy("https://one.example", "link");
  vi.advanceTimersByTime(1999);
  expect(copies.copied("link")).toBe(true);
  requestUpdate.mockClear();
  vi.advanceTimersByTime(1);
  expect(copies.copied("link")).toBeUndefined();
  expect(requestUpdate).toHaveBeenCalledOnce();
});

it("reports a failed copy until the next one starts", async () => {
  const copies = new CopyFeedback(host);
  write.mockRejectedValueOnce(new Error("denied"));
  expect(await copies.copy("text")).toBe(false);
  expect(requestUpdate).toHaveBeenCalledOnce();
  vi.advanceTimersByTime(2000);
  expect(copies.copied()).toBe(false);
  const again = copies.copy("text");
  expect([copies.copied(), requestUpdate.mock.calls.length]).toEqual([undefined, 2]);
  expect([await again, copies.copied()]).toEqual([true, true]);
});

it("forgets a copy, and one still running, when cleared or its host goes", async () => {
  const copies = new CopyFeedback(host);
  await copies.copy("text");
  copies.clear();
  expect(copies.copied()).toBeUndefined();
  const late = copies.copy("text");
  copies.hostDisconnected();
  expect([await late, copies.copied()]).toEqual([undefined, undefined]);
  expect(vi.getTimerCount()).toBe(0);
});
