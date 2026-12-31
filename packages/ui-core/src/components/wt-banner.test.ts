import { afterEach, describe, expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, host, loadPhoneFont, mount, PHONE_FONT } from "../test-helpers.js";
import type { WtBanner } from "./wt-banner.js";
import "./wt-banner.js";

afterEach(cleanup);

const action = (el: WtBanner) => el.shadowRoot!.querySelector("wt-button");
const button = (el: WtBanner) => action(el)?.shadowRoot!.querySelector("button") ?? null;
const message = (el: WtBanner) => el.shadowRoot!.querySelector(".message")!.textContent;
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const shown = async (el: WtBanner) => {
  await nextFrame();
  await nextFrame();
  await el.updateComplete;
};

test("the warning strip highlights the check with the warning colours and icon", async () => {
  const el = (await mount(
    '<wt-banner tone="warning" message="Check before sending."></wt-banner>',
  )) as WtBanner;
  el.style.setProperty("--wt-color-warning", "rgb(140, 80, 0)");
  el.style.setProperty("--wt-color-notice-warning-tint", "rgb(255, 240, 200)");
  await shown(el);
  const style = getComputedStyle(el);
  expect(style.backgroundColor).toBe("rgb(255, 240, 200)");
  expect(style.color).toBe("rgb(140, 80, 0)");
  expect(style.fontSize).toBe("15px");
  expect(style.fontWeight).toBe("600");
  expect(style.borderInlineStartWidth).toBe("0px");
  expect(icon(el)?.querySelector("path")?.getAttribute("d")).toContain("M12 3 2 21h20L12 3Z");
  expect(message(el)).toBe("Check before sending.");
});

test("the neutral strip has room for a large message without an accent stripe", async () => {
  const el = (await mount(
    '<wt-banner tone="neutral" message="Switching to Pass…"></wt-banner>',
  )) as WtBanner;
  await shown(el);
  expect(getComputedStyle(el).borderInlineStartWidth).toBe("0px");
  expect(getComputedStyle(el).borderBlockEndWidth).toBe("0px");
  expect(el.offsetHeight).toBe(52);
  const bar = el.shadowRoot!.querySelector(".bar")!;
  expect(getComputedStyle(bar).paddingInline).toBe("18px");
  el.style.setProperty("--wt-banner-strip-height", "64px");
  el.style.setProperty("--wt-banner-strip-inset", "24px");
  expect(el.offsetHeight).toBe(64);
  expect(getComputedStyle(bar).paddingInline).toBe("24px");
  expect(getComputedStyle(el.shadowRoot!.querySelector(".message")!).fontSize).toBe("18px");
});

test("shows its message and its action, and is announced politely", async () => {
  const el = (await mount(
    '<wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>',
  )) as WtBanner;
  expect(el.getAttribute("role")).toBe("status");
  await shown(el);
  expect(message(el)).toBe("Waitron was updated.");
  expect(action(el)!.getAttribute("variant")).toBe("primary");
  expect(action(el)!.textContent!.trim()).toBe("Reload");
});

test("shows a slotted icon and formatted message with a link-style action", async () => {
  const el = (await mount(
    '<wt-banner action-label="Show only these" action-variant="link"><span slot="icon" aria-hidden="true">!</span><strong slot="message">Two printers need attention.</strong></wt-banner>',
  )) as WtBanner;
  await shown(el);
  expect(el.querySelector('[slot="icon"]')!.assignedSlot?.name).toBe("icon");
  expect(el.querySelector('[slot="message"]')!.assignedSlot?.name).toBe("message");
  expect(action(el)!.getAttribute("variant")).toBe("link");
});

test.each([
  ["strip", '<wt-banner message="Waitron was updated."></wt-banner>'],
  [
    "panel",
    '<wt-banner variant="panel" danger-icon="no-wifi" message="Waitron was updated."></wt-banner>',
  ],
])(
  "the %s draws its live region empty for a whole frame before putting the message in",
  async (_variant, markup) => {
    const el = (await mount(markup)) as WtBanner;
    expect(message(el)).toBe("");
    await nextFrame();
    await el.updateComplete;
    expect(message(el)).toBe("");
    await nextFrame();
    await el.updateComplete;
    expect(message(el)).toBe("Waitron was updated.");
  },
);

