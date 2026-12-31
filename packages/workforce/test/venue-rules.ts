import "../src/dashboard/venue-rules-window.js";
import { expect, onTestFinished, vi } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, slidIn } from "@waitron/ui/src/test-helpers.js";

export async function showVenue(
  theme: "light" | "dark" = "light",
  wrapper?: HTMLElement,
  socialSecurityBasisPoints?: number,
) {
  const original = currentLocale();
  onTestFinished(() => {
    cleanup();
    setLocale(original);
  });
  setLocale("en");
  const parent = await mountThemed("<div></div>", theme);
  const el = document.createElement("wt-venue-rules-window");
  const request = vi.fn<() => Promise<unknown>>().mockResolvedValue({ revision: 5 });
  Object.assign(el, {
    request,
    venue: {
      socialSecurityBasisPoints,
      revision: 4,
      break: { minutes: 15, overMinutes: 360, counts: false },
    },
  });
  if (wrapper) parent.append(wrapper);
  (wrapper ?? parent).append(el);
  await el.updateComplete;
  const root = el.shadowRoot;
  expect(root?.querySelector("wt-modal")?.heading).toBe("For the whole venue");
  const modal = root!.querySelector("wt-modal")!;
  await slidIn(modal.shadowRoot!.querySelector('[part="dialog"]')!);
  const number = (field: string) =>
    root!.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
      'wt-number-stepper[name="' + field + '"]',
    )!;
  const type = async (field: string, value: string) => {
    const input = number(field).shadowRoot!.querySelector("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
  };
  const button = root!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  const save = async () => {
    button.click();
    await el.updateComplete;
    await el.updateComplete;
  };
  return { el, request, modal, number, type, button, save };
}
