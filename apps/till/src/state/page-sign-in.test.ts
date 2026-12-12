import { afterEach, expect, it, vi } from "vitest";
import * as pageSignIn from "./page-sign-in.js";
import { loadedAs } from "../../test/page-load.js";

const KEY = "waitron.pageSignIn";

it("does not use a normal operator session to restore an account visit", async () => {
  loadedAs("reload");
  const person = { personId: "p1", displayName: "Ana" };
  pageSignIn.save({ ...person, idleBy: Date.now() + 30_000 }, pageSignIn.VISIT_KEY);
  expect(
    await pageSignIn.resumeAccountVisit({
      resume: async () => ({ ...person, permissions: [], locale: null }),
    }),
  ).toBeUndefined();
});

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.removeItem(KEY);
});

it("reads back the person and idle time it saved, and nothing once cleared", () => {
  pageSignIn.save({ personId: "p-1", displayName: "Ana", idleBy: 12_345 });
  expect(pageSignIn.read()).toEqual({ personId: "p-1", displayName: "Ana", idleBy: 12_345 });
  pageSignIn.save({ personId: "p-2", displayName: "Bea", idleBy: null });
  expect(pageSignIn.read()).toEqual({ personId: "p-2", displayName: "Bea", idleBy: null });
  pageSignIn.clear();
  expect(pageSignIn.read()).toBeUndefined();
});

it("keeps the page's note in this tab's session storage, not the device's local storage", () => {
  pageSignIn.save({ personId: "p-1", displayName: "Ana", idleBy: null });
  expect(sessionStorage.getItem(KEY)).not.toBeNull();
  expect(localStorage.getItem(KEY)).toBeNull();
});

it("restamps only the idle time of the note it holds", () => {
  pageSignIn.save({ personId: "p-1", displayName: "Ana", idleBy: 1 });
  pageSignIn.stampIdleBy(99);
  expect(pageSignIn.read()).toEqual({ personId: "p-1", displayName: "Ana", idleBy: 99 });
  pageSignIn.stampIdleBy(null);
  expect(pageSignIn.read()?.idleBy).toBeNull();
  pageSignIn.clear();
  pageSignIn.stampIdleBy(5);
  expect(pageSignIn.read()).toBeUndefined();
});

it("reads nothing from a missing value or one a different build wrote in another shape", () => {
  expect(pageSignIn.read()).toBeUndefined();
  for (const stored of [
    "not json",
    "null",
    "[]",
    '"p-1"',
    JSON.stringify({ personId: "p-1", displayName: "Ana" }),
    JSON.stringify({ personId: "", displayName: "Ana", idleBy: null }),
    JSON.stringify({ personId: 7, displayName: "Ana", idleBy: null }),
    JSON.stringify({ personId: "p-1", displayName: null, idleBy: null }),
    JSON.stringify({ personId: "p-1", displayName: "Ana", idleBy: "soon" }),
    '{"personId":"p-1","displayName":"Ana","idleBy":1e999}',
    JSON.stringify({ person: { id: "p-1" }, idleBy: null }),
  ]) {
    sessionStorage.setItem(KEY, stored);
    expect(pageSignIn.read(), stored).toBeUndefined();
  }
});

it("reads nothing, and never throws, where the browser refuses the storage", () => {
  pageSignIn.save({ personId: "p-1", displayName: "Ana", idleBy: null });
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Access denied", "SecurityError");
  });
  expect(pageSignIn.read()).toBeUndefined();
  vi.restoreAllMocks();

  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Quota exceeded", "QuotaExceededError");
  });
  vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
    throw new DOMException("Access denied", "SecurityError");
  });
  expect(() => pageSignIn.save({ personId: "p-2", displayName: "Bea", idleBy: 1 })).not.toThrow();
  expect(() => pageSignIn.stampIdleBy(2)).not.toThrow();
  expect(() => pageSignIn.clear()).not.toThrow();
  vi.restoreAllMocks();

  vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
    throw new DOMException("Access denied", "SecurityError");
  });
  expect(pageSignIn.read()).toBeUndefined();
  expect(() => pageSignIn.save({ personId: "p-2", displayName: "Bea", idleBy: 1 })).not.toThrow();
  expect(() => pageSignIn.stampIdleBy(2)).not.toThrow();
  expect(() => pageSignIn.clear()).not.toThrow();
});
