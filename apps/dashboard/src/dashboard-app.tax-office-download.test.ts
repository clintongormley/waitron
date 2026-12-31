import { pressOnBox } from "./testing/phone-press.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi, type Mock } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LiveData } from "@waitron/dashboard-kit";
import type { WtToast } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { goToLabel } from "./widgets/alert-format.js";
import "./dashboard-app.js";
import type { DashboardApp } from "./dashboard-app.js";
import type { DashboardApi } from "./api/client.js";
import type { MonthDownloadDto } from "./api/reporting-api.js";
import { fill, setLocale } from "./i18n/t.js";
import { es } from "./i18n/strings.js";
import { monthName } from "./tax-office-download.js";
import { SUPPORTED_LOCALES } from "@waitron/shared";
import { monthPress } from "./widgets/month-download-notice.js";

const fileUrl = (id: string) => `/management-api/tax-office/month-download/${id}/file`;
// Built from local clock parts: the toast shows the browser's local time.
const EXPIRES_AT = new Date(2026, 10, 16, 19, 42).toISOString();

const none: MonthDownloadDto = { status: "none" };
const building = (id = "b1", month = "2026-03"): MonthDownloadDto => ({
  status: "building",
  id,
  month,
});
const ready = (id = "b1", month = "2026-03"): Extract<MonthDownloadDto, { status: "ready" }> => ({
  status: "ready",
  id,
  month,
  bytes: 1024,
  expiresAt: EXPIRES_AT,
});
const failed = (
  id = "b1",
  month = "2026-03",
  refusal: Extract<MonthDownloadDto, { status: "failed" }>["refusal"] = null,
): MonthDownloadDto => ({
  status: "failed",
  id,
  month,
  refusal,
});
const ranOut = {
  code: "tax_office.space_ran_out" as const,
  params: { writtenBytes: 412_000_000 },
};

const READY_EN = "The invoices for March 2026 have not been downloaded yet.";
const offerWords = (month: string) =>
  fill("tax_office.notice_not_downloaded", { month: monthName(month) });
const READY_LINE_EN = "The invoices for March 2026 are ready until 19:42.";
const MAKING_LINE_EN = "The file downloads by itself when ready, if the Dashboard is still open.";
const FAILED_EN = "The invoices for March 2026 could not be prepared.";
const RESTARTED_EN = "The box restarted before the invoices for March 2026 were ready.";
const MISSING_EN = "This file is no longer on the box.";
const RAN_OUT_EN =
  "The box ran short of disk space while preparing this file, so it stopped and deleted it. The file had already reached 412 MB.";

function me(permissions: string[], locale: string) {
  return {
    personId: "p1",
    roleIds: ["inspector"],
    email: "inspector@example.com",
    locale,
    venueLocale: "es-ES",
    sessionDefault: "es-ES",
    venueName: "Deli Test SL",
    onboardingIntent: "prepare",
    permissions,
    modules: [],
  };
}

/** The shell, signed in as `permissions`, with live data and a background client whose
 * `getTaxOfficeMonthDownload` is its own spy, so a case can tell a passive read from a foreground one. */
function shellApi(
  background: Mock,
  permissions = ["invoice.inspect"],
  foreground: Mock = vi.fn().mockResolvedValue(none),
  locale = "en-GB",
  overrides: Record<string, unknown> = {},
): { api: DashboardApi; liveData: LiveData; foreground: Mock } {
  const liveData = new LiveData();
  const common = {
    getMe: vi.fn().mockResolvedValue(me(permissions, locale)),
    logout: vi.fn().mockResolvedValue(undefined),
    forgetLocales: () => {},
    getLocales: vi.fn().mockResolvedValue({
      locales: [...SUPPORTED_LOCALES],
      venueDefault: "es-ES",
      loginDefault: "es-ES",
      venueName: "Deli Test SL",
      onboardingIntent: "prepare",
    }),
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }),
    getVenueTheme: vi.fn().mockResolvedValue({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
    getContentLanguages: vi.fn().mockResolvedValue({ defaultLanguage: "es", languages: ["es"] }),
    listTaxOfficeInvoices: vi
      .fn()
      .mockResolvedValue({ rows: [], next: null, timeZone: "Europe/Madrid" }),
    listMyShifts: vi.fn().mockResolvedValue([]),
    listMySwaps: vi.fn().mockResolvedValue([]),
    listMyAbsences: vi.fn().mockResolvedValue([]),
    getStaffRoster: vi.fn().mockResolvedValue([]),
    listAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }),
    getDiskStop: vi.fn().mockResolvedValue({ stopped: false, deleted: null }),
    taxOfficeMonthFileUrl: fileUrl,
    ...overrides,
  };
  const api = {
    ...common,
    liveData,
    background: { ...common, getTaxOfficeMonthDownload: background },
    getTaxOfficeMonthDownload: foreground,
  } as unknown as DashboardApi;
  return { api, liveData, foreground };
}

async function mount(api: DashboardApi) {
  const startDownload = vi.fn();
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, startDownload });
  return { el, startDownload };
}

async function flush(el: DashboardApp): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

const toast = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<WtToast>("wt-toast[data-test=tax-office-toast]")!;
const refusal = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-banner"]>(
    "wt-banner[data-test=tax-office-toast]",
  );
