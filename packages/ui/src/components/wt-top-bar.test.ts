import { WAITRON_CHOICES, themeSheet } from "@waitron/ui-core/theme";
import { deriveTheme } from "@waitron/ui-core/theme/waitron";
import { afterAll, afterEach, beforeAll, describe, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host, loadPhoneFont, mountInShadowRoot, PHONE_FONT } from "../test-helpers.js";
import { mountThemed } from "../a11y-helpers.js";
import "../index.js";
import type { WtTopBar } from "./wt-top-bar.js";

afterEach(async () => {
  cleanup();
  await page.viewport(1280, 900);
});

test("paints a 56 px bar and keeps its heading centred with a long Back label", async () => {
  await page.viewport(390, 844);
  const element = await mountThemed(
    `
    <wt-top-bar heading="Pay" subtitle="Bill 1" back-label="An unusually long previous screen name">
      <wt-icon-button slot="action" icon="check" label="Equipment"></wt-icon-button>
    </wt-top-bar>`,
    "light",
  );
  host.style.setProperty("--wt-color-surface", "rgb(231, 244, 249)");
  const header = element.shadowRoot?.querySelector("header");
  expect(header).toBeInstanceOf(HTMLElement);
  const heading = header!.querySelector("h2")!;
  expect([...heading.children].map((element) => element.textContent)).toEqual(["Pay", "Bill 1"]);
  const frame = header!.getBoundingClientRect();
  const title = heading.getBoundingClientRect();
  const back = header!.querySelector("wt-button")!;
  const action = element.querySelector("[slot=action]")!;
  expect(getComputedStyle(header!).backgroundColor).toBe("rgb(231, 244, 249)");
  expect(frame.height).toBe(56);
  const chevron = back.querySelector("wt-icon")!.shadowRoot!.querySelector("path")!;
  const mark = chevron.getBoundingClientRect();
  expect(mark.left - frame.left).toBeCloseTo(15, 0);
  expect(mark.width).toBeCloseTo(8, 0);
  expect(mark.height).toBeCloseTo(14, 0);
  expect(title.left + title.width / 2).toBeCloseTo(frame.left + frame.width / 2, 0);
  expect(back.getBoundingClientRect().right).toBeLessThanOrEqual(title.left);
  expect(action.getBoundingClientRect().left).toBeGreaterThanOrEqual(title.right);
});

test.each([
  [337, "Table 4"],
  [390, "Terrace 12"],
])("keeps Back readable at %i px when the title needs to shorten", async (width, label) => {
  const element = await mountThemed(
    `<wt-top-bar heading="An unusually long screen name for a table editor" back-label="${label}">
      <wt-icon-button slot="action" icon="check" label="Equipment"></wt-icon-button>
    </wt-top-bar>`,
    "light",
  );
  host.style.inlineSize = `${width}px`;
  const back = element.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
  const title = element.shadowRoot!.querySelector<HTMLElement>(".title")!;
  const action = element.querySelector("[slot=action]")!;
  expect(back.scrollWidth).toBe(back.clientWidth);
  expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
  expect(back.getBoundingClientRect().right).toBeLessThan(title.getBoundingClientRect().left);
  expect(title.getBoundingClientRect().right).toBeLessThan(action.getBoundingClientRect().left);
});

test("Back emits one composed event from the bar", async () => {
  const bar = await mountInShadowRoot(
    '<wt-top-bar heading="Pay" back-label="Table 4" back-accessible-label="Back to Table 4"></wt-top-bar>',
  );
  const heading = bar.shadowRoot!.querySelector("h2")!;
  expect([...heading.children].map((element) => element.textContent)).toEqual(["Pay"]);
  const listener = vi.fn();
  const original = vi.fn();
  document.addEventListener("wt-back", listener);
  document.addEventListener("click", original);
  try {
    const back = bar.shadowRoot?.querySelector("wt-button")?.shadowRoot?.querySelector("button");
    expect(bar.shadowRoot!.querySelector(".back-label")?.textContent).toBe("Table 4");
    expect(page.getByRole("button", { name: "Back to Table 4", exact: true }).query()).toBe(back);
    await userEvent.click(back!);
    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0]![0]).toMatchObject({ bubbles: true, composed: true, detail: {} });
    expect(original).not.toHaveBeenCalled();
  } finally {
    document.removeEventListener("wt-back", listener);
    document.removeEventListener("click", original);
  }
});

