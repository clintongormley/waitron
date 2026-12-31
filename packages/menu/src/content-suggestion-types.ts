import type { ContentLanguages, TranslationGapKind } from "@waitron/shared";
import type { TranslationCellRef, TranslationItem } from "./content-translation-types.js";

export interface SuggestionResult {
  ref: string;
  names: Record<string, string>;
  placeholder: boolean;
  corrections: { field: string; wrong: string; right: string }[];
}
export interface SuggestionPage {
  state: "done" | "partly_done";
  /** The cursor this page was fetched with. */
  cursor: number;
  results: SuggestionResult[];
  failed: string[];
  nextCursor: number | null;
  /** Copied by the runner from the status reply; collect's reply carries no reason. */
  reason?: "limit_reached" | "provider_failed";
}

/** One item of a job's `items` (contract, "Submit"); a context head has `missing: []`. */
export interface SuggestionItem {
  ref: string;
  kind: TranslationGapKind;
  family: string;
  category: string | null;
  staffName: string;
  existing: Record<string, string>;
  missing: string[];
}

/** One saved name of the job's `houseStyle`. */
export interface HouseStyleExample {
  kind: TranslationGapKind;
  staffName: string;
  names: Record<string, string>;
}

export type SuggestionRunState =
  "sending" | "running" | "done" | "partly_done" | "failed" | "expired" | "refused";

export interface SuggestionRunView {
  state: SuggestionRunState;
  /** Items with languages to write across the run; context heads are never counted. */
  total: number;
  /** `done + failed`, summed over the run's jobs. */
  progress: number;
  done: number;
  failed: number;
  code: string | null;
  fits: number | null;
  /** Stored text rows in the raw run read; distinct items to review on the first page of a stopped run. */
  waiting: number;
  waitingByLanguage?: Record<string, number>;
  finishedAt: string | null;
}

export interface ContentSuggestionView {
  offered: boolean;
  id: string;
  kind: TranslationGapKind;
  itemId: string;
  item: Pick<TranslationItem, "name" | "parent">;
  language: string | null;
  text: string | null;
  placeholder: boolean;
  fix: { field: string; wrong: string; right: string } | null;
  stale: boolean;
  cell: TranslationCellRef | null;
  expected: string | null;
}

export interface ContentSuggestionQuery {
  after?: string;
  configuration?: string;
  fixesOnly?: true;
}

export interface ContentSuggestionPage {
  config: ContentLanguages;
  required: string[];
  configuration: string;
  waitingFixes: number;
  run?: SuggestionRunView | null;
  suggestions: ContentSuggestionView[];
  next: string | null;
}

/** The GET route's reply; the server fills the two fields the menu cannot know. */
export interface ContentSuggestionRead extends ContentSuggestionPage {
  service: "on" | "off" | "not_connected";
  cloudOrigin: string | null;
}
