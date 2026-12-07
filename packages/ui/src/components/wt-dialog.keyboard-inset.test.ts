/// <reference types="@vitest/browser-playwright" />
import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import type { WtDialog } from "./wt-dialog.js";
import "./wt-dialog.js";
import "./wt-modal.js";

afterEach(async () => {
  cleanup();
  await page.viewport(1280, 900);
});

const WINDOWS = [
  ["a plain wt-dialog", "wt-dialog", ""],
  ["a default-size wt-modal", "wt-modal", ""],
  ["a compact wt-modal", "wt-modal", 'size="compact"'],
  ["a full-size wt-modal", "wt-modal", 'size="full"'],
] as const;

/** Opens a window with a body far taller than the page and a footer button. The mount helper's
 * host is a theme root, which declares the variables' 0px defaults, so they are set there, as the
 * till sets them on its own theme root. */
async function openTall(
  tag: string,
  attributes: string,
  keyboard: { inset?: string; top?: string },
): Promise<{ dialog: HTMLDialogElement; button: HTMLButtonElement; modal: WtDialog }> {
  const el = (await mount(`<${tag} heading="Bill name" ${attributes}>
    <div style="height: 3000px">Long body</div>
    <button slot="footer">Save</button>
  </${tag}>`)) as WtDialog;
  if (keyboard.inset) host.style.setProperty("--wt-keyboard-inset", keyboard.inset);
  if (keyboard.top) host.style.setProperty("--wt-keyboard-top", keyboard.top);
  el.open = true;
  await el.updateComplete;
  return {
    dialog: el.shadowRoot!.querySelector("dialog")!,
    button: el.querySelector("button")!,
    modal: el,
  };
}

test.each(WINDOWS)(
  "%s fits above a keyboard covering the bottom of the page, footer in view",
  async (_, tag, attributes) => {
    await page.viewport(1280, 640);
    const { dialog, button } = await openTall(tag, attributes, { inset: "384px" });
    const rect = dialog.getBoundingClientRect();
    expect(rect.top).toBeGreaterThanOrEqual(0);
    expect(rect.bottom).toBeLessThanOrEqual(256);
    expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(256);
    // The margin shrinks from 24px to 8px so the little room left goes to the window.
    expect(rect.top).toBeCloseTo(8, 0);
    expect(rect.bottom).toBeCloseTo(248, 0);
  },
);

test.each(WINDOWS)(
  "%s fits the visible area while it is panned down, footer in view",
  async (_, tag, attributes) => {
    await page.viewport(1280, 640);
    const { dialog, button } = await openTall(tag, attributes, { inset: "361px", top: "87px" });
    const rect = dialog.getBoundingClientRect();
    expect(rect.top).toBeGreaterThanOrEqual(87);
    expect(rect.bottom).toBeLessThanOrEqual(279);
    const footer = button.getBoundingClientRect();
    expect(footer.top).toBeGreaterThanOrEqual(87);
    expect(footer.bottom).toBeLessThanOrEqual(279);
  },
);

test.each(WINDOWS)(
  "%s fits the visible area panned to the bottom of the page with 8px margins",
  async (_, tag, attributes) => {
    await page.viewport(1280, 640);
    const { dialog, button } = await openTall(tag, attributes, { inset: "0px", top: "448px" });
    const rect = dialog.getBoundingClientRect();
    expect(rect.top).toBeCloseTo(456, 0);
    expect(rect.bottom).toBeCloseTo(632, 0);
    expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(640);
  },
);

test("with no keyboard, a default-size wt-modal keeps its 24px margins", async () => {
  await page.viewport(1280, 640);
  const { dialog } = await openTall("wt-modal", "", {});
  const rect = dialog.getBoundingClientRect();
  expect(rect.height).toBeCloseTo(640 - 48, 0);
  expect(rect.top).toBeCloseTo(24, 0);
});

test("with no keyboard, a plain wt-dialog's height is the page less 24px margins", async () => {
  await page.viewport(1280, 640);
  const { dialog } = await openTall("wt-dialog", "", {});
  const rect = dialog.getBoundingClientRect();
  expect(rect.height).toBeCloseTo(640 - 48, 0);
  expect(rect.top).toBeCloseTo(24, 0);
});

test("keeps a modal at its supplied top edge whenever the keyboard leaves room", async () => {
  await page.viewport(390, 640);
  const { dialog, button, modal } = await openTall(
    "wt-modal",
    'size="standard" block-start="180"',
    {},
  );
  const top = () => dialog.getBoundingClientRect().top;
  expect(top()).toBeCloseTo(180, 0);
  expect(modal.openBlockStart).toBeCloseTo(180, 0);

  host.style.setProperty("--wt-keyboard-top", "87px");
  host.style.setProperty("--wt-keyboard-inset", "361px");
  expect(top()).toBeCloseTo(95, 0);
  expect(modal.openBlockStart).toBeUndefined();
  expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(279);

  host.style.removeProperty("--wt-keyboard-top");
  host.style.removeProperty("--wt-keyboard-inset");
  expect(top()).toBeCloseTo(180, 0);
});

test("a full-screen dialog fills the visible band with no outer scroller or tab stop", async () => {
  await page.viewport(390, 640);
  const el = (await mount(`
    <wt-dialog full-screen aria-label="Pay">
      <div style="height:900px">Bill</div>
    </wt-dialog>`)) as WtDialog;
  host.style.setProperty("--wt-keyboard-top", "87px");
  host.style.setProperty("--wt-keyboard-inset", "361px");
  el.open = true;
  await el.updateComplete;

  const dialog = el.shadowRoot!.querySelector("dialog")!;
  const body = el.shadowRoot!.querySelector<HTMLElement>("[part=body]")!;
  await expect.element(page.getByRole("dialog", { name: "Pay" })).toBeVisible();
  expect(dialog.querySelector("h2")).toBeNull();
  const rect = dialog.getBoundingClientRect();
  expect([rect.top, rect.bottom, rect.left, rect.right]).toEqual([87, 279, 0, 390]);
  expect(getComputedStyle(dialog).borderWidth).toBe("0px");
  expect(getComputedStyle(body).padding).toBe("0px");
  expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
  body.scrollTop = 100;
  expect(body.scrollTop).toBe(0);
  expect(body.hasAttribute("tabindex")).toBe(false);
});

test.each([
  ["the keyboard's inset", "--wt-keyboard-inset", "361px"],
  ["the keyboard's top", "--wt-keyboard-top", "87px"],
])("hands on no top edge while %s alone is set, nor once closed", async (_, name, value) => {
  await page.viewport(390, 640);
  const { modal } = await openTall("wt-modal", 'size="standard" block-start="180"', {});
  expect(modal.openBlockStart).toBeCloseTo(180, 0);
  host.style.setProperty(name, value);
  expect(modal.openBlockStart).toBeUndefined();
  host.style.removeProperty(name);
  expect(modal.openBlockStart).toBeCloseTo(180, 0);
  modal.open = false;
  await modal.updateComplete;
  expect(modal.openBlockStart).toBeUndefined();
});
