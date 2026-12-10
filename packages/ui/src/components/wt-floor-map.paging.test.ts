import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { commands, userEvent } from "vitest/browser";
import { cleanup, mountInShadowRoot } from "../test-helpers.js";
import { applyTokens } from "../tokens/index.js";
import type { FloorMapTable, WtFloorMap } from "./wt-floor-map.js";
import "./wt-floor-map.js";

const t1: FloorMapTable = {
  id: "t1",
  label: "T1",
  placement: { x: 10, y: 5, width: 6, height: 6, shape: "rect", rotation: 0 },
  fill: "free",
  outline: null,
  pulse: null,
  cue: null,
  joinId: null,
  description: "Free",
};

const patio = { name: "Patio", tables: [] };
const bar = { name: "Bar", tables: [] };

afterEach(cleanup);

async function map(reducedMotion: boolean): Promise<WtFloorMap> {
  const el = (await mountInShadowRoot(
    '<wt-floor-map style="width: 600px; height: 300px"></wt-floor-map>',
  )) as WtFloorMap;
  applyTokens((el.getRootNode() as ShadowRoot).host as HTMLElement);
  const show = document.createElement("style");
  show.textContent = "wt-floor-map::part(page-hint) { display: inline-flex; }";
  el.getRootNode().appendChild(show);
  el.reducedMotion = reducedMotion;
  el.tables = [t1];
  el.swipeZones = { previous: patio, next: bar };
  await new Promise(requestAnimationFrame);
  await el.updateComplete;
  return el;
}

const arrow = (el: WtFloorMap, side: "previous" | "next") =>
  el.shadowRoot!.querySelector<HTMLButtonElement>(`button[part="page-hint"][data-page-${side}]`)!;
const content = (el: WtFloorMap) => el.shadowRoot!.querySelector<HTMLElement>(".map-content")!;
const slideFrames = (el: WtFloorMap) =>
  content(el)
    .getAnimations()
    .map((slide) =>
      (slide.effect as KeyframeEffect).getKeyframes().map(({ transform }) => transform),
    );

it("names each arrow after the room it goes to, by the copy or by default", async () => {
  const el = await map(true);
  expect(arrow(el, "previous").getAttribute("aria-label")).toBe("Previous: Patio");
  expect(arrow(el, "next").getAttribute("aria-label")).toBe("Next: Bar");
  el.copy = { ...el.copy, pagePrevious: "Anterior: {zone}", pageNext: "Siguiente: {zone}" };
  await el.updateComplete;
  expect(arrow(el, "previous").getAttribute("aria-label")).toBe("Anterior: Patio");
  expect(arrow(el, "next").getAttribute("aria-label")).toBe("Siguiente: Bar");
  el.swipeZones = { previous: patio, next: { name: "Sala $&", tables: [] } };
  await el.updateComplete;
  expect(arrow(el, "next").getAttribute("aria-label")).toBe("Siguiente: Sala $&");
});

it("draws each arrow's icon in the muted text colour", async () => {
  const el = await map(true);
  const sample = document.createElement("span");
  el.parentNode!.appendChild(sample);
  const colour = (token: string) => {
    sample.style.color = `var(${token})`;
    return getComputedStyle(sample).color;
  };
  expect(colour("--wt-color-text-muted")).not.toBe(colour("--wt-color-text"));
  for (const side of ["previous", "next"] as const) {
    expect(getComputedStyle(arrow(el, side).querySelector("wt-icon")!).color).toBe(
      colour("--wt-color-text-muted"),
    );
  }
});

