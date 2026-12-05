import { TABLE_CUSTOMISATION_STRINGS } from "@waitron/dashboard-kit/src/strings.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { THEME_NAME_MAX_LENGTH, WAITRON_CHOICES, type ThemeChoices } from "@waitron/ui-core/theme";
import { WAITRON_DEFAULTS, deriveTheme } from "@waitron/ui-core/theme/waitron";
import { DashboardApi } from "../api/client.js";
import { type ThemeList, type ThemeView } from "../api/email-theme-api.js";
import { es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import "./themes-card.js";

type Card = HTMLElementTagNameMap["dashboard-themes-card"];
type Table = HTMLElementTagNameMap["wt-data-table"];

const PRIMARY = "--wt-color-primary";
const BG = "--wt-color-bg";

function theme(id: string, name: string, choices: ThemeChoices): ThemeView {
  const derived = deriveTheme(choices);
  return {
    id,
    name,
    updatedAt: "2026-10-21T10:00:00.000Z",
    choices,
    light: derived.light,
    dark: derived.dark,
    warnings: derived.warnings,
  };
}

const lucia = theme("t-lucia", "Bar Lucy", {
  brandColor: "#1e5b3a",
  brandFix: { dark: true },
  background: "tinted",
  corners: "round",
  logo: null,
  handSet: { light: {}, dark: {} },
  textScale: 100,
  text: {},
});
const xmas = theme("t-xmas", "Christmas", {
  ...WAITRON_CHOICES,
  brandColor: "#7a1f2b",
  brandFix: { dark: true },
});
/** `#2a6fb0` warns on dark screens only. */
const summer = theme("t-summer", "Summer terrace", { ...WAITRON_CHOICES, brandColor: "#2a6fb0" });
const four: ThemeList = { themes: [lucia, xmas, summer], inUse: "t-lucia" };

const text = (node: Element | null | undefined) =>
  (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const table = (el: Card) => el.shadowRoot!.querySelector("wt-data-table") as Table;
const inTable = (el: Card, selector: string) =>
  table(el).shadowRoot!.querySelector<HTMLElement>(selector);
const row = (el: Card, key: string) => inTable(el, `tr[data-row-key="${key}"]`);
const chips = (el: Card, key: string) =>
  [...row(el, key)!.querySelectorAll<HTMLElement>("[part~=chip]")].map(
    (chip) => chip.style.background,
  );
const rgb = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
};
const columnKeys = (el: Card) => table(el).columns.map((column) => column.key);

async function mount(list: ThemeList, canEdit = true, scheme?: "light" | "dark"): Promise<Card> {
  const api = new DashboardApi("", () => Promise.reject(new Error("no request expected")));
  const { el } = await mountWidget<Card>("dashboard-themes-card", { api, list, canEdit }, scheme);
  await table(el).updateComplete;
  return el;
}

afterEach(async () => {
  vi.restoreAllMocks();
  cleanupWidgets();
  setLocale("en-GB");
  await page.viewport(1280, 800);
});

describe("dashboard-themes-card", () => {
  it("lists Waitron's theme first, built in, then the venue's", async () => {
    setLocale("en-GB");
    const el = await mount(four);
    expect(text(el.shadowRoot!.querySelector("h2"))).toBe("Themes");
    expect(table(el).getAttribute("aria-label")).toBe("Theme list");
    const names = [
      ...table(el).shadowRoot!.querySelectorAll<HTMLElement>("[data-test^=theme-row-]"),
    ].map((cell) => [cell.dataset.test, text(cell)]);
    expect(names).toEqual([
      ["theme-row-waitron", "Waitron"],
      ["theme-row-t-lucia", "Bar Lucy"],
      ["theme-row-t-xmas", "Christmas"],
      ["theme-row-t-summer", "Summer terrace"],
    ]);
    expect(text(row(el, "waitron")!.querySelector("[data-test=tag-built-in]"))).toBe("Built in");
    expect(row(el, "t-lucia")!.querySelector("[data-test=tag-built-in]")).toBeNull();
    expect(text(row(el, "t-lucia")!.querySelector("[data-test=tag-in-use]"))).toBe("In use");
    expect(table(el).shadowRoot!.querySelectorAll("[data-test=tag-in-use]")).toHaveLength(1);
    expect(row(el, "t-xmas")!.querySelector("[data-test=tag-hard-to-read]")).toBeNull();
    const warning = row(el, "t-summer")!.querySelector("[data-test=tag-hard-to-read]");
    expect(summer.warnings).toHaveLength(1);
    expect(summer.warnings[0]!.mode).toBe("dark");
    expect(text(warning)).toBe("1 hard to read");
  });

  it("draws Built in, In use and Hard to read as status badges in their tones", async () => {
    const el = await mount(four, true);
    const badge = (key: string, test: string) =>
      row(el, key)!.querySelector<HTMLElement & { tone?: string }>(`[data-test=${test}]`)!;
    expect(
      [
        badge("waitron", "tag-built-in"),
        badge("t-lucia", "tag-in-use"),
        badge("t-summer", "tag-hard-to-read"),
      ].map((each) => [each.localName, each.tone, each.querySelector("wt-icon")]),
    ).toEqual([
      ["wt-lozenge", "neutral", null],
      ["wt-lozenge", "current", null],
      ["wt-lozenge", "warning", null],
    ]);
  });

  it("counts two warnings, and words the count in Spanish", async () => {
    const doubled: ThemeView = { ...summer, warnings: [...summer.warnings, ...summer.warnings] };
    const el = await mount({ themes: [doubled], inUse: null });
    expect(text(inTable(el, "[data-test=tag-hard-to-read]"))).toBe("2 hard to read");
    setLocale("es-ES");
    const spanish = await mount({ themes: [summer], inUse: null });
    expect(text(row(spanish, "t-summer")!.querySelector("[data-test=tag-hard-to-read]"))).toBe(
      es["appearance.hard_to_read_count_one"],
    );
  });

  it("Waitron's row is in use when no theme is", async () => {
    const el = await mount({ ...four, inUse: null });
    const inUse = [...table(el).shadowRoot!.querySelectorAll("[data-test=tag-in-use]")];
    expect(inUse).toHaveLength(1);
    expect(inUse[0]!.closest("tr")!.dataset.rowKey).toBe("waitron");
  });

  it("each row's colours are its brand colour, light page and dark page", async () => {
    const unreadable: ThemeView = {
      ...xmas,
      id: "t-old",
      name: "Old",
      choices: null,
      light: null,
      dark: null,
      warnings: [],
    };
    const noBrand = theme("t-plain", "Plain", { ...WAITRON_CHOICES, background: "tinted" });
    const el = await mount({ themes: [lucia, unreadable, noBrand], inUse: null });
    expect(lucia.light![BG]).not.toBe(WAITRON_DEFAULTS.light[BG]);
    expect(chips(el, "t-lucia")).toEqual(["#1e5b3a", lucia.light![BG]!, lucia.dark![BG]!].map(rgb));
    const waitron = [
      WAITRON_DEFAULTS.light[PRIMARY]!,
      WAITRON_DEFAULTS.light[BG]!,
      WAITRON_DEFAULTS.dark[BG]!,
    ].map(rgb);
    expect(chips(el, "waitron")).toEqual(waitron);
    expect(chips(el, "t-old")).toEqual(waitron);
    expect(chips(el, "t-plain")).toEqual(
      [WAITRON_DEFAULTS.light[PRIMARY]!, noBrand.light![BG]!, noBrand.dark![BG]!].map(rgb),
    );
  });

  it("the brand chip is the chosen colour, not a fixed shade", async () => {
    const lemon = theme("t-lemon", "Lemon Cafe", {
      ...WAITRON_CHOICES,
      brandColor: "#f2d300",
      brandFix: { light: true },
    });
    expect(lemon.light![PRIMARY]).toBe("#9d8a15");
    const el = await mount({ themes: [lemon], inUse: null });
    expect(chips(el, "t-lemon")[0]).toBe(rgb("#f2d300"));
  });

  it("a supervisor sees no Add theme and no row menus", async () => {
    const el = await mount(four, false);
    expect(el.shadowRoot!.querySelector("[data-test=new-theme]")).toBeNull();
    expect(table(el).shadowRoot!.querySelector("wt-row-actions")).toBeNull();
    expect(columnKeys(el)).toEqual(["name", "colours", "status"]);
  });

  it("an editor gets Add theme and an actions column pinned to the end", async () => {
    await page.viewport(1280, 800);
    const el = await mount(four);
    const button = el.shadowRoot!.querySelector("[data-test=new-theme]")!;
    expect(text(button)).toBe("Add theme");
    expect(button.getAttribute("variant")).toBe("secondary");
    const chooser = () => inTable(el, ".columns-trigger");
    await expect.poll(chooser).not.toBeNull();
    const toolbar = chooser()!.closest(".table-toolbar")!;
    const tools = toolbar.querySelector<HTMLSlotElement>('slot[name="toolbar-end"]');
    expect(tools?.assignedElements() ?? []).toContain(button);
    const columns = table(el).columns;
    expect(columns.map((column) => column.key)).toEqual(["name", "colours", "status", "actions"]);
    expect(columns.map((column) => column.label)).toEqual(["Name", "Colours", "Status", "Actions"]);
    expect(columns.at(-1)).toMatchObject({ key: "actions", pinned: "end" });
    expect(row(el, "t-xmas")!.querySelector("wt-row-actions")!.getAttribute("label")).toBe(
      "Actions: Christmas",
    );
  });
});

/** The card widths the look run measured: a 390 px window, an 800 px window with the side menu
 * open, and a 1024 px window with the side menu open. */
const WIDTHS = [
  { window: 390, card: 310 },
  { window: 800, card: 420 },
  { window: 1024, card: 644 },
] as const;

describe("the Themes card fits its own width", () => {
  async function sized(cardWidth: number, list = four, canEdit = true): Promise<Card> {
    const el = await mount(list, canEdit);
    el.parentElement!.style.width = `${cardWidth}px`;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await el.updateComplete;
    await table(el).updateComplete;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return el;
  }

  for (const locale of ["en-GB", "es-ES"] as const) {
    for (const { window: width, card } of WIDTHS) {
      for (const canEdit of [true, false]) {
        it(`does not scroll sideways and shows every tag whole in a ${card}px card (${locale}, ${canEdit ? "editor" : "supervisor"})`, async () => {
          await page.viewport(width, 800);
          setLocale(locale);
          const el = await sized(card, four, canEdit);
          expect(el.shadowRoot!.querySelector("section")!.getBoundingClientRect().width).toBe(card);
          const box = inTable(el, ".scroll")!;
          expect(box.scrollWidth, `${box.scrollWidth} in ${box.clientWidth}`).toBeLessThanOrEqual(
            box.clientWidth,
          );
          const edge = box.getBoundingClientRect();
          const tags = [...table(el).shadowRoot!.querySelectorAll<HTMLElement>("wt-lozenge")];
          expect(tags.length).toBeGreaterThanOrEqual(3);
          for (const tag of tags) {
            const rect = tag.getBoundingClientRect();
            expect(rect.right, text(tag)).toBeLessThanOrEqual(edge.right);
            const words = tag.shadowRoot!.querySelector("span")!;
            expect(words.scrollWidth, text(tag)).toBeLessThanOrEqual(words.clientWidth);
          }
        });
      }
    }
  }

  const longest = theme("t-long", "W".repeat(THEME_NAME_MAX_LENGTH), WAITRON_CHOICES);
  for (const { window: width, card } of WIDTHS) {
    for (const canEdit of [true, false]) {
      it(`does not scroll sideways for a longest name with no spaces in a ${card}px card (${canEdit ? "editor" : "supervisor"})`, async () => {
        await page.viewport(width, 800);
        const el = await sized(
          card,
          { themes: [longest, ...four.themes], inUse: "t-long" },
          canEdit,
        );
        const box = inTable(el, ".scroll")!;
        expect(box.scrollWidth, `${box.scrollWidth} in ${box.clientWidth}`).toBeLessThanOrEqual(
          box.clientWidth,
        );
        const name = row(el, "t-long")!.querySelector<HTMLElement>("[data-test=theme-row-t-long]")!;
        expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(
          box.getBoundingClientRect().right,
        );
      });
    }
  }

  for (const { window: width, card } of WIDTHS) {
    it(`fits a row carrying both status tags in a ${card}px card`, async () => {
      await page.viewport(width, 800);
      setLocale("es-ES");
      const el = await sized(card, { ...four, inUse: "t-summer" });
      const box = inTable(el, ".scroll")!;
      expect(box.scrollWidth, `${box.scrollWidth} in ${box.clientWidth}`).toBeLessThanOrEqual(
        box.clientWidth,
      );
      const both = row(el, "t-summer")!.querySelectorAll<HTMLElement>("wt-lozenge");
      expect(both).toHaveLength(2);
      for (const tag of both) {
        expect(tag.getBoundingClientRect().right).toBeLessThanOrEqual(
          box.getBoundingClientRect().right,
        );
      }
      const [first, second] = [...both].map((tag) => tag.getBoundingClientRect());
      expect(
        second!.top === first!.top ? second!.left >= first!.right : second!.top >= first!.bottom,
      ).toBe(true);
    });
  }

  it("decides the colours column by the card's width, not the window's", async () => {
    await page.viewport(1280, 800);
    const narrow = await sized(420);
    await expect.poll(() => columnKeys(narrow)).toEqual(["name", "status", "actions"]);
    cleanupWidgets();
    await page.viewport(390, 800);
    const wide = await sized(644);
    await expect.poll(() => columnKeys(wide)).toEqual(["name", "colours", "status", "actions"]);
  });

  it("follows the card as it narrows and widens", async () => {
    const el = await sized(644);
    expect(columnKeys(el)).toEqual(["name", "colours", "status", "actions"]);
    el.parentElement!.style.width = "310px";
    await expect.poll(() => columnKeys(el)).toEqual(["name", "actions"]);
    el.parentElement!.style.width = "900px";
    await expect.poll(() => columnKeys(el)).toEqual(["name", "colours", "status", "actions"]);
  });

  const frames = (count: number) =>
    Array.from({ length: count }).reduce<Promise<unknown>>(
      (chain) => chain.then(() => new Promise((resolve) => requestAnimationFrame(resolve))),
      Promise.resolve(),
    );

  it("a resize that keeps the same columns draws nothing again", async () => {
    const el = await sized(644);
    const render = vi.spyOn(el, "render");
    for (const width of [700, 900, 520]) {
      el.parentElement!.style.width = `${width}px`;
      await frames(3);
    }
    expect(render).not.toHaveBeenCalled();
    el.parentElement!.style.width = "420px";
    await expect.poll(() => columnKeys(el)).toEqual(["name", "status", "actions"]);
    expect(render).toHaveBeenCalled();
  });

  it("stops watching its width once removed, and watches again when put back", async () => {
    const el = await sized(644);
    const host = el.parentElement!;
    const render = vi.spyOn(el, "render");
    el.remove();
    host.style.width = "310px";
    await frames(3);
    expect(render).not.toHaveBeenCalled();
    host.append(el);
    await expect.poll(() => columnKeys(el)).toEqual(["name", "actions"]);
  });

  it("a width read waiting for its frame is dropped when the card is removed", async () => {
    const el = await sized(644);
    const waiting: number[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => {
      waiting.push(4242);
      return 4242;
    });
    const cancel = vi.spyOn(window, "cancelAnimationFrame");
    el.parentElement!.style.width = "310px";
    await expect.poll(() => waiting.length).toBeGreaterThan(0);
    el.remove();
    expect(cancel).toHaveBeenCalledWith(4242);
  });

  it("in the narrowest card the status tags follow the name", async () => {
    setLocale("en-GB");
    const el = await sized(310);
    expect(columnKeys(el)).toEqual(["name", "actions"]);
    const name = (key: string) => row(el, key)!.querySelector("td")!;
    expect(text(name("t-lucia").querySelector("[data-test=tag-in-use]"))).toBe("In use");
    expect(text(name("t-summer").querySelector("[data-test=tag-hard-to-read]"))).toBe(
      "1 hard to read",
    );
    expect(name("waitron").querySelector("[data-test=tag-built-in]")).not.toBeNull();
    expect(name("t-xmas").querySelector("wt-lozenge")).toBeNull();
  });

  it.each([
    [900, "waitron", "tag-built-in"],
    [310, "t-lucia", "tag-in-use"],
  ] as const)(
    "puts a badge 8 px after the name without making the row taller (%s px card, supervisor)",
    async (card, key, test) => {
      setLocale("en-GB");
      const plainList: ThemeList = { themes: [lucia, xmas], inUse: "t-lucia" };
      const el = await sized(card, plainList, false);
      const nameBox = (rowKey: string) =>
        row(el, rowKey)!.querySelector(`[data-test=theme-row-${rowKey}]`)!.getBoundingClientRect();
      const rowBox = (rowKey: string) => row(el, rowKey)!.getBoundingClientRect();
      const badge = row(el, key)!.querySelector(`[data-test=${test}]`)!.getBoundingClientRect();
      expect(Math.abs(badge.left - nameBox(key).right - 8)).toBeLessThanOrEqual(0.5);
      const offset = (rowKey: string) => nameBox(rowKey).top - rowBox(rowKey).top;
      expect(Math.abs(offset(key) - offset("t-xmas"))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(rowBox(key).height - rowBox("t-xmas").height)).toBeLessThanOrEqual(0.5);
    },
  );

  it.each([
    [1280, 900, "t-lucia", "tag-in-use"],
    [1280, 900, "t-summer", "tag-hard-to-read"],
    [800, 420, "t-lucia", "tag-in-use"],
    [800, 420, "t-summer", "tag-hard-to-read"],
  ] as const)(
    "keeps a row level with a plain row when its Status column holds a badge (%s px window, %s px card, %s)",
    async (window, card, key, test) => {
      await page.viewport(window, 800);
      setLocale("en-GB");
      const el = await sized(card, four, false);
      expect(columnKeys(el)).toContain("status");
      expect(row(el, key)!.querySelector(`td [data-test=${test}]`)).not.toBeNull();
      expect(row(el, key)!.querySelector("[part~=name-cell] wt-lozenge")).toBeNull();
      const height = (rowKey: string) => row(el, rowKey)!.getBoundingClientRect().height;
      expect(Math.abs(height(key) - height("t-xmas"))).toBeLessThanOrEqual(0.5);
    },
  );

  it("a tag that wraps under the name lines up with it", async () => {
    setLocale("en-GB");
    const el = await sized(310);
    const cell = row(el, "t-summer")!;
    const name = cell.querySelector("[data-test=theme-row-t-summer]")!.getBoundingClientRect();
    const tag = cell.querySelector("[data-test=tag-hard-to-read]")!.getBoundingClientRect();
    expect(Math.abs(tag.top - name.bottom - 8)).toBeLessThanOrEqual(0.5);
    expect(tag.left).toBeCloseTo(name.left, 0);
  });
});

it("offers localized column choices and restores a hidden theme colour", async () => {
  setLocale("es-ES");
  localStorage.setItem("waitron.themes.table:columns", '{"colours":false}');
  try {
    const el = await mount(four);
    const chooser = inTable(el, ".columns-trigger");
    expect(chooser?.getAttribute("aria-label")).toBe(
      TABLE_CUSTOMISATION_STRINGS.es["table.customise_columns"],
    );
    await userEvent.click(chooser!);
    expect(inTable(el, 'input[data-column="colours"]')).toHaveProperty("checked", false);
    expect(inTable(el, "wt-dialog")).toHaveProperty(
      "heading",
      TABLE_CUSTOMISATION_STRINGS.es["table.customise"],
    );
  } finally {
    localStorage.removeItem("waitron.themes.table:columns");
  }
});
