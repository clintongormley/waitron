import { expectAtEdges } from "../../test/page-layout.js";
import "../till-app-icons.js";
import { modeBadge } from "../widgets/floor-clock-controls.js";
import { PERSON_HEADER } from "@waitron/shared";
import type { WtWaitronLockup } from "@waitron/ui/src/components/wt-waitron-lockup.js";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  chooseTheme,
  currentVenueLogo,
  startVenueTheme,
  THEME_STORAGE_KEY,
  VENUE_THEME_STORAGE_KEY,
  type WtPoweredBy,
  type WtVenueLogo,
} from "@waitron/ui";
import { FIXTURE_ANSWER } from "@waitron/ui/test/venue-theme-fixture.js";
import { nextLogoLoad, png } from "@waitron/ui/test/venue-logo-fixture.js";
import { codeMessage } from "../i18n/codes.js";
import { staffNoticeText } from "../i18n/staff-notices.js";
import { catalogues } from "../i18n/strings.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import {
  blurAll,
  pageAt,
  resetPage,
  cleanupWidgets,
  mountWidget,
  textFieldsIn,
  tokenColour,
} from "../widgets/test-helpers.js";
import { TillLockScreen } from "./till-lock-screen.js";
import type { TillAccountVisit } from "./till-account-visit-screen.js";
import { TillApi } from "../api/client.js";
import type { StaffMember, StaffNotice } from "../api/device-session-api.js";
import { liveConnectionFixture } from "../../test/live-connection.js";
import { loadedAs } from "../../test/page-load.js";
import { clockState, deferred } from "../../test/clock-app.js";
import { hoursView } from "../../test/hours-fixtures.js";
import { attendanceInbox, attendancePrompt } from "../../test/attendance-fixtures.js";

const ana: StaffMember = { personId: "p1", displayName: "Ana" };
const ben: StaffMember = { personId: "p2", displayName: "Ben" };

function reloadVisitor(): void {
  loadedAs("reload");
  sessionStorage.setItem(
    "waitron.pageAccountVisit",
    JSON.stringify({ ...ben, idleBy: Date.now() + 30_000 }),
  );
  onTestFinished(() => {
    vi.restoreAllMocks();
    sessionStorage.removeItem("waitron.pageAccountVisit");
  });
}

function stubApi(
  overrides: Partial<Record<"listStaff" | "login" | "getLocales", unknown>> = {},
): TillApi {
  return {
    listStaff: vi.fn().mockResolvedValue([ana, ben]),
    login: vi.fn().mockResolvedValue({ personId: "p1", permissions: [], locale: null }),
    getLocales: vi.fn().mockResolvedValue({
      locales: [
        { code: "es-ES", label: "Spanish" },
        { code: "en-GB", label: "English" },
      ],
      venueDefault: "es-ES",
    }),
    ...overrides,
  } as unknown as TillApi;
}

/** A `setTimeout(0)` macrotask drains the microtask queue (promise resolution + Lit's batched update)
 * first. */
async function flush(el: TillLockScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function flushFake(el: TillLockScreen): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
  await el.updateComplete;
}

