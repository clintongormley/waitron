import { afterEach, expect, test } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { cleanup, emulateForcedColours, mount } from "../test-helpers.js";
import "./wt-button.js";

afterEach(async () => {
  await commands.parkPointer();
  cleanup();
  await emulateForcedColours(null);
});

test("a link keeps its size and has system text, no border box and a visible focus in contrast themes", async () => {
  const el = await mount('<wt-button variant="link">Another shift…</wt-button>');
  const button = el.shadowRoot!.querySelector("button")!;
  const { width, height } = button.getBoundingClientRect();
  await emulateForcedColours("active");
  const system = document.createElement("span");
  el.parentElement!.append(system);
  system.style.color = "Canvas";
  expect(getComputedStyle(button).borderTopColor).toBe(getComputedStyle(system).color);
  system.style.color = "ButtonText";
  expect(getComputedStyle(button).color).toBe(getComputedStyle(system).color);
  expect(button.getBoundingClientRect().width).toBe(width);
  expect(button.getBoundingClientRect().height).toBe(height);
  await userEvent.tab();
  expect(button.matches(":focus-visible")).toBe(true);
  system.style.color = "Highlight";
  expect(getComputedStyle(button).outlineColor).toBe(getComputedStyle(system).color);
  expect(parseFloat(getComputedStyle(button).outlineWidth)).toBeGreaterThan(0);
  el.setAttribute("disabled", "");
  await (el as HTMLElementTagNameMap["wt-button"]).updateComplete;
  system.style.color = "GrayText";
  expect(getComputedStyle(button).color).toBe(getComputedStyle(system).color);
});

test.each(["primary", "secondary", "danger", "ghost", "link"])(
  "%s styling uses button colours and keeps the link's keyboard focus ring",
  async (variant) => {
    const linkHost = await mount(
      `<wt-button variant="${variant}" href="#account">Account</wt-button>`,
    );
    const buttonHost = await mount(`<wt-button variant="${variant}">Account</wt-button>`);
    const link = linkHost.shadowRoot!.querySelector("a")!;
    const button = buttonHost.shadowRoot!.querySelector("button")!;
    await emulateForcedColours("active");
    const style = getComputedStyle(link);
    expect(style.getPropertyValue("--wt-action-border-color")).toBe("ButtonBorder");
    if (variant !== "ghost" && variant !== "link") {
      // Canvas and ButtonFace can resolve to the same colour in the emulated palette.
      expect(style.getPropertyValue("--wt-action-background")).toBe("ButtonFace");
    }
    const paint = (element: HTMLElement) => {
      const { color, backgroundColor, borderTopColor } = getComputedStyle(element);
      return { color, backgroundColor, borderTopColor };
    };
    expect(paint(link)).toEqual(paint(button));
    await userEvent.hover(button);
    const hovered = paint(button);
    await userEvent.hover(link);
    expect(paint(link)).toEqual(hovered);
    await userEvent.tab();
    expect(link.matches(":focus-visible")).toBe(true);
    const system = document.createElement("span");
    system.style.color = "Highlight";
    linkHost.parentElement!.append(system);
    expect(getComputedStyle(link).outlineColor).toBe(getComputedStyle(system).color);
    expect(parseFloat(getComputedStyle(link).outlineWidth)).toBeGreaterThan(0);
  },
);

const forcedPaint = (el: Element) => {
  const { color, backgroundColor, borderTopColor } = getComputedStyle(
    el.shadowRoot!.querySelector("button")!,
  );
  return { color, backgroundColor, borderTopColor };
};

test.each(["primary", "secondary", "danger", "ghost", "link"])(
  "in a contrast theme, an unavailable %s button paints its text and border as when disabled",
  async (variant) => {
    const disabled = await mount(`<wt-button variant="${variant}" disabled>Pay</wt-button>`);
    const unavailable = await mount(`<wt-button variant="${variant}" unavailable>Pay</wt-button>`);
    const enabled = await mount(`<wt-button variant="${variant}">Pay</wt-button>`);
    await emulateForcedColours("active");
    expect(forcedPaint(enabled).color).not.toBe(forcedPaint(disabled).color);
    expect(forcedPaint(unavailable)).toEqual(forcedPaint(disabled));
  },
);

test.each(["primary", "secondary", "danger", "ghost", "link"])(
  "in a contrast theme, a loading %s button paints the same whether unavailable or not",
  async (variant) => {
    const loading = await mount(`<wt-button variant="${variant}" loading>Pay</wt-button>`);
    const both = await mount(`<wt-button variant="${variant}" loading unavailable>Pay</wt-button>`);
    await emulateForcedColours("active");
    expect(forcedPaint(both)).toEqual(forcedPaint(loading));
  },
);
