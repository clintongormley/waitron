import { afterEach, expect, it } from "vitest";
import { cleanup, mount } from "./test-helpers.js";
import "./components/wt-disclosure.js";

afterEach(cleanup);

it.each([
  [false, ["5px", "6px", "0px", "5px"]],
  [true, ["6px", "5px", "5px", "0px"]],
] as const)(
  "draws the board's fixed-size fold triangle when open is %s",
  async (open, expected) => {
    const el = (await mount(
      '<wt-disclosure heading="Done" leading-marker><p>body</p></wt-disclosure>',
    )) as HTMLElementTagNameMap["wt-disclosure"];
    el.open = open;
    await el.updateComplete;
    const marker = el.shadowRoot!.querySelector('button > [aria-hidden="true"]')!;
    const shape = getComputedStyle(marker, "::before");
    expect([
      shape.borderTopWidth,
      shape.borderLeftWidth,
      shape.borderRightWidth,
      shape.borderBottomWidth,
    ]).toEqual(expected);
    expect(open ? shape.borderTopColor : shape.borderLeftColor).toBe(
      getComputedStyle(marker).color,
    );
    expect(open ? shape.borderLeftColor : shape.borderTopColor).toBe("rgba(0, 0, 0, 0)");
  },
);