const saveButton = (el: DashboardApp) =>
  el.shadowRoot!.querySelector<HTMLElement>("[data-test=tax-office-save]");
const changed = (liveData: LiveData) =>
  liveData.invalidate([{ type: "tax_office_download", id: "x" }]);
const closeButton = (el: DashboardApp) =>
  toast(el).shadowRoot!.querySelector<HTMLButtonElement>("button.close")!;
const requested = (el: DashboardApp, view: MonthDownloadDto) =>
  el.shadowRoot!.querySelector(".shell")!.dispatchEvent(
    new CustomEvent("tax-office-month-requested", {
      detail: view,
      bubbles: true,
      composed: true,
    }),
  );
const screen = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-tax-office-screen");
const screenSave = (el: DashboardApp) =>
  screen(el)?.shadowRoot?.querySelector<HTMLElement>("[data-test=save-month-file]") ?? null;
const monthLine = (el: DashboardApp) =>
  screen(el)?.shadowRoot?.querySelector<HTMLElement>("[data-test=month-file]") ?? null;
const monthButton = (el: DashboardApp) =>
  screen(el)?.shadowRoot?.querySelector<HTMLElement>("[data-test=download-month]") ?? null;
const login = (el: DashboardApp) => el.shadowRoot!.querySelector("dashboard-login-screen");
const signIn = (el: DashboardApp) =>
  login(el)!.dispatchEvent(
    new CustomEvent("logged-in", {
      detail: { loginMethod: "password", rememberEmail: false },
      bubbles: true,
      composed: true,
    }),
  );

const fakeClock = () => vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
/** Lets the ten seconds a ready file waits for its own download run out. */
async function tenSeconds(el: DashboardApp): Promise<void> {
  await flush(el);
  vi.advanceTimersByTime(10_000);
  await flush(el);
}

/** Mounts the shell, then turns the person's file from building to ready, with nothing taking it,
 * so the notice opens. */
async function openReadyNotice(background: Mock, overrides: Record<string, unknown> = {}) {
  const { api, liveData } = shellApi(
    background,
    ["invoice.inspect"],
    vi.fn().mockResolvedValue(ready()),
    "en-GB",
    overrides,
  );
  fakeClock();
  const mounted = await mount(api);
  await expect.poll(() => background.mock.calls.length).toBe(1);
  changed(liveData);
  await expect.poll(() => background.mock.calls.length).toBe(2);
  await tenSeconds(mounted.el);
  await expect.poll(() => toast(mounted.el).open).toBe(true);
  await toast(mounted.el).updateComplete;
  return { ...mounted, api, liveData };
}

