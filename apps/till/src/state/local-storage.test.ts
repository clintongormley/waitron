import { afterEach, expect, it, vi } from "vitest";
import {
  lastOtherCardMachine,
  localStorageOrNull,
  rememberOtherCardMachine,
  sessionStorageOrNull,
} from "./local-storage.js";

const venue = "local-storage-test";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem(`waitron.otherCardMachine.${venue}`);
});

it("remembers the venue's last card machine, and forgets nothing on a refused write", () => {
  rememberOtherCardMachine(venue, "bar");
  expect(lastOtherCardMachine(venue)).toBe("bar");

  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Quota exceeded", "QuotaExceededError");
  });
  expect(() => rememberOtherCardMachine(venue, "terrace")).not.toThrow();
  expect(lastOtherCardMachine(venue)).toBe("bar");
});

it("offers no remembered machine where the browser refuses to read its storage", () => {
  rememberOtherCardMachine(venue, "bar");
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new DOMException("Access denied", "SecurityError");
  });
  expect(lastOtherCardMachine(venue)).toBeUndefined();
});

it("has no storage, and no remembered machine, where the browser refuses the storage itself", () => {
  rememberOtherCardMachine(venue, "bar");
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new DOMException("Access denied", "SecurityError");
  });
  expect(localStorageOrNull()).toBeNull();
  expect(lastOtherCardMachine(venue)).toBeUndefined();
  expect(() => rememberOtherCardMachine(venue, "terrace")).not.toThrow();
});

it("hands back the tab's session storage, and none where the browser refuses it", () => {
  expect(sessionStorageOrNull()).toBe(sessionStorage);
  vi.spyOn(window, "sessionStorage", "get").mockImplementation(() => {
    throw new DOMException("Access denied", "SecurityError");
  });
  expect(sessionStorageOrNull()).toBeNull();
});
