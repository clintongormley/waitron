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
  const { root, field, confirm } = await mount();
  expect(root.textContent).not.toContain("Sign in again if asked to authorise the reset.");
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
    expect(message?.textContent?.trim()).toBe(
      "This box cannot be reset in its current role or while it is linked to other boxes.",
    );
    expect(confirm.disabled).toBe(false);
  });
});

it.each(["Chrome", "WaitronBox"])("keeps Close hidden when Setup opens on %s", async (agent) => {
  vi.spyOn(Navigator.prototype, "userAgent", "get").mockReturnValue(agent);
  const { el, root, field, confirm, sendsReset } = await mount();
  sendsReset.mockResolvedValue({ setupUrl: "#setup" });
  vi.spyOn(window, "fetch").mockResolvedValue(Response.json({ provisioned: false }));
  await page.elementLocator(field.shadowRoot!.querySelector("input")!).fill("reset");
  const open = vi.fn((event: NavigateEvent) => event.preventDefault());
  navigation.addEventListener("navigate", open, { once: true });
  confirm.click();
  await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
  await el.updateComplete;
  expect(root.querySelector("wt-button")).toBeNull();
});

it.each(["Chrome", "WaitronBox"])("waits through a slow reset on %s", async (agent) => {
  vi.spyOn(Navigator.prototype, "userAgent", "get").mockReturnValue(agent);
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

  const dialog = root.querySelector("wt-dialog")!;
  expect(dialog.dismissible).toBe(false);
  expect(root.querySelector("wt-button")).toBeNull();
  await vi.advanceTimersByTimeAsync(60_000);
  await el.updateComplete;
  expect(statusRead.mock.calls.length).toBeGreaterThan(1);
  expect(statusRead).toHaveBeenLastCalledWith(
    "/setup-api/status",
    expect.objectContaining({ cache: "no-store" }),
  );
  expect(root.querySelector("[role=status]")?.textContent?.trim()).toBe(
    "The box is taking longer than expected.",
  );
  expect(root.querySelector("a")).toBeNull();
  expect(root.querySelector("wt-input")).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
  expect(dialog.dismissible).toBe(agent !== "WaitronBox");
  const close = root.querySelector("wt-button");
  if (agent === "WaitronBox") {
    expect(close).toBeNull();
    return;
  }
  expect(close?.textContent?.trim()).toBe("Close");
  const closed = new Promise((resolve) => el.addEventListener("wt-close", resolve, { once: true }));
  vi.useRealTimers();
  await userEvent.click(close!);
  await closed;
});

it.each([
  { code: "membership.self_reset_unavailable", params: { reason: "unexpected_reason" } },
  { code: "server.internal", status: 500 },
])("shows the general failure for a reset refusal with no known cause ($code)", async (refusal) => {
  const send = vi.fn<DashboardApi["resetThisBox"]>().mockRejectedValue(refusal);
  const { root, field, confirm } = await mount(send);
  await page.elementLocator(field.shadowRoot!.querySelector("input")!).fill("reset");
  await userEvent.click(confirm);
  const message = () => formMessageOf(root.querySelector("wt-form-actions")!);
  await expect
    .poll(async () => (await message())?.textContent?.trim())
    .toBe("Request unsuccessful, please try again.");
  expect(confirm.disabled).toBe(false);
});

it("shows the approved certificate warning and stops on Enter", async () => {
  const { root, field, el } = await mount();
  expect(root.textContent).toContain(
    "The box keeps its certificate. It restarts, ready to be set up again.",
  );
  await page.elementLocator(field.shadowRoot!.querySelector("input")!).fill("reset");
  const closed = vi.fn();
  el.addEventListener("wt-close", closed);
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(closed).toHaveBeenCalledOnce());
});
