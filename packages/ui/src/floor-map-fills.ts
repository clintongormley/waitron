import { css, type CSSResult } from "lit";
import type { FloorCueIcon } from "./floor-chips.js";
import type { FloorPulse } from "./floor-ring.js";

export const FLOOR_MAP_FILLS = [
  "free",
  "seated",
  "bill",
  "reserved",
  "calm",
  "ready",
  "danger",
  "warning",
  "plain",
] as const;
export type FloorMapFill = (typeof FLOOR_MAP_FILLS)[number];
export const FLOOR_MAP_OUTLINES = ["overdue", "waiting", "clearing"] as const;
export type FloorMapOutline = (typeof FLOOR_MAP_OUTLINES)[number];
export type FloorMapPulse = FloorPulse;
export interface FloorMapJob {
  text: string;
  time?: string;
  compact: string;
  compactTime?: string;
}

export interface FloorMapCue {
  icon: FloorCueIcon | null;
  text: string;
  compact?: string;
}

export const floorMapFillStyles: CSSResult = css`
  [data-fill="free"] {
    --floor-fill: var(--wt-color-table-free);
    background-color: var(--floor-fill);
    color: var(--wt-color-on-table-free);
  }

  [data-fill="seated"] {
    --floor-fill: var(--wt-color-table-seated);
    background-color: var(--floor-fill);
    color: var(--wt-color-on-table-seated);
  }

  [data-fill="bill"] {
    --floor-fill: var(--wt-color-table-bill);
    background-color: var(--floor-fill);
    color: var(--wt-color-on-table-bill);
  }

  [data-fill="reserved"] {
    --floor-fill: var(--wt-color-table-reserved);
    background-color: var(--floor-fill);
    color: var(--wt-color-on-table-reserved);
  }

  [data-fill="calm"] {
    --floor-fill: var(--wt-color-table-calm);
    background-color: var(--floor-fill);
    color: var(--wt-color-on-table-calm);
  }

  [data-fill="ready"] {
    --floor-fill: var(--wt-color-success);
    background-color: var(--floor-fill);
    color: var(--wt-color-on-success);
  }

  [data-fill="danger"] {
    --floor-fill: var(--wt-color-danger);
    background-color: var(--floor-fill);
    color: var(--wt-color-on-danger);
  }

  [data-fill="warning"] {
    --floor-fill: var(--wt-color-warning);
    background-color: var(--floor-fill);
    color: var(--wt-color-on-warning);
  }

  [data-fill="plain"] {
    --floor-fill: var(--wt-color-surface);
    background-color: var(--floor-fill);
    color: var(--wt-color-text);
  }
`;
