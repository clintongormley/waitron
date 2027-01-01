import { liveReadFixture } from "../test/live-connection.js";
import { deviceZonesFixture } from "../test/device-zones.js";
import { attendanceEntry, attendanceInbox, attendancePrompt } from "../test/attendance-fixtures.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  expectSlidesAway,
  openTillMore,
} from "./widgets/test-helpers.js";
import { SessionActivity } from "./session-activity.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import { en } from "./i18n/strings.js";
import { ServerRouter } from "./api/server-router.js";
import type { MyShift, TillClockState } from "./api/attendance-api.js";
import {
  askAtClockIn,
  clockApp,
  clockOutButton,
  clockOutSheet,
  clockPage,
  clockState,
  deferred,
  pageButton,
  shellAction,
  signIn,
  working,
  type ClockAppFixture,
} from "../test/clock-app.js";
const originalLocale = currentLocale();
function deferTillUse(f: ClockAppFixture) {
  f.api.login.mockImplementationOnce(async (personId) => ({
    personId,
    permissions: [],
    locale: null,
    tillUseDeferred: true,
  }));
}
function skipButton(el: ClockAppFixture["el"]) {
  return vi.waitFor(() => {
    const button = clockPage(el)?.shadowRoot?.querySelector<HTMLElement>("[data-skip-clock-in]");
    expect(button).toBeTruthy();
    return button!;
  });
}
afterEach(() => {
  cleanupWidgets();
  localStorage.clear();
  setLocale(originalLocale);
});