test("a Back icon keeps the accessible name and sends Back without a visible label", async () => {
  const bar = await mountThemed(
    '<wt-top-bar heading="Table 4" back-icon="home" back-label="Tables"></wt-top-bar>',
    "light",
  );
  const back = bar.shadowRoot!.querySelector("wt-button")!;
  expect(back.querySelector('wt-icon[name="home"]')).not.toBeNull();
  expect(back.querySelector(".back-label")).toBeNull();
  const button = back.shadowRoot!.querySelector("button")!;
  expect(page.getByRole("button", { name: "Tables", exact: true }).query()).toBe(button);
  expect(button.getBoundingClientRect().height).toBe(44);
  const listener = vi.fn();
  bar.addEventListener("wt-back", listener);
  await userEvent.click(button);
  expect(listener).toHaveBeenCalledOnce();
});

test("a close label draws a 44 px icon-only close at the start that sends one wt-back", async () => {
  const bar = await mountThemed(
    '<wt-top-bar heading="Sirloin" subtitle="€21.50" back-label="Table 4" close-label="Close"></wt-top-bar>',
    "light",
  );
  host.style.setProperty("--wt-color-text", "rgb(25, 35, 45)");
  const header = bar.shadowRoot!.querySelector("header")!;
  const buttons = header.querySelectorAll("wt-button");
  expect(buttons).toHaveLength(1);
  const close = buttons[0]!;
  expect(close.getAttribute("variant")).toBe("ghost");
  expect(bar.shadowRoot!.querySelector(".back-label")).toBeNull();
  const button = close.shadowRoot!.querySelector("button")!;
  expect(page.getByRole("button", { name: "Close", exact: true }).query()).toBe(button);
  const box = button.getBoundingClientRect();
  expect([box.width, box.height]).toEqual([44, 44]);
  expect(box.left - header.getBoundingClientRect().left).toBe(4);
  const icon = close.querySelector("wt-icon")!;
  expect(icon.getAttribute("name")).toBe("close");
  expect(icon.shadowRoot!.querySelector("path")?.getAttribute("d")).toMatch(/^M/);
  expect(getComputedStyle(icon).color).toBe("rgb(25, 35, 45)");
  expect(icon.getBoundingClientRect().width).toBe(22);

  const listener = vi.fn();
  document.addEventListener("wt-back", listener);
  try {
    await userEvent.click(button);
    expect(listener).toHaveBeenCalledOnce();
    expect(listener.mock.calls[0]![0]).toMatchObject({ bubbles: true, composed: true, detail: {} });
  } finally {
    document.removeEventListener("wt-back", listener);
  }
});

test("removing the close label brings Back back", async () => {
  const bar = await mountInShadowRoot(
    '<wt-top-bar heading="Sirloin" back-label="Table 4" close-label="Close"></wt-top-bar>',
  );
  bar.removeAttribute("close-label");
  await (bar as WtTopBar).updateComplete;
  const buttons = bar.shadowRoot!.querySelectorAll("wt-button");
  expect(buttons).toHaveLength(1);
  expect(buttons[0]!.querySelector("wt-icon")!.getAttribute("name")).toBe("chevron-left");
  expect(page.getByRole("button", { name: "Table 4", exact: true }).query()).toBe(
    buttons[0]!.shadowRoot!.querySelector("button"),
  );
  expect(bar.shadowRoot!.querySelector(".close")).toBeNull();
});

test("a whitespace-only close label draws Back, not a nameless close", async () => {
  const bar = await mountInShadowRoot(
    '<wt-top-bar heading="Sirloin" back-label="Table 4" close-label="  "></wt-top-bar>',
  );
  const buttons = bar.shadowRoot!.querySelectorAll("wt-button");
  expect(buttons).toHaveLength(1);
  expect(buttons[0]!.querySelector("wt-icon")!.getAttribute("name")).toBe("chevron-left");
  expect(page.getByRole("button", { name: "Table 4", exact: true }).query()).toBe(
    buttons[0]!.shadowRoot!.querySelector("button"),
  );
  expect(bar.shadowRoot!.querySelector(".close")).toBeNull();
});

test("removing the Back label leaves no Back button", async () => {
  const bar = await mountInShadowRoot(
    '<wt-top-bar heading="Sirloin" back-label="Table 4"></wt-top-bar>',
  );
  bar.removeAttribute("back-label");
  await (bar as WtTopBar).updateComplete;
  expect(bar.shadowRoot!.querySelector(".back wt-button")).toBeNull();
});

test("removing the subtitle leaves no subtitle line", async () => {
  const bar = await mountInShadowRoot('<wt-top-bar heading="Pay" subtitle="Bill 1"></wt-top-bar>');
  bar.removeAttribute("subtitle");
  await (bar as WtTopBar).updateComplete;
  expect(bar.shadowRoot!.querySelector(".subtitle")).toBeNull();
});

