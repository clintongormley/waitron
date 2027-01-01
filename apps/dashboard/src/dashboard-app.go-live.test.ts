import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtButton, WtToast } from "@waitron/ui";
import type { DashboardApi } from "./api/client.js";
import type { AlertView } from "./api/servers-api.js";
import { DashboardApp } from "./dashboard-app.js";
import { currentLocale, setLocale, t } from "./i18n/t.js";
import { goLiveAction } from "./screens/go-live-causes.js";
import {
  goLiveApi,
  goLiveChecking,
  goLiveIdle,
  goLivePage,
} from "./screens/go-live-screen.test-support.js";
import { stubShellApi } from "./testing/venue-logo-fixture.js";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";

const original = { locale: currentLocale(), path: location.href, title: document.title };
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute("data-box-guides");
  document.querySelector("[data-phone-dialog]")?.remove();
  localStorage.clear();
  sessionStorage.clear();
  setLocale(original.locale);
  history.replaceState(null, "", original.path);
  document.title = original.title;
});

const EVERY_RIGHT = [
  ...["venue.view", "venue.configure", "hardware.manage", "system.manage", "node.manage"],
  ...["person.view", "person.manage", "person.admin", "report.view", "sale.refund"],
];
const me = (over: object = {}) => ({
  personId: "p1",
  displayName: "Ada",
  roleIds: ["admin"],
  email: "ada@example.test",
  ...{ locale: "en-GB", venueLocale: "en-GB", sessionDefault: "en-GB" },
  venueName: "Casa Delgado S.L.",
  onboardingIntent: "prepare",
  permissions: EVERY_RIGHT,
  modules: [],
  ...over,
});

async function mount(path: string, person: object = {}, api: object = {}) {
  history.replaceState(null, "", path);
  const { el } = await mountWidget<DashboardApp>("dashboard-app", {
    api: goLiveApi({
      ...stubShellApi(true, "en-GB"),
      getMe: async () => me(person),
      getGoLivePage: async () => goLivePage,
      getStillToDo: async () => [],
      ...api,
    }) as DashboardApi,
    request: () => new Promise<never>(() => {}),
  });
  const find = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(selector);
  const signedIn = () => vi.waitFor(() => expect(find("dashboard-login-screen")).toBeNull());
  await signedIn();
  /** What the bar reads, a link as `label -> address`. */
  const bar = () =>
    [...(find("wt-demo-bar")?.shadowRoot!.querySelectorAll("nav > *") ?? [])].map((part) =>
      part.matches("a") ? `${part.textContent} -> ${part.getAttribute("href")}` : part.textContent,
    );
  const goLive = () => find("dashboard-go-live")?.shadowRoot;
  const link = () => find("wt-demo-bar")!.shadowRoot!.querySelector('a[href="/go-live"]')!;
  const heading = () => goLive()?.querySelector("h1")?.textContent;
  return { find, bar, goLive, link, heading, signedIn };
}
const REST = ["Dashboard", "Device -> /app/", "Demo printer -> /demo-printer"];
const waiter = { permissions: ["venue.view", "hardware.manage", "system.manage"] };
const goingLive = { getDiskStop: async () => ({ stopped: false, goingLive: true }) };

it.each([
  ["an administrator", {}, {}, ["Preparation", "Go live -> /go-live", ...REST]],
  ["somebody without the right", waiter, {}, ["Preparation", ...REST]],
  ["an administrator during a run", {}, goingLive, ["Going live -> /go-live", ...REST]],
  ["somebody without the right during a run", waiter, goingLive, ["Going live", ...REST]],
  ["a live restaurant", { onboardingIntent: "live" }, {}, []],
])("the bar for %s", async (_who, person, api, expected) => {
  const { bar } = await mount("/overview", person, api);
  await vi.waitFor(() => expect(bar()).toEqual(expected));
});

it("offers no Go live in Demo, whose address leads to Overview", async () => {
  const { bar, goLive } = await mount("/go-live", { onboardingIntent: "demo" });
  await vi.waitFor(() => expect(location.pathname).toBe("/overview"));
  expect(bar()[0]).toBe("Demo");
  expect(bar().join()).not.toContain("live");
  expect(goLive()).toBeUndefined();
});

