import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clockApp, clockPage, signIn as keyInPin } from "../test/clock-app.js";
import { liveReadFixture } from "../test/live-connection.js";
import { loadedAs } from "../test/page-load.js";
import {
  emit,
  fakeSessionActivity,
  flush,
  lock,
  mountApp,
  openMore,
  resetDraftServer,
  shell,
  stubApi,
  till,
  toCounter,
} from "../test/till-app-fixture.js";
import { userEvent } from "vitest/browser";
import type { SessionPerson } from "./api/client.js";
import { ServerRouter } from "./api/server-router.js";
import { TillLockScreen } from "./screens/till-lock-screen.js";
import * as pageSignIn from "./state/page-sign-in.js";
import type { TillApp } from "./till-app.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";

const ANA = { personId: "p1", displayName: "Ana" };
const answer = { ...ANA, permissions: [], locale: null };

/** Counts every render of any lock screen, from the app's first render on. */
function watchLockScreens() {
  return vi.spyOn(TillLockScreen.prototype, "render");
}

/** The person the client would name on a request sent now. */
function personSource() {
  let source: () => SessionPerson | null = () => null;
  let refused: (person: SessionPerson) => void = () => {};
  return {
    namePersonFrom: (from: typeof source, onRefused: typeof refused) => {
      source = from;
      refused = onRefused;
    },
    now: () => source()?.personId ?? null,
    refuse: () => refused(source()!),
  };
}

/** Boot has finished: the lock screen has read the staff, or someone is signed in. */
async function settled(el: TillApp) {
  await vi.waitFor(() => expect((el as unknown as { booting: boolean }).booting).toBe(false));
  await flush(el);
}

beforeEach(() => {
  resetDraftServer();
  loadedAs("reload");
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanupWidgets();
});

