import { describe, expect, it } from "vitest";
import { fakeCaptionMetrics } from "../test-helpers.js";
import { type CaptionedGroup, captionOf, RoomNameForm } from "./floor-map-room-names.js";
import type { FloorMapTable } from "./wt-floor-map.js";

const SCALE = 10;
// Names are 10px a character with a 4px inset each side: "Terrace 4" (90px) fits a 99px tile with
// 1px to spare, and a ring's extra 1px each side leaves it 1px short.
const metrics = fakeCaptionMetrics({ cueInset: 12 });

function group(label: string, shortLabel: string, state: Partial<FloorMapTable> = {}) {
  const placement = { x: 0, y: 0, width: 9.9, height: 9.9, shape: "rect", rotation: 0 } as const;
  const table: FloorMapTable = {
    id: label,
    label,
    placement,
    fill: "free",
    outline: null,
    pulse: null,
    cue: null,
    joinId: null,
    description: "Free",
    ...state,
  };
  return { members: [table], box: placement, label, shortLabel, drawsName: true };
}

const nameOf = (g: CaptionedGroup, bare: boolean) =>
  captionOf(g, SCALE, undefined, metrics, false, false, bare).caption?.name;

describe("captionOf: the bare caption the room decides from", () => {
  it("keeps a full name that fits without the table's ring, which squeezes it when drawn", () => {
    const plain = group("Terrace 4", "T4");
    const ringed = group("Terrace 4", "T4", { outline: "waiting" });
    expect(nameOf(plain, false)).toBe("Terrace 4");
    expect(nameOf(ringed, false)).toBe("T4");
    expect(nameOf(ringed, true)).toBe("Terrace 4");
  });

  it("leaves out a cue that squeezes the name when drawn", () => {
    const cued = group("Terrace 4", "T4", {
      fill: "seated",
      cue: { icon: "floor-step", text: "2 to deliver", compact: "2" },
    });
    expect(captionOf(cued, SCALE, undefined, metrics, false, false).cue).not.toBeNull();
    expect(nameOf(cued, false)).toBe("T4");
    const bare = captionOf(cued, SCALE, undefined, metrics, false, false, true);
    expect(bare.cue).toBeNull();
    expect(bare.caption?.name).toBe("Terrace 4");
  });
});

describe("RoomNameForm", () => {
  const ringed = group("Terrace 4", "T4", { outline: "waiting" });
  const neighbour = group("Bar 2", "B2");
  const room = [ringed, neighbour];
  const bare = (g: CaptionedGroup) => captionOf(g, SCALE, undefined, metrics, false, false, true);
  const drawn = (g: CaptionedGroup) => captionOf(g, SCALE, undefined, metrics, false, false);

  it("keeps full names in a room where only a ring squeezes one table", () => {
    expect(new RoomNameForm().shortNames(room, [SCALE, metrics], true, bare)).toBe(false);
    expect(captionOf(neighbour, SCALE, undefined, metrics, false, false).caption?.name).toBe(
      "Bar 2",
    );
  });

  it("would shorten the room if it counted the ring", () => {
    expect(new RoomNameForm().shortNames(room, [SCALE, metrics], true, drawn)).toBe(true);
  });

  it("keeps its form until an input changes and it may decide", () => {
    const form = new RoomNameForm();
    const inputs = [SCALE, metrics];
    expect(form.shortNames(room, inputs, true, bare)).toBe(false);
    expect(form.shortNames(room, [...inputs], true, drawn)).toBe(false);
    expect(form.shortNames(room, [SCALE * 2, metrics], false, drawn)).toBe(false);
    expect(form.shortNames(room, [SCALE * 2, metrics], true, drawn)).toBe(true);
  });
});
