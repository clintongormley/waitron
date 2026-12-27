import { afterEach, expect, it, vi } from "vitest";
import {
  sendRecovery,
  takeRecoveryDestination,
  waitForRecovery,
} from "./screens/setup-recovery.js";
import { wizardApi } from "../test/first-setup-browser.js";
import { q } from "../test/missing-database-browser.js";
import type { SetupApp } from "./setup-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { FIRST_SETUP_SESSION_KEY } from "./first-setup-session.js";

const destination = "waitron-setup-after-recovery";
afterEach(() => {
  vi.useRealTimers();
  cleanupWidgets();
  sessionStorage.removeItem(destination);
  sessionStorage.removeItem(FIRST_SETUP_SESSION_KEY);
});

it.each([
  { claimed: true, resolution: true },
  { claimed: false, busy: true },
])("keeps the recovery destination across a reload during restart %j", async (first) => {
  sessionStorage.setItem(destination, "role");
  expect(takeRecoveryDestination(first)).toBeUndefined();
  expect(takeRecoveryDestination({ claimed: false })).toBe("role");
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

it("waits through the stopped box and a busy start after a lost reply without sending twice", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
  let offline = true;
  const replies = [
    { claimed: true, resolution: true },
    { claimed: false, busy: true },
    { claimed: false, conflict: true },
    { claimed: false },
  ];
  const { api, requests } = wizardApi({
    intercept(path) {
      if (path.endsWith("/recover")) throw new TypeError("disconnected");
      if (path.endsWith("/first-setup/status")) {
        if (offline) throw new TypeError("box offline");
        return Response.json(replies.shift());
      }
    },
  });
  const snapshot = { inspectionId: "a".repeat(64), revision: 1, ownerGeneration: 1 };
  await sendRecovery(api, snapshot, true, false, "role");
  expect(sessionStorage.getItem(destination)).toBe("role");
  expect(await waitForRecovery(api, () => false)).toBe(false);
  expect(sessionStorage.getItem(destination)).toBe("role");
  const waiting = waitForRecovery(api, () => true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(await waiting).toBe(false);
  expect(sessionStorage.getItem(destination)).toBe("role");
  offline = false;
  const retry = waitForRecovery(api, () => true);
  await vi.advanceTimersByTimeAsync(3000);
  expect(await retry).toBe(true);
  expect(replies).toHaveLength(0);
  expect(requests.filter(({ path }) => path.endsWith("/recover"))).toHaveLength(1);
});

it("clears the destination on refusal and leaves the reason for the page", async () => {
  const { api } = wizardApi({
    intercept: () => Response.json({ error: { code: "storage.disk_full" } }, { status: 507 }),
  });
  const snapshot = { inspectionId: "a".repeat(64), revision: 1, ownerGeneration: 1 };
  await expect(sendRecovery(api, snapshot, false, false, "mode")).rejects.toMatchObject({
    code: "storage.disk_full",
  });
  expect(sessionStorage.getItem(destination)).toBeNull();
});
