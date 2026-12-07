import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";
import type { MenuCopyDialog } from "./menu-copy-dialog.js";
import "./menu-copy-dialog.js";
registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);
it.each(
  [390, 1280].flatMap((width) =>
    ["en", "es"].flatMap((locale) =>
      ["light", "dark"].map((theme) => ({ width, locale, theme: theme as "light" | "dark" })),
    ),
  ),
)("Copy menu: $width $locale $theme", async ({ width, locale, theme }) => {
  const previous = currentLocale();
  const size = [window.innerWidth, window.innerHeight] as const;
  try {
    setLocale(locale);
    await page.viewport(width, 844);
    const { el: form, host } = await mountWidget<MenuCopyDialog>(
      "dashboard-menu-copy-dialog",
      {
        open: true,
        menu: { id: "lunch", name: "Lunch menu" },
        menus: [
          {
            id: "dinner",
            name: "Dinner menu",
            active: true,
            kind: "menu",
            setPrice: null,
          },
        ],
        api: { duplicateMenu: vi.fn() },
      },
      theme,
    );
    const modal = form.shadowRoot!.querySelector("wt-modal")!;
    await modal.updateComplete;
    const box = modal.shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    const input = form.shadowRoot!.querySelector("wt-input")!;
    await input.updateComplete;
    const copy =
      form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=copy]")!;
    expect(input.shadowRoot!.querySelector("input")!.required).toBe(true);
    expect(copy.disabled).toBe(true);
    await expectNoA11yViolations(host);
    await page.screenshot({ path: `__screenshots__/a1172/${locale}-${theme}-${width}-empty.png` });
    await userEvent.fill(
      page.elementLocator(input.shadowRoot!.querySelector("input")!),
      "dINNER MENU",
    );
    await form.updateComplete;
    copy.click();
    await form.updateComplete;
    expect(input.error).toBe(t("menus.name_taken"));
    expect(form.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    expect(copy.disabled).toBe(true);
    await expectNoA11yViolations(host);
    await page.screenshot({ path: `__screenshots__/a1172/${locale}-${theme}-${width}-taken.png` });
  } finally {
    setLocale(previous);
    await page.viewport(...size);
  }
});

it.each(["list", "server"])("explains a set menu name clash found by the %s", async (check) => {
  const previous = currentLocale();
  setLocale("ca-ES");
  const duplicateMenu = vi.fn();
  if (check === "server")
    duplicateMenu.mockRejectedValue({ code: "menu.name_taken", params: { field: "name" } });
  try {
    const { el } = await mountWidget<MenuCopyDialog>("dashboard-menu-copy-dialog", {
      open: true,
      menu: { id: "daily", name: "Daily menu", kind: "set_menu" },
      menus:
        check === "list"
          ? [{ id: "lunch", name: "Lunch", active: true, kind: "menu", setPrice: null }]
          : [],
      api: { duplicateMenu },
    });
    const input = el.shadowRoot!.querySelector("wt-input")!;
    await userEvent.fill(page.elementLocator(input.shadowRoot!.querySelector("input")!), "Lunch");
    await page.getByRole("button", { name: "Copia", exact: true }).click();
    await expect.poll(() => input.error).toBe(t("menus.set_menu_name_taken", "ca-ES"));
  } finally {
    setLocale(previous);
  }
});

it("keeps a whitespace-only name quiet and disables Copy", async () => {
  const { el: form } = await mountWidget<MenuCopyDialog>("dashboard-menu-copy-dialog", {
    open: true,
    menu: { id: "lunch", name: "Lunch" },
    api: { duplicateMenu: vi.fn() },
  });
  const input = form.shadowRoot!.querySelector("wt-input")!;
  await input.updateComplete;
  await userEvent.fill(page.elementLocator(input.shadowRoot!.querySelector("input")!), "   ");
  await form.updateComplete;
  const copy =
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=copy]")!;
  expect(copy.disabled).toBe(true);
  expect(copy.variant).toBe("secondary");
  expect(input.error).toBe("");
  expect(form.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
});

it("focuses Name after Copy is pressed with an already-used name", async () => {
  const { el: form } = await mountWidget<MenuCopyDialog>("dashboard-menu-copy-dialog", {
    open: true,
    menu: { id: "lunch", name: "Lunch" },
    menus: [
      {
        id: "dinner",
        name: "Dinner",
        active: true,
        kind: "menu",
        setPrice: null,
      },
    ],
    api: { duplicateMenu: vi.fn() },
  });
  const input = form.shadowRoot!.querySelector("wt-input")!;
  await input.updateComplete;
  const native = input.shadowRoot!.querySelector("input")!;
  await userEvent.fill(page.elementLocator(native), "Dinner");
  const copy = form.shadowRoot!.querySelector<HTMLElement>("[data-test=copy]")!;
  copy.focus();
  expect(form.shadowRoot!.activeElement).toBe(copy);
  await userEvent.click(page.elementLocator(copy));
  await vi.waitFor(() => expect(input.shadowRoot!.activeElement).toBe(native));
  expect(input.error).toBe(t("menus.name_taken"));
});

it("starts a different menu without submission messages", async () => {
  const { el: form } = await mountWidget<MenuCopyDialog>("dashboard-menu-copy-dialog", {
    open: true,
    menu: { id: "lunch", name: "Lunch" },
    menus: [
      {
        id: "dinner",
        name: "Dinner",
        active: true,
        kind: "menu",
        setPrice: null,
      },
    ],
    api: { duplicateMenu: vi.fn() },
  });
  const input = form.shadowRoot!.querySelector("wt-input")!;
  await input.updateComplete;
  await userEvent.fill(page.elementLocator(input.shadowRoot!.querySelector("input")!), "Dinner");
  form.shadowRoot!.querySelector<HTMLElement>("[data-test=copy]")!.click();
  await form.updateComplete;
  expect(input.error).toBe(t("menus.name_taken"));
  form.menu = { id: "breakfast", name: "Breakfast" };
  await form.updateComplete;
  const next = form.shadowRoot!.querySelector("wt-input")!;
  expect(next.value).toBe("");
  expect(next.error).toBe("");
  expect(form.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
});
