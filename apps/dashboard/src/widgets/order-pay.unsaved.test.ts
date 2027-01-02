import { createLeaveCoordinator } from "@waitron/ui-core/unsaved-changes";
import { afterEach, expect, it } from "vitest";
import { currentLocale, setLocale } from "../i18n/t.js";
import { OWES, shown } from "./order-reopen.test-fixture.js";
import { cleanupWidgets } from "./test-helpers.js";

const receivedLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(receivedLocale);
});

it.each([
  ["a typed amount", "wt-price-input", { value: "1" }, false],
  ["a chosen way", '[data-way="tip"]', undefined, false],
  ["a typed amount, unless the payment went through", "wt-price-input", { value: "1" }, true],
])("asks before leaving the Pay window with %s", async (_, at, detail, settled) => {
  let keep = true;
  const coordinator = createLeaveCoordinator(async () => (keep ? "keep" : "discard"), window);
  const answer = (event: Event) =>
    (event as CustomEvent<{ accept(value: typeof coordinator): void }>).detail.accept(coordinator);
  document.body.addEventListener("wt-leave-coordinator", answer);
  try {
    const edit = { billId: "bill-1", editorVersion: 3, draftId: null, draftRevision: null };
    const page = await shown({ ...OWES, edit, tips: "2.00", tipToUse: "2.00" }, { open: true });
    await page.press("Pay €2.00");
    const pay = page.root.querySelector("dashboard-order-pay")!;
    await pay.updateComplete;
    expect(coordinator.isDirty()).toBe(false);
    const field = pay.shadowRoot!.querySelector<HTMLElement>(at)!;
    if (detail) field.dispatchEvent(new CustomEvent("wt-change", { detail }));
    else field.click();
    await pay.updateComplete;
    expect(coordinator.isDirty()).toBe(true);
    const dialog = pay.shadowRoot!.querySelector("wt-dialog")!;
    expect(await dialog.requestClose("escape")).toBe(false);
    expect(page.root.querySelector("dashboard-order-pay")).toBe(pay);
    if (settled) {
      pay.shadowRoot!.querySelector<HTMLElement>('[data-way="tip"]')!.click();
      await pay.updateComplete;
      pay.shadowRoot!.querySelector<HTMLElement>('wt-button[variant="primary"]')!.click();
      page.answers[0]!.resolve();
    }
    keep = false;
    if (!settled) await dialog.requestClose("cancel");
    await expect.poll(() => page.root.querySelector("dashboard-order-pay")).toBeNull();
    expect(coordinator.isDirty()).toBe(false);
    await expect.poll(() => page.root.activeElement?.textContent?.trim()).toBe("Pay €2.00");
  } finally {
    document.body.removeEventListener("wt-leave-coordinator", answer);
    coordinator.dispose();
  }
});
