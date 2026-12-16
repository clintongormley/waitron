import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { formatBusinessDate, formatVenueZone } from "@waitron/dashboard-kit";
import { formatAbsoluteDate } from "@waitron/shared";
import type { WtButton } from "@waitron/ui";
import type { DashboardApi } from "../api/client.js";
import {
  cleanupWidgets,
  mountWidget,
  putBack,
  reattachAfterDetachedUpdate,
} from "../widgets/test-helpers.js";
import { setLocale, t } from "../i18n/t.js";
import { es } from "../i18n/strings.js";
import { VenueZoneRepair } from "./venue-zone-repair.js";

const preview = {
  civilDate: "2026-10-15",
  timeOfDay: "01:30:00",
  businessDay: "2026-10-14",
  dayCutover: "06:00",
};
const withoutPreview = {
  category: "invalid",
  eligible: true,
  clockRevision: 4,
  suggestion: "Europe/Madrid",
  admission: { state: "invalid" },
};
const status = { ...withoutPreview, preview };
const repaired = { repaired: true, clockRevision: 5, admission: "restart_required" };
const valid = {
  ...withoutPreview,
  category: "valid",
  eligible: false,
  clockRevision: 5,
  admission: { state: "restart_required" },
};
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
const q = <T extends HTMLElement = HTMLElement>(el: VenueZoneRepair, selector: string) =>
  el.shadowRoot!.querySelector<T>(selector)!;
const confirmButton = (el: VenueZoneRepair) => q<WtButton>(el, "[data-test=confirm]");
const refusal = (el: VenueZoneRepair) => q(el, "wt-form-actions").getAttribute("error");
const failedPanel = (el: VenueZoneRepair) =>
  q(el, "[data-first-read-failed][data-stage=failed] [role=alert]")?.textContent?.trim();
const facts = (el: VenueZoneRepair) => {
  const list = q(el, "dl.settings-rows");
  const values = [...list.querySelectorAll("dd")];
  return [...list.querySelectorAll("dt")].map((label, index) => [
    label.textContent!.trim(),
    values[index]!.textContent!.trim(),
  ]);
};
async function mount(
  overrides: Record<string, unknown> = {},
  props: Partial<VenueZoneRepair> = {},
) {
  const api = {
    getVenueZoneRepair: vi.fn().mockResolvedValue(status),
    confirmVenueZone: vi.fn().mockResolvedValue(repaired),
    ...overrides,
  } as unknown as DashboardApi;
  const { el } = await mountWidget<VenueZoneRepair>("dashboard-venue-zone-repair", {
    api,
    canConfigure: true,
    admission: { state: "invalid" },
    ...props,
  });
  return { el, api };
}
async function ready(overrides: Record<string, unknown> = {}) {
  const mounted = await mount(overrides);
  await expect.poll(() => confirmButton(mounted.el)).not.toBeNull();
  return mounted;
}
const confirm = (el: VenueZoneRepair) => userEvent.click(confirmButton(el));
const settle = async (el: VenueZoneRepair) => {
  await new Promise((r) => setTimeout(r, 0));
  await el.updateComplete;
};
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  setLocale("es-ES");
  vi.restoreAllMocks();
});

