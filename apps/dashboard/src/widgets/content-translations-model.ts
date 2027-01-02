import type { ContentLanguages } from "@waitron/shared";
import { sameValue } from "./product-editor-model.js";
import {
  translationCellKey,
  type TranslationCell,
  type TranslationCellEdit,
  type TranslationCellKey,
  type TranslationCellPage,
  type TranslationCellRef,
} from "@waitron/menu/src/content-translation-types.js";
import type { ContentSuggestionView } from "@waitron/menu/src/content-suggestion-types.js";

export type ReviewChoice = "keep" | "replace" | "discard";
export type DraftOrigin = "personal" | "suggested" | "fix" | "undone";
export interface FieldFault {
  cell: TranslationCellRef;
  message: "review" | "capacity" | "name_bytes" | "batch_bytes";
}
type Batch = { edits: TranslationCellEdit[] };
interface Draft {
  base: TranslationCell;
  config: ContentLanguages;
  value: string;
  origin: DraftOrigin;
  suggestionId?: string;
  fromBlank?: boolean;
  revision: number;
}
export type DraftSelection = (cell: TranslationCellRef, origin: DraftOrigin) => boolean;
interface Input {
  value: string;
  revision: number;
  baseline: Pick<TranslationCell, "text" | "owners" | "expected">;
  config: ContentLanguages;
}
const normalized = (text: string | null): string | null => text?.trim() || null;
const reference = ({ kind, id, language, field }: TranslationCellRef): TranslationCellRef => ({
  kind,
  id,
  language,
  field,
});
export function keepName(cell: TranslationCell): TranslationCellEdit {
  return { ...reference(cell), expected: cell.expected, text: cell.text };
}
const itemKey = ({ kind, id }: TranslationCellRef): string => JSON.stringify([kind, id]);
const sameConfig = (left: ContentLanguages, right: ContentLanguages): boolean =>
  left.defaultLanguage === right.defaultLanguage &&
  sameValue([...left.languages].sort(), [...right.languages].sort());

export class TranslationDrafts {
  #config: ContentLanguages;
  #current = new Map<TranslationCellKey, TranslationCell>();
  readonly #drafts = new Map<TranslationCellKey, Draft>();
  readonly #inputs = new Map<TranslationCellKey, Input>();
  readonly #dismissed = new Set<string>();
  readonly #waiting = new Set<string>();
  readonly #submitted = new WeakMap<Batch, ReadonlyMap<TranslationCellKey, Draft>>();
  #revision = 0;

  readonly #reviewing: boolean;
  unnamed: boolean;
  readonly staffFix?: ContentSuggestionView["fix"];

