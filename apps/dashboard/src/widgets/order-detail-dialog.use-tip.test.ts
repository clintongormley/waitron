import { LiveData, type DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import type { DashboardApi } from "../api/client.js";
import type { OrderDetailDialog } from "./order-detail-dialog.js";
import { paidOrder } from "./order-detail-dialog.test-fixture.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import "./order-detail-dialog.js";

const locale = currentLocale();
afterEach(() => {
  vi.restoreAllMocks();
  cleanupWidgets();
  setLocale(locale);
});

async function openTip() {
  setLocale("en");
  const tag = "dashboard-order-use-tip";
  expect(customElements.get(tag)).toBeDefined();
  const { el } = await mountWidget<HTMLElementTagNameMap[typeof tag]>(tag, {
    limit: "2.00",
    outstanding: "3.00",
  });
  const sent: string[] = [];
  el.addEventListener("use-tip", (event) => sent.push((event as CustomEvent<string>).detail));
  const root = el.shadowRoot!;
  const field = root.querySelector("wt-price-input")!;
  const use = root.querySelector(
    "wt-button[variant=primary]",
  ) as HTMLElementTagNameMap["wt-button"];
  const edit = async (value: string) => {
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await el.updateComplete;
  };
  return { el, root, field, use, edit, sent };
}

it("ignores an early press and Enter, then sends the edited amount once", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(100);
  const { el, root, field, use, edit, sent } = await openTip();
  expect(field.label).toBe("Amount to use");
  expect(use.textContent).toContain("Use €2.00 of the tip");
  use.dispatchEvent(new PointerEvent("pointerdown"));
  clock.mockReturnValue(600);
  use.click();
  await edit("1");
  expect(root.textContent).toContain("€2.00 left to pay.");
  field.focus();
  await userEvent.keyboard("{Enter}");
  expect(sent).toEqual([]);
  use.click();
  use.click();
  await el.updateComplete;
  expect(sent).toEqual(["1.00"]);
  expect(field.disabled && use.loading && root.querySelector("wt-button")!.disabled).toBe(true);
});

it("follows a lower offer until edited, then keeps the edit and announces the new limit", async () => {
  const { el, root, field, use, edit, sent } = await openTip();
  el.limit = "1.50";
  await el.updateComplete;
  expect(field.value).toBe("1.50");
  await edit("1");
  el.limit = "0.50";
  await el.updateComplete;
  expect(field.value).toBe("1");
  expect(field.error).toContain("up to €0.50");
  expect(root.querySelector("[role=status]")?.textContent).toBe("up to €0.50");
  expect(use.disabled).toBe(true);
  await edit("0.25");
  expect(use.disabled).toBe(false);
  use.click();
  expect(sent).toEqual(["0.25"]);
});

it.each(["0", "3"])("rejects %s on the first press", async (value) => {
  const { el, field, use, edit, sent } = await openTip();
  await edit(value);
  expect(use.textContent?.trim()).toBe("Use the tip");
  use.click();
  await el.updateComplete;
  expect(sent).toEqual([]);
  expect(field.error).toContain("over 0 and up to €2.00");
  expect(use.disabled).toBe(true);
});

it("uses the same desktop width as Refund", async ({ onTestFinished }) => {
  const size = [innerWidth, innerHeight] as const;
  onTestFinished(() => page.viewport(...size));
  await page.viewport(1280, 844);
  const { root } = await openTip();
  const dialog = root.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!;
  await expect.poll(() => dialog.getBoundingClientRect().width, { timeout: 1000 }).toBe(480);
});

it("opens from a closed bill, returns focus on Cancel and follows the current offer", async () => {
  setLocale("en");
  const { detail, balance } = paidOrder();
  const liveData = new LiveData();
  let tipToUse: string | undefined = "2.00";
  const { el } = await mountWidget<OrderDetailDialog>("dashboard-order-detail-dialog", {
    orderId: detail.row.id,
    mayReprint: () => true,
    permissionContinuation: {
      takeHandOver: () => undefined,
    } as unknown as DashboardPermissionContinuation,
    api: {
      liveData,
      getOrder: async () => detail,
      getOrderMoney: async () => ({
        ...balance,
        overpaid: "0.00",
        received: "27.00",
        payments: [{ ...balance.payments[0]!, applied: "27.00", tip: "2.00" }],
        refundDestinations: undefined,
        outstanding: "3.00",
        tips: "2.00",
        tipToUse,
      }),
    } as unknown as DashboardApi,
  });
  const root = el.shadowRoot!;
  const button = () => root.querySelector<HTMLElement>("[data-use-tip]");
  const step = () => root.querySelector("dashboard-order-use-tip");
  await expect.poll(() => button()?.textContent?.trim()).toBe("Use the tip");
  button()!.click();
  await expect.poll(() => step()?.shadowRoot?.textContent).toContain("€1.00 left to pay.");
  step()!.shadowRoot!.querySelector<HTMLElement>("[slot=cancel]")!.click();
  await expect.poll(step).toBeNull();
  await expect.poll(() => root.activeElement === button()).toBe(true);
  button()!.click();
  await expect.poll(() => step()?.limit).toBe("2.00");
  tipToUse = "1.00";
  liveData.invalidate([{ type: "bill_kept_tips" }]);
  await expect.poll(() => step()?.limit).toBe("1.00");
  tipToUse = undefined;
  liveData.invalidate([{ type: "bill_kept_tips" }]);
  await expect
    .poll(
      () => root.querySelector("wt-dialog:not(.details)")?.querySelector("wt-form-actions")?.error,
    )
    .toBe("Someone else changed this bill.");
  expect(step()).toBeNull();
  expect(button()).toBeNull();
});
