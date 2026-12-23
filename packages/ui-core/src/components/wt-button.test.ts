import { afterEach, describe, expect, test, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import "./wt-button.js";

declare module "vitest/browser" {
  interface BrowserCommands {
    emulateReducedMotion: (reducedMotion: "reduce" | "no-preference" | null) => Promise<void>;
  }
}

afterEach(cleanup);

test("renders slotted content", async () => {
  const el = await mount("<wt-button>Pay</wt-button>");
  expect(el.textContent?.trim()).toBe("Pay");
});

test("focuses and follows a real link with Enter", async () => {
  const el = await mount(
    '<wt-button href="#account" aria-current="page" aria-label="Account settings">Account</wt-button>',
  );
  const link = page.getByRole("link", { name: "Account settings" });
  await expect.element(link).toHaveAttribute("href", "#account");
  const anchor = el.shadowRoot!.querySelector("a")!;
  expect(anchor.getAttribute("part")).toBe("button");
  expect(anchor.getAttribute("aria-current")).toBe("page");
  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(anchor);
  const oldUrl = location.href;
  try {
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => location.hash).toBe("#account");
  } finally {
    history.replaceState(null, "", oldUrl);
  }
});

test("opens a link in a new tab only when requested", async () => {
  const el = await mount('<wt-button href="/menus" target="_blank">Menus</wt-button>');
  const anchor = el.shadowRoot!.querySelector("a")!;
  expect(anchor.target).toBe("_blank");
  expect(anchor.relList.contains("noopener")).toBe(true);
  el.removeAttribute("target");
  await expect.poll(() => anchor.hasAttribute("target")).toBe(false);
  expect(anchor.hasAttribute("rel")).toBe(false);
});

test("a disabled link announces its state and offers no address or click", async () => {
  const el = await mount('<wt-button href="#account" disabled>Account</wt-button>');
  const link = page.getByRole("link", { name: "Account" });
  await expect.element(link).toHaveAttribute("aria-disabled", "true");
  const anchor = el.shadowRoot!.querySelector("a")!;
  expect(anchor.hasAttribute("href")).toBe(false);
  const clicked = vi.fn();
  el.addEventListener("click", clicked);
  anchor.click();
  expect(clicked).not.toHaveBeenCalled();
});

test.each(["primary", "secondary"])("a %s link paints like its button", async (variant) => {
  const action = await mount(`<wt-button variant="${variant}">Account</wt-button>`);
  const navigation = await mount(
    `<wt-button variant="${variant}" href="#account">Account</wt-button>`,
  );
  const button = action.shadowRoot!.querySelector("button")!;
  const link = navigation.shadowRoot!.querySelector("a")!;
  expect(link).toBeInstanceOf(HTMLAnchorElement);
  const paint = (el: HTMLElement) => {
    const { backgroundColor, color, borderTopColor, textDecorationLine } = getComputedStyle(el);
    return { backgroundColor, color, borderTopColor, textDecorationLine };
  };
  host.style.setProperty("--wt-tabs-sticky-height", "48px");
  expect(getComputedStyle(link).scrollMarginBlockStart).toBe("48px");
  expect(paint(link)).toEqual(paint(button));
  await userEvent.hover(button);
  const hovered = paint(button);
  await userEvent.hover(link);
  expect(paint(link)).toEqual(hovered);
});

test("a ghost link picks up its caller's hover fill", async () => {
  const el = await mount('<wt-button variant="ghost" href="#account">Account</wt-button>');
  const link = el.shadowRoot!.querySelector("a")!;
  host.style.setProperty("--wt-action-hover", "rgb(12, 34, 56)");
  expect(getComputedStyle(link).backgroundColor).toBe("rgba(0, 0, 0, 0)");
  await userEvent.hover(link);
  expect(getComputedStyle(link).backgroundColor).toBe("rgb(12, 34, 56)");
});

test("defaults to the secondary variant", async () => {
  const el = await mount("<wt-button>x</wt-button>");
  expect(el.getAttribute("variant")).toBe("secondary");
});