test("cuts the start of a long subtitle and keeps its end whole, or wraps both in a narrow bar", async () => {
  const end = " · 09:15 · Eleanor Whitfield";
  const element = await mountThemed(
    `<wt-top-bar heading="A/1042" back-label="Bills"
      subtitle="Private terrace, the long table under the pergola${end}" subtitle-end="${end}"></wt-top-bar>`,
    "light",
  );
  host.style.inlineSize = "390px";
  const line = element.shadowRoot!.querySelector<HTMLElement>(".subtitle")!;
  const [start, kept] = [...line.children] as HTMLElement[];
  expect(line.textContent).toBe(`Private terrace, the long table under the pergola${end}`);
  expect(kept!.textContent).toBe(end);
  expect(start!.scrollWidth).toBeGreaterThan(start!.clientWidth);
  expect(start!.clientWidth).toBeGreaterThan(0);
  const right = () => kept!.getBoundingClientRect().right;
  expect(right()).toBeLessThanOrEqual(line.getBoundingClientRect().right + 0.5);
  expect(kept!.getClientRects()).toHaveLength(1);
  expect(kept!.scrollWidth).toBeLessThanOrEqual(kept!.clientWidth);

  host.style.inlineSize = "320px";
  expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
  expect(start!.getClientRects().length).toBeGreaterThan(1);

  host.style.inlineSize = "390px";
  (element as WtTopBar).subtitle = `T4${end}`;
  await (element as WtTopBar).updateComplete;
  const middle = ({ left, right }: DOMRect) => (left + right) / 2;
  const range = document.createRange();
  range.selectNodeContents(line);
  expect(middle(range.getBoundingClientRect())).toBeCloseTo(
    middle(element.shadowRoot!.querySelector("h2")!.getBoundingClientRect()),
    0,
  );
  const { width } = range.getBoundingClientRect();
  (element as WtTopBar).subtitleEnd = "";
  await (element as WtTopBar).updateComplete;
  range.selectNodeContents(line);
  expect(width).toBeCloseTo(range.getBoundingClientRect().width, 0);
});

test("a subtitle's end too long for the bar keeps its start and is cut with an ellipsis", async () => {
  const end = " · Yesterday 09:15 · Bartholomew Featherstonehaugh-Cholmondeley of Marchbanks";
  const element = await mountThemed(
    `<wt-top-bar heading="A/1042" back-label="Bills" subtitle="Terrace${end}" subtitle-end="${end}"></wt-top-bar>`,
    "light",
  );
  host.style.inlineSize = "390px";
  const line = element.shadowRoot!.querySelector<HTMLElement>(".subtitle")!;
  const kept = line.lastElementChild as HTMLElement;
  const box = line.getBoundingClientRect();
  expect(kept.getBoundingClientRect().left).toBeGreaterThanOrEqual(box.left - 0.5);
  expect(kept.getBoundingClientRect().right).toBeLessThanOrEqual(box.right + 0.5);
  expect(kept.scrollWidth).toBeGreaterThan(kept.clientWidth);
  expect(getComputedStyle(kept).textOverflow).toBe("ellipsis");

  host.style.inlineSize = "320px";
  expect(line.scrollWidth).toBeLessThanOrEqual(line.clientWidth);
  expect(kept.getClientRects().length).toBeGreaterThan(1);
});

test("keeps the whole subtitle when the end given is not its end", async () => {
  const element = await mountThemed(
    `<wt-top-bar heading="A/1042" subtitle="Today" subtitle-end="Tomorrow"></wt-top-bar>`,
    "light",
  );
  expect(element.shadowRoot!.querySelector(".subtitle")!.textContent).toBe("Today");
});

test("a Back label wrapped onto several lines starts each line beside the chevron", async () => {
  await page.viewport(390, 844);
  const wrap = document.createElement("style");
  wrap.textContent = "wt-top-bar::part(back-label) { white-space: normal; }";
  document.head.append(wrap);
  try {
    const element = await mountThemed(
      `<wt-top-bar heading="Cash" subtitle="Lucy" back-label="Back to the counter screen"></wt-top-bar>`,
      "light",
    );
    const label = element.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
    const range = document.createRange();
    range.selectNodeContents(label);
    const lines = [...range.getClientRects()];
    expect(lines.length).toBeGreaterThan(1);
    const chevron = element.shadowRoot!.querySelector("wt-icon")!.getBoundingClientRect();
    for (const line of lines) {
      expect(line.left - chevron.right).toBeGreaterThanOrEqual(0);
      expect(line.left - chevron.right).toBeLessThan(6);
    }
  } finally {
    wrap.remove();
  }
});

