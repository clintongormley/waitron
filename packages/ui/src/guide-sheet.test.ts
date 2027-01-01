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

it("uses the requested heading and relays activity without forwarding the reader's keys", async () => {
  const sheet = document.createElement("waitron-guide-sheet");
  sheet.heading = "Kitchen printing";
  document.body.append(sheet);
  onTestFinished(() => sheet.remove());
  await sheet.updateComplete;
  const root = sheet.shadowRoot!;
  const modal = root.querySelector("wt-modal")!;
  expect(modal.open).toBe(false);
  expect(root.querySelector("iframe")).toBeNull();
  sheet.href = "about:blank";
  await sheet.updateComplete;
  expect(modal.open).toBe(true);
  expect(modal.getAttribute("aria-label")).toBe("Kitchen printing");
  expect(root.querySelector("h2")!.textContent).toBe("Kitchen printing");
  const frame = root.querySelector("iframe")!;
  expect(frame.title).toBe("Kitchen printing");
  const ready = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  frame.srcdoc = "<p>Print</p>";
  await ready;
  const page = frame.contentDocument!;
  const activity: Event[] = [];
  for (const name of ["pointerdown", "keydown"])
    sheet.addEventListener(name, (event) => activity.push(event));
  page.dispatchEvent(new PointerEvent("pointerdown"));
  page.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
  expect(activity.map((event) => event.type)).toEqual(["pointerdown", "keydown"]);
  for (const event of activity) {
    expect(event).toMatchObject({ bubbles: true, composed: true });
    expect(event).not.toHaveProperty("key");
    expect(event).not.toHaveProperty("clientX");
  }
  expect(modal.open).toBe(true);
  const closed = new Promise((resolve) =>
    sheet.addEventListener("guide-close", resolve, { once: true }),
  );
  root.querySelector("wt-button")!.click();
  await closed;
  page.dispatchEvent(new PointerEvent("pointerdown"));
  expect(activity).toHaveLength(2);
});
