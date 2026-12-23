import type { TillApi } from "../api/client.js";
import { warningAnswerKey, type TableWarningAnswer } from "./warning-replies.js";
import type { CounterError } from "./counter-error.js";
import { tableWarningError } from "./refusal-errors.js";

interface WarningAnswerHost {
  api(): TillApi;
  setError(error: CounterError | undefined): void;
  refresh(): Promise<unknown>;
  redraw(): void;
}

/** The box ignores an answer whose deadline it no longer shows, so a second answer to the same
 * warning sent before the first one's floor refresh would be silently dropped. */
export class TableWarningAnswers {
  #pending: ReadonlySet<string> = new Set();

  constructor(private readonly host: WarningAnswerHost) {}

  get pending(): ReadonlySet<string> {
    return this.#pending;
  }

  async answer(detail: TableWarningAnswer): Promise<void> {
    const key = warningAnswerKey(detail);
    if (this.#pending.has(key)) return;
    this.#set(new Set([...this.#pending, key]));
    this.host.setError(undefined);
    const { tableId, dueAt } = detail;
    try {
      if (detail.answer === "acknowledge") {
        await this.host.api().answerGuestJob(tableId, {
          kind: detail.kind,
          dueAt,
          ...(detail.partyId === undefined ? {} : { partyId: detail.partyId }),
        });
      } else if (detail.answer === "checked")
        await this.host.api().checkQuietTable(tableId, detail.partyId, dueAt);
      else await this.host.api().snoozeTableWarning(tableId, detail.kind, detail.partyId, dueAt);
    } catch (error) {
      this.host.setError(tableWarningError(error));
    }
    try {
      await this.host.refresh();
    } finally {
      this.#set(new Set([...this.#pending].filter((pending) => pending !== key)));
    }
  }

  #set(pending: ReadonlySet<string>): void {
    this.#pending = pending;
    this.host.redraw();
  }
}
