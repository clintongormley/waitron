import { afterEach, beforeEach, expect, it } from "vitest";
import type { WtChoiceRow } from "@waitron/ui";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";
import { initial } from "../test/first-setup-browser.js";
import { cleanupWidgets } from "./widgets/test-helpers.js";
import { initialOwnerStrings } from "./i18n/initial-owner-strings.js";
import { q, missingDatabaseFixture, shown } from "../test/missing-database-browser.js";
beforeEach(() => sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY));
afterEach(async () => {
  cleanupWidgets();
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
  await navigator.locks.request(`waitron:first-setup:attempt:${initial.attemptId}`, () => {});
});
it.each([
  { locale: "en", browser: "en-GB" },
  { locale: "es", browser: "es-ES" },
] as const)(
  "with the database missing, the page offers Start again and recovery without a deletion tick, with no password ($locale)",
  async ({ locale, browser }) => {
    const t = initialOwnerStrings[locale];
    const { app, requests } = await missingDatabaseFixture({ locale: browser });
    expect(shown(app)).toContain(t.salesWarning);
    const row = q<WtChoiceRow>(app, "start-again")!;
    expect(row.closest("[inert]")).toBeNull();
    expect(row.shadowRoot!.querySelector("button")!.disabled).toBe(false);
    expect(q(app, "retire-confirmed")).toBeNull();
    expect(
      app.shadowRoot!.querySelector("wt-input[type=password], input[type=password]"),
    ).toBeNull();
    expect(requests.some((r) => r.path.endsWith("/recover"))).toBe(false);
    expect(requests.some((r) => r.headers.has("X-Waitron-Setup-Owner"))).toBe(false);
  },
);

it("a tab holding the setup's key, with the box on its repair page and the database missing, drops the key and offers Start again", async () => {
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
  const { app, requests } = await missingDatabaseFixture({
    intercept(path) {
      if (path.endsWith("/first-setup/status"))
        return Response.json({ claimed: true, resolution: true });
    },
  });
  expect(q(app, "recover-backup")).not.toBeNull();
  const row = q<WtChoiceRow>(app, "start-again")!;
  expect(row.closest("[inert]")).toBeNull();
  expect(row.shadowRoot!.querySelector("button")!.disabled).toBe(false);
  expect(q(app, "abandon-attempt")).toBeNull();
  expect(q(app, "screen-cert")).toBeNull();
  expect(JSON.parse(sessionStorage.getItem(FIRST_SETUP_SESSION_KEY)!).owner).toBeUndefined();
  expect(requests.some((r) => /\/(resume|recover|claim|provision|start-again)$/.test(r.path))).toBe(
    false,
  );
});
