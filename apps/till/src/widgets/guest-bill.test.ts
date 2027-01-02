import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import {
  COUNTRY_PACKS,
  adjustmentLabel,
  guestBillLabelsFor,
  receiptLabelsFor,
} from "@waitron/country-packs";
import { SUPPORTED_LOCALES, formatMoney, formatPercent } from "@waitron/shared";
import { stagedLocaleLabels } from "@waitron/ui/src/i18n/language-chooser.js";
import type { TabLine } from "../api/kitchen-api.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { guestBillView, type GuestBillSource, type GuestBillView } from "../state/guest-bill.js";
import {
  cleanupWidgets,
  linesOf,
  measured,
  mountWidget,
  pageAt,
  resetPage,
  usePhoneFont,
} from "./test-helpers.js";
import { LANDSCAPE_PHONE } from "./chooser-styles.js";
import "./guest-bill.js";
import type { TillGuestBill } from "./guest-bill.js";

const originalLocale = currentLocale();
const ownName = (code: string) =>
  SUPPORTED_LOCALES.find((locale) => locale.code === code)?.label ??
  stagedLocaleLabels.get(code)!.name;
const OPENED = new Date(2026, 10, 26, 20, 58).toISOString();

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale(originalLocale);
});

const burger: TabLine = {
  customerName: "Beef burger",
  name: "Burg. beef",
  id: "b1",
  lineNo: 1,
  stationId: "grill",
  changesAfterSending: null,
  movable: true,
  productId: "burger",
  parentProductId: null,
  parentLineNo: null,
  quantity: "1.000",
  priceQuantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "14.50",
  servedAt: null,
  courseId: "mains",
  sentAt: null,
  firedAt: null,
  state: null,
  groupId: null,
  note: null,
  listId: null,
  menuItemId: "offer-burger",
  portion: true,
};

const view = (over: Partial<GuestBillSource> = {}): GuestBillView =>
  guestBillView({
    lines: [burger, { ...burger, id: "b2", lineNo: 2 }, { ...burger, id: "b3", lineNo: 3 }],
    discounts: [
      {
        id: "d-bill",
        lines: [],
        target: { kind: "bill" },
        action: "discount_percent",
        percentBp: 1000,
        amount: null,
        takes: "4.35",
        holds: "yes",
        origin: "given",
        reasonName: "Regular",
      },
    ],
    receiptTradingName: "Casa Delgado",
    legalName: "Delgado e Hijos SL",
    table: "4",
    shownAt: OPENED,
    languages: ["en-GB", "es-ES", "ca-ES"],
    language: "en-GB",
    total: "39.15",
    ...over,
  });

/** Mounts the guest's bill with a host that holds the guest's language pick, as Pay does. */
async function mount(guestBill: GuestBillView = view(), tipOffered = false) {
  const { el } = await mountWidget<TillGuestBill>("till-guest-bill", {
    view: guestBill,
    tipOffered,
  });
  el.addEventListener("guest-bill-language", (event) => {
    el.picked = (event as CustomEvent<{ code: string }>).detail.code;
  });
  return el;
}

/** The messages of errors thrown on the page until the test ends, ResizeObserver loops included. */
function windowErrors(): string[] {
  const errors: string[] = [];
  const record = (event: ErrorEvent) => errors.push(event.message);
  window.addEventListener("error", record);
  onTestFinished(() => window.removeEventListener("error", record));
  return errors;
}

const root = (el: TillGuestBill) => el.shadowRoot!;
const text = (el: TillGuestBill, selector: string) =>
  root(el).querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim();
const cells = (el: TillGuestBill, selector: string) =>
  [...root(el).querySelector(selector)!.children].map((cell) => cell.textContent!.trim()).join(" ");
type Chip = HTMLElement & { updateComplete: Promise<unknown> };
const chip = (el: TillGuestBill) =>
  root(el).querySelector<Chip>('wt-row-actions[data-sheet="guest-language"]');
const chipText = (el: TillGuestBill) =>
  chip(el)!.querySelector('[slot="trigger"]')!.textContent!.trim();
const choices = (el: TillGuestBill) =>
  [...chip(el)!.querySelectorAll<HTMLElement>("[data-choice]")].map((choice) => ({
    code: choice.dataset.choice,
    label: choice.textContent!.trim(),
  }));
const menuOpen = (el: TillGuestBill) =>
  chip(el)!.shadowRoot!.querySelector("[popover]")!.matches(":popover-open");

type FootButton = HTMLElement & { variant: string; disabled: boolean };
const foot = (el: TillGuestBill) =>
  [...root(el).querySelectorAll<FootButton>("wt-foot-button-bar wt-button")].map((button) => ({
    text: button.textContent!.trim(),
    variant: button.variant,
    disabled: button.disabled,
  }));
async function press(el: TillGuestBill, selector: string) {
  root(el).querySelector(selector)!.shadowRoot!.querySelector<HTMLElement>("button")!.click();
  await el.updateComplete;
}

async function pick(el: TillGuestBill, code: string) {
  await chip(el)!.updateComplete;
  await userEvent.click(chip(el)!.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!);
  await vi.waitFor(() => expect(menuOpen(el)).toBe(true));
  await userEvent.click(chip(el)!.querySelector<HTMLElement>(`[data-choice="${code}"]`)!);
  await el.updateComplete;
}

