import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  DashboardPermissionContinuation,
  TableCodesPayment,
  TableCodesProvider,
} from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TableCodesLimitsCard } from "./table-codes-limits-card.js";
import "./table-codes-limits-card.js";
import { lostRight, NOT_PERMITTED, settings } from "./table-codes-page.test-helpers.js";

afterEach(cleanupWidgets);

type Publish = Parameters<TableCodesProvider["watchSettings"]>[0];

async function openCard(
  calls: Partial<TableCodesProvider> = {},
  permissionContinuation?: DashboardPermissionContinuation,
) {
  let publish!: Publish;
  const watchSettings = vi.fn((send: Publish) => {
    publish = send;
    return () => {};
  });
  const saveLimits = vi.fn<TableCodesProvider["saveLimits"]>(async (limits) => ({
    ...limits,
    revision: limits.revision + 1,
  }));
  const savePayment = vi.fn<TableCodesProvider["savePayment"]>(
    async ({ phonePayment, revision }) =>
      settings({ phonePayment, revision: revision + 1 }).payment,
  );
  const provider = {
    watchSettings,
    saveLimits,
    savePayment,
    ...calls,
  } as unknown as TableCodesProvider;
  const { el } = await mountWidget<TableCodesLimitsCard>("dashboard-table-codes-limits-card", {
    provider,
    permissionContinuation,
    onConnectionFailure: () => {},
  });
  const root = el.shadowRoot!;
  const error = (name: string) =>
    root.querySelector(`[name=${name}]`)?.shadowRoot!.querySelector("[data-error]")?.textContent;
  return {
    el,
    watchSettings,
    saveLimits,
    savePayment,
    send: async (...args: Parameters<Publish>) => {
      publish?.(...args);
      await el.updateComplete;
    },
    dishes: page.getByRole("textbox", { name: "Dishes and drinks" }),
    amount: page.getByRole("textbox", { name: "Amount" }),
    save: page.getByRole("button", { name: "Save" }),
    signIn: page.getByRole("button", { name: "Sign in for this action" }),
    phones: page.getByRole("switch", { name: "Guests can pay from their phones" }),
    sumUp: page.getByRole("link", { name: "Connect SumUp" }),
    email: page.getByRole("link", { name: "Set up email" }),
    error: (name: string) => error(name)?.trim(),
    refusal: () =>
      root
        .querySelector("wt-form-actions")
        ?.shadowRoot!.querySelector("[data-error]")
        ?.textContent?.trim(),
    text: () => root.textContent,
  };
}

it("saves €400.50 as 40050 cents with the revision, and a second Save sends the new one; Save stays grey for 400 instead of 400.00", async () => {
  const { send, dishes, amount, save, saveLimits } = await openCard();
  await send(settings());
  await expect.element(amount).toHaveValue("400.00");
  await amount.fill("400");
  await expect.element(save).toBeDisabled();
  await amount.fill("400.50");
  await save.click();
  expect(saveLimits).toHaveBeenLastCalledWith({ dishes: 40, cents: 40050, revision: 0 });
  await expect.element(save).toBeDisabled();
  await dishes.fill("30");
  await save.click();
  expect(saveLimits).toHaveBeenLastCalledWith({ dishes: 30, cents: 40050, revision: 1 });
});

it("marks both blank limits without sentences and focuses Dishes and drinks", async () => {
  const { send, dishes, amount, save, error } = await openCard();
  await send(settings());
  await dishes.fill("");
  await amount.fill("");
  expect([error("dishes"), error("amount")]).toEqual([undefined, undefined]);
  await save.click();
  await expect.poll(() => dishes.element().matches(":focus")).toBe(true);
  for (const field of [dishes, amount]) {
    await expect.element(field).toHaveAttribute("aria-invalid", "true");
  }
  expect([error("dishes"), error("amount")]).toEqual([undefined, undefined]);
  await expect.element(save).toBeDisabled();
  await dishes.fill("12");
  await expect.element(save).toBeDisabled();
  await amount.fill("25");
  await expect.element(save).toBeEnabled();
});

