import { afterEach, expect, it } from "vitest";
import { revealAddedRow } from "./row-text.js";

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

it("reveals the row again when its scroll ends, after what is above it grew during the scroll", async () => {
  const { area, row } = rows();
  const end = ended(area);
  revealAddedRow(row, () => true);
  await expect.poll(() => area.scrollTop, { interval: 1 }).toBeGreaterThan(100);
  area.firstElementChild!.setAttribute("style", "height: 110px");
  await end;
  await expect
    .poll(() => area.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom)
    .toBeCloseTo(0, 0);
});

it.each(["pointerdown", "touchstart"])(
  "%s stops the moving reveal and leaves the area where the person puts it",
  async (type) => {
    const { area, row } = rows();
    const destination = area.scrollHeight - area.clientHeight;
    revealAddedRow(row, () => true);
    await expect
      .poll(() => area.scrollTop > 0 && area.scrollTop < destination, { interval: 1 })
      .toBe(true);
    area.dispatchEvent(new Event(type));
    await frames(1);
    const stoppedAt = area.scrollTop;
    await frames(10);
    expect(area.scrollTop).toBe(stoppedAt);
    expect(stoppedAt).toBeLessThan(destination);

    const end = ended(area);
    area.scrollTop = 0;
    await end;
    await frames(10);
    expect(area.scrollTop).toBe(0);
  },
);

it("does not reveal the row again once it is no longer the dish to show", async () => {
  const { area, row } = rows();
  let current = true;
  revealAddedRow(row, () => current);
  await expect.poll(() => area.scrollTop, { interval: 1 }).toBeGreaterThan(0);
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
