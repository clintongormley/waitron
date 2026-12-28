import { q } from "../test/missing-database-browser.js";
import { afterEach, beforeEach, expect, it } from "vitest";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";
import { setLocale } from "./i18n/t.js";
import { initialOwnerStrings } from "./i18n/initial-owner-strings.js";
import { initial, wizardApi } from "../test/first-setup-browser.js";
import type { SetupApp } from "./setup-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";

import { OWNER_HEADER, oldRecoveryRequests } from "../test/wipe-browser.js";
beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
  await navigator.locks.request(`waitron:first-setup:attempt:${initial.attemptId}`, () => {});
});

it("an ordinary first setup resumed in a tab that holds its session sends nothing under /resolution/backup/", async () => {
  sessionStorage.setItem(
    FIRST_SETUP_SESSION_KEY,
    JSON.stringify({
      version: 1,
      tabLockId: "N".repeat(43),
      claimPending: false,
      owner: {
        attemptId: initial.attemptId,
        revision: 1,
        ownerGeneration: 1,
        capability: "A".repeat(43),
      },
    }),
  );
  const { api, requests } = wizardApi({ claimed: true });
  const { el: app } = await mountWidget<SetupApp>("setup-app", {
    api,
    browserLanguages: ["en-GB"],
  });
  await expect.poll(() => q(app, "screen-cert")).not.toBeNull();
  expect(requests.some((r) => r.headers.has(OWNER_HEADER))).toBe(true);
  expect(oldRecoveryRequests(requests)).toEqual([]);
});

it.each([
  "wipeMayHaveFiled",
  "wipeUnexpected",
  "wipeTooLarge",
  "wipeUnreadable",
  "wipeFault",
  "wipeInsecure",
] as const)("%s has English and Spanish words, and they differ", (key) => {
  expect(initialOwnerStrings.en[key]).toMatch(/\S/);
  expect(initialOwnerStrings.es[key]).toMatch(/\S/);
  expect(initialOwnerStrings.es[key]).not.toBe(initialOwnerStrings.en[key]);
});