const initialUrl = location.href;
beforeEach(() => {
  history.replaceState(null, "", "/");
  setLocale("en-GB");
});
afterEach(() => {
  cleanupWidgets();
  history.replaceState(null, "", initialUrl);
  sessionStorage.clear();
  localStorage.clear();
  setLocale("es-ES");
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the shell's notice for the tax office's month file", () => {
  it("offers a file nothing took, and Download starts the browser's download", async () => {
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
    const { el, startDownload } = await openReadyNotice(background);
    expect(toast(el).message).toBe(READY_EN);
    expect(toast(el).tone).toBe("info");
    expect(toast(el).duration).toBe(0);
    expect(saveButton(el)!.textContent!.trim()).toBe("Download (1\u00a0kB)");
    pressOnBox(saveButton(el)!, "/invoices");
    expect(startDownload).not.toHaveBeenCalled();
    saveButton(el)!.click();
    await expect.poll(() => startDownload.mock.calls).toEqual([[fileUrl("b1")]]);
    await expect.poll(() => toast(el).open).toBe(false);
  });

  it("starts one download when the notice's button is pressed twice", async () => {
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
    const { el, startDownload } = await openReadyNotice(background);
    const press = saveButton(el)!.shadowRoot!.querySelector("button")!;
    press.click();
    press.click();
    await expect.poll(() => toast(el).open).toBe(false);
    await flush(el);
    expect(startDownload.mock.calls).toEqual([[fileUrl("b1")]]);
  });

  it("words the ready notice in Spanish", async () => {
    const background = vi.fn().mockResolvedValue(ready());
    const { api } = shellApi(background, ["invoice.inspect"], undefined, "es-ES");
    const { el } = await mount(api);
    await expect.poll(() => toast(el).open).toBe(true);
    expect(toast(el).message).toBe(
      es["tax_office.notice_not_downloaded"].replace("{month}", "marzo de 2026"),
    );
    expect(saveButton(el)!.textContent!.trim()).toBe(
      es["action.download_size"].replace("{size}", "1\u00a0kB"),
    );
  });

  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"])(
    "words the April ready notice in %s",
    async (locale) => {
      const { api } = shellApi(vi.fn().mockResolvedValue(ready("b1", "2026-04")));
      const { el } = await mount(api);
      await expect.poll(() => toast(el).open).toBe(true);
      setLocale(locale);
      await flush(el);
      expect(toast(el).message).toBe(offerWords("2026-04"));
    },
  );

  it("offers a file nothing took on signing in, and not again once closed", async () => {
    const background = vi.fn().mockResolvedValue(ready());
    const { api, liveData } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => toast(el).open).toBe(true);
    closeButton(el).click();
    await expect.poll(() => toast(el).open).toBe(false);
    changed(liveData);
    await expect.poll(() => background.mock.calls.length).toBe(2);
    await flush(el);
    expect(toast(el).open).toBe(false);
  });

  it("an inspector whose live stream is refused gets the notice by polling, for a month asked for before any read answered", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    // Without the screen's request, the first answered read would be taken as old news.
    const background = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(ready("b7"));
    const liveUpdates = { start: vi.fn(), stop: vi.fn() };
    const { api } = shellApi(background);
    const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, liveUpdates });
    await expect.poll(() => background.mock.calls.length).toBe(1);
    expect(liveUpdates.start).not.toHaveBeenCalled();
    el.shadowRoot!.querySelector(".shell")!.dispatchEvent(
      new CustomEvent("tax-office-month-requested", {
        detail: building("b7"),
        bubbles: true,
        composed: true,
      }),
    );
    vi.advanceTimersByTime(10_000);
    await expect.poll(() => background.mock.calls.length).toBe(2);
    await tenSeconds(el);
    await expect.poll(() => toast(el).open).toBe(true);
    expect(toast(el).message).toBe(READY_EN);
  });

  it("polls a confined session every 10 seconds, and offers the file 10 seconds after building turned ready", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
    const { api } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    vi.advanceTimersByTime(9_999);
    await flush(el);
    expect(background).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    // A poll would move the clock on by itself.
    while (background.mock.calls.length < 2) await flush(el);
    await flush(el);
    vi.advanceTimersByTime(9_999);
    await flush(el);
    expect(toast(el).open).toBe(false);
    vi.advanceTimersByTime(1);
    await expect.poll(() => toast(el).open).toBe(true);
    expect(toast(el).message).toBe(READY_EN);
  });

  it("shows the notice again for a second file of the same month", async () => {
    fakeClock();
    const background = vi.fn().mockResolvedValueOnce(ready("b1")).mockResolvedValue(ready("b2"));
    const { api, liveData } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => toast(el).open).toBe(true);
    closeButton(el).click();
    await expect.poll(() => toast(el).open).toBe(false);
    changed(liveData);
    await expect.poll(() => background.mock.calls.length).toBe(2);
    await tenSeconds(el);
    await expect.poll(() => toast(el).open).toBe(true);
    expect(toast(el).message).toBe(READY_EN);
  });

  it("shows a failed month once, floating only when the line scrolls away", async () => {
    history.replaceState(null, "", "/invoices");
    const background = vi
      .fn()
      .mockResolvedValueOnce(building())
      .mockResolvedValue(failed("b1", "2026-03", ranOut));
    const { api, liveData } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => monthButton(el)).not.toBeNull();
    changed(liveData);
    await expect
      .poll(() => monthLine(el)?.querySelector(".form-message")?.textContent?.trim())
      .toBe(RAN_OUT_EN);
    const line = monthLine(el)!;
    await expect.poll(() => !toast(el)?.open && !refusal(el)).toBe(true);
    const reason = line.querySelector(".form-message")!;
    const signIn = line.querySelector("[data-test=space-admin-sign-in]")!;
    expect(signIn.getBoundingClientRect().top - reason.getBoundingClientRect().bottom).toBeCloseTo(
      12,
    );
    line.style.marginBottom = "200vh";
    line.nextElementSibling!.scrollIntoView();
    await expect.poll(() => refusal(el)?.variant).toBe("floating-dismissible");
    expect(refusal(el)?.message).toBe(RAN_OUT_EN);
    expect(refusal(el)?.querySelector("[data-test=toast-admin-sign-in]")).toBeTruthy();
    const account = el.shadowRoot!.querySelector<HTMLElement>("[data-test=account-menu]")!;
    const focusSignIn = async () => {
      const button = () =>
        refusal(el)?.querySelector<HTMLElement>("[data-test=toast-admin-sign-in]");
      await expect.poll(() => button()?.checkVisibility()).toBe(true);
      button()!.focus();
    };
    account.focus();
    await focusSignIn();
    expect(refusal(el)!.matches(":focus-within")).toBe(true);
    line.scrollIntoView({ block: "center" });
    await expect.poll(() => refusal(el)).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(account);
    const below = line.nextElementSibling as HTMLElement;
    below.tabIndex = 0;
    below.focus();
    await expect.poll(() => refusal(el)).not.toBeNull();
    await focusSignIn();
    line.scrollIntoView({ block: "center" });
    await expect.poll(() => below.matches(":focus")).toBe(true);
    expect(reason.getBoundingClientRect().bottom).toBeGreaterThan(0);
  });

  it("tells the person when the file could not be prepared", async () => {
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(failed());
    history.replaceState(null, "", "/alerts");
    const { api, liveData } = shellApi(background, ["venue.view", "invoice.inspect"]);
    const { el } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    changed(liveData);
    await expect.poll(() => refusal(el)?.variant).toBe("floating-dismissible");
    expect(refusal(el)?.message).toBe(FAILED_EN);
    expect(refusal(el)?.tone).toBe("error");
    expect(refusal(el)?.closeLabel).toBe("Close");
    expect(refusal(el)!.querySelector("[data-test=tax-office-save]")).toBeNull();
  });

  it("tells the tab that pressed that the box restarted when a build gives way to nothing, past a refused read", async () => {
    monthPress.remember("b1");
    const background = vi
      .fn()
      .mockResolvedValueOnce(building())
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(none);
    const { api, liveData } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    changed(liveData);
    await expect.poll(() => background.mock.calls.length).toBe(2);
    await flush(el);
    expect(toast(el).open).toBe(false);
    changed(liveData);
    await expect.poll(() => refusal(el)?.variant).toBe("floating-dismissible");
    expect(refusal(el)?.message).toBe(RESTARTED_EN);
    expect(refusal(el)?.tone).toBe("error");
  });

  it("shows the missing-file words, and starts no download, when the file is gone by Download", async () => {
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
    const { el, startDownload, api } = await openReadyNotice(background);
    const foreground = (api.getTaxOfficeMonthDownload as Mock).mockResolvedValue(none);
    saveButton(el)!.click();
    await expect.poll(() => refusal(el)?.message).toBe(MISSING_EN);
    expect(foreground).toHaveBeenCalledOnce();
    expect(refusal(el)?.variant).toBe("floating-dismissible");
    expect(refusal(el)?.tone).toBe("error");
    expect(refusal(el)!.querySelector("[data-test=tax-office-save]")).toBeNull();
    expect(startDownload).not.toHaveBeenCalled();
    await expect
      .poll(() => refusal(el)!.getBoundingClientRect().top)
      .toBeGreaterThanOrEqual(monthButton(el)!.getBoundingClientRect().bottom);
    refusal(el)!.shadowRoot!.querySelector("wt-icon-button")!.click();
    await expect.poll(() => refusal(el)).toBeNull();
  });

  it("sends every read through the background client, the first included", async () => {
    const background = vi.fn().mockResolvedValue(none);
    const { api, liveData, foreground } = shellApi(background);
    await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    changed(liveData);
    await expect.poll(() => background.mock.calls.length).toBe(2);
    expect(foreground).not.toHaveBeenCalled();
  });

  it.each([
    ["open", false],
    ["closed", true],
  ])(
    "shows the next sign-in nothing of the last one's file, with its notice %s at sign-out",
    async (_case, closeFirst) => {
      const background = vi
        .fn()
        .mockResolvedValueOnce(building("b1"))
        .mockResolvedValueOnce(ready("b1"))
        .mockResolvedValueOnce(ready("b1"))
        .mockResolvedValue(failed("b9"));
      const { el } = await openReadyNotice(background);
      if (closeFirst) {
        closeButton(el).click();
        await expect.poll(() => toast(el).open).toBe(false);
      }
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
      await expect.poll(() => login(el)).not.toBeNull();
      signIn(el);
      await expect.poll(() => background.mock.calls.length).toBe(4);
      await flush(el);
      expect(login(el)).toBeNull();
      expect(toast(el).open).toBe(false);
    },
  );

  it("shows a file's notice once when the screen's request answer arrives after a read saw it ready", async () => {
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
    const { el, liveData } = await openReadyNotice(background);
    closeButton(el).click();
    await expect.poll(() => toast(el).open).toBe(false);
    requested(el, building());
    changed(liveData);
    await expect.poll(() => background.mock.calls.length).toBeGreaterThan(3);
    await flush(el);
    expect(toast(el).open).toBe(false);
  });

  it("returns keyboard focus to where it was when the notice is closed from the keyboard", async () => {
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
    const { el } = await openReadyNotice(background);
    const accountMenu = el.shadowRoot!.querySelector<HTMLElement>("[data-test=account-menu]")!;
    accountMenu.focus();
    closeButton(el).focus();
    closeButton(el).click();
    await expect.poll(() => toast(el).open).toBe(false);
    await flush(el);
    expect(el.shadowRoot!.activeElement).toBe(accountMenu);
  });

  it.each([
    ["the download starts", ready()],
    ["the file is gone", none],
  ])(
    "returns keyboard focus to where it was when Download is pressed and %s",
    async (_case, current) => {
      const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
      const { el } = await openReadyNotice(background, {});
      (el.api.getTaxOfficeMonthDownload as Mock).mockResolvedValue(current);
      const accountMenu = el.shadowRoot!.querySelector<HTMLElement>("[data-test=account-menu]")!;
      accountMenu.focus();
      const press = saveButton(el)!.shadowRoot!.querySelector("button")!;
      press.focus();
      press.click();
      await expect.poll(() => saveButton(el)).toBeNull();
      await flush(el);
      expect(el.shadowRoot!.activeElement).toBe(accountMenu);
    },
  );

  it.each([
    ["the file is gone", none],
    ["another file is being prepared", building("b2")],
    ["another tab took it", { ...ready(), fileRequestedByYou: true }],
  ])("closes the ready notice when %s", async (_case, next) => {
    const background = vi
      .fn()
      .mockResolvedValueOnce(building())
      .mockResolvedValueOnce(ready())
      .mockResolvedValueOnce(ready())
      .mockResolvedValue(next);
    const { el, liveData } = await openReadyNotice(background);
    changed(liveData);
    await expect.poll(() => toast(el).open).toBe(false);
  });

  it("closes the ready notice once the Invoices screen downloaded that same file", async () => {
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
    const { el } = await openReadyNotice(background);
    const saved = (id: string) =>
      el.shadowRoot!.querySelector(".shell")!.dispatchEvent(
        new CustomEvent("tax-office-month-settled", {
          detail: { id },
          bubbles: true,
          composed: true,
        }),
      );
    saved("b0");
    await flush(el);
    expect(toast(el).open).toBe(true);
    saved("b1");
    await expect.poll(() => toast(el).open).toBe(false);
  });

  it("takes the Invoices screen's ready line away once the notice's Download took it", async () => {
    history.replaceState(null, "", "/invoices");
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
    const { el } = await openReadyNotice(background);
    await expect.poll(() => screenSave(el)).not.toBeNull();
    expect(monthLine(el)!.textContent).toContain(READY_LINE_EN);
    saveButton(el)!.click();
    await expect.poll(() => monthLine(el)).toBeNull();
  });

  it("says how far the file had got when the box ran short of space, and offers an administrator's sign-in to a session that cannot open Backups", async () => {
    const background = vi
      .fn()
      .mockResolvedValueOnce(building())
      .mockResolvedValue(failed("b1", "2026-03", ranOut));
    history.replaceState(null, "", "/invoices");
    const { api, liveData } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => monthButton(el)).not.toBeNull();
    changed(liveData);
    await expect.poll(() => monthLine(el)?.querySelector(".form-message")).toBeTruthy();
    monthLine(el)!.style.marginBottom = "200vh";
    monthLine(el)!.nextElementSibling!.scrollIntoView();
    await expect.poll(() => refusal(el)?.variant).toBe("floating-dismissible");
    expect(refusal(el)?.message).toBe(RAN_OUT_EN);
    expect(refusal(el)?.tone).toBe("error");
    expect(refusal(el)!.querySelector("[data-test=toast-go-to-backups]")).toBeNull();
    const signInButton = refusal(el)!.querySelector<HTMLElement>(
      "[data-test=toast-admin-sign-in]",
    )!;
    expect(signInButton.textContent!.trim()).toBe("Sign in as an administrator");
    signInButton.click();
    await expect.poll(() => login(el)).not.toBeNull();
    expect(api.logout).toHaveBeenCalledOnce();
    expect(location.pathname).toBe("/backup");
  });

  async function mountWithBackupAccess(overrides = {}) {
    const background = vi
      .fn()
      .mockResolvedValueOnce(building())
      .mockResolvedValue(failed("b1", "2026-03", ranOut));
    const { api, liveData } = shellApi(
      background,
      ["venue.view", "invoice.inspect", "system.manage"],
      undefined,
      "en-GB",
      {
        getBackupStatus: vi.fn().mockResolvedValue({
          enabled: false,
          isPrimary: true,
          loadErrorCode: null,
          destinations: [],
          backupStatus: { configured: false },
          archiveUnderCurrentKey: false,
          recoveryKeySet: true,
          recoveryKeyTooShort: false,
        }),
        getStreamSettings: vi.fn().mockResolvedValue({
          isPrimary: true,
          configured: false,
          bucket: null,
          status: { state: "off" },
          recoveryKeySet: true,
          keyFingerprint: null,
        }),
        ...overrides,
      },
    );
    const { el } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    return { el, api, liveData };
  }

  it("keeps the backup sign-in above the month refusal on Scheduled backup", async () => {
    history.replaceState(null, "", "/backup/view/scheduled");
    const { el, liveData } = await mountWithBackupAccess({
      getBackupStatus: vi.fn().mockRejectedValue({ code: "authorization.not_permitted" }),
    });
    changed(liveData);
    const button = () =>
      el
        .shadowRoot!.querySelector("dashboard-backup-screen")
        ?.shadowRoot?.querySelector("[data-test=backup-admin-sign-in]");
    await expect.poll(button).toBeTruthy();
    await expect
      .poll(() => refusal(el)?.getBoundingClientRect().top)
      .toBeGreaterThanOrEqual(button()!.getBoundingClientRect().bottom);
  });

  it("dismisses the month refusal when its page button opens Backups", async () => {
    history.replaceState(null, "", "/invoices");
    const { el, liveData } = await mountWithBackupAccess();
    changed(liveData);
    const action = () =>
      monthLine(el)?.querySelector<HTMLElement>("[data-test=space-go-to-backups]");
    await expect.poll(action).toBeTruthy();
    action()!.click();
    await expect.poll(() => el.shadowRoot!.querySelector("dashboard-backup-screen")).toBeTruthy();
    await flush(el);
    expect(refusal(el)).toBeNull();
  });

  it("offers Backups itself on the low-disk notice to a session that can open it", async () => {
    const { el, api, liveData } = await mountWithBackupAccess();
    changed(liveData);
    await expect.poll(() => refusal(el)?.variant).toBe("floating-dismissible");
    expect(refusal(el)!.querySelector("[data-test=toast-admin-sign-in]")).toBeNull();
    const goToBackups = () =>
      refusal(el)!.querySelector<HTMLElement>("[data-test=toast-go-to-backups]");
    const start = location.pathname;
    for (const path of ["/backup", start]) {
      history.replaceState(null, "", path);
      dispatchEvent(new PopStateEvent("popstate"));
      await expect.poll(() => goToBackups() !== null).toBe(path === start);
      expect(refusal(el)?.message).toBe(RAN_OUT_EN);
      if (path === "/backup") {
        const front = () =>
          el
            .shadowRoot!.querySelector("dashboard-backup-screen")
            ?.shadowRoot?.querySelector("dashboard-backup-front")?.shadowRoot;
        await expect
          .poll(() => front()?.querySelector("[data-test=backup-admin-sign-in]"))
          .toBeTruthy();
        for (const control of ["h1", "[data-test=backup-admin-sign-in]"])
          await expect
            .poll(() => refusal(el)!.getBoundingClientRect().top)
            .toBeGreaterThanOrEqual(
              front()!.querySelector(control)!.getBoundingClientRect().bottom,
            );
      }
    }
    const goTo = goToBackups()!;
    expect(goTo?.textContent?.trim()).toBe(goToLabel("backup"));
    goTo.click();
    await expect.poll(() => location.pathname).toBe("/backup");
    expect(api.logout).not.toHaveBeenCalled();
    expect(toast(el).open).toBe(false);
  });

  it("downloads a file that turned ready before the request's own answer arrived", async () => {
    history.replaceState(null, "", "/invoices/from/2026-03-01/to/2026-03-31");
    let answer!: (view: MonthDownloadDto) => void;
    const requestTaxOfficeMonth = vi.fn(
      () => new Promise<MonthDownloadDto>((resolve) => (answer = resolve)),
    );
    const background = vi.fn().mockResolvedValueOnce(none).mockResolvedValue(ready("early"));
    const { api, liveData } = shellApi(background, ["invoice.inspect"], undefined, "en-GB", {
      requestTaxOfficeMonth,
    });
    const { el, startDownload } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    await expect.poll(() => monthButton(el)).not.toBeNull();
    monthButton(el)!.click();
    await expect.poll(() => requestTaxOfficeMonth.mock.calls.length).toBe(1);
    changed(liveData);
    await expect.poll(() => background.mock.calls.length).toBe(2);
    await flush(el);
    expect(monthLine(el)).toBeNull();
    answer(building("early"));
    await expect.poll(() => startDownload.mock.calls).toEqual([[fileUrl("early")]]);
    expect(monthLine(el)).toBeNull();
    expect(toast(el).open).toBe(false);
  });

  it("reads the month file once for the notice and the Invoices screen, and the screen shows what it read", async () => {
    history.replaceState(null, "", "/invoices");
    monthPress.remember("b1");
    const background = vi.fn().mockResolvedValue(building());
    const { api, foreground } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => monthLine(el)?.textContent?.trim()).toBe(MAKING_LINE_EN);
    await flush(el);
    expect(background).toHaveBeenCalledOnce();
    expect(foreground).not.toHaveBeenCalled();
  });

  it("reads a session's month file only at the slow pace while nothing of theirs is being prepared", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const background = vi.fn().mockResolvedValue(ready());
    const { api } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    vi.advanceTimersByTime(59_999);
    await flush(el);
    expect(background).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1);
    await expect.poll(() => background.mock.calls.length).toBe(2);
  });

  it("stops the quick reads once the file being prepared is ready", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
    const { api } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    vi.advanceTimersByTime(10_000);
    await expect.poll(() => background.mock.calls.length).toBe(2);
    await tenSeconds(el);
    await expect.poll(() => toast(el).open).toBe(true);
    vi.advanceTimersByTime(30_000);
    await flush(el);
    // The third is the look before the offer.
    expect(background).toHaveBeenCalledTimes(3);
  });

  it("makes no quick reads when the first invoice-file read fails", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const background = vi.fn().mockRejectedValue({ code: "connection.failed" });
    const { api } = shellApi(background);
    const { el } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    await flush(el);
    vi.advanceTimersByTime(30_000);
    await flush(el);
    expect(background).toHaveBeenCalledOnce();
  });

  it("leaves a building file to the live stream while it is connected", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const background = vi.fn().mockResolvedValue(building());
    const { api, liveData } = shellApi(background);
    liveData.setConnected(true);
    const { el } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    vi.advanceTimersByTime(30_000);
    await flush(el);
    expect(background).toHaveBeenCalledOnce();
  });

  it("never reads the file's state for a session without invoice.inspect", async () => {
    const background = vi.fn().mockResolvedValue(ready());
    const { api, foreground } = shellApi(background, []);
    const { el } = await mount(api);
    await expect.poll(() => (api.getDiskStop as Mock).mock.calls.length).toBe(1);
    await flush(el);
    expect(background).not.toHaveBeenCalled();
    expect(foreground).not.toHaveBeenCalled();
  });
});