test("focusHeading puts focus on the heading without making it a Tab stop", async () => {
  const element = await mountThemed(
    `<wt-top-bar heading="Pay" back-label="Bill"></wt-top-bar>`,
    "light",
  );
  const bar = element as WtTopBar;
  const heading = bar.shadowRoot!.querySelector("h2")!;
  bar.focusHeading();
  expect(bar.shadowRoot!.activeElement).toBe(heading);
  bar.shadowRoot!.querySelector<HTMLElement>("wt-button")!.focus();
  expect(heading.hasAttribute("tabindex")).toBe(false);
});

describe("a wrapping heading in the phone font", () => {
  let phoneFont: FontFace;
  beforeAll(async () => {
    phoneFont = await loadPhoneFont();
  });
  afterAll(() => {
    document.fonts.delete(phoneFont);
  });

  test.each([
    [390, 125],
    [390, 130],
    [390, 200],
    [412, 130],
    [430, 125],
  ])("large titles fit between Back and actions at %i px, %i percent", async (width, scale) => {
    const bar = (await mountThemed(
      `<wt-top-bar single-line back-label="Back" heading="Pay">
        <wt-icon-button slot="action" icon="check" label="Equipment"></wt-icon-button>
      </wt-top-bar>`,
      "light",
    )) as WtTopBar;
    host.style.inlineSize = width + "px";
    bar.style.setProperty("--wt-font-family", PHONE_FONT);
    if (scale === 200) {
      const root = document.documentElement.style;
      const previous = root.fontSize;
      onTestFinished(() => {
        root.fontSize = previous;
      });
      root.fontSize = "32px";
    } else {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        themeSheet(deriveTheme({ ...WAITRON_CHOICES, textScale: scale === 125 ? 125 : 130 })),
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      onTestFinished(() => {
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((item) => item !== sheet);
      });
    }
    const back = bar.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
    if (scale !== 200) expect(getComputedStyle(back).fontSize).toBe("18px");
    const action = bar.querySelector("[slot=action]")!;
    const positions = () =>
      [back, action].map((el) => {
        const { x, y } = el.getBoundingClientRect();
        return [x, y];
      });
    const before = positions();
    bar.singleLine = false;
    bar.heading = "Enter the amount of cash in the drawer";
    bar.subtitle = "The drawer at the far end of the bar";
    await bar.updateComplete;
    for (const part of bar.shadowRoot!.querySelectorAll(".title, .subtitle")) {
      expect(part.scrollWidth).toBe(part.clientWidth);
      const range = document.createRange();
      range.selectNodeContents(part.querySelector("slot") ?? part);
      for (const line of range.getClientRects()) {
        expect(line.left).toBeGreaterThan(back.getBoundingClientRect().right);
        expect(line.right).toBeLessThan(action.getBoundingClientRect().left);
        expect(line.bottom).toBeLessThanOrEqual(bar.getBoundingClientRect().bottom + 1);
      }
    }
    expect(back.scrollWidth).toBe(back.clientWidth);
    expect(positions()).toEqual(before);
    bar.singleLine = true;
    bar.innerHTML =
      '<span slot="title">An unusually long name for a table by the front door</span>';
    await bar.updateComplete;
    const title = bar.shadowRoot!.querySelector(".title")!;
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
  });

  test.each([
    ["Mark the bill unpaid"],
    ["Mark the bill unpaid and leave the table free for the next booking"],
  ])("leaves the whole Back label readable: %s", async (heading) => {
    const element = await mountThemed(
      `<wt-top-bar wrap-heading heading="${heading}" back-label="Table 123"></wt-top-bar>`,
      "light",
    );
    element.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.inlineSize = "390px";
    const back = element.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
    const title = element.shadowRoot!.querySelector("h2")!;
    expect(getComputedStyle(back).fontFamily).toBe(PHONE_FONT);
    expect(getComputedStyle(title).fontFamily).toBe(PHONE_FONT);
    expect(back.scrollWidth).toBeLessThanOrEqual(back.clientWidth);
    expect(back.getBoundingClientRect().right).toBeLessThanOrEqual(
      title.getBoundingClientRect().left,
    );
  });

  test.each([
    [false, "cuts it"],
    [true, "with keep-back, wraps the short title instead, still centred, and leaves it whole"],
  ])(
    "beside a short title, a one-word Back label wider than its usual room: %s %s",
    async (keep) => {
      const element = await mountThemed(
        `<wt-top-bar wrap-heading ${keep ? "keep-back" : ""} heading="Extra paid on top" subtitle="Refund · A/1042" back-label="Adjustments"></wt-top-bar>`,
        "light",
      );
      element.style.setProperty("--wt-font-family", PHONE_FONT);
      host.style.inlineSize = "390px";
      await (element as WtTopBar).updateComplete;
      const back = element.shadowRoot!.querySelector<HTMLElement>(".back-label")!;
      const title = element.shadowRoot!.querySelector<HTMLElement>(".title")!;
      expect(back.scrollWidth > back.clientWidth).toBe(!keep);
      const range = document.createRange();
      range.selectNodeContents(title);
      const lines = new Set([...range.getClientRects()].map((line) => Math.round(line.top)));
      expect(lines.size).toBe(keep ? 2 : 1);
      const bar = element.getBoundingClientRect();
      const box = title.getBoundingClientRect();
      expect(Math.abs(box.left - bar.left - (bar.right - box.right))).toBeLessThan(1);
      expect(back.getBoundingClientRect().right).toBeLessThanOrEqual(box.left);
      expect(element.shadowRoot!.querySelectorAll("wt-button:not([inert] *)")).toHaveLength(1);
    },
  );

  test("keeps a one-line title over its subtitle in a 56 px bar", async () => {
    const element = await mountThemed(
      `<wt-top-bar wrap-heading heading="Cancel the bill" subtitle="Table 4" back-label="Bill 1"></wt-top-bar>`,
      "light",
    );
    element.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.inlineSize = "390px";
    const title = element.shadowRoot!.querySelector<HTMLElement>(".title")!;
    expect(getComputedStyle(title).fontFamily).toBe(PHONE_FONT);
    const range = document.createRange();
    range.selectNodeContents(title);
    expect(new Set([...range.getClientRects()].map((line) => Math.round(line.top))).size).toBe(1);
    expect(element.shadowRoot!.querySelector("header")!.getBoundingClientRect().height).toBe(56);
  });

  test("balances a two-line title, keeping a table's name with its number", async () => {
    const element = await mountThemed(
      `<wt-top-bar wrap-heading heading="Seat at Courtyard 4" subtitle="2 people" back-label="Tables"></wt-top-bar>`,
      "light",
    );
    element.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.inlineSize = "390px";
    const title = element.shadowRoot!.querySelector<HTMLElement>(".title")!;
    expect(getComputedStyle(title).fontFamily).toBe(PHONE_FONT);
    const text = document.createTreeWalker(title, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    const lineOf = (offset: number) => {
      range.setStart(text, offset);
      range.setEnd(text, offset + 1);
      return Math.round(range.getBoundingClientRect().top);
    };
    const content = text.textContent!;
    const tops = new Set(
      [...content].flatMap((character, offset) => (character === " " ? [] : [lineOf(offset)])),
    );
    expect(tops.size).toBe(2);
    const courtyard = content.indexOf("Courtyard");
    expect(lineOf(courtyard)).toBe(lineOf(content.indexOf("4")));
    expect(lineOf(courtyard)).toBeGreaterThan(lineOf(0));
  });

  test("keeps a two-line title over its subtitle a space clear of the bar's top and bottom", async () => {
    const element = await mountThemed(
      `<wt-top-bar wrap-heading heading="Refund in progress" subtitle="A/1042" back-label="A/1042"></wt-top-bar>`,
      "light",
    );
    element.style.setProperty("--wt-font-family", PHONE_FONT);
    host.style.inlineSize = "390px";
    const header = element.shadowRoot!.querySelector("header")!;
    const title = element.shadowRoot!.querySelector<HTMLElement>(".title")!;
    const subtitle = element.shadowRoot!.querySelector<HTMLElement>(".subtitle")!;
    expect(getComputedStyle(title).fontFamily).toBe(PHONE_FONT);
    const linesOf = (text: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(text);
      return [...range.getClientRects()];
    };
    const titleLines = linesOf(title);
    expect(new Set(titleLines.map((line) => Math.round(line.top))).size).toBe(2);
    const space = parseFloat(getComputedStyle(element).getPropertyValue("--wt-space-1"));
    expect(space).toBeGreaterThan(0);
    const bar = header.getBoundingClientRect();
    const top = Math.min(...titleLines.map((line) => line.top));
    const bottom = Math.max(...linesOf(subtitle).map((line) => line.bottom));
    expect(top - bar.top).toBeGreaterThanOrEqual(space);
    const border = parseFloat(getComputedStyle(header).borderBlockEndWidth);
    expect(bar.bottom - border - bottom).toBeGreaterThanOrEqual(space);
  });
});