it("opens without menu or bar, and Cancel goes back to Preparation's Dashboard", async () => {
  const { find, goLive, link, heading } = await mount("/overview");
  await vi.waitFor(() => expect(link()).not.toBeNull());
  await userEvent.click(link());
  await vi.waitFor(() => expect(goLive()?.querySelector("[slot=cancel]")).toBeTruthy());
  expect([location.pathname, heading(), document.title]).toEqual([
    ...["/go-live", "Go live", "Go live · Waitron"],
  ]);
  expect([find("wt-demo-bar"), find("aside"), find(".nav-toggle")]).toEqual([null, null, null]);
  expect(find("[data-test=venue-name]")!.textContent).toBe("Casa Delgado S.L.");
  await userEvent.click(goLive()!.querySelector("[slot=cancel]")!);
  await vi.waitFor(() => expect(find("wt-demo-bar")).not.toBeNull());
  expect(location.pathname).toBe("/overview");
});

it("opens the tax details' window from Change, with the saved details", async () => {
  const issuer = { legalName: "Casa Delgado S.L.", taxId: "B12345674" };
  const getVenueDetails = async () => ({ issuer });
  const { goLive } = await mount(
    "/go-live",
    { modules: ["fiscal-verifactu"] },
    { getVenueDetails },
  );
  const change = () => goLive()?.querySelector("[data-test=change-tax-details]");
  await vi.waitFor(() => expect(change()).toBeTruthy());
  await userEvent.click(change()!);
  const window = () =>
    goLive()!
      .querySelector("vf-go-live-certificate-row")!
      .shadowRoot!.querySelector("dashboard-aeat-certificate-dialog");
  await vi.waitFor(() => expect(window()?.taxWindow?.saved).toEqual(issuer));
});

const openedWindow = (goLive: () => ShadowRoot | null | undefined) =>
  goLive()
    ?.querySelector("vf-go-live-certificate-row")
    ?.shadowRoot!.querySelector("dashboard-aeat-certificate-dialog")?.shadowRoot;

it("shows a name saved on the page in the Dashboard's header too", async () => {
  let name = "Casa Delgado S.L.";
  const { find, goLive } = await mount(
    "/go-live",
    { modules: ["fiscal-verifactu"] },
    {
      getMe: async () => me({ modules: ["fiscal-verifactu"], venueName: name }),
      getGoLivePage: async () => ({ ...goLivePage, legalName: name }),
      getVenueDetails: async () => ({ issuer: { legalName: name, taxId: goLivePage.taxId } }),
      saveTaxDetails: async ({ legalName }: { legalName: string }) => {
        name = legalName;
      },
    },
  );
  const header = () => find("[data-test=venue-name]")!.textContent;
  await vi.waitFor(() => expect(goLive()?.querySelector("[data-test=go-live]")).toBeTruthy());
  expect(header()).toBe("Casa Delgado S.L.");
  goLive()!.querySelector<HTMLElement>("[data-test=change-tax-details]")!.click();
  const field = () => openedWindow(goLive)?.querySelector("[name=legalName]");
  await vi.waitFor(() => expect(field()).toBeTruthy());
  const detail = { value: "Nueva S.L." };
  field()!.dispatchEvent(new CustomEvent("wt-change", { detail, bubbles: true, composed: true }));
  const save = () => openedWindow(goLive)!.querySelector<WtButton>("[data-test=certificate-save]")!;
  await vi.waitFor(() => expect(save().disabled).toBe(false));
  save().click();
  await vi.waitFor(() => expect(header()).toBe("Nueva S.L."));
  await vi.waitFor(() =>
    expect(goLive()!.querySelector(".business")!.textContent).toBe("Nueva S.L."),
  );
});

it("comes back to the certificate's window after a sign-in that starts the page again", async () => {
  const without = EVERY_RIGHT.filter((right) => right !== "system.manage");
  let permissions = without;
  const getGoLivePage = vi.fn(async () => goLivePage);
  const { find, goLive } = await mount(
    "/go-live",
    {},
    {
      getMe: async () => me({ modules: ["fiscal-verifactu"], permissions }),
      getVenueDetails: async () => ({ issuer: goLivePage }),
      getGoLivePage,
    },
  );
  const row = () => goLive()?.querySelector("vf-go-live-certificate-row");
  const replace = () =>
    row()?.shadowRoot!.querySelector<HTMLElement>("[data-test=certificate-replace]");
  await vi.waitFor(() => expect(replace()).toBeTruthy());
  const before = row();
  replace()!.click();
  const signIn = () => find("[data-test=permission-sign-in] dashboard-login-screen");
  await vi.waitFor(() => expect(signIn()).not.toBeNull());
  expect(openedWindow(goLive)).toBeUndefined();
  permissions = EVERY_RIGHT;
  signIn()!.dispatchEvent(new CustomEvent("logged-in", { detail: {}, bubbles: true }));
  await vi.waitFor(() => expect(openedWindow(goLive)?.querySelector("wt-file-input")).toBeTruthy());
  expect(row()).not.toBe(before);
  expect(getGoLivePage).toHaveBeenLastCalledWith(false);
});

