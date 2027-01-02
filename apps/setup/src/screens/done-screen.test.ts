import { es as setupEs } from "../i18n/strings.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { actionRefusal, cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { setLocale } from "../i18n/t.js";
import "./done-screen.js";
import { SetupDoneScreen } from "./done-screen.js";
import "./review-screen.js";
import type { SetupReviewScreen } from "./review-screen.js";
import { SetupApi } from "../api/client.js";
import type { SetupBoxLabel } from "../widgets/box-label.js";

/** A one-pixel image, standing in for a drawn QR. */
const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const q = (el: SetupDoneScreen, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel);

const clockRefusal = (el: SetupDoneScreen) =>
  q(el, ".clock wt-form-actions") ? actionRefusal(el) : null;

/** What a trading server answers at `/recovery-api/status`: no such route. */
const trading = () => Promise.reject({ code: "server.internal", status: 404 });

const getReadyHealth = async () => "ready" as const;

function apiWith(
  getStatus: () => Promise<unknown>,
  overrides: {
    getBoxHealth?: SetupApi["getBoxHealth"];
    getRecoveryStatus?: () => Promise<unknown>;
    restoreClock?: unknown;
  } = {},
): SetupApi {
  return {
    getStatus,
    getRecoveryStatus: trading,
    getBoxHealth: getReadyHealth,
    ...overrides,
  } as unknown as SetupApi;
}

async function mountDone(
  getStatus: () => Promise<unknown>,
  extra: Partial<SetupDoneScreen> = {},
): Promise<SetupDoneScreen> {
  const { el } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
    api: apiWith(getStatus),
    startDelayMs: 0,
    pollIntervalMs: 3,
    ...extra,
  });
  return el;
}

const RESTART_EN =
  "The box is restarting. This page is checking for it and will show Dashboard and Point of Sale here when it is back. Keep it open.";
const RESTART_ES = setupEs["done.restarting"];
const READY_EN = "The box is ready. Open it here:";
const readySetupRoute = () => Promise.reject({ code: "server.internal", status: 404 });
const readyHealthResponse = () => Response.json({ ok: true, startedAt: "2026-12-02T12:00:00Z" });
const JOINING_BODY_EN =
  "The sign-in to the restaurant's primary worked. This box now takes its first copy of the restaurant's data from the primary, over the restaurant's network; no internet is needed. This can take a few minutes. It restarts by itself when it has the copy, and then waits as the standby. The primary keeps selling throughout.";
const JOINING_STATUS_EN = "Joining. This can take a few minutes.";
const JOINING_STATUS_ES = setupEs["done.joining.status"];

/** Waits past the first poll a trading server would make (`startDelayMs: 0`) and redraws. */
async function afterATimerTurn(el: SetupDoneScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 20));
  await el.updateComplete;
}

const WAITING_EN =
  "The box needs you to confirm its time again. Check that both times below are right, then press Confirm the time. If the box's time is wrong, press This device to set it from this device's time.";
const CONFIRMED_EN = "Time confirmed. This page shows when the box is ready.";
const WAITING = { code: "server.waiting_for_clock", status: 503, params: { confirmed: false } };
const WAITING_CONFIRMED = { ...WAITING, params: { confirmed: true } };
const SERVER_MS = new Date(2026, 10, 14, 9, 30, 5).getTime();
const DEVICE_MS = new Date(2026, 10, 14, 9, 30, 7).getTime();
const SERVER_LABEL = "14 Nov 2026 09:30:05";
const DEVICE_LABEL = "14 Nov 2026 09:30:07";

/** The waiting app's clock routes, answering as `start-clock-waiting.ts` does unless told otherwise. */
function clockApi(
  answers: { compare?: object; confirm?: object; set?: object; refuseKey?: boolean } = {},
) {
  const sent: { route: string; body: Record<string, unknown> }[] = [];
  let challenges = 0;
  const restoreClock = vi.fn(async (route: string, body: Record<string, unknown>) => {
    sent.push({ route, body });
    if (answers.refuseKey) throw { code: "promotion.break_glass_invalid", status: 403 };
    if (route === "challenge") return { id: `challenge-${++challenges}` };
    const times = { deviceMs: DEVICE_MS, serverMs: SERVER_MS };
    if (route === "compare") return answers.compare ?? { result: "agrees", ...times };
    if (route === "confirm") return answers.confirm ?? { result: "confirmed", ...times };
    return answers.set ?? { status: "set" };
  });
  return { sent, restoreClock };
}

function clockApiWith(
  clock: ReturnType<typeof clockApi>,
  getStatus: () => Promise<unknown>,
): SetupApi {
  return apiWith(getStatus, { restoreClock: clock.restoreClock });
}

function mountWaiting(
  clock: ReturnType<typeof clockApi>,
  extra: Partial<SetupDoneScreen> = {},
): Promise<SetupDoneScreen> {
  const getStatus = vi.fn().mockRejectedValue(WAITING);
  return mountDone(getStatus, {
    api: clockApiWith(clock, getStatus),
    nodeRecoveryKey: "node-key-secret",
    pollIntervalMs: 100000,
    ...extra,
  });
}

afterEach(() => {
  setLocale("en-GB");
  cleanupWidgets();
});

describe("the Cloud line", () => {
  const line = (el: SetupDoneScreen) => q(el, "setup-done-cloud-line");

  it("follows the mode and comes before the box's own state, after a sign-in", async () => {
    const cloudResult = vi.fn(async () => ({ connected: "yes" as const }));
    const el = await mountDone(readySetupRoute, {
      api: { ...apiWith(readySetupRoute), cloudResult } as unknown as SetupApi,
      onboardingIntent: "prepare",
      cloudSignedIn: true,
    });
    await expect
      .poll(() => line(el)?.shadowRoot?.textContent?.trim())
      .toBe("Connected to Waitron Cloud.");
    expect(line(el)!.previousElementSibling?.className).toBe("mode");
    expect(line(el)!.nextElementSibling).toBe(q(el, "[data-test=status]"));
  });
});

