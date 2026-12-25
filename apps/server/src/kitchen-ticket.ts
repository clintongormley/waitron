/**
 * Formats kitchen tickets and correction slips into ESC/POS bytes. Pure: no state, no database.
 *
 * A station ticket lists its own printable items and may end with the rest of the order. A ticket
 * for several stations sharing a printer does the same with a section per station.
 */
import {
  esc,
  prepareText,
  wrapText,
  type EscBuilder,
  type EscSetting,
  type TextGrid,
} from "@waitron/printing";
import {
  allergyGuestName,
  conjunctionList,
  partyTablesName,
  formatNameWithQuantity,
  readableQuantity,
  stringToThousandths,
  thousandthsToDecimal,
} from "@waitron/shared";
import type { HardwareUnit, TicketGrouping } from "@waitron/shared";
import type { KitchenAllergyBlock, KitchenNoteChange } from "@waitron/module";
import { kitchenAllergenLabel, KITCHEN_ALLERGY_WORDS } from "./i18n/kitchen-allergy.js";
import { KITCHEN_LATE_SEND_WORDS } from "./i18n/kitchen-late-send.js";
import { quantityForDisplay } from "./receipt-lines.js";
import {
  kitchenLanguageFor as ticketLanguage,
  kitchenTicketWords,
  type KitchenLanguage,
} from "./i18n/kitchen-ticket.js";

type KitchenTicketBuilder = EscBuilder & { readonly grid: TextGrid };

interface KitchenNoteHeading {
  text: string;
  locale: string;
}

export interface KitchenTicketItem {
  allergy?: KitchenAllergyBlock | null;
  qty: number | string;
  unit?: string;
  hardwareUnit?: HardwareUnit | null;
  name: string;
  /** The free-text kitchen note, printed as an indented `* <note>` sub-line beneath the dish. */
  note?: string;
  modifiers?: string[];
  /** The item's own declared allergens, already worded; printed after the note. */
  contains?: string[];
  /** Already-worded links to lines at other stations, printed after modifiers and before the note. */
  crossRefs?: string[];
  /** The permanent number on the group's original ticket. */
  group?: number;
  groupId?: string;
  groupLabel?: string;
  /** The dish's own course, named on its group's heading. */
  course?: { name: string; order: number };
  /** The stations holding its group's dishes for the pass. */
  goesWith?: readonly string[];
  /** Printed as sold, never merged or split. */
  printedAsSold?: boolean;
  /** The period the dish was sent after. */
  afterPeriod?: string;
  /** Set when that send asked nobody, so its mark does not say agreed. */
  afterPeriodUnasked?: true;
}

export interface KitchenTicketStation {
  stationName: string;
  items: KitchenTicketItem[];
  mark?: "FIRE";
}

/** One item of the order at another station, as a station's own ticket lists it. */
export interface OtherStationItem {
  qty: number | string;
  unit?: string;
  hardwareUnit?: HardwareUnit | null;
  name: string;
  stationName: string;
  held: boolean;
}

export type KitchenTicket = {
  locale: string;
  kitchenNote?: KitchenNoteHeading;
  reprintedAt?: Date;
  mark?: "HOLD" | "FIRE";
  from?: { stationName: string; locale: string };
  party?: { name: string; locale: string };
  /** The order is taken away, so the station packs it. */
  takeAway?: boolean;
} & (
  | {
      scope: "station";
      stationName: string;
      tableLabel: string;
      orderNumber: string;
      firedAt: Date;
      items: KitchenTicketItem[];
      alsoOnOrder?: { locale: string; items: OtherStationItem[] };
    }
  | {
      scope: "stations";
      stations: KitchenTicketStation[];
      tableLabel: string;
      orderNumber: string;
      firedAt: Date;
      alsoOnOrder?: { locale: string; items: OtherStationItem[] };
    }
);

/** `combined` prints identical entries as one `× N`, `separate` prints one entry per unit. */
export type KitchenTicketGrouping = TicketGrouping;

function allergyLabels(
  block: Extract<KitchenAllergyBlock, { who: string }>,
  language: KitchenLanguage,
) {
  if (language === "en" || language === "es") return block.labels[language];
  const words = (recorded: typeof block.allergens) =>
    Object.entries(recorded).map(([code, entry]) => kitchenAllergenLabel(code, entry, language));
  return { avoids: words(block.allergens), clashes: words(block.clashes) };
}

