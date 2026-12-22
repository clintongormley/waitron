import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TillApi } from "../api/client.js";
import { setLocale, t } from "../i18n/t.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  pageAt,
  resetPage,
} from "../widgets/test-helpers.js";
import type { TillManagerPin } from "../widgets/till-manager-pin.js";
import type { TillOwnAccountEditor } from "./till-own-account-editor.js";
import "../widgets/till-manager-pin.js";
import "./till-own-account-editor.js";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  await resetPage();
});

async function submit(digits: string, button: string) {
  await userEvent.keyboard(digits);
  const action = page.getByRole("button", { name: button, exact: true });
  if (innerHeight === 390) {
    // Clicking an off-screen button scrolls it into view before the refusal.
    await expect.element(action).toBeEnabled();
    await userEvent.keyboard("{Enter}");
  } else await action.click();
}

async function changePin(code: string, theme: "light" | "dark") {
  const { el, host } = await mountWidget<TillOwnAccountEditor>(
    "till-own-account-editor",
    {
      view: "pin",
      reducedMotion: theme === "dark",
      api: {
        putPin: vi.fn().mockRejectedValue({ code, retryAfterSeconds: 30 }),
      } as unknown as TillApi,
    },
    theme,
  );
  const root = el.shadowRoot!;
  const top = () => root.querySelector("till-numeric-pad")!.getBoundingClientRect().top;
  const before = top();
  await submit("012345", t("visit.next"));
  await submit("1357", t("visit.next"));
  await submit("1357", t("visit.save"));
  expect(top()).toBe(before);
  return { root, host };
}

const layouts = (["light", "dark"] as const).flatMap((theme) =>
  (
    [
      [390, 844],
      [844, 390],
      [1280, 800],
    ] as const
  ).map(([width, height]) => ({ theme, width, height })),
);

it.each(layouts)(
  "announces a wrong current PIN and clears its six dots on retry in $theme at $width",
  async ({ theme, width, height }) => {
    await pageAt(width, height);
    const { root, host } = await changePin("pin.invalid", theme);
    const dots = root.querySelector("[data-wrong]")!;
    expect(dots.querySelectorAll("[data-pin-dot]")).toHaveLength(6);
    expect(dots.getAnimations()).toHaveLength(theme === "dark" ? 0 : 1);
    expect(root.querySelector('[role="alert"]')?.textContent).toBe(t("pin.invalid"));
    if (width === 390) await expectNoA11yViolations(host);
    await userEvent.keyboard("7");
    expect(root.querySelector("[data-wrong]")).toBeNull();
    expect(root.querySelectorAll("[data-pin-dot]")).toHaveLength(1);
    expect(root.querySelector('[role="status"]')?.textContent).toContain("1");
  },
);

it.each(["en-GB", "es-ES", "ca-ES", "gl-ES"] as const)(
  "keeps the Change PIN wait on one line and locks the keys in %s",
  async (locale) => {
    setLocale(locale);
    await pageAt(390, 844);
    const { root } = await changePin("pin.throttled", "light");
    const line = root.querySelector(".pin-line")!;
    expect(line.textContent).toContain(t("pin.throttled"));
    expect(line.querySelector('[aria-hidden="true"]')?.textContent).toContain("30");
    expect(line.querySelector('[role="alert"]')!.getBoundingClientRect().top).toBe(
      line.querySelector('[aria-hidden="true"]')!.getBoundingClientRect().top,
    );
    const pad = root.querySelector(".pad-wrap[inert]")!;
    expect(Number(getComputedStyle(pad).opacity)).toBeLessThan(1);
    await userEvent.keyboard("7");
    expect(root.querySelectorAll("[data-wrong] [data-pin-dot]")).toHaveLength(6);
  },
);

it.each(layouts)(
  "shows a new PIN mismatch above the red dots in $theme at $width",
  async ({ theme, width, height }) => {
    await pageAt(width, height);
    const { el, host } = await mountWidget<TillManagerPin>(
      "till-manager-pin",
      {
        manager: "Alex Reed",
        reducedMotion: theme === "dark",
        person: { personId: "staff-1", displayName: "Lucy Lane", firstNames: "Lucy", hasPin: true },
      },
      theme,
    );
    const top = () => el.shadowRoot!.querySelector("till-numeric-pad")!.getBoundingClientRect().top;
    const before = top();
    await submit("1357", t("visit.next"));
    await submit("135899", t("visit.save"));
    expect(el.shadowRoot!.querySelector('.pin-line [role="alert"]')?.textContent).toBe(
      t("visit.pin_mismatch"),
    );
    const dots = el.shadowRoot!.querySelector("[data-wrong]")!;
    expect(dots.querySelectorAll("[data-pin-dot]")).toHaveLength(6);
    expect(dots.getAnimations()).toHaveLength(theme === "dark" ? 0 : 1);
    expect(top()).toBe(before);
    if (width === 390) await expectNoA11yViolations(host);
  },
);

