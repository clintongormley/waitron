import { afterEach, expect, it, vi } from "vitest";
import {
  sendRecovery,
  takeRecoveryDestination,
  waitForRecovery,
} from "./screens/setup-recovery.js";
import { wizardApi } from "../test/first-setup-browser.js";
import { click, q, shown } from "../test/missing-database-browser.js";
import { userEvent } from "vitest/browser";
import type { WtChoiceRow } from "@waitron/ui";
import type { LitElement } from "lit";
import type { SetupApp } from "./setup-app.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./widgets/test-helpers.js";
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

async function stopped(mayHaveSales: boolean, refusal?: string, unavailable = () => false) {
  let restarted = false;
  const { api, requests } = wizardApi({
    claimed: true,
    intercept(path) {
      if (path.endsWith("/first-setup/status"))
        return Response.json(
          restarted
            ? { claimed: false }
            : { claimed: true, resolution: true, mayHaveSales, moveUnavailable: unavailable() },
        );
      if (path.endsWith("/recover")) {
        if (refusal) {
          const code = refusal;
          refusal = undefined;
          return Response.json(
            { error: { code, params: { successorNodeId: null } } },
            { status: 409 },
          );
        }
        restarted = true;
        return Response.json({ restarting: true });
      }
    },
  });
  const { el, host } = await mountWidget<SetupApp>("setup-app", {
    api,
    browserLanguages: ["en-GB"],
  });
  await expect.poll(() => q(el, "screen-first-owner")).not.toBeNull();
  return { el, host, requests };
}

it.each([false, true])(
  "offers recovery according to possible sales (%s), without a wipe",
  async (sales) => {
    const { el, host, requests } = await stopped(sales);
    expect(shown(el)).toContain(
      sales ? "Sales made after the last backup" : "Setup stopped before it finished",
    );
    expect(!!q(el, "recover-backup")).toBe(sales);
    expect(
      el.shadowRoot!.querySelector("wt-input[type=password], input[type=password]"),
    ).toBeNull();
    expect(q(el, "retire-confirmed")).toBeNull();
    expect(q(el, "reconnect-first")).toBeNull();
    await expectNoA11yViolations(host);
    await click(el, sales ? "recover-backup" : "start-again");
    await expect.poll(() => q(el, sales ? "screen-role" : "screen-mode")).not.toBeNull();
    expect(sessionStorage.getItem(destination)).toBeNull();
    if (sales) {
      const role = q<LitElement>(el, "screen-role")!;
      await role.updateComplete;
      const choose = role.shadowRoot!.querySelector<WtChoiceRow>("[data-test=choose-restore]")!;
      await userEvent.click(choose.shadowRoot!.querySelector("button")!);
      await expect.poll(() => q(el, "screen-restore")).not.toBeNull();
    }
    const sent = requests.find(({ path }) => path.endsWith("/recover"))!;
    expect(sent.headers.has("X-Waitron-Setup-Owner")).toBe(false);
    expect(sent.body).toEqual({
      inspectionId: "a".repeat(64),
      revision: 1,
      ownerGeneration: 1,
      mayHaveSales: sales,
      confirmed: false,
    });
    expect(
      requests.filter(({ path }) => path.includes("/resolution/")).map(({ path }) => path),
    ).toEqual(["/setup-api/first-setup/resolution/recover"]);
  },
);

it("requires the replacement tick before setting up again", async () => {
  const { el, host, requests } = await stopped(true, "restore.successor_unconfirmed");
  await click(el, "start-again");
  await expect.poll(() => q(el, "successor-heading")).not.toBeNull();
  expect(shown(el)).not.toContain("Another box took over from this one.");
  await click(el, "start-again");
  expect(requests.filter(({ path }) => path.endsWith("/recover"))).toHaveLength(1);
  await expectNoA11yViolations(host);
  el.shadowRoot!.querySelector<HTMLInputElement>("input[type=checkbox]")!.click();
  await click(el, "start-again");
  await expect.poll(() => q(el, "screen-mode")).not.toBeNull();
  expect(requests.filter(({ path }) => path.endsWith("/recover")).map(({ body }) => body)).toEqual(
    [false, true].map((confirmed) => expect.objectContaining({ confirmed, mayHaveSales: true })),
  );
});

it("explains a full disk and lets the person try again", async () => {
  const { el } = await stopped(false, "storage.disk_full");
  await click(el, "start-again");
  await expect.poll(() => shown(el)).toContain("disk is full");
  await click(el, "retry-recovery");
  await expect.poll(() => q(el, "screen-mode")).not.toBeNull();
});

it("opens connection help when the stopped box refuses an insecure request", async () => {
  const { el } = await stopped(true, "setup.connection_insecure");
  await click(el, "recover-backup");
  await expect
    .poll(
      () => q(el, "screen-connection")?.shadowRoot?.querySelector("[data-test=trust-help]") ?? null,
    )
    .not.toBeNull();
});

it("offers only Retry until the box can check its files", async () => {
  let blocked = true;
  const { el, requests } = await stopped(true, undefined, () => blocked);
  expect(q(el, "start-again")).toBeNull();
  expect(q(el, "recover-backup")).toBeNull();
  blocked = false;
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => q(el, "recover-backup")).not.toBeNull();
  expect(q(el, "start-again")).not.toBeNull();
  expect(requests.some((r) => r.path.endsWith("/recover"))).toBe(false);
});
