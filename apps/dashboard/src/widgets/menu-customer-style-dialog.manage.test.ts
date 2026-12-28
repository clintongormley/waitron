import { NavigationGuard, registerIcons } from "@waitron/ui";
import type {
  CustomerMenuAppearance,
  CustomerMenuStyle,
  CustomerMenuStyleCommand,
} from "@waitron/shared";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import type { MenuApi } from "../api/menu-api.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { codeMessage } from "../i18n/codes.js";
import { useLocale } from "../testing/locale-setup.js";
import type { MenuCustomerStyleDialog } from "./menu-customer-style-dialog.js";
import { cleanupWidgets, dialogMessageOf, mountWidget } from "./test-helpers.js";
import "./menu-customer-style-dialog.js";

registerIcons(DASHBOARD_ICONS);
useLocale("en");
afterEach(cleanupWidgets);

const venueDefault = (defaultMenus = [{ id: "dinner", name: "Dinner" }]): CustomerMenuStyle => ({
  id: "default",
  isDefault: true,
  name: "Default",
  appearance: { pageColor: "#fbf7ef", textColor: "#222222" },
  affectedMenus: [],
  defaultMenus,
});
const terrace: CustomerMenuStyle = {
  id: "terrace",
  isDefault: false,
  name: "Terrace",
  appearance: { pageColor: "#1f2928", textColor: "#ffffff", headingColor: "#ffd27a" },
  affectedMenus: [],
};

async function mount(
  options: {
    styleId?: string | null;
    savedStyleId?: string | null;
    styles?: CustomerMenuStyle[];
    manage?: (styleId: string, command: CustomerMenuStyleCommand) => Promise<CustomerMenuStyle[]>;
    save?: MenuApi["saveCustomerStyle"];
    opened?: boolean;
  } = {},
) {
  const styleId = options.styleId === undefined ? "terrace" : options.styleId;
  const manageCustomerStyle = vi.fn(
    async (_menuId: string, styleId: string, command: CustomerMenuStyleCommand) =>
      options.manage!(styleId, command),
  );
  const saveCustomerStyle = vi.fn(
    options.save ??
      (async () => {
        throw new Error("Unexpected style save");
      }),
  );
  const { el } = await mountWidget<MenuCustomerStyleDialog>(
    "dashboard-menu-customer-style-dialog",
    {
      api: {
        saveCustomerStyle,
        manageCustomerStyle,
        async imageLibraryRequest() {
          throw new Error("Unexpected image library request");
        },
      },
      readApi: {
        getCustomerStyles: async () => options.styles ?? [venueDefault(), terrace],
        getCustomerPreview: async () => ({ state: "unpublished" }),
      },
      menuId: "menu",
      styleId,
      savedStyleId: options.savedStyleId === undefined ? styleId : options.savedStyleId,
    },
  );
  const changed = vi.fn();
  const defaultChanged = vi.fn();
  el.addEventListener("customer-style-change", changed);
  el.addEventListener("customer-style-default-changed", (event) =>
    defaultChanged((event as CustomEvent<CustomerMenuAppearance>).detail),
  );
  const change = page.getByRole("link", { name: "Change…", exact: true });
  if (!options.opened) {
    await expect.element(change).toHaveAttribute("href");
    await change.click();
  }
  await expect.element(dialog()).toBeVisible();
  return { el, manageCustomerStyle, saveCustomerStyle, changed, defaultChanged };
}

const dialog = () => page.getByRole("dialog", { name: "Customer menu style" });
const deleteDialog = () => page.getByRole("dialog", { name: "Delete Terrace?" });
const deleteQuestion = (el: MenuCustomerStyleDialog) =>
  el.shadowRoot!.querySelector("wt-delete-dialog")!;
const deleteCancel = (el: MenuCustomerStyleDialog) =>
  page.elementLocator(
    deleteQuestion(el)
      .shadowRoot!.querySelector("[data-test=delete-cancel]")!
      .shadowRoot!.querySelector("button")!,
  );
