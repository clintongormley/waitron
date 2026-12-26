import { onTestFinished, afterEach, beforeEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { TillApp } from "./till-app.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./widgets/test-helpers.js";
import { usePressClock } from "./widgets/early-press.test-helpers.js";
import { allergyView } from "../test/allergy-app-fixture.js";
import {
  press,
  pressPayDish,
  openDialog,
  openTable,
  resetBillPayDrafts,
  stubApi,
  cash,
  receivedCash,
  dialog,
} from "../test/bill-pay-app.js";
import { takeCash, payFoundTableBill } from "../test/cash-pay.js";

usePressClock();
beforeEach(() => resetBillPayDrafts());
afterEach(cleanupWidgets);

it.each(["table", "alert", "found", "other party", "lost reply", "save refused"])(
  "asks before resuming the same cash payment from %s",
  async (source) => {
    const target = { kind: "lines" as const, orderId: "wo-4", lineNos: [] };
    const partyId = source === "other party" ? "v2" : "v1";
    const view = allergyView(null, target);
    if (source === "other party") {
      await pageAt(1280, 800);
      onTestFinished(resetPage);
    }
    if (source === "alert")
      Object.assign(view.dishes[0]!, { offeredBefore: false, allergens: { milk: {} } });
    view.partyId = partyId;
    if (source === "other party") view.snapshot.revision = 1;
    const previewPartyAllergy = vi.fn().mockResolvedValue(view);
    const savePartyAllergy = vi.fn().mockResolvedValue({ ...allergyView("none"), partyId });
    const takeBillPayment = vi
      .fn()
      .mockRejectedValueOnce({ code: "allergy.unanswered", partyId })
      .mockResolvedValue(receivedCash("120.00"));
    if (source === "lost reply")
      takeBillPayment.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    if (source === "save refused")
      savePartyAllergy.mockRejectedValueOnce({ code: "allergy.invalid" });
    const api = stubApi({
      previewPartyAllergy,
      savePartyAllergy,
      takeBillPayment,
      previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
    });
    const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: source === "found" });
    await openTable(el);
    if (source === "found" || source === "other party")
      await payFoundTableBill(el, api, { partyId });
    else {
      await openDialog(el, "rest");
      await takeCash(el, { tendered: "120" });
    }
    expect(takeBillPayment).toHaveBeenCalledOnce();
    const question = () => el.shadowRoot!.querySelector("till-party-allergy-dialog");
    await expect.poll(question).not.toBeNull();
    expect(previewPartyAllergy.mock.calls[0]!.slice(0, 2)).toEqual([partyId, target]);
    const root = question()!.shadowRoot!;
    if (source === "other party")
      expect(
        root
          .querySelector("wt-step-sheet")!
          .style.getPropertyValue("--wt-row-actions-sheet-inline-inset"),
      ).toBe("860px 0px");
    if (source === "alert") {
      const click = (key: string) => userEvent.click(root.querySelector<HTMLElement>(key)!);
      await click("[data-allergies]");
      await userEvent.fill(
        root.querySelector('wt-input[name="guest-0-who"]')!.shadowRoot!.querySelector("input")!,
        "Blue shirt",
      );
      await click('[data-code="milk"]');
      await click("[data-primary]");
      expect.soft(root.querySelector("[data-primary]")!.textContent).toContain("Continue");
      await click('[data-tick="0:0"]');
      await click("[data-primary]");
      expect(root.querySelector("[data-primary]")!.textContent).toContain("Continue anyway");
      return;
    }
    await userEvent.click(root.querySelector<HTMLElement>("[data-none]")!);
    if (source === "save refused") {
      await expect.poll(() => question()?.refusal).toBeTruthy();
      await userEvent.click(question()!.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!);
      await expect.poll(() => dialog(el)?.busy).toBe(false);
      expect(takeBillPayment).toHaveBeenCalledOnce();
      return;
    }
    await expect
      .poll(() => takeBillPayment.mock.calls.length, { timeout: 5000 })
      .toBe(source === "lost reply" ? 3 : 2);
    if (source === "lost reply")
      expect(takeBillPayment.mock.calls[2]![1]).toEqual(takeBillPayment.mock.calls[1]![1]);
    expect(savePartyAllergy.mock.calls[0]![1].paymentOrderId).toBe("wo-4");
    expect(savePartyAllergy.mock.calls[0]![1].allergy.party.answer).toBe("none");
    expect(takeBillPayment.mock.calls[1]![1]).toEqual(takeBillPayment.mock.calls[0]![1]);
    expect(question()).toBeNull();
    expect(dialog(el)?.busy).not.toBe(true);
  },
);

it("keeps the picks after Cancel and resumes with the saved party revision", async () => {
  const target = { kind: "lines" as const, orderId: "wo-4", lineNos: [1] };
  const previewPartyAllergy = vi.fn().mockResolvedValue(allergyView(null, target));
  const saved = allergyView("none");
  saved.snapshot.revision = 4;
  const savePartyAllergy = vi.fn().mockResolvedValue(saved);
  const payForItems = vi.fn().mockRejectedValue({ code: "allergy.unanswered", partyId: "v1" });
  const api = stubApi({
    previewPartyAllergy,
    savePartyAllergy,
    payForItems,
    previewItemPayment: vi.fn().mockResolvedValue({ total: "40.00", ...cash("40.00", "10.00") }),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api });
  await openTable(el);
  await openDialog(el, "items");
  await pressPayDish(el, 1);
  await takeCash(el, { tendered: "50" });
  const question = () => el.shadowRoot!.querySelector("till-party-allergy-dialog");
  await expect.poll(question).not.toBeNull();
  expect(previewPartyAllergy.mock.calls[0]![1]).toEqual(target);
  await userEvent.click(question()!.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!);
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  expect(savePartyAllergy).not.toHaveBeenCalled();
  expect(payForItems).toHaveBeenCalledOnce();
  await press(el, "[data-pay-confirm]");
  await expect.poll(question).not.toBeNull();
  await userEvent.click(question()!.shadowRoot!.querySelector<HTMLElement>("[data-none]")!);
  await expect.poll(() => payForItems.mock.calls.length).toBe(3);
  expect(payForItems.mock.calls[2]![1]).toEqual({
    ...payForItems.mock.calls[1]![1],
    expectedPartyRevision: 4,
  });
  await expect.poll(() => dialog(el)?.busy).toBe(false);
  expect(question()).toBeNull();
});

it("shows a failed allergy preview inside Pay in Find a bill", async () => {
  const takeBillPayment = vi.fn().mockRejectedValue({ code: "allergy.unanswered", partyId: "v1" });
  const api = stubApi({
    takeBillPayment,
    previewPartyAllergy: vi.fn().mockRejectedValue(new Error("preview failed")),
    previewBillPayment: vi.fn().mockResolvedValue(cash("120.00", "0.00")),
  });
  const { el } = await mountWidget<TillApp>("till-app", { api, smallScreen: true });
  await openTable(el);
  await payFoundTableBill(el, api);
  await expect.poll(() => dialog(el)?.refusal?.code).toBe("server.internal");
  expect(takeBillPayment).toHaveBeenCalledOnce();
});
