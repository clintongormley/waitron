import "../screens/till-drawer-cash.js";
import { html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget, pageAt, resetPage, tokenColour } from "./test-helpers.js";
import {
  amountEntry,
  centeredAmountColumnStyles,
  centeredAmountEntryStyles,
  typedAmountEntryStyles,
} from "./till-amount-entry.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateForcedColors: (forcedColors: "active" | "none" | null) => Promise<void>;
  }
}

const previousLocale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  setLocale(previousLocale);
});

it("pairs the keypad with its own editable amount field", async () => {
  setLocale("es-ES");
  const { el } = await mountWidget("div", {});
  let first = "10";
  let second = "";
  const redraw = () => {
    const total = amountEntry({
      name: "total",
      label: "Total",
      value: first,
      change: (event) => {
        first = event.detail.value;
        redraw();
      },
    });
    const extra = amountEntry({
      name: "extra",
      label: "Extra",
      value: second,
      change: (event) => {
        second = event.detail.value;
        redraw();
      },
    });
    render(html`${total.field}${total.pad}${extra.field}${extra.pad}`, el);
  };

  redraw();
  const field = el.querySelector<HTMLElementTagNameMap["wt-price-input"]>(
    'wt-price-input[name="extra"]',
  )!;
  const pad = el.querySelectorAll("till-numeric-pad")[1]!;
  await field.updateComplete;
  await pad.updateComplete;

  const input = field.shadowRoot!.querySelector("input")!;
  expect(input.inputMode).toBe("none");
  input.focus();
  await userEvent.keyboard("3,");
  const key = pad.shadowRoot!.querySelector<HTMLElement>('[data-key="5"]')!;
  await userEvent.click(key);
  expect([first, second]).toEqual(["10", "3.5"]);
  expect(input.value).toBe("3,5");

  const other = el.querySelector("wt-price-input")!.shadowRoot!.querySelector("input")!;
  other.focus();
  await field.updateComplete;
  expect(input.value).toBe("3,50");

  input.focus();
  input.setSelectionRange(1, 1);
  await expect.poll(() => [input.value, input.selectionStart]).toEqual(["3,5", 1]);
  input.setSelectionRange(input.value.length, input.value.length);
  await userEvent.keyboard("0");
  expect(second).toBe("3.50");
  await userEvent.keyboard("{Tab}");
  expect(pad.shadowRoot!.activeElement?.getAttribute("data-key")).toBe("1");
});

it("hides a centred field's label, which still names it, and shows any other field's", async () => {
  const { el } = await mountWidget("div", {});
  const entry = (centered: boolean) =>
    amountEntry({
      name: centered ? "centred" : "plain",
      label: "Amount",
      value: "",
      centered,
      change: () => {},
    });
  render(html`${entry(true).field}${entry(false).field}`, el);
  const [centred, plain] =
    el.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input");
  expect(centred!.hasAttribute("hide-label")).toBe(true);
  expect(plain!.hasAttribute("hide-label")).toBe(false);
  expect(centred!.label).toBe("Amount");
});

it("gives a centred field a visible label line above it, left out of what a screen reader reads, and no other field one", async () => {
  const { el } = await mountWidget("div", {});
  const entry = (centered: boolean) =>
    amountEntry({
      name: centered ? "centred" : "plain",
      label: centered ? "Count all the cash in the drawer" : "Amount",
      value: "",
      centered,
      change: () => {},
    });
  const centred = entry(true);
  render(html`${centred.label}${centred.field}${entry(false).label}${entry(false).field}`, el);
  const lines = el.querySelectorAll("[data-amount-entry-label]");
  expect(lines).toHaveLength(1);
  expect(lines[0]!.textContent).toBe("Count all the cash in the drawer");
  expect(lines[0]!.getAttribute("aria-hidden")).toBe("true");
  expect(lines[0]!.nextElementSibling?.getAttribute("name")).toBe("centred");
  await expect
    .element(page.getByRole("textbox", { name: "Count all the cash in the drawer", exact: true }))
    .toBeInTheDocument();
});