describe("till-guest-bill", () => {
  it("shows grouped extras below the dish at their own price before tipping", async () => {
    const lines = [1, 2].flatMap((lineNo) => [
      { ...burger, id: "b" + lineNo, lineNo },
      {
        ...burger,
        id: "x" + lineNo,
        lineNo: 10 + lineNo,
        parentLineNo: lineNo,
        customerName: "Bread",
        name: "Staff bread",
        unitPriceGross: "2.00",
      },
      {
        ...burger,
        id: "y" + lineNo,
        lineNo: 20 + lineNo,
        parentLineNo: lineNo,
        customerName: "Cheese",
        unitPriceGross: "1.00",
      },
    ]);
    const el = await mount(view({ lines, discounts: [], total: "35.00" }), true);
    expect(cells(el, "[data-guest-row]")).toBe("Beef burger\u00a0×\u00a02 €29.00");
    expect(cells(el, "[data-guest-row] + [data-guest-extra]")).toBe("Bread\u00a0×\u00a02 €4.00");
    expect(cells(el, "[data-guest-extra] + [data-guest-extra]")).toBe("Cheese\u00a0×\u00a02 €2.00");
    expect(cells(el, "[data-guest-total]")).toBe("Total €35.00");
  });

  it("draws each dish under its customer-facing name, never the staff name", async () => {
    const el = await mount();
    expect(cells(el, "[data-guest-row]")).toBe("Beef burger\u00a0×\u00a03 €43.50");
    expect(root(el).textContent).not.toContain("Burg. beef");
  });

  it("heads the bill with the venue, table and time shown today", async () => {
    vi.setSystemTime(new Date(2026, 10, 26, 22));
    onTestFinished(() => void vi.useRealTimers());
    const el = await mount();
    expect(text(el, "[data-guest-venue]")).toBe("Casa Delgado");
    expect(text(el, "h2")).toBe("Here is your bill");
    expect(text(el, "[data-guest-when]")).toBe("4 · Today 20:58");
    const legal = await mount(view({ receiptTradingName: null }));
    expect(text(legal, "[data-guest-venue]")).toBe("Delgado e Hijos SL");
  });

  it("shows a whole-bill discount above the box's total", async () => {
    const el = await mount();
    expect(cells(el, "[data-guest-discount]")).toBe("Discount 10% −\u2060€4.35");
    expect(cells(el, "[data-guest-total]")).toBe("Total €39.15");
  });

  it("draws a placeholder for the total until the box's total is read with the lines", async () => {
    const el = await mount(view({ total: null }));
    expect(root(el).querySelector("[data-guest-total] wt-placeholder")).not.toBeNull();
    expect(text(el, "[data-guest-total]")).toBe("Total");
  });

  it("says the bill could not be read, with no total, and has no Skip", async () => {
    const el = await mount(view({ lines: [], discounts: [], total: null, failed: true }));
    expect(text(el, "[data-guest-failed] [role=alert]")).toBe("The bill could not be loaded.");
    const total = root(el).querySelector<HTMLElement>("[data-guest-total]")!;
    expect(total.hidden).toBe(true);
    expect(total.getClientRects()).toHaveLength(0);
    expect(root(el).querySelector("[data-guest-skip]")).toBeNull();
    const shown = await mount();
    expect(root(shown).querySelector("[data-guest-failed]")).toBeNull();
  });

  it("offers each offered language by its own name, and no pill with one language", async () => {
    const el = await mount();
    expect(chipText(el)).toBe("English");
    expect(choices(el)).toEqual([
      { code: "en-GB", label: "English" },
      { code: "es-ES", label: ownName("es-ES") },
      { code: "ca-ES", label: ownName("ca-ES") },
    ]);
    expect(chip(el)!.querySelector('[aria-checked="true"]')!.getAttribute("data-choice")).toBe(
      "en-GB",
    );
    const one = await mount(view({ languages: ["es-ES"], language: "es-ES" }));
    expect(chip(one)).toBeNull();
  });

  it("marks each language's own name with that language", async () => {
    const el = await mount(view({ languages: ["es-ES", "ca-ES", "en-GB"], language: "es-ES" }));
    expect(chip(el)!.querySelector('[slot="trigger"]')!.getAttribute("lang")).toBe("es-ES");
    expect(
      [...chip(el)!.querySelectorAll<HTMLElement>("[data-choice]")].map((choice) => [
        choice.dataset.choice,
        choice.querySelector("[lang]")?.getAttribute("lang"),
      ]),
    ).toEqual([
      ["es-ES", "es-ES"],
      ["ca-ES", "ca-ES"],
      ["en-GB", "en-GB"],
    ]);
  });

  it("names every Spanish receipt language in its own language", async () => {
    const el = await mount(
      view({
        languages: ["es-ES", "en-GB", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"],
        language: "es-ES",
      }),
    );
    expect(choices(el).map(({ label }) => label)).toEqual([
      ownName("es-ES"),
      "English",
      ownName("ca-ES"),
      ownName("ca-ES-valencia"),
      "Galego",
      "Euskara",
    ]);
  });

  it("names Galician and Basque on the closed pill in their own language", async () => {
    const el = await mount(view({ languages: ["gl-ES", "eu-ES"], language: "gl-ES" }));
    expect(chipText(el)).toBe("Galego");
    await pick(el, "eu-ES");
    expect(chipText(el)).toBe("Euskara");
  });

  it.each([false, true])(
    "shows a set dish's supplement only when charged (covered=%s)",
    async (covered) => {
      const menu = { ...burger, id: "m1", customerName: "Daily menu", unitPriceGross: "14.00" };
      const el = await mount(
        view({
          lines: [
            menu,
            { ...burger, id: "b1", lineNo: 2, unitPriceGross: covered ? "0.00" : "2.00" },
            {
              ...burger,
              id: "x",
              lineNo: 3,
              parentLineNo: 2,
              customerName: "Bread",
              unitPriceGross: "1.50",
            },
          ],
          discounts: [],
          setMenus: {
            copies: [],
            recorded: {},
            setMenus: [{ lineId: "m1", copyId: "copy-1", lineNo: 1 }],
            dishes: [
              {
                lineId: "b1",
                setMenuLineId: "m1",
                place: 0,
                productId: "burger",
                variantId: null,
                priceCents: 0,
                countsAsCourseId: "mains",
                movable: true,
              },
            ],
            exact: true,
          },
        }),
      );
      const rows = [...root(el).querySelectorAll("[data-guest-row]")].map((row) =>
        [...row.children].map((cell) => cell.textContent!.trim()).join(" "),
      );
      const names = [...root(el).querySelectorAll("[data-guest-name]")];
      expect(names[1]!.getBoundingClientRect().left).toBe(names[0]!.getBoundingClientRect().left);
      expect(rows).toEqual(["Daily menu €14.00", covered ? "Beef burger" : "Beef burger +€2.00"]);
      expect(cells(el, "[data-guest-extra]")).toBe("Bread €1.50");
    },
  );

  it("shows a Basque guest yesterday, the amount and the rate in the selected language", async () => {
    vi.setSystemTime(new Date(2026, 10, 27, 8));
    onTestFinished(() => void vi.useRealTimers());
    const el = await mount(view({ languages: ["en-GB", "eu-ES"] }));
    await pick(el, "eu-ES");
    expect.soft(text(el, "[data-guest-when]")).toBe("4 · Atzo 20:58");
    expect.soft(cells(el, "[data-guest-row]")).toBe("Beef burger\u00a0×\u00a03 43,50 €");
    expect(text(el, "[data-guest-discount]")).toContain("% 10");
  });

  it("redraws the guest's words and money in the language picked", async () => {
    setLocale("es");
    vi.setSystemTime(new Date(2026, 10, 27, 8));
    onTestFinished(() => void vi.useRealTimers());
    const el = await mount();
    await pick(el, "ca-ES");
    const labels = guestBillLabelsFor("ca-ES");
    expect(menuOpen(el)).toBe(false);
    expect(chipText(el)).toBe(ownName("ca-ES"));
    expect(text(el, "h2")).toBe(labels.heading);
    expect(text(el, "[data-guest-when]")).toBe("4 · Ahir 20:58");
    expect(cells(el, "[data-guest-row]")).toBe(
      `Beef burger\u00a0×\u00a03 ${formatMoney("43.50", "ca-ES")}`,
    );
    const discount = adjustmentLabel(
      { kind: "discount", percentBp: 1000 },
      "ca-ES",
      receiptLabelsFor("ca-ES"),
    );
    expect(cells(el, "[data-guest-discount]")).toBe(`${discount} −${formatMoney("4.35", "ca-ES")}`);
    expect(cells(el, "[data-guest-total]")).toBe(
      `${labels.total} ${formatMoney("39.15", "ca-ES")}`,
    );
    expect(text(el, "[data-guest-done]")).toBe(labels.handBack);
    expect(root(el).querySelector("[data-guest-part]")!.getAttribute("lang")).toBe("ca-ES");
    expect(root(el).querySelector("[data-guest-skip]")).toBeNull();
  });

  it("heads the open language menu in the guest's language, not the staff's", async () => {
    const heading = async (el: TillGuestBill) => {
      await chip(el)!.updateComplete;
      await userEvent.click(chip(el)!.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!);
      await vi.waitFor(() => expect(menuOpen(el)).toBe(true));
      return chip(el)!.querySelector(".chip-menu-heading")!.textContent!.trim();
    };
    const catalan = await mount();
    await pick(catalan, "ca-ES");
    expect(await heading(catalan)).toBe("Idioma");
    cleanupWidgets();
    setLocale("es");
    const english = await mount(view({ language: "es-ES" }));
    await pick(english, "en-GB");
    expect(await heading(english)).toBe("Language");
  });

  it("names the language pill to a screen reader in the guest's language, marked as that language", async () => {
    const named = async (el: TillGuestBill) => {
      await chip(el)!.updateComplete;
      const trigger = chip(el)!.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!;
      const marked = trigger.closest("[lang]") ?? chip(el)!.closest("[lang]");
      return [trigger.getAttribute("aria-label"), marked?.getAttribute("lang")];
    };
    const el = await mount(view({ languages: ["en-GB", "es-ES"], language: "es-ES" }));
    expect(await named(el)).toEqual([
      `${ownName("es-ES")}, ${guestBillLabelsFor("es-ES").language}`,
      "es-ES",
    ]);
    await pick(el, "en-GB");
    expect(await named(el)).toEqual([
      `${ownName("en-GB")}, ${guestBillLabelsFor("en-GB").language}`,
      "en-GB",
    ]);
  });

  it("marks each dish's name with the language the names are written in, the rest the guest's", async () => {
    const el = await mount(
      view({
        lines: [{ ...burger, customerName: "Hamburguesa de ternera" }],
        discounts: [],
        languages: ["es-ES", "en-GB"],
        language: "es-ES",
        total: "14.50",
      }),
    );
    await pick(el, "en-GB");
    const name = root(el).querySelector("[data-guest-row] [data-guest-name]")!;
    expect(name.textContent).toBe("Hamburguesa de ternera");
    expect(name.getAttribute("lang")).toBe("es-ES");
    const price = root(el).querySelector("[data-guest-row]")!.lastElementChild!;
    expect(price.closest("[lang]")!.getAttribute("lang")).toBe("en-GB");
    expect(
      root(el).querySelector("[data-guest-total]")!.closest("[lang]")!.getAttribute("lang"),
    ).toBe("en-GB");
  });

  it("reports the guest's pick to its host and leaves the staff language alone", async () => {
    const el = await mount();
    const picks: string[] = [];
    el.addEventListener("guest-bill-language", (event) =>
      picks.push((event as CustomEvent<{ code: string }>).detail.code),
    );
    await pick(el, "es-ES");
    expect(picks).toEqual(["es-ES"]);
    expect(currentLocale()).toBe("en");
  });

  it("writes the day in the guest's language when choosing Finnish", async () => {
    vi.setSystemTime(new Date(2026, 10, 26, 22));
    onTestFinished(() => void vi.useRealTimers());
    const el = await mount(view({ languages: ["en-GB", "fi-FI"] }));
    await pick(el, "fi-FI");
    expect(text(el, "[data-guest-when]")).toContain("Tänään 20:58");
  });

  it("names its scrolling area by the guest's heading", async () => {
    const el = await mount();
    await pick(el, "ca-ES");
    const panel = root(el).querySelector<HTMLElement & { bodyLabel: string }>(
      "wt-full-screen-panel",
    )!;
    expect(panel.bodyLabel).toBe(guestBillLabelsFor("ca-ES").heading);
  });

  it("keeps a long dish's price on a phone's screen", async () => {
    await page.viewport(390, 844);
    try {
      const long = {
        ...burger,
        customerName: "Slowroastedmountainbeefburgerwithbluecheeseandcaramelisedonions",
      };
      const el = await mount(view({ lines: [long], discounts: [] }));
      const price = root(el).querySelector("[data-guest-row]")!.lastElementChild!;
      expect(price.textContent!.trim()).toBe("€14.50");
      expect(price.getBoundingClientRect().right).toBeLessThanOrEqual(390);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it("draws the language pill with no fill, on the page's ground as frame ah 1 does", async () => {
    const el = await mount();
    await chip(el)!.updateComplete;
    const pill = chip(el)!.shadowRoot!.querySelector<HTMLElement>('[part="trigger"]')!;
    expect(getComputedStyle(pill).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  });

  const kg = { unitPrecision: 3, unitName: { es: "kg" }, hardwareUnit: "kg" as const };
  const space = (el: TillGuestBill, name: string) =>
    parseFloat(getComputedStyle(el).getPropertyValue(name));
  const wordsOf = (part: Node) => {
    const words = document.createRange();
    words.selectNodeContents(part);
    return words;
  };
  const box = (part: Node) => wordsOf(part).getBoundingClientRect();

  it("writes each amount after its dish's name, in the bill's language, and one counted dish by its name alone", async () => {
    const lines = [
      burger,
      { ...burger, ...kg, id: "bass", lineNo: 2, customerName: "Sea bass", quantity: "1.250" },
      { ...burger, ...kg, id: "ham", lineNo: 3, customerName: "Ham", quantity: "0.200" },
      { ...burger, ...kg, id: "hake", lineNo: 4, customerName: "Hake", quantity: "1.000" },
      { ...burger, id: "half", lineNo: 5, unitPrecision: 1, quantity: "0.500" },
      { ...burger, id: "tea", lineNo: 6, customerName: "Tea", quantity: "2.000" },
    ];
    const el = await mount(view({ lines, discounts: [], language: "es-ES" }));
    const dishes = [...root(el).querySelectorAll("[data-guest-row]")].map(
      (row) => row.firstElementChild!.textContent,
    );
    expect(dishes).toEqual([
      "Beef burger",
      "Sea bass\u00a01,25\u00a0kg",
      "Ham\u00a0200\u00a0g",
      "Hake\u00a01\u00a0kg",
      "Beef burger\u00a0×\u00a00,5",
      "Tea\u00a0×\u00a02",
    ]);
  });

  it.each([390, 320])(
    "starts every name and discount at the row's left edge, and keeps each amount whole beside its name's last word, on a %i px phone",
    async (width) => {
      await pageAt(width, 844);
      onTestFinished(resetPage);
      const amounts = [
        { ...kg, quantity: "0.200" },
        { ...kg, quantity: "1.250" },
        { quantity: "2.000" },
      ];
      // One letter longer each time, so some name's last word ends just where its line does.
      const names = Array.from(
        { length: 10 },
        (_, i) => `Grilled hake with lemon ${"m".repeat(i + 1)}`,
      );
      const lines = names.flatMap((customerName, at) =>
        amounts.map((amount, kind) => ({
          ...burger,
          ...amount,
          customerName,
          id: `${at}-${kind}`,
          lineNo: at * amounts.length + kind + 1,
        })),
      );
      const el = await mount(view({ lines, language: "es-ES" }));
      const rows = [...root(el).querySelectorAll("[data-guest-row]")];
      expect(rows).toHaveLength(lines.length);
      const heights = new Set<number>();
      for (const row of rows) {
        const [dish, price] = [...row.children];
        const edge = row.getBoundingClientRect().left + space(el, "--wt-space-4");
        expect(box(dish!).left).toBe(edge);
        const amount = dish!.querySelector(".row-qty")!;
        const tops = new Set([...wordsOf(amount).getClientRects()].map(({ top }) => top));
        expect.soft(tops.size, row.textContent!).toBe(1);
        const lastWord = [...dish!.querySelector("[data-guest-name]")!.getClientRects()].at(-1)!;
        expect.soft([...tops][0], row.textContent!).toBe(lastWord.top);
        expect(box(price!).left - box(dish!).right).toBeGreaterThanOrEqual(
          space(el, "--wt-space-2"),
        );
        expect(box(price!).right).toBeLessThanOrEqual(width);
        heights.add(row.getBoundingClientRect().height);
      }
      expect(heights.size).toBeGreaterThan(1);
      const discount = root(el).querySelector("[data-guest-discount]")!;
      expect(box(discount.firstElementChild!).left).toBe(box(rows[0]!.firstElementChild!).left);
    },
  );

  it("keeps an amount whole when its name is one word longer than a line", async () => {
    await pageAt(320, 844);
    onTestFinished(resetPage);
    const lines = Array.from({ length: 40 }, (_, at) => ({
      ...burger,
      ...kg,
      id: `${at}`,
      lineNo: at + 1,
      customerName: "m".repeat(at + 10),
      quantity: "0.200",
    }));
    const el = await mount(view({ lines, discounts: [], language: "es-ES" }));
    const rows = [...root(el).querySelectorAll("[data-guest-row]")];
    expect(rows).toHaveLength(lines.length);
    for (const row of rows) {
      const [dish, price] = [...row.children];
      const amount = dish!.querySelector(".row-qty")!;
      expect
        .soft(new Set([...wordsOf(amount).getClientRects()].map(({ top }) => top)).size)
        .toBe(1);
      expect
        .soft(box(price!).left - box(dish!).right)
        .toBeGreaterThanOrEqual(space(el, "--wt-space-2"));
    }
  });

  it("wraps a venue's long unit on a phone at the largest text, clear of a price still on the screen", async () => {
    await pageAt(390, 844, 130);
    onTestFinished(resetPage);
    const unit = {
      unitPrecision: 3,
      unitName: { es: "large portion for sharing between four people" },
    };
    const lines = [{ ...burger, ...unit, customerName: "Rice with lobster" }];
    const el = await mount(view({ lines, discounts: [], language: "es-ES" }));
    const [dish, price] = [...root(el).querySelector("[data-guest-row]")!.children];
    expect(dish!.textContent).toBe(
      "Rice with lobster\u00a01\u00a0large portion for sharing between four people",
    );
    expect(box(price!).left - box(dish!).right).toBeGreaterThanOrEqual(space(el, "--wt-space-2"));
    expect(box(price!).right).toBeLessThanOrEqual(390);
  });

  it("Done hands the bill back once", async () => {
    const selector = "[data-guest-done]";
    const el = await mount();
    const done = vi.fn();
    document.addEventListener("guest-bill-done", done);
    try {
      root(el).querySelector<HTMLElement>(selector)!.click();
    } finally {
      document.removeEventListener("guest-bill-done", done);
    }
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe("till-guest-bill's tip", () => {
  const tiles = (el: TillGuestBill) =>
    [...root(el).querySelectorAll<HTMLElement>("[data-guest-tip]")].map((tile) => ({
      label: tile.shadowRoot!.querySelector('[part="label"]')!.textContent!.trim(),
      hint: tile.shadowRoot!.querySelector('[part="hint"]')?.textContent?.trim() ?? "",
      pressed: tile.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed"),
    }));
  const focusTile = (el: TillGuestBill, percent: number) => {
    const tile = root(el).querySelector<HTMLElement>(`[data-guest-tip="${percent}"]`)!;
    tile.shadowRoot!.querySelector<HTMLElement>("button")!.focus();
    expect(root(el).activeElement).toBe(tile);
  };
  const english = guestBillLabelsFor("en-GB");

  function heard(el: TillGuestBill) {
    const tips: unknown[] = [];
    const handBacks: unknown[] = [];
    el.addEventListener("guest-bill-tip-done", (event) =>
      tips.push((event as CustomEvent<unknown>).detail),
    );
    el.addEventListener("guest-bill-done", (event) =>
      handBacks.push((event as CustomEvent<unknown>).detail),
    );
    return { tips, handBacks };
  }

  it("offers Leave a tip? over No tip when a tip can be offered", async () => {
    const el = await mount(view(), true);
    expect(foot(el)).toEqual([
      { text: "Leave a tip?", variant: "primary", disabled: false },
      { text: "No tip", variant: "secondary", disabled: false },
    ]);
  });

  it("keeps the one Done button when no tip can be offered", async () => {
    const el = await mount(view(), false);
    expect(foot(el)).toEqual([{ text: "Done", variant: "primary", disabled: false }]);
    el.showTipsImmediately = true;
    await el.updateComplete;
    expect(tiles(el)).toEqual([]);
    expect(foot(el)).toEqual([{ text: "Done", variant: "primary", disabled: false }]);
  });

  it("offers no tip on a failed read, only the one Done button beside the failure", async () => {
    const el = await mount(view({ lines: [], discounts: [], total: null, failed: true }), true);
    expect(text(el, "[data-guest-failed] [role=alert]")).toBe("The bill could not be loaded.");
    expect(root(el).querySelector("[data-guest-leave-tip]")).toBeNull();
    expect(foot(el)).toEqual([{ text: "Done", variant: "primary", disabled: false }]);
  });

  it("keeps the dishes and total on the bill with the venue's rates and only No tip", async () => {
    const el = await mount(view(), true);
    el.tipRates = ["7", "12.5"];
    await press(el, "[data-guest-leave-tip]");
    expect(text(el, "h2")).toBe("Here is your bill");
    expect(text(el, "[data-guest-when]")).toMatch(/^4 · /);
    expect(cells(el, "[data-guest-total]")).toBe("Total €39.15");
    expect(tiles(el)).toEqual([
      { label: "7%", hint: "€2.74", pressed: null },
      { label: "12.5%", hint: "€4.89", pressed: null },
    ]);
    expect(root(el).querySelector("[data-guest-skip]")).toBeNull();
    expect(chip(el)).not.toBeNull();
    expect(foot(el)).toEqual([{ text: "No tip", variant: "secondary", disabled: false }]);
  });

  it("hands back the rate's amount in one tap", async () => {
    const el = await mount(view(), true);
    const { tips, handBacks } = heard(el);
    await press(el, "[data-guest-leave-tip]");
    await press(el, '[data-guest-tip="10"]');
    expect(tips).toEqual([{ amount: "3.92", percent: 10 }]);
    expect(handBacks).toEqual([]);
  });

  it("hands back without a tip directly from the choices", async () => {
    const el = await mount(view(), true);
    const { tips, handBacks } = heard(el);
    await press(el, "[data-guest-leave-tip]");
    expect(root(el).querySelector("[data-guest-tip-back]")).toBeNull();
    await press(el, "[data-guest-done]");
    expect(handBacks).toEqual([null]);
    expect(tips).toEqual([]);
  });

  it("leaves the tiles unavailable until the bill's total arrives", async () => {
    const el = await mount(view({ total: null }), true);
    const { tips } = heard(el);
    await press(el, "[data-guest-leave-tip]");
    expect(root(el).querySelector("[data-guest-total] wt-placeholder")).not.toBeNull();
    expect(tiles(el).map(({ hint }) => hint)).toEqual(["", "", ""]);
    const choice = (selector: string) =>
      root(el).querySelector(selector)!.shadowRoot!.querySelector("button")!;
    expect(choice("[data-guest-custom]").disabled).toBe(true);
    expect(root(el).activeElement?.id).toBe("guest-bill-heading");
    expect(choice('[data-guest-tip="10"]').disabled).toBe(true);
    await press(el, '[data-guest-tip="10"]');
    expect(tips).toEqual([]);
    el.view = view();
    await el.updateComplete;
    expect(choice("[data-guest-custom]").disabled).toBe(false);
    await press(el, '[data-guest-tip="10"]');
    expect(tips).toEqual([{ amount: "3.92", percent: 10 }]);
  });

  it("leaves out 5% when it comes to €0.00 on a €0.09 bill, showing 10% and 15%", async () => {
    const el = await mount(view({ total: "0.09" }), true);
    await press(el, "[data-guest-leave-tip]");
    expect(tiles(el)).toEqual([
      { label: "10%", hint: "€0.01", pressed: null },
      { label: "15%", hint: "€0.01", pressed: null },
    ]);
    expect(root(el).querySelector('[data-guest-tip="5"]')).toBeNull();
  });

  it.each([
    ["0.03", ["5", "10", "15"]],
    ["20.00", ["0.01"]],
  ] as const)(
    "offers only Other amount when all rates round to zero on a €%s bill",
    async (total, rates) => {
      const el = await mount(view({ total }), true);
      el.tipRates = rates;
      await el.updateComplete;
      expect(root(el).querySelector("[data-guest-leave-tip]")).not.toBeNull();
      await press(el, "[data-guest-leave-tip]");
      expect(tiles(el)).toEqual([]);
      expect(root(el).activeElement?.hasAttribute("data-guest-custom")).toBe(true);
    },
  );

  it("keeps the choices open and focuses its heading when the bill shrinks to €0.03 on a rate", async () => {
    const el = await mount(view(), true);
    const { tips } = heard(el);
    await press(el, "[data-guest-leave-tip]");
    focusTile(el, 10);
    el.view = view({ total: "0.03" });
    await el.updateComplete;

    expect(text(el, "h2")).toBe("Here is your bill");
    expect(tiles(el)).toEqual([]);
    expect(root(el).querySelector("[data-guest-custom]")).not.toBeNull();
    await expect.poll(() => root(el).activeElement?.id).toBe("guest-bill-heading");
    el.view = view();
    await el.updateComplete;
    expect(tiles(el).map(({ pressed }) => pressed)).toEqual([null, null, null]);
    expect(tips).toEqual([]);
  });

  it("shows a rate again when the bill grows enough for its tip", async () => {
    const el = await mount(view(), true);
    await press(el, "[data-guest-leave-tip]");
    el.view = view({ total: "0.09" });
    await el.updateComplete;
    expect(tiles(el).map(({ label }) => label)).toEqual(["10%", "15%"]);
    el.view = view();
    await el.updateComplete;
    expect(tiles(el).map(({ label, pressed }) => [label, pressed])).toEqual([
      ["5%", null],
      ["10%", null],
      ["15%", null],
    ]);
  });

  it("keeps focus on 10% when the bill grows and 5% appears before it, so Enter picks 10%", async () => {
    const el = await mount(view({ total: "0.09" }), true);
    const { tips } = heard(el);
    await press(el, "[data-guest-leave-tip]");
    focusTile(el, 10);
    el.view = view({ total: "1.00" });
    await el.updateComplete;

    expect(tiles(el).map(({ label }) => label)).toEqual(["5%", "10%", "15%"]);
    expect((root(el).activeElement as HTMLElement | null)?.dataset.guestTip).toBe("10");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(tips).toEqual([{ amount: "0.10", percent: 10 }]);
  });

  it("moves focus from 5% to the tip's heading when the bill shrinks and 5% is left out, so Enter picks nothing", async () => {
    const el = await mount(view(), true);
    const { tips } = heard(el);
    await press(el, "[data-guest-leave-tip]");
    expect(root(el).activeElement?.getAttribute("data-guest-tip")).toBe("5");
    el.view = view({ total: "0.09" });
    await el.updateComplete;

    await expect.poll(() => root(el).activeElement?.id).toBe("guest-bill-heading");
    expect(text(el, "h2")).toBe("Here is your bill");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(tiles(el).map(({ pressed }) => pressed)).toEqual([null, null]);
    expect(tips).toEqual([]);
  });

  it("words the tip, its percentages and its money in the guest's language", async () => {
    const el = await mount(view(), true);
    await pick(el, "ca-ES");
    const labels = guestBillLabelsFor("ca-ES");
    expect(foot(el).map(({ text }) => text)).toEqual([labels.leaveTip, labels.noTip]);
    await press(el, "[data-guest-leave-tip]");
    expect(text(el, "h2")).toBe(labels.heading);
    expect(text(el, "[data-guest-total] > :last-child")).toBe(
      formatMoney("39.15", "ca-ES").replace(/\s+/g, " "),
    );
    expect(formatPercent(10, "ca-ES")).not.toBe(formatPercent(10, "en-GB"));
    expect(tiles(el).map(({ label, hint }) => `${label} ${hint}`)).toEqual(
      [
        [5, "1.96"],
        [10, "3.92"],
        [15, "5.87"],
      ].map(([percent, amount]) => {
        return `${formatPercent(percent as number, "ca-ES")} ${formatMoney(amount as string, "ca-ES")}`;
      }),
    );
    expect(foot(el).map(({ text }) => text)).toEqual([labels.noTip]);
    expect(root(el).querySelector("[data-guest-part]")!.getAttribute("lang")).toBe("ca-ES");
    expect(root(el).querySelector("wt-foot-button-bar")!.getAttribute("lang")).toBe("ca-ES");
    expect(
      root(el).querySelector("[data-guest-tip]")!.closest("[lang]")!.getAttribute("lang"),
    ).toBe("ca-ES");
  });

  it("names its scrolling area by the bill heading with tips open", async () => {
    const el = await mount(view(), true);
    await press(el, "[data-guest-leave-tip]");
    const panel = root(el).querySelector<HTMLElement & { bodyLabel: string }>(
      "wt-full-screen-panel",
    )!;
    expect(panel.bodyLabel).toBe("Here is your bill");
  });

  it("goes back to the bill and forgets the choice when a tip can no longer be offered", async () => {
    const el = await mount(view(), true);
    const { tips } = heard(el);
    await press(el, "[data-guest-leave-tip]");
    el.tipOffered = false;
    await el.updateComplete;

    expect(text(el, "h2")).toBe(english.heading);
    expect(root(el).querySelector("[data-guest-tip-done]")).toBeNull();
    expect(foot(el)).toEqual([{ text: "Done", variant: "primary", disabled: false }]);
    el.tipOffered = true;
    await el.updateComplete;
    expect(tiles(el)).toEqual([]);
    await press(el, "[data-guest-leave-tip]");
    expect(tiles(el).map(({ pressed }) => pressed)).toEqual([null, null, null]);
    expect(tips).toEqual([]);
  });

  it("goes back to the bill, focus on its heading, when the read fails on the tip's step", async () => {
    const el = await mount(view(), true);
    const { tips } = heard(el);
    await press(el, "[data-guest-leave-tip]");
    focusTile(el, 10);
    el.view = view({ lines: [], discounts: [], total: null, failed: true });
    await el.updateComplete;

    expect(text(el, "h2")).toBe(english.heading);
    expect(root(el).querySelector("[data-guest-tip]")).toBeNull();
    expect(text(el, "[data-guest-failed] [role=alert]")).toBe("The bill could not be loaded.");
    expect(foot(el)).toEqual([{ text: "Done", variant: "primary", disabled: false }]);
    await expect.poll(() => root(el).activeElement?.id).toBe("guest-bill-heading");
    expect(tips).toEqual([]);
  });

  it("says the bill could not be read in the guest's language, not the staff's", async () => {
    const el = await mount(view({ lines: [], discounts: [], total: null, failed: true }), true);
    await pick(el, "es-ES");
    const failed = () => root(el).querySelector("[data-guest-failed]")!;
    const spanish = guestBillLabelsFor("es-ES").failed;
    expect(spanish).not.toBe("The bill could not be loaded.");
    expect(text(el, "[data-guest-failed] [role=alert]")).toBe(spanish);
    expect(failed().closest("[lang]")!.getAttribute("lang")).toBe("es-ES");
  });

  it("lets a guest decline with the keyboard after revealing the rates", async () => {
    const el = await mount(view(), true);
    const { handBacks, tips } = heard(el);
    await press(el, "[data-guest-leave-tip]");
    expect(root(el).activeElement?.getAttribute("data-guest-tip")).toBe("5");
    root(el).querySelector<HTMLElement>("[data-guest-done]")!.focus();
    expect(root(el).activeElement?.hasAttribute("data-guest-done")).toBe(true);
    await userEvent.keyboard("{Enter}");
    expect(handBacks).toEqual([null]);
    expect(tips).toEqual([]);
  });

  it("lets a guest reveal and choose the first rate with the keyboard", async () => {
    const el = await mount(view(), true);
    const { tips } = heard(el);
    root(el).querySelector<HTMLElement>("[data-guest-leave-tip]")!.focus();
    await userEvent.keyboard("{Enter}");
    expect(root(el).activeElement?.getAttribute("data-guest-tip")).toBe("5");
    await userEvent.keyboard("{Enter}");
    expect(tips).toEqual([{ amount: "1.96", percent: 5 }]);
  });

  async function mountCustom() {
    const el = await mount(view(), true);
    el.addEventListener("guest-bill-custom-step", (event) => {
      el.customStep = (event as CustomEvent<{ custom: boolean }>).detail.custom;
    });
    await press(el, "[data-guest-leave-tip]");
    return el;
  }

  it("moves focus to the new step's heading after Other amount and after Back from Other amount", async () => {
    const el = await mountCustom();
    const focused = () => root(el).activeElement;
    // From nowhere, as after a tap that focuses nothing, not from the heading focus already follows.
    const blur = () => (focused() as HTMLElement | null)?.blur();
    blur();
    await press(el, "[data-guest-custom]");
    await expect.poll(() => focused()?.textContent?.trim()).toBe(english.customHeading);
    expect(focused()?.localName).toBe("h2");
    blur();
    await press(el, "[data-guest-custom-back]");
    await expect.poll(() => focused()?.textContent?.trim()).toBe(english.heading);
    expect(focused()?.localName).toBe("h2");
  });

  it("moves keyboard focus from Other amount and Back to the percentages to the new step's heading", async () => {
    const el = await mountCustom();
    const focused = () => root(el).activeElement;
    for (const [part, title] of [
      ["data-guest-custom", english.customHeading],
      ["data-guest-custom-back", english.heading],
    ] as const) {
      root(el)
        .querySelector(`[${part}]`)!
        .shadowRoot!.querySelector<HTMLElement>("button")!
        .focus();
      expect(focused()?.hasAttribute(part)).toBe(true);
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => focused()?.textContent?.trim()).toBe(title);
      expect(focused()?.localName).toBe("h2");
    }
  });

  it("returns focus to the bill's heading when the tip is withdrawn while a tile has focus", async () => {
    const el = await mount(view(), true);
    await press(el, "[data-guest-leave-tip]");
    const tile = root(el).querySelector<HTMLElement>('[data-guest-tip="10"]')!;
    tile.shadowRoot!.querySelector<HTMLElement>("button")!.focus();
    expect(root(el).activeElement).toBe(tile);
    el.tipOffered = false;
    await el.updateComplete;

    await expect.poll(() => root(el).activeElement?.id).toBe("guest-bill-heading");
    expect(text(el, "h2")).toBe(english.heading);
  });

  for (const [change, leaveOut] of [
    ["the bill shrinks to €0.00", (el: TillGuestBill) => (el.view = view({ total: "0.00" }))],
    ["the tip is withdrawn", (el: TillGuestBill) => (el.tipOffered = false)],
  ] as const) {
    it(`moves focus from Leave a tip? to the bill's heading when ${change}`, async () => {
      const el = await mount(view(), true);
      root(el).querySelector<HTMLElement>("[data-guest-leave-tip]")!.focus();
      expect(root(el).activeElement?.hasAttribute("data-guest-leave-tip")).toBe(true);
      leaveOut(el);
      await el.updateComplete;

      expect(root(el).querySelector("[data-guest-leave-tip]")).toBeNull();
      await expect.poll(() => root(el).activeElement?.id).toBe("guest-bill-heading");
      expect(text(el, "h2")).toBe(english.heading);
    });

    it(`keeps focus on No tip's button, now Done, when ${change}`, async () => {
      const el = await mount(view(), true);
      root(el).querySelector<HTMLElement>("[data-guest-done]")!.focus();
      expect(root(el).activeElement?.hasAttribute("data-guest-done")).toBe(true);
      leaveOut(el);
      await el.updateComplete;

      expect(foot(el)).toEqual([{ text: "Done", variant: "primary", disabled: false }]);
      await expect.poll(() => root(el).activeElement?.hasAttribute("data-guest-done")).toBe(true);
    });
  }

  it("keeps focus on the language choice when the step changes under it", async () => {
    const el = await mount(view(), true);
    await press(el, "[data-guest-leave-tip]");
    expect(root(el).activeElement?.getAttribute("data-guest-tip")).toBe("5");
    chip(el)!.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!.focus();
    const before = root(el).activeElement;
    expect(before).toBe(chip(el));
    el.tipOffered = false;
    await el.updateComplete;
    await el.updateComplete;

    expect(root(el).activeElement).toBe(before);
  });
});

describe("till-guest-bill at different screen sizes", () => {
  const guestLanguages = [
    ...new Set(COUNTRY_PACKS.flatMap((pack) => Object.keys(pack.guestBillLabels ?? {}))),
  ];

  const fiveDishes = view({
    lines: [1, 2, 3, 4, 5].map((n) => ({
      ...burger,
      id: `d${n}`,
      lineNo: n,
      productId: `dish-${n}`,
      menuItemId: `offer-${n}`,
      customerName: `Dish ${n}`,
    })),
  });
  async function mountAt(
    width: number,
    height: number,
    bill: GuestBillView = fiveDishes,
    textScale = 100,
  ) {
    await pageAt(width, height, textScale);
    onTestFinished(resetPage);
    const el = await mount(bill, true);
    Object.assign(el.parentElement!.style, { position: "fixed", inset: "0" });
    await measured();
    return el;
  }
  const body = (el: TillGuestBill) =>
    root(el)
      .querySelector("wt-full-screen-panel")!
      .shadowRoot!.querySelector<HTMLElement>('[part="body"]')!;
  const footBar = (el: TillGuestBill) => root(el).querySelector("wt-foot-button-bar")!;
  const footButtons = (el: TillGuestBill) =>
    [...footBar(el).querySelectorAll("wt-button")].map((button) => button.getBoundingClientRect());
  const footOrder = (el: TillGuestBill) =>
    [...footBar(el).querySelectorAll("wt-button")].map((button) =>
      button.getAttributeNames().find((name) => name.startsWith("data-guest-"))!,
    );
  const inView = (el: TillGuestBill, shown: Element) => {
    const visible = body(el).getBoundingClientRect();
    const box = shown.getBoundingClientRect();
    return [box.top >= visible.top, box.bottom <= visible.bottom];
  };
  async function toTipStep(el: TillGuestBill) {
    root(el).querySelector("[data-guest-leave-tip]")!.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
    await measured();
  }

  it.each([
    [390, 844, 100],
    [360, 640, 100],
    [360, 640, 130],
    [360, 540, 130],
    [844, 390, 100],
    [760, 600, 100],
  ])(
    "pins the centred total over a scrolling long bill at %i × %i, text scale %i",
    async (width, height, scale) => {
      const loaded = view({
        lines: Array.from({ length: 24 }, (_, i) => ({
          ...burger,
          customerName: `Dish ${i}`,
          id: String(i),
          lineNo: i + 1,
        })),
        discounts: [],
        total: "348.00",
      });
      const el = await mountAt(
        width,
        height,
        view({ lines: [], discounts: [], total: null }),
        scale,
      );
      el.view = loaded;
      await el.updateComplete;
      await measured();
      const total = root(el).querySelector("[data-guest-total]")!;
      if (width > height) {
        const [no, ask] = footButtons(el);
        expect.soft(no!.top).toBe(ask!.top);
        expect.soft(no!.right).toBeLessThan(ask!.left);
      }
      const strip = total.getBoundingClientRect();
      expect(strip.bottom).toBeCloseTo(footBar(el).getBoundingClientRect().top, 0);
      const amount = total.lastElementChild!.getBoundingClientRect();
      expect(amount.top - strip.top).toBeCloseTo(strip.bottom - amount.bottom, 0);
      const dishes = [...root(el).querySelectorAll("[data-guest-row]")];
      const fractions = dishes.map((dish) => {
        const box = dish.querySelector("[data-guest-name]")!.getBoundingClientRect();
        return (strip.top - box.top) / box.height;
      });
      expect(fractions.some((fraction) => fraction >= 0.24 && fraction <= 0.76)).toBe(true);
      body(el).scrollTop = body(el).scrollHeight;
      expect(dishes.at(-1)!.getBoundingClientRect().bottom).toBeCloseTo(strip.top, 0);
      expect(total.getBoundingClientRect().top).toBe(strip.top);

      await toTipStep(el);
      const rows = root(el).querySelectorAll("[data-guest-row]");
      expect(rows).toHaveLength(24);
      const pinned = root(el).querySelector("[data-guest-total]")!;
      const tips = root(el).querySelector("[data-guest-tip]")!.getBoundingClientRect();
      const box = pinned.getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(body(el).getBoundingClientRect().top);
      expect(box.bottom).toBeLessThanOrEqual(tips.top);
      const first = rows[0]!.getBoundingClientRect();
      if (width > height) expect(first.right).toBeLessThanOrEqual(box.left);
      else expect(first.bottom).toBeLessThanOrEqual(box.top);
      const scroll = root(el).querySelector<HTMLElement>(".dishes")!;
      expect.soft(scroll.tabIndex).toBe(0);
      await expect.element(scroll).toHaveAccessibleName("Here is your bill");
      if (width > height) {
        const edge = scroll.getBoundingClientRect();
        expect.soft(tips.left - edge.right).toBeCloseTo(16, 0);
        expect.soft(box.top).toBeCloseTo(edge.top, 0);
        expect.soft(getComputedStyle(scroll).borderRightWidth).not.toBe("0px");
        expect
          .soft(
            [...rows].some((row) => {
              const name = row.querySelector("[data-guest-name]")!.getBoundingClientRect();
              const fraction = (edge.bottom - name.top) / name.height;
              return fraction >= 0.24 && fraction <= 0.76;
            }),
          )
          .toBe(true);
      } else expect(getComputedStyle(pinned).boxShadow).not.toBe("none");
      scroll.scrollTop = scroll.scrollHeight;
      expect(pinned.getBoundingClientRect().top).toBe(box.top);
      expect(rows[23]!.getBoundingClientRect().bottom).toBeLessThanOrEqual(
        width > height ? footBar(el).getBoundingClientRect().top : Math.ceil(box.top),
      );
      // Let the initial resize settle so it cannot refresh the name after the language change.
      await measured();
      await measured();
      el.picked = "es-ES";
      await el.updateComplete;
      await measured();
      await expect.element(scroll).toHaveAccessibleName(guestBillLabelsFor("es-ES").heading);
    },
  );

  it.each([
    [360, 640, 100],
    [640, 360, 100],
    [640, 360, 130],
    [360, 640, 130],
    [390, 844, 100],
    [760, 600, 100],
  ])("pairs four rates above Other at %i × %i, text scale %i", async (width, height, scale) => {
    const el = await mountAt(
      width,
      height,
      { ...fiveDishes, language: "es-ES", total: "108.00" },
      scale,
    );
    el.tipRates = ["5", "10", "15", "20"];
    await toTipStep(el);
    await measured();
    const rates = [...root(el).querySelectorAll("[data-guest-tip]")].map((tile) =>
      tile.getBoundingClientRect(),
    );
    for (const tile of root(el).querySelectorAll("[data-guest-tip]")) {
      for (const part of tile.shadowRoot!.querySelectorAll('[part="label"], [part="hint"]')) {
        const range = document.createRange();
        range.selectNodeContents(part);
        expect(linesOf(range), part.textContent!).toBe(1);
      }
    }
    expect(rates.map((rect) => rect.top)).toEqual([
      rates[0]!.top,
      rates[0]!.top,
      rates[2]!.top,
      rates[2]!.top,
    ]);
    expect(rates[2]!.top).toBeGreaterThanOrEqual(rates[0]!.bottom);
    const other = root(el).querySelector("[data-guest-custom]")!.getBoundingClientRect();
    expect(other.top).toBeGreaterThanOrEqual(rates[2]!.bottom);
    expect(other.bottom).toBeLessThanOrEqual(footBar(el).getBoundingClientRect().top);
    expect(
      root(el).querySelector("[data-guest-total]")!.getBoundingClientRect().top,
    ).toBeGreaterThanOrEqual(body(el).getBoundingClientRect().top);
  });

  it("shows the Total without scrolling, the heading scrolling with the bill and the foot's buttons side by side", async () => {
    const el = await mountAt(844, 390);
    expect(root(el).querySelectorAll("[data-guest-row]")).toHaveLength(5);
    expect(body(el).scrollHeight).toBeGreaterThan(body(el).clientHeight);
    expect(body(el).scrollTop).toBe(0);
    expect(inView(el, root(el).querySelector("[data-guest-total]")!)).toEqual([true, true]);
    expect(root(el).querySelector("#guest-bill-heading")!.closest("header")).toBeNull();
    expect(root(el).querySelector("[data-guest-skip]")).toBeNull();
    expect(footBar(el).getAttribute("layout")).toBe("row");
    expect(footOrder(el)).toEqual(["data-guest-done", "data-guest-leave-tip"]);
    const [noTip, leaveTip] = footButtons(el);
    expect([leaveTip!.top, leaveTip!.left >= noTip!.right]).toEqual([noTip!.top, true]);
    expect(Math.abs(noTip!.width - leaveTip!.width)).toBeLessThan(1);
  });

  const lineCount = (node: Node) => {
    const range = document.createRange();
    range.selectNodeContents(node);
    return new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size;
  };

  async function narrowFoot(el: TillGuestBill, padding = 160) {
    footBar(el).style.setProperty("--wt-foot-padding-inline", `${padding}px`);
    await measured();
    await measured();
  }

  it("keeps the foot's two buttons side by side and the same height under 620 px wide, the longer label wrapping in its half", async () => {
    await usePhoneFont();
    const el = await mountAt(568, 320, { ...fiveDishes, language: "ca-ES" }, 130);
    footBar(el).style.setProperty("--wt-foot-action-font-size", "24px");
    // The longer label needs a second line so the equal-height assertion can detect stretching.
    await narrowFoot(el, 75);
    const [noTip, leaveTip] = [...footBar(el).querySelectorAll("wt-button")];
    const [noTipBox, leaveTipBox] = [noTip!, leaveTip!].map((button) =>
      button.shadowRoot!.querySelector("button")!.getBoundingClientRect(),
    );
    expect(leaveTipBox!.top).toBe(noTipBox!.top);
    expect(leaveTipBox!.height).toBe(noTipBox!.height);
    expect(noTipBox!.height).toBeGreaterThan(52);
    expect(Math.abs(noTipBox!.width - leaveTipBox!.width)).toBeLessThan(1);
    expect([lineCount(noTip!), lineCount(leaveTip!)]).toEqual([1, 2]);
  });

  it("keeps the foot's two buttons side by side and every key of the custom amount above the foot at 600×400 in English", async () => {
    await usePhoneFont();
    const el = await mountAt(600, 400, view({ language: "en-GB", total: "73.20" }));
    const sideBySide = () => {
      const [first, second] = footButtons(el);
      expect(second!.top).toBe(first!.top);
    };
    sideBySide();
    await toCustomStep(el);
    sideBySide();
    const pad = root(el).querySelector("till-numeric-pad")!.shadowRoot!;
    const fits = () => {
      expect(body(el).scrollTop).toBe(0);
      for (const key of pad.querySelectorAll("[data-key]"))
        expect(key.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          footBar(el).getBoundingClientRect().top,
        );
    };
    fits();
    pad.querySelector<HTMLElement>('[data-key="5"]')!.click();
    await el.updateComplete;
    await press(el, "[data-guest-tip-done]");
    await measured();
    expect(root(el).querySelector("wt-price-input")!.error).toBe(
      guestBillLabelsFor("en-GB").customShort,
    );
    fits();
  });

  it("keeps the foot's two buttons side by side in equal halves, a label wrapping in its half, where the two cannot share the row on one line each at 620 px wide or more", async () => {
    await usePhoneFont();
    const el = await mountAt(640, 360, { ...fiveDishes, language: "ca-ES" }, 130);
    footBar(el).style.setProperty("--wt-foot-action-font-size", "24px");
    // The longer label needs a second line so the equal-height assertion can detect stretching.
    await narrowFoot(el, 115);
    expect(footOrder(el)).toEqual(["data-guest-done", "data-guest-leave-tip"]);
    const [noTip, leaveTip] = [...footBar(el).querySelectorAll("wt-button")];
    const [noTipBox, leaveTipBox] = [noTip!, leaveTip!].map((button) =>
      button.shadowRoot!.querySelector("button")!.getBoundingClientRect(),
    );
    expect(leaveTipBox!.top).toBe(noTipBox!.top);
    expect(leaveTipBox!.left).toBeGreaterThanOrEqual(noTipBox!.right);
    expect(leaveTipBox!.height).toBe(noTipBox!.height);
    expect(noTipBox!.height).toBeGreaterThan(52);
    expect(Math.abs(noTipBox!.width - leaveTipBox!.width)).toBeLessThan(1);
    expect([lineCount(noTip!), lineCount(leaveTip!)]).toEqual([1, 2]);
  });

  /** The foot as each frame lays it out while `act` runs and two frames after: whether it is a row,
   * whether the screen is a sideways phone's, and the buttons' tops. Sampled by a ResizeObserver
   * made after the guest's bill's own, so each sample follows what they did in that frame. */
  async function footFrames(el: TillGuestBill, act: () => Promise<unknown>) {
    const frames: { row: boolean; sideways: boolean; tops: number[] }[] = [];
    const sample = new ResizeObserver(() =>
      frames.push({
        row: footBar(el).getAttribute("layout") === "row",
        sideways: matchMedia(LANDSCAPE_PHONE).matches,
        tops: footButtons(el).map((button) => button.top),
      }),
    );
    onTestFinished(() => sample.disconnect());
    sample.observe(el);
    for (const button of footBar(el).querySelectorAll("wt-button")) sample.observe(button);
    await measured();
    const before = frames.length;
    await act();
    await measured();
    sample.disconnect();
    return frames.slice(before);
  }
  const sharesRow = ({ tops }: { tops: number[] }) => tops.every((top) => top === tops[0]);

  it("keeps the foot's two buttons side by side in every frame as the screen narrows past where they share the row on one line each", async () => {
    const errors = windowErrors();
    const el = await mountAt(844, 390, { ...fiveDishes, language: "ca-ES" }, 130);
    await usePhoneFont();
    await narrowFoot(el);
    expect(footBar(el).hasAttribute("data-guest-foot-halves")).toBe(false);
    const frames = await footFrames(el, () => page.viewport(640, 360));
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.filter((frame) => !frame.row || !sharesRow(frame))).toEqual([]);
    expect(footBar(el).hasAttribute("data-guest-foot-halves")).toBe(true);
    expect(errors).toEqual([]);
  });

  for (const [turned, from, to] of [
    ["upright to sideways", [360, 640], [640, 360]],
    ["sideways to upright", [640, 360], [360, 640]],
  ] as const) {
    it(`draws the foot's two buttons side by side in every sideways frame with a row foot as the phone turns ${turned} with text at 130% in Catalan`, async () => {
      const errors = windowErrors();
      const el = await mountAt(from[0], from[1], { ...fiveDishes, language: "ca-ES" }, 130);
      await usePhoneFont();
      await narrowFoot(el);
      const frames = await footFrames(el, async () => {
        await page.viewport(to[0], to[1]);
        await expect.poll(() => footBar(el).getAttribute("layout") === "row").toBe(to[0] > to[1]);
      });
      expect(frames.length).toBeGreaterThan(0);
      // The first frame at the new size still draws the bar's layout from before the turn, as
      // `SidewaysFoot` hears of it a frame later; a row on a sideways screen shares one top.
      expect(frames.filter((frame) => frame.row && frame.sideways && !sharesRow(frame))).toEqual(
        [],
      );
      expect(footBar(el).hasAttribute("data-guest-foot-halves")).toBe(to[0] > to[1]);
      expect(errors).toEqual([]);
    });
  }

  it("gives each foot button its label on one line again, in every frame, when the guest picks a language whose labels share the row", async () => {
    const errors = windowErrors();
    const el = await mountAt(640, 360, { ...fiveDishes, language: "ca-ES" }, 130);
    await usePhoneFont();
    await narrowFoot(el);
    expect(footBar(el).hasAttribute("data-guest-foot-halves")).toBe(true);
    const frames = await footFrames(el, () => pick(el, "en-GB"));
    expect(frames.filter((frame) => !sharesRow(frame))).toEqual([]);
    expect(footBar(el).hasAttribute("data-guest-foot-halves")).toBe(false);
    const buttons = [...footBar(el).querySelectorAll("wt-button")];
    expect(
      buttons.map((button) => button.shadowRoot!.querySelector("button")!.offsetHeight),
    ).toEqual([52, 52]);
    expect(buttons.map((button) => lineCount(button))).toEqual([1, 1]);
    expect(errors).toEqual([]);
  });

  it("leaves the foot alone while the guest types, and while nothing changes, where its buttons take halves", async () => {
    const el = await mountAt(640, 360, view({ language: "ca-ES", total: "73.20" }), 130);
    await usePhoneFont();
    await narrowFoot(el, 260);
    await toCustomStep(el);
    await measured();
    expect(footBar(el).hasAttribute("data-guest-foot-halves")).toBe(true);
    const changes: MutationRecord[] = [];
    const watch = new MutationObserver((records) => changes.push(...records));
    onTestFinished(() => watch.disconnect());
    watch.observe(footBar(el), { attributeFilter: ["data-guest-foot-halves"] });
    const pad = root(el).querySelector("till-numeric-pad")!.shadowRoot!;
    for (const key of "80") {
      pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await el.updateComplete;
      await measured();
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(changes).toHaveLength(0);
    expect(footBar(el).hasAttribute("data-guest-foot-halves")).toBe(true);
  });

  it("shows every tip tile whole, three across, without scrolling", async () => {
    const el = await mountAt(844, 390);
    await toTipStep(el);
    expect(body(el).scrollTop).toBe(0);
    const tiles = [...root(el).querySelectorAll("[data-guest-tip]")];
    expect(tiles.map((tile) => inView(el, tile))).toEqual([
      [true, true],
      [true, true],
      [true, true],
    ]);
    const [five, ten, fifteen] = tiles.map((tile) => tile.getBoundingClientRect());
    expect([ten!.top, fifteen!.top]).toEqual([five!.top, five!.top]);
    expect(root(el).querySelector("#guest-bill-heading")!.closest("header")).toBeNull();
    expect(footBar(el).getAttribute("layout")).toBe("row");
    expect(footOrder(el)).toEqual(["data-guest-done"]);
    const [none] = footButtons(el);
    const other = root(el).querySelector("[data-guest-custom]")!.getBoundingClientRect();
    expect(none!.left).toBeCloseTo(other.left, 0);
    expect(none!.right).toBeCloseTo(other.right, 0);
  });

  it("shares the row between the two tiles a €0.09 bill shows", async () => {
    const el = await mountAt(844, 390, { ...fiveDishes, total: "0.09" });
    await toTipStep(el);
    const row = root(el).querySelector<HTMLElement>(".tips")!;
    const padding = parseFloat(getComputedStyle(row).paddingInlineEnd);
    const [ten, fifteen] = [...row.querySelectorAll("[data-guest-tip]")].map((tile) =>
      tile.getBoundingClientRect(),
    );
    expect(fifteen!.top).toBe(ten!.top);
    expect(Math.abs(fifteen!.width - ten!.width)).toBeLessThan(1);
    expect(Math.abs(row.getBoundingClientRect().right - padding - fifteen!.right)).toBeLessThan(1);
  });

  it("keeps large tip amounts whole on a narrow bill with enlarged Spanish text", async () => {
    const el = await mountAt(360, 640, view({ language: "es-ES", total: "1493.28" }), 130);
    await toTipStep(el);
    const rates = root(el).querySelectorAll("[data-guest-tip]");
    expect(rates).toHaveLength(3);
    for (const tile of rates) {
      const amount = tile.shadowRoot!.querySelector('[part="hint"]')!;
      const range = document.createRange();
      range.selectNodeContents(amount);
      expect(linesOf(range), amount.textContent!).toBe(1);
    }
    expect(
      root(el).querySelector("[data-guest-total]")!.getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(rates[0]!.getBoundingClientRect().top);
    expect(
      root(el).querySelector("[data-guest-custom]")!.getBoundingClientRect().bottom,
    ).toBeLessThanOrEqual(footBar(el).getBoundingClientRect().top);
  });

  it("keeps the heading in the header, the foot's buttons stacked and the rates side by side on an upright phone", async () => {
    const el = await mountAt(390, 844);
    expect(root(el).querySelector("#guest-bill-heading")!.closest("header")).not.toBeNull();
    expect(footBar(el).hasAttribute("layout")).toBe(false);
    expect(getComputedStyle(root(el).querySelector("[data-guest-total]")!).position).toBe("static");
    expect(footOrder(el)).toEqual(["data-guest-leave-tip", "data-guest-done"]);
    const [leaveTip, noTip] = footButtons(el);
    expect(noTip!.top).toBeGreaterThanOrEqual(leaveTip!.bottom);
    await toTipStep(el);
    expect(root(el).querySelector("#guest-bill-heading")!.closest("header")).not.toBeNull();
    expect(footOrder(el)).toEqual(["data-guest-done"]);
    const [none] = footButtons(el);
    expect(none!.left + none!.width / 2).toBeCloseTo(390 / 2, 0);
    const [five, ten] = [...root(el).querySelectorAll("[data-guest-tip]")].map((tile) =>
      tile.getBoundingClientRect(),
    );
    expect(ten!.top).toBe(five!.top);
    expect(ten!.left).toBeGreaterThanOrEqual(five!.right);
  });

  for (const [width, height, size] of [
    [390, 844, "26px"],
    [1024, 820, "26px"],
    [1024, 768, "22px"],
    [360, 640, "22px"],
    [640, 360, "22px"],
  ] as const) {
    it(`draws the tip steps' headings at ${size}, the bill's at 22 px, each balanced, the line under them pretty, the tiles' labels at 20 px and Bill and Tip at 16 px at ${width}×${height}`, async () => {
      const el = await mountAt(width, height);
      const style = (selector: string) => getComputedStyle(root(el).querySelector(selector)!);
      const heading = () => [style("h2").fontSize, style("h2").textWrap, style(".when").textWrap];
      expect(heading()).toEqual(["22px", "balance", "pretty"]);
      await toCustomStep(el);
      expect(heading()).toEqual([size, "balance", "pretty"]);
      expect(style("[data-guest-custom-row]").fontSize).toBe("16px");
      root(el)
        .querySelector("[data-guest-custom-back]")!
        .shadowRoot!.querySelector("button")!
        .click();
      await el.updateComplete;
      expect(heading()).toEqual(["22px", "balance", "pretty"]);
      const label = (tile: Element) =>
        getComputedStyle(tile.shadowRoot!.querySelector('[part="label"]')!).fontSize;
      expect(
        [...root(el).querySelectorAll("[data-guest-tip], [data-guest-custom]")].map(label),
      ).toEqual(["20px", "20px", "20px", "20px"]);
    });
  }

  async function toCustomStep(el: TillGuestBill) {
    el.addEventListener("guest-bill-custom-step", (event) => {
      el.customStep = (event as CustomEvent<{ custom: boolean }>).detail.custom;
    });
    await toTipStep(el);
    root(el).querySelector("[data-guest-custom]")!.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
    await measured();
  }

  for (const [width, height] of [
    [844, 390],
    [740, 360],
    [640, 360],
    [667, 375],
    [390, 844],
    [390, 667],
    [360, 640],
    [1024, 768],
  ] as const) {
    it(`shows the custom amount's field and every key above the foot without scrolling at ${width}×${height}${width > height ? ", with a phone's font" : ""}`, async () => {
      const el = await mountAt(width, height);
      if (width > height) await usePhoneFont();
      await toCustomStep(el);
      const pad = root(el).querySelector("till-numeric-pad")!;
      const zero = pad.shadowRoot!.querySelector<HTMLElement>('[data-key="0"]')!;
      const fits = () => {
        expect(body(el).scrollTop).toBe(0);
        expect(body(el).scrollHeight).toBeLessThanOrEqual(body(el).clientHeight);
        expect(inView(el, root(el).querySelector("wt-price-input")!)).toEqual([true, true]);
        expect(inView(el, root(el).querySelector("[data-guest-custom-row]")!)).toEqual([
          true,
          true,
        ]);
        expect(inView(el, zero)).toEqual([true, true]);
        expect(zero.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          footBar(el).getBoundingClientRect().top,
        );
        // The field's focus ring is drawn outside it, where the scrolling body would cut it off.
        const input = root(el).querySelector("wt-price-input")!;
        expect(input.hasAttribute("active")).toBe(true);
        const field = input.shadowRoot!.querySelector('[part~="field"]')!;
        const ring = getComputedStyle(field);
        expect(ring.outlineStyle).toBe("solid");
        expect(
          field.getBoundingClientRect().top -
            parseFloat(ring.outlineWidth) -
            parseFloat(ring.outlineOffset),
        ).toBeGreaterThanOrEqual(body(el).getBoundingClientRect().top);
      };
      fits();
      // With the line under the field that says the amount is short of the bill.
      pad.shadowRoot!.querySelector<HTMLElement>('[data-key="5"]')!.click();
      await el.updateComplete;
      await press(el, "[data-guest-tip-done]");
      await measured();
      expect(root(el).querySelector("wt-price-input")!.error).not.toBe("");
      fits();
    });
  }

  for (const [width, height, textScale] of [
    [568, 320, 100],
    [640, 360, 130],
  ] as const) {
    it(`scrolls every key of the custom amount into view above a foot that stays put at ${width}×${height} with text at ${textScale}%${textScale !== 100 ? " and a phone's font" : ""}`, async () => {
      const el = await mountAt(width, height, fiveDishes, textScale);
      if (textScale !== 100) await usePhoneFont();
      await toCustomStep(el);
      const keys = [
        ...root(el).querySelector("till-numeric-pad")!.shadowRoot!.querySelectorAll("[data-key]"),
      ];
      const footAt = footBar(el).getBoundingClientRect();
      expect(footAt.bottom).toBeLessThanOrEqual(window.innerHeight);
      for (const key of keys) {
        key.scrollIntoView({ block: "nearest" });
        // A scroll position is a whole pixel, so a key can end a fraction of one past the foot's top.
        await expect
          .poll(() => key.getBoundingClientRect().bottom)
          .toBeLessThanOrEqual(footAt.top + 0.5);
        expect(key.getBoundingClientRect().top).toBeGreaterThanOrEqual(
          body(el).getBoundingClientRect().top - 0.5,
        );
        expect(footBar(el).getBoundingClientRect().top).toBe(footAt.top);
      }
    });
  }

  /** Opens `step`, with Done on where the step has one. */
  async function toStep(el: TillGuestBill, step: "the bill" | "the tip" | "the custom amount") {
    if (step === "the tip") {
      await toTipStep(el);
      root(el)
        .querySelector('[data-guest-tip="10"]')!
        .shadowRoot!.querySelector<HTMLElement>("button")!
        .click();
      await el.updateComplete;
    }
    if (step === "the custom amount") {
      await toCustomStep(el);
      const pad = root(el).querySelector("till-numeric-pad")!.shadowRoot!;
      for (const key of "45") {
        pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
        await el.updateComplete;
      }
    }
  }

  it("draws the custom amount's heading, field and keypad across, Bill and Tip under the field, and its foot side by side, Back first, on a sideways phone", async () => {
    const el = await mountAt(844, 390);
    await toCustomStep(el);
    expect(root(el).querySelector("#guest-bill-heading")!.closest("header")).toBeNull();
    const box = (selector: string) => root(el).querySelector(selector)!.getBoundingClientRect();
    expect(box("wt-price-input").left).toBeGreaterThanOrEqual(box(".heading").right);
    expect(box("till-numeric-pad").left).toBeGreaterThanOrEqual(box("wt-price-input").right);
    expect(box("[data-guest-custom-row]").top).toBeGreaterThanOrEqual(box("wt-price-input").bottom);
    // Straight under the field, not pushed down beside the keypad's lower rows.
    expect(box("[data-guest-custom-row]").top - box("wt-price-input").bottom).toBeLessThan(24);
    expect(box("[data-guest-custom-row]").left).toBeGreaterThanOrEqual(box("wt-price-input").left);
    expect(box("[data-guest-custom-row]").right).toBeLessThanOrEqual(box("wt-price-input").right);
    expect(footBar(el).getAttribute("layout")).toBe("row");
    expect(footOrder(el)).toEqual(["data-guest-custom-back", "data-guest-tip-done"]);
    const [back, done] = footButtons(el);
    expect([done!.top, done!.left >= back!.right]).toEqual([back!.top, true]);
  });

  it("keeps the custom amount's heading in the header, the field above the keypad and its foot stacked, Done first, on an upright phone", async () => {
    const el = await mountAt(390, 844);
    await toCustomStep(el);
    expect(root(el).querySelector("#guest-bill-heading")!.closest("header")).not.toBeNull();
    const box = (selector: string) => root(el).querySelector(selector)!.getBoundingClientRect();
    expect(box("[data-guest-custom-row]").top).toBeGreaterThanOrEqual(box("wt-price-input").bottom);
    expect(box("till-numeric-pad").top).toBeGreaterThanOrEqual(
      box("[data-guest-custom-row]").bottom,
    );
    expect(footBar(el).hasAttribute("layout")).toBe(false);
    expect(footOrder(el)).toEqual(["data-guest-tip-done", "data-guest-custom-back"]);
    const [done, back] = footButtons(el);
    expect(back!.top).toBeGreaterThanOrEqual(done!.bottom);
  });

  const fieldAndKeys = async (width: number, height: number) => {
    const el = await mountAt(width, height);
    await toCustomStep(el);
    const pad = root(el).querySelector("till-numeric-pad")!;
    const field = root(el).querySelector("wt-price-input")!.getBoundingClientRect();
    const first = pad.shadowRoot!.querySelector('[data-key="1"]')!.getBoundingClientRect();
    const last = pad.shadowRoot!.querySelector('[data-key="3"]')!.getBoundingClientRect();
    cleanupWidgets();
    return {
      compact: pad.compact,
      field: [field.left, field.right],
      keys: [first.left, last.right],
    };
  };

  for (const width of [360, 375, 390, 414]) {
    it(`sets the custom amount's field 4 px inside its keypad's outer keys, compact or not, at ${width} px wide`, async () => {
      const tall = await fieldAndKeys(width, 844);
      const short = await fieldAndKeys(width, 667);
      expect([tall.compact, short.compact]).toEqual([false, true]);
      for (const { field, keys } of [tall, short]) {
        expect(field[0]! - keys[0]!).toBeCloseTo(4, 1);
        expect(keys[1]! - field[1]!).toBeCloseTo(4, 1);
      }
      expect(short.keys).toEqual(tall.keys);
    });
  }

  it("leaves nothing running when taken off the page as the custom amount opens", async () => {
    const errors = windowErrors();
    const el = await mountAt(390, 667);
    el.addEventListener("guest-bill-custom-step", (event) => {
      el.customStep = (event as CustomEvent<{ custom: boolean }>).detail.custom;
    });
    await toTipStep(el);
    root(el).querySelector("[data-guest-custom]")!.shadowRoot!.querySelector("button")!.click();
    await el.updateComplete;
    el.remove();
    await measured();
    expect(errors).toEqual([]);
  });

  it("fits the custom amount's keys again when put back in the page at another size", async () => {
    const keyHeight = (el: TillGuestBill) =>
      root(el)
        .querySelector("till-numeric-pad")!
        .shadowRoot!.querySelector('[data-key="0"]')!
        .getBoundingClientRect().height;
    await usePhoneFont();
    const fresh = await mountAt(390, 740, view({ total: "73.20" }), 130);
    await toCustomStep(fresh);
    const freshHeight = keyHeight(fresh);
    cleanupWidgets();
    await resetPage();

    const el = await mountAt(390, 667, view({ total: "73.20" }), 130);
    await toCustomStep(el);
    expect(root(el).querySelector("[data-crowded]")).not.toBeNull();
    const parent = el.parentElement!;
    el.remove();
    await page.viewport(390, 740);
    await measured();
    parent.append(el);
    await measured();
    await measured();
    expect(root(el).querySelector("[data-crowded]")).toBeNull();
    expect(keyHeight(el)).toBe(freshHeight);
  });

  it("keeps the custom amount's field centred over its compact keypad, and no wider, on a wide short screen", async () => {
    const { compact, field, keys } = await fieldAndKeys(1024, 720);
    expect(compact).toBe(true);
    expect(field[0]).toBeGreaterThanOrEqual(keys[0]!);
    expect(field[1]).toBeLessThanOrEqual(keys[1]!);
    expect(field[0]! - keys[0]!).toBeCloseTo(keys[1]! - field[1]!, 1);
  });

  // At 640×360 with text at 130% the last row of keys may end up to 5 px under the foot's top.
  for (const [width, height, textScale, clearOfFoot] of [
    [390, 844, 100, true],
    [390, 667, 100, true],
    [360, 640, 100, true],
    [390, 667, 130, true],
    [360, 640, 130, true],
    [844, 390, 100, true],
    [844, 390, 130, true],
    [667, 375, 130, true],
    [640, 360, 100, true],
    [640, 360, 130, false],
  ] as const) {
    for (const language of ["en-GB", "es-ES", "ca-ES"]) {
      it(`keeps every key ${clearOfFoot ? "above the foot" : "within 6 px of the foot's top"} and still, and the Bill and Tip row still under a one-line message, as the amount falls below the bill and back, at ${width}×${height} with text at ${textScale}%${width > height || textScale !== 100 ? " and a phone's font" : ""} in ${language}`, async () => {
        const el = await mountAt(width, height, view({ language, total: "73.20" }), textScale);
        if (width > height || textScale !== 100) await usePhoneFont();
        await toCustomStep(el);
        const pad = root(el).querySelector("till-numeric-pad")!.shadowRoot!;
        const type = async (keys: Iterable<string>) => {
          for (const key of keys) {
            pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
            await el.updateComplete;
          }
          await measured();
        };
        const keys = () => {
          const zero = pad.querySelector('[data-key="0"]')!.getBoundingClientRect();
          expect(body(el).scrollTop).toBe(0);
          expect(zero.bottom).toBeLessThanOrEqual(
            footBar(el).getBoundingClientRect().top + (clearOfFoot ? 0 : 6),
          );
          if (width > height) {
            const [back, done] = footButtons(el);
            expect(done!.top).toBe(back!.top);
          }
          return [pad.querySelector('[data-key="1"]')!.getBoundingClientRect().top, zero.bottom];
        };
        const rowTop = () =>
          root(el).querySelector("[data-guest-custom-row]")!.getBoundingClientRect().top;
        const field = root(el).querySelector("wt-price-input")!;
        await type("80");
        expect(field.error).toBe("");
        const [validKeys, validRow] = [keys(), rowTop()];
        await type(["backspace", "backspace", "9"]);
        await press(el, "[data-guest-tip-done]");
        expect(field.error).toBe(guestBillLabelsFor(language).customShort);
        expect(keys()).toEqual(validKeys);
        const message = field.shadowRoot!.querySelector('[part="error"]')!;
        const linesPastOne =
          message.getBoundingClientRect().height - parseFloat(getComputedStyle(message).lineHeight);
        expect(rowTop() - validRow).toBeCloseTo(linesPastOne, 0);
        await type("0");
        expect(field.error).toBe("");
        expect([keys(), rowTop()]).toEqual([validKeys, validRow]);
      });
    }
  }

  // At 390×724 with text at 130% the compact keys end above the foot, and only the keypad's
  // padding under them does not fit.
  for (const [width, height, textScale, crowded] of [
    [390, 667, 100, false],
    [360, 640, 100, false],
    [390, 724, 130, false],
    [360, 640, 130, true],
  ] as const) {
    it(`${crowded ? "drops" : "keeps"} the line under the custom amount's heading, every key above the foot, at ${width}×${height} with text at ${textScale}%`, async () => {
      const el = await mountAt(width, height, view({ total: "73.20" }), textScale);
      if (textScale !== 100) await usePhoneFont();
      await toCustomStep(el);
      const line = root(el).querySelector("[data-guest-custom-bill]")!;
      expect([line.checkVisibility(), root(el).querySelector("[data-crowded]") !== null]).toEqual([
        !crowded,
        crowded,
      ]);
      const footTop = footBar(el).getBoundingClientRect().top;
      for (const key of root(el)
        .querySelector("till-numeric-pad")!
        .shadowRoot!.querySelectorAll("[data-key]"))
        expect(key.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop);
    });
  }

  for (const [width, height] of [
    [844, 390],
    [740, 360],
    [640, 360],
    [667, 375],
  ] as const) {
    for (const language of guestLanguages) {
      it(`keeps each foot button one line and 52 px tall on every step, and every key of the custom amount above the foot, with a phone's font at ${width}×${height} in ${language}`, async () => {
        await usePhoneFont();
        const el = await mountAt(width, height, view({ language, total: "73.20" }));
        const oneRowOfOneLine = () => {
          const [first, second] = [...footBar(el).querySelectorAll("wt-button")].map((button) =>
            button.shadowRoot!.querySelector("button")!.getBoundingClientRect(),
          );
          expect([first!.height, second!.height, second!.top]).toEqual([52, 52, first!.top]);
        };
        oneRowOfOneLine();
        await toCustomStep(el);
        oneRowOfOneLine();
        root(el)
          .querySelector("[data-guest-custom-back]")!
          .shadowRoot!.querySelector("button")!
          .click();
        await el.updateComplete;
        await measured();
        expect(root(el).querySelector("[data-guest-tip]")).not.toBeNull();
        expect(footOrder(el)).toEqual(["data-guest-done"]);
        root(el).querySelector("[data-guest-custom]")!.shadowRoot!.querySelector("button")!.click();
        await el.updateComplete;
        await measured();
        const pad = root(el).querySelector("till-numeric-pad")!.shadowRoot!;
        const fits = () => {
          expect(body(el).scrollTop).toBe(0);
          expect(body(el).scrollHeight).toBeLessThanOrEqual(body(el).clientHeight);
          expect(
            pad.querySelector('[data-key="0"]')!.getBoundingClientRect().bottom,
          ).toBeLessThanOrEqual(footBar(el).getBoundingClientRect().top);
        };
        fits();
        pad.querySelector<HTMLElement>('[data-key="5"]')!.click();
        await el.updateComplete;
        await press(el, "[data-guest-tip-done]");
        await measured();
        expect(root(el).querySelector("wt-price-input")!.error).toBe(
          guestBillLabelsFor(language).customShort,
        );
        fits();
      });
    }
  }

  for (const [width, height] of [
    [844, 390],
    [640, 360],
  ] as const) {
    for (const language of guestLanguages) {
      it(`draws Bill over Tip beside the keypad, each whole on a line of its own, at ${width}×${height} in ${language}`, async () => {
        const el = await mountAt(width, height, view({ language, total: "73.20" }));
        await toCustomStep(el);
        const row = root(el).querySelector<HTMLElement>("[data-guest-custom-row]")!;
        const pad = root(el).querySelector("till-numeric-pad")!.shadowRoot!;
        const lines = () => {
          const field = root(el).querySelector("wt-price-input")!.getBoundingClientRect();
          const [bill, tip] = [...row.children].map((half) => {
            const box = half.getBoundingClientRect();
            const [label, figure] = [...half.children].map((part) => part.getBoundingClientRect());
            expect(figure!.top, half.textContent!).toBe(label!.top);
            expect(label!.left).toBeCloseTo(box.left, 0);
            expect(figure!.right).toBeCloseTo(box.right, 0);
            expect(box.left).toBeCloseTo(field.left, 0);
            expect(box.right).toBeCloseTo(field.right, 0);
            expect(half.scrollWidth).toBeLessThanOrEqual(half.clientWidth);
            return box;
          });
          expect(tip!.top).toBeGreaterThanOrEqual(bill!.bottom);
          expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
        };
        lines();
        for (const key of "99") {
          pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
          await el.updateComplete;
        }
        await measured();
        expect(row.querySelector("b")!.textContent).toBe(formatMoney("25.80", language));
        lines();
      });
    }
  }

  for (const [width, height, size] of [
    [360, 760, "22px"],
    [390, 760, "22px"],
    [390, 819, "22px"],
    [360, 820, "26px"],
    [390, 844, "26px"],
  ] as const) {
    for (const language of guestLanguages) {
      it(`draws the tip steps' headings at ${size} and keeps every tile and key above the foot, with a phone's font, at ${width}×${height} in ${language}`, async () => {
        await usePhoneFont();
        const el = await mountAt(width, height, view({ language, total: "73.20" }));
        const footTop = () => footBar(el).getBoundingClientRect().top;
        await toTipStep(el);
        expect(getComputedStyle(heading(el)).fontSize).toBe("22px");
        for (const tile of root(el).querySelectorAll("[data-guest-tip], [data-guest-custom]"))
          expect(tile.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop());
        el.addEventListener("guest-bill-custom-step", (event) => {
          el.customStep = (event as CustomEvent<{ custom: boolean }>).detail.custom;
        });
        root(el).querySelector("[data-guest-custom]")!.shadowRoot!.querySelector("button")!.click();
        await el.updateComplete;
        await measured();
        expect(getComputedStyle(heading(el)).fontSize).toBe(size);
        const pad = root(el).querySelector("till-numeric-pad")!.shadowRoot!;
        const fits = () => {
          expect(body(el).scrollTop).toBe(0);
          for (const key of pad.querySelectorAll("[data-key]"))
            expect(key.getBoundingClientRect().bottom).toBeLessThanOrEqual(footTop());
        };
        fits();
        pad.querySelector<HTMLElement>('[data-key="5"]')!.click();
        await el.updateComplete;
        await press(el, "[data-guest-tip-done]");
        await measured();
        expect(root(el).querySelector("wt-price-input")!.error).toBe(
          guestBillLabelsFor(language).customShort,
        );
        fits();
      });
    }
  }

  it("wraps a tip too long for its line beside the keypad, its figure at the line's end, rather than cutting it off", async () => {
    const el = await mountAt(844, 390, view({ language: "eu-ES", total: "73.20" }));
    await toCustomStep(el);
    const pad = root(el).querySelector("till-numeric-pad")!.shadowRoot!;
    for (const key of "999999999") {
      pad.querySelector<HTMLElement>(`[data-key="${key}"]`)!.click();
      await el.updateComplete;
    }
    await measured();
    const tip = root(el).querySelector<HTMLElement>("[data-guest-custom-row] > :last-child")!;
    const [label, figure] = [...tip.children].map((part) => part.getBoundingClientRect());
    expect(tip.querySelector("b")!.textContent).toBe(formatMoney("999999925.80", "eu-ES"));
    expect(figure!.top).toBeGreaterThanOrEqual(label!.bottom);
    expect(figure!.right).toBeCloseTo(tip.getBoundingClientRect().right, 0);
    expect(tip.scrollWidth).toBeLessThanOrEqual(tip.clientWidth);
  });

  const upright = [390, 844] as const;
  const sideways = [844, 390] as const;
  const heading = (el: TillGuestBill) =>
    root(el).querySelector<HTMLElement>("#guest-bill-heading")!;
  async function turn(el: TillGuestBill, [width, height]: readonly [number, number]) {
    const before = heading(el);
    await page.viewport(width, height);
    await expect.poll(() => heading(el) !== before).toBe(true);
    expect(heading(el).closest("header") !== null).toBe(height > width);
    await el.updateComplete;
  }

  for (const [turned, from, to] of [
    ["upright to sideways", upright, sideways],
    ["sideways to upright", sideways, upright],
  ] as const) {
    for (const step of ["the bill", "the tip", "the custom amount"] as const) {
      it(`keeps focus on ${step}'s heading when the phone turns ${turned} and back`, async () => {
        const el = await mountAt(from[0], from[1]);
        await toStep(el, step);
        heading(el).focus();
        expect(root(el).activeElement).toBe(heading(el));

        await turn(el, to);
        expect(root(el).activeElement).toBe(heading(el));
        await turn(el, from);
        expect(root(el).activeElement).toBe(heading(el));
      });
    }

    for (const [step, buttons] of [
      ["the bill", ["data-guest-leave-tip", "data-guest-done"]],
      ["the tip", ["data-guest-done"]],
      ["the custom amount", ["data-guest-tip-done", "data-guest-custom-back"]],
    ] as const) {
      for (const button of buttons) {
        it(`keeps focus on ${step}'s ${button} button when the phone turns ${turned} and back`, async () => {
          const el = await mountAt(from[0], from[1]);
          await toStep(el, step);
          const focused = () => root(el).activeElement?.hasAttribute(button) ?? false;
          footBar(el)
            .querySelector(`[${button}]`)!
            .shadowRoot!.querySelector<HTMLElement>("button")!
            .focus();
          expect(focused()).toBe(true);

          await turn(el, to);
          expect(focused()).toBe(true);
          await turn(el, from);
          expect(focused()).toBe(true);
        });
      }
    }

    it(`leaves focus on the bill's language choice when the phone turns ${turned}`, async () => {
      const el = await mountAt(from[0], from[1]);
      chip(el)!.shadowRoot!.querySelector<HTMLElement>('button[part="trigger"]')!.focus();
      expect(root(el).activeElement).toBe(chip(el));

      await turn(el, to);
      expect(root(el).activeElement).toBe(chip(el));
    });

    it(`leaves focus on a tip tile when the phone turns ${turned}`, async () => {
      const el = await mountAt(from[0], from[1]);
      await toTipStep(el);
      const tile = root(el).querySelector<HTMLElement>('[data-guest-tip="10"]')!;
      tile.shadowRoot!.querySelector<HTMLElement>("button")!.focus();
      expect(root(el).activeElement).toBe(tile);

      await turn(el, to);
      expect(root(el).activeElement).toBe(tile);
    });
  }
});

describe("till-guest-bill's custom amount", () => {
  async function type(el: TillGuestBill, keys: string) {
    for (const key of keys) {
      const pad = root(el).querySelector("till-numeric-pad")!;
      const name = key === "\b" ? "backspace" : key;
      pad.shadowRoot!.querySelector<HTMLElement>(`[data-key="${name}"]`)!.click();
      await el.updateComplete;
    }
  }
  const erase = async (el: TillGuestBill, times: number) => {
    for (let press = 0; press < times; press++) await type(el, "\b");
  };
  const field = (el: TillGuestBill) =>
    root(el).querySelector("wt-price-input")!.shadowRoot!.querySelector("input")!;
  const english = guestBillLabelsFor("en-GB");

  /** The host also holds step 3, as Pay does. */
  async function custom(guestBill = view()) {
    const el = await mount(guestBill, true);
    el.addEventListener("guest-bill-custom-step", (event) => {
      el.customStep = (event as CustomEvent<{ custom: boolean }>).detail.custom;
    });
    const tips: unknown[] = [];
    const handBacks: unknown[] = [];
    el.addEventListener("guest-bill-tip-done", (event) =>
      tips.push((event as CustomEvent<unknown>).detail),
    );
    el.addEventListener("guest-bill-done", () => handBacks.push(true));
    await press(el, "[data-guest-leave-tip]");
    return { el, tips, handBacks };
  }

  it("offers Other amount after the percentages, with nothing at its right", async () => {
    const { el } = await custom();
    const tile = root(el).querySelector<HTMLElement & { hint: string; checkPosition: string }>(
      "[data-guest-custom]",
    )!;
    const fifteen = root(el).querySelector('[data-guest-tip="15"]')!;
    expect(fifteen.compareDocumentPosition(tile) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tile.shadowRoot!.querySelector('[part="label"]')!.textContent!.trim()).toBe(
      "Other amount",
    );
    expect(tile.shadowRoot!.querySelector('[part="hint"]')).toBeNull();
    expect(tile.getAttribute("check-position")).toBe("none");
  });

  it("opens step 3 with the bill, the field, Bill and Tip, the keypad and Done enabled", async () => {
    const { el } = await custom();
    await press(el, "[data-guest-custom]");
    expect(text(el, "h2")).toBe("How much would you like to pay?");
    expect(text(el, "[data-guest-custom-bill]")).toBe(
      "Your bill is €39.15. Anything above it is a tip.",
    );
    expect(root(el).querySelector("wt-price-input")!.label).toBe("You pay");
    expect(text(el, "[data-guest-custom-row]")).toBe("Bill €39.15 Tip €0.00");
    expect(root(el).querySelector("till-numeric-pad")).not.toBeNull();
    expect(root(el).querySelector("[data-guest-tip]")).toBeNull();
    expect(root(el).querySelector("[data-guest-skip]")).toBeNull();
    expect(foot(el)).toEqual([
      { text: "Done", variant: "primary", disabled: false },
      { text: "Back", variant: "ghost", disabled: false },
    ]);
  });

  it("makes the tip what the typed total is above the bill, and Done hands it back once", async () => {
    const { el, tips, handBacks } = await custom();
    await press(el, "[data-guest-custom]");
    await type(el, "45");
    expect(field(el).value).toBe("45");
    expect(text(el, "[data-guest-custom-row]")).toBe("Bill €39.15 Tip €5.85");
    expect(root(el).querySelector("[data-guest-custom-row] b")!.textContent!.trim()).toBe("€5.85");
    expect(foot(el)[0]).toMatchObject({ variant: "primary", disabled: false });
    await press(el, "[data-guest-tip-done]");
    expect(tips).toEqual([{ amount: "5.85", percent: null }]);
    expect(handBacks).toEqual([]);
  });

  it("keeps one Done, off after a failed press below the bill, and hands back with no tip at the bill", async () => {
    const { el, tips, handBacks } = await custom();
    await press(el, "[data-guest-custom]");
    await type(el, "39.1");
    expect(foot(el)[0]).toMatchObject({ disabled: false });
    expect(root(el).querySelector("wt-price-input")!.error).toBe("");
    await press(el, "[data-guest-tip-done]");
    await vi.waitFor(() => expect(field(el).matches(":focus")).toBe(true));
    expect(foot(el).filter(({ text }) => text === english.tipDone)).toEqual([
      { text: english.tipDone, variant: "secondary", disabled: true },
    ]);
    await type(el, "5");
    expect(text(el, "[data-guest-custom-row]")).toBe("Bill €39.15 Tip €0.00");
    expect(foot(el)[0]).toMatchObject({ variant: "primary", disabled: false });
    await press(el, "[data-guest-tip-done]");
    expect(tips).toEqual([]);
    expect(handBacks).toEqual([true]);
  });

  it("marks short and cleared totals after Done and clears the error at or above the bill", async () => {
    const { el } = await custom();
    await press(el, "[data-guest-custom]");
    const error = () => root(el).querySelector("wt-price-input")!.error;
    expect(error()).toBe("");
    await type(el, "39.14");
    await press(el, "[data-guest-tip-done]");
    expect(error()).toBe(english.customShort);
    expect(foot(el)[0]).toMatchObject({ variant: "secondary", disabled: true });
    await erase(el, 1);
    await type(el, "5");
    expect(error()).toBe("");
    await type(el, "9");
    expect(field(el).value).toBe("39.15");
    await erase(el, 5);
    await type(el, "45");
    expect(error()).toBe("");
    await erase(el, 2);
    expect(field(el).value).toBe("");
    expect(error()).toBe(english.customInvalid);
  });

  it("says an amount below the bill is less than it, in the guest's language", async () => {
    const { el } = await custom();
    await pick(el, "es-ES");
    await press(el, "[data-guest-custom]");
    await type(el, "5");
    await press(el, "[data-guest-tip-done]");
    expect(root(el).querySelector("wt-price-input")!.error).toBe(
      guestBillLabelsFor("es-ES").customShort,
    );
  });

  it("holds keypad presses to what an amount can hold", async () => {
    const { el } = await custom();
    await press(el, "[data-guest-custom]");
    await type(el, "45.123");
    expect(field(el).value).toBe("45.12");
    expect(root(el).querySelector("wt-price-input")!.error).toBe("");
    expect(foot(el)[0]).toMatchObject({ variant: "primary", disabled: false });
  });

  it("takes an edit typed into the field, so Done is off and hands back nothing for an entry that is not an amount", async () => {
    const { el, tips, handBacks } = await custom();
    await press(el, "[data-guest-custom]");
    await type(el, "45.12");
    expect(foot(el)[0]).toMatchObject({ disabled: false });
    const input = field(el);
    input.focus();
    input.setSelectionRange(5, 5);
    await userEvent.keyboard("3");
    await el.updateComplete;
    expect(input.value).toBe("45.123");
    expect(text(el, "[data-guest-custom-row]")).toBe("Bill €39.15 Tip €0.00");
    await press(el, "[data-guest-tip-done]");
    expect(root(el).querySelector("wt-price-input")!.error).toBe(english.customInvalid);
    expect(foot(el)[0]).toMatchObject({ variant: "secondary", disabled: true });
    await press(el, "[data-guest-tip-done]");
    expect(tips).toEqual([]);
    expect(handBacks).toEqual([]);
  });

  it("reads the guest's decimal comma typed into the field, an unfinished one marked as nothing wrong", async () => {
    const { el, tips } = await custom();
    await pick(el, "ca-ES");
    await press(el, "[data-guest-custom]");
    await type(el, "45");
    const input = field(el);
    input.focus();
    input.setSelectionRange(2, 2);
    await userEvent.keyboard(",");
    await el.updateComplete;
    expect(input.value).toBe("45,");
    expect(root(el).querySelector("wt-price-input")!.error).toBe("");
    expect(foot(el)[0]).toMatchObject({ disabled: false });
    await userEvent.keyboard("5");
    await el.updateComplete;
    expect(foot(el)[0]).toMatchObject({ disabled: false });
    await press(el, "[data-guest-tip-done]");
    expect(tips).toEqual([{ amount: "6.35", percent: null }]);
  });

  it("does on Enter at a keypad key what Done does, and nothing while Done is off", async () => {
    const { el, tips, handBacks } = await custom();
    await press(el, "[data-guest-custom]");
    await type(el, "39");
    const pad = root(el).querySelector("till-numeric-pad")!;
    pad.shadowRoot!.querySelector<HTMLElement>('[data-key="5"]')!.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(field(el).value).toBe("39");
    expect([tips, handBacks]).toEqual([[], []]);
    await type(el, "5");
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(tips).toEqual([{ amount: "355.85", percent: null }]);
    expect(handBacks).toEqual([]);
  });

  it("does on Enter in the field what Done does, and nothing while Done is off", async () => {
    const { el, tips, handBacks } = await custom();
    await press(el, "[data-guest-custom]");
    await type(el, "39");
    const input = field(el);
    input.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect([tips, handBacks]).toEqual([[], []]);
    await type(el, ".15");
    input.focus();
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(tips).toEqual([]);
    expect(handBacks).toEqual([true]);
  });

  it("starts each visit to Other amount with Done enabled", async () => {
    const { el } = await custom();
    await press(el, "[data-guest-custom]");
    await press(el, "[data-guest-tip-done]");
    const amount = root(el).querySelector("wt-price-input")!;
    expect(amount.error).toBe("The amount is missing or invalid.");
    await press(el, "[data-guest-custom-back]");
    await press(el, "[data-guest-custom]");
    expect(foot(el)[0]?.disabled).toBe(false);
    expect(root(el).querySelector("wt-price-input")!.error).toBe("");
  });

  it("goes Back to the percentages and keeps what was typed", async () => {
    const steps: unknown[] = [];
    const { el } = await custom();
    el.addEventListener("guest-bill-custom-step", (event) =>
      steps.push((event as CustomEvent<unknown>).detail),
    );
    await press(el, "[data-guest-custom]");
    await type(el, "50");
    await press(el, "[data-guest-custom-back]");
    expect(text(el, "h2")).toBe(english.heading);
    expect(root(el).querySelectorAll("[data-guest-tip]")).toHaveLength(3);
    await press(el, "[data-guest-custom]");
    expect(field(el).value).toBe("50.00");
    expect(steps).toEqual([{ custom: true }, { custom: false }, { custom: true }]);
  });

  it("keeps the typed total when the bill grows above it, turning Done off after a press", async () => {
    const { el } = await custom();
    await press(el, "[data-guest-custom]");
    await type(el, "40");
    expect(foot(el)[0]).toMatchObject({ disabled: false });
    el.view = view({ total: "41.00" });
    await el.updateComplete;
    expect(field(el).value).toBe("40");
    await press(el, "[data-guest-tip-done]");
    expect(foot(el)[0]).toMatchObject({ disabled: true });
  });

  it("words step 3 and its money in the guest's language, typing with its decimal mark", async () => {
    const { el } = await custom();
    await pick(el, "ca-ES");
    const labels = guestBillLabelsFor("ca-ES");
    expect(
      root(el)
        .querySelector("[data-guest-custom]")!
        .shadowRoot!.querySelector('[part="label"]')!
        .textContent!.trim(),
    ).toBe(labels.customAmount);
    await press(el, "[data-guest-custom]");
    const money = (amount: string) => formatMoney(amount, "ca-ES");
    const squeeze = (words: string) => words.replace(/\s+/g, " ");
    expect(text(el, "h2")).toBe(labels.customHeading);
    expect(text(el, "[data-guest-custom-bill]")).toBe(
      squeeze(labels.customOnBill.replace("{amount}", money("39.15"))),
    );
    expect(root(el).querySelector("wt-price-input")!.label).toBe(labels.customPays);
    await type(el, "45.5");
    expect(field(el).value).toBe("45,5");
    const pad = root(el).querySelector("till-numeric-pad")!;
    expect(pad.shadowRoot!.querySelector('[data-key="."] [aria-hidden="true"]')!.textContent).toBe(
      ",",
    );
    expect(text(el, "[data-guest-custom-row]")).toBe(
      squeeze(
        `${labels.customBill.replace("{amount}", money("39.15"))} ${labels.customTip.replace("{amount}", money("6.35"))}`,
      ),
    );
    expect(foot(el).map(({ text }) => text)).toEqual([labels.tipDone, labels.back]);
    expect(
      root(el).querySelector("[data-guest-custom-row]")!.closest("[lang]")!.getAttribute("lang"),
    ).toBe("ca-ES");
  });
});
