import { html, nothing, type LitElement } from "lit";
import type { TillApi } from "../api/client.js";
import type { KitchenNoteSnapshot } from "../api/order-types.js";
import type { CounterWaitingOrder } from "../api/orders-api.js";
import type { BuiltInScreen } from "../built-in-screens.js";
import { codeMessage } from "../i18n/codes.js";
import type { CounterError } from "../state/counter-error.js";
import { counterError } from "../state/refusal-errors.js";
import type { Drill } from "../state/till-app-types.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import type { SaveKitchenNoteDetail, TillOrderKitchenNote } from "../widgets/order-kitchen-note.js";

interface WaitingNote {
  id: string;
  snapshot: KitchenNoteSnapshot;
  session: number;
  visit: number;
  pending: boolean;
  returnFocus?: HTMLElement;
  attempt?: { note: string | null; submissionId: string };
}

interface WaitingKitchenNoteCallbacks {
  api(): TillApi;
  operatorSession(): number;
  orderVisit(): number;
  store(): Pick<WorkingOrderStore, "loadGeneration">;
  activeTabKey(): BuiltInScreen | undefined;
  drill(): Drill | undefined;
  counterSends(): number;
  counterWaiting(): readonly CounterWaitingOrder[];
  errorKey(error: CounterError): void;
  inShell(): boolean;
  refreshWaiting(): Promise<void>;
}

export class WaitingKitchenNote {
  #waitingNoteRead = 0;
  #note: WaitingNote | null = null;

  constructor(
    private readonly host: Pick<
      LitElement,
      "isConnected" | "requestUpdate" | "shadowRoot" | "updateComplete"
    >,
    private readonly callbacks: WaitingKitchenNoteCallbacks,
  ) {}

  private get waitingNote() {
    return this.#note;
  }

  private set waitingNote(note: WaitingNote | null) {
    if (this.#note === note) return;
    this.#note = note;
    this.host.requestUpdate();
  }

  private get api() {
    return this.callbacks.api();
  }

  get #operatorSession() {
    return this.callbacks.operatorSession();
  }

  get #orderVisit() {
    return this.callbacks.orderVisit();
  }

  get #store() {
    return this.callbacks.store();
  }

  private get activeTabKey() {
    return this.callbacks.activeTabKey();
  }

  private get drill() {
    return this.callbacks.drill();
  }

  get #counterSends() {
    return this.callbacks.counterSends();
  }

  private get counterWaiting() {
    return this.callbacks.counterWaiting();
  }

  private get isConnected() {
    return this.host.isConnected;
  }

  private get updateComplete() {
    return this.host.updateComplete;
  }

  private get shadowRoot() {
    return this.host.shadowRoot;
  }

  private set errorKey(error: CounterError) {
    this.callbacks.errorKey(error);
  }

  #inShell() {
    return this.callbacks.inShell();
  }

  #refreshWaiting() {
    return this.callbacks.refreshWaiting();
  }

  async openWaitingKitchenNote(event: CustomEvent<{ id: string }>): Promise<void> {
    event.stopPropagation();
    const { id } = event.detail;
    if (
      !this.#inShell() ||
      !this.counterWaiting.some((row) => row.id === id && row.collectedAt === null)
    )
      return;
    const session = this.#operatorSession;
    const visit = ++this.#waitingNoteRead;
    const view = {
      orderVisit: this.#orderVisit,
      generation: this.#store.loadGeneration,
      tab: this.activeTabKey,
      drill: this.drill,
      sends: this.#counterSends,
    };
    const current = () =>
      this.isConnected &&
      session === this.#operatorSession &&
      visit === this.#waitingNoteRead &&
      view.orderVisit === this.#orderVisit &&
      view.generation === this.#store.loadGeneration &&
      view.tab === this.activeTabKey &&
      view.drill === this.drill &&
      view.sends === this.#counterSends;
    const waiting = event
      .composedPath()
      .find(
        (node): node is HTMLElement =>
          node instanceof HTMLElement && node.localName === "till-counter-waiting",
      );
    const returnFocus =
      waiting?.shadowRoot?.querySelector<HTMLElement>(
        `[data-waiting-order="${CSS.escape(id)}"] [data-waiting-kitchen-note]`,
      ) ?? undefined;
    try {
      const snapshot = await this.api.getKitchenNote({ workingOrderId: id });
      if (!current()) return;
      this.waitingNote = { id, snapshot, session, visit, pending: false, returnFocus };
      await this.updateComplete;
      if (!current()) {
        if (this.waitingNote?.visit === visit) this.waitingNote = null;
        return;
      }
      this.shadowRoot!.querySelector<TillOrderKitchenNote>("[data-waiting-note]")?.openEditor();
    } catch (error) {
      if (current()) this.errorKey = counterError(error, "table.error");
    }
  }

  async #saveWaitingKitchenNote(event: CustomEvent<SaveKitchenNoteDetail>): Promise<void> {
    event.stopPropagation();
    const open = this.waitingNote;
    if (
      !open ||
      open.pending ||
      open.session !== this.#operatorSession ||
      event.detail.visit !== open.visit
    )
      return;
    const editor = event.currentTarget as TillOrderKitchenNote;
    const { note } = event.detail;
    const attempt =
      open.attempt?.note === note ? open.attempt : { note, submissionId: crypto.randomUUID() };
    open.attempt = attempt;
    open.pending = true;
    const current = () =>
      this.isConnected && this.waitingNote === open && open.session === this.#operatorSession;
    const snapshot = open.snapshot;
    try {
      await this.api.setKitchenNote(snapshot.scope, {
        note,
        submissionId: attempt.submissionId,
        expectedNoteRevision: snapshot.revision,
        ...("partyId" in snapshot.scope
          ? { expectedPartyRevision: snapshot.ownerRevision }
          : { expectedOrderRevision: snapshot.ownerRevision, partyId: null }),
      });
      if (!current()) return;
      editor.closeEditor();
      this.waitingNote = null;
      void this.#refreshWaiting();
    } catch (error) {
      if (!current()) return;
      const code = (error as { code?: string }).code;
      if (
        ["kitchen_note.out_of_date", "working_order.out_of_date", "party.out_of_date"].includes(
          code ?? "",
        )
      ) {
        editor.closeEditor();
        this.waitingNote = null;
        this.errorKey = "held.changed_elsewhere";
      } else editor.refusal = codeMessage(code ?? "server.internal");
    } finally {
      open.pending = false;
    }
  }

  renderWaitingKitchenNote() {
    const open = this.waitingNote;
    if (!open || open.session !== this.#operatorSession) return nothing;
    const scope = open.snapshot.scope;
    return html`<till-order-kitchen-note
      data-waiting-note
      .hideHeading=${true}
      .scopeKey=${"partyId" in scope ? `party:${scope.partyId}` : `order:${scope.workingOrderId}`}
      .note=${open.snapshot.note}
      .revision=${open.snapshot.revision}
      .visit=${open.visit}
      @save-kitchen-note=${(event: CustomEvent<SaveKitchenNoteDetail>) => void this.#saveWaitingKitchenNote(event)}
      @close-kitchen-note=${() => {
        if (this.waitingNote !== open) return;
        this.waitingNote = null;
        void this.updateComplete.then(() => {
          if (open.session === this.#operatorSession && open.returnFocus?.isConnected)
            open.returnFocus.focus();
        });
      }}
    ></till-order-kitchen-note>`;
  }
}
