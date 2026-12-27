import { expect, it, onTestFinished, vi } from "vitest";
import { guideStrings } from "./i18n/guide-strings.js";
import "./guide-sheet.js";

it("shows the supplied language and turns Escape inside the guide into just a guide close", async () => {
  const sheet = document.createElement("waitron-guide-sheet");
  sheet.locale = "es-ES";
  sheet.href = "about:blank";
  const leak = vi.fn();
  sheet.addEventListener("wt-close", leak);
  document.body.append(sheet);
  onTestFinished(() => sheet.remove());
  await sheet.updateComplete;
  const frame = sheet.shadowRoot!.querySelector("iframe")!;
  expect(frame.title).toBe(guideStrings["es-ES"]["help.guide_title"]);
  expect(sheet.shadowRoot!.querySelector("wt-button")!.textContent.trim()).toBe(
    guideStrings["es-ES"]["help.guide_close"],
  );
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  frame.srcdoc = "<p>Guide</p>";
  await loaded;
  const closed = new Promise((resolve) =>
    sheet.addEventListener("guide-close", resolve, { once: true }),
  );
  frame.contentDocument!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  await closed;
  expect(leak).not.toHaveBeenCalled();
});

it("follows a guide link without consuming the Back step that closes an underlying dialog", async () => {
  const sheet = document.createElement("waitron-guide-sheet");
  sheet.href = "about:blank";
  document.body.append(sheet);
  onTestFinished(() => sheet.remove());
  await sheet.updateComplete;
  const frame = sheet.shadowRoot!.querySelector("iframe")!;
  const ready = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  frame.srcdoc = "<p>Guide</p>";
  await ready;
  const page = frame.contentDocument!;
  page.body.innerHTML = '<a href="/help/en/printers#paper"><strong>Paper</strong></a>';
  const navigations: string[] = [];
  page.defaultView!.navigation.addEventListener("navigate", (event) => {
    navigations.push(event.navigationType);
  });
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  page.querySelector("strong")!.click();
  await loaded;
  expect(frame.contentWindow!.location.hash).toBe("#paper");
  expect(navigations).toEqual(["replace"]);
});