describe("setup-done-screen", () => {
  it("waits before the first restart read and measures the next wait from its answer", async () => {
    vi.useFakeTimers();
    try {
      let release!: () => void;
      const answer = new Promise<void>((resolve) => {
        release = resolve;
      });
      const getStatus = vi.fn(() => answer);
      await mountDone(getStatus, { startDelayMs: 800, pollIntervalMs: 1500 });
      await vi.advanceTimersByTimeAsync(799);
      expect(getStatus).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(getStatus).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(1800);
      expect(getStatus).toHaveBeenCalledTimes(1);
      release();
      await vi.advanceTimersByTimeAsync(1499);
      expect(getStatus).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(getStatus).toHaveBeenCalledTimes(2);
    } finally {
      cleanupWidgets();
      vi.useRealTimers();
    }
  });

  it("hands the master key box the pack PDF while the page is open, and drops it on leaving", async () => {
    const el = await mountDone(() => new Promise(() => {}), {
      onboardingIntent: "prepare",
      masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
      masterKeyName: "2026-11-23 · QZJV",
      recoveryPackPdf: btoa("%PDF-test"),
    });
    const box = el.shadowRoot!.querySelector<HTMLElement & { pdfUrl?: string }>(
      "wt-master-key-box",
    )!;
    const href = box.pdfUrl!;
    const response = await fetch(href);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(await response.text()).toBe("%PDF-test");
    el.remove();
    await expect(fetch(href)).rejects.toThrow();
  });

  it.each(["en-GB", "es-ES"] as const)(
    "a preparation setup's finished page shows no box key (%s)",
    async (locale) => {
      setLocale(locale);
      const el = await mountDone(() => new Promise(() => {}), {
        onboardingIntent: "prepare",
        masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
        masterKeyName: "2026-11-23 · QZJV",
        recoveryPackPdf: btoa("%PDF-pack"),
      });
      expect(q(el, "[data-test=master-key-box]")).not.toBeNull();
      el.shadowRoot!.querySelector("wt-master-key-box")!.dispatchEvent(
        new CustomEvent("wt-master-key-used", { bubbles: true, composed: true }),
      );
      await el.updateComplete;
      await userEvent.click(q(el, "[data-test=pack-continue]")!);
      await el.updateComplete;
      expect(q(el, "[data-test=links]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector('[data-test^="break-glass"]')).toBeNull();
      expect(q(el, "[data-test=recovery-pack-replacement]")).toBeNull();
      expect(el.shadowRoot!.textContent).not.toMatch(/box key|clave del servidor/i);
      const declared = [...SetupDoneScreen.elementProperties.keys()].map(String);
      expect(declared.filter((name) => name.startsWith("breakGlass"))).toEqual([]);
    },
  );

  it("keeps app links hidden until the box is ready", async () => {
    const getStatus = vi.fn().mockResolvedValue({ provisioned: false });
    const getBoxHealth = vi.fn().mockResolvedValue("waiting");
    const el = await mountDone(getStatus, { api: apiWith(getStatus, { getBoxHealth }) });
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(1));
    expect(q(el, "[data-test=link-dashboard]")).toBeNull();
    expect(q(el, "[data-test=link-till]")).toBeNull();
    getStatus.mockRejectedValue({ code: "server.internal", status: 404 });
    await vi.waitFor(() => expect(getBoxHealth).toHaveBeenCalled());
    expect(q(el, "[data-test=link-dashboard]")).toBeNull();
    expect(q(el, "[data-test=link-till]")).toBeNull();
    getBoxHealth.mockResolvedValue("ready");
    await vi.waitFor(() => expect(q(el, "[data-test=link-dashboard]")).not.toBeNull());
    expect(q(el, "[data-test=link-till]")).not.toBeNull();
  });

  it("offers Box while it needs attention and opens the apps after it is ready", async () => {
    const getStatus = vi.fn().mockRejectedValue(WAITING_CONFIRMED);
    const getBoxHealth = vi.fn().mockResolvedValue("needs-attention");
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { getBoxHealth }),
      restored: "bucket",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(CONFIRMED_EN),
    );
    getStatus.mockImplementation(readySetupRoute);
    await vi.waitFor(() =>
      expect(q(el, "[data-test=link-server]")?.getAttribute("href")).toBe("/"),
    );
    expect(q(el, "[data-test=link-server]")?.textContent?.trim()).toBe("");
    expect(q(el, "[data-test=link-dashboard]")).toBeNull();
    expect(q(el, "[data-test=link-till]")).toBeNull();
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(
      "The box is back but cannot take sales yet. This page keeps checking and will show Dashboard and Point of Sale once it can.",
    );
    expect(q(el, 'a[href="/setup/trust"]')).not.toBeNull();
    getBoxHealth.mockResolvedValue("ready");
    await vi.waitFor(() => expect(q(el, "[data-test=link-till]")).not.toBeNull());
    expect(q(el, "[data-test=link-dashboard]")).not.toBeNull();
    expect(q(el, "[data-test=link-server]")).toBeNull();
  });

  it("keeps the pack wait when the box answers but cannot trade yet", async () => {
    const getStatus = vi.fn<() => Promise<unknown>>(readySetupRoute);
    const getBoxHealth = vi.fn().mockResolvedValue("needs-attention");
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { getBoxHealth }),
      replacementEmail: "admin@example.test",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent).toContain("can't take sales yet"),
    );
    expect(q(el, "[data-test=link-server]")).toBeNull();
    const words = () => q(el, "[data-test=status]")!.textContent!;
    expect.soft(words()).toContain("Keep this page open: it checks again automatically.");
    expect.soft(words()).not.toContain("Dashboard");
    const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 600_000);
    try {
      getStatus.mockResolvedValue({ provisioned: false });
      await vi.waitFor(() => expect(words()).toContain("taking longer"));
      expect(words()).toContain("This is taking longer than usual. Keep this page open");
    } finally {
      clock.mockRestore();
    }
  });

  it("returns to checking when the box goes offline after saying it cannot take sales", async () => {
    const getStatus = vi.fn(readySetupRoute);
    const getBoxHealth = vi.fn().mockResolvedValue("needs-attention");
    const el = await mountDone(getStatus, { api: apiWith(getStatus, { getBoxHealth }) });
    await vi.waitFor(() => expect(q(el, "[data-test=link-server]")).not.toBeNull());
    getStatus.mockRejectedValue(new TypeError("Failed to fetch"));
    await vi.waitFor(() => expect(q(el, "[data-test=link-server]")).toBeNull());
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(RESTART_EN);
  });

  it.each(["/setup-api/status", "/recovery-api/status", "/health"])(
    "checks again when %s never answers",
    async (stalledAddress) => {
      let stalled = false;
      const addresses: string[] = [];
      const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        addresses.push(String(input));
        init?.signal?.throwIfAborted();
        if (input === stalledAddress && !stalled) {
          stalled = true;
          return new Promise<Response>((_, reject) => {
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), {
              once: true,
            });
          });
        }
        return input === "/health" ? readyHealthResponse() : new Response(null, { status: 404 });
      });
      const el = await mountDone(readySetupRoute, {
        api: new SetupApi("", fetchImpl),
        requestTimeoutMs: 200,
      });
      await vi.waitFor(() => expect(q(el, "[data-test=link-dashboard]")).not.toBeNull());
      expect(addresses[addresses.indexOf(stalledAddress) + 1]).toBe("/setup-api/status");
    },
  );

  it.each([undefined, "bucket"] as const)(
    "keeps checking after it says a restart is taking longer (restore %s)",
    async (restored) => {
      const getStatus = vi.fn().mockResolvedValue({ provisioned: false });
      const el = await mountDone(getStatus, { lostAfterMs: 0, restored });
      const status = q(el, "[data-test=status]")!;
      await vi.waitFor(() => expect(status.textContent).toContain("taking longer than usual"));
      if (restored)
        expect(status.textContent).toContain("Restoring a large backup can take several minutes.");
      else
        expect(status.textContent?.trim()).toBe(
          "This is taking longer than usual. Keep this page open so it can keep checking.",
        );
      expect(status.querySelector("wt-spinner[decorative]")).not.toBeNull();
      expect(q(el, "[data-test=link-dashboard]")).toBeNull();
      getStatus.mockRejectedValue({ code: "server.internal", status: 404 });
      await vi.waitFor(() => expect(q(el, "[data-test=link-dashboard]")).not.toBeNull());
    },
  );

  it("offers a way to check the box after ten minutes and keeps checking", async () => {
    const getStatus = vi.fn().mockResolvedValue({ provisioned: false });
    const el = await mountDone(getStatus, { lostAfterMs: 0 });
    const status = q(el, "[data-test=status]")!;
    const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now() + 600_000);
    try {
      await vi.waitFor(() =>
        expect(status.textContent).toContain("Check that the box is switched on"),
      );
      expect(status.textContent?.trim()).toMatch(/^The box has not come back yet\./);
      expect(status.textContent).toContain(location.origin);
      expect(q(el, "[data-test=link-server]")).toBeNull();
      getStatus.mockImplementation(readySetupRoute);
      await vi.waitFor(() => expect(status.textContent?.trim()).toBe(READY_EN));
    } finally {
      clock.mockRestore();
    }
  });

  it.each([
    ["en-GB", "How to reconnect your devices:", "/setup/trust (opens in a new tab)"],
    ["es-ES", setupEs["done.devices.intro"], "/setup/trust (se abre en una pestaña nueva)"],
  ])(
    "shows the trust address until the box answers, then offers a link with a new-tab notice (%s)",
    async (locale, heading, accessibleName) => {
      setLocale(locale);
      const getStatus = vi.fn().mockResolvedValue({ provisioned: false });
      const el = await mountDone(getStatus, { restored: "bucket" });
      const steps = q(el, "[data-test=device-steps]")!;
      expect(steps.textContent).toContain(heading);
      expect(steps.textContent).toContain("/setup/trust");
      expect(steps.querySelector('a[href="/setup/trust"]')).toBeNull();
      getStatus.mockImplementation(readySetupRoute);
      const trustLink = await vi.waitFor(() => {
        const link = steps.querySelector<HTMLAnchorElement>('a[href="/setup/trust"]');
        expect(link?.target).toBe("_blank");
        return link!;
      });
      await expect.element(trustLink).toHaveAccessibleName(accessibleName);
    },
  );

  it("announces the restart on the provision/restore path", async () => {
    const el = await mountDone(() => new Promise(() => {}));
    const status = q(el, "[role=status]")!;
    expect(status.querySelector('wt-spinner[size="sm"][decorative]')).not.toBeNull();
    expect(status.textContent).toContain(RESTART_EN);
  });

  it.each([
    [
      "en-GB",
      [
        ["Dashboard", "/", ""],
        ["Point of Sale", "/app/", ""],
        ["Email inbox", "/email", ""],
      ],
    ],
    [
      "es-ES",
      [
        ["Panel", "/", ""],
        [setupEs["done.link.till"], "/app/", ""],
        ["Bandeja de correo", "/email", ""],
      ],
    ],
  ] as const)(
    "shows only destination headings in %s, dashboard first",
    async (locale, expected) => {
      setLocale(locale);
      const el = await mountDone(readySetupRoute, { onboardingIntent: "demo" });
      await vi.waitFor(() => expect(q(el, "[data-test=link-till]")).not.toBeNull());
      const rows = [...q(el, "[data-test=links]")!.querySelectorAll("wt-choice-row")];
      await Promise.all(rows.map((row) => row.updateComplete));
      expect(
        rows.map((row) => [
          row.heading,
          row.shadowRoot!.querySelector("a")!.getAttribute("href"),
          row.textContent!.trim(),
        ]),
      ).toEqual(expected);
      for (const row of rows) {
        const slot = row.shadowRoot!.querySelector<HTMLSlotElement>("[part=description] slot")!;
        expect(
          slot
            .assignedNodes()
            .map((node) => node.textContent)
            .join("")
            .trim(),
        ).toBe(row.textContent!.trim());
        expect(getComputedStyle(slot.parentElement!).display).toBe("none");
      }
    },
  );

  it.each(["en-GB", "es-ES"])(
    "announces the waiting-to-ready change in one status region in %s",
    async (locale) => {
      setLocale(locale);
      let fail!: (error: unknown) => void;
      const el = await mountDone(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      );
      await vi.waitFor(() => expect(fail).toBeTypeOf("function"));
      const status = q(el, "[data-test=status]")!;
      expect(status.getAttribute("role")).toBe("status");
      const waiting = locale === "es-ES" ? RESTART_ES : RESTART_EN;
      expect(status.textContent!.trim()).toBe(waiting);
      fail({ code: "server.internal" });
      const ready = locale === "es-ES" ? setupEs["done.ready"] : READY_EN;
      await vi.waitFor(() => expect(status.textContent!.trim()).toBe(ready));
      expect(q(el, "[data-test=status]")).toBe(status);
      expect(el.shadowRoot!.querySelectorAll('[role="status"]')).toHaveLength(1);
      expect(el.shadowRoot!.textContent).not.toContain(waiting);
    },
  );

  it.each([
    ["demo", "Demo"],
    ["prepare", "Preparation"],
    ["live", "Live"],
  ] as const)("keeps the selected %s mode visible", async (onboardingIntent, label) => {
    const el = await mountDone(() => new Promise(() => {}), { onboardingIntent });
    expect(q(el, "[data-test=mode-indicator]")?.textContent?.trim()).toBe(label);
  });

  it("after a rebuild, names which devices need a person and hides the no-backups nudge", async () => {
    const el = await mountDone(() => new Promise(() => {}), { restored: "bucket" });
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Rebuilt from your backup");
    const steps = q(el, "[data-test=device-steps]")!.textContent!.replace(/\s+/g, " ");
    expect(steps).toContain(
      "POS devices and station screens that were opened at https://waitron.local reconnect by themselves",
    );
    expect(steps).toContain("opened at an IP address");
    expect(steps).toContain("port 9110");
    expect(q(el, "[data-test=backup-nudge]")).toBeNull();
    // A fenced box neither sells nor raises an alert (`deferFirstStart`), so the screen promises
    // neither.
    expect(steps).not.toContain("still sells");
    expect(steps).not.toContain("alert");
  });

  it("says nothing about devices reconnecting after an ordinary setup", async () => {
    const el = await mountDone(() => new Promise(() => {}));
    expect(el.shadowRoot!.querySelector("h1")!.textContent).toBe("Setup complete");
    expect(q(el, "[data-test=device-steps]")).toBeNull();
  });

  it("keeps waiting (no reload) while getStatus fails with a network TypeError", async () => {
    const getStatus = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await mountDone(getStatus);
    // Waited for, not timed: a fixed sleep before counting polls fails when a loaded machine starves
    // the browser's event loop.
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(1));
    expect(q(el, "[data-test=reload]")).toBeNull();
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(RESTART_EN);
  });

  it("shows the apps after the Setup route goes away and the box is ready", async () => {
    const getStatus = vi.fn().mockRejectedValue({ code: "server.internal", status: 404 });
    const el = await mountDone(getStatus);
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
    expect(q(el, "[data-test=reload]")).toBeNull();
  });

  it("waits through network failures, then shows the apps after Setup stops answering and the box is ready", async () => {
    const getStatus = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValue({ code: "server.internal", status: 404 });
    const el = await mountDone(getStatus);
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
  });

  it("keeps waiting while getStatus still resolves, then reports ready once it 404s", async () => {
    const getStatus = vi
      .fn()
      .mockResolvedValueOnce({ provisioned: false, environment: "preproduction", needs: ["venue"] })
      .mockResolvedValueOnce({ provisioned: false, environment: "preproduction", needs: ["venue"] })
      .mockRejectedValue({ code: "server.internal", status: 404 });
    const el = await mountDone(getStatus);
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
  });

  it.each([500, 502, 503, 504])("keeps waiting while getStatus answers %i", async (status) => {
    const getStatus = vi.fn().mockRejectedValue({ code: "server.internal", status });
    const el = await mountDone(getStatus);
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(1));
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(RESTART_EN);
  });

  it("asks for the time on the screen itself when the restore's start waits for it", async () => {
    const before = location.href;
    const clock = clockApi();
    const el = await mountWaiting(clock);
    await vi.waitFor(() => expect(q(el, "[data-test=clock-step]")).not.toBeNull());
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(WAITING_EN);
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    expect(q(el, "[data-test=clock-device]")?.textContent).toBe(DEVICE_LABEL);
    expect(q(el, "[data-test=clock-confirm]")?.textContent?.trim()).toBe("Confirm the time");
    expect(q(el, "[data-test=clock-this-device]")?.textContent?.trim()).toBe("This device");
    const confirm = q(el, "[data-test=clock-confirm]")!;
    expect(confirm.getBoundingClientRect().right).toBe(
      confirm.parentElement!.getBoundingClientRect().right,
    );
    expect(clock.sent.map((call) => call.route)).toEqual(["challenge", "compare"]);
    expect(clock.sent.every((call) => call.body.key === "node-key-secret")).toBe(true);
    expect(clock.sent[1]!.body.challengeId).toBe("challenge-1");
    expect(location.href).toBe(before);
  });

  it("asks once however many polls answer that the start waits", async () => {
    const clock = clockApi();
    const getStatus = vi.fn().mockRejectedValue(WAITING);
    const el = await mountDone(getStatus, { api: clockApiWith(clock, getStatus) });
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(3));
    await vi.waitFor(() => expect(q(el, "[data-test=clock-step]")).not.toBeNull());
    expect(clock.sent.filter((call) => call.route === "compare")).toHaveLength(1);
  });

  it("Confirm the time sends the key with a fresh challenge and says the time is confirmed", async () => {
    const clock = clockApi();
    const el = await mountWaiting(clock);
    await vi.waitFor(() => expect(q(el, "[data-test=clock-confirm]")).not.toBeNull());
    q(el, "[data-test=clock-confirm]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(CONFIRMED_EN),
    );
    expect(clock.sent.slice(2).map((call) => call.route)).toEqual(["challenge", "confirm"]);
    expect(clock.sent[3]!.body).toMatchObject({
      key: "node-key-secret",
      challengeId: "challenge-2",
    });
    expect(clock.sent[3]!.body.instantMs).toBeTypeOf("number");
    expect(q(el, "[data-test=clock-confirm]")).toBeNull();
    expect(q(el, "[data-test=clock-this-device]")).toBeNull();
  });

  it("asks again when a poll after its confirmation says the server holds none", async () => {
    const clock = clockApi();
    const getStatus = vi.fn().mockRejectedValue(WAITING);
    const el = await mountDone(getStatus, {
      api: clockApiWith(clock, getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() => expect(q(el, "[data-test=clock-confirm]")).not.toBeNull());
    q(el, "[data-test=clock-confirm]")!.click();
    await vi.waitFor(() => expect(clock.sent.some((call) => call.route === "confirm")).toBe(true));
    await vi.waitFor(() =>
      expect(clock.sent.filter((call) => call.route === "compare").length).toBe(2),
    );
    await vi.waitFor(() => expect(q(el, "[data-test=clock-confirm]")).not.toBeNull());
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(WAITING_EN);
  });

  it("keeps saying the time is confirmed while polls say the server holds the confirmation", async () => {
    const clock = clockApi();
    const getStatus = vi.fn(() =>
      Promise.reject(
        clock.sent.some((call) => call.route === "confirm") ? WAITING_CONFIRMED : WAITING,
      ),
    );
    const el = await mountDone(getStatus, {
      api: clockApiWith(clock, getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() => expect(q(el, "[data-test=clock-confirm]")).not.toBeNull());
    q(el, "[data-test=clock-confirm]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(CONFIRMED_EN),
    );
    const polled = getStatus.mock.calls.length;
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(polled + 2));
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(CONFIRMED_EN);
    expect(clock.sent.filter((call) => call.route === "compare")).toHaveLength(1);
  });

  it("ignores a poll sent before its confirmation that answers after it", async () => {
    const clock = clockApi();
    let answerHeld!: () => void;
    let polls = 0;
    const getStatus = vi.fn(() => {
      polls += 1;
      if (polls === 1) return Promise.reject(WAITING);
      if (polls === 2)
        return new Promise((_, reject) => {
          answerHeld = () => reject(WAITING);
        });
      return Promise.reject(WAITING_CONFIRMED);
    });
    const el = await mountDone(getStatus, {
      api: clockApiWith(clock, getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() => expect(polls).toBe(2));
    await vi.waitFor(() => expect(q(el, "[data-test=clock-confirm]")).not.toBeNull());
    q(el, "[data-test=clock-confirm]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(CONFIRMED_EN),
    );
    answerHeld();
    await vi.waitFor(() => expect(polls).toBeGreaterThan(4));
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(CONFIRMED_EN);
    expect(clock.sent.filter((call) => call.route === "compare")).toHaveLength(1);
  });

  it("says the time is confirmed, asking nothing, when the server holds another page's confirmation", async () => {
    const clock = clockApi();
    const getStatus = vi.fn().mockRejectedValue(WAITING_CONFIRMED);
    const el = await mountDone(getStatus, {
      api: clockApiWith(clock, getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(CONFIRMED_EN),
    );
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(2));
    expect(clock.sent).toEqual([]);
    expect(q(el, "[data-test=clock-step]")).toBeNull();
  });

  it("a confirmation the times refuse shows the times again", async () => {
    const clock = clockApi({
      confirm: { result: "differs", deviceMs: DEVICE_MS, serverMs: SERVER_MS },
    });
    const el = await mountWaiting(clock);
    await vi.waitFor(() => expect(q(el, "[data-test=clock-confirm]")).not.toBeNull());
    q(el, "[data-test=clock-confirm]")!.click();
    await vi.waitFor(() =>
      expect(clock.sent.filter((call) => call.route === "compare")).toHaveLength(2),
    );
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(WAITING_EN);
    expect(q(el, "[data-test=clock-confirm]")).not.toBeNull();
  });

  it("This device sets the box's clock with the key, then confirms the set time against a fresh challenge", async () => {
    const clock = clockApi();
    const el = await mountWaiting(clock);
    await vi.waitFor(() => expect(q(el, "[data-test=clock-this-device]")).not.toBeNull());
    q(el, "[data-test=clock-this-device]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(CONFIRMED_EN),
    );
    expect(clock.sent.slice(2).map((call) => call.route)).toEqual([
      "challenge",
      "set",
      "challenge",
      "confirm",
    ]);
    expect(clock.sent[3]!.body).toMatchObject({
      key: "node-key-secret",
      challengeId: "challenge-2",
    });
    expect(clock.sent[5]!.body).toMatchObject({
      key: "node-key-secret",
      challengeId: "challenge-3",
    });
    expect(clock.sent[5]!.body.instantMs).toBeTypeOf("number");
    expect(q(el, "[data-test=clock-step]")).toBeNull();
  });

  it("after This device, shows the times again when the confirmation finds them apart", async () => {
    const clock = clockApi({
      confirm: { result: "differs", deviceMs: DEVICE_MS, serverMs: SERVER_MS },
    });
    const el = await mountWaiting(clock);
    await vi.waitFor(() => expect(q(el, "[data-test=clock-this-device]")).not.toBeNull());
    q(el, "[data-test=clock-this-device]")!.click();
    await vi.waitFor(() =>
      expect(clock.sent.slice(2).map((call) => call.route)).toEqual([
        "challenge",
        "set",
        "challenge",
        "confirm",
        "challenge",
        "compare",
      ]),
    );
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(WAITING_EN);
    expect(q(el, "[data-test=clock-this-device]")).not.toBeNull();
    expect(q(el, "[data-test=clock-note]")).toBeNull();
    expect(clockRefusal(el)).toBeNull();
  });

  it.each([
    [
      "a refused This device",
      { set: { status: "refused", reason: "challenge" } },
      "clock-this-device",
      "The box couldn't set its time from this device. Check both times, then try again.",
    ],
    [
      "a screen on the box itself",
      { compare: { result: "same_machine" } },
      undefined,
      "This page is open on the box itself, so it can't check the box's time. Open this page on a phone, a tablet or another computer.",
    ],
  ] as const)("says what happened after %s", async (_label, answers, press, line) => {
    const clock = clockApi(answers);
    const el = await mountWaiting(clock);
    await vi.waitFor(() => expect(q(el, "[data-test=clock-step]")).not.toBeNull());
    if (press !== undefined) {
      await vi.waitFor(() => expect(q(el, `[data-test=${press}]`)).not.toBeNull());
      q(el, `[data-test=${press}]`)!.click();
    }
    const message = () => (press ? clockRefusal(el) : q(el, "[data-test=clock-note]"));
    await vi.waitFor(() => expect(message()?.textContent?.trim()).toBe(line));
    if (press)
      expect(message()!.getBoundingClientRect().bottom).toBeLessThan(
        q(el, "[data-test=clock-confirm]")!.getBoundingClientRect().top,
      );
  });

  it.each([
    [
      "en-GB",
      "The box didn't accept the master key saved in this page, so its time can't be confirmed here. Open the box's address in a new tab and confirm its time there.",
    ],
    ["es-ES", setupEs["done.clock.key_refused"]],
  ] as const)(
    "on the completion screen, says what failed when the box refuses the saved master key in %s",
    async (locale, line) => {
      setLocale(locale);
      const clock = clockApi({ refuseKey: true });
      const el = await mountWaiting(clock);
      await vi.waitFor(() => expect(clockRefusal(el)?.textContent?.trim()).toBe(line));
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(
        locale === "en-GB"
          ? "The box is waiting for somebody to confirm its time before it carries on."
          : setupEs["done.clock_needed"],
      );
      expect(q(el, ".clock dl")!.checkVisibility()).toBe(false);
      expect(q(el, "[data-test=clock-confirm]")!.checkVisibility()).toBe(true);
      expect(q(el, "[data-test=clock-this-device]")!.checkVisibility()).toBe(true);
    },
  );

  it.each([
    ["en-GB", WAITING_EN, "Confirm the time", "This device"],
    ["es-ES", setupEs["done.waiting_for_clock"], setupEs["done.clock.confirm"], "Este dispositivo"],
  ] as const)(
    "after a rebuild that waits for its time, keeps the device steps below the clock step in %s",
    async (locale, line, confirm, thisDevice) => {
      setLocale(locale);
      const clock = clockApi();
      const el = await mountWaiting(clock, { restored: "bucket" });
      await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(line));
      await vi.waitFor(() => expect(q(el, "[data-test=clock-confirm]")).not.toBeNull());
      expect(q(el, "[data-test=clock-confirm]")?.textContent?.trim()).toBe(confirm);
      expect(q(el, "[data-test=clock-this-device]")?.textContent?.trim()).toBe(thisDevice);
      const steps = q(el, "[data-test=device-steps]")!;
      expect(
        q(el, "[data-test=clock-step]")!.compareDocumentPosition(steps) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    },
  );

  it("after a rebuild that waited for its time, reports ready once the server trades", async () => {
    const clock = clockApi();
    const getStatus = vi
      .fn()
      .mockRejectedValueOnce(WAITING)
      .mockRejectedValue({ code: "server.internal", status: 404 });
    const el = await mountDone(getStatus, {
      api: clockApiWith(clock, getStatus),
      nodeRecoveryKey: "node-key-secret",
      restored: "bucket",
    });
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
    expect(q(el, "[data-test=clock-step]")).toBeNull();
    expect(q(el, "[data-test=device-steps]")).not.toBeNull();
  });

  it.each([
    [
      "en-GB",
      "This page couldn't get both times from the box, so you can't confirm the box's time yet. This page checks again automatically.",
    ],
    ["es-ES", setupEs["done.clock.unanswered"]],
  ] as const)(
    "while no comparison has answered, says so, keeps both choices off and asks again, in %s",
    async (locale, line) => {
      setLocale(locale);
      const sent: string[] = [];
      const restoreClock = vi.fn(async (route: string) => {
        sent.push(route);
        if (route === "challenge") return { id: "challenge" };
        throw new TypeError("Failed to fetch");
      });
      const getStatus = vi.fn().mockRejectedValue(WAITING);
      const el = await mountDone(getStatus, {
        api: apiWith(getStatus, { restoreClock }),
        nodeRecoveryKey: "node-key-secret",
      });
      await vi.waitFor(() =>
        expect(q(el, "[data-test=clock-note]")?.textContent?.trim()).toBe(line),
      );
      await vi.waitFor(() =>
        expect(sent.filter((route) => route === "compare").length).toBeGreaterThan(2),
      );
      const confirm = q(el, "[data-test=clock-confirm]") as HTMLElement & { disabled: boolean };
      const thisDevice = q(el, "[data-test=clock-this-device]") as HTMLElement & {
        disabled: boolean;
      };
      expect(confirm.disabled).toBe(true);
      expect(thisDevice.disabled).toBe(true);
      confirm.click();
      thisDevice.click();
      await afterATimerTurn(el);
      expect(sent).not.toContain("confirm");
      expect(sent).not.toContain("set");
    },
  );

  it("shows both times once a comparison answers after one that failed", async () => {
    let compares = 0;
    const restoreClock = vi.fn(async (route: string) => {
      if (route === "challenge") return { id: "challenge" };
      compares += 1;
      if (compares === 1) throw new TypeError("Failed to fetch");
      return { result: "agrees", deviceMs: DEVICE_MS, serverMs: SERVER_MS };
    });
    const getStatus = vi.fn().mockRejectedValue(WAITING);
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { restoreClock }),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    expect(q(el, "[data-test=clock-device]")?.textContent).toBe(DEVICE_LABEL);
    expect(q(el, "[data-test=clock-note]")).toBeNull();
    expect(clockRefusal(el)).toBeNull();
    expect(
      (q(el, "[data-test=clock-confirm]") as HTMLElement & { disabled: boolean }).disabled,
    ).toBe(false);
    expect(compares).toBe(2);
  });

  it.each([
    ["a too-slow or clock-moved round trip", { result: "challenge" }],
    ["an answer without times", { result: "agrees" }],
  ])("compares again after %s, then shows both times", async (_label, first) => {
    let compares = 0;
    const restoreClock = vi.fn(async (route: string) => {
      if (route === "challenge") return { id: "challenge" };
      compares += 1;
      if (compares === 1) return first;
      return { result: "agrees", deviceMs: DEVICE_MS, serverMs: SERVER_MS };
    });
    const getStatus = vi.fn().mockRejectedValue(WAITING);
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { restoreClock }),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    expect(q(el, "[data-test=clock-note]")).toBeNull();
    expect(clockRefusal(el)).toBeNull();
    expect(
      (q(el, "[data-test=clock-confirm]") as HTMLElement & { disabled: boolean }).disabled,
    ).toBe(false);
    expect(compares).toBe(2);
  });

  it("does not compare again on the server's own screen", async () => {
    const clock = clockApi({ compare: { result: "same_machine" } });
    const getStatus = vi.fn().mockRejectedValue(WAITING);
    const el = await mountDone(getStatus, {
      api: clockApiWith(clock, getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() => expect(q(el, "[data-test=clock-note]")).not.toBeNull());
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(5));
    expect(clock.sent.filter((call) => call.route === "compare")).toHaveLength(1);
  });

  it("sends nothing more with the key once it leaves the page while a challenge is pending", async () => {
    const sent: string[] = [];
    let answerChallenge!: () => void;
    const restoreClock = vi.fn((route: string) => {
      sent.push(route);
      if (route === "challenge")
        return new Promise((resolve) => {
          answerChallenge = () => resolve({ id: "challenge" });
        });
      return Promise.resolve({ result: "agrees", deviceMs: DEVICE_MS, serverMs: SERVER_MS });
    });
    const getStatus = vi.fn().mockRejectedValue(WAITING);
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { restoreClock }),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() => expect(sent).toEqual(["challenge"]));
    el.remove();
    answerChallenge();
    await afterATimerTurn(el);
    expect(sent).toEqual(["challenge"]);
  });

  it("a press that gets no answer hides the times and compares again", async () => {
    const sent: string[] = [];
    let pressFails = true;
    const restoreClock = vi.fn(async (route: string) => {
      sent.push(route);
      if (route === "challenge") return { id: "challenge" };
      if (route === "confirm" && pressFails) {
        pressFails = false;
        throw new TypeError("Failed to fetch");
      }
      return { result: "agrees", deviceMs: DEVICE_MS, serverMs: SERVER_MS };
    });
    let releasePoll!: () => void;
    const getStatus = vi
      .fn()
      .mockRejectedValueOnce(WAITING)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            releasePoll = () => reject(WAITING);
          }),
      )
      .mockRejectedValue(WAITING);
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { restoreClock }),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    await vi.waitFor(() => expect(getStatus).toHaveBeenCalledTimes(2));
    q(el, "[data-test=clock-confirm]")!.click();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-note]")?.textContent?.trim()).toMatch(
        /^This page couldn't get both times from the box/,
      ),
    );
    expect(q(el, "[data-test=clock-server]")?.textContent).toBe("");
    expect(sent.filter((route) => route === "compare")).toHaveLength(1);
    releasePoll();
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    expect(q(el, "[data-test=clock-note]")).toBeNull();
    expect(clockRefusal(el)).toBeNull();
    expect(sent.filter((route) => route === "compare")).toHaveLength(2);
  });

  it("sends no confirmation once it leaves the page while a press's challenge is pending", async () => {
    const sent: string[] = [];
    let answerChallenge: (() => void) | undefined;
    const restoreClock = vi.fn((route: string) => {
      sent.push(route);
      if (route === "challenge" && sent.length > 2)
        return new Promise((resolve) => {
          answerChallenge = () => resolve({ id: "challenge" });
        });
      if (route === "challenge") return Promise.resolve({ id: "challenge" });
      return Promise.resolve({ result: "agrees", deviceMs: DEVICE_MS, serverMs: SERVER_MS });
    });
    const el = await mountWaiting({ sent: [], restoreClock } as unknown as ReturnType<
      typeof clockApi
    >);
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    q(el, "[data-test=clock-confirm]")!.click();
    await vi.waitFor(() => expect(answerChallenge).toBeDefined());
    el.remove();
    answerChallenge!();
    await afterATimerTurn(el);
    expect(sent).toEqual(["challenge", "compare", "challenge"]);
  });

  it("keeps the latest comparison's times when an earlier one answers after it", async () => {
    const LATER_SERVER_MS = new Date(2026, 10, 15, 9, 30, 5).getTime();
    let status: object = WAITING;
    const held: ((answer: object) => void)[] = [];
    let compares = 0;
    const sent: string[] = [];
    const restoreClock = vi.fn((route: string) => {
      sent.push(route);
      if (route === "challenge") return Promise.resolve({ id: "challenge" });
      if (route === "confirm")
        return Promise.resolve({ result: "differs", deviceMs: DEVICE_MS, serverMs: SERVER_MS });
      compares += 1;
      if (compares === 1)
        return Promise.resolve({ result: "agrees", deviceMs: DEVICE_MS, serverMs: SERVER_MS });
      return new Promise((resolve) => held.push(resolve));
    });
    const getStatus = vi.fn(() => Promise.reject(status));
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { restoreClock }),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    q(el, "[data-test=clock-confirm]")!.click();
    await vi.waitFor(() => expect(held).toHaveLength(1));
    status = WAITING_CONFIRMED;
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(CONFIRMED_EN),
    );
    status = WAITING;
    await vi.waitFor(() => expect(held).toHaveLength(2));
    expect(q(el, "[data-test=clock-server]")?.textContent).toBe("");
    expect(
      (q(el, "[data-test=clock-confirm]") as HTMLElement & { disabled: boolean }).disabled,
    ).toBe(true);
    held[1]!({ result: "agrees", deviceMs: DEVICE_MS, serverMs: SERVER_MS });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    held[0]!({ result: "agrees", deviceMs: DEVICE_MS, serverMs: LATER_SERVER_MS });
    await afterATimerTurn(el);
    expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL);
  });

  it("draws no clock step while the server has not said it waits", async () => {
    const el = await mountDone(() => new Promise(() => {}), { restored: "bucket" });
    expect(q(el, "[data-test=clock-step]")).toBeNull();
  });

  it("does not ask for the time on a 503 with any other code", async () => {
    const clock = clockApi();
    const getStatus = vi.fn().mockRejectedValue({ code: "setup.not_ready", status: 503 });
    const el = await mountDone(getStatus, {
      api: clockApiWith(clock, getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(2));
    expect(clock.sent).toEqual([]);
    expect(q(el, "[data-test=clock-step]")).toBeNull();
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(RESTART_EN);
  });

  it("reports ready on a 404 without asking for the time", async () => {
    const clock = clockApi();
    const getStatus = vi.fn().mockRejectedValue({ code: "server.internal", status: 404 });
    const el = await mountDone(getStatus, {
      api: clockApiWith(clock, getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
    expect(clock.sent).toEqual([]);
  });

  it("through the real client, asks for the time on the waiting app's answer with the key in the body", async () => {
    const posts: Request[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      if (request.method !== "POST")
        return new Response(
          '{"error":{"code":"server.waiting_for_clock","params":{"confirmed":false}}}',
          {
            status: 503,
            headers: { "content-type": "application/json" },
          },
        );
      posts.push(request.clone());
      return new URL(request.url).pathname === "/restore-clock/challenge"
        ? Response.json({ id: "challenge-1" })
        : Response.json({ result: "agrees", deviceMs: DEVICE_MS, serverMs: SERVER_MS });
    });
    const { el } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
      api: new SetupApi("", fetchImpl),
      startDelayMs: 0,
      pollIntervalMs: 3,
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    expect(posts.map((request) => new URL(request.url).pathname)).toEqual([
      "/restore-clock/challenge",
      "/restore-clock/compare",
    ]);
    expect(posts.every((request) => !request.url.includes("node-key-secret"))).toBe(true);
    expect(await posts[1]!.json()).toMatchObject({
      key: "node-key-secret",
      challengeId: "challenge-1",
    });
  });

  it("waits through 503s, then reports ready once getStatus answers 404", async () => {
    const getStatus = vi
      .fn()
      .mockRejectedValueOnce({ code: "setup.not_ready", status: 503 })
      .mockRejectedValueOnce({ code: "server.internal", status: 503 })
      .mockRejectedValue({ code: "server.internal", status: 404 });
    const el = await mountDone(getStatus);
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
    expect(getStatus.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ["a JSON error envelope", 503, '{"error":{"code":"setup.not_ready"}}', "application/json"],
    ["an HTML page", 502, "<html>Bad gateway</html>", "text/html"],
    ["an empty body", 503, null, undefined],
  ] as const)(
    "through the real client, waits on a 5xx with %s, then reports ready on a bare 404",
    async (_label, status, body, contentType) => {
      let routeGone = false;
      const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
        if (input === "/health") return readyHealthResponse();
        if (routeGone) return new Response(null, { status: 404 });
        return new Response(body, {
          status,
          headers: contentType === undefined ? {} : { "content-type": contentType },
        });
      });
      const { el } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
        api: new SetupApi("", fetchImpl),
        startDelayMs: 0,
        pollIntervalMs: 3,
      });
      await vi.waitFor(() => expect(fetchImpl.mock.calls.length).toBeGreaterThan(1));
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(RESTART_EN);
      routeGone = true;
      await vi.waitFor(() =>
        expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN),
      );
    },
  );

  // The removed element still renders once and arms its first-poll timer after it has left the page.
  // The attached control arms an identical zero-delay timer AFTER it, and same-delay timers fire in
  // the order they were set, so once the control has polled the removed one's timer has fired too.
  it("never polls when removed before its first render", async () => {
    const getStatus = vi.fn(() => new Promise(() => {}));
    const host = document.createElement("div");
    document.body.appendChild(host);
    try {
      const el = document.createElement("setup-done-screen");
      Object.assign(el, { api: apiWith(getStatus), startDelayMs: 0, pollIntervalMs: 3 });
      host.appendChild(el);
      el.remove();
      await el.updateComplete;
      const controlStatus = vi.fn(() => new Promise(() => {}));
      await mountDone(controlStatus);
      await vi.waitFor(() => expect(controlStatus).toHaveBeenCalled());
      expect(getStatus).not.toHaveBeenCalled();
    } finally {
      host.remove();
    }
  });

  // In the case this test guards against, both elements run the same code and the removed one is
  // rejected first, so it has finished by the time the control reports ready.
  it("does not report ready when it is removed while a poll is in flight", async () => {
    const inFlight = () => {
      let fail!: (reason: unknown) => void;
      const getStatus = vi.fn(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      );
      return { getStatus, fail: (reason: unknown) => fail(reason) };
    };
    const removed = inFlight();
    const control = inFlight();
    const el = await mountDone(removed.getStatus);
    const controlEl = await mountDone(control.getStatus);
    await vi.waitFor(() => {
      expect(removed.getStatus).toHaveBeenCalledOnce();
      expect(control.getStatus).toHaveBeenCalledOnce();
    });
    const host = el.parentElement!;
    el.remove();
    removed.fail({ code: "server.internal" });
    control.fail({ code: "server.internal" });
    await vi.waitFor(() =>
      expect(q(controlEl, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN),
    );
    host.appendChild(el);
    await el.updateComplete;
    expect(q(el, "[data-test=reload]")).toBeNull();
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(RESTART_EN);
    expect(removed.getStatus).toHaveBeenCalledOnce();
  });

  it("does not ask for the time when it is removed while a poll is in flight", async () => {
    const inFlight = () => {
      let fail!: (reason: unknown) => void;
      const getStatus = vi.fn(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      );
      return { getStatus, fail: (reason: unknown) => fail(reason) };
    };
    const removed = inFlight();
    const control = inFlight();
    const removedClock = clockApi();
    const controlClock = clockApi();
    const el = await mountDone(removed.getStatus, {
      api: clockApiWith(removedClock, removed.getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await mountDone(control.getStatus, {
      api: clockApiWith(controlClock, control.getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() => {
      expect(removed.getStatus).toHaveBeenCalledOnce();
      expect(control.getStatus).toHaveBeenCalledOnce();
    });
    el.remove();
    removed.fail(WAITING);
    control.fail(WAITING);
    await vi.waitFor(() => expect(controlClock.sent.length).toBeGreaterThan(0));
    expect(removedClock.sent).toEqual([]);
  });

  it.each(["en-GB", "es-ES"])(
    "offers no reload control before or after ready in %s",
    async (locale) => {
      setLocale(locale);
      let fail!: (error: unknown) => void;
      const el = await mountDone(
        () =>
          new Promise((_, reject) => {
            fail = reject;
          }),
      );
      await vi.waitFor(() => expect(fail).toBeTypeOf("function"));
      expect(q(el, "wt-button")).toBeNull();
      fail({ code: "server.internal" });
      const ready = locale === "es-ES" ? setupEs["done.ready"] : READY_EN;
      await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(ready));
      expect(q(el, "wt-button")).toBeNull();
      expect(q(el, "[data-test=reload]")).toBeNull();
    },
  );

  it("drops the master key once its poll answers ready", async () => {
    const getStatus = vi.fn().mockRejectedValue({ code: "server.internal", status: 404 });
    const el = await mountDone(getStatus, { nodeRecoveryKey: "node-key-secret" });
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
    expect(el.nodeRecoveryKey).toBeUndefined();
  });

  it("keeps the master key while its poll answers 503", async () => {
    const getStatus = vi.fn().mockRejectedValue({ code: "setup.not_ready", status: 503 });
    const el = await mountDone(getStatus, { nodeRecoveryKey: "node-key-secret" });
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(2));
    expect(el.nodeRecoveryKey).toBe("node-key-secret");
  });

  it("drops the master key once it leaves the page", async () => {
    const el = await mountDone(() => new Promise(() => {}), { nodeRecoveryKey: "node-key-secret" });
    el.remove();
    expect(el.nodeRecoveryKey).toBeUndefined();
  });

  it("leaves the no-backups warning to the dashboard", async () => {
    const el = await mountDone(() => new Promise(() => {}), { onboardingIntent: "live" });
    expect(q(el, "[data-test=backup-nudge]")).toBeNull();
  });

  it("lists the box's reachability links after it is ready", async () => {
    const el = await mountDone(readySetupRoute);
    await vi.waitFor(() => expect(q(el, "[data-test=link-till]")).not.toBeNull());
    const links = el.shadowRoot!.querySelector("[data-test=links]")!;
    const hrefs = [...links.querySelectorAll("wt-choice-row")].map((row) => row.href);
    expect(hrefs).toEqual(["/", "/app/"]);
  });

  it("does not promise trading mode on the mirror path", async () => {
    const el = await mountDone(() => new Promise(() => {}), { mirrorJoin: true });
    const text = el.shadowRoot!.textContent!;
    expect(text).not.toContain(RESTART_EN);
    expect(text.replace(/\s+/g, " ")).toContain(JOINING_STATUS_EN);
  });

  it.each([
    ["en-GB", "This box is joining", JOINING_STATUS_EN],
    ["es-ES", setupEs["done.joining.heading"], JOINING_STATUS_ES],
  ] as const)(
    "says the joining box is taking its first copy (%s)",
    async (locale, heading, words) => {
      setLocale(locale);
      const el = await mountDone(() => new Promise(() => {}), { mirrorJoin: true });
      expect(q(el, "h1")!.textContent!.trim()).toBe(heading);
      expect(q(el, "[data-test=joining-status]")!.textContent!.trim()).toBe(words);
    },
  );

  it.each(["en-GB", "es-ES"] as const)(
    "while joining, shows only the join task, with the joining status as its detail (%s)",
    async (locale) => {
      setLocale(locale);
      const el = await mountDone(() => new Promise(() => {}), {
        mirrorJoin: true,
        contactUrl: "https://box-41aa.waitron.local",
      });
      const tasks = [...el.shadowRoot!.querySelectorAll("[data-test=joining-tasks] > li")];
      expect(tasks.map((task) => task.getAttribute("data-test"))).toEqual(["task-join"]);
      const status = q(el, "[data-test=joining-status]")!;
      expect(status.closest("[data-test=task-join]")).not.toBeNull();
      expect(status.getAttribute("role")).toBe("status");
      expect(q(el, "h1")!.nextElementSibling).toBe(q(el, "[data-test=joining-tasks]"));
      expect(q(el, "[data-test=joining-tasks]")!.nextElementSibling).toBeNull();
      expect(q(el, "setup-box-label")).toBeNull();
      expect(el.shadowRoot!.textContent!).not.toMatch(/will not change|no cambiará/);
      expect(el.shadowRoot!.textContent!).not.toMatch(/encryption key|cifrado/);
    },
  );

  it.each([
    [
      "en-GB",
      "Print the QR code for this box",
      "Print the QR code and attach it to this box. Every box in the restaurant has one: if the main box fails, scan the QR code on a spare with a till or phone on the venue's network to switch to that spare.",
      "Print QR code",
    ],
    ["es-ES", setupEs["done.task.label"], setupEs["done.label.why"], setupEs["done.label.print"]],
  ] as const)(
    "offers this box's own label on a new restaurant's finished page (%s)",
    async (locale, heading, why, button) => {
      setLocale(locale);
      const printFrame = vi.fn<(view: Window) => void>();
      const el = await mountDone(() => new Promise(() => {}), {
        onboardingIntent: "live",
        contactUrl: "https://box-7c21.waitron.local",
        drawQr: async () => PIXEL,
        printFrame,
      });
      const card = q(el, "[data-test=main-label]")!;
      expect(card.tagName).toBe("WT-CARD");
      expect(card.previousElementSibling).toBe(q(el, "[data-test=links]"));
      expect(card.querySelector("h2")!.textContent!.trim()).toBe(heading);
      expect(card.querySelector("[data-test=main-label-why]")!.textContent!.trim()).toBe(why);
      const preview = card.querySelector("setup-box-label") as SetupBoxLabel;
      expect(preview.address).toBe("https://box-7c21.waitron.local");
      expect(preview.children).toHaveLength(0);
      const print = preview.shadowRoot!.querySelector<HTMLElement>("[data-test=print-label]")!;
      expect(print.textContent!.trim()).toBe(button);
      await vi.waitFor(() =>
        expect((print as HTMLElement & { disabled: boolean }).disabled).toBe(false),
      );
      print.click();
      await vi.waitFor(() => expect(printFrame).toHaveBeenCalledTimes(1));
      printFrame.mock.calls[0]![0].dispatchEvent(new Event("afterprint"));
    },
  );

  it("offers no label on the finished page when this box's address is not known", async () => {
    const el = await mountDone(() => new Promise(() => {}), { onboardingIntent: "live" });
    expect(q(el, "[data-test=main-label]")).toBeNull();
    expect(q(el, "setup-box-label")).toBeNull();
  });

  it("shows no joining status or task list on the ordinary done page", async () => {
    const el = await mountDone(() => new Promise(() => {}));
    expect(q(el, "h1")).not.toBeNull();
    expect(q(el, "[data-test=joining-status]")).toBeNull();
    expect(q(el, "[data-test=joining-tasks]")).toBeNull();
  });

  it.each(["en-GB", "es-ES"] as const)(
    "sends the person to nobody on the mirror path (%s)",
    async (locale) => {
      setLocale(locale);
      const getStatus = vi.fn().mockRejectedValue(new Error("404"));
      const el = await mountDone(getStatus, { mirrorJoin: true });
      await afterATimerTurn(el);
      expect(getStatus).not.toHaveBeenCalled();
      const text = el.shadowRoot!.textContent!.replace(/\s+/g, " ");
      expect(text).not.toMatch(/whoever|installed|support|avisa|instaló|soporte/i);
    },
  );

  it("offers no till/dashboard links and no backup nudge on the mirror path", async () => {
    const el = await mountDone(() => new Promise(() => {}), { mirrorJoin: true });
    expect(q(el, "[data-test=links]")).toBeNull();
    expect(q(el, "[data-test=backup-nudge]")).toBeNull();
  });

  it("shows no restart status and no reload on the mirror path", async () => {
    const getStatus = vi.fn().mockRejectedValue({ code: "server.internal" });
    const el = await mountDone(getStatus, { mirrorJoin: true });
    await afterATimerTurn(el);
    expect(getStatus).not.toHaveBeenCalled();
    expect(q(el, "[data-test=status]")).toBeNull();
    expect(q(el, "[data-test=reload]")).toBeNull();
  });

  it("shows the finished setup in Spanish", async () => {
    setLocale("es-ES");
    let ready = false;
    const el = await mountDone(
      () => (ready ? readySetupRoute() : Promise.resolve({ provisioned: false })),
      {
        onboardingIntent: "prepare",
      },
    );
    expect(q(el, "h1")!.textContent!.trim()).toBe("Configuración completada");
    expect(q(el, "[data-test=mode-indicator]")!.textContent!.trim()).toBe(
      setupEs["mode_pill.prepare"],
    );
    const text = el.shadowRoot!.textContent!.replace(/\s+/g, " ");
    expect(text).toContain(RESTART_ES);
    expect(q(el, "[data-test=link-dashboard]")).toBeNull();
    ready = true;
    await vi.waitFor(() => expect(q(el, "[data-test=link-till]")).not.toBeNull());
    const links = [...q(el, "[data-test=links]")!.querySelectorAll("wt-choice-row")].map(
      (row) => row.heading,
    );
    expect(links).toEqual(["Panel", setupEs["done.link.till"]]);
    expect(q(el, "[data-test=status]")!.textContent!.trim()).toBe(setupEs["done.ready"]);
  });

  it("reports ready in Spanish once the setup route is gone", async () => {
    setLocale("es-ES");
    const el = await mountDone(() => Promise.reject({ code: "server.internal", status: 404 }));
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(setupEs["done.ready"]),
    );
    expect(q(el, "[data-test=reload]")).toBeNull();
  });

  it.each([
    ["an archive restore", "archive"],
    ["a Waitron Cloud restore", "cloud"],
  ] as const)(
    "after %s, names which devices need a person under a restore heading",
    async (_, restored) => {
      const el = await mountDone(() => new Promise(() => {}), { restored });
      expect(q(el, "h1")!.textContent!.trim()).toBe("Restored from your backup");
      const steps = q(el, "[data-test=device-steps]")!.textContent!.replace(/\s+/g, " ");
      expect(steps).toContain("opened at https://waitron.local reconnect by themselves");
      expect(steps).toContain("opened at an IP address");
      expect(steps).toContain("port 9110");
    },
  );

  it("names a restore from a backup in Spanish", async () => {
    setLocale("es-ES");
    const el = await mountDone(() => new Promise(() => {}), { restored: "archive" });
    expect(q(el, "h1")!.textContent!.trim()).toBe("Restaurado desde tu copia de seguridad");
    expect(q(el, "[data-test=device-steps]")).not.toBeNull();
  });

  it("names the devices to reconnect after a rebuild in Spanish", async () => {
    setLocale("es-ES");
    const el = await mountDone(() => new Promise(() => {}), { restored: "bucket" });
    expect(q(el, "h1")!.textContent!.trim()).toBe("Reconstruido desde tu copia de seguridad");
    const steps = q(el, "[data-test=device-steps]")!.textContent!.replace(/\s+/g, " ");
    expect(steps).toContain(setupEs["done.devices.intro"]);
    expect(steps).toContain(setupEs["done.devices.local"]);
    expect(steps).toContain("/setup/trust");
    expect(steps).toContain("puerto 9110");
    expect(steps).toContain("cambia la dirección del servidor en la página del agente");
    expect(steps).not.toContain("Box address");
  });

  it("shows the joining screen in Spanish", async () => {
    setLocale("es-ES");
    const el = await mountDone(() => new Promise(() => {}), { mirrorJoin: true });
    expect(q(el, "h1")!.textContent!.trim()).toBe(setupEs["done.joining.heading"]);
    expect(q(el, "[data-test=status]")).toBeNull();
  });

  it("redraws in Spanish on a live language switch", async () => {
    const el = await mountDone(() => new Promise(() => {}), { onboardingIntent: "live" });
    expect(q(el, "h1")!.textContent!.trim()).toBe("Setup complete");
    setLocale("es-ES");
    await el.updateComplete;
    expect(q(el, "h1")!.textContent!.trim()).toBe("Configuración completada");
    expect(q(el, "[data-test=mode-indicator]")!.textContent!.trim()).toBe("En vivo");
  });
});

/** Every element under `root`, including those inside nested shadow roots. */
function deepElements(root: ParentNode): Element[] {
  return [...root.querySelectorAll("*")].flatMap((element) => [
    element,
    ...(element.shadowRoot ? deepElements(element.shadowRoot) : []),
  ]);
}

const PILL_LOOK = [
  "border-top-left-radius",
  "border-bottom-right-radius",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "background-color",
  "border-top-color",
  "border-top-width",
  "border-top-style",
  "font-weight",
  "color",
] as const;

const pillLook = (pill: HTMLElement & { tone?: string }) => {
  const style = getComputedStyle(pill.shadowRoot!.querySelector("span")!);
  return [
    pill.localName,
    pill.tone,
    ...PILL_LOOK.map((name) => `${name}: ${style.getPropertyValue(name)}`),
  ];
};

describe("setup-done-screen layout", () => {
  it.each(["demo", "prepare", "live", undefined] as const)(
    "offers the captured inbox only for Demo after %s setup",
    async (intent) => {
      const el = await mountDone(readySetupRoute, { onboardingIntent: intent });
      await vi.waitFor(() => expect(q(el, "[data-test=link-dashboard]")).not.toBeNull());
      expect(q(el, "[data-test=link-till]")).not.toBeNull();
      expect(q(el, "[data-test=link-email]") !== null).toBe(intent === "demo");
    },
  );
  it("offers dashboard, till and email inbox as choice rows without descriptions", async () => {
    const el = await mountDone(readySetupRoute, { onboardingIntent: "demo" });
    await vi.waitFor(() => expect(q(el, "[data-test=link-till]")).not.toBeNull());
    const rows = [...q(el, "[data-test=links]")!.querySelectorAll("wt-choice-row")];
    expect(q(el, "[data-test=links]")!.classList.contains("choices")).toBe(true);
    expect(rows.map((row) => [row.heading, row.href])).toEqual([
      ["Dashboard", "/"],
      ["Point of Sale", "/app/"],
      ["Email inbox", "/email"],
    ]);
    expect(rows.every((row) => row.textContent!.trim().length === 0)).toBe(true);
    expect(q(el, "[data-test=links]")!.querySelectorAll("a")).toHaveLength(0);
  });

  it("names each choice row for tests, as the mode screen does", async () => {
    const el = await mountDone(readySetupRoute, { onboardingIntent: "demo" });
    await vi.waitFor(() => expect(q(el, "[data-test=link-till]")).not.toBeNull());
    const hrefOf = (test: string) =>
      el.shadowRoot!.querySelector<HTMLElement & { href: string }>(`[data-test=${test}]`)?.href;
    expect(["link-till", "link-dashboard", "link-email"].map(hrefOf)).toEqual([
      "/app/",
      "/",
      "/email",
    ]);
  });

  it.each([
    ["an ordinary setup", {}],
    ["a rebuild", { restored: "bucket" }],
  ] as const)(
    "mentions the print agent's port 9110 nowhere but the device steps, after %s",
    async (_, extra) => {
      const el = await mountDone(() => new Promise(() => {}), {
        onboardingIntent: "live",
        ...extra,
      });
      const steps = q(el, "[data-test=device-steps]");
      const outside = deepElements(el.shadowRoot!).filter((element) => !steps?.contains(element));
      const mentions = outside.filter(
        (element) =>
          [...element.childNodes].some(
            (node) => node.nodeType === Node.TEXT_NODE && node.textContent!.includes("9110"),
          ) || [...element.attributes].some((attribute) => attribute.value.includes("9110")),
      );
      expect(mentions.map((element) => element.outerHTML)).toEqual([]);
    },
  );

  it("introduces the links with one muted sentence that promises no trading mode", async () => {
    const { el, host } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
      api: apiWith(() => new Promise(() => {})),
      startDelayMs: 0,
    });
    host.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
    const intro = q(el, ".intro")!;
    expect(intro.textContent!.trim()).toBe(RESTART_EN);
    expect(getComputedStyle(intro).color).toBe("rgb(7, 8, 9)");
    const text = el.shadowRoot!.textContent!.replace(/\s+/g, " ");
    expect(text).not.toContain("trading mode");
    expect(text).not.toContain("Once the box is trading");
  });

  it("draws the mode pill exactly as the review screen draws its own, directly under the heading", async () => {
    const { el: done } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
      api: apiWith(() => new Promise(() => {})),
      startDelayMs: 0,
      onboardingIntent: "prepare",
    });
    const { el: review } = await mountWidget<SetupReviewScreen>("setup-review-screen", {
      draft: { mode: "prepare" },
    });
    const pill = q(done, "[data-test=mode-indicator]")!;
    expect(pillLook(pill)).toEqual(
      pillLook(review.shadowRoot!.querySelector<HTMLElement>("[data-test=mode-badge]")!),
    );
    expect(pill.parentElement!.previousElementSibling!.localName).toBe("h1");
  });

  it("follows the tokens for the mode pill's gap below it", async () => {
    const { el, host } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
      api: apiWith(() => new Promise(() => {})),
      startDelayMs: 0,
      onboardingIntent: "live",
    });
    host.style.setProperty("--wt-space-3", "19px");
    const block = q(el, "[data-test=mode-indicator]")!.parentElement!;
    expect(getComputedStyle(block).marginBottom).toBe("19px");
  });

  it("draws no mode pill when no mode was chosen", async () => {
    const el = await mountDone(() => new Promise(() => {}));
    expect(q(el, "[data-test=mode-indicator]")).toBeNull();
  });

  it("puts the rebuilt device steps in a card, as a list", async () => {
    const el = await mountDone(() => new Promise(() => {}), { restored: "bucket" });
    const steps = q(el, "[data-test=device-steps]")!;
    expect(steps.localName).toBe("wt-card");
    expect(steps.querySelectorAll(":scope > ul > li")).toHaveLength(3);
  });

  it.each([
    [
      "an ordinary setup",
      { onboardingIntent: "live", contactUrl: "https://box-41aa.waitron.local" },
      ["links", "main-label"],
    ],
    ["a rebuild", { restored: "bucket" }, ["links", "device-steps"]],
    ["an archive restore", { restored: "archive" }, ["links", "device-steps"]],
    ["a Waitron Cloud restore", { restored: "cloud" }, ["links", "device-steps"]],
  ] as const)("spaces its blocks by the same token after %s", async (_, extra, order) => {
    const { el, host } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
      api: apiWith(readySetupRoute),
      startDelayMs: 0,
      drawQr: async () => PIXEL,
      ...extra,
    });
    host.style.setProperty("--wt-space-4", "21px");
    await vi.waitFor(() => expect(q(el, "[data-test=link-till]")).not.toBeNull());
    const blocks = order.map((id) => q(el, `[data-test=${id}]`)!.getBoundingClientRect());
    const gaps = blocks.slice(1).map((block, i) => Math.round(block.top - blocks[i]!.bottom));
    expect(gaps).toEqual(order.slice(1).map(() => 21));
  });

  it("writes its styles in tokens only: no rem or em, no hex colour, no fallback value", () => {
    const css = [SetupDoneScreen.styles]
      .flat(Infinity as 1)
      .map((sheet) => (sheet as { cssText: string }).cssText)
      .join("\n");
    expect(css.match(/\d(rem|em)\b/g)).toBeNull();
    expect(css.match(/#[0-9a-f]{3,8}\b/gi)).toBeNull();
    expect(css.match(/var\(--[\w-]+\s*,/g)).toBeNull();
  });
});

describe("setup-done-screen after a start that failed", () => {
  const FAILED_EN = "The box didn't start. Open Box below to see why and what you can do.";
  const GONE = { code: "server.internal", status: 404 };
  const RECOVERY = {
    failures: 3,
    level: "recovery",
    lastErrorCode: "restore.stream_failed",
    lastFailureAt: "2026-11-17T21:00:00.000Z",
    refused: false,
  };

  function mountWith(
    getStatus: () => Promise<unknown>,
    getRecoveryStatus: () => Promise<unknown>,
  ): Promise<SetupDoneScreen> {
    return mountDone(getStatus, {
      api: apiWith(getStatus, { getRecoveryStatus }),
      restored: "bucket",
    });
  }

  it("says the server did not start and links to its page when the recovery page answers", async () => {
    const getRecoveryStatus = vi.fn().mockResolvedValue(RECOVERY);
    const el = await mountWith(vi.fn().mockRejectedValue(GONE), getRecoveryStatus);
    await vi.waitFor(() => expect(getRecoveryStatus.mock.calls.length).toBeGreaterThan(1));
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(FAILED_EN);
    const links = [...el.shadowRoot!.querySelectorAll("[data-test=links] wt-choice-row")];
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["/"]);
    expect(links[0]!.getAttribute("data-test")).toBe("link-server");
    expect(links[0]!.textContent?.trim()).toBe("");
  });

  /** Answers as the box does: `GONE` from the setup route, and the recovery page's JSON once failed. */
  function failingBox() {
    const box = { answer: WAITING as object };
    const getStatus = vi.fn(() => Promise.reject(box.answer));
    const getRecoveryStatus = vi.fn(() =>
      box.answer === GONE ? Promise.resolve(RECOVERY) : trading(),
    );
    return { box, getStatus, getRecoveryStatus };
  }

  async function failedFromWaiting(clock: ReturnType<typeof clockApi>) {
    const { box, getStatus, getRecoveryStatus } = failingBox();
    const el = await mountDone(getStatus, {
      api: {
        getStatus,
        getRecoveryStatus,
        restoreClock: clock.restoreClock,
      } as unknown as SetupApi,
      nodeRecoveryKey: "node-key-secret",
      restored: "archive",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    box.answer = GONE;
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(FAILED_EN),
    );
    return { el, box };
  }

  it("shows no clock controls once a start that waited for its time fails", async () => {
    const { el } = await failedFromWaiting(clockApi());
    expect(q(el, "[data-test=clock-step]")).toBeNull();
    expect(q(el, "[data-test=clock-confirm]")).toBeNull();
  });

  it("compares the times afresh when a failed start goes back to waiting for its time", async () => {
    const clock = clockApi();
    const { el, box } = await failedFromWaiting(clock);
    box.answer = WAITING;
    await vi.waitFor(() =>
      expect(clock.sent.filter((call) => call.route === "compare")).toHaveLength(2),
    );
    await vi.waitFor(() => expect(q(el, "[data-test=clock-confirm]")).not.toBeNull());
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(WAITING_EN);
  });

  it("sends nothing more for a This device press whose answer arrives after the start failed", async () => {
    let answerSet!: () => void;
    const clock = clockApi();
    const restoreClock = vi.fn((route: string, body: Record<string, unknown>) =>
      route === "set"
        ? new Promise((resolve) => {
            clock.sent.push({ route, body });
            answerSet = () => resolve({ status: "set" });
          })
        : clock.restoreClock(route, body),
    );
    const { box, getStatus, getRecoveryStatus } = failingBox();
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { getRecoveryStatus, restoreClock }),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    q(el, "[data-test=clock-this-device]")!.click();
    await vi.waitFor(() => expect(clock.sent.at(-1)?.route).toBe("set"));
    box.answer = GONE;
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(FAILED_EN),
    );
    const sent = clock.sent.length;
    answerSet();
    await afterATimerTurn(el);
    expect(clock.sent).toHaveLength(sent);
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(FAILED_EN);
  });

  it.each([
    ["a file restore", { restored: "archive" }],
    ["a fresh Live setup", { onboardingIntent: "live" }],
  ] as const)(
    "after %s whose start failed, hides the cards that say the server trades",
    async (_, extra) => {
      const { box, getStatus, getRecoveryStatus } = failingBox();
      box.answer = GONE;
      const el = await mountDone(getStatus, {
        api: apiWith(getStatus, { getRecoveryStatus }),
        ...extra,
      });
      await vi.waitFor(() =>
        expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(FAILED_EN),
      );
      expect(q(el, "[data-test=backup-nudge]")).toBeNull();
      expect(q(el, "[data-test=device-steps]")).toBeNull();
    },
  );

  it("shows the device steps again once a later start trades", async () => {
    const { box, getStatus, getRecoveryStatus } = failingBox();
    box.answer = GONE;
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { getRecoveryStatus }),
      restored: "archive",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(FAILED_EN),
    );
    expect(q(el, "[data-test=device-steps]")).toBeNull();
    getRecoveryStatus.mockImplementation(trading);
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
    expect(q(el, "[data-test=device-steps]")).not.toBeNull();
  });

  it("offers no label while the start has failed, and offers it once a later start trades", async () => {
    const { box, getStatus, getRecoveryStatus } = failingBox();
    box.answer = GONE;
    const el = await mountDone(getStatus, {
      api: apiWith(getStatus, { getRecoveryStatus }),
      contactUrl: "https://box-7c21.waitron.local",
      drawQr: async () => PIXEL,
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(FAILED_EN),
    );
    expect(q(el, "[data-test=main-label]")).toBeNull();
    expect(q(el, "setup-box-label")).toBeNull();
    getRecoveryStatus.mockImplementation(trading);
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
    expect(q(el, "[data-test=main-label]")).not.toBeNull();
  });

  it("says it in Spanish", async () => {
    setLocale("es-ES");
    const el = await mountWith(
      vi.fn().mockRejectedValue(GONE),
      vi.fn().mockResolvedValue(RECOVERY),
    );
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(setupEs["done.start_failed"]),
    );
    expect(q(el, "[data-test=link-server]")?.textContent?.trim()).toBe("");
  });

  it("reports ready when the recovery status read is refused, as on a trading server", async () => {
    const el = await mountWith(vi.fn().mockRejectedValue(GONE), vi.fn().mockRejectedValue(GONE));
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
    expect(q(el, "[data-test=link-dashboard]")).not.toBeNull();
  });

  it("reports ready once a later start trades after a failed one", async () => {
    const getRecoveryStatus = vi
      .fn()
      .mockResolvedValueOnce(RECOVERY)
      .mockResolvedValueOnce(RECOVERY)
      .mockRejectedValue(GONE);
    const el = await mountWith(vi.fn().mockRejectedValue(GONE), getRecoveryStatus);
    await vi.waitFor(() => expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN));
    expect(getRecoveryStatus).toHaveBeenCalledTimes(3);
  });

  it("keeps waiting when the recovery status read cannot reach the box", async () => {
    const getRecoveryStatus = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
    const el = await mountWith(vi.fn().mockRejectedValue(GONE), getRecoveryStatus);
    await vi.waitFor(() => expect(getRecoveryStatus.mock.calls.length).toBeGreaterThan(1));
    expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(RESTART_EN);
  });

  // A trading server has no `/recovery-api/status` route: the dashboard's catch-all
  // (`mountBuiltApps` in apps/server/src/spa-api.ts) answers a fetch, which sends no
  // `Accept: text/html`, with an empty 404; Hono's own 404 is plain text.
  it.each([
    ["an empty 404", () => new Response(null, { status: 404 })],
    ["a plain-text 404", () => new Response("404 Not Found", { status: 404 })],
    ["a page", () => new Response("<!doctype html>", { headers: { "content-type": "text/html" } })],
  ])(
    "through the real client, reports ready when the trading server answers %s",
    async (_, answer) => {
      const paths: string[] = [];
      const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
        const path = new URL(String(input), location.href).pathname;
        paths.push(path);
        if (path === "/health") return readyHealthResponse();
        return path === "/recovery-api/status" ? answer() : new Response(null, { status: 404 });
      });
      const { el } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
        api: new SetupApi("", fetchImpl),
        startDelayMs: 0,
        pollIntervalMs: 3,
      });
      await vi.waitFor(() =>
        expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(READY_EN),
      );
      expect(paths).toEqual(["/setup-api/status", "/recovery-api/status", "/health"]);
    },
  );

  it("through the real client, says the server did not start on the recovery page's answer", async () => {
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) =>
      new URL(String(input), location.href).pathname === "/recovery-api/status"
        ? Response.json(RECOVERY)
        : new Response(null, { status: 404 }),
    );
    const { el } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
      api: new SetupApi("", fetchImpl),
      startDelayMs: 0,
      pollIntervalMs: 3,
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=status]")?.textContent?.trim()).toBe(FAILED_EN),
    );
  });
});

