import { describe, expect, it } from "vitest";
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
  it("answers undefined for work still unanswered at the limit, and the work's answer before it", async () => {
    expect(await withinLimit(new Promise(() => {}), 5)).toBeUndefined();
    expect(await withinLimit(Promise.resolve("read"), 5)).toBe("read");
  });
});
