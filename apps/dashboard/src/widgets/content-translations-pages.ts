import type { openTranslationReview } from "./content-translations-review.js";
import type { ContentLanguages } from "@waitron/shared";
import {
  translationCellKey,
  type TranslationCell,
  type TranslationCellPage,
  type TranslationItemPage,
} from "@waitron/menu/src/content-translation-types.js";
import type { DashboardApi } from "../api/client.js";
import { TranslationDrafts } from "./content-translations-model.js";

function updatedPage(
  page: TranslationItemPage,
  fresh: readonly TranslationCell[],
): TranslationItemPage {
  const cells = new Map(fresh.map((cell) => [translationCellKey(cell), cell]));
  return {
    ...page,
    rows: page.rows.map((row) => ({
      ...row,
      cells: row.cells.map((cell) => cells.get(translationCellKey(cell)) ?? cell),
    })),
  };
}

export class TranslationPages {
  drafts: TranslationDrafts;
  page: TranslationItemPage | null = null;
  readError: unknown = null;
  #itemSequence = 0;
  constructor(
    private readonly api: Pick<DashboardApi, "getContentTranslationCells">,
    private readonly config: ContentLanguages,
    readonly review: Awaited<ReturnType<typeof openTranslationReview>>,
  ) {
    this.drafts = new TranslationDrafts(config, []);
  }
  close(): void {
    this.#itemSequence++;
  }

  index = 0;
  async moveTo(index: number): Promise<void> {
    const review = this.review;
    const sequence = ++this.#itemSequence;
    this.readError = null;
    this.index = index;
    this.page = null;
    this.drafts = new TranslationDrafts(this.config, []);
    if (index === review.total) return;
    try {
      const current = await review.read(index);
      if (sequence !== this.#itemSequence) return;
      this.page = current.page;
      this.drafts = current.drafts;
    } catch (error) {
      if (sequence === this.#itemSequence) this.readError = error;
    }
  }
  #receiveCells(page: TranslationCellPage): void {
    if (!this.page) return;
    const retained = this.drafts.staged().flatMap((ref) => {
      const cell = this.drafts.current(ref);
      return cell ? [cell] : [];
    });
    const values = new Map(
      [...this.page.rows.flatMap((row) => row.cells), ...retained, ...page.cells].map((cell) => [
        translationCellKey(cell),
        cell,
      ]),
    );
    this.drafts.receive({ ...page, cells: [...values.values()] });
    this.page = updatedPage(
      {
        ...this.page,
        config: page.config,
        configuration: page.configuration,
        required: page.required,
      },
      page.cells,
    );
  }
  async refresh(): Promise<void> {
    const staged = this.drafts.staged();
    if (!this.page || !staged.length) return this.moveTo(this.index);
    const sequence = ++this.#itemSequence;
    try {
      const fresh = await this.api.getContentTranslationCells(staged);
      if (sequence !== this.#itemSequence) return;
      this.#receiveCells(fresh);
      this.readError = null;
    } catch (error) {
      if (sequence === this.#itemSequence) this.readError = error;
    }
  }
}