/** Entries with equal keys print identically, quantity aside: the note is compared as it prints. */
function entryKey(item: KitchenTicketItem, language: KitchenLanguage): string {
  return JSON.stringify([
    item.name,
    item.unit ?? "",
    item.note === undefined ? "" : sanitizeNote(item.note),
    item.group ?? null,
    item.groupId ?? null,
    item.groupLabel ?? null,
    item.course?.name ?? null,
    item.goesWith ?? [],
    item.modifiers ?? [],
    item.crossRefs ?? [],
    item.contains ?? [],
    item.afterPeriod !== undefined,
    item.afterPeriodUnasked ?? false,
    item.allergy == null
      ? null
      : "forTable" in item.allergy
        ? item.allergy
        : [
            item.allergy.sentAnyway,
            cleanOrderNote(item.allergy.who),
            item.allergy.note === null ? "" : cleanOrderNote(item.allergy.note),
            [item.allergy.labels.en.avoids, item.allergy.labels.en.clashes],
            [item.allergy.labels.es.avoids, item.allergy.labels.es.clashes],
            ...(language === "en" || language === "es"
              ? []
              : [allergyLabels(item.allergy, language)]),
          ],
  ]);
}

/** The key `item` merges under with entries that print identically, or `undefined` when it never
 * merges: printed as sold, or not a whole number. */
export function mergeKey(item: KitchenTicketItem, locale: string): string | undefined {
  const thousandths = stringToThousandths(String(item.qty));
  return item.printedAsSold !== true && thousandths % 1000 === 0
    ? entryKey(item, ticketLanguage(locale))
    : undefined;
}

/**
 * One ticket list laid out by grouping. `combined` merges entries that would print identically into
 * the first of them, adding the quantities. `separate` prints a whole-number quantity N as N entries
 * of 1. A `printedAsSold` entry, or a quantity that is not a whole number, is never merged and never
 * split: two 350 g portions are two pieces to cook, not one of 700 g nor 700 of 1 g.
 */
export function arrangeTicketItems(
  items: readonly KitchenTicketItem[],
  grouping: KitchenTicketGrouping,
  locale = "en",
): KitchenTicketItem[] {
  const count = (item: KitchenTicketItem) => stringToThousandths(String(item.qty));
  const countable = (item: KitchenTicketItem, thousandths: number) =>
    item.printedAsSold !== true && thousandths % 1000 === 0;
  if (grouping === "separate") {
    return items.flatMap((item) => {
      const thousandths = count(item);
      if (!countable(item, thousandths)) return [item];
      return Array.from({ length: thousandths / 1000 }, () => ({
        ...item,
        qty: thousandthsToDecimal(1000),
      }));
    });
  }
  const arranged: { item: KitchenTicketItem; thousandths: number }[] = [];
  const byKey = new Map<string, { item: KitchenTicketItem; thousandths: number }>();
  for (const item of items) {
    const thousandths = count(item);
    const key = mergeKey(item, locale);
    const same = key === undefined ? undefined : byKey.get(key);
    if (same !== undefined) {
      same.thousandths += thousandths;
      continue;
    }
    const entry = { item, thousandths };
    arranged.push(entry);
    if (key !== undefined) byKey.set(key, entry);
  }
  return arranged.map(({ item, thousandths }) => ({
    ...item,
    qty: thousandthsToDecimal(thousandths),
  }));
}

/**
 * The note is operator-typed, so it can carry line breaks and other control bytes that would split it
 * across lines or reach the printer as commands. Each run of them becomes one space. Only the note is
 * sanitised; dish and modifier names are menu text.
 */
function sanitizeNote(note: string): string {
  // eslint-disable-next-line no-control-regex -- deliberately matching C0 controls + DEL to strip them
  return note.replace(/[\x00-\x1f\x7f]+/g, " ").trim();
}

function cleanOrderNote(note: string): string {
  // eslint-disable-next-line no-control-regex -- strip C0, C1 and DEL before rendering printer data
  return note.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim();
}

function emitKitchenNote(
  b: ReturnType<typeof esc>,
  note: KitchenNoteHeading | undefined,
  columns: number,
): void {
  if (note === undefined) return;
  const prefix = kitchenTicketWords(note.locale).forKitchen;
  for (const line of wrapText(prepareText(prefix + cleanOrderNote(note.text)), columns))
    b.line(line);
}

