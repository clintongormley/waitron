import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "../widgets/test-helpers.js";
import "./till-enrol-screen.js";
import type { TillEnrolScreen } from "./till-enrol-screen.js";
import type { TillApi } from "../api/client.js";
import type { ReadOptions } from "../api/till-request.js";
import { EMPTY_REQUIRED } from "@waitron/ui";

type JoinVerbs = "join" | "joinStatus" | "pairingWindow" | "getLocales" | "getDeviceIdentity";
function stubApi(overrides: Partial<Record<JoinVerbs, unknown>> = {}): TillApi {
  return {
    join: vi.fn().mockResolvedValue({ joinId: "jr-1", verificationNumber: "47" }),
    joinStatus: vi.fn().mockResolvedValue({ status: "pending" }),
    pairingWindow: vi.fn().mockResolvedValue({ open: false }),
    getLocales: vi.fn().mockResolvedValue({ locales: [] }),
    ...overrides,
  } as unknown as TillApi;
}

async function flush(el: TillEnrolScreen): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
}

async function knock(el: TillEnrolScreen): Promise<void> {
  const input = el.shadowRoot!.querySelector<HTMLElement & { value: string }>("[data-name]")!;
  input.value = "Front counter";
  input.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "Front counter" },
      bubbles: true,
      composed: true,
    }),
  );
  await el.updateComplete;
  el.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
  await flush(el);
}

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("till-enrol-screen a11y (%s theme)", (theme) => {
  it("has no violations on the name phase (labelled field + Ask to pair)", async () => {
    const { el, host } = await mountWidget<TillEnrolScreen>(
      "till-enrol-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await expectNoA11yViolations(host);
  });

  it("has no violations on the waiting phase (the announced number)", async () => {
    const { el, host } = await mountWidget<TillEnrolScreen>(
      "till-enrol-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    await knock(el);
    expect(el.shadowRoot!.querySelector("[data-number]")).not.toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("h1"));
    await expectNoA11yViolations(host);
  });

  it("focuses the ended heading and Start over keeps the name", async () => {
    const { el, host } = await mountWidget<TillEnrolScreen>(
      "till-enrol-screen",
      {
        api: stubApi({ joinStatus: async () => ({ status: "not_approved" }) }),
      },
      theme,
    );
    await knock(el);
    const root = el.shadowRoot!;
    await expect
      .poll(() => root.activeElement?.textContent?.trim(), { timeout: 4_000 })
      .toBe("This request has ended");
    await expectNoA11yViolations(host);
    root.querySelector<HTMLElement>("[data-start-over]")!.click();
    await flush(el);
    expect(root.querySelector("wt-input")?.value).toBe("Front counter");
  });

  it("has no violations while waiting for the dashboard", async () => {
    const { el, host } = await mountWidget<TillEnrolScreen>(
      "till-enrol-screen",
      { api: stubApi({ join: vi.fn().mockRejectedValue({ code: "device.pairing_closed" }) }) },
      theme,
    );
    await flush(el);
    await knock(el);
    expect(el.shadowRoot!.querySelector("[data-start-over]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector('[role="status"]')?.textContent).toContain(
      "Waiting for the dashboard",
    );
    const ring = el.shadowRoot!.querySelector("wt-spinner")!.shadowRoot!.querySelector(".ring")!;
    expect(getComputedStyle(ring).borderRightColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(ring).borderTopColor).not.toBe(getComputedStyle(ring).borderRightColor);
    await expectNoA11yViolations(host);
  });

  it.each(["saved", "timed-out"])("focuses the confirmation with %s details", async (details) => {
    const identity = { deviceId: "jr-1", name: "Patio", formFactor: "pos", kitchenScreens: [] };
    const { el, host } = await mountWidget<TillEnrolScreen>(
      "till-enrol-screen",
      {
        venueDisplayName: "Harbour Cafe",
        api: stubApi({
          joinStatus: async () => ({ status: "approved" }),
          getDeviceIdentity: ({ signal }: ReadOptions) => {
            if (details === "saved") return Promise.resolve(identity);
            return new Promise((_, reject) => {
              signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
            });
          },
        }),
      },
      theme,
    );
    await knock(el);
    await expect
      .poll(() => el.shadowRoot!.querySelector("h1")?.textContent?.trim(), { timeout: 4_000 })
      .toBe(details === "saved" ? "Patio is paired" : "Front counter is paired");
    expect(el.shadowRoot!.activeElement?.id).toBe("paired-heading");
    expect(getComputedStyle(el.shadowRoot!.querySelector("#paired-venue")!).fontSize).toBe("16px");
    expect(el.shadowRoot!.querySelector('[role="status"]')?.textContent?.trim()).toBe(
      details === "saved" ? "Opening log in…" : "Opening…",
    );
    await expectNoA11yViolations(host);
  });

  it("has no violations with an empty name refused", async () => {
    const { el, host } = await mountWidget<TillEnrolScreen>(
      "till-enrol-screen",
      { api: stubApi() },
      theme,
    );
    await flush(el);
    el.shadowRoot!.querySelector<HTMLElement>("[data-submit]")!.click();
    await flush(el);
    expect(el.shadowRoot!.querySelector("wt-input")?.error).toBe(EMPTY_REQUIRED);
    expect(el.shadowRoot!.querySelector("[role=alert]")).toBeNull();
    await expectNoA11yViolations(host);
  });
});
