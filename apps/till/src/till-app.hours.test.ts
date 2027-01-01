import { dialogOpenUnder } from "./widgets/track-dialog.js";
import { pageEntry, settledAt, pressBack } from "../test/window-back.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, openTillMore, pageAt, resetPage } from "./widgets/test-helpers.js";
import { currentLocale, fill, setLocale, t } from "./i18n/t.js";
import { codeMessage } from "./i18n/codes.js";
import {
  clockApp,
  clockPage,
  clockState,
  deferred,
  pageButton,
  signIn,
  shellAction,
  working,
} from "../test/clock-app.js";
import { hoursView } from "../test/hours-fixtures.js";
import {
  attendanceEntry,
  attendanceInbox,
  attendanceItem,
  attendancePrompt,
  attendanceTillUsePrompt,
} from "../test/attendance-fixtures.js";
import { formatBusinessDate } from "@waitron/shared";
import { asPage, expectAtEdges } from "../test/page-layout.js";
import type { TillApp } from "./till-app.js";
import { hoursViewSpanish } from "@waitron/workforce/hours-strings";
import type { AttendanceInbox, PersonHours } from "./api/client.js";
import type { ResumedSession } from "./api/device-session-api.js";
import type { TillHoursScreen } from "./screens/till-hours-screen.js";
const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  localStorage.clear();
  setLocale(locale);
});
const screen = (el: TillApp) => el.shadowRoot!.querySelector<TillHoursScreen>("till-hours-screen");
const openYou = (el: TillApp) => openTillMore(el.shadowRoot!.querySelector("till-shell")!, "you");
const account = {
  personId: "p1",
  displayName: "Ana",
  locale: null,
  permissions: [],
  email: "ana@example.test",
  telephone: "+34600111222",
};