describe("setup-done-screen after a restore, when the box stops answering", () => {
  const OPEN_EN =
    "The box may be ready now. Open it here; your browser may warn you again. If it does not open, try again in a few minutes.";
  const offline = () => Promise.reject(new TypeError("Failed to fetch"));
  const statusText = (el: SetupDoneScreen) => q(el, "[data-test=status]")!.textContent!.trim();
  const rows = (el: SetupDoneScreen) =>
    [...q(el, "[data-test=links]")!.querySelectorAll("wt-choice-row")].map((row) => [
      row.dataset.test,
      row.href,
      row.newTab,
      row.newTabLabel,
    ]);
  const NEW_TAB_ROWS = [
    ["link-dashboard", "/", true, "(opens in a new tab)"],
    ["link-till", "/app/", true, "(opens in a new tab)"],
  ];

  function mountRestored(
    getStatus: () => Promise<unknown>,
    extra: Partial<SetupDoneScreen> = {},
  ): Promise<SetupDoneScreen> {
    return mountDone(getStatus, { restored: "archive", silentAfterMs: 0, ...extra });
  }

  it("says where to go after 20 seconds without an answer, not before, and keeps checking", async () => {
    vi.useFakeTimers();
    try {
      const getStatus = vi.fn(offline);
      const el = await mountDone(getStatus, { restored: "archive", pollIntervalMs: 1000 });
      await vi.advanceTimersByTimeAsync(19_500);
      expect(statusText(el)).toBe(RESTART_EN);
      expect(rows(el)).toEqual([]);
      await vi.advanceTimersByTimeAsync(1000);
      expect(statusText(el)).toBe(OPEN_EN);
      expect(q(el, "[data-test=status] wt-spinner")).toBeNull();
      expect(rows(el)).toEqual(NEW_TAB_ROWS);
      getStatus.mockImplementation(readySetupRoute);
      await vi.advanceTimersByTimeAsync(1000);
      expect(statusText(el)).toBe(READY_EN);
      expect(rows(el)).toEqual([
        ["link-dashboard", "/", false, "(opens in a new tab)"],
        ["link-till", "/app/", false, "(opens in a new tab)"],
      ]);
    } finally {
      cleanupWidgets();
      vi.useRealTimers();
    }
  });

  it.each([
    ["still in setup", () => Promise.resolve({ provisioned: false })],
    ["a server error", () => Promise.reject({ code: "server.internal", status: 502 })],
  ])("counts the 20 seconds from the last answer, here %s", async (_, answer) => {
    vi.useFakeTimers();
    try {
      const getStatus = vi.fn<() => Promise<unknown>>(answer);
      const el = await mountDone(getStatus, { restored: "cloud", pollIntervalMs: 1000 });
      await vi.advanceTimersByTimeAsync(30_500);
      expect(statusText(el)).toBe(RESTART_EN);
      getStatus.mockImplementation(offline);
      await vi.advanceTimersByTimeAsync(19_000);
      expect(statusText(el)).toBe(RESTART_EN);
      await vi.advanceTimersByTimeAsync(1500);
      expect(statusText(el)).toBe(OPEN_EN);
      getStatus.mockImplementation(answer);
      await vi.advanceTimersByTimeAsync(1000);
      expect(statusText(el)).toBe(RESTART_EN);
      expect(rows(el)).toEqual([]);
    } finally {
      cleanupWidgets();
      vi.useRealTimers();
    }
  });

  it("counts a request the box never answers as no answer", async () => {
    const fetchImpl = vi.fn(
      (_: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), {
            once: true,
          });
        }),
    );
    const el = await mountRestored(readySetupRoute, {
      api: new SetupApi("", fetchImpl),
      requestTimeoutMs: 20,
    });
    await vi.waitFor(() => expect(statusText(el)).toBe(OPEN_EN));
  });

  it("says nothing of it without a restore", async () => {
    const getStatus = vi.fn(offline);
    const el = await mountDone(getStatus, { silentAfterMs: 0 });
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(2));
    expect(statusText(el)).toBe(RESTART_EN);
    expect(rows(el)).toEqual([]);
  });

  it("says to check the box after ten minutes of silence, counted from the last answer, and keeps the rows", async () => {
    vi.useFakeTimers();
    try {
      const getStatus = vi.fn<() => Promise<unknown>>().mockResolvedValue({ provisioned: false });
      const el = await mountDone(getStatus, { restored: "archive", pollIntervalMs: 5000 });
      await vi.advanceTimersByTimeAsync(300_000);
      getStatus.mockImplementation(offline);
      await vi.advanceTimersByTimeAsync(590_000);
      expect(statusText(el)).toBe(OPEN_EN);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(statusText(el)).toBe(
        "This page still cannot find the box. Open it here. If it does not open, check that it is switched on and connected to the network.",
      );
      expect(q(el, "[data-test=status] wt-spinner")).toBeNull();
      expect(rows(el)).toEqual(NEW_TAB_ROWS);
      getStatus.mockImplementation(readySetupRoute);
      await vi.advanceTimersByTimeAsync(5000);
      expect(statusText(el)).toBe(READY_EN);
    } finally {
      cleanupWidgets();
      vi.useRealTimers();
    }
  });

  it("links the trust address while it offers the rows", async () => {
    const getStatus = vi.fn<() => Promise<unknown>>(offline);
    const el = await mountRestored(getStatus);
    await vi.waitFor(() => expect(statusText(el)).toBe(OPEN_EN));
    const link = q(el, "[data-test=device-steps]")!.querySelector<HTMLAnchorElement>("a")!;
    expect([link.getAttribute("href"), link.target]).toEqual(["/setup/trust", "_blank"]);
    getStatus.mockResolvedValue({ provisioned: false });
    await vi.waitFor(() => expect(statusText(el)).toBe(RESTART_EN));
    expect(q(el, "[data-test=device-steps] a")).toBeNull();
  });

  it("replaces the time question once the box that asked stops answering, and compares afresh if it asks again", async () => {
    const clock = clockApi();
    const getStatus = vi.fn<() => Promise<unknown>>().mockRejectedValue(WAITING);
    const el = await mountRestored(getStatus, {
      api: clockApiWith(clock, getStatus),
      nodeRecoveryKey: "node-key-secret",
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    expect(statusText(el)).toBe(WAITING_EN);
    getStatus.mockImplementation(offline);
    await vi.waitFor(() => expect(statusText(el)).toBe(OPEN_EN));
    expect(rows(el)).toEqual(NEW_TAB_ROWS);
    expect(q(el, "[data-test=clock-step]")).toBeNull();
    getStatus.mockRejectedValue(WAITING);
    await vi.waitFor(() => expect(statusText(el)).toBe(WAITING_EN));
    expect(rows(el)).toEqual([]);
    await vi.waitFor(() =>
      expect(clock.sent.filter((call) => call.route === "compare")).toHaveLength(2),
    );
  });

  /** A clock API whose first request to `route` settles only when its signal aborts it. */
  function silentOnce(route: string) {
    const clock = clockApi();
    let hung = false;
    const restoreClock = vi.fn(
      (asked: string, body: Record<string, unknown>, signal?: AbortSignal) => {
        if (asked !== route || hung) return clock.restoreClock(asked, body);
        hung = true;
        return new Promise((_, reject) => {
          signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
        });
      },
    );
    return { clock, restoreClock };
  }

  it.each(["challenge", "compare"])(
    "says where to go when the box asks for its time and goes silent with the %s unanswered",
    async (route) => {
      const { restoreClock } = silentOnce(route);
      const getStatus = vi.fn(offline).mockRejectedValueOnce(WAITING);
      const el = await mountRestored(getStatus, {
        api: apiWith(getStatus, { restoreClock }),
        nodeRecoveryKey: "node-key-secret",
        requestTimeoutMs: 20,
      });
      await vi.waitFor(() => expect(restoreClock.mock.lastCall?.[0]).toBe(route));
      await vi.waitFor(() => expect(statusText(el)).toBe(OPEN_EN));
      expect(rows(el)).toEqual(NEW_TAB_ROWS);
    },
  );

  it("compares again after a comparison the box never answered", async () => {
    const { clock, restoreClock } = silentOnce("compare");
    const getStatus = vi.fn<() => Promise<unknown>>().mockRejectedValue(WAITING);
    const el = await mountRestored(getStatus, {
      api: apiWith(getStatus, { restoreClock }),
      nodeRecoveryKey: "node-key-secret",
      requestTimeoutMs: 20,
    });
    await vi.waitFor(() =>
      expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
    );
    expect(clock.sent.map((call) => call.route)).toEqual(["challenge", "challenge", "compare"]);
  });

  /** A box that asks for its time and holds every confirm until the test answers it. */
  async function mountHoldingConfirms() {
    const clock = clockApi();
    const confirms: ((failure?: Error) => void)[] = [];
    const restoreClock = vi.fn((route: string, body: Record<string, unknown>) =>
      route === "confirm"
        ? new Promise((resolve, reject) => {
            confirms.push((failure) =>
              failure ? reject(failure) : resolve({ result: "confirmed" }),
            );
          })
        : clock.restoreClock(route, body),
    );
    const getStatus = vi.fn<() => Promise<unknown>>().mockRejectedValue(WAITING);
    const el = await mountRestored(getStatus, {
      api: apiWith(getStatus, { restoreClock }),
      nodeRecoveryKey: "node-key-secret",
    });
    const button = () => q(el, "[data-test=clock-confirm]") as HTMLElement & { loading: boolean };
    const pressConfirm = async () => {
      await vi.waitFor(() =>
        expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL),
      );
      const sent = confirms.length;
      button().click();
      await vi.waitFor(() => expect(confirms).toHaveLength(sent + 1));
    };
    const goSilentAndAskAgain = async () => {
      getStatus.mockImplementation(offline);
      await vi.waitFor(() => expect(statusText(el)).toBe(OPEN_EN));
      getStatus.mockRejectedValue(WAITING);
      await vi.waitFor(() => expect(statusText(el)).toBe(WAITING_EN));
    };
    /** Leaves the next poll unanswered, so what the page shows comes from the replies alone. */
    const holdPolls = async () => {
      let held = false;
      getStatus.mockImplementation(() => {
        held = true;
        return new Promise(() => {});
      });
      await vi.waitFor(() => expect(held).toBe(true));
    };
    return { el, confirms, button, pressConfirm, goSilentAndAskAgain, holdPolls };
  }

  it("takes a fresh Confirm press after the box went silent on an earlier one", async () => {
    const { el, confirms, pressConfirm, goSilentAndAskAgain, holdPolls } =
      await mountHoldingConfirms();
    await pressConfirm();
    await goSilentAndAskAgain();
    await pressConfirm();
    await holdPolls();
    confirms[1]!();
    await vi.waitFor(() => expect(statusText(el)).toBe(CONFIRMED_EN));
  });

  it.each([
    ["reply", undefined],
    ["failure", new TypeError("Failed to fetch")],
  ])("ignores an abandoned press's late %s while a newer press is pending", async (_, failure) => {
    const { el, confirms, button, pressConfirm, goSilentAndAskAgain, holdPolls } =
      await mountHoldingConfirms();
    await pressConfirm();
    await goSilentAndAskAgain();
    await pressConfirm();
    await holdPolls();
    confirms[0]!(failure);
    await afterATimerTurn(el);
    expect(statusText(el)).toBe(WAITING_EN);
    expect(q(el, "[data-test=clock-note]")).toBeNull();
    expect(q(el, "[data-test=clock-server]")?.textContent).toBe(SERVER_LABEL);
    expect(button().loading).toBe(true);
    confirms[1]!();
    await vi.waitFor(() => expect(statusText(el)).toBe(CONFIRMED_EN));
  });

  it("drops a pending press when it leaves the page", async () => {
    const { el, button, pressConfirm } = await mountHoldingConfirms();
    await pressConfirm();
    await el.updateComplete;
    expect(button().loading).toBe(true);
    el.remove();
    await el.updateComplete;
    expect(button().loading).toBe(false);
  });

  it("replaces Time confirmed once the box stops answering", async () => {
    const getStatus = vi.fn<() => Promise<unknown>>().mockRejectedValue(WAITING_CONFIRMED);
    const el = await mountRestored(getStatus);
    await vi.waitFor(() => expect(statusText(el)).toBe(CONFIRMED_EN));
    getStatus.mockImplementation(offline);
    await vi.waitFor(() => expect(statusText(el)).toBe(OPEN_EN));
    expect(rows(el)).toEqual(NEW_TAB_ROWS);
  });

  it("gives way to a box that cannot take sales yet", async () => {
    const getStatus = vi.fn<() => Promise<unknown>>(offline);
    const getBoxHealth = vi.fn().mockResolvedValue("needs-attention");
    const el = await mountRestored(getStatus, { api: apiWith(getStatus, { getBoxHealth }) });
    await vi.waitFor(() => expect(statusText(el)).toBe(OPEN_EN));
    getStatus.mockImplementation(readySetupRoute);
    await vi.waitFor(() => expect(statusText(el)).toContain("cannot take sales yet"));
    expect(rows(el).map(([row]) => row)).toEqual(["link-server"]);
  });

  it("gives way to a start that failed, which keeps its words and its link when the box goes silent", async () => {
    const getStatus = vi.fn<() => Promise<unknown>>(offline);
    const getRecoveryStatus = async () => ({ failures: 3, level: "recovery" });
    const el = await mountRestored(getStatus, { api: apiWith(getStatus, { getRecoveryStatus }) });
    await vi.waitFor(() => expect(statusText(el)).toBe(OPEN_EN));
    getStatus.mockImplementation(readySetupRoute);
    await vi.waitFor(() =>
      expect(statusText(el)).toBe(
        "The box didn't start. Open Box below to see why and what you can do.",
      ),
    );
    getStatus.mockImplementation(offline);
    const polls = getStatus.mock.calls.length;
    await vi.waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(polls + 2));
    expect(statusText(el)).toBe(
      "The box didn't start. Open Box below to see why and what you can do.",
    );
    expect(rows(el).map(([row]) => row)).toEqual(["link-server"]);
  });
});

