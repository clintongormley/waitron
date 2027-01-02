import { keyed } from "lit/directives/keyed.js";
import {
  type ReactiveController,
  type ReactiveControllerHost,
  type TemplateResult,
  css,
  html,
  nothing,
} from "lit";
import { fill, t } from "../i18n/t.js";
import { toDraftLineInput } from "../state/draft-lines.js";
import { DraftStore, type SaveHold } from "../state/draft-sync.js";
import { newOrderItems } from "../state/new-order-count.js";
import type { Held } from "../state/table-draft-preview.js";
import type { LinesSnapshot } from "../state/lines-snapshot.js";
import type { OrderLine, WorkingOrderStore } from "../state/working-order.js";
import { lineProductName } from "../widgets/product-name.js";

export const UNDO_SHOWN_MS = 5_000;
export const UNDO_LIMIT_MS = 30_000;

interface Offer {
  readonly store: WorkingOrderStore;
  readonly generation: number;
  readonly before: LinesSnapshot;
  readonly hold: SaveHold | undefined;
  /** While the save is held: this removal's number and the lines the save would send. */
  readonly held: Held | undefined;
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

/** Removing new dishes with an Undo that holds the draft's save: the only clock behind the bar. A
 * hold ends within 30 seconds of the oldest removal it keeps unsaved, so an offer made before an
 * earlier removal has gone out in a save keeps that removal's limit. */
export class DraftUndo implements ReactiveController {
  #offer?: Offer;
  /** The last offer to end, and its limit, which binds a later offer while its hold has edits unsaved. */
  #ended?: { store: WorkingOrderStore; hold: SaveHold | undefined; limitAt: number };
  #removals = 0;

  constructor(private readonly host: ReactiveControllerHost) {
    host.addController(this);
  }

  hostDisconnected(): void {
    this.end();
  }

  get message(): string | undefined {
    return this.#offer?.message;
  }

  get store(): WorkingOrderStore | undefined {
    return this.#offer?.store;
  }

  get held(): Offer["held"] {
    return this.#offer?.held;
  }

  /** Ends any earlier Undo and, if the draft removes these lines, offers Undo for them; an earlier
   * removal not yet saved then waits under this offer's hold, never past its own 30 seconds. No Undo
   * once those 30 seconds have passed, or when the draft's sync will not hold the save: the removal
   * then saves as any edit does. */
  remove(store: WorkingOrderStore, lines: readonly OrderLine[]): void {
    this.end();
    const before = store.snapshotForUndo();
    for (const line of [...lines].reverse()) store.removeLine(store.lines.indexOf(line));
    if (store.lineCount === before.length) return;
    const now = performance.now();
    const ended = this.#ended;
    const carried =
      ended?.store === store && ended.hold?.pending === true ? ended.limitAt : undefined;
    const limitAt = Math.min(now + UNDO_LIMIT_MS, carried ?? Infinity);
    if (limitAt <= now) return;
    const holdSaves = store instanceof DraftStore ? store.holdSaves : undefined;
    const hold = holdSaves?.(() => this.#close());
    if (holdSaves !== undefined && hold === undefined) return;
    this.#offer = {
      store,
      generation: store.loadGeneration,
      before,
      hold,
      held:
        hold === undefined
          ? undefined
          : { key: ++this.#removals, lines: store.lines.map(toDraftLineInput) },
      message: removedMessage(lines),
      limitAt,
      lines: store.lines,
      signature: signature(store),
      unsubscribe: store.subscribe(() => this.#storeChanged()),
      left: UNDO_SHOWN_MS,
      runningSince: undefined,
      timer: undefined,
    };
    this.#run();
    this.host.requestUpdate();
  }

  undo(): void {
    const offer = this.#offer;
    if (offer === undefined) return;
    offer.unsubscribe();
    offer.store.restoreLines(offer.before);
    this.#close();
    offer.hold?.release();
  }

  /** Closes the bar and releases the save it held. */
  end(): void {
    this.#close()?.hold?.release();
  }

  /** Closes the bar without releasing its hold; called alone for a hold the draft's sync ended. */
  #close(): Offer | undefined {
    const offer = this.#offer;
    if (offer === undefined) return undefined;
    this.#offer = undefined;
    this.#ended = { store: offer.store, hold: offer.hold, limitAt: offer.limitAt };
    clearTimeout(offer.timer);
    offer.unsubscribe();
    this.host.requestUpdate();
    return offer;
  }

  /** Focus inside the bar pauses the 5 seconds, never the 30-second limit. */
  focus(inside: boolean): void {
    const offer = this.#offer;
    if (offer === undefined) return;
    if (inside && offer.runningSince !== undefined) {
      offer.left -= performance.now() - offer.runningSince;
      offer.runningSince = undefined;
    } else if (!inside && offer.runningSince === undefined) this.#run();
    else return;
    this.#schedule();
  }

  #run(): void {
    this.#offer!.runningSince = performance.now();
    this.#schedule();
  }

  #schedule(): void {
    const offer = this.#offer!;
    clearTimeout(offer.timer);
    const due =
      offer.runningSince === undefined
        ? offer.limitAt
        : Math.min(offer.runningSince + offer.left, offer.limitAt);
    offer.timer = setTimeout(() => this.end(), Math.max(0, due - performance.now()));
  }

  #storeChanged(): void {
    const offer = this.#offer!;
    const { store } = offer;
    if (
      store.sending ||
      store.editsLocked ||
      store.loadGeneration !== offer.generation ||
      store.lineCount !== offer.lines.length ||
      store.lines.some((line, at) => line !== offer.lines[at]) ||
      signature(store) !== offer.signature
    )
      this.end();
  }
}

interface UndoOffer {
  message: string | undefined;
  /** What Undo puts back, read out after the button's word. */
  name?: string;
  offline?: boolean;
  focus?(inside: boolean): void;
  busy?: boolean;
  duration?: number;
  close?(): void;
  served?: { print: boolean; command: object | null };
}

export function undoBar(undo: UndoOffer & { message: string }, onUndo: () => void): TemplateResult;
export function undoBar(undo: UndoOffer, onUndo: () => void): TemplateResult | typeof nothing;
export function undoBar(undo: UndoOffer, onUndo: () => void): TemplateResult | typeof nothing {
  const { message, served } = undo;
  if (message === undefined) return nothing;
  const open = served?.command !== null;
  return html`<wt-toast
    class=${!served ? "undo-bar" : served.print && open ? "print-served" : nothing}
    slot=${served && !served.print ? "served-undo" : nothing}
    ?data-print-served=${served?.print}
    ?data-served-toast=${served && !served.print}
    ?data-undo-bar=${!served}
    variant="bar"
    duration=${undo.duration ?? 0}
    ?open=${open}
    message=${message}
    @wt-close=${undo.close}
    @focusin=${() => undo.focus?.(true)}
    @focusout=${() => undo.focus?.(false)}
  >
    ${open ? keyed(served?.command, html`<button slot="action" type="button" ?data-undo=${!served} ?data-undo-served=${!!served} aria-label=${undo.name === undefined ? nothing : `${t("expo.undo")} · ${undo.name}`} ?disabled=${undo.offline || undo.busy} @click=${onUndo}>${t("expo.undo")}</button>`) : nothing}
  </wt-toast>`;
}

export const undoBarStyles = css`
  .order-dock .undo-bar,
  .order-dock ::slotted([slot="served-undo"][open]),
  .menu-sheet-footer .undo-bar,
  .payment-cell > .undo-bar {
    margin: 0 var(--wt-space-3) calc(var(--wt-space-2) + var(--wt-space-1) / 2);
  }
`;
