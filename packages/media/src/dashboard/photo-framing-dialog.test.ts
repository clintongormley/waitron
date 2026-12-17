import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import { currentLocale, setLocale } from "@waitron/dashboard-kit";
import "./image-library.js";

let el: HTMLElementTagNameMap["media-photo-framing-dialog"];
let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en");
});
afterEach(() => {
  el?.remove();
  setLocale(locale);
  vi.restoreAllMocks();
});
async function mount(framing = { x: 5000, y: 5000, zoom: 100 }) {
  const c = document.createElement("canvas");
  c.width = 800;
  c.height = 400;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "red";
  ctx.fillRect(0, 0, 400, 400);
  ctx.fillStyle = "blue";
  ctx.fillRect(400, 0, 400, 400);
  el = document.createElement("media-photo-framing-dialog");
  el.source = c.toDataURL();
  el.framing = framing;
  applyTokens(el);
  document.body.append(el);
  await el.updateComplete;
  expect(el.shadowRoot?.querySelector("wt-modal")).toBeInstanceOf(HTMLElement);
  await el.shadowRoot!.querySelector("wt-modal")!.updateComplete;
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("[data-test=lists]")
        ?.shadowRoot?.querySelector("canvas")
        ?.getAttribute("data-loaded"),
    ).toBe("true"),
  );
  return el.shadowRoot!;
}
function pixel(c: HTMLCanvasElement, x: number) {
  return [...c.getContext("2d")!.getImageData(x, Math.floor(c.height / 2), 1, 1).data];
}
it("shows both guest crops and accepts changes without mutating its input", async () => {
  const initial = { x: 2500, y: 5000, zoom: 100 };
  const root = await mount(initial);
  const lists = root.querySelector("[data-test=lists]")!.shadowRoot!.querySelector("canvas")!;
  expect([...root.querySelectorAll("figcaption")].map((caption) => caption.textContent)).toEqual([
    "In the menu list",
    "On the dish's page",
  ]);
  const dish = root.querySelector("[data-test=dish]")!.shadowRoot!.querySelector("canvas")!;
  await vi.waitFor(() => expect(dish.dataset.loaded).toBe("true"));
  expect(dish.width / dish.height).toBeCloseTo(4 / 3, 2);
  expect(pixel(dish, 355)).toEqual([255, 0, 0, 255]);
  expect(pixel(lists, lists.width - 2)).toEqual([255, 0, 0, 255]);
  expect(lists.getBoundingClientRect().width / lists.getBoundingClientRect().height).toBeCloseTo(
    1,
    2,
  );
  const frame = root.querySelector<HTMLElement>("[data-test=frame]")!;
  frame.focus();
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  await vi.waitFor(() => expect(pixel(dish, 355)).toEqual([0, 0, 255, 255]));
  expect(initial).toEqual({ x: 2500, y: 5000, zoom: 100 });
  const done = vi.fn();
  el.addEventListener("done", done);
  await userEvent.click(page.elementLocator(root.querySelector("[data-test=done]")!));
  expect(done).toHaveBeenCalledTimes(1);
  const event = done.mock.calls[0]![0] as CustomEvent;
  expect(event.detail).toEqual({ framing: { x: 3500, y: 5000, zoom: 100 } });
  expect(event.bubbles).toBe(true);
  expect(event.composed).toBe(true);
});
it("arrows use 1 percent, Shift uses 10 percent, and clamp at both edges", async () => {
  const root = await mount({ x: 50, y: 9950, zoom: 100 });
  const frame = root.querySelector<HTMLElement>("[data-test=frame]")!;
  expect(root.getElementById(frame.getAttribute("aria-describedby")!)!.textContent).toBe(
    "Drag the photo to choose what shows. Arrow keys move it 1%; Shift and an arrow, 10%.",
  );
  frame.focus();
  await userEvent.keyboard("{ArrowLeft}{ArrowDown}{Shift>}{ArrowRight}{ArrowUp}{/Shift}");
  const done = vi.fn();
  el.addEventListener("done", done);
  root.querySelector<HTMLElement>("[data-test=done]")!.click();
  expect(done.mock.calls[0]![0].detail).toEqual({ framing: { x: 1000, y: 9000, zoom: 100 } });
});
it("continuous zoom redraws immediately, stops at 400 and Reset restores centre/100", async () => {
  const root = await mount();
  const reset = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-test=reset]")!;
  expect(reset.disabled).toBe(true);
  const slider = root.querySelector("wt-slider")!;
  await slider.updateComplete;
  expect(slider.name).toBe("photo-zoom");
  expect(slider.continuous).toBe(true);
  const input = slider.shadowRoot!.querySelector<HTMLInputElement>("input")!;
  input.value = "400";
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  await el.updateComplete;
  expect(reset.disabled).toBe(false);
  el.style.setProperty("--wt-color-primary-text", "rgb(7, 81, 104)");
  expect(getComputedStyle(reset.shadowRoot!.querySelector("button")!).color).toBe(
    "rgb(7, 81, 104)",
  );
  const frame = root.querySelector<HTMLElement>("[data-test=frame-image]")!;
  expect(frame.getAttribute("data-zoom")).toBe("400");
  input.focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(input.value).toBe("400");
  reset.click();
  await el.updateComplete;
  expect(reset.disabled).toBe(true);
  const done = vi.fn();
  el.addEventListener("done", done);
  root.querySelector<HTMLElement>("[data-test=done]")!.click();
  expect(done.mock.calls[0]![0].detail).toEqual({ framing: { x: 5000, y: 5000, zoom: 100 } });
});
it.each(["pointercancel", "lostpointercapture"])(
  "%s ends drag and ignores subsequent moves",
  async (end) => {
    const root = await mount();
    const frame = root.querySelector<HTMLElement>("[data-test=frame]")!;
    // Synthetic streams qualify pointer math/cancellation; native mouse/touch capture is checked by LOOK.
    vi.spyOn(frame, "setPointerCapture").mockImplementation(() => {});
    const box = frame.getBoundingClientRect();
    frame.dispatchEvent(
      new PointerEvent("pointerdown", {
        pointerId: 7,
        button: 0,
        clientX: box.left + 10,
        clientY: box.top + 10,
      }),
    );
    frame.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 7,
        clientX: box.left + 10 + frame.clientWidth / 2,
        clientY: box.top + 10,
      }),
    );
    frame.dispatchEvent(new PointerEvent(end, { pointerId: 7 }));
    frame.dispatchEvent(
      new PointerEvent("pointermove", { pointerId: 7, clientX: -10000, clientY: -10000 }),
    );
    const done = vi.fn();
    el.addEventListener("done", done);
    root.querySelector<HTMLElement>("[data-test=done]")!.click();
    expect(done.mock.calls[0]![0].detail).toEqual({ framing: { x: 2500, y: 5000, zoom: 100 } });
  },
);
it("clamps a drag outside the image and uses the resized frame for the next movement", async () => {
  const root = await mount();
  const frame = root.querySelector<HTMLElement>("[data-test=frame]")!;
  vi.spyOn(frame, "setPointerCapture").mockImplementation(() => {});
  frame.dispatchEvent(
    new PointerEvent("pointerdown", { pointerId: 7, button: 0, clientX: 0, clientY: 0 }),
  );
  frame.dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 8, clientX: 10000, clientY: 10000 }),
  );
  frame.dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 7, clientX: 10000, clientY: -10000 }),
  );
  const done = vi.fn();
  el.addEventListener("done", done);
  root.querySelector<HTMLElement>("[data-test=done]")!.click();
  expect(done.mock.calls[0]![0].detail).toEqual({ framing: { x: 0, y: 10000, zoom: 100 } });
});
it("a failed source can retry and a late old image cannot paint over a replacement", async () => {
  const root = await mount();
  el.source = "data:image/png;base64,invalid";
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(root.querySelector(".content > [data-first-read-failed] [role=alert]")).not.toBeNull(),
  );
  expect(root.querySelector<HTMLElementTagNameMap["wt-slider"]>("wt-slider")!.disabled).toBe(true);
  expect(root.querySelector<HTMLElement>(".frame")!.hidden).toBe(true);
  const frame = root.querySelector("[data-test=frame-image]")!;
  const failedAgain = vi.fn();
  frame.addEventListener("photo-error", failedAgain, { once: true });
  expect(
    root.querySelector(".content > [data-first-read-failed] [role=alert]")?.textContent,
  ).toContain("The photo could not be loaded.");
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;

  await vi.waitFor(() => expect(failedAgain).toHaveBeenCalledOnce());
  await el.updateComplete;
  expect(root.querySelector(".content > [data-first-read-failed] [role=alert]")).not.toBeNull();
  await vi.waitFor(() =>
    expect(root.activeElement).toBe(root.querySelector("[data-first-read-retry]")),
  );
  const c = document.createElement("canvas");
  c.width = 1;
  c.height = 1;
  c.getContext("2d")!.fillStyle = "lime";
  c.getContext("2d")!.fillRect(0, 0, 1, 1);
  el.source = c.toDataURL();
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(root.querySelector(".content > [data-first-read-failed] [role=alert]")).toBeNull(),
  );
  await vi.waitFor(() =>
    expect(
      pixel(root.querySelector("[data-test=lists]")!.shadowRoot!.querySelector("canvas")!, 0),
    ).toEqual([0, 255, 0, 255]),
  );
});

