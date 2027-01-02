import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { chooseOption, formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { WtCombobox } from "@waitron/ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { codeMessage } from "../i18n/codes.js";
import "./profile-dialog.js";
import type { TillProfileDialog } from "./profile-dialog.js";

afterEach(cleanupWidgets);
beforeEach(() => setLocale("en"));

const COUNTER = { id: "pr-counter", name: "Counter till" };
const BAR = { id: "pr-bar", name: "Bar till" };

async function mountDialog(props: Partial<TillProfileDialog> = {}): Promise<TillProfileDialog> {
  const { el } = await mountWidget<TillProfileDialog>("till-profile-dialog", {
    open: true,
    profiles: [COUNTER, BAR],
    activeProfileId: COUNTER.id,
    ...props,
  });
  return el;
}

const picker = (el: TillProfileDialog) =>
  el.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="profileId"]')!;
const button = (el: TillProfileDialog, test: string) =>
  el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean; loading: boolean }>(
    `[data-test=${test}]`,
  )!;
const refusal = (el: TillProfileDialog) =>
  formMessageOf(el.shadowRoot!.querySelector("wt-form-actions")!);
const bottom = async (el: TillProfileDialog) => (await refusal(el))?.textContent?.trim() ?? "";

async function viewport(width: number, height: number) {
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(414, 896));
}

function expectInsideWindow(el: TillProfileDialog, node: Element) {
  const panel = el.shadowRoot!.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
  const windowBox = panel.getBoundingClientRect();
  const box = node.getBoundingClientRect();
  expect(box.top).toBeGreaterThanOrEqual(windowBox.top);
  expect(box.bottom).toBeLessThanOrEqual(windowBox.bottom);
  expect(box.left).toBeGreaterThanOrEqual(windowBox.left);
  expect(box.right).toBeLessThanOrEqual(windowBox.right);
}

async function expectRefusalBetweenPickerAndActions(el: TillProfileDialog, text: string) {
  const line = (await refusal(el))!;
  expect(line.textContent?.trim()).toBe(text);
  expect(line.checkVisibility()).toBe(true);
  const box = line.getBoundingClientRect();
  expect(box.top, "refusal starts below the picker").toBeGreaterThanOrEqual(
    picker(el).getBoundingClientRect().bottom,
  );
  expect(box.bottom).toBeLessThanOrEqual(button(el, "profile-cancel").getBoundingClientRect().top);
  expect(box.bottom).toBeLessThanOrEqual(button(el, "profile-switch").getBoundingClientRect().top);
  expectInsideWindow(el, line);
  expect(
    page.getByRole("button", { name: t("refusal.close_message"), exact: true }).query(),
  ).toBeNull();
}

function switches(el: TillProfileDialog): string[] {
  const seen: string[] = [];
  el.addEventListener("profile-switch", (event) =>
    seen.push((event as CustomEvent<{ profileId: string }>).detail.profileId),
  );
  return seen;
}