it("asks before the browser's Back leaves a filled-in form, and Discard leaves", async () => {
  const { find, goLive, link } = await mount("/overview");
  await vi.waitFor(() => expect(link()).not.toBeNull());
  await userEvent.click(link());
  await vi.waitFor(() => expect(goLive()?.querySelector("input[name=understand]")).toBeTruthy());
  await userEvent.click(goLive()!.querySelector("input[name=understand]")!);
  history.back();
  const question = () => find("wt-unsaved-changes")?.shadowRoot;
  await vi.waitFor(() => expect(question()?.querySelector("[data-choice=discard]")).toBeTruthy());
  expect(location.pathname).toBe("/go-live");
  await userEvent.click(question()!.querySelector("[data-choice=discard]")!);
  await vi.waitFor(() => expect(location.pathname).toBe("/overview"));
  expect(goLive()).toBeUndefined();
});

it("asks at once whether the run goes on when the person leaves its page", async () => {
  const running = { value: false };
  const { bar, find, link, heading } = await mount(
    "/overview",
    {},
    {
      getDiskStop: async () => ({ stopped: false, goingLive: running.value }),
      getGoLive: async () => goLiveChecking,
    },
  );
  await vi.waitFor(() => expect(bar()).toContain("Go live -> /go-live"));
  running.value = true;
  await userEvent.click(link());
  await vi.waitFor(() => expect(heading()).toBe("Going live"));
  expect(find("wt-demo-bar")).toBeNull();
  history.back();
  await vi.waitFor(() => expect(bar()[0]).toBe("Going live -> /go-live"));
});

it("goes to the live Dashboard, as the box now is, and shows what is still to do again after the pack's report", async () => {
  let intent = "prepare";
  const getStillToDo = vi.fn(async () => ["pack"]);
  const { find } = await mount(
    "/go-live",
    {},
    {
      getMe: async () => me({ onboardingIntent: intent }),
      getGoLivePage: async () => ({ live: true }),
      getBoxHealth: async () => ({ clock: {} }),
      getStillToDo,
    },
  );
  await vi.waitFor(() =>
    expect(
      find("dashboard-go-live")?.shadowRoot!.querySelector("dashboard-go-live-pack"),
    ).toBeTruthy(),
  );
  intent = "live";
  let reported!: () => void;
  const detail = new Promise<void>((done) => (reported = done));
  find("dashboard-go-live")!.dispatchEvent(new CustomEvent("go-live-done", { detail }));
  await vi.waitFor(() => expect(find("dashboard-still-to-do")).not.toBeNull());
  expect(location.pathname).toBe("/overview");
  expect(find("[data-test=mode-indicator]")!.textContent!.trim()).toBe("Live");
  const { length } = getStillToDo.mock.calls;
  getStillToDo.mockResolvedValue([]);
  reported();
  await vi.waitFor(() => expect(getStillToDo.mock.calls.length).toBeGreaterThan(length));
});

const packAlert: AlertView = {
  key: "backup.recovery_pack_not_received",
  kind: "ongoing",
  code: "backup.recovery_pack_not_received",
  params: {},
  severity: "error",
  since: null,
  area: "backup",
  screen: "backup",
};
const refundAlert: AlertView = {
  key: "incident:1",
  kind: "event",
  code: "payment.refund_unresolved",
  params: { amount: "12.50", paymentRef: "pi_1" },
  severity: "warning",
  since: "2026-12-14T12:00:00.000Z",
  area: "payments",
};
const PACK_TEXT =
  "The recovery pack hasn't been downloaded, printed or copied. You need the recovery pack to open your backups on another box. Generate a new recovery pack from Overview.";