const button = (name: string) => page.getByRole("button", { name, exact: true });
const renameLink = () => page.getByRole("link", { name: "Rename…", exact: true });
const styleChoice = (current: string) =>
  page.getByRole("combobox", { name: `Style ${current}`, exact: true });
const nameField = () => page.getByRole("textbox", { name: "Style name", exact: true });
const messageOf = (el: MenuCustomerStyleDialog) =>
  dialogMessageOf(el.shadowRoot!.querySelector("wt-modal")!);
const focusedIn = (el: MenuCustomerStyleDialog) => {
  const field = el.shadowRoot!.activeElement;
  return field?.getAttribute("name") ?? field?.hasAttribute("data-style-cancel");
};

const tab = "/menus/menu/menu/view/customer-menu";
const visit = (path: string) => {
  history.replaceState(null, "", path);
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  return push;
};

describe("its address", () => {
  const choose = async (from: string, to: string) => {
    await styleChoice(from).click();
    await page.getByRole("option", { name: to, exact: true }).click();
  };

  it.each([
    [false, "Use venue default", "Terrace", "terrace", "venue-default", "default"],
    [true, "Use venue default", "Terrace", "terrace", "venue-default", "default"],
    [false, "Terrace", "Use venue default", null, "terrace", "terrace"],
    [true, "Terrace", "Use venue default", null, "terrace", "terrace"],
  ] as const)(
    "Rename…, its Cancel and its Save, and choosing another style, change the address, add no entry and keep the choice (navigation guard: %s, chosen: %s)",
    async (guarded, chosen, from, styleId, words, id) => {
      const push = visit(tab);
      const leave = { isDirty: () => false, request: async () => "proceeded" as const };
      const guard = guarded ? new NavigationGuard(window, leave) : undefined;
      onTestFinished(() => guard?.dispose());
      const { el } = await mount({ styleId, manage: async () => [venueDefault(), terrace] });
      const at = (words: string) =>
        expect.poll(() => location.pathname).toBe(`${tab}/style/${words}`);
      await choose(from, chosen);
      await at(words);
      for (const end of ["Cancel", "Rename"]) {
        const address = `${id}/edit/rename`;
        await expect.element(renameLink()).toHaveAttribute("href", `${tab}/style/${address}`);
        await renameLink().click();
        await at(address);
        history.back();
        await expect.element(dialog()).not.toBeInTheDocument();
        history.forward();
        await expect.element(nameField()).toBeVisible();
        el.parentElement!.append(el); // Reads the styles again.
        await nameField().fill("Garden");
        await button(end).click();
        await expect.element(styleChoice(chosen)).toBeVisible();
        await at(words);
      }
      expect(push).toHaveBeenCalledOnce();
      await button("Cancel").click();
      await expect.poll(() => location.pathname).toBe(tab);
      history.forward();
      await expect.element(dialog()).toBeVisible();
    },
  );

  it.each([true, false])("fresh Rename keeps its own style (default: %s)", async (isDefault) => {
    visit(`${tab}/style/default/edit/rename`);
    const other = { ...terrace, isDefault: !isDefault };
    const styles = [{ ...venueDefault(), isDefault }, other];
    const { el } = await mount({ styleId: isDefault ? "default" : null, opened: true, styles });
    await expect.element(nameField()).toHaveValue("Default");
    await button("Cancel").click();
    await expect.element(styleChoice("Default")).toBeVisible();
    expect(location.pathname).toBe(`${tab}/style/default`);
    expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
  });

  it("Forward to Rename shows Try again when the styles cannot be read, then the name", async () => {
    visit(tab);
    const { el } = await mount();
    await renameLink().click();
    await expect.element(nameField()).toBeVisible();
    history.back();
    await expect.element(dialog()).not.toBeInTheDocument();
    vi.spyOn(el.readApi, "getCustomerStyles").mockRejectedValueOnce({ code: "connection.failed" });
    history.forward();
    await button("Try again").click();
    await expect.element(nameField()).toHaveValue("Terrace");
  });
});