function emitAllergy(
  b: KitchenTicketBuilder,
  block: KitchenAllergyBlock | null | undefined,
  columns: number,
  locale: string,
): void {
  if (block == null) return;
  const language = ticketLanguage(locale);
  const packet = KITCHEN_ALLERGY_WORDS[language];

  const text = (value: string): void => {
    for (const line of wrapText(prepareText(`  ${cleanOrderNote(value)}`), columns, 2))
      b.line(line);
  };
  if ("forTable" in block) {
    if (block.forTable) emitMarkedHeading(b, packet.tableHeading, 2);
    text(packet.allergies);
    for (const guest of block.guests) {
      const labels =
        language === "en" || language === "es"
          ? guest.labels[language]
          : Object.entries(guest.clashes).map(([code, entry]) =>
              kitchenAllergenLabel(code, entry, language),
            );
      text(
        allergyGuestName(guest.who, language) +
          ": " +
          labels.join(", ").toLocaleUpperCase(language),
      );
    }
    return;
  }
  const labels = allergyLabels(block, language);
  emitMarkedHeading(
    b,
    cleanOrderNote(
      packet.guestHeading.replace("{who}", () => allergyGuestName(block.who, language)),
    ),
    2,
  );
  text(`${packet.allergies} ${labels.avoids.join(", ").toLocaleUpperCase(language)}`);
  if (block.note !== null && cleanOrderNote(block.note) !== "") text(block.note);
  if (block.sentAnyway) text(packet.clash);
}

function emitMarkedHeading(b: KitchenTicketBuilder, heading: string, indent = 0): void {
  const { columns } = b.grid;
  // Fit the closing mark and the end of its word together before wrapping can split either.
  const text = prepareText(heading)
    .replace(/([^ ]+) +([^ ]+)$/, (_, word: string, mark: string) => {
      const width = columns - indent;
      const room = width - mark.length - 1;
      if (word.length <= room) return `${word}\u00a0${mark}`;
      const remainder = word.length % width;
      const tail = remainder > 0 && remainder <= room ? remainder : 1;
      return `${word.slice(0, -tail)} ${word.slice(-tail)}\u00a0${mark}`;
    })
    .replace(/^(\S+) /, "$1\u00a0");
  for (const line of wrapText(" ".repeat(indent) + text, columns, indent))
    b.line(line.replaceAll("\u00a0", " "));
}

function emitAllergyHeading(
  b: KitchenTicketBuilder,
  items: readonly KitchenTicketItem[],
  locale: string,
): void {
  if (!items.some((item) => item.allergy != null)) return;
  emitMarkedHeading(b, KITCHEN_ALLERGY_WORDS[ticketLanguage(locale)].ticketHeading);
}

/** Only here is an amount turned into the unit it reads in: until then `qty` is in the line's own
 * unit, and a correction replaces it with another in that unit. */
export function printedAmount(
  { qty, unit, hardwareUnit }: Pick<KitchenTicketItem, "qty" | "unit" | "hardwareUnit">,
  locale: string,
): { amount: string; unit: string | undefined } {
  const read = readableQuantity(String(qty), hardwareUnit);
  return { amount: quantityForDisplay(read.quantity, locale), unit: read.unit ?? unit };
}

function dishText(
  item: Pick<KitchenTicketItem, "qty" | "unit" | "hardwareUnit" | "name">,
  locale: string,
): string {
  const { amount, unit } = printedAmount(item, locale);
  return formatNameWithQuantity(amount, item.name, unit, true);
}

/** Apart from a new dish at the edge and an extra's `+` two in, so neither is taken for a wrapped name. */
const DISH_INDENT = 4;

export function emitItem(
  b: KitchenTicketBuilder,
  item: KitchenTicketItem,
  columns: number,
  locale: string,
  before = "",
): void {
  // Each line wraps to the paper; an extra's or note's continuation starts under its text.
  const text = (s: string, indent: number): void => {
    for (const line of wrapText(prepareText(s), columns, indent)) b.line(line);
  };
  text(before + dishText(item, locale), DISH_INDENT);
  for (const modifier of item.modifiers ?? []) text(`  + ${modifier}`, 4);
  for (const ref of item.crossRefs ?? []) text(`  > ${ref}`, 4);
  if (item.note !== undefined && item.note !== "") {
    // A note of nothing but control bytes sanitises to "" and is skipped.
    const note = sanitizeNote(item.note);
    if (note !== "") text(`  * ${note}`, 4);
  }
  if (item.contains !== undefined && item.contains.length > 0) {
    const template = KITCHEN_ALLERGY_WORDS[ticketLanguage(locale)].contains;
    const [before] = template.split("{allergens}");
    const line = template.replace("{allergens}", () => item.contains!.join(", "));
    text(`  ${line}`, prepareText(`  ${before}`).length);
  }
  emitAllergy(b, item.allergy, columns, locale);
}