describe("till clocking integration", () => {
  it.each(["clock-in", "attendance-questions"] as const)(
    "%s keeps a compact foot bar flush with the phone edges, Clock in's body centred in its main area and the questions' card 20 px in from each side",
    async (screen) => {
      const f = await clockApp();
      Object.assign(f.host.style, {
        boxSizing: "border-box",
        width: "390px",
        height: "844px",
        padding: "8px",
      });
      f.host.style.setProperty("--wt-page-padding", "8px");
      if (screen === "attendance-questions")
        f.api.getAttendanceInbox.mockResolvedValue({
          ...attendanceInbox([attendancePrompt({ personId: "p1" })]),
          personId: "p1",
        });
      await signIn(f.el);
      if (screen === "attendance-questions") await askAtClockIn(f);
      const shown = () =>
        f.el.shadowRoot!.querySelector(
          screen === "clock-in" ? "till-clock-in-screen" : "workforce-attendance-questions",
        );
      const footer = await vi.waitFor(() => {
        const bar = shown()?.shadowRoot?.querySelector("wt-foot-button-bar");
        expect(bar).toBeTruthy();
        return bar!;
      });
      const phone = f.host.getBoundingClientRect();
      const bar = footer.getBoundingClientRect();
      expect([bar.left, bar.right, bar.bottom]).toEqual([phone.left, phone.right, phone.bottom]);
      expect(bar.height).toBeLessThan(screen === "clock-in" ? 125 : 74);
      if (screen === "clock-in") {
        const primary = footer.querySelector("wt-button[data-clock-in]")!;
        expect(getComputedStyle(primary.shadowRoot!.querySelector("button")!).fontSize).toBe(
          "16px",
        );
        const main = shown()!.shadowRoot!.querySelector("main")!;
        await vi.waitFor(() => expect(primary.hasAttribute("disabled")).toBe(false));
        const area = main.getBoundingClientRect();
        const top = main.firstElementChild!.getBoundingClientRect().top;
        const bottom = main.lastElementChild!.getBoundingClientRect().bottom;
        expect(bottom - top).toBeLessThan(area.height / 2);
        expect(Math.abs((top + bottom) / 2 - (area.top + area.bottom) / 2)).toBeLessThanOrEqual(8);
      }
      if (screen === "attendance-questions") {
        const question = shown()!.shadowRoot!.querySelector("article .sentence, article li")!;
        expect(getComputedStyle(question).fontSize).toBe("16px");
        const card = shown()!.shadowRoot!.querySelector("article")!.getBoundingClientRect();
        expect(card.left - phone.left).toBe(20);
        expect(phone.right - card.right).toBe(20);
      }
    },
  );

  it("keeps the clock-in page open under the WiFi notice", async () => {
    const router = new ServerRouter({
      origin: "https://box.example.test",
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const { el } = await clockApp({ props: { router } });
    await signIn(el);
    await vi.waitFor(() => expect(clockPage(el)).not.toBeNull());
    const opened = clockPage(el);
    await router.probeNow();
    await el.updateComplete;
    expect(clockPage(el)).toBe(opened);
    expect(
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
        "wt-banner[data-server-notice]",
      )?.message,
    ).toBe(t("server.none_answering"));
  });

  it.each([new Error("Clock read failed"), { code: "server.internal", status: 500 }])(
    "names the clock-in record when its read fails without a known cause (%o)",
    async (failure) => {
      const { el, api } = await clockApp();
      await signIn(el);
      const opened = await vi.waitFor(() => {
        expect(clockPage(el)).not.toBeNull();
        return clockPage(el)!;
      });
      api.getClockState.mockRejectedValueOnce(failure);
      opened.dispatchEvent(new CustomEvent("retry-clock-read", { bubbles: true, composed: true }));

      await vi.waitFor(() =>
        expect(
          opened
            .shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")
            ?.textContent?.trim(),
        ).toBe("Your clock-in record could not be loaded."),
      );
    },
  );

  it("offers one connection panel when the clock read and the box probe both fail", async () => {
    const router = new ServerRouter({
      origin: "https://box.example.test",
      fetchImpl: async () => {
        throw new TypeError("Failed to fetch");
      },
    });
    const { el, api } = await clockApp({ props: { router } });
    await signIn(el);
    const opened = await vi.waitFor(() => {
      expect(clockPage(el)).not.toBeNull();
      return clockPage(el)!;
    });
    await router.probeNow();
    api.getClockState.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    opened.dispatchEvent(new CustomEvent("retry-clock-read", { bubbles: true, composed: true }));

    await vi.waitFor(() =>
      expect(
        opened.shadowRoot!.querySelector('[data-stage="unreachable"] [data-first-read-retry]'),
      ).not.toBeNull(),
    );
    expect(el.shadowRoot!.querySelector("wt-banner[data-server-notice]")).toBeNull();
  });

  it("shows every notice on the clock-in page, words only, with no Open drawer", async () => {
    const openDrawer = vi.fn().mockResolvedValue(undefined);
    const f = await clockApp({
      api: {
        openDrawer,
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [],
          opensDrawer: true,
          notices: [
            {
              owner: "box",
              key: "storage.disk_full",
              code: "storage.disk_full",
              severity: "error",
              params: {},
            },
            {
              owner: "drawers",
              key: "drawer",
              code: "print_job.drawer_expired",
              severity: "warning",
              params: {},
            },
          ],
        }),
      },
    });
    await signIn(f.el);
    await vi.waitFor(() => expect(clockPage(f.el)).not.toBeNull());
    await vi.waitFor(() =>
      expect(
        f.el.shadowRoot!.querySelector("till-notice-strip")?.shadowRoot?.textContent,
      ).toContain("Tell a manager"),
    );
    expect(f.el.shadowRoot!.querySelector("till-shell")).toBeNull();
    expect(
      (f.el as unknown as { deviceEquipment: { opensDrawer?: boolean } | null }).deviceEquipment
        ?.opensDrawer,
    ).toBe(true);
    const strip = f.el.shadowRoot!.querySelector("till-notice-strip")!.shadowRoot!;
    strip.querySelector<HTMLButtonElement>('[aria-controls="notice-list"]')!.click();
    await vi.waitFor(() =>
      expect(strip.textContent).toContain(en["staff_notice.print_job.drawer_expired"]),
    );
    expect(strip.querySelector("[data-open-drawer]")).toBeNull();
    expect(strip.querySelector("wt-button")).toBeNull();
    f.el
      .shadowRoot!.querySelector("till-notice-strip")!
      .dispatchEvent(new CustomEvent("till-open-drawer", { bubbles: true, composed: true }));
    await f.el.updateComplete;
    expect(openDrawer).not.toHaveBeenCalled();
  });

  it("shows a clock notice on the clock-in page with no Check time, though the box offers it", async () => {
    const f = await clockApp({
      api: {
        getDeviceEquipment: vi.fn().mockResolvedValue({
          roles: [],
          notices: [
            {
              owner: "box-clock",
              key: "clock.check_time",
              code: "clock.check_time",
              severity: "notice",
              params: {},
            },
            {
              owner: "box",
              key: "clock.unusable",
              code: "clock.unusable",
              severity: "error",
              params: {},
            },
          ],
        }),
      },
    });
    await signIn(f.el);
    await vi.waitFor(() => expect(clockPage(f.el)).not.toBeNull());
    await vi.waitFor(() =>
      expect(
        f.el.shadowRoot!.querySelector("till-notice-strip")?.shadowRoot?.textContent,
      ).toContain(en["staff_notice.clock.unusable"]),
    );
    expect((f.el as unknown as { checkTimeOffered: boolean }).checkTimeOffered).toBe(true);
    const host = f.el.shadowRoot!.querySelector("till-notice-strip")!;
    const strip = host.shadowRoot!;
    expect(strip.querySelector("[data-check-time]")).toBeNull();
    expect(strip.querySelector("wt-button")).toBeNull();
    expect(strip.querySelector(".hint")).toBeNull();
    host.dispatchEvent(new CustomEvent("till-check-time", { bubbles: true, composed: true }));
    await f.el.updateComplete;
    expect(f.el.shadowRoot!.querySelector("till-box-time-dialog")).toBeNull();
  });

  it("the initial clock page's idle deadline is not reset when work data finally loads", async () => {
    let now = 0;
    let next = 0;
    const timers = new Map<number, { at: number; fire: () => void }>();
    const activity = new SessionActivity({
      now: () => now,
      setTimer: (fire, ms) => {
        const id = ++next;
        timers.set(id, { at: now + ms, fire });
        return id;
      },
      clearTimer: (id) => {
        timers.delete(id);
      },
      wakeLock: { request: async () => ({ released: false, release: async () => {} }) },
    });
    const f = await clockApp({ timeoutSeconds: 60, props: { sessionActivity: activity } });
    const original = await f.api.listDefaultZoneOffers();
    const held = deferred<import("./api/menu-api.js").ZoneOffers>();
    f.api.listDefaultZoneOffers.mockReturnValueOnce(held.promise);
    await signIn(f.el);
    await vi.waitFor(() => expect(clockPage(f.el)).not.toBeNull());
    expect([...timers.values()][0]!.at).toBe(60_000);
    now = 40_000;
    held.resolve(original);
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-clock-in-screen")).not.toBeNull(),
    );
    await Promise.resolve();
    await f.el.updateComplete;
    expect([...timers.values()][0]!.at).toBe(60_000);
    now = 60_000;
    [...timers.values()][0]!.fire();
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
    expect(f.api.clockOut).not.toHaveBeenCalled();
  });
  it("a clock refusal for one person does not disable the next admitted person's clock", async () => {
    await page.viewport(390, 844);
    const f = await clockApp();
    f.api.getClockState.mockRejectedValueOnce({ code: "attendance.not_permitted" });
    await signIn(f.el);
    await working(f.el);
    expect(clockPage(f.el)).toBeNull();
    const box = f.el.shadowRoot!.querySelector('wt-banner[variant="floating-dismissible"]');
    expect(box?.textContent).toContain(codeMessage("attendance.not_permitted"));
    const bar = f.el
      .shadowRoot!.querySelector("till-counter-screen")!
      .shadowRoot!.querySelector("till-counter-floor")!
      .shadowRoot!.querySelector(".new-order")!;
    await expect
      .poll(() => box!.getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(bar.getBoundingClientRect().top - 8);
    box!.dispatchEvent(new CustomEvent("wt-close"));
    await f.el.updateComplete;
    expect(box!.isConnected).toBe(false);
    expect(f.el.shadowRoot!.querySelector("till-shell")!.clockAvailable).toBe(false);
    await shellAction(f.el, ".logout");
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
    f.api.login.mockImplementationOnce(async (personId) => {
      f.setState(clockState("out", null, personId));
      return { personId, displayName: "Bea", permissions: [], locale: null };
    });
    await signIn(f.el, "p2");
    await vi.waitFor(() => expect(clockPage(f.el)).not.toBeNull());
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    expect(f.state().personId).toBe("p2");
    expect(f.state().state).toBe("working");
  });

  it("I'm not working skips clocking in without recording till use, and the next sign-in asks again", async () => {
    const f = await clockApp();
    deferTillUse(f);
    await signIn(f.el);
    await userEvent.click(await skipButton(f.el));
    await working(f.el);
    expect(f.api.clockIn).not.toHaveBeenCalled();
    expect(f.api.noteTillUse).not.toHaveBeenCalled();
    await shellAction(f.el, ".logout");
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
    await signIn(f.el);
    await vi.waitFor(() => expect(clockPage(f.el)).not.toBeNull());
    expect(f.api.login).toHaveBeenCalledWith("p1", "5555");
  });

  it("a keyboard Try again on a failed clock read hands focus to the clock-in heading once it loads", async () => {
    const f = await clockApp();
    f.api.getClockState.mockRejectedValueOnce(new Error("Clock read failed"));
    await signIn(f.el);
    const retry = await vi.waitFor(() => {
      const button = clockPage(f.el)?.shadowRoot?.querySelector<HTMLElement>(
        "[data-first-read-retry]",
      );
      expect(button ?? null).not.toBeNull();
      return button!;
    });
    retry.focus();
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() =>
      expect(clockPage(f.el)!.shadowRoot!.querySelector("[data-first-read-failed]")).toBeNull(),
    );
    const heading = clockPage(f.el)!.shadowRoot!.querySelector("h1");
    await vi.waitFor(() => expect(clockPage(f.el)!.shadowRoot!.activeElement).toBe(heading));
  });

  it("Not now after a failed clock read records a held-back sign-in as it is pressed and opens the till", async () => {
    const f = await clockApp();
    f.api.getClockState.mockRejectedValueOnce(new Error("Clock read failed"));
    deferTillUse(f);
    await signIn(f.el);
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot?.querySelector("[data-first-read-failed]")).not.toBeNull(),
    );
    await pageButton(f.el, "[data-cancel]");
    expect(f.api.noteTillUse).toHaveBeenCalledTimes(1);
    await working(f.el);
    expect(f.api.noteTillUse).toHaveBeenCalledTimes(1);
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  it.each([
    ["fails", () => Promise.reject(new Error("Till use refused"))],
    ["never answers", () => new Promise<void>(() => {})],
  ])("Not now opens the till when its till-use request %s", async (_, answer) => {
    const f = await clockApp();
    deferTillUse(f);
    f.api.noteTillUse.mockImplementationOnce(answer);
    const held = deferred<TillClockState>();
    f.api.getClockState.mockReturnValueOnce(held.promise);
    await signIn(f.el);
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(f.api.noteTillUse).toHaveBeenCalledTimes(1);
    expect(clockPage(f.el)).toBeNull();
  });

  it("offers Not now, which records nothing, when the login recorded the sign-in but the clock read asks to clock in", async () => {
    const f = await clockApp();
    await signIn(f.el);
    const link = await vi.waitFor(() => {
      const page = clockPage(f.el)!;
      expect((page as HTMLElement & { canAct: boolean }).canAct).toBe(true);
      return page.shadowRoot!.querySelector<HTMLElement>("[slot=link]")!;
    });
    expect([link.textContent?.trim(), link.hasAttribute("data-cancel")]).toEqual(["Not now", true]);
    expect(clockPage(f.el)!.shadowRoot!.querySelector("[data-skip-clock-in]")).toBeNull();
    await userEvent.click(link);
    await working(f.el);
    expect(f.api.noteTillUse).not.toHaveBeenCalled();
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  /** A sign-in that reaches the app with no login reply, as a reload's restore does. */
  async function signInWithoutLoginReply(f: ClockAppFixture) {
    const lock = f.el.shadowRoot!.querySelector("till-lock-screen")!;
    lock.dispatchEvent(
      new CustomEvent("logged-in", {
        detail: { personId: "p1", displayName: "Ana", permissions: [], locale: null },
        bubbles: true,
        composed: true,
      }),
    );
  }

  it("offers I'm not working, which records nothing, for a sign-in with no login reply", async () => {
    const f = await clockApp();
    await signInWithoutLoginReply(f);
    await userEvent.click(await skipButton(f.el));
    await working(f.el);
    expect(f.api.noteTillUse).not.toHaveBeenCalled();
    expect(f.api.login).not.toHaveBeenCalled();
  });

  it("records a sign-in with no login reply when Not now is pressed before the clock is read", async () => {
    const f = await clockApp();
    f.api.getClockState.mockReturnValueOnce(deferred<TillClockState>().promise);
    await signInWithoutLoginReply(f);
    const root = clockPage(f.el)!.shadowRoot!;
    await expect
      .poll(() => root.querySelector('[data-stage="waiting"]'), { timeout: 8000 })
      .toBeTruthy();
    expect(root.querySelector(`[role="status"][aria-label="${t("clock.reading")}"]`)).toBeTruthy();
    expect(root.querySelector("wt-placeholder")).toBeNull();
    expect(
      root.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[data-clock-in]")?.disabled,
    ).toBe(true);
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(f.api.noteTillUse).toHaveBeenCalledTimes(1);
  });

  it("records a held-back sign-in once when another device clocks the person in while the prompt is open", async () => {
    const stream = liveReadFixture();
    const f = await clockApp({ api: { readLiveEvents: stream.read } });
    deferTillUse(f);
    await signIn(f.el);
    await skipButton(f.el);
    f.setState(clockState("working", "elsewhere"));
    stream.event("ready");
    await vi.waitFor(() => expect(f.api.noteTillUse).toHaveBeenCalledTimes(1));
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(f.api.noteTillUse).toHaveBeenCalledTimes(1);
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  it("offers Not now, which records a held-back sign-in, once a background clock read fails", async () => {
    const stream = liveReadFixture();
    const f = await clockApp({ api: { readLiveEvents: stream.read } });
    deferTillUse(f);
    await signIn(f.el);
    await skipButton(f.el);
    f.api.getClockState.mockRejectedValueOnce(new Error("Clock read failed"));
    stream.event("ready");
    const link = await vi.waitFor(() => {
      const link = clockPage(f.el)!.shadowRoot!.querySelector<HTMLElement>("[slot=link]")!;
      expect(link.hasAttribute("data-cancel")).toBe(true);
      return link;
    });
    expect(clockPage(f.el)!.shadowRoot!.querySelector("[data-skip-clock-in]")).toBeNull();
    await userEvent.click(link);
    await working(f.el);
    expect(f.api.noteTillUse).toHaveBeenCalledTimes(1);
  });

  it("Not now on End break records no till use", async () => {
    const f = await clockApp({ state: clockState("on_break", "e1") });
    await signIn(f.el);
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot?.querySelector("[data-end-break]")).not.toBeNull(),
    );
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(f.api.noteTillUse).not.toHaveBeenCalled();
  });

  it("Clock in after a deferred sign-in records no till use", async () => {
    const f = await clockApp();
    deferTillUse(f);
    await signIn(f.el);
    await skipButton(f.el);
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    expect(f.api.noteTillUse).not.toHaveBeenCalled();
  });

  it.each([
    ["refuses it", { code: "server.internal", status: 500 }],
    ["loses its answer and the re-read still shows the person out", new TypeError("lost")],
  ])("offers I'm not working again for a held-back sign-in when the box %s", async (_, refusal) => {
    const f = await clockApp();
    deferTillUse(f);
    await signIn(f.el);
    await skipButton(f.el);
    f.api.clockIn.mockRejectedValueOnce(refusal);
    await pageButton(f.el, "[data-clock-in]");
    await vi.waitFor(() => expect(f.api.clockIn).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => {
      const page = clockPage(f.el) as HTMLElement & { busy: boolean; reading: boolean };
      expect([page.busy, page.reading]).toEqual([false, false]);
    });
    await skipButton(f.el);
    expect(clockPage(f.el)!.shadowRoot!.querySelector("[data-cancel]")).toBeNull();
    expect(f.api.noteTillUse).not.toHaveBeenCalled();
  });

  it("Not now records a held-back sign-in once when its Clock in's answer and the re-read are both lost", async () => {
    const f = await clockApp();
    deferTillUse(f);
    await signIn(f.el);
    await skipButton(f.el);
    f.api.clockIn.mockRejectedValueOnce(new TypeError("lost"));
    f.api.getClockState.mockRejectedValueOnce(new TypeError("lost"));
    await pageButton(f.el, "[data-clock-in]");
    await vi.waitFor(() =>
      expect(clockPage(f.el)!.shadowRoot!.querySelector("[data-cancel]")).not.toBeNull(),
    );
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(f.api.noteTillUse).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["recorded by the login", false],
    ["recorded through Not now before the clock was read", true],
  ])(
    "the device-zones Retry offers Not now, which records nothing more, for a sign-in %s",
    async (_, held) => {
      const f = await clockApp({
        api: { getDeviceZones: vi.fn().mockResolvedValue(deviceZonesFixture([], [])) },
      });
      if (held) {
        deferTillUse(f);
        f.api.getClockState.mockReturnValueOnce(deferred<TillClockState>().promise);
      }
      await signIn(f.el);
      await pageButton(f.el, "[data-cancel]");
      await working(f.el);
      const calls = held ? 1 : 0;
      expect(f.api.noteTillUse).toHaveBeenCalledTimes(calls);
      const retry = await vi.waitFor(() => {
        const button = f.el.shadowRoot!.querySelector<HTMLElement>("[data-reload-empty-zones]");
        expect(button).not.toBeNull();
        return button!;
      });
      await userEvent.click(retry);
      const link = await vi.waitFor(() => {
        const page = clockPage(f.el)!;
        expect((page as HTMLElement & { canAct: boolean }).canAct).toBe(true);
        return page.shadowRoot!.querySelector<HTMLElement>("[slot=link]")!;
      });
      expect([link.textContent?.trim(), link.hasAttribute("data-cancel")]).toEqual([
        "Not now",
        true,
      ]);
      await userEvent.click(link);
      await working(f.el);
      expect(f.api.noteTillUse).toHaveBeenCalledTimes(calls);
    },
  );

  it("keeps I'm not working through a background clock read, and pressing it records no till use", async () => {
    const stream = liveReadFixture();
    const f = await clockApp({ api: { readLiveEvents: stream.read } });
    deferTillUse(f);
    await signIn(f.el);
    await skipButton(f.el);
    const reread = deferred<TillClockState>();
    f.api.getClockState.mockReturnValueOnce(reread.promise);
    stream.event("ready");
    await vi.waitFor(() =>
      expect((clockPage(f.el) as HTMLElement & { reading: boolean }).reading).toBe(true),
    );
    const link = clockPage(f.el)!.shadowRoot!.querySelector<HTMLElement>("[slot=link]")!;
    expect([link.textContent?.trim(), link.hasAttribute("data-skip-clock-in")]).toEqual([
      "I'm not working",
      true,
    ]);
    await userEvent.click(link);
    await working(f.el);
    reread.resolve(clockState("out", "reread", "p1", true));
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-shell")!.clockState?.lastEntryId).toBe("reread"),
    );
    expect(f.api.noteTillUse).not.toHaveBeenCalled();
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  it("Clock in after a held-back sign-in records no till use when a later clock read is refused", async () => {
    const f = await clockApp();
    deferTillUse(f);
    await signIn(f.el);
    await skipButton(f.el);
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    const shell = f.el.shadowRoot!.querySelector("till-shell")!;
    await vi.waitFor(() => expect(shell.clockState?.state).toBe("working"));
    expect(shell.shadowRoot!.querySelector("[data-clock-action]")).not.toBeNull();
    f.api.getClockState.mockRejectedValueOnce({ code: "attendance.not_permitted", status: 403 });
    shell.dispatchEvent(new CustomEvent("retry-clock-read", { bubbles: true, composed: true }));
    await vi.waitFor(() =>
      expect(shell.shadowRoot!.querySelector("[data-clock-action]")).toBeNull(),
    );
    expect(f.api.noteTillUse).not.toHaveBeenCalled();
  });

  it("records the held-back till use when a profile change removes clocking in while the prompt is open", async () => {
    const stream = liveReadFixture();
    const menuState = vi.fn().mockResolvedValue({
      service: {
        open: true,
        zoneOpen: true,
        periodName: null,
        periodOccurrenceKey: null,
        keepOpen: null,
        closedZoneName: null,
      },
      menus: [],
      unavailable: { products: [], optionLabels: [] },
      liveFields: "lf",
      setupRevision: "no-clock",
    });
    const f = await clockApp({ api: { readLiveEvents: stream.read, menuState } });
    deferTillUse(f);
    await signIn(f.el);
    await skipButton(f.el);
    f.api.getTill.mockResolvedValue({ ...f.info, capabilities: [], setupRevision: "no-clock" });
    stream.event("ready");
    await vi.waitFor(() => expect(clockPage(f.el)).toBeNull());
    await working(f.el);
    expect(f.api.noteTillUse).toHaveBeenCalledTimes(1);
    expect(f.api.clockIn).not.toHaveBeenCalled();
  });

  const noInPrompt: [string, Parameters<typeof clockApp>[0], (f: ClockAppFixture) => void][] = [
    ["another device clocked the person in", { state: clockState("working", "e1") }, () => {}],
    ["they clocked out earlier today", { state: clockState("out", "e1", "p1", false) }, () => {}],
    [
      "the clock read is refused",
      {},
      (f) => f.api.getClockState.mockRejectedValueOnce({ code: "attendance.not_permitted" }),
    ],
    ["the profile does not offer clocking in", { action: false }, () => {}],
  ];

  it.each(noInPrompt)(
    "records the held-back till use when the sign-in shows no clock-in prompt because %s",
    async (_, options, arrange) => {
      const f = await clockApp(options);
      arrange(f);
      deferTillUse(f);
      await signIn(f.el);
      await working(f.el);
      await vi.waitFor(() => expect(f.api.noteTillUse).toHaveBeenCalledTimes(1));
      expect(clockPage(f.el)).toBeNull();
    },
  );

  it("records the held-back till use when the sign-in shows End break instead", async () => {
    const f = await clockApp({ state: clockState("on_break", "e1") });
    deferTillUse(f);
    await signIn(f.el);
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot?.querySelector("[data-end-break]")).not.toBeNull(),
    );
    expect(f.api.noteTillUse).toHaveBeenCalledTimes(1);
  });

  it.each(noInPrompt)(
    "records no till use when the login did not hold it back and %s",
    async (_, options, arrange) => {
      const f = await clockApp(options);
      arrange(f);
      await signIn(f.el);
      await working(f.el);
      expect(f.api.noteTillUse).not.toHaveBeenCalled();
    },
  );

  it("Clock in opens the chosen work destination without exposing it behind the page", async () => {
    history.replaceState(null, "", "/app/tabs/floor");
    const f = await clockApp();
    await signIn(f.el);
    await vi.waitFor(() => expect(clockPage(f.el)).not.toBeNull());
    expect(f.el.shadowRoot!.querySelector("till-shell")).toBeNull();
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    expect(
      f.el.shadowRoot!.querySelector("till-shell")!.getAttribute("activeScreen") ??
        (f.el.shadowRoot!.querySelector("till-shell") as unknown as { activeScreen: string })
          .activeScreen,
    ).toBe("floor");
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(f.api.getTablesState).toHaveBeenCalled());
  });

  it("Clock in works while the roster is pending", async () => {
    const f = await clockApp();
    const pending = deferred<MyShift[]>();
    f.api.listMyShifts.mockReturnValueOnce(pending.promise);
    await signIn(f.el);
    await vi.waitFor(() => expect(f.api.listMyShifts).toHaveBeenCalledTimes(1));
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    pending.resolve([]);
    expect(f.state().state).toBe("working");
  });

  it("ignores a late shift from the previous sign-in", async () => {
    const f = await clockApp();
    const pending = deferred<MyShift[]>();
    f.api.listMyShifts.mockReturnValueOnce(pending.promise);
    await signIn(f.el);
    await vi.waitFor(() => expect(f.api.listMyShifts).toHaveBeenCalledTimes(1));
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    await shellAction(f.el, ".logout");
    await vi.waitFor(() => expect(f.el.shadowRoot!.querySelector("till-lock-screen")).toBeTruthy());
    await signIn(f.el, "p2");
    await vi.waitFor(() => expect(f.api.listMyShifts).toHaveBeenCalledTimes(2));
    const next = clockPage(f.el)!;
    const now = Date.now();
    pending.resolve([
      {
        id: "earlier-operator",
        startsAt: new Date(now - 60_000).toISOString(),
        startsOffsetMinutes: 60,
        endsAt: new Date(now + 60_000).toISOString(),
        endsOffsetMinutes: 60,
        description: "Previous shift",
        rosterVersionId: "published",
        plannedMinutes: 2,
      },
    ]);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(clockPage(f.el)).toBe(next);
    expect(next.shadowRoot!.textContent).not.toContain("Previous shift");
    expect(next.shadowRoot!.querySelector("[data-rota]")).toBeNull();
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    expect(f.state().personId).toBe("p2");
  });

  it.each([clockState("working", "in"), clockState("out", "out", "p1", false)])(
    "already working or a completed shift today skips the page (%j)",
    async (state) => {
      const f = await clockApp({ state });
      await signIn(f.el);
      await working(f.el);
      expect(clockPage(f.el)).toBeNull();
      const shell = f.el.shadowRoot!.querySelector("till-shell")!;
      expect(
        shell.shadowRoot!.querySelector(
          `[data-clock-action="${state.state === "out" ? "in" : "break-start"}"]`,
        ),
      ).not.toBeNull();
    },
  );

  it("Log out keeps the record open", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, ".logout");
    expect(f.api.clockOut).not.toHaveBeenCalled();
    expect(f.state().state).toBe("working");
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
  });

  it.each([false, true])(
    "resumes work after End break is confirmed (lost reply=%s)",
    async (lostReply) => {
      const f = await clockApp({ state: clockState("on_break", "break") });
      if (lostReply) {
        f.api.endBreak.mockImplementationOnce(async () => {
          f.setState(clockState("working", "saved"));
          throw new TypeError("lost response");
        });
      }
      await signIn(f.el);
      await vi.waitFor(() =>
        expect(clockPage(f.el)?.shadowRoot?.querySelector("[data-end-break]")).toBeTruthy(),
      );
      expect(f.el.shadowRoot!.querySelector("till-shell")).toBeNull();
      await pageButton(f.el, "[data-end-break]");
      await working(f.el);
      expect(f.api.endBreak).toHaveBeenCalledExactlyOnceWith("break", {
        signal: expect.any(AbortSignal),
      });
      expect(f.state().state).toBe("working");
    },
  );

  it("resumes work when Retry reads that the break already ended", async () => {
    const f = await clockApp({ state: clockState("on_break", "break") });
    f.api.endBreak.mockRejectedValueOnce({ code: "attendance.state_changed" });
    await signIn(f.el);
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot?.querySelector("[data-end-break]")).toBeTruthy(),
    );
    await pageButton(f.el, "[data-end-break]");
    await vi.waitFor(() =>
      expect(
        clockPage(f.el)?.shadowRoot?.querySelector("[data-check-clock-response]"),
      ).toBeTruthy(),
    );
    f.setState(clockState("working", "ended-elsewhere"));
    await pageButton(f.el, "[data-check-clock-response]");
    await working(f.el);
    expect(f.api.endBreak).toHaveBeenCalledTimes(1);
  });

  it.each(["working", "out"] as const)(
    "offers the existing Clock out confirmation from Drawer closed only for an active shift (%s)",
    async (clock) => {
      const count = {
        id: "count",
        personId: "p1",
        recordedAt: "2026-11-21T20:00:00.000Z",
        counted: "50.00",
        expected: "50.00",
        difference: "0.00",
        cashMovedWhileCounting: false,
        throughSequence: 7,
      };
      const f = await clockApp({
        state: clockState(clock, clock === "working" ? "shift" : null),
        api: {
          getDeviceEquipment: vi
            .fn()
            .mockResolvedValue({ roles: [], drawerPrinterId: "bar", opensDrawer: false }),
          readDrawerClose: vi.fn().mockResolvedValue({
            printerId: "bar",
            state: "counted",
            openingCash: "20.00",
            first: count,
            recount: null,
            available: "50.00",
            confirmSequence: 8,
          }),
          finishDrawerClose: vi.fn().mockResolvedValue({
            printerId: "bar",
            state: "finished",
            id: "close",
            firstCountId: count.id,
            personId: count.personId,
            recordedAt: count.recordedAt,
            throughSequence: 8,
            difference: "0.00",
            amountLeft: "20.00",
            bankWithdrawal: "30.00",
            slip: "unavailable",
          }),
        },
      });
      await signIn(f.el);
      if (clock === "out") await pageButton(f.el, "[data-cancel]");
      await working(f.el);
      const menu = await openTillMore(f.el.shadowRoot!.querySelector("till-shell")!, "bills");
      const drawerAction = await vi.waitFor(() => {
        const row = menu.querySelector<HTMLElement>(".drawer-close");
        expect(row).toBeTruthy();
        return row!;
      });
      await userEvent.click(drawerAction);
      const close = f.el.shadowRoot!.querySelector("till-drawer-close")!;
      const action = (name: string) =>
        close.shadowRoot?.querySelector<HTMLElement>(`[data-drawer-action="${name}"]`);
      await vi.waitFor(() => expect(action("finish")).toBeTruthy());
      await userEvent.click(page.elementLocator(action("finish")!));
      await vi.waitFor(() => expect(close.shadowRoot?.textContent).toContain("Drawer closed"));
      if (clock === "out") {
        expect(action("clock-out")).toBeNull();
        expect(action("back")).toBeTruthy();
        return;
      }
      expect(action("clock-out")).toBeTruthy();
      await userEvent.click(page.elementLocator(action("clock-out")!));
      const confirm = await clockOutButton(f.el, "[data-confirm-clock-out]");
      expect(f.el.shadowRoot!.querySelector("till-drawer-close")).toBeNull();
      expect(f.api.clockOut).not.toHaveBeenCalled();
      await userEvent.click(confirm);
      expect(f.api.clockOut).toHaveBeenCalledExactlyOnceWith("shift", {
        signal: expect.any(AbortSignal),
      });
    },
  );

  it("ends a break before Clock out from More and locks even when server logout fails", async () => {
    const f = await clockApp({ state: clockState("on_break", "break") });
    f.api.logout.mockRejectedValue(new TypeError("offline"));
    await signIn(f.el);
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot?.querySelector("[data-end-break]")).toBeTruthy(),
    );
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    expect(f.api.endBreak).not.toHaveBeenCalled();
    const shell = f.el.shadowRoot!.querySelector("till-shell")!;
    const menu = await openTillMore(shell);
    expect(menu.querySelector('[data-clock-action="out"]')).toBeNull();
    await userEvent.click(menu.querySelector<HTMLElement>('[data-clock-action="break-end"]')!);
    expect(f.api.endBreak).toHaveBeenCalledExactlyOnceWith("break", {
      signal: expect.any(AbortSignal),
    });
    const workingMenu = await openTillMore(shell);
    const clockOut = await vi.waitFor(() => {
      const button = workingMenu.querySelector<HTMLElement>('[data-clock-action="out"]');
      expect(button).not.toBeNull();
      return button!;
    });
    await userEvent.click(clockOut);
    await userEvent.click(await clockOutButton(f.el, "[data-confirm-clock-out]"));
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
    expect(f.api.clockOut).toHaveBeenCalledWith("entry-1", { signal: expect.any(AbortSignal) });
    expect(f.el.shadowRoot!.querySelector("[data-clocked-out]")!.textContent).toContain(
      t("clock.recorded_out"),
    );
    expect(f.el.shadowRoot!.querySelector("till-shell")).toBeNull();
  });

  it("saved Clock out with hanging logout stays locked; a new operator clears the notice", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    const logout = deferred<void>();
    f.api.logout.mockReturnValueOnce(logout.promise);
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="out"]');
    await userEvent.click(await clockOutButton(f.el, "[data-confirm-clock-out]"));
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
    f.api.login.mockImplementationOnce(async (personId) => {
      f.setState(clockState("out", null, personId));
      return { personId, permissions: [], locale: "es-ES" };
    });
    await signIn(f.el, "p2");
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    logout.resolve();
    await Promise.resolve();
    await f.el.updateComplete;
    expect(f.el.shadowRoot!.querySelector("[data-clocked-out]")).toBeNull();
    const menu = await openTillMore(f.el.shadowRoot!.querySelector("till-shell")!);
    expect(menu.querySelector(".floor-operator-name")!.textContent).toContain("Luis");
    expect(currentLocale()).toBe("es-ES");
  });

  it("a late Clock out never logs out the next operator", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    const old = deferred<TillClockState>();
    f.api.clockOut.mockReturnValueOnce(old.promise);
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="out"]');
    await userEvent.click(await clockOutButton(f.el, "[data-confirm-clock-out]"));
    await shellAction(f.el, ".logout");
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
    await signIn(f.el, "p2");
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    old.resolve(clockState("out", "late"));
    await Promise.resolve();
    await f.el.updateComplete;
    expect(f.el.shadowRoot!.querySelector("till-lock-screen")).toBeNull();
    expect(f.api.logout).toHaveBeenCalledTimes(1);
  });

  it("Cancel clears a held first read so its late answer and polling never reopen the page", async () => {
    const f = await clockApp();
    const held = deferred<TillClockState>();
    f.api.getClockState.mockReturnValueOnce(held.promise);
    await signIn(f.el);
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    held.resolve(clockState());
    await Promise.resolve();
    await f.el.updateComplete;
    expect(clockPage(f.el)).toBeNull();
  });

  it.each([false, true])(
    "disabled module or profile makes no clock request (module disabled=%s)",
    async (moduleOff) => {
      const f = await clockApp({ enabled: !moduleOff, action: moduleOff });
      await signIn(f.el);
      await working(f.el);
      expect(clockPage(f.el)).toBeNull();
      expect(f.api.getClockState).not.toHaveBeenCalled();
    },
  );

  it("a lost Clock in response continues from the initial page only after its read confirms", async () => {
    const f = await clockApp();
    f.api.clockIn.mockImplementationOnce(async () => {
      f.setState(clockState("working", "saved"));
      throw new TypeError("lost response");
    });
    await signIn(f.el);
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledTimes(1);
    expect(f.api.getClockState).toHaveBeenCalledTimes(2);
    expect(clockPage(f.el)).toBeNull();
  });

  it("reads the shift day and lets the worker dismiss Clock out without writing", async () => {
    const shiftStart = { eventAt: "2026-10-13T23:30:00.000Z", offsetMinutes: 120 };
    const f = await clockApp({ state: { ...clockState("working", "in"), shiftStart } });
    const held = deferred<Awaited<ReturnType<typeof f.api.getAttendanceDay>>>();
    f.api.getAttendanceDay.mockReturnValueOnce(held.promise);
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="out"]');
    const stay = await clockOutButton(f.el, "[data-stay-clocked-in]");
    await vi.waitFor(() =>
      expect(stay.shadowRoot!.activeElement).toBe(stay.shadowRoot!.querySelector("button")),
    );
    expect(f.api.getAttendanceDay).toHaveBeenCalledWith("2026-10-14", {
      signal: expect.any(AbortSignal),
    });
    const signal = f.api.getAttendanceDay.mock.calls[0]![1]!.signal!;
    await userEvent.click(stay);
    await vi.waitFor(() => expect(clockOutSheet(f.el)).toBeNull());
    expect(signal.aborted).toBe(true);
    held.resolve(await f.api.getAttendanceDay("2026-10-14"));
    await held.promise;
    expect(clockOutSheet(f.el)).toBeNull();
    expect(f.api.clockOut).not.toHaveBeenCalled();
    expect(f.api.logout).not.toHaveBeenCalled();
  });

  it("closes Clock out at once on Escape, without writing, and it slides away", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    f.el.style.setProperty("--wt-duration-move", "9s");
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="out"]');
    const stay = await clockOutButton(f.el, "[data-stay-clocked-in]");
    await vi.waitFor(() =>
      expect(stay.shadowRoot!.activeElement).toBe(stay.shadowRoot!.querySelector("button")),
    );
    const sheet = clockOutSheet(f.el)!;
    await endSlideOf(sheet);
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(sheet.inert || !sheet.isConnected).toBe(true));
    await expectSlidesAway(sheet);
    expect(clockOutSheet(f.el)).toBeNull();
    expect(f.api.clockOut).not.toHaveBeenCalled();
  });

  it.each(["light", "dark"] as const)(
    "opens a bottom-docked accessible Clock out sheet in %s",
    async (theme) => {
      const { innerWidth: width, innerHeight: height } = window;
      await page.viewport(390, 844);
      try {
        const f = await clockApp({ state: clockState("working", "in"), theme });
        await signIn(f.el);
        await working(f.el);
        await shellAction(f.el, '[data-clock-action="out"]');
        const confirm = await clockOutButton(f.el, "[data-confirm-clock-out]");
        expect(confirm.getAttribute("variant")).toBe("primary");
        const panel = clockOutSheet(f.el)!.shadowRoot!.querySelector("wt-full-screen-panel")!;
        const footer = panel.querySelector("wt-foot-button-bar")!;
        await footer.updateComplete;
        const footerStyle = getComputedStyle(footer.shadowRoot!.querySelector("footer")!);
        expect.soft(getComputedStyle(panel).backgroundColor).toBe(footerStyle.backgroundColor);
        expect.soft(footerStyle.borderBlockStartWidth).toBe("0px");
        expect(getComputedStyle(confirm.shadowRoot!.querySelector("button")!).fontSize).toBe(
          "16px",
        );
        const dialog = clockOutSheet(f.el)!
          .shadowRoot!.querySelector("wt-dialog")!
          .shadowRoot!.querySelector("dialog")!;
        const frost = getComputedStyle(dialog, "::backdrop");
        expect([frost.backdropFilter, frost.paddingInline]).toEqual(["blur(4px)", "0px"]);
        await vi.waitFor(() => {
          const rect = panel.getBoundingClientRect();
          expect([rect.left, rect.right, rect.bottom]).toEqual([0, 390, 844]);
          expect(rect.height).toBeGreaterThan(150);
          expect(rect.height).toBeLessThan(422);
        });
        await expectNoA11yViolations(f.host);
      } finally {
        await page.viewport(width, height);
      }
    },
  );

  it.each([
    ["2026-10-14T09:00:00.000Z", "2026-10-14T15:00:00.000Z", "11:00–17:00"],
    ["2026-10-14T20:00:00.000Z", "2026-10-15T00:00:00.000Z", "22:00–02:00 (+1)"],
  ])("shows a compact clock-out preview for %s", async (eventAt, now, range) => {
    vi.setSystemTime(new Date(now));
    try {
      const shiftStart = { eventAt, offsetMinutes: 120 };
      const f = await clockApp({ state: { ...clockState("working", "in"), shiftStart } });
      const day = await f.api.getAttendanceDay("2026-10-14");
      day.clockOutPreviewEntries = [
        attendanceEntry({
          ...shiftStart,
          entryId: "in",
          entryKind: "in",
          recordedAt: eventAt,
          personId: "p1",
          extension: null,
        }),
      ];
      const held = deferred<typeof day>();
      f.api.getAttendanceDay.mockReturnValueOnce(held.promise);
      await signIn(f.el);
      await working(f.el);
      await shellAction(f.el, '[data-clock-action="out"]');
      const root = clockOutSheet(f.el)!.shadowRoot!;
      await vi.waitFor(() => expect(root.querySelector("wt-placeholder")).not.toBeNull());
      const height = () => root.querySelector("section")!.offsetHeight;
      const loading = height();
      held.resolve(day);
      await vi.waitFor(() =>
        expect(clockOutSheet(f.el)?.shadowRoot?.querySelector("dd")?.textContent?.trim()).toBe(
          range,
        ),
      );
      expect(height()).toBe(loading);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refreshes an open summary when a live entry arrives and confirms against that entry", async () => {
    const stream = liveReadFixture();
    const shiftStart = { eventAt: "2026-10-14T09:00:00.000Z", offsetMinutes: 120 };
    const f = await clockApp({
      state: { ...clockState("working", "in"), shiftStart },
      api: { readLiveEvents: stream.read },
    });
    const held = deferred<Awaited<ReturnType<typeof f.api.getAttendanceDay>>>();
    f.api.getAttendanceDay.mockReturnValueOnce(held.promise);
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="out"]');
    const confirm = await clockOutButton(f.el, "[data-confirm-clock-out]");
    await vi.waitFor(() => expect(f.api.getAttendanceDay).toHaveBeenCalledTimes(1));
    await vi.waitFor(() =>
      expect(
        clockOutSheet(f.el)?.shadowRoot?.querySelector(
          `[role="status"][aria-label="${t("clock.reading")}"] wt-placeholder`,
        ),
      ).toBeTruthy(),
    );
    const old = f.api.getAttendanceDay.mock.calls[0]![1]!.signal!;
    f.setState({ ...f.state(), lastEntryId: "another-till" });
    stream.event("ready");
    stream.event("change", '[{"type":"time_entries"}]');
    await vi.waitFor(() => expect(f.api.getAttendanceDay).toHaveBeenCalledTimes(2));
    expect(old.aborted).toBe(true);
    expect(f.api.clockOut).not.toHaveBeenCalled();
    await userEvent.click(confirm);
    expect(f.api.clockOut).toHaveBeenCalledExactlyOnceWith("another-till", {
      signal: expect.any(AbortSignal),
    });
    await vi.waitFor(() => expect(f.api.logout).toHaveBeenCalledOnce());
  });

  it("keeps the summary closed when another till clocks the worker out and back in", async () => {
    const stream = liveReadFixture();
    const f = await clockApp({
      state: clockState("working", "in"),
      api: { readLiveEvents: stream.read },
    });
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="out"]');
    await clockOutButton(f.el, "[data-confirm-clock-out]");
    stream.event("ready");
    const shell = f.el.shadowRoot!.querySelector("till-shell")!;
    f.setState(clockState("out", "other-out"));
    stream.event("change", '[{"type":"time_entries"}]');
    await vi.waitFor(() => expect(shell.clockState?.lastEntryId).toBe("other-out"));
    expect(clockOutSheet(f.el)).toBeNull();
    f.setState(clockState("working", "other-in"));
    stream.event("change", '[{"type":"time_entries"}]');
    await vi.waitFor(() => expect(shell.clockState?.lastEntryId).toBe("other-in"));
    expect(clockOutSheet(f.el)).toBeNull();
  });

  it("a lost Clock out response still finishes logout", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    f.api.clockOut.mockImplementationOnce(async () => {
      f.setState(clockState("out", "saved"));
      throw new TypeError("lost response");
    });
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="out"]');
    await userEvent.click(await clockOutButton(f.el, "[data-confirm-clock-out]"));
    await vi.waitFor(() => expect(f.api.logout).toHaveBeenCalledTimes(1));
    expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull();
    expect(f.api.clockOut).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])("clocks out after a failed retry (offline=%s)", async (offline) => {
    const shiftStart = { eventAt: "2026-10-14T09:00:00.000Z", offsetMinutes: 120 };
    const f = await clockApp({ state: { ...clockState("working", "in"), shiftStart } });
    f.api.getAttendanceDay
      .mockRejectedValueOnce(new TypeError("read lost"))
      .mockRejectedValueOnce(offline ? new TypeError("offline") : new Error("read refused"));
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="out"]');
    const retry = await clockOutButton(f.el, "[data-first-read-retry]");
    const panel = retry.closest('[data-stage="unreachable"]')!.getBoundingClientRect();
    const root = clockOutSheet(f.el)!.shadowRoot!;
    const heading = root.querySelector("h2")!.getBoundingClientRect();
    expect(panel.top - heading.bottom).toBeGreaterThanOrEqual(12);
    await userEvent.click(retry);
    await vi.waitFor(() => expect(f.api.getAttendanceDay).toHaveBeenCalledTimes(2));
    await clockOutButton(f.el, "[data-first-read-retry]");
    const failed = "Your day’s summary could not be loaded.";
    expect(root.textContent).toContain(offline ? t("server.none_answering") : failed);
    expect((await clockOutButton(f.el, "[data-stay-clocked-in]")).hasAttribute("disabled")).toBe(
      false,
    );
    await userEvent.click(await clockOutButton(f.el, "[data-confirm-clock-out]"));
    await vi.waitFor(() => expect(f.api.logout).toHaveBeenCalledOnce());
    expect(f.api.clockOut).toHaveBeenCalledOnce();
  });

  it.each(["in", "out"] as const)(
    "first reconciliation read fails then Retry read completes %s",
    async (action) => {
      const f = await clockApp({
        state: action === "in" ? clockState() : clockState("working", "in"),
      });
      f.api.getClockState
        .mockResolvedValueOnce(f.state())
        .mockRejectedValueOnce(new TypeError("read lost"));
      const method = action === "in" ? f.api.clockIn : f.api.clockOut;
      method.mockImplementationOnce(async () => {
        f.setState(clockState(action === "in" ? "working" : "out", "saved"));
        throw new TypeError("write lost");
      });
      await signIn(f.el);
      if (action === "in") {
        await pageButton(f.el, "[data-clock-in]");
        await vi.waitFor(() =>
          expect(
            clockPage(f.el)!.shadowRoot!.querySelector("[data-check-clock-response]"),
          ).not.toBeNull(),
        );
        await pageButton(f.el, "[data-check-clock-response]");
        await working(f.el);
      } else {
        await working(f.el);
        await shellAction(f.el, '[data-clock-action="out"]');
        await userEvent.click(await clockOutButton(f.el, "[data-confirm-clock-out]"));
        await vi.waitFor(() =>
          expect(
            f.el
              .shadowRoot!.querySelector("till-shell")!
              .shadowRoot!.querySelector("[data-clock-retry]"),
          ).not.toBeNull(),
        );
        await shellAction(f.el, "[data-clock-retry]");
        await vi.waitFor(() =>
          expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
        );
      }
      expect(method).toHaveBeenCalledTimes(1);
    },
  );

  it("Cancel clears lost Clock in continuation intent", async () => {
    const f = await clockApp();
    const recovery = deferred<TillClockState>();
    f.api.getClockState.mockResolvedValueOnce(clockState()).mockReturnValueOnce(recovery.promise);
    f.api.clockIn.mockRejectedValueOnce(new TypeError("lost"));
    await signIn(f.el);
    await pageButton(f.el, "[data-clock-in]");
    await vi.waitFor(() => expect(f.api.getClockState).toHaveBeenCalledTimes(2));
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    recovery.resolve(clockState("working", "saved"));
    await Promise.resolve();
    await f.el.updateComplete;
    expect(clockPage(f.el)).toBeNull();
    expect(f.api.logout).not.toHaveBeenCalled();
  });

  it("an unconfirmed read cannot complete a future unrelated transition", async () => {
    const f = await clockApp();
    f.api.clockIn.mockRejectedValueOnce(new TypeError("lost"));
    await signIn(f.el);
    await pageButton(f.el, "[data-clock-in]");
    await vi.waitFor(() => expect(f.api.getClockState).toHaveBeenCalledTimes(2));
    expect(clockPage(f.el)).not.toBeNull();
    f.setState(clockState("working", "future"));
    await pageButton(f.el, "[data-clock-in]");
    await working(f.el);
    expect(f.api.clockIn).toHaveBeenCalledTimes(2);
  });

  it("server switches invalidate a clock read before the new sign-in", async () => {
    const router = new ServerRouter({
      origin: "https://one.test",
      fetchImpl: vi.fn().mockResolvedValue(new Response('{"acceptingSales":true,"term":1}')),
      storage: { getItem: () => null, setItem: () => {} },
    });
    const f = await clockApp({ props: { router } });
    const old = deferred<TillClockState>();
    f.api.getClockState.mockReturnValueOnce(old.promise);
    await signIn(f.el);
    await vi.waitFor(() => expect(clockPage(f.el)).not.toBeNull());
    expect(f.el.shadowRoot!.querySelector("workforce-attendance-questions")).toBeNull();
    router.dispatchEvent(new CustomEvent("server-changed", { detail: { from: "one", to: "two" } }));
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
    old.resolve(clockState("working", "old"));
    await Promise.resolve();
    await f.el.updateComplete;
    expect(clockPage(f.el)).toBeNull();
    expect(f.api.clockIn).not.toHaveBeenCalled();
    router.stop();
  });

  it("old person reads never paint the next person's dot", async () => {
    const f = await clockApp();
    const old = deferred<TillClockState>();
    f.api.getClockState.mockReturnValueOnce(old.promise);
    await signIn(f.el);
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    await shellAction(f.el, ".logout");
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
    );
    f.setState(clockState("on_break", "luis-break", "p2"));
    await signIn(f.el, "p2");
    await vi.waitFor(() =>
      expect(clockPage(f.el)?.shadowRoot?.querySelector("[data-end-break]")).toBeTruthy(),
    );
    await pageButton(f.el, "[data-cancel]");
    await working(f.el);
    old.resolve(clockState("working", "ana-in"));
    await Promise.resolve();
    await f.el.updateComplete;
    const menu = await openTillMore(f.el.shadowRoot!.querySelector("till-shell")!);
    expect(menu.querySelector(".floor-operator-name")!.textContent).toContain("Luis");
    expect(menu.querySelector('[data-clock-action="break-end"]')).not.toBeNull();
    expect(menu.querySelector('[data-clock-action="break-start"]')).toBeNull();
  });

  it("a profile change invalidates Clock out before the replacement profile finishes loading", async () => {
    const f = await clockApp({ state: clockState("working", "in") });
    const old = deferred<TillClockState>();
    const profile = deferred<import("./api/device-session-api.js").TillInfo>();
    f.api.clockOut.mockReturnValueOnce(old.promise);
    await signIn(f.el);
    await working(f.el);
    await shellAction(f.el, '[data-clock-action="out"]');
    await userEvent.click(await clockOutButton(f.el, "[data-confirm-clock-out]"));
    f.api.getTill.mockReturnValueOnce(profile.promise);
    const menu = await openTillMore(f.el.shadowRoot!.querySelector("till-shell")!, "phone");
    await userEvent.click(menu.querySelector<HTMLElement>(".profile")!);
    const chooser = f.el.shadowRoot!.querySelector("till-profile-dialog")!;
    chooser.dispatchEvent(
      new CustomEvent("profile-switch", {
        detail: { profileId: "other" },
        bubbles: true,
        composed: true,
      }),
    );
    await vi.waitFor(() => expect(f.api.getTill).toHaveBeenCalledTimes(2));
    old.resolve(clockState("out", "old-out"));
    await Promise.resolve();
    await f.el.updateComplete;
    expect(f.api.logout).not.toHaveBeenCalled();
    profile.resolve({ ...f.info, capabilities: [] });
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-profile-dialog")).toBeNull(),
    );
    expect(f.el.shadowRoot!.querySelector("till-lock-screen")).toBeNull();
    expect(f.api.getClockState).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ code: "storage.disk_full", status: 507 }, codeMessage("storage.disk_full")],
    [{ code: "server.internal", status: 500 }, codeMessage("server.internal")],
    [{ status: 500 }, t("clock.write_error")],
  ])(
    "a Clock in refused %o shows that refusal's sentence on the clock page",
    async (refused, shown) => {
      const f = await clockApp();
      f.api.clockIn.mockRejectedValueOnce(refused);
      await signIn(f.el);
      await pageButton(f.el, "[data-clock-in]");
      await vi.waitFor(() =>
        expect(
          clockPage(f.el)!
            .shadowRoot!.querySelector(
              'wt-foot-button-bar > .form-message[slot="message"][role="alert"]',
            )
            ?.textContent?.trim(),
        ).toBe(shown),
      );
    },
  );
});

it("the signed-in clock follows live time entries on the device connection", async () => {
  const stream = liveReadFixture();
  const f = await clockApp({ api: { readLiveEvents: stream.read } });
  await signIn(f.el);
  await vi.waitFor(() => expect(clockPage(f.el)).not.toBeNull());
  const reads = f.api.getClockState.mock.calls.length;
  stream.event("ready");
  await vi.waitFor(() => expect(f.api.getClockState.mock.calls.length).toBeGreaterThan(reads));
  await vi.waitFor(() =>
    expect((clockPage(f.el) as HTMLElement & { reading: boolean }).reading).toBe(false),
  );
  f.setState(clockState("working", "other-till"));
  stream.event("change", '[{"type":"time_entries"}]');
  await vi.waitFor(() =>
    expect((clockPage(f.el) as HTMLElement & { canAct: boolean }).canAct).toBe(false),
  );
  await vi.waitFor(() =>
    expect(
      clockPage(f.el)!.shadowRoot!.querySelector("[data-clock-in]")!.hasAttribute("disabled"),
    ).toBe(true),
  );
  expect(stream.reads.at(-1)!.types).toContain("time_entries");
});