describe("the month's file downloading by itself", () => {
  const requestedAlready = (id: string): MonthDownloadDto => ({
    ...ready(id),
    fileRequestedByYou: true,
  });
  /** The shell on Invoices, its answers changed by `shows`. */
  async function open(first: MonthDownloadDto, making = "b1") {
    fakeClock();
    history.replaceState(null, "", "/invoices/from/2026-03-01/to/2026-03-31");
    const background = vi.fn().mockResolvedValue(first);
    const { api, liveData } = shellApi(
      background,
      ["venue.view", "invoice.inspect"],
      undefined,
      "en-GB",
      { requestTaxOfficeMonth: vi.fn().mockResolvedValue(building(making)) },
    );
    const mounted = await mount(api);
    await expect.poll(() => monthButton(mounted.el)).not.toBeNull();
    const shows = async (view: MonthDownloadDto) => {
      const reads = background.mock.calls.length;
      background.mockResolvedValue(view);
      changed(liveData);
      while (background.mock.calls.length === reads) await flush(mounted.el);
      await flush(mounted.el);
      await screen(mounted.el)?.updateComplete;
    };
    return { ...mounted, shows };
  }

  it("downloads once, in the tab that pressed, on whatever page the person has gone to", async () => {
    const { el, startDownload, shows } = await open(none, "once");
    monthButton(el)!.click();
    await expect.poll(() => monthLine(el)?.textContent?.trim()).toBe(MAKING_LINE_EN);
    history.pushState(null, "", "/alerts");
    dispatchEvent(new PopStateEvent("popstate"));
    await expect.poll(() => screen(el)).toBeNull();
    await shows(ready("once"));
    await expect.poll(() => startDownload.mock.calls).toEqual([[fileUrl("once")]]);
    await shows(requestedAlready("once"));
    await tenSeconds(el);
    await shows(none);
    expect(startDownload).toHaveBeenCalledOnce();
    expect(toast(el).open).toBe(false);
  });

  it("shows only the spinner button, takes nothing and tells of no restart in a tab that did not press", async () => {
    const { el, startDownload, shows } = await open(building("other"));
    expect(monthButton(el)!.textContent!.trim()).toBe("Preparing March 2026…");
    expect(monthLine(el)).toBeNull();
    await shows(ready("other"));
    expect(monthLine(el)).toBeNull();
    // The other tab took a small file whole before this one looked.
    await shows(building("small"));
    await shows(none);
    expect(monthLine(el)).toBeNull();
    expect(toast(el).open).toBe(false);
    expect(startDownload).not.toHaveBeenCalled();
  });

  it("starts nothing in a copy of the tab that pressed, while the first holds the file", async () => {
    let release!: () => void;
    void navigator.locks.request(
      "waitron-tax-office-download-copied",
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    onTestFinished(() => release());
    monthPress.remember("copied");
    const { startDownload, shows } = await open(building("copied"));
    const locks = vi.spyOn(navigator.locks, "request");
    await shows(ready("copied"));
    await expect.poll(() => locks).toHaveBeenCalledOnce();
    await locks.mock.results[0]!.value;
    expect(startDownload).not.toHaveBeenCalled();
  });

  it("offers the file on the page and in the notice ten seconds after its download broke off", async () => {
    const { el, shows } = await open(requestedAlready("b1"));
    expect(monthLine(el)).toBeNull();
    expect(toast(el).open).toBe(false);
    await shows(ready());
    vi.advanceTimersByTime(9_999);
    await flush(el);
    expect(monthLine(el)).toBeNull();
    vi.advanceTimersByTime(1);
    await expect.poll(() => toast(el).open).toBe(true);
    expect(monthLine(el)!.textContent).toContain(READY_LINE_EN);
    expect(screenSave(el)!.textContent!.trim()).toBe("Download (1\u00a0kB)");
    closeButton(el).click();
    await expect.poll(() => toast(el).open).toBe(false);
    expect(monthLine(el)).not.toBeNull();
  });

  it("closes an open notice as soon as another file takes its file's place, and offers that one after its ten seconds", async () => {
    const { el, shows } = await open(ready("march"));
    await expect.poll(() => toast(el).open).toBe(true);
    await shows(ready("april", "2026-04"));
    expect(toast(el).open).toBe(false);
    expect(monthLine(el)).toBeNull();
    await tenSeconds(el);
    await expect.poll(() => toast(el).open).toBe(true);
    expect(toast(el).message).toBe(offerWords("2026-04"));
  });

  it("without the live stream, looks every ten seconds while the file is sent, and offers it ten seconds after seeing the download broke off", async () => {
    fakeClock();
    const background = vi
      .fn()
      .mockResolvedValueOnce(requestedAlready("b1"))
      .mockResolvedValueOnce(requestedAlready("b1"))
      .mockResolvedValue(ready());
    const { el } = await mount(shellApi(background).api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    await tenSeconds(el);
    expect(background).toHaveBeenCalledTimes(2);
    await tenSeconds(el);
    expect(background).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(9_999);
    await flush(el);
    expect(toast(el).open).toBe(false);
    vi.advanceTimersByTime(1);
    await expect.poll(() => toast(el).open).toBe(true);
    expect(toast(el).message).toBe(READY_EN);
  });

  it("leaves a file being sent to the live stream while it is connected", async () => {
    fakeClock();
    const background = vi.fn().mockResolvedValue(requestedAlready("b1"));
    const { api, liveData } = shellApi(background);
    liveData.setConnected(true);
    const { el } = await mount(api);
    await expect.poll(() => background.mock.calls.length).toBe(1);
    await flush(el);
    vi.advanceTimersByTime(30_000);
    await flush(el);
    expect(background).toHaveBeenCalledOnce();
  });

  it("offers the file, with no unhandled error, in a browser without Web Locks", async () => {
    const unhandled: unknown[] = [];
    const caught = (event: PromiseRejectionEvent) => {
      event.preventDefault();
      unhandled.push(event.reason);
    };
    window.addEventListener("unhandledrejection", caught);
    onTestFinished(() => window.removeEventListener("unhandledrejection", caught));
    vi.spyOn(navigator, "locks", "get").mockReturnValue(undefined as unknown as LockManager);
    monthPress.remember("lockless");
    const { el, startDownload, shows } = await open(building("lockless"));
    await shows(ready("lockless"));
    await tenSeconds(el);
    await expect.poll(() => toast(el).open).toBe(true);
    expect(startDownload).not.toHaveBeenCalled();
    expect(unhandled).toEqual([]);
  });

  it("gives another person who signs in on the tab neither the file nor its notice", async () => {
    monthPress.remember("theirs");
    const { el, startDownload, shows } = await open(building("theirs"));
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=logout]")!.click();
    await expect.poll(() => login(el)).not.toBeNull();
    expect(monthPress.here("theirs")).toBe(false);
    signIn(el);
    await expect.poll(() => login(el)).toBeNull();
    await shows(none);
    expect(startDownload).not.toHaveBeenCalled();
    expect(toast(el).open).toBe(false);
  });
});

describe("where the shell draws the notice", () => {
  const alert = {
    key: "incident:1",
    kind: "event",
    code: "payment.refund_unresolved",
    params: { amount: "12.50", paymentRef: "pi_1" },
    severity: "warning",
    since: "2026-09-14T12:00:00.000Z",
    area: "payments",
  };
  const alertToast = (el: DashboardApp) =>
    el.shadowRoot!.querySelector<WtToast>("[data-test=alert-toast]")!;
  const boxOf = (notice: WtToast) =>
    notice.shadowRoot!.querySelector(".toast")!.getBoundingClientRect();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  afterEach(async () => {
    await page.viewport(viewport.width, viewport.height);
  });

  it.each([1280, 390])(
    "stacks the notice under the alerts pop-up at %i px, over the page rather than pushing it down",
    async (width) => {
      await page.viewport(width, 844);
      history.replaceState(null, "", "/invoices");
      const listAlerts = vi
        .fn()
        .mockResolvedValueOnce({ visible: true, alerts: [] })
        .mockResolvedValue({ visible: true, alerts: [alert] });
      const background = vi.fn().mockResolvedValueOnce(building()).mockResolvedValue(ready());
      const { api, liveData } = shellApi(
        background,
        ["venue.view", "invoice.inspect"],
        undefined,
        "en-GB",
        { listAlerts },
      );
      const { el } = await mount(api);
      await expect.poll(() => background.mock.calls.length).toBe(1);
      await expect.poll(() => listAlerts.mock.calls.length).toBe(1);
      await flush(el);
      const layout = el.shadowRoot!.querySelector<HTMLElement>(".layout")!;
      const layoutTop = layout.getBoundingClientRect().top;
      liveData.invalidate([{ type: "incidents", id: "new" }]);
      fakeClock();
      changed(liveData);
      await expect.poll(() => background.mock.calls.length).toBe(2);
      await tenSeconds(el);
      await expect.poll(() => alertToast(el).open && toast(el).open).toBe(true);
      await alertToast(el).updateComplete;
      await toast(el).updateComplete;
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      expect(layout.getBoundingClientRect().top).toBe(layoutTop);
      const first = boxOf(alertToast(el));
      const second = boxOf(toast(el));
      expect(second.top).toBeGreaterThanOrEqual(first.bottom);
      for (const [notice, box] of [
        [alertToast(el), first],
        [toast(el), second],
      ] as const) {
        const hit = el.shadowRoot!.elementFromPoint(
          box.left + box.width / 2,
          box.top + box.height / 2,
        );
        expect(hit?.closest("wt-toast")).toBe(notice);
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(window.innerWidth);
      }
      // The stack's empty parts, between the two and beside the narrower one, leave the page pressable.
      const empty: [number, number][] = [
        [second.left + second.width / 2, (first.bottom + second.top) / 2],
      ];
      if (second.left - first.left > 8)
        empty.push([(first.left + second.left) / 2, second.top + second.height / 2]);
      if (width === 1280) expect(empty).toHaveLength(2);
      for (const [x, y] of empty) {
        const hit = el.shadowRoot!.elementFromPoint(x, y);
        expect(hit).not.toBeNull();
        expect(hit!.closest(".toast-stack")).toBeNull();
      }

      const menu = el.shadowRoot!.querySelector("[data-test=account-menu]")!;
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      await expect.poll(() => alertToast(el).shadowRoot!.querySelector(".toast")).toBeNull();
      expect(alertToast(el)).toMatchObject({ open: true, held: true });
      const stack = toast(el).parentElement!.getBoundingClientRect();
      expect(boxOf(toast(el)).top).toBeCloseTo(stack.top);
    },
  );
});