it("a tapped arrow pages as a swipe does, the room sliding in from its side", async () => {
  await commands.emulateReducedMotion("no-preference");
  onTestFinished(() => commands.emulateReducedMotion(null));
  const el = await map(false);
  const pages = vi.fn((event: Event) => event.preventDefault());
  el.addEventListener("wt-floor-map-page", pages);

  await userEvent.click(arrow(el, "next"));
  expect(pages).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { direction: 1 } }),
  );
  el.fitKey = "bar";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([["translateX(600px)", "none"]]);
  await content(el).getAnimations()[0]!.finished;

  await userEvent.click(arrow(el, "previous"));
  expect(pages).toHaveBeenLastCalledWith(expect.objectContaining({ detail: { direction: -1 } }));
  el.fitKey = "patio";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([["translateX(-600px)", "none"]]);
});

const preview = (el: WtFloorMap) => el.shadowRoot!.querySelector("[data-swipe-preview]");

it("while the next room slides in, the room left behind slides off on the other side", async () => {
  await commands.emulateReducedMotion("no-preference");
  onTestFinished(() => commands.emulateReducedMotion(null));
  const el = await map(false);
  el.addEventListener("wt-floor-map-page", (event) => event.preventDefault());

  arrow(el, "next").click();
  el.fitKey = "bar";
  el.swipeZones = { previous: { name: "Garden", tables: [] }, next: patio };
  await el.updateComplete;
  expect(preview(el)?.hasAttribute("data-preview-previous")).toBe(true);
  expect(preview(el)?.textContent?.trim()).toBe("Garden");
  const slide = content(el).getAnimations()[0]!;
  expect(slide.effect!.getTiming().duration).toBe(
    parseFloat(getComputedStyle(el).getPropertyValue("--wt-duration-page")),
  );
  await slide.finished;
  await expect.poll(() => preview(el)).toBeNull();

  arrow(el, "previous").click();
  el.fitKey = "garden";
  await el.updateComplete;
  expect(preview(el)?.hasAttribute("data-preview-previous")).toBe(false);
  expect(preview(el)?.textContent?.trim()).toBe("Patio");
});

it("in reduced motion a paged room draws no room left behind", async () => {
  const el = await map(true);
  el.addEventListener("wt-floor-map-page", (event) => event.preventDefault());
  arrow(el, "next").click();
  el.fitKey = "bar";
  await el.updateComplete;
  expect(preview(el)).toBeNull();
});

it("in reduced motion a tapped arrow pages without sliding", async () => {
  const el = await map(true);
  const pages = vi.fn((event: Event) => event.preventDefault());
  el.addEventListener("wt-floor-map-page", pages);
  arrow(el, "previous").click();
  expect(pages).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ detail: { direction: -1 } }),
  );
  el.fitKey = "patio";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([]);
});

it("an arrow nobody pages for leaves the map still", async () => {
  await commands.emulateReducedMotion("no-preference");
  onTestFinished(() => commands.emulateReducedMotion(null));
  const el = await map(false);
  const pages = vi.fn();
  el.addEventListener("wt-floor-map-page", pages);
  arrow(el, "next").click();
  expect(pages).toHaveBeenCalledOnce();
  el.fitKey = "elsewhere";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([]);
});

it("draws an arrow only on a side with a room, and none without rooms", async () => {
  const el = await map(true);
  el.swipeZones = { previous: undefined, next: bar };
  await el.updateComplete;
  expect(arrow(el, "previous")).toBeNull();
  expect(arrow(el, "next")).not.toBeNull();
  el.swipeZones = null;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector('[part="page-hint"]')).toBeNull();
});

it("a tap on an arrow opens no table", async () => {
  const el = await map(true);
  const taps = vi.fn();
  el.addEventListener("wt-table-tap", taps);
  await userEvent.click(arrow(el, "next"));
  expect(taps).not.toHaveBeenCalled();
});

function touch(target: EventTarget, type: string, x: number, y: number): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      composed: true,
      pointerId: 1,
      pointerType: "touch",
      clientX: x,
      clientY: y,
    }),
  );
}

async function moving(): Promise<WtFloorMap> {
  await commands.emulateReducedMotion("no-preference");
  onTestFinished(() => commands.emulateReducedMotion(null));
  return map(false);
}

const pageMs = (el: WtFloorMap) =>
  parseFloat(getComputedStyle(el).getPropertyValue("--wt-duration-page"));

