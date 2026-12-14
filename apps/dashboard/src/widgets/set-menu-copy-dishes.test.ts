import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { setLocale } from "../i18n/t.js";
import { useLocale } from "../testing/locale-setup.js";
import type { DashboardApi } from "../api/client.js";
import { details } from "./set-menu-dishes.test-fixture.js";
import { cleanupWidgets, expectMessageAboveButtons, mountWidget } from "./test-helpers.js";
import "./set-menu-copy-dishes.js";

useLocale("en-GB");
afterEach(cleanupWidgets);

const daily = {
  id: "daily",
  name: "Daily menu",
  kind: "set_menu",
  active: true,
  setPrice: "14.00",
};
const special = { ...daily, id: "special", name: "Special menu", setPrice: "20.00" };
const lunch = { ...daily, id: "lunch", name: "Lunch", kind: "menu", setPrice: null };

function fakeApi() {
  return {
    listMenus: vi.fn().mockResolvedValue([lunch, daily, special]),
    listLibraryProducts: vi
      .fn()
      .mockResolvedValue([{ id: "turbot", name: "Turbot", active: true, variants: [] }]),
    copySetMenuDishes: vi.fn(),
  };
}

async function mountCopy(api = fakeApi()) {
  const events: string[] = [];
  const saved: unknown[] = [];
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-set-menu-copy-dishes"]>(
    "dashboard-set-menu-copy-dishes",
    { api: api as unknown as DashboardApi, menuId: "daily" },
  );
  el.addEventListener("set-menu-dish-dialog-closed", () => events.push("closed"));
  el.addEventListener("set-menu-dishes-saved", (event) => {
    events.push("saved");
    saved.push((event as CustomEvent).detail);
  });
  const closed = () =>
    new Promise((resolve) =>
      el.addEventListener("set-menu-dish-dialog-closed", resolve, { once: true }),
    );
  return { el, api, events, saved, closed };
}

const dialog = () => page.getByRole("dialog", { name: "Copy dishes from another set menu" });
const copyButton = () => page.getByRole("button", { name: "Copy dishes", exact: true });

async function chooseSpecial() {
  await page.getByRole("combobox", { name: /^Set menu/ }).click();
  await page.getByRole("option", { name: "Special menu" }).click();
}

it.each([
  [new Error("unknown reason"), "failed", "The set menus could not be loaded."],
  [{ code: "connection.failed" }, "unreachable", "Can't reach the box."],
])("retries the copy source read after a %s error", async (error, stage, message) => {
  const api = fakeApi();
  api.listMenus.mockRejectedValueOnce(error);
  await mountCopy(api);
  const alert = page.getByRole("alert");
  await expect.element(alert).toBeVisible();
  expect(alert.element().textContent?.trim()).toBe(message);
  expect(alert.element().closest("[data-first-read-failed]")?.getAttribute("data-stage")).toBe(
    stage,
  );
  expect(copyButton().elements()).toHaveLength(0);

  await page.getByRole("button", { name: "Try again" }).click();
  await expect.element(page.getByRole("combobox", { name: /^Set menu/ })).toBeVisible();
  expect(api.listMenus).toHaveBeenCalledTimes(2);
  expect(page.getByRole("alert").elements()).toHaveLength(0);
  await page.getByRole("combobox", { name: /^Set menu/ }).click();
  expect(
    page
      .getByRole("option")
      .elements()
      .map((option) => option.textContent?.trim())
      .filter(Boolean),
  ).toEqual(["Special menu"]);
});

it("uses the Valencian search words when choosing a source set menu", async () => {
  setLocale("ca-ES-valencia");
  const api = fakeApi();
  api.listMenus.mockResolvedValue([
    daily,
    ...Array.from({ length: 8 }, (_, i) => ({ ...special, id: String(i), name: `Offer ${i + 1}` })),
  ]);
  const { el } = await mountCopy(api);
  await page.getByRole("combobox").click();
  const search = page.elementLocator(
    el.shadowRoot!.querySelector("wt-combobox")!.shadowRoot!.querySelector("input.search")!,
  );
  await expect.element(search).toHaveAttribute("placeholder", "Busca");
  await search.fill("missing");
  await expect.element(page.getByText("Cap resultat", { exact: true })).toBeVisible();
});

