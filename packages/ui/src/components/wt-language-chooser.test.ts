import { html } from "lit";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, host, mount, mountInShadowRoot } from "../test-helpers.js";
import type { DataTableColumn, WtDataTable } from "./wt-data-table.js";
import "./wt-data-table.js";
import { WtLanguageChooser } from "./wt-language-chooser.js";
import "./wt-row-actions.js";

const twoLocales = async () => [
  { code: "es-ES", label: "Español (servidor)" },
  { code: "en-GB", label: "English (server)" },
];

async function mountChooser(props: Partial<WtLanguageChooser> = {}): Promise<WtLanguageChooser> {
  const el = (await mount("<wt-language-chooser></wt-language-chooser>")) as WtLanguageChooser;
  Object.assign(el, props);
  await el.updateComplete;
  return el;
}

const triggerOf = (el: WtLanguageChooser) =>
  el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    '[data-test="lang-trigger"]',
  )!;
const menuOf = (el: WtLanguageChooser) =>
  el.shadowRoot!.querySelector<HTMLElement>('[role="menu"]');
const popupOf = (el: WtLanguageChooser) =>
  el
    .shadowRoot!.querySelector("wt-row-actions")!
    .shadowRoot!.querySelector<HTMLElement>("[popover]")!;
const optionOf = (el: WtLanguageChooser, code: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(`[data-test="lang-${code}"]`);
const innerTriggerOf = (el: WtLanguageChooser) =>
  triggerOf(el).shadowRoot!.querySelector("button")!;
const nameOf = (el: WtLanguageChooser) =>
  triggerOf(el).querySelector('[part="name"]')!.textContent!.trim();
const codePartOf = (el: WtLanguageChooser) =>
  triggerOf(el).querySelector<HTMLElement>('[part="code"]')!;
const namePartOf = (el: WtLanguageChooser) =>
  triggerOf(el).querySelector<HTMLElement>('[part="name"]')!;
/** Only the drawn short code, without the visually hidden copy of the name beside it. */
const codeTextOf = (el: WtLanguageChooser) =>
  codePartOf(el).querySelector(".code-text")!.textContent!.trim();
const hiddenNameOf = (el: WtLanguageChooser) =>
  codePartOf(el).querySelector<HTMLElement>(".visually-hidden")!;
/** The element holding focus, followed through every open shadow root. */
function deepActive(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** The first open awaits `loadLocales()` before flipping `open`, so one `updateComplete` is not enough. */
async function settle(el: WtLanguageChooser): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve));
  await el.updateComplete;
}

async function open(el: WtLanguageChooser): Promise<void> {
  triggerOf(el).click();
  await settle(el);
}

const viewport = { width: window.innerWidth, height: window.innerHeight };
afterEach(async () => {
  await page.viewport(viewport.width, viewport.height);
  cleanup();
});