/** The group every item in `items` shares, else undefined. */
function groupKey(item: KitchenTicketItem): string | undefined {
  return item.group === undefined ? undefined : (item.groupId ?? String(item.group));
}

function onlyGroupOf(items: readonly KitchenTicketItem[]): KitchenTicketItem | undefined {
  const first = items[0];
  return first?.group !== undefined && items.every((item) => groupKey(item) === groupKey(first))
    ? first
    : undefined;
}

/** The distinct courses of `items`, in course order then name, upper-cased for the heading. */
function headingCourses(items: readonly KitchenTicketItem[], locale: string): string[] {
  const courses = new Map<string, number>();
  for (const { course } of items) if (course !== undefined) courses.set(course.name, course.order);
  const language = ticketLanguage(locale);
  return [...courses]
    .sort(([a, x], [b, y]) => x - y || a.localeCompare(b))
    .map(([name]) => name.toLocaleUpperCase(language));
}

/** `GROUP n`, then the origin tables when `item` has them, then the courses of `under`. */
function emitGroup(
  b: ReturnType<typeof esc>,
  item: KitchenTicketItem,
  under: readonly KitchenTicketItem[],
  columns: number,
  locale: string,
): void {
  const label = item.groupLabel === undefined ? "" : ` · ${item.groupLabel}`;
  const courses = headingCourses(under, locale);
  const named = courses.length === 0 ? "" : ` · ${courses.join(", ")}`;
  for (const line of wrapText(
    prepareText(`${kitchenTicketWords(locale).group} ${item.group}${label}${named}`),
    columns,
  ))
    b.line(line);
}

/** "Goes with {stations}" under a heading, naming the stations its dishes go out with. */
function emitCue(
  b: ReturnType<typeof esc>,
  under: readonly KitchenTicketItem[],
  columns: number,
  locale: string,
): void {
  const stations = [...new Set(under.flatMap((item) => item.goesWith ?? []))];
  if (stations.length === 0) return;
  const list = conjunctionList(stations, locale);
  const words = kitchenTicketWords(locale).goesWith.replace("{stations}", () => list);
  for (const line of wrapCue(prepareText(words), stations, columns)) b.line(line);
}

/**
 * A line after the first that holds only one station's name, or part of it, with or without the
 * list's comma after it (on a shared printer it reads as another station's section heading), takes
 * words from the end of the line above until it holds more; where they never fit, the plain wrap
 * stands. Not no-break-space glue: a name wider than the paper would then split mid-word.
 */
function wrapCue(text: string, stations: readonly string[], columns: number): string[] {
  const names = stations.map((name) => ` ${prepareText(name)} `);
  const lone = (line: string): boolean =>
    [line, line.replace(/,$/, "")].some((text) => names.some((name) => name.includes(` ${text} `)));
  const lines = wrapText(text, columns);
  for (let at = lines.length - 1; at > 0; at--) {
    const above = lines[at - 1]!.split(" ");
    let line = lines[at]!;
    while (lone(line) && above.length > 1 && above.at(-1)!.length + 1 + line.length <= columns)
      line = `${above.pop()!} ${line}`;
    if (lone(line)) continue;
    lines[at - 1] = above.join(" ");
    lines[at] = line;
  }
  return lines;
}

function emitLateMark(b: KitchenTicketBuilder, item: KitchenTicketItem, locale: string): void {
  const language = ticketLanguage(locale);
  const { mark, unaskedMark } = KITCHEN_LATE_SEND_WORDS[language];
  const words = item.afterPeriodUnasked ? unaskedMark : mark;
  emitMarkedHeading(b, `** ${words.toLocaleUpperCase(language)} **`);
}

