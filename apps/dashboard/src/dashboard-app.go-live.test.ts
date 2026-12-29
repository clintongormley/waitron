import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { DashboardApi } from "./api/client.js";
import { DashboardApp } from "./dashboard-app.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import { goLiveAction } from "./screens/go-live-causes.js";
import { goLiveApi, goLiveChecking, goLivePage } from "./screens/go-live-screen.test-support.js";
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