/** The restaurant's new pack page, with the missing pack's alert raised since it opened. */
async function onPackPage() {
  const { liveData } = stubShellApi(true, "en-GB");
  let alerts: AlertView[] = [];
  const listAlerts = vi.fn(async () => ({ visible: true, alerts }));
  const { find } = await mount(
    "/go-live",
    { onboardingIntent: "live" },
    {
      liveData,
      getGoLivePage: async () => ({ live: true }),
      getBoxHealth: async () => ({ clock: {} }),
      getStillToDo: async () => ["pack"],
      listAlerts,
    },
  );
  await vi.waitFor(() => {
    expect(listAlerts).toHaveBeenCalled();
    expect(
      find("dashboard-go-live")?.shadowRoot!.querySelector("dashboard-go-live-pack"),
    ).toBeTruthy();
  });
  await liveData.settled(liveData.interestKeys);
  /** The alerts change, and the page's own read of them ends. */
  const read = async (next: AlertView[]) => {
    alerts = next;
    const { length } = listAlerts.mock.calls;
    liveData.invalidate([{ type: "incidents" }]);
    await vi.waitFor(() => expect(listAlerts.mock.calls.length).toBeGreaterThan(length));
    await listAlerts.mock.results.at(-1)!.value.catch(() => undefined);
    await new Promise((done) => setTimeout(done));
  };
  await read([packAlert]);
  const toDashboard = async (detail?: Promise<void>) => {
    find("dashboard-go-live")!.dispatchEvent(new CustomEvent("go-live-done", { detail }));
    await vi.waitFor(() => expect(find("dashboard-overview-screen")).not.toBeNull());
  };
  /** The message as a person sees it, null while there is none. */
  const told = async () => {
    const toast = find("[data-test=alert-toast]") as WtToast;
    await toast.updateComplete;
    return toast.shadowRoot!.querySelector(".message")?.textContent ?? null;
  };
  const leaveAlerts = (next: AlertView[]) => (alerts = next);
  return { find, listAlerts, read, toDashboard, told, leaveAlerts };
}

it("says nothing on the live Dashboard of an alert that ended while Go live was shown", async () => {
  const { read, toDashboard, told } = await onPackPage();
  await read([]);
  await toDashboard();
  expect(await told()).toBeNull();
});

it("says nothing from a list read before the pack's use was reported", async () => {
  const { listAlerts, read, toDashboard, told, leaveAlerts } = await onPackPage();
  let reported!: () => void;
  await toDashboard(new Promise<void>((done) => (reported = done)));
  expect(await told()).toBeNull();
  await read([packAlert]);
  expect(await told()).toBeNull();
  // The first read after the report fails, which says nothing of whether the alert still stands.
  listAlerts.mockRejectedValueOnce({ code: "server.internal" });
  const { length } = listAlerts.mock.calls;
  leaveAlerts([]);
  reported();
  await vi.waitFor(() => expect(listAlerts.mock.calls.length).toBeGreaterThan(length));
  await new Promise((done) => setTimeout(done));
  expect(await told()).toBeNull();
  await read([]);
  expect(await told()).toBeNull();
  await read([refundAlert]);
  expect(await told()).toContain("A card refund of €12.50");
});

it("still tells of a pack nobody saved, and of another new alert, after Go live", async () => {
  const { read, toDashboard, told } = await onPackPage();
  await toDashboard();
  await vi.waitFor(async () => expect(await told()).toContain(PACK_TEXT));
  await read([packAlert, refundAlert]);
  await vi.waitFor(async () => expect(await told()).toContain("A card refund of €12.50"));
});

it("tells only of the alert that is left when the pack's own has ended", async () => {
  const { read, toDashboard, told, leaveAlerts } = await onPackPage();
  await read([]);
  await read([packAlert, refundAlert]);
  leaveAlerts([refundAlert]);
  await toDashboard(Promise.resolve());
  await vi.waitFor(async () => expect(await told()).toContain("A card refund of €12.50"));
});