it("gives the field the class a screen finds it by, and none otherwise", async () => {
  const { el } = await mountWidget("div", {});
  const entry = (className?: string) =>
    amountEntry({
      name: className ?? "plain",
      label: "Tip",
      value: "",
      className,
      change: () => {},
    });
  render(html`${entry("tip-input").field}${entry().field}`, el);
  const [named, plain] =
    el.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input");
  expect(named!.className).toBe("tip-input");
  expect(plain!.hasAttribute("class")).toBe(false);
});

it("gives the field the hint a screen passes, and none otherwise", async () => {
  const { el } = await mountWidget("div", {});
  const entry = (hint?: string) =>
    amountEntry({
      name: hint ? "hinted" : "plain",
      label: "Left",
      value: "",
      hint,
      change: () => {},
    });
  render(html`${entry("Same as the last close.").field}${entry().field}`, el);
  const [hinted, plain] =
    el.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input");
  expect(hinted!.hint).toBe("Same as the last close.");
  expect(plain!.hint).toBe("");
});

it("draws the typed amount and its unit large with even-width digits, leaving the label, error and a screen's own size alone", async () => {
  const { el } = await mountWidget("div", {});
  const screen = el.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(
    ".screen-sized { --wt-text-control-font-size: var(--wt-font-size-payment-amount); }",
  );
  screen.adoptedStyleSheets = [typedAmountEntryStyles.styleSheet!, sheet];
  const entry = (name: string, value: string, unit?: string) =>
    amountEntry({
      name,
      label: "Amount",
      value,
      ...(unit === undefined ? {} : { unit }),
      error: "Enter no more than 10",
      className: name,
      change: () => {},
    }).field;
  render(
    html`${entry("plain", "12.5", "kg")}${entry("euro", "12.5")}${entry("empty", "", "kg")}
      ${entry("screen-sized", "12.5", "kg")}
      <wt-price-input
        name="bare"
        label="Amount"
        unit="kg"
        value="12.5"
        error="Enter no more than 10"
      ></wt-price-input>
      <wt-price-input name="bare-empty" label="Amount" unit="kg"></wt-price-input>`,
    screen,
  );
  const fields = [
    ...screen.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input"),
  ];
  await Promise.all(fields.map((field) => field.updateComplete));
  const [plain, euro, empty, screenSized, bare, bareEmpty] = fields.map(
    (field) => field.shadowRoot!,
  );
  const size = (root: ShadowRoot, selector: string) =>
    getComputedStyle(root.querySelector(selector)!).fontSize;
  const large = `${1.5 * parseFloat(getComputedStyle(document.documentElement).fontSize)}px`;

  expect(size(plain!, "input")).toBe(large);
  expect(size(plain!, "[part=unit]")).toBe(large);
  expect(size(euro!, "input")).toBe(large);
  expect(size(euro!, "[part=currency]")).toBe(large);
  expect(getComputedStyle(plain!.querySelector("input")!).fontVariantNumeric).toBe("tabular-nums");
  expect(size(plain!, "label")).toBe(size(bare!, "label"));
  expect(size(empty!, "label")).toBe(size(bareEmpty!, "label"));
  expect(size(plain!, ".error")).toBe(size(bare!, ".error"));
  const height = (root: ShadowRoot) =>
    root.querySelector("[part=field]")!.getBoundingClientRect().height;
  expect(height(plain!)).toBe(height(bare!));
  expect(height(euro!)).toBe(height(bare!));
  expect(size(screenSized!, "input")).toBe(
    `${2.625 * parseFloat(getComputedStyle(document.documentElement).fontSize)}px`,
  );
});