it("renames the chosen style once its name changes, and stays on it", async () => {
  const { el, manageCustomerStyle } = await mount({
    manage: async (_styleId, command) => [
      venueDefault(),
      { ...terrace, name: (command as { name: string }).name },
    ],
  });
  await renameLink().click();
  await expect.element(nameField()).toHaveValue("Terrace");
  expect(focusedIn(el)).toBe("name");
  await expect.element(button("Rename")).toBeDisabled();
  await nameField().fill("Terrace ");
  await expect.element(button("Rename")).toBeDisabled();
  await nameField().fill("");
  expect(button("Rename").element()).not.toHaveAttribute("disabled");
  await button("Rename").click();
  await expect.element(nameField()).toHaveAttribute("aria-invalid", "true");
  expect(focusedIn(el)).toBe("name");
  await expect.element(button("Rename")).toBeDisabled();
  await nameField().fill("Garden");
  await button("Rename").click();
  await expect.element(styleChoice("Garden")).toBeVisible();
  expect(manageCustomerStyle).toHaveBeenCalledExactlyOnceWith("menu", "terrace", {
    action: "rename",
    name: "Garden",
  });
  expect(focusedIn(el)).toBe("customer-menu-style");
});

it("shows a rename refusal about the name beside the name field and keeps the typed name", async () => {
  const { el } = await mount({
    manage: async () => {
      throw { code: "customer_menu.style_name_taken", params: { field: "name" } };
    },
  });
  await renameLink().click();
  await nameField().fill("Default");
  await button("Rename").click();
  await expect.element(nameField()).toHaveAttribute("aria-invalid", "true");
  await expect.element(page.getByText(codeMessage("customer_menu.style_name_taken"))).toBeVisible();
  await expect.element(nameField()).toHaveValue("Default");
  expect(await messageOf(el)).toBe("");
});

it("shows a rename refusal that names no field at the bottom", async () => {
  const { el } = await mount({
    manage: async () => {
      throw { code: "connection.failed" };
    },
  });
  await renameLink().click();
  await nameField().fill("Garden");
  await button("Rename").click();
  await vi.waitFor(async () => expect(await messageOf(el)).toBe(codeMessage("connection.failed")));
  await expect.element(nameField()).not.toHaveAttribute("aria-invalid", "true");
  await expect.element(button("Rename")).toBeEnabled();
});

it("asks before deleting another style, then deletes it and returns to this menu's style and its address", async () => {
  const push = visit(tab);
  const { el, manageCustomerStyle } = await mount({
    styleId: null,
    manage: async () => [venueDefault()],
  });
  await styleChoice("Use venue default").click();
  await page.getByRole("option", { name: "Terrace", exact: true }).click();
  await expect.poll(() => location.pathname).toBe(`${tab}/style/terrace`);
  await button("Delete…").click();
  expect(el.shadowRoot!.querySelector("wt-delete-dialog")?.open).toBe(true);
  await expect.element(deleteDialog()).toBeVisible();
  await expect
    .poll(() => deleteQuestion(el).shadowRoot!.activeElement?.getAttribute("data-test"))
    .toBe("delete-cancel");
  expect(
    deleteQuestion(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=delete-confirm]",
    )!.variant,
  ).toBe("danger");
  expect(manageCustomerStyle).not.toHaveBeenCalled();
  await button("Delete").click();
  await expect.element(styleChoice("Use venue default")).toBeVisible();
  expect(manageCustomerStyle).toHaveBeenCalledExactlyOnceWith("menu", "terrace", {
    action: "delete",
  });
  expect(location.pathname).toBe(`${tab}/style/venue-default`);
  expect(push).toHaveBeenCalledOnce();
  expect(el.shadowRoot!.querySelector("wt-banner")).toBeNull();
  await styleChoice("Use venue default").click();
  await expect
    .element(page.getByRole("option", { name: "Use venue default", exact: true }))
    .toBeVisible();
  expect(page.getByRole("option", { name: "Terrace", exact: true }).query()).toBeNull();
});