it("shows the timed contact placeholders and slow-read message in You", async () => {
  const pending = deferred<ResumedSession>();
  const f = await clockApp({
    state: clockState("working", "in"),
    api: { resume: () => pending.promise },
  });
  await signIn(f.el);
  await working(f.el);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const menu = await openYou(f.el);
    expect(menu.querySelectorAll("till-signed-in-account wt-placeholder")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(300);
    expect(menu.querySelectorAll("till-signed-in-account wt-placeholder")).toHaveLength(2);
    const waiting = page.getByText("Still waiting for the box…", { exact: true });
    expect(waiting.query()).toBeNull();
    await vi.advanceTimersByTimeAsync(4_700);
    await expect.element(waiting, { timeout: 1_000 }).toBeVisible();
    expectNoticeInset(waiting.element());
    pending.resolve(account);
    await expect.element(page.getByText(account.email), { timeout: 1_000 }).toBeVisible();
    expect(waiting.query()).toBeNull();
    expect(menu.querySelectorAll("till-signed-in-account wt-placeholder")).toHaveLength(0);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps details hidden on a refusal and loads them after Try again", async () => {
  const resume = vi
    .fn()
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockResolvedValue(account);
  const f = await clockApp({ state: clockState("working", "in"), api: { resume } });
  await signIn(f.el);
  await working(f.el);
  await openYou(f.el);
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await expect.element(retry, { timeout: 1_000 }).toBeVisible();
  expectNoticeInset(retry.element());
  expect.soft(getComputedStyle(retry.element()).borderTopWidth).toBe("1px");
  await expect.element(page.getByRole("button", { name: "Phone" })).toBeDisabled();
  await expect.element(page.getByText(account.email)).not.toBeInTheDocument();
  await retry.click();
  await expect.element(page.getByText(account.email)).toBeVisible();
  await expect.element(page.getByRole("button", { name: /Phone.*600111222/ })).toBeEnabled();
  expect(resume.mock.calls).toEqual([["p1"], ["p1"]]);
});

function expectNoticeInset(child: Element) {
  const notice =
    child.closest(".first-read-notice") ??
    (child.getRootNode() as ShadowRoot).host.closest(".first-read-notice")!;
  const bounds = notice.getBoundingClientRect();
  const accountBounds = notice.closest("till-signed-in-account")!.getBoundingClientRect();
  const inset = parseFloat(getComputedStyle(notice).getPropertyValue("--wt-space-5"));
  expect.soft(bounds.left - accountBounds.left).toBeCloseTo(inset);
  expect.soft(accountBounds.right - bounds.right).toBeCloseTo(inset);
}

it("ignores a late account read after a different person signs in", async () => {
  const old = deferred<ResumedSession>();
  const resume = vi.fn((id: string) =>
    id === "p1"
      ? old.promise
      : Promise.resolve({
          ...account,
          personId: id,
          displayName: "Luis",
          email: "luis@example.test",
        }),
  );
  const f = await clockApp({ state: clockState("working", "in"), api: { resume } });
  await signIn(f.el);
  await working(f.el);
  const menu = await openYou(f.el);
  await vi.waitFor(() => expect(resume).toHaveBeenCalledWith("p1"));
  await userEvent.click(menu.querySelector<HTMLElement>("[data-floor-layer-back]")!);
  await userEvent.click(menu.querySelector<HTMLElement>(".logout")!);
  await vi.waitFor(() => expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  f.setState(clockState("working", "in", "p2"));
  await signIn(f.el, "p2");
  await working(f.el);
  await openYou(f.el);
  await expect.element(page.getByText("luis@example.test")).toBeVisible();
  old.resolve(account);
  await old.promise;
  await f.el.updateComplete;
  await expect.element(page.getByText(account.email)).not.toBeInTheDocument();
});

it("saves the signed-in person's phone and shows the returned number in You", async () => {
  const putTelephone = vi.fn().mockResolvedValue({ telephone: "612 345 678" });
  const f = await clockApp({
    state: clockState("working", "in"),
    api: { resume: async () => ({ ...account, telephone: null }), putTelephone },
  });
  await signIn(f.el);
  await working(f.el);
  await openYou(f.el);
  await expect.element(page.getByText(account.email), { timeout: 1_000 }).toBeVisible();
  await page.getByRole("button", { name: t("visit.phone"), exact: true }).click();
  await page.getByRole("textbox", { name: t("visit.phone") }).fill("612 345 678");
  await page.getByRole("button", { name: t("visit.save"), exact: true }).click();
  const updated = page.getByRole("button", { name: /Phone.*612 345 678/ });
  await vi.waitFor(() => expect(updated.query()?.matches(":focus")).toBe(true), { timeout: 1_000 });
  expect(putTelephone).toHaveBeenCalledExactlyOnceWith("612 345 678");
});

it("keeps Phone Save legible while it is pressed", async () => {
  const f = await clockApp({
    state: clockState("working", "in"),
    api: {
      resume: async () => ({ ...account, telephone: null }),
      putTelephone: async () => ({ telephone: null }),
    },
  });
  await signIn(f.el);
  await working(f.el);
  await openYou(f.el);
  await page.getByRole("button", { name: t("visit.phone"), exact: true }).click();
  const save = page.getByRole("button", { name: t("visit.save"), exact: true });
  await expect.element(save).toBeDisabled();
  const button = save.element();
  const disabledOpacity = getComputedStyle(button).opacity;
  await page.getByRole("textbox", { name: t("visit.phone") }).fill("612 345 678");
  await expect.element(save).toBeEnabled();
  const probe = document.createElement("span");
  probe.style.color = "var(--wt-color-primary-hover)";
  button.append(probe);
  const expectedFill = getComputedStyle(probe).color;
  probe.remove();
  let pressedFill: string | undefined;
  button.addEventListener(
    "mousedown",
    () => {
      if (button.matches(":active")) pressedFill = getComputedStyle(button).backgroundColor;
    },
    { once: true },
  );
  await save.click();
  expect.soft(pressedFill).toBe(expectedFill);
  expect.soft(disabledOpacity).toBe("1");
});

it.each([
  ["visit.change_pin", "Back"],
  ["visit.change_pin", "Escape"],
  ["shell.language", "Back"],
  ["shell.language", "Escape"],
  ["visit.phone", "Back"],
  ["visit.phone", "Escape"],
] as const)("returns focus to %s in You after %s", async (setting, leave) => {
  const f = await clockApp({
    state: clockState("working", "in"),
    api: { resume: async () => account },
  });
  await signIn(f.el);
  await working(f.el);
  await openYou(f.el);
  await expect.element(page.getByText(account.email), { timeout: 1_000 }).toBeVisible();
  const row = page.getByRole("button", { name: new RegExp(`^${t(setting)}`) });
  await row.click();
  const back = page.getByText(t("action.back"), { exact: true });
  await expect.element(back, { timeout: 1_000 }).toBeVisible();
  if (leave === "Back") await back.click();
  else await userEvent.keyboard("{Escape}");
  const shell = f.el.shadowRoot!.querySelector("till-shell")!;
  const menu = shell.shadowRoot!.querySelector('wt-row-actions[data-test="more-menu"]')!;
  await vi.waitFor(
    () => {
      expect(menu.shadowRoot!.querySelector("[popover]")?.matches(":popover-open")).toBe(true);
      expect(row.query()?.matches(":focus")).toBe(true);
    },
    { timeout: 1_000 },
  );
});

it("returns to sign-in with PIN changed after changing a signed-in person's PIN", async () => {
  const putPin = vi.fn().mockResolvedValue(undefined);
  const f = await clockApp({ state: clockState("working", "in"), api: { putPin } });
  await signIn(f.el);
  await working(f.el);
  await openYou(f.el);
  const change = page.getByRole("button", { name: t("visit.change_pin"), exact: true });
  await expect.element(change, { timeout: 1_000 }).toBeVisible();
  await change.click();
  const key = page.getByRole("button", { name: "1", exact: true });
  await expect.element(key).toBeVisible();
  expect(getComputedStyle(key.element()).borderTopWidth).toBe("1px");
  expect(getComputedStyle(key.element()).justifyContent).toBe("center");
  for (const [digits, key] of [
    ["1234", "visit.next"],
    ["5678", "visit.next"],
    ["5678", "visit.save"],
  ] as const) {
    await userEvent.keyboard(digits);
    await page.getByRole("button", { name: t(key), exact: true }).click();
  }
  await expect.element(page.getByText(t("visit.pin_changed"), { exact: true })).toBeVisible();
  expect(f.el.shadowRoot!.querySelector("till-shell")).toBeNull();
  expect(putPin).toHaveBeenCalledExactlyOnceWith("1234", "5678");
  expect(f.api.logout).not.toHaveBeenCalled();
  await page.getByRole("button", { name: fill(t("login.not_person"), { name: "Ana" }) }).click();
  await page.getByRole("button", { name: "Luis", exact: true }).click();
  await expect
    .element(page.getByText(t("login.enter_pin"), { exact: true }), {
      timeout: 1_000,
    })
    .toBeVisible();
  expect(page.getByText(t("visit.pin_changed"), { exact: true }).query()).toBeNull();
});

it("Escape at the new PIN step returns to the current PIN step", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  await openYou(f.el);
  await page.getByRole("button", { name: t("visit.change_pin"), exact: true }).click();
  await userEvent.keyboard("1234");
  await page.getByRole("button", { name: t("visit.next"), exact: true }).click();
  await expect.element(page.getByRole("heading", { name: t("visit.new_pin") })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect
    .element(page.getByRole("heading", { name: t("visit.current_pin") }), {
      timeout: 1_000,
    })
    .toBeVisible();
});

async function open(el: TillApp) {
  const menu = await openYou(el);
  await userEvent.click(menu.querySelector<HTMLElement>("[data-my-hours]")!);
  await vi.waitFor(() => expect(screen(el)).not.toBeNull());
  await screen(el)!.updateComplete;
}
// Frame cb puts a phone's controls 16px in, the hours' own padding; a wider window keeps the
// hours' centred column at the form's width.
it.each([
  [390, 844],
  [844, 390],
  [1280, 800],
])(
  "at %i × %i My hours' bar reaches the window's top and sides, its column where it was",
  async (width, height) => {
    await page.viewport(width, height);
    try {
      const f = await clockApp({ state: clockState("working", "in") });
      await signIn(f.el);
      await working(f.el);
      asPage(f.el.parentElement!, f.el);
      await open(f.el);
      const root = screen(f.el)!.shadowRoot!;
      await expectAtEdges(root.querySelector("wt-top-bar")!, "My hours' bar");
      const column = root.querySelector(".content")!.getBoundingClientRect();
      expect(column.left).toBe(Math.max(0, (width - 576) / 2));
      expect(column.width).toBe(Math.min(576, width));
    } finally {
      await resetPage();
    }
  },
);
it("offers My hours only in the name menu and opens the server's current week without a sign-in step", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  expect(screen(f.el)).toBeNull();
  expect(f.api.getHours).not.toHaveBeenCalled();
  await open(f.el);
  await vi.waitFor(() => expect(screen(f.el)!.view?.workedMinutes).toBe(480));
  expect(f.api.getHours).toHaveBeenCalledWith(
    { kind: "week" },
    { signal: expect.any(AbortSignal) },
  );
  expect(location.pathname).toContain("/view/hours");
  expect(f.el.shadowRoot!.querySelector("workforce-attendance-questions")).toBeNull();
  expect(f.el.shadowRoot!.querySelector("till-clock-in-screen")).toBeNull();
  await userEvent.click(
    screen(f.el)!.shadowRoot!.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-button")!,
  );
  await vi.waitFor(() => expect(screen(f.el)).toBeNull());
  expect(location.pathname).not.toContain("/view/hours");
  expect(f.api.clockIn).not.toHaveBeenCalled();
  expect(f.api.clockOut).not.toHaveBeenCalled();
});
it("keeps My hours' Back at the window's top when the list is scrolled", async () => {
  await page.viewport(390, 300);
  try {
    const f = await clockApp({ state: clockState("working", "in") });
    await signIn(f.el);
    await working(f.el);
    asPage(f.el.parentElement!, f.el);
    await open(f.el);
    await vi.waitFor(() => expect(screen(f.el)!.view).not.toBeNull());
    const shell = f.el.shadowRoot!.querySelector("till-shell")!;
    const list = shell.shadowRoot!.querySelector(".drill")!;
    list.scrollTop = list.scrollHeight;
    expect(list.scrollTop).toBeGreaterThan(100);
    await expectAtEdges(screen(f.el)!.shadowRoot!.querySelector("wt-top-bar")!, "My hours' bar");
  } finally {
    await resetPage();
  }
});
it("a selected hours day reuses the existing calendar-day editor with authoritative revision", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  await open(f.el);
  await vi.waitFor(() => expect(screen(f.el)!.view).not.toBeNull());
  await userEvent.click(
    screen(f.el)!.shadowRoot!.querySelector<HTMLElement>('[data-fix="2026-01-05"]')!,
  );
  await vi.waitFor(() =>
    expect(f.api.getAttendanceDay).toHaveBeenCalledWith("2026-01-05", {
      signal: expect.any(AbortSignal),
    }),
  );
  const dialog = f.el.shadowRoot!.querySelector<HTMLElement & { open: boolean; date: string }>(
    "till-attendance-day-dialog",
  )!;
  expect(dialog.open).toBe(true);
  expect(dialog.date).toBe("2026-01-05");
});
it("shows the day in the till's selected language", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  setLocale("es-ES");
  await f.el.updateComplete;
  await f.el.shadowRoot!.querySelector("till-shell")!.updateComplete;
  await open(f.el);
  await vi.waitFor(() => expect(screen(f.el)!.view).not.toBeNull());
  await userEvent.click(screen(f.el)!.shadowRoot!.querySelector('[data-fix="2026-01-05"]')!);
  await expect
    .poll(() =>
      f.el
        .shadowRoot!.querySelector("till-attendance-day-dialog")
        ?.shadowRoot?.querySelector("[data-fix-entry]")
        ?.textContent?.trim(),
    )
    .toBe(hoursViewSpanish["attendance.fix_hours"]);
});
it.each([{ enabled: false }, { action: false }])(
  "a signed-in worker without hours access cannot open a forged menu event: %j",
  async (options) => {
    const f = await clockApp({ ...options, state: clockState("working", "in") });
    await signIn(f.el);
    await working(f.el);
    f.el
      .shadowRoot!.querySelector("till-shell")!
      .dispatchEvent(new CustomEvent("my-hours", { bubbles: true, composed: true }));
    await f.el.updateComplete;
    expect(screen(f.el)).toBeNull();
    expect(f.api.getHours).not.toHaveBeenCalled();
  },
);
it("logout cancels a held hours read and a late completion cannot return the previous person's content", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  const held = deferred<PersonHours>();
  f.api.getHours.mockReturnValueOnce(held.promise);
  await open(f.el);
  const signal = f.api.getHours.mock.calls.at(-1)![1]!.signal!;
  await shellAction(f.el, ".logout");
  await vi.waitFor(() => expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  expect(signal.aborted).toBe(true);
  held.resolve(hoursView());
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await f.el.updateComplete;
  expect(screen(f.el)).toBeNull();
});
it("a failed hours read can retry and the next period uses its own read", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  f.api.getHours.mockRejectedValueOnce({ code: "attendance.read_failed" });
  await open(f.el);
  const retry = await vi.waitFor(() => {
    const button = screen(f.el)!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    expect(button).not.toBeNull();
    return button!;
  });
  await userEvent.click(retry);
  await vi.waitFor(() => expect(screen(f.el)!.view?.workedMinutes).toBe(480));
  expect(screen(f.el)!.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
  await userEvent.click(
    screen(f.el)!.shadowRoot!.querySelector<HTMLElement>('[data-step="next"]')!,
  );
  await vi.waitFor(() =>
    expect(f.api.getHours).toHaveBeenLastCalledWith(
      { kind: "week", date: "2026-01-13" },
      { signal: expect.any(AbortSignal) },
    ),
  );
  await userEvent.click(
    screen(f.el)!.shadowRoot!.querySelector<HTMLElement>('[data-step="today"]')!,
  );
  await vi.waitFor(() =>
    expect(f.api.getHours).toHaveBeenLastCalledWith(
      { kind: "week" },
      { signal: expect.any(AbortSignal) },
    ),
  );
  expect(f.api.sendAttendanceCommand).not.toHaveBeenCalled();
});
it("a keyboard Try again on a failed hours read hands focus to the top bar once the hours load", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  f.api.getHours.mockRejectedValueOnce({ code: "attendance.read_failed" });
  await open(f.el);
  const retry = await vi.waitFor(() => {
    const button = screen(f.el)!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
    expect(button).not.toBeNull();
    return button!;
  });
  retry.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(screen(f.el)!.view?.workedMinutes).toBe(480));
  const bar = screen(f.el)!.shadowRoot!.querySelector("wt-top-bar")!;
  await vi.waitFor(() => expect(screen(f.el)!.shadowRoot!.activeElement).toBe(bar));
});
it("shows a clock action refusal in My hours without using the failed-load panel", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  f.api.startBreak.mockRejectedValueOnce({ code: "attendance.state_changed" });
  await signIn(f.el);
  await working(f.el);
  await shellAction(f.el, '[data-clock-action="break-start"]');
  await open(f.el);
  const root = screen(f.el)!.shadowRoot!;
  await vi.waitFor(() => {
    expect(root.querySelector('[data-error][role="alert"]')?.textContent?.trim()).toBe(
      codeMessage("attendance.state_changed"),
    );
    expect(root.querySelector("[data-check-hours-response]")).not.toBeNull();
  });
  expect(root.querySelector("[data-first-read-failed]")).toBeNull();
});

