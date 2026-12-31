import { expect } from "vitest";

type Init = Record<string, unknown>;
const isSend = (value: unknown): value is Init =>
  typeof value === "object" &&
  value !== null &&
  "credentials" in value &&
  "method" in value &&
  value.method !== "GET";

/** Every send carries a time limit's signal. A test that spells out a send without naming the signal
 * passes with it there; every other key, an extra one included, is still compared. */
expect.addEqualityTesters([
  function (sent, expected, testers) {
    if (!isSend(sent) || !isSend(expected)) return undefined;
    if (!(sent.signal instanceof AbortSignal) || "signal" in expected) return undefined;
    return this.equals(sent, { ...expected, signal: sent.signal }, testers);
  },
]);
