import type { PersonLimit } from "../src/person-limits.js";
import { NEUTRAL_WORK_RULES } from "@waitron/country";
import "../src/dashboard/contract-window.js";
import { expect, onTestFinished, vi } from "vitest";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import { mountThemed } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, slidIn } from "@waitron/ui/src/test-helpers.js";
import type { ContractDraft } from "../src/contracts.js";

export const first = {
  id: "first",
  startsOn: "2026-01-01",
  fullTime: true,
  minutesPerWeek: 2400,
  profileId: "floor",
  differences: { minRestMinutes: 600 },
};
export const planned = {
  ...first,
  id: "later",
  startsOn: "2026-02-01",
  minutesPerWeek: 2160,
  differences: { minRestMinutes: 720 },
};
export const original: ContractDraft = {
  id: "one",
  startDate: first.startsOn,
  endDate: null,
  terms: [first],
};
export async function show(
  contracts: ContractDraft[] = [original],
  theme: "light" | "dark" = "light",
  wrapper?: HTMLElement,
  limits: PersonLimit[] = [],
  withPay = false,
  context: Partial<import("../src/dashboard/contract-window.js").ContractData> = {},
) {
  const locale = currentLocale();
  onTestFinished(() => {
    cleanup();
    setLocale(locale);
  });
  setLocale("en");
  const parent = await mountThemed("<div></div>", theme);
  const el = document.createElement("wt-contract-window");
  const request = vi.fn<() => Promise<unknown>>().mockResolvedValue({ revision: 2 });
  const data = {
    countryCode: "ES",
    ...(withPay ? { country: NEUTRAL_WORK_RULES, socialSecurityBasisPoints: 3223 } : {}),
    today: "2026-01-10",
    dayCutover: "05:00",
    person: { personId: "ana", name: "Ana" },
    revision: 1,
    contracts,
    limits,
    profiles: ["Floor", "Kitchen"].map((name, i) => ({
      id: name.toLowerCase(),
      name,
      versions: [
        {
          id: "start",
          startsOn: "0001-01-01",
          figures: {
            ...NEUTRAL_WORK_RULES.profileStart,
            minRestMinutes: i ? 660 : 720,
            maxDayMinutes: 540,
            split: { ...NEUTRAL_WORK_RULES.profileStart.split, allowed: true },
          },
        },
      ],
    })),
  };
  Object.assign(data, context);
  Object.assign(el, { request, data });
  if (wrapper) parent.append(wrapper);
  (wrapper ?? parent).append(el);
  await el.updateComplete;
  const root = el.shadowRoot!;
  expect(root?.querySelector("wt-modal")?.heading).toBe("Contract for Ana");
  const ready = async () =>
    await slidIn(
      [...root.querySelectorAll("wt-modal")].at(-1)!.shadowRoot!.querySelector('[part="dialog"]')!,
    );
  await ready();
  const type = async (name: string, value: string) => {
    const field = [...root.querySelectorAll('[name="' + name + '"]')]
      .at(-1)!
      .shadowRoot!.querySelector("input")!;
    field.value = value;
    field.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
  };
  const press = async (selector: string) => {
    const target = root.querySelector<HTMLElement>(selector)!;
    const modal = target.closest("wt-modal");
    (target.shadowRoot?.querySelector("button") ?? target).click();
    await el.updateComplete;
    if (modal && modal !== root.querySelector("wt-modal") && !modal.open)
      await expect.poll(() => modal.isConnected).toBe(false);
    await el.updateComplete;
  };
  const save = () => press("[data-save]");
  const apply = () => press("[data-apply]");
  const button = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  return { root, el, request, data, type, press, ready, save, apply, button };
}
