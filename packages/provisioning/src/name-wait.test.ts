import { expect, it } from "vitest";
import { createNameWait } from "./name-wait.js";

it("answers nothing until the first restart, then the time since the latest", () => {
  let now = 5_000;
  const wait = createNameWait(() => now);
  expect(wait.waitedMs()).toBeUndefined();
  wait.restart();
  expect(wait.waitedMs()).toBe(0);
  now += 70_000;
  wait.restart();
  now += 30_000;
  expect(wait.waitedMs()).toBe(30_000);
});
