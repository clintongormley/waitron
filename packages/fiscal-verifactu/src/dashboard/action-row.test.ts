import { html, render } from "lit";
import { page } from "vitest/browser";
import { afterEach, expect, it } from "vitest";
import { actionRowStyles } from "@waitron/dashboard-kit";
import { applyTokens } from "@waitron/ui";
import { cleanup, mount } from "@waitron/ui/src/test-helpers.js";

afterEach(async () => {
  cleanup();
  await page.viewport(414, 896);
});

async function draw(width: string, long = false) {
  const host = await mount(`<div style="width: ${width}"></div>`);
  applyTokens(host);
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [actionRowStyles.styleSheet!];
  render(
    html`<div class="action-row ${long ? "long" : ""}">
      <div class="fact">
        <div class="caption">Certificate</div>
        <div class="value">Valid until then</div>
      </div>
      <button style="width: 150px; height: 44px"></button>
      <div class="under">Under it</div>
    </div>`,
    root,
  );
  const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
  return {
    row: box(".action-row"),
    button: box("button"),
    value: box(".value"),
    under: box(".under"),
  };
}

it("keeps the button beside its fact, and what goes under them at full width", async () => {
  const { row, button, value, under } = await draw("360px");
  expect(button.right).toBe(row.right);
  expect(button.top).toBeLessThan(value.bottom);
  expect([under.left, under.width]).toEqual([row.left, row.width]);
  expect(under.top).toBeGreaterThanOrEqual(button.bottom);
});

it("puts the button under a fact it would squeeze", async () => {
  const { row, button, value } = await draw("240px");
  expect(value.width).toBe(row.width);
  expect(button.top).toBeGreaterThanOrEqual(value.bottom);
});

it("gives a long value the whole width under its caption on a phone only", async () => {
  await page.viewport(390, 800);
  const phone = await draw("360px", true);
  expect(phone.value.width).toBe(phone.row.width);
  expect(phone.value.top).toBeGreaterThanOrEqual(phone.button.bottom);
  expect(phone.under.top).toBeGreaterThanOrEqual(phone.value.bottom);
  await page.viewport(1280, 800);
  const wide = await draw("360px", true);
  expect(wide.value.top).toBeLessThan(wide.button.bottom);
});
