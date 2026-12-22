import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { cleanupWidgets, mountWidget, pageAt, resetPage } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { TillNumericPad, nextPadValue, nextPinValue } from "./numeric-pad.js";

afterEach(cleanupWidgets);

describe("nextPadValue", () => {
  it("appends a digit to a fresh pad", () => {
    expect(nextPadValue("", "5")).toBe("5");
  });

  it("appends a digit to an existing number", () => {
    expect(nextPadValue("12", "3")).toBe("123");
  });

  it("replaces a lone leading zero rather than keeping it", () => {
    expect(nextPadValue("0", "5")).toBe("5");
  });

  it("keeps a single zero when zero is pressed on zero", () => {
    expect(nextPadValue("0", "0")).toBe("0");
  });

  it("appends a digit after the decimal point", () => {
    expect(nextPadValue("0.", "3")).toBe("0.3");
  });

  it("starts a decimal from empty as 0.", () => {
    expect(nextPadValue("", ".")).toBe("0.");
  });

  it("adds a decimal point to a whole number", () => {
    expect(nextPadValue("5", ".")).toBe("5.");
  });

  it("ignores a second decimal point", () => {
    expect(nextPadValue("0.3", ".")).toBe("0.3");
  });

  it("backspaces the last character", () => {
    expect(nextPadValue("0.3", "backspace")).toBe("0.");
  });

  it("backspacing an empty value stays empty", () => {
    expect(nextPadValue("", "backspace")).toBe("");
  });
});

describe("nextPinValue", () => {
  const build = (keys: string, next = nextPinValue) => {
    let value = "";
    for (const key of keys) value = next(value, key);
    return value;
  };

  it("keeps every leading zero, so 0,0,0,0 builds 0000", () => {
    expect(build("0000")).toBe("0000");
  });

  it("preserves a leading zero in a mixed PIN, so 0,1,2,3 builds 0123", () => {
    expect(build("0123")).toBe("0123");
  });

  it("decimal mode still collapses that same 0,0,0,0 run to 0 — pin mode is what differs", () => {
    expect(build("0000", nextPadValue)).toBe("0");
  });

  it("appends a digit to a fresh pad", () => {
    expect(nextPinValue("", "7")).toBe("7");
  });

  it("appends a zero onto an existing zero rather than collapsing it", () => {
    expect(nextPinValue("0", "0")).toBe("00");
  });

  it("backspaces the last digit", () => {
    expect(nextPinValue("0000", "backspace")).toBe("000");
  });

  it("backspacing an empty value stays empty", () => {
    expect(nextPinValue("", "backspace")).toBe("");
  });

  it("ignores a decimal point (the pad hides that key in pin mode)", () => {
    expect(nextPinValue("12", ".")).toBe("12");
  });

  it("clears the whole value", () => {
    expect(nextPinValue("0123", "clear")).toBe("");
  });
});