it("goes back to the chosen style's settings without a request when a confirmation is cancelled", async () => {
  const { el, manageCustomerStyle } = await mount({ styleId: null, manage: async () => [] });
  await styleChoice("Use venue default").click();
  await page.getByRole("option", { name: "Terrace", exact: true }).click();
  await button("Delete…").click();
  await expect.element(deleteDialog()).toBeVisible();
  await deleteCancel(el).click();
  await expect.element(styleChoice("Terrace")).toBeVisible();
  await expect
    .element(page.getByRole("textbox", { name: "Page colour", exact: true }))
    .toHaveValue(terrace.appearance.pageColor);
  await expect.element(button("Use style")).toBeVisible();
  expect(manageCustomerStyle).not.toHaveBeenCalled();
});

it("refuses to delete the style this tab has chosen but not saved, without asking", async () => {
  const { el, manageCustomerStyle } = await mount({ savedStyleId: null });
  await button("Delete…").click();
  await vi.waitFor(async () =>
    expect(await messageOf(el)).toBe("Terrace is selected on this tab."),
  );
  expect(deleteDialog().query()).toBeNull();
  await expect.element(styleChoice("Terrace")).toBeVisible();
  expect(manageCustomerStyle).not.toHaveBeenCalled();
});

it.each([
  {
    refusal: { code: "customer_menu.style_in_use", params: { menus: ["Lunch", "Brunch"] } },
    words: "This style is still in use on Lunch and Brunch.",
    blocked: true,
  },
  {
    refusal: { code: "customer_menu.style_is_default", params: { menus: ["Lunch"] } },
    words: "This is the venue’s default style and is still in use on Lunch.",
    blocked: true,
  },
  {
    refusal: { code: "customer_menu.style_in_use", params: { menus: [] } },
    words: codeMessage("customer_menu.style_in_use"),
    blocked: true,
  },
  {
    refusal: { code: "connection.failed", params: { menus: ["Lunch"] } },
    words: codeMessage("connection.failed"),
    blocked: false,
  },
])(
  "explains a refused delete ($refusal.code, $refusal.params.menus)",
  async ({ refusal, words, blocked }) => {
    const { el } = await mount({
      manage: async () => {
        throw refusal;
      },
    });
    await button("Delete…").click();
    await button("Delete").click();
    const modal = deleteQuestion(el).shadowRoot!.querySelector("wt-modal")!;
    await expect.element(deleteDialog()).toBeVisible();
    if (blocked) {
      await expect.element(button("Delete")).toBeDisabled();
      await expect
        .poll(() => deleteQuestion(el).shadowRoot!.activeElement?.getAttribute("data-test"))
        .toBe("delete-cancel");
      expect.soft(deleteQuestion(el).shadowRoot!.querySelector("[data-irreversible]")).toBeNull();
      expect.soft(await messageOf(el)).toBe("");
      const reason = deleteQuestion(el).shadowRoot!.querySelector('[data-group="refusals"] li')!;
      expect(reason.textContent).toBe(words);
      await expect.element(page.elementLocator(reason)).toBeVisible();
    } else {
      await vi.waitFor(async () => expect(await dialogMessageOf(modal)).toBe(words));
      await expect.element(button("Delete")).toBeEnabled();
    }
  },
);