it("keeps the address for somebody signed out by the restart", async () => {
  let signedOut = false;
  const { find, goLive, signedIn } = await mount(
    "/go-live",
    {},
    {
      getMe: async () =>
        signedOut ? Promise.reject({ code: "management_session.required" }) : me(),
      getLocales: async () => ({ locales: [], venueDefault: "en-GB", loginDefault: "en-GB" }),
    },
  );
  await vi.waitFor(() => expect(goLive()).toBeTruthy());
  signedOut = true;
  window.dispatchEvent(
    new CustomEvent("waitron-session-invalid", {
      detail: { code: "management_session.required" },
    }),
  );
  await vi.waitFor(() => expect(find("dashboard-login-screen")).not.toBeNull());
  expect(location.pathname).toBe("/go-live");
  signedOut = false;
  find("dashboard-login-screen")!.dispatchEvent(new CustomEvent("logged-in", { detail: {} }));
  await signedIn();
  await vi.waitFor(() => expect(goLive()).toBeTruthy());
});

it("opens the code for a phone on the box's own screen", async () => {
  document.documentElement.setAttribute("data-box-guides", "");
  const { link } = await mount("/overview", {}, { getPhoneHost: async () => "192.168.3.8" });
  await vi.waitFor(() => expect(link()).not.toBeNull());
  await userEvent.click(link());
  const code = () => document.querySelector("[data-phone-dialog]");
  await vi.waitFor(() => expect(code()?.querySelector("p")).toBeTruthy());
  expect(code()!.querySelector("wt-dialog")!.heading).toBe("Go live from your phone or computer");
  const address = new URL("/go-live", location.href);
  address.hostname = "192.168.3.8";
  expect(code()!.querySelector("p")!.textContent).toBe(address.href);
  expect(location.pathname).toBe("/overview");
});

const actions = [
  ...["connect", "check_card_payments", "free_space", "see_space", "open_venue_settings"],
  ...["change_details", "card_readers", "servers", "users", "open_box_status", "cloud_services"],
] as Parameters<typeof goLiveAction>[0][];
it.each(actions)("the refusal's %s leads to a page of the Dashboard", async (action) => {
  const address = goLiveAction(action).page!;
  const { find } = await mount(address);
  const [, page, ...rest] = address.split("/");
  await vi.waitFor(() => expect(find("main .body > *")).not.toBeNull());
  expect(find("dashboard-overview-screen")).toBeNull();
  expect(location.pathname.split("/")[1]).toBe(page);
  if (rest.length) expect(location.pathname).toBe(address);
});

const inSafeMode = { safeMode: true, safeModeParts: ["bookings", "cloud"] };
const safeRefusal = { refusal: { code: "go_live.refused", params: { reason: "safe_mode" } } };
const SAFE_LINE = "Going live cannot start. Waitron is in safe mode. Nothing has changed.";
const strip = (find: (selector: string) => HTMLElement | null) => find("[data-test=safe-mode]");
const choose = (find: (selector: string) => HTMLElement | null) =>
  strip(find)!.shadowRoot!.querySelector("wt-button")!;

/** Turns on every part from the strip's window. */
async function turnAllOn(find: (selector: string) => HTMLElement | null) {
  await userEvent.click(choose(find));
  const switches = () => find("[data-test=box-restart-dialog]")?.querySelectorAll("wt-switch");
  await vi.waitFor(() => expect(switches()).toHaveLength(2));
  for (const part of switches()!) await userEvent.click(part.shadowRoot!.querySelector("input")!);
  await userEvent.click(find("[data-test=box-restart-confirm]")!);
}

it("has no safe mode strip while everything is on", async () => {
  const { find, goLive } = await mount("/go-live");
  await vi.waitFor(() => expect(goLive()?.querySelector("[data-test=go-live]")).toBeTruthy());
  expect(strip(find)).toBeNull();
});

it("turns everything on from the strip, and then offers Go live", async () => {
  let person: object = inSafeMode;
  const endSafeMode = vi.fn(async () => void (person = {}));
  const { find, goLive } = await mount("/go-live", inSafeMode, {
    getMe: async () => me(person),
    getGoLivePage: async () => ("safeMode" in person ? safeRefusal : goLivePage),
    endSafeMode,
  });
  const refusal = () => goLive()?.querySelector("wt-form-actions")?.error;
  await vi.waitFor(() => expect(refusal()).toBe(SAFE_LINE));
  expect(goLive()!.querySelector("[slot=cancel]")!.textContent).toBe("Cancel");
  expect(choose(find).textContent!.trim()).toBe("Choose what to turn on");
  await turnAllOn(find);
  await vi.waitFor(() =>
    expect(strip(find)?.getAttribute("message")).toBe(t("box_status.restart.done")),
  );
  expect(endSafeMode).toHaveBeenCalledExactlyOnceWith(["bookings", "cloud"]);
  await vi.waitFor(() => expect(strip(find)).toBeNull(), { timeout: 5000 });
  await vi.waitFor(() => expect(goLive()?.querySelector("[data-test=go-live]")).toBeTruthy());
  expect(refusal()).toBeFalsy();
});

