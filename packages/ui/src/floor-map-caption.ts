import { css, html, nothing } from "lit";
import { styleMap } from "lit/directives/style-map.js";
import type { FloorMapCue, FloorMapFill, FloorMapJob } from "./floor-map-fills.js";

export const captionStyles = css`
  [part="name"] {
    position: relative;
    max-width: 100%;
    max-block-size: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    text-wrap: nowrap;
  }

  [part="name"][data-wrap] {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-height: 1.2;
    overflow-wrap: anywhere;
    text-wrap: var(--wt-floor-map-name-wrap, nowrap);
  }

  /* A smaller name alone: only its own line has height, or the part's full-size one draws it low. */
  [part="table"] > [part="name"]:has(> span) {
    line-height: 0;

    > span {
      line-height: normal;
    }
  }

  /* Positioned, or it paints under the table's own shape. */
  [part="caption"] {
    position: relative;
    display: flex;
    flex-direction: column;
    max-width: 100%;
    overflow: hidden;
    line-height: 1.2;
  }

  /* Clear, left and right, of the thickest outline drawn inside the shape: Late's. */
  [part="table"]:has(> [part="shape"][data-outline]) > [part="name"],
  [part="table"]:has(> [part="shape"][data-outline])
    > [part="caption"]:is(:not([data-job]), [data-short-inset]) {
    max-width: calc(100% - 2 * (var(--wt-space-1) + 1px));
  }

  /* As specific as the ring's rule above, which this later rule must beat. */
  [part="table"]:has(> [part="shape"]) > [part="name"][data-spill] {
    max-width: 100%;
  }

  /* Keeps each letter apart from the ring it runs over. */
  [part="table"]:has(> [part="shape"][data-outline]) > [part="name"][data-spill] {
    -webkit-text-stroke: calc(var(--wt-space-1) * 0.75) var(--floor-fill);
    paint-order: stroke fill;
    overflow: visible;
  }

  [part="table"]:has(> [part="allergy"]) > :is([part="caption"], [part="name"]) {
    margin-block-start: var(--wt-space-3);
    max-block-size: calc(100% - var(--wt-space-3));
  }

  [part="caption"][data-job] {
    max-width: calc(100% - 2 * (var(--wt-space-2) + var(--wt-space-1) / 2));
  }

  [part="caption"][data-short-inset] {
    max-width: calc(100% - 2 * var(--wt-space-1));
  }

  [part="caption"][data-compact-cue] {
    margin-inline: clamp(0px, (100% - var(--wt-tap-min)) / 2, var(--wt-space-3));

    [part="name"] {
      text-align: center;
      overflow-wrap: normal;
    }
  }

  :is([part="caption"]:is([data-compact], [data-short-time]), .name-probe, .job-probe) {
    line-height: 1.05;
  }

  [part="cue"] {
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    justify-content: center;
    font-size: var(--wt-font-size-sm);
    text-wrap: nowrap;
    overflow: hidden;
  }

  [part="cue"] .cue-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  [part="cue"] wt-icon {
    flex: none;
    color: inherit;
  }

  /* Painted in the fill, over the seam between a merge's tables. */
  [part="table"][data-merge] > [part="name"],
  [part="table"][data-merge] [part="caption"] {
    padding-inline: var(--wt-space-1);
    border-radius: var(--wt-radius-sm);
  }

  .name-probe,
  .job-probe {
    position: absolute;
    visibility: hidden;
    inline-size: var(--wt-font-size-sm);
  }

  [part="cue"].whole-cue,
  [part="job"],
  .job-probe {
    font-size: var(
      --wt-floor-job-size,
      calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2)
    );
    font-weight: var(--wt-font-weight-bold);
  }

  [part="job"] {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    overflow: hidden;
  }

  [part="time"] {
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
    text-wrap: nowrap;
  }
`;

export interface CaptionMetrics {
  widthOf: (text: string) => number;
  jobWidthOf: (text: string) => number;
  fitsJob: (text: string, width: number, maxLines: number) => boolean;
  nameSize: number;
  /** A full caption's line heights: the name's, each job line's and the time's. */
  lineHeight: { name: number; job: number; time: number };
  compactHeight: number;
  threeLineHeight: number;
  badgeSpace: number;
  inset: number;
  jobInset: number;
  cueInset: number;
  minCueSpace: number;
  cueIconSpace: number;
}

