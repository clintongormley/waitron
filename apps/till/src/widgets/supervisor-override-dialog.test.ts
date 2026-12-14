import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { frames, slidIn, transitionsOf } from "@waitron/ui/src/test-helpers.js";
import {
  cleanupWidgets,
  linesOf,
  loadPhoneFont,
  mountWidget,
  pageAt,
  PHONE_FONT,
  resetPage,
  textFieldsIn,
  tokenColour,
} from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { catalanSignInAndShell } from "../i18n/strings/sign-in.js";
import { codeMessage } from "../i18n/codes.js";
import {
  TillSupervisorOverrideDialog,
  approverRefusal,
  type ApproverRefusal,
  type OverrideConfirmDetail,
} from "./supervisor-override-dialog.js";
import type { StaffMember } from "../api/device-session-api.js";
import { chooseApprover } from "./approval-step.test-helpers.js";
import { dialogOpenUnder } from "./track-dialog.js";

afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const authorizers: StaffMember[] = [
  { personId: "sup-1", displayName: "Responsable" },
  { personId: "adm-1", displayName: "Administradora" },
];

async function mount(props: Partial<TillSupervisorOverrideDialog> = {}) {
  setLocale("en-GB");
  return mountWidget<TillSupervisorOverrideDialog>("till-supervisor-override-dialog", {
    authorizers,
    ...props,
  });
}

const root = (el: TillSupervisorOverrideDialog) => el.shadowRoot!;
async function shownError(el: TillSupervisorOverrideDialog) {
  await el.updateComplete;
  return root(el).querySelector('[role="alert"]');
}
/** The words above the dots as a person reads them, the wait's seconds included. */
async function shownLine(el: TillSupervisorOverrideDialog) {
  await el.updateComplete;
  return root(el).querySelector(".pin-line")!.textContent!.replace(/\s+/g, " ").trim();
}
const pad = (el: TillSupervisorOverrideDialog) => root(el).querySelector("till-numeric-pad");
const padWrap = (el: TillSupervisorOverrideDialog) =>
  root(el).querySelector<HTMLElement>(".pad-wrap")!;
const whoApproves = (el: TillSupervisorOverrideDialog) => root(el).querySelector("wt-combobox")!;
const dots = (el: TillSupervisorOverrideDialog) =>
  root(el).querySelectorAll("[data-pin-dot]").length;
const buttonNames = (el: TillSupervisorOverrideDialog) =>
  [...root(el).querySelectorAll("wt-button")].map((button) => button.textContent!.trim());