  constructor(
    config: ContentLanguages,
    cells: readonly TranslationCell[],
    offers?: readonly ContentSuggestionView[],
  ) {
    this.#reviewing = offers !== undefined;
    this.unnamed = offers?.some((offer) => offer.placeholder) ?? false;
    this.#config = structuredClone(config);
    for (const cell of cells) this.#current.set(translationCellKey(cell), structuredClone(cell));
    if (offers) {
      this.staffFix = offers.find((offer) => offer.fix?.field === "internal")?.fix;
      this.suggest(offers);
      for (const offer of offers) {
        const current =
          offer.fix && offer.cell && this.#current.get(translationCellKey(offer.cell));
        if (current) this.useFix(offer, current);
      }
    }
  }
  get reviewing(): boolean {
    return this.#reviewing;
  }
  suggestBlank(cell: TranslationCellRef, text: string) {
    if (!this.value(cell).trim() && this.edit(cell, text)) {
      const draft = this.#drafts.get(translationCellKey(cell));
      if (draft) {
        draft.origin = "suggested";
        draft.fromBlank = true;
      }
    }
  }
  canUndoSuggestion(cell: TranslationCellRef): boolean {
    const draft = this.#drafts.get(translationCellKey(cell));
    return (
      this.#reviewing &&
      (draft?.origin === "suggested" ||
        !!draft?.fromBlank ||
        (!!draft?.suggestionId && draft.origin !== "undone"))
    );
  }
  undoSuggestion(cell: TranslationCellRef): void {
    const key = translationCellKey(cell);
    const draft = this.#drafts.get(key);
    if (draft?.fromBlank && !draft.suggestionId) {
      delete draft.fromBlank;
      this.edit(cell, "");
      return;
    }
    if (!draft?.suggestionId) return;
    this.#inputs.delete(key);
    draft.value = draft.base.text ?? "";
    delete draft.fromBlank;
    draft.origin = "undone";
    draft.revision = ++this.#revision;
  }
  get defaultLanguage(): string {
    return this.#config.defaultLanguage;
  }
  current(cell: TranslationCellRef): TranslationCell | undefined {
    const current = this.#current.get(translationCellKey(cell));
    return current && structuredClone(current);
  }
  baseline(cell: TranslationCellRef): TranslationCell | undefined {
    const draft = this.#drafts.get(translationCellKey(cell));
    return draft && structuredClone(draft.base);
  }
  canKeep(cell: TranslationCellRef): boolean {
    const draft = this.#drafts.get(translationCellKey(cell)),
      latest = this.#current.get(translationCellKey(cell));
    return (
      !!draft &&
      !!latest?.eligible &&
      this.#config.languages.includes(cell.language) &&
      sameValue(draft.base.owners, latest.owners)
    );
  }
  value(cell: TranslationCellRef): string {
    const key = translationCellKey(cell);
    return (
      this.#drafts.get(key)?.value ??
      this.#inputs.get(key)?.value ??
      this.#current.get(key)?.text ??
      ""
    );
  }
  origin(cell: TranslationCellRef): DraftOrigin | null {
    const key = translationCellKey(cell);
    return this.#drafts.get(key)?.origin ?? (this.#inputs.has(key) ? "personal" : null);
  }
  changed(cell: TranslationCellRef): boolean {
    const key = translationCellKey(cell),
      draft = this.#drafts.get(key),
      latest = this.#current.get(key);
    return (
      !!draft &&
      (!latest?.eligible ||
        !this.#config.languages.includes(cell.language) ||
        !sameConfig(draft.config, this.#config) ||
        draft.base.expected !== latest.expected ||
        !sameValue(draft.base.owners, latest.owners))
    );
  }
  staged(select?: DraftSelection): readonly TranslationCellRef[] {
    return this.#selected(select).map((draft) => reference(draft.base));
  }
  get suggestedCount(): number {
    return [...this.#drafts.values()].filter((draft) => draft.origin === "suggested").length;
  }
  get waitingCount(): number {
    return this.#waiting.size;
  }
  edit(cell: TranslationCellRef, text: string): boolean {
    const key = translationCellKey(cell),
      previous = this.#drafts.get(key),
      base = previous?.base ?? this.#current.get(key);
    if (!base || (!base.eligible && !previous)) return false;
    const different = normalized(text) !== normalized(base.text);
    const personalCount = [...this.#drafts.values()].filter(
      (draft) => draft.origin !== "suggested",
    ).length;
    if (!this.#reviewing && different && !previous && personalCount >= 101) return false;
    const revision = ++this.#revision;
    this.#inputs.set(key, {
      value: text,
      revision,
      baseline: { text: base.text, owners: structuredClone(base.owners), expected: base.expected },
      config: structuredClone(previous?.config ?? this.#config),
    });
    const suggestionId = this.#reviewing && previous?.suggestionId;
    if (!different && !suggestionId) this.#drafts.delete(key);
    else
      this.#drafts.set(key, {
        base: structuredClone(base),
        config: structuredClone(previous?.config ?? this.#config),
        value: text,
        ...(suggestionId ? { suggestionId } : {}),
        ...(previous?.fromBlank ? { fromBlank: true } : {}),
        origin: "personal",
        revision,
      });
    this.#makeRoom(itemKey(cell));
    return true;
  }
  #makeRoom(keep?: string): void {
    if (this.#reviewing) return;
    const dishes = [...this.#drafts.values()].map((draft) => itemKey(draft.base)).reverse();
    for (const dish of [...dishes.filter((other) => other !== keep), ...(keep ? [keep] : [])]) {
      if (this.#drafts.size <= 100) break;
      this.#takeBack(dish);
    }
  }
  #takeBack(dish: string): void {
    for (const [key, draft] of this.#drafts) {
      if (draft.origin !== "suggested" || itemKey(draft.base) !== dish) continue;
      if (draft.suggestionId) this.#waiting.add(draft.suggestionId);
      this.#drafts.delete(key);
    }
  }
  receive(page: TranslationCellPage): void {
    this.#config = structuredClone(page.config);
    const next = new Map<TranslationCellKey, TranslationCell>();
    for (const key of this.#drafts.keys()) {
      const current = this.#current.get(key);
      if (current) next.set(key, current);
    }
    for (const cell of page.cells) {
      const key = translationCellKey(cell),
        input = this.#inputs.get(key);
      if (input && !this.#drafts.has(key) && normalized(input.value) !== normalized(cell.text)) {
        this.#drafts.set(key, {
          base: { ...structuredClone(cell), ...structuredClone(input.baseline) },
          config: structuredClone(input.config),
          value: input.value,
          origin: "personal",
          revision: input.revision,
        });
      }
      next.set(key, structuredClone(cell));
    }
    this.#current = next;
    if (this.#reviewing) return;
    for (const [key, draft] of this.#drafts) {
      if (draft.origin !== "suggested") continue;
      if (this.changed(draft.base) || normalized(this.#current.get(key)?.effectiveText ?? null))
        this.#drafts.delete(key);
    }
    this.#makeRoom();
  }
  #matches(view: ContentSuggestionView, cell: TranslationCell): boolean {
    return (
      !!view.cell &&
      translationCellKey(view.cell) === translationCellKey(cell) &&
      view.kind === cell.kind &&
      view.itemId === cell.id &&
      view.language === cell.language &&
      view.cell.field === "name" &&
      !view.stale &&
      !view.placeholder &&
      !!view.expected &&
      view.expected === cell.expected &&
      cell.eligible &&
      this.#config.languages.includes(cell.language) &&
      !this.#dismissed.has(view.id)
    );
  }
  #fill(view: ContentSuggestionView, current: TranslationCell): void {
    this.#drafts.set(translationCellKey(current), {
      base: structuredClone(current),
      config: structuredClone(this.#config),
      value: view.text!,
      origin: "suggested",
      suggestionId: view.id,
      revision: ++this.#revision,
    });
  }
  suggest(views: readonly ContentSuggestionView[], select?: DraftSelection): void {
    if (select) {
      this.#waiting.clear();
      for (const [key, draft] of this.#drafts) {
        if (draft.origin === "suggested" && !select(draft.base, draft.origin))
          this.#drafts.delete(key);
      }
    }
    const dishes = new Map<string, [ContentSuggestionView, TranslationCell][]>();
    for (const view of views) {
      if (!view.cell || (select && !select(view.cell, "suggested"))) continue;
      const key = translationCellKey(view.cell),
        current = this.#current.get(key),
        previous = this.#drafts.get(key);
      if (
        previous?.origin === "suggested" &&
        previous.suggestionId === view.id &&
        (!current || !this.#matches(view, current) || !normalized(view.text))
      )
        this.#drafts.delete(key);
      if (
        !current ||
        !this.#matches(view, current) ||
        !normalized(view.text) ||
        view.fix ||
        normalized(current.effectiveText) ||
        this.#inputs.has(key) ||
        (previous && previous.origin !== "suggested")
      )
        continue;
      if (previous) this.#fill(view, current);
      else {
        const dish = itemKey(current);
        dishes.set(dish, [...(dishes.get(dish) ?? []), [view, current]]);
      }
    }
    for (const [key, dish] of dishes) {
      const waits =
        (!this.#reviewing && this.#drafts.size + dish.length > 100) ||
        dish.some(([view]) => this.#waiting.has(view.id));
      if (waits) this.#takeBack(key);
      for (const [view, current] of dish) {
        if (waits) this.#waiting.add(view.id);
        else this.#fill(view, current);
      }
    }
  }
  useFix(view: ContentSuggestionView, current: TranslationCell): "staged" | "stale" | "full" {
    const key = translationCellKey(current);
    if (
      !this.#matches(view, current) ||
      !view.fix ||
      view.fix.field !== current.language ||
      view.fix.wrong !== current.effectiveText ||
      !normalized(view.fix.right) ||
      this.#inputs.has(key) ||
      this.#drafts.get(key)?.origin === "fix"
    )
      return "stale";
    const observed = this.#current.get(key);
    if (observed && !sameValue(observed.owners, current.owners)) return "stale";
    if (
      !this.#reviewing &&
      !this.#drafts.has(key) &&
      this.#drafts.size - this.suggestedCount >= 100
    )
      return "full";
    this.#current.set(key, structuredClone(current));
    this.#drafts.set(key, {
      base: structuredClone(current),
      config: structuredClone(this.#config),
      value: view.fix.right,
      origin: "fix",
      suggestionId: view.id,
      revision: ++this.#revision,
    });
    this.#makeRoom();
    return "staged";
  }
  review(
    current: readonly TranslationCell[],
    choices: ReadonlyMap<TranslationCellKey, ReviewChoice>,
  ): void {
    for (const cell of current) {
      const key = translationCellKey(cell),
        choice = choices.get(key),
        draft = this.#drafts.get(key);
      this.#current.set(key, structuredClone(cell));
      if (choice === "discard" || choice === "replace") {
        this.unstage(cell);
        continue;
      }
      if (choice !== "keep" || !draft || !this.canKeep(cell)) continue;
      draft.base = structuredClone(cell);
      draft.config = structuredClone(this.#config);
      const input = this.#inputs.get(key);
      if (input) {
        input.baseline = {
          text: cell.text,
          owners: structuredClone(cell.owners),
          expected: cell.expected,
        };
        input.config = structuredClone(this.#config);
      }
      if (draft.origin !== "undone" && normalized(draft.value) === normalized(cell.text))
        this.#drafts.delete(key);
    }
  }
  unstage(cell: TranslationCellRef): void {
    const key = translationCellKey(cell),
      draft = this.#drafts.get(key);
    if (draft?.suggestionId) this.#dismissed.add(draft.suggestionId);
    this.#drafts.delete(key);
    this.#inputs.delete(key);
  }
  discardSuggestion(id: string): void {
    this.#dismissed.add(id);
    this.#waiting.delete(id);
    for (const [key, draft] of this.#drafts) {
      if (draft.origin === "suggested" && draft.suggestionId === id) this.#drafts.delete(key);
    }
  }
  #selected(select?: DraftSelection) {
    return [...this.#drafts.values()].filter(
      (draft) => !select || select(draft.base, draft.origin),
    );
  }
  submission(select?: DraftSelection): Batch {
    const edits = this.#selected(select).map((draft) => ({
      ...reference(draft.base),
      expected: draft.base.expected,
      text: normalized(draft.value),
      ...(this.#reviewing &&
      draft.suggestionId &&
      normalized(draft.value) === normalized(draft.base.text)
        ? { suggestionId: draft.suggestionId }
        : {}),
    }));
    const batch = { edits };
    this.#submitted.set(
      batch,
      new Map(
        edits.map((edit) => {
          const draft = this.#drafts.get(translationCellKey(edit))!;
          return [translationCellKey(edit), structuredClone(draft)];
        }),
      ),
    );
    return batch;
  }
  keepSubmission(languages: readonly string[]): Batch {
    const outdated = [...this.#current.values()].filter(
      (cell) => cell.was && cell.eligible && languages.includes(cell.language),
    );
    return {
      edits: outdated.map(keepName),
    };
  }
  personalSubmission(): Batch {
    return this.submission((_, origin) =>
      this.#reviewing ? origin === "personal" : origin !== "suggested",
    );
  }
  beginReview(submitted: Batch): boolean {
    const snapshots = this.#submitted.get(submitted);
    if (!snapshots) return false;
    for (const [key, snapshot] of snapshots) {
      this.#drafts.set(key, {
        ...structuredClone(snapshot),
        origin: this.#reviewing ? snapshot.origin : "personal",
        revision: ++this.#revision,
      });
    }
    this.#makeRoom();
    return true;
  }
  validate(select?: DraftSelection): FieldFault[] {
    const faults: FieldFault[] = [];
    for (const [index, draft] of this.#selected(select).entries()) {
      const cell = reference(draft.base);
      if (this.changed(cell)) faults.push({ cell, message: "review" });
      if (!this.#reviewing && index >= 100) faults.push({ cell, message: "capacity" });
      if (new TextEncoder().encode(draft.value.trim()).length > 4096)
        faults.push({ cell, message: "name_bytes" });
    }
    if (new TextEncoder().encode(JSON.stringify(this.submission(select))).length > 262144) {
      const first = this.#selected(select)[0]?.base;
      if (first) faults.push({ cell: reference(first), message: "batch_bytes" });
    }
    return faults;
  }
  commit(submitted: Batch, saved: readonly TranslationCell[]): void {
    const versions = this.#submitted.get(submitted);
    if (!versions) return;
    const replies = new Map(saved.map((cell) => [translationCellKey(cell), cell]));
    for (const edit of submitted.edits) {
      const key = translationCellKey(edit),
        cell = replies.get(key);
      if (!cell) continue;
      const draft = this.#drafts.get(key),
        input = this.#inputs.get(key);
      const snapshot = versions.get(key),
        revision = snapshot?.revision;
      const newer =
        revision !== undefined && (input?.revision ?? draft?.revision ?? revision) > revision;
      this.#current.set(key, structuredClone(cell));
      if (!newer) {
        this.#drafts.delete(key);
        this.#inputs.delete(key);
        continue;
      }
      const value = input?.value ?? draft?.value ?? "";
      if (input) {
        input.baseline = {
          text: cell.text,
          owners: structuredClone(cell.owners),
          expected: cell.expected,
        };
        input.config = structuredClone(snapshot?.config ?? this.#config);
      }
      if (normalized(value) === normalized(cell.text)) this.#drafts.delete(key);
      else
        this.#drafts.set(key, {
          base: structuredClone(cell),
          config: structuredClone(snapshot?.config ?? this.#config),
          value,
          origin: draft?.origin === "fix" ? "fix" : "personal",
          revision: input?.revision ?? draft!.revision,
        });
    }
    this.#submitted.delete(submitted);
  }
}