it("a source response delivered after replacement or disconnect cannot overwrite the current crop", async () => {
  const NativeImage = Image;
  const pending: { image: HTMLImageElement; deliver: () => void }[] = [];
  vi.spyOn(window, "Image").mockImplementation(function () {
    const image = new NativeImage();
    Object.defineProperty(image, "onload", {
      set(handler: () => void) {
        pending.push({ image, deliver: handler });
      },
    });
    return image;
  });
  const preview = document.createElement("media-photo-preview");
  preview.label = "Photo";
  const c = document.createElement("canvas");
  c.width = 1;
  c.height = 1;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "red";
  ctx.fillRect(0, 0, 1, 1);
  preview.source = c.toDataURL();
  applyTokens(preview);
  document.body.append(preview);
  try {
    await preview.updateComplete;
    await vi.waitFor(() => expect(pending[0]!.image.naturalWidth).toBe(1));
    ctx.fillStyle = "blue";
    ctx.fillRect(0, 0, 1, 1);
    preview.source = c.toDataURL();
    await preview.updateComplete;
    await vi.waitFor(() => expect(pending[1]!.image.naturalWidth).toBe(1));
    pending[1]!.deliver();
    await preview.updateComplete;
    const canvas = preview.shadowRoot!.querySelector("canvas")!;
    expect(pixel(canvas, 0)).toEqual([0, 0, 255, 255]);
    pending[0]!.deliver();
    await preview.updateComplete;
    expect(pixel(canvas, 0)).toEqual([0, 0, 255, 255]);
    preview.remove();
    pending[1]!.deliver();
    document.body.append(preview);
    await preview.updateComplete;
    pending[1]!.deliver();
    await preview.updateComplete;
    expect(canvas.getAttribute("data-loaded")).toBe("false");
    pending[2]!.deliver();
    await preview.updateComplete;
    expect(pixel(canvas, 0)).toEqual([0, 0, 255, 255]);
  } finally {
    preview.remove();
  }
});