it("slideAway slides the room off as the room on that side slides in, calls back, and rests if the room stays", async () => {
  const el = await moving();
  const done = vi.fn();
  const ended = new Promise<void>((resolve) => el.slideAway(1, done.mockImplementation(resolve)));
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([["translateX(0px)", "translateX(-600px)"]]);
  const slide = content(el).getAnimations()[0]!;
  expect(slide.effect!.getTiming().duration).toBeCloseTo(pageMs(el));
  expect(preview(el)?.hasAttribute("data-preview-previous")).toBe(false);
  expect(preview(el)?.textContent?.trim()).toBe("Bar");
  expect(done).not.toHaveBeenCalled();
  await ended;
  expect(content(el).style.transform).toBe("translateX(-600px)");
  expect(preview(el)?.textContent?.trim()).toBe("Bar");
  await twoFrames();
  expect(done).toHaveBeenCalledOnce();
  expect(content(el).style.transform).toBe("");
  expect(preview(el)).toBeNull();
});

it("a swipe whose listener slides the room away carries on from where the finger let go", async () => {
  const el = await moving();
  const done = vi.fn();
  el.addEventListener("wt-floor-map-page", (event) => {
    event.preventDefault();
    el.slideAway((event as CustomEvent<{ direction: -1 | 1 }>).detail.direction, done);
  });
  const plan = el.shadowRoot!.querySelector('[role="group"]')!;
  const { top, bottom } = plan.getBoundingClientRect();
  const y = (top + bottom) / 2;
  touch(plan, "pointerdown", 300, y);
  touch(window, "pointermove", 380, y);
  touch(window, "pointerup", 380, y);
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([["translateX(80px)", "translateX(600px)"]]);
  expect(content(el).getAnimations()[0]!.effect!.getTiming().duration).toBeCloseTo(
    (pageMs(el) * 520) / 600,
  );
  expect(preview(el)?.hasAttribute("data-preview-previous")).toBe(true);
  expect(preview(el)?.textContent?.trim()).toBe("Patio");
  await content(el).getAnimations()[0]!.finished;
  await expect.poll(() => done.mock.calls.length).toBe(1);
  el.fitKey = "elsewhere";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([]);
  expect(content(el).style.transform).toBe("");
});

it("in reduced motion slideAway calls back at once and leaves the map still", async () => {
  const el = await map(true);
  const done = vi.fn();
  el.slideAway(1, done);
  expect(done).toHaveBeenCalledOnce();
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([]);
  expect(preview(el)).toBeNull();
});

/** Where the map's content shows now, px along. */
const shownX = (el: WtFloorMap) =>
  new DOMMatrixReadOnly(getComputedStyle(content(el)).transform).m41;

/** Starts `slide` and moves it a third of its way on; where the map then shows. */
async function partWay(el: WtFloorMap, slide: () => void): Promise<number> {
  slide();
  await el.updateComplete;
  const [animation] = content(el).getAnimations();
  animation!.currentTime = (animation!.effect!.getTiming().duration as number) / 3;
  return shownX(el);
}

const plan = (el: WtFloorMap) => el.shadowRoot!.querySelector('[role="group"]')!;

/** The pages the map asks for, each taken. */
function pagesOf(el: WtFloorMap): number[] {
  const pages: number[] = [];
  el.addEventListener("wt-floor-map-page", (event) => {
    event.preventDefault();
    pages.push((event as CustomEvent<{ direction: -1 | 1 }>).detail.direction);
  });
  return pages;
}

