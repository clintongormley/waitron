import { type TemplateResult, css, html, nothing } from "lit";
import { fill, t } from "../i18n/t.js";
import { DraftStore } from "../state/draft-sync.js";
import { newOrderItems } from "../state/new-order-count.js";
import type { LinesSnapshot } from "../state/lines-snapshot.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { lineProductName } from "../widgets/product-name.js";

export const UNDO_SHOWN_MS = 5_000;
export const UNDO_LIMIT_MS = 30_000;

interface Offer {
  readonly store: WorkingOrderStore;
  readonly before: LinesSnapshot;
  readonly release: () => void;
  readonly message: string;
  readonly limitAt: number;
  readonly lines: readonly OrderLine[];
  readonly signature: string;
  readonly unsubscribe: () => void;
  left: number;
  runningSince: number | undefined;
  timer: ReturnType<typeof setTimeout> | undefined;
}

// Undo puts back the whole draft as it was before the removal, so it must end on any change to the
// lines; JSON catches a line edited in place.
const signature = (store: WorkingOrderStore): string => JSON.stringify(store.lines);

function removedMessage(lines: readonly OrderLine[]): string {
  const count = newOrderItems(lines);
  const names = new Set(lines.map((line) => lineProductName(line.product)));
  if (names.size > 1) return fill(t("table.dishes_removed"), { n: String(count) });
  const name = [...names][0]!;
  return fill(t("table.dish_removed"), { dish: count === 1 ? name : `${count} ${name}` });
}

/** Removing new dishes with an Undo that holds the draft's save: the only clock behind the bar. */
export class DraftUndo {
  #offer?: Offer;

  constructor(private readonly changed: () => void) {}

  get message(): string | undefined {
    return this.#offer?.message;
  }

  get store(): WorkingOrderStore | undefined {
    return this.#offer?.store;
  }

  /** Ends any earlier Undo, which then saves, and offers Undo for these lines if the draft removed them. */
  remove(store: WorkingOrderStore, lines: readonly OrderLine[]): void {
    this.end();
    const before = store.snapshotForUndo();
    for (const line of [...lines].reverse()) store.removeLine(store.lines.indexOf(line));
    if (store.lineCount === before.length) return;
    const now = Date.now();
    this.#offer = {
      store,
      before,
      release: (store instanceof DraftStore ? store.holdSaves?.() : undefined) ?? (() => {}),
      message: removedMessage(lines),
      limitAt: now + UNDO_LIMIT_MS,
      lines: store.lines,
      signature: signature(store),
      unsubscribe: store.subscribe(() => this.#storeChanged()),
      left: UNDO_SHOWN_MS,
      runningSince: undefined,
      timer: undefined,
    };
    this.#run();
    this.changed();
  }

  undo(): void {
    const offer = this.#offer;
    if (offer === undefined) return;
    offer.unsubscribe();
    offer.store.restoreLines(offer.before);
    this.end();
  }

  /** Closes the bar and releases the save it held. */
  end(): void {
    const offer = this.#offer;
    if (offer === undefined) return;
    this.#offer = undefined;
    clearTimeout(offer.timer);
    offer.unsubscribe();
    offer.release();
    this.changed();
  }

  /** Focus inside the bar pauses the 5 seconds, never the 30 from the removal. */
  focus(inside: boolean): void {
    const offer = this.#offer;
    if (offer === undefined) return;
    if (inside && offer.runningSince !== undefined) {
      offer.left -= Date.now() - offer.runningSince;
      offer.runningSince = undefined;
    } else if (!inside && offer.runningSince === undefined) this.#run();
    else return;
    this.#schedule();
  }

  #run(): void {
    this.#offer!.runningSince = Date.now();
    this.#schedule();
  }

  #schedule(): void {
    const offer = this.#offer!;
    clearTimeout(offer.timer);
    const now = Date.now();
    const due =
      offer.runningSince === undefined
        ? offer.limitAt
        : Math.min(offer.runningSince + offer.left, offer.limitAt);
    offer.timer = setTimeout(() => this.end(), Math.max(0, due - now));
  }

  #storeChanged(): void {
    const offer = this.#offer!;
    const { store } = offer;
    if (
      store.sending ||
      store.editsLocked ||
      store.lineCount !== offer.lines.length ||
      store.lines.some((line, at) => line !== offer.lines[at]) ||
      signature(store) !== offer.signature
    )
      this.end();
  }
}

/** The Undo bar, above everything else in the order's dock. */
export function undoBar(undo: DraftUndo, onUndo: () => void): TemplateResult | typeof nothing {
  const message = undo.message;
  if (message === undefined) return nothing;
  return html`<wt-toast
    class="undo-bar"
    data-undo-bar
    variant="bar"
    duration="0"
    open
    message=${message}
    @focusin=${() => undo.focus(true)}
    @focusout=${() => undo.focus(false)}
  >
    <button slot="action" type="button" data-undo @click=${onUndo}>${t("expo.undo")}</button>
  </wt-toast>`;
}

export const undoBarStyles = css`
  .order-dock .undo-bar {
    margin: 0 var(--wt-space-3) calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  }
`;
