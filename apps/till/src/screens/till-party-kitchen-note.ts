import type { TillApi } from "../api/client.js";
import type { TableParty } from "../api/floor-api.js";
import { codeMessage } from "../i18n/codes.js";
import type { CounterError } from "../state/counter-error.js";
import type { SaveKitchenNoteDetail, TillOrderKitchenNote } from "../widgets/order-kitchen-note.js";

interface PartyKitchenNoteCallbacks {
  api(): TillApi;
  orderParty(): TableParty | null;
  setOrderParty(party: TableParty): void;
  orderVisit(): number;
  operatorSession(): number;
  reportError(error: CounterError): void;
}

export class PartyKitchenNote {
  constructor(
    private readonly host: Pick<HTMLElement, "isConnected">,
    private readonly callbacks: PartyKitchenNoteCallbacks,
  ) {}

  private get orderParty(): TableParty | null {
    return this.callbacks.orderParty();
  }

  private set orderParty(party: TableParty) {
    this.callbacks.setOrderParty(party);
  }

  close(): void {
    if (this.#partyKitchenNoteSave?.visit === this.callbacks.orderVisit())
      this.#partyKitchenNoteSave = undefined;
  }

  #partyKitchenNoteSave?: {
    partyId: string;
    visit: number;
    session: number;
    pending: boolean;
    result: Promise<boolean>;
  };
  #partyKitchenNoteAttempt?: {
    partyId: string;
    visit: number;
    session: number;
    revision: number;
    note: string | null;
    ownerRevision: number;
    submissionId: string;
  };

  start(detail: SaveKitchenNoteDetail, editor?: TillOrderKitchenNote): Promise<boolean> {
    const partyId = this.orderParty?.id;
    if (
      !partyId ||
      detail.scopeKey !== `party:${partyId}` ||
      (editor && detail.visit !== editor.visit)
    )
      return Promise.resolve(false);
    const visit = this.callbacks.orderVisit();
    const session = this.callbacks.operatorSession();
    const prior = this.#partyKitchenNoteSave;
    if (
      prior?.partyId === partyId &&
      prior.visit === visit &&
      prior.session === session &&
      prior.pending
    )
      return prior.result;
    const write = {
      partyId,
      visit,
      session,
      pending: true,
      result: this.#save(detail, editor),
    };
    this.#partyKitchenNoteSave = write;
    void write.result.then(() => {
      write.pending = false;
    });
    return write.result;
  }

  async #save(detail: SaveKitchenNoteDetail, editor?: TillOrderKitchenNote): Promise<boolean> {
    const party = this.orderParty;
    if (!party) return false;
    const visit = this.callbacks.orderVisit();
    const session = this.callbacks.operatorSession();
    const current = () =>
      this.host.isConnected &&
      session === this.callbacks.operatorSession() &&
      visit === this.callbacks.orderVisit() &&
      this.orderParty?.id === party.id;
    const prior = this.#partyKitchenNoteAttempt;
    const attempt =
      prior?.partyId === party.id &&
      prior.visit === visit &&
      prior.session === session &&
      prior.revision === detail.revision &&
      prior.note === detail.note
        ? prior
        : {
            partyId: party.id,
            visit,
            session,
            revision: detail.revision,
            note: detail.note,
            ownerRevision: Math.max(party.revision, party.kitchenNote.ownerRevision),
            submissionId: crypto.randomUUID(),
          };
    this.#partyKitchenNoteAttempt = attempt;
    if (editor) editor.refusal = "";
    try {
      const snapshot = await this.callbacks.api().setKitchenNote(
        { partyId: party.id },
        {
          submissionId: attempt.submissionId,
          expectedPartyRevision: attempt.ownerRevision,
          expectedNoteRevision: detail.revision,
          note: detail.note,
        },
      );
      if (!current()) return false;
      if (this.orderParty!.kitchenNote.revision <= snapshot.revision)
        this.orderParty = {
          ...this.orderParty!,
          revision: Math.max(snapshot.ownerRevision, this.orderParty!.revision),
          kitchenNote: snapshot,
        };
      this.#partyKitchenNoteAttempt = undefined;
      editor?.closeEditor();
      return true;
    } catch (error) {
      if (!current()) return false;
      const code = (error as { code?: string }).code;
      if (["kitchen_note.out_of_date", "party.out_of_date"].includes(code ?? "")) {
        try {
          const snapshot = await this.callbacks.api().getKitchenNote({ partyId: party.id });
          if (!current()) return false;
          this.orderParty = {
            ...this.orderParty!,
            revision: Math.max(snapshot.ownerRevision, this.orderParty!.revision),
            kitchenNote: snapshot,
          };
          this.#partyKitchenNoteAttempt = undefined;
          editor?.closeEditor();
          this.callbacks.reportError("held.changed_elsewhere");
        } catch {
          if (current() && editor) editor.refusal = codeMessage(code!);
        }
      } else if (editor) editor.refusal = codeMessage(code ?? "server.internal");
      return false;
    }
  }

  async flush(): Promise<boolean> {
    const write = this.#partyKitchenNoteSave;
    if (
      !write ||
      write.partyId !== this.orderParty?.id ||
      write.visit !== this.callbacks.orderVisit() ||
      write.session !== this.callbacks.operatorSession()
    )
      return true;
    const saved = await write.result;
    return (
      saved &&
      write.partyId === this.orderParty?.id &&
      write.visit === this.callbacks.orderVisit() &&
      write.session === this.callbacks.operatorSession()
    );
  }
}