it("a keyboard Retry read after a clock action refusal keeps focus on it through the read", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  f.api.startBreak.mockRejectedValueOnce({ code: "attendance.state_changed" });
  await signIn(f.el);
  await working(f.el);
  await shellAction(f.el, '[data-clock-action="break-start"]');
  await open(f.el);
  const root = screen(f.el)!.shadowRoot!;
  const retry = await vi.waitFor(() => {
    const button = root.querySelector<HTMLElement>("[data-check-hours-response]");
    expect(button).not.toBeNull();
    return button!;
  });
  const held = deferred<PersonHours>();
  f.api.getHours.mockReturnValueOnce(held.promise);
  retry.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(retry.hasAttribute("disabled")).toBe(true));
  held.resolve(hoursView());
  await vi.waitFor(() => expect(retry.hasAttribute("disabled")).toBe(false));
  await vi.waitFor(() => expect(root.activeElement).toBe(retry));
});

it.each(["device.forbidden_action", "attendance.not_permitted", "session.required"])(
  "a new hours %s refusal retires the private view",
  async (code) => {
    const f = await clockApp({ state: clockState("working", "in") });
    await signIn(f.el);
    await working(f.el);
    f.api.getHours.mockRejectedValueOnce({ code });
    const menu = await openYou(f.el);
    await userEvent.click(menu.querySelector<HTMLElement>("[data-my-hours]")!);
    await vi.waitFor(() => expect(f.api.getHours).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(screen(f.el)).toBeNull());
    if (code === "session.required")
      await vi.waitFor(() =>
        expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull(),
      );
  },
);
it("Hours reads the week after a failed initial clock read", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  f.api.getClockState.mockRejectedValueOnce(new TypeError("initial clock offline"));
  await signIn(f.el);
  await vi.waitFor(() =>
    expect(clockPage(f.el)?.shadowRoot?.querySelector("[role=alert]")).toBeTruthy(),
  );
  expect(f.el.shadowRoot!.querySelector("workforce-attendance-questions")).toBeNull();
  await pageButton(f.el, "[data-cancel]");
  await working(f.el);
  await open(f.el);
  await vi.waitFor(() => expect(screen(f.el)!.view?.workedMinutes).toBe(480));
  expect(f.api.getHours).toHaveBeenCalledWith(
    { kind: "week" },
    { signal: expect.any(AbortSignal) },
  );
  expect(f.api.clockIn).not.toHaveBeenCalled();
});

