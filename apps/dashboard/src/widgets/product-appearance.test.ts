import { mediaTestReference, useMediaPresentations } from "@waitron/ui/src/test-helpers.js";
import { invalidateMediaImages } from "@waitron/ui/src/live-media-image.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { registerIcons } from "@waitron/ui";
import { DASHBOARD_ICONS } from "../icons.js";
import { cleanupWidgets, paletteFill, mountWidget } from "./test-helpers.js";
import "./product-editor.js";

registerIcons(DASHBOARD_ICONS);
afterEach(cleanupWidgets);

it("opens one image-and-colour panel and returns focus to the pencil thumbnail on Escape", async () => {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-product-appearance"]>(
    "dashboard-product-appearance",
    { color: "blue" },
  );
  const control = document.createElement("button");
  control.slot = "controls";
  control.textContent = "Choose image";
  el.append(control);
  const thumb = el.shadowRoot?.querySelector<HTMLButtonElement>(".thumb");
  expect(thumb).not.toBeNull();
  expect(thumb).not.toBeUndefined();
  expect(thumb!.querySelector("wt-icon")).not.toBeNull();
  expect(thumb!.getAttribute("aria-haspopup")).toBe("dialog");
  await userEvent.click(thumb!);
  expect(el.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
  expect(control.checkVisibility()).toBe(true);
  expect(document.activeElement).toBe(control);
  const escaped = vi.fn();
  el.addEventListener("keydown", escaped);
  await userEvent.keyboard("{Escape}");
  expect(escaped).not.toHaveBeenCalled();
  expect(el.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(thumb);
});

it("keeps the appearance panel beside its thumbnail until the thumbnail scrolls out of view", async () => {
  const { el, host } = await mountWidget<HTMLElementTagNameMap["dashboard-product-appearance"]>(
    "dashboard-product-appearance",
    {},
  );
  host.style.cssText = "height: 280px; overflow: auto; padding: 0";
  const before = document.createElement("div");
  const after = document.createElement("div");
  before.style.height = after.style.height = "320px";
  el.before(before);
  el.after(after);
  host.scrollTop = 260;
  const thumb = el.shadowRoot!.querySelector<HTMLButtonElement>(".thumb")!;
  const panel = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  await userEvent.click(thumb);
  const top = panel.getBoundingClientRect().top;
  host.scrollTop += 30;
  await expect.poll(() => panel.getBoundingClientRect().top).toBeCloseTo(top - 30, 0);
  host.scrollTop += 100;
  await expect.poll(() => panel.matches(":popover-open")).toBe(false);
  expect(el.shadowRoot!.activeElement).toBe(thumb);
  expect(host.scrollTop).toBe(390);
});

it("previews a changed draft colour immediately, with a photo taking precedence", async () => {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-product-appearance"]>(
    "dashboard-product-appearance",
    { color: "blue" },
  );
  const thumb = el.shadowRoot?.querySelector(".thumb");
  expect(thumb).not.toBeNull();
  expect(thumb).not.toBeUndefined();
  expect(getComputedStyle(thumb!).backgroundColor).toBe(paletteFill(el.shadowRoot!, "blue"));
  el.color = "green";
  await el.updateComplete;
  expect(getComputedStyle(thumb!).backgroundColor).toBe(paletteFill(el.shadowRoot!, "green"));
  el.image = mediaTestReference("dish.png");
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(thumb!.querySelector("img")!.getAttribute("src")).toBe(
      `/media/renditions/v1/${mediaTestReference("dish.png")}/square/7500-2500-200.webp`,
    ),
  );
});

it("a disabled thumbnail cannot open the panel", async () => {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-product-appearance"]>(
    "dashboard-product-appearance",
    { disabled: true },
  );
  const thumb = el.shadowRoot?.querySelector<HTMLButtonElement>(".thumb");
  expect(thumb).not.toBeNull();
  expect(thumb).not.toBeUndefined();
  thumb!.click();
  expect(el.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
});

