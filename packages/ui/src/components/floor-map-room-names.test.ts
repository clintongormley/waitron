import { render } from "lit";
import { describe, expect, it, vi } from "vitest";
import type { FloorMapCue, FloorMapJob } from "../floor-map-fills.js";
import { fakeCaptionMetrics } from "../test-helpers.js";
import {
  type CaptionedGroup,
  captionOf,
  needsShortName,
  RoomNameForm,
} from "./floor-map-room-names.js";
import type { FloorMapTable } from "./wt-floor-map.js";

const SCALE = 10;
// Names are 10px a character with a 4px inset each side, so "Terrace 4" is 90px.
const metrics = fakeCaptionMetrics({ cueInset: 12 });
const deliveryCue: FloorMapCue = { icon: "floor-step", text: "2 to deliver", compact: "2" };
const readyCue: FloorMapCue = { icon: "floor-ready", text: "2" };
const job: FloorMapJob = { text: "Take order", compact: "Order" };

function group(
  label: string,
  shortLabel: string | undefined,
  size: { width: number; height: number },
  state: Partial<FloorMapTable> = {},
): CaptionedGroup {
  const placement = { x: 0, y: 0, ...size, shape: "rect", rotation: 0 } as const;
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
  return { members: [table], box: placement, label, shortLabel, drawsStatus: true };
}

/** Every group's shown name once the room has decided its form, as the map draws them. */
function namesIn(room: readonly CaptionedGroup[], at = metrics): (string | undefined)[] {
  const short = new RoomNameForm().shortNames(room, [SCALE, at], true, (g) =>
    needsShortName(g, SCALE, undefined, at, false),
  );
  return room.map((g) => captionOf(g, SCALE, undefined, at, false, short).caption?.name);
}

const roomy = { width: 9.9, height: 9.9 };
const neighbour = group("Bar 2", "B2", roomy);

