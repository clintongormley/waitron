import { afterEach, expect, it, vi } from "vitest";
import { FirstWidth } from "./first-width.js";

const boxes: HTMLElement[] = [];
afterEach(() => {
  for (const box of boxes.splice(0)) box.remove();
});

function boxOf(width: number, parent: HTMLElement = document.body): HTMLElement {
  const box = document.createElement("div");
  Object.assign(box.style, { width: `${width}px`, height: "10px" });
  parent.append(box);
  boxes.push(box);
  return box;
}

function watching(first: Element | null, others?: () => readonly Element[]) {
  const host = {
    addController: vi.fn(),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
  };
  const found = { element: first };
  const firstWidth = new FirstWidth(host, () => found.element, others);
  firstWidth.hostUpdated();
  return { host, found, firstWidth };
}

/** Resolves once `box` has been measured, before the next frame: observers answer in the order they
 * were made. */
const measured = (box: Element) =>
  new Promise<void>((resolve) => {
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      resolve();
    });
    observer.observe(box);
  });
const frames = async () => {
  for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
};

it("redraws with the width in the frame after the one that measured it", async () => {
  const box = boxOf(200);
  const { host, firstWidth } = watching(box);
  await measured(box);
  expect([firstWidth.width, host.requestUpdate.mock.calls.length]).toEqual([undefined, 0]);
  await frames();
  expect([firstWidth.width, host.requestUpdate.mock.calls.length]).toEqual([200, 1]);
});

it("drops a width measured just before the host left the page", async () => {
  const box = boxOf(200);
  const { host, firstWidth } = watching(box);
  await measured(box);
  firstWidth.hostDisconnected();
  await frames();
  expect([firstWidth.width, host.requestUpdate.mock.calls.length]).toEqual([undefined, 0]);
});

it("drops a width measured just before another element took its place", async () => {
  const box = boxOf(200);
  const { host, found, firstWidth } = watching(box);
  await measured(box);
  found.element = boxOf(0, box);
  firstWidth.hostUpdated();
  await frames();
  expect([firstWidth.width, host.requestUpdate.mock.calls.length]).toEqual([undefined, 0]);
});

it("gives the width and the heights of other elements in one redraw, and follows each height", async () => {
  const [box, page, name] = [boxOf(200), boxOf(300), boxOf(50)];
  page.style.height = "400px";
  const { host, firstWidth } = watching(box, () => [page, name]);
  await measured(name);
  await frames();
  expect([firstWidth.width, firstWidth.heights]).toEqual([200, [400, 10]]);
  expect(host.requestUpdate).toHaveBeenCalledTimes(1);
  page.style.height = "150px";
  await frames();
  expect([firstWidth.width, firstWidth.heights]).toEqual([200, [150, 10]]);
  expect(host.requestUpdate).toHaveBeenCalledTimes(2);
});

it("keeps the last width and heights while the screen is hidden", async () => {
  const [box, page] = [boxOf(200), boxOf(300)];
  const { host, firstWidth } = watching(box, () => [page]);
  await frames();
  box.style.display = "none";
  page.style.display = "none";
  await frames();
  expect([firstWidth.width, firstWidth.heights]).toEqual([200, [10]]);
  expect(host.requestUpdate).toHaveBeenCalledTimes(1);
  box.style.display = "";
  page.style.display = "";
  page.style.height = "20px";
  await frames();
  expect([firstWidth.width, firstWidth.heights]).toEqual([200, [20]]);
});

it("takes up another element's height once it is there", async () => {
  const [box, page] = [boxOf(200), boxOf(300)];
  const others: HTMLElement[] = [];
  const { firstWidth } = watching(box, () => others);
  await frames();
  expect(firstWidth.heights).toEqual([]);
  others.push(page);
  firstWidth.hostUpdated();
  await frames();
  expect([firstWidth.width, firstWidth.heights]).toEqual([200, [10]]);
});
