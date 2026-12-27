import { afterEach, describe, expect, it, vi } from "vitest";
import { isAppError } from "@waitron/shared";
import {
  ACCOUNT_ACTION_GLOBAL_RATE_MAX,
  ACCOUNT_ACTION_RATE_MAX,
  ACCOUNT_ACTION_RATE_WINDOW_MS,
  createAccountActionRateLimiter,
  createOutsidePasswordQueue,
  createPasswordResetCooldown,
} from "./account-rate-limit.js";

describe("account action rate limiter", () => {
  it("refuses attempts beyond the fixed window cap and resets next window", () => {
    let now = 0;
    const limiter = createAccountActionRateLimiter(() => now);
    for (let i = 0; i < ACCOUNT_ACTION_RATE_MAX; i += 1) limiter.check("account-a");
    try {
      limiter.check("account-a");
      throw new Error("expected rate limit");
    } catch (error) {
      expect(isAppError(error) && error.code).toBe("account_action.rate_limited");
    }
    now = ACCOUNT_ACTION_RATE_WINDOW_MS;
    expect(() => limiter.check("account-a")).not.toThrow();
  });

  it("does not let one account exhaust another account's bucket", () => {
    const limiter = createAccountActionRateLimiter(() => 0);
    for (let i = 0; i < ACCOUNT_ACTION_RATE_MAX; i += 1) limiter.check("account-a");
    expect(() => limiter.check("account-b")).not.toThrow();
  });

  it("caps unique subjects globally so arbitrary keys cannot grow memory without bound", () => {
    const limiter = createAccountActionRateLimiter(() => 0);
    for (let i = 0; i < ACCOUNT_ACTION_GLOBAL_RATE_MAX; i += 1) limiter.check(`account-${i}`);
    expect(() => limiter.check("one-more-account")).toThrowError(
      expect.objectContaining({ code: "account_action.rate_limited" }),
    );
  });
});

describe("password reset cooldown", () => {
  it("waits a full minute per normalized email without delaying other addresses", () => {
    let now = 59_000;
    const accept = createPasswordResetCooldown(() => now);
    expect(accept("  PERSON@example.com ")).toBe(true);
    now = 60_000;
    expect(accept("person@example.com")).toBe(false);
    expect(accept("other@example.com")).toBe(true);
    now = 118_999;
    expect(accept("person@example.com")).toBe(false);
    now = 119_000;
    expect(accept("person@example.com")).toBe(true);
    expect(accept("other@example.com")).toBe(false);
  });
});

describe("account action window boundaries", () => {
  const FAR = 400 * 24 * 60 * 60 * 1000;

  it("keeps a full window when the clock reads its start", () => {
    const limiter = createAccountActionRateLimiter(() => FAR);
    for (let i = 0; i < ACCOUNT_ACTION_RATE_MAX; i += 1) limiter.check("account-a");
    expect(() => limiter.check("account-a")).toThrowError(
      expect.objectContaining({ code: "account_action.rate_limited" }),
    );
  });

  it("keeps a reset's wait that ends a minute or less ahead of the clock", () => {
    let now = FAR;
    const accept = createPasswordResetCooldown(() => now);
    expect(accept("person@example.com")).toBe(true);
    expect(accept("person@example.com")).toBe(false); // its wait ends exactly a minute ahead
    now = FAR + 1;
    expect(accept("person@example.com")).toBe(false);
  });
});

afterEach(() => vi.restoreAllMocks());

it("keeps the default account-action window through wall-clock steps", () => {
  let steady = 0;
  vi.spyOn(performance, "now").mockImplementation(() => steady);
  const wall = vi.spyOn(Date, "now").mockReturnValue(1_000_000_000_000);
  const limiter = createAccountActionRateLimiter();
  for (let i = 0; i < 30; i++) limiter.check("account-a");
  for (let i = 30; i < 300; i++) limiter.check(`account-${i}`);
  for (const date of [0, 2_000_000_000_000]) {
    wall.mockReturnValue(date);
    for (const key of ["account-a", "one-more-account"]) {
      expect(() => limiter.check(key)).toThrowError(
        expect.objectContaining({ code: "account_action.rate_limited" }),
      );
    }
  }
  steady = 59_999;
  expect(() => limiter.check("account-a")).toThrowError(
    expect.objectContaining({ code: "account_action.rate_limited" }),
  );
  steady = 60_000;
  expect(() => limiter.check("account-a")).not.toThrow();
});

it("keeps the default reset cooldown through wall-clock steps", () => {
  let steady = 0;
  vi.spyOn(performance, "now").mockImplementation(() => steady);
  const wall = vi.spyOn(Date, "now").mockReturnValue(1_000_000_000_000);
  const accept = createPasswordResetCooldown();
  expect(accept("person@example.com")).toBe(true);
  for (const date of [0, 2_000_000_000_000]) {
    wall.mockReturnValue(date);
    expect(accept("person@example.com")).toBe(false);
  }
  steady = 59_999;
  expect(accept("person@example.com")).toBe(false);
  steady = 60_000;
  expect(accept("person@example.com")).toBe(true);
});

it("serialises checks, releases successes immediately and spaces the first sixteen refusals", async () => {
  vi.useFakeTimers();
  try {
    const queue = createOutsidePasswordQueue();
    const replies: number[] = [];
    const first = queue.check(async () => {
      await new Promise<void>((resolve) => setTimeout(resolve, 1));
      return null;
    });
    const second = queue
      .check(async () => "ok")
      .then((value) => {
        replies.push(0);
        return value;
      });
    await vi.advanceTimersByTimeAsync(0);
    expect(replies).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(await first).toBeNull();
    const waiting = Array.from({ length: 16 }, (_, i) =>
      queue.refuse().then((waited) => {
        expect(waited).toBe(true);
        replies.push(i + 1);
      }),
    );
    expect(await second).toBe("ok");
    expect(await queue.refuse()).toBe(false);
    await vi.advanceTimersByTimeAsync(1999);
    expect(replies).toEqual([0]);
    await vi.advanceTimersByTimeAsync(2001);
    expect(replies).toEqual([0, 1, 2]);
    await vi.advanceTimersByTimeAsync(28000);
    await Promise.all(waiting);
    expect(replies).toEqual(Array.from({ length: 17 }, (_, i) => i));
  } finally {
    vi.useRealTimers();
  }
});

it("admits one outside check per connection and skips disconnected waiters", async () => {
  const queue = createOutsidePasswordQueue();
  const first = { destroyed: false };
  const closed = { destroyed: false };
  const checks: string[] = [];
  const check = (socket: typeof first, name: string) =>
    queue.check(async () => checks.push(name), socket);
  const pending = [
    check(first, "one"),
    check(first, "duplicate"),
    check(closed, "closed"),
    check({ destroyed: false }, "other"),
  ];
  closed.destroyed = true;
  await Promise.all(pending);
  await check(first, "again");
  expect(checks).toEqual(["one", "other", "again"]);
});