/** MOVED and note-change slips describe a change, so carry no late-send marks or boundaries. */
function emitGrouped(
  b: KitchenTicketBuilder,
  items: readonly KitchenTicketItem[],
  columns: number,
  current: KitchenTicketItem | undefined,
  locale: string,
  lateMarks: boolean,
  cues = false,
): void {
  let mark: KitchenTicketItem | undefined;
  for (const [index, item] of items.entries()) {
    if (
      item.group !== undefined &&
      (current === undefined || groupKey(item) !== groupKey(current))
    ) {
      const end = items.findIndex((next, at) => at > index && groupKey(next) !== groupKey(item));
      const run = items.slice(index, end === -1 ? undefined : end);
      emitGroup(b, item, run, columns, locale);
      if (cues) emitCue(b, run, columns, locale);
      mark = undefined;
    }
    current = item;
    if (lateMarks && mark !== undefined && item.afterPeriod === undefined)
      b.line("-".repeat(columns));
    if (
      lateMarks &&
      item.afterPeriod !== undefined &&
      (mark === undefined || item.afterPeriodUnasked !== mark.afterPeriodUnasked)
    )
      emitLateMark(b, item, locale);
    mark = item.afterPeriod === undefined ? undefined : item;
    emitItem(b, item, columns, locale);
  }
}

function emitOrderLine(
  b: ReturnType<typeof esc>,
  order: string,
  partyName: string | undefined,
  columns: number,
): void {
  const label = `${order} · `;
  const indentRoom = columns - prepareText(label).length;
  const longestWord =
    partyName === undefined
      ? 0
      : Math.max(
          ...prepareText(partyName)
            .split(" ")
            .map((word) => word.length),
        );
  if (partyName !== undefined && indentRoom < Math.min(longestWord, columns)) {
    for (const part of wrapText(prepareText(order), columns)) b.line(part);
    for (const part of wrapText(prepareText(partyName), columns)) b.line(part);
    return;
  }
  const [line, indent] =
    partyName === undefined ? [order, 0] : [`${label}${partyName}`, prepareText(label).length];
  for (const part of wrapText(prepareText(line), columns, indent)) b.line(part);
}

function hhmm(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(at);
}

/**
 * An empty `items`/`stations` array yields a header-only ticket rather than throwing. A ticket whose
 * items all share one group names it once under the header; one spanning groups heads each group's
 * run of items instead, so callers put group-less items first and the rest in group order.
 */
export function formatKitchenTicket(
  ticket: KitchenTicket,
  layout: EscSetting,
  timeZone: string,
): Uint8Array {
  const b = esc(layout).init();
  b.printArea(b.grid.widthDots);
  const { columns } = b.grid;
  const text = (s: string): void => {
    for (const line of wrapText(prepareText(s), columns)) b.line(line);
  };
  const lists =
    ticket.scope === "station" ? [ticket.items] : ticket.stations.map((station) => station.items);
  const onlyGroup = onlyGroupOf(lists.flat());
  const emitList = (items: readonly KitchenTicketItem[]): void =>
    emitGrouped(b, items, columns, onlyGroup, ticket.locale, true, true);

  emitAllergyHeading(b, lists.flat(), ticket.locale);
  if (ticket.reprintedAt !== undefined)
    emitMarkedHeading(
      b,
      `*** ${kitchenTicketWords(ticket.locale).reprint.replace("{time}", () => hhmm(ticket.reprintedAt!, timeZone))} ***`,
    );
  if (ticket.mark !== undefined)
    emitMarkedHeading(
      b,
      `*** ${kitchenTicketWords(ticket.locale)[ticket.mark === "HOLD" ? "hold" : "fire"]} ***`,
    );
  if (ticket.takeAway === true)
    emitMarkedHeading(b, `*** ${kitchenTicketWords(ticket.locale).takeAway} ***`);
  text(
    ticket.scope === "station"
      ? ticket.stationName
      : [...new Set(ticket.stations.map((station) => station.stationName))].join(" · "),
  );
  text(ticket.tableLabel);
  const { order } = kitchenTicketWords(ticket.party?.locale ?? ticket.locale);
  emitOrderLine(b, `${order} ${ticket.orderNumber}`, ticket.party?.name, columns);
  b.line(hhmm(ticket.firedAt, timeZone));
  if (ticket.from !== undefined)
    text(`${kitchenTicketWords(ticket.from.locale).fromStation} ${ticket.from.stationName}`);
  emitKitchenNote(b, ticket.kitchenNote, columns);
  if (onlyGroup !== undefined) {
    emitGroup(b, onlyGroup, lists.flat(), columns, ticket.locale);
    if (ticket.scope === "station") emitCue(b, ticket.items, columns, ticket.locale);
  }

  if (ticket.scope === "station") emitList(ticket.items);
  else {
    for (const station of ticket.stations) {
      text(station.stationName);
      if (station.mark === "FIRE")
        emitMarkedHeading(b, `*** ${kitchenTicketWords(ticket.locale).fire} ***`);
      if (onlyGroup !== undefined) emitCue(b, station.items, columns, ticket.locale);
      emitList(station.items);
    }
  }
  const alsoOnOrder = ticket.alsoOnOrder;
  if (alsoOnOrder !== undefined && alsoOnOrder.items.length > 0) {
    const { alsoOnOrder: heading, onHold: held } = kitchenTicketWords(alsoOnOrder.locale);
    emitMarkedHeading(b, `-- ${heading} --`);
    for (const item of alsoOnOrder.items) {
      const line = `${dishText(item, alsoOnOrder.locale)} — ${item.stationName}${item.held ? ` ${held}` : ""}`;
      for (const part of wrapText(prepareText(line), columns, DISH_INDENT)) b.line(part);
    }
  }

  return b.feedAndCut().bytes();
}