test("empties its live region again when it is moved, and refills it two frames later", async () => {
  const el = (await mount('<wt-banner message="Waitron was updated."></wt-banner>')) as WtBanner;
  const move = async () => {
    el.remove();
    host.append(el);
    await el.updateComplete;
  };
  await shown(el);
  await move();
  expect(message(el)).toBe("");
  await nextFrame();
  await move();
  await nextFrame();
  await el.updateComplete;
  expect(message(el)).toBe("");
  await shown(el);
  expect(message(el)).toBe("Waitron was updated.");
});

test("a new message replaces the shown one", async () => {
  const el = (await mount('<wt-banner message="Waitron was updated."></wt-banner>')) as WtBanner;
  await shown(el);
  el.message = "Something else.";
  await el.updateComplete;
  expect(message(el)).toBe("Something else.");
});

test("keeps a role it was given", async () => {
  const el = (await mount('<wt-banner role="alert" message="x"></wt-banner>')) as WtBanner;
  expect(el.getAttribute("role")).toBe("alert");
});

test("draws no button without an action label", async () => {
  const el = (await mount('<wt-banner message="Waitron was updated."></wt-banner>')) as WtBanner;
  expect(action(el)).toBeNull();
  expect(el.shadowRoot!.querySelector("button")).toBeNull();
});

test("a disabled action stays visible without sending an action", async () => {
  const el = (await mount(
    '<wt-banner action-label="Update now" action-disabled></wt-banner>',
  )) as WtBanner;
  const pressed = vi.fn();
  el.addEventListener("wt-banner-action", pressed);
  expect(button(el)).toBeVisible();
  button(el)!.click();
  expect(pressed).not.toHaveBeenCalled();
  expect(button(el)!.disabled).toBe(true);
});

test("a loading action keeps focus and ignores another press", async () => {
  const el = (await mount('<wt-banner action-label="Update now"></wt-banner>')) as WtBanner;
  const pressed = vi.fn();
  el.addEventListener("wt-banner-action", pressed);
  button(el)!.focus();
  el.setAttribute("action-loading", "");
  await el.updateComplete;
  await action(el)!.updateComplete;
  expect(button(el)!.matches(":focus")).toBe(true);
  expect(button(el)!.getAttribute("aria-busy")).toBe("true");
  button(el)!.click();
  expect(pressed).not.toHaveBeenCalled();
});

test("pressing the action sends one wt-banner-action and stops the click", async () => {
  const el = (await mount(
    '<wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>',
  )) as WtBanner;
  const seen: Event[] = [];
  const record = (event: Event) => seen.push(event);
  for (const type of ["click", "wt-banner-action"]) document.addEventListener(type, record);
  try {
    await userEvent.click(button(el)!);
  } finally {
    for (const type of ["click", "wt-banner-action"]) document.removeEventListener(type, record);
  }
  expect(seen.map((event) => event.type)).toEqual(["wt-banner-action"]);
  const action = seen[0] as CustomEvent;
  expect(action.bubbles).toBe(true);
  expect(action.composed).toBe(true);
  expect(action.detail).toEqual({});
});

test.each(["{Enter}", " "])("the keyboard presses the action too (%s)", async (key) => {
  const el = (await mount(
    '<wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>',
  )) as WtBanner;
  const pressed = vi.fn();
  el.addEventListener("wt-banner-action", pressed);
  button(el)!.focus();
  await userEvent.keyboard(key);
  expect(pressed).toHaveBeenCalledOnce();
});

test("paints the strip and its action from tokens", async () => {
  const el = (await mount(
    '<wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>',
  )) as WtBanner;
  host.style.setProperty("--wt-color-surface-raised", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-border", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-primary", "rgb(10, 11, 12)");
  host.style.setProperty("--wt-color-on-primary", "rgb(13, 14, 15)");
  host.style.setProperty("--wt-tap-min", "51px");
  const strip = getComputedStyle(el);
  expect(strip.backgroundColor).toBe("rgb(1, 2, 3)");
  expect(strip.color).toBe("rgb(4, 5, 6)");
  expect(strip.borderBottomColor).toBe("rgb(7, 8, 9)");
  expect(strip.borderLeftColor).toBe("rgb(10, 11, 12)");
  const painted = getComputedStyle(button(el)!);
  expect(painted.backgroundColor).toBe("rgb(10, 11, 12)");
  expect(painted.color).toBe("rgb(13, 14, 15)");
  expect(painted.minHeight).toBe("51px");
});

