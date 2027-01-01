import { published } from "@waitron/customer-menu/testing";
import { registerIcons } from "@waitron/ui";
import {
  chooseFiles,
  chooseOption,
  loadPhoneFont,
  PHONE_FONT,
} from "@waitron/ui/src/test-helpers.js";
import {
  DEFAULT_CUSTOMER_MENU_PRINT,
  type CustomerMenuAppearance,
  type CustomerMenuStyle,
  type CustomerMenuStyleAppearance,
  type CustomerMenuStyleInput,
} from "@waitron/shared";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { MenuApi } from "../api/menu-api.js";
import { DASHBOARD_ICONS } from "../icons.js";
import { codeMessage } from "../i18n/codes.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { useLocale } from "../testing/locale-setup.js";
import type { MenuCustomerStyleDialog } from "./menu-customer-style-dialog.js";
import { cleanupWidgets, dialogMessageOf, mountWidget } from "./test-helpers.js";
import "./menu-customer-style-dialog.js";

registerIcons(DASHBOARD_ICONS);
useLocale("en");
afterEach(cleanupWidgets);

function gate<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((ready, fail) => {
    resolve = ready;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const defaultStyleId = "default-style";
const stored = (
  appearance: CustomerMenuStyleAppearance = { pageColor: "#fbf7ef", textColor: "#222222" },
  affectedMenus = [{ id: "dinner", name: "Dinner" }],
): CustomerMenuStyle => ({
  id: defaultStyleId,
  isDefault: true,
  name: "Default",
  appearance,
  affectedMenus,
});

async function mount(
  options: {
    getCustomerStyle?: (id: string) => Promise<CustomerMenuStyle>;
    getCustomerPreview?: MenuApi["getCustomerPreview"];
    saveCustomerStyle?: MenuApi["saveCustomerStyle"];
    print?: typeof DEFAULT_CUSTOMER_MENU_PRINT;
    others?: CustomerMenuStyle[];
    disabled?: boolean;
  } = {},
) {
  const getCustomerStyle = vi.fn(options.getCustomerStyle ?? (async () => stored()));
  const saveCustomerStyle = vi.fn(
    options.saveCustomerStyle ??
      (async (_id: string, _styleId: string, appearance: CustomerMenuAppearance) =>
        stored(appearance)),
  );
  const { el } = await mountWidget<MenuCustomerStyleDialog>(
    "dashboard-menu-customer-style-dialog",
    {
      api: {
        saveCustomerStyle,
        async imageLibraryRequest() {
          throw new Error("Unexpected image library request");
        },
        async manageCustomerStyle() {
          throw new Error("Unexpected style management request");
        },
      },
      readApi: {
        getCustomerStyles: async (id) => [await getCustomerStyle(id), ...(options.others ?? [])],
        getCustomerPreview: options.getCustomerPreview ?? (async () => ({ state: "unpublished" })),
      },
      menuId: "menu",
      print: options.print,
      disabled: options.disabled ?? false,
    },
  );
  const saved = vi.fn();
  el.addEventListener("customer-style-change", saved);
  return { el, getCustomerStyle, saveCustomerStyle, saved };
}

const changeLink = () => page.getByRole("link", { name: "Change…", exact: true });
const dialog = () => page.getByRole("dialog", { name: "Customer menu style" });
const saveButton = () => page.getByRole("button", { name: "Save style", exact: true });
const colourField = (name: string) => page.getByRole("textbox", { name, exact: true });
const modalOf = (el: MenuCustomerStyleDialog) => el.shadowRoot!.querySelector("wt-modal")!;
const formErrorOf = (el: MenuCustomerStyleDialog) =>
  el.shadowRoot!.querySelector<HTMLElement & { error?: string }>("wt-form-actions")?.error;

async function openEditor() {
  await expect.element(changeLink()).toHaveAttribute("href");
  await changeLink().click();
  await expect.element(dialog()).toBeVisible();
}

it.each([
  [false, "/menus/menu/menu/view/customer-menu"],
  [true, "/set-menus/menu/menu/view/customer"],
])(
  "Change… and Rename… link to their addresses; Ctrl-click leaves them to the browser; a plain click opens them here (set menu: %s)",
  async (standaloneSet, tab) => {
    const { el } = await mount();
    el.standaloneSet = standaloneSet;
    const renameLink = page.getByRole("link", { name: "Rename…", exact: true });
    const left: boolean[] = [];
    const watch = (event: Event) => {
      left.push(!event.defaultPrevented);
      event.preventDefault();
    };
    window.addEventListener("click", watch);
    onTestFinished(() => window.removeEventListener("click", watch));
    const click = { bubbles: true, composed: true, cancelable: true };
    for (const [link, words, opened] of [
      [changeLink(), "venue-default", dialog()],
      [
        renameLink,
        `${defaultStyleId}/edit/rename`,
        page.getByRole("textbox", { name: "Style name" }),
      ],
    ] as const) {
      await expect.element(link).toHaveAttribute("href", `${tab}/style/${words}`);
      link.element().dispatchEvent(new MouseEvent("click", { ...click, ctrlKey: true }));
      await el.updateComplete;
      expect(opened.query()).toBeNull();
      await link.click();
      await expect.element(opened).toBeVisible();
    }
    expect(left).toEqual([true, false, true, false]);
    for (const key of [" ", "{Enter}"]) {
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => modalOf(el)).toBeNull();
      (changeLink().element() as HTMLElement).focus();
      await userEvent.keyboard(key);
      await expect.element(dialog()).toBeVisible();
    }
  },
);

describe("its address", () => {
  const tab = "/menus/menu/menu/view/customer-menu";
  const terrace = { ...stored({}, []), id: "terrace", isDefault: false, name: "Terrace" };
  const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const shown = (name: string) =>
    page.getByRole("combobox", { name: `Style ${name}`, exact: true });
  const visit = (path: string) => {
    history.replaceState(null, "", path);
    const push = vi.spyOn(history, "pushState");
    const back = vi.spyOn(history, "back");
    onTestFinished(() => void vi.restoreAllMocks());
    return { push, back };
  };

  it.each(["Cancel", "Escape", "Back"])(
    "Change… adds one history entry, and %s closes the window",
    async (leave) => {
      const { push, back } = visit(tab);
      await mount({ others: [terrace] });
      await openEditor();
      expect(location.pathname).toBe(`${tab}/style/venue-default`);
      await expect.element(shown("Use venue default")).toBeVisible();
      if (leave === "Back") history.back();
      else if (leave === "Escape") await userEvent.keyboard("{Escape}");
      else await press(leave);
      await expect.element(dialog()).not.toBeInTheDocument();
      await expect.poll(() => location.pathname).toBe(tab);
      expect(push).toHaveBeenCalledOnce();
      expect(back).toHaveBeenCalledOnce();
      history.forward();
      await expect.element(dialog()).toBeVisible();
    },
  );

  it.each(["settings", "styles"])(
    "a fresh address opens that style once the tab's settings and the styles load (%s last)",
    async (last) => {
      const { back } = visit(`${tab}/style/terrace`);
      const read = gate<CustomerMenuStyle>();
      const { el, getCustomerStyle } = await mount({
        others: [terrace],
        disabled: true,
        getCustomerStyle: () => read.promise,
      });
      const steps = [() => (el.disabled = false), () => read.resolve(stored())];
      if (last === "settings") steps.reverse();
      steps[0]!();
      await expect.poll(() => getCustomerStyle.mock.calls.length).toBe(1);
      await el.updateComplete;
      expect(dialog().query()).toBeNull();
      steps[1]!();
      await expect.element(shown("Terrace")).toBeVisible();
      expect(getCustomerStyle).toHaveBeenCalledOnce();
      await press("Cancel");
      await expect.poll(() => location.pathname).toBe(tab);
      await expect.element(dialog()).not.toBeInTheDocument();
      expect(back).not.toHaveBeenCalled();
    },
  );

  it("a failed read keeps the address, and Try again opens it", async () => {
    visit(`${tab}/style/terrace`);
    const getCustomerStyle = vi
      .fn(async () => stored())
      .mockRejectedValueOnce({ code: "connection.failed" });
    await mount({ others: [terrace], getCustomerStyle });
    await expect.element(dialog()).toBeVisible();
    expect(location.pathname).toBe(`${tab}/style/terrace`);
    await press("Try again");
    await expect.element(shown("Terrace")).toBeVisible();
    expect(location.pathname).toBe(`${tab}/style/terrace`);
  });

  it("a style that has gone shows one line and clears the address", async () => {
    visit(`${tab}/style/gone`);
    await mount();
    const line = page.getByRole("alert");
    await expect.element(line).toBeVisible();
    expect(line.element()).toHaveProperty("message", "This style is no longer available.");
    expect(location.pathname).toBe(tab);
    expect(dialog().query()).toBeNull();
    await openEditor();
    expect(line.query()).toBeNull();
  });

  it("a redraw between Cancel and the address changing does not reopen the window", async () => {
    const { back } = visit(tab);
    const { el } = await mount();
    await openEditor();
    await expect.element(shown("Use venue default")).toBeVisible();
    back.mockImplementation(() => {});
    await press("Cancel");
    await expect.poll(() => back.mock.calls.length).toBe(1);
    el.disabled = true;
    await el.updateComplete;
    el.disabled = false;
    await el.updateComplete;
    expect(location.pathname).toBe(`${tab}/style/venue-default`);
    expect(modalOf(el)).toBeNull();
  });

  it("opens here without touching another menu's address", async () => {
    const other = "/menus/menu/dinner/view/customer-menu/style/terrace";
    visit(other);
    await mount({ others: [terrace] });
    await openEditor();
    await expect.element(shown("Use venue default")).toBeVisible();
    await press("Cancel");
    await expect.element(dialog()).not.toBeInTheDocument();
    expect(location.pathname).toBe(other);
  });
});

it("keeps capitals and dish lines in the draft and saves the selected settings", async () => {
  const { saveCustomerStyle } = await mount({
    getCustomerStyle: async () => stored({}, []),
    print: DEFAULT_CUSTOMER_MENU_PRINT,
  });
  await openEditor();
  await expect.element(page.getByText("This menu has never been published.")).toBeVisible();
  await expect
    .element(page.getByRole("radio", { name: "Paper", exact: true }))
    .not.toBeInTheDocument();
  await expect.element(saveButton()).toBeDisabled();
  await page.getByRole("radio", { name: "CAPITALS", exact: true }).click();
  await page.getByRole("radio", { name: "Between dishes", exact: true }).click();
  await expect.element(saveButton()).toBeEnabled();
  await saveButton().click();
  await expect
    .poll(() => saveCustomerStyle.mock.calls[0]?.[2])
    .toEqual({
      uppercaseNames: true,
      dishLines: true,
    });
});

it("previews a real uploaded font, keeps it on a bad replacement and discards it on Cancel", async () => {
  const url = new URL("../assets/google-sans-medium-latin.woff2", import.meta.url);
  const file = new File([await (await fetch(url)).arrayBuffer()], "Menu face.woff2", {
    type: "font/woff2",
  });
  const { el, saveCustomerStyle } = await mount({
    getCustomerStyle: async () => stored({}, []),
    getCustomerPreview: async () => ({ state: "published", menu: published().menu }),
  });
  await openEditor();
  const picker = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
    "wt-file-input[name=headingFontFile]",
  )!;
  expect(picker).not.toBeNull();
  chooseFiles(picker, file);
  await expect.element(saveButton()).toBeEnabled();
  await expect
    .poll(() =>
      [...document.fonts].some(
        (face) => face.family.startsWith("Waitron-menu-") && face.status === "loaded",
      ),
    )
    .toBe(true);
  chooseFiles(picker, new File(["invalid"], "Broken.woff2"));
  await expect
    .element(page.getByText(/single WOFF2 font.*current font stays in use/i))
    .toBeVisible();
  expect(picker.files[0]?.name).toBe("Menu face.woff2");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(dialog()).not.toBeInTheDocument();
  await openEditor();
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
      "wt-file-input[name=headingFontFile]",
    )!.files,
  ).toEqual([]);
  expect(saveCustomerStyle).not.toHaveBeenCalled();
});

