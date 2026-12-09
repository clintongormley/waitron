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

  /* Positioned, or it paints under the table's own shape. */
  [part="caption"] {
    position: relative;
    display: flex;
    flex-direction: column;
    max-width: 100%;
    overflow: hidden;
    line-height: 1.2;
  }

  /* Clear, left and right, of the thickest outline drawn inside the shape: Overdue's. */
  [part="table"]:has(> [part="shape"][data-outline]) > [part="name"],
  [part="table"]:has(> [part="shape"][data-outline])
    > [part="caption"]:is(:not([data-job]), [data-short-inset]) {
    max-width: calc(100% - 2 * (var(--wt-space-1) + 1px));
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
    font-size: calc((var(--wt-font-size-sm) + var(--wt-font-size-md)) / 2);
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

/** The last call's object while the styles it reads are unchanged and no font has finished
 * loading since, so a caller may compare it to skip work. */
export function captionMetrics(root: HTMLElement | DocumentFragment): CaptionMetrics | undefined {
  const name = root.querySelector(".name-probe");
  const job = root.querySelector(".job-probe");
  if (name === null || job === null) return undefined;
  measuring ??= document.createElement("canvas").getContext("2d");
  const canvas = measuring;
  if (canvas === null) return undefined;
  if (!watchingFonts) {
    watchingFonts = true;
    document.fonts.addEventListener("loadingdone", () => fontLoads++);
  }
  const styles = getComputedStyle(name);
  const jobStyle = getComputedStyle(job);
  const fontFor = ({ fontWeight, fontSize, fontFamily }: CSSStyleDeclaration) =>
    `${fontWeight} ${fontSize} ${fontFamily}`;
  const read = {
    nameFont: fontFor(styles),
    jobFont: fontFor(jobStyle),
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
  const { nameFont, jobFont } = read;
  const jobWidthOf = (text: string) => {
    canvas.font = jobFont;
    return canvas.measureText(text).width;
  };
  const nameSize = Number.parseFloat(read.nameSize);
  const smallSize = Number.parseFloat(read.smallSize);
  const inset = Number.parseFloat(read.inset) || 0;
  const wideInset = Number.parseFloat(read.wideInset) || 0;
  const metrics: CaptionMetrics = {
    widthOf: (text) => {
      canvas.font = nameFont;
      return canvas.measureText(text).width;
    },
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
    compactHeight: Number.parseFloat(read.nameLineHeight) + Number.parseFloat(read.jobLineHeight),
    threeLineHeight: 1.2 * (nameSize + 3 * Number.parseFloat(read.jobSize) + smallSize),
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

interface CaptionBox {
  width: number;
  height: number;
  round?: boolean;
  fill?: FloorMapFill | undefined;
  metrics?: CaptionMetrics | undefined;
  outlined: boolean;
  allergy: boolean;
}

/** The spaces a caption lays its name, job and cue out in; `renderCaption` and `nameSpace` both
 * read them, so the room's name form is chosen from the spaces the tables are drawn with. */
function spacesOf({ width, height, round = false, fill, metrics, outlined, allergy }: CaptionBox) {
  const inset = metrics?.inset ?? 0;
  const outlineInset = outlined ? inset + 1 : 0;
  const fillInset = fill === undefined ? 0 : inset;
  const longWidth = round ? width * Math.SQRT1_2 : width;
  const compactHeight = metrics?.compactHeight ?? 0;
  // The short caption is centred in a shallower band, where the round table is wider.
  const shortWidth = round
    ? width * Math.sqrt(Math.max(0, 1 - (compactHeight / height) ** 2))
    : width;
  const space = longWidth - 2 * (outlineInset + fillInset);
  const captionHeight =
    (round ? height * Math.SQRT1_2 : height) - (allergy ? (metrics?.badgeSpace ?? 0) : 0);
  return {
    inset,
    outlineInset,
    fillInset,
    longWidth,
    captionHeight,
    tallForJob: captionHeight >= (metrics?.nameSize ?? 0) * 4,
    tallForCompactJob: captionHeight >= compactHeight,
    compactSpace: shortWidth - 2 * (outlineInset + fillInset + (outlined ? 0 : inset)),
    jobSpace: (singleWord: boolean) =>
      singleWord
        ? space - (outlined ? 0 : 2 * inset)
        : longWidth - 2 * ((metrics?.jobInset ?? 0) + fillInset),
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

/** The width the name has beside `beside`, with an inset clear each side; null where the box can
 * never draw it: a cue or job needs `cueShown`, and a job its height. */
export function nameSpace(box: CaptionBox & { cueShown: boolean }, beside: NameBeside) {
  const s = spacesOf(box);
  const besideCue = (compactCue: boolean) =>
    box.width - 2 * Math.max(s.inset, s.cueInset(compactCue) + s.fillInset);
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
      return s.tallForJob ? s.jobSpace(beside === "one-word job") : null;
    case "compact job":
      return s.tallForCompactJob ? s.compactSpace : null;
  }
}

/** The least width the name has in any state its table can be drawn in: with its ring, and
 * without the allergy badge, which only takes height from a job. */
export function narrowestNameSpace(
  box: Omit<CaptionBox, "outlined" | "allergy"> & { cueShown: boolean },
) {
  const busiest = { ...box, outlined: true, allergy: false };
  return Math.min(
    ...BESIDES.map((beside) => nameSpace(busiest, beside) ?? Number.POSITIVE_INFINITY),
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
  allergy: boolean;
  outlined: boolean;
  fill?: FloorMapFill | undefined;
}) {
  const s = spacesOf({ width, height, round, fill, metrics, outlined, allergy });
  const { inset, fillInset, captionHeight, compactSpace } = s;
  const singleWord = job !== null && !/\s/.test(job.text);
  const jobSpace = s.jobSpace(singleWord);
  const time = job?.time;
  const fullTimeFits =
    time === undefined || metrics === undefined || metrics.jobWidthOf(time) <= jobSpace;
  const shortTime = job !== null && job.compact === job.text ? job.compactTime : undefined;
  const captionTime = fullTimeFits ? time : shortTime;
  const full =
    job !== null &&
    (metrics === undefined ||
      (s.tallForJob &&
        metrics.fitsJob(job.text, jobSpace, captionHeight >= metrics.threeLineHeight ? 3 : 2) &&
        (fullTimeFits ||
          (captionTime !== undefined && metrics.jobWidthOf(captionTime) <= jobSpace))));
  const compact =
    job?.compactTime === undefined ? job?.compact : `${job.compact} ${job.compactTime}`;
  const showCompact =
    compact !== undefined &&
    (metrics === undefined || (s.tallForCompactJob && metrics.jobWidthOf(compact) <= compactSpace));
  const compactCue = job === null && cue?.compact !== undefined;
  const cueWidth = width - 2 * (s.cueInset(compactCue) + fillInset);
  const name =
    useShortLabel &&
    shortLabel !== undefined &&
    metrics !== undefined &&
    metrics.widthOf(shortLabel) < metrics.widthOf(label)
      ? shortLabel
      : label;
  if (cue === null || (job !== null && !full && !showCompact)) {
    const wrap = !allergy && metrics !== undefined && height >= metrics.nameSize * 2.4;
    return {
      name,
      content: html`<span part="name" data-fill=${fill ?? nothing} ?data-wrap=${wrap}
        >${name}</span
      >`,
    };
  }
  const cueSpace = cueWidth - (cue.icon === null ? 0 : (metrics?.cueIconSpace ?? 0));
  const singleWordName = compactCue && !/\s/.test(name);
  const nameWidth = singleWordName ? (metrics?.widthOf(name) ?? 0) : 0;
  // Leave room inside the cue width for glyphs whose widths round up when rendered.
  const fittedNameWidth = cueWidth - inset / 2;
  const fontSize =
    metrics !== undefined && fittedNameWidth > 0 && nameWidth > fittedNameWidth
      ? `${Math.max(Math.round(metrics.nameSize * 0.6), Math.floor((metrics.nameSize * fittedNameWidth) / nameWidth))}px`
      : undefined;
  const wrapName =
    compactCue &&
    !singleWordName &&
    !allergy &&
    metrics !== undefined &&
    captionHeight >= metrics.nameSize * 3.6;
  const cueText =
    cue.compact === undefined || metrics === undefined || metrics.jobWidthOf(cue.text) <= cueSpace
      ? cue.text
      : metrics.jobWidthOf(cue.compact) <= cueSpace
        ? cue.compact
        : "";
  const detail = full
    ? html`<span part="job">${job.text}</span
        >${captionTime === undefined ? nothing : html`<span part="time">${captionTime}</span>`}`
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
      ?data-short-inset=${job !== null && (!full || singleWord)}
      ?data-short-time=${full && !fullTimeFits}
    >
      <span part="name" ?data-wrap=${wrapName}
        >${fontSize === undefined ? name : html`<span style=${styleMap({ fontSize })}>${name}</span>`}</span
      >
      ${detail}
    </span>`,
  };
}