it("a touch during a slide holds the map where it shows, and a drag moves it on from there", async () => {
  const el = await moving();
  const pages = pagesOf(el);
  const at = await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  expect(at).toBeGreaterThan(200);
  touch(plan(el), "pointerdown", 300, 150);
  expect(slideFrames(el)).toEqual([]);
  expect(shownX(el)).toBeCloseTo(at, 0);
  touch(window, "pointermove", 270, 150);
  touch(window, "pointermove", 200, 150);
  expect(shownX(el)).toBeCloseTo(at - 100, 0);
  await el.updateComplete;
  expect(preview(el)?.hasAttribute("data-preview-previous")).toBe(true);
  touch(window, "pointerup", 200, 150);
  await el.updateComplete;
  const [[from, to]] = slideFrames(el) as [[string, string]];
  expect(parseFloat(from.slice("translateX(".length))).toBeCloseTo(at - 100, 0);
  expect(to).toBe("none");
  expect(pages).toEqual([]);
});

it("a drag on a held slide that brings the room on its side further in pages to it", async () => {
  const el = await moving();
  const pages = pagesOf(el);
  const at = await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  touch(plan(el), "pointerdown", 300, 150);
  touch(window, "pointermove", 330, 150);
  touch(window, "pointermove", 380, 150);
  expect(shownX(el)).toBeCloseTo(at + 80, 0);
  touch(window, "pointerup", 380, 150);
  expect(pages).toEqual([-1]);
});

it("a drag that takes a held slide to the map's edge pages by how far the map moved", async () => {
  const el = await moving();
  const pages = pagesOf(el);
  const at = await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  // Further across than down, though the map itself moves less far across than the finger goes down.
  expect(600 - at).toBeLessThan(300);
  touch(plan(el), "pointerdown", 100, 0);
  touch(window, "pointermove", 500, 300);
  touch(window, "pointerup", 500, 300);
  expect(pages).toEqual([-1]);

  el.slideIn(1);
  el.fitKey = "garden";
  await el.updateComplete;
  const [slide] = content(el).getAnimations();
  slide!.currentTime = 0;
  // The map is already a whole width along, so a drag further that way cannot move it.
  touch(plan(el), "pointerdown", 100, 150);
  touch(window, "pointermove", 200, 150);
  touch(window, "pointerup", 200, 150);
  expect(pages).toEqual([-1]);
  expect(slideFrames(el)).toEqual([["translateX(600px)", "none"]]);
});

it("a table held during a slide lets the slide carry on, and drags only on a map at rest", async () => {
  const el = await moving();
  const drops: unknown[] = [];
  el.addEventListener("wt-table-drag-end", (event) => drops.push((event as CustomEvent).detail));
  await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  // The tables draw a frame after a new room; the slide is put back a third of its way on after it.
  await new Promise(requestAnimationFrame);
  const at = await partWay(el, () => {});
  expect(at).toBeGreaterThan(200);
  const mouse = (target: EventTarget, type: string, x: number, y: number) =>
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        composed: true,
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
        clientX: x,
        clientY: y,
      }),
    );
  /** Drags the table down by mouse, short of letting go; the point to let go at. */
  const dragTable = (): [number, number] => {
    const table = el.shadowRoot!.querySelector('[data-table-id="t1"]')!;
    const { left, right, top, bottom } = table.getBoundingClientRect();
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    mouse(table, "pointerdown", x, y);
    mouse(window, "pointermove", x, y + 40);
    mouse(window, "pointermove", x, y + 80);
    return [x, y + 80];
  };
  const [x, y] = dragTable();
  expect(slideFrames(el)).toHaveLength(1);
  const [[from, to]] = slideFrames(el) as [[string, string]];
  expect(parseFloat(from.slice("translateX(".length))).toBeCloseTo(at, 0);
  expect(to).toBe("none");
  mouse(window, "pointerup", x, y);
  expect(drops).toEqual([]);
  await content(el).getAnimations()[0]!.finished;
  mouse(window, "pointerup", ...dragTable());
  expect(drops).toHaveLength(1);
});