it("Hours shows a failed clock read's message", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  f.api.getClockState
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockRejectedValueOnce(new TypeError("still offline"));
  await signIn(f.el);
  await vi.waitFor(() =>
    expect(clockPage(f.el)?.shadowRoot?.querySelector("[role=alert]")).toBeTruthy(),
  );
  expect(f.el.shadowRoot!.querySelector("workforce-attendance-questions")).toBeNull();
  await pageButton(f.el, "[data-cancel]");
  await working(f.el);
  await open(f.el);
  expect(screen(f.el)!.error).not.toBe("");
});
it("Cancel closes the calendar-day editor opened from hours", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  await open(f.el);
  await vi.waitFor(() => expect(screen(f.el)!.view).not.toBeNull());
  await userEvent.click(
    screen(f.el)!.shadowRoot!.querySelector<HTMLElement>('[data-fix="2026-01-05"]')!,
  );
  const day = () => f.el.shadowRoot!.querySelector("till-attendance-day-dialog");
  await vi.waitFor(() => expect(day()?.shadowRoot?.querySelector("[data-close]")).toBeTruthy());
  await userEvent.click(
    day()!.shadowRoot!.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-button")!,
  );
  await vi.waitFor(() => expect(day()).toBeNull());
  expect(screen(f.el)).not.toBeNull();
});
it("does not read the selected day after the worker closes it during refresh", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  await open(f.el);
  const dayRow = await vi.waitFor(() => {
    const row = screen(f.el)!.shadowRoot!.querySelector<HTMLButtonElement>(
      '[data-fix="2026-01-05"]',
    );
    expect(row?.disabled).toBe(false);
    return row!;
  });
  const previousInbox = await f.api.getAttendanceInbox.mock.results.at(-1)!.value;
  const refresh = deferred<AttendanceInbox>();
  const reads = f.api.getAttendanceInbox.mock.calls.length;
  f.api.getAttendanceInbox.mockReturnValueOnce(refresh.promise);
  await userEvent.click(dayRow);
  const day = () => f.el.shadowRoot!.querySelector("till-attendance-day-dialog");
  await vi.waitFor(() => expect(day()?.reading).toBe(true));
  expect(f.api.getAttendanceInbox).toHaveBeenCalledTimes(reads + 1);

  await userEvent.click(
    day()!.shadowRoot!.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-button")!,
  );
  await vi.waitFor(() => expect(day()).toBeNull());
  refresh.resolve(previousInbox);
  await refresh.promise;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(f.api.getAttendanceDay).not.toHaveBeenCalled();
  expect(screen(f.el)).not.toBeNull();

  await userEvent.click(dayRow);
  await vi.waitFor(() => expect(day()?.view?.date).toBe("2026-01-05"));
  expect(f.api.getAttendanceDay).toHaveBeenCalledOnce();
});