describe("till-profile-dialog", () => {
  it("keeps a renamed profile but drops a removed pick on refresh", async () => {
    const el = await mountDialog();
    await chooseOption(picker(el), BAR.id);
    el.profiles = [COUNTER, { ...BAR, name: "Terrace" }];
    await el.updateComplete;
    expect(picker(el).value).toBe(BAR.id);
    el.profiles = [COUNTER];
    await el.updateComplete;
    expect(picker(el).value).toBe(COUNTER.id);
    expect(button(el, "profile-switch").disabled).toBe(true);
  });

  it("offers the approved profiles with the active one chosen, and reports the one switched to", async () => {
    const el = await mountDialog();
    const seen = switches(el);
    expect(picker(el).label).toBe(t("profile.label"));
    expect(picker(el).options.map((o) => [o.value, o.label])).toEqual([
      ["pr-counter", "Counter till"],
      ["pr-bar", "Bar till"],
    ]);
    expect(picker(el).value).toBe("pr-counter");
    await chooseOption(picker(el), "pr-bar");
    await el.updateComplete;
    expect(seen).toEqual([]);
    button(el, "profile-switch").click();
    expect(seen).toEqual(["pr-bar"]);
  });

  it("Cancel closes without switching", async () => {
    const el = await mountDialog();
    const seen = switches(el);
    let closed = 0;
    el.addEventListener("close", () => closed++);
    button(el, "profile-cancel").click();
    expect(closed).toBe(1);
    expect(seen).toEqual([]);
  });

  it.each(["device_profile.not_admitted", "device_profile.not_approved"])(
    "a %s refusal shows under the profile, and choosing another clears it",
    async (code) => {
      const el = await mountDialog();
      await chooseOption(picker(el), "pr-bar");
      el.notice = { code };
      await el.updateComplete;
      expect(picker(el).error).toBe(codeMessage(code));
      expect(await bottom(el)).toBe("");
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(picker(el)));
      expect(button(el, "profile-switch").disabled).toBe(false);
      await chooseOption(picker(el), "pr-counter");
      await el.updateComplete;
      expect(picker(el).error).toBe("");
    },
  );

  it("a refusal naming no field is said at the bottom", async () => {
    const el = await mountDialog({ notice: { code: "device.payment_in_progress" } });
    expect(picker(el).error).toBe("");
    expect(await bottom(el)).toBe(
      "The profile cannot be switched while a card payment on this device is in progress.",
    );
    expect(codeMessage("device.payment_in_progress")).not.toBe(codeMessage("nope.unknown"));
  });

  it("a failed switch is no longer said once another profile is chosen", async () => {
    const el = await mountDialog();
    await chooseOption(picker(el), "pr-bar");
    el.notice = { code: "server.internal" };
    await el.updateComplete;
    expect(await bottom(el)).toBe(codeMessage("server.internal"));
    await chooseOption(picker(el), "pr-counter");
    await el.updateComplete;
    expect(await bottom(el)).toBe("");
  });

  it.each([
    [{ code: "device.payment_in_progress" }, t("profile.payment_recovery")],
    ["order_open", t("profile.order_open")],
    ["draft_unsaved", t("profile.draft_unsaved")],
    ["draft_replaced", t("profile.draft_replaced")],
  ] as const)(
    "what still holds whichever profile is chosen stays said: %j",
    async (notice, words) => {
      const el = await mountDialog();
      await chooseOption(picker(el), "pr-bar");
      el.notice = notice;
      await el.updateComplete;
      expect(await bottom(el)).toBe(words);
      await chooseOption(picker(el), "pr-counter");
      await el.updateComplete;
      expect(await bottom(el)).toBe(words);
    },
  );

  it("an unsaved order change is said at the bottom", async () => {
    const el = await mountDialog({ notice: "draft_unsaved" });
    expect(await bottom(el)).toBe(t("profile.draft_unsaved"));
  });

  it("a refused order change, replaced by the saved order, is said at the bottom", async () => {
    const el = await mountDialog({ notice: "draft_replaced" });
    expect(await bottom(el)).toBe(t("profile.draft_replaced"));
  });

  it("shows the switch as busy while it is out", async () => {
    const el = await mountDialog({ busy: true });
    expect(button(el, "profile-switch").loading).toBe(true);
    expect(button(el, "profile-cancel").disabled).toBe(true);
    expect(el.shadowRoot!.querySelector("wt-dialog")!.dismissible).toBe(false);
  });

  it("draws nothing while closed", async () => {
    const el = await mountDialog({ open: false });
    expect(el.shadowRoot!.querySelector("wt-dialog")).toBeNull();
  });
});

describe.each(["en", "es"])("profile refusals in %s", (locale) => {
  it.each([
    [390, 844],
    [1024, 768],
    [1440, 900],
  ])("at %i×%i keeps the open-order refusal below the usable picker", async (width, height) => {
    await viewport(width, height);
    setLocale(locale);
    onTestFinished(() => setLocale("en"));
    const el = await mountDialog({ notice: "order_open" });
    await expectRefusalBetweenPickerAndActions(el, t("profile.order_open"));

    await page.getByRole("combobox", { name: t("profile.label") }).click();
    await expect.element(page.getByRole("option", { name: BAR.name })).toBeVisible();
  });
});

it.each([
  [390, 844],
  [844, 390],
  [740, 360],
  [1024, 768],
])("at %i×%i keeps the in-progress card refusal clear of Cancel", async (width, height) => {
  await viewport(width, height);
  const el = await mountDialog({ notice: { code: "device.payment_in_progress" } });
  await expectRefusalBetweenPickerAndActions(el, t("profile.payment_recovery"));
  const closed = vi.fn();
  el.addEventListener("close", closed);
  await page.getByRole("button", { name: t("action.cancel") }).click();
  expect(closed).toHaveBeenCalledOnce();
});

it.each(["en", "es"])(
  "unfinished card says why the profile stays, with no link, in %s",
  async (locale) => {
    setLocale(locale);
    try {
      const el = await mountDialog({ notice: { code: "device.payment_in_progress" } });
      expect(el.shadowRoot!.querySelector("a")).toBeNull();
      expect(await bottom(el)).toBe(t("profile.payment_recovery"));
      expect(picker(el).error).toBe("");
      const seen = switches(el);
      let closed = 0;
      el.addEventListener("close", () => closed++);
      button(el, "profile-cancel").click();
      expect(closed).toBe(1);
      expect(seen).toEqual([]);
    } finally {
      setLocale("en");
    }
  },
);
