import { afterEach, expect, it, vi } from "vitest";
import { cleanup, mount } from "./test-helpers.js";
import { captionMetrics } from "./floor-map-caption.js";
import type { WtFloorMap } from "./components/wt-floor-map.js";
import "./components/wt-floor-map.js";

// In its own file: the caption keeps the first drawing context it gets for the life of the page.
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

it("draws the table's name and whole cue, unmeasured, when the browser gives no drawing context", async () => {
  const getContext = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockImplementation(() => null);
  const el = (await mount(
    '<wt-floor-map style="width: 600px; height: 300px"></wt-floor-map>',
  )) as WtFloorMap;
  el.tables = [
    {
      id: "t1",
      label: "Terrace 12",
      placement: { x: 0, y: 0, width: 8, height: 8, shape: "rect", rotation: 0 },
      fill: "free",
      outline: null,
      pulse: null,
      cue: { icon: null, text: "Seated", compact: "S" },
      joinId: null,
      description: "Free",
    },
  ];
  await vi.waitFor(() => {
    expect(el.shadowRoot!.querySelector('[part="name"]')?.textContent).toBe("Terrace 12");
  });
  expect(el.shadowRoot!.querySelector(".cue-text")?.textContent).toBe("Seated");
  expect(getContext).toHaveBeenCalledWith("2d");
  expect(captionMetrics(el.renderRoot)).toBeUndefined();
});