let measuring: CanvasRenderingContext2D | null = null;

let lastMetrics: { styles: string; metrics: CaptionMetrics } | null = null;

/** A face that finishes loading can change the text's widths without changing the computed styles. */
let fontLoads = 0;
let watchingFonts = false;

const fontOf = ({ fontWeight, fontSize, fontFamily }: CSSStyleDeclaration) =>
  `${fontWeight} ${fontSize} ${fontFamily}`;

/** Measures text in the font of `styles`, each text once; undefined where the browser gives no
 * drawing context. */
export function textWidths(styles: CSSStyleDeclaration): ((text: string) => number) | undefined {
  measuring ??= document.createElement("canvas").getContext("2d");
  const canvas = measuring;
  if (canvas === null) return undefined;
  const font = fontOf(styles);
  const widths = new Map<string, number>();
  return (text) => {
    let width = widths.get(text);
    if (width === undefined) {
      canvas.font = font;
      width = canvas.measureText(text).width;
      widths.set(text, width);
    }
    return width;
  };
}

const leastNameSize = (size: number) => Math.round(size * 0.6);

/** The font size that fits a name `width` px wide at `size` into `space`, but never below 0.6 of
 * `size` rounded to a whole px, where the name can still be cut. */
export function fittedNameSize(size: number, width: number, space: number): string {
  return `${Math.max(leastNameSize(size), Math.floor((size * space) / width))}px`;
}

/** The last call's object while the styles it reads are unchanged and no font has finished
 * loading since, so a caller may compare it to skip work. */
export function captionMetrics(root: HTMLElement | DocumentFragment): CaptionMetrics | undefined {
  const name = root.querySelector(".name-probe");
  const job = root.querySelector(".job-probe");
  if (name === null || job === null) return undefined;
  const styles = getComputedStyle(name);
  const widthOf = textWidths(styles);
  const canvas = measuring;
  if (widthOf === undefined || canvas === null) return undefined;
  if (!watchingFonts) {
    watchingFonts = true;
    document.fonts.addEventListener("loadingdone", () => fontLoads++);
  }
  const jobStyle = getComputedStyle(job);
  const read = {
    nameFont: fontOf(styles),
    jobFont: fontOf(jobStyle),
    nameSize: styles.fontSize,
    nameLineHeight: styles.lineHeight,
    jobSize: jobStyle.fontSize,
    jobLineHeight: jobStyle.lineHeight,
    smallSize: jobStyle.inlineSize,
    inset: styles.getPropertyValue("--wt-space-1"),
    jobSpace: styles.getPropertyValue("--wt-space-2"),
    wideInset: styles.getPropertyValue("--wt-space-3"),
    tapMin: styles.getPropertyValue("--wt-tap-min"),
  };
  const key = [fontLoads, ...Object.values(read)].join("|");
  if (lastMetrics?.styles === key) return lastMetrics.metrics;
  const { jobFont } = read;
  const jobWidthOf = (text: string) => {
    canvas.font = jobFont;
    return canvas.measureText(text).width;
  };
  const nameSize = Number.parseFloat(read.nameSize);
  const jobSize = Number.parseFloat(read.jobSize);
  const smallSize = Number.parseFloat(read.smallSize);
  const inset = Number.parseFloat(read.inset) || 0;
  const wideInset = Number.parseFloat(read.wideInset) || 0;
  const metrics: CaptionMetrics = {
    widthOf,
    jobWidthOf,
    fitsJob: (text, width, maxLines) => {
      canvas.font = jobFont;
      let lines = 1;
      let line = "";
      for (const word of text.trim().split(/\s+/)) {
        const next = line === "" ? word : `${line} ${word}`;
        if (canvas.measureText(next).width <= width) {
          line = next;
        } else {
          if (++lines > maxLines || canvas.measureText(word).width > width) return false;
          line = word;
        }
      }
      return true;
    },
    nameSize,
    lineHeight: { name: 1.2 * nameSize, job: 1.2 * jobSize, time: 1.2 * smallSize },
    compactHeight: Number.parseFloat(read.nameLineHeight) + Number.parseFloat(read.jobLineHeight),
    threeLineHeight: 1.2 * (nameSize + 3 * jobSize + smallSize),
    badgeSpace: wideInset,
    inset,
    jobInset: (Number.parseFloat(read.jobSpace) || 0) + inset / 2,
    cueInset: wideInset,
    minCueSpace: Number.parseFloat(read.tapMin) || 0,
    cueIconSpace: smallSize + inset,
  };
  lastMetrics = { styles: key, metrics };
  return metrics;
}