it("a failed calendar-day read offers Retry, which reads the day again", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  await open(f.el);
  await vi.waitFor(() => expect(screen(f.el)!.view).not.toBeNull());
  const read = f.api.getAttendanceDay.getMockImplementation()!;
  f.api.getAttendanceDay.mockRejectedValue({ code: "attendance.read_failed" });
  await userEvent.click(
    screen(f.el)!.shadowRoot!.querySelector<HTMLElement>('[data-fix="2026-01-05"]')!,
  );
  const day = () => f.el.shadowRoot!.querySelector("till-attendance-day-dialog");
  await vi.waitFor(() =>
    expect(day()?.shadowRoot?.querySelector("[data-first-read-retry]")).toBeTruthy(),
  );
  expect(day()!.shadowRoot!.querySelector("[data-effective]")).toBeNull();
  const calls = f.api.getAttendanceDay.mock.calls.length;
  f.api.getAttendanceDay.mockImplementation(read);
  await userEvent.click(day()!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!);
  await vi.waitFor(() => expect(f.api.getAttendanceDay.mock.calls.length).toBeGreaterThan(calls));
  expect(f.api.getAttendanceDay).toHaveBeenLastCalledWith("2026-01-05", {
    signal: expect.any(AbortSignal),
  });
  await vi.waitFor(() =>
    expect(day()!.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull(),
  );
});
it("a keyboard Try again on a failed calendar-day read hands focus to the day's top bar once it loads", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  await open(f.el);
  await vi.waitFor(() => expect(screen(f.el)!.view).not.toBeNull());
  const read = f.api.getAttendanceDay.getMockImplementation()!;
  f.api.getAttendanceDay.mockRejectedValue({ code: "attendance.read_failed" });
  await userEvent.click(
    screen(f.el)!.shadowRoot!.querySelector<HTMLElement>('[data-fix="2026-01-05"]')!,
  );
  const day = () => f.el.shadowRoot!.querySelector("till-attendance-day-dialog")!;
  const retry = await vi.waitFor(() => {
    const button = day()?.shadowRoot?.querySelector<HTMLElement>("[data-first-read-retry]");
    expect(button ?? null).not.toBeNull();
    return button!;
  });
  f.api.getAttendanceDay.mockImplementation(read);
  retry.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(day().shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull(),
  );
  const bar = day().shadowRoot!.querySelector("wt-top-bar[data-close]");
  await vi.waitFor(() => expect(day().shadowRoot!.activeElement).toBe(bar));
});
it("a phone's floor More menu offers My hours and My schedule, with Fix my hours inside the day", async () => {
  const row = "[data-my-hours]";
  await pageAt(390, 844);
  try {
    const f = await clockApp({ state: clockState("working", "in") });
    await signIn(f.el);
    await working(f.el);
    Object.assign(f.el, {
      formFactor: "phone-portrait",
      capabilities: ["clock-in", "show-schedule"],
    });
    await f.el.updateComplete;
    const shell = f.el.shadowRoot!.querySelector("till-shell")!;
    const menu = await vi.waitFor(() => {
      const menu = shell.shadowRoot!.querySelector<
        HTMLElement & { updateComplete: Promise<unknown> }
      >("[data-floor-bar] [data-test=more-menu]");
      expect(menu).toBeTruthy();
      return menu!;
    });
    await menu.updateComplete;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    await page.getByRole("button", { name: /^Ana/ }).click();
    expect(menu.querySelector("[data-fix-hours]")).toBeNull();
    expect(menu.querySelector<HTMLElementTagNameMap["wt-menu-row"]>(".schedule")?.label).toBe(
      "My schedule",
    );
    await userEvent.click(menu.querySelector<HTMLElement>(row)!);
    await vi.waitFor(() =>
      expect(f.el.shadowRoot!.querySelector("till-hours-screen")).not.toBeNull(),
    );
  } finally {
    await resetPage();
  }
});