describe("wt-language-chooser", () => {
  it("registers as a custom element", () => {
    expect(customElements.get("wt-language-chooser")).toBe(WtLanguageChooser);
  });

  it("is collapsed and lazy: it names the active language and fetches nothing until opened", async () => {
    const loadLocales = vi.fn(twoLocales);
    const el = await mountChooser({ active: "es-ES", loadLocales });

    expect(loadLocales).not.toHaveBeenCalled();
    expect(menuOf(el)).toBeNull();
    // Before the list loads, the name comes from the languages every app supports.
    expect(nameOf(el)).toBe("Español");
    expect(triggerOf(el).querySelector("wt-icon")?.getAttribute("name")).toBe("chevron-down");

    await open(el);
    expect(loadLocales).toHaveBeenCalledTimes(1);
    expect(menuOf(el)).not.toBeNull();
    expect(optionOf(el, "es-ES")!.textContent!.trim()).toBe("Español (servidor)");
    expect(optionOf(el, "en-GB")!.textContent!.trim()).toBe("English (server)");
    // Once loaded, the trigger reads the loaded name.
    expect(nameOf(el)).toBe("Español (servidor)");
  });

  it("moves a long list above a low trigger and keeps it scrollable within the viewport", async () => {
    await page.viewport(390, 500);
    const el = await mountChooser({
      active: "en-GB",
      loadLocales: async () =>
        [
          "English",
          "Español",
          "Català",
          "Galego",
          "Euskara",
          "Français",
          "Deutsch",
          "Italiano",
          "Português",
          "Nederlands",
          "Polski",
        ].map((label, index) => ({ code: index === 0 ? "en-GB" : `language-${index}`, label })),
    });
    el.style.position = "fixed";
    el.style.bottom = "30px";
    await open(el);
    const menu = popupOf(el);
    expect(menu.getBoundingClientRect().bottom).toBeLessThan(
      triggerOf(el).getBoundingClientRect().top,
    );
    expect(menu.getBoundingClientRect().top).toBeGreaterThanOrEqual(8);
    expect(menu.scrollHeight).toBeGreaterThan(menu.clientHeight);
    menu.scrollTop = menu.scrollHeight;
    expect(menu.scrollTop).toBeGreaterThan(0);
  });

  it("tells a screen reader the trigger opens a menu, and whether it is open, on the inner button", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    const trigger = triggerOf(el);
    const inner = trigger.shadowRoot!.querySelector("button")!;
    await trigger.updateComplete;
    expect(inner.getAttribute("aria-haspopup")).toBe("menu");
    expect(inner.getAttribute("aria-expanded")).toBe("false");

    await open(el);
    await trigger.updateComplete;
    expect(inner.getAttribute("aria-expanded")).toBe("true");

    await open(el);
    await trigger.updateComplete;
    expect(inner.getAttribute("aria-expanded")).toBe("false");
  });

  it("fetches once: closing and re-opening does not fetch again", async () => {
    const loadLocales = vi.fn(twoLocales);
    const el = await mountChooser({ active: "es-ES", loadLocales });

    await open(el);
    await open(el);
    expect(menuOf(el)).toBeNull();
    await open(el);

    expect(loadLocales).toHaveBeenCalledTimes(1);
    expect(menuOf(el)).not.toBeNull();
  });

  it("a pick closes the menu and sends wt-locale-selected with the code, leaving the language to its parent", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    await open(el);

    const heard: CustomEvent<{ code: string }>[] = [];
    el.addEventListener("wt-locale-selected", (e) =>
      heard.push(e as CustomEvent<{ code: string }>),
    );
    optionOf(el, "en-GB")!.click();
    await el.updateComplete;

    expect(heard).toHaveLength(1);
    expect(heard[0]!.bubbles).toBe(true);
    expect(heard[0]!.composed).toBe(true);
    expect(heard[0]!.detail).toEqual({ code: "en-GB" });
    expect(el.active).toBe("es-ES");
    expect(menuOf(el)).toBeNull();
  });

  it("does not let the option's own click escape the component", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    await open(el);
    let clicks = 0;
    host.addEventListener("click", () => clicks++);

    optionOf(el, "en-GB")!.click();

    expect(clicks).toBe(0);
  });

  it("wt-locale-selected crosses shadow boundaries, so an ancestor outside a wrapping shadow root hears it", async () => {
    const el = (await mountInShadowRoot(
      "<wt-language-chooser active='es-ES'></wt-language-chooser>",
    )) as WtLanguageChooser;
    el.loadLocales = twoLocales;
    await open(el);
    let code: string | undefined;
    document.addEventListener(
      "wt-locale-selected",
      (e) => (code = (e as CustomEvent<{ code: string }>).detail.code),
      { once: true },
    );

    optionOf(el, "en-GB")!.click();

    expect(code).toBe("en-GB");
  });

  it("marks the active option, and follows its parent when the active language changes", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    await open(el);
    expect(optionOf(el, "es-ES")!.getAttribute("aria-checked")).toBe("true");
    expect(optionOf(el, "en-GB")!.getAttribute("aria-checked")).toBe("false");
    const spanishCheck = optionOf(el, "es-ES")!.querySelector('wt-icon[name="choice-check"]');
    const englishCheck = optionOf(el, "en-GB")!.querySelector('wt-icon[name="choice-check"]');
    expect(spanishCheck).not.toBeNull();
    expect(englishCheck).not.toBeNull();
    expect(getComputedStyle(spanishCheck!).visibility).toBe("visible");
    expect(getComputedStyle(englishCheck!).visibility).toBe("hidden");

    const resizeErrors: string[] = [];
    const onError = ({ message }: ErrorEvent) => {
      if (message.includes("ResizeObserver")) resizeErrors.push(message);
    };
    window.addEventListener("error", onError);
    try {
      el.active = "en-GB";
      await el.updateComplete;
      expect(nameOf(el)).toBe("English (server)");
      expect(optionOf(el, "es-ES")!.getAttribute("aria-checked")).toBe("false");
      expect(optionOf(el, "en-GB")!.getAttribute("aria-checked")).toBe("true");
      expect(getComputedStyle(spanishCheck!).visibility).toBe("hidden");
      expect(getComputedStyle(englishCheck!).visibility).toBe("visible");
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      expect(resizeErrors).toEqual([]);
    } finally {
      window.removeEventListener("error", onError);
    }
  });

  it("reads the active language from its attribute too", async () => {
    const el = (await mount(
      '<wt-language-chooser active="en-GB"></wt-language-chooser>',
    )) as WtLanguageChooser;
    expect(nameOf(el)).toBe("English");
  });

  it("a failed load stays closed, raises no unhandled rejection, and the next open tries again", async () => {
    const rejections: unknown[] = [];
    const onRejection = (event: PromiseRejectionEvent): void => {
      rejections.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener("unhandledrejection", onRejection);
    try {
      const loadLocales = vi.fn().mockRejectedValue({ code: "server.internal" });
      const el = await mountChooser({ active: "es-ES", loadLocales });
      const trigger = triggerOf(el);

      await open(el);
      // Give an unhandled-rejection notification time to surface.
      await settle(el);
      await trigger.updateComplete;

      expect(loadLocales).toHaveBeenCalledTimes(1);
      expect(menuOf(el)).toBeNull();
      expect(trigger.shadowRoot!.querySelector("button")!.getAttribute("aria-expanded")).toBe(
        "false",
      );
      expect(rejections).toEqual([]);

      loadLocales.mockResolvedValue([{ code: "en-GB", label: "English" }]);
      await open(el);
      expect(loadLocales).toHaveBeenCalledTimes(2);
      expect(menuOf(el)).not.toBeNull();
    } finally {
      window.removeEventListener("unhandledrejection", onRejection);
    }
  });

  it("offers every language the apps support when it is given no list", async () => {
    const el = await mountChooser({ active: "es-ES" });
    await open(el);
    const options = [...el.shadowRoot!.querySelectorAll('[role="menuitemradio"]')];
    expect(options.map((option) => option.getAttribute("data-test"))).toEqual([
      "lang-es-ES",
      "lang-en-GB",
      "lang-ca-ES",
      "lang-ca-ES-valencia",
      "lang-gl-ES",
    ]);
    expect(options.map((option) => option.textContent!.trim())).toEqual([
      "Español",
      "English",
      "Català",
      "Valencià",
      "Galego",
    ]);
  });

  it("names a language nobody has labelled by its code", async () => {
    const el = await mountChooser({ active: "fr-FR", loadLocales: twoLocales });
    expect(nameOf(el)).toBe("fr-FR");
    await open(el);
    expect(nameOf(el)).toBe("fr-FR");
  });

  it("takes its place in the page's flow, between what comes before and after it", async () => {
    await page.viewport(390, 844);
    await mount(
      '<div><p class="before">Before</p><wt-language-chooser active="es-ES"></wt-language-chooser><p class="after">After</p></div>',
    );
    const el = host.querySelector<WtLanguageChooser>("wt-language-chooser")!;
    await el.updateComplete;
    expect(getComputedStyle(el).position).toBe("static");

    const own = el.getBoundingClientRect();
    const before = host.querySelector(".before")!.getBoundingClientRect();
    const after = host.querySelector(".after")!.getBoundingClientRect();
    expect(own.top).toBeGreaterThanOrEqual(before.bottom);
    expect(after.top).toBeGreaterThanOrEqual(own.bottom);
    const trigger = triggerOf(el).getBoundingClientRect();
    expect(trigger.top).toBeGreaterThanOrEqual(own.top);
    expect(trigger.bottom).toBeLessThanOrEqual(own.bottom);
  });

  it("at the trailing end of a top bar, opens its menu downwards, aligned to the trigger's trailing edge, on screen, over what follows", async () => {
    await page.viewport(390, 844);
    await mount(
      '<div><header style="display: flex; justify-content: space-between; align-items: center; padding-inline: var(--wt-space-3)"><span>Waitron</span><wt-language-chooser active="en-GB"></wt-language-chooser></header><main style="position: relative; height: 400px; background: var(--wt-color-bg)"><button>Below</button></main></div>',
    );
    const el = host.querySelector<WtLanguageChooser>("wt-language-chooser")!;
    el.loadLocales = twoLocales;
    await el.updateComplete;
    const trigger = triggerOf(el).getBoundingClientRect();
    expect(window.innerWidth - trigger.right).toBeLessThanOrEqual(32);

    await open(el);
    const menu = popupOf(el).getBoundingClientRect();
    expect(menu.top).toBeGreaterThanOrEqual(trigger.bottom);
    expect(Math.abs(menu.right - trigger.right)).toBeLessThanOrEqual(1);
    expect(menu.left).toBeGreaterThanOrEqual(0);
    expect(menu.right).toBeLessThanOrEqual(window.innerWidth);

    const option = optionOf(el, "es-ES")!.getBoundingClientRect();
    const x = option.left + option.width / 2;
    const y = option.top + option.height / 2;
    expect(y).toBeGreaterThan(host.querySelector("main")!.getBoundingClientRect().top);
    expect(document.elementFromPoint(x, y)).toBe(el);
    expect(el.shadowRoot!.elementFromPoint(x, y)).toBe(optionOf(el, "es-ES"));
  });

  it("opened over a table whose pinned column sits right under the bar, every option is still the thing a press reaches", async () => {
    await page.viewport(390, 844);
    await mount(
      '<div><header style="display: flex; justify-content: space-between; align-items: center"><span>Waitron</span><wt-language-chooser active="en-GB"></wt-language-chooser></header><main><wt-data-table aria-label="Products" style="display: block; width: 100%"></wt-data-table></main></div>',
    );
    const wide = "A long cell that keeps the table wider than the page";
    type Row = { id: string; name: string };
    const table = host.querySelector<WtDataTable<Row>>("wt-data-table")!;
    Object.assign(table, {
      rows: ["a", "b", "c", "d"].map((id) => ({ id, name: `${id}: ${wide}` })),
      rowKey: (row: Row) => row.id,
      columns: [
        { key: "name", label: "Name", cell: (row: Row) => row.name },
        {
          key: "actions",
          label: "Actions",
          pinned: "end",
          cell: () => html`<button>Edit</button>`,
        },
      ] satisfies DataTableColumn<Row>[],
    });
    await table.updateComplete;
    const el = host.querySelector<WtLanguageChooser>("wt-language-chooser")!;
    el.loadLocales = twoLocales;
    await open(el);

    const pinned = [...table.shadowRoot!.querySelectorAll('[data-pinned="end"]')].map((cell) =>
      cell.getBoundingClientRect(),
    );
    for (const code of ["es-ES", "en-GB"]) {
      const option = optionOf(el, code)!.getBoundingClientRect();
      const y = option.top + option.height / 2;
      const under = pinned.find((cell) => y >= cell.top && y <= cell.bottom);
      // The precondition that makes this a test: the pinned column runs under part of the option.
      expect(under, code).toBeDefined();
      expect(under!.left, code).toBeLessThan(option.right);
      const x = (Math.max(option.left, under!.left) + Math.min(option.right, under!.right)) / 2;
      expect(document.elementFromPoint(x, y), code).toBe(el);
      expect(el.shadowRoot!.elementFromPoint(x, y), code).toBe(optionOf(el, code));
    }
  });

  it("shows the full name on the trigger and hides the short code, by default", async () => {
    const el = await mountChooser({ active: "en-GB", loadLocales: twoLocales });
    expect(nameOf(el)).toBe("English");
    expect(codeTextOf(el)).toBe("EN");
    await triggerOf(el).updateComplete;
    await expect.element(page.elementLocator(innerTriggerOf(el))).toHaveAccessibleName("English");
    expect(getComputedStyle(namePartOf(el)).display).not.toBe("none");
    expect(getComputedStyle(codePartOf(el)).display).toBe("none");

    el.active = "es-ES";
    await el.updateComplete;
    expect(codeTextOf(el)).toBe("ES");
  });

  it("names the trigger with the full language name, for a screen reader, on the inner button", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    await triggerOf(el).updateComplete;
    await expect.element(page.elementLocator(innerTriggerOf(el))).toHaveAccessibleName("Español");

    await open(el);
    await triggerOf(el).updateComplete;
    await expect
      .element(page.elementLocator(innerTriggerOf(el)))
      .toHaveAccessibleName("Español (servidor)");
  });

  it("a page's ::part rules swap the name for the code, and the trigger keeps the full name for a screen reader", async () => {
    const el = await mountChooser({ active: "en-GB", loadLocales: twoLocales });
    const style = document.createElement("style");
    style.textContent =
      "wt-language-chooser::part(name) { display: none } wt-language-chooser::part(code) { display: inline }";
    host.append(style);
    await triggerOf(el).updateComplete;

    expect(getComputedStyle(namePartOf(el)).display).toBe("none");
    expect(getComputedStyle(codePartOf(el)).display).not.toBe("none");
    expect(codePartOf(el).getBoundingClientRect().width).toBeGreaterThan(0);
    expect(codeTextOf(el)).toBe("EN");
    expect(hiddenNameOf(el).getBoundingClientRect().width).toBeLessThanOrEqual(1);
    await expect
      .element(page.elementLocator(innerTriggerOf(el)))
      .toHaveAccessibleName("EN English");
  });

  it("the same ::part rules work from the shadow root of the app that holds it", async () => {
    const el = (await mountInShadowRoot(
      "<wt-language-chooser active='es-ES'></wt-language-chooser>",
    )) as WtLanguageChooser;
    const style = document.createElement("style");
    style.textContent =
      "wt-language-chooser::part(name) { display: none } wt-language-chooser::part(code) { display: inline }";
    el.getRootNode().appendChild(style);
    await triggerOf(el).updateComplete;

    expect(getComputedStyle(namePartOf(el)).display).toBe("none");
    expect(codePartOf(el).getBoundingClientRect().width).toBeGreaterThan(0);
    expect(codeTextOf(el)).toBe("ES");
    expect(hiddenNameOf(el).getBoundingClientRect().width).toBeLessThanOrEqual(1);
    await expect
      .element(page.elementLocator(innerTriggerOf(el)))
      .toHaveAccessibleName("ES Español");
  });

  it("shortens a language nobody has labelled from its code: the language subtag, or a bare code whole, uppercased", async () => {
    const el = await mountChooser({ active: "fr-FR", loadLocales: twoLocales });
    expect(codeTextOf(el)).toBe("FR");

    el.active = "eu";
    await el.updateComplete;
    expect(nameOf(el)).toBe("eu");
    expect(codeTextOf(el)).toBe("EU");
  });

  it.each([
    ["ca-ES", "Català", "CA"],
    ["ca-ES-valencia", "Valencià", "VA"],
    ["gl-ES", "Galego", "GL"],
    ["eu-ES", "Euskara", "EU"],
  ])("names %s on the trigger while keeping the offered choices", async (active, label, short) => {
    const el = await mountChooser({ active });
    await triggerOf(el).updateComplete;
    expect(nameOf(el)).toBe(label);
    await expect.element(page.elementLocator(innerTriggerOf(el))).toHaveAccessibleName(label);
    expect(codeTextOf(el)).toBe(short);
    expect(hiddenNameOf(el).textContent!.trim()).toBe(label);

    await open(el);
    const options = menuOf(el)!.querySelectorAll('[role="menuitemradio"]');
    expect([...options].map((option) => option.textContent!.trim())).toEqual([
      "Español",
      "English",
      "Català",
      "Valencià",
      "Galego",
    ]);
    expect(nameOf(el)).toBe(label);
  });

  it("uses the loaded option name for a staged language when available", async () => {
    const el = await mountChooser({
      active: "ca-ES",
      loadLocales: async () => [{ code: "ca-ES", label: "Català (server)" }],
    });
    expect(nameOf(el)).toBe("Català");
    await open(el);
    expect(nameOf(el)).toBe("Català (server)");
  });

  it.each(["light", "dark"] as const)(
    "keeps a hovered choice visible against the %s popup",
    async (theme) => {
      const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
      host.setAttribute("data-theme", theme);
      await open(el);
      const option = optionOf(el, "en-GB")!;
      await userEvent.hover(option);
      expect(getComputedStyle(option).backgroundColor).not.toBe(
        getComputedStyle(popupOf(el)).backgroundColor,
      );
    },
  );

  it("paints its menu from the surface and border tokens", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    host.style.setProperty("--wt-color-surface", "rgb(1, 2, 3)");
    host.style.setProperty("--wt-color-border", "rgb(4, 5, 6)");
    await open(el);
    const menu = getComputedStyle(popupOf(el));
    expect(menu.backgroundColor).toBe("rgb(1, 2, 3)");
    expect(menu.borderTopColor).toBe("rgb(4, 5, 6)");
  });

  it("lifts its menu off the page with the shadow token", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    host.style.setProperty("--wt-shadow-2", "1px 2px 3px 4px rgb(9, 10, 11)");
    await open(el);
    expect(getComputedStyle(popupOf(el)).boxShadow).toBe("rgb(9, 10, 11) 1px 2px 3px 4px");
  });

  it("a page scroll while the list is still loading opens nothing early", async () => {
    let finish!: (value: Awaited<ReturnType<typeof twoLocales>>) => void;
    const el = await mountChooser({
      active: "es-ES",
      loadLocales: () => new Promise((resolve) => (finish = resolve)),
    });
    triggerOf(el).click();
    window.dispatchEvent(new Event("scroll"));
    expect(menuOf(el)).toBeNull();
    finish(await twoLocales());
    await settle(el);
    expect(menuOf(el)).not.toBeNull();
  });

  it("a menu wider than the room before its trigger stays on screen, 8px clear of its edges", async () => {
    await page.viewport(390, 844);
    await mount('<wt-language-chooser active="en-GB"></wt-language-chooser>');
    const el = host.querySelector<WtLanguageChooser>("wt-language-chooser")!;
    el.loadLocales = async () => [
      { code: "es-ES", label: "A language whose name is far longer than the button" },
      { code: "en-GB", label: "English" },
    ];
    await open(el);
    const trigger = triggerOf(el).getBoundingClientRect();
    const menu = popupOf(el).getBoundingClientRect();
    expect(menu.width).toBeGreaterThan(trigger.right);
    expect(menu.left).toBeCloseTo(8, 0);
    expect(menu.right).toBeLessThanOrEqual(window.innerWidth - 8);
    expect(menu.top).toBeGreaterThanOrEqual(trigger.bottom);
  });

  it("a trigger flush with the screen's right edge leaves its menu 8px clear of it", async () => {
    await page.viewport(390, 844);
    await mount(
      '<div style="display: flex; justify-content: flex-end"><wt-language-chooser active="en-GB"></wt-language-chooser></div>',
    );
    const el = host.querySelector<WtLanguageChooser>("wt-language-chooser")!;
    el.loadLocales = twoLocales;
    await open(el);
    const trigger = triggerOf(el).getBoundingClientRect();
    const menu = popupOf(el).getBoundingClientRect();
    // The precondition: lined up with the trigger, the menu would touch the screen's right edge.
    expect(trigger.right).toBeCloseTo(window.innerWidth, 0);
    expect(menu.right).toBeCloseTo(window.innerWidth - 8, 0);
  });

  it("in a right-to-left page, a trigger flush with the screen's left edge leaves its menu 8px clear of it", async () => {
    await page.viewport(390, 844);
    await mount(
      '<div dir="rtl" style="position: fixed; top: 0; left: 0"><wt-language-chooser active="en-GB"></wt-language-chooser></div>',
    );
    const el = host.querySelector<WtLanguageChooser>("wt-language-chooser")!;
    el.loadLocales = twoLocales;
    await open(el);
    const trigger = triggerOf(el).getBoundingClientRect();
    const menu = popupOf(el).getBoundingClientRect();
    // The precondition: lined up with the trigger, the menu would touch the screen's left edge.
    expect(trigger.left).toBeCloseTo(0, 0);
    expect(menu.left).toBeCloseTo(8, 0);
  });

  it("keeps its width and its trailing edge on the trigger's when the viewport narrows while it is open", async () => {
    await page.viewport(844, 844);
    await mount(
      '<div style="display: flex; justify-content: flex-end; padding-inline: var(--wt-space-3)"><wt-language-chooser active="en-GB"></wt-language-chooser></div>',
    );
    const el = host.querySelector<WtLanguageChooser>("wt-language-chooser")!;
    el.loadLocales = async () => [
      { code: "es-ES", label: "A language with a long name" },
      { code: "en-GB", label: "English" },
    ];
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await open(el);
    const wide = popupOf(el).getBoundingClientRect();
    expect(Math.abs(wide.right - triggerOf(el).getBoundingClientRect().right)).toBeLessThanOrEqual(
      1,
    );

    await page.viewport(390, 844);
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const trigger = triggerOf(el).getBoundingClientRect();
    const narrow = popupOf(el).getBoundingClientRect();
    // The precondition: the trigger moved with the viewport's right edge, so the menu was re-placed.
    expect(trigger.right).toBeLessThan(wide.right - 100);
    expect(narrow.width).toBeCloseTo(wide.width, 0);
    expect(narrow.height).toBeCloseTo(wide.height, 0);
    expect(Math.abs(narrow.right - trigger.right)).toBeLessThanOrEqual(1);
  });

  it("in a right-to-left page, lines its menu up with the trigger's trailing edge, which is the left one", async () => {
    await page.viewport(844, 844);
    await mount(
      '<div dir="rtl" style="display: flex; justify-content: flex-end; padding-left: 100px"><wt-language-chooser active="en-GB"></wt-language-chooser></div>',
    );
    const el = host.querySelector<WtLanguageChooser>("wt-language-chooser")!;
    el.loadLocales = async () => [
      { code: "es-ES", label: "A language with a longer name" },
      { code: "en-GB", label: "English" },
    ];
    await open(el);
    const trigger = triggerOf(el).getBoundingClientRect();
    const menu = popupOf(el).getBoundingClientRect();
    expect(trigger.left).toBeCloseTo(100, 0);
    expect(menu.width).toBeGreaterThan(trigger.width);
    // The precondition: lined up with the trigger, the menu stays clear of the right edge's gap.
    expect(trigger.left + menu.width).toBeLessThanOrEqual(innerWidth - 8);
    expect(Math.abs(menu.left - trigger.left)).toBeLessThanOrEqual(1);
  });

  it("spaces its menu from the trigger by the spacing token", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    host.style.setProperty("--wt-space-1", "17px");
    await open(el);
    const trigger = triggerOf(el).getBoundingClientRect();
    const menu = popupOf(el).getBoundingClientRect();
    expect(menu.top - trigger.bottom).toBeCloseTo(17, 0);
  });
});