test("defaults to the medium size, a centered label and the default shape", async () => {
  const el = await mount("<wt-button>x</wt-button>");
  expect(el.getAttribute("size")).toBe("md");
  expect(el.getAttribute("align")).toBe("center");
  expect(el.getAttribute("shape")).toBe("default");
});

test("centers its label by default and supports an ordinary start-aligned button", async () => {
  const el = await mount('<wt-button style="width:200px">Account settings</wt-button>');
  const button = el.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(button).justifyContent).toBe("center");

  const startEl = await mount(
    '<wt-button align="start" style="width:200px">Account settings</wt-button>',
  );
  const startButton = startEl.shadowRoot!.querySelector("button")!;
  const label = document.createRange();
  label.selectNodeContents(startEl);
  expect(label.getBoundingClientRect().left - startButton.getBoundingClientRect().left).toBeCloseTo(
    parseFloat(getComputedStyle(startButton).paddingLeft) +
      parseFloat(getComputedStyle(startButton).borderLeftWidth),
    0,
  );
});

test("meets the minimum tap target at default size on both axes", async () => {
  // A POS numpad ("1", "+", "−") is exactly the failing case: a single narrow glyph produces a
  // button whose height clears --wt-tap-min but whose width does not.
  const el = await mount("<wt-button>1</wt-button>");
  const rect = el.getBoundingClientRect();
  expect(rect.height).toBeGreaterThanOrEqual(44);
  expect(rect.width).toBeGreaterThanOrEqual(44);
});

test("does not emit click when disabled", async () => {
  const el = await mount("<wt-button disabled>x</wt-button>");
  let clicks = 0;
  el.addEventListener("click", () => clicks++);
  (el.shadowRoot!.querySelector("button") as HTMLButtonElement).click();
  expect(clicks).toBe(0);
});

test("disabled button dims via the disabled-opacity token", async () => {
  const el = await mount("<wt-button disabled>x</wt-button>");
  host.style.setProperty("--wt-opacity-disabled", "0.3");
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(inner).opacity).toBe("0.3");
});

test("emits click when enabled", async () => {
  const el = await mount("<wt-button>x</wt-button>");
  let clicks = 0;
  el.addEventListener("click", () => clicks++);
  (el.shadowRoot!.querySelector("button") as HTMLButtonElement).click();
  expect(clicks).toBe(1);
});

test("does not forward a host type attribute to the inner button (no submit-type support)", async () => {
  // The inner button must always render type="button" regardless of what a caller sets on the host.
  const el = await mount('<wt-button type="submit">x</wt-button>');
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(inner.getAttribute("type")).toBe("button");
});

test("forwards aria-label to the inner button so icon-only buttons have an accessible name", async () => {
  const el = await mount(
    '<wt-button aria-label="Close"><wt-icon name="close"></wt-icon></wt-button>',
  );
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(inner.getAttribute("aria-label")).toBe("Close");
});

test("forwards aria-haspopup and aria-expanded to the inner button, where a screen reader reads them", async () => {
  const el = await mount(
    '<wt-button aria-haspopup="menu" aria-expanded="true">Language</wt-button>',
  );
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(inner.getAttribute("aria-haspopup")).toBe("menu");
  expect(inner.getAttribute("aria-expanded")).toBe("true");
});

test("follows a change to the host's aria-expanded and aria-haspopup, and drops them when removed", async () => {
  const el = (await mount(
    '<wt-button aria-haspopup="menu" aria-expanded="true">Language</wt-button>',
  )) as HTMLElement & { updateComplete: Promise<unknown> };
  const inner = el.shadowRoot!.querySelector("button")!;

  el.setAttribute("aria-expanded", "false");
  el.setAttribute("aria-haspopup", "listbox");
  await el.updateComplete;
  expect(inner.getAttribute("aria-expanded")).toBe("false");
  expect(inner.getAttribute("aria-haspopup")).toBe("listbox");

  el.removeAttribute("aria-expanded");
  el.removeAttribute("aria-haspopup");
  await el.updateComplete;
  expect(inner.hasAttribute("aria-expanded")).toBe(false);
  expect(inner.hasAttribute("aria-haspopup")).toBe(false);
});

