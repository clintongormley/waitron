import { afterEach, expect, test } from "vitest";
import { cleanup, emulateForcedColours, mount } from "../test-helpers.js";
import type { WtLanguageChooser } from "./wt-language-chooser.js";
import "./wt-language-chooser.js";

afterEach(async () => {
  cleanup();
  await emulateForcedColours(null);
});

test("the pill keeps a visible, fully rounded border in contrast themes", async () => {
  const el = (await mount(
    '<wt-language-chooser active="es-ES" look="pill"></wt-language-chooser>',
  )) as WtLanguageChooser;
  const trigger = el.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    '[data-test="lang-trigger"]',
  )!;
  await trigger.updateComplete;
  const button = trigger.shadowRoot!.querySelector("button")!;
  const radius = getComputedStyle(button).borderTopLeftRadius;
  expect(parseFloat(radius)).toBeGreaterThanOrEqual(button.getBoundingClientRect().height / 2);
  await emulateForcedColours("active");
  const style = getComputedStyle(button);
  expect(style.borderTopStyle).toBe("solid");
  expect(style.borderTopWidth).toBe("1px");
  expect(style.borderTopColor).not.toBe(style.backgroundColor);
  expect(style.borderTopLeftRadius).toBe(radius);
});