describe("wt-language-chooser keyboard, dismissal and focus", () => {
  function deferredLoad() {
    let resolve!: (value: Awaited<ReturnType<typeof twoLocales>>) => void;
    let reject!: (reason: unknown) => void;
    return {
      loadLocales: () =>
        new Promise<Awaited<ReturnType<typeof twoLocales>>>((res, rej) => {
          resolve = res;
          reject = rej;
        }),
      finish: async () => resolve(await twoLocales()),
      fail: () => reject({ code: "server.internal" }),
    };
  }

  /** Every document listener added since it started must have been removed with the same arguments. */
  function watchDocumentListeners() {
    const added = vi.spyOn(document, "addEventListener");
    const removed = vi.spyOn(document, "removeEventListener");
    const calls = (spy: typeof added) =>
      spy.mock.calls.map((args) => args.map(String).join(" ")).sort();
    return {
      expectNoneLeft: () => expect(calls(removed)).toEqual(calls(added)),
      restore: () => {
        added.mockRestore();
        removed.mockRestore();
      },
    };
  }

  async function openWithEnter(el: WtLanguageChooser): Promise<void> {
    innerTriggerOf(el).focus();
    await userEvent.keyboard("{Enter}");
    await settle(el);
    expect(menuOf(el)).not.toBeNull();
  }

  function addOutsideButton(): HTMLButtonElement {
    const outside = document.createElement("button");
    outside.textContent = "Outside";
    host.append(outside);
    return outside;
  }

  it("opening with Enter moves focus to the checked option", async () => {
    const el = await mountChooser({ active: "en-GB", loadLocales: twoLocales });
    await openWithEnter(el);
    expect(deepActive()).toBe(optionOf(el, "en-GB"));
  });

  it("opening moves focus to the first option when none is checked", async () => {
    const el = await mountChooser({ active: "fr-FR", loadLocales: twoLocales });
    await openWithEnter(el);
    expect(deepActive()).toBe(optionOf(el, "es-ES"));
  });

  it("closed again before its menu draws, it leaves focus on the trigger", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    await open(el);
    await open(el);
    innerTriggerOf(el).focus();

    triggerOf(el).click();
    triggerOf(el).click();
    await settle(el);

    expect(menuOf(el)).toBeNull();
    expect(deepActive()).toBe(innerTriggerOf(el));
  });

  it("an arrow key on the trigger moves nothing", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    await openWithEnter(el);
    innerTriggerOf(el).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(deepActive()).toBe(innerTriggerOf(el));
  });

  it("Escape with the menu closed passes on to whatever surrounds the chooser", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    const heard: string[] = [];
    host.addEventListener("keydown", (event) => heard.push(event.key));
    innerTriggerOf(el).focus();

    await userEvent.keyboard("{Escape}");

    expect(heard).toEqual(["Escape"]);
  });

  it("an Escape something inside already handled leaves the menu open", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    await openWithEnter(el);
    optionOf(el, "es-ES")!.addEventListener("keydown", (event) => event.preventDefault());

    await userEvent.keyboard("{Escape}");
    await el.updateComplete;

    expect(menuOf(el)).not.toBeNull();
  });

  it("a press outside closes the menu and leaves focus where the press put it", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    const outside = addOutsideButton();
    await openWithEnter(el);

    await userEvent.click(outside);
    await el.updateComplete;

    expect(menuOf(el)).toBeNull();
    expect(document.activeElement).toBe(outside);
  });

  it("a press outside on something that takes no focus closes the menu", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    const text = document.createElement("p");
    text.textContent = "Some text";
    host.append(text);
    await openWithEnter(el);

    await userEvent.click(text);
    await el.updateComplete;

    expect(menuOf(el)).toBeNull();
  });

  it("a press inside the menu does not close it", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    await openWithEnter(el);

    menuOf(el)!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    await el.updateComplete;

    expect(menuOf(el)).not.toBeNull();
  });

  it("focus moving outside closes the menu without taking focus back", async () => {
    const el = await mountChooser({ active: "en-GB", loadLocales: twoLocales });
    const outside = addOutsideButton();
    await openWithEnter(el);

    await userEvent.tab();
    await el.updateComplete;

    expect(document.activeElement).toBe(outside);
    expect(menuOf(el)).toBeNull();
  });

  it("a pick with the keyboard closes the menu and returns focus to the trigger", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    const heard: string[] = [];
    el.addEventListener("wt-locale-selected", (e) =>
      heard.push((e as CustomEvent<{ code: string }>).detail.code),
    );
    await openWithEnter(el);

    await userEvent.keyboard("{ArrowDown}");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;

    expect(heard).toEqual(["en-GB"]);
    expect(menuOf(el)).toBeNull();
    expect(deepActive()).toBe(innerTriggerOf(el));
  });

  it("a second press while the first load is pending starts no second load, and the menu stays closed", async () => {
    const finishes: ((value: Awaited<ReturnType<typeof twoLocales>>) => void)[] = [];
    const loadLocales = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<typeof twoLocales>>>((resolve) => finishes.push(resolve)),
    );
    const el = await mountChooser({ active: "es-ES", loadLocales });

    triggerOf(el).click();
    triggerOf(el).click();
    expect(loadLocales).toHaveBeenCalledTimes(1);

    finishes[0]!(await twoLocales());
    await settle(el);
    expect(menuOf(el)).toBeNull();

    await open(el);
    expect(loadLocales).toHaveBeenCalledTimes(1);
    expect(menuOf(el)).not.toBeNull();
  });

  it("a third press while the load is pending asks for the menu again, still with one load", async () => {
    const finishes: ((value: Awaited<ReturnType<typeof twoLocales>>) => void)[] = [];
    const loadLocales = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<typeof twoLocales>>>((resolve) => finishes.push(resolve)),
    );
    const el = await mountChooser({ active: "es-ES", loadLocales });

    triggerOf(el).click();
    triggerOf(el).click();
    triggerOf(el).click();
    finishes[0]!(await twoLocales());
    await settle(el);

    expect(loadLocales).toHaveBeenCalledTimes(1);
    expect(menuOf(el)).not.toBeNull();
  });

  it("a loader that throws before returning a promise stays closed, and the next open tries again", async () => {
    const el = await mountChooser({
      active: "es-ES",
      loadLocales: () => {
        throw new Error("refused");
      },
    });
    await open(el);
    expect(menuOf(el)).toBeNull();

    el.loadLocales = twoLocales;
    await open(el);
    expect(menuOf(el)).not.toBeNull();
  });

  it("removed while its first load is pending, it opens nothing and leaves no document listener", async () => {
    const load = deferredLoad();
    const el = await mountChooser({ active: "es-ES", loadLocales: load.loadLocales });
    const listeners = watchDocumentListeners();
    try {
      triggerOf(el).click();
      el.remove();
      load.finish();
      await settle(el);

      expect(menuOf(el)).toBeNull();
      listeners.expectNoneLeft();
    } finally {
      listeners.restore();
    }
  });

  it("press, move focus outside, then the load finishes: the menu stays closed and focus stays where the user put it", async () => {
    const load = deferredLoad();
    const el = await mountChooser({ active: "es-ES", loadLocales: load.loadLocales });
    const field = document.createElement("input");
    field.setAttribute("aria-label", "Email");
    host.append(field);

    await userEvent.click(innerTriggerOf(el));
    await userEvent.click(field);
    load.finish();
    await settle(el);

    expect(menuOf(el)).toBeNull();
    expect(document.activeElement).toBe(field);
  });

  it("a press outside on something that takes no focus, while the load is pending, cancels the opening", async () => {
    const load = deferredLoad();
    const el = await mountChooser({ active: "es-ES", loadLocales: load.loadLocales });
    const text = document.createElement("p");
    text.textContent = "Some text";
    host.append(text);

    await userEvent.click(innerTriggerOf(el));
    await userEvent.click(text);
    load.finish();
    await settle(el);

    expect(menuOf(el)).toBeNull();
  });

  it("Escape while the load is pending cancels the opening and goes no further", async () => {
    const load = deferredLoad();
    const el = await mountChooser({ active: "es-ES", loadLocales: load.loadLocales });
    const heard: string[] = [];
    host.addEventListener("keydown", (event) => heard.push(event.key));
    innerTriggerOf(el).focus();

    await userEvent.keyboard("{Enter}");
    heard.length = 0;
    const pressed: KeyboardEvent[] = [];
    innerTriggerOf(el).addEventListener("keydown", (event) => pressed.push(event));
    await userEvent.keyboard("{Escape}");
    load.finish();
    await settle(el);

    expect(menuOf(el)).toBeNull();
    expect(deepActive()).toBe(innerTriggerOf(el));
    expect(heard).toEqual([]);
    expect(pressed.map(({ key, defaultPrevented }) => [key, defaultPrevented])).toEqual([
      ["Escape", true],
    ]);
  });

  it("however a pending load ends, no document listener is left behind once the menu is closed", async () => {
    const listeners = watchDocumentListeners();
    try {
      const opened = deferredLoad();
      const a = await mountChooser({ active: "es-ES", loadLocales: opened.loadLocales });
      triggerOf(a).click();
      opened.finish();
      await settle(a);
      expect(menuOf(a)).not.toBeNull();
      await open(a);
      listeners.expectNoneLeft();

      const cancelled = deferredLoad();
      const b = await mountChooser({ active: "es-ES", loadLocales: cancelled.loadLocales });
      triggerOf(b).click();
      triggerOf(b).click();
      cancelled.finish();
      await settle(b);
      expect(menuOf(b)).toBeNull();
      listeners.expectNoneLeft();

      const refused = deferredLoad();
      const c = await mountChooser({ active: "es-ES", loadLocales: refused.loadLocales });
      triggerOf(c).click();
      refused.fail();
      await settle(c);
      expect(menuOf(c)).toBeNull();
      listeners.expectNoneLeft();
    } finally {
      listeners.restore();
    }
  });

  it("keeps the active language's name when the loaded list does not include it", async () => {
    const el = await mountChooser({
      active: "es-ES",
      loadLocales: async () => [{ code: "en-GB", label: "English" }],
    });
    await open(el);
    expect(nameOf(el)).toBe("Español");
    expect(el.shadowRoot!.querySelector('[aria-checked="true"]')).toBeNull();
  });

  it("a second press on the trigger while the list loads is not taken as a press outside, so it takes the opening back", async () => {
    const load = deferredLoad();
    const el = await mountChooser({ active: "es-ES", loadLocales: load.loadLocales });
    await userEvent.click(innerTriggerOf(el));
    await userEvent.click(innerTriggerOf(el));
    await load.finish();
    await settle(el);
    expect(menuOf(el)).toBeNull();
  });

  it("while the list loads, a key other than Escape passes on and the opening goes ahead", async () => {
    const load = deferredLoad();
    const el = await mountChooser({ active: "es-ES", loadLocales: load.loadLocales });
    const heard: string[] = [];
    host.addEventListener("keydown", (event) => heard.push(event.key));
    triggerOf(el).click();
    const press = new KeyboardEvent("keydown", {
      key: "ArrowDown",
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    innerTriggerOf(el).dispatchEvent(press);
    expect(press.defaultPrevented).toBe(false);
    expect(heard).toEqual(["ArrowDown"]);
    await load.finish();
    await settle(el);
    expect(menuOf(el)).not.toBeNull();
  });
});