it("uses the same Spanish term for fonts in the selectors, uploads and licence note", async () => {
  setLocale("es");
  const { el } = await mount();
  await page.getByRole("link", { name: t("customer_menu.style.change"), exact: true }).click();
  await expect
    .element(page.getByRole("dialog", { name: t("customer_menu.style.heading") }))
    .toBeVisible();
  const headings = el.shadowRoot!.querySelector("wt-combobox[name=headingFont]")!;
  const text = el.shadowRoot!.querySelector("wt-combobox[name=textFont]")!;
  expect.soft(headings.getAttribute("label")).toMatch(/^Fuente /);
  expect.soft(text.getAttribute("label")).toMatch(/^Fuente /);
  expect(
    page.getByText(t("customer_menu.style.headingFontUpload"), { exact: true }).query()
      ?.textContent,
  ).toContain("fuente");
  expect(
    page.getByText(t("customer_menu.style.textFontUpload"), { exact: true }).query()?.textContent,
  ).toContain("fuente");
  expect(page.getByText(/Comprueba que la licencia/).query()?.textContent).toContain(
    "licencia de la fuente",
  );
});

it.each(["ca-ES-valencia", "gl-ES", "eu-ES"] as const)(
  "uses the same save verb for a style and the menu in %s",
  async (locale) => {
    setLocale(locale);
    await mount();
    await page.getByRole("link", { name: t("customer_menu.style.change"), exact: true }).click();
    const save = page.getByRole("button", { name: t("customer_menu.style.save"), exact: true });
    await expect.element(save).toBeVisible();
    const button = (save.element().getRootNode() as ShadowRoot).host;
    expect(button.textContent?.trim().split(" ")[0]).toBe(t("action.save"));
  },
);

