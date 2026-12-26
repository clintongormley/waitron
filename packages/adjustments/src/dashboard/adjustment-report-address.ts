import { isCalendarDate } from "@waitron/shared";
import {
  DialogEntryHistory,
  encodePathSegment,
  type UrlPathConfig,
  type UrlStateController,
} from "@waitron/ui";
import type { EntriesOf } from "./client.js";

const screen = "adjustment-report";
const fields = ["from", "to"] as const;
export type ReportRange = { from: string; to: string };

export const adjustmentReportPath: UrlPathConfig = {
  basePath: "",
  primary: "dashboard",
  children: { [screen]: { entries: "entries", from: "from", to: "to" } },
  keepUnlisted: [screen],
};

export function entryKey(of: EntriesOf): string {
  return typeof of === "string" ? of : of.personId;
}

export function entryHref(of: EntriesOf, range: ReportRange | undefined): string {
  const entry = `/${screen}/entries/${encodePathSegment(entryKey(of))}`;
  return range === undefined ? entry : `${entry}/from/${range.from}/to/${range.to}`;
}

function dateWords(range: ReportRange | undefined) {
  return { from: range?.from ?? null, to: range?.to ?? null };
}

export class AdjustmentReportAddress {
  readonly #history: DialogEntryHistory;

  constructor(private readonly url: UrlStateController | (() => UrlStateController)) {
    this.#history = new DialogEntryHistory(() => this.#url, "entries");
  }

  get #url(): UrlStateController {
    return typeof this.url === "function" ? this.url() : this.url;
  }

  get onReport(): boolean {
    return this.#url.read("dashboard") === screen;
  }

  get entry(): string | null {
    return this.onReport ? this.#url.read("entries") : null;
  }

  get range(): ReportRange | undefined | null {
    const from = this.#url.read("from");
    const to = this.#url.read("to");
    if (from === null && to === null) return undefined;
    return from !== null && to !== null && isCalendarDate(from) && isCalendarDate(to) && from <= to
      ? { from, to }
      : null;
  }

  open(id: string, range: ReportRange | undefined): Promise<void> {
    return this.#history.writeStep(id, dateWords(range), {
      start: true,
      replace: this.entry !== null,
    });
  }

  replaceRange(range: ReportRange | undefined): void {
    if (this.entry !== null) void this.#url.write(dateWords(range), true);
  }

  close(id: string): ReturnType<DialogEntryHistory["close"]> {
    return this.#history.close(id, fields);
  }

  clear(): void {
    void this.#url.write({ entries: null, ...dateWords(undefined) }, true);
  }
}