it("refuses 0 and 1.5 dishes and an amount of 0 or too long beside their fields, and sends nothing", async () => {
  const { send, dishes, amount, save, saveLimits, error } = await openCard();
  await send(settings());
  for (const wrong of ["0", "1.5"]) {
    await dishes.fill(wrong);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => error("dishes")).toBe("Enter a whole number of at least 1.");
    await expect.element(save).toBeDisabled();
    await dishes.fill("40");
    await expect.poll(() => error("dishes")).toBeUndefined();
  }
  for (const wrong of ["0", "1234567890123", "9".repeat(40)]) {
    await amount.fill(wrong);
    await userEvent.keyboard("{Enter}");
    await expect
      .poll(() => error("amount"))
      .toBe("Enter an amount above 0 with up to two decimals.");
    await expect.element(save).toBeDisabled();
    await amount.fill("400");
    await expect.poll(() => error("amount")).toBeUndefined();
  }
  expect(saveLimits).not.toHaveBeenCalled();
});

it("keeps my change and shows the other new value when someone else saved first", async () => {
  const saveLimits = vi
    .fn<TableCodesProvider["saveLimits"]>(async (limits) => limits)
    .mockRejectedValueOnce({ code: "settings.out_of_date" });
  const { send, dishes, amount, save, refusal } = await openCard({
    saveLimits,
    readSettings: async () => settings({}, { dishes: 50, cents: 60000, revision: 4 }),
  });
  await send(settings());
  await dishes.fill("30");
  await save.click();
  await expect.poll(refusal).toBe("These settings changed elsewhere.");
  await expect.element(dishes).toHaveValue("30");
  await expect.element(amount).toHaveValue("600.00");
  await save.click();
  expect(saveLimits).toHaveBeenLastCalledWith({ dishes: 30, cents: 60000, revision: 4 });
});

it("takes a newer value when nothing is unsaved", async () => {
  const { send, dishes, save } = await openCard();
  await send(settings());
  await send(settings({}, { dishes: 50, revision: 4 }));
  await expect.element(dishes).toHaveValue("50");
  await dishes.fill("30");
  await send(settings({}, { dishes: 60, revision: 5 }));
  await expect.element(dishes).toHaveValue("30");
  await expect.element(save).toBeEnabled();
});

it("shows Try again when it cannot be read, and keeps the keyboard on it", async () => {
  const { send, text, dishes, watchSettings } = await openCard();
  await send(null, { code: "server.internal" });
  expect(text()).toContain("These settings could not be loaded.");
  const again = page.getByRole("button", { name: "Try again" });
  await again.click();
  expect(watchSettings).toHaveBeenCalledTimes(2);
  await send(null, { code: "server.internal" });
  await expect.poll(() => again.query()?.matches(":focus")).toBe(true);
  await send(settings());
  await expect.element(dishes).toHaveValue("40");
  expect(text()).not.toContain("could not be loaded");
});

it("offers only what is missing in the switch's place, and shows On again when it is back", async () => {
  const { send, text, phones, sumUp, email, save } = await openCard();
  const on = { phonePayment: true };
  await send(settings({ ...on, email: false }));
  await expect.element(email).toBeVisible();
  expect(text()).toContain("To let guests pay from their phones");
  expect(sumUp.query()).toBeNull();
  expect(phones.query()).toBeNull();
  await send(settings({ ...on, card: false }));
  await expect.element(sumUp).toBeVisible();
  expect(email.query()).toBeNull();
  await send(settings(on));
  await expect.element(phones).toBeChecked();
  expect(sumUp.query()).toBeNull();
  await expect.element(save).toBeDisabled();
});

it("sends only the half that changed, and after a refusal only the half that is left", async () => {
  const savePayment = vi
    .fn<TableCodesProvider["savePayment"]>(async (payment) => settings(payment).payment)
    .mockRejectedValueOnce({ code: "server.internal" })
    .mockRejectedValueOnce({ code: "settings.out_of_date" });
  const { send, dishes, phones, save, saveLimits, refusal } = await openCard({
    savePayment,
    readSettings: async () => settings({ revision: 7 }, { dishes: 30, revision: 4 }),
  });
  await send(settings());
  await dishes.fill("30");
  await phones.click();
  await save.click();
  await expect.poll(refusal).toBe("Request unsuccessful, please try again.");
  await save.click();
  await expect.poll(refusal).toBe("These settings changed elsewhere.");
  expect(saveLimits).toHaveBeenCalledTimes(1);
  await expect.element(phones).toBeChecked();
  await save.click();
  await expect.element(save).toBeDisabled();
  expect(savePayment).toHaveBeenLastCalledWith({ phonePayment: true, revision: 7 });
  expect(saveLimits).toHaveBeenCalledTimes(1);
  await dishes.fill("50");
  await save.click();
  await expect.element(save).toBeDisabled();
  expect(saveLimits).toHaveBeenCalledTimes(2);
  expect(savePayment).toHaveBeenCalledTimes(3);
});

