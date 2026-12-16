import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { emptyPageAtTop, resizeViewport } from "../testing/window-settled.js";
import type { CalendarDayBox } from "./calendar-day-box.js";
import "./calendar-day-box.js";

let host: HTMLDivElement;
let anchor: HTMLButtonElement;
let below: HTMLParagraphElement;
let box: CalendarDayBox;
let closes: number;

beforeEach(async () => {
  await resizeViewport(1280, 800);
  host = document.createElement("div");
  anchor = document.createElement("button");
  anchor.textContent = "16";
  below = document.createElement("p");
  below.textContent = "Next row";
  box = document.createElement("calendar-day-box");
  box.heading = "Fri, 16 Oct 2026";
  host.append(anchor, box, below);
  document.body.append(host);
  applyTokens(host);
  closes = 0;
  box.addEventListener("calendar-day-box-close", () => closes++);
  await box.updateComplete;
});
afterEach(async () => {
  await emptyPageAtTop(() => host.remove());
  await resizeViewport(1280, 800);
});

const popup = () => box.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
const isOpen = () => popup().matches(":popover-open");
function deepActive(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}
function insideViewport(rect: DOMRect) {
  expect(rect.top).toBeGreaterThanOrEqual(0);
  expect(rect.left).toBeGreaterThanOrEqual(0);
  expect(rect.bottom).toBeLessThanOrEqual(innerHeight);
  expect(rect.right).toBeLessThanOrEqual(innerWidth);
}

