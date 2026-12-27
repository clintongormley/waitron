import { afterEach, expect, it } from "vitest";
import { wizardApi } from "../test/first-setup-browser.js";
import { q } from "../test/missing-database-browser.js";
import type { SetupApp } from "./setup-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";

const destination = "waitron-setup-after-recovery";
afterEach(() => {
  cleanupWidgets();
  sessionStorage.removeItem(destination);
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
});

it.each(["role", "mode"])(
  "a reload after recovery opens %s once on an unclaimed box",
  async (screen) => {
    sessionStorage.setItem(destination, screen);
    const { api } = wizardApi();
    const { el } = await mountWidget<SetupApp>("setup-app", { api });
    await expect.poll(() => q(el, "screen-" + screen)).not.toBeNull();
    expect(sessionStorage.getItem(destination)).toBeNull();
  },
);

it("a saved recovery choice never bypasses a claimed setup", async () => {
  sessionStorage.setItem(destination, "role");
  const { api } = wizardApi({ claimed: true, resolution: false });
  const { el } = await mountWidget<SetupApp>("setup-app", { api });
  await expect.poll(() => q(el, "screen-first-owner")).not.toBeNull();
  expect(q(el, "screen-role")).toBeNull();
  expect(sessionStorage.getItem(destination)).toBeNull();
});
