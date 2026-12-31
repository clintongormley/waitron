import { LitElement, html } from "lit";
import { LeaveController } from "@waitron/ui";
import "../src/dashboard/rule-profile-window.js";
import { expect, onTestFinished, vi } from "vitest";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, slidIn } from "@waitron/ui/src/test-helpers.js";

export async function show(
  theme: "light" | "dark" = "light",
  wrapper?: HTMLElement,
  profile?: HTMLElementTagNameMap["wt-rule-profile-window"]["profile"],
) {
  const original = currentLocale();
  onTestFinished(() => {
    cleanup();
    setLocale(original);
  });
  setLocale("en");
  const parent = await mountThemed("<div></div>", theme);
  const el = document.createElement("wt-rule-profile-window");
  const request = vi.fn<() => Promise<unknown>>().mockResolvedValue({ id: "new", revision: 1 });
  Object.assign(el, {
    request,
    profile,
    today: "2026-12-30",
    start: {
      ...NEUTRAL_WORK_RULES.profileStart,
      maxDayMinutes: 540,
      maxWeekMinutes: 2400,
      maxExtraWeekMinutes: 0,
      minRestMinutes: 720,
    },
  });
  if (wrapper) parent.append(wrapper);
  (wrapper ?? parent).append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root?.querySelector("wt-modal")?.heading).toBe(profile ? "Edit profile" : "Add profile");
  await slidIn(root.querySelector("wt-modal")!.shadowRoot!.querySelector('[part="dialog"]')!);
  const type = async (field: string, value: string) => {
    const input = root
      .querySelector('[name="' + field + '"]:is(wt-input,wt-number-stepper,wt-price-input)')!
      .shadowRoot!.querySelector("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
  };
  const button = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  const save = async () => {
    button.click();
    await el.updateComplete;
    await el.updateComplete;
    const date = root.querySelectorAll("wt-modal")[1];
    if (date) {
      await date.updateComplete;
      await slidIn(date.shadowRoot!.querySelector('[part="dialog"]')!);
    }
  };
  return { el, root, request, type, save, button };
}

export class ProfileHost extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot
      >${this.leave.render({ heading: "Unsaved changes", message: "Discard changes?", keepLabel: "Keep editing", discardLabel: "Discard" })}`;
  }
}
customElements.define("profile-test-host", ProfileHost);