it("uses the current frame size mid-drag, ignores a second pointer and releases native capture", async () => {
  const root = await mount();
  const frame = root.querySelector<HTMLElement>("[data-test=frame]")!;
  vi.spyOn(frame, "setPointerCapture").mockImplementation(() => {});
  vi.spyOn(frame, "hasPointerCapture").mockReturnValue(true);
  const release = vi.spyOn(frame, "releasePointerCapture").mockImplementation(() => {});
  frame.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, button: 2 }));
  frame.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, button: 0 }));
  frame.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 8, button: 0 }));
  frame.style.width = "204px";
  frame.dispatchEvent(
    new PointerEvent("pointermove", { pointerId: 8, clientX: 100, clientY: 100 }),
  );
  frame.dispatchEvent(new PointerEvent("pointermove", { pointerId: 7, clientX: 50, clientY: 0 }));
  frame.dispatchEvent(new PointerEvent("pointerup", { pointerId: 7, clientX: 50, clientY: 0 }));
  const done = vi.fn();
  el.addEventListener("done", done);
  root.querySelector<HTMLElement>("[data-test=done]")!.click();
  expect(done.mock.calls[0]![0].detail).toEqual({ framing: { x: 3750, y: 5000, zoom: 100 } });
  expect(release).toHaveBeenCalledWith(7);
});