const TICKET_START = esc().init().bytes();
const TICKET_END = esc().feedAndCut().bytes();

function startsWith(bytes: Uint8Array, prefix: Uint8Array, at = 0): boolean {
  return bytes.length - at >= prefix.length && prefix.every((byte, i) => bytes[at + i] === byte);
}

/**
 * Two {@link formatKitchenTicket} payloads as one paper: `first` without its feed and cut, then
 * `second` without its `ESC @`, so the printer cuts once, after `second`.
 */
export function joinKitchenTickets(first: Uint8Array, second: Uint8Array): Uint8Array {
  const kept = first.length - TICKET_END.length;
  if (!startsWith(first, TICKET_END, Math.max(kept, 0)) || !startsWith(second, TICKET_START)) {
    throw new RangeError("joinKitchenTickets takes two whole kitchen tickets");
  }
  const joined = new Uint8Array(kept + second.length - TICKET_START.length);
  joined.set(first.subarray(0, kept));
  joined.set(second.subarray(TICKET_START.length), kept);
  return joined;
}

export type CorrectionSlip = {
  locale: string;
  takeAway?: boolean;
  party?: { name: string; locale: string };
  kitchenNote?: KitchenNoteHeading;
  stationName: string;
  tableLabel: string | null;
  orderNumber: string;
  at: string;
  item: KitchenTicketItem;
  grouping?: KitchenTicketGrouping;
} & (
  | { kind: "VOID" | "RECALLED" }
  | { kind: "HOLD CHANGED"; direction: "added" | "removed" }
  | { kind: "FIRE CANCELLED" }
  | { kind: "HOLD CANCELLED" }
  | { kind: "TO STATION"; toStation: string; locale: string }
  | { kind: "EXTRA CANCELLED"; held: boolean; cancelledExtra: string; locale: string }
  | { kind: "ALLERGY CHANGED"; allergyBlock: KitchenAllergyBlock }
  | { kind: "ALLERGY REMOVED"; allergyBlock: null }
);

export type KitchenCrossRef =
  | { kind: "with"; name: string; stationName: string }
  | { kind: "for"; name: string; stationName: string | null };

/** Station names print as stored; Spanish locales use Spanish connector words. */
export function crossRefText(ref: KitchenCrossRef, locale: string): string {
  const words = kitchenTicketWords(locale);
  const template =
    ref.kind === "with"
      ? words.withRef
      : ref.stationName === null
        ? words.forNoPreparation
        : words.forRef;
  return template.replace(/\{(name|station)\}/g, (_, key: string) =>
    key === "name" ? ref.name : ref.stationName!,
  );
}

function kitchenNoteChangeHeading(change: KitchenNoteChange, locale: string): string {
  const words = kitchenTicketWords(locale);
  return change.after === null ? words.noteRemoved : words.noteChanged;
}

/** The new note, or that it was removed, then the old one. */
function emitKitchenNoteChange(
  b: ReturnType<typeof esc>,
  change: KitchenNoteChange,
  locale: string,
  columns: number,
): void {
  const text = (s: string): void => {
    for (const line of wrapText(prepareText(s), columns)) b.line(line);
  };
  const words = kitchenTicketWords(locale);
  const { before, after } = change;
  if (after === null) text(words.noteRemovedBody);
  else emitKitchenNote(b, { text: after, locale }, columns);
  if (before !== null) text(`${words.was}: ${cleanOrderNote(before)}`);
}