it("names the font and colour controls in the Basque style editor", async () => {
  setLocale("eu-ES");
  const { el } = await mount();
  await page.getByRole("link", { name: t("customer_menu.style.change"), exact: true }).click();
  const heading = el.shadowRoot!.querySelector("wt-combobox[name=headingFont]")!;
  expect(heading.shadowRoot!.textContent).toContain("Gailuarena");
  for (const name of [
    "Aukeratu kolorea: Orriaren kolorea",
    "Berrezarri lehenetsia: Orriaren kolorea",
  ]) {
    await expect.element(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
  expect(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="headingColor"]',
    )!.hint,
  ).toContain("Lehenetsia");
});

it("leaves room around the Catalan Style action row when it wraps", async () => {
  setLocale("ca-ES");
  const viewport = [innerWidth, innerHeight] as const;
  onTestFinished(async () => {
    await page.viewport(...viewport);
  });
  await page.viewport(1280, 844);
  const { el } = await mount();
  await page.getByRole("link", { name: t("customer_menu.style.change"), exact: true }).click();
  await expect
    .element(page.getByRole("dialog", { name: t("customer_menu.style.heading") }))
    .toBeVisible();
  const root = el.shadowRoot!;
  const picker = root
    .querySelector('wt-combobox[name="customer-menu-style"]')!
    .getBoundingClientRect();
  const row = root.querySelector(".style-choice wt-button[data-own-click]")!.parentElement!;
  const actions = row.getBoundingClientRect();
  expect(row.lastElementChild!.textContent!.trim()).toBe(t("customer_menu.style.make_default"));
  expect(row.lastElementChild!.getBoundingClientRect().right).toBeCloseTo(actions.right, 0);
  const colours = root.querySelector(".fields .swatches")!.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(el).getPropertyValue("--wt-space-2"));
  expect.soft(actions.top - picker.bottom).toBeGreaterThanOrEqual(gap);
  expect(colours.top - actions.bottom).toBeGreaterThanOrEqual(gap);
});

it("shows complete Catalan font labels in the two-column Style dialog", async () => {
  setLocale("ca-ES");
  const viewport = [innerWidth, innerHeight] as const;
  const font = await loadPhoneFont();
  onTestFinished(async () => {
    document.fonts.delete(font);
    await page.viewport(...viewport);
  });
  await page.viewport(1280, 844);
  const { el } = await mount();
  el.parentElement!.style.setProperty("--wt-font-family", PHONE_FONT);
  await page.getByRole("link", { name: t("customer_menu.style.change"), exact: true }).click();
  await expect
    .element(page.getByRole("dialog", { name: t("customer_menu.style.heading") }))
    .toBeVisible();
  const fields = el.shadowRoot!.querySelectorAll('wt-combobox[name$="Font"], wt-file-input');
  expect(fields).toHaveLength(4);
  for (const field of fields) {
    const label = field.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
    expect.soft(label.scrollWidth, label.textContent).toBeLessThanOrEqual(label.clientWidth);
  }
});

it.each([1280, 1440])(
  "shows the complete Spanish font label and filename at %i px",
  async (width) => {
    setLocale("es");
    await page.viewport(width, 900);
    const name = "NotoSansMono-Regular-Latin-Menu.woff2";
    const { el } = await mount({
      getCustomerStyle: async () => stored({ headingFontFile: { hash: "ab".repeat(32), name } }),
    });
    await page.getByRole("link", { name: "Cambiar…", exact: true }).click();
    await expect
      .element(page.getByRole("dialog", { name: t("customer_menu.style.heading") }))
      .toBeVisible();
    await document.fonts.ready;
    const upload = el.shadowRoot!.querySelector("wt-file-input[name=headingFontFile]")!;
    const combo = el.shadowRoot!.querySelector("wt-combobox[name=headingFont]")!;
    const label = upload.shadowRoot!.querySelector<HTMLElement>(".field-label-text")!;
    const value = combo.shadowRoot!.querySelector<HTMLElement>("[part=value]")!;
    expect.soft(label.scrollWidth, label.textContent).toBeLessThanOrEqual(label.clientWidth);
    expect(value.textContent?.trim()).toBe(name);
    expect(value.scrollWidth, name).toBeLessThanOrEqual(value.clientWidth);
  },
);

