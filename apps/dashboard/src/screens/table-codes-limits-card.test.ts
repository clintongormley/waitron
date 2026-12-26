import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { TableCodesProvider, TableCodesSettings } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TableCodesLimitsCard } from "./table-codes-limits-card.js";
import "./table-codes-limits-card.js";

afterEach(cleanupWidgets);

const settings = (dishes = 40, cents = 40000, revision = 3): TableCodesSettings => ({
  limits: { dishes, cents, revision },
  payment: { phonePayment: false, card: true, email: true, revision: 0 },
});

type Publish = Parameters<TableCodesProvider["watchSettings"]>[0];

async function openCard(calls: Partial<TableCodesProvider> = {}) {
  let publish!: Publish;
  const watchSettings = vi.fn((send: Publish) => {
    publish = send;
    return () => {};
  });
  const saveLimits = vi.fn<TableCodesProvider["saveLimits"]>(async (limits) => ({
    ...limits,
    revision: limits.revision + 1,
  }));
  const provider = { watchSettings, saveLimits, ...calls } as unknown as TableCodesProvider;
  const { el } = await mountWidget<TableCodesLimitsCard>("dashboard-table-codes-limits-card", {
    provider,
  });
  const root = el.shadowRoot!;
  const error = (name: string) =>
    root.querySelector(`[name=${name}]`)?.shadowRoot!.querySelector("[data-error]")?.textContent;
  return {
    watchSettings,
    saveLimits,
    send: async (...args: Parameters<Publish>) => {
      publish?.(...args);
      await el.updateComplete;
    },
    dishes: page.getByRole("textbox", { name: "Dishes and drinks" }),
    amount: page.getByRole("textbox", { name: "Amount" }),
    save: page.getByRole("button", { name: "Save" }),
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
  expect(saveLimits).toHaveBeenLastCalledWith({ dishes: 40, cents: 40050, revision: 3 });
  await expect.element(save).toBeDisabled();
  await dishes.fill("30");
  await save.click();
  expect(saveLimits).toHaveBeenLastCalledWith({ dishes: 30, cents: 40050, revision: 4 });
});

it("refuses 0 and 1.5 dishes and an amount of 0 beside their fields, and sends nothing", async () => {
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
  await amount.fill("0");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => error("amount")).toBe("Enter an amount above 0 with up to two decimals.");
  await expect.element(save).toBeDisabled();
  expect(saveLimits).not.toHaveBeenCalled();
});

it("keeps my change and shows the other new value when someone else saved first", async () => {
  const saveLimits = vi
    .fn<TableCodesProvider["saveLimits"]>(async (limits) => limits)
    .mockRejectedValueOnce({ code: "settings.out_of_date" });
  const { send, dishes, amount, save, refusal } = await openCard({
    saveLimits,
    readSettings: async () => settings(50, 60000, 4),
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
  await send(settings(50, 40000, 4));
  await expect.element(dishes).toHaveValue("50");
  await dishes.fill("30");
  await send(settings(60, 40000, 5));
  await expect.element(dishes).toHaveValue("30");
  await expect.element(save).toBeEnabled();
});

it("shows Try again when it cannot be read", async () => {
  const { send, text, dishes, watchSettings } = await openCard();
  await send(null, { code: "server.internal" });
  expect(text()).toContain("Table QR codes could not be loaded.");
  await page.getByRole("button", { name: "Try again" }).click();
  expect(watchSettings).toHaveBeenCalledTimes(2);
  await send(settings());
  await expect.element(dishes).toHaveValue("40");
  expect(text()).not.toContain("could not be loaded");
});