it("says there is nothing to copy from when this is the only set menu", async () => {
  const api = fakeApi();
  api.listMenus.mockResolvedValue([lunch, daily]);
  await mountCopy(api);
  const sentence = page.getByText("There are no other set menus to copy dishes from.");
  await expect.element(sentence).toBeVisible();
  expect(sentence.element().classList.contains("empty-read-message")).toBe(true);
  expect(page.getByRole("combobox", { name: /^Set menu/ }).elements()).toHaveLength(0);
  expect(copyButton().elements()).toHaveLength(0);
});

it("copies from the chosen set menu, closes and hands back the saved dishes", async () => {
  const { api, events, saved, closed } = await mountCopy();
  const result = { details, addedLines: [] };
  api.copySetMenuDishes.mockResolvedValue(result);
  await expect.element(copyButton()).toBeDisabled();
  await chooseSpecial();
  const close = closed();
  await copyButton().click();
  await close;
  expect(events).toEqual(["saved", "closed"]);
  expect(api.copySetMenuDishes).toHaveBeenCalledExactlyOnceWith("daily", "special");
  expect(saved).toEqual([result]);
  await expect.element(dialog()).not.toBeInTheDocument();
});

it("copies once when Copy dishes is pressed twice before it redraws", async () => {
  const { api, closed } = await mountCopy();
  api.copySetMenuDishes.mockResolvedValue({ details, addedLines: [] });
  await chooseSpecial();
  await expect.element(copyButton()).toBeEnabled();
  const close = closed();
  const button = copyButton().element() as HTMLElement;
  button.click();
  button.click();
  await close;
  expect(api.copySetMenuDishes).toHaveBeenCalledExactlyOnceWith("daily", "special");
});

it("shows a refusal above the buttons without reading the product library", async () => {
  const { el, api, events } = await mountCopy();
  api.copySetMenuDishes.mockRejectedValue({ code: "set_menu.not_found" });
  await chooseSpecial();
  await copyButton().click();
  const text = "That set menu could not be found.";
  await expect.element(dialog().getByText(text)).toBeVisible();
  await expectMessageAboveButtons(
    el.shadowRoot!.querySelector("wt-modal")!,
    copyButton().element(),
    text,
  );
  expect(api.listLibraryProducts).not.toHaveBeenCalled();
  expect(events).toEqual([]);
  await expect.element(copyButton()).toBeEnabled();
});

it("still explains a measured dish when the product library cannot be read to name it", async () => {
  const { api } = await mountCopy();
  api.copySetMenuDishes.mockRejectedValue({
    code: "set_menu.dish_sold_by_measure",
    params: { productId: "turbot" },
  });
  api.listLibraryProducts.mockRejectedValue(new Error("offline"));
  await chooseSpecial();
  await copyButton().click();
  await vi.waitFor(() => expect(api.listLibraryProducts).toHaveBeenCalledOnce());
  await expect
    .element(dialog().getByText("sold by weight or measure", { exact: false }))
    .toBeVisible();
  expect(dialog().getByText("Turbot", { exact: false }).elements()).toHaveLength(0);
});

it("refuses to close while the copy is being saved", async () => {
  const { el, api, events, closed } = await mountCopy();
  let finish!: (value: unknown) => void;
  api.copySetMenuDishes.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await chooseSpecial();
  await copyButton().click();
  await vi.waitFor(() => expect(finish).toBeDefined());
  const requestClose = vi.spyOn(el.shadowRoot!.querySelector("wt-modal")!, "requestClose");
  await userEvent.keyboard("{Escape}");
  expect(requestClose).toHaveBeenCalledExactlyOnceWith("escape");
  await expect(requestClose.mock.results[0]!.value).resolves.toBe(false);
  await expect.element(dialog()).toBeVisible();
  expect(events).toEqual([]);
  const close = closed();
  finish({ details, addedLines: [] });
  await close;
  expect(events).toEqual(["saved", "closed"]);
  await expect.element(dialog()).not.toBeInTheDocument();
});

it("closes on Cancel straight away when nothing was chosen and no leave check is present", async () => {
  const { events, closed } = await mountCopy();
  await expect.element(page.getByRole("combobox", { name: /^Set menu/ })).toBeVisible();
  const close = closed();
  await page.getByRole("button", { name: "Cancel" }).click();
  await close;
  expect(events).toEqual(["closed"]);
  await expect.element(dialog()).not.toBeInTheDocument();
});
