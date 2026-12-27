import { qrSvg } from "@waitron/shared/src/qr.js";
import { html, render } from "lit";
import { afterEach, expect, it } from "vitest";
import { page } from "vitest/browser";
import { codeSquare, codeSquareStyles } from "./code-square.js";
import { cleanup, mount } from "./test-helpers.js";

const size = [innerWidth, innerHeight] as const;
afterEach(async () => {
  cleanup();
  await page.viewport(...size);
});

const named = { name: "Table 7 · Bill 2", label: "QR code for Bill 2" };
const image = page.getByRole("img", { name: named.label });
const title = page.getByText(named.name);

it("reads the code's name aloud, under what it opens in bold", async () => {
  await page.viewport(800, 800);
  const root = (await mount("<div></div>")).attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [codeSquareStyles.styleSheet!];
  const draw = (code?: string | null) =>
    render(codeSquare({ ...named, code, loading: html`<i>Wait</i>` }), root);
  draw(qrSvg("https://guest.example"));
  await expect.element(image).toBeVisible();
  expect(title.element().tagName).toBe("STRONG");
  const square = image.element().getBoundingClientRect();
  expect([square.width, square.height]).toEqual([272, 272]);
  expect(image.element().querySelector("svg")!.getBoundingClientRect().width).toBe(272);
  draw();
  await expect.element(page.getByText("Wait")).toBeVisible();
  expect(image.query()).toBeNull();
  draw(null);
  expect(root.textContent!.trim()).toBe(named.name);
});