it("puts the missing button in the switch's place when the box refuses, with the limits saved and Save grey", async () => {
  const { send, dishes, phones, email, save, saveLimits, refusal } = await openCard({
    savePayment: async () => Promise.reject({ code: "payment.not_offered" }),
    readSettings: async () => settings({ email: false }, { dishes: 30, revision: 4 }),
  });
  await send(settings());
  await dishes.fill("30");
  await phones.click();
  await save.click();
  await expect.poll(refusal).toBe("Phone payment is unavailable.");
  await expect.element(email).toBeVisible();
  expect(phones.query()).toBeNull();
  expect(saveLimits).toHaveBeenCalledTimes(1);
  await expect.element(dishes).toHaveValue("30");
  await expect.element(save).toBeDisabled();
});

it("shows Set up email when email goes missing while a limit is unsaved, and keeps the limit", async () => {
  const { send, dishes, phones, email, save, saveLimits, savePayment } = await openCard();
  await send(settings());
  await dishes.fill("30");
  await phones.click();
  await send(settings({ email: false }));
  await expect.element(email).toBeVisible();
  await expect.element(dishes).toHaveValue("30");
  await save.click();
  await expect.element(save).toBeDisabled();
  expect(saveLimits).toHaveBeenCalledWith({ dishes: 30, cents: 40000, revision: 0 });
  expect(savePayment).not.toHaveBeenCalled();
});

it("keeps Set up email when email goes missing while the switch is being saved", async () => {
  let answer!: (payment: TableCodesPayment) => void;
  const { send, phones, email, amount, save } = await openCard({
    savePayment: () => new Promise((resolve) => (answer = resolve)),
  });
  await send(settings());
  await phones.click();
  await save.click();
  await send(settings({ email: false }));
  answer(settings({ phonePayment: true, revision: 1 }).payment);
  await expect.element(amount).toBeEnabled();
  await expect.element(email).toBeVisible();
});

it.each([
  ["with the page redrawn", true],
  ["with the page left as it was", false],
])("keeps my changes through a sign-in %s, and saves nothing by itself", async (_, redrawn) => {
  const right = lostRight(redrawn);
  const saveLimits = vi
    .fn<TableCodesProvider["saveLimits"]>(async (limits) => limits)
    .mockRejectedValueOnce(NOT_PERMITTED);
  const open = () => openCard({ saveLimits }, right.continuation);
  const first = await open();
  await first.send(settings());
  await first.dishes.fill("30");
  await first.phones.click();
  await first.save.click();
  await expect.poll(first.refusal).toBe("You don't have permission to do that.");
  await first.signIn.click();
  expect(right.signIn).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "permission_sign_in.save",
      permission: "venue.configure",
      handOver: expect.objectContaining({ draft: first.el }),
    }),
  );
  await expect.element(first.signIn).toBeEnabled();
  await expect.element(first.dishes).toHaveValue("30");
  right.let();
  await first.signIn.click();
  const card = redrawn ? await open() : first;
  if (redrawn) await card.send(settings({}, { cents: 60000, revision: 4 }));
  await expect.element(card.save).toBeEnabled();
  await expect.element(card.dishes).toHaveValue("30");
  await expect.element(card.amount).toHaveValue(redrawn ? "600.00" : "400.00");
  await expect.element(card.phones).toBeChecked();
  expect(card.refusal()).toBeUndefined();
  expect(saveLimits).toHaveBeenCalledOnce();
  await card.save.click();
  await expect.element(card.save).toBeDisabled();
  expect(card.savePayment).toHaveBeenCalledWith({ phonePayment: true, revision: 0 });
});