it("previews a split day and sends only the changed time, with its day, before showing it waiting", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  const record = hoursView().record;
  const day = "2026-01-05";
  record.sessions.push({
    ...record.sessions[0]!,
    startedAt: "2026-01-05T14:00:00.000Z",
    endedAt: "2026-01-05T18:00:00.000Z",
    workDate: day,
    workedMinutes: 240,
  });
  record.entries = (["08:00", "12:00", "14:00", "18:00"] as const).map((time, index) => {
    const entryAt = `${day}T${time}:00.000Z`;
    return {
      ...record.entries[0]!,
      entry: attendanceEntry({
        personId: "p1",
        entryId: `time-${index}`,
        eventAt: entryAt,
        recordedAt: entryAt,
        entryKind: index % 2 ? "out" : "in",
        sequenceNo: index + 1,
        offsetMinutes: 60,
      }),
    };
  });
  const changes = [
    { target: { entryId: "time-3" }, at: "2026-01-05T18:30:00.000Z", offsetMinutes: 60 },
  ];
  f.api.getAttendanceDay.mockImplementation(async (date) => ({
    personId: "p1",
    date,
    timeZone: "Europe/Madrid",
    revision: "day-revision",
    record,
    items: f.api.sendAttendanceCommand.mock.calls.length
      ? [attendanceItem({ direction: "worker_request", status: "waiting-manager", changes })]
      : [],
  }));
  await signIn(f.el);
  await working(f.el);
  const menu = await openYou(f.el);
  const hours = menu.querySelector<HTMLElement>("[data-my-hours]")!;
  const label = hours.querySelector("wt-menu-row")!.shadowRoot!.querySelector(".label")!;
  expect.soft(getComputedStyle(label).fontSize).toBe("14px");
  await userEvent.click(hours);
  const dayRow = await vi.waitFor(() => {
    const row = screen(f.el)!.shadowRoot!.querySelector<HTMLButtonElement>(
      '[data-fix="2026-01-05"]',
    );
    expect(row?.disabled).toBe(false);
    return row!;
  });
  await userEvent.click(dayRow);
  const fix = await vi.waitFor(() => {
    const button = f.el
      .shadowRoot!.querySelector("till-attendance-day-dialog")
      ?.shadowRoot!.querySelector<HTMLElement>("[data-fix-entry]");
    expect(button).toBeTruthy();
    return button!;
  });
  const dayPanel = f.el.shadowRoot!.querySelector("till-attendance-day-dialog")!.shadowRoot!;
  expect(getComputedStyle(dayPanel.querySelector(".time-row time")!).fontSize).toBe("16px");
  await userEvent.click(fix);
  const editor = f.el.shadowRoot!.querySelector("till-attendance-correction-dialog")!;
  await editor.updateComplete;
  const root = editor.shadowRoot!;
  expect(root.querySelector("wt-combobox")).toBeNull();
  expect(root.querySelector('wt-input[type="date"]')).toBeNull();
  expect(
    [...root.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]')].map(
      ({ value }) => value,
    ),
  ).toEqual(["09:00", "13:00", "15:00", "19:00"]);
  const save = root.querySelector<HTMLElement>("[data-save]")!;
  expect(save.textContent).toContain("Send for approval");
  expect(getComputedStyle(save.shadowRoot!.querySelector("button")!).fontSize).toBe("16px");
  const time = root.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="attendanceTime3"]')!;
  const reason = root.querySelector("wt-textarea")!;
  await time.updateComplete;
  await reason.updateComplete;
  await userEvent.fill(
    page.elementLocator(reason.shadowRoot!.querySelector("textarea")!),
    "Finished later",
  );
  await editor.updateComplete;
  expect(save).toHaveProperty("disabled", true);
  await userEvent.fill(page.elementLocator(time.shadowRoot!.querySelector("input")!), "00:30");
  expect(root.querySelector('wt-input[type="date"]')).toBeNull();
  expect(time.helpText).toBe("Tue 6 Jan");
  await userEvent.fill(page.elementLocator(time.shadowRoot!.querySelector("input")!), "19:30");
  expect(root.querySelector(".preview")!.textContent).toBe(
    "Worked would be 8 hours and 30 minutes.",
  );
  await userEvent.click(save);
  await vi.waitFor(() => expect(f.api.sendAttendanceCommand).toHaveBeenCalledTimes(1));
  expect(f.api.sendAttendanceCommand.mock.calls[0]![0]).toEqual({
    action: "request",
    commandId: expect.any(String),
    expectedRevision: "day-revision",
    questionId: null,
    date: "2026-01-05",
    reason: "Finished later",
    changes,
  });
  await vi.waitFor(() => {
    const dayPanel = f.el.shadowRoot!.querySelector("till-attendance-day-dialog")!.shadowRoot!;
    expect(dayPanel.querySelector("[data-waiting]")?.textContent).toContain("19:30");
    expect(dayPanel.querySelector("[data-fix-entry]")).toBeNull();
  });
});