async function typePin(el: TillSupervisorOverrideDialog, digits: string): Promise<void> {
  for (const digit of digits) {
    pad(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-key="${digit}"]`)!.click();
    await el.updateComplete;
  }
}

describe("till-supervisor-override-dialog", () => {
  it("stops covering the underlying dialog when the closed sheet stays mounted", async () => {
    const coverUnderlay = vi.fn();
    const { el } = await mount({
      sheet: { heading: "Refund approval", prompt: "Approval is required." },
      coverUnderlay,
    });
    const dialog = root(el).querySelector("wt-dialog")!;
    await dialog.updateComplete;
    expect(coverUnderlay).toHaveBeenLastCalledWith(true);

    await dialog.requestClose("cancel");
    await vi.waitFor(() => expect(coverUnderlay).toHaveBeenLastCalledWith(false));
    expect(el.isConnected).toBe(true);
  });

  it("frosts the order column behind the sheet, which slides up its full height, and keeps the dark layer behind an ordinary window", async () => {
    const { el } = await mount({
      sheet: { heading: "Refund approval", prompt: "Approval is required." },
      panelInset: 120,
      style: "--wt-duration-move: 9s; --wt-color-veil: rgb(1, 2, 3); --wt-blur-veil: 7px",
    } as unknown as Partial<TillSupervisorOverrideDialog>);
    const dialog = async (of: TillSupervisorOverrideDialog) => {
      const window = root(of).querySelector("wt-dialog")!;
      await window.updateComplete;
      return window.shadowRoot!.querySelector("dialog")!;
    };
    const frost = getComputedStyle(await dialog(el), "::backdrop");
    expect([frost.backgroundColor, frost.backdropFilter]).toEqual(["rgb(1, 2, 3)", "blur(7px)"]);
    // Past the order column's own 1 px line.
    expect([frost.paddingInline, frost.maskClip]).toEqual(["121px 0px", "content-box"]);
    const panel = root(el).querySelector("wt-full-screen-panel")!;
    expect(transitionsOf(panel)).toMatchObject([
      { property: "translate", path: ["0px 100%", "none"] },
    ]);
    // The see-through window round the sheet, as wide and tall as the column, casts no shadow.
    expect(getComputedStyle(await dialog(el)).boxShadow).toBe("none");
    const { el: plain } = await mount();
    expect(getComputedStyle(await dialog(plain)).boxShadow).not.toBe("none");
    const dark = getComputedStyle(await dialog(plain), "::backdrop");
    expect([dark.backgroundColor, dark.backdropFilter]).toEqual(["rgba(0, 0, 0, 0.4)", "none"]);
  });

  it("registers as a custom element", () => {
    expect(customElements.get("till-supervisor-override-dialog")).toBe(
      TillSupervisorOverrideDialog,
    );
  });

  it("clears the PIN and the wait when switching to another approver in a sheet", async () => {
    const { el } = await mount({
      sheet: { heading: "Refund approval", prompt: "Approval is required." },
    });
    const authorize = page.getByRole("button", { name: "Authorise" });
    const picker = page.getByRole("combobox", { name: /Who approves/ });
    async function choose(name: string) {
      await userEvent.click(picker);
      await userEvent.click(page.getByRole("option", { name, exact: true }));
    }
    await choose("Responsable");
    el.error = { code: "pin.throttled", personId: "sup-1", retryAfterSeconds: 30 };
    await el.updateComplete;
    await expect.element(page.getByRole("alert")).toBeVisible();
    await expect.element(authorize).toBeDisabled();

    await choose("Administradora");
    await expect.element(page.getByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("button", { name: "1", exact: true }));
    await choose("Administradora");
    expect(pad(el)!.value).toBe("1");
    await choose("Responsable");
    expect(pad(el)!.value).toBe("");
    await expect.element(authorize).toBeDisabled();
  });

  it("names the scrollable sheet body when nobody can approve", async () => {
    await pageAt(390, 164);
    try {
      await mount({
        authorizers: [],
        sheet: { heading: "Refund approval", prompt: "Approval is required." },
      });
      await expect
        .element(page.getByRole("group", { name: "Refund approval" }), { timeout: 2000 })
        .toBeVisible();
    } finally {
      await resetPage();
    }
  });

  it("shows Who approves and the PIN pad at once, the pad locked until somebody is chosen", async () => {
    const { el } = await mount();
    const field = whoApproves(el);
    await field.updateComplete;
    expect(field.label).toBe("Who approves");
    expect(field.options).toEqual([
      { value: "sup-1", label: "Responsable" },
      { value: "adm-1", label: "Administradora" },
    ]);
    expect(field.value).toBe("");
    expect(padWrap(el).inert).toBe(true);
    expect(dots(el)).toBe(0);
    expect(buttonNames(el)).toEqual(["Cancel", "Authorise"]);
    expect(
      root(el).querySelector<HTMLElement & { disabled: boolean }>(".authorize")!.disabled,
    ).toBe(true);

    await chooseApprover(el, "sup-1");
    expect(padWrap(el).inert).toBe(false);
  });

  it("shows the reason above Who approves", async () => {
    const { el } = await mount({ reason: "This discount is above your limit." });
    const reason = root(el).querySelector("[data-override-reason]")!;
    expect(reason.textContent).toBe("This discount is above your limit.");
    expect(reason.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      whoApproves(el).getBoundingClientRect().top,
    );
  });

  it("shows only the sentence and Cancel for an empty authorizer list", async () => {
    const { el } = await mount({ authorizers: [] });
    expect(root(el).querySelector(".prompt")!.textContent).toBe("Nobody here can approve this.");
    expect(whoApproves(el)).toBeNull();
    expect(pad(el)).toBeNull();
    expect(buttonNames(el)).toEqual(["Cancel"]);
  });

  it("choosing an approver names them in Who approves and unlocks the pad", async () => {
    const { el } = await mount();
    expect(padWrap(el).inert).toBe(true);
    await chooseApprover(el, "sup-1");
    expect(whoApproves(el).value).toBe("sup-1");
    await whoApproves(el).updateComplete;
    expect(whoApproves(el).shadowRoot!.querySelector(".trigger")!.textContent).toContain(
      "Responsable",
    );
    expect(padWrap(el).inert).toBe(false);
    expect(pad(el)!.shadowRoot!.querySelector('[data-key="."]')).toBeNull();
  });

  it.each([
    { locale: "en-GB", scale: 100, label: "Clear" },
    { locale: "es-ES", scale: 130, label: es["pad.clear"] },
  ])(
    "keeps approval keys wide and their labels on one line at $locale $scale%",
    async ({ locale, scale, label }) => {
      await pageAt(363, 735, scale);
      const font = await loadPhoneFont();
      try {
        const { el, host } = await mount();
        setLocale(locale);
        host.style.setProperty("--wt-font-family", PHONE_FONT);
        await chooseApprover(el, "sup-1");
        const keypad = root(el).querySelector("till-numeric-pad")!;
        await keypad.updateComplete;
        const dialog = root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
        const clear = keypad.shadowRoot!.querySelector('[data-key="clear"]')!;
        const clearBox = clear.getBoundingClientRect();
        expect(clear.textContent?.trim()).toBe(label);
        const text = [...clear.childNodes].find((node) => node.textContent?.includes(label))!;
        const start = text.textContent!.indexOf(label);
        const letters = document.createRange();
        letters.setStart(text, start);
        letters.setEnd(text, start + label.length);
        expect(letters.getClientRects()).toHaveLength(1);
        expect(letters.getBoundingClientRect().left).toBeGreaterThanOrEqual(clearBox.left);
        expect(letters.getBoundingClientRect().right).toBeLessThanOrEqual(clearBox.right);
        const bounds = dialog.getBoundingClientRect();
        for (const key of keypad.shadowRoot!.querySelectorAll("wt-button")) {
          const box = key.getBoundingClientRect();
          expect(box.width).toBeGreaterThanOrEqual(90);
          expect(box.left).toBeGreaterThanOrEqual(bounds.left);
          expect(box.right).toBeLessThanOrEqual(bounds.right);
        }
      } finally {
        document.fonts.delete(font);
        await resetPage();
      }
    },
  );

  it("emits override-confirm carrying the picked personId + entered PIN, then wipes the PIN", async () => {
    const { el } = await mount();
    const confirmed = vi.fn();
    el.addEventListener("override-confirm", (e) =>
      confirmed((e as CustomEvent<OverrideConfirmDetail>).detail),
    );

    await chooseApprover(el, "sup-1");
    await typePin(el, "4321");
    root(el).querySelector<HTMLElement>(".authorize")!.click();
    await el.updateComplete;

    expect(confirmed).toHaveBeenCalledTimes(1);
    expect(confirmed).toHaveBeenCalledWith({ personId: "sup-1", pin: "4321" });
    expect(pad(el)!.value).toBe("");
  });

  it("does not confirm on an empty PIN (the Authorise control is guarded)", async () => {
    const { el } = await mount();
    const confirmed = vi.fn();
    el.addEventListener("override-confirm", confirmed);

    await chooseApprover(el, "sup-1");
    root(el).querySelector<HTMLElement>(".authorize")!.click();
    await el.updateComplete;
    expect(confirmed).not.toHaveBeenCalled();
  });

  it("switching to another approver empties the half-entered PIN, and so does switching back", async () => {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    await typePin(el, "12");
    expect(pad(el)!.value).toBe("12");
    expect(dots(el)).toBe(2);

    await chooseApprover(el, "adm-1");
    expect(whoApproves(el).value).toBe("adm-1");
    expect(pad(el)!.value).toBe("");
    expect(dots(el)).toBe(0);

    await typePin(el, "3");
    await chooseApprover(el, "sup-1");
    expect(pad(el)!.value).toBe("");
  });

  it("emits override-cancel from the Cancel control", async () => {
    const { el } = await mount();
    const cancelled = vi.fn();
    el.addEventListener("override-cancel", cancelled);
    root(el).querySelector<HTMLElement>(".cancel")!.click();
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it("emits override-cancel when the modal is dismissed (wt-close)", async () => {
    const { el } = await mount();
    const cancelled = vi.fn();
    el.addEventListener("override-cancel", cancelled);
    root(el)
      .querySelector("wt-dialog")!
      .dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it("says Wrong PIN. when the parent passes pin.invalid after a failed attempt", async () => {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    const alert = await shownError(el);
    expect(alert).not.toBeNull();
    expect(alert!.textContent!.trim()).toBe(t("override.pin_invalid"));
  });

  it("says Too many wrong PINs. when the parent passes pin.throttled", async () => {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    el.error = { code: "pin.throttled", personId: "sup-1" };
    await el.updateComplete;
    const alert = await shownError(el);
    expect(alert!.textContent!.trim()).toBe(t("override.pin_throttled"));
    expect(alert!.textContent).not.toContain(t("override.error"));
  });

  it("dismisses a shown error as soon as the operator starts retyping", async () => {
    const { el } = await mount({ error: { code: "pin.invalid", personId: "sup-1" } });
    await chooseApprover(el, "sup-1");
    // Selecting dismissed the error; a fresh one re-arms it.
    el.error = null;
    await el.updateComplete;
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    expect(await shownError(el)).not.toBeNull();

    await typePin(el, "1");
    expect(await shownError(el)).toBeNull();
    expect(root(el).querySelector(".pin-dots[data-wrong]")).toBeNull();
  });

  it("maps any other code to the generic override.error copy, never the raw code", async () => {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    el.error = { code: "server.internal", personId: "sup-1" };
    await el.updateComplete;
    const alert = await shownError(el);
    expect(alert!.textContent).toContain(t("override.error"));
    expect(alert!.textContent).not.toContain("server.internal");
  });

  it("says the approver may not do it when the parent passes authorization.not_permitted", async () => {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    el.error = { code: "authorization.not_permitted", personId: "sup-1" };
    await el.updateComplete;
    const alert = await shownError(el);
    expect(alert!.textContent!.trim()).toBe(codeMessage("authorization.not_permitted"));
  });

  it("shows the words the parent passes in place of the code's", async () => {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    el.error = { code: "authorization.not_permitted", personId: "sup-1", message: "Try again." };
    await el.updateComplete;
    const alert = await shownError(el);
    expect(alert!.textContent!.trim()).toBe("Try again.");
  });
});

describe("till-supervisor-override-dialog: approval prompts", () => {
  it.each(["en", "es-ES"])("asks for approval without a role throughout (%s)", async (locale) => {
    setLocale(locale);
    const { el } = await mountWidget<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog",
      { authorizers },
    );
    const dialog = root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!;
    expect(dialog.heading).toBe(t("override.title"));
    const field = whoApproves(el);
    await field.updateComplete;
    expect(field.label).toBe(t("override.who_approves"));
    expect(field.shadowRoot!.querySelector(".trigger")!.textContent!.trim()).toBe(
      t("override.pick_supervisor"),
    );
    await chooseApprover(el, "sup-1");
    expect(root(el).querySelector(".prompt")).toBeNull();

    el.authorizers = [];
    await el.updateComplete;
    expect(root(el).querySelector(".prompt")!.textContent!.trim()).toBe(
      t("override.no_supervisors"),
    );
  });

  it("uses the same permission-based wording by default", async () => {
    const { el } = await mount();
    const dialog = root(el).querySelector<HTMLElement & { heading: string }>("wt-dialog")!;
    expect(dialog.heading).toBe(t("override.title"));
    expect(whoApproves(el).placeholder).toBe(t("override.pick_supervisor"));
  });
});

it("hands a refusal to the footer row while Authorise remains usable for retry", async () => {
  const { el } = await mount();
  await chooseApprover(el, "sup-1");
  await typePin(el, "1234");
  el.error = { code: "authorization.not_permitted", personId: "sup-1" };
  await el.updateComplete;
  const alert = root(el).querySelector('[slot="footer"] wt-foot-button-bar [role="alert"]');
  expect(alert!.textContent!.trim()).toBe(codeMessage("authorization.not_permitted"));
  expect(root(el).querySelector(".error")).toBeNull();
  expect(root(el).querySelector<HTMLElement & { disabled: boolean }>(".authorize")!.disabled).toBe(
    false,
  );
});

it.each([
  ["en", "Approval needed", "Who approves", "Choose who approves"],
  ["es", es["override.title"], es["override.who_approves"], es["override.pick_supervisor"]],
])("asks for an approver without naming a role in %s", async (locale, heading, label, pickText) => {
  const { el } = await mount();
  setLocale(locale);
  el.requestUpdate();
  await el.updateComplete;
  const dialog = root(el).querySelector("wt-dialog")!;
  await dialog.updateComplete;
  expect(dialog.heading).toBe(heading);
  await whoApproves(el).updateComplete;
  expect(whoApproves(el).shadowRoot!.querySelector("label")!.textContent).toContain(label);
  expect(whoApproves(el).shadowRoot!.querySelector(".trigger")!.textContent).toContain(pickText);
  setLocale("en");
});

describe("typing the supervisor's PIN with a keyboard", () => {
  async function pinFor() {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    await root(el).querySelector("till-numeric-pad")!.updateComplete;
    const confirmed = vi.fn();
    const cancelled = vi.fn();
    el.addEventListener("override-confirm", (e) =>
      confirmed((e as CustomEvent<OverrideConfirmDetail>).detail),
    );
    el.addEventListener("override-cancel", cancelled);
    return { el, confirmed, cancelled };
  }

  it("types the PIN and Enter authorizes with it", async () => {
    const { el, confirmed } = await pinFor();
    await userEvent.keyboard("0451");
    await el.updateComplete;
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(confirmed).toHaveBeenCalledExactlyOnceWith({ personId: "sup-1", pin: "0451" });
  });

  it.each([
    ["window", {}],
    ["sheet", { sheet: { heading: "Refund approval", prompt: "Approval is required." } }],
  ] as const)(
    "is used with a keyboard alone in the %s: choose, type, Enter",
    async (_form, props) => {
      const { el } = await mount(props);
      const confirmed = vi.fn();
      el.addEventListener("override-confirm", (e) =>
        confirmed((e as CustomEvent<OverrideConfirmDetail>).detail),
      );
      await userEvent.keyboard("7");
      expect(dots(el)).toBe(0);
      whoApproves(el).focus();
      await userEvent.keyboard("{ArrowDown}");
      await expect.element(page.getByRole("option", { name: "Administradora" })).toBeVisible();
      await userEvent.keyboard("{Home}{Enter}");
      await expect.poll(() => root(el).activeElement).toBe(pad(el));
      await userEvent.keyboard("0123");
      await el.updateComplete;
      await userEvent.keyboard("{Enter}");
      expect(confirmed).toHaveBeenCalledExactlyOnceWith({ personId: "adm-1", pin: "0123" });
    },
  );

  it("Enter with no PIN authorizes nothing", async () => {
    const { el, confirmed } = await pinFor();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(confirmed).not.toHaveBeenCalled();
  });

  it("Escape still closes the window, as Cancel does", async () => {
    const { el, cancelled } = await pinFor();
    await userEvent.keyboard("{Escape}");
    await vi.waitFor(() => expect(cancelled).toHaveBeenCalledTimes(1));
    expect(root(el).querySelector("wt-dialog")!.open).toBe(false);
  });

  it("draws no text field while the PIN pad shows", async () => {
    const { el } = await pinFor();
    expect(pad(el)).not.toBeNull();
    expect(textFieldsIn(root(el))).toEqual([]);
  });
});

describe("a throttled approval PIN counts down like sign-in", () => {
  const countdown = (n: number) => `Too many wrong PINs. ${n} s`;
  const authorize = (el: TillSupervisorOverrideDialog) =>
    root(el).querySelector<HTMLElement & { disabled: boolean }>(".authorize")!;
  const useClockTimers = () =>
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });

  async function throttledFor(seconds: number, pin = "") {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    await expect.poll(() => root(el).activeElement).toBe(pad(el));
    if (pin !== "") await typePin(el, pin);
    el.error = { code: "pin.throttled", retryAfterSeconds: seconds, personId: "sup-1" };
    await el.updateComplete;
    return el;
  }

  it("shows the seconds left and ticks down, letting the approver try again at zero", async () => {
    useClockTimers();
    try {
      const el = await throttledFor(3);
      expect(await shownLine(el)).toBe("Too many wrong PINs. 3 s");
      expect(authorize(el).disabled).toBe(true);

      await vi.advanceTimersByTimeAsync(1000);
      await el.updateComplete;
      expect(await shownLine(el)).toBe(countdown(2));
      expect(authorize(el).disabled).toBe(true);

      await vi.advanceTimersByTimeAsync(2000);
      await el.updateComplete;
      expect(await shownError(el)).toBeNull();
      await typePin(el, "1");
      expect(authorize(el).disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends the wait at the server's deadline even when the page was too busy to tick", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    let now = 10_000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    try {
      const el = await throttledFor(3, "12");
      expect(await shownLine(el)).toBe(countdown(3));
      // The page was paused for 3.5 s; only one timer callback runs when it wakes.
      now += 3500;
      await vi.advanceTimersByTimeAsync(1000);
      await el.updateComplete;
      expect(await shownError(el)).toBeNull();
      expect(authorize(el).disabled).toBe(false);
    } finally {
      clock.mockRestore();
      vi.useRealTimers();
    }
  });

  it("greys the number pad and takes no keys while counting, as sign-in does", async () => {
    const el = await throttledFor(1);
    expect(padWrap(el).inert).toBe(true);
    expect(getComputedStyle(padWrap(el)).opacity).toBe("0.5");
    await userEvent.keyboard("12");
    await el.updateComplete;
    expect(dots(el)).toBe(0);

    await vi.waitFor(() => expect(padWrap(el).inert).toBe(false), { timeout: 3000 });
    expect(getComputedStyle(padWrap(el)).opacity).toBe("1");
    await userEvent.keyboard("12");
    await el.updateComplete;
    expect(dots(el)).toBe(2);
  });

  it("keeps Cancel and Who approves usable while counting", async () => {
    useClockTimers();
    try {
      const el = await throttledFor(30);
      expect(whoApproves(el).closest("[inert]")).toBeNull();
      await chooseApprover(el, "adm-1");
      expect(whoApproves(el).value).toBe("adm-1");
      const cancel = root(el).querySelector<HTMLElement>(".cancel")!;
      expect(cancel.closest("[inert]")).toBeNull();
      const cancelled = vi.fn();
      el.addEventListener("override-cancel", cancelled);
      cancel.click();
      await expect.poll(() => cancelled.mock.calls.length).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not authorize with Enter or a click while counting", async () => {
    useClockTimers();
    try {
      const el = await throttledFor(2, "1234");
      const confirmed = vi.fn();
      el.addEventListener("override-confirm", confirmed);
      authorize(el).click();
      pad(el)!.dispatchEvent(new CustomEvent("pad-enter"));
      await el.updateComplete;
      expect(confirmed).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("restarts the count for a new refusal", async () => {
    useClockTimers();
    try {
      const el = await throttledFor(3);
      await vi.advanceTimersByTimeAsync(2000);
      el.error = null;
      await el.updateComplete;
      el.error = { code: "pin.throttled", retryAfterSeconds: 5, personId: "sup-1" };
      await el.updateComplete;
      expect(await shownLine(el)).toBe(countdown(5));
    } finally {
      vi.useRealTimers();
    }
  });

  it("ends the count when another approver is chosen, who can try at once", async () => {
    useClockTimers();
    try {
      const el = await throttledFor(30);
      await chooseApprover(el, "adm-1");
      expect(await shownError(el)).toBeNull();
      await typePin(el, "1");
      expect(authorize(el).disabled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops counting when the prompt closes, and starts no count for a refusal arriving after", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      const el = await throttledFor(30);
      expect(vi.getTimerCount()).toBe(1);
      root(el)
        .querySelector("wt-dialog")!
        .dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
      await el.updateComplete;
      expect(vi.getTimerCount()).toBe(0);

      el.error = { code: "pin.throttled", retryAfterSeconds: 30, personId: "sup-1" };
      await el.updateComplete;
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads out only the words, never the ticking seconds, which are hidden from a screen reader", async () => {
    useClockTimers();
    try {
      const el = await throttledFor(3);
      const alert = (await shownError(el))!;
      expect(alert.textContent!.trim()).toBe(t("override.pin_throttled"));
      const seconds = root(el).querySelector(".pin-line [aria-hidden='true']")!;
      expect(seconds.textContent!.trim()).toBe("3 s");
      expect(alert.contains(seconds)).toBe(false);
      const changes: MutationRecord[] = [];
      const announced = new MutationObserver((records) => changes.push(...records));
      announced.observe(alert, { childList: true, characterData: true, subtree: true });

      await vi.advanceTimersByTimeAsync(1000);
      await el.updateComplete;
      expect(await shownLine(el)).toBe(countdown(2));
      expect(await shownError(el)).toBe(alert);
      expect(alert.textContent!.trim()).toBe(t("override.pin_throttled"));
      expect([...changes, ...announced.takeRecords()]).toEqual([]);
      announced.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says Too many wrong PINs. with no count when the refusal carries no seconds", async () => {
    const el = await throttledFor(0);
    expect((await shownError(el))!.textContent!.trim()).toBe(t("override.pin_throttled"));
    expect(padWrap(el).inert).toBe(false);
    await typePin(el, "1");
    expect(authorize(el).disabled).toBe(false);
  });

  it("counts in Spanish", async () => {
    const { el } = await mount();
    setLocale("es-ES");
    await chooseApprover(el, "sup-1");
    el.error = { code: "pin.throttled", retryAfterSeconds: 4, personId: "sup-1" };
    await el.updateComplete;
    expect(await shownLine(el)).toBe(
      `${es["override.pin_throttled"]} ${es["login.throttled"].replace("{n}", "4")}`,
    );
    expect((await shownError(el))!.textContent!.trim()).toBe(es["override.pin_throttled"]);
  });
});

describe("a refusal belongs to the approver whose PIN was sent", () => {
  const authorize = (el: TillSupervisorOverrideDialog) =>
    root(el).querySelector<HTMLElement & { disabled: boolean }>(".authorize")!;

  /** The first approver's PIN is sent; the person starts on another before the answer comes. */
  async function secondApproverTyping() {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    await typePin(el, "1111");
    authorize(el).click();
    await el.updateComplete;
    await chooseApprover(el, "adm-1");
    await typePin(el, "2222");
    return el;
  }

  it("does not count the first approver's wait down under the second", async () => {
    const el = await secondApproverTyping();
    el.error = { code: "pin.throttled", retryAfterSeconds: 30, personId: "sup-1" };
    await el.updateComplete;
    expect(await shownError(el)).toBeNull();
    expect(root(el).querySelector(".pad-wrap")!.hasAttribute("inert")).toBe(false);
    expect(authorize(el).disabled).toBe(false);
  });

  it("does not show the first approver's wrong PIN under the second", async () => {
    const el = await secondApproverTyping();
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    expect(await shownError(el)).toBeNull();
  });

  it("shows the second approver's own refusal", async () => {
    const el = await secondApproverTyping();
    el.error = { code: "pin.invalid", personId: "adm-1" };
    await el.updateComplete;
    expect((await shownError(el))!.textContent!.trim()).toBe(t("override.pin_invalid"));
  });
});

describe("approverRefusal", () => {
  it("names the approver, and keeps the seconds only on a throttled refusal", () => {
    expect(
      approverRefusal({ code: "pin.throttled", retryAfterSeconds: 5, status: 429 }, "sup-1"),
    ).toStrictEqual({ code: "pin.throttled", retryAfterSeconds: 5, personId: "sup-1" });
    expect(approverRefusal({ code: "pin.throttled", status: 429 }, "sup-1")).toStrictEqual({
      code: "pin.throttled",
      personId: "sup-1",
    });
    expect(approverRefusal({ code: "pin.throttled", retryAfterSeconds: 0 }, "sup-1")).toStrictEqual(
      { code: "pin.throttled", personId: "sup-1" },
    );
    expect(approverRefusal({ code: "pin.invalid", retryAfterSeconds: 5 }, "sup-1")).toStrictEqual({
      code: "pin.invalid",
      personId: "sup-1",
    });
    expect(approverRefusal(new Error("boom"), "sup-1")).toStrictEqual({
      code: "server.internal",
      personId: "sup-1",
    });
  });
});

describe("drawn as a step inside a sheet", () => {
  const picker = () => page.getByRole("combobox", { name: /Who approves/ });
  const authorise = () => page.getByRole("button", { name: "Authorise" });
  const key = (digit: string) => page.getByRole("button", { name: digit, exact: true });
  const alert = () => page.getByRole("alert");
  const padHasFocus = (el: TillSupervisorOverrideDialog) => root(el).activeElement === pad(el);

  async function choose(name: string): Promise<void> {
    await userEvent.click(picker());
    await userEvent.click(page.getByRole("option", { name, exact: true }));
  }

  async function stepFor(props: Partial<TillSupervisorOverrideDialog> = {}) {
    const { el } = await mount({ step: true, ...props });
    const confirmed = vi.fn();
    const cancelled = vi.fn();
    el.addEventListener("override-confirm", (e) =>
      confirmed((e as CustomEvent<OverrideConfirmDetail>).detail),
    );
    el.addEventListener("override-cancel", cancelled);
    return { el, confirmed, cancelled };
  }

  async function sent(el: TillSupervisorOverrideDialog, digits: string): Promise<void> {
    for (const digit of digits) await userEvent.click(key(digit));
    await userEvent.click(authorise());
    await el.updateComplete;
  }

  it("draws no window, and sends the chosen approver's PIN once from Authorise", async () => {
    const { el, confirmed } = await stepFor();
    expect(root(el).querySelector("wt-dialog")).toBeNull();
    expect(el.hasAttribute("step")).toBe(true);
    await choose("Responsable");
    await sent(el, "0123");
    expect(confirmed).toHaveBeenCalledExactlyOnceWith({ personId: "sup-1", pin: "0123" });
  });

  it("is used with a keyboard alone: choose, type, Enter", async () => {
    const { el, confirmed } = await stepFor();
    root(el).querySelector<HTMLElement>("wt-combobox")!.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(page.getByRole("option", { name: "Administradora" })).toBeVisible();
    await userEvent.keyboard("{Home}{Enter}");
    await expect.poll(() => padHasFocus(el)).toBe(true);

    root(el).querySelector<HTMLElement>("wt-combobox")!.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(page.getByRole("option", { name: "Administradora" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => padHasFocus(el)).toBe(true);

    await userEvent.keyboard("0123");
    await el.updateComplete;
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(confirmed).toHaveBeenCalledExactlyOnceWith({ personId: "adm-1", pin: "0123" });
  });

  it("drawn afresh with a refusal, chooses the refused approver and says Wrong PIN.", async () => {
    const { el } = await stepFor({ error: { code: "pin.invalid", personId: "adm-1" } });
    await expect.element(alert()).toHaveTextContent("Wrong PIN.");
    // How many digits were sent is unknown here, so it shows the shortest PIN's four.
    expect(dots(el)).toBe(4);
    expect(root(el).querySelector(".pin-dots[data-wrong]")).not.toBeNull();
    expect(root(el).querySelector<HTMLElement & { value: string }>("wt-combobox")!.value).toBe(
      "adm-1",
    );
    expect(padWrap(el).inert).toBe(false);
  });

  it("draws one dot for each digit typed and none before the first, without moving the pad", async () => {
    const { el } = await stepFor();
    await choose("Responsable");
    const press = (name: string) =>
      userEvent.click(pad(el)!.shadowRoot!.querySelector<HTMLElement>(`[data-key="${name}"]`)!);
    const padTop = () => padWrap(el).getBoundingClientRect().top;
    expect(dots(el)).toBe(0);
    const top = padTop();

    await press("1");
    expect(dots(el)).toBe(1);
    expect(padTop()).toBe(top);
    const dot = getComputedStyle(root(el).querySelector("[data-pin-dot]")!);
    expect(dot.backgroundColor).toBe(getComputedStyle(el).color);

    for (const digit of "2345") await press(digit);
    expect(dots(el)).toBe(5);
    const [first, second] = [...root(el).querySelectorAll("[data-pin-dot]")].map((dot) =>
      dot.getBoundingClientRect(),
    );
    expect(second!.left - first!.right).toBeCloseTo(18, 1);
    await press("backspace");
    expect(dots(el)).toBe(4);
    await press("clear");
    expect(dots(el)).toBe(0);
    expect(padTop()).toBe(top);

    await sent(el, "12");
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    expect(dots(el)).toBe(2);
    expect(root(el).querySelector(".pin-dots[data-wrong]")).not.toBeNull();
    expect(padTop()).toBe(top);
  });

  it("says only Wrong PIN. after a wrong PIN, and turns the attempt's dots red", async () => {
    const { el } = await stepFor();
    await choose("Responsable");
    await sent(el, "1111");
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    await expect.element(alert()).toHaveTextContent("Wrong PIN.");
    expect(t("override.pin_invalid")).toBe("Wrong PIN.");
    expect(root(el).querySelector(".pin-line")!.textContent!.trim()).toBe("Wrong PIN.");
    expect(root(el).querySelector("wt-foot-button-bar [role='alert']")).toBeNull();
    expect(dots(el)).toBe(4);
    expect(root(el).querySelector(".pin-dots[data-wrong]")).not.toBeNull();

    el.error = { code: "pin.throttled", personId: "sup-1" };
    await el.updateComplete;
    await expect.element(alert()).toHaveTextContent(/^Too many wrong PINs\.$/);
  });

  it("says Wrong PIN. in the window too", async () => {
    const { el } = await mount();
    await chooseApprover(el, "sup-1");
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    expect((await shownError(el))!.textContent!.trim()).toBe("Wrong PIN.");
  });

  it("says Wrong PIN. in Spanish", async () => {
    const { el } = await stepFor();
    setLocale("es-ES");
    el.requestUpdate();
    await el.updateComplete;
    await userEvent.click(page.getByRole("combobox", { name: t("override.who_approves") }));
    await userEvent.click(page.getByRole("option", { name: "Responsable", exact: true }));
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    await expect.element(alert()).toHaveTextContent("PIN incorrecto.");
  });

  it("locks the pad for the throttled approver only, and ignores a late refusal for another", async () => {
    const { el } = await stepFor();
    await choose("Responsable");
    el.error = { code: "pin.throttled", personId: "sup-1", retryAfterSeconds: 5 };
    await el.updateComplete;
    expect(padWrap(el).hasAttribute("inert")).toBe(true);
    await expect.element(alert()).toHaveTextContent(/^Too many wrong PINs\.$/);
    expect(await shownLine(el)).toBe("Too many wrong PINs. 5 s");

    await choose("Administradora");
    await expect.element(alert()).not.toBeInTheDocument();
    expect(padWrap(el).hasAttribute("inert")).toBe(false);
    await userEvent.click(key("4"));
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    await expect.element(alert()).not.toBeInTheDocument();
    expect(pad(el)!.value).toBe("4");
  });

  it("shows Authorise checking and sends nothing from a key or Authorise while busy", async () => {
    const { el, confirmed } = await stepFor();
    await choose("Responsable");
    await userEvent.click(key("1"));
    el.busy = true;
    await el.updateComplete;
    const button = root(el).querySelector<HTMLElement & { loading: boolean }>(".authorize")!;
    expect(button.loading).toBe(true);
    await userEvent.click(key("2"));
    expect(pad(el)!.value).toBe("1");
    button.click();
    await el.updateComplete;
    expect(confirmed).not.toHaveBeenCalled();

    el.busy = false;
    await el.updateComplete;
    expect(button.loading).toBe(false);
    await userEvent.click(key("2"));
    expect(pad(el)!.value).toBe("12");
    await userEvent.click(authorise());
    expect(confirmed).toHaveBeenCalledExactlyOnceWith({ personId: "sup-1", pin: "12" });
  });

  it("keeps focus inside the step after a wrong PIN sent from Authorise", async () => {
    const { el } = await stepFor();
    await choose("Responsable");
    for (const digit of "11") await userEvent.click(key(digit));
    root(el).querySelector<HTMLElement>(".authorize")!.focus();
    await userEvent.keyboard("{Enter}");
    el.busy = true;
    await el.updateComplete;
    el.busy = false;
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await el.updateComplete;
    await expect.poll(() => padHasFocus(el)).toBe(true);
  });

  it("puts focus on Who approves when a refusal makes the approver wait", async () => {
    const { el } = await stepFor();
    await choose("Responsable");
    await userEvent.click(key("1"));
    root(el).querySelector<HTMLElement>(".authorize")!.focus();
    await userEvent.keyboard("{Enter}");
    el.error = { code: "pin.throttled", personId: "sup-1", retryAfterSeconds: 5 };
    await el.updateComplete;
    await expect.poll(() => root(el).activeElement).toBe(root(el).querySelector("wt-combobox"));
  });

  it("offers only Cancel, with the words, when nobody can approve", async () => {
    const { el, cancelled } = await stepFor({ authorizers: [] });
    await expect
      .element(page.getByText("Nobody here can approve this.", { exact: true }))
      .toBeVisible();
    expect(pad(el)).toBeNull();
    expect(root(el).querySelector(".authorize")).toBeNull();
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it("counts as an open window while it is drawn", async () => {
    const { el, host } = await mountWidget<TillSupervisorOverrideDialog>(
      "till-supervisor-override-dialog",
      { authorizers, step: true },
    );
    expect(dialogOpenUnder(host)).toBe(true);
    el.remove();
    expect(dialogOpenUnder(host)).toBe(false);
  });

  it("Cancel with nothing typed sends one override-cancel and stays drawn", async () => {
    const { el, cancelled } = await stepFor();
    await choose("Responsable");
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    expect(cancelled).toHaveBeenCalledTimes(1);
    expect(el.isConnected).toBe(true);
    expect(pad(el)).not.toBeNull();
    expect(page.getByRole("button", { name: "Back", exact: true }).query()).toBeNull();
  });
});

describe("every form of the prompt draws alike", () => {
  const refundSheet = { heading: "Refund approval", prompt: "Approval is required." };
  const forms = {
    window: {},
    sheet: { sheet: refundSheet },
    step: { step: true },
  } satisfies Record<string, Partial<TillSupervisorOverrideDialog>>;
  type Form = keyof typeof forms;

  async function chosen(form: Form) {
    const { el } = await mount(forms[form]);
    await userEvent.click(page.getByRole("combobox", { name: /Who approves/ }));
    await userEvent.click(page.getByRole("option", { name: "Responsable", exact: true }));
    await el.updateComplete;
    return el;
  }

  it.each([
    { locale: "en-GB", wrong: "Wrong PIN.", tooMany: "Too many wrong PINs." },
    { locale: "es-ES", wrong: "PIN incorrecto.", tooMany: "Demasiados PIN incorrectos." },
    {
      locale: "ca-ES",
      wrong: catalanSignInAndShell["override.pin_invalid"],
      tooMany: catalanSignInAndShell["override.pin_throttled"],
    },
  ])("says only what failed, in the same words in every form ($locale)", async (words) => {
    for (const form of Object.keys(forms) as Form[]) {
      const el = await chosen(form);
      setLocale(words.locale);
      el.error = { code: "pin.invalid", personId: "sup-1" };
      expect((await shownError(el))?.textContent?.trim(), form).toBe(words.wrong);
      el.error = { code: "pin.throttled", personId: "sup-1" };
      expect((await shownError(el))?.textContent?.trim(), form).toBe(words.tooMany);
      cleanupWidgets();
    }
  });

  it.each(["en-GB", "es-ES", "ca-ES"])(
    "ends the sentence saying nobody can approve with a full stop (%s)",
    async (locale) => {
      setLocale(locale);
      expect(t("override.no_supervisors")).toMatch(/\.$/);
    },
  );

  it.each(["sheet", "step"] as const)(
    "draws the refusal under the button row's dividing line, above its buttons, in the %s",
    async (form) => {
      const el = await chosen(form);
      el.error = { code: "authorization.not_permitted", personId: "sup-1" };
      await el.updateComplete;
      const alert = root(el).querySelector('[role="alert"]')!.getBoundingClientRect();
      const footer = root(el)
        .querySelector("wt-foot-button-bar")!
        .shadowRoot!.querySelector("footer")!;
      const line = parseFloat(getComputedStyle(footer).borderTopWidth);
      expect(line).toBeGreaterThan(0);
      const at = JSON.stringify({ alert, footer: footer.getBoundingClientRect() });
      expect(alert.top, at).toBeGreaterThanOrEqual(footer.getBoundingClientRect().top + line);
      const cancel = root(el).querySelector(".cancel")!.getBoundingClientRect();
      expect(alert.bottom, at).toBeLessThanOrEqual(cancel.top);
    },
  );

  it.each(["window", "sheet", "step"] as const)(
    "draws Cancel and Authorise 52 px tall with 16 px labels, as the till's form buttons are, in the %s",
    async (form) => {
      const el = await chosen(form);
      for (const name of [".cancel", ".authorize"]) {
        const button = root(el).querySelector(name)!.shadowRoot!.querySelector("button")!;
        expect(button.getBoundingClientRect().height, name).toBe(52);
        expect(getComputedStyle(button).fontSize, name).toBe("16px");
      }
    },
  );

  it.each(["window", "sheet", "step"] as const)(
    "draws Cancel and Authorise side by side at equal width, under the refusal, in the %s",
    async (form) => {
      const el = await chosen(form);
      el.error = { code: "pin.throttled", personId: "sup-1", retryAfterSeconds: 30 };
      const alert = (await shownError(el))!.getBoundingClientRect();
      const cancel = root(el).querySelector(".cancel")!.getBoundingClientRect();
      const authorise = root(el).querySelector(".authorize")!.getBoundingClientRect();
      const at = JSON.stringify({ alert, cancel, authorise });
      expect(authorise.top, at).toBe(cancel.top);
      expect(authorise.left, at).toBeGreaterThan(cancel.right);
      expect(authorise.width, at).toBeCloseTo(cancel.width, 0);
      expect(alert.height, at).toBeGreaterThan(0);
      expect(alert.bottom, at).toBeLessThanOrEqual(cancel.top);
    },
  );

  it.each([
    [1280, 800],
    [390, 844],
  ])("lines the window's parts up with its heading at %i x %i", async (width, height) => {
    await pageAt(width, height);
    try {
      const el = await chosen("window");
      el.reason = "This discount is above your limit.";
      el.error = { code: "authorization.not_permitted", personId: "sup-1" };
      const alert = (await shownError(el))!;
      const dialog = root(el).querySelector("wt-dialog")!.shadowRoot!;
      const keys = [...pad(el)!.shadowRoot!.querySelectorAll("[data-key]")].map((key) =>
        key.getBoundingClientRect(),
      );
      const field = whoApproves(el).shadowRoot!.querySelector(".trigger")!.getBoundingClientRect();
      const left = dialog.querySelector("h2")!.getBoundingClientRect().left;
      const right = root(el).querySelector(".authorize")!.getBoundingClientRect().right;
      const lefts = {
        reason: root(el).querySelector("[data-override-reason]")!.getBoundingClientRect().left,
        field: field.left,
        pad: keys[0]!.left,
        refusal:
          alert.getBoundingClientRect().left + parseFloat(getComputedStyle(alert).paddingLeft),
        cancel: root(el).querySelector(".cancel")!.getBoundingClientRect().left,
      };
      for (const [what, at] of Object.entries(lefts)) expect(at, what).toBeCloseTo(left, 0);
      expect(field.right).toBeCloseTo(right, 0);
      expect(keys[2]!.right).toBeCloseTo(right, 0);
      const box = dialog.querySelector("dialog")!.getBoundingClientRect();
      expect(left - box.left).toBeCloseTo(box.right - right, 0);
      const bar = root(el).querySelector("wt-foot-button-bar")!.shadowRoot!;
      expect(getComputedStyle(bar.querySelector("footer")!).borderTopWidth).toBe("0px");
    } finally {
      await resetPage();
    }
  });

  it.each(["window", "sheet", "step"] as const)(
    "draws an unavailable Authorise in the main colour in the %s",
    async (form) => {
      const { el } = await mount(forms[form]);
      const authorise = () =>
        root(el).querySelector<HTMLElement & { variant: string; disabled: boolean }>(".authorize")!;
      expect(authorise().disabled).toBe(true);
      expect(authorise().variant).toBe("primary");
    },
  );

  it.each(["window", "sheet", "step"] as const)(
    "draws the pad's keys 52 px tall, 8 px apart, in the %s",
    async (form) => {
      const el = await chosen(form);
      const keys = [...pad(el)!.shadowRoot!.querySelectorAll("[data-key]")].map((key) =>
        key.getBoundingClientRect(),
      );
      for (const key of keys) expect(key.height).toBeCloseTo(52, 0);
      expect(keys[3]!.top - keys[0]!.bottom).toBeCloseTo(8, 0);
    },
  );

  it.each(["window", "sheet", "step"] as const)(
    "keeps the Clear label inside its key in English, Spanish and Catalan, and full size in English at 390 px, in the %s",
    async (form) => {
      const font = await loadPhoneFont();
      try {
        for (const [width, height, scale] of [
          [363, 735, 130],
          [390, 844, 100],
          [1280, 800, 100],
        ] as const) {
          await pageAt(width, height, scale);
          const { el, host } = await mount(forms[form]);
          host.style.setProperty("--wt-font-family", PHONE_FONT);
          await chooseApprover(el, "sup-1");
          const key = (name: string) =>
            pad(el)!.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
              `[data-key="${name}"]`,
            )!;
          const fontSize = (name: string) =>
            getComputedStyle(key(name).shadowRoot!.querySelector("button")!).fontSize;
          for (const [locale, label] of [
            ["en-GB", "Clear"],
            ["es-ES", "Borrar todo"],
            ["ca-ES", "Esborra-ho tot"],
          ] as const) {
            setLocale(locale);
            el.requestUpdate();
            await el.updateComplete;
            await pad(el)!.updateComplete;
            const clear = key("clear");
            await clear.updateComplete;
            expect(clear.textContent!.trim()).toBe(label);
            const text = document.createRange();
            text.selectNodeContents(clear);
            const letters = text.getBoundingClientRect();
            const box = clear.getBoundingClientRect();
            const at = `${locale} at ${width}x${height}, ${scale}%: ${letters.width} in ${box.width}`;
            expect.soft(letters.left, at).toBeGreaterThanOrEqual(box.left);
            expect.soft(letters.right, at).toBeLessThanOrEqual(box.right);
            if (locale === "en-GB" && width === 390)
              expect.soft(fontSize("clear"), at).toBe(fontSize("1"));
          }
          cleanupWidgets();
          // Undoes the large text, which the next pageAt would keep.
          await resetPage();
        }
      } finally {
        document.fonts.delete(font);
        await resetPage();
      }
    },
  );

  describe("a wrong PIN", () => {
    const allForms = Object.keys(forms) as Form[];
    const sizes = [
      [390, 844],
      [844, 390],
      [1280, 800],
    ] as const;
    const wrongPin = { code: "pin.invalid", personId: "sup-1" };
    const wait = { code: "pin.throttled", personId: "sup-1", retryAfterSeconds: 30 };
    const line = (el: TillSupervisorOverrideDialog) =>
      root(el).querySelector<HTMLElement>(".pin-line")!;
    const dotsRow = (el: TillSupervisorOverrideDialog) =>
      root(el).querySelector<HTMLElement>(".pin-dots")!;
    const keysOf = (el: TillSupervisorOverrideDialog) =>
      [...pad(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-key]")].map((key) => {
        const { left, top, right, bottom } = key.getBoundingClientRect();
        return { key: key.dataset.key, left, top, right, bottom };
      });
    /** What `value` computes to for a font `property` in the dialog's own styles. */
    function fontToken(el: TillSupervisorOverrideDialog, property: string, value: string): string {
      const probe = document.createElement("span");
      probe.style.setProperty(property, value);
      root(el).append(probe);
      const computed = getComputedStyle(probe).getPropertyValue(property);
      probe.remove();
      return computed;
    }
    const dotColours = (el: TillSupervisorOverrideDialog) =>
      [...root(el).querySelectorAll<HTMLElement>("[data-pin-dot]")].map(
        (dot) => getComputedStyle(dot).backgroundColor,
      );
    /** Its first approver chosen, once a rising sheet has stopped moving. */
    async function settled(form: Form, theme?: "light" | "dark", reducedMotion?: boolean) {
      setLocale("en-GB");
      const { el } = await mountWidget<TillSupervisorOverrideDialog>(
        "till-supervisor-override-dialog",
        { authorizers, ...forms[form], reducedMotion },
        theme,
      );
      const panel = root(el).querySelector("wt-full-screen-panel");
      if (panel) await slidIn(panel);
      await chooseApprover(el, "sup-1");
      return el;
    }
    /** Sends `digits` from Authorise, and answers with `error`. */
    async function refusedAfter(
      el: TillSupervisorOverrideDialog,
      digits: string,
      error: ApproverRefusal = wrongPin,
    ) {
      await typePin(el, digits);
      root(el).querySelector<HTMLElement>(".authorize")!.click();
      await el.updateComplete;
      el.error = { ...error };
      await el.updateComplete;
      await frames(3);
    }

    for (const theme of ["light", "dark"] as const)
      it.each(sizes.flatMap(([width, height]) => allForms.map((f) => [f, width, height] as const)))(
        `turns the sent digits' dots red and puts bold red Wrong PIN. in the centred line above them, keys unmoved, in the %s at %i x %i (${theme})`,
        async (form, width, height) => {
          await pageAt(width, height);
          try {
            const el = await settled(form, theme);
            await typePin(el, "12");
            await frames(3);
            const typed = keysOf(el);
            await refusedAfter(el, "", wrongPin);
            const danger = tokenColour(root(el), "--wt-color-danger");
            expect(dotColours(el)).toEqual([danger, danger]);
            const words = line(el);
            expect(words.textContent!.trim()).toBe("Wrong PIN.");
            expect(words.querySelector('[role="alert"]')).not.toBeNull();
            const look = getComputedStyle(words);
            expect(look.color).toBe(danger);
            expect(look.fontWeight).toBe(
              fontToken(el, "font-weight", "var(--wt-font-weight-bold)"),
            );
            expect(look.fontSize).toBe(fontToken(el, "font-size", "var(--wt-font-size-md)"));
            expect(look.textAlign).toBe("center");
            for (const shake of dotsRow(el).getAnimations()) shake.finish();
            const text = document.createRange();
            text.selectNodeContents(words);
            const box = text.getBoundingClientRect();
            const row = [...root(el).querySelectorAll("[data-pin-dot]")].map((dot) =>
              dot.getBoundingClientRect(),
            );
            expect(box.bottom).toBeLessThanOrEqual(row[0]!.top + 0.5);
            expect((box.left + box.right) / 2).toBeCloseTo((row[0]!.left + row[1]!.right) / 2, 0);
            const refused = keysOf(el);
            // The sideways phone's rows scroll the line and dots into view; nothing else moves them.
            if (width < height || width >= 1280) expect(refused).toEqual(typed);
            await typePin(el, "5");
            await frames(3);
            expect(keysOf(el)).toEqual(refused);
            expect(root(el).querySelector("wt-foot-button-bar [data-error]")).toBeNull();
          } finally {
            await resetPage();
          }
        },
      );

    it.each(allForms)(
      "keeps one line's room above the dots while nothing is wrong, in the %s",
      async (form) => {
        const el = await settled(form);
        const before = line(el).getBoundingClientRect().height;
        expect(before).toBeGreaterThan(0);
        await refusedAfter(el, "1234");
        expect(line(el).getBoundingClientRect().height).toBeCloseTo(before, 0);
      },
    );

    it.each(allForms)(
      "shakes the dots once, for about 300 ms, at each new refusal, and not with reduced motion, in the %s",
      async (form) => {
        let el = await settled(form);
        await refusedAfter(el, "1234");
        const shakes = () => dotsRow(el).getAnimations();
        expect(shakes()).toHaveLength(1);
        expect(shakes()[0]!.effect!.getTiming().duration).toBe(300);
        const offsetAt = (ms: number) => {
          shakes()[0]!.pause();
          shakes()[0]!.currentTime = ms;
          return new DOMMatrix(getComputedStyle(dotsRow(el)).transform).m41;
        };
        expect(offsetAt(50)).toBeCloseTo(-8, 1);
        expect(offsetAt(100)).toBeCloseTo(8, 1);
        shakes()[0]!.finish();
        el.error = { ...wrongPin };
        await el.updateComplete;
        await frames(2);
        expect(shakes()).toHaveLength(1);
        cleanupWidgets();

        el = await settled(form, undefined, true);
        await refusedAfter(el, "1234");
        expect(shakes()).toHaveLength(0);
        const danger = tokenColour(root(el), "--wt-color-danger");
        expect(dotColours(el)).toEqual([danger, danger, danger, danger]);
      },
    );

    it.each(allForms)(
      "the first digit clears the red, the words and the shake, in the %s",
      async (form) => {
        const el = await settled(form, undefined, false);
        await refusedAfter(el, "123");
        expect(dots(el)).toBe(3);
        expect(dotsRow(el).getAnimations()).toHaveLength(1);
        await typePin(el, "5");
        expect(dotsRow(el).getAnimations()).toEqual([]);
        expect(line(el).textContent!.trim()).toBe("");
        expect(await shownError(el)).toBeNull();
        const text = tokenColour(root(el), "--wt-color-text");
        expect(dotColours(el)).toEqual([text]);
      },
    );

    it.each(allForms)("choosing another approver clears them, in the %s", async (form) => {
      const el = await settled(form, undefined, false);
      await refusedAfter(el, "1234");
      expect(dots(el)).toBe(4);
      expect(dotsRow(el).getAnimations()).toHaveLength(1);
      await chooseApprover(el, "adm-1");
      expect(dotsRow(el).getAnimations()).toEqual([]);
      expect(await shownError(el)).toBeNull();
      expect(dots(el)).toBe(0);
    });

    it.each(
      (["en-GB", "es-ES", "ca-ES", "gl-ES"] as const).flatMap((locale) =>
        allForms.map((form) => [form, locale] as const),
      ),
    )(
      "holds the countdown on the one line at 390 px, keys unmoved, in the %s (%s)",
      async (form, locale) => {
        await pageAt(390, 844);
        const font = await loadPhoneFont();
        try {
          const el = await settled(form);
          setLocale(locale);
          el.style.setProperty("--wt-font-family", PHONE_FONT);
          el.requestUpdate();
          await el.updateComplete;
          await frames(3);
          const before = keysOf(el);
          await refusedAfter(el, "1234", wait);
          const words = line(el);
          expect(words.textContent!.replace(/\s+/g, " ").trim()).toBe(
            {
              "en-GB": "Too many wrong PINs.",
              "es-ES": "Demasiados PIN incorrectos.",
              "ca-ES": catalanSignInAndShell["override.pin_throttled"],
              "gl-ES": "Demasiados intentos cun PIN incorrecto.",
            }[locale] + " 30 s",
          );
          const text = document.createRange();
          text.selectNodeContents(words);
          expect(linesOf(text)).toBe(1);
          expect(keysOf(el)).toEqual(before);
          expect(dots(el)).toBe(4);
        } finally {
          document.fonts.delete(font);
          await resetPage();
        }
      },
    );

    it.each(allForms)(
      "shows a refusal that is not a wrong PIN as the line above the buttons, with no red dots, in the %s",
      async (form) => {
        const el = await settled(form);
        await refusedAfter(el, "1234", { code: "authorization.not_permitted", personId: "sup-1" });
        const foot = root(el).querySelector("wt-foot-button-bar [role='alert']");
        expect(foot!.textContent!.trim()).toBe(codeMessage("authorization.not_permitted"));
        expect(line(el).textContent!.trim()).toBe("");
        expect(dots(el)).toBe(0);
      },
    );
  });

  describe("after a refusal, the buttons cut no key row", () => {
    const drawings = [
      ["window", forms.window],
      ["window with a reason", { reason: "This discount is above your limit." }],
      ["sheet", forms.sheet],
    ] as const;
    const rowsOf = (el: TillSupervisorOverrideDialog) =>
      (
        root(el).querySelector("wt-full-screen-panel") ?? root(el).querySelector("wt-dialog")!
      ).shadowRoot!.querySelector<HTMLElement>(".body")!;

    /** The key rows the bottom edge of the scrolling contents cuts. */
    function cutKeys(el: TillSupervisorOverrideDialog): string[] {
      const edge = rowsOf(el).getBoundingClientRect().bottom;
      return [...pad(el)!.shadowRoot!.querySelectorAll<HTMLElement>("[data-key]")].flatMap(
        (key) => {
          const { top, bottom } = key.getBoundingClientRect();
          return top < edge - 0.5 && bottom > edge + 0.5
            ? [`${key.dataset.key}: ${edge - top} of ${bottom - top}`]
            : [];
        },
      );
    }

    async function refused(
      props: Partial<TillSupervisorOverrideDialog>,
      scrolled: boolean,
      retryAfterSeconds?: number,
    ) {
      const { el } = await mount(props);
      await chooseApprover(el, "sup-1");
      await expect.poll(() => root(el).activeElement).toBe(pad(el));
      await typePin(el, "9876");
      rowsOf(el).scrollTop = scrolled ? rowsOf(el).scrollHeight : 0;
      await userEvent.click(page.getByRole("button", { name: "Authorise" }));
      el.error = {
        code: retryAfterSeconds === undefined ? "authorization.not_permitted" : "pin.throttled",
        personId: "sup-1",
        retryAfterSeconds,
      };
      await el.updateComplete;
      await frames(3);
      return el;
    }

    for (const [width, height] of [
      [844, 390],
      [390, 844],
    ] as const)
      for (const [name, props] of drawings)
        for (const scrolled of [false, true])
          it(`${name}, ${width} x ${height}, ${scrolled ? "scrolled to the end" : "unscrolled"}`, async () => {
            await pageAt(width, height);
            try {
              let el = await refused(props, scrolled);
              const { scrollHeight, clientHeight } = rowsOf(el);
              if (height > width) expect(scrollHeight).toBeLessThanOrEqual(clientHeight);
              else expect(scrollHeight).toBeGreaterThan(clientHeight);
              expect(cutKeys(el)).toEqual([]);
              expect(root(el).activeElement).toBe(pad(el));
              cleanupWidgets();

              el = await refused(props, scrolled, 30);
              expect(cutKeys(el)).toEqual([]);
            } finally {
              await resetPage();
            }
          });

    for (const [name, props] of drawings.filter(([name]) => name !== "sheet"))
      for (const scrolled of [false, true])
        it(`${name}, 844 x 390, ${scrolled ? "scrolled to the end" : "unscrolled"}, shows Who approves whole while the approver waits`, async () => {
          await pageAt(844, 390);
          try {
            const el = await refused(props, scrolled, 30);
            const view = rowsOf(el).getBoundingClientRect();
            const field = whoApproves(el).getBoundingClientRect();
            const at = JSON.stringify({ view, field, scrollTop: rowsOf(el).scrollTop });
            expect(field.top, at).toBeGreaterThanOrEqual(view.top - 0.5);
            expect(field.bottom, at).toBeLessThanOrEqual(view.bottom + 0.5);
            expect(cutKeys(el)).toEqual([]);
          } finally {
            await resetPage();
          }
        });

    it.each(drawings)("%s, when the phone is turned sideways", async (_name, props) => {
      await pageAt(390, 844);
      try {
        const el = await refused(props, false);
        await page.viewport(844, 390);
        await frames(3);
        expect(rowsOf(el).scrollHeight).toBeGreaterThan(rowsOf(el).clientHeight);
        expect(cutKeys(el)).toEqual([]);
      } finally {
        await resetPage();
      }
    });
  });

  it("names the window's main button Authorise, as the sheet and the step do", async () => {
    await chosen("window");
    await expect.element(page.getByRole("button", { name: "Authorise" })).toBeVisible();
    expect(page.getByRole("button", { name: "Authorize" }).elements()).toEqual([]);
  });

  it.each(
    (["window", "sheet", "step"] as const).flatMap((form) =>
      (
        [
          ["Cancel", ".cancel"],
          ["Who approves", "wt-combobox"],
        ] as const
      ).map(([name, selector]) => [name, form, selector] as const),
    ),
  )("leaves focus on %s when a wrong PIN comes back, in the %s", async (_name, form, selector) => {
    const el = await chosen(form);
    await expect.poll(() => root(el).activeElement).toBe(pad(el));
    await userEvent.keyboard("1{Enter}");
    const held = root(el).querySelector<HTMLElement>(selector)!;
    held.focus();
    el.error = { code: "pin.invalid", personId: "sup-1" };
    await shownError(el);
    for (let frame = 0; frame < 3; frame++)
      await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(root(el).activeElement).toBe(held);
  });

  it("shows the pad's focus ring after an approver chosen by keyboard, never after one chosen by tap", async () => {
    const el = await chosen("step");
    const ring = () => pad(el)!.shadowRoot!.querySelector(".pad")!.matches(":focus-visible");
    await expect.poll(() => root(el).activeElement).toBe(pad(el));
    expect(ring()).toBe(false);

    root(el).querySelector<HTMLElement>("wt-combobox")!.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.element(page.getByRole("option", { name: "Administradora" })).toBeVisible();
    await userEvent.keyboard("{End}{Enter}");
    await expect.poll(() => root(el).activeElement).toBe(pad(el));
    expect(ring()).toBe(true);
  });
});
