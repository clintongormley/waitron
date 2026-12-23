import { html, render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import {
  captionMetrics,
  captionStyles,
  nameSpace,
  narrowestNameSpace,
  renderCaption,
  type CaptionMetrics,
} from "./floor-map-caption.js";
import type { FloorMapCue, FloorMapJob } from "./floor-map-fills.js";
import { fakeCaptionMetrics as fakeMetrics } from "./test-helpers.js";
import { applyTokens } from "./tokens/index.js";

const drawn: HTMLElement[] = [];
afterEach(() => {
  for (const element of drawn.splice(0)) element.remove();
});

function attached(): HTMLElement {
  const element = document.createElement("div");
  document.body.append(element);
  drawn.push(element);
  return element;
}

function shown(caption: ReturnType<typeof renderCaption>): HTMLElement {
  const element = attached();
  render(caption.content, element);
  return element;
}

const base = {
  label: "ABCDEFGHIJ",
  cue: null,
  job: null,
  width: 200,
  height: 100,
  allergy: false,
  outlined: false,
};

const cue: FloorMapCue = { icon: null, text: "Seated", compact: "S" };
const job: FloorMapJob = { text: "Take order", compact: "Order", compactTime: "4m" };

describe("nameSpace: the width a name has beside what its table shows", () => {
  // Label is 100px wide; space is the width less 2 × (inset + 1) when outlined and 2 × inset when
  // drawn over a merge's fill.
  const box = {
    width: 200,
    height: 100,
    metrics: fakeMetrics(),
    outlined: false,
    allergy: false,
    cueShown: true,
  };

  it("leaves an outlined merged table's name its width less the outline's and the fill's insets", () => {
    expect(nameSpace({ ...box, width: 118, outlined: true, fill: "seated" }, "nothing")).toBe(100);
  });

  it("leaves an outlined merged table one pixel less for its name a pixel narrower", () => {
    expect(nameSpace({ ...box, width: 117, outlined: true, fill: "seated" }, "nothing")).toBe(99);
  });

  it("does not take the outline's inset from a table without an outline", () => {
    expect(nameSpace({ ...box, width: 108, fill: "seated" }, "nothing")).toBe(100);
    expect(nameSpace({ ...box, width: 107, fill: "seated" }, "nothing")).toBe(99);
  });

  it("keeps an inset clear each side of a free table's name", () => {
    expect(nameSpace({ ...box, width: 108 }, "nothing")).toBe(100);
    expect(nameSpace({ ...box, width: 107 }, "nothing")).toBe(99);
    expect(nameSpace({ ...box, width: 100 }, "nothing")).toBe(92);
  });

  it("keeps an inset clear each side of a name beside a cue", () => {
    expect(nameSpace({ ...box, width: 108 }, "cue")).toBe(100);
    expect(nameSpace({ ...box, width: 107 }, "cue")).toBe(99);
  });

  it("fits the name beside a cue in the full space when no job is shown", () => {
    expect(nameSpace({ ...box, width: 108, round: true }, "cue")).toBe(100);
  });

  it("leaves a name beside a compact cue the width inside the compact cue's inset", () => {
    const metrics = fakeMetrics({ cueInset: 12 });
    expect(nameSpace({ ...box, width: 112, metrics }, "compact cue")).toBe(88);
  });

  it("narrows a compact cue's inset to keep a tap target's width for the name", () => {
    // At width 60 the 12px inset would leave 36px; half of 60 - 44 keeps 44px.
    const metrics = fakeMetrics({ cueInset: 12 });
    expect(nameSpace({ ...box, width: 60, metrics }, "compact cue")).toBe(44);
  });

  it("takes the fill's inset off a merged table's name beside a cue", () => {
    expect(nameSpace({ ...box, width: 108, fill: "seated" }, "cue")).toBe(100);
    expect(nameSpace({ ...box, width: 107, fill: "seated" }, "cue")).toBe(99);
  });

  it("fits the name above a full job in the job's narrower space", () => {
    // jobSpace is 105 - 2 × 6; a one-word job takes the inset instead, and the outline's 1px more.
    expect(nameSpace({ ...box, width: 105 }, "job")).toBe(93);
    expect(nameSpace({ ...box, width: 105, outlined: true }, "job")).toBe(93);
    expect(nameSpace({ ...box, width: 105 }, "one-word job")).toBe(97);
    expect(nameSpace({ ...box, width: 105, outlined: true }, "one-word job")).toBe(95);
  });

  it("fits the name beside a compact job in the compact space", () => {
    // Not full (height under 4 × nameSize); compactSpace is 105 - 2 × 4, outlined 105 - 2 × 5.
    expect(nameSpace({ ...box, width: 105, height: 35 }, "compact job")).toBe(97);
    expect(nameSpace({ ...box, width: 105, height: 35, outlined: true }, "compact job")).toBe(95);
  });

  it("shows a full job from exactly four name heights and a compact one from the compact height", () => {
    expect(nameSpace({ ...box, height: 40 }, "job")).not.toBeNull();
    expect(nameSpace({ ...box, height: 40 }, "one-word job")).not.toBeNull();
    expect(nameSpace({ ...box, height: 39 }, "job")).toBeNull();
    expect(nameSpace({ ...box, height: 39 }, "one-word job")).toBeNull();
    expect(nameSpace({ ...box, height: 30 }, "compact job")).not.toBeNull();
    expect(nameSpace({ ...box, height: 29 }, "compact job")).toBeNull();
  });

  it("measures those heights without the allergy badge", () => {
    expect(nameSpace({ ...box, height: 52, allergy: true }, "job")).not.toBeNull();
    expect(nameSpace({ ...box, height: 51, allergy: true }, "job")).toBeNull();
    expect(nameSpace({ ...box, height: 42, allergy: true }, "compact job")).not.toBeNull();
    expect(nameSpace({ ...box, height: 41, allergy: true }, "compact job")).toBeNull();
  });

  it("shows nothing beside the name of a table too small to show a cue", () => {
    const small = { ...box, cueShown: false };
    expect(nameSpace(small, "nothing")).toBe(192);
    for (const beside of ["cue", "compact cue", "job", "one-word job", "compact job"] as const) {
      expect(nameSpace(small, beside)).toBeNull();
    }
  });
});

describe("narrowestNameSpace: the least room a table's name can have", () => {
  const box = { width: 200, height: 100, metrics: fakeMetrics(), cueShown: true };

  it("is the space inside the ring of a table too small to show a cue, whatever job it has", () => {
    // jobSpace would be 108 - 2 × 6 = 96; inside the ring the name has 108 - 2 × 5.
    expect(narrowestNameSpace({ ...box, width: 108, cueShown: false })).toBe(98);
  });

  it("is the full job's space on a table tall enough to show one", () => {
    expect(narrowestNameSpace({ ...box, width: 105 })).toBe(93);
  });

  it("is the compact cue's space where its inset is the widest", () => {
    expect(narrowestNameSpace({ ...box, width: 112, metrics: fakeMetrics({ cueInset: 12 }) })).toBe(
      88,
    );
  });

  it("is the compact job's space on a table too short for a full job", () => {
    expect(narrowestNameSpace({ ...box, width: 105, height: 35 })).toBe(95);
  });

  it("is no wider than the name's space in any state a table can show, nor than a turned table draws its caption", () => {
    const into = attached();
    const drawnWidth = (props: Parameters<typeof renderCaption>[0]) => {
      render(renderCaption(props).content, into);
      return Number.parseFloat(into.querySelector<HTMLElement>("[style]")!.style.maxWidth);
    };
    const besides = [
      "nothing",
      "cue",
      "compact cue",
      "job",
      "one-word job",
      "compact job",
    ] as const;
    for (const width of [30, 44, 60, 75, 101, 160])
      for (const height of [20, 29, 30, 39, 40, 52, 80])
        for (const [round, turned] of [
          [false, undefined],
          [true, undefined],
          [false, { width: width * 0.7, height: height * 0.7, rotation: 45 }],
        ] as const)
          for (const fill of [undefined, "seated"] as const)
            for (const cueInset of [0, 12])
              for (const cueShown of [false, true]) {
                const metrics = fakeMetrics({ cueInset });
                const at = { width, height, round, turned, fill, metrics, cueShown };
                const narrowest = narrowestNameSpace(at);
                for (const outlined of [false, true])
                  for (const allergy of [false, true]) {
                    for (const beside of besides) {
                      const space = nameSpace({ ...at, outlined, allergy }, beside);
                      if (space !== null) expect(space).toBeGreaterThanOrEqual(narrowest);
                    }
                    if (turned === undefined || !cueShown) continue;
                    // A job that fits on exactly `lines` lines, or on one if it is a single word.
                    for (const [text, lines] of [
                      ["Take the order", 1],
                      ["Take the order", 2],
                      ["Take the order", 3],
                      ["Order", 1],
                    ] as const)
                      for (const time of [undefined, "4 min ago"]) {
                        const fits = (_text: string, space: number, most: number) =>
                          space > 0 && most >= lines;
                        const drawn = drawnWidth({
                          ...base,
                          ...at,
                          cue,
                          job: { text, compact: "Order", ...(time === undefined ? {} : { time }) },
                          metrics: fakeMetrics({ cueInset, fitsJob: fits, jobWidthOf: () => 0 }),
                          outlined,
                          allergy,
                        });
                        // Chromium reads a style's width back to six significant digits
                        // ("158.4213562373px" as "158.421px"), up to 5e-6 of it short.
                        expect(drawn).toBeGreaterThanOrEqual(narrowest * (1 - 5e-6));
                      }
                  }
              }
  });
});

describe("a turned table: every line inside its shape", () => {
  // A 100 px square turned 45° is 141.42 px across a band h px tall through its middle: 141.42 - h.
  // Fake lines: name 12, job 10 a line, time 8; compact caption 30; inset 4, job inset 6.
  const turned = { width: 100, height: 100, rotation: 45 };
  const box = {
    width: 141.42,
    height: 141.42,
    turned,
    metrics: fakeMetrics(),
    outlined: false,
    allergy: false,
    cueShown: true,
  };

  it("gives the name the width across each caption's band", () => {
    expect(nameSpace(box, "nothing")).toBeCloseTo(121.42, 2);
    expect(nameSpace(box, "cue")).toBeCloseTo(111.42, 2);
    // Beside a job, the narrowest of its wraps: three lines, 141.42 - (12 + 3 × 10 + 8) - 2 × 6.
    expect(nameSpace({ ...box, timed: true }, "job")).toBeCloseTo(79.42, 2);
    expect(nameSpace({ ...box, timed: true }, "one-word job")).toBeCloseTo(103.42, 2);
    expect(nameSpace(box, "compact job")).toBeCloseTo(103.42, 2);
  });

  it("leaves the allergy badge's space in the band, as the caption moves down by half of it", () => {
    expect(nameSpace({ ...box, allergy: true }, "nothing")).toBeCloseTo(109.42, 2);
  });

  it("measures a turned rectangle against whichever pair of its sides comes closer", () => {
    const at = (width: number, height: number, rotation: number) =>
      nameSpace({ ...box, turned: { width, height, rotation } }, "nothing");
    expect(at(100, 50, 30)).toBeCloseTo(71.22, 2);
    expect(at(100, 50, -30)).toBeCloseTo(71.22, 2);
    expect(at(50, 100, 30)).toBeCloseTo(42.81, 2);
  });

  it("finds the narrowest name space over every state: a three-line job's, with its time line and the allergy badge", () => {
    expect(narrowestNameSpace(box)).toBeCloseTo(141.42 - (12 + 3 * 10 + 8 + 12) - 2 * 6, 2);
  });

  it("counts a wrap only where the shape leaves its lines some width", () => {
    // A 50 px square turned 45° is 70.71 px across: three job lines with a time line and the
    // allergy badge leave 70.71 - (12 + 3 × 10 + 8 + 12) - 2 × 6 < 0, so that wrap is never
    // drawn; without the time line they leave 70.71 - (12 + 3 × 10 + 12) - 2 × 6.
    const small = {
      ...box,
      width: 70.71,
      height: 70.71,
      turned: { ...turned, width: 50, height: 50 },
    };
    expect(narrowestNameSpace(small)).toBeCloseTo(4.71, 2);
  });

  const caption = (part: string, props: Partial<Parameters<typeof renderCaption>[0]> = {}) =>
    shown(
      renderCaption({
        ...base,
        label: "D5",
        cue,
        job: { ...job, time: "4 min ago" },
        width: 141.42,
        height: 141.42,
        turned,
        metrics: fakeMetrics(),
        ...props,
      }),
    ).querySelector<HTMLElement>(`[part="${part}"]`);

  it("wraps the job onto as few lines as fit, and draws the caption no wider than they leave", () => {
    const twoLines = fakeMetrics({ fitsJob: (_text, width, lines) => lines === 2 && width > 0 });
    const drawn = caption("caption", { metrics: twoLines });
    expect(drawn?.querySelector('[part="job"]')?.textContent).toBe("Take order");
    expect(drawn?.querySelector('[part="time"]')?.textContent).toBe("4 min ago");
    expect(Number.parseFloat(drawn!.style.maxWidth)).toBeCloseTo(89.42, 2);
    const threeLines = fakeMetrics({ fitsJob: (_text, _width, lines) => lines === 3 });
    expect(
      Number.parseFloat(caption("caption", { metrics: threeLines })!.style.maxWidth),
    ).toBeCloseTo(79.42, 2);
  });

  it("falls back to the compact job, as wide as its band, when the job fits on no number of lines", () => {
    const never = fakeMetrics({ fitsJob: () => false });
    const drawn = caption("caption", { metrics: never });
    expect(drawn?.querySelector('[part="job"]')).toBeNull();
    expect(drawn?.querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
    expect(Number.parseFloat(drawn!.style.maxWidth)).toBeCloseTo(103.42, 2);
  });

  it("draws the cue caption as wide as its band, less the compact cue's inset", () => {
    expect(Number.parseFloat(caption("caption", { job: null })!.style.maxWidth)).toBeCloseTo(
      119.42,
      2,
    );
    const inset = fakeMetrics({ cueInset: 12 });
    expect(
      Number.parseFloat(caption("caption", { job: null, metrics: inset })!.style.maxWidth),
    ).toBeCloseTo(95.42, 2);
  });

  it("draws the name alone, unwrapped and as wide as its line's band, where the compact job does not fit", () => {
    const small = { width: 30, height: 30, rotation: 45 };
    const name = caption("name", { width: 42.43, height: 42.43, turned: small });
    expect(name?.closest('[part="caption"]')).toBeNull();
    expect(name?.hasAttribute("data-wrap")).toBe(false);
    expect(Number.parseFloat(name!.style.maxWidth)).toBeCloseTo(22.43, 2);
  });

  it("puts no width on the caption of a table that is not turned", () => {
    expect(caption("caption", { turned: undefined })?.hasAttribute("style")).toBe(false);
    expect(caption("name", { cue: null, turned: undefined })?.hasAttribute("style")).toBe(false);
  });
});

describe("renderCaption: which name it shows", () => {
  it("shows the short name in a short-name room, and the label when there is none or it is no narrower", () => {
    const at = (shortLabel: string | undefined) =>
      renderCaption({
        ...base,
        shortLabel,
        useShortLabel: true,
        metrics: fakeMetrics(),
        width: 200,
      });
    expect(at("T1").name).toBe("T1");
    expect(at(undefined).name).toBe("ABCDEFGHIJ");
    expect(at("ABCDEFGHIJK").name).toBe("ABCDEFGHIJ");
    expect(at("ABCDEFGHIJ").name).toBe("ABCDEFGHIJ");
  });

  it("shows the full name in a full-name room however little room it has beside a cue or job", () => {
    const at = (state: Partial<Parameters<typeof renderCaption>[0]>) =>
      renderCaption({ ...base, shortLabel: "T1", metrics: fakeMetrics(), width: 20, ...state })
        .name;
    expect(at({})).toBe("ABCDEFGHIJ");
    expect(at({ outlined: true })).toBe("ABCDEFGHIJ");
    expect(at({ cue })).toBe("ABCDEFGHIJ");
    expect(at({ cue, job, width: 105 })).toBe("ABCDEFGHIJ");
    expect(at({ cue, job, width: 105, height: 35 })).toBe("ABCDEFGHIJ");
  });

  it("keeps the full name when the short one is no narrower", () => {
    const caption = renderCaption({
      ...base,
      label: "ABCDE",
      shortLabel: "VWXYZ",
      useShortLabel: true,
      metrics: fakeMetrics(),
      width: 20,
    });
    expect(caption.name).toBe("ABCDE");
  });

  it("keeps the full name when nothing has been measured yet", () => {
    const caption = renderCaption({ ...base, shortLabel: "T1", width: 1, allergy: true });
    expect(caption.name).toBe("ABCDEFGHIJ");
    expect(shown(caption).querySelector('[part="name"]')?.textContent).toBe("ABCDEFGHIJ");
    expect(
      renderCaption({ ...base, shortLabel: "T1", useShortLabel: true, width: 1, allergy: true })
        .name,
    ).toBe("ABCDEFGHIJ");
  });

  it("keeps the full name of a table narrower than its outline before it is measured", () => {
    const caption = renderCaption({
      ...base,
      shortLabel: "T1",
      useShortLabel: true,
      width: 1,
      outlined: true,
    });
    expect(caption.name).toBe("ABCDEFGHIJ");
  });

  it("keeps the only name of a table narrower than its outline", () => {
    const caption = renderCaption({
      ...base,
      useShortLabel: true,
      metrics: fakeMetrics(),
      width: 1,
      outlined: true,
    });
    expect(caption.name).toBe("ABCDEFGHIJ");
  });

  it("marks no compact cue beside a cue without a compact form, and marks one beside a cue with it", () => {
    const plain = renderCaption({
      ...base,
      cue: { icon: null, text: "Seated" },
      metrics: fakeMetrics(),
      width: 108,
      fill: "seated",
    });
    expect(shown(plain).querySelector('[part="caption"]')?.hasAttribute("data-compact-cue")).toBe(
      false,
    );
    expect(
      shown(renderCaption({ ...base, cue, metrics: fakeMetrics() }))
        .querySelector('[part="caption"]')
        ?.hasAttribute("data-compact-cue"),
    ).toBe(true);
  });

  it("keeps a long delivery name from shrinking to unreadable type", () => {
    const view = shown(
      renderCaption({
        ...base,
        label: "Conservatory",
        cue,
        metrics: fakeMetrics({ nameSize: 17 }),
        width: 36,
      }),
    );
    const name = view.querySelector<HTMLElement>('[part="name"] span')!;
    expect(name.style.fontSize).toBe("10px");
  });

  it("shows the name alone for a table with a job but no cue", () => {
    const view = shown(renderCaption({ ...base, job, metrics: fakeMetrics(), width: 108 }));
    expect(view.querySelector('[part="caption"]')).toBeNull();
    expect(view.querySelector('[part="name"]')?.textContent).toBe("ABCDEFGHIJ");
  });

  it("shows a full job above the name at width 105, and the compact job below four name heights", () => {
    const full = shown(renderCaption({ ...base, cue, job, metrics: fakeMetrics(), width: 105 }));
    expect(full.querySelector('[part="job"]')?.textContent).toBe("Take order");
    const compact = shown(
      renderCaption({ ...base, cue, job, metrics: fakeMetrics(), width: 105, height: 35 }),
    );
    expect(compact.querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
  });
});

describe("renderCaption: the job", () => {
  // This line check fits text, 8px a character, into the lines' whole width: the 33-character
  // job needs 264px, so three lines of 88px or two of 132px.
  const longJob: FloorMapJob = { ...job, text: "Take the order for table nine now" };
  const lineCheck = fakeMetrics({
    fitsJob: (text, width, maxLines) => text.length * 8 <= width * maxLines,
  });
  const shownJob = (view: HTMLElement) => ({
    job: view.querySelector('[part="job"]')?.textContent ?? null,
    cue: view.querySelector('[part="cue"]')?.textContent ?? null,
  });
  const full = { job: longJob.text, cue: null };
  const compact = { job: null, cue: "Order 4m" };

  it("fits the job in the width less the job inset", () => {
    const at = (width: number) =>
      shownJob(shown(renderCaption({ ...base, cue, job: longJob, metrics: lineCheck, width })));
    expect(at(100)).toEqual(full);
    expect(at(99)).toEqual(compact);
  });

  it("takes the fill's inset off a merged table's job width too", () => {
    const at = (width: number) =>
      shownJob(
        shown(
          renderCaption({
            ...base,
            cue,
            job: longJob,
            metrics: lineCheck,
            width,
            fill: "seated",
          }),
        ),
      );
    expect(at(108)).toEqual(full);
    expect(at(107)).toEqual(compact);
  });

  it("allows three lines from exactly the three-line height, two below it", () => {
    const at = (height: number) =>
      shownJob(
        shown(
          renderCaption({ ...base, cue, job: longJob, metrics: lineCheck, width: 100, height }),
        ),
      );
    expect(at(60)).toEqual(full);
    expect(at(59)).toEqual(compact);
  });

  it("shows the full job from exactly four name heights", () => {
    const tall = shown(renderCaption({ ...base, cue, job, metrics: fakeMetrics(), height: 40 }));
    expect(tall.querySelector('[part="job"]')?.textContent).toBe("Take order");
    expect(tall.querySelector('[part="caption"]')?.hasAttribute("data-compact")).toBe(false);
  });

  it("shows the compact job one pixel under four name heights", () => {
    const short = shown(renderCaption({ ...base, cue, job, metrics: fakeMetrics(), height: 39 }));
    expect(short.querySelector('[part="job"]')).toBeNull();
    expect(short.querySelector('[part="caption"]')?.hasAttribute("data-compact")).toBe(true);
    expect(short.querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
  });

  it("shows the job's time when it exactly fits, and the compact job when it does not", () => {
    // jobSpace is 100 - 12 = 88: an 11-character time is 88px.
    const timed = (time: string) =>
      renderCaption({
        ...base,
        cue,
        job: { ...job, time },
        metrics: fakeMetrics(),
        width: 100,
      });
    const fits = shown(timed("12345678901"));
    expect(fits.querySelector('[part="time"]')?.textContent).toBe("12345678901");
    const tooWide = shown(timed("123456789012"));
    expect(tooWide.querySelector('[part="time"]')).toBeNull();
    expect(tooWide.querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
  });

  it("draws no time when the job has none", () => {
    const view = shown(renderCaption({ ...base, cue, job, metrics: fakeMetrics() }));
    expect(view.querySelector('[part="job"]')).not.toBeNull();
    expect(view.querySelector('[part="time"]')).toBeNull();
  });

  it("shows the full job and its time when nothing has been measured yet", () => {
    const view = shown(
      renderCaption({ ...base, cue, job: { ...job, time: "12:30" }, width: 1, height: 1 }),
    );
    expect(view.querySelector('[part="job"]')?.textContent).toBe("Take order");
    expect(view.querySelector('[part="time"]')?.textContent).toBe("12:30");
  });

  it("shows the compact job from exactly the compact height and width", () => {
    // Not outlined: compactSpace is width - 2 × 4; "Order 4m" is 64px.
    const view = shown(
      renderCaption({ ...base, cue, job, metrics: fakeMetrics(), width: 72, height: 30 }),
    );
    expect(view.querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
  });

  it("shows only the name one pixel under the compact height", () => {
    const view = shown(
      renderCaption({ ...base, cue, job, metrics: fakeMetrics(), width: 72, height: 29 }),
    );
    expect(view.querySelector('[part="caption"]')).toBeNull();
    expect(view.querySelector('[part="name"]')?.textContent).toBe("ABCDEFGHIJ");
  });

  it("shows only the name when the compact job is one pixel too wide", () => {
    const view = shown(
      renderCaption({ ...base, cue, job, metrics: fakeMetrics(), width: 71, height: 30 }),
    );
    expect(view.querySelector('[part="caption"]')).toBeNull();
  });

  it("gives an outlined table's compact job the outlined space without a further inset", () => {
    // Outlined: compactSpace is width - 2 × (4 + 1) = 64 at width 74.
    const view = shown(
      renderCaption({
        ...base,
        cue,
        job,
        metrics: fakeMetrics(),
        width: 74,
        height: 30,
        outlined: true,
      }),
    );
    expect(view.querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
  });

  it("measures the caption height without the allergy badge", () => {
    // 42 - 12 is the compact height exactly; not enough for the full job.
    const view = shown(
      renderCaption({ ...base, cue, job, metrics: fakeMetrics(), height: 42, allergy: true }),
    );
    expect(view.querySelector('[part="job"]')).toBeNull();
    expect(view.querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
  });

  it("marks a full single-word job for the short inset, and a full longer one not", () => {
    const one = shown(
      renderCaption({ ...base, cue, job: { ...job, text: "Order" }, metrics: fakeMetrics() }),
    );
    const caption = one.querySelector('[part="caption"]');
    expect(caption?.hasAttribute("data-short-inset")).toBe(true);
    expect(caption?.hasAttribute("data-job")).toBe(true);
    const two = shown(renderCaption({ ...base, cue, job, metrics: fakeMetrics() }));
    expect(two.querySelector('[part="caption"]')?.hasAttribute("data-short-inset")).toBe(false);
  });

  it("gives a one-word job the width less the inset, then its short time when the full one is too wide", () => {
    // The till's held job and cue. jobSpace is the width - 2 × 4: "fire in 12 min" is 112px.
    const held: FloorMapJob = {
      text: "Held",
      time: "fire in 12 min",
      compact: "Held",
      compactTime: "12′",
    };
    const at = (width: number, height = 100, metrics = fakeMetrics()) =>
      shown(
        renderCaption({
          ...base,
          cue: { icon: "floor-held", text: "12′" },
          job: held,
          metrics,
          width,
          height,
        }),
      );
    const fits = at(120);
    expect(fits.querySelector('[part="time"]')?.textContent).toBe("fire in 12 min");
    expect(fits.querySelector('[part="caption"]')?.hasAttribute("data-short-time")).toBe(false);
    const tooWide = at(119);
    expect(tooWide.querySelector('[part="job"]')?.textContent).toBe("Held");
    expect(tooWide.querySelector('[part="time"]')?.textContent).toBe("12′");
    expect(tooWide.querySelector('[part="caption"]')?.hasAttribute("data-short-time")).toBe(true);
    // Under four name heights the compact job carries the short time, and is not marked.
    const compact = at(119, 36);
    expect(compact.querySelector('[part="cue"]')?.textContent).toBe("Held 12′");
    expect(compact.querySelector('[part="caption"]')?.hasAttribute("data-short-time")).toBe(false);
    // At 12px a character the 36px short time needs jobSpace 36, at width 44.
    const wide = fakeMetrics({ jobWidthOf: (text) => text.length * 12 });
    expect(at(44, 100, wide).querySelector('[part="time"]')?.textContent).toBe("12′");
    expect(at(43, 100, wide).querySelector('[part="job"]')).toBeNull();
  });

  it("uses separate lines for a short job and time only where both fit the circle", () => {
    const at = (
      round: boolean,
      compactTime = "4m",
      compact = "Order",
      over: Partial<typeof base> = {},
    ) =>
      shown(
        renderCaption({
          ...base,
          label: "3",
          cue,
          round,
          width: 56,
          height: 56,
          ...over,
          job: { ...job, time: "4 min ago", compact, compactTime },
          metrics: fakeMetrics({ fitsJob: (text, width) => text.length * 8 <= width }),
        }),
      );
    const split = at(true);
    expect(split.querySelector('[part="job"]')?.textContent).toBe("Order");
    expect(split.querySelector('[part="time"]')?.textContent).toBe("4m");
    expect(at(false).querySelector('[part="job"]')).toBeNull();
    expect(at(true, "1234567").querySelector('[part="time"]')).toBeNull();
    expect(at(true, "4m", "Collect").querySelector('[part="job"]')).toBeNull();
    const ring = at(true, "4m", "Order", { width: 50, height: 50, outlined: true });
    expect(ring.querySelector('[part="job"]')).toBeNull();
    const badge = at(true, "123m", "Order", { width: 54, height: 54, allergy: true });
    expect(badge.querySelector('[part="time"]')).toBeNull();
    const named = at(true, "4m", "Order", { label: "T1234" });
    expect(named.querySelector<HTMLElement>('[part="name"] span')?.style.fontSize).toBe("7px");
  });

  it("uses the middle of the circle for the job and the narrower edge for its time", () => {
    const at = (time?: string) =>
      shown(
        renderCaption({
          ...base,
          label: "3",
          cue,
          round: true,
          width: 56,
          height: 56,
          job: { text: "Order", compact: "Order", ...(time ? { time, compactTime: "4m" } : {}) },
          metrics: fakeMetrics({ fitsJob: (text, width) => text.length * 8 <= width }),
        }),
      );
    const timed = at("4 min");
    const caption = timed.querySelector<HTMLElement>('[part="caption"]')!;
    expect(caption.hasAttribute("data-short-time")).toBe(true);
    expect(caption.hasAttribute("data-short-inset")).toBe(true);
    expect(parseFloat(caption.style.maxWidth)).toBeCloseTo(Math.sqrt(56 ** 2 - 12.25 ** 2) - 8, 2);
    expect(timed.querySelector('[part="time"]')?.textContent).toBe("4 min");
    expect(at("4 mins").querySelector('[part="time"]')?.textContent).toBe("4m");
    const untimed = at();
    expect(untimed.querySelector('[part="job"]')?.textContent).toBe("Order");
    expect(untimed.querySelector('[part="time"]')).toBeNull();
  });

  it("fits a short job against a plain circle's edge only while the letters clear it", () => {
    const at = (
      size: number,
      compact: string,
      over: Partial<typeof base> & { fill?: "seated" } = {},
    ) =>
      shown(
        renderCaption({
          ...base,
          label: "3",
          cue,
          round: true,
          width: size,
          height: size,
          ...over,
          job: { text: "Take the order", compact },
          metrics: fakeMetrics({ fitsJob: (text, width) => text.length * 8 <= width }),
        }),
      ).querySelector('[part="cue"]')?.textContent;

    // The 40px word and its 26⅔px band need just over 48px across the circle.
    expect(at(49, "Order")).toBe("Order");
    expect(at(48, "Order")).toBeUndefined();
    expect(at(49, "Order", { height: 50 })).toBeUndefined();
    expect(at(49, "Order", { outlined: true })).toBeUndefined();
    expect(at(49, "Order", { allergy: true })).toBeUndefined();
    expect(at(60, "Finish", { allergy: true })).toBeUndefined();
    expect(at(49, "Order", { fill: "seated" })).toBeUndefined();

    // The longer word clears the curve first but still needs both 4px insets.
    expect(at(64, "Collect")).toBe("Collect");
    expect(at(63, "Collect")).toBeUndefined();
  });

  it("fits a round table's compact job in the wider band through its middle", () => {
    // Height 50: the caption is 50 × √½ ≈ 35 high, under the full job's 40; the band at the compact
    // height 30 is √(1 - (30/50)²) = 0.8 of the width, so "Order 4m" (64px) needs 0.8w - 8 ≥ 64.
    const at = (width: number) =>
      shown(
        renderCaption({
          ...base,
          cue: { icon: "floor-bill", text: "Bill" },
          job: { ...job, time: "12:30" },
          metrics: fakeMetrics(),
          width,
          height: 50,
          round: true,
        }),
      );
    const fits = at(90);
    expect(fits.querySelector('[part="job"]')).toBeNull();
    expect(fits.querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
    const oval = at(89);
    expect(oval.querySelector('[part="job"]')?.textContent).toBe("Order");
    expect(oval.querySelector('[part="time"]')?.textContent).toBe("4m");
  });

  it("takes the fill's inset off a merged table's compact job", () => {
    // compactSpace is width - 2 × (4 + 4) with the fill.
    const at = (width: number) =>
      shown(
        renderCaption({
          ...base,
          cue: { icon: "floor-bill", text: "Bill" },
          job: { ...job, time: "12:30" },
          metrics: fakeMetrics(),
          width,
          height: 36,
          fill: "seated",
        }),
      );
    expect(at(80).querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
    expect(at(79).querySelector('[part="caption"]')).toBeNull();
  });
});

describe("renderCaption: the name alone", () => {
  it("wraps the name from exactly 2.4 name heights", () => {
    const at = shown(renderCaption({ ...base, metrics: fakeMetrics(), height: 24 }));
    expect(at.querySelector('[part="name"]')?.hasAttribute("data-wrap")).toBe(true);
  });

  it("keeps the name on one line under 2.4 name heights", () => {
    const below = shown(renderCaption({ ...base, metrics: fakeMetrics(), height: 23 }));
    expect(below.querySelector('[part="name"]')?.hasAttribute("data-wrap")).toBe(false);
  });

  it("keeps the name on one line beside an allergy badge", () => {
    const view = shown(renderCaption({ ...base, metrics: fakeMetrics(), allergy: true }));
    expect(view.querySelector('[part="name"]')?.hasAttribute("data-wrap")).toBe(false);
  });

  it("keeps the name on one line until it has been measured", () => {
    const view = shown(renderCaption({ ...base }));
    expect(view.querySelector('[part="name"]')?.hasAttribute("data-wrap")).toBe(false);
  });
});

describe("renderCaption: a name on one line, wider than its caption", () => {
  // Names are 10px a character at size 10. A name alone keeps 2px clear each side of the table's edge
  // or its ring; in a circle, its 7.5px tall letters fit an ellipse that far inside. The ring takes
  // 5px each side and a merge's fill 4px, and a name too wide for those is fitted to 2px less than
  // its space.
  const size = (state: Partial<Parameters<typeof renderCaption>[0]>) =>
    shown(renderCaption({ ...base, metrics: fakeMetrics(), ...state })).querySelector<HTMLElement>(
      '[part="name"] span',
    )?.style.fontSize;
  const plainCue: FloorMapCue = { icon: null, text: "2" };
  it.each<[string, Partial<Parameters<typeof renderCaption>[0]>, number]>([
    ["alone", { label: "B10", height: 23 }, 34],
    ["alone in a circle", { label: "B10", height: 23, circle: true }, 37],
    ["alone in a ringed circle", { label: "B10", height: 23, circle: true, outlined: true }, 69],
    ["alone in a ring", { label: "B10", height: 23, outlined: true }, 44],
    ["of two words", { label: "C 12", height: 23 }, 44],
    ["of a joined party", { label: "T10 + T11", height: 23, fill: "seated" }, 98],
    ["beside a plain cue", { cue: plainCue }, 100],
    ["of two words beside a compact cue", { label: "ABCD FGHIJ", height: 35, cue }, 100],
    ["above a full job", { cue, job }, 112],
    ["above a one-word job", { cue, job: { text: "Order", compact: "Order" } }, 108],
    ["above a compact job", { cue, job, height: 35 }, 108],
    ["above a round table's full job", { cue, job, round: true }, 112],
    ["above a round table's compact job", { cue, job, round: true, height: 48 }, 108],
  ])("draws a name %s smaller only once it is cut", (_where, state, whole) => {
    expect(size({ ...state, width: whole })).toBeUndefined();
    expect(size({ ...state, width: whole - 1 })).toBe("9px");
  });

  it("fits a turned table's name to its band, and keeps a name that wraps at its size", () => {
    // The band leaves 22.43px.
    const turned = { width: 42.43, height: 42.43, turned: { width: 30, height: 30, rotation: 45 } };
    expect(size({ ...turned, label: "B1" })).toBeUndefined();
    expect(size({ ...turned, label: "B10" })).toBe("6px");
    expect(size({ label: "B10", width: 20, height: 24 })).toBeUndefined();
  });

  it("draws one word smaller on a table tall enough to wrap, only while that fits it on one line", () => {
    // "B10" is 18px wide at the smallest size, 6px, and keeps 2px clear each side.
    const at = (label: string, width: number) => {
      const state = { label, width, height: 24 };
      const view = shown(renderCaption({ ...base, metrics: fakeMetrics(), ...state }));
      return [size(state), view.querySelector('[part="name"]')!.hasAttribute("data-wrap")];
    };
    expect(at("B10", 34)).toEqual([undefined, true]);
    expect(at("B10", 33)).toEqual(["9px", false]);
    expect(at("B10", 22)).toEqual(["6px", false]);
    expect(at("B10", 21)).toEqual([undefined, true]);
    expect(at("B 1", 33)).toEqual([undefined, true]);
  });

  describe("marks a name alone to run past its space only where it then fits whole", () => {
    // "ABCDE" is 30px wide at the smallest size, 6px. Its limit keeps the usual fit's 2px slack.
    const spill = (state: Partial<Parameters<typeof renderCaption>[0]>) => {
      const name = shown(
        renderCaption({ ...base, metrics: fakeMetrics(), label: "ABCDE", height: 23, ...state }),
      ).querySelector<HTMLElement>('[part="name"]')!;
      return name.hasAttribute("data-spill");
    };

    it.each<[string, Partial<Parameters<typeof renderCaption>[0]>, number]>([
      ["on a plain table", {}, 32],
      ["over its ring", { outlined: true }, 32],
      [
        "inside a ringed joined table's fill, which pads it",
        { outlined: true, fill: "seated" },
        40,
      ],
    ])("%s from the width its smallest size needs, plus the slack", (_where, state, width) => {
      expect(spill({ ...state, width })).toBe(true);
      expect(spill({ ...state, width: width - 1 })).toBe(false);
    });

    it("not where it fits its space, wraps, sits beside a cue, or has not been measured", () => {
      expect(spill({ width: 100 })).toBe(false);
      // Without a ring, a joined table's usual space is already its limit less the slack.
      expect(spill({ width: 39, fill: "seated" })).toBe(false);
      expect(spill({ width: 30, height: 24 })).toBe(false);
      expect(spill({ width: 30, cue: { icon: null, text: "2" } })).toBe(false);
      expect(spill({ width: 30, metrics: undefined })).toBe(false);
      const turned = { width: 30, height: 30, rotation: 45 };
      expect(spill({ width: 42.43, height: 42.43, turned, metrics: undefined })).toBe(false);
    });

    it("on a turned table, only as wide as the shape is across the name's line", () => {
      // A 60 × 30 px table turned 45° is 42.43 - h px across a band h px tall through its
      // middle: the name's line at 6px is 7.2px tall, leaving 35.23px; the allergy badge's 12px
      // more leaves 23.23px.
      const turned = {
        width: 63.64,
        height: 63.64,
        turned: { width: 60, height: 30, rotation: 45 },
      };
      const drawn = (state: Partial<Parameters<typeof renderCaption>[0]>) => {
        const name = shown(
          renderCaption({ ...base, metrics: fakeMetrics(), ...turned, ...state }),
        ).querySelector<HTMLElement>('[part="name"]')!;
        return [name.hasAttribute("data-spill"), Number.parseFloat(name.style.maxWidth)];
      };
      const [marked, maxWidth] = drawn({ label: "ABCDE" });
      expect(marked).toBe(true);
      expect(maxWidth).toBeCloseTo(35.23, 2);
      expect(drawn({ label: "ABCDEF" })[0]).toBe(false);
      // A name 55px wide is 33px at 6px, inside 35.23px less the slack; one 56px wide is not.
      const wide = (px: number) => fakeMetrics({ widthOf: () => px });
      expect(drawn({ metrics: wide(55) })[0]).toBe(true);
      expect(drawn({ metrics: wide(56) })[0]).toBe(false);
      expect(drawn({ label: "ABCDE", width: 32 })).toEqual([true, 32]);
      expect(drawn({ label: "ABCDE", width: 31 })[0]).toBe(false);
      const [badged, badgedWidth] = drawn({ label: "ABC", allergy: true });
      expect(badged).toBe(true);
      expect(badgedWidth).toBeCloseTo(23.23, 2);
      expect(drawn({ label: "ABCD", allergy: true })[0]).toBe(false);
    });
  });
});

describe("renderCaption: the cue", () => {
  // Not outlined, no fill: space is the width; an icon takes cueIconSpace (14) more.
  const cueView = (cueValue: FloorMapCue, width: number, metrics = fakeMetrics()) =>
    shown(renderCaption({ ...base, cue: cueValue, metrics, width }));

  it("shows the whole cue text when it exactly fits beside its icon", () => {
    const view = cueView({ icon: "floor-bill", text: "Seated", compact: "S" }, 62);
    expect(view.querySelector(".cue-text")?.textContent).toBe("Seated");
    expect(view.querySelector("wt-icon")?.getAttribute("name")).toBe("floor-bill");
  });

  it("shows the compact cue when the whole text is one pixel too wide beside its icon", () => {
    const view = cueView({ icon: "floor-bill", text: "Seated", compact: "S" }, 61);
    expect(view.querySelector(".cue-text")?.textContent).toBe("S");
  });

  it("chooses the short cue when the whole cue would fill the inset", () => {
    const delivery: FloorMapCue = { icon: "floor-step", text: "To serve", compact: "1" };
    const metrics = fakeMetrics({ cueInset: 12 });
    expect(cueView(delivery, 101, metrics).querySelector(".cue-text")?.textContent).toBe("1");
    expect(cueView(delivery, 102, metrics).querySelector(".cue-text")?.textContent).toBe(
      "To serve",
    );
  });

  it("keeps the count beside the icon on a map tile barely wide enough to show a cue", () => {
    const delivery: FloorMapCue = { icon: "floor-step", text: "To serve", compact: "1" };
    const view = cueView(delivery, 36, fakeMetrics({ cueInset: 12 }));
    expect(view.querySelector("wt-icon")?.getAttribute("name")).toBe("floor-step");
    expect(view.querySelector(".cue-text")?.textContent).toBe("1");
  });

  it("gives a cue without an icon the whole space", () => {
    const view = cueView({ icon: null, text: "Seated", compact: "S" }, 48);
    expect(view.querySelector(".cue-text")?.textContent).toBe("Seated");
    expect(view.querySelector("wt-icon")).toBeNull();
  });

  it("shows the compact cue when it exactly fits, and no text when it does not", () => {
    const fits = cueView({ icon: null, text: "Seated", compact: "Sit" }, 24);
    expect(fits.querySelector(".cue-text")?.textContent).toBe("Sit");
    const neither = cueView({ icon: null, text: "Seated", compact: "Sit" }, 23);
    expect(neither.querySelector(".cue-text")).toBeNull();
    expect(neither.querySelector('[part="cue"]')?.textContent).toBe("");
  });

  it("keeps a cue with no compact form whole, however narrow", () => {
    const view = cueView({ icon: null, text: "Seated" }, 10);
    expect(view.querySelector(".cue-text")?.textContent).toBe("Seated");
    expect(view.querySelector('[part="cue"]')?.classList.contains("whole-cue")).toBe(false);
  });

  it("marks a cue with a compact form as a whole cue", () => {
    const view = cueView({ icon: null, text: "Seated", compact: "S" }, 100);
    expect(view.querySelector('[part="cue"]')?.classList.contains("whole-cue")).toBe(true);
  });

  it("shows the whole cue and its icon until the caption has been measured", () => {
    const view = shown(
      renderCaption({
        ...base,
        cue: { icon: "floor-bill", text: "Seated", compact: "S" },
        width: 1,
      }),
    );
    expect(view.querySelector(".cue-text")?.textContent).toBe("Seated");
    expect(view.querySelector("wt-icon")).not.toBeNull();
  });

  it("shrinks a one-word name beside a compact cue only when it is wider than the cue less half an inset", () => {
    // The 100px name fits a 102px cue (102 - 4 / 2); at 101 it shrinks to 10 × 99 / 100.
    const nameSpan = (width: number) =>
      cueView(cue, width).querySelector<HTMLElement>('[part="name"] span');
    expect(nameSpan(102)).toBeNull();
    expect(nameSpan(101)?.style.fontSize).toBe("9px");
  });

  it("wraps a name of several words beside a compact cue from 3.6 name heights", () => {
    // 3.6 heights of a 15px name is 54px.
    const wraps = (label: string, height: number, cueValue = cue, allergy = false) =>
      shown(
        renderCaption({
          ...base,
          label,
          cue: cueValue,
          metrics: fakeMetrics({ nameSize: 15 }),
          height,
          allergy,
        }),
      )
        .querySelector('[part="name"]')
        ?.hasAttribute("data-wrap");
    expect(wraps("Big table", 54)).toBe(true);
    expect(wraps("Big table", 53)).toBe(false);
    expect(wraps("Big table", 66, cue, true)).toBe(false);
    expect(wraps("ABCDEFGHIJ", 54)).toBe(false);
    expect(wraps("Big table", 54, { icon: null, text: "Seated" })).toBe(false);
  });
});

describe("captionMetrics", () => {
  function probes({ name = true, job = true } = {}): HTMLElement {
    const root = attached();
    root.style.setProperty("--wt-space-1", "4px");
    root.style.setProperty("--wt-space-2", "8px");
    root.style.setProperty("--wt-space-3", "16px");
    if (name) {
      const probe = document.createElement("span");
      probe.className = "name-probe";
      probe.style.cssText = "font: 700 20px sans-serif; line-height: 24px;";
      root.append(probe);
    }
    if (job) {
      const probe = document.createElement("span");
      probe.className = "job-probe";
      probe.style.cssText =
        "position: absolute; inline-size: 12px; font: 700 15px sans-serif; line-height: 18px;";
      root.append(probe);
    }
    return root;
  }

  it("measures nothing until both probes are drawn", () => {
    expect(captionMetrics(probes({ name: false }))).toBeUndefined();
    expect(captionMetrics(probes({ job: false }))).toBeUndefined();
    expect(captionMetrics(probes({ name: false, job: false }))).toBeUndefined();
  });

  it("reads the spacing and line heights from the probes' styles", () => {
    const metrics = captionMetrics(probes());
    expect(metrics).toMatchObject({
      nameSize: 20,
      inset: 4,
      jobInset: 10,
      badgeSpace: 16,
      cueIconSpace: 16,
      compactHeight: 42,
    });
    expect(metrics?.threeLineHeight).toBeCloseTo(92.4);
  });

  it("sizes the caption's measuring elements from its stylesheet and the tokens", () => {
    const host = attached();
    applyTokens(host);
    const root = host.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [captionStyles.styleSheet!];
    render(
      html`<span class="name-probe" aria-hidden="true"></span>
        <span class="job-probe" aria-hidden="true"></span>`,
      root,
    );
    const rootSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const length = (token: string) => {
      const value = getComputedStyle(host).getPropertyValue(token).trim();
      expect(value, token).toMatch(/^\d+(\.\d+)?(px|rem)$/);
      return Number.parseFloat(value) * (value.endsWith("rem") ? rootSize : 1);
    };
    const nameSize = Number.parseFloat(getComputedStyle(host).fontSize);
    const small = length("--wt-font-size-sm");
    const jobSize = (small + length("--wt-font-size-md")) / 2;
    const metrics = captionMetrics(root)!;
    expect(metrics.nameSize).toBe(nameSize);
    expect(metrics.inset).toBe(length("--wt-space-1"));
    expect(metrics.jobInset).toBe(length("--wt-space-2") + length("--wt-space-1") / 2);
    expect(metrics.badgeSpace).toBe(length("--wt-space-3"));
    expect(metrics.cueIconSpace).toBe(small + length("--wt-space-1"));
    expect(metrics.minCueSpace).toBe(length("--wt-tap-min"));
    expect(metrics.compactHeight).toBeCloseTo(1.05 * (nameSize + jobSize), 1);
    expect(metrics.threeLineHeight).toBeCloseTo(1.2 * (nameSize + 3 * jobSize + small));
    expect(getComputedStyle(root.querySelector(".job-probe")!).fontWeight).toBe(
      getComputedStyle(host).getPropertyValue("--wt-font-weight-bold").trim(),
    );
  });

  it("gives the same metrics while the probes' styles are unchanged, and new ones once one changes", () => {
    const root = probes();
    const metrics = captionMetrics(root);
    expect(captionMetrics(root)).toBe(metrics);
    expect(captionMetrics(probes())).toBe(metrics);
    root.style.setProperty("--wt-space-1", "6px");
    const changed = captionMetrics(root);
    expect(changed).not.toBe(metrics);
    expect(changed?.inset).toBe(6);
  });

  it("gives new metrics once a font finishes loading, its styles unchanged", () => {
    const root = probes();
    const metrics = captionMetrics(root);
    expect(captionMetrics(root)).toBe(metrics);
    document.fonts.dispatchEvent(new Event("loadingdone"));
    const reloaded = captionMetrics(root);
    expect(reloaded).not.toBe(metrics);
    expect(captionMetrics(root)).toBe(reloaded);
  });

  it("counts a spacing the page does not declare as no space", () => {
    const root = probes();
    root.style.removeProperty("--wt-space-1");
    root.style.removeProperty("--wt-space-2");
    const metrics = captionMetrics(root);
    expect(metrics?.inset).toBe(0);
    expect(metrics?.jobInset).toBe(0);
    expect(metrics?.cueIconSpace).toBe(12);
  });

  it("measures job text in the job font, not the larger name font", () => {
    const metrics = captionMetrics(probes());
    expect(metrics?.jobWidthOf("Take order")).toBeGreaterThan(0);
    expect(metrics?.widthOf("Take order")).toBeGreaterThan(metrics?.jobWidthOf("Take order") ?? 0);
  });

  describe("fitsJob", () => {
    it("fits text exactly as wide as the line", () => {
      const metrics = captionMetrics(probes()) as CaptionMetrics;
      expect(metrics.fitsJob("ab", metrics.jobWidthOf("ab"), 1)).toBe(true);
      expect(metrics.fitsJob("ab", metrics.jobWidthOf("ab") - 1, 1)).toBe(false);
    });

    it("joins words with one space, whatever spacing the text has", () => {
      const metrics = captionMetrics(probes()) as CaptionMetrics;
      const width = metrics.jobWidthOf("ab cd");
      expect(metrics.fitsJob("ab  cd", width, 1)).toBe(true);
      expect(metrics.fitsJob("ab cd ", width, 1)).toBe(true);
    });

    it("wraps onto as many lines as allowed, and no more", () => {
      const metrics = captionMetrics(probes()) as CaptionMetrics;
      const width = metrics.jobWidthOf("abcd");
      expect(metrics.fitsJob("abcd abcd abcd", width, 3)).toBe(true);
      expect(metrics.fitsJob("abcd abcd abcd", width, 2)).toBe(false);
    });

    it("refuses a word wider than the line, and fits one exactly as wide", () => {
      const metrics = captionMetrics(probes()) as CaptionMetrics;
      const width = metrics.jobWidthOf("WW");
      expect(metrics.fitsJob("i WW", width, 2)).toBe(true);
      expect(metrics.fitsJob("i WWW", width, 3)).toBe(false);
    });
  });
});