it("explains a refused font above the size limit and keeps the saved Spanish selection", async () => {
  setLocale("es");
  const name = "Menu headings.woff2";
  const { el } = await mount({
    getCustomerStyle: async () => stored({ headingFontFile: { hash: "ab".repeat(32), name } }),
  });
  await page.getByRole("link", { name: "Cambiar…", exact: true }).click();
  await expect.element(page.getByRole("dialog")).toBeVisible();
  const picker = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
    "wt-file-input[name=headingFontFile]",
  )!;
  await expect
    .element(page.getByText(t("customer_menu.style.font_replace"), { exact: true }))
    .toBeVisible();
  chooseFiles(picker, new File([new Uint8Array(256 * 1024 + 1)], "Large.woff2"));
  await expect
    .poll(() => picker.error, { timeout: 1000 })
    .toBe("El archivo supera los 262 kB. Se mantiene la fuente actual.");
  const font = el.shadowRoot!.querySelector("wt-combobox[name=headingFont]")!;
  expect(font.shadowRoot!.querySelector("[part=value]")?.textContent?.trim()).toBe(name);
  await expect
    .element(page.getByRole("button", { name: "Guardar estilo", exact: true }))
    .toBeDisabled();
});

it.for(["en", "ca-ES"] as const)(
  "writes the font size limit in kilobytes in %s",
  async (locale) => {
    setLocale(locale);
    const { el } = await mount();
    await page.getByRole("link", { name: t("customer_menu.style.change"), exact: true }).click();
    await expect.element(page.getByRole("dialog")).toBeVisible();
    const picker = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
      "wt-file-input[name=textFontFile]",
    )!;
    expect(picker.hint).toContain(" 262 kB");
    expect(picker.hint).toBe(fill("customer_menu.style.font_format", { size: "262 kB" }));
    chooseFiles(picker, new File([new Uint8Array(256 * 1024 + 1)], "Large.woff2"));
    await expect
      .poll(() => picker.error, { timeout: 1000 })
      .toBe(fill("customer_menu.style.font_too_large", { size: "262 kB" }));
    expect(picker.error).toContain(" 262 kB.");
  },
);

it("explains when a WOFF2 file passes the metadata checks but cannot be loaded", async () => {
  const url = new URL("../assets/google-sans-medium-latin.woff2", import.meta.url);
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  bytes.fill(0, 48);
  const { el } = await mount();
  await openEditor();
  const picker = el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
    "wt-file-input[name=headingFontFile]",
  )!;
  chooseFiles(picker, new File([bytes], "Unreadable.woff2"));
  await expect
    .poll(() => picker.error, { timeout: 1000 })
    .toMatch(/couldn’t read.*current font stays in use/i);
  await expect.element(saveButton()).toBeDisabled();
});

it("previews and saves the selected logo and clears a removed draft logo", async () => {
  const logoImage = `${"ab".repeat(32)}.webp`;
  const { el, saveCustomerStyle } = await mount({
    getCustomerStyle: async () => stored({}, []),
    getCustomerPreview: async () => ({ state: "published", menu: published().menu }),
  });
  await openEditor();
  const logo = el.shadowRoot!.querySelector("dashboard-image-upload")!;
  const field = page.getByRole("group", { name: "Logo", exact: true });
  await expect.element(field, { timeout: 1000 }).toBeVisible();
  expect(field.element().contains(logo)).toBe(true);
  const choose = (image: string | null) =>
    logo.dispatchEvent(
      new CustomEvent("image-changed", { detail: { image }, bubbles: true, composed: true }),
    );
  const header = () =>
    el
      .shadowRoot!.querySelector("dashboard-menu-online-preview")
      ?.shadowRoot?.querySelector("customer-menu-page")
      ?.shadowRoot?.querySelector("header");
  await expect.poll(() => header()).toBeTruthy();
  choose(logoImage);
  await expect.poll(() => header()?.querySelector("img")).toBeTruthy();
  await expect.element(saveButton(), { timeout: 1000 }).toBeEnabled();
  choose(null);
  await expect.poll(() => header()?.querySelector("img")).toBeNull();
  await expect.element(saveButton(), { timeout: 1000 }).toBeDisabled();
  choose(logoImage);
  await expect.element(saveButton(), { timeout: 1000 }).toBeEnabled();
  await saveButton().click();
  await expect.poll(() => saveCustomerStyle.mock.calls[0]?.[2]).toEqual({ logoImage });
});

