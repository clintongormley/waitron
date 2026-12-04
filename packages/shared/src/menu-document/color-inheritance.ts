import { isCalendarColour, type CalendarColour } from "../calendar-colours.js";

/** Stored custom colours use lowercase `#rrggbb`. */
export function isStoredColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);
}

export function colorOrNull(value: unknown, refuse: () => never): CalendarColour | null {
  return value === null || isCalendarColour(value) ? value : refuse();
}

export interface ColorNode {
  parentId: string | null;
  color: CalendarColour | null;
}

export interface ColorSource {
  color: CalendarColour | null;
  /** The category the colour belongs to; null when it is the fallback or there is none. */
  categoryId: string | null;
}

/** The main category's colour, else the nearest coloured category above it, else `fallback`, with
 * the category it came from. A walk longer than the tree can only be a loop in the data, so it ends
 * there. */
export function categoryColorSource(
  categoryId: string | null,
  categories: ReadonlyMap<string, ColorNode>,
  fallback: CalendarColour | null,
): ColorSource {
  let id = categoryId;
  for (let steps = 0; id !== null && steps <= categories.size; steps++) {
    const node = categories.get(id);
    if (node === undefined) break;
    if (node.color !== null) return { color: node.color, categoryId: id };
    id = node.parentId;
  }
  return { color: fallback, categoryId: null };
}

export function categoryColor(
  categoryId: string | null,
  categories: ReadonlyMap<string, ColorNode>,
  fallback: CalendarColour | null,
): CalendarColour | null {
  return categoryColorSource(categoryId, categories, fallback).color;
}

export function effectiveColor(
  own: CalendarColour | null,
  categoryId: string | null,
  categories: ReadonlyMap<string, ColorNode>,
  fallback: CalendarColour | null,
): CalendarColour | null {
  return own ?? categoryColor(categoryId, categories, fallback);
}