describe("till-numeric-pad", () => {
  const keyOrder = (el: TillNumericPad): (string | null)[] =>
    [...el.shadowRoot!.querySelectorAll("[data-key]")].map((node) => node.getAttribute("data-key"));

  it("registers as a custom element", () => {
    expect(customElements.get("till-numeric-pad")).toBe(TillNumericPad);
  });

  it.each(["pin", "decimal"] as const)(
    "gives %s keys a finger-sized native button",
    async (mode) => {
      await pageAt(363, 735);
      try {
        const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { mode });
        const key = el
          .shadowRoot!.querySelector('[data-key="1"]')!
          .shadowRoot!.querySelector("button")!;
        expect(key.getBoundingClientRect().height).toBeCloseTo(66.15, 0);
      } finally {
        await resetPage();
      }
    },
  );

  const keyButton = (el: TillNumericPad, key: string) =>
    el.shadowRoot!.querySelector(`[data-key="${key}"]`)!.shadowRoot!.querySelector("button")!;

  it("accents the key border under the mouse", async () => {
    await commands.parkPointer();
    onTestFinished(() => commands.parkPointer());
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {});
    const key = keyButton(el, "9");
    const restingBorder = getComputedStyle(key).borderColor;

    await userEvent.hover(key);
    await expect.poll(() => key.matches(":hover")).toBe(true);

    expect(getComputedStyle(key).borderColor).not.toBe(restingBorder);
  });

  it("draws the compact look: 46 px keys 6 px apart, 8 px corners, a line border, 18 px bold", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { compact: true });
    const one = keyButton(el, "1").getBoundingClientRect();
    const two = keyButton(el, "2").getBoundingClientRect();
    const four = keyButton(el, "4").getBoundingClientRect();
    expect(one.height).toBeCloseTo(46, 1);
    expect(four.top - one.bottom).toBeCloseTo(6, 1);
    expect(two.left - one.right).toBeCloseTo(6, 1);
    const style = getComputedStyle(keyButton(el, "1"));
    expect([
      style.fontSize,
      style.fontWeight,
      style.borderTopLeftRadius,
      style.borderTopWidth,
      style.borderTopStyle,
    ]).toEqual(["18px", "600", "8px", "1px", "solid"]);
    expect(keyOrder(el).slice(0, 3)).toEqual(["1", "2", "3"]);
  });

  // Frame ah 3's keypad: three 118 px keys 6 px apart, 366 px across.
  it.each([
    { parent: "a block", display: "block" },
    { parent: "a flex column", display: "flex" },
  ])(
    "keeps the compact pad 366 px wide and centred in $parent 1024 px across",
    async ({ display }) => {
      await pageAt(1024, 768);
      try {
        const { el, host } = await mountWidget<TillNumericPad>("till-numeric-pad", {
          compact: true,
        });
        host.style.cssText += `display: ${display}; flex-direction: column; inline-size: 1024px;`;
        const box = el.getBoundingClientRect();
        const room = host.getBoundingClientRect();
        expect(box.width).toBeCloseTo(366, 1);
        expect(box.left - room.left).toBeCloseTo(room.right - box.right, 1);
        expect(keyButton(el, "7").getBoundingClientRect().width).toBeCloseTo(118, 1);
      } finally {
        await resetPage();
      }
    },
  );

  it("rounds the pad's keyboard focus ring to the keys' 8 px corners", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {});
    const pad = el.shadowRoot!.querySelector<HTMLElement>(".pad")!;
    expect(getComputedStyle(pad).borderTopLeftRadius).toBe("8px");
  });

  it("lets the compact pad narrow to a column under 366 px", async () => {
    const { el, host } = await mountWidget<TillNumericPad>("till-numeric-pad", { compact: true });
    host.style.inlineSize = "358px";
    expect(el.getBoundingClientRect().width).toBeCloseTo(358, 1);
  });

  it("keeps today's 62–88 px rows with 22 px figures in bold, as the Round 8 pictures draw them, without compact", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {});
    const height = keyButton(el, "7").getBoundingClientRect().height;
    expect(height).toBeGreaterThanOrEqual(62);
    expect(height).toBeLessThanOrEqual(88);
    const style = getComputedStyle(keyButton(el, "1"));
    expect([style.fontSize, style.fontWeight]).toEqual(["22px", "600"]);
  });

  it.each(["pin", "decimal"] as const)(
    "draws the %s pad's backspace key as the backspace icon, keeping its spoken name",
    async (mode) => {
      const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { mode });
      const key = el.shadowRoot!.querySelector('[data-key="backspace"]')!;
      expect(key.querySelector('wt-icon[name="backspace"]')).not.toBeNull();
      expect(key.textContent).not.toContain("⌫");
      await expect
        .element(page.elementLocator(el).getByRole("button", { name: "Backspace", exact: true }))
        .toBeInTheDocument();
    },
  );

  // The icon's path spans 12 of its 16 units across, so its drawn width is three quarters of its
  // box. The targets are the ⌫ text glyph it replaced: 15.5 px wide beside 18 px figures (frame
  // ah 3), 19 px beside 22 px ones.
  it.each([
    { look: "compact", compact: true, drawnWidth: 15.5 },
    { look: "full-size", compact: false, drawnWidth: 19 },
  ])(
    "sizes the $look backspace icon to the old glyph and centres it in the key",
    async ({ compact, drawnWidth }) => {
      const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { compact });
      const icon = el
        .shadowRoot!.querySelector('[data-key="backspace"] wt-icon')!
        .getBoundingClientRect();
      const key = keyButton(el, "backspace").getBoundingClientRect();
      expect(Math.abs((icon.width * 12) / 16 - drawnWidth)).toBeLessThanOrEqual(1);
      expect(icon.height).toBeCloseTo(icon.width, 1);
      expect(Math.abs(icon.left + icon.width / 2 - (key.left + key.width / 2))).toBeLessThan(0.5);
      expect(Math.abs(icon.top + icon.height / 2 - (key.top + key.height / 2))).toBeLessThan(0.5);
    },
  );

  it("renders keys in phone-dialpad order (1-2-3 on top) in pin mode", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {
      value: "",
      mode: "pin",
    });
    expect(keyOrder(el)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
      "9",
      "clear",
      "0",
      "backspace",
    ]);
  });

  it("renders 1 2 3 across the top row in decimal mode", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "" });
    expect(keyOrder(el)).toEqual([..."123456789", ".", "0", "backspace"]);
  });

  it("renders a key for every digit, the decimal point and backspace", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "" });
    for (const key of ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "backspace"]) {
      expect(el.shadowRoot!.querySelector(`[data-key="${key}"]`), key).not.toBeNull();
    }
  });

  it("emits wt-change with the next value when a digit is pressed", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "1" });
    const spy = vi.fn();
    el.addEventListener("wt-change", (e) => spy((e as CustomEvent).detail));
    el.shadowRoot!.querySelector<HTMLElement>('[data-key="2"]')!.click();
    expect(spy).toHaveBeenCalledWith({ value: "12" });
  });

  it("emits the decimal-point key as 0. from an empty pad", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "" });
    const spy = vi.fn();
    el.addEventListener("wt-change", (e) => spy((e as CustomEvent).detail));
    el.shadowRoot!.querySelector<HTMLElement>('[data-key="."]')!.click();
    expect(spy).toHaveBeenCalledWith({ value: "0." });
  });

  it("emits backspace removing the last character", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "12" });
    const spy = vi.fn();
    el.addEventListener("wt-change", (e) => spy((e as CustomEvent).detail));
    el.shadowRoot!.querySelector<HTMLElement>('[data-key="backspace"]')!.click();
    expect(spy).toHaveBeenCalledWith({ value: "1" });
  });

  it("omits the decimal-point key in pin mode but keeps every digit and backspace", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {
      value: "",
      mode: "pin",
    });
    expect(el.shadowRoot!.querySelector('[data-key="."]')).toBeNull();
    for (const key of ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "backspace"]) {
      expect(el.shadowRoot!.querySelector(`[data-key="${key}"]`), key).not.toBeNull();
    }
  });

  it("appends a digit verbatim in pin mode, so a zero onto zeros keeps the leading run", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {
      value: "000",
      mode: "pin",
    });
    const spy = vi.fn();
    el.addEventListener("wt-change", (e) => spy((e as CustomEvent).detail));
    el.shadowRoot!.querySelector<HTMLElement>('[data-key="0"]')!.click();
    expect(spy).toHaveBeenCalledWith({ value: "0000" });
  });

  it("backspaces in pin mode", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {
      value: "0000",
      mode: "pin",
    });
    const spy = vi.fn();
    el.addEventListener("wt-change", (e) => spy((e as CustomEvent).detail));
    el.shadowRoot!.querySelector<HTMLElement>('[data-key="backspace"]')!.click();
    expect(spy).toHaveBeenCalledWith({ value: "000" });
  });

  it("pressing Clear in pin mode emits an empty value", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {
      value: "0123",
      mode: "pin",
    });
    const spy = vi.fn();
    el.addEventListener("wt-change", (e) => spy((e as CustomEvent).detail));
    el.shadowRoot!.querySelector<HTMLElement>('[data-key="clear"]')!.click();
    expect(spy).toHaveBeenCalledWith({ value: "" });
  });

  it("decimal mode has no Clear key", async () => {
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "" });
    expect(el.shadowRoot!.querySelector('[data-key="clear"]')).toBeNull();
  });

  it("Clear is named in Spanish", async () => {
    const before = currentLocale();
    onTestFinished(() => setLocale(before));
    setLocale("es");
    const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", {
      value: "",
      mode: "pin",
    });
    expect(el.shadowRoot!.querySelector('[data-key="clear"]')!.textContent).toContain(
      "Borrar todo",
    );
    setLocale("en");
  });
});

