import type { TillApi } from "../api/client.js";
import type { HeldOrder } from "../api/orders-api.js";
import { codeMessage } from "../i18n/codes.js";
import type { CounterError } from "../state/counter-error.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import type { SaveKitchenNoteDetail, TillOrderKitchenNote } from "../widgets/order-kitchen-note.js";

interface CounterKitchenNoteCallbacks {
  api(): TillApi;
  store(): WorkingOrderStore;
  operatorSession(): number;
  loadHeldOrder(id: string, left: () => boolean): Promise<boolean | undefined>;
  commitBasket(): void;
  setSavedCounterFlow(mode: HeldOrder["serviceMode"]): void;
  reportError(error: CounterError): void;
}

export class CounterKitchenNote {
  #counterKitchenNoteAttempt?: {
    generation: number;
    session: number;
    key: string;
    note: string | null;
    revision: number;
    ownerRevision: number;
    submissionId: string;
  };

  #counterKitchenNoteSave?: {
    generation: number;
    session: number;
    pending: boolean;
    result: Promise<boolean>;
  };

  constructor(
    private readonly host: Pick<HTMLElement, "isConnected">,
    private readonly callbacks: CounterKitchenNoteCallbacks,
  ) {}

  get #store(): WorkingOrderStore {
    return this.callbacks.store();
  }

  close(scopeKey: string, visit: number): void {
    if (scopeKey === this.#store.kitchenNoteScopeKey && visit === this.#store.loadGeneration)
      this.#counterKitchenNoteSave = undefined;
  }

  start(detail: SaveKitchenNoteDetail, editor?: TillOrderKitchenNote): Promise<boolean> {
    const generation = this.#store.loadGeneration;
    const session = this.callbacks.operatorSession();
    const previous = this.#counterKitchenNoteSave;
    if (previous?.generation === generation && previous.session === session && previous.pending)
      return previous.result;
    const write = {
      generation,
      session,
      pending: true,
      result: this.#save(detail, editor),
    };
    this.#counterKitchenNoteSave = write;
    void write.result.then(() => {
      write.pending = false;
    });
    return write.result;
  }

  async #save(detail: SaveKitchenNoteDetail, editor?: TillOrderKitchenNote): Promise<boolean> {
    const store = this.#store;
    if (
      !store.persisted ||
      detail.scopeKey !== store.kitchenNoteScopeKey ||
      detail.visit !== store.loadGeneration ||
      store.sending ||
      store.editsLocked
    )
      return false;
    if (editor?.busy) return false;
    const generation = store.loadGeneration;
    const session = this.callbacks.operatorSession();
    const current = () =>
      this.host.isConnected &&
      session === this.callbacks.operatorSession() &&
      generation === store.loadGeneration &&
      detail.scopeKey === store.kitchenNoteScopeKey;
    const prior = this.#counterKitchenNoteAttempt;
    const attempt =
      prior?.generation === generation &&
      prior.session === session &&
      prior.key === detail.scopeKey &&
      prior.note === detail.note &&
      prior.revision === detail.revision
        ? prior
        : {
            generation,
            session,
            key: detail.scopeKey,
            note: detail.note,
            revision: detail.revision,
            ownerRevision: detail.scopeKey.startsWith("party:")
              ? store.kitchenNoteOwnerRevision
              : store.revision,
            submissionId: crypto.randomUUID(),
          };
    this.#counterKitchenNoteAttempt = attempt;
    const party = detail.scopeKey.startsWith("party:");
    const scope = party ? { partyId: detail.scopeKey.slice(6) } : { workingOrderId: store.id };
    if (editor) {
      editor.refusal = "";
    }
    try {
      const saved = await this.callbacks.api().setKitchenNote(scope, {
        submissionId: attempt.submissionId,
        expectedNoteRevision: detail.revision,
        note: detail.note,
        ...(party
          ? { expectedPartyRevision: attempt.ownerRevision }
          : { expectedOrderRevision: attempt.ownerRevision, partyId: null }),
      });
      if (!current()) return false;
      store.acceptKitchenNote(saved);
      this.#counterKitchenNoteAttempt = undefined;
      if (!store.dirty) this.callbacks.commitBasket();
      return true;
    } catch (error) {
      if (!current()) return false;
      const code = (error as { code?: string }).code;
      if (
        ["kitchen_note.out_of_date", "working_order.out_of_date", "party.out_of_date"].includes(
          code ?? "",
        )
      ) {
        try {
          const latest = await this.callbacks.api().getKitchenNote(scope);
          if (!current()) return false;
          if ("workingOrderId" in latest.scope && latest.ownerRevision !== store.revision) {
            if ((await this.callbacks.loadHeldOrder(store.id, () => !current())) === undefined)
              return false;
            this.callbacks.commitBasket();
          } else store.acceptKitchenNote(latest);
          editor?.closeEditor();
          this.callbacks.reportError("held.changed_elsewhere");
          this.#counterKitchenNoteAttempt = undefined;
        } catch {
          if (current() && editor) editor.refusal = codeMessage(code!);
        }
      } else if (editor) editor.refusal = codeMessage(code ?? "server.internal");
      return false;
    }
  }

  async flush(): Promise<boolean> {
    const noteSave = this.#counterKitchenNoteSave;
    const generation = this.#store.loadGeneration;
    const noteSession = this.callbacks.operatorSession();
    if (noteSave?.generation === generation && noteSave.session === noteSession) {
      if (
        !(await noteSave.result) ||
        generation !== this.#store.loadGeneration ||
        noteSession !== this.callbacks.operatorSession()
      )
        return false;
    }
    if (this.#store.persisted && this.#store.kitchenNoteDirty) {
      if (
        !(await this.start({
          scopeKey: this.#store.kitchenNoteScopeKey,
          revision: this.#store.kitchenNoteRevision,
          visit: generation,
          note: this.#store.kitchenNote,
        }))
      )
        return false;
      if (
        generation !== this.#store.loadGeneration ||
        noteSession !== this.callbacks.operatorSession()
      )
        return false;
    }
    return true;
  }

  async adoptCreated(
    id: string,
    generation: number,
    session: number,
    source: "park" | "reader" | "reader-unconfirmed",
  ): Promise<boolean> {
    const confirmed = source !== "reader-unconfirmed";
    const current = () =>
      this.host.isConnected &&
      session === this.callbacks.operatorSession() &&
      generation === this.#store.loadGeneration &&
      id === this.#store.id;
    if (!current()) return false;
    if (confirmed) this.#store.markPersisted();
    try {
      let order: HeldOrder | undefined;
      if (source !== "park") {
        try {
          order = await this.callbacks.api().retrieveWorkingOrder(id);
        } catch {
          // The note read can still establish that the card attempt created an order.
        }
        if (!current()) return false;
        if (order !== undefined) this.callbacks.setSavedCounterFlow(order.serviceMode);
      }
      const note =
        order?.kitchenNote ?? (await this.callbacks.api().getKitchenNote({ workingOrderId: id }));
      if (!current()) return false;
      if (note.ownerRevision !== this.#store.revision) {
        const read = await this.callbacks.loadHeldOrder(id, () => !current());
        if (read !== undefined) {
          this.callbacks.commitBasket();
          this.callbacks.reportError(read ? "held.changed_elsewhere" : "held.reread_failed");
        }
        return false;
      }
      this.#store.markPersisted();
      this.#store.acceptKitchenNote(note);
      return true;
    } catch {
      if (confirmed && current()) this.callbacks.reportError("table.reread_failed");
      return false;
    }
  }
}