it("offers the serving box's Dashboard after resuming an enrolled operator", async () => {
  pageSignIn.save({ ...ANA, idleBy: null });
  const serving = "https://serving.example.test";
  const router = new ServerRouter({
    origin: location.origin,
    fetchImpl: async (url) => {
      if (url === `${serving}/api/node`)
        return Response.json({ acceptingSales: true, term: 2, standing: "serving-primary" });
      throw new TypeError("Failed to fetch");
    },
  });
  router.setServers([{ url: serving }]);
  await router.probeNow();
  expect(router.current).toBe(serving);
  const api = stubApi({
    resume: vi.fn().mockResolvedValue({ ...answer, dashboardEnrolled: true }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, router });
  await vi.waitFor(() => expect(shell(el)).not.toBeNull());
  await settled(el);

  const menu = await openMore(el);
  expect(menu.querySelector("a[target=_blank]")?.getAttribute("href")).toBe(
    "https://serving.example.test/",
  );
});

it("offers Dashboard after PIN sign-in and omits it for the next PIN-only operator", async () => {
  const login = vi
    .fn()
    .mockResolvedValueOnce({
      personId: "p1",
      permissions: [],
      locale: "en",
      dashboardEnrolled: true,
    })
    .mockResolvedValueOnce({ personId: "p2", permissions: [], locale: "en" });
  const listStaff = vi.fn().mockResolvedValue([ANA, { personId: "p2", displayName: "Ben" }]);
  const { el } = await mountApp({ login, listStaff });
  await settled(el);
  await keyInPin(el);
  await vi.waitFor(() => expect(shell(el)).not.toBeNull());
  expect((await openMore(el)).querySelector("a[target=_blank]")?.getAttribute("href")).toBe(
    `${location.origin}/`,
  );

  await userEvent.keyboard("{Escape}");
  emit(shell(el)!, "logout");
  await vi.waitFor(() => expect(lock(el)).not.toBeNull());
  await keyInPin(el, "p2");
  await vi.waitFor(() => expect(shell(el)).not.toBeNull());
  expect((await openMore(el)).querySelector("a[target=_blank]")).toBeNull();
});

describe("a reload keeps the person signed in", () => {
  it("signs the noted person back in, drawing no staff list or keypad at any point", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    const lockScreens = watchLockScreens();
    const resume = vi.fn().mockResolvedValue(answer);
    const listStaff = vi.fn().mockResolvedValue([ANA]);
    const { el } = await mountApp({ resume, listStaff });

    await vi.waitFor(() => expect(shell(el)).not.toBeNull());
    await settled(el);
    expect(resume).toHaveBeenCalledExactlyOnceWith("p1");
    // The lock screen's roster read; the signed-in till reads `{ everyone: true }` for itself.
    expect(listStaff.mock.calls.filter(([options]) => options === undefined)).toEqual([]);
    expect(lockScreens).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector("till-shell")).not.toBeNull();
    expect(lock(el)).toBeNull();
  });

  it("draws the sign-in loading view, not the lock screen, while the box is asked", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    let answerResume!: (value: typeof answer) => void;
    const resume = vi.fn(() => new Promise((resolve) => (answerResume = resolve)));
    const { el } = await mountApp({ resume });

    expect(lock(el)).toBeNull();
    await vi.waitFor(() => expect(resume).toHaveBeenCalled());
    expect(lock(el)).toBeNull();
    expect(shell(el)).not.toBeNull();
    answerResume(answer);
    await settled(el);
    expect(lock(el)).toBeNull();
  });

  it("asks the box alongside the device read, and signs in only once that read answers", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    let answerIdentity!: (value: unknown) => void;
    const getDeviceIdentity = vi.fn(() => new Promise((resolve) => (answerIdentity = resolve)));
    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({ resume, getDeviceIdentity });

    await vi.waitFor(() => expect(resume).toHaveBeenCalledExactlyOnceWith("p1"));
    expect(getDeviceIdentity).toHaveBeenCalledOnce();
    await flush(el);
    expect((el as unknown as { operatorName: string }).operatorName).toBe("");
    answerIdentity({ deviceId: "till-dev", name: "Till 1", formFactor: "pos", kitchenScreens: [] });
    await vi.waitFor(() =>
      expect((el as unknown as { operatorName: string }).operatorName).toBe("Ana"),
    );
    await settled(el);
    expect(resume).toHaveBeenCalledOnce();
    expect(lock(el)).toBeNull();
  });

  it("with no note shows the lock screen and never asks the box", async () => {
    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({ resume });

    await settled(el);
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    expect(resume).not.toHaveBeenCalled();
  });

  it.each(["navigate", "back_forward"] as const)(
    "a page the browser loaded as %s, not as a reload, shows the lock screen, asks the box nothing and forgets the note",
    async (type) => {
      loadedAs(type);
      pageSignIn.save({ ...ANA, idleBy: null });
      const resume = vi.fn().mockResolvedValue(answer);
      const logout = vi.fn().mockResolvedValue(undefined);
      const { el } = await mountApp({ resume, logout });

      await vi.waitFor(() => expect(lock(el)).not.toBeNull());
      await settled(el);
      expect(resume).not.toHaveBeenCalled();
      expect(logout).not.toHaveBeenCalled();
      expect(pageSignIn.read()).toBeUndefined();
      expect(shell(el)).toBeNull();
    },
  );

  it.each([
    [401, "session.required"],
    [409, "session.person_not_signed_in"],
  ])("a box refusing %i %s shows the lock screen and forgets the note", async (status, code) => {
    pageSignIn.save({ ...ANA, idleBy: null });
    const person = personSource();
    const resume = vi.fn().mockRejectedValue({ status, code });
    const { el } = await mountApp({ resume, namePersonFrom: person.namePersonFrom });

    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    await settled(el);
    expect(resume).toHaveBeenCalledExactlyOnceWith("p1");
    expect(pageSignIn.read()).toBeUndefined();
    expect(shell(el)).toBeNull();
    expect(person.now()).toBeNull();
  });

  it.each([
    ["no answer", new TypeError("Failed to fetch")],
    ["a server failure", { status: 503, code: "server.unavailable" }],
  ])("%s shows the lock screen and keeps the note for the next reload", async (_, error) => {
    pageSignIn.save({ ...ANA, idleBy: null });
    const resume = vi.fn().mockRejectedValue(error);
    const { el } = await mountApp({ resume });

    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    await settled(el);
    expect(pageSignIn.read()).toEqual({ ...ANA, idleBy: null });
    expect(shell(el)).toBeNull();
  });

  it("past the idle sign-out ends the box's session for that person and shows the lock screen", async () => {
    pageSignIn.save({ ...ANA, idleBy: Date.now() - 1 });
    const logout = vi.fn().mockResolvedValue(undefined);
    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({
      resume,
      logout,
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 300 }),
    });

    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    await settled(el);
    await vi.waitFor(() => expect(logout).toHaveBeenCalledExactlyOnceWith({ personId: "p1" }));
    expect(resume).not.toHaveBeenCalled();
    expect(pageSignIn.read()).toBeUndefined();
  });

  it("a device with no idle sign-out restores whatever the gap", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2099, 0, 1));
    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({ resume });

    await vi.waitFor(() => expect(shell(el)).not.toBeNull());
    expect(resume).toHaveBeenCalledOnce();
  });

  it("a kitchen display with a note restores nothing", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({
      resume,
      getTill: vi.fn().mockResolvedValue({ ...till, formFactor: "kds" }),
      getDeviceIdentity: vi.fn().mockResolvedValue({
        deviceId: "kds-1",
        name: "Kitchen",
        formFactor: "kds",
        kitchenScreens: [{ kind: "pass", available: true, stations: [], zones: null }],
      }),
    });

    await settled(el);
    expect(resume).not.toHaveBeenCalled();
    expect((el as unknown as { operatorName: string }).operatorName).toBe("");
  });

  it("a device asked to join again signs nobody in, even on the box's yes, and forgets the note", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({
      resume,
      getDeviceIdentity: vi.fn().mockRejectedValue({ code: "device.unauthorized", status: 401 }),
      getDevDevices: vi.fn().mockRejectedValue({ status: 404 }),
    });

    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("till-enrol-screen")).not.toBeNull(),
    );
    await settled(el);
    // The box is asked beside the device read, before the device is known to be refused.
    await vi.waitFor(() => expect(resume).toHaveBeenCalledOnce());
    await flush(el);
    expect((el as unknown as { operatorName: string }).operatorName).toBe("");
    expect(el.shadowRoot!.querySelector("till-enrol-screen")).not.toBeNull();
    expect(pageSignIn.read()).toBeUndefined();
  });

  it("a page taken down before the box answers signs nobody in", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    let answerResume!: (value: typeof answer) => void;
    const resume = vi.fn(() => new Promise((resolve) => (answerResume = resolve)));
    const { el, host } = await mountApp({ resume });
    await vi.waitFor(() => expect(resume).toHaveBeenCalled());

    host.remove();
    answerResume(answer);
    await flush(el);
    expect((el as unknown as { operatorName: string }).operatorName).toBe("");
  });

  it("a re-boot while signed in asks the box nothing", async () => {
    const stream = liveReadFixture();
    const resume = vi.fn().mockResolvedValue(answer);
    const getDeviceIdentity = vi.fn().mockResolvedValue({
      deviceId: "till-dev",
      name: "Till 1",
      formFactor: "pos",
      kitchenScreens: [],
    });
    const { el } = await mountApp({ resume, getDeviceIdentity, readLiveEvents: stream.read });
    await toCounter(el, false);
    await vi.waitFor(() => expect(stream.reads.length).toBeGreaterThan(0));
    expect(pageSignIn.read()?.personId).toBe("p1");

    const reads = getDeviceIdentity.mock.calls.length;
    stream.event("session-invalid", '{"code":"device.unauthorized"}');
    await vi.waitFor(() => expect(getDeviceIdentity.mock.calls.length).toBeGreaterThan(reads));
    await settled(el);
    expect(resume).not.toHaveBeenCalled();
    expect((el as unknown as { operatorName: string }).operatorName).toBe("Ana");
  });
});