describe("the room's one name form, chosen from its tables at their busiest", () => {
  it("keeps every full name, before and after a job line appears, in a room where each fits beside it", () => {
    const subject = (state: Partial<FloorMapTable>) => group("Bar 3", "B3", roomy, state);
    expect(namesIn([subject({ cue: readyCue }), neighbour])).toEqual(["Bar 3", "Bar 2"]);
    expect(namesIn([subject({ cue: readyCue, job }), neighbour])).toEqual(["Bar 3", "Bar 2"]);
  });

  it("uses every short name, before and after a job line appears, where one full name fits alone but not above the job", () => {
    // 101px wide: alone the name has 101 - 2 × 4 = 93px, above a full job 101 - 2 × 6 = 89px.
    const plain = fakeCaptionMetrics();
    const subject = (state: Partial<FloorMapTable>) =>
      group("Terrace 4", "T4", { width: 10.1, height: 10 }, state);
    expect(namesIn([subject({ cue: readyCue }), neighbour], plain)).toEqual(["T4", "B2"]);
    expect(namesIn([subject({ cue: readyCue, job }), neighbour], plain)).toEqual(["T4", "B2"]);
  });

  it("uses every short name, before and after the waiting ring appears, where one full name fits alone but not inside the ring", () => {
    // 30px high shows no cue. 99px wide: alone 99 - 2 × 4 = 91px, inside the ring 99 - 2 × 5 = 89px.
    const subject = (state: Partial<FloorMapTable>) =>
      group("Terrace 4", "T4", { width: 9.9, height: 3 }, state);
    expect(namesIn([subject({}), neighbour])).toEqual(["T4", "B2"]);
    expect(namesIn([subject({ outline: "waiting" }), neighbour])).toEqual(["T4", "B2"]);
  });

  it("uses every short name, before and after a cue appears, where one full name fits alone but not beside a compact cue", () => {
    // 38px high shows a cue but no full job. 113px wide: alone 105px, beside the cue 113 - 2 × 12.
    const subject = (state: Partial<FloorMapTable>) =>
      group("Terrace 4", "T4", { width: 11.3, height: 3.8 }, state);
    expect(namesIn([subject({}), neighbour])).toEqual(["T4", "B2"]);
    expect(namesIn([subject({ fill: "seated", cue: deliveryCue }), neighbour])).toEqual([
      "T4",
      "B2",
    ]);
  });

  it("counts a joined party's own box, its short name following the room's form", () => {
    const [first, second] = ["Terrace 4", "Terrace 5"].map(
      (label) => group(label, undefined, { width: 5.75, height: 3 }).members[0]!,
    );
    const joined = (width: number): CaptionedGroup => ({
      members: [first!, second!],
      box: { x: 0, y: 0, width, height: 3 },
      label: "Terrace 4+Terrace 5",
      shortLabel: "T4+T5",
      drawsStatus: true,
    });
    // Inside the ring and the fill's inset the 190px name has the width less 2 × 9.
    expect(namesIn([joined(20.8), neighbour])).toEqual(["Terrace 4+Terrace 5", "Bar 2"]);
    expect(namesIn([joined(20.7), neighbour])).toEqual(["T4+T5", "B2"]);
  });

  it("fits a ringed pair of round tables pushed together by their joined box, not as a circle", () => {
    // Inside the ring and the fill's inset the 50px name has 68 - 2 × 9 = 50px.
    const placement = { x: 0, y: 0, width: 3, height: 3, shape: "round", rotation: 0 } as const;
    const [stool] = group("B1", "B1", placement, { placement, outline: "overdue" }).members;
    const pair = {
      ...group("B1+B2", "B1+B2", { width: 6.8, height: 3 }),
      members: [stool!, stool!],
    };
    const host = document.createElement("div");
    render(captionOf(pair, SCALE, undefined, metrics, false, false).caption!.content, host);
    expect(host.querySelector('[part="name"]')!.textContent).toBe("B1+B2");
    expect(host.querySelector('[part="name"] > span')).toBeNull();
  });

  it("judges a linked table whose party's job and cue are drawn elsewhere by its name alone", () => {
    // 38px high shows a cue: beside the compact cue the name has 113 - 2 × 12 = 89px, alone inside the ring 103px.
    const busy = { fill: "seated", cue: deliveryCue, job } as const;
    const linked = {
      ...group("Terrace 4", "T4", { width: 11.3, height: 3.8 }, busy),
      drawsStatus: false,
    };
    expect(namesIn([linked, neighbour])).toEqual(["Terrace 4", "Bar 2"]);
    expect(captionOf(linked, SCALE, undefined, metrics, false, false)).toMatchObject({
      cue: null,
      job: null,
    });
    expect(namesIn([{ ...linked, drawsStatus: true }, neighbour])).toEqual(["T4", "B2"]);
  });

  it("uses every short name where a turned table's full name fits beside a one-line job but not a wrapped one", () => {
    // A 100px square turned 45° is 141.42px across a band h px tall: 141.42 - h. Lines: name 12,
    // job 10, time 8, allergy badge 12, job inset 6. Beside a one-line job and its time the name
    // has 141.42 - (12 + 10 + 8 + 12) - 2 × 6 = 87.42px; beside a three-line job
    // 141.42 - (12 + 3 × 10 + 8 + 12) - 2 × 6 = 67.42px, under the 70px "Patio 4".
    const plain = fakeCaptionMetrics();
    const placement = { x: 0, y: 0, width: 10, height: 10, shape: "rect", rotation: 45 } as const;
    const turned: CaptionedGroup = {
      ...group("Patio 4", "P4", placement, { placement }),
      box: { x: 0, y: 0, width: 14.142, height: 14.142 },
    };
    expect(namesIn([turned, neighbour], plain)).toEqual(["P4", "B2"]);
  });

  it("ignores a table whose short name is no narrower", () => {
    const wide = group("Terrace 4", "Terrace 44", { width: 9.9, height: 3 });
    expect(namesIn([wide, neighbour])).toEqual(["Terrace 4", "Bar 2"]);
  });

  it("keeps full names until the names have been measured", () => {
    const tight = group("Terrace 4", "T4", { width: 9.9, height: 3 });
    expect(needsShortName(tight, SCALE, undefined, undefined, false)).toBe(false);
  });
});

describe("RoomNameForm", () => {
  const tight = group("Terrace 4", "T4", { width: 9.9, height: 3 });
  const room = [tight, neighbour];

  it("keeps its form until an input changes and it may decide", () => {
    const form = new RoomNameForm();
    const inputs = [SCALE, metrics];
    expect(form.shortNames(room, inputs, true, () => false)).toBe(false);
    expect(form.shortNames(room, [...inputs], true, () => true)).toBe(false);
    expect(form.shortNames(room, [SCALE * 2, metrics], false, () => true)).toBe(false);
    expect(form.shortNames(room, [SCALE * 2, metrics], true, () => true)).toBe(true);
  });

  it("asks no table again while its inputs are equal", () => {
    const form = new RoomNameForm();
    const needsShort = vi.fn(() => false);
    form.shortNames(room, [SCALE, metrics], true, needsShort);
    expect(needsShort).toHaveBeenCalledTimes(2);
    form.shortNames(room, [SCALE, metrics], true, needsShort);
    expect(needsShort).toHaveBeenCalledTimes(2);
  });
});