it("Open totals and Back keep my week across New Year", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  const week = hoursView({
    selection: { kind: "week" },
    businessDay: "2026-01-01",
    period: { start: "2025-12-29", end: "2026-01-05" },
  });
  delete week.totals.tips;
  const held = deferred<PersonHours>();
  f.api.getHours.mockResolvedValueOnce(week).mockReturnValueOnce(held.promise);
  await open(f.el);
  const { index, pathname: parent } = await pageEntry(/\/view\/hours$/);
  const card = () => screen(f.el)?.querySelector("till-hours-balance");
  await vi.waitFor(() => expect(card()?.shadowRoot?.textContent).toContain("No contract"));
  await userEvent.click(card()!.shadowRoot!.querySelector("wt-button")!);
  await expect.poll(() => location.pathname).toBe(parent + "/window/1");
  expect(dialogOpenUnder(card()!)).toBe(true);
  expect(f.api.getHours.mock.calls.at(-1)).toMatchObject([week.selection, { tips: true }]);
  const loading = () => card()!.shadowRoot!.querySelector(".first-content-read");
  await expect.poll(() => loading()?.getBoundingClientRect().height ?? 0).toBeGreaterThan(0);
  held.resolve({ ...week, totals: { ...week.totals, tips: 600 } });
  await expect.poll(() => card()!.shadowRoot!.textContent).toContain("€6.00");
  expect(card()!.shadowRoot!.textContent).not.toMatch(/Add to payroll|Correct/);
  const closed = new Promise<void>((resolve) => {
    card()!.addEventListener("wt-close", () => resolve(), { once: true });
  });
  await pressBack(f.el);
  await closed;
  await settledAt(index, parent);
  expect(dialogOpenUnder(card()!)).toBe(false);
  const el = screen(f.el)!;
  expect(el.view?.period.start).toBe("2025-12-29");
  el.dispatchEvent(new CustomEvent("hours-select", { detail: { selection: week.selection } }));
  expect(f.api.getHours.mock.calls.at(-1)![1]).not.toHaveProperty("tips");
});

it.each(["refresh", "totals"])("Retry hides stale %s", async (read) => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  await open(f.el);
  const el = screen(f.el)!;
  const card = () => el.querySelector("till-hours-balance");
  await vi.waitFor(() => expect(card()).not.toBeNull());
  f.api.getHours.mockRejectedValueOnce({ code: "attendance.read_failed" });
  if (read === "totals") await userEvent.click(card()!.shadowRoot!.querySelector("wt-button")!);
  else
    el.dispatchEvent(new CustomEvent("hours-select", { detail: { selection: { kind: "week" } } }));
  const retry = () => el.shadowRoot!.querySelector("[data-first-read-retry]");
  await expect.poll(retry).toBeTruthy();
  expect(card()).toBeNull();
  const held = deferred<PersonHours>();
  f.api.getHours.mockReturnValueOnce(held.promise);
  await userEvent.click(retry()!);
  await el.updateComplete;
  expect(card()).toBeNull();
  await expect.poll(() => el.shadowRoot!.querySelector(".first-content-read")).toBeTruthy();
  expect(f.api.getHours.mock.calls.at(-1)![1]).not.toHaveProperty("tips");
  held.resolve(hoursView({ selection: { kind: "week" } }));
  await vi.waitFor(() => expect(card()).not.toBeNull());
});

it("Back from the calendar-day editor stays in My hours", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  await open(f.el);
  await vi.waitFor(() => expect(screen(f.el)!.view).not.toBeNull());
  const { index, pathname: parent } = await pageEntry(/\/view\/hours$/);
  await userEvent.click(
    screen(f.el)!.shadowRoot!.querySelector<HTMLElement>('[data-fix="2026-01-05"]')!,
  );
  const day = () => f.el.shadowRoot!.querySelector("till-attendance-day-dialog");
  await vi.waitFor(() => expect(day()?.shadowRoot?.querySelector("[data-close]")).toBeTruthy());
  await expect.poll(() => location.pathname).toBe(parent + "/window/1");
  const closed = new Promise((resolve) =>
    day()!.addEventListener("attendance-day-close", resolve, { once: true }),
  );
  await pressBack(f.el);
  await closed;
  await settledAt(index, parent);
  expect(day()).toBeNull();
  expect(screen(f.el)).not.toBeNull();
});