describe("a reload whose box is slow or gone", () => {
  /** The sign-in loading view's Try again, once the box has been silent for long enough. */
  const tryAgain = (el: TillApp) =>
    el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");

  async function wait(el: TillApp, ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
    await el.updateComplete;
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("offers Try again when the box never answers the till's own read, and Try again starts over", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    const getTill = vi.fn(() => new Promise(() => {}));
    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({ getTill, resume });

    await wait(el, 14_000);
    expect(tryAgain(el)).toBeNull();
    await wait(el, 1_000);
    expect(lock(el)).toBeNull();
    expect(tryAgain(el)).not.toBeNull();

    tryAgain(el)!.click();
    await wait(el, 0);
    expect(getTill).toHaveBeenCalledTimes(2);
    expect(tryAgain(el)).toBeNull();
    await wait(el, 15_000);
    expect(tryAgain(el)).not.toBeNull();
    expect(resume).not.toHaveBeenCalled();
  });
});

describe("a reload restores at most once", () => {
  it("a start again after a failed first start, the lock screen already shown, signs nobody in", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    const getTill = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch"));
    getTill.mockResolvedValue(till);
    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({ getTill, resume });
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    await settled(el);
    expect(resume).not.toHaveBeenCalled();
    const shown = lock(el);

    emit(lock(el)!, "box-answers-again");
    await vi.waitFor(() => expect(getTill).toHaveBeenCalledTimes(2));
    await settled(el);
    expect(resume).not.toHaveBeenCalled();
    expect((el as unknown as { operatorName: string }).operatorName).toBe("");
    expect(lock(el)).toBe(shown);
  });
});