/** A rectangle drawn turned by other than a right angle, in px before the turn. */
export interface TurnedShape {
  width: number;
  height: number;
  rotation: number;
}

/** How wide `shape` is across the whole of a band `band` px tall through its centre. */
function turnedBand({ width, height, rotation }: TurnedShape, band: number) {
  const radians = (rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const half = band / 2;
  return Math.max(0, 2 * Math.min((width / 2 - half * sin) / cos, (height / 2 - half * cos) / sin));
}

interface CaptionBox {
  width: number;
  height: number;
  round?: boolean;
  /** Set for a turned shape, whose caption is fitted line by line inside it. */
  turned?: TurnedShape | undefined;
  /** Whether a job line has a time line under it. */
  timed?: boolean;
  fill?: FloorMapFill | undefined;
  metrics?: CaptionMetrics | undefined;
  outlined: boolean;
  allergy: boolean;
}

/** Splitting a short job and time can narrow the name line after the room has chosen its names. */
function spacesOf(box: CaptionBox) {
  const { width, height, round = false, turned, fill, metrics, outlined, allergy } = box;
  const inset = metrics?.inset ?? 0;
  const outlineInset = outlined ? inset + 1 : 0;
  const fillInset = fill === undefined ? 0 : inset;
  const badgeSpace = allergy ? (metrics?.badgeSpace ?? 0) : 0;
  const lines = metrics?.lineHeight ?? { name: 0, job: 0, time: 0 };
  // The allergy badge moves the caption down by half its space, still inside a band that much taller.
  const band = (bandHeight: number) =>
    turned === undefined ? width : turnedBand(turned, bandHeight + badgeSpace);
  const longWidth = turned ? band(lines.name) : round ? width * Math.SQRT1_2 : width;
  const compactHeight = metrics?.compactHeight ?? 0;
  // The short caption is centred in a shallower band, where the round table is wider.
  const shortWidth = turned
    ? band(compactHeight)
    : round
      ? width * Math.sqrt(Math.max(0, 1 - (compactHeight / height) ** 2))
      : width;
  const captionHeight = (round ? height * Math.SQRT1_2 : height) - badgeSpace;
  /** The job's width with `jobLines` lines; on a turned shape, the band the whole caption fills. */
  const jobSpace = (singleWord: boolean, jobLines = 1) => {
    const across = turned
      ? band(lines.name + jobLines * lines.job + (box.timed === true ? lines.time : 0))
      : longWidth;
    return singleWord
      ? across - 2 * (outlineInset + fillInset) - (outlined ? 0 : 2 * inset)
      : across - 2 * ((metrics?.jobInset ?? 0) + fillInset);
  };
  /** The job's line counts and the width each leaves it, widest first. A turned shape narrows
   * away from its middle, so each extra line leaves every line less width; a single word never
   * wraps. */
  const jobLayouts = (singleWord: boolean) =>
    turned
      ? [1, 2, 3]
          .map((lines) => ({ lines, space: jobSpace(singleWord, lines) }))
          .filter(({ lines, space }) => lines === 1 || (!singleWord && space > 0))
      : [
          {
            lines: metrics !== undefined && captionHeight >= metrics.threeLineHeight ? 3 : 2,
            space: jobSpace(singleWord),
          },
        ];
  return {
    inset,
    outlineInset,
    fillInset,
    longWidth,
    band,
    captionHeight,
    /** The px a round table's job caption is drawn wider than the space its job is fitted to. */
    beyondJob: turned ? 0 : width - longWidth,
    beyondCompactJob: turned ? 0 : width - shortWidth,
    turned: turned !== undefined,
    /** The width a cue caption, its name above its cue, lays out in. */
    cueAcross: band(lines.name + lines.job),
    tallForJob: turned ? jobSpace(false) > 0 : captionHeight >= (metrics?.nameSize ?? 0) * 4,
    tallForCompactJob: turned ? shortWidth > 0 : captionHeight >= compactHeight,
    compactSpace: shortWidth - 2 * (outlineInset + fillInset + (outlined ? 0 : inset)),
    jobLayouts,
    cueInset: (compactCue: boolean) =>
      compactCue && metrics !== undefined
        ? Math.max(outlineInset, Math.min(metrics.cueInset, (width - metrics.minCueSpace) / 2))
        : outlineInset,
  };
}

/** What a caption draws beside the name. */
export type NameBeside = "nothing" | "cue" | "compact cue" | "job" | "one-word job" | "compact job";

const BESIDES: readonly NameBeside[] = [
  "nothing",
  "cue",
  "compact cue",
  "job",
  "one-word job",
  "compact job",
];

/** The width the name has beside `beside`, with an inset clear each side, and beside a job the
 * least over the line counts it can wrap to; null where the box can never draw it: a cue or job
 * needs `cueShown`, and a job its height. */
export function nameSpace(box: CaptionBox & { cueShown: boolean }, beside: NameBeside) {
  const s = spacesOf(box);
  const besideCue = (compactCue: boolean) =>
    s.cueAcross - 2 * Math.max(s.inset, s.cueInset(compactCue) + s.fillInset);
  if (beside === "nothing")
    return s.longWidth - 2 * Math.max(s.inset, s.outlineInset + s.fillInset);
  if (!box.cueShown) return null;
  switch (beside) {
    case "cue":
      return besideCue(false);
    case "compact cue":
      return besideCue(true);
    case "job":
    case "one-word job":
      return s.tallForJob
        ? Math.min(...s.jobLayouts(beside === "one-word job").map(({ space }) => space))
        : null;
    case "compact job":
      return s.tallForCompactJob ? s.compactSpace : null;
  }
}

/** The least width the name has in any state its table can be drawn in: with its ring, and with
 * or without a job's time line and the allergy badge, which change how far a turned shape's job
 * can wrap and narrow its bands. */
export function narrowestNameSpace(
  box: Omit<CaptionBox, "outlined" | "allergy" | "timed"> & { cueShown: boolean },
) {
  return Math.min(
    ...[false, true].flatMap((allergy) =>
      [false, true].flatMap((timed) =>
        BESIDES.map(
          (beside) =>
            nameSpace({ ...box, outlined: true, allergy, timed }, beside) ??
            Number.POSITIVE_INFINITY,
        ),
      ),
    ),
  );
}

/** `useShortLabel` is the room's name form: a table shows its short name only in a short-name
 * room, and there whenever the short name is narrower. */
export function renderCaption({
  label,
  shortLabel,
  useShortLabel = false,
  cue,
  job,
  metrics,
  width,
  height,
  round = false,
  circle = false,
  turned,
  allergy,
  outlined,
  fill,
}: {
  label: string;
  shortLabel?: string | undefined;
  useShortLabel?: boolean;
  cue: FloorMapCue | null;
  job: FloorMapJob | null;
  metrics?: CaptionMetrics | undefined;
  width: number;
  height: number;
  round?: boolean;
  /** The table is drawn round: a name alone is fitted inside it even where `round` is off. */
  circle?: boolean;
  turned?: TurnedShape | undefined;
  allergy: boolean;
  outlined: boolean;
  fill?: FloorMapFill | undefined;
}) {
  const time = job?.time;
  const s = spacesOf({
    width,
    height,
    round,
    turned,
    timed: time !== undefined,
    fill,
    metrics,
    outlined,
    allergy,
  });
  const { inset, fillInset, captionHeight, compactSpace } = s;
  const singleWord = job !== null && !/\s/.test(job.text);
  const shortTime = job !== null && job.compact === job.text ? job.compactTime : undefined;
  const fitWithin = (jobSpace: number, maxLines: number) => {
    const fullTimeFits =
      time === undefined || metrics === undefined || metrics.jobWidthOf(time) <= jobSpace;
    const captionTime = fullTimeFits ? time : shortTime;
    const fits =
      metrics === undefined ||
      (job !== null &&
        s.tallForJob &&
        metrics.fitsJob(job.text, jobSpace, maxLines) &&
        (fullTimeFits ||
          (captionTime !== undefined && metrics.jobWidthOf(captionTime) <= jobSpace)));
    return { jobSpace, fullTimeFits, captionTime, fits };
  };
  const fits = s.jobLayouts(singleWord).map(({ lines, space }) => fitWithin(space, lines));
  const {
    jobSpace,
    fullTimeFits,
    captionTime,
    fits: jobFits,
  } = fits.find((fit) => fit.fits) ?? fits[0]!;
  const compact =
    job?.compactTime === undefined ? job?.compact : `${job.compact} ${job.compactTime}`;
  const showCompact =
    compact !== undefined &&
    (metrics === undefined || (s.tallForCompactJob && metrics.jobWidthOf(compact) <= compactSpace));
  const splitRound = () => {
    if (!round || jobFits || showCompact || !metrics || !job) return;
    if (time !== undefined && !job.compactTime) return;
    const { name, job: action } = metrics.lineHeight;
    const age = time === undefined ? 0 : metrics.lineHeight.time;
    const badge = allergy ? metrics.badgeSpace : 0;
    const padding = 2 * (s.outlineInset + fillInset + (outlined ? 0 : inset));
    const across = (band: number) =>
      width * Math.sqrt(Math.max(0, 1 - (band / height) ** 2)) - padding;
    // The short-time caption uses 1.05 line spacing instead of 1.2.
    const scale = 1.05 / 1.2;
    for (const lines of [1, 2]) {
      const middle = (lines * action + Math.abs(name - age)) * scale + badge;
      const space = across(middle);
      if (!metrics.fitsJob(job.compact, space, lines)) continue;
      const edge = across((name + lines * action + age) * scale + badge);
      if (time === undefined) return { space, edge, text: job.compact, age: undefined };
      const shown =
        job.compact === job.text && metrics.jobWidthOf(time) <= edge ? time : job.compactTime;
      if (shown !== undefined && metrics.jobWidthOf(shown) <= edge) {
        return { space, edge, text: job.compact, age: shown };
      }
    }
  };
  const split = splitRound();
  const fitsPlainCircle = () => {
    if (!round || Math.abs(width - height) >= 0.01 || outlined || allergy || fill) return false;
    if (!metrics || compact === undefined || !s.tallForCompactJob) return false;
    // The CSS inset and the curve both start at the outer edge. Allow about
    // a third of a job line for the space below the letters on both sides.
    const band = metrics.compactHeight - metrics.lineHeight.job / 3;
    const text = metrics.jobWidthOf(compact);
    return text <= width - 2 * inset && Math.hypot(text, band) <= width;
  };
  const full = job !== null && (jobFits || split !== undefined);
  const compactCue = job === null && cue?.compact !== undefined;
  const cueWidth = s.cueAcross - 2 * (s.cueInset(compactCue) + fillInset);
  const name =
    useShortLabel &&
    shortLabel !== undefined &&
    metrics !== undefined &&
    metrics.widthOf(shortLabel) < metrics.widthOf(label)
      ? shortLabel
      : label;
  const widthIfTurned = (maxWidth: number) =>
    s.turned ? styleMap({ maxWidth: `${Math.max(0, maxWidth)}px` }) : nothing;
  /** The name, fitted to `fitted` where one line of it is wider than `space`. The default leaves
   * slack for glyphs whose widths round up when rendered. The size is on a span inside the part,
   * because a page's `::part(name)` font size beats one on the part itself. */
  const oneLineName = (space: number, fitted = space - inset / 2) =>
    metrics === undefined || metrics.widthOf(name) <= space
      ? name
      : html`<span
          style=${styleMap({ fontSize: fittedNameSize(metrics.nameSize, metrics.widthOf(name), fitted) })}
          >${name}</span
        >`;
  if (cue === null || (job !== null && !full && !showCompact && !fitsPlainCircle())) {
    const turnedSpace = s.longWidth - 2 * Math.max(inset, s.outlineInset + fillInset);
    const space = s.turned ? turnedSpace : width - 2 * (s.outlineInset + fillInset);
    const edge = 2 * s.outlineInset + inset;
    const nameWidth = metrics?.widthOf(name) ?? 0;
    // Capitals and digits are about 3/4 of the font's size tall.
    const clear =
      circle && metrics !== undefined
        ? nameWidth /
          Math.hypot(nameWidth / (width - edge), (0.75 * metrics.nameSize) / (height - edge))
        : width - (s.turned ? inset : edge);
    const fitted = Math.min(space - inset / 2, clear);
    const oneLine = oneLineName(Math.min(space, clear), fitted);
    const least = metrics === undefined ? 0 : leastNameSize(metrics.nameSize);
    const fitsAtLeast = (room: number) =>
      metrics !== undefined && metrics.widthOf(name) * least <= room * metrics.nameSize;
    const tooWide = metrics !== undefined && !fitsAtLeast(fitted);
    // One word broken onto two lines can read as another table's number.
    const wrap =
      !s.turned &&
      !allergy &&
      metrics !== undefined &&
      height >= metrics.nameSize * 2.4 &&
      (oneLine === name || /\s/.test(name) || tooWide);
    // Never past the table's box, a turned shape's sides across the name's line, or a joined
    // table's padding.
    const limit =
      (s.turned && metrics !== undefined
        ? Math.min(width, s.band((metrics.lineHeight.name * least) / metrics.nameSize))
        : width) -
      2 * fillInset;
    const spill = !wrap && tooWide && fitsAtLeast(limit - inset / 2);
    return {
      name,
      content: html`<span
        part="name"
        data-fill=${fill ?? nothing}
        ?data-wrap=${wrap}
        ?data-spill=${spill}
        style=${widthIfTurned(spill ? limit : turnedSpace)}
        >${wrap ? name : oneLine}</span
      >`,
    };
  }
  const cueSpace = cueWidth - (cue.icon === null ? 0 : (metrics?.cueIconSpace ?? 0));
  const singleWordName = compactCue && !/\s/.test(name);
  const wrapName =
    !s.turned &&
    compactCue &&
    !singleWordName &&
    !allergy &&
    metrics !== undefined &&
    captionHeight >= metrics.nameSize * 3.6;
  const drawnWidth = full
    ? jobSpace + s.beyondJob
    : job === null
      ? cueWidth
      : compactSpace + s.beyondCompactJob;
  const drawnName =
    !split && singleWordName
      ? oneLineName(cueWidth - inset / 2, cueWidth - inset / 2)
      : oneLineName(split?.edge ?? drawnWidth);
  const cueText =
    cue.compact === undefined || metrics === undefined || metrics.jobWidthOf(cue.text) <= cueSpace
      ? cue.text
      : metrics.jobWidthOf(cue.compact) <= cueSpace
        ? cue.compact
        : "";
  const shownTime = split?.age ?? captionTime;
  const detail = full
    ? html`<span part="job">${split?.text ?? job.text}</span
        >${shownTime === undefined ? nothing : html`<span part="time">${shownTime}</span>`}`
    : job === null
      ? html`<span part="cue" class=${cue.compact === undefined ? nothing : "whole-cue"}
          >${cue.icon === null ? nothing : html`<wt-icon name=${cue.icon} size="sm"></wt-icon>`}${cueText === "" ? nothing : html`<span class="cue-text">${cueText}</span>`}</span
        >`
      : html`<span part="cue" class="whole-cue">${compact}</span>`;
  return {
    name,
    content: html`<span
      part="caption"
      data-fill=${fill ?? nothing}
      ?data-job=${job !== null}
      ?data-compact-cue=${compactCue}
      ?data-compact=${job !== null && !full}
      ?data-short-inset=${job !== null && (!full || singleWord || split !== undefined)}
      ?data-short-time=${full && (!fullTimeFits || split !== undefined)}
      style=${split ? styleMap({ maxWidth: `${split.space}px` }) : widthIfTurned(full ? jobSpace : job === null ? cueWidth : compactSpace)}
    >
      <span part="name" ?data-wrap=${wrapName}>${wrapName ? name : drawnName}</span>
      ${detail}
    </span>`,
  };
}
