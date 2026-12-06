import { html, render } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import {
  captionMetrics,
  captionStyles,
  renderCaption,
  type CaptionMetrics,
} from "./floor-map-caption.js";
import type { FloorMapCue, FloorMapJob } from "./floor-map-fills.js";
import { applyTokens } from "./tokens/index.js";

/** Name text is 10px a character and job text 8px, so each case can put a width on a boundary. */
function fakeMetrics(overrides: Partial<CaptionMetrics> = {}): CaptionMetrics {
  return {
    widthOf: (text) => text.length * 10,
    jobWidthOf: (text) => text.length * 8,
    fitsJob: () => true,
    nameSize: 10,
    compactHeight: 30,
    threeLineHeight: 60,
    badgeSpace: 12,
    inset: 4,
    jobInset: 6,
    cueInset: 0,
    minCueSpace: 44,
    cueIconSpace: 14,
    ...overrides,
  };
}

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

describe("renderCaption: which name fits", () => {
  // Label is 100px wide; space is the width less 2 × (inset + 1) when outlined and 2 × inset when
  // drawn over a merge's fill.
  it("keeps the full name when it exactly fills an outlined merged table's space", () => {
    const metrics = fakeMetrics();
    const caption = renderCaption({
      ...base,
      shortLabel: "T1",
      metrics,
      width: 118,
      outlined: true,
      fill: "seated",
    });
    expect(caption.name).toBe("ABCDEFGHIJ");
  });

  it("shortens the name when it is one pixel too wide for an outlined merged table", () => {
    const caption = renderCaption({
      ...base,
      shortLabel: "T1",
      metrics: fakeMetrics(),
      width: 117,
      outlined: true,
      fill: "seated",
    });
    expect(caption.name).toBe("T1");
  });

  it("does not take the outline's inset from a table without an outline", () => {
    const fits = renderCaption({
      ...base,
      shortLabel: "T1",
      metrics: fakeMetrics(),
      width: 108,
      fill: "seated",
    });
    const tooWide = renderCaption({
      ...base,
      shortLabel: "T1",
      metrics: fakeMetrics(),
      width: 107,
      fill: "seated",
    });
    expect([fits.name, tooWide.name]).toEqual(["ABCDEFGHIJ", "T1"]);
  });

  it("keeps the full name when the short one is no narrower", () => {
    const caption = renderCaption({
      ...base,
      label: "ABCDE",
      shortLabel: "VWXYZ",
      metrics: fakeMetrics(),
      width: 20,
    });
    expect(caption.name).toBe("ABCDE");
  });

  it("keeps the full name when nothing has been measured yet", () => {
    const caption = renderCaption({ ...base, shortLabel: "T1", width: 1, allergy: true });
    expect(caption.name).toBe("ABCDEFGHIJ");
    expect(shown(caption).querySelector('[part="name"]')?.textContent).toBe("ABCDEFGHIJ");
  });

  it("keeps the full name of a table narrower than its outline before it is measured", () => {
    const caption = renderCaption({ ...base, shortLabel: "T1", width: 1, outlined: true });
    expect(caption.name).toBe("ABCDEFGHIJ");
  });

  it("keeps the only name of a table narrower than its outline", () => {
    const caption = renderCaption({ ...base, metrics: fakeMetrics(), width: 1, outlined: true });
    expect(caption.name).toBe("ABCDEFGHIJ");
  });

  it("fits the name beside a cue in the full space when no job is shown", () => {
    const caption = renderCaption({
      ...base,
      shortLabel: "T1",
      cue: { icon: null, text: "Seated" },
      metrics: fakeMetrics(),
      width: 100,
    });
    expect(caption.name).toBe("ABCDEFGHIJ");
  });

  it("uses the short name when only it fits inside a compact cue's inset", () => {
    const caption = renderCaption({
      ...base,
      shortLabel: "T1",
      cue,
      metrics: fakeMetrics({ cueInset: 12 }),
      width: 112,
    });
    expect(caption.name).toBe("T1");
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

  it("fits the name of a table with a job but no cue in the whole width", () => {
    // jobSpace would be 105 - 2 × 6 = 93, too narrow for the 100px label; space is 105.
    const caption = renderCaption({
      ...base,
      shortLabel: "T1",
      job,
      metrics: fakeMetrics(),
      width: 105,
    });
    expect(caption.name).toBe("ABCDEFGHIJ");
  });

  it("fits the name above a full job in the job's narrower space", () => {
    const caption = renderCaption({
      ...base,
      shortLabel: "T1",
      cue,
      job,
      metrics: fakeMetrics(),
      width: 105,
    });
    expect(caption.name).toBe("T1");
    expect(shown(caption).querySelector('[part="job"]')?.textContent).toBe("Take order");
  });

  it("fits the name beside a compact job in the compact space", () => {
    // Not full (height under 4 × nameSize); compactSpace is 105 - 2 × 4 = 97.
    const caption = renderCaption({
      ...base,
      shortLabel: "T1",
      cue,
      job,
      metrics: fakeMetrics(),
      width: 105,
      height: 35,
    });
    expect(caption.name).toBe("T1");
    expect(shown(caption).querySelector('[part="cue"]')?.textContent).toBe("Order 4m");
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
    expect(metrics.compactHeight).toBeCloseTo(1.05 * (nameSize + jobSize), 1);
    expect(metrics.threeLineHeight).toBeCloseTo(1.2 * (nameSize + 3 * jobSize + small));
    expect(getComputedStyle(root.querySelector(".job-probe")!).fontWeight).toBe(
      getComputedStyle(host).getPropertyValue("--wt-font-weight-bold").trim(),
    );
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