it("previews the printed sheets while editing a style in the selected language", async () => {
  await page.viewport(1280, 800);
  const logoImage = `${"ab".repeat(32)}.webp`;
  const image = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
  const { el } = await mount({
    print: { ...DEFAULT_CUSTOMER_MENU_PRINT, paper: "a5" },
    getCustomerStyle: async () => stored({ pageColor: "#fbf7ef", logoImage }, []),
    getCustomerPreview: async (_id, language, mode, logo) => {
      const preview = published(language || "en");
      return {
        ...preview,
        menu: { ...preview.menu, members: Array(35).fill(preview.menu.members[0]) },
        printPhotos:
          mode === "print" && logo
            ? {
                [logo]: { display: image, square: image },
              }
            : undefined,
      };
    },
  });
  await openEditor();
  const preview = () => el.shadowRoot!.querySelector("dashboard-menu-online-preview")?.shadowRoot;
  const frame = () => preview()?.querySelector("iframe");
  const first = () => frame()?.contentDocument?.querySelector<HTMLElement>(".sheet");
  const language = () => preview()?.querySelector("wt-combobox");
  const paper = page.getByRole("radio", { name: "Paper", exact: true });
  await expect.element(paper).toBeVisible();
  language()!.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "es" } }));
  await expect.poll(() => language()?.value).toBe("es");
  await paper.click();
  await expect.poll(() => Boolean(first()?.querySelector("header img"))).toBe(true);
  expect(frame()!.contentDocument!.documentElement.lang).toBe("es");
  await expect
    .element(page.getByRole("button", { name: "Print or save as PDF" }))
    .not.toBeInTheDocument();
  const tray = preview()!.querySelector(".paper-tray")!;
  expect(frame()!.getBoundingClientRect().width).toBeLessThan(tray.getBoundingClientRect().width);
  await page.getByRole("radio", { name: "Phone", exact: true }).click();
  await expect.poll(() => Boolean(preview()?.querySelector("customer-menu-page.phone"))).toBe(true);
  await expect.poll(() => language()?.value).toBe("es");
  await page.getByRole("radio", { name: "Computer", exact: true }).click();
  await expect
    .poll(() => Boolean(preview()?.querySelector("customer-menu-page.computer")))
    .toBe(true);
  await paper.click();

  await colourField("Page colour").fill("#ffffff");
  await expect
    .poll(
      () =>
        first() && first()!.ownerDocument.defaultView!.getComputedStyle(first()!).backgroundColor,
    )
    .toBe("rgb(255, 255, 255)");
  const upload = el.shadowRoot!.querySelector("dashboard-image-upload")!;
  upload.dispatchEvent(
    new CustomEvent("image-changed", {
      detail: { image: null },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => first()?.querySelector("header img")).toBeNull();

  const next = page.getByRole("button", { name: "Next page", exact: true });
  await expect.element(next).toBeEnabled();
  const savedFirst = first();
  const total = frame()!.contentDocument!.querySelectorAll(".sheet").length;
  await next.click();
  const second = page.getByText(`Page 2 of ${total}`, { exact: true });
  await expect.element(second).toBeInTheDocument();
  await page.getByRole("button", { name: "Save as new style…", exact: true }).click();
  const name = page.getByRole("textbox", { name: "Style name", exact: true });
  await expect.element(name).toBeVisible();
  expect(first() === savedFirst).toBe(true);
  const input = name.element();
  const focused = () => (input.getRootNode() as ShadowRoot).activeElement === input;
  await expect.poll(focused).toBe(true);
  const field = input.getBoundingClientRect();
  const window = modalOf(el).shadowRoot!.querySelector("dialog")!.getBoundingClientRect();
  expect(field.top).toBeGreaterThanOrEqual(window.top);
  expect(field.bottom).toBeLessThanOrEqual(window.bottom);
  el.shadowRoot!.querySelector<HTMLElement>('wt-input[name="pageColor"]')!.focus();
  expect(focused()).toBe(true);
  await new Promise<void>((ready) =>
    requestAnimationFrame(() => requestAnimationFrame(() => ready())),
  );
  await expect.element(second, { timeout: 1500 }).toBeInTheDocument();
  await userEvent.keyboard("Garden");
  await expect.element(name).toHaveValue("Garden");
  await expect.element(second).toBeInTheDocument();
  expect(first() === savedFirst).toBe(true);
});

it("keeps the paper preview loading until its frame document arrives", async () => {
  await page.viewport(1280, 800);
  const { el } = await mount({
    print: { ...DEFAULT_CUSTOMER_MENU_PRINT, paper: "a5", orientation: "landscape" },
    getCustomerPreview: async () => {
      const { menu } = published();
      return { state: "published", menu: { ...menu, members: Array(2).fill(menu.members[0]) } };
    },
  });
  await openEditor();
  const setAttribute = Element.prototype.setAttribute;
  const source = gate<string>();
  const hold = vi.spyOn(HTMLIFrameElement.prototype, "setAttribute").mockImplementation(function (
    this: HTMLIFrameElement,
    name,
    value,
  ) {
    if (name === "srcdoc") source.resolve(value);
    else setAttribute.call(this, name, value);
  });
  try {
    await page.getByRole("radio", { name: "Paper", exact: true }).click();
    const srcdoc = await source.promise;
    const preview = el.shadowRoot!.querySelector("dashboard-menu-online-preview")!;
    const frame = preview.shadowRoot!.querySelector("iframe")!;
    const blank = frame.contentDocument!;
    expect(blank.URL).toBe("about:blank");
    await blank.fonts.ready;
    await preview.updateComplete;
    expect(preview.shadowRoot!.querySelector('[role="status"]')?.textContent).toBe(
      "Preparing pages…",
    );
    expect(blank.querySelector(".sheet")).toBeNull();

    setAttribute.call(frame, "srcdoc", srcdoc);
    await expect.element(page.getByText("Page 1 of 2", { exact: true })).toBeInTheDocument();
  } finally {
    hold.mockRestore();
  }
});

it("keeps sheet one current when the entire paper stack fits", async () => {
  await page.viewport(390, 1000);
  const { el } = await mount({
    print: { ...DEFAULT_CUSTOMER_MENU_PRINT, paper: "a5", orientation: "landscape" },
    getCustomerPreview: async () => {
      const { menu } = published();
      return { state: "published", menu: { ...menu, members: Array(2).fill(menu.members[0]) } };
    },
  });
  await openEditor();
  await page.getByRole("radio", { name: "Paper", exact: true }).click();
  const body = modalOf(el).shadowRoot!.querySelector<HTMLElement>(".body")!;
  await expect.element(page.getByText("Page 1 of 2", { exact: true })).toBeInTheDocument();
  body.scrollTop = body.scrollHeight;
  await new Promise<void>((ready) =>
    requestAnimationFrame(() => requestAnimationFrame(() => ready())),
  );
  await expect
    .element(page.getByText("Page 1 of 2", { exact: true }), { timeout: 1000 })
    .toBeInTheDocument();
  await expect.element(page.getByRole("button", { name: "Next page" })).not.toBeInTheDocument();
});

