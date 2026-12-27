import { expect, it, vi } from "vitest";
import { mount, cleanup } from "./test-helpers.js";
import "./components/wt-help-tooltip.js";
import { captureGuideLink, guidePageHref, localGuideHref } from "./guide-page-href.js";

it.each([
  ["es", "/help/es/products#course"],
  ["es-ES", "/help/es/products#course"],
  ["ca-ES", "/help/ca/products#course"],
  ["ca-ES-valencia", "/help/ca-ES-valencia/products#course"],
  ["gl-ES", "/help/gl/products#course"],
  ["fr-FR", "/help/en/products#course"],
])("builds the guide address for %s", (locale, href) => {
  expect(guidePageHref({ page: "products", section: "course" }, locale)).toBe(href);
});

it("links to the whole guide when the destination has no section", () => {
  expect(guidePageHref({ page: "backups" }, "en-GB")).toBe("/help/en/backups");
});

it("recognises local guide pages and preserves the search and section", () => {
  const page = "/help/ca-ES-valencia/box-status?q=wifi#network";
  expect(localGuideHref(page)).toBe(page);
  expect(localGuideHref(location.origin + page)).toBe(page);
  for (const other of [
    "https://example.com/help/en/backups",
    "/helper/en/backups",
    "/help/xx/backups",
    "/help/en/",
    "/help/en/backups/more",
    "http://[",
  ])
    expect(localGuideHref(other)).toBeUndefined();
});

it("identifies the help button as the guide opener", async ({ onTestFinished }) => {
  onTestFinished(cleanup);
  const badge = await mount(
    '<wt-help-tooltip guide-href="/help/en/email" guide-label="Email"></wt-help-tooltip>',
  );
  const capture = vi.fn(captureGuideLink);
  badge.addEventListener("click", capture, true);
  badge.shadowRoot!.querySelector("a")!.click();
  const result = capture.mock.results[0]!.value;
  expect(result?.href).toBe("/help/en/email");
  expect(result?.opener).toBe(badge.shadowRoot!.querySelector("button"));
});

it("captures only primary and middle clicks on guide links", () => {
  const link = document.createElement("a");
  link.href = "/help/en/email";
  for (const button of [0, 1, 2]) {
    const type = button ? "auxclick" : "click";
    const event = new MouseEvent(type, { button, cancelable: true });
    link.addEventListener(type, captureGuideLink, { once: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(button !== 2);
  }
  link.href = "/trust";
  link.addEventListener("click", captureGuideLink);
  expect(link.dispatchEvent(new Event("click", { cancelable: true }))).toBe(true);
});