describe("the idle sign-out across a reload", () => {
  it("a note whose time runs out while the box is asked ends the box's session instead", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    pageSignIn.save({ ...ANA, idleBy: 1_000_500 });
    const person = personSource();
    const logout = vi.fn().mockResolvedValue(undefined);
    const resume = vi.fn(async () => {
      now = 1_001_000;
      return answer;
    });
    const { el } = await mountApp({
      resume,
      logout,
      namePersonFrom: person.namePersonFrom,
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 300 }),
    });

    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    await settled(el);
    expect(resume).toHaveBeenCalledOnce();
    expect(logout).toHaveBeenCalledExactlyOnceWith({ personId: "p1" });
    expect((el as unknown as { operatorName: string }).operatorName).toBe("");
    expect(pageSignIn.read()).toBeUndefined();
    expect(person.now()).toBeNull();
  });

  it("a device whose idle sign-out was turned off since restores a note whose time has passed, drawing no keypad", async () => {
    pageSignIn.save({ ...ANA, idleBy: Date.now() - 1 });
    const lockScreens = watchLockScreens();
    const resume = vi.fn().mockResolvedValue(answer);
    const logout = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountApp({
      resume,
      logout,
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: null }),
    });

    await vi.waitFor(() => expect(shell(el)).not.toBeNull());
    await settled(el);
    expect(resume).toHaveBeenCalledExactlyOnceWith("p1");
    expect(logout).not.toHaveBeenCalled();
    expect((el as unknown as { operatorName: string }).operatorName).toBe("Ana");
    expect(lockScreens).not.toHaveBeenCalled();
  });

  it("a device whose idle sign-out was turned on since ends the box's session for a note with no time", async () => {
    pageSignIn.save({ ...ANA, idleBy: null });
    const logout = vi.fn().mockResolvedValue(undefined);
    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountApp({
      resume,
      logout,
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 300 }),
    });

    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    await settled(el);
    await vi.waitFor(() => expect(logout).toHaveBeenCalledExactlyOnceWith({ personId: "p1" }));
    expect(resume).not.toHaveBeenCalled();
    expect(pageSignIn.read()).toBeUndefined();
    expect((el as unknown as { operatorName: string }).operatorName).toBe("");
  });

  it("a device with an idle sign-out restores a note whose time has not come", async () => {
    pageSignIn.save({ ...ANA, idleBy: Date.now() + 60_000 });
    const resume = vi.fn().mockResolvedValue(answer);
    const logout = vi.fn().mockResolvedValue(undefined);
    const { el } = await mountApp({
      resume,
      logout,
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 300 }),
    });

    await vi.waitFor(() => expect(shell(el)).not.toBeNull());
    await settled(el);
    expect(resume).toHaveBeenCalledExactlyOnceWith("p1");
    expect(logout).not.toHaveBeenCalled();
  });

  it("hiding the page while the idle timer is not running keeps the noted time on a device that signs out when idle", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 300 }),
    });
    el.sessionActivity = fakeSessionActivity() as unknown as TillApp["sessionActivity"];
    await toCounter(el, false);

    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(pageSignIn.read()).toEqual({ ...ANA, idleBy: 1_300_000 });
  });
});