it("opens My hours on the day of an open question, answers it there, and Back leaves the week", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  const question = attendanceTillUsePrompt({ personId: "p1" });
  f.api.getAttendanceInbox.mockResolvedValue({
    ...attendanceInbox([question]),
    personId: "p1",
    timeZone: "Europe/Madrid",
  });
  await signIn(f.el);
  await working(f.el);
  await open(f.el);
  const day = () => f.el.shadowRoot!.querySelector("till-attendance-day-dialog");
  const bar = await vi.waitFor(() => {
    const top = day()?.shadowRoot!.querySelector<HTMLElement & { heading: string }>("wt-top-bar");
    expect(top?.heading).toBe(formatBusinessDate("2026-11-26", currentLocale()));
    return top!;
  });
  expect(screen(f.el)).not.toBeNull();
  const notWorking = await vi.waitFor(() => {
    const button = day()!.shadowRoot!.querySelector<HTMLElement>(
      "[data-prompt=till-use] [data-not-working]",
    );
    expect(button?.hasAttribute("disabled")).toBe(false);
    return button!;
  });
  f.api.getAttendanceInbox.mockResolvedValue({ ...attendanceInbox([]), personId: "p1" });
  await userEvent.click(notWorking);
  await vi.waitFor(() =>
    expect(f.api.sendAttendanceCommand).toHaveBeenCalledWith(
      {
        commandId: expect.any(String),
        expectedRevision: "revision",
        action: "not-working",
        questionId: "till-use",
      },
      { signal: expect.any(AbortSignal) },
    ),
  );
  await vi.waitFor(() =>
    expect(day()!.shadowRoot!.querySelector("[data-fix-entry]")).not.toBeNull(),
  );
  await userEvent.click(bar.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(() => expect(day()).toBeNull());
  expect(screen(f.el)).not.toBeNull();
});

it("opens My hours on the week when no question is open", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  await signIn(f.el);
  await working(f.el);
  const reads = f.api.getAttendanceInbox.mock.calls.length;
  await open(f.el);
  await vi.waitFor(() => expect(screen(f.el)!.view).not.toBeNull());
  await vi.waitFor(() => expect(f.api.getAttendanceInbox.mock.calls.length).toBeGreaterThan(reads));
  await Promise.allSettled(f.api.getAttendanceInbox.mock.results.map(({ value }) => value));
  await f.el.updateComplete;
  expect(f.el.shadowRoot!.querySelector("till-attendance-day-dialog")).toBeNull();
  expect(f.api.getAttendanceDay).not.toHaveBeenCalled();
});

it("opens My hours on the day of a manager's proposal and offers its answers there", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  const item = attendanceItem({ personId: "p1", date: "2026-11-26" });
  // The inbox's own shape for a proposal: no business day, no day.
  const proposal = attendancePrompt({
    id: item.id,
    questionId: null,
    itemId: item.id,
    personId: "p1",
    kind: "proposal",
    businessDay: null,
    day: null,
    automaticEntryId: null,
    timeZone: "Europe/Madrid",
    history: item.history,
  });
  f.api.getAttendanceInbox.mockResolvedValue({
    ...attendanceInbox([proposal], [item]),
    personId: "p1",
    timeZone: "Europe/Madrid",
  });
  const blank = f.api.getAttendanceDay.getMockImplementation()!;
  f.api.getAttendanceDay.mockImplementation(
    async (date: string, options?: Parameters<typeof blank>[1]) => ({
      ...(await blank(date, options)),
      items: date === "2026-11-26" ? [item] : [],
    }),
  );
  await signIn(f.el);
  await working(f.el);
  await open(f.el);
  const day = () => f.el.shadowRoot!.querySelector("till-attendance-day-dialog");
  await vi.waitFor(() =>
    expect(
      day()?.shadowRoot!.querySelector<HTMLElement & { heading: string }>("wt-top-bar")?.heading,
    ).toBe(formatBusinessDate("2026-11-26", currentLocale())),
  );
  await vi.waitFor(() =>
    expect(day()!.shadowRoot!.querySelector("[data-prompt=proposal] [data-accept]")).not.toBeNull(),
  );
});

it("reads the question's day straight after the inbox read that found it", async () => {
  const f = await clockApp({ state: clockState("working", "in") });
  const inbox = {
    ...attendanceInbox([attendanceTillUsePrompt({ personId: "p1" })]),
    personId: "p1",
    timeZone: "Europe/Madrid",
  };
  f.api.getAttendanceInbox.mockResolvedValue(inbox);
  await signIn(f.el);
  await working(f.el);
  const menu = await openYou(f.el);
  await Promise.allSettled(f.api.getAttendanceInbox.mock.results.map(({ value }) => value));
  const before = f.api.getAttendanceInbox.mock.calls.length;
  const held = deferred<AttendanceInbox>();
  f.api.getAttendanceInbox.mockResolvedValueOnce(inbox).mockReturnValue(held.promise);
  await userEvent.click(menu.querySelector<HTMLElement>("[data-my-hours]")!);
  try {
    await vi.waitFor(() =>
      expect(f.api.getAttendanceDay).toHaveBeenCalledWith("2026-11-26", {
        signal: expect.any(AbortSignal),
      }),
    );
    expect(f.api.getAttendanceInbox.mock.calls.length - before).toBe(1);
  } finally {
    held.resolve(inbox);
  }
});