it("a quick swipe from a table held during a slide leaves the slide carrying on", async () => {
  const el = await moving();
  await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  await new Promise(requestAnimationFrame);
  await partWay(el, () => {});
  const table = el.shadowRoot!.querySelector('[data-table-id="t1"]')!;
  const { left, right, top, bottom } = table.getBoundingClientRect();
  const [x, y] = [(left + right) / 2, (top + bottom) / 2];
  touch(table, "pointerdown", x, y);
  const carried = content(el).getAnimations();
  expect(carried).toHaveLength(1);
  touch(window, "pointermove", x - 60, y);
  touch(window, "pointerup", x - 60, y);
  await el.updateComplete;
  const after = content(el).getAnimations();
  expect(after).toHaveLength(1);
  expect(after[0] === carried[0]).toBe(true);
  expect(preview(el)?.hasAttribute("data-preview-previous")).toBe(true);
});

it("a slower swipe from a table held during a slide leaves the map at rest once the slide ends", async () => {
  const el = await moving();
  await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  await new Promise(requestAnimationFrame);
  await partWay(el, () => {});
  const table = el.shadowRoot!.querySelector('[data-table-id="t1"]')!;
  const { left, right, top, bottom } = table.getBoundingClientRect();
  const [x, y] = [(left + right) / 2, (top + bottom) / 2];
  touch(table, "pointerdown", x, y);
  const [carried] = content(el).getAnimations();
  touch(window, "pointermove", x - 30, y);
  await carried!.finished;
  touch(window, "pointermove", x - 60, y);
  expect(shownX(el)).toBeCloseTo(0, 0);
  touch(window, "pointerup", x - 60, y);
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([]);
});

it("a slide away or a slide in started during a slide starts from where the map shows", async () => {
  const el = await moving();
  const at = await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  el.slideAway(1, () => {});
  const [[away]] = slideFrames(el) as [[string]];
  expect(parseFloat(away.slice("translateX(".length))).toBeCloseTo(at, 0);

  el.fitKey = "garden";
  await el.updateComplete;
  const back = await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  el.slideIn(-1);
  el.fitKey = "patio";
  await el.updateComplete;
  const [[from, to]] = slideFrames(el) as [[string, string]];
  expect(parseFloat(from.slice("translateX(".length))).toBeCloseTo(back - 600, 0);
  expect(to).toBe("none");
});

for (const [side, direction] of [
  ["next", 1],
  ["previous", -1],
] as const) {
  it(`the ${side} arrow tapped during a slide brings the next room in from where the map shows`, async () => {
    const el = await moving();
    const pages = pagesOf(el);
    const at = await partWay(el, () => {
      el.slideIn(1);
      el.fitKey = "bar";
    });
    expect(at).toBeGreaterThan(100);
    arrow(el, side).click();
    expect(pages).toEqual([direction]);
    el.fitKey = "after";
    await el.updateComplete;
    const [[from, to]] = slideFrames(el) as [[string, string]];
    expect(parseFloat(from.slice("translateX(".length))).toBeCloseTo(direction * 600 + at, 0);
    expect(to).toBe("none");
  });
}

it("an arrow nobody pages for during a slide lets the slide carry on", async () => {
  const el = await moving();
  const at = await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  arrow(el, "next").click();
  const [slide] = content(el).getAnimations();
  expect(slide?.playState).toBe("running");
  expect(shownX(el)).toBeGreaterThan(at / 2);
  await slide!.finished;
  expect(shownX(el)).toBe(0);
});

it("the arrows stand still while the rooms slide", async () => {
  const el = await moving();
  const places = () =>
    (["previous", "next"] as const).map((side) => arrow(el, side).getBoundingClientRect().left);
  const rest = places();
  const at = await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  expect(at).toBeGreaterThan(100);
  expect(places()).toEqual(rest);
});

it("a room that slides in past the one being slid away to follows it a whole width behind", async () => {
  const el = await moving();
  const at = await partWay(el, () => el.slideAway(1, () => {}));
  el.slideIn(1);
  el.fitKey = "after";
  await el.updateComplete;
  const [[from, to]] = slideFrames(el) as [[string, string]];
  expect(parseFloat(from.slice("translateX(".length))).toBeCloseTo(1200 + at, 0);
  expect(to).toBe("none");
});