test("puts no aria-haspopup or aria-expanded on the inner button when the host has none", async () => {
  const el = await mount("<wt-button>x</wt-button>");
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(inner.hasAttribute("aria-haspopup")).toBe(false);
  expect(inner.hasAttribute("aria-expanded")).toBe(false);
});

test("forwards aria-invalid to the inner button, keeps it on the host, and follows its changes", async () => {
  const el = (await mount('<wt-button aria-invalid="true">Choose</wt-button>')) as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(inner.getAttribute("aria-invalid")).toBe("true");
  expect(el.getAttribute("aria-invalid")).toBe("true");

  el.setAttribute("aria-invalid", "false");
  await el.updateComplete;
  expect(inner.getAttribute("aria-invalid")).toBe("false");

  el.removeAttribute("aria-invalid");
  await el.updateComplete;
  expect(inner.hasAttribute("aria-invalid")).toBe(false);
});

test("puts no aria-invalid on the inner button when the host has none", async () => {
  const el = await mount("<wt-button>x</wt-button>");
  expect(el.shadowRoot!.querySelector("button")!.hasAttribute("aria-invalid")).toBe(false);
});

test("focusing the host delegates focus to the inner button", async () => {
  const el = await mount("<wt-button>x</wt-button>");
  el.focus();
  expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector("button"));
});

test("primary variant paints from the primary token", async () => {
  const el = await mount('<wt-button variant="primary">x</wt-button>');
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(inner).backgroundColor).toBe("rgb(1, 2, 3)");
});

test("exposes its inner button as a CSS part, so a consumer can layer its own hover accent", async () => {
  const el = await mount(
    `<wt-button class="accent">x</wt-button><style>wt-button.accent::part(button):hover { color: rgb(9, 9, 9); }</style>`,
  );
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(getComputedStyle(inner).color).not.toBe("rgb(9, 9, 9)");
  await userEvent.hover(inner);
  expect(getComputedStyle(inner).color).toBe("rgb(9, 9, 9)");
});

test.each(["secondary", "ghost"] as const)(
  "%s hover keeps text opaque and paints the border from the primary-text token",
  async (variant) => {
    const el = await mount(`<wt-button variant="${variant}">x</wt-button>`);
    host.style.setProperty("--wt-color-primary-text", "rgb(9, 19, 29)");
    const inner = el.shadowRoot!.querySelector("button")!;
    const restingBorder = getComputedStyle(inner).borderTopColor;
    await userEvent.hover(inner);
    expect(inner.matches(":hover")).toBe(true);
    expect(getComputedStyle(inner).opacity).toBe("1");
    expect(getComputedStyle(inner).borderTopColor).toBe("rgb(9, 19, 29)");
    await userEvent.unhover(inner);
    expect(getComputedStyle(inner).opacity).toBe("1");
    expect(getComputedStyle(inner).borderTopColor).toBe(restingBorder);
  },
);

test.each(["secondary", "ghost"] as const)(
  "%s stays unchanged on hover while disabled",
  async (variant) => {
    const el = await mount(`<wt-button variant="${variant}" disabled>x</wt-button>`);
    host.style.setProperty("--wt-opacity-hover", "0.6");
    const inner = el.shadowRoot!.querySelector("button")!;
    const border = getComputedStyle(inner).borderTopColor;
    const opacity = getComputedStyle(inner).opacity;
    await userEvent.hover(inner);
    expect(inner.matches(":hover")).toBe(true);
    expect(getComputedStyle(inner).borderTopColor).toBe(border);
    expect(getComputedStyle(inner).opacity).toBe(opacity);
    expect(getComputedStyle(inner).opacity).not.toBe("0.6");
  },
);

test("loading marks the button unavailable and busy and shows a spinner", async () => {
  const el = await mount("<wt-button loading>Scan</wt-button>");
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(inner.getAttribute("aria-disabled")).toBe("true");
  expect(inner.disabled).toBe(false);
  expect(inner.getAttribute("aria-busy")).toBe("true");
  expect(el.shadowRoot!.querySelector("wt-spinner")).toBeTruthy();
  expect(el.getAttribute("loading")).not.toBeNull();
});