describe('wt-language-chooser layout="group"', () => {
  /** Properties are set before the element joins the page, as a Lit template sets them. */
  async function mountGroup(
    props: Partial<WtLanguageChooser> = {},
    parent?: Node,
  ): Promise<WtLanguageChooser> {
    const el = document.createElement("wt-language-chooser");
    el.setAttribute("layout", "group");
    Object.assign(el, props);
    if (parent) parent.appendChild(el);
    else (await mount("<div></div>")).append(el);
    await settle(el);
    return el;
  }

  const barOf = (el: WtLanguageChooser) => el.shadowRoot!.querySelector("wt-segmented-control")!;
  const groupOf = (el: WtLanguageChooser) =>
    barOf(el).shadowRoot!.querySelector<HTMLElement>('[role="radiogroup"]')!;
  const labelOf = (el: WtLanguageChooser) =>
    el.shadowRoot!.querySelector<HTMLElement>(".choice-group-label")!;
  const choicesOf = (el: WtLanguageChooser) => [
    ...groupOf(el).querySelectorAll<HTMLButtonElement>('[role="radio"]'),
  ];
  const checkedOf = (el: WtLanguageChooser) =>
    choicesOf(el).map((b) => b.getAttribute("aria-checked"));

  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  it("is a radio group named by its visible label, holding one radio per loaded language, with no trigger and no pop-up", async () => {
    const loadLocales = vi.fn(twoLocales);
    const el = await mountGroup({ active: "es-ES", label: "Idioma", loadLocales });

    expect(loadLocales).toHaveBeenCalledOnce();
    await expect.element(page.elementLocator(groupOf(el))).toHaveAccessibleName("Idioma");
    expect(labelOf(el).textContent).toBe("Idioma");
    expect(el.shadowRoot!.querySelector("[aria-pressed]")).toBeNull();
    expect(choicesOf(el).map((b) => b.value)).toEqual(["es-ES", "en-GB"]);
    expect(choicesOf(el).map((b) => b.textContent!.trim())).toEqual([
      "Español (servidor)",
      "English (server)",
    ]);
    expect(choicesOf(el).map((b) => b.type)).toEqual(["button", "button"]);
    expect(triggerOf(el)).toBeNull();
    expect(menuOf(el)).toBeNull();
    expect(el.shadowRoot!.querySelector("[popover]")).toBeNull();
  });

  it("draws both choices in bold words in the segmented layout", async () => {
    const el = await mountGroup({ active: "es-ES", loadLocales: twoLocales });
    el.style.setProperty("--wt-menu-row-label-size", "14px");
    el.layout = "segmented";
    await el.updateComplete;
    expect(getComputedStyle(el.shadowRoot!.querySelector(".choice-group-label")!).fontSize).toBe(
      "14px",
    );
    const bold = getComputedStyle(host).getPropertyValue("--wt-font-weight-bold").trim();
    expect(choicesOf(el).map((choice) => getComputedStyle(choice).fontWeight)).toEqual([
      bold,
      bold,
    ]);
  });

  it.each([
    ["group", "11px"],
    ["segmented", "5px"],
  ] as const)("in %s layout, keeps %s between its label and its bar", async (layout, gap) => {
    const el = await mountGroup({ active: "es-ES", loadLocales: twoLocales });
    host.style.setProperty("--wt-space-1", "5px");
    host.style.setProperty("--wt-space-2", "11px");
    el.layout = layout;
    await el.updateComplete;
    expect(getComputedStyle(labelOf(el).parentElement!).columnGap).toBe(gap);
  });

  it("checks the active language alone, and follows its parent when it changes", async () => {
    const el = await mountGroup({ active: "es-ES", loadLocales: twoLocales });
    expect(checkedOf(el)).toEqual(["true", "false"]);
    el.active = "en-GB";
    await settle(el);
    expect(checkedOf(el)).toEqual(["false", "true"]);
  });

  it("a pick sends wt-locale-selected with the code, across a shadow root, and leaves the language to its parent", async () => {
    const wrapper = await mountInShadowRoot("<span></span>");
    const el = await mountGroup(
      { active: "es-ES", loadLocales: twoLocales },
      wrapper.getRootNode(),
    );
    const heard: CustomEvent<{ code: string }>[] = [];
    const listener = (e: Event) => heard.push(e as CustomEvent<{ code: string }>);
    const changes = vi.fn();
    document.addEventListener("wt-locale-selected", listener);
    document.addEventListener("wt-change", changes);
    try {
      choicesOf(el)[1]!.click();
      await settle(el);
    } finally {
      document.removeEventListener("wt-locale-selected", listener);
      document.removeEventListener("wt-change", changes);
    }
    expect(changes).not.toHaveBeenCalled();
    expect(heard).toHaveLength(1);
    expect(heard[0]!.bubbles).toBe(true);
    expect(heard[0]!.composed).toBe(true);
    expect(heard[0]!.detail).toEqual({ code: "en-GB" });
    expect(el.active).toBe("es-ES");
    expect(checkedOf(el)).toEqual(["true", "false"]);
  });

  it.each(["group", "segmented"] as const)(
    "in %s layout, sends the active language again once on a click, on Enter and on Space, and nothing on an arrow",
    async (layout) => {
      const el = await mountGroup({ active: "es-ES", loadLocales: twoLocales });
      el.layout = layout;
      await settle(el);
      const picked: string[] = [];
      el.addEventListener("wt-locale-selected", (e) =>
        picked.push((e as CustomEvent<{ code: string }>).detail.code),
      );
      choicesOf(el)[0]!.click();
      expect(picked).toEqual(["es-ES"]);
      choicesOf(el)[0]!.focus();
      await userEvent.keyboard("{Enter}");
      await userEvent.keyboard(" ");
      expect(picked).toEqual(["es-ES", "es-ES", "es-ES"]);
      await userEvent.keyboard("{ArrowRight}");
      await userEvent.keyboard("{ArrowLeft}");
      expect(picked).toHaveLength(3);
      expect(checkedOf(el)).toEqual(["true", "false"]);
    },
  );

  it("moves between languages with the arrow keys and sends one pick on Enter", async () => {
    const el = await mountGroup({ active: "es-ES", loadLocales: twoLocales });
    const picked = vi.fn();
    el.addEventListener("wt-locale-selected", picked);
    barOf(el).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(choicesOf(el)[1]!.matches(":focus")).toBe(true);
    expect(picked).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(picked).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: { code: "en-GB" } }),
    );
  });

  it("draws only the active language, pressed, until its languages arrive", async () => {
    const load = deferred<{ code: string; label: string }[]>();
    const el = await mountGroup({ active: "en-GB", loadLocales: () => load.promise });
    expect(choicesOf(el).map((b) => b.value)).toEqual(["en-GB"]);
    expect(choicesOf(el)[0]!.textContent!.trim()).toBe("English");
    expect(checkedOf(el)).toEqual(["true"]);
    load.resolve(await twoLocales());
    await settle(el);
    expect(choicesOf(el)).toHaveLength(2);
  });

  it("after a failed load draws only the active language, raises no unhandled rejection, and tries again when connected again", async () => {
    const rejections: unknown[] = [];
    const onRejection = (event: PromiseRejectionEvent): void => {
      rejections.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener("unhandledrejection", onRejection);
    try {
      const loadLocales = vi.fn().mockRejectedValue({ code: "server.internal" });
      const el = await mountGroup({ active: "es-ES", loadLocales });
      await settle(el);
      expect(loadLocales).toHaveBeenCalledOnce();
      expect(choicesOf(el).map((b) => b.value)).toEqual(["es-ES"]);
      expect(checkedOf(el)).toEqual(["true"]);
      expect(rejections).toEqual([]);

      loadLocales.mockImplementation(twoLocales);
      const parent = el.parentElement!;
      el.remove();
      parent.append(el);
      await settle(el);
      expect(loadLocales).toHaveBeenCalledTimes(2);
      expect(choicesOf(el)).toHaveLength(2);
    } finally {
      window.removeEventListener("unhandledrejection", onRejection);
    }
  });

  it("loads once: connected again after a load that worked, it fetches nothing", async () => {
    const loadLocales = vi.fn(twoLocales);
    const el = await mountGroup({ active: "es-ES", loadLocales });
    const parent = el.parentElement!;
    el.remove();
    parent.append(el);
    await settle(el);
    expect(loadLocales).toHaveBeenCalledOnce();
    expect(choicesOf(el)).toHaveLength(2);
  });

  it("starts no second load while the first is pending, even when connected again", async () => {
    const load = deferred<{ code: string; label: string }[]>();
    const loadLocales = vi.fn(() => load.promise);
    const el = await mountGroup({ active: "es-ES", loadLocales });
    const parent = el.parentElement!;
    el.remove();
    parent.append(el);
    await settle(el);
    expect(loadLocales).toHaveBeenCalledOnce();
    load.resolve(await twoLocales());
    await settle(el);
    expect(choicesOf(el)).toHaveLength(2);
  });

  it("switched to group layout while on the page, it loads its languages", async () => {
    const loadLocales = vi.fn(twoLocales);
    const el = await mountChooser({ active: "es-ES", loadLocales });
    expect(loadLocales).not.toHaveBeenCalled();
    el.layout = "group";
    await settle(el);
    expect(loadLocales).toHaveBeenCalledOnce();
    expect(choicesOf(el)).toHaveLength(2);
  });

  it.each([
    ["group", 320],
    ["group", 390],
    ["segmented", 320],
    ["segmented", 390],
  ] as const)("keeps all four language names in one %s row at %i px", async (layout, width) => {
    const el = await mountGroup({
      active: "ca-ES-valencia",
      label: "Idioma",
      layout,
      loadLocales: async () => [
        { code: "es-ES", label: "Español" },
        { code: "en-GB", label: "English" },
        { code: "ca-ES", label: "Català" },
        { code: "ca-ES-valencia", label: "Valencià" },
      ],
    });
    host.style.width = width + "px";
    await el.updateComplete;
    const choices = choicesOf(el);
    expect(choices.map((button) => button.textContent!.trim())).toEqual([
      "Español",
      "English",
      "Català",
      "Valencià",
    ]);
    const bounds = host.getBoundingClientRect();
    const tap = parseFloat(getComputedStyle(host).getPropertyValue("--wt-tap-min"));
    for (const button of choices) {
      const box = button.getBoundingClientRect();
      expect(box.top).toBe(choices[0]!.getBoundingClientRect().top);
      expect(box.left).toBeGreaterThanOrEqual(bounds.left);
      expect(box.right).toBeLessThanOrEqual(bounds.right);
      expect(box.width).toBeGreaterThanOrEqual(tap);
      expect(box.height).toBeGreaterThanOrEqual(tap);
      expect(button.scrollWidth).toBeLessThanOrEqual(button.clientWidth);
    }
  });

  it("with two languages, makes each choice at least a tap target, the label first and every choice on the label's row at 320 px", async () => {
    const el = await mountGroup({
      active: "es-ES",
      label: "Language",
      loadLocales: async () => [
        { code: "es-ES", label: "Español" },
        { code: "en-GB", label: "English" },
      ],
    });
    host.style.width = "320px";
    await el.updateComplete;
    const tap = parseFloat(getComputedStyle(host).getPropertyValue("--wt-tap-min"));
    expect(tap).toBeGreaterThan(0);
    const label = labelOf(el).getBoundingClientRect();
    for (const box of choicesOf(el).map((b) => b.getBoundingClientRect())) {
      expect(box.width).toBeGreaterThanOrEqual(tap);
      expect(box.height).toBeGreaterThanOrEqual(tap);
      expect(box.left).toBeGreaterThanOrEqual(label.right);
      expect(box.top).toBeLessThan(label.bottom);
    }
  });

  it.each(["light", "dark"] as const)(
    "fills the checked choice alone with the text colour, and draws its label muted and small, in the %s theme",
    async (theme) => {
      const el = await mountGroup({ active: "en-GB", label: "Language", loadLocales: twoLocales });
      host.setAttribute("data-theme", theme);
      const [spanish, english] = choicesOf(el);
      const probe = document.createElement("span");
      probe.style.background = "var(--wt-color-text)";
      probe.style.color = "var(--wt-color-surface)";
      probe.style.borderColor = "var(--wt-color-text-muted)";
      probe.style.fontSize = "var(--wt-font-size-sm)";
      host.append(probe);
      const want = getComputedStyle(probe);
      expect(getComputedStyle(english!).backgroundColor).toBe(want.backgroundColor);
      expect(getComputedStyle(english!).color).toBe(want.color);
      expect(getComputedStyle(spanish!).backgroundColor).toBe(want.color);
      const label = getComputedStyle(labelOf(el));
      expect(label.color).toBe(want.borderTopColor);
      expect(label.fontSize).toBe(want.fontSize);
    },
  );
});