it("a Control-click on the frame, a Mac's context-menu click, starts no drag and moves nothing", async () => {
  const root = await mount();
  const frame = root.querySelector<HTMLElement>("[data-test=frame]")!;
  const capture = vi.spyOn(frame, "setPointerCapture").mockImplementation(() => {});
  vi.spyOn(frame, "getBoundingClientRect").mockReturnValue({ width: 200, height: 200 } as DOMRect);
  const down = new PointerEvent("pointerdown", {
    cancelable: true,
    pointerId: 9,
    pointerType: "mouse",
    button: 0,
    buttons: 1,
    ctrlKey: true,
  });
  frame.dispatchEvent(down);
  frame.dispatchEvent(new PointerEvent("pointermove", { pointerId: 9, clientX: 50, clientY: 0 }));
  frame.dispatchEvent(new PointerEvent("pointerup", { pointerId: 9, clientX: 50, clientY: 0 }));
  await el.updateComplete;
  expect(down.defaultPrevented).toBe(false);
  expect(capture).not.toHaveBeenCalled();
  expect(frame.hasAttribute("data-dragging")).toBe(false);
  const done = vi.fn();
  el.addEventListener("done", done);
  root.querySelector<HTMLElement>("[data-test=done]")!.click();
  expect(done.mock.calls[0]![0].detail).toEqual({ framing: { x: 5000, y: 5000, zoom: 100 } });
});

it("a native mouse press captures its pointer before moving or releasing it", async () => {
  const root = await mount();
  const frame = root.querySelector<HTMLElement>("[data-test=frame]")!;
  const captures: boolean[] = [];
  frame.addEventListener("pointerdown", (event) =>
    captures.push(frame.hasPointerCapture(event.pointerId)),
  );
  await userEvent.click(page.elementLocator(frame));
  expect(captures).toEqual([true]);
});

it.each(["backdrop", "Cancel"])(
  "%s dismisses without accepting a private change",
  async (action) => {
    const root = await mount({ x: 2500, y: 7500, zoom: 200 });
    root.querySelector<HTMLElement>("[data-test=reset]")!.click();
    const modal = root.querySelector("wt-modal")!;
    const native = modal.shadowRoot!.querySelector("dialog")!;
    const close = new Promise((resolve) => el.addEventListener("close", resolve, { once: true }));
    const done = vi.fn();
    el.addEventListener("done", done);
    if (action === "Cancel") {
      await userEvent.click(page.elementLocator(root.querySelector("wt-button[slot=cancel]")!));
    } else {
      const requestClose = vi.spyOn(modal, "requestClose");
      const box = native.getBoundingClientRect();
      native.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          composed: true,
          clientX: Math.floor(box.left + box.width / 2),
          clientY: Math.floor(box.top + box.height / 2),
        }),
      );
      await el.updateComplete;
      expect(requestClose).not.toHaveBeenCalled();
      native.dispatchEvent(
        new MouseEvent("click", { bubbles: true, composed: true, clientX: -1, clientY: -1 }),
      );
    }
    await close;
    expect(done).not.toHaveBeenCalled();
    expect(el.framing).toEqual({ x: 2500, y: 7500, zoom: 200 });
  },
);

it("keeps the caption under its preview and aligns both photos on desktop", async () => {
  const viewport = { width: innerWidth, height: innerHeight };
  await page.viewport(1440, 900);
  try {
    const root = await mount();
    const square = root.querySelector("[data-test=lists]")!.getBoundingClientRect();
    const dish = root.querySelector("[data-test=dish]")!.getBoundingClientRect();
    const caption = root.querySelector("[data-test=lists] + figcaption")!;
    const text = document.createRange();
    text.selectNodeContents(caption);
    expect([...text.getClientRects()].every((line) => line.right <= square.right)).toBe(true);
    expect(dish.left - square.right).toBeGreaterThanOrEqual(16);
    expect(square.bottom).toBeCloseTo(dish.bottom, 0);
  } finally {
    await page.viewport(viewport.width, viewport.height);
  }
});