it("a held slide whose touch is cancelled carries on from where it was held", async () => {
  const el = await moving();
  const at = await partWay(el, () => {
    el.slideIn(1);
    el.fitKey = "bar";
  });
  touch(plan(el), "pointerdown", 300, 150);
  touch(window, "pointercancel", 300, 150);
  await el.updateComplete;
  const [[from, to]] = slideFrames(el) as [[string, string]];
  expect(parseFloat(from.slice("translateX(".length))).toBeCloseTo(at, 0);
  expect(to).toBe("none");
});

it("a tap during a slide lets it carry on to where it was going", async () => {
  const el = await moving();
  const at = await partWay(el, () => {
    el.slideIn(-1);
    el.fitKey = "patio";
  });
  expect(at).toBeLessThan(-200);
  touch(plan(el), "pointerdown", 300, 150);
  expect(shownX(el)).toBeCloseTo(at, 0);
  touch(window, "pointerup", 300, 150);
  await el.updateComplete;
  const [[from, to]] = slideFrames(el) as [[string, string]];
  expect(parseFloat(from.slice("translateX(".length))).toBeCloseTo(at, 0);
  expect(to).toBe("none");
  expect(content(el).getAnimations()[0]!.effect!.getTiming().duration).toBeCloseTo(
    (pageMs(el) * -at) / 600,
  );
  expect(preview(el)?.hasAttribute("data-preview-previous")).toBe(false);
});

it("a slide away a tap holds carries on off and calls back; one dragged back rests and never does", async () => {
  const el = await moving();
  const tapped = vi.fn();
  const at = await partWay(el, () => el.slideAway(1, tapped));
  expect(at).toBeLessThan(-200);
  touch(plan(el), "pointerdown", 300, 150);
  expect(shownX(el)).toBeCloseTo(at, 0);
  touch(window, "pointerup", 300, 150);
  await el.updateComplete;
  const [[from, to]] = slideFrames(el) as [[string, string]];
  expect(parseFloat(from.slice("translateX(".length))).toBeCloseTo(at, 0);
  expect(to).toBe("translateX(-600px)");
  expect(tapped).not.toHaveBeenCalled();
  await content(el).getAnimations()[0]!.finished;
  await expect.poll(() => tapped.mock.calls.length).toBe(1);

  el.fitKey = "bar";
  await el.updateComplete;
  const pages = pagesOf(el);
  const dragged = vi.fn();
  const back = await partWay(el, () => el.slideAway(1, dragged));
  touch(plan(el), "pointerdown", 300, 150);
  touch(window, "pointermove", 350, 150);
  touch(window, "pointermove", 400, 150);
  touch(window, "pointerup", 400, 150);
  await el.updateComplete;
  const [[start, end]] = slideFrames(el) as [[string, string]];
  expect(parseFloat(start.slice("translateX(".length))).toBeCloseTo(back + 100, 0);
  expect(end).toBe("none");
  await content(el).getAnimations()[0]!.finished;
  await new Promise(requestAnimationFrame);
  expect(shownX(el)).toBe(0);
  expect(dragged).not.toHaveBeenCalled();
  expect(pages).toEqual([]);
});

const startOf = (el: WtFloorMap) =>
  parseFloat((slideFrames(el) as [[string]])[0][0].slice("translateX(".length));
const twoFrames = async () => {
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
};

