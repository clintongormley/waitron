import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { cleanup, host, mount } from "../test-helpers.js";
import "../index.js";
import type { WtSumLines } from "./wt-sum-lines.js";

const WIDTH = innerWidth;
const HEIGHT = innerHeight;
afterEach(async () => {
  cleanup();
  await page.viewport(WIDTH, HEIGHT);
});

const HOUR = [
  { label: "Hourly wage", value: "€12.00" },
  { label: "Paid holidays", value: "€1.74" },
  { label: "Social security, 32.23%", value: "€4.43" },
];

async function sumLines(props: Partial<WtSumLines>): Promise<WtSumLines> {
  const el = (await mount("<wt-sum-lines></wt-sum-lines>")) as WtSumLines;
  Object.assign(el, props);
  await el.updateComplete;
  return el;
}

const list = (el: WtSumLines) => el.shadowRoot!.querySelector("dl")!;
const read = (el: WtSumLines) =>
  [...list(el).querySelectorAll("dt, dd")].map(
    (part) => `${part.localName}: ${part.textContent.trim().replace(/\s+/g, " ")}`,
  );

function textBox(part: Element): DOMRect {
  const range = document.createRange();
  range.selectNodeContents(part);
  return range.getBoundingClientRect();
}

test("reads each label then its value, line by line, with the total last", async () => {
  const el = await sumLines({
    label: "What one hour of work costs",
    lines: HOUR,
    totalLabel: "One hour of work costs",
    total: "€18.17",
  });
  expect(list(el).getAttribute("aria-label")).toBe("What one hour of work costs");
  expect(read(el)).toEqual([
    "dt: Hourly wage",
    "dd: €12.00",
    "dt: Paid holidays",
    "dd: €1.74",
    "dt: Social security, 32.23%",
    "dd: €4.43",
    "dt: One hour of work costs",
    "dd: €18.17",
  ]);
});

test("leaves the list unnamed when it has no label", async () => {
  const el = await sumLines({ lines: HOUR, totalLabel: "Total", total: "€18.17" });
  expect(list(el).hasAttribute("aria-label")).toBe(false);
});

test("puts a line's detail under its label, small and muted", async () => {
  const el = await sumLines({
    lines: [
      {
        label: "Corrected 30 Dec 2026",
        value: "+3 h",
        detail: "Stock count in August, on paper · Alex Morgan",
      },
      { label: "November 2026", value: "+5 h" },
    ],
    totalLabel: "Owed today",
    total: "8 h",
  });
  host.style.setProperty("--wt-color-text-muted", "rgb(25, 45, 60)");
  expect(read(el).slice(0, 2)).toEqual([
    "dt: Corrected 30 Dec 2026 Stock count in August, on paper · Alex Morgan",
    "dd: +3 h",
  ]);
  const details = list(el).querySelectorAll("small");
  expect(details).toHaveLength(1);
  const [term, value] = list(el).children;
  expect(details[0]!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    textBox(value!).bottom - 1,
  );
  expect(getComputedStyle(details[0]!).color).toBe("rgb(25, 45, 60)");
  expect(parseFloat(getComputedStyle(details[0]!).fontSize)).toBeLessThan(
    parseFloat(getComputedStyle(term!).fontSize),
  );
});

test("draws the total in bold under an unbroken line in the text colour, figures lined up at the end", async () => {
  const el = await sumLines({ lines: HOUR, totalLabel: "Total", total: "€18.17" });
  host.style.setProperty("--wt-color-text", "rgb(1, 2, 3)");
  host.style.setProperty("--wt-font-weight-bold", "800");
  const [label, total] = [...list(el).children].slice(-2) as [Element, Element];
  for (const part of [label, total]) {
    const style = getComputedStyle(part);
    expect(style.borderBlockStart).toBe("1px solid rgb(1, 2, 3)");
    expect(style.fontWeight).toBe("800");
  }
  expect(label.getBoundingClientRect().right).toBe(total.getBoundingClientRect().left);
  expect(label.getBoundingClientRect().top).toBe(total.getBoundingClientRect().top);
  const end = list(el).getBoundingClientRect().right;
  for (const figure of list(el).querySelectorAll("dd")) {
    expect(getComputedStyle(figure).fontVariantNumeric).toBe("tabular-nums");
    expect(textBox(figure).right).toBeCloseTo(end, 0);
  }
});

test.each([
  ["a line", "Seguridad Social que se paga por el tiempo de noche, 32,23 %", "Total"],
  ["the total", "Paid holidays", "Lo que cuesta de verdad una noche de esta persona"],
  ["one unbroken word", "x".repeat(80), "x".repeat(80)],
])("at 390 px a long label on %s wraps clear of its figure", async (_where, label, totalLabel) => {
  await page.viewport(390, 800);
  const el = await sumLines({
    lines: [HOUR[0]!, { label, value: "1.234,43 €" }],
    totalLabel,
    total: "1.246,43 €",
  });
  const parts = [...list(el).children];
  const oneLine = textBox(parts[1]!).height;
  let wrapped = 0;
  for (let index = 0; index < parts.length; index += 2) {
    const name = textBox(parts[index]!);
    const figure = textBox(parts[index + 1]!);
    expect(figure.left - name.right).toBeGreaterThanOrEqual(16);
    expect(figure.height).toBe(oneLine);
    if (name.height > oneLine * 1.5) wrapped += 1;
  }
  expect(wrapped).toBeGreaterThan(0);
  expect(list(el).scrollWidth).toBeLessThanOrEqual(list(el).clientWidth);
  expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
});

test("keeps a figure on one line in a space narrower than the figure", async () => {
  const el = await sumLines({
    lines: [{ label: "Pay", value: "1.234,43 €" }],
    totalLabel: "Total",
    total: "1.234,43 €",
  });
  const figure = list(el).querySelector("dd")!;
  const oneLine = textBox(figure).height;
  el.style.width = "40px";
  expect(textBox(figure).height).toBe(oneLine);
});

test("redraws when its lines and total change", async () => {
  const el = await sumLines({ lines: HOUR, totalLabel: "Total", total: "€18.17" });
  el.lines = [{ label: "Hourly wage", value: "€13.00" }];
  el.total = "€13.00";
  await el.updateComplete;
  expect(read(el)).toEqual(["dt: Hourly wage", "dd: €13.00", "dt: Total", "dd: €13.00"]);
});

test("shows hours without an empty total row", async () => {
  const el = await sumLines({ lines: [{ label: "Planned / contract", value: "34 / 30 h" }] });
  expect(read(el)).toEqual(["dt: Planned / contract", "dd: 34 / 30 h"]);
});

test("keeps a coloured note across both columns below the highlighted value", async () => {
  const el = await sumLines({
    lines: [
      {
        label: "Hours",
        value: "16 h",
        tone: "warning",
        detail: "Due in May",
        detailTone: "danger",
        detailAlign: "end",
      },
    ],
  });
  el.style.setProperty("--wt-space-2", "8px");
  el.style.setProperty("--wt-color-warning", "rgb(170, 80, 10)");
  el.style.setProperty("--wt-color-danger", "rgb(150, 30, 20)");
  const note = list(el).querySelector("small")!;
  expect.soft(getComputedStyle(list(el).querySelector("dd")!).color).toBe("rgb(170, 80, 10)");
  expect.soft(getComputedStyle(note).color).toBe("rgb(150, 30, 20)");
  expect(note.getBoundingClientRect().top).toBeCloseTo(
    list(el).querySelector("dd")!.getBoundingClientRect().bottom,
    0,
  );
  expect(note.clientWidth).toBe(list(el).clientWidth);
});