test("the loading spinner is decorative — the button's aria-busy and label carry the state", async () => {
  const el = await mount("<wt-button loading>Searching…</wt-button>");
  const spinner = el.shadowRoot!.querySelector("wt-spinner")!;
  await (spinner as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete;
  expect(spinner.hasAttribute("decorative")).toBe(true);
  expect(spinner.shadowRoot!.querySelector("[role]")).toBeNull();
});

test("does not emit click while loading", async () => {
  const el = await mount("<wt-button loading>Scan</wt-button>");
  let clicks = 0;
  el.addEventListener("click", () => clicks++);
  (el.shadowRoot!.querySelector("button") as HTMLButtonElement).click();
  expect(clicks).toBe(0);
});

test("shows no spinner and is not busy when not loading", async () => {
  const el = await mount("<wt-button>Scan</wt-button>");
  const inner = el.shadowRoot!.querySelector("button")!;
  expect(inner.getAttribute("aria-busy")).toBeNull();
  expect(el.shadowRoot!.querySelector("wt-spinner")).toBeNull();
});

test("round shape is circular and keeps the minimum tap target", async () => {
  const el = await mount(
    '<wt-button shape="round" aria-label="Add"><wt-icon name="plus"></wt-icon></wt-button>',
  );
  const inner = el.shadowRoot!.querySelector("button")!;
  const style = getComputedStyle(inner);
  const rect = el.getBoundingClientRect();
  expect(rect.width).toBeGreaterThanOrEqual(44);
  expect(rect.height).toBeGreaterThanOrEqual(44);
  expect(rect.width).toBeCloseTo(rect.height, 0);
  // fully-rounded radius, not the default md radius
  expect(parseFloat(style.borderTopLeftRadius)).toBeGreaterThan(100);
});

test("round primary paints from the primary token", async () => {
  const el = await mount(
    '<wt-button shape="round" variant="primary" aria-label="Add"><wt-icon name="plus"></wt-icon></wt-button>',
  );
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  expect(getComputedStyle(el.shadowRoot!.querySelector("button")!).backgroundColor).toBe(
    "rgb(1, 2, 3)",
  );
});

test.each([
  ["primary", "--wt-color-primary-hover"],
  ["danger", "--wt-color-danger-hover"],
] as const)(
  "%s variant hovers onto %s at full opacity, and returns on unhover",
  async (variant, token) => {
    const el = await mount(`<wt-button variant="${variant}">x</wt-button>`);
    host.style.setProperty(token, "rgb(4, 5, 6)");
    host.style.setProperty("--wt-opacity-hover", "0.6");
    const inner = el.shadowRoot!.querySelector("button")!;
    const resting = getComputedStyle(inner).backgroundColor;
    expect(resting).not.toBe("rgb(4, 5, 6)");
    await userEvent.hover(inner);
    expect(inner.matches(":hover")).toBe(true);
    expect(getComputedStyle(inner).backgroundColor).toBe("rgb(4, 5, 6)");
    expect(getComputedStyle(inner).opacity).toBe("1");
    await userEvent.unhover(inner);
    expect(getComputedStyle(inner).backgroundColor).toBe(resting);
  },
);

test("updates and clears the inner button's accessible description", async () => {
  const el = await mount(
    `<wt-button aria-description="Uses the main product's photo" disabled>Remove image</wt-button>`,
  );
  const inner = el.shadowRoot!.querySelector("button")!;
  await expect
    .element(page.elementLocator(inner))
    .toHaveAccessibleDescription("Uses the main product's photo");
  el.setAttribute("aria-description", "Uses the variant photo");
  await expect
    .element(page.elementLocator(inner))
    .toHaveAccessibleDescription("Uses the variant photo");
  el.removeAttribute("aria-description");
  await expect.element(page.elementLocator(inner)).toHaveAccessibleDescription("");
});

function paintDistinctColourTokens(): void {
  host.style.setProperty("--wt-color-primary", "rgb(41, 42, 43)");
  host.style.setProperty("--wt-color-on-primary", "rgb(51, 52, 53)");
  host.style.setProperty("--wt-color-danger", "rgb(61, 62, 63)");
  host.style.setProperty("--wt-color-on-danger", "rgb(71, 72, 73)");
  host.style.setProperty("--wt-color-primary-disabled", "rgb(81, 82, 83)");
  host.style.setProperty("--wt-color-on-primary-disabled", "rgb(91, 92, 93)");
  host.style.setProperty("--wt-color-danger-disabled", "rgb(101, 102, 103)");
  host.style.setProperty("--wt-color-on-danger-disabled", "rgb(111, 112, 113)");
  host.style.setProperty("--wt-opacity-disabled", "0.3");
}

function paint(el: Element): { background: string; text: string; opacity: string } {
  const style = getComputedStyle(el.shadowRoot!.querySelector("button")!);
  return { background: style.backgroundColor, text: style.color, opacity: style.opacity };
}

test.each([
  ["primary", "rgb(81, 82, 83)", "rgb(91, 92, 93)"],
  ["danger", "rgb(101, 102, 103)", "rgb(111, 112, 113)"],
] as const)(
  "a disabled %s button paints its own disabled colour pair at full opacity",
  async (variant, background, text) => {
    const el = await mount(`<wt-button variant="${variant}" disabled>x</wt-button>`);
    paintDistinctColourTokens();
    expect(paint(el)).toEqual({ background, text, opacity: "1" });
    expect(getComputedStyle(el.shadowRoot!.querySelector("button")!).cursor).toBe("not-allowed");
  },
);

test.each([
  ["primary", "rgb(41, 42, 43)", "rgb(51, 52, 53)"],
  ["danger", "rgb(61, 62, 63)", "rgb(71, 72, 73)"],
] as const)(
  "a loading %s button keeps its own colours, unfaded, even when also disabled",
  async (variant, background, text) => {
    const loading = await mount(`<wt-button variant="${variant}" loading>x</wt-button>`);
    paintDistinctColourTokens();
    expect(paint(loading)).toEqual({ background, text, opacity: "1" });

    const both = await mount(`<wt-button variant="${variant}" loading disabled>x</wt-button>`);
    paintDistinctColourTokens();
    expect(paint(both)).toEqual({ background, text, opacity: "1" });
  },
);

describe("an unavailable button: looks disabled, still focusable, still answers a tap", () => {
  const look = (el: Element) => {
    const inner = el.shadowRoot!.querySelector("button")!;
    const style = getComputedStyle(inner);
    return { ...paint(el), border: style.borderTopColor, cursor: style.cursor };
  };

  test.each(["primary", "secondary", "danger", "ghost", "link"] as const)(
    "a %s button paints exactly as when disabled, hovered or not",
    async (variant) => {
      const tokens = () => {
        paintDistinctColourTokens();
        host.style.setProperty("--wt-color-primary-hover", "rgb(4, 5, 6)");
        host.style.setProperty("--wt-color-danger-hover", "rgb(4, 5, 6)");
        host.style.setProperty("--wt-color-primary-text", "rgb(4, 5, 6)");
      };
      const off = await mount(`<wt-button variant="${variant}" disabled>x</wt-button>`);
      tokens();
      const disabledLook = look(off);
      const el = await mount(`<wt-button variant="${variant}" unavailable>x</wt-button>`);
      tokens();
      expect(look(el)).toEqual(disabledLook);
      const inner = el.shadowRoot!.querySelector("button")!;
      await userEvent.hover(inner);
      expect(inner.matches(":hover")).toBe(true);
      expect(look(el)).toEqual(disabledLook);
    },
  );

  test("is marked aria-disabled, stays focusable and passes its click on", async () => {
    const el = (await mount("<wt-button unavailable>Pay</wt-button>")) as HTMLElement & {
      unavailable: boolean;
    };
    expect(el.unavailable).toBe(true);
    const inner = el.shadowRoot!.querySelector("button")!;
    expect(inner.getAttribute("aria-disabled")).toBe("true");
    expect(inner.disabled).toBe(false);
    expect(inner.hasAttribute("aria-busy")).toBe(false);
    await userEvent.keyboard("{Tab}");
    expect(el.shadowRoot!.activeElement).toBe(inner);
    let clicks = 0;
    el.addEventListener("click", () => clicks++);
    await userEvent.keyboard("{Enter}");
    await userEvent.click(el);
    expect(clicks).toBe(2);
  });

  test("reflects to an attribute and drops aria-disabled when cleared", async () => {
    const el = (await mount("<wt-button>Pay</wt-button>")) as HTMLElement & {
      unavailable: boolean;
      updateComplete: Promise<unknown>;
    };
    el.unavailable = true;
    await el.updateComplete;
    expect(el.hasAttribute("unavailable")).toBe(true);
    el.unavailable = false;
    await el.updateComplete;
    expect(el.hasAttribute("unavailable")).toBe(false);
    expect(el.shadowRoot!.querySelector("button")!.hasAttribute("aria-disabled")).toBe(false);
  });

  test("control: a disabled button swallows the same click", async () => {
    const el = await mount("<wt-button disabled>Pay</wt-button>");
    let clicks = 0;
    el.addEventListener("click", () => clicks++);
    await userEvent.click(el, { force: true });
    (el.shadowRoot!.querySelector("button") as HTMLButtonElement).click();
    expect(clicks).toBe(0);
  });
});

describe("a button at work (till spec §7.17, picture cf 5)", () => {
  type Button = HTMLElement & { loading: boolean; updateComplete: Promise<unknown> };

  function fullPaint(el: Element): Record<string, string> {
    const style = getComputedStyle(el.shadowRoot!.querySelector("button")!);
    return {
      background: style.backgroundColor,
      text: style.color,
      border: `${style.borderTopColor} ${style.borderRightColor} ${style.borderBottomColor} ${style.borderLeftColor}`,
      opacity: style.opacity,
    };
  }

  function ring(el: Element): HTMLElement {
    const spinner = el.shadowRoot!.querySelector("wt-spinner")!;
    return spinner.shadowRoot!.querySelector(".ring")!;
  }

  async function atWork(markup: string): Promise<Button> {
    const el = (await mount(markup)) as Button;
    const spinner = el.shadowRoot!.querySelector("wt-spinner") as Button | null;
    await spinner?.updateComplete;
    return el;
  }

  test.each(["primary", "secondary", "danger", "ghost", "link"] as const)(
    "a %s button keeps its idle background, text and border colours, unfaded",
    async (variant) => {
      paintDistinctColourTokens();
      host.style.setProperty("--wt-color-border", "rgb(121, 122, 123)");
      host.style.setProperty("--wt-color-text", "rgb(131, 132, 133)");
      host.style.setProperty("--wt-color-primary-text", "rgb(141, 142, 143)");
      host.style.setProperty("--wt-color-surface", "rgb(151, 152, 153)");
      const idle = (await mount(`<wt-button variant="${variant}">Send</wt-button>`)) as Button;
      const resting = fullPaint(idle);
      idle.loading = true;
      await idle.updateComplete;
      expect(fullPaint(idle)).toEqual(resting);
      expect(resting.opacity).toBe("1");
    },
  );

  test.each(["primary", "secondary", "danger"] as const)(
    "a %s button's spinner is an 18px ring in its own text colour, with a fainter track",
    async (variant) => {
      paintDistinctColourTokens();
      const el = await atWork(`<wt-button variant="${variant}" loading>Send</wt-button>`);
      const text = getComputedStyle(el.shadowRoot!.querySelector("button")!).color;
      const channels = (colour: string): number[] =>
        colour.startsWith("color(srgb")
          ? colour.match(/[\d.]+/g)!.map(Number)
          : [...colour.match(/\d+/g)!.map((n) => Number(n) / 255), 1];
      const [r, g, b] = channels(text);
      const style = getComputedStyle(ring(el));
      expect(ring(el).getBoundingClientRect().width).toBe(18);
      expect(ring(el).getBoundingClientRect().height).toBe(18);
      expect(style.borderTopColor).toBe(text);
      for (const side of [style.borderRightColor, style.borderBottomColor, style.borderLeftColor]) {
        const [sr, sg, sb, alpha] = channels(side);
        expect([sr, sg, sb]).toEqual([
          expect.closeTo(r!, 5),
          expect.closeTo(g!, 5),
          expect.closeTo(b!, 5),
        ]);
        expect(alpha).toBeCloseTo(0.4, 5);
      }
      expect(style.borderTopWidth).toBe("2px");
      expect(style.borderRadius).toBe("50%");
    },
  );

  test("the spinner sits 10px before the button's unchanged words", async () => {
    const el = await atWork("<wt-button loading><span>Send 5 to the kitchen</span></wt-button>");
    const words = el.querySelector("span")!;
    const gap = words.getBoundingClientRect().left - ring(el).getBoundingClientRect().right;
    expect(gap).toBe(10);
    expect(words.textContent).toBe("Send 5 to the kitchen");
  });

  test("in a narrow button whose words wrap, the spinner stays an 18px circle", async () => {
    const el = await atWork(
      '<wt-button loading style="width: 120px">Marcar como no disponible</wt-button>',
    );
    const box = ring(el).getBoundingClientRect();
    expect({ width: box.width, height: box.height }).toEqual({ width: 18, height: 18 });
  });

  test("under reduced motion the spinner is the same ring, standing still", async () => {
    const el = await atWork('<wt-button variant="primary" loading>Send</wt-button>');
    const shape = (): Record<string, string> => {
      const style = getComputedStyle(ring(el));
      return {
        width: style.width,
        height: style.height,
        radius: style.borderRadius,
        edge: style.borderTopWidth,
        colours: `${style.borderTopColor} ${style.borderRightColor} ${style.borderBottomColor} ${style.borderLeftColor}`,
      };
    };
    const moving = shape();
    expect(getComputedStyle(ring(el)).animationName).not.toBe("none");
    await commands.emulateReducedMotion("reduce");
    try {
      expect(shape()).toEqual(moving);
      expect(getComputedStyle(ring(el)).animationName).toBe("none");
      expect(ring(el).getAnimations()).toHaveLength(0);
    } finally {
      await commands.emulateReducedMotion(null);
    }
  });
});

test("a primary button takes its colour back when disabled is removed", async () => {
  const el = (await mount('<wt-button variant="primary" disabled>x</wt-button>')) as HTMLElement & {
    updateComplete: Promise<unknown>;
  };
  paintDistinctColourTokens();
  expect(paint(el).background).toBe("rgb(81, 82, 83)");
  el.removeAttribute("disabled");
  await el.updateComplete;
  expect(paint(el)).toEqual({
    background: "rgb(41, 42, 43)",
    text: "rgb(51, 52, 53)",
    opacity: "1",
  });
});

test("an owning menu can centre a start-aligned button through inheritance", async () => {
  const el = await mount('<wt-button align="start">Edit</wt-button>');
  host.style.setProperty("--wt-button-justify", "center");
  expect(getComputedStyle(el.shadowRoot!.querySelector("button")!).justifyContent).toBe("center");
});

test("an owner can narrow a button's inline padding through inheritance, keeping its tap height", async () => {
  const el = await mount("<wt-button>Edit</wt-button>");
  const inner = el.shadowRoot!.querySelector("button")!;
  const probe = document.createElement("span");
  probe.style.paddingInline = "var(--wt-space-4)";
  host.append(probe);
  expect(getComputedStyle(inner).paddingInlineStart).toBe(
    getComputedStyle(probe).paddingInlineStart,
  );
  host.style.setProperty("--wt-button-padding-inline", "var(--wt-space-2)");
  probe.style.paddingInline = "var(--wt-space-2)";
  expect(getComputedStyle(inner).paddingInlineStart).toBe(
    getComputedStyle(probe).paddingInlineStart,
  );
  expect(getComputedStyle(inner).paddingInlineEnd).toBe(getComputedStyle(probe).paddingInlineEnd);
  expect(inner.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
});

describe("a button that starts loading while focused", () => {
  type Button = HTMLElement & { loading: boolean; updateComplete: Promise<unknown> };

  async function focusedSave(): Promise<{ el: Button; inner: HTMLButtonElement }> {
    const el = (await mount("<wt-button>Save</wt-button>")) as Button;
    const inner = el.shadowRoot!.querySelector("button")!;
    await userEvent.keyboard("{Tab}");
    expect(el.shadowRoot!.activeElement).toBe(inner);
    return { el, inner };
  }

  test("keeps keyboard focus when Enter starts its loading", async () => {
    const { el, inner } = await focusedSave();
    el.addEventListener("click", () => (el.loading = true));
    await userEvent.keyboard("{Enter}");
    await el.updateComplete;
    expect(el.loading).toBe(true);
    expect(document.activeElement).toBe(el);
    expect(el.shadowRoot!.activeElement).toBe(inner);
    expect(inner.matches(":focus-visible")).toBe(true);
  });

  test("ignores Enter, Space and a click while loading", async () => {
    const { el, inner } = await focusedSave();
    el.loading = true;
    await el.updateComplete;
    let clicks = 0;
    el.addEventListener("click", () => clicks++);
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard(" ");
    await userEvent.click(el);
    expect(clicks).toBe(0);
    expect(el.shadowRoot!.activeElement).toBe(inner);
  });

  test("tells assistive technology it is unavailable, and takes presses again once done", async () => {
    const { el, inner } = await focusedSave();
    el.loading = true;
    await el.updateComplete;
    expect(inner.getAttribute("aria-disabled")).toBe("true");
    el.loading = false;
    await el.updateComplete;
    expect(inner.hasAttribute("aria-disabled")).toBe(false);
    let clicks = 0;
    el.addEventListener("click", () => clicks++);
    await userEvent.keyboard("{Enter}");
    expect(clicks).toBe(1);
  });

  test.each(["primary", "danger", "secondary"] as const)(
    "a loading %s button looks the same hovered as resting, with the not-allowed cursor",
    async (variant) => {
      const el = await mount(`<wt-button variant="${variant}" loading>x</wt-button>`);
      paintDistinctColourTokens();
      host.style.setProperty("--wt-color-primary-hover", "rgb(4, 5, 6)");
      host.style.setProperty("--wt-color-danger-hover", "rgb(4, 5, 6)");
      host.style.setProperty("--wt-color-primary-text", "rgb(4, 5, 6)");
      const inner = el.shadowRoot!.querySelector("button")!;
      const resting = { ...paint(el), border: getComputedStyle(inner).borderTopColor };
      await userEvent.hover(inner);
      expect(inner.matches(":hover")).toBe(true);
      expect({ ...paint(el), border: getComputedStyle(inner).borderTopColor }).toEqual(resting);
      expect(getComputedStyle(inner).cursor).toBe("not-allowed");
    },
  );

  test("a disabled button, loading or not, stays natively disabled and out of the tab order", async () => {
    for (const markup of [
      "<wt-button disabled>Save</wt-button>",
      "<wt-button disabled loading>Save</wt-button>",
    ]) {
      const el = await mount(markup);
      const inner = el.shadowRoot!.querySelector("button")!;
      expect(inner.disabled).toBe(true);
      expect(inner.hasAttribute("aria-disabled")).toBe(false);
    }
  });
});

test("link paint follows its text token with no box or inline padding at every size", async () => {
  for (const size of ["sm", "md", "lg"]) {
    const el = await mount(`<wt-button variant="link" size="${size}">Show everyone</wt-button>`);
    el.style.setProperty("--wt-color-primary-text", "rgb(4, 5, 6)");
    const button = el.shadowRoot!.querySelector("button")!;
    const style = getComputedStyle(button);
    expect(style.color).toBe("rgb(4, 5, 6)");
    expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.borderTopColor).toBe("rgba(0, 0, 0, 0)");
    expect(style.textDecorationLine).toBe("underline");
    expect(style.fontWeight).toBe(
      getComputedStyle(el).getPropertyValue("--wt-font-weight-normal").trim(),
    );
    expect(style.paddingInlineStart).toBe("0px");
    expect(style.paddingInlineEnd).toBe("0px");
    await userEvent.hover(button);
    expect(getComputedStyle(button).borderTopColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(button).color).toBe("rgb(4, 5, 6)");
  }
});