test("the error tone paints its edge and bottom border from the danger token, words unchanged", async () => {
  const el = (await mount(
    '<wt-banner tone="error" message="Disk full." action-label="Open Box status"></wt-banner>',
  )) as WtBanner;
  host.style.setProperty("--wt-color-text", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-border", "rgb(7, 8, 9)");
  host.style.setProperty("--wt-color-primary", "rgb(10, 11, 12)");
  host.style.setProperty("--wt-color-danger", "rgb(21, 22, 23)");
  const strip = getComputedStyle(el);
  expect(strip.borderLeftColor).toBe("rgb(21, 22, 23)");
  expect(strip.borderBottomColor).toBe("rgb(21, 22, 23)");
  expect(strip.color).toBe("rgb(4, 5, 6)");
});

test("tone defaults to info and reflects to its attribute", async () => {
  const el = (await mount('<wt-banner message="Waitron was updated."></wt-banner>')) as WtBanner;
  expect(el.tone).toBe("info");
  el.tone = "error";
  await el.updateComplete;
  expect(el.getAttribute("tone")).toBe("error");
});

const panelMarkup =
  '<wt-banner variant="panel" tone="error" danger-icon="no-wifi" message="Can\'t reach the box." action-label="Try again" action-variant="secondary"></wt-banner>';
const bar = (el: WtBanner) => el.shadowRoot!.querySelector<HTMLElement>(".bar")!;
const icon = (el: WtBanner) => el.shadowRoot!.querySelector<SVGElement>("svg[data-danger-icon]");

const refusalMarkup =
  '<wt-banner variant="floating-dismissible" tone="error" close-label="Close" message="The device could not be updated."></wt-banner>';

test("the floating refusal covers the top of the list without moving its rows", async () => {
  const el = (await mount(`${refusalMarkup}<p>First row</p>`)) as WtBanner;
  host.style.cssText = "position: relative; width: 390px";
  const row = el.nextElementSibling!;
  const rowTop = row.getBoundingClientRect().top;
  await shown(el);
  const panel = getComputedStyle(bar(el));
  expect(panel.borderTopWidth).toBe("1px");
  expect(panel.borderTopLeftRadius).toBe("16px");
  expect(icon(el)?.querySelector("path")?.getAttribute("d")).toContain("M12 3 2 21h20L12 3Z");
  expect(el.getBoundingClientRect().top).toBe(host.getBoundingClientRect().top);
  expect(el.getBoundingClientRect().bottom).toBeGreaterThan(row.getBoundingClientRect().top);
  const close = el.shadowRoot!.querySelector("wt-icon-button")!.getBoundingClientRect();
  const panelBox = bar(el).getBoundingClientRect();
  const words = el.shadowRoot!.querySelector(".message")!.getBoundingClientRect();
  expect(panelBox.right - close.right).toBeLessThan(24);
  expect(words.width).toBeGreaterThan(240);
  el.remove();
  expect(row.getBoundingClientRect().top).toBe(rowTop);
});

test("the floating refusal announces the failure and its Close button emits wt-close", async () => {
  const el = (await mount(refusalMarkup)) as WtBanner;
  host.style.position = "relative";
  await shown(el);
  expect(el.getAttribute("role")).toBe("alert");
  expect(message(el)).toBe("The device could not be updated.");
  const close = el.shadowRoot!.querySelector("wt-icon-button")!;
  await close.updateComplete;
  const control = close.shadowRoot!.querySelector("button")!;
  expect(control.getAttribute("aria-label")).toBe("Close");
  expect(control.getBoundingClientRect().height).toBe(44);
  expect(control.getBoundingClientRect().width).toBe(44);
  const closeIcon = control.querySelector("wt-icon")!;
  await closeIcon.updateComplete;
  const drawing = closeIcon.shadowRoot!.querySelector("svg")!;
  expect(drawing.getBoundingClientRect().width).toBe(16);
  expect(drawing.getBoundingClientRect().height).toBe(16);
  expect(drawing.getBBox().width).toBe(12);
  const closed = vi.fn();
  host.addEventListener("wt-close", closed);
  control.focus();
  await userEvent.keyboard("{Enter}");
  expect(closed).toHaveBeenCalledOnce();
  expect(closed.mock.calls[0]![0]).toMatchObject({ composed: true, detail: {} });
});

describe.each(["light", "dark"])("floating colours in %s", (theme) => {
  test.each(["info", "neutral", "warning"])("matches the %s strip", async (tone) => {
    const strip = (await mount(`<wt-banner tone="${tone}"></wt-banner>`)) as WtBanner;
    host.setAttribute("data-theme", theme);
    const el = (await mount(
      `<wt-banner variant="floating-dismissible" tone="${tone}" message="Notice"></wt-banner>`,
    )) as WtBanner;
    host.setAttribute("data-theme", theme);
    const plain = getComputedStyle(strip);
    const panel = getComputedStyle(bar(el));
    expect(panel.backgroundColor).toBe(plain.backgroundColor);
    expect(panel.color).toBe(plain.color);
    expect.soft(panel.borderInlineStartColor).toBe(panel.borderTopColor);
    if (tone === "warning") expect(getComputedStyle(icon(el)!).color).toBe(plain.color);
    else expect(icon(el)).toBeNull();
    const outline = panel.borderTopColor;
    el.tone = "error";
    await el.updateComplete;
    expect(panel.borderTopColor).not.toBe(outline);
    el.style.setProperty("--wt-color-danger", "rgb(170, 15, 30)");
    expect(getComputedStyle(icon(el)!).color).toBe("rgb(170, 15, 30)");
  });
});

const wrappedRefusal = async () => {
  const el = (await mount(refusalMarkup)) as WtBanner;
  el.message = "This category and its subcategories cannot be chosen as its parent category.";
  host.style.cssText += "position: relative; width: 240px";
  await shown(el);
  const words = el.shadowRoot!.querySelector<HTMLElement>(".message")!;
  return { el, words };
};

test.each([
  ["light", "rgb(245, 229, 228)"],
  ["dark", "rgb(89, 34, 34)"],
])("the floating refusal's fill reads red in %s", async (theme, fill) => {
  const el = (await mount(refusalMarkup)) as WtBanner;
  host.setAttribute("data-theme", theme);
  expect(getComputedStyle(bar(el)).backgroundColor).toBe(fill);
});

test.each(["light", "dark"])(
  "a wrapped floating refusal keeps 4 px between its words and its edge in %s",
  async (theme) => {
    const { el, words } = await wrappedRefusal();
    host.setAttribute("data-theme", theme);
    const panel = bar(el).getBoundingClientRect();
    const text = words.getBoundingClientRect();
    expect(text.height).toBeGreaterThan(44);
    expect(text.top - panel.top - 1).toBeCloseTo(4, 1);
    expect(panel.bottom - text.bottom - 1).toBeCloseTo(4, 1);
    expect(getComputedStyle(words).textWrapStyle).toBe("pretty");
  },
);

test("a one-line floating refusal is only as tall as its Close button and border", async () => {
  const el = (await mount(refusalMarkup)) as WtBanner;
  host.style.cssText += "position: relative; width: 600px";
  await shown(el);
  expect(bar(el).getBoundingClientRect().height).toBe(46);
});

test.each([390, 1440])("the floating refusal's ✕ ends at the box's end (%i px)", async (width) => {
  const el = (await mount(refusalMarkup)) as WtBanner;
  host.style.cssText += `position: relative; width: ${width}px`;
  await shown(el);
  const close = el.shadowRoot!.querySelector("wt-icon-button")!;
  await close.updateComplete;
  const target = close.shadowRoot!.querySelector("button")!.getBoundingClientRect();
  const box = bar(el).getBoundingClientRect();
  expect([target.width, target.height]).toEqual([44, 44]);
  expect([box.right - target.right, target.top - box.top, box.bottom - target.bottom]).toEqual([
    1, 1, 1,
  ]);
});

test("a floating refusal without a ✕ keeps its words 14 px from the box's end", async () => {
  const { el, words } = await wrappedRefusal();
  el.closeLabel = "";
  await el.updateComplete;
  expect(
    bar(el).getBoundingClientRect().right - words.getBoundingClientRect().right - 1,
  ).toBeCloseTo(14);
});

test("a floating refusal's two lines of 16 px words stand 21.6 px apart in a box about 54 px high", async () => {
  const { el, words } = await wrappedRefusal();
  host.style.width = "440px";
  host.style.setProperty("--wt-floating-refusal-font-size", "16px");
  const range = document.createRange();
  range.selectNodeContents(words.querySelector("slot")!);
  const lines = range.getClientRects();
  expect(lines).toHaveLength(2);
  expect(lines[1]!.top - lines[0]!.top).toBeCloseTo(21.6, 1);
  expect(Math.round(bar(el).getBoundingClientRect().height)).toBe(54);
});

test("the floating refusal's words are 14 px unless the app sets their size", async () => {
  const { words } = await wrappedRefusal();
  expect(getComputedStyle(words).fontSize).toBe("14px");
  host.style.setProperty("--wt-floating-refusal-font-size", "16px");
  expect(getComputedStyle(words).fontSize).toBe("16px");
});

const middle = (box: DOMRect) => box.top + box.height / 2;

/** A refusal at `size` px words whose slotted message is `message`, and where its pieces are. */
async function refusalHolding(size: string, attribute: string, message: string) {
  const el = (await mount(
    `<wt-banner variant="floating-dismissible" tone="error" close-label="Close" ${attribute}><span slot="message">${message}</span></wt-banner>`,
  )) as WtBanner;
  host.style.cssText += "position: relative; width: 360px";
  host.style.setProperty("--wt-floating-refusal-font-size", size);
  await shown(el);
  const close = el.shadowRoot!.querySelector("wt-icon-button")!;
  await close.updateComplete;
  const slotted = el.querySelector("[slot=message]")!;
  const range = document.createRange();
  range.selectNodeContents(
    slotted.firstElementChild?.localName === "span" ? slotted.firstElementChild : slotted,
  );
  return {
    box: bar(el).getBoundingClientRect(),
    sign: icon(el)!.getBoundingClientRect(),
    close: close.shadowRoot!.querySelector("button")!.getBoundingClientRect(),
    firstLine: range.getClientRects()[0]!,
    words: el.shadowRoot!.querySelector(".message")!.getBoundingClientRect(),
    last: (slotted.lastElementChild ?? slotted).getBoundingClientRect(),
  };
}

/** Takes the banner's `@supports (anchor-scope)` rules away until the test ends, as in a browser
 * without anchor-scope. */
function withoutAnchorScope(): void {
  const sheets = (customElements.get("wt-banner") as unknown as typeof WtBanner).elementStyles.map(
    (style) => (style instanceof CSSStyleSheet ? style : style.styleSheet!),
  );
  const named = () =>
    sheets.some((sheet) =>
      [...sheet.cssRules].some((rule) => rule.cssText.includes("anchor-scope")),
    );
  expect(named()).toBe(true);
  for (const sheet of sheets) {
    const taken: [number, string][] = [];
    for (let at = sheet.cssRules.length - 1; at >= 0; at--) {
      const rule = sheet.cssRules[at]!;
      if (rule instanceof CSSSupportsRule && rule.conditionText.includes("anchor-scope")) {
        taken.push([at, rule.cssText]);
        sheet.deleteRule(at);
      }
    }
    onTestFinished(() => {
      for (const [at, text] of taken.reverse()) sheet.insertRule(text, at);
    });
  }
  expect(named()).toBe(false);
}

const longSentence = "The order was not sent, and the kitchen has not seen any of its dishes yet.";

describe.each(["14px", "16px"])("what a floating refusal holds, in %s words", (size) => {
  test("a plain sentence of two lines has its sign and its ✕ at the box's middle", async () => {
    const { box, sign, close, firstLine } = await refusalHolding(size, "", longSentence);
    expect(middle(box) - middle(firstLine)).toBeGreaterThan(5);
    expect(middle(sign)).toBeCloseTo(middle(box), 1);
    expect(middle(close)).toBeCloseTo(middle(box), 1);
  });

  test("a sentence with a link has them there too, with 4 px above and below", async () => {
    const { box, sign, close, firstLine, words } = await refusalHolding(
      size,
      "",
      `${longSentence} <a href="#recovery">Open recovery</a>`,
    );
    expect(middle(box) - middle(firstLine)).toBeGreaterThan(5);
    expect(middle(sign)).toBeCloseTo(middle(box), 1);
    expect(middle(close)).toBeCloseTo(middle(box), 1);
    expect(words.top - box.top - 1).toBeCloseTo(4, 1);
    expect(box.bottom - words.bottom - 1).toBeCloseTo(4, 1);
  });

  test.each([
    ["a button", '<wt-button style="display: block">Refund</wt-button>'],
    ["a second message", '<span style="display: block">The table could not be opened.</span>'],
  ])(
    "with %s, 10 px stand above and below, and the sign and the ✕ are level with the first line",
    async (_, part) => {
      const { box, sign, close, firstLine, words, last } = await refusalHolding(
        size,
        'holds="parts"',
        `<span style="display: block">${longSentence}</span>${part}`,
      );
      expect(Math.abs(middle(sign) - middle(firstLine))).toBeLessThan(1);
      expect(middle(close)).toBeCloseTo(middle(sign), 1);
      expect(words.top - box.top - 1).toBeCloseTo(10, 1);
      expect(box.bottom - words.bottom - 1).toBeCloseTo(10, 1);
      const under = box.bottom - last.bottom - 1;
      expect(under).toBeGreaterThanOrEqual(10);
      expect(under).toBeLessThan(12);
    },
  );

  test.each([
    ["a button", '<wt-button style="display: block">Refund</wt-button>'],
    ["a second message", '<span style="display: block">The table could not be opened.</span>'],
  ])(
    "with %s and no anchor-scope, the sign and the ✕ stay level with each other, 10 px clear",
    async (_, part) => {
      withoutAnchorScope();
      const { box, sign, close, words } = await refusalHolding(
        size,
        'holds="parts"',
        `<span style="display: block">${longSentence}</span>${part}`,
      );
      expect(middle(close)).toBeCloseTo(middle(sign), 1);
      expect(middle(sign)).toBeCloseTo(middle(box), 1);
      expect(words.top - box.top - 1).toBeCloseTo(10, 1);
      expect(box.bottom - words.bottom - 1).toBeCloseTo(10, 1);
    },
  );
});

test("the panel variant draws a lifted danger-tinted panel with 10 px corners and no strip edges", async () => {
  const el = (await mount(panelMarkup)) as WtBanner;
  host.style.setProperty("--wt-color-notice-danger-tint", "rgb(31, 32, 33)");
  host.style.setProperty("--wt-color-surface-raised", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-shadow-2", "rgb(41, 42, 43) 0px 8px 24px 0px");
  await shown(el);
  const panel = getComputedStyle(bar(el));
  expect(panel.backgroundColor).toBe("rgb(31, 32, 33)");
  expect(panel.boxShadow).toBe("rgb(41, 42, 43) 0px 8px 24px 0px");
  expect(panel.borderTopLeftRadius).toBe("10px");
  expect(panel.borderBottomRightRadius).toBe("10px");
  expect([panel.paddingTop, panel.paddingInlineStart]).toEqual(["10px", "14px"]);
  const strip = getComputedStyle(el);
  expect(strip.backgroundColor).toBe("rgba(0, 0, 0, 0)");
  expect([strip.borderLeftWidth, strip.borderBottomWidth]).toEqual(["0px", "0px"]);
  expect(el.getAttribute("variant")).toBe("panel");
});

test("the panel's title is bold 15 px beside the no-WiFi icon in the danger colour", async () => {
  const el = (await mount(panelMarkup)) as WtBanner;
  host.style.setProperty("--wt-color-danger", "rgb(21, 22, 23)");
  await shown(el);
  const title = el.shadowRoot!.querySelector<HTMLElement>(".message")!;
  expect(getComputedStyle(title).fontWeight).toBe("600");
  expect(getComputedStyle(title).fontSize).toBe("15px");
  const drawn = icon(el)!;
  expect(drawn.getAttribute("aria-hidden")).toBe("true");
  expect(drawn.querySelector("path")!.getAttribute("d")).toContain("M3 3l18 18");
  expect(getComputedStyle(drawn).color).toBe("rgb(21, 22, 23)");
  expect(drawn.getBoundingClientRect().width).toBe(22);
  expect(drawn.getBoundingClientRect().right).toBeLessThan(title.getBoundingClientRect().left);
});

test("the panel's outlined action ends the title's line when it fits, 44 px tall, and still sends wt-banner-action", async () => {
  const el = (await mount(panelMarkup)) as WtBanner;
  el.style.width = "600px";
  await shown(el);
  await action(el)!.updateComplete;
  const panel = bar(el).getBoundingClientRect();
  const title = el.shadowRoot!.querySelector(".message")!.getBoundingClientRect();
  const control = button(el)!;
  const drawn = control.getBoundingClientRect();
  expect(action(el)!.getAttribute("variant")).toBe("secondary");
  expect(getComputedStyle(control).borderTopWidth).toBe("1px");
  expect(getComputedStyle(control).borderTopColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(drawn.height).toBe(44);
  expect(panel.right - drawn.right).toBeCloseTo(14, 0);
  expect(drawn.left).toBeGreaterThan(title.right);
  expect(drawn.top + drawn.height / 2).toBeCloseTo(title.top + title.height / 2, 0);
  const pressed = vi.fn();
  el.addEventListener("wt-banner-action", pressed);
  await userEvent.click(control);
  expect(pressed).toHaveBeenCalledOnce();
});

test("the panel's action goes under the title on the right, when the line is too narrow", async () => {
  const el = (await mount(panelMarkup)) as WtBanner;
  el.style.width = "180px";
  await shown(el);
  await action(el)!.updateComplete;
  const title = el.shadowRoot!.querySelector(".message")!.getBoundingClientRect();
  const drawn = button(el)!.getBoundingClientRect();
  expect(drawn.height).toBe(44);
  expect(drawn.top).toBeGreaterThanOrEqual(title.bottom);
  expect(bar(el).getBoundingClientRect().right - drawn.right).toBeCloseTo(14, 0);
});

test("a panel with no icon starts its title at the panel's inner edge", async () => {
  const el = (await mount(
    '<wt-banner variant="panel" tone="error" message="Could not load the floor."></wt-banner>',
  )) as WtBanner;
  await shown(el);
  expect(icon(el)).toBeNull();
  const title = el.shadowRoot!.querySelector(".message")!.getBoundingClientRect();
  expect(title.left - bar(el).getBoundingClientRect().left).toBe(14);
});

test("the warning icon draws the triangle, and the strip variant draws no icon", async () => {
  const el = (await mount(
    '<wt-banner variant="panel" tone="error" danger-icon="warning" message="x"></wt-banner>',
  )) as WtBanner;
  expect(icon(el)!.querySelector("path")!.getAttribute("d")).toContain("M12 3 2 21h20L12 3Z");
  el.variant = "strip";
  await el.updateComplete;
  expect(icon(el)).toBeNull();
});

test("the suggestion strip keeps both decisions reachable on a phone", async () => {
  const el = (await mount(
    '<wt-banner tone="suggestion" message="149 items to review" action-label="Review"><wt-button slot="secondary" variant="secondary">Accept all</wt-button></wt-banner>',
  )) as WtBanner;
  const font = await loadPhoneFont();
  onTestFinished(() => {
    document.fonts.delete(font);
  });
  host.style.setProperty("--wt-font-family", PHONE_FONT);
  host.style.width = "320px";
  el.style.setProperty("--wt-color-suggestion-fill", "rgb(211, 210, 209)");
  await shown(el);
  const accept = el.querySelector("wt-button")!;
  const review = button(el)!;
  const accepted = vi.fn();
  const reviewed = vi.fn();
  accept.addEventListener("click", accepted);
  el.addEventListener("wt-banner-action", reviewed);
  expect(getComputedStyle(el).backgroundColor).toBe("rgb(211, 210, 209)");
  expect(message(el)).toBe("149 items to review");
  for (const control of [accept, review]) {
    const box = control.getBoundingClientRect();
    expect(box.left).toBeGreaterThanOrEqual(el.getBoundingClientRect().left);
    expect(box.right).toBeLessThanOrEqual(el.getBoundingClientRect().right);
    await userEvent.click(control);
  }
  expect(accepted).toHaveBeenCalledOnce();
  expect(reviewed).toHaveBeenCalledOnce();
  const words = el.shadowRoot!.querySelector(".message")!.getBoundingClientRect();
  expect(accept.getBoundingClientRect().top).toBeLessThan(words.bottom);
});