function slipHeader(slip: CorrectionSlip): string {
  if (slip.kind === "ALLERGY CHANGED" || slip.kind === "ALLERGY REMOVED")
    return KITCHEN_ALLERGY_WORDS[ticketLanguage(slip.locale)][
      slip.kind === "ALLERGY CHANGED" ? "changed" : "removed"
    ];
  if (slip.kind === "TO STATION")
    return `${kitchenTicketWords(slip.locale).movedTo} ${slip.toStation.toLocaleUpperCase(slip.locale)}`;
  if (slip.kind !== "EXTRA CANCELLED") {
    const words = kitchenTicketWords(slip.locale);
    return {
      VOID: words.void,
      RECALLED: words.recalled,
      "HOLD CHANGED": words.holdChanged,
      "HOLD CANCELLED": words.holdCancelled,
      "FIRE CANCELLED": `${words.fireCancelled} · ${words.hold}`,
    }[slip.kind];
  }
  const { changed } = kitchenTicketWords(slip.locale);
  return slip.held ? kitchenTicketWords(slip.locale).holdChanged : changed;
}

/**
 * Prints the item through {@link emitItem}, as a ticket does; a HOLD CHANGED slip says in a
 * word before the name whether the dish was added or taken off.
 */
export function formatCorrectionSlip(
  slip: CorrectionSlip,
  layout: EscSetting,
  timeZone: string,
): Uint8Array {
  const b = esc(layout).init();
  b.printArea(b.grid.widthDots);
  const { columns } = b.grid;
  const text = (s: string): void => {
    for (const line of wrapText(prepareText(s), columns)) b.line(line);
  };

  emitMarkedHeading(b, `*** ${slipHeader(slip)} ***`);
  if (slip.takeAway === true)
    emitMarkedHeading(b, `*** ${kitchenTicketWords(slip.locale).takeAway} ***`);
  text(slip.stationName);
  if (slip.tableLabel !== null) text(slip.tableLabel);
  const { order } = kitchenTicketWords(slip.party?.locale ?? slip.locale);
  emitOrderLine(b, `${order} ${slip.orderNumber}`, slip.party?.name, columns);
  b.line(hhmm(new Date(slip.at), timeZone));
  emitKitchenNote(b, slip.kitchenNote, columns);
  const { add, cancel } = kitchenTicketWords(slip.locale);
  const before =
    slip.kind === "HOLD CHANGED" ? `${slip.direction === "added" ? add : cancel} ` : "";
  const item =
    slip.kind === "ALLERGY CHANGED" || slip.kind === "ALLERGY REMOVED"
      ? { ...slip.item, allergy: slip.allergyBlock }
      : slip.item;
  const items =
    slip.grouping === undefined ? [item] : arrangeTicketItems([item], slip.grouping, slip.locale);
  if (item.group !== undefined) emitGroup(b, item, items, columns, slip.locale);
  for (const entry of items) emitItem(b, entry, columns, slip.locale, before);
  if (slip.kind === "EXTRA CANCELLED") {
    const prefix = `  ${cancel} `;
    for (const line of wrapText(
      prepareText(`${prefix}${slip.cancelledExtra}`),
      columns,
      prefix.length,
    )) {
      b.line(line);
    }
  }

  return b.feedAndCut().bytes();
}

export interface KitchenNoteChangeSlip {
  locale: string;
  stations: KitchenTicketStation[];
  tableLabel: string | null;
  orderNumber: string;
  orderNumbers?: readonly string[];
  party?: { name: string; locale: string };
  at: string;
  orderNoteChange: KitchenNoteChange;
  takeAway?: boolean;
}

export function formatKitchenNoteChangeSlip(
  slip: KitchenNoteChangeSlip,
  layout: EscSetting,
  timeZone: string,
): Uint8Array {
  const b = esc(layout).init();
  b.printArea(b.grid.widthDots);
  const { columns } = b.grid;
  const text = (s: string): void => {
    for (const line of wrapText(prepareText(s), columns)) b.line(line);
  };
  const allItems = slip.stations.flatMap((station) => station.items);
  const onlyGroup = onlyGroupOf(allItems);

  emitMarkedHeading(b, `*** ${kitchenNoteChangeHeading(slip.orderNoteChange, slip.locale)} ***`);
  if (slip.takeAway === true)
    emitMarkedHeading(b, `*** ${kitchenTicketWords(slip.locale).takeAway} ***`);
  text(slip.stations.map((station) => station.stationName).join(" · "));
  if (slip.tableLabel !== null) text(slip.tableLabel);
  const numbers = slip.orderNumbers ?? [slip.orderNumber];
  const words = kitchenTicketWords(slip.locale);
  emitOrderLine(
    b,
    `${numbers.length === 1 ? words.order : words.orders} ${numbers.join(", ")}`,
    slip.party?.name,
    columns,
  );
  b.line(hhmm(new Date(slip.at), timeZone));
  emitKitchenNoteChange(b, slip.orderNoteChange, slip.locale, columns);
  if (onlyGroup !== undefined) emitGroup(b, onlyGroup, allItems, columns, slip.locale);
  for (const station of slip.stations) {
    if (slip.stations.length > 1) text(station.stationName);
    emitGrouped(b, station.items, columns, onlyGroup, slip.locale, false);
  }

  return b.feedAndCut().bytes();
}