it("on a wide screen keeps a compact entry's field, its hint and its error to its keypad's width, centred with it", async () => {
  const { el: host } = await mountWidget("div", {});
  host.style.inlineSize = "1000px";
  const el = host.attachShadow({ mode: "open" });
  el.adoptedStyleSheets = [typedAmountEntryStyles.styleSheet!];
  const entry = (compact: boolean) =>
    amountEntry({
      name: compact ? "compact" : "full",
      label: "Left in the drawer",
      value: "",
      hint: "Same as the last close",
      error: "Enter an amount",
      compact,
      change: () => {},
    });
  const compact = entry(true);
  const full = entry(false);
  render(html`${compact.field}${compact.pad}${full.field}`, el);
  const [field, wide] =
    el.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input");
  await field!.updateComplete;
  const box = host.getBoundingClientRect();
  const pad = el.querySelector("till-numeric-pad")!.getBoundingClientRect();
  const shown = field!.getBoundingClientRect();
  const error = field!.shadowRoot!.querySelector(".error")!.getBoundingClientRect();
  expect(pad.width).toBeLessThan(box.width - 100);
  expect(Math.abs(shown.width - pad.width)).toBeLessThan(1);
  expect(Math.abs(shown.left - pad.left)).toBeLessThan(1);
  expect(error.right).toBeLessThanOrEqual(pad.right + 0.5);
  expect(wide!.getBoundingClientRect().width).toBe(box.width);
});

it("keeps a compact entry's field as wide as its screen when the screen asks for a wide field", async () => {
  const { el: host } = await mountWidget("div", {});
  host.style.inlineSize = "1000px";
  const el = host.attachShadow({ mode: "open" });
  el.adoptedStyleSheets = [typedAmountEntryStyles.styleSheet!];
  const entry = amountEntry({
    name: "amount",
    label: "Amount",
    value: "",
    compact: true,
    wideField: true,
    change: () => {},
  });
  render(html`${entry.field}${entry.pad}`, el);
  const field = el.querySelector("wt-price-input")!;
  await field.updateComplete;
  expect(el.querySelector("till-numeric-pad")!.hasAttribute("compact")).toBe(true);
  expect(field.hasAttribute("data-compact-amount")).toBe(false);
  expect(field.getBoundingClientRect().width).toBe(host.getBoundingClientRect().width);
});

it("centres a centred field's error under its amount, and leaves any other field's at the start", async () => {
  const { el: host } = await mountWidget("div", {});
  host.style.inlineSize = "340px";
  const el = host.attachShadow({ mode: "open" });
  el.adoptedStyleSheets = [
    typedAmountEntryStyles.styleSheet!,
    centeredAmountEntryStyles.styleSheet!,
  ];
  const entry = (centered: boolean) =>
    amountEntry({
      name: centered ? "centred" : "plain",
      label: "Amount",
      value: "0",
      error: "Enter more",
      centered,
      change: () => {},
    });
  render(html`${entry(true).field}${entry(false).field}`, el);
  const fields = [
    ...el.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>("wt-price-input"),
  ];
  await Promise.all(fields.map((field) => field.updateComplete));
  const [centred, plain] = fields.map((field) => {
    const words = document.createRange();
    words.selectNodeContents(field.shadowRoot!.querySelector(".error")!);
    const text = words.getBoundingClientRect();
    const box = field.getBoundingClientRect();
    expect(text.width).toBeLessThan(box.width - 100);
    return { before: text.left - box.left, after: box.right - text.right };
  });
  expect(Math.abs(centred!.before - centred!.after)).toBeLessThanOrEqual(1);
  expect(plain!.before).toBeLessThan(1);
});

/** A centred field's box in one state: each side of its edge, what is drawn inside it, its outer
 * size and where its figure sits. */
async function centredBox(state: {
  error?: string;
  disabled?: boolean;
  active?: boolean;
  focused?: boolean;
}) {
  const { el: host } = await mountWidget("div", {});
  host.style.inlineSize = "340px";
  const el = host.attachShadow({ mode: "open" });
  el.adoptedStyleSheets = [
    typedAmountEntryStyles.styleSheet!,
    centeredAmountEntryStyles.styleSheet!,
  ];
  const { focused, ...options } = state;
  const entry = amountEntry({
    name: "amount",
    label: "Amount",
    value: "0",
    centered: true,
    ...options,
    change: () => {},
  });
  render(entry.field, el);
  const field = el.querySelector("wt-price-input")!;
  await field.updateComplete;
  const typed = field.shadowRoot!.querySelector("input")!;
  if (focused) typed.focus();
  const box = field.shadowRoot!.querySelector(".field")!;
  const style = getComputedStyle(box);
  const line = getComputedStyle(box, "::after");
  const sides = ["top", "right", "bottom", "left"];
  const each = (what: string) => [
    ...new Set(sides.map((side) => style.getPropertyValue(`border-${side}-${what}`))),
  ];
  const outer = host.getBoundingClientRect();
  const figure = typed.getBoundingClientRect();
  return {
    colours: each("color"),
    widths: each("width"),
    styles: each("style"),
    fill: style.backgroundColor,
    innerLine: line.content === "none" && style.boxShadow === "none" ? "none" : "drawn",
    height: box.parentElement!.getBoundingClientRect().height,
    figure: [figure.left - outer.left, figure.top - outer.top, figure.width, figure.height],
    token: (name: string) => tokenColour(el, name),
  };
}