it("focuses the logo control when a style save refuses its image", async () => {
  const { el } = await mount({
    getCustomerStyle: async () => stored({}, []),
    saveCustomerStyle: async () => {
      throw { code: "management.request_invalid", params: { field: "logoImage" } };
    },
  });
  await openEditor();
  const logo = el.shadowRoot!.querySelector("dashboard-image-upload")!;
  logo.dispatchEvent(
    new CustomEvent("image-changed", {
      detail: { image: `${"ab".repeat(32)}.webp` },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.element(saveButton(), { timeout: 1000 }).toBeEnabled();
  await saveButton().click();
  const message = page.getByText("This logo is unavailable.", { exact: true });
  await expect.element(message, { timeout: 1000 }).toBeVisible();
  await expect
    .poll(() => logo.shadowRoot?.activeElement?.getAttribute("data-test"))
    .toBe("replace-image");
  const replace = logo.shadowRoot!.querySelector('[data-test="replace-image"]')!;
  await expect
    .element(page.elementLocator(replace.shadowRoot!.querySelector("button")!), { timeout: 1000 })
    .toHaveAccessibleDescription("This logo is unavailable.");
  expect(message.elements()).toHaveLength(1);
  const line = logo.shadowRoot!.querySelector('[data-test="image-error"]');
  expect(line).toBe(message.element());
  const remove = logo.shadowRoot!.querySelector('[data-test="remove-image"]')!;
  const gap = line!.getBoundingClientRect().top - remove.getBoundingClientRect().bottom;
  expect(gap).toBeCloseTo(4);
});

it("shows a single logo refusal while saving a named style copy", async () => {
  const { el } = await mount({
    saveCustomerStyle: async () => {
      throw { code: "management.request_invalid", params: { field: "logoImage" } };
    },
  });
  await openEditor();
  await page.getByRole("button", { name: "Save as new style…", exact: true }).click();
  await page.getByRole("textbox", { name: "Style name", exact: true }).fill("Garden");
  await page.getByRole("button", { name: "Save as new style", exact: true }).click();
  await expect.poll(() => formErrorOf(el)).toBe("This logo is unavailable.");
});

it.each([
  [{ code: "connection.timed_out" }, "Can't reach the box."],
  [new Error("offline"), "The customer menu style could not be loaded."],
] as const)(
  "offers Try again when the style cannot be read, and shows the style once it loads (%s)",
  async (failure, message) => {
    const retry = gate<CustomerMenuStyle>();
    const reads = [Promise.reject<CustomerMenuStyle>(failure), retry.promise];
    const { el, getCustomerStyle } = await mount({ getCustomerStyle: () => reads.shift()! });
    await openEditor();
    await expect.element(page.getByRole("alert").getByText(message)).toBeVisible();
    expect(colourField("Page colour").query()).toBeNull();
    await expect.element(saveButton()).toBeDisabled();
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-placeholder")?.checkVisibility()).toBe(true),
    );
    expect(page.getByText(message).query()).toBeNull();
    retry.resolve(stored({ pageColor: "#abcdef" }));
    await expect.element(colourField("Page colour")).toHaveValue("#abcdef");
    expect(getCustomerStyle).toHaveBeenLastCalledWith("menu");
    expect(el.shadowRoot!.querySelector(".style-name")?.textContent).toContain("Default");
  },
);

it("does not apply a style read that finishes after the dialog was removed", async () => {
  const read = gate<CustomerMenuStyle>();
  const { el } = await mount({ getCustomerStyle: () => read.promise });
  el.remove();
  read.resolve(stored());
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector(".style-name")).toBeNull();
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("wt-button")!.disabled,
  ).toBe(true);
});

it("does not record a failed style read that finishes after the dialog was removed", async () => {
  const read = gate<CustomerMenuStyle>();
  const { el } = await mount({ getCustomerStyle: () => read.promise });
  el.remove();
  read.reject({ code: "connection.failed" });
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>("wt-button")!.disabled,
  ).toBe(true);
});

it("refuses a colour code that is not #rrggbb beside its field, and saves once it is corrected", async () => {
  const { el, saveCustomerStyle, saved } = await mount();
  await openEditor();
  const picker = el.shadowRoot!.querySelector<HTMLInputElement>('input[name="pageColor-picker"]')!;
  const defaultPage = await (async () => {
    await colourField("Page colour").fill("");
    await expect.element(saveButton()).toBeEnabled();
    return picker.value;
  })();
  await colourField("Page colour").fill("#12");
  await expect.element(colourField("Page colour")).not.toHaveAttribute("aria-invalid", "true");
  expect(picker.value).toBe(defaultPage);
  await saveButton().click();
  await expect.element(colourField("Page colour")).toHaveAttribute("aria-invalid", "true");
  await expect.element(page.getByText("This colour code is invalid.")).toBeVisible();
  expect(await dialogMessageOf(modalOf(el))).toBe("");
  const field = colourField("Page colour").element();
  expect((field.getRootNode() as ShadowRoot).activeElement).toBe(field);
  await expect.element(saveButton()).toBeDisabled();
  expect(saveCustomerStyle).not.toHaveBeenCalled();
  await colourField("Page colour").fill("#FFFFFF");
  await expect.element(colourField("Page colour")).not.toHaveAttribute("aria-invalid", "true");
  await expect.element(saveButton()).toBeEnabled();
  await saveButton().click();
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(saveCustomerStyle).toHaveBeenCalledExactlyOnceWith(
    "menu",
    defaultStyleId,
    {
      pageColor: "#ffffff",
      textColor: "#222222",
    },
    undefined,
  );
  expect(saved).toHaveBeenCalledOnce();
});