describe("what the page shows", () => {
  it("states the one zone, its local time and one button", async () => {
    const { el, api } = await ready();
    expect(facts(el)).toEqual([
      ["Time zone", "Central European Time"],
      ["Local date and time", "15 Oct 2026 01:30"],
      ["Business day", "Wed 14 Oct"],
      ["Business day starts at", "06:00"],
    ]);
    expect(confirmButton(el).textContent!.trim()).toBe("Confirm time zone");
    expect(confirmButton(el).variant).toBe("primary");
    expect(confirmButton(el).disabled).toBe(false);
    expect(q(el, "wt-form-actions").querySelectorAll("wt-button")).toHaveLength(1);
    expect(q(el, "wt-combobox, wt-switch, [name]")).toBeNull();
    expect(vi.mocked(api.getVenueZoneRepair).mock.calls).toEqual([[]]);
    expect(api.confirmVenueZone).not.toHaveBeenCalled();
  });

  it("draws the facts and the button in one card, between the explanation and the guide link", async () => {
    const { el } = await ready();
    expect(el.shadowRoot!.textContent).toContain(
      "The venue’s saved time zone is missing or invalid. Trading is stopped until the time zone is confirmed.",
    );
    const card = q(el, ".settings-card");
    const box = card.getBoundingClientRect();
    expect(card.contains(q(el, "dl.settings-rows"))).toBe(true);
    expect(card.querySelector("h1, h2, h3")).toBeNull();
    expect(q(el, "h1 ~ p").getBoundingClientRect().bottom).toBeLessThanOrEqual(box.top);
    expect(q(el, "a").getBoundingClientRect().top).toBeGreaterThanOrEqual(box.bottom);
    const actions = q(el, "wt-form-actions");
    expect(card.contains(actions)).toBe(true);
    const style = getComputedStyle(card);
    expect(Math.round(confirmButton(el).getBoundingClientRect().right)).toBe(
      Math.round(
        box.right - parseFloat(style.paddingInlineEnd) - parseFloat(style.borderInlineEndWidth),
      ),
    );
    expect(style.backgroundColor).not.toBe(getComputedStyle(el.parentElement!).backgroundColor);
    expect(getComputedStyle(actions).backgroundColor).toBe(style.backgroundColor);
  });

  it("states the same facts in Spanish", async () => {
    const locale = "es-ES";
    setLocale(locale);
    const { el } = await ready();
    expect(facts(el)).toEqual([
      [es["zone_repair.zone"], formatVenueZone("Europe/Madrid", locale)],
      [es["zone_repair.local_time"], `${formatAbsoluteDate("2026-10-15", locale)} 01:30`],
      [es["venue_settings.card.business_day"], formatBusinessDate("2026-10-14", locale)],
      [es["venue_details.dayCutover"], "06:00"],
    ]);
    expect(confirmButton(el).textContent!.trim()).toBe(es["zone_repair.confirm"]);
  });

  it.each([
    ["no preview", withoutPreview],
    ["no zone to confirm", { ...withoutPreview, suggestion: null }],
    ["a preview but no zone", { ...status, suggestion: null }],
  ])("offers Try again and no Confirm when the read carries %s", async (_case, answer) => {
    const read = vi.fn().mockResolvedValueOnce(answer).mockResolvedValue(status);
    const { el } = await mount({ getVenueZoneRepair: read });
    await expect.poll(() => failedPanel(el)).toBe("The local date and time could not be loaded.");
    expect(confirmButton(el)).toBeNull();
    expect(q(el, ".settings-card")).toBeNull();
    await userEvent.click(q(el, "[data-first-read-retry]"));
    await expect.poll(() => confirmButton(el)).not.toBeNull();
    expect(q(el, "[data-first-read-failed]")).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("shows only the failed read when Try again cannot reach the box", async () => {
    const { el } = await mount({
      getVenueZoneRepair: vi
        .fn()
        .mockResolvedValueOnce(withoutPreview)
        .mockRejectedValue({ code: "connection.failed" }),
    });
    await expect.poll(() => failedPanel(el)).toBe("The local date and time could not be loaded.");
    await userEvent.click(q(el, "[data-first-read-retry]"));
    await expect.poll(() => q(el, "[data-stage=unreachable]")).not.toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[data-first-read-failed]")).toHaveLength(1);
    expect(confirmButton(el)).toBeNull();
  });

  it("retries a lost initial status read from the shared connection panel", async () => {
    const getVenueZoneRepair = vi
      .fn()
      .mockRejectedValueOnce({ code: "connection.timed_out" })
      .mockResolvedValue(status);
    const { el } = await mount({ getVenueZoneRepair });
    const panel = () => q(el, "[data-first-read-failed][data-stage=unreachable]");
    await expect
      .poll(() => panel()?.querySelector('[role="alert"]')?.textContent?.trim())
      .toBe("Can't reach the box.");
    await userEvent.click(panel().querySelector<WtButton>("[data-first-read-retry]")!);
    await expect.poll(() => confirmButton(el)).not.toBeNull();
    expect(panel()).toBeNull();
    expect(getVenueZoneRepair).toHaveBeenCalledTimes(2);
  });

  it("shows no missing-zone claim while admission is unchecked", async () => {
    const { el } = await ready();
    el.admission = { state: "unchecked" };
    await el.updateComplete;
    expect(el.shadowRoot!.textContent).not.toContain(t("zone_repair.explanation"));
    expect(el.shadowRoot!.textContent).toContain(t("venue.time_zone_wait"));
    expect(confirmButton(el)).toBeNull();
  });
});

describe("confirming", () => {
  it("sends the zone, revision and confirmation once however often it is pressed", async () => {
    const pending = deferred<typeof repaired>();
    const { el, api } = await ready({ confirmVenueZone: vi.fn(() => pending.promise) });
    await confirm(el);
    expect(confirmButton(el).disabled).toBe(true);
    confirmButton(el).dispatchEvent(new MouseEvent("click"));
    expect(api.confirmVenueZone).toHaveBeenCalledExactlyOnceWith({
      timeZone: "Europe/Madrid",
      expectedClockRevision: 4,
      confirmed: true,
    });
    pending.resolve(repaired);
    await expect.poll(() => q(el, "[data-test=restart]")).not.toBeNull();
    expect(confirmButton(el)).toBeNull();
    expect(q(el, "dl")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain(t("zone_repair.explanation"));
  });

  it("confirms from the keyboard", async () => {
    const { el, api } = await ready();
    confirmButton(el).shadowRoot!.querySelector<HTMLButtonElement>("button")!.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => api.confirmVenueZone).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      "venue.time_zone_conversion_failed",
      "The local time for this time zone could not be worked out.",
    ],
    ["venue.time_zone_invalid", "That time zone is not valid for this venue."],
    ["server.unheard_of", "Request unsuccessful, please try again."],
  ])("shows why the box refused with %s, and can be pressed again", async (code, text) => {
    const write = vi
      .fn()
      .mockRejectedValueOnce({ code, params: { field: "timeZone" }, status: 409 })
      .mockResolvedValue(repaired);
    const { el } = await ready({ confirmVenueZone: write });
    await confirm(el);
    await expect.poll(() => refusal(el)).toBe(text);
    expect(confirmButton(el).disabled).toBe(false);
    await confirm(el);
    await expect.poll(() => q(el, "[data-test=restart]")).not.toBeNull();
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("reads status after a lost reply and never offers a second confirmation for a valid saved zone", async () => {
    const read = vi.fn().mockResolvedValueOnce(status).mockResolvedValue(valid);
    const { el, api } = await ready({
      getVenueZoneRepair: read,
      confirmVenueZone: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    await confirm(el);
    await expect.poll(() => q(el, "[data-test=restart]")).not.toBeNull();
    expect(api.confirmVenueZone).toHaveBeenCalledTimes(1);
    expect(confirmButton(el)).toBeNull();
  });

  it("requires a successful status read after an ambiguous reply before confirming again", async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(status)
      .mockRejectedValueOnce({ code: "connection.failed" })
      .mockResolvedValue(status);
    const { el, api } = await ready({
      getVenueZoneRepair: read,
      confirmVenueZone: vi.fn().mockRejectedValue({ code: "connection.timed_out" }),
    });
    await confirm(el);
    await expect.poll(() => q(el, "[data-test=load-error]")).not.toBeNull();
    expect(confirmButton(el).disabled).toBe(true);
    confirmButton(el).dispatchEvent(new MouseEvent("click"));
    await userEvent.click(q(el, "[data-test=load-error] [data-first-read-retry]"));
    await expect.poll(() => confirmButton(el)?.disabled).toBe(false);
    expect(api.confirmVenueZone).toHaveBeenCalledTimes(1);
  });

  it("reports a failed refresh after saving as a load failure and offers no second Confirm", async () => {
    const read = vi
      .fn()
      .mockResolvedValueOnce(status)
      .mockRejectedValue({ code: "connection.failed" });
    const { el, api } = await ready({ getVenueZoneRepair: read });
    await confirm(el);
    await expect.poll(() => q(el, "[data-test=load-error]")).not.toBeNull();
    expect(q(el, "[data-test=restart]")).not.toBeNull();
    expect(confirmButton(el)).toBeNull();
    expect(api.confirmVenueZone).toHaveBeenCalledTimes(1);
  });

  it("re-reads a stale revision, shows its facts and sends the new revision on the next press", async () => {
    const reread = deferred<object>();
    const read = vi
      .fn()
      .mockResolvedValueOnce(status)
      .mockImplementationOnce(() => reread.promise)
      .mockResolvedValue(valid);
    const write = vi
      .fn()
      .mockRejectedValueOnce({ code: "venue.business_day_changed", status: 409 })
      .mockResolvedValue(repaired);
    const { el } = await ready({ getVenueZoneRepair: read, confirmVenueZone: write });
    await confirm(el);
    await expect.poll(() => read.mock.calls.length).toBe(2);
    expect(confirmButton(el).disabled).toBe(true);
    confirmButton(el).dispatchEvent(new MouseEvent("click"));
    expect(write).toHaveBeenCalledTimes(1);
    reread.resolve({
      ...status,
      clockRevision: 6,
      preview: { ...preview, businessDay: "2026-10-15", dayCutover: "01:00" },
    });
    await expect.poll(() => confirmButton(el).disabled).toBe(false);
    expect(facts(el).slice(2)).toEqual([
      ["Business day", "Thu 15 Oct"],
      ["Business day starts at", "01:00"],
    ]);
    await confirm(el);
    await expect.poll(() => write.mock.calls.length).toBe(2);
    expect(write.mock.calls[1]).toEqual([
      { timeZone: "Europe/Madrid", expectedClockRevision: 6, confirmed: true },
    ]);
  });

  it("resolves a lost confirmation after normal boot removes the repair-only route", async () => {
    const me = vi.fn().mockResolvedValue({ tradingAdmission: { state: "ready" } });
    const { el, api } = await ready({
      getVenueZoneRepair: vi
        .fn()
        .mockResolvedValueOnce(status)
        .mockRejectedValue({ code: "server.internal", status: 404 }),
      getMe: me,
      confirmVenueZone: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    await confirm(el);
    await expect
      .poll(() => q(el, "[data-test=restart]")?.textContent?.trim())
      .toBe(t("zone_repair.ready"));
    expect(me).toHaveBeenCalledTimes(1);
    expect(api.confirmVenueZone).toHaveBeenCalledTimes(1);
    expect(confirmButton(el)).toBeNull();
  });

  it("does not treat a missing repair route as a saved zone when admission is still closed", async () => {
    const { el } = await ready({
      getVenueZoneRepair: vi
        .fn()
        .mockResolvedValueOnce(status)
        .mockRejectedValue({ code: "server.internal", status: 404 }),
      getMe: vi.fn().mockResolvedValue({ tradingAdmission: { state: "invalid" } }),
      confirmVenueZone: vi.fn().mockRejectedValue({ code: "connection.failed" }),
    });
    await confirm(el);
    await expect.poll(() => q(el, "[data-test=load-error]")).not.toBeNull();
    expect(q(el, "[data-test=restart]")).toBeNull();
    expect(confirmButton(el).disabled).toBe(true);
  });
});

describe("leaving and returning", () => {
  it("drops late manager context after permission is revoked", async () => {
    const old = deferred<object>();
    const read = vi.fn(() => old.promise);
    const { el } = await mount({ getVenueZoneRepair: read });
    await expect.poll(() => read.mock.calls.length).toBe(1);
    el.canConfigure = false;
    await el.updateComplete;
    old.resolve(status);
    await settle(el);
    expect(q(el, "dl")).toBeNull();
    expect(confirmButton(el)).toBeNull();
    expect(el.shadowRoot!.textContent).toContain(t("zone_repair.explanation"));
  });

  it("starts a new session without the previous attempt's refusal", async () => {
    const { el, api } = await ready({
      confirmVenueZone: vi
        .fn()
        .mockRejectedValue({ code: "venue.time_zone_conversion_failed", status: 409 }),
    });
    await confirm(el);
    await expect.poll(() => refusal(el)).toBe(t("zone_repair.conversion_failed"));
    el.sessionKey = "another";
    await el.updateComplete;
    await expect.poll(() => confirmButton(el)).not.toBeNull();
    expect(refusal(el)).toBe("");
    expect(api.getVenueZoneRepair).toHaveBeenCalledTimes(2);
  });

  it.each(["at once", "after a detached update"] as const)(
    "reads again when taken out and put back %s during its first read",
    async (how) => {
      const lost = deferred<object>();
      const second = deferred<object>();
      const read = vi
        .fn()
        .mockImplementationOnce(() => lost.promise)
        .mockImplementationOnce(() => second.promise);
      const { el } = await mount({ getVenueZoneRepair: read });
      expect(read).toHaveBeenCalledTimes(1);
      await putBack(el, how);
      await settle(el);
      expect(q(el, "[data-test=retry-status]")).toBeNull();
      second.resolve(status);
      await expect.poll(() => confirmButton(el)?.disabled).toBe(false);
      lost.resolve({ ...status, clockRevision: 1, preview: { ...preview, dayCutover: "01:00" } });
      await settle(el);
      expect(facts(el)).toContainEqual(["Business day starts at", "06:00"]);
      expect(read).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    ["without permission", { canConfigure: false }],
    ["before the box has checked its zone", { admission: { state: "unchecked" } }],
    ["once a restart is due", { admission: { state: "restart_required" } }],
  ] as const)("reads nothing when put back %s", async (_case, props) => {
    const { el, api } = await mount({}, props);
    await reattachAfterDetachedUpdate(el);
    await settle(el);
    expect(api.getVenueZoneRepair).not.toHaveBeenCalled();
  });

  it("offers Check status on return and ignores the reply to the press made before leaving", async () => {
    const pending = deferred<typeof repaired>();
    const check = deferred<object>();
    const read = vi
      .fn()
      .mockResolvedValueOnce(status)
      .mockImplementationOnce(() => check.promise);
    const { el, api } = await ready({
      getVenueZoneRepair: read,
      confirmVenueZone: vi.fn(() => pending.promise),
    });
    await confirm(el);
    await reattachAfterDetachedUpdate(el);
    expect(q(el, "[data-test=retry-status]").textContent!.trim()).toBe("Check status");
    expect(confirmButton(el).disabled).toBe(true);
    pending.resolve(repaired);
    await settle(el);
    expect(q(el, "[data-test=restart]")).toBeNull();
    check.resolve(status);
    await expect.poll(() => confirmButton(el).disabled).toBe(false);
    expect(q(el, "[data-test=retry-status]")).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
    expect(api.confirmVenueZone).toHaveBeenCalledTimes(1);
  });
});
