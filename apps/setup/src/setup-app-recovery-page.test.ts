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
import {
  enterBucket,
  RESTORABLE_PREVIEW,
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
} from "./widgets/test-helpers.js";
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

it("keeps Set up again on a reload from Open setup", () => {
  const before = location.href;
  try {
    history.replaceState(null, "", "?recover&box-language=en-GB");
    sessionStorage.setItem(destination, "mode");
    expect(takeRecoveryDestination({ claimed: false })).toBe("mode");
  } finally {
    history.replaceState(null, "", before);
  }
});

it.each([true, false])("only a stopped box opens live restore directly (%s)", async (stopped) => {
  const before = location.href;
  try {
    history.replaceState(null, "", "?recover=live&box-language=en-GB");
    const { api, requests } = wizardApi({
      claimed: true,
      resolution: false,
      intercept(path) {
        if (stopped && path === "/setup-api/status")
          return Response.json({
            environment: "production",
            liveRestoreOnly: true,
            savedBucket: { bucket: "copies", region: "eu-west-1", prefix: "", accessKeyId: "key" },
          });
        if (path === "/setup-api/recovery/storage")
          return Response.json({ backups: [], incomplete: false });
      },
    });
    const assign = vi.fn();
    const { el } = await mountWidget<SetupApp>("setup-app", {
      api,
      page: { protocol: "https:", assign },
    });
    if (!stopped) {
      await expect.poll(() => q(el, "screen-first-owner")).not.toBeNull();
      return;
    }
    await expect.poll(() => q(el, "screen-restore-bucket")).not.toBeNull();
    expect(requests.map(({ path }) => path)).toEqual(["/setup-api/status"]);
    const screen = q(el, "screen-restore-bucket")!;
    const input = (field: string) =>
      screen.shadowRoot!.querySelector<import("@waitron/ui").WtInput>(`[data-test=${field}]`)!;
    expect(input("bucket").value).toBe("copies");
    expect(input("accessKeyId").value).toBe("key");
    expect(input("region").value).toBe("eu-west-1");
    expect(input("secretAccessKey").value).toBe("");
    expect(input("secretAccessKey").hint).toBe("Saved");
    await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("[data-test=find]")!);
    await expect.poll(() => requests.at(-1)?.path).toBe("/setup-api/recovery/storage");
    await userEvent.click(screen.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!);
    await expect.poll(() => assign.mock.calls).toEqual([["/?box-language=en-GB"]]);
  } finally {
    history.replaceState(null, "", before);
  }
});

it("opens the backup choices once when Recover restarts into an unclaimed setup", async () => {
  const before = location.href;
  try {
    history.replaceState(null, "", "?recover=backup&box-language=en-GB");
    const { api } = wizardApi();
    const { el } = await mountWidget<SetupApp>("setup-app", { api });
    await expect.poll(() => q(el, "screen-role")).not.toBeNull();
    expect(new URLSearchParams(location.search).has("recover")).toBe(false);
  } finally {
    history.replaceState(null, "", before);
  }
});