it("decimal input pad shows the Spanish mark and keeps exact dot-decimal state", async () => {
  setLocale("es");
  const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "2" });
  const decimal = el.shadowRoot!.querySelector<HTMLElement>('[data-key="."]')!;
  expect(decimal.textContent).toContain(",");
  expect(nextPadValue("2", ",")).toBe("2.");
  expect(nextPadValue("2.8", ",")).toBe("2.8");
  setLocale("en");
});

it("redraws its key names and decimal mark when the language changes while it is shown", async () => {
  const before = currentLocale();
  onTestFinished(() => setLocale(before));
  setLocale("en");
  const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "" });
  const spoken = (key: string) =>
    el.shadowRoot!.querySelector(`[data-key="${key}"] .sr-only`)!.textContent!.trim();
  const mark = () =>
    el.shadowRoot!.querySelector(`[data-key="."] [aria-hidden="true"]`)!.textContent!.trim();
  expect(spoken("backspace")).toBe("Backspace");
  expect(mark()).toBe(".");
  setLocale("es");
  await el.updateComplete;
  expect(spoken("backspace")).toBe("Borrar");
  expect(spoken(".")).toBe("Punto decimal");
  expect(mark()).toBe(",");
});

it("hides a key's spoken name from sight while keeping it in the accessibility tree", async () => {
  const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "" });
  const name = el.shadowRoot!.querySelector<HTMLElement>('[data-key="backspace"] .sr-only')!;
  const style = getComputedStyle(name);
  expect([style.position, style.width, style.height, style.overflow]).toEqual([
    "absolute",
    "1px",
    "1px",
    "hidden",
  ]);
  expect(style.clip).toBe("rect(0px, 0px, 0px, 0px)");
  expect(name.textContent!.trim()).toBe("Backspace");
  await expect
    .element(page.elementLocator(el).getByRole("button", { name: "Backspace", exact: true }))
    .toBeInTheDocument();
});