describe("calendar-day-box", () => {
  it("opens below its anchor, on top of the page, moving nothing", async () => {
    const before = below.getBoundingClientRect().top;
    box.show(anchor);
    expect(isOpen()).toBe(true);
    expect(popup().getAttribute("role")).toBe("dialog");
    expect(
      Math.abs(popup().getBoundingClientRect().top - anchor.getBoundingClientRect().bottom - 4),
    ).toBeLessThanOrEqual(1);
    expect(below.getBoundingClientRect().top).toBe(before);
    const heading = box.shadowRoot!.querySelector("h2")!;
    expect(popup().getAttribute("aria-labelledby")).toBe(heading.id);
    expect(deepActive()).toBe(heading);
  });

  it("draws its heading, name, line and rows", async () => {
    box.name = "School holidays";
    box.nameKind = "special";
    box.line = "Special day — replaces Autumn's standard hours";
    box.rows = [
      { name: "Santet Deli Co", text: "Lunch 16:00–17:00", strong: true },
      { name: "Front Bar", text: "as Santet Deli Co" },
    ];
    await box.updateComplete;
    const root = box.shadowRoot!;
    expect(root.querySelector("h2")!.textContent!.trim()).toBe("Fri, 16 Oct 2026");
    const name = root.querySelector<HTMLElement>("[data-test=name]")!;
    expect(name.textContent!.trim()).toBe("School holidays");
    expect(name.dataset.kind).toBe("special");
    expect(root.querySelector("[data-test=line]")!.textContent!.trim()).toBe(
      "Special day — replaces Autumn's standard hours",
    );
    const terms = [...root.querySelectorAll("dl dt")];
    const details = [...root.querySelectorAll("dl dd")];
    expect(terms.map((dt) => dt.textContent!.trim())).toEqual(["Santet Deli Co", "Front Bar"]);
    expect(details.map((dd) => dd.textContent!.trim())).toEqual([
      "Lunch 16:00–17:00",
      "as Santet Deli Co",
    ]);
    expect(Number(getComputedStyle(terms[0]!).fontWeight)).toBeGreaterThanOrEqual(600);
    expect(Number(getComputedStyle(terms[1]!).fontWeight)).toBeLessThan(600);
  });

  it("offers the spoken wording while drawing only the compact row text", async () => {
    box.rows = [{ name: "Kitchen", text: "Head chef ×1", spokenText: "Head chef, 1 person" }];
    await box.updateComplete;
    box.show(anchor);
    const detail = box.shadowRoot!.querySelector("dd")!;
    const visible = detail.querySelector<HTMLElement>('span[aria-hidden="true"]');
    const spoken = detail.querySelector<HTMLElement>(".visually-hidden");
    expect(visible?.textContent).toBe("Head chef ×1");
    expect(visible?.checkVisibility()).toBe(true);
    expect(spoken?.textContent).toBe("Head chef, 1 person");
    expect(spoken?.closest("[aria-hidden]")).toBeNull();
    expect(spoken?.getBoundingClientRect().width).toBe(1);
  });

  it("shows a message instead of the rows, and nothing for an empty name or line", async () => {
    box.rows = [{ name: "Front Bar", text: "Open" }];
    box.message = "Closed";
    await box.updateComplete;
    const root = box.shadowRoot!;
    expect(root.querySelector("dl")).toBeNull();
    expect(root.querySelector("[data-test=message]")!.textContent!.trim()).toBe("Closed");
    expect(root.querySelector("[data-test=name]")).toBeNull();
    expect(root.querySelector("[data-test=line]")).toBeNull();
  });

  it("shows loading shapes until the day arrives", async () => {
    box.loading = true;
    const shape = () => box.shadowRoot!.querySelector("wt-placeholder");
    await expect.poll(shape).not.toBeNull();
    box.loading = false;
    await box.updateComplete;
    expect(shape()).toBeNull();
  });

  it("draws an error as an alert beside its rows, instead of them when there are none, and drops it when cleared", async () => {
    box.rows = [{ name: "Front Bar", text: "Open" }];
    box.failure = { message: "Opening hours could not be loaded.", unreachable: false };
    await box.updateComplete;
    const root = box.shadowRoot!;
    const error = () => root.querySelector<HTMLElement>("[data-first-read-failed] [role=alert]");
    expect(error()!.getAttribute("role")).toBe("alert");
    expect(error()!.textContent!.trim()).toBe("Opening hours could not be loaded.");
    expect(root.querySelector("[data-test=message]")).toBeNull();
    expect([...root.querySelectorAll("dl dt")].map((dt) => dt.textContent!.trim())).toEqual([
      "Front Bar",
    ]);
    box.rows = [];
    await box.updateComplete;
    expect(error()!.textContent!.trim()).toBe("Opening hours could not be loaded.");
    expect(root.querySelector("dl")).toBeNull();
    box.failure = null;
    await box.updateComplete;
    expect(error()).toBeNull();
  });

  it("closes on Escape and returns focus to its anchor", async () => {
    box.show(anchor);
    await userEvent.keyboard("{Escape}");
    expect(isOpen()).toBe(false);
    expect(closes).toBe(1);
    expect(deepActive()).toBe(anchor);
  });

  it("returns focus to its anchor when both live in a shadow root and a slotted button had focus", async () => {
    const shadowHost = document.createElement("div");
    host.append(shadowHost);
    const root = shadowHost.attachShadow({ mode: "open" });
    const inner = document.createElement("calendar-day-box");
    inner.heading = "Fri, 16 Oct 2026";
    const button = document.createElement("button");
    button.textContent = "Edit special day";
    inner.append(button);
    const innerAnchor = document.createElement("button");
    innerAnchor.textContent = "17";
    root.append(innerAnchor, inner);
    await inner.updateComplete;
    inner.show(innerAnchor);
    await expect.poll(() => button.checkVisibility()).toBe(true);
    button.focus();
    expect(deepActive()).toBe(button);
    await userEvent.keyboard("{Escape}");
    expect(inner.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(false);
    expect(deepActive()).toBe(innerAnchor);
  });

  it("closes on a click elsewhere and leaves focus where the click put it", async () => {
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Elsewhere");
    host.append(input);
    box.show(anchor);
    await userEvent.click(input);
    expect(isOpen()).toBe(false);
    expect(closes).toBe(1);
    expect(deepActive()).toBe(input);
  });

  it("closes from hide() and sends one close event", async () => {
    box.show(anchor);
    box.hide();
    await expect.poll(() => closes).toBe(1);
    expect(isOpen()).toBe(false);
    box.hide();
    // The browser queues every popover's toggle event as a task in one queue, so a close this
    // second hide() had queued would arrive before the probe's own toggle event.
    const probe = document.createElement("div");
    probe.popover = "manual";
    host.append(probe);
    const probed = new Promise((resolve) =>
      probe.addEventListener("toggle", resolve, { once: true }),
    );
    probe.showPopover();
    await probed;
    expect(closes).toBe(1);
  });

  it("says whether it is shown, false from the moment it is hidden", () => {
    expect(box.shown).toBe(false);
    box.show(anchor);
    expect(box.shown).toBe(true);
    box.hide();
    expect(box.shown).toBe(false);
  });

  it("stays inside a phone's width", async () => {
    await page.viewport(390, 800);
    expect(innerWidth).toBe(390);
    anchor.style.cssText = "position: fixed; right: 0; top: 100px;";
    box.line =
      "Special day — replaces Autumn's standard hours, and every zone follows its department";
    box.rows = [
      { name: "Santet Deli Co", text: "Lunch 16:00–17:00 · Open 17:00–02:00 · closed 23:00–02:00" },
    ];
    await box.updateComplete;
    box.show(anchor);
    const rect = popup().getBoundingClientRect();
    expect(rect.right).toBeLessThanOrEqual(390 - 8);
    expect(rect.left).toBeGreaterThanOrEqual(8);
  });

  it("follows its date across the viewport when a phone turns, staying on screen", async () => {
    await page.viewport(844, 390);
    anchor.style.cssText = "position: fixed; right: 8px; top: 80px;";
    box.rows = [{ name: "Restaurant", text: "Lunch 13:00–16:00" }];
    await box.updateComplete;
    box.show(anchor);
    await page.viewport(390, 844);
    expect([innerWidth, innerHeight]).toEqual([390, 844]);
    await expect.poll(() => popup().getBoundingClientRect().right).toBeLessThanOrEqual(390 - 8);
    const placed = popup().getBoundingClientRect();
    expect(placed.left).toBeGreaterThanOrEqual(8);
    expect(Math.abs(placed.top - anchor.getBoundingClientRect().bottom - 4)).toBeLessThanOrEqual(1);
  });

  const scrolled = (target: EventTarget) =>
    new Promise((resolve) => target.addEventListener("scroll", resolve, { once: true }));

  it("stays beside its date when the page scrolls", async () => {
    host.style.height = "3000px";
    anchor.style.marginTop = "300px";
    box.show(anchor);
    const gap = () => popup().getBoundingClientRect().top - anchor.getBoundingClientRect().bottom;
    expect(Math.abs(gap() - 4)).toBeLessThanOrEqual(1);
    const scroll = scrolled(window);
    window.scrollBy(0, 150);
    await scroll;
    expect(anchor.getBoundingClientRect().top).toBeLessThan(300);
    expect(Math.abs(gap() - 4)).toBeLessThanOrEqual(1);
    expect(box.shown).toBe(true);
  });

  it("stays beside a date inside another shadow root's scrolling box when that box scrolls", async () => {
    const shadowHost = document.createElement("div");
    host.prepend(shadowHost);
    const root = shadowHost.attachShadow({ mode: "open" });
    const scroller = document.createElement("div");
    scroller.style.cssText = "height: 300px; overflow: auto;";
    const inner = document.createElement("button");
    inner.textContent = "17";
    inner.style.marginTop = "200px";
    const tail = document.createElement("div");
    tail.style.height = "1000px";
    scroller.append(inner, tail);
    root.append(scroller);
    box.show(inner);
    const gap = () => popup().getBoundingClientRect().top - inner.getBoundingClientRect().bottom;
    expect(Math.abs(gap() - 4)).toBeLessThanOrEqual(1);
    const scroll = scrolled(scroller);
    scroller.scrollTop = 100;
    await scroll;
    expect(Math.abs(gap() - 4)).toBeLessThanOrEqual(1);
    expect(box.shown).toBe(true);
  });

  it("closes when its date scrolls out of view", async () => {
    host.style.height = "3000px";
    anchor.style.marginTop = "300px";
    box.show(anchor);
    const scroll = scrolled(window);
    window.scrollBy(0, 600);
    await scroll;
    expect(anchor.getBoundingClientRect().bottom).toBeLessThan(0);
    await expect.poll(() => closes).toBe(1);
    expect(box.shown).toBe(false);
    // Focus goes back to the date without scrolling the page back to it.
    expect(deepActive()).toBe(anchor);
    expect(scrollY).toBe(600);
  });

  it("closes when its date scrolls out of its scrolling box, though still inside the window", async () => {
    const shadowHost = document.createElement("div");
    host.prepend(shadowHost);
    const root = shadowHost.attachShadow({ mode: "open" });
    const banner = document.createElement("header");
    banner.style.height = "100px";
    const scroller = document.createElement("div");
    scroller.style.cssText = "height: 300px; overflow: auto;";
    const inner = document.createElement("button");
    inner.textContent = "17";
    inner.style.marginTop = "50px";
    const tail = document.createElement("div");
    tail.style.height = "1000px";
    scroller.append(inner, tail);
    root.append(banner, scroller);
    box.show(inner);
    const scroll = scrolled(scroller);
    scroller.scrollTop = 120;
    await scroll;
    const date = inner.getBoundingClientRect();
    expect(date.bottom).toBeLessThan(scroller.getBoundingClientRect().top);
    expect(date.top).toBeGreaterThanOrEqual(0);
    await expect.poll(() => closes).toBe(1);
    expect(box.shown).toBe(false);
  });

  it("closes when a date slotted into another shadow root's scrolling box scrolls out of it", async () => {
    const shadowHost = document.createElement("div");
    host.prepend(shadowHost);
    const root = shadowHost.attachShadow({ mode: "open" });
    const banner = document.createElement("header");
    banner.style.height = "100px";
    const scroller = document.createElement("div");
    scroller.style.cssText = "height: 300px; overflow: auto;";
    const tail = document.createElement("div");
    tail.style.height = "1000px";
    scroller.append(document.createElement("slot"), tail);
    root.append(banner, scroller);
    const slotted = document.createElement("button");
    slotted.textContent = "17";
    slotted.style.cssText = "display: block; margin-top: 50px;";
    shadowHost.append(slotted);
    box.show(slotted);
    expect(box.shown).toBe(true);
    const scroll = scrolled(scroller);
    scroller.scrollTop = 120;
    await scroll;
    const date = slotted.getBoundingClientRect();
    expect(date.bottom).toBeLessThan(scroller.getBoundingClientRect().top);
    expect(date.top).toBeGreaterThanOrEqual(0);
    await expect.poll(() => closes).toBe(1);
    expect(box.shown).toBe(false);
  });

  it.each([
    ["stays open", "below it, where it does not clip", "top: 90px;", true],
    ["closes", "beside it, where it clips", "left: 200px;", false],
  ])("%s when its date is %s, inside a box clipping sideways only", async (_, __, place, open) => {
    host.style.height = "3000px";
    const clipper = document.createElement("div");
    clipper.style.cssText = "width: 50px; height: 30px; overflow-x: clip; overflow-y: visible;";
    const inner = document.createElement("button");
    inner.textContent = "17";
    inner.style.cssText = `display: block; position: relative; ${place}`;
    clipper.append(inner);
    host.prepend(clipper);
    box.show(inner);
    const scroll = scrolled(window);
    window.scrollBy(0, 10);
    await scroll;
    const date = inner.getBoundingClientRect();
    const clip = clipper.getBoundingClientRect();
    expect(date.top >= clip.bottom || date.left >= clip.right).toBe(true);
    expect(box.shown).toBe(open);
  });

  it("stays open beside its date when the page scrolls, its root element setting its own overflow", async () => {
    document.documentElement.style.overflowY = "scroll";
    try {
      host.style.height = "3000px";
      anchor.style.marginTop = "900px";
      box.show(anchor);
      const scroll = scrolled(window);
      window.scrollBy(0, 300);
      await scroll;
      expect(anchor.getBoundingClientRect().top).toBeGreaterThan(innerHeight - 300);
      expect(anchor.getBoundingClientRect().bottom).toBeLessThan(innerHeight);
      expect(box.shown).toBe(true);
    } finally {
      document.documentElement.style.overflowY = "";
    }
  });

  it("closes when the window shrinks and leaves its date below the fold", async () => {
    anchor.style.marginTop = "600px";
    box.show(anchor);
    await page.viewport(1280, 500);
    await expect.poll(() => innerHeight).toBe(500);
    expect(anchor.getBoundingClientRect().top).toBeGreaterThan(innerHeight);
    await expect.poll(() => closes).toBe(1);
    expect(box.shown).toBe(false);
  });

  it.each([
    ["closed", () => box.hide()],
    [
      "taken off the page",
      () => {
        box.remove();
        host.append(box);
      },
    ],
  ])("stops following the page once %s", async (_, end) => {
    host.style.height = "3000px";
    anchor.style.marginTop = "300px";
    box.show(anchor);
    end();
    expect(box.shown).toBe(false);
    const scroll = scrolled(window);
    window.scrollBy(0, 100);
    await scroll;
    expect(box.shown).toBe(false);
    await page.viewport(1000, 700);
    await expect.poll(() => innerWidth).toBe(1000);
    expect(box.shown).toBe(false);
  });

  it("opens above its anchor when there is no room below but room above, covering nothing of it", async () => {
    anchor.style.cssText = `position: fixed; left: 100px; top: ${innerHeight - 20 - 24}px; height: 24px;`;
    box.rows = [{ name: "Front Bar", text: "Open" }];
    await box.updateComplete;
    box.show(anchor);
    const placed = popup().getBoundingClientRect();
    const date = anchor.getBoundingClientRect();
    expect(Math.abs(placed.bottom - date.top + 4)).toBeLessThanOrEqual(1);
    expect(placed.bottom <= date.top + 1 || placed.top >= date.bottom - 1).toBe(true);
    insideViewport(placed);
  });

  it("stays on screen near the bottom, and when it grows", async () => {
    anchor.style.cssText = `position: fixed; left: 100px; top: ${innerHeight - 20 - 24}px; height: 24px;`;
    box.rows = [{ name: "Front Bar", text: "Open" }];
    await box.updateComplete;
    box.show(anchor);
    insideViewport(popup().getBoundingClientRect());
    // Too tall to fit below the anchor, so it sits above it.
    expect(
      Math.abs(popup().getBoundingClientRect().bottom - anchor.getBoundingClientRect().top + 4),
    ).toBeLessThanOrEqual(1);
    box.rows = Array.from({ length: 12 }, (_, i) => ({
      name: `Zone ${i}`,
      text: "Open 17:00–02:00",
    }));
    await box.updateComplete;
    await expect
      .poll(() => popup().getBoundingClientRect().bottom)
      .toBeLessThanOrEqual(innerHeight);
    insideViewport(popup().getBoundingClientRect());
  });

  it("keeps an open box on screen when a slotted action grows, without taking focus", async () => {
    anchor.style.cssText = `position: fixed; right: 8px; top: ${innerHeight - 44}px;`;
    const action = document.createElement("button");
    action.textContent = "Edit";
    box.append(action);
    await box.updateComplete;
    box.show(anchor);
    await expect.poll(() => action.checkVisibility()).toBe(true);
    action.focus();
    action.style.cssText = "width: 500px; height: 400px; max-width: 100%;";
    await expect.poll(() => popup().getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
    await expect.poll(() => popup().getBoundingClientRect().right).toBeLessThanOrEqual(innerWidth);
    insideViewport(popup().getBoundingClientRect());
    expect(deepActive()).toBe(action);
  });
});

it("calendar day fallback layout is positioned, hittable and light dismisses", async () => {
  await resizeViewport(390, 844);
  const action = document.createElement("button");
  action.textContent = "Edit hours";
  box.append(action);
  box.show(anchor);
  insideViewport(popup().getBoundingClientRect());
  expect(popup().getBoundingClientRect().width).toBeGreaterThan(0);
  await userEvent.click(action);
  expect(isOpen()).toBe(true);
  const outside = document.createElement("button");
  outside.textContent = "Outside";
  outside.style.cssText = "position:fixed;bottom:4px;left:4px";
  host.append(outside);
  await userEvent.click(outside);
  await expect.poll(() => closes).toBe(1);
  expect(popup().getBoundingClientRect().height).toBe(0);
});

it("reserves visible space for station times while they load", async () => {
  box.sectioned = true;
  box.rows = [{ name: "Prep stations", text: "", strong: true, station: true, noteLoading: true }];
  await box.updateComplete;
  box.show(anchor);
  const bar = box.shadowRoot!.querySelector("section wt-placeholder")!;
  expect(bar.getBoundingClientRect().height).toBeGreaterThan(0);
  expect(bar.closest("section")!.getAttribute("aria-busy")).toBe("true");
});

it("shows a zone summary after the differing zone and wraps the times", async () => {
  box.sectioned = true;
  box.rows = [
    {
      name: "Restaurant",
      text: "08:00–11:00 · 13:00–16:00 · 20:00–23:00",
      strong: true,
      note: "Inside: as Restaurant",
    },
    { name: "Terrace", text: "09:00–23:00" },
    { name: "Prep stations", text: "", strong: true, station: true },
    { name: "Grill", text: "13:00–16:00 · 20:00–23:00" },
  ];
  await box.updateComplete;
  box.show(anchor);
  const root = box.shadowRoot!;
  expect(
    [...root.querySelectorAll("section")].map((section) => section.getAttribute("aria-label")),
  ).toEqual(["Restaurant", "Prep stations"]);
  const terms = [...root.querySelectorAll("dt")];
  expect(Number(getComputedStyle(terms[0]!).fontWeight)).toBeGreaterThanOrEqual(600);
  expect(Number(getComputedStyle(terms[1]!).fontWeight)).toBeGreaterThanOrEqual(600);
  expect(Number(getComputedStyle(terms[3]!).fontWeight)).toBeLessThan(600);
  const details = [...root.querySelectorAll("dd")];
  box.style.setProperty("--wt-color-text-muted", "rgb(7, 8, 9)");
  expect(getComputedStyle(details[1]!).color).not.toBe("rgb(7, 8, 9)");
  const note = root.querySelector("section p.line")!;
  expect(note.textContent).toBe("Inside: as Restaurant");
  expect(getComputedStyle(note).color).toBe("rgb(7, 8, 9)");
  const ranges = [...details[0]!.querySelectorAll(".range")];
  expect(ranges.map((range) => range.textContent)).toEqual([
    "08:00–11:00\u00a0·",
    "13:00–16:00\u00a0·",
    "20:00–23:00",
  ]);
  expect(getComputedStyle(ranges[0]!).display).toBe("inline-block");
  expect(popup().getBoundingClientRect().width).toBeGreaterThan(400);
});

it("opens at an anchor-relative point, follows it on scroll and keeps keyboard placement", async () => {
  Object.assign(anchor.style, {
    marginLeft: "80px",
    marginTop: "80px",
    width: "800px",
    height: "40px",
  });
  box.show(anchor, { x: 200, y: 20 });
  const before = anchor.getBoundingClientRect();
  expect(popup().getBoundingClientRect().left).toBeCloseTo(before.left + 200, 0);
  expect(popup().getBoundingClientRect().top).toBeCloseTo(before.top + 24, 0);
  anchor.style.marginTop = "120px";
  window.dispatchEvent(new Event("scroll"));
  expect(popup().getBoundingClientRect().top).toBeCloseTo(
    anchor.getBoundingClientRect().top + 24,
    0,
  );
  box.show(anchor);
  expect(popup().getBoundingClientRect().left).toBeCloseTo(before.left, 0);
  expect(popup().getBoundingClientRect().top).toBeCloseTo(
    anchor.getBoundingClientRect().bottom + 4,
    0,
  );
});

it("wraps a 390 px station group between whole station names", async () => {
  await resizeViewport(390, 844);
  box.sectioned = true;
  box.rows = [
    { name: "Prep stations", text: "", strong: true, station: true },
    { name: "Kitchen", text: "13:00–16:00 · 20:00–23:00" },
    {
      name: "Deli prep · Upstairs bar prep · Downstairs bar prep",
      stationNames: ["Deli prep", "Upstairs bar prep", "Downstairs bar prep"],
      text: "Closed",
    },
  ];
  await box.updateComplete;
  box.show(anchor);
  const names = [...box.shadowRoot!.querySelectorAll(".station-name")];
  expect(names.map((name) => name.textContent?.trim())).toEqual([
    "Deli prep ·",
    "Upstairs bar prep ·",
    "Downstairs bar prep",
  ]);
  expect(names.at(-1)!.getBoundingClientRect().top).toBeGreaterThan(
    names[0]!.getBoundingClientRect().top,
  );
  for (const name of names) {
    const range = document.createRange();
    range.selectNodeContents(name);
    expect(new Set([...range.getClientRects()].map(({ top }) => top)).size).toBe(1);
  }
});

it("keeps flat Staffing boxes content-sized while sectioned boxes get the wider layout", async () => {
  box.rows = [{ name: "Kitchen", text: "Closed" }];
  await box.updateComplete;
  box.show(anchor);
  expect(popup().getBoundingClientRect().width).toBeLessThan(400);
  box.sectioned = true;
  await box.updateComplete;
  expect(popup().getBoundingClientRect().width).toBeGreaterThan(400);
});

it("keeps a filled phone pop-up between its date and the bottom of a crowded viewport", async () => {
  await resizeViewport(390, 667);
  anchor.style.cssText = "position:fixed;top:335px;left:160px";
  const toolbar = document.createElement("div");
  toolbar.style.cssText = "position:fixed;top:0;height:260px;width:100%";
  host.prepend(toolbar);
  box.sectioned = true;
  box.toolbar = toolbar;
  box.rows = [
    { name: "Restaurant", text: "09:00–00:00", strong: true },
    ...Array.from({ length: 18 }, (_, i) => ({ name: `Zone ${i}`, text: "closes 23:00" })),
  ];
  await box.updateComplete;
  box.show(anchor);
  const placed = popup().getBoundingClientRect();
  expect(placed.top).toBeGreaterThanOrEqual(anchor.getBoundingClientRect().bottom - 1);
  insideViewport(placed);
  expect(popup().scrollHeight).toBeGreaterThan(popup().clientHeight);
  await new Promise<void>((resolve) => {
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      requestAnimationFrame(() => resolve());
    });
    observer.observe(popup());
  });
  toolbar.append(anchor);
  toolbar.style.height = "400px";
  await expect.poll(() => popup().getBoundingClientRect().top).toBeGreaterThanOrEqual(400);
});

it("keeps the flat Staffing box's gap between its detail and actions", async () => {
  box.detailLine = "This week’s rota: draft";
  const action = document.createElement("button");
  action.textContent = "Open rota";
  box.append(action);
  await box.updateComplete;
  box.show(anchor);
  const detail = box.shadowRoot!.querySelector("p.line")!;
  await expect
    .poll(() => action.getBoundingClientRect().top - detail.getBoundingClientRect().bottom)
    .toBe(12);
});
