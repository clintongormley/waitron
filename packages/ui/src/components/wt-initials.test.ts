import { afterEach, expect, test } from "vitest";
import { cleanup, host, mount } from "../test-helpers.js";
import "./wt-initials.js";

afterEach(cleanup);

test("shows two initials with the theme's foreground and fill in a circular badge", async () => {
  const el = await mount('<wt-initials name="  Javier Torres  "></wt-initials>');
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-on-primary", "rgb(4, 5, 6)");
  const badge = el.shadowRoot?.querySelector("span");
  expect(badge?.textContent).toBe("JT");
  const style = getComputedStyle(badge!);
  expect(style.backgroundColor).toBe("rgb(1, 2, 3)");
  expect(style.color).toBe("rgb(4, 5, 6)");
  expect(badge!.getBoundingClientRect().width).toBe(44);
});

test("the large badge measures 72 pixels and capitalizes the name in its locale", async () => {
  const el = await mount('<wt-initials name="izzy green" locale="tr" size="lg"></wt-initials>');
  const badge = el.shadowRoot?.querySelector("span");
  expect(badge?.textContent).toBe("\u0130G");
  expect(badge!.getBoundingClientRect().width).toBe(72);
});

test("takes the second initial from after a run of spaces", async () => {
  const el = await mount('<wt-initials name="Javier   Torres"></wt-initials>');
  expect(el.shadowRoot?.querySelector("span")?.textContent).toBe("JT");
});

test("takes the first two initials when a name has three words separated by whitespace", async () => {
  const el = await mount('<wt-initials name="Maya\tEllen Patel"></wt-initials>');
  expect(el.shadowRoot?.querySelector("span")?.textContent).toBe("ME");
});

test.each([
  ["E\u0301lodie (Mira)", "\u00c9M"],
  ["Q\u0301uinn Lane", "Q\u0301\u200cL"],
])("keeps the letters and their marks for %s", async (name, expected) => {
  const el = await mount(`<wt-initials name="${name}"></wt-initials>`);
  expect(el.shadowRoot?.querySelector("span")?.textContent).toBe(expected);
});

test("skips a word that contains no letters", async () => {
  const el = await mount('<wt-initials name="Maya - Lane"></wt-initials>');
  expect(el.shadowRoot?.querySelector("span")?.textContent).toBe("ML");
});

test.each([
  [
    "Devanagari",
    "\u092a\u094d\u0930\u093f\u092f\u093e \u0936\u0930\u094d\u092e\u093e",
    "\u092a\u094d\u200c\u0936",
  ],
  [
    "Bengali",
    "\u09b8\u09cd\u09a8\u09c7\u09b9\u09be \u09b0\u09be\u09af\u09bc",
    "\u09b8\u09cd\u200c\u09b0\u09be",
  ],
  [
    "Kannada",
    "\u0cb6\u0ccd\u0cb0\u0cc7\u0caf\u0cbe \u0cb6\u0cb0\u0ccd\u0cae\u0cbe",
    "\u0cb6\u0ccd\u200c\u0cb6",
  ],
])("keeps %s initials from joining across words", async (_script, name, expected) => {
  const el = await mount(`<wt-initials name="${name}"></wt-initials>`);
  expect(el.shadowRoot?.querySelector("span")?.textContent).toBe(expected);
});

test("draws no badge for a name made of digits", async () => {
  const el = await mount('<wt-initials name="123"></wt-initials>');
  expect(el.shadowRoot?.querySelector("span")).toBeNull();
});

test("draws no badge without a name, and defaults to the medium size", async () => {
  const el = await mount("<wt-initials></wt-initials>");
  expect(el.shadowRoot?.querySelector("span")).toBeNull();
  expect(el.getAttribute("size")).toBe("md");
});