it.each(["role", "mode", "connect"])(
  "a reload after recovery opens %s once on an unclaimed box",
  async (screen) => {
    sessionStorage.setItem(destination, screen);
    const { api } = wizardApi();
    const { el } = await mountWidget<SetupApp>("setup-app", { api });
    await expect.poll(() => q(el, "screen-" + screen)).not.toBeNull();
    if (screen === "connect") {
      const root = q(el, "screen-connect")!.shadowRoot!;
      expect(root.activeElement).toBe(root.querySelector("h1"));
    }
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

async function stopped(
  mayHaveSales: boolean,
  refusal?: string,
  unavailable = () => false,
  unsentRecords?: number,
  salesReadable?: boolean,
  refreshedSales = mayHaveSales,
  successorNodeId: string | null = null,
) {
  let changed = false;
  let restarted = false;
  const { api, requests } = wizardApi({
    claimed: true,
    intercept(path) {
      if (changed && path.endsWith("/resolution"))
        return Response.json({
          version: 2,
          inspectionId: "b".repeat(64),
          pair: "valid",
          database: "occupied",
          revision: 2,
          ownerGeneration: 1,
          emptyDatabase: false,
          artifacts: [],
        });
      if (path.endsWith("/resolution") && refusal === "inspection")
        return Response.json({ error: { code: "storage.disk_full" } }, { status: 507 });
      if (restarted && path === "/setup-api/status")
        return Response.json({
          provisioned: false,
          environment: "preproduction",
          developmentMode: true,
          needs: ["venue"],
        });
      if (path.endsWith("/first-setup/status"))
        return Response.json(
          restarted
            ? { claimed: false }
            : {
                claimed: true,
                resolution: true,
                mayHaveSales: changed ? refreshedSales : mayHaveSales,
                unsentRecords,
                salesReadable,
                moveUnavailable: unavailable(),
                diskFull: refusal === "full",
              },
        );
      if (path.endsWith("/recover")) {
        if (refusal) {
          if (refusal === "lost") throw new TypeError("lost");
          changed = refusal === "setup.attempt_conflict";
          const code = refusal;
          refusal = undefined;
          return Response.json({ error: { code, params: { successorNodeId } } }, { status: 409 });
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
    const { el, host, requests } = await stopped(sales, undefined, undefined, sales ? 0 : 2);
    expect(shown(el)).not.toContain("invoice records on this box");
    expect(shown(el)).toContain(
      sales ? "Sales made after the last backup" : "Setup stopped before it finished",
    );
    expect(!!q(el, "recover-backup")).toBe(sales);
    expect(q(el, "technical-details")).toBeTruthy();
    expect(q(el, "back")).toBeNull();
    if (sales) {
      const rows = [...el.shadowRoot!.querySelectorAll("wt-choice-row")];
      expect(rows.map((row) => [row.getAttribute("heading"), row.textContent!.trim()])).toEqual([
        ["Recover from backup", "Sales made after the last backup may be lost."],
        ["Set up again", "Only if there is no backup. The restaurant starts without its data."],
      ]);
    }
    expect(
      el.shadowRoot!.querySelector("wt-input[type=password], input[type=password]"),
    ).toBeNull();
    expect(q(el, "retire-confirmed")).toBeNull();
    expect(q(el, "reconnect-first")).toBeNull();
    await expectNoA11yViolations(host);
    await click(el, sales ? "recover-backup" : "start-again");
    await expect.poll(() => q(el, sales ? "screen-role" : "screen-mode")).not.toBeNull();
    expect(sessionStorage.getItem(destination)).toBeNull();
    if (!sales) expect(q(el, "screen-mode")).toHaveProperty("environment", "preproduction");
    if (sales) {
      const role = q<LitElement>(el, "screen-role")!;
      await role.updateComplete;
      const choose = role.shadowRoot!.querySelector<WtChoiceRow>("[data-test=choose-restore]")!;
      await userEvent.click(choose.shadowRoot!.querySelector("button")!);
      await expect.poll(() => q(el, "screen-restore")).not.toBeNull();
    }
    expect(requests.filter((r) => r.path === "/setup-api/status")).toHaveLength(2);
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

it.each([
  ["recover-backup", "main", "role"],
  ["start-again", "main", "mode"],
  ["recover-backup", "spare", "connect"],
  ["start-again", "spare", "connect"],
] as const)("after %s, %s sends one confirmation and opens %s", async (start, answer, screen) => {
  const id = start === "start-again" ? "5f3a9c12abcd" : null;
  const { el, host, requests } = await stopped(
    true,
    "restore.successor_unconfirmed",
    undefined,
    undefined,
    false,
    true,
    id,
  );
  await click(el, start);
  const title = q(el, "successor-heading");
  expect(title?.textContent?.trim()).toBe(
    id ? "Box 5F3A 9C12 was set up to replace this one" : "Is this the main box or a spare?",
  );
  expect(el.shadowRoot!.activeElement).toBe(title);
  const footer = q(el, "back")!.parentElement!;
  expect(getComputedStyle(footer).marginBlockStart).toBe("16px");
  expect(shown(el)).toContain("Only one Waitron box should be allowed to take sales at a time.");
  expect(shown(el)).toContain(
    "If another box is running Waitron, either (a) add this box as a spare or (b) shut down the other box to set up this box as the main Waitron server.",
  );
  expect(shown(el)).not.toContain("Only if there is no backup");
  expect(shown(el)).not.toContain("Sales made after the last backup");
  expect(el.shadowRoot!.querySelector("input[type=checkbox]")).toBeNull();
  expect([...el.shadowRoot!.querySelectorAll("wt-choice-row")].map((row) => row.heading)).toEqual([
    "Add this box as a spare",
    "Set up this box as the main Waitron server",
  ]);
  await expectNoA11yViolations(host);
  await click(el, answer);
  await expect.poll(() => q(el, "screen-" + screen)).not.toBeNull();
  expect(requests.filter(({ path }) => path.endsWith("/recover")).map(({ body }) => body)).toEqual(
    [false, true].map((confirmed) => ({
      confirmed,
      mayHaveSales: true,
      inspectionId: "a".repeat(64),
      revision: 1,
      ownerGeneration: 1,
    })),
  );
  if (screen === "connect") {
    const root = q(el, "screen-connect")!.shadowRoot!;
    expect(root.activeElement).toBe(root.querySelector("h1"));
    root.querySelector<HTMLElement>("[data-test=back]")!.click();
    await expect.poll(() => q(el, "screen-role")).not.toBeNull();
  }
});

it.each(["continue", "reload", "spare", "recent"])(
  "Main after recovery polling: %s",
  async (route) => {
    const { el } = await stopped(true, "restore.successor_unconfirmed");
    await click(el, "recover-backup");
    await click(el, "main");
    await expect.poll(() => q(el, "screen-role")).not.toBeNull();
    let app = el;
    if (route === "reload") {
      cleanupWidgets();
      sessionStorage.setItem(destination, "role");
      app = (await mountWidget<SetupApp>("setup-app", { api: wizardApi().api })).el;
      await expect.poll(() => q(app, "screen-role")).not.toBeNull();
    }
    const choose = async (choice: string) => {
      const role = q<LitElement>(app, "screen-role")!;
      await role.updateComplete;
      const row = role.shadowRoot!.querySelector<WtChoiceRow>(`[data-test=choose-${choice}]`)!;
      await userEvent.click(row.shadowRoot!.querySelector("button")!);
    };
    if (route === "spare") {
      await choose("mirror");
      const spare = q<LitElement>(app, "screen-connect")!;
      await spare.updateComplete;
      await userEvent.click(spare.shadowRoot!.querySelector<HTMLElement>("[data-test=back]")!);
      await expect.poll(() => q(app, "screen-role")).not.toBeNull();
    }
    await choose("restore-bucket");
    const page = app.shadowRoot!.querySelector("setup-restore-bucket-screen")!;
    await page.updateComplete;
    const preview = vi
      .spyOn(page.api, "previewBucketRestore")
      .mockRejectedValueOnce({
        code: "restore.stream_source_unchecked",
        params: route === "recent" ? { lastChangeAt: "2026-12-28T08:03:00Z" } : {},
      })
      .mockResolvedValue(RESTORABLE_PREVIEW);
    await enterBucket(page);
    const reviewed = new Promise<void>((resolve) => {
      page
        .shadowRoot!.querySelector("setup-recovery-copy")!
        .addEventListener("recovery-preview", (event) => {
          if (!(event as CustomEvent).detail.reviewing) resolve();
        });
    });
    await userEvent.click(page.shadowRoot!.querySelector<HTMLElement>("[data-test=review]")!);
    await reviewed;
    expect(preview.mock.calls.map(([, gone]) => gone)).toEqual(
      route === "continue" ? [false, true] : [false],
    );
  },
);

it("refocuses Spare after failure and keeps the confirmation through a full disk", async () => {
  const { el, requests } = await stopped(true, "restore.successor_unconfirmed");
  await click(el, "recover-backup");
  let refuse!: (error: Error) => void;
  const pending = new Promise<never>((_, reject) => {
    refuse = reject;
  });
  const send = vi
    .spyOn(el.api, "recoverFirstSetup")
    .mockReturnValueOnce(pending)
    .mockRejectedValueOnce({ code: "storage.disk_full" });
  await click(el, "spare");
  expect(q(el, "back")!.hasAttribute("disabled")).toBe(true);
  for (const name of ["main", "spare"]) expect(q(el, name)!.closest("[inert]")).not.toBeNull();
  refuse(new Error());
  await expect.poll(() => shown(el)).toContain("Request unsuccessful, please try again.");
  expect(el.shadowRoot!.activeElement).toBe(q(el, "spare"));
  await click(el, "spare");
  expect(el.shadowRoot!.activeElement).toBe(q(el, "retry-recovery"));
  await click(el, "retry-recovery");
  await expect.poll(() => q(el, "screen-connect")).not.toBeNull();
  expect(send.mock.calls.map((args) => args[2])).toEqual([true, true, true]);
  expect(requests.filter((r) => r.path.endsWith("/recover"))).toHaveLength(2);
});

it.each(["firstSetupStatus", "getStatus"] as const)(
  "says the box cannot be found when %s gets no answer, and Try again carries on without sending twice",
  async (silent) => {
    const { el, requests } = await stopped(true);
    const read = vi.spyOn(el.api, silent).mockRejectedValue(new TypeError("offline"));
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    q<HTMLElement>(el, "recover-backup")!.click();
    await vi.waitFor(() => expect(shown(el)).toContain("The box is restarting"));
    await vi.advanceTimersByTimeAsync(61_000);
    vi.useRealTimers();
    await expect
      .poll(() => shown(el))
      .toContain(
        "This page can't find the box. Check that the box is switched on and connected to the network, then try again.",
      );
    expect(sessionStorage.getItem(destination)).toBe("role");
    read.mockRestore();
    await click(el, "retry-recovery");
    await expect.poll(() => q(el, "screen-role")).not.toBeNull();
    expect(requests.filter((r) => r.path.endsWith("/recover"))).toHaveLength(1);
  },
);

it("explains a full disk and lets the person try again", async () => {
  const { el } = await stopped(false, "storage.disk_full");
  await click(el, "start-again");
  await expect.poll(() => shown(el)).toContain("disk is full");
  expect(q(el, "retry-recovery")!.getAttribute("variant")).toBe("primary");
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
  expect(
    q(el, "screen-connection")?.shadowRoot?.querySelector("wt-form-actions")?.shadowRoot
      ?.textContent,
  ).toContain("Setup needs a secure connection.");
});

it("offers only Retry until the box can check its files", async () => {
  let blocked = true;
  const { el, requests } = await stopped(true, undefined, () => blocked, undefined, true);
  expect(q(el, "technical-details")).toBeTruthy();
  expect(shown(el)).toContain("Waitron did not start");
  expect(q(el, "start-again")).toBeNull();
  expect(q(el, "recover-backup")).toBeNull();
  let offline!: (error: Error) => void;
  const pending = new Promise<never>((_, reject) => {
    offline = reject;
  });
  vi.spyOn(el.api, "firstSetupStatus").mockReturnValueOnce(pending);
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => q(el, "loading")).not.toBeNull();
  expect(q(el, "technical-details")).toBeTruthy();
  expect(el.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull();
  offline(new TypeError("offline"));
  await expect.poll(() => shown(el)).toContain("reach the box");
  expect(q(el, "technical-details")).toBeNull();
  blocked = false;
  el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
  await expect.poll(() => q(el, "recover-backup")).not.toBeNull();
  expect(q(el, "start-again")).not.toBeNull();
  expect(requests.some((r) => r.path.endsWith("/recover"))).toBe(false);
});

it("asks without mentioning invoices before any sale", async () => {
  const { el } = await stopped(false, "restore.successor_unconfirmed");
  await click(el, "start-again");
  await expect.poll(() => q(el, "successor-heading")).not.toBeNull();
  expect(shown(el)).not.toContain("invoices");
  const send = vi.spyOn(el.api, "recoverFirstSetup");
  await click(el, "start-again");
  const tick = el.shadowRoot!.querySelector<HTMLInputElement>("input[type=checkbox]")!;
  expect(tick.getAttribute("aria-invalid")).toBe("true");
  expect(send).not.toHaveBeenCalled();
  tick.click();
  await click(el, "start-again");
  expect(send.mock.calls.map((args) => args[2])).toEqual([true]);
});
it.each(["full", "inspection"])("shows disk full before a choice (%s)", async (failure) => {
  const { el } = await stopped(false, failure, () => failure === "full");
  expect(shown(el)).toContain("Setup stopped before it finished");
  expect(el.shadowRoot!.querySelector("[role=alert]")?.textContent?.trim()).toBe(
    "The box's disk is full.",
  );
  expect(q(el, "start-again")).toBeNull();
});
it("hides details while the restarting box cannot be reached", async () => {
  const { el } = await stopped(true, "lost");
  vi.spyOn(el.api, "firstSetupStatus").mockRejectedValue(new TypeError("offline"));
  const now = performance.now();
  using clock = vi.spyOn(performance, "now");
  await click(el, "start-again");
  await expect.poll(() => shown(el)).toContain("restarting");
  clock.mockReturnValue(now + 65000);
  await expect.poll(() => q(el, "retry-recovery"), { timeout: 4000 }).not.toBeNull();
  expect(q(el, "technical-details")).toBeNull();
});
it("offers a fresh choice if a lost request never reached the box", async () => {
  const { el, requests } = await stopped(true, "lost");
  const now = performance.now();
  using clock = vi.spyOn(performance, "now");
  await click(el, "start-again");
  await expect.poll(() => shown(el)).toContain("restarting");
  expect(shown(el)).toContain("The box is restarting");
  expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("section h1"));
  expect(shown(el)).toContain("This page will continue when the box is ready.");
  clock.mockReturnValue(now + 65000);
  await expect.poll(() => q(el, "recover-backup"), { timeout: 4000 }).not.toBeNull();
  expect(shown(el)).toContain("Request unsuccessful, please try again.");
  expect(requests.filter((r) => r.path.endsWith("/recover"))).toHaveLength(1);
});

it.each([false, true])(
  "asks again when clearing discovers sales (readable %s)",
  async (salesReadable) => {
    const { el, requests } = await stopped(
      false,
      "setup.attempt_conflict",
      undefined,
      undefined,
      salesReadable,
      true,
    );
    await click(el, "start-again");
    await expect.poll(() => requests.filter((r) => r.path.endsWith("/resolution"))).toHaveLength(2);
    await expect.poll(() => q(el, "recover-backup")).not.toBeNull();
    expect(shown(el)).toContain(salesReadable ? "Waitron did not start" : "this restaurant's data");
    expect(shown(el)).not.toContain("Request unsuccessful");
    expect(requests.filter((r) => r.path.endsWith("/recover"))).toHaveLength(1);
    await click(el, "start-again");
    await expect.poll(() => q(el, "screen-mode")).not.toBeNull();
    expect(requests.filter((r) => r.path.endsWith("/recover")).at(-1)?.body).toMatchObject({
      inspectionId: "b".repeat(64),
      revision: 2,
      mayHaveSales: true,
    });
  },
);

it.each([
  [1, "1 invoice record on this box has"],
  [12, "12 invoice records on this box have"],
  [1250, "1,250 invoice records on this box have"],
] as const)("shows %i unsent records on entry, Spare and Back", async (count, phrase) => {
  const { el, requests } = await stopped(
    true,
    "restore.successor_unconfirmed",
    undefined,
    count,
    true,
  );
  expect(shown(el)).toContain(phrase);
  await click(el, "start-again");
  await expect.poll(() => q(el, "successor-heading")).not.toBeNull();
  expect(q(el, "spare")!.textContent).toContain(
    phrase +
      " not been sent to the tax agency. A spare will not send " +
      (count === 1 ? "it" : "them") +
      ". The old files stay on this box if there is room.",
  );
  expect(q(el, "main")!.textContent).not.toContain(phrase);
  await click(el, "back");
  expect(el.shadowRoot!.activeElement).toBe(q(el, "recovery-title"));
  expect(shown(el)).toContain(phrase);
  expect(requests.filter((r) => r.path.endsWith("/recover"))).toHaveLength(1);
});

it.each([
  [false, 3, "Waitron cannot open this restaurant's data"],
  [undefined, 3, "Waitron did not start"],
  [true, 0, "Waitron did not start"],
  [true, undefined, "Waitron did not start"],
] as const)(
  "identifies readable sales (%s) without an unreliable or empty count (%s)",
  async (salesReadable, count, title) => {
    const { el } = await stopped(
      true,
      "restore.successor_unconfirmed",
      undefined,
      count,
      salesReadable,
    );
    const heading = el.shadowRoot!.querySelector("h1")!;
    expect(heading.textContent!.trim()).toBe(title);
    expect(shown(el)).not.toContain("invoice record");
    expect(el.shadowRoot!.activeElement).toBe(heading);
    await click(el, "recover-backup");
    await expect.poll(() => q(el, "spare")).not.toBeNull();
    expect(q(el, "spare")!.textContent!.trim()).toBe("");
  },
);

it.each(["recover-backup", "start-again"])(
  "keeps both choices after a refusal of %s",
  async (name) => {
    const { el, requests } = await stopped(true);
    let refuse!: (error: Error) => void;
    const pending = new Promise<never>((_, reject) => {
      refuse = reject;
    });
    const send = vi.spyOn(el.api, "recoverFirstSetup").mockReturnValueOnce(pending);
    const rows = [...el.shadowRoot!.querySelectorAll("wt-choice-row")];
    await click(el, name);
    expect(rows).toHaveLength(2);
    expect(q(el, "technical-details")).toBeNull();
    for (const row of rows) {
      expect(row.closest("[inert]")).not.toBeNull();
      expect(getComputedStyle(row.parentElement!).opacity).toBe("0.5");
      row.shadowRoot!.querySelector("button")!.click();
    }
    expect(send).toHaveBeenCalledTimes(1);
    refuse(new Error("Request failed"));
    const alert = () => el.shadowRoot!.querySelector("[role=alert]");
    await expect
      .poll(() => alert()?.textContent?.trim())
      .toBe("Request unsuccessful, please try again.");
    expect(rows[0]!.getBoundingClientRect().top - alert()!.getBoundingClientRect().bottom).toBe(12);
    expect(getComputedStyle(rows[0]!.parentElement!).opacity).toBe("1");
    const choice = q(el, name)!;
    expect(choice.shadowRoot!.activeElement).toBe(choice.shadowRoot!.querySelector("button"));
    await click(el, name);
    await expect
      .poll(() => q(el, name === "start-again" ? "screen-mode" : "screen-role"))
      .not.toBeNull();
    expect(requests.filter((r) => r.path.endsWith("/recover"))).toHaveLength(1);
  },
);

it.each([true, false])(
  "reports a refusal if a new inspection leaves the same choices (sales %s)",
  async (mayHaveSales) => {
    const { el, requests } = await stopped(mayHaveSales, "setup.attempt_conflict");
    const name = mayHaveSales ? "recover-backup" : "start-again";
    await click(el, name);
    await expect.poll(() => shown(el)).toContain("Request unsuccessful, please try again.");
    expect(requests.filter((r) => r.path.endsWith("/recover"))).toHaveLength(1);
    expect(q(el, name)).not.toBeNull();
  },
);

import { encodeMasterKeyCode } from "@waitron/shared";
import { typeMasterKey } from "./widgets/test-helpers.js";

const refusal = (code: string, status: number) =>
  Promise.resolve(Response.json({ error: { code } }, { status }));

async function damaged(
  copy = true,
  protocol = "https:",
  spare = false,
  reportSent = false,
  unsentRecords = 1,
) {
  const state = { copy, spare, reportSent };
  const health = { waiting: false, recovery: false };
  const replies: Promise<Response>[] = [];
  const page = { protocol, assign: vi.fn() };
  const { api, requests } = wizardApi({
    claimed: true,
    intercept(path) {
      if (health.recovery && path === "/recovery-api/status")
        return Response.json({ failures: 3, level: "failed" });
      if (health.recovery) return new Response("", { status: 404 });
      if (path.endsWith("/first-setup/status"))
        return Response.json({
          claimed: true,
          resolution: true,
          mayHaveSales: true,
          salesReadable: true,
          unsentRecords,
          settings: state,
        });
      if (path.endsWith("/settings")) return replies.shift();
      if (path === "/health")
        return Response.json(health.waiting ? {} : { ok: true, tradingAvailable: false });
    },
  });
  const { el } = await mountWidget<SetupApp>("setup-app", {
    api,
    browserLanguages: ["en-GB"],
    page,
  });
  await expect.poll(() => q(el, "recovery-title")).not.toBeNull();
  const posts = () => requests.filter((r) => r.path.endsWith("/settings"));
  return { el, page, replies, state, health, posts };
}

it.each([true, false])("shows the report line only for an accepted report (%s)", async (sent) => {
  const { el } = await damaged(true, "https:", false, sent);
  expect(shown(el).includes("A report has been sent to Waitron.")).toBe(sent);
});

it("offers the secure connection instead of a key field on HTTP", async () => {
  const { el } = await damaged(true, "http:");
  expect(shown(el)).toContain("Restoring them needs a secure connection.");
  expect(q(el, "secure-connection")?.getAttribute("href")).toBe("/setup/connection");
  expect(q(el, "technical-details")?.textContent?.trim()).toBe("Technical details");
  expect(q(el, "technical-details")!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(el.shadowRoot!.querySelector("wt-master-key-input")).toBeNull();
});

it("restores only after key and confirmation, keeps the tick across a wrong key and follows the restarted box", async () => {
  const { el, page, replies, posts } = await damaged();
  const root = el.shadowRoot!;
  expect(root.activeElement).toBe(q(el, "recovery-title"));
  expect(q(el, "start-again")).toBeNull();
  const key = root.querySelector("wt-master-key-input")!;
  const tick = root.querySelector<HTMLInputElement>("input[type=checkbox]")!;
  await click(el, "restore-settings");
  expect(posts()).toHaveLength(0);
  expect(root.activeElement).toBe(key);
  expect(tick.getAttribute("aria-invalid")).toBe("true");
  expect(root.querySelector("small.error")).toBeNull();
  const masterKey = encodeMasterKeyCode(new Uint8Array(16).fill(7));
  await typeMasterKey(el, masterKey);
  expect(q(el, "technical-details")?.getAttribute("href")).toBe(
    "/?report&from-setup&box-language=en-GB",
  );
  expect(q(el, "restore-settings")!.hasAttribute("disabled")).toBe(true);
  await userEvent.click(tick);
  let answer!: (response: Response) => void;
  replies.push(
    new Promise<Response>((resolve) => {
      answer = resolve;
    }),
  );
  key.focus();
  await userEvent.keyboard("{Enter}");
  expect(posts().map((r) => r.body)).toEqual([
    { inspectionId: "a".repeat(64), revision: 1, ownerGeneration: 1, masterKey, confirmed: true },
  ]);
  expect(key.disabled && tick.disabled).toBe(true);
  expect(q(el, "technical-details")).toBeNull();
  answer(
    Response.json(
      { error: { code: "promotion.break_glass_invalid", params: { keyName: "April" } } },
      { status: 409 },
    ),
  );
  await expect.poll(() => key.error).toContain("April");
  expect(root.activeElement).toBe(key);
  expect(tick.checked).toBe(true);
  expect(q(el, "restore-settings")!.hasAttribute("disabled")).toBe(true);
  expect(key.shadowRoot!.querySelector("wt-input")!.value).toBe("");
  await typeMasterKey(el, masterKey);
  replies.push(refusal("unknown", 500));
  await click(el, "restore-settings");
  await expect.poll(() => shown(el)).toContain("Request unsuccessful");
  replies.push(Promise.resolve(Response.json({ restarting: true })));
  await click(el, "restore-settings");
  await expect.poll(() => page.assign.mock.calls).toEqual([["/"]]);
  expect(posts()).toHaveLength(3);
});

it("offers the existing backup choices for an unusable copy after the right key", async () => {
  const { el, replies } = await damaged();
  await typeMasterKey(el, encodeMasterKeyCode(new Uint8Array(16).fill(7)));
  await click(el, "restore-settings");
  expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("input[type=checkbox]"));
  await userEvent.click(el.shadowRoot!.querySelector<HTMLInputElement>("input[type=checkbox]")!);
  replies.push(refusal("backup.artifact_invalid", 409));
  await click(el, "restore-settings");
  await expect.poll(() => shown(el)).toContain("could not be restored.");
  expect(q(el, "technical-details")).toBeTruthy();
  expect(q(el, "recover-backup")).toBeTruthy();
  expect(el.shadowRoot!.activeElement).toBe(q(el, "recovery-title"));
});

it.each(["setup", "health", "recovery"])(
  "keeps inputs on disk full and follows a slow restart to %s",
  async (destination) => {
    const { el, replies, health, page } = await damaged();
    await typeMasterKey(el, encodeMasterKeyCode(new Uint8Array(16).fill(7)));
    await userEvent.click(el.shadowRoot!.querySelector<HTMLInputElement>("input[type=checkbox]")!);
    replies.push(refusal("storage.disk_full", 507));
    await click(el, "restore-settings");
    await expect.poll(() => shown(el)).toContain("The box's disk is full.");
    health.waiting = true;
    const reply =
      destination === "setup"
        ? new Response("", { status: 502 })
        : Response.json({ restarting: true });
    replies.push(Promise.resolve(reply));
    const now = performance.now();
    using clock = vi.spyOn(performance, "now");
    await click(el, "restore-settings");
    await expect.poll(() => shown(el)).toContain("The box is restarting");
    expect(q(el, "technical-details")).toBeNull();
    expect(shown(el)).not.toContain("This page will continue");
    clock.mockReturnValue(now + 65000);
    await expect
      .poll(() => shown(el), { timeout: 4000 })
      .toContain(
        "Restarting is taking longer than expected. Keep this page open: it continues automatically when the box is ready.",
      );
    expect(page.assign).not.toHaveBeenCalled();
    if (destination === "setup") {
      await expect.poll(() => q(el, "restore-settings"), { timeout: 4000 }).not.toBeNull();
      return expect(shown(el)).toContain("Request unsuccessful");
    }
    health.recovery = destination === "recovery";
    health.waiting = health.recovery;
    await expect.poll(() => page.assign.mock.calls, { timeout: 4000 }).toEqual([["/"]]);
  },
);

it("refreshes the choices when the copy disappears after inspection", async () => {
  const { el, replies, state } = await damaged();
  await typeMasterKey(el, encodeMasterKeyCode(new Uint8Array(16).fill(7)));
  await userEvent.click(el.shadowRoot!.querySelector<HTMLInputElement>("input[type=checkbox]")!);
  state.copy = false;
  replies.push(refusal("setup.attempt_conflict", 409));
  await click(el, "restore-settings");
  await expect.poll(() => q(el, "recover-backup")).not.toBeNull();
  expect(q(el, "restore-settings")).toBeNull();
  expect(shown(el)).toContain("settings are damaged or missing.");
  expect(shown(el)).toContain("1 invoice record");
  expect(el.shadowRoot!.querySelector("wt-master-key-input")).toBeNull();
});

it.each([true, false])(
  "puts a joined spare first and offers only the switch if repair is unavailable (copy %s)",
  async (copy) => {
    const { el, replies } = await damaged(copy, "https:", true);
    const root = el.shadowRoot!;
    const headings = () => [...root.querySelectorAll("h2")].map((h) => h.textContent?.trim());
    if (copy) {
      expect(headings()).toEqual(["Switch to the spare box", "Or restore the settings"]);
      expect(shown(el)).toContain(settingsSpare("en-GB").unsentOne);
      const key = root.querySelector("wt-master-key-input")!;
      await key.updateComplete;
      const tickList = root.querySelector(".tick-list")!;
      expect(getComputedStyle(tickList).marginBlockEnd).toBe("24px");
      expect(tickList.getBoundingClientRect().top - key.getBoundingClientRect().bottom).toBe(16);
      await typeMasterKey(el, encodeMasterKeyCode(new Uint8Array(16).fill(7)));
      await userEvent.click(root.querySelector<HTMLInputElement>("input[type=checkbox]")!);
      replies.push(refusal("backup.artifact_invalid", 409));
      await click(el, "restore-settings");
      await expect.poll(() => shown(el)).toContain("could not be restored.");
    }
    expect(headings()).toEqual(["Switch to the spare box"]);
    expect(q(el, "technical-details")).toBeTruthy();
    expect(shown(el)).toContain("This box cannot be used.");
    expect(shown(el)).toContain("1 invoice record");
    expect(shown(el)).toContain(
      "This box has no confirmation from the tax agency for 1 invoice record. After the switch, the spare box sends it if it already has a copy. If not, the record is only on this box and is not sent.",
    );
    expect([...root.querySelectorAll("ol li")].map((li) => li.textContent)).toEqual([
      "Shut down this box.",
      expect.stringContaining("Scan the QR code on the spare box"),
    ]);
    expect(root.querySelector("wt-choice-row, wt-master-key-input")).toBeNull();
  },
);

import { settingsSpare } from "./i18n/settings-spare.js";

it.each(["ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "localises both spare steps and headings in %s",
  (locale) => {
    const english = settingsSpare("en-GB");
    const words = settingsSpare(locale);
    expect(words.title).not.toBe(english.title);
    expect(words.alternative).not.toBe(english.alternative);
    expect(words.stopped).not.toBe(english.stopped);
    expect(words.steps).toHaveLength(2);
    for (const step of words.steps) expect(english.steps).not.toContain(step);
  },
);

it("explains which records the spare can send when settings cannot be restored", async () => {
  const { el } = await damaged(false, "https:", true, false, 1250);
  expect(shown(el)).toContain(
    "This box has no confirmation from the tax agency for 1,250 invoice records. After the switch, the spare box sends those it already has a copy of. Any others are only on this box and are not sent.",
  );
});

it("omits the spare warning when all invoice records are confirmed", async () => {
  const { el } = await damaged(true, "https:", true, false, 0);
  expect(shown(el)).not.toContain("After the switch");
});

it.each(["running", "recovery"])(
  "Back gives up setup and a lost hold returns to the %s box",
  async (box) => {
    let running = false;
    const { api } = wizardApi({
      claimed: true,
      intercept(path) {
        if (path.endsWith("/first-setup/status"))
          return running
            ? new Response(null, { status: 404 })
            : Response.json({
                claimed: true,
                resolution: true,
                failedStart: true,
                mayHaveSales: true,
              });
        if (path.endsWith("/recover")) {
          running = true;
          return new Response(null, { status: 409 });
        }
        if (path === "/recovery-api/status" && box === "recovery")
          return Response.json({ level: "recovery", failures: 3 });
        if (path === "/health")
          return box === "running"
            ? Response.json({ ok: true, startedAt: "2026-12-29T00:00:00Z" })
            : new Response(null, { status: 404 });
      },
    });
    const assign = vi.fn();
    const { el } = await mountWidget<SetupApp>("setup-app", {
      api,
      page: { protocol: "https:", assign },
    });
    await expect.poll(() => q(el, "recover-backup")).not.toBeNull();
    const back = q(el, "back")!;
    expect(back).not.toBeNull();
    const form = back.closest("form")!;
    expect(form.getAttribute("action")).toBe("/recovery-api/setup?box-language=en-GB");
    expect(form.method).toBe("post");
    expect(new FormData(form).get("choice")).toBe("keep");
    const submit = vi.spyOn(form, "requestSubmit").mockImplementation(() => {});
    await click(el, "back");
    if (box === "running") {
      await expect.poll(() => assign.mock.calls).toEqual([["/?box-language=en-GB"]]);
      expect(submit).not.toHaveBeenCalled();
      assign.mockClear();
    } else await expect.poll(() => submit.mock.calls.length).toBe(1);
    await click(el, "recover-backup");
    await expect.poll(() => assign.mock.calls).toEqual([["/?box-language=en-GB"]]);
    expect(sessionStorage.getItem(destination)).toBeNull();
  },
);

it("keeps the language chosen on the failed start when opening setup", async () => {
  const before = location.href;
  try {
    history.replaceState(null, "", "?recover&box-language=es-ES");
    const { api } = wizardApi({
      claimed: true,
      intercept(path) {
        if (path.endsWith("/first-setup/status"))
          return Response.json({
            claimed: true,
            resolution: true,
            failedStart: true,
            mayHaveSales: true,
          });
      },
    });
    const { el } = await mountWidget<SetupApp>("setup-app", { api, browserLanguages: ["en-GB"] });
    await expect.poll(() => q(el, "back")).not.toBeNull();
    expect(q(el, "back")!.closest("form")!.getAttribute("action")).toBe(
      "/recovery-api/setup?box-language=es-ES",
    );
  } finally {
    history.replaceState(null, "", before);
  }
});

it("returns in the chosen language when retrying setup status after losing permission", async () => {
  const before = location.href;
  try {
    history.replaceState(null, "", "?recover&box-language=es-ES");
    const { el } = await stopped(true, "inspection");
    el.page = { protocol: "https:", assign: vi.fn() };
    vi.spyOn(el.api, "firstSetupStatus").mockRejectedValue({ status: 404 });
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
    await expect.poll(() => el.page.assign).toHaveBeenCalledWith("/?box-language=es-ES");
  } finally {
    history.replaceState(null, "", before);
  }
});