it.each(["use the clear button", "erase the code"])(
  "saves the default when you %s",
  async (action) => {
    const { saveCustomerStyle } = await mount();
    await openEditor();
    if (action === "use the clear button") {
      const clear = page.getByRole("button", { name: "Restore default: Text colour" });
      await expect.element(clear, { timeout: 1_500 }).toBeVisible();
      await clear.click();
    } else {
      await colourField("Text colour").fill("");
    }
    await expect.element(colourField("Text colour")).not.toHaveAttribute("aria-invalid", "true");
    await expect
      .element(colourField("Text colour"))
      .toHaveAttribute("placeholder", "Default · #231F20");
    await saveButton().click();
    await expect.element(dialog()).not.toBeInTheDocument();
    expect(saveCustomerStyle).toHaveBeenCalledOnce();
    const sent = saveCustomerStyle.mock.calls[0]![2];
    expect(sent).toEqual({ pageColor: "#fbf7ef" });
    expect(sent.textColor).toBeUndefined();
  },
);

it("shows a colour refusal beside its field and clears it once the colour is edited", async () => {
  const refusal = { code: "management.request_invalid", params: { field: "headingColor" } };
  const { el, saved } = await mount({
    saveCustomerStyle: async () => {
      throw refusal;
    },
  });
  await openEditor();
  await colourField("Heading colour").fill("#123456");
  await saveButton().click();
  await expect.element(colourField("Heading colour")).toHaveAttribute("aria-invalid", "true");
  await expect.element(page.getByText(codeMessage(refusal.code))).toBeVisible();
  await expect.element(colourField("Page colour")).not.toHaveAttribute("aria-invalid", "true");
  expect(await dialogMessageOf(modalOf(el))).toBe("");
  await expect.element(dialog()).toBeVisible();
  expect(saved).not.toHaveBeenCalled();
  await colourField("Heading colour").fill("#123457");
  await expect.element(colourField("Heading colour")).not.toHaveAttribute("aria-invalid", "true");
  expect(await dialogMessageOf(modalOf(el))).toBe("");
});

it("shows a refusal that names no colour at the bottom and clears it once the draft is edited", async () => {
  const { el, saveCustomerStyle } = await mount({
    saveCustomerStyle: async () => {
      throw { code: "connection.failed" };
    },
  });
  await openEditor();
  await colourField("Page colour").fill("#ffffff");
  await saveButton().click();
  await vi.waitFor(async () =>
    expect(await dialogMessageOf(modalOf(el))).toBe(codeMessage("connection.failed")),
  );
  for (const name of ["Page colour", "Text colour", "Heading colour"])
    await expect.element(colourField(name)).not.toHaveAttribute("aria-invalid", "true");
  await expect.element(colourField("Page colour")).toHaveValue("#ffffff");
  await expect.element(saveButton()).toBeEnabled();
  expect(saveCustomerStyle).toHaveBeenCalledOnce();
  await colourField("Page colour").fill("#fffffe");
  await vi.waitFor(async () => expect(await dialogMessageOf(modalOf(el))).toBe(""));
});

it("saves a chosen heading font and keeps the editor open while choosing it", async () => {
  const { saveCustomerStyle } = await mount();
  await openEditor();
  await page.getByRole("combobox", { name: "Heading font" }).click();
  await page.getByRole("option", { name: "Serif", exact: true }).click();
  await expect.element(dialog()).toBeVisible();
  await expect.element(saveButton()).toBeEnabled();
  await saveButton().click();
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(saveCustomerStyle).toHaveBeenCalledExactlyOnceWith(
    "menu",
    defaultStyleId,
    {
      pageColor: "#fbf7ef",
      textColor: "#222222",
      headingFont: "serif",
    },
    undefined,
  );
});

it("ignores a wt-close that bubbles up from inside the editor", async () => {
  const { el } = await mount();
  await openEditor();
  const inner = el.shadowRoot!.querySelector("wt-combobox")!;
  inner.dispatchEvent(new CustomEvent("wt-close", { bubbles: true, composed: true }));
  await el.updateComplete;
  await expect.element(dialog()).toBeVisible();
  expect(modalOf(el)).not.toBeNull();
});

it("warns when the heading colour is hard to read on the page colour", async () => {
  await mount();
  await openEditor();
  const warning = page.getByText("Headings may be hard to read on this page colour.");
  await colourField("Page colour").fill("#ffffff");
  await colourField("Heading colour").fill("#111111");
  await expect.element(warning).not.toBeInTheDocument();
  await colourField("Heading colour").fill("#eeeeee");
  await expect.element(warning).toBeVisible();
});

it("joins affected menu names in Galician", async () => {
  setLocale("gl-ES");
  const { el } = await mount({
    getCustomerStyle: async () =>
      stored({}, [
        { id: "lunch", name: "Lunch" },
        { id: "dinner", name: "Dinner" },
      ]),
  });
  await page.getByRole("link", { name: t("customer_menu.style.change"), exact: true }).click();
  await expect
    .element(page.getByRole("button", { name: t("customer_menu.style.save"), exact: true }))
    .toBeVisible();
  expect(el.shadowRoot!.textContent).toContain("Lunch e Dinner");
});

it("names no other menu when the style is used by this menu alone", async () => {
  await mount({ getCustomerStyle: async () => stored(undefined, []) });
  await openEditor();
  await expect.element(colourField("Page colour")).toHaveValue("#fbf7ef");
  expect(page.getByText(/Saving also changes/).query()).toBeNull();
});

it("saves on Enter in a colour field", async () => {
  const { saveCustomerStyle, saved } = await mount();
  await openEditor();
  await colourField("Page colour").fill("#ffffff");
  await userEvent.keyboard("{Enter}");
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(saveCustomerStyle).toHaveBeenCalledExactlyOnceWith(
    "menu",
    defaultStyleId,
    {
      pageColor: "#ffffff",
      textColor: "#222222",
    },
    undefined,
  );
  expect(saved).toHaveBeenCalledOnce();
});

