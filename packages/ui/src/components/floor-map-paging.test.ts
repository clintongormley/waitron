import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, css, html } from "lit";
import { cleanup, mount } from "../test-helpers.js";
import { expectNoA11yViolations, mountThemed } from "../a11y-helpers.js";
import { type PageArrowCopy, pageArrowStyles, renderPageArrows } from "./floor-map-paging.js";

type Rooms = Parameters<typeof renderPageArrows>[0];

/** Draws the arrows as a page does, shown, on a line as wide as a phone's. */
class PageArrowsHost extends LitElement {
  static override styles = [
    pageArrowStyles,
    css`
      :host {
        position: relative;
        display: block;
        inline-size: 390px;
        block-size: var(--wt-tap-min);
      }
      [part="page-hint"] {
        display: inline-flex;
      }
    `,
  ];
  rooms: Rooms = null;
  copy: PageArrowCopy = {};
  page: (direction: -1 | 1) => void = () => {};

  protected override render() {
    return html`${renderPageArrows(this.rooms, this.copy, this.page)}`;
  }
}
customElements.define("test-page-arrows", PageArrowsHost);

afterEach(cleanup);

const patio = { name: "Patio" };
const bar = { name: "Bar" };

async function arrows(
  rooms: Rooms,
  copy: PageArrowCopy = {},
  page: (direction: -1 | 1) => void = () => {},
): Promise<PageArrowsHost> {
  const el = (await mount("<test-page-arrows></test-page-arrows>")) as PageArrowsHost;
  Object.assign(el, { rooms, copy, page });
  el.requestUpdate();
  await el.updateComplete;
  return el;
}

const arrow = (el: PageArrowsHost, side: "previous" | "next") =>
  el.shadowRoot!.querySelector<HTMLButtonElement>(`button[part="page-hint"][data-page-${side}]`);

it("names each arrow after the room it goes to, by the copy or by default", async () => {
  const el = await arrows({ previous: patio, next: bar });
  expect(arrow(el, "previous")!.getAttribute("aria-label")).toBe("Previous: Patio");
  expect(arrow(el, "next")!.getAttribute("aria-label")).toBe("Next: Bar");
  el.copy = { pagePrevious: "Anterior: {zone}", pageNext: "Siguiente: {zone}" };
  el.requestUpdate();
  await el.updateComplete;
  expect(arrow(el, "previous")!.getAttribute("aria-label")).toBe("Anterior: Patio");
  expect(arrow(el, "next")!.getAttribute("aria-label")).toBe("Siguiente: Bar");
  el.rooms = { previous: patio, next: { name: "Sala $&" } };
  el.requestUpdate();
  await el.updateComplete;
  expect(arrow(el, "next")!.getAttribute("aria-label")).toBe("Siguiente: Sala $&");
});

it("draws an arrow only on a side with a room, and none without rooms", async () => {
  const el = await arrows({ previous: undefined, next: bar });
  expect(arrow(el, "previous")).toBeNull();
  expect(arrow(el, "next")!.querySelector("wt-icon")!.getAttribute("name")).toBe("chevron-right");
  el.rooms = { previous: patio };
  el.requestUpdate();
  await el.updateComplete;
  expect(arrow(el, "previous")!.querySelector("wt-icon")!.getAttribute("name")).toBe(
    "chevron-left",
  );
  expect(arrow(el, "next")).toBeNull();
  el.rooms = null;
  el.requestUpdate();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[part="page-hint"]')).toBeNull();
});

it("a tapped arrow pages towards its side", async () => {
  const page = vi.fn();
  const el = await arrows({ previous: patio, next: bar }, {}, page);
  await userEvent.click(arrow(el, "next")!);
  expect(page).toHaveBeenCalledExactlyOnceWith(1);
  await userEvent.click(arrow(el, "previous")!);
  expect(page).toHaveBeenLastCalledWith(-1);
  expect(page).toHaveBeenCalledTimes(2);
});

it("draws each arrow's icon in the muted text colour", async () => {
  const el = await arrows({ previous: patio, next: bar });
  const sample = document.createElement("span");
  el.parentNode!.appendChild(sample);
  const colour = (token: string) => {
    sample.style.color = `var(${token})`;
    return getComputedStyle(sample).color;
  };
  expect(colour("--wt-color-text-muted")).not.toBe(colour("--wt-color-text"));
  for (const side of ["previous", "next"] as const) {
    expect(getComputedStyle(arrow(el, side)!.querySelector("wt-icon")!).color).toBe(
      colour("--wt-color-text-muted"),
    );
  }
});

it("keeps the arrows hidden until the page shows them, at the two ends of their line", async () => {
  const el = await arrows({ previous: patio, next: bar });
  const line = el.getBoundingClientRect();
  expect(arrow(el, "previous")!.getBoundingClientRect().left).toBe(line.left);
  expect(arrow(el, "next")!.getBoundingClientRect().right).toBe(line.right);
  const hidden = document.createElement("div");
  hidden.attachShadow({ mode: "open" }).adoptedStyleSheets = [pageArrowStyles.styleSheet!];
  el.parentNode!.appendChild(hidden);
  const button = document.createElement("button");
  button.setAttribute("part", "page-hint");
  hidden.shadowRoot!.append(button);
  expect(button.checkVisibility()).toBe(false);
});

describe.each(["light", "dark"] as const)("page arrows a11y (%s theme)", (theme) => {
  it("named buttons as big as the smallest tap", async () => {
    const el = (await mountThemed(
      "<test-page-arrows></test-page-arrows>",
      theme,
    )) as PageArrowsHost;
    el.rooms = { previous: patio, next: bar };
    el.requestUpdate();
    await el.updateComplete;
    const buttons = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[part="page-hint"]')];
    expect(buttons.map((button) => [button.localName, button.getAttribute("aria-label")])).toEqual([
      ["button", "Previous: Patio"],
      ["button", "Next: Bar"],
    ]);
    const tapMin = parseFloat(getComputedStyle(el).getPropertyValue("--wt-tap-min"));
    expect(tapMin).toBeGreaterThan(0);
    for (const button of buttons) {
      const box = button.getBoundingClientRect();
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(tapMin);
    }
    await expectNoA11yViolations(el.parentElement!);
  });
});
