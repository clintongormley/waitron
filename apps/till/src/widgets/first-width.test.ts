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

function watching(first: Element | null) {
  const host = {
    addController: vi.fn(),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
  };
  const found = { element: first };
  const firstWidth = new FirstWidth(host, () => found.element);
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
