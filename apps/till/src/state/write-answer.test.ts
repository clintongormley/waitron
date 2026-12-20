import { describe, expect, it, vi } from "vitest";
import { definitelyRefused, withinLimit } from "./write-answer.js";

describe("definitelyRefused", () => {
  it.each([
    ["a refusal code", { code: "invoice.choice_locked", status: 409 }, true],
    ["no answer", new TypeError("Failed to fetch"), false],
    ["a request limit", new DOMException("stopped", "AbortError"), false],
    ["server.internal", { code: "server.internal", status: 500 }, false],
    ["nothing", undefined, false],
  ])("reads %s as %s", (_, error, refused) => {
    expect(definitelyRefused(error)).toBe(refused);
  });
});

describe("withinLimit", () => {
  it("passes the deadline to a read and still ends if it ignores cancellation", async () => {
    vi.useFakeTimers();
    try {
      const read = vi.fn<(signal: AbortSignal) => Promise<never>>(() => new Promise(() => {}));
      const answer = withinLimit(read, 150_000);
      await vi.advanceTimersByTimeAsync(25_000);
      expect(read.mock.calls[0]?.[0].aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(125_000);
      expect(read.mock.calls[0]?.[0].aborted).toBe(true);
      expect(await answer).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("answers undefined for work still unanswered at the limit, and the work's answer before it", async () => {
    expect(await withinLimit(() => new Promise(() => {}), 5)).toBeUndefined();
    expect(await withinLimit(() => Promise.resolve("read"), 5)).toBe("read");
  });
});