const centredStates = [
  ["at rest", {}],
  ["focused", { focused: true }],
  ["typed into by the keypad", { active: true }],
] as const;

it.each(centredStates)(
  "draws a centred field %s in one even box with no line inside it, red on all four sides with an error, and moves nothing",
  async (_state, state) => {
    const right = await centredBox(state);
    expect(right.innerLine).toBe("none");
    expect(right.colours).toEqual([right.token("--wt-color-primary")]);
    expect(right.widths).toEqual(["2px"]);
    const wrong = await centredBox({ ...state, error: "Enter more" });
    expect(wrong.innerLine).toBe("none");
    expect(wrong.colours).toEqual([wrong.token("--wt-color-danger")]);
    expect(wrong.token("--wt-color-danger")).not.toBe(wrong.token("--wt-color-primary"));
    expect(wrong.widths).toEqual(["2px"]);
    expect(wrong.height).toBe(right.height);
    expect(wrong.figure).toEqual(right.figure);
  },
);

it("draws a centred field that cannot be typed in as a dashed box, like any other boxed field", async () => {
  const box = await centredBox({ disabled: true });
  expect(box.innerLine).toBe("none");
  expect(box.styles).toEqual(["dashed"]);
  expect(box.widths).toEqual(["2px"]);
  expect(box.colours).toEqual([box.token("--wt-color-border")]);
  expect(box.fill).toBe(box.token("--wt-color-field-fill-disabled"));
  const wrong = await centredBox({ disabled: true, error: "Enter more" });
  expect(wrong.colours).toEqual([wrong.token("--wt-color-danger")]);
  expect(wrong.height).toBe(box.height);
});

it.each(centredStates)(
  "in a contrast theme marks a centred field's error %s with a thicker edge, which moves nothing",
  async (_state, state) => {
    await commands.emulateForcedColors("active");
    try {
      const right = await centredBox(state);
      expect(right.innerLine).toBe("none");
      expect(right.widths).toEqual(["2px"]);
      const wrong = await centredBox({ ...state, error: "Enter more" });
      expect(wrong.innerLine).toBe("none");
      expect(wrong.widths).toEqual(["4px"]);
      expect(wrong.height).toBe(right.height);
      expect(wrong.figure).toEqual(right.figure);
    } finally {
      await commands.emulateForcedColors(null);
    }
  },
);

it("on a phone on its side keeps two lines under a centred amount 8 px apart, beside its keypad", async () => {
  await pageAt(844, 390);
  try {
    const { el: host } = await mountWidget("div", {});
    const el = host.attachShadow({ mode: "open" });
    const line = new CSSStyleSheet();
    line.replaceSync("p { margin: 0; }");
    el.adoptedStyleSheets = [
      typedAmountEntryStyles.styleSheet!,
      centeredAmountEntryStyles.styleSheet!,
      line,
      centeredAmountColumnStyles(".layout", ".entry").styleSheet!,
    ];
    const entry = amountEntry({
      name: "amount",
      label: "Amount",
      value: "",
      compact: true,
      centered: true,
      change: () => {},
    });
    render(
      html`<div class="layout">
        <p>Words</p>
        <div class="entry">
          <div>
            ${entry.label}${entry.field}
            <p class="line">One</p>
            <p class="line">Two</p>
          </div>
          ${entry.pad}
        </div>
      </div>`,
      el,
    );
    const field = el.querySelector("wt-price-input")!;
    await field.updateComplete;
    const pad = el.querySelector("till-numeric-pad")!.getBoundingClientRect();
    const boxes = [...el.querySelectorAll("[data-amount-entry-label], wt-price-input, .line")].map(
      (part) => part.getBoundingClientRect(),
    );
    expect(Math.abs(boxes[0]!.top - pad.top)).toBeLessThan(1);
    for (const [index, box] of boxes.entries()) {
      expect(box.right).toBeLessThan(pad.left);
      if (index > 0) expect(box.top - boxes[index - 1]!.bottom).toBeCloseTo(8, 0);
    }
  } finally {
    await resetPage();
  }
});