it("fills a short phone and keeps both previews reachable", async () => {
  const viewport = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 580);
  try {
    const root = await mount();
    const modal = root.querySelector("wt-modal")!;
    const dialog = modal.shadowRoot!.querySelector("dialog")!;
    const bounds = dialog.getBoundingClientRect();
    expect([bounds.left, bounds.top, bounds.right, bounds.bottom]).toEqual([0, 0, 390, 580]);
    const heading = dialog.querySelector("h2")!.getBoundingClientRect();
    expect(heading.top).toBeGreaterThanOrEqual(16);
    expect(heading.left).toBeGreaterThanOrEqual(16);
    const frame = root.querySelector("[data-test=frame]")!.getBoundingClientRect();
    expect(frame.left).toBeGreaterThanOrEqual(16);
    expect(390 - frame.right).toBeGreaterThanOrEqual(16);
    expect(root.querySelector("[slot=cancel]")!.getBoundingClientRect().left).toBeCloseTo(
      frame.left,
    );
    expect(root.querySelector("[data-test=done]")!.getBoundingClientRect().right).toBeCloseTo(
      frame.right,
    );
    const body = modal.shadowRoot!.querySelector<HTMLElement>(".body")!;
    const caption = root.querySelector("[data-test=dish] + figcaption")!;
    expect(caption.getBoundingClientRect().bottom).toBeGreaterThan(
      body.getBoundingClientRect().bottom,
    );
    expect(getComputedStyle(body).overflowY).toBe("auto");
    body.scrollTop = body.scrollHeight;
    expect(caption.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      body.getBoundingClientRect().bottom,
    );
  } finally {
    await page.viewport(viewport.width, viewport.height);
  }
});

it.each(["blob:missing", "/media/missing.png"])(
  "keeps the crop and only waits for the box for a remote photo (%s)",
  async (source) => {
    const root = await mount({ x: 2000, y: 6000, zoom: 180 });
    const NativeImage = Image;
    vi.spyOn(window, "Image").mockImplementation(function () {
      const photo = new NativeImage();
      Object.defineProperty(photo, "src", { value: "", writable: true });
      return photo;
    });
    vi.useFakeTimers();
    try {
      el.source = source;
      await el.updateComplete;
      root.querySelector("[data-test=frame-image]")!.dispatchEvent(new CustomEvent("photo-error"));
      await el.updateComplete;
      root.querySelector<HTMLElement>("[data-first-read-retry]")!.click();
      await el.updateComplete;
      await vi.advanceTimersByTimeAsync(5100);
      await el.updateComplete;
      expect(root.textContent?.includes("Still waiting for the box")).toBe(
        source.startsWith("/media/"),
      );
      expect(root.querySelector(".frame wt-placeholder")).not.toBeNull();
      expect(root.querySelectorAll(".previews wt-placeholder")).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
    expect(root.querySelector("[data-first-read-failed]")).toBeNull();
    expect(root.querySelector("media-photo-preview")!.framing).toEqual({
      x: 2000,
      y: 6000,
      zoom: 180,
    });
  },
);

it("retry brings back both customer previews with the main photo and focuses the heading", async () => {
  const root = await mount();
  const source = el.source;
  const broken = vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
  ) {
    this.setAttribute("src", "data:image/png;base64,invalid");
  });
  el.source = source + "#replacement";
  const loaded = () =>
    [...root.querySelectorAll("media-photo-preview")].map(
      (preview) => preview.shadowRoot!.querySelector("canvas")!.dataset.loaded,
    );
  await vi.waitFor(() => expect(root.querySelector("[data-first-read-retry]")).not.toBeNull());
  expect(loaded()).toEqual(["false", "false", "false"]);
  broken.mockRestore();
  root.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(loaded()).toEqual(["true", "true", "true"]));
  expect(root.querySelector("wt-modal")!.shadowRoot!.activeElement?.localName).toBe("h2");
});
