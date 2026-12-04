import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { formMessageOf } from "@waitron/ui/src/test-helpers.js";
import type { DashboardApi } from "../api/client.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { ResetThisBoxDialog } from "./reset-this-box-dialog.js";
import "./reset-this-box-dialog.js";

const locale = currentLocale();
beforeEach(() => setLocale("en-GB"));
afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
  vi.restoreAllMocks();
  setLocale(locale);
});

async function mount(sendsReset = vi.fn<DashboardApi["resetThisBox"]>()) {
  const { el } = await mountWidget<ResetThisBoxDialog>("dashboard-reset-this-box-dialog", {
    api: { resetThisBox: sendsReset },
  });
  const root = el.shadowRoot!;
  const dialog = root.querySelector("wt-dialog")!;
  const field = root.querySelector("wt-input")!;
  const confirm = root.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button:not([slot])")!;
  await expect.poll(() => dialog.shadowRoot!.querySelector(":modal")).not.toBeNull();
  return { el, root, field, confirm, sendsReset };
}

it("keeps Reset disabled while the word differs and allows the exact word", async () => {
  const { field, confirm } = await mount();
  const input = page.elementLocator(field.shadowRoot!.querySelector("input")!);
  await input.fill("Reset");
  expect(confirm.disabled).toBe(true);
  await input.fill("reset");
  expect(confirm.disabled).toBe(false);
});

it("stops after typing without requesting a reset", async () => {
  const { el, root, field, sendsReset } = await mount();
  await page.elementLocator(field.shadowRoot!.querySelector("input")!).fill("reset");
  const closed = new Promise((resolve) => el.addEventListener("wt-close", resolve, { once: true }));
  await userEvent.click(root.querySelector('wt-button[slot="cancel"]')!);
  await closed;
  expect(sendsReset).not.toHaveBeenCalled();
});

it("leaves a refused reset in the dialog with the reason and lets the operator try again", async () => {
  const send = vi.fn<DashboardApi["resetThisBox"]>().mockRejectedValue({
    code: "membership.self_reset_unavailable",
    params: { reason: "remove_other_boxes" },
  });
  const { root, field, confirm } = await mount(send);
  await page.elementLocator(field.shadowRoot!.querySelector("input")!).fill("reset");
  await userEvent.click(confirm);
  await vi.waitFor(async () => {
    const message = await formMessageOf(root.querySelector("wt-form-actions")!);
    expect(message?.textContent).toContain("Remove the other boxes");
    expect(confirm.disabled).toBe(false);
  });
});

it("offers a manual setup link when the restarted box still has not opened setup", async () => {
  const setupUrl = "/setup";
  const send = vi.fn<DashboardApi["resetThisBox"]>().mockResolvedValue({ setupUrl });
  const { el, root, field, confirm } = await mount(send);
  await page.elementLocator(field.shadowRoot!.querySelector("input")!).fill("reset");
  const statusRead = vi
    .spyOn(window, "fetch")
    .mockRejectedValue(new TypeError("Box is restarting"))
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  confirm.click();
  await vi.advanceTimersByTimeAsync(0);
  expect(root.querySelector("[role=status]")?.textContent).toContain("restarting");
  expect(root.querySelector("a")).toBeNull();

  await vi.advanceTimersByTimeAsync(60_000);
  await el.updateComplete;
  expect(statusRead.mock.calls.length).toBeGreaterThan(1);
  expect(statusRead).toHaveBeenLastCalledWith(
    "/setup-api/status",
    expect.objectContaining({ cache: "no-store" }),
  );
  expect(root.querySelector("a")?.getAttribute("href")).toBe(setupUrl);
  expect(root.querySelector("wt-input")).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
});

it.each(["membership.self_reset_unavailable", "membership.self_reset_failed"])(
  "shows the retry message for a refused reset with code %s",
  async (code) => {
    const send = vi.fn<DashboardApi["resetThisBox"]>().mockRejectedValue({ code });
    const { root, field, confirm } = await mount(send);
    await page.elementLocator(field.shadowRoot!.querySelector("input")!).fill("reset");
    await userEvent.click(confirm);
    const message = () => formMessageOf(root.querySelector("wt-form-actions")!);
    await expect
      .poll(async () => (await message())?.textContent)
      .toContain("The box couldn’t start the reset. Try again.");
    expect(confirm.disabled).toBe(false);
  },
);

it("opens Setup when the restarting box reports that it is ready", async () => {
  const setupUrl = "#setup-is-ready";
  const originalUrl = location.href;
  const send = vi.fn<DashboardApi["resetThisBox"]>().mockResolvedValue({ setupUrl });
  const { field, confirm } = await mount(send);
  await page.elementLocator(field.shadowRoot!.querySelector("input")!).fill("reset");
  const statusRead = vi
    .spyOn(window, "fetch")
    .mockResolvedValue(Response.json({ provisioned: false }));
  try {
    await userEvent.click(confirm);
    await expect.poll(() => location.hash).toBe(setupUrl);
    expect(statusRead).toHaveBeenCalledTimes(1);
  } finally {
    history.replaceState(history.state, "", originalUrl);
  }
});