for (const held of [false, true]) {
  it(`slideBack the other way brings a room ${held ? "a touch holds part way off" : "sliding away"} back to rest, and it never calls back`, async () => {
    const el = await moving();
    const done = vi.fn();
    const at = await partWay(el, () => el.slideAway(1, done));
    expect(at).toBeLessThan(-200);
    if (held) touch(plan(el), "pointerdown", 300, 150);
    expect(el.slideBack(1)).toBe(false);
    expect(el.slideBack(-1)).toBe(true);
    await el.updateComplete;
    expect(startOf(el)).toBeCloseTo(at, 0);
    expect(slideFrames(el)[0]![1]).toBe("none");
    expect(preview(el)?.textContent?.trim()).toBe("Bar");
    const [back] = content(el).getAnimations();
    if (held) touch(window, "pointerup", 300, 150);
    expect(content(el).getAnimations()[0] === back).toBe(true);
    expect([el.slideBack(-1), el.slideBack(1)]).toEqual([false, false]);
    await back!.finished;
    await expect.poll(() => preview(el)).toBeNull();
    expect(shownX(el)).toBe(0);
    await twoFrames();
    expect(done).not.toHaveBeenCalled();
  });
}

it("slideBack answers false for a map at rest, a room sliding in and a slide away that has ended", async () => {
  const el = await moving();
  const back = () => [el.slideBack(-1), el.slideBack(1)];
  expect(back()).toEqual([false, false]);
  el.slideIn(1);
  el.fitKey = "bar";
  await el.updateComplete;
  const [entering] = content(el).getAnimations();
  expect(back()).toEqual([false, false]);
  expect(content(el).getAnimations()[0] === entering).toBe(true);
  entering!.finish();
  const ended = new Promise<void>((resolve) => el.slideAway(1, resolve));
  content(el).getAnimations()[0]!.finish();
  await ended;
  expect(back()).toEqual([false, false]);
  expect(shownX(el)).toBe(-600);
  await twoFrames();
  expect(back()).toEqual([false, false]);
  expect(shownX(el)).toBe(0);
});

it("a room its slide away calls back for slides in undisturbed", async () => {
  const el = await moving();
  const changed = new Promise<void>((resolve) =>
    el.slideAway(1, () => {
      el.slideIn(-1);
      el.fitKey = "elsewhere";
      resolve();
    }),
  );
  content(el).getAnimations()[0]!.finish();
  await changed;
  await el.updateComplete;
  const [entering] = content(el).getAnimations();
  expect(slideFrames(el)).toEqual([["translateX(-1200px)", "none"]]);
  await twoFrames();
  expect(content(el).getAnimations()[0] === entering).toBe(true);
  expect(preview(el)).not.toBeNull();
});

it("slidingAway names the side a running or held slide away brings in, and 0 for anything else", async () => {
  const el = await moving();
  expect(el.slidingAway).toBe(0);
  el.slideIn(1);
  el.fitKey = "bar";
  await el.updateComplete;
  expect(el.slidingAway).toBe(0);
  content(el).getAnimations()[0]!.finish();
  for (const direction of [-1, 1] as const) {
    await partWay(el, () => el.slideAway(direction, () => {}));
    expect(el.slidingAway).toBe(direction);
    touch(plan(el), "pointerdown", 300, 150);
    expect(el.slidingAway).toBe(direction);
    touch(window, "pointerup", 300, 150);
    expect(el.slidingAway).toBe(direction);
  }
  el.slideBack(-1);
  expect(el.slidingAway).toBe(0);
});

for (const [drag, travel] of [
  ["on towards the room it brings in", -100],
  ["back past rest", 350],
] as const) {
  it(`a held slide away dragged ${drag} asks for the page as no longer sliding away, and never calls back`, async () => {
    const el = await moving();
    const done = vi.fn();
    const asked: number[][] = [];
    el.addEventListener("wt-floor-map-page", (event) => {
      event.preventDefault();
      asked.push([(event as CustomEvent<{ direction: -1 | 1 }>).detail.direction, el.slidingAway]);
    });
    const at = await partWay(el, () => el.slideAway(1, done));
    touch(plan(el), "pointerdown", 300, 150);
    touch(window, "pointermove", 300 + travel / 2, 150);
    touch(window, "pointermove", 300 + travel, 150);
    touch(window, "pointerup", 300 + travel, 150);
    const direction = -Math.sign(travel);
    expect(asked).toEqual([[direction, 0]]);
    expect(el.slidingAway).toBe(0);
    expect(slideFrames(el)).toEqual([]);
    el.fitKey = "after";
    await el.updateComplete;
    expect(startOf(el)).toBeCloseTo(direction * 600 + at + travel, 0);
    content(el).getAnimations()[0]!.finish();
    await twoFrames();
    expect(shownX(el)).toBe(0);
    expect(done).not.toHaveBeenCalled();
  });
}