it("shows a given locale's decimal mark, its keys' names staying in the staff language", async () => {
  const before = currentLocale();
  onTestFinished(() => setLocale(before));
  setLocale("en");
  const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "", locale: "ca" });
  const decimal = el.shadowRoot!.querySelector<HTMLElement>('[data-key="."]')!;
  expect(decimal.querySelector('[aria-hidden="true"]')!.textContent).toBe(",");
  const name = decimal.querySelector(".sr-only")!;
  expect([name.textContent, name.getAttribute("lang")]).toEqual(["Decimal point", "en"]);
  const backspace = el.shadowRoot!.querySelector('[data-key="backspace"] .sr-only')!;
  expect(backspace.getAttribute("lang")).toBe("en");
  el.locale = "en-GB";
  await el.updateComplete;
  expect(decimal.querySelector('[aria-hidden="true"]')!.textContent).toBe(".");
});

it("shows the staff language's decimal mark for an empty locale", async () => {
  const before = currentLocale();
  onTestFinished(() => setLocale(before));
  setLocale("es-ES");
  const { el } = await mountWidget<TillNumericPad>("till-numeric-pad", { value: "", locale: "" });
  const decimal = el.shadowRoot!.querySelector('[data-key="."] [aria-hidden="true"]');
  expect(decimal?.textContent).toBe(",");
});
