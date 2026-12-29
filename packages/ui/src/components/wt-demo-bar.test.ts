import { afterEach, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import type { WtDemoBar } from "./wt-demo-bar.js";
import "./wt-demo-bar.js";

afterEach(cleanup);

test("marks the current page and keeps the other destinations as links", async () => {
  const el = (await mount("<wt-demo-bar></wt-demo-bar>")) as WtDemoBar;
  el.modeLabel = "Demo";
  el.navigationLabel = "Demo navigation";
  el.links = [
    { label: "Dashboard", href: "/", current: true },
    { label: "Device", href: "/till/" },
  ];
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("nav")?.getAttribute("aria-label")).toBe("Demo navigation");
  expect(el.shadowRoot!.querySelector("strong")?.textContent).toBe("Demo");
  expect(el.shadowRoot!.querySelector('[aria-current="page"]')?.textContent).toBe("Dashboard");
  expect(el.shadowRoot!.querySelector('a[href="/"]')).toBeNull();
  expect(el.shadowRoot!.querySelector('a[href="/till/"]')?.textContent).toBe("Device");
});

test("draws no mode without a word for it, and a destination without an address as plain text", async () => {
  const el = (await mount("<wt-demo-bar></wt-demo-bar>")) as WtDemoBar;
  el.links = [{ label: "Going live" }, { label: "Device", href: "/till/" }];
  await el.updateComplete;
  const parts = [...el.shadowRoot!.querySelectorAll("nav > *")];
  expect(parts.map((part) => [part.localName, part.textContent])).toEqual([
    ["span", "Going live"],
    ["a", "Device"],
  ]);
  expect(parts[0]!.hasAttribute("aria-current")).toBe(false);
  // As tall as a link, so the bar keeps its height.
  expect(parts[0]!.getBoundingClientRect().height).toBe(parts[1]!.getBoundingClientRect().height);
});

test("paints the raised surface, border and text from tokens", async () => {
  const el = (await mount("<wt-demo-bar></wt-demo-bar>")) as WtDemoBar;
  host.style.setProperty("--wt-color-surface-raised", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-color-border", "rgb(4, 5, 6)");
  host.style.setProperty("--wt-color-text", "rgb(7, 8, 9)");
  expect(getComputedStyle(el).backgroundColor).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(el).borderBottomColor).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(el).color).toBe("rgb(7, 8, 9)");
});

test("scrolls a fully hidden last destination into view when reached by keyboard", async () => {
  const el = (await mount("<wt-demo-bar></wt-demo-bar>")) as WtDemoBar;
  host.style.width = "240px";
  el.modeLabel = "Preparation";
  el.navigationLabel = "Preparation navigation";
  el.links = [
    { label: "Dashboard", href: "/", current: true },
    { label: "Device", href: "/till/" },
    { label: "Email inbox", href: "/email" },
  ];
  await el.updateComplete;
  const nav = el.shadowRoot!.querySelector("nav")!;
  const links = el.shadowRoot!.querySelectorAll("a");
  links[0]!.focus();
  await userEvent.tab();
  expect(el.shadowRoot!.activeElement).toBe(links[1]);
  expect(nav.scrollLeft).toBeGreaterThan(0);
  const last = links[1]!.getBoundingClientRect();
  const port = nav.getBoundingClientRect();
  expect(last.left).toBeGreaterThanOrEqual(port.left);
  expect(last.right).toBeLessThanOrEqual(port.right);
});