export interface PartyNameChangeSlip {
  locale: string;
  stationNames: readonly string[];
  tableLabel: string | null;
  orderNumbers: readonly string[];
  before: string | null;
  after: string | null;
  at: string;
}

export function formatPartyNameChangeSlip(
  slip: PartyNameChangeSlip,
  layout: EscSetting,
  timeZone: string,
): Uint8Array {
  const b = esc(layout).init();
  b.printArea(b.grid.widthDots);
  const text = (value: string): void => {
    for (const line of wrapText(prepareText(value), b.grid.columns)) b.line(line);
  };
  const words = kitchenTicketWords(slip.locale);
  emitMarkedHeading(b, `*** ${words.nameChanged} ***`);
  text(slip.stationNames.join(" · "));
  if (slip.tableLabel !== null) text(slip.tableLabel);
  text(
    `${slip.orderNumbers.length === 1 ? words.order : words.orders} ${slip.orderNumbers.join(", ")}`,
  );
  text(hhmm(new Date(slip.at), timeZone));
  text(`${words.was}: ${slip.before ?? words.unnamed}`);
  text(`${words.now}: ${slip.after ?? words.unnamed}`);
  return b.feedAndCut().bytes();
}

/**
 * One order's MOVED slip at one station. `toNumber` is absent when the order kept its number;
 * `fromText` and `toText` print as given ({@link movedPlaceText} words them). Fired dishes spanning
 * groups head each group's run with `GROUP n`; held dishes follow the fired ones under `HOLD`, each
 * group under its localized group heading.
 */
export interface MovedSlip {
  kitchenNote?: KitchenNoteHeading;
  stationName: string;
  fromNumber: string;
  toNumber?: string;
  partyName?: string;
  fromText: string;
  toText: string;
  at: string;
  items: KitchenTicketItem[];
  held: { group: number; items: KitchenTicketItem[] }[];
  locale: string;
  takeAway?: boolean;
}

/**
 * A MOVED slip's From or To text: the counter's word, else the place names as tickets join them.
 */
export function movedPlaceText(
  place: { counter: boolean; names: readonly string[] },
  locale: string,
): string {
  return place.counter ? kitchenTicketWords(locale).counter : partyTablesName(place.names);
}

export function formatMovedSlip(slip: MovedSlip, layout: EscSetting, timeZone: string): Uint8Array {
  const b = esc(layout).init();
  b.printArea(b.grid.widthDots);
  const { columns } = b.grid;
  const words = kitchenTicketWords(slip.locale);
  const text = (s: string, indent = 0): void => {
    for (const line of wrapText(prepareText(s), columns, indent)) b.line(line);
  };
  const labelled = (label: string, value: string): void =>
    text(`${label}${value}`, prepareText(label).length);

  emitAllergyHeading(b, [...slip.items, ...slip.held.flatMap((group) => group.items)], slip.locale);
  emitMarkedHeading(b, `*** ${words.moved} ***`);
  if (slip.takeAway === true) emitMarkedHeading(b, `*** ${words.takeAway} ***`);
  text(slip.stationName);
  const numbers =
    slip.toNumber === undefined ? slip.fromNumber : `${slip.fromNumber} -> ${slip.toNumber}`;
  emitOrderLine(b, `${words.order} ${numbers}`, slip.partyName, columns);
  labelled(words.fromPlace, slip.fromText);
  labelled(words.toPlace, slip.toText);
  b.line(hhmm(new Date(slip.at), timeZone));
  emitKitchenNote(b, slip.kitchenNote, columns);
  emitGrouped(b, slip.items, columns, onlyGroupOf(slip.items), slip.locale, false);
  if (slip.held.length > 0) b.line(words.hold);
  for (const { group, items } of slip.held) {
    emitGroup(b, { ...items[0]!, group }, items, columns, slip.locale);
    for (const item of items) emitItem(b, item, columns, slip.locale);
  }

  return b.feedAndCut().bytes();
}