it.each([
  {
    defaultMenus: [
      { id: "dinner", name: "Dinner" },
      { id: "lunch", name: "Lunch" },
    ],
    words: "Dinner and Lunch will use Terrace.",
  },
  { defaultMenus: [], words: "Use Terrace as the venue default?" },
])(
  "asks before making a style the venue default ($words), then announces the new default",
  async ({ defaultMenus, words }) => {
    const answered = { pageColor: "#000000", textColor: "#f0f0f0" };
    const { manageCustomerStyle, defaultChanged } = await mount({
      styles: [venueDefault(defaultMenus), terrace],
      manage: async () => [
        { ...venueDefault(), isDefault: false },
        { ...terrace, isDefault: true, appearance: answered },
      ],
    });
    await button("Make default").click();
    await expect.element(page.getByRole("status").getByText(words)).toBeVisible();
    expect(manageCustomerStyle).not.toHaveBeenCalled();
    await button("Make default").click();
    await expect.element(styleChoice("Terrace")).toBeVisible();
    expect(manageCustomerStyle).toHaveBeenCalledExactlyOnceWith("menu", "terrace", {
      action: "make-default",
    });
    expect(defaultChanged).toHaveBeenCalledExactlyOnceWith(answered);
    await expect.element(button("Make default")).toBeDisabled();
  },
);

it("keeps the edited colours when naming a new style is cancelled", async () => {
  const { saveCustomerStyle } = await mount();
  await page.getByRole("textbox", { name: "Page colour", exact: true }).fill("#ffffff");
  await button("Save as new style…").click();
  await expect.element(nameField()).toBeVisible();
  await expect.element(nameField()).not.toHaveAttribute("aria-invalid", "true");
  await button("Save as new style").click();
  await expect.element(nameField()).toHaveAttribute("aria-invalid", "true");
  await expect.element(button("Save as new style")).toBeDisabled();
  await button("Cancel").click();
  await expect.element(nameField()).not.toBeInTheDocument();
  await expect
    .element(page.getByRole("textbox", { name: "Page colour", exact: true }))
    .toHaveValue("#ffffff");
  await expect.element(button("Save style")).toBeEnabled();
  expect(saveCustomerStyle).not.toHaveBeenCalled();
});

it("refuses to name a new style while a colour code is not #rrggbb", async () => {
  const { saveCustomerStyle } = await mount();
  const pageColour = page.getByRole("textbox", { name: "Page colour", exact: true });
  await pageColour.fill("#12");
  await button("Save as new style…").click();
  await expect.element(pageColour).toHaveAttribute("aria-invalid", "true");
  await expect.element(page.getByText("This colour code is invalid.")).toBeVisible();
  expect(nameField().query()).toBeNull();
  expect(saveCustomerStyle).not.toHaveBeenCalled();
});

it("shows a new style's name refusal beside its name field and keeps the typed name", async () => {
  const { el, saveCustomerStyle, changed } = await mount({
    save: async () => {
      throw { code: "customer_menu.style_name_taken", params: { field: "name" } };
    },
  });
  await button("Save as new style…").click();
  expect(button("Save as new style").element()).toHaveAttribute("disabled");
  await nameField().fill("Default");
  await button("Save as new style").click();
  await expect.element(nameField()).toHaveAttribute("aria-invalid", "true");
  await expect.element(page.getByText(codeMessage("customer_menu.style_name_taken"))).toBeVisible();
  await expect.element(nameField()).toHaveValue("Default");
  expect(await messageOf(el)).toBe("");
  expect(saveCustomerStyle).toHaveBeenCalledExactlyOnceWith(
    "menu",
    "terrace",
    terrace.appearance,
    "Default",
  );
  expect(changed).not.toHaveBeenCalled();
});

it("saves a named copy as a new style and hands the menu over to it", async () => {
  const garden: CustomerMenuStyle = { ...terrace, id: "garden", name: "Garden" };
  const { saveCustomerStyle, changed } = await mount({ save: async () => garden });
  await button("Save as new style…").click();
  await nameField().fill("  Garden ");
  await button("Save as new style").click();
  await expect.poll(() => changed.mock.calls.length).toBe(1);
  expect(saveCustomerStyle).toHaveBeenCalledExactlyOnceWith(
    "menu",
    "terrace",
    terrace.appearance,
    "Garden",
  );
  expect((changed.mock.calls[0]![0] as CustomEvent).detail).toEqual({
    action: "copy",
    styleId: "garden",
    style: garden,
  });
});
