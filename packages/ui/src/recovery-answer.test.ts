import { expect, it } from "vitest";
import { isRecoveryAnswer } from "./recovery-answer.js";

it.each([
  [{ failures: 3, level: "recovery" }, true],
  [null, false],
  ["recovery", false],
  [{ failures: "3", level: "recovery" }, false],
  [{ failures: 3 }, false],
  [{ level: "recovery" }, false],
])("%j is a failed start's answer: %s", (answer, expected) => {
  expect(isRecoveryAnswer(answer)).toBe(expected);
});