it("shows the plain form once safe mode has ended after a refused press", async () => {
  const refusedRun = { ...goLiveIdle, status: "failed", error: safeRefusal.refusal };
  let person: object = inSafeMode;
  const { find, goLive } = await mount("/go-live", inSafeMode, {
    getMe: async () => me(person),
    // The box forgets a failed run when it restarts.
    getGoLive: async () => ("safeMode" in person ? refusedRun : goLiveIdle),
    getGoLivePage: async () => ("safeMode" in person ? safeRefusal : goLivePage),
    endSafeMode: async () => void (person = {}),
  });
  const buttons = () =>
    [...(goLive()?.querySelectorAll("wt-form-actions wt-button") ?? [])].map((button) =>
      button.textContent!.trim(),
    );
  await vi.waitFor(() => expect(buttons()).toEqual(["Go back to Preparation"]));
  expect(goLive()!.querySelector("wt-form-actions")!.error).toBe(
    "Going live failed because Waitron is in safe mode.",
  );
  await turnAllOn(find);
  await vi.waitFor(() => expect(buttons()).toEqual(["Cancel", "Go live"]), { timeout: 5000 });
  expect(goLive()!.querySelector("wt-form-actions")!.error).toBeFalsy();
  const tick = goLive()!.querySelector<HTMLInputElement>("input[name=understand]");
  expect(tick!.checked).toBe(false);
});

it("asks somebody without the right for an administrator's sign-in from the strip", async () => {
  const { find } = await mount("/go-live", { ...waiter, ...inSafeMode });
  await vi.waitFor(() => expect(strip(find)).not.toBeNull());
  await userEvent.click(choose(find));
  await vi.waitFor(() =>
    expect(find("[data-test=permission-sign-in]")).toHaveProperty(
      "heading",
      "Sign in as an administrator to choose what to turn on",
    ),
  );
  expect(find("[data-test=box-restart-dialog]")).toBeNull();
});

it.each([390, 1280])("keeps the header, the strip and the page apart at %i", async (width) => {
  await page.viewport(width, 844);
  const safe = { getGoLivePage: async () => safeRefusal };
  const spanish = { locale: "es-ES", ...inSafeMode };
  const { find, goLive } = await mount("/go-live", spanish, safe);
  await vi.waitFor(() => expect(goLive()?.querySelector("[slot=cancel]")).toBeTruthy());
  await vi.waitFor(() => expect(strip(find)).not.toBeNull());
  const box = (element: Element) => element.getBoundingClientRect();
  const bar = box(strip(find)!);
  const button = box(choose(find));
  expect(box(find("[data-test=brand-banner]")!).bottom).toBeLessThanOrEqual(bar.top);
  expect(bar.bottom).toBeLessThanOrEqual(box(goLive()!.querySelector("h1")!).top);
  expect(button.bottom).toBeLessThanOrEqual(bar.bottom);
  expect(button.right).toBeLessThanOrEqual(width);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
});

it("keeps the recovery pack on the page when the live box leaves safe mode", async () => {
  let person: object = { onboardingIntent: "live", ...inSafeMode };
  const getStillToDo = vi.fn(async () => ["pack"]);
  const { find, goLive } = await mount("/go-live", person, {
    getMe: async () => me(person),
    getGoLivePage: async () => ({ live: true }),
    getBoxHealth: async () => ({ clock: {} }),
    getStillToDo,
    endSafeMode: async () => void (person = { onboardingIntent: "live" }),
  });
  const pack = () => goLive()?.querySelector("dashboard-go-live-pack");
  await vi.waitFor(() => expect(pack()).toBeTruthy());
  const shown = pack();
  expect(strip(find)).not.toBeNull();
  getStillToDo.mockResolvedValue([]);
  await turnAllOn(find);
  await vi.waitFor(() => expect(strip(find)).toBeNull(), { timeout: 5000 });
  await new Promise((done) => setTimeout(done));
  expect(pack()).toBe(shown);
});