describe("the page's note follows the sign-in", () => {
  it("a PIN sign-in notes the person with the idle sign-out's time", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: 300 }),
    });
    await toCounter(el, false);

    expect(pageSignIn.read()).toEqual({ ...ANA, idleBy: 1_300_000 });
  });

  it("a device with no idle sign-out notes no time", async () => {
    const { el } = await mountApp({
      getTill: vi.fn().mockResolvedValue({ ...till, inactivityTimeoutSeconds: null }),
    });
    await toCounter(el, false);

    expect(pageSignIn.read()).toEqual({ ...ANA, idleBy: null });
  });

  it("a reload or a hidden tab restamps the time from the idle timer", async () => {
    const { el } = await mountApp();
    const activity = { ...fakeSessionActivity(), idleDeadline: vi.fn(() => 5_000) };
    el.sessionActivity = activity as unknown as TillApp["sessionActivity"];
    await toCounter(el, false);

    // A reload, as Chromium and WebKit fire it: `pagehide` while still visible, then hidden.
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    expect(pageSignIn.read()?.idleBy).not.toBe(5_000);
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(pageSignIn.read()).toEqual({ ...ANA, idleBy: 5_000 });

    activity.idleDeadline.mockReturnValue(9_000);
    visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(pageSignIn.read()).toEqual({ ...ANA, idleBy: 5_000 });
    visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(pageSignIn.read()).toEqual({ ...ANA, idleBy: 9_000 });
  });

  it("hiding the page with nobody signed in writes no note", async () => {
    const { el } = await mountApp();
    await settled(el);
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new PageTransitionEvent("pagehide"));

    expect(pageSignIn.read()).toBeUndefined();
  });

  it("Log out forgets the note", async () => {
    const { el } = await mountApp();
    await toCounter(el, false);
    expect(pageSignIn.read()).toBeDefined();

    emit(shell(el)!, "logout");
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    expect(pageSignIn.read()).toBeUndefined();
  });

  it("a request refused because another person signed in forgets the note", async () => {
    const person = personSource();
    const { el } = await mountApp({ namePersonFrom: person.namePersonFrom });
    await toCounter(el, false);
    expect(pageSignIn.read()).toBeDefined();

    person.refuse();
    await vi.waitFor(() => expect(lock(el)).not.toBeNull());
    expect(pageSignIn.read()).toBeUndefined();
  });

  it("asks the clock-in question again after a reload when the box says the person is out", async () => {
    const first = await clockApp();
    await keyInPin(first.el);
    await vi.waitFor(() => expect(clockPage(first.el)).not.toBeNull());
    expect(pageSignIn.read()?.personId).toBe("p1");
    first.host.remove();

    const resume = vi.fn().mockResolvedValue(answer);
    const { el } = await mountWidget<TillApp>("till-app", {
      api: Object.assign(first.api, { resume }) as unknown as TillApp["api"],
    });

    await vi.waitFor(() => expect(clockPage(el)).not.toBeNull());
    expect(resume).toHaveBeenCalledExactlyOnceWith("p1");
    expect(lock(el)).toBeNull();
  });
});