describe("the joining page", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const JOINED_PROBE = {
    nodeId: "a8000000-0000-4000-8000-000000000003",
    term: 2,
    standing: "serving-secondary",
    acceptingSales: false,
    environment: "preproduction",
  };
  const SERVERS = "https://waitron.local/servers";
  const SPARE = "https://box-41aa.waitron.local";
  const SWITCH_PAGE = "https://box-41aa.waitron.local/handover/emergency";
  const LOST_EN =
    "This page can no longer reach this box. This usually happens after it restarts to join: it then uses the restaurant's own security certificate, which this browser has not accepted. The Servers page on the main box shows this box's status if it is listed.";
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const notFound = () =>
    Promise.resolve(json({ error: { code: "server.not_found", params: {} } }, 404));
  const unreachable = () => Promise.reject(new TypeError("Failed to fetch"));

  /**
   * A real client over a fetch that gives each `/api/node` answer in turn, then repeats the last;
   * `/api/box/status` answers through `boxStatus`, 404 unless told otherwise.
   */
  function joiningApi(
    answers: (() => Promise<Response>)[],
    boxStatus: () => Promise<Response> = notFound,
  ) {
    let calls = 0;
    const signals: (AbortSignal | undefined)[] = [];
    const fetchImpl = vi.fn((url: RequestInfo | URL, init?: RequestInit) => {
      signals.push(init?.signal ?? undefined);
      if (url === "/api/box/status") return boxStatus();
      expect(url).toBe("/api/node");
      const answer = answers[Math.min(calls, answers.length - 1)]!;
      calls += 1;
      return answer();
    });
    const nodeCalls = () => fetchImpl.mock.calls.filter(([url]) => url === "/api/node").length;
    return { api: new SetupApi("", fetchImpl), fetchImpl, nodeCalls, signals };
  }

  async function mountJoining(
    answers: (() => Promise<Response>)[],
    extra: Partial<SetupDoneScreen> = {},
    boxStatus?: () => Promise<Response>,
  ) {
    const { api, ...rest } = joiningApi(answers, boxStatus);
    const { el } = await mountWidget<SetupDoneScreen>("setup-done-screen", {
      api,
      startDelayMs: 0,
      pollIntervalMs: 3,
      mirrorJoin: true,
      contactUrl: SPARE,
      drawQr: async () => PIXEL,
      ...extra,
    });
    return { el, ...rest };
  }

  /** A joining page whose box has already joined. */
  async function mountJoined(extra: Partial<SetupDoneScreen> = {}) {
    const mounted = await mountJoining([() => Promise.resolve(json(JOINED_PROBE))], extra);
    await vi.waitFor(() => expect(done(mounted.el, "join")).toBe("true"));
    return mounted;
  }
  const taskIds = (el: SetupDoneScreen) =>
    [...el.shadowRoot!.querySelectorAll("[data-test=joining-tasks] > li")].map((task) =>
      task.getAttribute("data-test"),
    );
  const label = (el: SetupDoneScreen) =>
    q(el, "[data-test=task-label] setup-box-label") as SetupBoxLabel | null;

  const status = (el: SetupDoneScreen) => q(el, "[data-test=joining-status]")!;
  const statusText = (el: SetupDoneScreen) => status(el).textContent!.replace(/\s+/g, " ").trim();
  const done = (el: SetupDoneScreen, task: string) =>
    q(el, `[data-test=task-${task}]`)!.getAttribute("data-done");
  const stateText = (el: SetupDoneScreen, task: string) =>
    q(el, `[data-test=task-${task}-state]`)!.textContent!.trim();

  it("waits before the first join read and waits longer after losing the box", async () => {
    vi.useFakeTimers();
    try {
      const { nodeCalls } = await mountJoining([unreachable], {
        startDelayMs: 800,
        pollIntervalMs: 1500,
        lostAfterMs: 0,
        lostPollIntervalMs: 5000,
      });
      await vi.advanceTimersByTimeAsync(799);
      expect(nodeCalls()).toBe(0);
      await vi.advanceTimersByTimeAsync(1);
      expect(nodeCalls()).toBe(1);
      await vi.advanceTimersByTimeAsync(4999);
      expect(nodeCalls()).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(nodeCalls()).toBe(2);
    } finally {
      cleanupWidgets();
      vi.useRealTimers();
    }
  });

  it("says it is joining, then changes by itself to joined and ticks the first task", async () => {
    const { el, nodeCalls } = await mountJoining([
      unreachable,
      notFound,
      () => Promise.resolve(json({ error: { code: "server.internal", params: {} } }, 503)),
      () => Promise.resolve(json(JOINED_PROBE)),
    ]);
    expect(q(el, "h1")!.textContent!.trim()).toBe("This box is joining");
    expect(status(el).getAttribute("role")).toBe("status");
    expect(statusText(el)).toBe(JOINING_STATUS_EN);
    expect(done(el, "join")).toBe("false");
    await vi.waitFor(() => expect(done(el, "join")).toBe("true"));
    expect(q(el, "[data-test=joining-status]")).toBeNull();
    expect(q(el, "h1")!.textContent!.trim()).toBe("This box has joined");
    expect(done(el, "join")).toBe("true");
    expect(stateText(el, "join")).toBe("Done");
    expect(q(el, "[data-test=error]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    expect(nodeCalls()).toBe(4);
    await afterATimerTurn(el);
    expect(nodeCalls()).toBe(4);
  });

  it("keeps polling quietly while the box restarts, showing no error", async () => {
    const { el, nodeCalls } = await mountJoining([
      unreachable,
      notFound,
      () => Promise.resolve(json({ error: { code: "server.internal", params: {} } }, 500)),
      () => Promise.resolve(new Response("<!doctype html>", { status: 200 })),
    ]);
    await vi.waitFor(() => expect(nodeCalls()).toBeGreaterThan(5));
    expect(statusText(el)).toBe(JOINING_STATUS_EN);
    expect(done(el, "join")).toBe("false");
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
  });

  it.each([
    ["a box whose trading admission is not ready", { acceptingSales: false }],
    ["a box holding no chart", { ...JOINED_PROBE, term: null, standing: null }],
    ["a box the chart lists as evicted", { ...JOINED_PROBE, standing: "evicted" }],
  ])("does not count the answer of %s as joined", async (_, body) => {
    const { el, nodeCalls } = await mountJoining([() => Promise.resolve(json(body))]);
    await vi.waitFor(() => expect(nodeCalls()).toBeGreaterThan(3));
    expect(statusText(el)).toBe(JOINING_STATUS_EN);
    expect(done(el, "join")).toBe("false");
  });

  it.each([
    [
      "en-GB",
      "waiting",
      "Joining. Waiting for the main box to send its copy of the restaurant's data.",
    ],
    [
      "en-GB",
      "restoring",
      "Joining. Copying the restaurant's data from the main box. The main box keeps selling.",
    ],
    ["en-GB", "ready", "Joining. The copy is complete and this box is restarting."],
    ["es-ES", "waiting", setupEs["done.joining.copy_waiting"]],
    ["es-ES", "restoring", setupEs["done.joining.copy_restoring"]],
    ["es-ES", "ready", setupEs["done.joining.copy_ready"]],
  ] as const)(
    "says where the first copy has got to while the box is joining (%s, %s)",
    async (locale, copy, words) => {
      setLocale(locale);
      const { el } = await mountJoining([notFound], {}, () =>
        Promise.resolve(json({ adoption: "pending", copy })),
      );
      await vi.waitFor(() => expect(statusText(el)).toBe(words));
      expect(done(el, "join")).toBe("false");
    },
  );

  it("announces the main box ended the join and stops waiting", async () => {
    let answer: unknown = { adoption: "pending", copy: "waiting" };
    const { el, nodeCalls } = await mountJoining([notFound], { serversUrl: SERVERS }, () =>
      Promise.resolve(json(answer)),
    );
    await vi.waitFor(() => expect(statusText(el)).toContain("Waiting for the main box"));
    const liveStatus = status(el);
    answer = { adoption: "ended", reason: "removed" };
    await vi.waitFor(() =>
      expect(statusText(el)).toBe(
        `Someone chose "Remove from venue" on the main box before the first copy of the restaurant's data arrived. This box has stopped waiting and will not become the spare.`,
      ),
    );
    expect(status(el)).toBe(liveStatus);
    expect(liveStatus.getAttribute("role")).toBe("status");
    expect(q(el, "h1")!.textContent!.trim()).toBe("The main box removed this box");
    const help = q(el, "[data-test=join-ended-help]")!;
    const link = help.querySelector("a")!;
    expect(help.textContent?.trim()).toBe("Open the Servers page on the main box.");
    expect(link.textContent).toBe("Open the Servers page on the main box.");
    expect(link.href).toBe(SERVERS);
    expect(stateText(el, "join")).toBe("Ended");
    const startAgain = q(el, 'a[href="/join-ended/start-again?lang=en-GB"]')!;
    expect(startAgain.textContent?.trim()).toBe("Start again");
    const helpGap = help.getBoundingClientRect().top - liveStatus.getBoundingClientRect().bottom;
    const restartGap =
      startAgain.parentElement!.getBoundingClientRect().top - help.getBoundingClientRect().bottom;
    expect(helpGap).toBeGreaterThan(0);
    expect(restartGap).toBeGreaterThanOrEqual(helpGap);
    const lastPoll = nodeCalls();
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(nodeCalls()).toBe(lastPoll);
  });

  it("says that a box with an older version cannot join, also when it stops answering, until it joins after all", async () => {
    let copy = "restoring";
    let probe: () => Promise<Response> = notFound;
    const { el, nodeCalls } = await mountJoining(
      [() => probe()],
      { serversUrl: SERVERS, lostAfterMs: 20, lostPollIntervalMs: 6 },
      () => Promise.resolve(json({ adoption: "pending", copy })),
    );
    await vi.waitFor(() => expect(statusText(el)).toContain("Copying the restaurant's data"));
    const liveStatus = status(el);
    expect(q(el, "[data-test=older-box-guide]")).toBeNull();

    copy = "older";
    const older =
      "This box has an older version of Waitron than the main box, so it can't join. Install the main box's version of Waitron on this box, then join again.";
    await vi.waitFor(() => expect(statusText(el)).toBe(older));
    expect(status(el)).toBe(liveStatus);
    expect(liveStatus.getAttribute("role")).toBe("status");
    expect(q(el, "h1")!.textContent!.trim()).toBe("This box cannot join");
    expect(stateText(el, "join")).toBe("Ended");
    const guide = q(el, "[data-test=older-box-guide]") as HTMLAnchorElement;
    expect(guide.textContent!.trim()).toBe("How to set up Waitron");
    expect(guide.getAttribute("href")).toBe("/help/en/another-box#install");
    expect([guide.target, guide.rel]).toEqual(["_blank", "noopener"]);
    expect(q(el, "[data-test=join-ended-help]")).toBeNull();
    expect(q(el, 'a[href^="/join-ended/"]')).toBeNull();

    probe = unreachable;
    await new Promise((resolve) => setTimeout(resolve, 40));
    const polled = nodeCalls();
    await vi.waitFor(() => expect(nodeCalls()).toBeGreaterThan(polled + 1));
    expect(q(el, "h1")!.textContent!.trim()).toBe("This box cannot join");
    expect(statusText(el)).toBe(older);
    expect(taskIds(el)).toEqual(["task-join"]);
    copy = "waiting";
    probe = notFound;
    await vi.waitFor(() => expect(q(el, "h1")!.textContent!.trim()).toBe("This box is joining"));
    expect(stateText(el, "join")).toBe("In progress");
    expect(q(el, "[data-test=older-box-guide]")).toBeNull();
  });

  it("gives the Servers instruction in Spanish without a known address", async () => {
    setLocale("es-ES");
    const { el } = await mountJoining([notFound], {}, () =>
      Promise.resolve(json({ adoption: "ended", reason: "removed" })),
    );
    await vi.waitFor(() => expect(statusText(el)).toBe(setupEs["done.joining.ended_status"]));
    const help = q(el, "[data-test=join-ended-help]")!;
    expect(help.textContent?.trim()).toBe(setupEs["done.joining.ended_help"]);
    expect(help.querySelector("a")).toBeNull();
    expect(q(el, 'a[href="/join-ended/start-again?lang=es-ES"]')).not.toBeNull();
  });

  it("drops the copy's stage once the box answers its role probe without being joined", async () => {
    let probe: () => Promise<Response> = notFound;
    const { el } = await mountJoining([() => probe()], {}, () =>
      Promise.resolve(json({ adoption: "pending", copy: "ready" })),
    );
    await vi.waitFor(() =>
      expect(statusText(el)).toBe("Joining. The copy is complete and this box is restarting."),
    );
    probe = () => Promise.resolve(json({ acceptingSales: false }));
    await vi.waitFor(() => expect(statusText(el)).toBe(JOINING_STATUS_EN));
  });

  it("says plainly when it has lost the box, links the Servers page, and still ticks joined later", async () => {
    let probe: () => Promise<Response> = notFound;
    const { el, nodeCalls } = await mountJoining([() => probe()], {
      serversUrl: SERVERS,
      lostAfterMs: 40,
      lostPollIntervalMs: 6,
    });
    await vi.waitFor(() => expect(nodeCalls()).toBeGreaterThan(1));
    probe = unreachable;
    expect(statusText(el)).toBe(JOINING_STATUS_EN);
    await vi.waitFor(() => expect(statusText(el)).toBe(LOST_EN));
    const link = q(el, "[data-test=joining-status] a") as HTMLAnchorElement;
    expect(link.href).toBe(SERVERS);
    expect(link.target).toBe("_blank");
    expect(link.rel).toBe("noopener noreferrer");
    expect(link.textContent!.trim()).toBe("Servers page");
    expect(done(el, "join")).toBe("false");
    expect(stateText(el, "join")).toBe("In progress");
    expect(taskIds(el)).toEqual(["task-join", "task-label"]);
    probe = () => Promise.resolve(json(JOINED_PROBE));
    await vi.waitFor(() => expect(done(el, "join")).toBe("true"));
    expect(q(el, "[data-test=joining-status]")).toBeNull();
    expect(taskIds(el)).toEqual(["task-join", "task-label"]);
  });

  it("keeps the label task shown once it has lost the box, even when the box answers again as joining", async () => {
    let probe: () => Promise<Response> = unreachable;
    const { el } = await mountJoining([() => probe()], { lostAfterMs: 20, lostPollIntervalMs: 6 });
    await vi.waitFor(() => expect(statusText(el)).toBe(LOST_EN));
    expect(taskIds(el)).toEqual(["task-join", "task-label"]);
    probe = notFound;
    await vi.waitFor(() => expect(statusText(el)).toBe(JOINING_STATUS_EN));
    expect(done(el, "join")).toBe("false");
    expect(taskIds(el)).toEqual(["task-join", "task-label"]);
  });

  it("goes back to the joining status when the box answers again", async () => {
    let probe: () => Promise<Response> = unreachable;
    const { el } = await mountJoining([() => probe()], { lostAfterMs: 20, lostPollIntervalMs: 6 });
    await vi.waitFor(() => expect(statusText(el)).toMatch(/^This page can no longer reach/));
    probe = notFound;
    await vi.waitFor(() => expect(statusText(el)).toBe(JOINING_STATUS_EN));
  });

  it("does not say it has lost the box before a minute without an answer", async () => {
    const { el, nodeCalls } = await mountJoining([unreachable]);
    await vi.waitFor(() => expect(nodeCalls()).toBeGreaterThan(5));
    expect(statusText(el)).toBe(JOINING_STATUS_EN);
  });

  it("gives up on a request the box never answers, and counts it as no answer", async () => {
    const { el, nodeCalls, signals } = await mountJoining([() => new Promise(() => {})], {
      requestTimeoutMs: 5,
      lostAfterMs: 30,
      lostPollIntervalMs: 6,
    });
    await vi.waitFor(() => expect(nodeCalls()).toBeGreaterThan(2));
    expect(signals[0]?.aborted).toBe(true);
    await vi.waitFor(() => expect(statusText(el)).toMatch(/^This page can no longer reach/));
  });

  it.each([
    ["gets no answer in time", () => new Promise<Response>(() => {})],
    ["cannot reach the box", unreachable],
    [
      "is refused",
      () => Promise.resolve(json({ error: { code: "server.internal", params: {} } }, 500)),
    ],
  ])(
    "keeps the copy's stage, and counts the refused role probe as an answer, when the status read %s",
    async (_, later) => {
      let boxCalls = 0;
      const { el } = await mountJoining(
        [notFound],
        { requestTimeoutMs: 10, lostAfterMs: 0, lostPollIntervalMs: 3 },
        () => {
          boxCalls += 1;
          return boxCalls === 1
            ? Promise.resolve(json({ adoption: "pending", copy: "restoring" }))
            : later();
        },
      );
      const copying =
        "Joining. Copying the restaurant's data from the main box. The main box keeps selling.";
      await vi.waitFor(() => expect(statusText(el)).toBe(copying));
      await vi.waitFor(() => expect(boxCalls).toBeGreaterThan(4));
      expect(statusText(el)).toBe(copying);
    },
  );

  it("counts a role-probe answer that is not JSON as the box answering", async () => {
    const htmlPage = () =>
      Promise.resolve(
        new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html" } }),
      );
    const { el, nodeCalls } = await mountJoining([htmlPage], {
      lostAfterMs: 0,
      lostPollIntervalMs: 3,
    });
    await vi.waitFor(() => expect(nodeCalls()).toBeGreaterThan(3));
    expect(statusText(el)).toBe(JOINING_STATUS_EN);
  });

  it("cancels the request in flight when the screen leaves the page", async () => {
    const { el, signals } = await mountJoining([() => new Promise(() => {})]);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0]?.aborted).toBe(false);
    el.remove();
    expect(signals[0]?.aborted).toBe(true);
  });

  it("shows the Servers page words without a link when the main box's address is not known", async () => {
    const { el } = await mountJoining([unreachable], { lostAfterMs: 0 });
    await vi.waitFor(() => expect(statusText(el)).toBe(LOST_EN));
    expect(q(el, "[data-test=joining-status] a")).toBeNull();
  });

  it("stops polling when the screen leaves the page", async () => {
    const { el, fetchImpl } = await mountJoining([
      () => Promise.resolve(json({ acceptingSales: false })),
    ]);
    await vi.waitFor(() => expect(fetchImpl.mock.calls.length).toBeGreaterThan(1));
    el.remove();
    const calls = fetchImpl.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(calls + 1);
    const settled = fetchImpl.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(fetchImpl.mock.calls.length).toBe(settled);
  });

  it("the joining page shows no key task", async () => {
    const { el } = await mountJoined();
    expect(taskIds(el)).toEqual(["task-join", "task-label"]);
    expect(q(el, "[data-test=key-wrote]")).toBeNull();
  });

  it("shows this box's label in the label task, printing it once its QR is drawn", async () => {
    let finish!: (qr: string) => void;
    const drawQr = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
    const printFrame = vi.fn<(view: Window) => void>();
    const { el } = await mountJoined({ drawQr, printFrame });
    const task = q(el, "[data-test=task-label]")!;
    expect(task.querySelector(".task-label")!.textContent!.trim()).toBe(
      "Print the QR code for this box",
    );
    expect(stateText(el, "label")).toBe("To do");
    expect(task.querySelector("[data-test=label-why]")!.textContent!.trim()).toBe(
      "Print the QR code and attach it to this box. If the main box fails, you can scan the QR code with a till or phone on the venue's network to promote this box from spare to be the new main box.",
    );
    const preview = label(el)!;
    expect(preview.address).toBe(SPARE);
    expect(drawQr).toHaveBeenCalledExactlyOnceWith(SWITCH_PAGE);
    const part = (test: string) =>
      preview.shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`)!;
    expect(part("label-name").textContent!.trim()).toBe("box-41aa.waitron.local");
    expect(part("label-address").textContent!.trim()).toBe(SWITCH_PAGE);
    const print = part("print-label") as HTMLElement & { disabled: boolean };
    expect(print.disabled).toBe(true);
    finish(PIXEL);
    await vi.waitFor(() => expect(print.disabled).toBe(false));
    print.click();
    await vi.waitFor(() => expect(printFrame).toHaveBeenCalledTimes(1));
    const view = printFrame.mock.calls[0]![0];
    expect(view.document.body.textContent).toContain(SWITCH_PAGE);
    view.dispatchEvent(new Event("afterprint"));
    expect(done(el, "label")).toBe("true");
  });

  it.each([
    [
      "en-GB",
      "Print the QR code for this box",
      "Print the QR code and attach it to this box. If the main box fails, you can scan the QR code with a till or phone on the venue's network to promote this box from spare to be the new main box.",
      "Print QR code",
      "To do",
      "Done",
    ],
    [
      "es-ES",
      setupEs["done.task.label"],
      setupEs["done.task.label_why"],
      setupEs["done.label.print"],
      "Pendiente",
      "Hecho",
    ],
  ] as const)(
    "the QR code task has one button, Print QR code, and asks for no confirmation (%s)",
    async (locale, heading, why, button, toDo, doneWord) => {
      setLocale(locale);
      const printFrame = vi.fn<(view: Window) => void>();
      const { el } = await mountJoined({ printFrame });
      const task = q(el, "[data-test=task-label]")!;
      expect(task.querySelector(".task-label")!.textContent!.trim()).toBe(heading);
      expect(task.querySelector("[data-test=label-why]")!.textContent!.trim()).toBe(why);
      expect(stateText(el, "label")).toBe(toDo);
      const buttons = () => [
        ...task.querySelectorAll("wt-button, button"),
        ...label(el)!.shadowRoot!.querySelectorAll("wt-button, button"),
      ];
      const print = label(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
        "[data-test=print-label]",
      )!;
      expect(buttons()).toEqual([print]);
      expect(print.textContent!.trim()).toBe(button);
      expect(q(el, "[data-test=label-stuck]")).toBeNull();
      await vi.waitFor(() => expect(print.disabled).toBe(false));
      await userEvent.click(print);
      await el.updateComplete;
      await vi.waitFor(() => expect(printFrame).toHaveBeenCalledTimes(1));
      printFrame.mock.calls[0]![0].dispatchEvent(new Event("afterprint"));
      expect(done(el, "label")).toBe("true");
      expect(stateText(el, "label")).toBe(doneWord);
      expect(label(el)!.shadowRoot!.querySelector("[data-test=print-label]")).toBe(print);
      expect(task.querySelector("[data-test=label-why]")!.textContent!.trim()).toBe(why);
    },
  );

  it("pressing Print QR code before the QR is drawn ticks nothing", async () => {
    const printFrame = vi.fn<(view: Window) => void>();
    const { el } = await mountJoined({
      drawQr: () => new Promise<string>(() => {}),
      printFrame,
    });
    const print = label(el)!.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
      "[data-test=print-label]",
    )!;
    expect(print.disabled).toBe(true);
    print.click();
    print.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(printFrame).not.toHaveBeenCalled();
    expect(done(el, "label")).toBe("false");
    expect(stateText(el, "label")).toBe("To do");
  });

  it("offers no label task when this box's address is not known", async () => {
    const { el } = await mountJoined({ contactUrl: undefined });
    expect(taskIds(el)).toEqual(["task-join"]);
  });

  it("shows no Servers page link on the page once the box answers", async () => {
    const { el } = await mountJoined({ serversUrl: SERVERS });
    expect(el.shadowRoot!.querySelector("a")).toBeNull();
  });

  it.each(["join", "label"])("shows the %s task's state as visible words", async (task) => {
    const { el } = await mountJoined();
    const state = q(el, `[data-test=task-${task}-state]`)!;
    const box = state.getBoundingClientRect();
    expect(box.width).toBeGreaterThan(8);
    expect(box.height).toBeGreaterThan(8);
    expect(getComputedStyle(state).clipPath).toBe("none");
  });

  it("drops the long paragraphs and never says the page will not change", async () => {
    const { el } = await mountJoining([() => new Promise(() => {})]);
    const text = el.shadowRoot!.textContent!.replace(/\s+/g, " ");
    expect(text).not.toContain("This page will not change");
    expect(text).not.toContain(JOINING_BODY_EN);
    expect(q(el, "[data-test=joining-next]")).toBeNull();
    expect(q(el, "[data-test=joining-switch-label]")).toBeNull();
  });

  it("shows the joining and joined page in Spanish", async () => {
    setLocale("es-ES");
    let probe: () => Promise<Response> = () => new Promise(() => {});
    const { el } = await mountJoining([() => probe()], { serversUrl: SERVERS });
    expect(q(el, "h1")!.textContent!.trim()).toBe(setupEs["done.joining.heading"]);
    expect(statusText(el)).toBe(JOINING_STATUS_ES);
    expect(stateText(el, "join")).toBe("En curso");
    probe = () => Promise.resolve(json(JOINED_PROBE));
    await vi.waitFor(() => expect(done(el, "join")).toBe("true"));
    expect(q(el, "h1")!.textContent!.trim()).toBe("Este servidor se ha unido");
    expect(stateText(el, "label")).toBe("Pendiente");
    const task = q(el, "[data-test=task-label]")!;
    expect(task.querySelector(".task-label")!.textContent!.trim()).toBe(setupEs["done.task.label"]);
    expect(task.querySelector("[data-test=label-why]")!.textContent!.trim()).toBe(
      setupEs["done.task.label_why"],
    );
  });

  it("says in Spanish when it has lost the box", async () => {
    setLocale("es-ES");
    const { el } = await mountJoining([unreachable], { serversUrl: SERVERS, lostAfterMs: 0 });
    await vi.waitFor(() =>
      expect(statusText(el)).toBe(
        "Esta página ya no puede comunicarse con este servidor. Suele pasar después de que se reinicie para unirse: entonces usa el certificado de seguridad propio del restaurante, que este navegador no ha aceptado. La página Servidores del servidor principal muestra el estado de este servidor si figura en la lista.",
      ),
    );
  });
});