it("ignores a scripted second Save click and a scripted font change on the disabled controls while a save is in flight", async () => {
  const written = gate<CustomerMenuStyle>();
  const { el, saveCustomerStyle } = await mount({ saveCustomerStyle: () => written.promise });
  await openEditor();
  await colourField("Page colour").fill("#ffffff");
  await saveButton().click();
  expect(saveCustomerStyle).toHaveBeenCalledOnce();
  el.shadowRoot!.querySelector<HTMLElement>("[data-save-style]")!.click();
  const font = el.shadowRoot!.querySelector<HTMLElement & { value: string }>(
    'wt-combobox[name="headingFont"]',
  )!;
  font.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "serif" }, bubbles: true, composed: true }),
  );
  written.reject({ code: "connection.failed" });
  await vi.waitFor(async () =>
    expect(await dialogMessageOf(modalOf(el))).toBe(codeMessage("connection.failed")),
  );
  expect(saveCustomerStyle).toHaveBeenCalledOnce();
  await el.updateComplete;
  expect(font.value).toBe("system");
});

it("does not announce a save that finishes after the dialog was removed", async () => {
  const written = gate<CustomerMenuStyle>();
  const { el, saved } = await mount({ saveCustomerStyle: () => written.promise });
  await openEditor();
  await colourField("Page colour").fill("#ffffff");
  await saveButton().click();
  el.remove();
  written.resolve(stored({ pageColor: "#ffffff" }));
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  expect(saved).not.toHaveBeenCalled();
  expect(modalOf(el).open).toBe(true);
});

it("does not show a refusal for a save that ends after the dialog was removed", async () => {
  const written = gate<CustomerMenuStyle>();
  const { el } = await mount({ saveCustomerStyle: () => written.promise });
  await openEditor();
  await colourField("Page colour").fill("#ffffff");
  await saveButton().click();
  el.remove();
  written.reject({ code: "connection.failed" });
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  expect(formErrorOf(el)).toBeFalsy();
});

it("fills the colour code from the colour picker and saves the picked colour", async () => {
  const { el, saveCustomerStyle } = await mount();
  await openEditor();
  const picker = el.shadowRoot!.querySelector<HTMLInputElement>('input[name="textColor-picker"]')!;
  picker.value = "#00aa55";
  picker.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await expect.element(colourField("Text colour")).toHaveValue("#00aa55");
  await saveButton().click();
  await expect.element(dialog()).not.toBeInTheDocument();
  expect(saveCustomerStyle).toHaveBeenCalledExactlyOnceWith(
    "menu",
    defaultStyleId,
    {
      pageColor: "#fbf7ef",
      textColor: "#00aa55",
    },
    undefined,
  );
});

it("shows a heading font refusal on the heading font upload while editing the style", async () => {
  const { el } = await mount({
    saveCustomerStyle: async () => {
      throw { code: "management.request_invalid", params: { field: "headingFontFile" } };
    },
  });
  await openEditor();
  await colourField("Page colour").fill("#ffffff");
  await saveButton().click();
  await expect
    .element(page.getByText(t("customer_menu.style.font_invalid"), { exact: true }))
    .toBeVisible();
  const picker = (name: string) =>
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
      `wt-file-input[name=${name}]`,
    )!;
  const heading = picker("headingFontFile");
  expect(heading.error).toBe(t("customer_menu.style.font_invalid"));
  expect(heading.shadowRoot!.querySelector("input[type=file]")!.getAttribute("aria-invalid")).toBe(
    "true",
  );
  expect(heading.shadowRoot!.querySelector("[data-error]")!.textContent).toBe(
    t("customer_menu.style.font_invalid"),
  );
  expect(picker("textFontFile").error).toBe("");
  expect(await dialogMessageOf(modalOf(el))).toBe("");
  expect(formErrorOf(el)).not.toBe(t("customer_menu.style.font_invalid"));
});

it("shows a font refusal as the form's message while naming a style copy", async () => {
  const { el } = await mount({
    saveCustomerStyle: async () => {
      throw { code: "management.request_invalid", params: { field: "textFontFile" } };
    },
  });
  await openEditor();
  await page.getByRole("button", { name: "Save as new style…", exact: true }).click();
  await page.getByRole("textbox", { name: "Style name", exact: true }).fill("Garden");
  await page.getByRole("button", { name: "Save as new style", exact: true }).click();
  await expect.poll(() => formErrorOf(el)).toBe(t("customer_menu.style.font_invalid"));
});

it("saves an uploaded heading font as its file name and bytes, leaving the text font alone", async () => {
  const url = new URL("../assets/google-sans-medium-latin.woff2", import.meta.url);
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const file = new File([bytes], "Menu face.woff2", { type: "font/woff2" });
  const { el, saveCustomerStyle } = await mount({ getCustomerStyle: async () => stored({}, []) });
  await openEditor();
  chooseFiles(
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-file-input"]>(
      "wt-file-input[name=headingFontFile]",
    )!,
    file,
  );
  await expect.element(saveButton()).toBeEnabled();
  await saveButton().click();
  await expect.poll(() => saveCustomerStyle.mock.calls.length).toBe(1);
  const sent = saveCustomerStyle.mock.calls[0]![2] as CustomerMenuStyleInput;
  expect(sent.headingFontFile).toEqual({
    name: "Menu face.woff2",
    base64: btoa(bytes.reduce((text, byte) => text + String.fromCharCode(byte), "")),
  });
  expect("textFontFile" in sent).toBe(false);
});

it("removes a saved uploaded font when a built-in font is chosen instead", async () => {
  const { el, saveCustomerStyle } = await mount({
    getCustomerStyle: async () =>
      stored({ headingFontFile: { hash: "ab".repeat(32), name: "Old face.woff2" } }, []),
  });
  await openEditor();
  await chooseOption(el.shadowRoot!.querySelector("wt-combobox[name=headingFont]")!, "serif");
  await expect.element(saveButton()).toBeEnabled();
  await saveButton().click();
  await expect.poll(() => saveCustomerStyle.mock.calls.length).toBe(1);
  const sent = saveCustomerStyle.mock.calls[0]![2] as CustomerMenuStyleInput;
  expect(sent.headingFontFile).toBeNull();
  expect(sent.headingFont).toBe("serif");
});