async function press(el: TillLockScreen, key: string): Promise<void> {
  const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
  await (pad as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
  await el.updateComplete;
}

async function type(el: TillLockScreen, keys: string): Promise<void> {
  for (const key of keys) await press(el, key);
}

const query = (el: TillLockScreen, selector: string) => el.shadowRoot!.querySelector(selector);
const click = (el: TillLockScreen, selector: string) => {
  const target = el.shadowRoot!.querySelector<HTMLElement>(selector)!;
  (target.matches("wt-menu-row") ? target.shadowRoot!.querySelector("button")! : target).click();
};

const visitDone = (el: TillLockScreen) =>
  query(el, "till-account-visit")?.shadowRoot?.querySelector<HTMLElement>("[data-visit-done]") ??
  null;

afterEach(() => {
  cleanupWidgets();
  // The remembered-operator key is real localStorage; wipe it so one test's write never preselects in
  // the next.
  try {
    localStorage.clear();
  } catch {
    // A storage-less environment (private window) — nothing to clear.
  }
});

describe("till-lock-screen", () => {
  it("retries a blocked order beep on the next reminder after a tap", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      deviceId: "till",
    });
    await flush(el);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const play = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockRejectedValueOnce(new DOMException("Blocked", "NotAllowedError"));
    onTestFinished(() => {
      vi.useRealTimers();
      play.mockRestore();
    });
    el.waitingTables = ["Table 12"];
    await flush(el);
    expect(play).toHaveBeenCalledTimes(1);
    expect(query(el, "till-notice-strip")).toBeVisible();
    await userEvent.click(query(el, '[data-person="p1"]')!);
    vi.advanceTimersByTime(20_000);
    expect(play).toHaveBeenCalledTimes(2);
    await expect(play.mock.results[1]!.value).resolves.toBeUndefined();
  });

  it("shows the waiting order above a long staff list across the full sign-in width", async () => {
    onTestFinished(resetPage);
    await pageAt(390, 667);
    const staff = Array.from({ length: 14 }, (_, i) => ({
      personId: String(i),
      displayName: "Staff " + (i + 1),
    }));
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ listStaff: async () => staff }),
      deviceId: "till",
    });
    await flush(el);
    el.waitingTables = ["Table 12"];
    await flush(el);
    const bar = query(el, "till-notice-strip")!;
    expect(bar.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      query(el, ".chooser-screen")!.getBoundingClientRect().top,
    );
    await expectAtEdges(bar, "waiting order");
  });

  it("shows all of Review above the PIN keys on a short phone", async () => {
    onTestFinished(resetPage);
    await pageAt(390, 667);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      deviceId: "till",
    });
    await flush(el);
    click(el, '[data-person="p1"]');
    await flush(el);
    el.waitingTables = ["Table 12"];
    await flush(el);
    const button = query(el, "till-notice-strip")!.shadowRoot!.querySelector("wt-button")!;
    expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      query(el, ".pin-notices")!.getBoundingClientRect().bottom,
    );
  });

  it("keeps the keys still while typing a PIN", async () => {
    onTestFinished(resetPage);
    await pageAt(390, 844);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      deviceId: "till",
    });
    await flush(el);
    click(el, '[data-person="p1"]');
    await flush(el);
    await press(el, "1");
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const keys = () =>
      Array.from(query(el, "till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]"), (key) =>
        key.getBoundingClientRect().toJSON(),
      );
    const before = keys();
    expect(before.filter((key) => key.width > 0 && key.height > 0)).toHaveLength(12);
    const buzz = vi.spyOn(navigator, "vibrate").mockReturnValue(false);
    onTestFinished(() => {
      vi.useRealTimers();
      buzz.mockRestore();
    });
    el.waitingTables = ["Table 12"];
    await flush(el);
    expect(keys()).toEqual(before);
    expect(query(el, "till-notice-strip")).toBeNull();
    expect(buzz.mock.calls).toEqual([[200]]);
    vi.advanceTimersByTime(19_999);
    el.waitingTables = ["Table 12"];
    await flush(el);
    expect(buzz).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(buzz.mock.calls).toEqual([[200], [200]]);
    await press(el, "backspace");
    await flush(el);
    expect(query(el, "till-notice-strip")).toBeVisible();
    buzz.mockClear();
    el.waitingTables = ["Table 12", "Table 13"];
    await flush(el);
    expect(buzz.mock.calls).toEqual([[200]]);
    el.waitingTables = [];
    await flush(el);
    vi.advanceTimersByTime(20_000);
    expect(buzz).toHaveBeenCalledTimes(1);
    el.waitingTables = ["Table 14"];
    await flush(el);
    el.remove();
    vi.advanceTimersByTime(20_000);
    expect(buzz).toHaveBeenCalledTimes(2);
  });

  it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
    "shows a failed recovery email and the wait in the code prompt’s place in %s",
    async (locale) => {
      const previous = currentLocale();
      onTestFinished(() => setLocale(previous));
      onTestFinished(resetPage);
      setLocale(locale);
      await pageAt(390, 844);
      const api = Object.assign(stubApi(), {
        recoverPin: vi
          .fn()
          .mockRejectedValueOnce({ code: "account_action.delivery_unavailable" })
          .mockRejectedValue({ code: "account_action.rate_limited", retryAfterSeconds: 30 }),
      });
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api,
        deviceId: "till",
      });
      await flush(el);
      click(el, '[data-person="p1"]');
      await el.updateComplete;
      click(el, ".recovery-link");
      await flush(el);
      expect(query(el, '.pin-line [role="alert"]')?.textContent).toBe(
        t("pin_recovery.mail_unavailable"),
      );
      expect(query(el, '.pin-line [role="status"]')?.textContent).toBe("");
      expect(query(el, ".form-message")).toBeNull();
      const keyTop = () => query(el, ".pad-wrap")!.getBoundingClientRect().top;
      const before = keyTop();
      click(el, ".recovery-link");
      await flush(el);
      expect(keyTop()).toBe(before);
      expect(query(el, '.pin-line [role="alert"]')?.textContent).toBe(t("pin_recovery.too_many"));
      expect(query(el, '.pin-line [aria-hidden="true"]')?.textContent).toBe("30 s");
      expect(query(el, ".pad-wrap[inert]")).not.toBeNull();
    },
  );

  it("asks for the invitation digits and names a failed resend as email", async () => {
    const previous = currentLocale();
    onTestFinished(() => setLocale(previous));
    setLocale("en-GB");
    const api = Object.assign(
      stubApi({ listStaff: vi.fn().mockResolvedValue([{ ...ana, invitation: true }]) }),
      {
        recoverPin: vi.fn().mockRejectedValue({ code: "account_action.delivery_unavailable" }),
      },
    );
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    await page.getByRole("button", { name: ana.displayName, exact: true }).click();
    expect
      .soft(query(el, '.pin-line [role="status"]')?.textContent)
      .toBe("Type the six digits from your invitation");
    await page.getByRole("button", { name: "Send a new code", exact: true }).click();
    await flush(el);
    expect(query(el, '.pin-line [role="alert"]')?.textContent).toBe("The email could not be sent.");
  });

  it.each(["immediately", "after a failed sign-in", "after Forgot PIN"] as const)(
    "signs an invited colleague in %s after they set a PIN",
    async (outcome) => {
      const requests: string[] = [];
      let signIns = 0;
      const api = new TillApi("", async (url, init) => {
        if (url === "/api/staff?includeInvitations=true")
          return Response.json([{ ...ana, invitation: true }]);
        const body = JSON.parse(String(init?.body)) as {
          personId: string;
          code?: string;
          pin?: string;
        };
        if (url === "/api/session/pin-recovery/request") {
          requests.push("resend");
          return new Response(null, { status: 202 });
        }
        if (url === "/api/session/pin-recovery/check" && body.code === "021346") {
          requests.push("check");
          return new Response(null, { status: 204 });
        }
        if (url === "/api/session/pin-recovery/check" && body.code === "024680") {
          requests.push("check recovery");
          return new Response(null, { status: 204 });
        }
        if (
          url === "/api/session/pin-recovery/complete" &&
          body.code === "021346" &&
          body.pin === "1357"
        ) {
          requests.push("save");
          return new Response(null, { status: 204 });
        }
        if (
          url === "/api/session/pin-recovery/complete" &&
          body.code === "024680" &&
          body.pin === "2468"
        ) {
          requests.push("save recovery");
          return new Response(null, { status: 204 });
        }
        if (
          url === "/api/session" &&
          body.personId === ana.personId &&
          body.pin === (requests.includes("save recovery") ? "2468" : "1357")
        ) {
          requests.push("sign-in");
          if (++signIns === 1 && outcome !== "immediately") {
            return Response.json(
              { error: { code: "server.internal", params: {} } },
              { status: 500 },
            );
          }
          return Response.json({ personId: ana.personId, permissions: [], locale: null });
        }
        throw new Error(`Unexpected request: ${String(url)}`);
      });
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api,
        deviceId: "till",
      });
      const loggedIn = vi.fn();
      el.addEventListener("logged-in", (event) => loggedIn((event as CustomEvent).detail));
      await flush(el);
      click(el, '[data-person="p1"]');
      await flush(el);
      expect(query(el, ".recovery-back")).not.toBeNull();
      expect(requests).toEqual([]);
      query(el, ".recovery-back")!.dispatchEvent(new Event("wt-back"));
      await flush(el);
      expect(query(el, '[data-person="p1"]')).not.toBeNull();
      click(el, '[data-person="p1"]');
      await flush(el);
      await userEvent.keyboard("021346");
      for (const action of ["visit.next", "visit.save"] as const) {
        await userEvent.keyboard("1357");
        await page.getByRole("button", { name: t(action), exact: true }).click();
      }
      if (outcome !== "immediately") {
        await vi.waitFor(() =>
          expect(query(el, ".form-message")?.textContent).toContain(t("login.error")),
        );
        expect(query(el, '.pin-line [role="status"]')?.textContent).toBe(t("manager_pin.saved"));
        if (outcome === "after Forgot PIN") {
          click(el, ".recovery-link");
          await flush(el);
          await userEvent.keyboard("024680");
          for (const action of ["visit.next", "visit.save"] as const) {
            await userEvent.keyboard("2468");
            await page.getByRole("button", { name: t(action), exact: true }).click();
          }
          expect(query(el, '.pin-line [role="status"]')?.textContent).toBe(t("visit.pin_changed"));
          await type(el, "2468");
        } else {
          click(el, ".cancel");
          await flush(el);
          click(el, '[data-person="p1"]');
          await flush(el);
          expect(query(el, ".recovery-back")).toBeNull();
          expect(query(el, '.pin-line [role="status"]')?.textContent).toBe(t("login.enter_pin"));
          await type(el, "1357");
        }
        click(el, ".submit");
      }
      await vi.waitFor(() => expect(loggedIn).toHaveBeenCalledWith(expect.objectContaining(ana)));
      expect(requests).toEqual([
        "check",
        "save",
        "sign-in",
        ...(outcome === "after Forgot PIN" ? ["resend", "check recovery", "save recovery"] : []),
        ...(outcome === "immediately" ? [] : ["sign-in"]),
      ]);
    },
  );

  it("asks for a fresh code and PIN if the code expires while saving", async () => {
    const api = Object.assign(stubApi(), {
      recoverPin: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce({ code: "account_action.invalid" }),
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    await flush(el);
    click(el, '[data-person="p1"]');
    await el.updateComplete;
    click(el, ".recovery-link");
    await flush(el);
    await userEvent.keyboard("024680");
    for (const action of ["visit.next", "visit.save"] as const) {
      await userEvent.keyboard("1357");
      await page.getByRole("button", { name: t(action), exact: true }).click();
    }
    expect(query(el, '.pin-line [role="alert"]')?.textContent).toBe(t("pin_recovery.invalid"));
    expect(query(el, ".email-code")?.textContent?.trim()).toBe("");
    await userEvent.keyboard("123456");
    await expect.element(page.getByText(t("visit.new_pin"))).toBeVisible();
  });

  it("shows the wait when saving the recovered PIN is rate limited", async () => {
    const api = Object.assign(stubApi(), {
      recoverPin: vi
        .fn()
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue({ code: "account_action.rate_limited", retryAfterSeconds: 30 }),
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    await flush(el);
    click(el, '[data-person="p1"]');
    await el.updateComplete;
    click(el, ".recovery-link");
    await flush(el);
    await userEvent.keyboard("024680");
    for (const action of ["visit.next", "visit.save"] as const) {
      await userEvent.keyboard("1357");
      await page.getByRole("button", { name: t(action), exact: true }).click();
    }
    expect(query(el, ".form-message span[aria-hidden=true]")?.textContent).toBe("30 s");
    expect(query(el, ".pad-wrap[inert]")).not.toBeNull();
    expect(query(el, ".form-message")?.textContent).toContain(
      codeMessage("account_action.rate_limited"),
    );
  });

  it.each([
    ["the code step", "check", ".recovery-link"],
    ["the new PIN's second step", "complete", ".actions"],
  ] as const)(
    "keeps PIN recovery's refusal on %s 16 px under the keys and 12 px over what follows",
    async (_, failing, next) => {
      const api = Object.assign(stubApi(), {
        recoverPin: vi.fn((step: string) =>
          step === failing
            ? Promise.reject({ code: "server.internal" })
            : Promise.resolve(undefined),
        ),
      });
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api,
        deviceId: "till",
      });
      await flush(el);
      click(el, '[data-person="p1"]');
      await el.updateComplete;
      click(el, ".recovery-link");
      await flush(el);
      await userEvent.keyboard("024680");
      if (failing === "complete")
        for (const action of ["visit.next", "visit.save"] as const) {
          await userEvent.keyboard("1357");
          await page.getByRole("button", { name: t(action), exact: true }).click();
        }
      await flush(el);
      const line = query(el, '.form-message[role="alert"]')!;
      expect(line.textContent).toContain(codeMessage("server.internal"));
      const box = line.getBoundingClientRect();
      expect(line.previousElementSibling!.className).toBe("pad-wrap");
      expect(box.top - line.previousElementSibling!.getBoundingClientRect().bottom).toBeCloseTo(
        16,
        0,
      );
      expect(line.nextElementSibling!.matches(next)).toBe(true);
      expect(line.nextElementSibling!.getBoundingClientRect().top - box.bottom).toBeCloseTo(12, 0);
    },
  );

  it.each(["sent", "refused"])(
    "a code %s after its person left recovery does not hold up the next person",
    async (outcome) => {
      const answer = deferred<void>();
      const recoverPin = vi.fn().mockReturnValueOnce(answer.promise).mockResolvedValue(undefined);
      const api = Object.assign(stubApi(), { recoverPin });
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api,
        deviceId: "till",
      });
      await flush(el);
      click(el, '[data-person="p1"]');
      await el.updateComplete;
      click(el, ".recovery-link");
      await el.updateComplete;
      query(el, ".recovery-back")!.dispatchEvent(new Event("wt-back"));
      await el.updateComplete;
      click(el, ".cancel");
      await el.updateComplete;
      if (outcome === "sent") answer.resolve();
      else answer.reject({ code: "account_action.rate_limited", retryAfterSeconds: 30 });
      await flush(el);
      click(el, '[data-person="p2"]');
      await el.updateComplete;
      click(el, ".recovery-link");
      await flush(el);
      expect(recoverPin.mock.calls.map(([step, { personId }]) => [step, personId])).toEqual([
        ["request", "p1"],
        ["request", "p2"],
      ]);
    },
  );

  it.each([false, true])("recovers a PIN from the selected person (visit: %s)", async (visit) => {
    const locale = currentLocale();
    onTestFinished(() => setLocale(locale));
    setLocale("en-GB");
    let advance = 0;
    const now = performance.now.bind(performance);
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now() + advance);
    onTestFinished(() => clock.mockRestore());
    const requests: unknown[] = [];
    let failSave!: (response: Response) => void;
    const failedSave = new Promise<Response>((resolve) => (failSave = resolve));
    let saves = 0;
    const api = new TillApi("", async (url, init) => {
      if (url === "/api/staff?includeInvitations=true") return Response.json([ana]);
      if (url === "/api/session/visit/staff") return Response.json([ben]);
      if (url === "/api/session")
        return Response.json(
          { error: { code: "pin.throttled", params: { retryAfterSeconds: 120 } } },
          { status: 429 },
        );
      const step = String(url).match(
        /^\/api\/session\/pin-recovery\/(request|check|complete)$/,
      )?.[1];
      if (!step) throw new Error(`Unexpected request: ${String(url)}`);
      const body = JSON.parse(String(init?.body)) as { code?: string };
      requests.push([step, body]);
      if (step === "check" && body.code !== "024680")
        return Response.json({ error: { code: "account_action.invalid" } }, { status: 400 });
      if (step === "complete" && !visit && ++saves === 1) return failedSave;
      return new Response(null, { status: step === "request" ? 202 : 204 });
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    const person = visit ? ben : ana;
    if (visit) await page.getByRole("button", { name: /Someone else/ }).click();
    await page.getByRole("button", { name: person.displayName, exact: true }).click();
    if (!visit) {
      await userEvent.keyboard("1357");
      await page.getByRole("button", { name: t("action.login") }).click();
      await expect.element(page.getByText(t("pin.throttled"))).toBeVisible();
    }
    await page.getByRole("button", { name: "Forgot PIN?" }).click();
    await expect.element(page.getByText("Type the code from your email")).toBeVisible();
    await userEvent.keyboard("111111");
    await expect
      .element(page.getByText("This code is incorrect or no longer valid."))
      .toBeVisible();
    expect(query(el, '.pin-line [role="alert"]')?.textContent).toBe(t("pin_recovery.invalid"));
    expect(query(el, ".email-code")?.textContent?.trim()).toBe("");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: "Forgot PIN?" }).click();
    await expect.element(page.getByRole("button", { name: /^Send a new code in/ })).toBeDisabled();
    advance = 61_000;
    await page.getByRole("button", { name: "Send a new code", exact: true }).click();
    await expect.element(page.getByText("Type the code from your email")).toBeVisible();
    await userEvent.keyboard("024680");
    await expect.element(page.getByRole("heading", { name: person.displayName })).toBeVisible();
    await expect.element(page.getByText(t("visit.new_pin"))).toBeVisible();
    await userEvent.keyboard("1357");
    await page.getByRole("button", { name: "Next", exact: true }).click();
    if (visit) {
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect.element(page.getByText(t("visit.new_pin"))).toBeVisible();
      await userEvent.keyboard("1357");
      await page.getByRole("button", { name: "Next", exact: true }).click();
    } else {
      await userEvent.keyboard("1358");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      const mismatch = query(el, '.pin-line [role="alert"]')!;
      expect(mismatch.textContent).toBe(t("visit.pin_mismatch"));
      expect(getComputedStyle(mismatch).color).toBe(
        tokenColour(el.shadowRoot!, "--wt-color-danger"),
      );
      expect(Number(getComputedStyle(mismatch).fontWeight)).toBeGreaterThanOrEqual(600);
      expect(el.shadowRoot!.querySelectorAll("[data-wrong] [data-pin-dot]")).toHaveLength(4);
      expect(query(el, "[data-pin-dot]")!.getBoundingClientRect().bottom).toBeLessThan(
        query(el, ".pad-wrap")!.getBoundingClientRect().top,
      );
      await userEvent.keyboard("1357");
      await page.getByRole("button", { name: "Next", exact: true }).click();
    }
    await userEvent.keyboard("1357");
    const save = page.getByRole("button", { name: "Save", exact: true });
    await save.click();
    if (!visit) {
      await expect.element(page.getByRole("button", { name: "Back", exact: true })).toBeDisabled();
      failSave(Response.json({ error: { code: "server.internal" } }, { status: 500 }));
      await expect.element(page.getByText("Request unsuccessful, please try again.")).toBeVisible();
      await save.click();
    }
    await expect.element(page.getByRole("button", { name: t("action.login") })).toBeVisible();
    await expect.element(page.getByText(t("visit.pin_changed"))).toBeVisible();
    expect(el.shadowRoot!.querySelector("till-account-visit")).toBeNull();
    expect(requests).toEqual([
      ["request", { personId: person.personId }],
      ["check", { personId: person.personId, code: "111111" }],
      ["request", { personId: person.personId }],
      ["check", { personId: person.personId, code: "024680" }],
      ...(!visit ? [["complete", { personId: person.personId, code: "024680", pin: "1357" }]] : []),
      ["complete", { personId: person.personId, code: "024680", pin: "1357" }],
    ]);
  });

  it("searches the paired till's PIN holders outside the regular sign-in list", async () => {
    const locale = currentLocale();
    onTestFinished(() => setLocale(locale));
    setLocale("en-GB");
    let resolveRoster!: (response: Response) => void;
    const roster = new Promise<Response>((resolve) => (resolveRoster = resolve));
    const api = new TillApi("", async (url) => {
      if (url === "/api/staff?includeInvitations=true") return Response.json([ana]);
      if (url === "/api/session/visit/staff") return roster;
      throw new Error(`Unexpected request: ${String(url)}`);
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    await expect.element(page.getByRole("button", { name: "Ana", exact: true })).toBeVisible();
    expect(query(el, '[data-person="p1"] wt-initials')).not.toBeNull();
    await expect
      .element(page.getByRole("button", { name: "Ben", exact: true }))
      .not.toBeInTheDocument();

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    click(el, ".someone-else");
    await flushFake(el);
    expect(query(el, ".read-list-shapes")).toBeNull();
    await vi.advanceTimersByTimeAsync(300);
    expect(
      query(el, ".read-list-shapes wt-placeholder")!.getBoundingClientRect().height,
    ).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(4700);
    expect(query(el, '[data-stage="waiting"]')).not.toBeNull();
    resolveRoster(Response.json([ana, ben]));
    await flushFake(el);
    vi.useRealTimers();
    await expect.element(page.getByRole("heading", { name: "Find yourself" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Ben", exact: true })).toBeVisible();
    await page.getByRole("searchbox", { name: "Type your name" }).fill("be", { timeout: 2000 });
    await expect
      .element(page.getByRole("button", { name: "Ana", exact: true }))
      .not.toBeInTheDocument();
    await page.getByRole("button", { name: "Back", exact: true }).click({ timeout: 2000 });
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(query(el, ".someone-else")));
    expect(query(el, '[data-person="p2"]')).toBeNull();
  });

  it.each(["Done", "idle"])("opens a limited visit and ends it on %s", async (end) => {
    const locale = currentLocale();
    onTestFinished(() => setLocale(locale));
    setLocale("en-GB");
    let endedVisitor: string | null = null;
    const activeVisitors: (string | null)[] = [];
    const api = new TillApi("", async (url, init) => {
      if (url === "/api/staff?includeInvitations=true") return Response.json([ana]);
      if (url === "/api/session/visit/staff") return Response.json([ben]);
      if (url === "/api/session/visit" && init?.method === "POST") {
        expect(JSON.parse(String(init.body))).toEqual({ personId: "p2", pin: "0123" });
        return Response.json({ personId: "p2", permissions: [], locale: null, visit: true });
      }
      if (url === "/api/session" && init?.method === "DELETE") {
        endedVisitor = new Headers(init.headers).get(PERSON_HEADER);
        return Response.json({ ok: true });
      }
      if (url === "/api/session/visit/activity" && init?.method === "POST") {
        activeVisitors.push(new Headers(init.headers).get(PERSON_HEADER));
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request: ${String(url)}`);
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    await page.getByRole("button", { name: "Someone else…" }).click({ timeout: 2000 });
    await page.getByRole("button", { name: "Ben", exact: true }).click({ timeout: 2000 });
    await type(el, "0123");
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    click(el, ".submit");
    await flushFake(el);
    await expect.element(page.getByRole("button", { name: "Done", exact: true })).toBeVisible();
    expect(query(el, '[data-person="p1"]')).toBeNull();
    if (end === "Done") await page.getByRole("button", { name: "Done" }).click({ timeout: 2000 });
    else {
      await vi.advanceTimersByTimeAsync(20_000);
      for (let tap = 0; tap < 4; tap++)
        visitDone(el)!.dispatchEvent(
          new PointerEvent("pointerdown", { bubbles: true, composed: true }),
        );
      await vi.advanceTimersByTimeAsync(500);
      expect(activeVisitors).toEqual(["p2"]);
      visitDone(el)!.dispatchEvent(
        new PointerEvent("pointerdown", { bubbles: true, composed: true }),
      );
      await vi.advanceTimersByTimeAsync(29_000);
      expect(activeVisitors).toEqual(["p2", "p2"]);
      expect(visitDone(el)).not.toBeNull();
      await vi.advanceTimersByTimeAsync(1000);
    }
    await flushFake(el);
    expect(loggedIn).not.toHaveBeenCalled();
    expect(endedVisitor).toBe("p2");
    expect(sessionStorage.getItem("waitron.pageAccountVisit")).toBeNull();
    expect(query(el, '[data-person="p1"]')).not.toBeNull();
  });

  it("reloads a limited visit, then confirms its PIN change in the till language", async () => {
    const locale = currentLocale();
    setLocale("en-GB");
    reloadVisitor();
    onTestFinished(() => setLocale(locale));
    let saved: unknown;
    const api = new TillApi("", async (url, init) => {
      if (url === "/api/staff?includeInvitations=true") return Response.json([ana]);
      if (url === "/api/session/visit/staff") return Response.json([ben]);
      if (new Headers(init?.headers).get(PERSON_HEADER) !== "p2")
        return new Response(null, { status: 401 });
      if (url === "/api/session" && init?.method === "GET")
        return Response.json({
          ...ben,
          permissions: [],
          locale: "es-ES",
          visit: true,
          telephone: null,
        });
      if (String(url).startsWith("/api/schedule/shifts?"))
        return Response.json([
          {
            id: "shift",
            startsAt: new Date(Date.now() - 3_600_000).toISOString(),
            endsAt: new Date(Date.now() + 3_600_000).toISOString(),
            description: "Kitchen",
            startsOffsetMinutes: 0,
            endsOffsetMinutes: 0,
            rosterVersionId: "rota",
          },
        ]);
      if (url === "/api/session/pin" && init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        if (body.currentPin === "1111")
          return Response.json({ error: { code: "pin.invalid", params: {} } }, { status: 401 });
        saved = body;
      }
      return new Response(null, { status: 204 });
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api,
      deviceId: "till",
      clockingAvailable: false,
    });
    const loggedIn = vi.fn();
    el.addEventListener("logged-in", loggedIn);
    await expect.element(page.getByText(/Kitchen/), { timeout: 2000 }).toBeVisible();
    expect(query(el, '[data-person="p1"]')).toBeNull();
    await page.getByRole("button", { name: "Cambiar PIN" }).click({ timeout: 2000 });
    await expect
      .element(page.getByRole("button", { name: "Listo", exact: true }))
      .not.toBeInTheDocument();
    const pad = query(el, "till-account-visit")!
      .shadowRoot!.querySelector("till-own-account-editor")!
      .shadowRoot!.querySelector("till-numeric-pad")!;
    const keyTop = pad.getBoundingClientRect().top;
    await blurAll();
    const deadline = () => JSON.parse(sessionStorage.getItem("waitron.pageAccountVisit")!).idleBy;
    const beforeTyping = deadline();
    await userEvent.keyboard("1111");
    expect(deadline()).toBeGreaterThan(beforeTyping);
    await page.getByRole("button", { name: "Siguiente" }).click({ timeout: 2000 });
    await page.getByRole("button", { name: "Atrás" }).click({ timeout: 2000 });
    await expect.element(page.getByRole("heading", { name: t("visit.current_pin") })).toBeVisible();
    for (const [digits, action] of [
      ["1111", "Siguiente"],
      ["4567", "Siguiente"],
      ["4567", "Guardar"],
    ]) {
      await userEvent.keyboard(digits!);
      await page.getByRole("button", { name: action, exact: true }).click({ timeout: 2000 });
    }
    await expect
      .element(page.getByText(t("pin.invalid"), { exact: true }), { timeout: 2000 })
      .toBeVisible();
    expect(
      pad.parentElement!.parentElement!.querySelectorAll("[data-wrong] [data-pin-dot]"),
    ).toHaveLength(4);
    expect(pad.getBoundingClientRect().top).toBe(keyTop);
    for (const [digits, action] of [
      ["0123", "Siguiente"],
      ["9999", "Siguiente"],
      ["4567", "Guardar"],
      ["4567", "Siguiente"],
      ["4567", "Guardar"],
    ]) {
      await userEvent.keyboard(digits!);
      await page.getByRole("button", { name: action, exact: true }).click({ timeout: 2000 });
    }
    await expect
      .element(page.getByText("PIN changed", { exact: true }), { timeout: 2000 })
      .toBeVisible();
    await page.getByRole("button", { name: "Someone else…" }).click({ timeout: 2000 });
    await page.getByRole("button", { name: "Back", exact: true }).click({ timeout: 2000 });
    await expect
      .element(page.getByText("PIN changed", { exact: true }), { timeout: 2000 })
      .not.toBeInTheDocument();
    expect(saved).toEqual({ currentPin: "0123", pin: "4567" });
    expect(loggedIn).not.toHaveBeenCalled();
  });

  it("uses the visitor's identity for clocking, phone changes and a day of hours", async () => {
    const locale = currentLocale();
    setLocale("en-GB");
    reloadVisitor();
    onTestFinished(() => setLocale(locale));
    let clock = {
      personId: "p2",
      businessDay: "2026-10-12",
      state: "out",
      lastEntryId: null as string | null,
      firstClockIn: true,
      shiftStart: null,
      breakStart: null,
    };
    const api = new TillApi("", async (url, init) => {
      if (url === "/api/staff?includeInvitations=true") return Response.json([ana]);
      if (new Headers(init?.headers).get(PERSON_HEADER) !== "p2")
        return new Response(null, { status: 401 });
      if (url === "/api/staff?everyone=true") return Response.json([ana, ben]);
      if (url === "/api/session")
        return Response.json({
          ...ben,
          permissions: [],
          locale: null,
          visit: true,
          telephone: null,
        });
      if (url === "/api/clock/state") return Response.json(clock);
      if (url === "/api/session/visit/activity") return new Response(null, { status: 204 });
      if (String(url).startsWith("/api/schedule/shifts?")) return Response.json([]);
      if (url === "/api/schedule/swaps" || url === "/api/schedule/absences")
        return Response.json([]);
      if (url === "/api/clock/in" && init?.method === "POST")
        return Response.json((clock = { ...clock, state: "working", lastEntryId: "entry" }));
      if (url === "/api/attendance/inbox")
        return Response.json({ ...attendanceInbox([]), personId: "p2" });
      if (url === "/api/attendance/hours?kind=week")
        return Response.json(hoursView({ personId: "p2", selection: { kind: "week" } }));
      if (url === "/api/attendance/day?date=2026-01-05")
        return Response.json({
          personId: "p2",
          date: "2026-01-05",
          revision: "revision",
          timeZone: "Europe/Madrid",
          record: { entries: [], sessions: [], closures: [], closedPeriodImpacts: [] },
          items: [],
        });
      if (url === "/api/session/phone" && init?.method === "PUT") {
        expect(JSON.parse(String(init.body))).toEqual({ telephone: "612 345 678" });
        return Response.json({ telephone: "612 345 678" });
      }
      throw new Error(`Unexpected request: ${String(url)}`);
    });
    const live = liveConnectionFixture();
    onTestFinished(() => live.connection.stop());
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api,
      deviceId: "till",
      live: live.connection,
    });
    await page.getByRole("button", { name: /^Clock in/ }).click({ timeout: 2000 });
    await expect
      .element(page.getByRole("button", { name: "Start break" }), { timeout: 2000 })
      .toBeVisible();
    const clockLine = query(el, "till-account-visit")!.shadowRoot!.querySelector(
      "[data-clock-state]",
    )!;
    expect(getComputedStyle(clockLine).fontSize).toBe("14px");
    await page.getByRole("button", { name: "Phone", exact: true }).click({ timeout: 2000 });
    const phone = page.getByRole("textbox", { name: "Phone" });
    await phone.fill("12", { timeout: 2000 });
    await userEvent.keyboard("{Tab}");
    await expect.element(page.getByText("Enter a valid phone number.")).toBeVisible();
    await phone.fill("612 345 678", { timeout: 2000 });
    await page.getByRole("button", { name: "Save", exact: true }).click({ timeout: 2000 });
    await expect
      .element(page.getByRole("button", { name: "Phone 612 345 678" }), { timeout: 2000 })
      .toBeVisible();
    const wentToCounter = vi.fn();
    el.addEventListener("back-to-counter", wentToCounter);
    await page.getByRole("button", { name: "My schedule", exact: true }).click({ timeout: 2000 });
    const schedule = query(el, "till-account-visit")!.shadowRoot!.querySelector(
      "till-schedule-screen",
    )!;
    expect(schedule.live).toBe(live.connection);
    await vi.waitFor(() => expect(schedule.staff).toEqual([ana, ben]));
    el.deviceName = "Counter till";
    await flush(el);
    expect(schedule.staff).toEqual([ana, ben]);
    await page.getByRole("button", { name: "Back", exact: true }).click({ timeout: 2000 });
    expect(wentToCounter).not.toHaveBeenCalled();
    await page.getByRole("button", { name: "My hours", exact: true }).click({ timeout: 2000 });
    const hoursDay = () =>
      query(el, "till-account-visit")
        ?.shadowRoot?.querySelector("till-hours-screen")
        ?.shadowRoot?.querySelector<HTMLElement>('[data-fix="2026-01-05"]');
    await vi.waitFor(() => expect(hoursDay()).toBeTruthy());
    hoursDay()!.click();
    await expect.element(page.getByRole("dialog"), { timeout: 2000 }).toBeVisible();
  });

  it("a keyboard Try again on the visitor's failed clock read hands focus to the visit's heading once it loads", async () => {
    const locale = currentLocale();
    setLocale("en-GB");
    reloadVisitor();
    onTestFinished(() => setLocale(locale));
    let clockReads = 0;
    const api = new TillApi("", async (url) => {
      if (url === "/api/staff?includeInvitations=true") return Response.json([ana]);
      if (url === "/api/session")
        return Response.json({ ...ben, permissions: [], locale: null, visit: true });
      if (url === "/api/clock/state") {
        if (++clockReads === 1) return new Response(null, { status: 500 });
        return Response.json({
          personId: "p2",
          businessDay: "2026-10-12",
          state: "out",
          lastEntryId: null,
          firstClockIn: true,
          shiftStart: null,
          breakStart: null,
        });
      }
      if (url === "/api/attendance/inbox")
        return Response.json({ ...attendanceInbox([]), personId: "p2" });
      return Response.json([]);
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    const visit = () => query(el, "till-account-visit")!;
    const retry = await vi.waitFor(() => {
      const button = visit()?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-retry]");
      expect(button ?? null).not.toBeNull();
      return button!;
    });
    retry.focus();
    await userEvent.keyboard("{Enter}");
    await expect
      .element(page.getByRole("button", { name: /^Clock in/ }), { timeout: 2000 })
      .toBeVisible();
    const heading = visit().shadowRoot!.querySelector("h1");
    await vi.waitFor(() => expect(visit().shadowRoot!.activeElement).toBe(heading));
  });

  async function openVisitWithQuestions(
    questions: number,
    tipDepartments?: { id: string; name: string }[],
  ) {
    const locale = currentLocale();
    setLocale("en-GB");
    reloadVisitor();
    onTestFinished(() => setLocale(locale));
    let clock = {
      tipDepartments,
      personId: "p2",
      businessDay: "2026-10-12",
      state: "out",
      lastEntryId: null as string | null,
      firstClockIn: true,
      shiftStart: null,
      breakStart: null,
    };
    const prompts = Array.from({ length: questions }, (_, index) =>
      attendancePrompt({ id: `q${index}`, questionId: `q${index}`, personId: "p2" }),
    );
    let answerInbox!: () => void;
    const inboxRead = new Promise<void>((resolve) => (answerInbox = resolve));
    const clockIn = vi.fn();
    let releaseClockIn!: () => void;
    const clockInHeld = new Promise<void>((resolve) => (releaseClockIn = resolve));
    const api = new TillApi("", async (url, init) => {
      if (url === "/api/staff?includeInvitations=true") return Response.json([ana]);
      if (new Headers(init?.headers).get(PERSON_HEADER) !== "p2")
        return new Response(null, { status: 401 });
      if (url === "/api/staff?everyone=true") return Response.json([ana, ben]);
      if (url === "/api/session")
        return Response.json({ ...ben, permissions: [], locale: null, visit: true });
      if (url === "/api/clock/state") return Response.json(clock);
      if (url === "/api/session/visit/activity") return new Response(null, { status: 204 });
      if (String(url).startsWith("/api/schedule/shifts?")) return Response.json([]);
      if (url === "/api/attendance/inbox") {
        await inboxRead;
        return Response.json({ ...attendanceInbox(prompts), personId: "p2" });
      }
      if (url === "/api/clock/in" && init?.method === "POST") {
        clockIn(JSON.parse(String(init.body)));
        await clockInHeld;
        return Response.json((clock = { ...clock, state: "working", lastEntryId: "entry" }));
      }
      throw new Error(`Unexpected request: ${String(url)}`);
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    const visitHost = () => query(el, "till-account-visit") as TillAccountVisit;
    const visit = () => visitHost().shadowRoot!;
    const myHours = () =>
      vi.waitFor(() => {
        const row = visit().querySelector<HTMLElement>("[data-my-hours]");
        expect(row).not.toBeNull();
        return row!;
      });
    await expect.element(page.getByRole("button", { name: /^Clock in/ })).toBeVisible();
    expect((await myHours()).querySelector("wt-count-badge")).toBeNull();
    answerInbox();
    return { visitHost, visit, myHours, clockIn, releaseClockIn };
  }

  async function visitWhileWorking(answers: Record<string, () => Response>) {
    const locale = currentLocale();
    setLocale("en-GB");
    reloadVisitor();
    onTestFinished(() => setLocale(locale));
    const requests: [unknown, unknown][] = [];
    const api = new TillApi("", async (url, init) => {
      if (init?.method !== "GET") requests.push([url, JSON.parse(String(init?.body ?? "null"))]);
      const answer = answers[String(url)];
      if (answer) return answer();
      if (url === "/api/staff?includeInvitations=true") return Response.json([ana]);
      if (url === "/api/session")
        return Response.json({ ...ben, permissions: [], locale: null, visit: true });
      if (url === "/api/clock/state") return Response.json(clockState("working", "entry", "p2"));
      if (url === "/api/attendance/inbox")
        return Response.json({ ...attendanceInbox([]), personId: "p2" });
      if (url === "/api/session/visit/activity") return new Response(null, { status: 204 });
      return Response.json([]);
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    await expect.element(page.getByRole("button", { name: "Start break" })).toBeVisible();
    return { el, requests };
  }
  it.each([
    [{ currentTipDepartment: "bar" }, /Department.*Bar/],
    [{ currentTipDepartment: "cafe", currentTipDepartmentName: "Cafe" }, /Department.*Cafe/],
  ] as const)(
    "changes the visitor's department without ending the shift from %j",
    async (assignment, name) => {
      const shift = {
        ...clockState("working", "entry", "p2"),
        tipDepartments: [
          { id: "bar", name: "Bar" },
          { id: "deli", name: "Deli" },
        ],
      };
      const { requests } = await visitWhileWorking({
        "/api/clock/state": () => Response.json({ ...shift, ...assignment }),
        "/api/clock/department": () => Response.json({ ...shift, currentTipDepartment: "deli" }),
      });
      await page.getByRole("button", { name }).click({ timeout: 2000 });
      await page.getByText("Deli", { exact: true }).click();
      const changed = page.getByRole("button", { name: /Department.*Deli/ });
      await expect.element(changed).toBeVisible();
      await vi.waitFor(() => {
        const button = changed.element();
        expect(button.matches(":focus")).toBe(true);
      });
      expect(requests).toContainEqual([
        "/api/clock/department",
        { expectedEntryId: "entry", tipDepartment: "deli" },
      ]);
    },
  );

  it("keeps the department page open when the box cannot confirm the change", async () => {
    const shift = {
      ...clockState("working", "entry", "p2"),
      tipDepartments: ["Bar", "Deli", "Cafe"].map((name) => ({ id: name, name })),
      currentTipDepartment: "Bar",
    };
    let offline = false;
    await visitWhileWorking({
      "/api/clock/state": () => {
        if (offline) throw new TypeError();
        return Response.json(shift);
      },
      "/api/clock/department": () => {
        offline = true;
        throw new TypeError();
      },
    });
    await page.getByRole("button", { name: /Department.*Bar/ }).click();
    await page.getByText("All", { exact: true }).click();
    await expect.element(page.getByText("Can't reach the box.")).toBeVisible();
    await expect.element(page.getByText("Deli", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect.element(page.getByText("Can't reach the box."), { timeout: 1500 }).toBeVisible();
  });

  it("starts a break from the visit", async () => {
    const { requests } = await visitWhileWorking({
      "/api/clock/break-start": () => Response.json(clockState("on_break", "entry", "p2")),
    });
    await page.getByRole("button", { name: "Start break" }).click();
    await expect.element(page.getByRole("button", { name: "End break" })).toBeVisible();
    expect(requests).toContainEqual(["/api/clock/break-start", { expectedEntryId: "entry" }]);
  });

  it("saves the visitor's language and shows the visit in it, leaving the till's to the till", async () => {
    const { el, requests } = await visitWhileWorking({
      "/api/locales": () =>
        Response.json({
          locales: [
            { code: "en-GB", label: "English" },
            { code: "es-ES", label: "Spanish" },
          ],
          venueDefault: "en-GB",
        }),
      "/api/session/locale": () => new Response(null, { status: 204 }),
    });
    const tillLanguage = vi.fn();
    el.addEventListener("wt-locale-selected", tillLanguage);
    await page.getByRole("button", { name: /^Language/ }).click();
    await page.getByRole("button", { name: "Language English", exact: true }).click();
    await page.getByRole("menuitemradio", { name: "Spanish", exact: true }).click();
    await expect.element(page.getByRole("button", { name: "Cambiar PIN" })).toBeVisible();
    expect(requests).toContainEqual(["/api/session/locale", { locale: "es-ES" }]);
    expect(tillLanguage).not.toHaveBeenCalled();
  });

  it("counts the visitor's open questions on the visit's My hours, as More does", async () => {
    const { myHours, visit } = await openVisitWithQuestions(2);
    await vi.waitFor(async () => {
      const badge = (await myHours()).querySelector("wt-count-badge");
      expect(badge?.count).toBe(2);
      expect(badge?.tone).toBe("warning");
    });
    expect((await myHours()).getAttribute("aria-label")).toBe(`${t("hours.mine")} 2`);
    const row = page.getByRole("button", { name: `${t("hours.mine")} 2`, exact: true });
    await expect.element(row).toBeVisible();
    visit()
      .querySelector(".visit-clock")!
      .shadowRoot!.querySelector<HTMLButtonElement>("button")!
      .focus();
    await userEvent.tab();
    const focused = await myHours();
    expect(visit().activeElement).toBe(focused);
    const offset = getComputedStyle(focused).outlineOffset;
    await userEvent.tab();
    const schedule = visit().activeElement!.shadowRoot!.activeElement!;
    expect(schedule.matches(":focus-visible")).toBe(true);
    expect(offset).toBe(getComputedStyle(schedule).outlineOffset);
  });

  it("a kitchen visitor chooses in their own language inside the board window", async () => {
    const board = currentLocale();
    const locale = board === "es-ES" ? "en-GB" : "es-ES";
    const api = new TillApi("", async (url) => {
      if (url === "/api/clock/state")
        return Response.json({
          personId: "p2",
          state: "out",
          lastEntryId: null,
          firstClockIn: true,
          tipDepartments: ["Bar", "Deli"].map((name) => ({ id: name, name })),
        });
      if (url === "/api/attendance/inbox")
        return Response.json({ ...attendanceInbox([]), personId: "p2" });
      return Response.json([]);
    });
    const { el } = await mountWidget<TillAccountVisit>("till-account-visit", {
      kitchen: true,
      person: { ...ben, locale, telephone: null },
      api,
    });
    const root = el.shadowRoot!;
    await vi.waitFor(() => expect(root.querySelector("wt-button.visit-clock")).toBeTruthy());
    await userEvent.click(root.querySelector("wt-button.visit-clock")!);
    const screen = root.querySelector("till-clock-in-screen")!;
    expect
      .soft(screen.shadowRoot!.querySelector('[role="group"]')?.getAttribute("aria-label"))
      .toBe(t("clock.department", locale));
    expect.soft(screen.getBoundingClientRect().height).toBeLessThanOrEqual(innerHeight * 0.8 + 1);
    expect.soft(getComputedStyle(screen).backgroundColor).toBe(tokenColour(root, "--wt-color-bg"));
    expect(currentLocale()).toBe(board);
  });

  it("asks the visitor for a department and sends All", async () => {
    const { clockIn, releaseClockIn } = await openVisitWithQuestions(
      0,
      ["Bar", "Deli", "Room"].map((name) => ({ id: name, name })),
    );
    await page.getByRole("button", { name: /^Clock in/ }).click();
    await page.getByRole("button", { name: "All", exact: true }).click({ timeout: 2000 });
    releaseClockIn();
    await page.getByRole("button", { name: /^Clock in/ }).click();
    await vi.waitFor(() =>
      expect(clockIn).toHaveBeenCalledWith({ expectedEntryId: null, tipDepartment: null }),
    );
    await expect.element(page.getByRole("button", { name: "Start break" })).toBeVisible();
  });

  it("with nothing open, My hours rests while the visit's Clock in is made, then counts nothing", async () => {
    const { visitHost, myHours, visit, clockIn, releaseClockIn } = await openVisitWithQuestions(0);
    await page.getByRole("button", { name: /^Clock in/ }).click({ timeout: 2000 });
    await vi.waitFor(() => expect(clockIn).toHaveBeenCalledTimes(1));
    const busy = await myHours();
    await vi.waitFor(() => expect(busy.getAttribute("aria-disabled")).toBe("true"));
    busy.click();
    await visitHost().updateComplete;
    expect(visit().querySelector("till-hours-screen")).toBeNull();
    releaseClockIn();
    await expect
      .element(page.getByRole("button", { name: "Start break" }), { timeout: 2000 })
      .toBeVisible();
    expect(clockIn).toHaveBeenCalledTimes(1);
    expect(visit().querySelector("workforce-attendance-questions")).toBeNull();
    expect(visit().querySelector("wt-count-badge")).toBeNull();
    expect((await myHours()).hasAttribute("aria-label")).toBe(false);
    await page.getByRole("button", { name: t("hours.mine"), exact: true }).click({ timeout: 2000 });
    await vi.waitFor(() => expect(visit().querySelector("till-hours-screen")).not.toBeNull());
  });

  it("Clock in on the visit asks the open questions first, and Answer later clocks in", async () => {
    const { visit, myHours, clockIn, releaseClockIn } = await openVisitWithQuestions(1);
    await vi.waitFor(async () =>
      expect((await myHours()).querySelector("wt-count-badge")?.count).toBe(1),
    );
    await page.getByRole("button", { name: /^Clock in/ }).click({ timeout: 2000 });
    const questions = () =>
      visit().querySelector("workforce-attendance-questions")?.shadowRoot ?? null;
    await vi.waitFor(() => expect(questions()?.querySelector("[data-cancel]")).toBeTruthy());
    expect(clockIn).not.toHaveBeenCalled();
    releaseClockIn();
    questions()!.querySelector<HTMLElement>("[data-cancel]")!.click();
    await expect
      .element(page.getByRole("button", { name: "Start break" }), { timeout: 2000 })
      .toBeVisible();
    expect(clockIn).toHaveBeenCalledTimes(1);
    expect(visit().querySelector("workforce-attendance-questions")).toBeNull();
    expect((await myHours()).querySelector("wt-count-badge")?.count).toBe(1);
  });

  it("reads again for a job change delivered while the initial staff read waits", async () => {
    const live = liveConnectionFixture();
    let answer!: (value: StaffMember[]) => void;
    const listStaff = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<StaffMember[]>((resolve) => {
            answer = resolve;
          }),
      )
      .mockResolvedValue([ana, ben]);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ listStaff }),
      live: live.connection,
    });
    await flush(el);
    live.ready();
    live.change("person_staff_roles");
    await flush(el);
    answer([ana]);
    await flush(el);
    await expect.element(page.getByRole("button", { name: "Ben" })).toBeVisible();
    live.connection.stop();
  });

  it("stops reading staff when a used lock screen leaves the page", async () => {
    const live = liveConnectionFixture();
    const listStaff = vi.fn().mockResolvedValue([ana, ben]);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ listStaff }),
      live: live.connection,
    });
    await flush(el);
    click(el, '[data-person="p2"]');
    await flush(el);
    const reads = listStaff.mock.calls.length;
    el.remove();
    await flush(el);
    live.change("person_staff_roles");
    await flush(el);
    expect(listStaff).toHaveBeenCalledTimes(reads);
    live.connection.stop();
  });

  it("shares the initial staff read with an already connected live stream", async () => {
    const live = liveConnectionFixture();
    live.ready();
    let answer!: (value: StaffMember[]) => void;
    const response = new Promise<StaffMember[]>((resolve) => {
      answer = resolve;
    });
    const listStaff = vi.fn(() => response);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ listStaff }),
      live: live.connection,
    });
    await flush(el);
    expect(listStaff).toHaveBeenCalledOnce();
    answer([ana, ben]);
    await flush(el);
    await expect.element(page.getByRole("button", { name: "Ben" })).toBeVisible();
    live.connection.stop();
  });

  it("keeps the known sign-in list when a live read fails", async () => {
    const live = liveConnectionFixture();
    const listStaff = vi.fn().mockResolvedValue([ana, ben]);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ listStaff }),
      live: live.connection,
    });
    await flush(el);
    listStaff.mockRejectedValueOnce({ code: "connection.failed" });
    live.change("person_staff_roles");
    await flush(el);
    await expect.element(page.getByRole("button", { name: "Ben" })).toBeVisible();
    expect(query(el, '[role="alert"]')).toBeNull();
    live.connection.stop();
  });

  it.each(
    (["light", "dark"] as const).flatMap((theme) =>
      (
        [
          [390, 844],
          [844, 390],
          [1280, 800],
        ] as const
      ).map(([width, height]) => ({ theme, width, height })),
    ),
  )(
    "clears wrong PIN dots on the first new digit in $theme at $width",
    async ({ theme, width, height }) => {
      await pageAt(width, height);
      onTestFinished(resetPage);
      const reducedMotion = theme === "dark";
      const { el } = await mountWidget<TillLockScreen>(
        "till-lock-screen",
        {
          api: stubApi({ login: vi.fn().mockRejectedValue({ code: "pin.invalid" }) }),
          reducedMotion,
        },
        theme,
      );
      await flush(el);
      click(el, '.operator-button[data-person="p1"]');
      await el.updateComplete;
      await type(el, "012345");
      const top = () => query(el, "till-numeric-pad")!.getBoundingClientRect().top;
      const before = top();
      click(el, ".submit");
      await flush(el);
      const dots = query(el, "[data-wrong]");
      expect(dots?.querySelectorAll("[data-pin-dot]")).toHaveLength(6);
      const alert = query(el, '.pin-line [role="alert"]')!;
      expect(alert.textContent).toBe(t("pin.invalid"));
      expect(getComputedStyle(alert).color).toBe(tokenColour(el.shadowRoot!, "--wt-color-danger"));
      expect(getComputedStyle(alert).color).toBe(
        getComputedStyle(dots!.firstElementChild!).backgroundColor,
      );
      expect(Number(getComputedStyle(alert).fontWeight)).toBeGreaterThanOrEqual(600);
      expect(top()).toBe(before);
      const shakes = dots!.getAnimations();
      expect(shakes).toHaveLength(reducedMotion ? 0 : 1);
      if (!reducedMotion) expect(shakes[0]!.effect!.getTiming().duration).toBe(300);
      await type(el, "7");
      expect(query(el, "[data-wrong]")).toBeNull();
      expect(query(el, ".pin-dots")!.getAnimations()).toHaveLength(0);
      expect(el.shadowRoot!.querySelectorAll("[data-pin-dot]")).toHaveLength(1);
      expect(query(el, '.pin-line [role="status"]')?.textContent).toBe(t("login.enter_pin"));
    },
  );

  it("a failed live read and its recovery leave a wrong-PIN refusal alone", async () => {
    const live = liveConnectionFixture();
    const listStaff = vi.fn().mockResolvedValue([ana, ben]);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ listStaff, login: vi.fn().mockRejectedValue({ code: "pin.invalid" }) }),
      live: live.connection,
    });
    await flush(el);
    click(el, '[data-person="p2"]');
    await flush(el);
    await type(el, "1234");
    click(el, ".submit");
    await flush(el);
    expect(query(el, '.pin-line [role="alert"]')!.textContent).toContain(t("pin.invalid"));
    expect(el.shadowRoot!.querySelectorAll("[data-wrong] [data-pin-dot]")).toHaveLength(4);
    listStaff.mockRejectedValueOnce({ code: "connection.failed" });
    live.change("person_staff_roles");
    await flush(el);
    expect(query(el, '.pin-line [role="alert"]')!.textContent).toContain(t("pin.invalid"));
    expect(el.shadowRoot!.querySelectorAll("[data-wrong] [data-pin-dot]")).toHaveLength(4);
    live.change("person_staff_roles");
    await flush(el);
    expect(query(el, '.pin-line [role="alert"]')!.textContent).toContain(t("pin.invalid"));
    expect(el.shadowRoot!.querySelectorAll("[data-wrong] [data-pin-dot]")).toHaveLength(4);
    live.connection.stop();
  });

  it("keeps the chosen operator and entered PIN when job membership refreshes", async () => {
    localStorage.setItem("waitron.lastOperator.dev1", ana.personId);
    const live = liveConnectionFixture();
    const api = stubApi();
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api,
      live: live.connection,
      deviceId: "dev1",
    });
    await flush(el);
    click(el, ".cancel");
    await flush(el);
    click(el, '[data-person="p2"]');
    await flush(el);
    await type(el, "1234");
    live.change("person_staff_roles");
    await flush(el);
    click(el, ".submit");
    await flush(el);
    expect(api.login).toHaveBeenCalledWith("p2", "1234");
    live.connection.stop();
  });

  it("registers as a custom element", () => {
    expect(customElements.get("till-lock-screen")).toBe(TillLockScreen);
  });

  it("starts the sign-in roster read quietly", async () => {
    // A listStaff that never resolves keeps the screen in its initial loading render.
    const api = stubApi({ listStaff: vi.fn(() => new Promise<StaffMember[]>(() => {})) });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    expect(el.shadowRoot!.textContent).not.toContain(t("login.loading"));
  });

  it("marks the loading line as a status while the roster is in flight", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => void vi.useRealTimers());
    const api = stubApi({ listStaff: vi.fn(() => new Promise<StaffMember[]>(() => {})) });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await vi.advanceTimersByTimeAsync(5000);
    const status = el.shadowRoot!.querySelector('[role="status"]');
    expect(status?.textContent?.trim()).toBeTruthy();
  });

  it.each([390, 1024])("lines unpaired staff up with the heading at %i px", async (width) => {
    await pageAt(width, 844);
    onTestFinished(resetPage);
    const api = stubApi();
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.textContent).toContain(t("login.pick_operator"));
    const rows = el.shadowRoot!.querySelectorAll("wt-menu-row[data-person]");
    expect(rows).toHaveLength(2);
    expect(Array.from(rows, (row) => row.getAttribute("label"))).toEqual(["Ana", "Ben"]);
    if (width === 390) expect(rows[0]!.getBoundingClientRect().width).toBeCloseTo(390, 0);
    await document.fonts.ready;
    const left = rows[0]!.shadowRoot!.querySelector('[part="label"]')!.getBoundingClientRect().left;
    expect(left).toBeCloseTo(query(el, "h1")!.getBoundingClientRect().left, 0);
    expect(left - rows[0]!.getBoundingClientRect().left).toBeCloseTo(16, 0);
    expect(getComputedStyle(rows[0]!.shadowRoot!.querySelector("button")!).fontSize).toBe("14px");
    await page.getByRole("button", { name: "Ben" }).click();
    expect(query(el, ".pin-heading")!.textContent).toBe("Ben");
  });

  it("shows the device name as the heading when one is supplied", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      deviceName: "Counter 1",
      deviceId: "dev1",
    });
    await flush(el);
    expect(query(el, ".heading")!.textContent).toContain("Counter 1");
  });

  it("shows an empty-roster message when listStaff() returns no one", async () => {
    const api = stubApi({ listStaff: vi.fn().mockResolvedValue([]) });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.querySelector(".empty-read-message")?.textContent).toContain(
      t("login.no_staff"),
    );
    expect(el.shadowRoot!.querySelectorAll(".operator-button")).toHaveLength(0);
  });

  it("shows the failed roster panel and reloads staff once when pressed", async () => {
    const listStaff = vi
      .fn()
      .mockRejectedValueOnce({ code: "server.internal" })
      .mockResolvedValue([ana]);
    const api = stubApi({ listStaff });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    expect(el.shadowRoot!.textContent).toContain(t("login.load_failed"));
    expect(el.shadowRoot!.textContent).not.toContain("server.internal");
    expect(query(el, "[data-first-read-failed]")).not.toBeNull();
    click(el, "[data-first-read-retry]");
    await flush(el);
    expect(listStaff).toHaveBeenCalledTimes(2);
    expect(query(el, ".operator-button")?.getAttribute("data-person")).toBe(ana.personId);
    expect(query(el, "[data-first-read-failed]")).toBeNull();
  });

  it("moves keyboard focus to Find yourself's heading once its retried list loads", async () => {
    let visitStaff = 0;
    const api = new TillApi("", async (url) => {
      if (url === "/api/staff?includeInvitations=true") return Response.json([ana]);
      if (url === "/api/session/visit/staff")
        return ++visitStaff === 1
          ? Response.json({ error: { code: "server.internal" } }, { status: 500 })
          : Response.json([ana, ben]);
      throw new Error(`Unexpected request: ${String(url)}`);
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api, deviceId: "till" });
    await vi.waitFor(() => expect(query(el, ".someone-else")).not.toBeNull());
    click(el, ".someone-else");
    await vi.waitFor(() => expect(query(el, "[data-first-read-retry]")).not.toBeNull());
    (query(el, "[data-first-read-retry]") as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    const bar = query(el, "wt-top-bar")!;
    await vi.waitFor(() =>
      expect(bar.shadowRoot!.activeElement).toBe(bar.shadowRoot!.querySelector("h2")),
    );
    expect(visitStaff).toBe(2);
  });

  it("reveals the PIN pad for the tapped person, showing their name", async () => {
    const api = stubApi();
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    expect(query(el, "h1.pin-heading")!.textContent).toContain("Ana");
    expect(query(el, "till-numeric-pad")).not.toBeNull();
  });

  it("preselects the remembered operator and shows the pad immediately on connect", async () => {
    localStorage.setItem("waitron.lastOperator.dev1", "p2");
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      deviceId: "dev1",
    });
    await flush(el);
    expect(query(el, "till-numeric-pad")).not.toBeNull();
    expect(query(el, "h1.pin-heading")!.textContent).toContain("Ben");
  });

  it("ignores a remembered operator no longer on the roster", async () => {
    // A person since removed from the roster must NOT preselect.
    localStorage.setItem("waitron.lastOperator.dev1", "gone");
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      deviceId: "dev1",
    });
    await flush(el);
    expect(query(el, "till-numeric-pad")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll(".operator-button")).toHaveLength(2);
  });

  it("ignores the remembered operator when the localStorage read throws (private window)", async () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("access denied");
    });
    try {
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi(),
        deviceId: "dev1",
      });
      await flush(el);
      expect(query(el, "till-numeric-pad")).toBeNull();
      expect(el.shadowRoot!.querySelectorAll(".operator-button")).toHaveLength(2);
    } finally {
      spy.mockRestore();
    }
  });

  it("still logs in when remembering the operator throws (private window)", async () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("access denied");
    });
    try {
      const login = vi.fn().mockResolvedValue({ personId: "p1", permissions: [], locale: null });
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi({ login }),
        deviceId: "dev1",
      });
      await flush(el);
      const loggedIn = vi.fn();
      el.addEventListener("logged-in", () => loggedIn());
      click(el, '.operator-button[data-person="p1"]');
      await el.updateComplete;
      await type(el, "1234");
      click(el, ".submit");
      await flush(el);
      expect(loggedIn).toHaveBeenCalledOnce();
    } finally {
      spy.mockRestore();
    }
  });

  it("defaults the throttle back-off to 1s when the error carries no retryAfterSeconds", async () => {
    // A malformed/absent `retryAfterSeconds` still greys the pad — a 1s floor rather than an instant or
    // NaN countdown. (Real timers: the initial render is asserted before any tick; cleanup clears it.)
    const login = vi.fn().mockRejectedValue({ code: "pin.throttled" });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ login }),
    });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit");
    await flush(el);
    expect(query(el, ".pad-wrap[inert]")).not.toBeNull();
    expect(query(el, ".pin-line [aria-hidden=true]")!.textContent?.trim()).toBe("1 s");
  });

  it("clears selection and PIN when the named button is used", async () => {
    const api = stubApi({
      listStaff: vi.fn().mockResolvedValue([{ ...ana, displayName: "Ana $&" }, ben]),
    });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "12");
    expect(query(el, ".cancel")!.textContent?.trim()).toBe("Not Ana $&?");
    click(el, ".cancel");
    await el.updateComplete;
    expect(query(el, "till-numeric-pad")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("login.pick_operator"));
    expect(el.shadowRoot!.querySelectorAll(".operator-button")).toHaveLength(2);
  });

  it("logs in with (personId, pin) and emits logged-in with the confirmed personId, name + permissions", async () => {
    const login = vi.fn().mockResolvedValue({ personId: "p1", permissions: ["venue.configure"] });
    const api = stubApi({ login });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    const spy = vi.fn();
    el.addEventListener("logged-in", (e) => spy((e as CustomEvent).detail));
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit");
    await flush(el);
    expect(login).toHaveBeenCalledWith("p1", "1234");
    expect(spy).toHaveBeenCalledWith({
      personId: "p1",
      displayName: "Ana",
      permissions: ["venue.configure"],
      tillUseDeferred: false,
    });
  });

  it("says in the logged-in detail when the login held the till-use record back", async () => {
    const login = vi
      .fn()
      .mockResolvedValue({ personId: "p1", permissions: [], locale: null, tillUseDeferred: true });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ login }),
    });
    await flush(el);
    const spy = vi.fn();
    el.addEventListener("logged-in", (e) => spy((e as CustomEvent).detail));
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit");
    await flush(el);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ tillUseDeferred: true }));
  });

  it("says it is loading from Log in until a refusal or Cancel, and blocks a second Log in", async () => {
    let refuse!: (error: unknown) => void;
    const login = vi
      .fn()
      .mockImplementationOnce(() => new Promise((_resolve, reject) => (refuse = reject)))
      .mockImplementation(() => new Promise(() => {}));
    const api = stubApi({ login });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    const status = () => query(el, '.pin-line [role="status"]')?.textContent?.trim();
    const submit = () =>
      query(el, "wt-button.submit") as HTMLElement & { disabled: boolean; loading: boolean };
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    expect(status()).toBe(t("login.enter_pin"));
    click(el, ".submit");
    await el.updateComplete;
    expect(status()).toBe(t("login.signing_in"));
    expect(submit().loading).toBe(true);
    expect(submit().disabled).toBe(false);
    click(el, ".submit");
    await el.updateComplete;
    expect(login).toHaveBeenCalledTimes(1);
    refuse({ code: "pin.invalid" });
    await flush(el);
    expect(query(el, '.pin-line [role="alert"]')?.textContent).toBe(t("pin.invalid"));
    expect(el.shadowRoot!.querySelectorAll("[data-wrong] [data-pin-dot]")).toHaveLength(4);
    expect(submit().loading).toBe(false);
    await type(el, "1234");
    click(el, ".submit");
    await el.updateComplete;
    expect(status()).toBe(t("login.signing_in"));
    click(el, "wt-button.cancel");
    await el.updateComplete;
    click(el, '.operator-button[data-person="p2"]');
    await el.updateComplete;
    expect(status()).toBe(t("login.enter_pin"));
  });

  it("remembers the operator on this device after a successful login", async () => {
    const login = vi.fn().mockResolvedValue({ personId: "p1", permissions: [], locale: null });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ login }),
      deviceId: "dev1",
    });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit");
    await flush(el);
    expect(localStorage.getItem("waitron.lastOperator.dev1")).toBe("p1");
  });

  it("threads the login response's per-user locale into the logged-in detail", async () => {
    const login = vi.fn().mockResolvedValue({ personId: "p1", permissions: [], locale: "en-GB" });
    const api = stubApi({ login });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    const spy = vi.fn();
    el.addEventListener("logged-in", (e) => spy((e as CustomEvent).detail));
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit");
    await flush(el);
    expect(spy).toHaveBeenCalledWith({
      personId: "p1",
      displayName: "Ana",
      permissions: [],
      locale: "en-GB",
      tillUseDeferred: false,
    });
  });

  it.each([undefined, "paired"])(
    "opens one settings menu beside the names heading (%s)",
    async (deviceId) => {
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi(),
        deviceId,
      });
      await flush(el);
      const menu = query(el, "wt-row-actions")!;
      expect(query(el, ".language-corner")).toBeNull();
      const heading = query(el, "h1")!.getBoundingClientRect();
      expect(
        menu.querySelector('wt-icon[slot="trigger"]')?.shadowRoot?.querySelector("path"),
      ).toBeTruthy();
      const trigger = menu.getBoundingClientRect();
      expect(trigger.left).toBeGreaterThanOrEqual(heading.right);
      expect(trigger.top + trigger.height / 2).toBeCloseTo(heading.top + heading.height / 2, 0);
      await userEvent.click(menu.shadowRoot!.querySelector("button")!);
      await userEvent.click(
        menu
          .querySelector("wt-language-chooser")!
          .shadowRoot!.querySelector<HTMLElement>("[data-test=lang-trigger]")!,
      );
      await expect.element(page.getByRole("menuitemradio", { name: "English" })).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(page.getByRole("radio", { name: "Dark" })).toBeVisible();
      await expect.element(page.getByRole("button", { name: t("about.title") })).toBeVisible();
      expect(menu.querySelector("[data-switch-device]")).toBeNull();
      await page.getByRole("button", { name: t("about.title") }).click();
      await expect
        .element(page.getByRole("heading", { name: /Waitron/ }), { timeout: 2000 })
        .toBeVisible();
    },
  );

  it("labels the theme choices in Spanish and follows the selected theme", async () => {
    const before = currentLocale();
    setLocale("es-ES");
    try {
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
      await flush(el);
      await userEvent.click(query(el, "wt-row-actions")!.shadowRoot!.querySelector("button")!);
      await expect.element(page.getByRole("radiogroup", { name: "Tema" })).toBeVisible();
      chooseTheme("dark");
      await el.updateComplete;
      await expect
        .element(page.getByRole("radio", { name: t("theme.dark") }))
        .toHaveAttribute("aria-checked", "true");
    } finally {
      chooseTheme("device");
      localStorage.removeItem(THEME_STORAGE_KEY);
      setLocale(before);
    }
  });

  it("updates its chooser when the till locale changes while sign-in stays open", async () => {
    setLocale("es-ES");
    try {
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
      setLocale("en-GB");
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector("wt-language-chooser")!.getAttribute("active")).toBe(
        "en-GB",
      );
    } finally {
      setLocale("es-ES");
    }
  });

  it("lets the chooser's wt-locale-selected bubble out composed (it does NOT handle it itself)", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
    await flush(el);
    const spy = vi.fn();
    el.addEventListener("wt-locale-selected", (e) => spy((e as CustomEvent).detail));
    const chooser = el.shadowRoot!.querySelector("wt-language-chooser")!;
    chooser.dispatchEvent(
      new CustomEvent("wt-locale-selected", {
        detail: { code: "en-GB" },
        bubbles: true,
        composed: true,
      }),
    );
    expect(spy).toHaveBeenCalledWith({ code: "en-GB" });
  });

  it("feeds its language chooser from the venue's locale list", async () => {
    const previous = { width: innerWidth, height: innerHeight, locale: currentLocale() };
    onTestFinished(async () => {
      setLocale(previous.locale);
      await page.viewport(previous.width, previous.height);
    });
    setLocale("en-GB");
    await page.viewport(390, 844);
    const api = stubApi();
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    await userEvent.click(query(el, "wt-row-actions")!.shadowRoot!.querySelector("button")!);
    expect(query(el, "wt-language-chooser")!.closest("wt-menu-row")).toHaveProperty(
      "label",
      t("shell.language"),
    );
    const opener = page.getByRole("button", { name: "Language English", exact: true });
    await opener.click();
    await expect.element(page.getByRole("menuitemradio", { name: "English" })).toBeVisible();
    expect(api.getLocales).toHaveBeenCalledTimes(1);
    page.getByRole("menuitemradio", { name: "English" }).element().focus();
    await userEvent.keyboard("{Tab}");
    await expect
      .element(page.getByRole("menuitemradio", { name: "English" }))
      .not.toBeInTheDocument();
    expect(page.getByRole("radio", { checked: true }).element().matches(":focus")).toBe(true);
    await expect.element(page.getByRole("radio", { name: t("theme.dark") })).toBeVisible();
    const menu = query(el, "wt-row-actions")!;
    await userEvent.click(
      menu
        .querySelector("wt-language-chooser")!
        .shadowRoot!.querySelector<HTMLElement>("[data-test=lang-trigger]")!,
    );
    await page.getByRole("menuitemradio", { name: "English" }).click();
    await vi.waitFor(() =>
      expect(menu.shadowRoot!.querySelector("button")!.matches(":focus")).toBe(true),
    );
  });

  it("offers no device choice when the chooser is unavailable", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-switch-device]")).toBeNull();
  });

  it("when available, Choose another device emits a composed, bubbling switch-device event", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      canChooseDevice: true,
    });
    await flush(el);
    const button = el.shadowRoot!.querySelector<HTMLElement>("[data-switch-device]")!;
    expect(button.getAttribute("label")).toBe(t("device.switch"));
    let captured: CustomEvent | undefined;
    el.addEventListener("switch-device", (event) => (captured = event as CustomEvent));
    button.shadowRoot!.querySelector("button")!.click();
    expect(captured).toBeInstanceOf(CustomEvent);
    expect(captured!.detail).toBeNull();
    expect(captured!.composed).toBe(true);
    expect(captured!.bubbles).toBe(true);
  });

  it("removes the settings menu and corner buttons in PIN mode", async () => {
    await pageAt(390, 844);
    onTestFinished(resetPage);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      modeBadge: modeBadge("Demo"),
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-language-chooser")).not.toBeNull();
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    const badge = query(el, "[data-mode]")!.getBoundingClientRect();
    expect(badge.left).toBeGreaterThan(el.getBoundingClientRect().left + el.clientWidth / 2);
    expect(badge.right).toBeCloseTo(374, 0);
    expect(
      query(el, "wt-language-chooser, wt-row-actions, till-about-button, wt-theme-chooser"),
    ).toBeNull();
  });

  it("round-trips a leading-zero PIN (e.g. the default 0000) to login unmangled", async () => {
    // The pad's decimal mode would collapse 0,0,0,0 to "0" and lock those staff out.
    const login = vi.fn().mockResolvedValue({ personId: "p1" });
    const api = stubApi({ login });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "0000");
    click(el, ".submit");
    await flush(el);
    expect(login).toHaveBeenCalledWith("p1", "0000");
  });

  it.each(["en", "es"])(
    "explains a full-disk sign-in refusal without signing in (%s)",
    async (locale) => {
      const before = currentLocale();
      onTestFinished(() => setLocale(before));
      setLocale(locale);
      const login = vi.fn().mockRejectedValue({ code: "storage.disk_full", status: 507 });
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi({ login }),
      });
      await flush(el);
      const loggedIn = vi.fn();
      el.addEventListener("logged-in", loggedIn);
      click(el, '.operator-button[data-person="p1"]');
      await el.updateComplete;
      await type(el, "1234");
      click(el, ".submit");
      await flush(el);
      expect(query(el, ".form-message")!.textContent).toContain(codeMessage("storage.disk_full"));
      expect(query(el, ".submit")!.hasAttribute("disabled")).toBe(true);
      expect(loggedIn).not.toHaveBeenCalled();
    },
  );

  const pinLocales = ["en-GB", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"];
  it.each(pinLocales)("PIN refusal in %s", async (locale) => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale(locale);
    const words =
      locale === "ca-ES-valencia"
        ? { ...catalogues["ca-ES"], ...catalogues[locale] }
        : catalogues[locale];
    const login = vi.fn().mockRejectedValue({ code: "pin.invalid" });
    const api = stubApi({ login });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    const spy = vi.fn();
    el.addEventListener("logged-in", () => spy());
    expect(query(el, "h1")?.textContent?.trim()).toBe(words?.["login.pick_operator"]);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    expect(query(el, ".pin-line")?.textContent?.trim()).toBe(words?.["login.enter_pin"]);
    await type(el, "9999");
    click(el, ".submit");
    await flush(el);
    expect(query(el, '.pin-line [role="alert"]')!.textContent?.trim()).toBe(words?.["pin.invalid"]);
    expect(query(el, ".submit")!.hasAttribute("disabled")).toBe(true); // PIN cleared → empty again
    expect(spy).not.toHaveBeenCalled();
    expect(query(el, "till-numeric-pad")).not.toBeNull(); // still on the PIN screen to retry
  });

  it("greys the pad and counts a pin.throttled back-off down, re-enabling entry at zero", async () => {
    vi.useFakeTimers();
    try {
      const login = vi.fn().mockRejectedValue({ code: "pin.throttled", retryAfterSeconds: 3 });
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi({ login }),
      });
      await flushFake(el);
      click(el, '.operator-button[data-person="p1"]');
      await el.updateComplete;
      await type(el, "1234");
      click(el, ".submit");
      await flushFake(el);
      // Throttled: pad greyed (inert), submit disabled, countdown at the full window.
      expect(query(el, ".pad-wrap[inert]")).not.toBeNull();
      expect(query(el, ".submit")!.hasAttribute("disabled")).toBe(true);
      const status = query(el, '.pin-line [role="alert"]');
      expect(status?.textContent?.trim()).toBe(t("pin.throttled"));
      expect(query(el, '.pin-line [aria-hidden="true"]')?.textContent).toContain("3");
      // One second on: the countdown ticks.
      await vi.advanceTimersByTimeAsync(1000);
      await el.updateComplete;
      expect(query(el, '.pin-line [role="alert"]')).toBe(status);
      expect(status?.textContent?.trim()).toBe(t("pin.throttled"));
      expect(query(el, '.pin-line [aria-hidden="true"]')?.textContent).toContain("2");
      // The remaining two seconds elapse → entry is live again (pad no longer inert, PIN still typed so
      // submit re-enables) and the notice is gone.
      await vi.advanceTimersByTimeAsync(2000);
      await el.updateComplete;
      expect(query(el, ".pad-wrap[inert]")).toBeNull();
      expect(query(el, ".pin-line [aria-hidden=true]")).toBeNull();
      expect(query(el, ".submit")!.hasAttribute("disabled")).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a kitchen screen that is still loading as the shared first read, not the roster", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi(),
        kitchenLoading: true,
        retryKitchen: async () => {},
      });
      await flushFake(el);
      const stage = () => query(el, ".first-read-notice")?.getAttribute("data-stage");
      expect(stage()).toBe("quiet");
      expect(query(el, ".operator-button")).toBeNull();
      expect(query(el, "[data-first-read-retry]")).toBeNull();
      await vi.advanceTimersByTimeAsync(5_000);
      await el.updateComplete;
      expect(stage()).toBe("waiting");

      const parent = el.parentElement!;
      el.remove();
      parent.append(el);
      await flushFake(el);
      expect(stage()).toBe("quiet");
      await vi.advanceTimersByTimeAsync(5_000);
      await el.updateComplete;
      expect(stage()).toBe("waiting");

      el.kitchenLoading = false;
      el.kitchenUnavailable = true;
      await el.updateComplete;
      expect(query(el, ".first-read-notice")?.getAttribute("data-stage")).toBe("failed");
      expect(query(el, "[data-first-read-retry]")).not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says nothing about a suspended account, only the generic message", async () => {
    const login = vi.fn().mockRejectedValue({ code: "person.suspended" });
    const api = stubApi({ login });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit");
    await flush(el);
    expect(query(el, ".form-message")!.textContent!.trim()).toBe(t("login.error"));
  });

  it("never leaks the raw code for an unrecognised login error", async () => {
    const login = vi.fn().mockRejectedValue({ code: "person.not_found" });
    const api = stubApi({ login });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit");
    await flush(el);
    expect(query(el, ".form-message")!.textContent).toContain(t("login.error"));
    expect(el.shadowRoot!.textContent).not.toContain("person.not_found");
  });

  it("falls back to the generic message when the rejection carries no code", async () => {
    const login = vi.fn().mockRejectedValue({}); // a rejection with no `code` field at all
    const api = stubApi({ login });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit");
    await flush(el);
    expect(query(el, ".form-message")!.textContent).toContain(t("login.error"));
  });

  it("does not call login when Log in is force-clicked with fewer than four PIN digits", async () => {
    const login = vi.fn().mockResolvedValue({ personId: "p1" });
    const api = stubApi({ login });
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    expect(query(el, ".submit")!.hasAttribute("disabled")).toBe(true);
    click(el, ".submit");
    await type(el, "123");
    expect(query(el, ".submit")!.hasAttribute("disabled")).toBe(true);
    click(el, ".submit");
    await flush(el);
    expect(login).not.toHaveBeenCalled();
  });

  it.each(["pin.invalid", "pin.throttled"])(
    "ignores a late %s after choosing someone else",
    async (code) => {
      let refuse!: (reason: unknown) => void;
      const response = new Promise<never>((_resolve, reject) => {
        refuse = reject;
      });
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi({ login: vi.fn().mockReturnValue(response) }),
      });
      await flush(el);
      click(el, '[data-person="p1"]');
      await el.updateComplete;
      await type(el, "1234");
      click(el, ".submit");
      await el.updateComplete;
      click(el, ".cancel");
      await el.updateComplete;
      click(el, '[data-person="p2"]');
      await el.updateComplete;
      await type(el, "12");
      refuse({ code, retryAfterSeconds: 3 });
      await flush(el);
      expect(el.shadowRoot!.querySelectorAll("[data-pin-dot]")).toHaveLength(2);
      expect(query(el, "[data-wrong]")).toBeNull();
      expect(query(el, ".pad-wrap[inert]")).toBeNull();
    },
  );

  it("does not emit logged-in if the screen disconnects mid-login", async () => {
    let resolveLogin!: (value: { personId: string }) => void;
    const login = vi.fn(() => new Promise<{ personId: string }>((r) => (resolveLogin = r)));
    const api = stubApi({ login });
    const { el, host } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    const spy = vi.fn();
    el.addEventListener("logged-in", () => spy());
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit"); // login now pending
    host.remove(); // torn down before it resolves
    resolveLogin({ personId: "p1" });
    await flush(el);
    expect(spy).not.toHaveBeenCalled();
  });

  it("is not left loading when it is put back after disconnecting mid-login", async () => {
    let resolveLogin!: (value: { personId: string }) => void;
    const login = vi.fn(() => new Promise<{ personId: string }>((r) => (resolveLogin = r)));
    const api = stubApi({ login });
    const { el, host } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    click(el, ".submit");
    el.remove();
    host.appendChild(el);
    resolveLogin({ personId: "p1" });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await type(el, "1234");
    const submit = query(el, "wt-button.submit") as HTMLElement & {
      disabled: boolean;
      loading: boolean;
    };
    expect(query(el, '.pin-line [role="status"]')?.textContent?.trim()).toBe(t("login.enter_pin"));
    expect(submit.disabled).toBe(false);
    expect(submit.loading).toBe(false);
  });

  it("no longer renders the device set-up affordances (the front door moved to boot)", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
    await flush(el);
    expect(query(el, "[data-setup-device]")).toBeNull();
    expect(query(el, "[data-setup-handheld]")).toBeNull();
    expect(query(el, "[data-setup-till]")).toBeNull();
    expect(query(el, ".device-setup")).toBeNull();
  });

  it("draws the clock-waiting line with the notice's main words and its count, and none when unset", async () => {
    const waiting: StaffNotice = {
      owner: "box-clock",
      key: "clock.unconfirmed",
      code: "clock.unconfirmed",
      severity: "error",
      params: { agreed: 1, cause: "start" },
    };
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
    await flush(el);
    expect(el.shadowRoot!.querySelectorAll("[data-clock-notice]")).toHaveLength(0);
    el.clockNotice = waiting;
    await el.updateComplete;
    const lines = el.shadowRoot!.querySelectorAll("[data-clock-notice]");
    expect(lines).toHaveLength(1);
    const line = lines[0]!.textContent!.trim();
    expect(line).toBe(t("staff_notice.clock.unconfirmed").replace("{agreed}", "1"));
    expect(line).toContain("1");
    expect(lines[0]!.querySelector(".hint")).toBeNull();
    expect(line).not.toContain(t("staff_notice.check_time"));
    el.clockNotice = undefined;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll("[data-clock-notice]")).toHaveLength(0);
  });

  const toned = (code: string, severity: StaffNotice["severity"]): StaffNotice => ({
    owner: code.startsWith("clock.") ? "box-clock" : "box",
    key: code,
    code,
    severity,
    params: { agreed: 0, cause: "start" },
  });

  it.each([
    ["clock-waiting", "error", "--wt-color-danger"],
    ["clock-waiting", "warning", "--wt-color-warning"],
    ["storage", "error", "--wt-color-danger"],
    ["storage", "warning", "--wt-color-warning"],
  ] as const)(
    "paints the %s line in the strip's %s tone: edge and icon %s, bold words",
    async (kind, severity, token) => {
      const shown =
        kind === "storage"
          ? toned(severity === "error" ? "storage.disk_full" : "storage.space_low", severity)
          : toned("clock.unconfirmed", severity);
      const { el, host } = await mountWidget<TillLockScreen>(
        "till-lock-screen",
        kind === "storage"
          ? { api: stubApi(), notices: [shown] }
          : { api: stubApi(), clockNotice: shown },
      );
      await flush(el);
      const status = el.shadowRoot!.querySelector<HTMLElement>(
        kind === "storage" ? "[data-storage-notice]" : "[data-clock-notice]",
      )!;
      expect(status.getAttribute("role")).toBe("status");
      const line = status.querySelector<HTMLElement>("[data-notice-tone]");
      expect(line, "a toned line inside the status").not.toBeNull();
      expect(line!.dataset.noticeTone).toBe(severity);
      const expected = tokenColour(host, token);
      expect(getComputedStyle(line!).borderInlineStartColor).toBe(expected);
      expect(getComputedStyle(line!.querySelector("wt-icon")!).color).toBe(expected);
      expect(getComputedStyle(line!).color).toBe(tokenColour(host, "--wt-color-text"));
      expect(getComputedStyle(line!).backgroundColor).toBe(
        tokenColour(host, "--wt-color-surface-raised"),
      );
      expect(getComputedStyle(line!.querySelector(".main")!).fontWeight).toBe(
        getComputedStyle(host).getPropertyValue("--wt-font-weight-bold").trim(),
      );
      const hint = line!.querySelector(".hint");
      if (shown.code === "storage.disk_full") {
        expect(getComputedStyle(hint!).color).toBe(tokenColour(host, "--wt-color-text-muted"));
        expect(status.textContent!.replace(/\s+/g, " ").trim()).toBe(
          `${staffNoticeText(shown).main} · ${staffNoticeText(shown).hint}`,
        );
      } else {
        expect(hint).toBeNull();
        expect(status.textContent!.replace(/\s+/g, " ").trim()).toBe(staffNoticeText(shown).main);
      }
    },
  );

  it("draws the logged-out-by-somebody-else line only while loggedOutByOther is set", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
    await flush(el);
    expect(query(el, "[data-logged-out-by-other]")).toBeNull();
    el.loggedOutByOther = true;
    await el.updateComplete;
    expect(query(el, "[data-logged-out-by-other]")!.textContent!.trim()).toBe(
      t("login.logged_out_by_other"),
    );
    el.loggedOutByOther = false;
    await el.updateComplete;
    expect(query(el, "[data-logged-out-by-other]")).toBeNull();
  });

  it.each([
    ["unreachable", "neutral", "Can't reach the box.", ""],
    ["waiting", "danger", "No box is taking sales", ""],
    ["bucket", "neutral", "The box is starting up", "The till carries on as soon as it is ready."],
  ] as const)(
    "replaces roster and PIN entry with the %s cover",
    async (reason, tone, heading, description) => {
      const locale = currentLocale();
      onTestFinished(() => setLocale(locale));
      setLocale("en-GB");
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
      await flush(el);
      await expect.element(page.getByRole("button", { name: "Ana" })).toBeVisible();
      click(el, '.operator-button[data-person="p1"]');
      await el.updateComplete;
      expect(query(el, "till-numeric-pad")).not.toBeNull();
      el.salesWait = { reason, checking: false, nextCheckAt: performance.now() + 5_000 };
      await el.updateComplete;
      const cover = el.shadowRoot!.querySelector("wt-stop-screen")!;
      expect(cover.heading || cover.ariaLabel).toBe(heading);
      if (reason === "unreachable") expect(cover.querySelector("wt-banner")?.message).toBe(heading);
      expect(cover.description).toBe(description);
      expect(cover.tone).toBe(tone);
      expect(
        query(el, ".roster, till-numeric-pad, .language-corner, wt-venue-logo, [data-check-again]"),
      ).toBeNull();
    },
  );

  it.each([
    ["en-GB", "No box is taking sales", "The till carries on as soon as one does."],
    ["es-ES", "Ningún servidor acepta ventas", "La caja continúa en cuanto uno las acepte."],
  ] as const)(
    "shows the waiting cover's heading with no sentence under it in %s",
    async (locale, heading, removed) => {
      const before = currentLocale();
      onTestFinished(() => setLocale(before));
      setLocale(locale);
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
      await flush(el);
      el.salesWait = { reason: "waiting", checking: false, nextCheckAt: performance.now() + 5_000 };
      await el.updateComplete;
      const cover = el.shadowRoot!.querySelector("wt-stop-screen")!;
      await cover.updateComplete;
      expect(cover.heading).toBe(heading);
      expect(cover.shadowRoot!.textContent).toContain(heading);
      expect(cover.shadowRoot!.textContent).not.toContain(removed);
      expect(cover.shadowRoot!.querySelector(".description")).toBeNull();
    },
  );

  it.each([
    ["en-GB", "Checking again in 10 s", "Checking again in 9 s", "Checking…", "Check now"],
    [
      "es-ES",
      "Nueva comprobación en 10 s",
      "Nueva comprobación en 9 s",
      "Comprobando…",
      "Comprobar ahora",
    ],
  ] as const)(
    "keeps the retry button in place and keyboard-operable in %s",
    async (locale, ten, nine, checking, label) => {
      const before = currentLocale();
      onTestFinished(() => setLocale(before));
      setLocale(locale);
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
      onTestFinished(() => void vi.useRealTimers());
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi(),
        salesWait: {
          reason: "unreachable",
          checking: false,
          nextCheckAt: performance.now() + 10_000,
        },
      });
      await flushFake(el);
      const cover = el.shadowRoot!.querySelector("wt-stop-screen")!;
      const dialog = cover.shadowRoot!.querySelector("dialog:modal")!;
      expect(dialog).toBeTruthy();
      const panel = cover.querySelector('wt-banner[variant="panel"]');
      expect(panel?.getAttribute("danger-icon")).toBe("no-wifi");
      expect(cover.textContent).toContain(ten);
      const button = cover.querySelector("wt-icon-button")!.shadowRoot!.querySelector("button")!;
      const start = button.getBoundingClientRect();

      await vi.advanceTimersByTimeAsync(1_000);
      await el.updateComplete;
      expect(cover.textContent).toContain(nine);
      expect(button.getBoundingClientRect().x).toBe(start.x);
      expect(cover.querySelector('[aria-live], [role="status"]')).toBeNull();
      expect(button.getAttribute("aria-label")).toBe(label);
      expect(start.width).toBeGreaterThanOrEqual(44);
      expect(start.height).toBeGreaterThanOrEqual(44);
      expect(getComputedStyle(button).color).toBe(getComputedStyle(dialog).color);
      const svg = button.querySelector("wt-icon")!.shadowRoot!.querySelector("svg")!;
      expect(svg.getBoundingClientRect().width).toBeGreaterThanOrEqual(20);

      const again = vi.fn();
      el.addEventListener("check-again", again);
      button.focus();
      vi.useRealTimers();
      await userEvent.keyboard("{Enter}");
      expect(again).toHaveBeenCalledOnce();
      el.salesWait = { reason: "unreachable", checking: true, nextCheckAt: undefined };
      await el.updateComplete;
      expect(cover.textContent).toContain(checking);
      expect(button.getBoundingClientRect().x).toBe(start.x);
    },
  );

  it.each([350, 390])("keeps el servidor together at %i px", async (width) => {
    const before = currentLocale();
    const viewport = [innerWidth, innerHeight] as const;
    onTestFinished(() => setLocale(before));
    setLocale("es-ES");
    await page.viewport(width, 844);
    try {
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi(),
        salesWait: { reason: "unreachable", checking: true, nextCheckAt: undefined },
      });
      await flush(el);
      const cover = el.shadowRoot!.querySelector("wt-stop-screen")!;
      const panel = cover.querySelector("wt-banner")!;
      const words = await vi.waitFor(() => {
        const wordNode = [
          ...(panel.shadowRoot!.querySelector('slot[name="message"]')?.childNodes ?? []),
        ].find(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.endsWith("servidor."),
        );
        expect(wordNode).toBeDefined();
        return wordNode!;
      });
      const end = words.textContent!.length;
      const phrase = document.createRange();
      phrase.setStart(words, end - "el servidor.".length);
      phrase.setEnd(words, end);
      expect(phrase.getClientRects()).toHaveLength(1);
    } finally {
      await page.viewport(...viewport);
    }
  });

  it("shows the main-server strip, with the switch, in place of the waiting sentence", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      serverWaiting: true,
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("till-main-server-strip")).toBeNull();
    el.mainServerSilent = true;
    el.spareAnswering = true;
    el.mainServerRefused = true;
    await el.updateComplete;
    const strip = el.shadowRoot!.querySelector<
      HTMLElement & { showSwitch: boolean; spareAnswering: boolean; refused: boolean }
    >("till-main-server-strip")!;
    expect(strip.showSwitch).toBe(true);
    expect(strip.spareAnswering).toBe(true);
    expect(strip.refused).toBe(true);
    const status = el.shadowRoot!.querySelector("[data-server-status]")!;
    expect(status.textContent).not.toContain(t("server.waiting_sales"));
    expect(status.querySelector("[data-check-again]")).not.toBeNull();
  });

  it("while the main box is silent, fills the screen with the panel in place of the PIN pad, until the main box answers again", async () => {
    localStorage.setItem("waitron.lastOperator.dev1", "p2");
    const since = Date.now() - 22_000;
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      deviceId: "dev1",
      serverWaiting: true,
    });
    await flush(el);
    expect(query(el, "till-numeric-pad")).not.toBeNull();
    el.mainServerSilent = true;
    el.spareAnswering = true;
    el.mainSilentSince = since;
    await el.updateComplete;
    const panel = el.shadowRoot!.querySelector<
      HTMLElement & { panel: boolean; silentSince: number | null }
    >("till-main-server-strip")!;
    expect(panel.panel).toBe(true);
    expect(panel.silentSince).toBe(since);
    expect(query(el, "till-numeric-pad")).toBeNull();
    expect(query(el, "h1.pin-heading")).toBeNull();
    expect(query(el, "wt-language-chooser")).toBeNull();
    expect(panel.querySelector("[data-check-again]")).not.toBeNull();
    el.mainServerSilent = false;
    el.serverWaiting = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("till-main-server-strip")).toBeNull();
    expect(query(el, "till-numeric-pad")).not.toBeNull();
    expect(query(el, "h1.pin-heading")!.textContent).toContain("Ben");
  });

  it("hands the panel the time the main box last answered, to count the last contact from", async () => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("en-GB");
    const answered = Date.now() - 60_000;
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      deviceId: "dev1",
      serverWaiting: true,
      mainServerSilent: true,
      mainSilentSince: Date.now() - 20_000,
      mainLastAnsweredAt: answered,
    });
    const panel = el.shadowRoot!.querySelector<HTMLElement & { lastAnsweredAt: number | null }>(
      "till-main-server-strip",
    )!;
    expect(panel.lastAnsweredAt).toBe(answered);
    expect(panel.shadowRoot!.textContent).toContain("Last contact: 1 min ago.");
  });

  describe("the full-screen panel", () => {
    type Updating = HTMLElement & { updateComplete: Promise<unknown> };
    const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

    async function mountPanel(): Promise<{ el: TillLockScreen; panel: Updating }> {
      const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
        api: stubApi(),
        serverWaiting: true,
        mainServerSilent: true,
        spareAnswering: true,
        showCloudEmergency: true,
        mainSilentSince: Date.now() - 22_000,
      });
      await flush(el);
      const panel = el.shadowRoot!.querySelector<Updating>("till-main-server-strip")!;
      await panel.updateComplete;
      return { el, panel };
    }

    async function nativeButton(button: Element): Promise<HTMLButtonElement> {
      await (button as Updating).updateComplete;
      return button.shadowRoot!.querySelector("button")!;
    }

    it("on a short screen, in Spanish, with every control, the heading can be scrolled to", async () => {
      const before = currentLocale();
      const oldWidth = innerWidth;
      const oldHeight = innerHeight;
      setLocale("es-ES");
      await page.viewport(320, 256);
      try {
        const { panel } = await mountPanel();
        const strip = panel.shadowRoot!.querySelector<HTMLElement>("[data-main-server-strip]")!;
        const heading = panel.shadowRoot!.querySelector<HTMLElement>(".heading")!;
        expect(heading.textContent).toContain(t("server.main_silent"));
        expect(panel.shadowRoot!.querySelector("[data-switch-to-spare]")).not.toBeNull();
        expect(panel.shadowRoot!.querySelector("[data-start-in-cloud]")).not.toBeNull();
        const checkAgain = panel.querySelector("[data-check-again]")!;
        await nativeButton(checkAgain);
        for (const button of panel.shadowRoot!.querySelectorAll("wt-button")) {
          await nativeButton(button);
        }
        await frame();
        // The case only means something while the content is taller than the screen.
        expect(strip.scrollHeight).toBeGreaterThan(strip.clientHeight);
        strip.scrollTop = 0;
        expect(heading.getBoundingClientRect().top).toBeGreaterThanOrEqual(
          strip.getBoundingClientRect().top,
        );
        strip.scrollTop = strip.scrollHeight;
        expect(checkAgain.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          strip.getBoundingClientRect().bottom + 1,
        );
      } finally {
        await page.viewport(oldWidth, oldHeight);
        setLocale(before);
      }
    });

    it("offers one Try again, which asks the boxes again, and no Check again", async () => {
      const before = currentLocale();
      onTestFinished(() => setLocale(before));
      setLocale("en-GB");
      const { el, panel } = await mountPanel();
      const checks = vi.fn();
      el.addEventListener("check-again", checks);
      const labelled = (word: string) =>
        [
          ...panel.querySelectorAll<Updating>("wt-button"),
          ...panel.shadowRoot!.querySelectorAll<Updating>("wt-button"),
        ].filter((button) => button.textContent!.trim() === word);

      expect(labelled("Check again")).toHaveLength(0);
      const tryAgain = labelled("Try again");
      expect(tryAgain).toHaveLength(1);
      (await nativeButton(tryAgain[0]!)).click();
      expect(checks).toHaveBeenCalledOnce();
    });

    it("draws Try again like the panel's own buttons: large, filled and worded the other way round", async () => {
      const { panel } = await mountPanel();
      const checkAgain = await nativeButton(panel.querySelector("[data-check-again]")!);
      const switchButton = await nativeButton(
        panel.shadowRoot!.querySelector("[data-switch-to-spare]")!,
      );
      const look = getComputedStyle(checkAgain);
      const onDanger = tokenColour(panel, "--wt-color-on-danger");
      const danger = tokenColour(panel, "--wt-color-danger");
      expect(onDanger).not.toBe(danger);
      expect(look.backgroundColor).toBe(onDanger);
      expect(look.color).toBe(danger);
      expect(look.borderTopColor).toBe(onDanger);
      const own = getComputedStyle(switchButton);
      expect([look.fontSize, look.minHeight, look.width]).toEqual([
        own.fontSize,
        own.minHeight,
        own.width,
      ]);
    });

    it("gives Try again a hover cue that keeps its label's colours", async () => {
      const { panel } = await mountPanel();
      const checkAgain = await nativeButton(panel.querySelector("[data-check-again]")!);
      const resting = getComputedStyle(checkAgain);
      const before = [resting.borderTopColor, resting.backgroundColor, resting.color];
      await userEvent.hover(checkAgain);
      await expect.poll(() => checkAgain.matches(":hover")).toBe(true);
      const hovered = getComputedStyle(checkAgain);
      expect(hovered.borderTopColor).not.toBe(before[0]);
      expect(hovered.borderTopColor).toBe(tokenColour(panel, "--wt-color-danger"));
      expect([hovered.backgroundColor, hovered.color]).toEqual(before.slice(1));
    });
  });

  it("draws no line while a server takes sales", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      serverWaiting: false,
    });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-server-status]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-check-again]")).toBeNull();
  });

  it("draws no line by default, as on a till with no router", async () => {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
    await flush(el);
    expect(el.shadowRoot!.querySelector("[data-server-status]")).toBeNull();
  });

  it("shows the startup cover and Check now label in Spanish", async () => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("es-ES");
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      salesWait: { reason: "bucket", checking: false, nextCheckAt: undefined },
    });
    await flush(el);
    const cover = el.shadowRoot!.querySelector("wt-stop-screen")!;
    expect(cover?.heading).toBe("El servidor se está iniciando");
    expect(cover.querySelector("wt-icon-button")?.label).toBe("Comprobar ahora");
  });
});

describe("the venue logo and Powered by on the sign-in", () => {
  const LEGAL_NAME = "Bar Pepe SL";
  const LIGHT = png(120, 40);
  const WIDE = png(800, 100);
  const never = () => new Promise<Response>(() => {});
  const rejecting = () => Promise.reject(new TypeError("Failed to fetch"));
  const withLogo = (light: string, dark: string | null = null) => ({
    ...FIXTURE_ANSWER,
    hash: "logo-hash",
    logo: { light, dark },
  });

  /** Starts the venue theme from a stored copy, or with none when `answer` is null (waiting). */
  function startFrom(answer: unknown): void {
    if (answer === null) localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
    else localStorage.setItem(VENUE_THEME_STORAGE_KEY, JSON.stringify(answer));
    startVenueTheme(document.documentElement, { fetchImpl: never });
  }

  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const screen = (el: TillLockScreen) => query(el, ".screen")!;
  const logoOf = (el: TillLockScreen) => query(el, "wt-venue-logo") as WtVenueLogo | null;
  const poweredBy = (el: TillLockScreen) => query(el, "wt-powered-by") as WtPoweredBy | null;
  const centre = (r: DOMRect) => (r.left + r.right) / 2;

  /** The box around what the line draws: its words and Waitron's lockup, not its full-width host. */
  async function lineBox(line: WtPoweredBy): Promise<DOMRect> {
    await line.updateComplete;
    const lockup = line.shadowRoot!.querySelector<WtWaitronLockup>('[part="lockup"]')!;
    await lockup.updateComplete;
    await frame();
    const a = line.shadowRoot!.querySelector('[part="label"]')!.getBoundingClientRect();
    const b = lockup.getBoundingClientRect();
    const left = Math.min(a.left, b.left);
    const top = Math.min(a.top, b.top);
    return new DOMRect(
      left,
      top,
      Math.max(a.right, b.right) - left,
      Math.max(a.bottom, b.bottom) - top,
    );
  }

  async function mountWithLogo(props: Partial<TillLockScreen> = {}, theme?: "light" | "dark") {
    const loads = nextLogoLoad();
    const mounted = await mountWidget<TillLockScreen>(
      "till-lock-screen",
      { api: stubApi(), legalName: LEGAL_NAME, ...props },
      theme,
    );
    await flush(mounted.el);
    const loaded = await loads;
    await frame();
    return { ...mounted, ...loaded };
  }

  let width = 0;
  let height = 0;
  beforeEach(() => {
    width = window.innerWidth;
    height = window.innerHeight;
  });
  afterEach(async () => {
    await page.viewport(width, height);
    localStorage.removeItem(VENUE_THEME_STORAGE_KEY);
    startVenueTheme(document.documentElement, { fetchImpl: rejecting });
  });

  it("with a venue logo, the logo sits above the heading, centred, named by the legal name", async () => {
    startFrom(withLogo(LIGHT));
    const { el, logo, img } = await mountWithLogo();
    expect(logo).toBe(logoOf(el));
    expect(logo.getAttribute("size")).toBe("sign-in");
    expect(logo.getAttribute("light")).toBe(LIGHT);
    expect(logo.getAttribute("alt")).toBe(LEGAL_NAME);
    expect(img.alt).toBe(LEGAL_NAME);
    expect(logo.children).toHaveLength(0);
    const place = logo.parentElement!;
    expect(place.classList.contains("logo-place")).toBe(true);
    expect(screen(el).firstElementChild).toBe(place);
    const heading = query(el, ".names-bar")!.getBoundingClientRect();
    const drawn = img.getBoundingClientRect();
    expect(img.naturalWidth).toBeGreaterThan(0);
    expect(drawn.height).toBeCloseTo(96, 0);
    expect(heading.top - place.getBoundingClientRect().bottom).toBeCloseTo(16, 0);
    expect(drawn.bottom).toBeLessThanOrEqual(heading.top);
    expect(
      Math.abs(centre(drawn) - centre(screen(el).getBoundingClientRect())),
    ).toBeLessThanOrEqual(1);
  });

  it("names the logo by a legal name that arrives later", async () => {
    startFrom(withLogo(LIGHT));
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api: stubApi() });
    expect(logoOf(el)!.getAttribute("alt")).toBe("");
    el.legalName = LEGAL_NAME;
    await el.updateComplete;
    expect(logoOf(el)!.getAttribute("alt")).toBe(LEGAL_NAME);
  });

  it("with none, no logo and no Powered by, as today", async () => {
    startFrom(FIXTURE_ANSWER);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      legalName: LEGAL_NAME,
      canChooseDevice: true,
    });
    await flush(el);
    expect(currentVenueLogo().kind).toBe("none");
    expect(logoOf(el)).toBeNull();
    expect(query(el, ".logo-place")).toBeNull();
    expect(poweredBy(el)).toBeNull();
    expect(screen(el).firstElementChild!.classList.contains("names-bar")).toBe(true);
  });

  it("waiting draws an empty 96 px box and no Powered by", async () => {
    startFrom(null);
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      legalName: LEGAL_NAME,
    });
    await flush(el);
    expect(currentVenueLogo().kind).toBe("waiting");
    const logo = logoOf(el)!;
    expect(logo.getAttribute("size")).toBe("sign-in");
    expect(logo.hasAttribute("light")).toBe(false);
    expect(logo.children).toHaveLength(0);
    await logo.updateComplete;
    const box = logo.shadowRoot!.querySelector(".box")!.getBoundingClientRect();
    expect(box.height).toBeCloseTo(96, 0);
    expect(box.width).toBe(0);
    expect(poweredBy(el)).toBeNull();
  });

  it("a failed logo leaves no logo and no Powered by", async () => {
    startFrom(withLogo("/no-such.png"));
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi(),
      legalName: LEGAL_NAME,
    });
    const logo = logoOf(el)!;
    await expect.poll(() => logo.hasAttribute("failed")).toBe(true);
    await expect.poll(() => poweredBy(el)).toBeNull();
    expect(logo.children).toHaveLength(0);
    expect(logo.shadowRoot!.querySelector("img")).toBeNull();
    expect(logo.getBoundingClientRect().width).toBe(0);
    await flush(el);
    const heading = query(el, ".names-bar")!.getBoundingClientRect();
    expect(Math.abs(heading.top - screen(el).getBoundingClientRect().top)).toBeLessThanOrEqual(1);
  });

  it("under Dark with one image the logo sits on the plate", async () => {
    startFrom(withLogo(LIGHT));
    const { el, logo } = await mountWithLogo({}, "dark");
    expect(logo).toBe(logoOf(el));
    expect(logo.shadowRoot!.querySelector(".box")!.hasAttribute("data-plate")).toBe(true);
  });

  async function expectPoweredByLast(el: TillLockScreen, after: Element): Promise<void> {
    const line = poweredBy(el)!;
    expect(line).not.toBeNull();
    expect(screen(el).lastElementChild).toBe(line);
    expect(line.previousElementSibling).toBe(after);
    expect(line.getAttribute("label")).toBe(t("login.powered_by"));
    expect(line.shadowRoot!.querySelector('[part="label"]')!.textContent).toBe(
      t("login.powered_by"),
    );
    const box = await lineBox(line);
    const above = after.getBoundingClientRect();
    expect(line.getBoundingClientRect().top - above.bottom).toBeCloseTo(16, 0);
    expect(Math.abs(centre(box) - centre(screen(el).getBoundingClientRect()))).toBeLessThanOrEqual(
      1,
    );
  }

  it("keeps Powered by 16 px below the names when Switch device moves into the menu", async () => {
    startFrom(withLogo(LIGHT));
    const { el } = await mountWithLogo({ canChooseDevice: true });
    expect(query(el, "wt-row-actions [data-switch-device]")).not.toBeNull();
    await expectPoweredByLast(el, query(el, ".roster")!);
  });

  it("Powered by comes last after the PIN pad and Switch device", async () => {
    startFrom(withLogo(LIGHT));
    const { el } = await mountWithLogo({
      canChooseDevice: true,
    });
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    const pad = query(el, "till-numeric-pad")!;
    const switchDevice = query(el, "[data-switch-device]")!;
    expect(pad.compareDocumentPosition(switchDevice) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    await expectPoweredByLast(el, switchDevice.closest(".switch-place")!);
  });

  it("without dev mode, Powered by sits 16 px under the names", async () => {
    startFrom(withLogo(LIGHT));
    const { el } = await mountWithLogo({});
    await expectPoweredByLast(el, query(el, ".roster")!);
  });

  it("says Powered by in Spanish from the strings", async () => {
    const before = currentLocale();
    setLocale("es-ES");
    try {
      startFrom(withLogo(LIGHT));
      const { el } = await mountWithLogo();
      const line = poweredBy(el)!;
      expect(line.getAttribute("label")).toBe(t("login.powered_by"));
      expect(line.getAttribute("label")).not.toBe("Powered by");
    } finally {
      setLocale(before);
    }
  });

  it("at phone width the logo is at most 320 wide and the line stays in the window", async () => {
    await page.viewport(390, 844);
    await frame();
    startFrom(withLogo(WIDE));
    const { el, img } = await mountWithLogo({ canChooseDevice: true });
    expect(img.getBoundingClientRect().width).toBeLessThanOrEqual(320);
    expect(img.getBoundingClientRect().width).toBeGreaterThan(200);
    const box = await lineBox(poweredBy(el)!);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(window.innerWidth);
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
  });
});

describe("typing on the sign-in PIN pad with a keyboard", () => {
  async function pinFor(api: TillApi): Promise<TillLockScreen> {
    const { el } = await mountWidget<TillLockScreen>("till-lock-screen", { api });
    await flush(el);
    click(el, '.operator-button[data-person="p1"]');
    await el.updateComplete;
    await blurAll();
    return el;
  }

  const dots = (el: TillLockScreen) => el.shadowRoot!.querySelectorAll("[data-pin-dot]");

  it("types the PIN and Enter logs in with it, leading zero kept", async () => {
    const login = vi.fn().mockResolvedValue({ personId: "p1", permissions: [], locale: null });
    const el = await pinFor(stubApi({ login }));
    await userEvent.keyboard("0123");
    await el.updateComplete;
    expect(dots(el)).toHaveLength(4);
    await userEvent.keyboard("{Enter}");
    await flush(el);
    expect(login).toHaveBeenCalledExactlyOnceWith("p1", "0123");
  });

  it("Enter requires four digits to send a PIN", async () => {
    const api = stubApi();
    const el = await pinFor(api);
    await userEvent.keyboard("{Enter}012{Enter}");
    await flush(el);
    expect(api.login).not.toHaveBeenCalled();
    await userEvent.keyboard("3{Enter}");
    await flush(el);
    expect(api.login).toHaveBeenCalledExactlyOnceWith("p1", "0123");
  });

  it("Escape goes back to the list of people", async () => {
    const el = await pinFor(stubApi());
    await userEvent.keyboard("12{Escape}");
    await el.updateComplete;
    expect(query(el, "till-numeric-pad")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll(".operator-button")).toHaveLength(2);
  });

  it("Delete empties the PIN", async () => {
    const el = await pinFor(stubApi());
    await userEvent.keyboard("123");
    await el.updateComplete;
    expect(dots(el)).toHaveLength(3);
    await userEvent.keyboard("{Delete}");
    await el.updateComplete;
    expect(dots(el)).toHaveLength(0);
  });

  it("Enter twice quickly sends one login", async () => {
    let answer!: (value: unknown) => void;
    const login = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const el = await pinFor(stubApi({ login }));
    await userEvent.keyboard("1234{Enter}");
    await el.updateComplete;
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    answer({ personId: "p1", permissions: [], locale: null });
    await flush(el);
    expect(login).toHaveBeenCalledExactlyOnceWith("p1", "1234");
  });

  it("while sign-in is throttled, typing changes nothing", async () => {
    const login = vi.fn().mockRejectedValue({ code: "pin.throttled", retryAfterSeconds: 30 });
    const el = await pinFor(stubApi({ login }));
    await userEvent.keyboard("1234");
    await el.updateComplete;
    click(el, ".submit");
    await flush(el);
    expect(query(el, ".pad-wrap[inert]")).not.toBeNull();
    await blurAll();
    await userEvent.keyboard("5{Delete}{Enter}");
    await flush(el);
    expect(dots(el)).toHaveLength(4);
    expect(login).toHaveBeenCalledTimes(1);
  });

  it("draws no text field while the PIN pad shows", async () => {
    const el = await pinFor(stubApi());
    expect(query(el, "till-numeric-pad")).not.toBeNull();
    expect(textFieldsIn(el.shadowRoot!)).toEqual([]);
  });
});

describe("the staff chooser and the PIN screen share one frame", () => {
  let width = 0;
  let height = 0;
  beforeEach(async () => {
    width = window.innerWidth;
    height = window.innerHeight;
    await page.viewport(1024, 900);
  });
  afterEach(async () => {
    window.scrollTo(0, 0);
    await page.viewport(width, height);
  });

  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

  /** Stands in for the till shell: a flex column at least the window's height, with the screen as a growing child (`flex: 1 0 auto`, as till-app-layout-styles.ts sets). */
  async function mountInShell(
    staff: StaffMember[] = [ana, ben],
    props: Partial<TillLockScreen> = {},
  ): Promise<TillLockScreen> {
    const { el, host } = await mountWidget<TillLockScreen>("till-lock-screen", {
      api: stubApi({ listStaff: vi.fn().mockResolvedValue(staff) }),
      canChooseDevice: true,
      ...props,
    });
    host.style.display = "flex";
    host.style.flexDirection = "column";
    host.style.minBlockSize = "100dvh";
    el.style.flex = "1 0 auto";
    await flush(el);
    return el;
  }

  const rect = (el: TillLockScreen, selector: string) =>
    el.shadowRoot!.querySelector(selector)!.getBoundingClientRect();

  /** The button people actually see and tap, inside the wt-button host. */
  async function visibleButton(el: TillLockScreen, selector: string): Promise<DOMRect> {
    const button = el.shadowRoot!.querySelector(selector) as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    await button.updateComplete;
    return button.shadowRoot!.querySelector('[part="button"]')!.getBoundingClientRect();
  }

  async function keyRect(el: TillLockScreen): Promise<DOMRect> {
    const pad = el.shadowRoot!.querySelector("till-numeric-pad")!;
    await (pad as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
    return pad.shadowRoot!.querySelector('[data-key="1"]')!.getBoundingClientRect();
  }

  it("keeps Try again clear of the roster and visible above the PIN keys", async () => {
    await page.viewport(390, 844);
    const el = await mountInShell([ana, ben], {
      deviceId: "till",
      bootFailed: true,
      retryBoot: vi.fn(),
    });
    const panel = () => rect(el, "[data-first-read-failed]");
    const checkRetry = () =>
      expect
        .soft(rect(el, "[data-first-read-retry]").left)
        .toBeGreaterThanOrEqual(rect(el, "[data-danger-title]").right);
    await document.fonts.ready;
    checkRetry();
    expect.soft(rect(el, "[data-person]").top - panel().bottom).toBeGreaterThanOrEqual(12);
    click(el, "[data-person]");
    await flush(el);
    expect(panel().bottom).toBeLessThanOrEqual(rect(el, ".pin-notices").bottom);
    expect(panel().bottom).toBeLessThanOrEqual((await keyRect(el)).top);
    await page.viewport(1024, 768);
    await frame();
    checkRetry();
  });

  it("starts each failed read on its own line with one retry", async () => {
    const el = await mountInShell([], {
      api: stubApi({ listStaff: vi.fn().mockRejectedValue({ code: "server.internal" }) }),
      bootFailed: true,
      retryBoot: vi.fn(),
    });
    const title = el.shadowRoot!.querySelector<HTMLElement>("[data-danger-title]")!;
    expect(title.innerText).toBe([t("boot.error"), t("login.load_failed")].join("\n"));
  });

  for (const [w, h] of [
    [1024, 900],
    [390, 844],
  ] as const) {
    describe(`at ${w}×${h}`, () => {
      beforeEach(async () => {
        await page.viewport(w, h);
        await frame();
      });

      it("draws a short name as tall as a PIN key", async () => {
        const el = await mountInShell([ana, ben], { deviceId: "paired" });
        expect(rect(el, '[data-person="p1"]').top).toBe(rect(el, '[data-person="p2"]').top);
        const name = await visibleButton(el, '[data-person="p1"]');
        const card = query(el, '[data-person="p1"]')!.shadowRoot!.querySelector("button")!;
        expect(getComputedStyle(card).fontSize).toBe("16px");
        expect(getComputedStyle(card).paddingInlineStart).toBe("12px");
        click(el, '[data-person="p1"]');
        await flush(el);
        const key = await keyRect(el);
        expect(name.height).toBeCloseTo(key.height, 0);
      });

      it("offers Choose another device in the names menu and below the PIN actions", async () => {
        const el = await mountInShell();
        expect(query(el, "wt-row-actions [data-switch-device]")).not.toBeNull();
        click(el, '[data-person="p1"]');
        await flush(el);
        expect(rect(el, "[data-switch-device]").top).toBeGreaterThanOrEqual(
          rect(el, ".actions").bottom,
        );
      });
    });
  }

  it.each(["Administrator", "Alexandra Elizabeth Montgomery-Fitzgerald of Worthington Hall"])(
    "keeps %s inside its paired card at phone width",
    async (displayName) => {
      await page.viewport(390, 600);
      await frame();
      const long: StaffMember = {
        personId: "p3",
        displayName,
      };
      const el = await mountInShell([ana, long], { deviceId: "paired" });
      const range = document.createRange();
      range.selectNodeContents(query(el, '[data-person="p3"]')!);
      const label = range.getBoundingClientRect();
      const button = await visibleButton(el, '[data-person="p3"]');
      if (displayName.includes(" ")) expect(label.height).toBeGreaterThan(30);
      expect(label.right).toBeLessThanOrEqual(button.right);
      expect(label.top).toBeGreaterThanOrEqual(button.top);
      expect(label.bottom).toBeLessThanOrEqual(button.bottom);
    },
  );

  it("shows one connection panel when Kitchen startup also has a boot error", async () => {
    const el = await mountInShell([ana, ben], {
      kitchenUnavailable: true,
      noBoxAnswering: true,
      bootFailed: true,
    });
    expect(el.shadowRoot!.querySelectorAll('[data-stage="unreachable"]')).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("wt-banner[data-server-notice]")).toBeNull();
  });

  it("keeps kitchen Retry inside the failed-load panel on a phone", async () => {
    await page.viewport(390, 600);
    await frame();
    const el = await mountInShell([ana, ben], {
      kitchenUnavailable: true,
      retryKitchen: async () => {},
    });
    const retry = rect(el, "[data-first-read-retry]");
    const notice = rect(el, ".first-read-notice");
    expect(retry.left).toBeGreaterThanOrEqual(notice.left);
    expect(retry.right).toBeLessThanOrEqual(notice.right);
  });

  it("keeps Choose another device well apart from the names and the PIN actions", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      personId: `m${i}`,
      displayName: `Person ${i}`,
    }));
    const el = await mountInShell(many);
    expect(rect(el, "wt-row-actions").bottom).toBeLessThanOrEqual(
      rect(el, '[data-person="m0"]').top,
    );
    click(el, '[data-person="m0"]');
    await flush(el);
    expect(
      rect(el, "[data-switch-device]").top - rect(el, ".actions").bottom,
    ).toBeGreaterThanOrEqual(32);
  });

  it("does not clip a long list, so the page can scroll to its last name", async () => {
    const many = Array.from({ length: 30 }, (_, i) => ({
      personId: `m${i}`,
      displayName: `Person ${i}`,
    }));
    const el = await mountInShell(many);
    expect(document.documentElement.scrollHeight).toBeGreaterThan(window.innerHeight);
    const last = query(el, '[data-person="m29"]')!;
    expect(last.getBoundingClientRect().top).toBeGreaterThan(window.innerHeight);
    last.scrollIntoView({ block: "end" });
    await frame();
    const box = last.getBoundingClientRect();
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(window.innerHeight + 1);
  });
});