describe("wt-language-chooser opening below and picking by pointer", () => {
  it.each([
    { space: 100, belowOnly: true, scrolls: true },
    { space: 20, belowOnly: true, scrolls: false },
    { space: 100, belowOnly: false, scrolls: false },
  ])(
    "in a panel $space px from its top, below-only $belowOnly, it scrolls the trigger to the panel's top first: $scrolls",
    async ({ space, belowOnly, scrolls }) => {
      const panel =
        await mount(`<div style="position: fixed; inset: auto 0 0 0; height: 200px; overflow: auto">
        <div style="height: ${space}px"></div>
        <wt-language-chooser ${belowOnly ? "below-only" : ""}></wt-language-chooser>
        <div style="height: 400px"></div>
      </div>`);
      const el = panel.querySelector("wt-language-chooser")!;
      Object.assign(el, { active: "es-ES", loadLocales: twoLocales });
      await el.updateComplete;
      const room = innerHeight - triggerOf(el).getBoundingClientRect().bottom;
      expect(room, "the trigger is on screen").toBeGreaterThan(0);
      await open(el);
      expect(menuOf(el)).not.toBeNull();
      const top = triggerOf(el).getBoundingClientRect().top;
      if (scrolls) expect(top).toBeCloseTo(panel.getBoundingClientRect().top, 0);
      else expect(panel.scrollTop).toBe(0);
    },
  );

  it("a pick by pointer returns focus to the trigger, and the menu's opening and closing stay inside", async () => {
    const el = await mountChooser({ active: "es-ES", loadLocales: twoLocales });
    const toggles = vi.fn();
    host.addEventListener("wt-row-actions-toggle", toggles);
    await userEvent.click(innerTriggerOf(el));
    await settle(el);
    const menu = vi.fn();
    el.shadowRoot!.querySelector("wt-row-actions")!.addEventListener("wt-row-actions-toggle", menu);
    await userEvent.click(optionOf(el, "en-GB")!);
    await vi.waitFor(() =>
      expect(menu).toHaveBeenLastCalledWith(expect.objectContaining({ detail: { open: false } })),
    );
    await el.updateComplete;
    expect(menuOf(el)).toBeNull();
    expect(deepActive()).toBe(innerTriggerOf(el));
    expect(toggles).not.toHaveBeenCalled();
  });
});
