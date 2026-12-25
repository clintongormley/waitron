import { afterEach, expect, it, onTestFinished } from "vitest";
import { html, render } from "lit";
import { currentLocale, setLocale } from "../i18n/t.js";
import { dishQuantityText } from "./dish-format.js";
import { areaTop, revealAddedRow, revealOpenBox, rowMore, rowTextStyles } from "./row-text.js";

afterEach(() => document.body.replaceChildren());

/** A 100 px area holding 30 rows of 40 px; `row` is the last. */
function rows() {
  const area = document.createElement("div");
  Object.assign(area.style, { height: "100px", overflowY: "auto" });
  for (let n = 0; n < 30; n++) {
    const row = document.createElement("div");
    row.style.height = "40px";
    area.append(row);
  }
  document.body.append(area);
  return { area, row: area.lastElementChild as HTMLElement };
}

const ended = (area: HTMLElement) =>
  new Promise<void>((resolve) =>
    area.addEventListener("scrollend", () => resolve(), { once: true }),
  );

const frames = async (count: number) => {
  for (let n = 0; n < count; n++) await new Promise((resolve) => requestAnimationFrame(resolve));
};

it("puts the newest dish in view before a later tap can land on a moving row", () => {
  const { area, row } = rows();
  expect(row.getBoundingClientRect().bottom).toBeGreaterThan(area.getBoundingClientRect().bottom);
  revealAddedRow(row, () => true);
  expect(row.getBoundingClientRect().bottom).toBeCloseTo(area.getBoundingClientRect().bottom, 0);
});

it("reveals the row again if the scroll area shrinks before scrollend", async () => {
  const { area, row } = rows();
  const end = ended(area);
  revealAddedRow(row, () => true);
  area.style.height = "70px";
  expect(row.getBoundingClientRect().bottom).toBeGreaterThan(area.getBoundingClientRect().bottom);
  await end;
  await expect
    .poll(() => area.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom)
    .toBeCloseTo(0, 0);
});

it.each(["pointerdown", "touchstart"])(
  "%s leaves the area where the person puts it when content later grows",
  async (type) => {
    const { area, row } = rows();
    area.style.overflowAnchor = "none";
    const shown = ended(area);
    revealAddedRow(row, () => true);
    await shown;
    area.dispatchEvent(new Event(type));
    const moved = ended(area);
    area.scrollTop = 0;
    await moved;
    area.firstElementChild!.setAttribute("style", "height: 110px");
    await frames(10);
    expect(area.scrollTop).toBe(0);
  },
);

it("does not reveal the row again once it is no longer the dish to show", async () => {
  const { area, row } = rows();
  let current = true;
  revealAddedRow(row, () => current);
  await frames(3);
  current = false;
  const end = ended(area);
  area.scrollTop = 0;
  await end;
  await frames(10);
  expect(area.scrollTop).toBe(0);
});

it("stops waiting for the scroll's end after 1.5 s", async () => {
  const { area, row } = rows();
  const shown = ended(area);
  area.scrollTop = area.scrollHeight;
  await shown;
  revealAddedRow(row, () => true);
  await new Promise((resolve) => setTimeout(resolve, 1600));
  const end = ended(area);
  area.scrollTop = 0;
  await end;
  await frames(10);
  expect(area.scrollTop).toBe(0);
});

/* Scroll anchoring is off here as it is in effect in the order when the anchor it picks sits above
   what grows: nothing then moves the row back. */
it("reveals the row again when what is above it grows after its scroll has ended", async () => {
  const { area, row } = rows();
  area.style.overflowAnchor = "none";
  const end = ended(area);
  revealAddedRow(row, () => true);
  await end;
  await frames(3);
  area.firstElementChild!.setAttribute("style", "height: 110px");
  await expect
    .poll(() => area.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom)
    .toBeCloseTo(0, 0);
});

it("leaves a scroll other code makes after the reveal while nothing above the row changes", async () => {
  const { area, row } = rows();
  const shown = ended(area);
  revealAddedRow(row, () => true);
  await shown;
  await frames(3);
  const end = ended(area);
  area.scrollTop = 0;
  await end;
  await frames(10);
  expect(area.scrollTop).toBe(0);
});

it("joins a row's second line into parts that each end in their dot, an icon part included", () => {
  const host = document.createElement("div");
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [rowTextStyles.styleSheet!];
  render(
    rowMore(["Medium", html`<wt-icon name="check" aria-hidden="true"></wt-icon>Served`, "Main"]),
    root,
  );
  const more = root.querySelector(".row-more")!;
  expect(more.textContent).toBe("Medium · Served · Main");
  const parts = [...more.children];
  expect(parts.map((part) => [part.className, part.textContent])).toEqual([
    ["dot-part", "Medium ·"],
    ["dot-part", "Served ·"],
    ["dot-part", "Main"],
  ]);
  expect(parts.map((part) => getComputedStyle(part).display)).toEqual(
    Array(3).fill("inline-block"),
  );
  expect(parts[1]!.querySelector('wt-icon[name="check"]')).not.toBeNull();
});

it("leaves a set menu's count of one blank and keeps any other count", () => {
  const original = currentLocale();
  setLocale("en");
  onTestFinished(() => setLocale(original));
  expect([
    dishQuantityText("Soup", "1.000"),
    dishQuantityText("Soup", "2.000"),
    dishQuantityText("Soup", "1.000", { unitName: { en: "kg" } }),
    dishQuantityText("Soup", "0.500", { unitName: { en: "kg" } }),
  ]).toEqual(["Soup", "Soup\u00a0×\u00a02", "Soup\u00a01\u00a0kg", "Soup\u00a00.5\u00a0kg"]);
});

/* The area shows 200 px, of which a 20 px clearance at its foot leaves 180. */
it.each([
  ["a tall row's first line at the top", 300, "line", "top", 0, ["box", "line"]],
  ["a short row's foot above the clearance", 60, "box", "bottom", 180, ["box"]],
  ["the rows under a short row", 60, "below", "bottom", 180, ["box", "line", "below"]],
  ["the whole of a short row opened at a part", 60, "box", "bottom", 180, ["part"]],
  ["the opened part of a tall row", 300, "part", "bottom", 180, ["part"]],
  ["a tall row's line before its opened part", 300, "line", "top", 0, ["part", "line"]],
] as const)("opening a row near the foot shows %s", async (_, height, name, edge, at, parts) => {
  const area = document.createElement("div");
  area.style.cssText = "height: 200px; overflow-y: auto";
  area.innerHTML = `<div class="box" style="height: ${height}px; margin-top: 400px; scroll-margin-block-end: 20px">
      <div class="line" style="height: 20px"></div>
      <div class="part" style="height: 20px; margin-top: ${height === 300 ? 220 : 0}px; scroll-margin-block-end: 20px"></div>
    </div><div class="below" style="height: 40px"></div><div style="height: 400px"></div>`;
  document.body.append(area);
  const find = (part: string | undefined) => area.querySelector(`.${part}`) ?? undefined;
  const end = ended(area);
  revealOpenBox(find("box")!, area, find(parts[0]), find(parts[1]), find(parts[2]));
  await end;
  expect(find(name)!.getBoundingClientRect()[edge] - areaTop(area)).toBeCloseTo(at, 0);
});