/** Every file under src that is not a test, by its path from here. */
const sources = import.meta.glob<string>(["../**/*.ts", "!../**/*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

it("leaves no screen drawing a typed amount without its styles", () => {
  const imports = (text: string, path: string) => {
    const name = path.split("/").pop()!.replace(/\.ts$/, ".js");
    return new RegExp(`from "[./]*(widgets/)?${name}"`).test(text);
  };
  const missing: string[] = [];
  for (const [path, text] of Object.entries(sources)) {
    if (!/\bamountEntry\(\{/.test(text) || path.endsWith("/till-amount-entry.ts")) continue;
    if (text.includes("typedAmountEntryStyles")) continue;
    const hosts = Object.entries(sources).filter(([, other]) => imports(other, path));
    if (hosts.length === 0) missing.push(path);
    for (const [host, other] of hosts) {
      if (!other.includes("typedAmountEntryStyles")) missing.push(`${host} (through ${path})`);
    }
  }
  expect(missing).toEqual([]);
});

it("writes the field and the keypad's decimal mark in a given locale, and in the staff's without one or with an empty one", async () => {
  setLocale("en");
  const { el } = await mountWidget("div", {});
  const draw = (locale?: string) => {
    const entry = amountEntry({
      name: "pays",
      label: "You pay",
      value: "80.5",
      locale,
      change() {},
    });
    render(html`${entry.field}${entry.pad}`, el);
  };
  const shown = async () => {
    const field = el.querySelector("wt-price-input")!;
    const pad = el.querySelector("till-numeric-pad")!;
    await field.updateComplete;
    await pad.updateComplete;
    return [
      field.shadowRoot!.querySelector("input")!.value,
      pad.shadowRoot!.querySelector('[data-key="."] [aria-hidden="true"]')!.textContent,
    ];
  };
  draw("ca");
  expect(await shown()).toEqual(["80,50", ","]);
  draw();
  expect(await shown()).toEqual(["80.50", "."]);
  draw("");
  expect(await shown()).toEqual(["80.50", "."]);
});

async function zeroCash() {
  const { el } = await mountWidget<HTMLElementTagNameMap["till-drawer-cash"]>("till-drawer-cash", {
    api: {
      saveDrawerEntry: async () => {
        throw new Error("Unexpected save");
      },
    },
    printerId: "bar",
  });
  const root = el.shadowRoot!;
  await userEvent.click(root.querySelector("wt-choice-tile")!.shadowRoot!.querySelector("button")!);
  const amount = root.querySelector("wt-price-input")!;
  const input = amount.shadowRoot!.querySelector("input")!;
  await userEvent.fill(
    root.querySelector("wt-input")!.shadowRoot!.querySelector("input")!,
    "Change",
  );
  await userEvent.fill(input, "0");
  return {
    amount,
    input,
    save: root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-cash-action=save]")!,
  };
}
it("keeps the first press available with no amount error", async () => {
  const { amount, save } = await zeroCash();
  expect(amount.error).toBe("");
  expect(save.disabled).toBe(false);
});
it("focuses the invalid amount and blocks another press", async () => {
  const { amount, input, save } = await zeroCash();
  await userEvent.click(save);
  expect(amount.error).toBe(t("drawer_entry.amount_error"));
  expect(amount.shadowRoot!.activeElement).toBe(input);
  expect(save.disabled).toBe(true);
});
it("allows a corrected amount", async () => {
  const { input, amount, save } = await zeroCash();
  expect(save.disabled).toBe(false);
  await userEvent.click(save);
  expect(save.disabled).toBe(true);
  await userEvent.fill(input, "0.50");
  expect(amount.error).toBe("");
  expect(save.disabled).toBe(false);
});