it("shows the repeated PIN length on Change PIN and clears it on retry", async () => {
  const { el } = await mountWidget<TillOwnAccountEditor>("till-own-account-editor", {
    view: "pin",
    reducedMotion: false,
  });
  await submit("0123", t("visit.next"));
  await submit("1357", t("visit.next"));
  await submit("13589", t("visit.save"));
  const root = el.shadowRoot!;
  expect(root.querySelector('.pin-line [role="alert"]')?.textContent).toBe(t("visit.pin_mismatch"));
  expect(root.querySelectorAll("[data-wrong] [data-pin-dot]")).toHaveLength(5);
  expect(root.querySelector("[data-wrong]")!.getAnimations()).toHaveLength(1);
  await userEvent.keyboard("1");
  expect(root.querySelector("[data-wrong]")).toBeNull();
  expect(root.querySelectorAll("[data-pin-dot]")).toHaveLength(1);
});

/** The space above the shown refusal line, to the content before it, and below it, to what follows. */
function spaceAround(root: ShadowRoot): { above: number; below: number } {
  const line = root.querySelector('.form-message[role="alert"]')!;
  const box = line.getBoundingClientRect();
  return {
    above: box.top - line.previousElementSibling!.getBoundingClientRect().bottom,
    below: line.nextElementSibling!.getBoundingClientRect().top - box.bottom,
  };
}

it("keeps a refused Set PIN's line 16 px under the keys and 12 px over Save", async () => {
  await pageAt(390, 844);
  const { el } = await mountWidget<TillManagerPin>("till-manager-pin", {
    manager: "Alex Reed",
    api: { putManagerPin: vi.fn().mockRejectedValue({ code: "server.internal" }) },
    person: { personId: "staff-1", displayName: "Lucy Lane", firstNames: "Lucy", hasPin: true },
  });
  await submit("1357", t("visit.next"));
  await submit("1357", t("visit.save"));
  await expect.poll(() => el.shadowRoot!.querySelector(".form-message")).not.toBeNull();
  expect(el.shadowRoot!.querySelector(".form-message")!.previousElementSibling!.localName).toBe(
    "till-numeric-pad",
  );
  const space = spaceAround(el.shadowRoot!);
  expect(space.above).toBeCloseTo(16, 0);
  expect(space.below).toBeCloseTo(12, 0);
});

it("keeps a refused Change PIN's line 16 px under the keys and 12 px over Save", async () => {
  await pageAt(390, 844);
  const { root } = await changePin("server.internal", "light");
  expect(root.querySelector(".form-message")!.previousElementSibling!.className).toBe("pad-wrap");
  const space = spaceAround(root);
  expect(space.above).toBeCloseTo(16, 0);
  expect(space.below).toBeCloseTo(12, 0);
});

it("keeps a refused phone number's line 16 px under the field and 12 px over Save", async () => {
  await pageAt(390, 844);
  const { el } = await mountWidget<TillOwnAccountEditor>("till-own-account-editor", {
    view: "phone",
    phoneSaved: vi.fn(),
    api: {
      putTelephone: vi.fn().mockRejectedValue({ code: "server.internal" }),
    } as unknown as TillApi,
  });
  await userEvent.type(page.getByRole("textbox"), "600123123");
  await page.getByRole("button", { name: t("visit.save"), exact: true }).click();
  await expect.poll(() => el.shadowRoot!.querySelector(".form-message")).not.toBeNull();
  expect(el.shadowRoot!.querySelector(".form-message")!.previousElementSibling!.localName).toBe(
    "wt-input",
  );
  const space = spaceAround(el.shadowRoot!);
  expect(space.above).toBeCloseTo(16, 0);
  expect(space.below).toBeCloseTo(12, 0);
});

it("shows a phone number the box refuses beside the field", async () => {
  await mountWidget<TillOwnAccountEditor>("till-own-account-editor", {
    view: "phone",
    api: {
      putTelephone: vi.fn().mockRejectedValue({ code: "person.telephone_invalid" }),
    } as unknown as TillApi,
  });
  await userEvent.type(page.getByRole("textbox"), "600123123");
  await page.getByRole("button", { name: t("visit.save"), exact: true }).click();
  await expect.element(page.getByText(t("visit.phone_invalid"))).toBeVisible();
});

it.each([
  ["while repeating the new PIN returns to choosing it", false, "visit.new_pin"],
  ["while the box saves the new PIN stays there", true, "visit.repeat_pin"],
] as const)("Escape %s", async (_, saving, prompt) => {
  await mountWidget<TillOwnAccountEditor>("till-own-account-editor", {
    view: "pin",
    signedIn: saving,
    api: { putPin: () => new Promise<void>(() => {}) } as unknown as TillApi,
  });
  await submit("0123", t("visit.next"));
  await submit("1357", t("visit.next"));
  await expect.element(page.getByRole("heading", { name: t("visit.repeat_pin") })).toBeVisible();
  if (saving) await submit("1357", t("visit.save"));
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("heading", { name: t(prompt) })).toBeVisible();
});