it("reveals invalid controls once the thumbnail is enabled", async () => {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-product-appearance"]>(
    "dashboard-product-appearance",
    { invalid: true, disabled: true },
  );
  const panel = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  expect(panel.matches(":popover-open")).toBe(false);
  el.disabled = false;
  await el.updateComplete;
  expect(panel.matches(":popover-open")).toBe(true);
});

const mediaReplacements = useMediaPresentations();

it("an inherited variant follows its parent's replacement while its own picture stays independent", async () => {
  const parent = mediaTestReference("parent.png");
  const own = mediaTestReference("variant.webp");
  const replacement = mediaTestReference("replacement.webp");
  const inherited = await mountWidget<HTMLElementTagNameMap["dashboard-product-appearance"]>(
    "dashboard-product-appearance",
    { inheritedImage: parent },
  );
  const explicit = await mountWidget<HTMLElementTagNameMap["dashboard-product-appearance"]>(
    "dashboard-product-appearance",
    { image: own, inheritedImage: parent },
  );
  const inheritedImg = inherited.el.shadowRoot!.querySelector("img")!;
  const ownImg = explicit.el.shadowRoot!.querySelector("img")!;
  await vi.waitFor(() =>
    expect(inheritedImg.getAttribute("src")).toBe(
      `/media/renditions/v1/${parent}/square/7500-2500-200.webp`,
    ),
  );
  await vi.waitFor(() =>
    expect(ownImg.getAttribute("src")).toBe(
      `/media/renditions/v1/${own}/square/7500-2500-200.webp`,
    ),
  );
  mediaReplacements.set(parent, replacement);
  invalidateMediaImages();
  await vi.waitFor(() =>
    expect(inheritedImg.getAttribute("src")).toBe(
      `/media/renditions/v1/${replacement}/square/7500-2500-200.webp`,
    ),
  );
  expect(ownImg.getAttribute("src")).toBe(`/media/renditions/v1/${own}/square/7500-2500-200.webp`);
  const inheritedStyle = getComputedStyle(inherited.el.shadowRoot!.querySelector(".thumb")!);
  const explicitStyle = getComputedStyle(explicit.el.shadowRoot!.querySelector(".thumb")!);
  expect(inheritedStyle.borderTopStyle).toBe("solid");
  expect(inheritedStyle.borderTopColor).toBe(explicitStyle.borderTopColor);
});

it("reads the refusal before an inherited-photo hint and restores the hint when cleared", async () => {
  const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-product-appearance"]>(
    "dashboard-product-appearance",
    { inheritedImage: mediaTestReference("parent.png"), invalid: true, error: "The photo is gone" },
  );
  const button = el.shadowRoot!.querySelector("button")!;
  await expect
    .element(page.elementLocator(button), { timeout: 1000 })
    .toHaveAccessibleDescription("The photo is gone");
  el.error = "";
  el.invalid = false;
  await el.updateComplete;
  const caption = el.shadowRoot!.querySelector("[data-test=inherited-caption]")!;
  await expect
    .element(page.elementLocator(button), { timeout: 1000 })
    .toHaveAccessibleDescription(caption.textContent!);
});

it("product appearance fallback layout is positioned, hittable and dismisses", async () => {
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<HTMLElementTagNameMap["dashboard-product-appearance"]>(
      "dashboard-product-appearance",
      {},
    );
    const control = document.createElement("button");
    control.slot = "controls";
    control.textContent = "Choose image";
    el.append(control);
    const trigger = el.shadowRoot!.querySelector<HTMLButtonElement>(".thumb")!;
    await userEvent.click(trigger);
    const panel = el.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
    expect(getComputedStyle(panel).display).toBe("grid");
    expect(panel.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(panel.getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
    await userEvent.click(control);
    await userEvent.keyboard("{Escape}");
    expect(panel.matches(":popover-open")).toBe(false);
    expect(panel.getBoundingClientRect().height).toBe(0);
  } finally {
    await page.viewport(1280, 720);
  }
});
