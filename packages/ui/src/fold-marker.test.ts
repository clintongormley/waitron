import type { LitElement } from "lit";
import { afterEach, expect, it } from "vitest";
import { cleanup, emulateForcedColours, mount } from "./test-helpers.js";
import "./components/wt-course-heading.js";
import "./components/wt-disclosure.js";

afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

it.each([
  ["course heading", "<wt-course-heading>Drinks</wt-course-heading>", "expanded"],
  ["Done", '<wt-disclosure heading="Done" leading-marker></wt-disclosure>', "open"],
] as const)(
  "draws both fold directions at their fixed size in high contrast on %s",
  async (_heading, markup, state) => {
    await emulateForcedColours("active");
    const el = (await mount(markup)) as LitElement;
    for (const [open, borders] of [
      [false, "5px 0px 5px 6px"],
      [true, "6px 5px 0px"],
    ] as const) {
      Object.assign(el, { [state]: open });
      await el.updateComplete;
      const marker = el.shadowRoot!.querySelector(".fold-marker")!;
      const shape = getComputedStyle(marker, "::before");
      expect(shape.borderWidth).toBe(borders);
      expect(open ? shape.borderLeftColor : shape.borderTopColor).toBe("rgba(0, 0, 0, 0)");
      expect(open ? shape.borderTopColor : shape.borderLeftColor).toBe(
        getComputedStyle(marker).color,
      );
    }
  },
);