it("a held slide away dragged on when nobody pages for it slides back to rest and never calls back", async () => {
  const el = await moving();
  const done = vi.fn();
  const at = await partWay(el, () => el.slideAway(1, done));
  touch(plan(el), "pointerdown", 300, 150);
  touch(window, "pointermove", 250, 150);
  touch(window, "pointermove", 200, 150);
  touch(window, "pointerup", 200, 150);
  expect(startOf(el)).toBeCloseTo(at - 100, 0);
  expect(slideFrames(el)[0]![1]).toBe("none");
  content(el).getAnimations()[0]!.finish();
  await twoFrames();
  expect(shownX(el)).toBe(0);
  expect(done).not.toHaveBeenCalled();
});

it("slideBack before an ended slide away has called back keeps the room, and it never calls back", async () => {
  const el = await moving();
  const done = vi.fn();
  await partWay(el, () => el.slideAway(1, done));
  content(el).getAnimations()[0]!.finish();
  expect(el.slideBack(-1)).toBe(true);
  await twoFrames();
  expect(done).not.toHaveBeenCalled();
  expect(shownX(el)).toBe(0);
  expect(preview(el)).toBeNull();
});

it("an arrow whose listener slides the room back leaves the next room to open without a slide", async () => {
  const el = await moving();
  const done = vi.fn();
  el.addEventListener("wt-floor-map-page", (event) => {
    event.preventDefault();
    const { direction } = (event as CustomEvent<{ direction: -1 | 1 }>).detail;
    if (!el.slideBack(direction)) el.slideAway(direction, done);
  });
  await partWay(el, () => arrow(el, "next").click());
  arrow(el, "previous").click();
  const [back] = content(el).getAnimations();
  expect(slideFrames(el)[0]![1]).toBe("none");
  back!.finish();
  await expect.poll(() => preview(el)).toBeNull();
  el.fitKey = "chosen";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([]);
  expect(done).not.toHaveBeenCalled();
});

it("slideBack once motion is reduced puts the map at rest, and a later touch leaves it there", async () => {
  const el = await moving();
  const done = vi.fn();
  await partWay(el, () => el.slideAway(1, done));
  el.reducedMotion = true;
  expect(el.slideBack(-1)).toBe(true);
  expect(slideFrames(el)).toEqual([]);
  expect(shownX(el)).toBe(0);
  touch(plan(el), "pointerdown", 300, 150);
  touch(window, "pointerup", 300, 150);
  expect(done).not.toHaveBeenCalled();
});

it("a slide away cut short by a new room never calls back", async () => {
  const el = await moving();
  const replaced = vi.fn();
  el.slideAway(-1, replaced);
  el.fitKey = "elsewhere";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([]);
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);
  expect(replaced).not.toHaveBeenCalled();
});

it("slideIn brings the next room in from that side, unless a page already set where from", async () => {
  const el = await moving();
  el.slideIn(-1);
  el.fitKey = "patio";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([["translateX(-600px)", "none"]]);
  expect(content(el).getAnimations()[0]!.effect!.getTiming().duration).toBeCloseTo(pageMs(el));
  expect(preview(el)?.hasAttribute("data-preview-previous")).toBe(false);

  el.addEventListener("wt-floor-map-page", (event) => event.preventDefault());
  content(el).getAnimations()[0]!.finish();
  arrow(el, "next").click();
  el.slideIn(-1);
  el.fitKey = "bar";
  await el.updateComplete;
  expect(slideFrames(el)).toEqual([["translateX(600px)", "none"]]);
});
