import type { AllergyCommand, AllergySendTarget, PartyAllergyRead } from "@waitron/module";
import { html, nothing, type LitElement, type TemplateResult } from "lit";
import type { TillApi } from "../api/client.js";
import type { LateSend } from "../api/drafts-api.js";
import type { TableParty } from "../api/floor-api.js";
import { TILL_LIVE_TYPES, type TillLiveConnection } from "../api/live-connection.js";
import { codeMessage } from "../i18n/codes.js";
import type { SendCheck } from "../widgets/late-send-dialog.js";
import type { LateSendPrompt } from "../widgets/late-send-prompts.js";
import { fill, t } from "../i18n/t.js";
import { NO_LONGER_APPLIES } from "../state/bill-discounts-controller.js";
import type { CounterError } from "../state/counter-error.js";
import {
  DRAFT_REFUSALS,
  TABLE_REQUEST_LIMIT_MS,
  asRefusal,
  limited,
  pause,
  type AnsweredAllergy,
} from "../state/draft-sync.js";
import { APPROVER_REFUSALS, isLateSendManagerRefusal } from "../state/late-send.js";
import { liveRefresh } from "../state/live-gate.js";
import { isVersionRefusal } from "../state/menu-refresh.js";
import { prepareAllergySend, type AllergySendResult } from "../state/party-allergy-flow.js";
import {
  isGroupGone,
  isPartyOutOfDate,
  UNSELLABLE_LINE_REFUSALS,
} from "../state/refusal-errors.js";
import type { PreparedTableAllergy, TableAllergyRead } from "../state/till-app-types.js";
import type { WorkingOrderStore } from "../state/working-order.js";
import { allergyFieldRefusal, dishesKey } from "../till-app-helpers.js";
import type {
  AllergyConfirmDetail,
  AllergyFieldRefusal,
  TillPartyAllergyDialog,
} from "../widgets/party-allergy-dialog.js";

interface TableAllergyDialogState {
  combined?: { prompt: LateSendPrompt; check: SendCheck };
  key: string;
  view: PartyAllergyRead;
  payment?: boolean;
  mode?: "send" | "edit";
  busy: boolean;
  refusal?: string;
  fieldRefusal?: AllergyFieldRefusal;
  command?: { fingerprint: string; value: AllergyCommand };
  review?: () => Promise<PartyAllergyRead>;
  needsReview?: boolean;
  unanswered?: boolean;
  returnFocus?: () => void;
  current: () => boolean;
  resolve: (result: AllergySendResult) => void;
}

interface TableAllergyCallbacks {
  payInsets(): TillPartyAllergyDialog["insets"];
  api(): TillApi;
  operatorSession(): number;
  orderVisit(): number;
  activeTabId(): string | undefined;
  orderParty(): TableParty | null;
  setOrderParty(party: TableParty): void;
  operatorName(): string;
  inShell(): boolean;
  orderScreenShown(): boolean;
  tableOpening(): boolean;
  live(): TillLiveConnection | undefined;
  reportError(error: CounterError): void;
  closeBusyLateSendApproval(): void;
  refreshMetadata(view: PartyAllergyRead, api: TillApi, current: () => boolean): Promise<void>;
  resend<T>(
    write: (signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
    live: () => boolean,
  ): Promise<T>;
}

export class TableAllergy {
  #view: PartyAllergyRead | null = null;
  #dialog: TableAllergyDialogState | null = null;

  constructor(
    private readonly host: LitElement,
    private readonly callbacks: TableAllergyCallbacks,
  ) {}

  get view(): PartyAllergyRead | null {
    return this.#view;
  }

  get editing(): boolean {
    return this.#dialog?.mode === "edit";
  }

  get open(): boolean {
    return this.#dialog !== null;
  }

  readonly #unsent = new WeakMap<WorkingOrderStore, number>();

  /** Whether this draft's order is not going out yet: its save, or the allergy read or question
   * before it, has not finished, or the question is asked again after a refusal. */
  sendPending(store: WorkingOrderStore | null): boolean {
    return store !== null && (this.#unsent.get(store) ?? 0) > 0;
  }

  /** Counts the draft's send as pending until the returned function is first called. */
  holdSend(store: WorkingOrderStore): () => void {
    this.#unsent.set(store, (this.#unsent.get(store) ?? 0) + 1);
    this.host.requestUpdate();
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      this.#unsent.set(store, this.#unsent.get(store)! - 1);
      this.host.requestUpdate();
    };
  }

  private get tableAllergyView(): PartyAllergyRead | null {
    return this.#view;
  }

  private set tableAllergyView(view: PartyAllergyRead | null) {
    if (this.#view === view) return;
    this.#view = view;
    this.host.requestUpdate();
  }

  private get allergyDialog(): TableAllergyDialogState | null {
    return this.#dialog;
  }

  private set allergyDialog(dialog: TableAllergyDialogState | null) {
    if (this.#dialog === dialog) return;
    this.#dialog = dialog;
    this.host.requestUpdate();
  }

  closeStaleDialog(): void {
    if (this.allergyDialog !== null && !this.allergyDialog.current()) this.close();
  }

  #allergyGeneration = 0;
  #allergyRead?: TableAllergyRead;
  readonly #allergyRequests = new Set<AbortController>();

  async request<T>(request: (signal: AbortSignal) => Promise<T>, parent?: AbortSignal): Promise<T> {
    const controller = new AbortController();
    this.#allergyRequests.add(controller);
    const limit = limited(
      TABLE_REQUEST_LIMIT_MS,
      parent === undefined ? controller.signal : AbortSignal.any([parent, controller.signal]),
    );
    try {
      return await Promise.race([
        request(limit.signal),
        pause(limit.signal).then(() => {
          throw new DOMException("Allergy request ended", "AbortError");
        }),
      ]);
    } finally {
      limit.done();
      this.#allergyRequests.delete(controller);
    }
  }

  stop(): void {
    const read = this.#allergyRead;
    this.#allergyRead = undefined;
    clearTimeout(read?.timer);
    read?.live?.stop();
    read?.controller?.abort();
    for (const request of this.#allergyRequests) request.abort();
    this.#allergyRequests.clear();
    this.tableAllergyView = null;
  }

  sync(): void {
    const partyId = this.callbacks.orderParty()?.id;
    if (
      !this.host.isConnected ||
      this.callbacks.operatorName() === "" ||
      !this.callbacks.inShell() ||
      !this.callbacks.orderScreenShown() ||
      this.callbacks.tableOpening() ||
      partyId === undefined
    ) {
      if (this.#allergyRead) this.stop();
      return;
    }
    const previous = this.#allergyRead;
    if (previous?.current()) return;
    this.stop();
    const api = this.callbacks.api();
    const session = this.callbacks.operatorSession();
    const visit = this.callbacks.orderVisit();
    const billId = this.callbacks.activeTabId();
    const read: TableAllergyRead = {
      api,
      partyId,
      session,
      visit,
      billId,
      current: () =>
        this.#allergyRead === read &&
        this.host.isConnected &&
        this.callbacks.operatorName() !== "" &&
        api === this.callbacks.api() &&
        session === this.callbacks.operatorSession() &&
        visit === this.callbacks.orderVisit() &&
        billId === this.callbacks.activeTabId() &&
        this.callbacks.orderParty()?.id === partyId &&
        this.callbacks.inShell() &&
        this.callbacks.orderScreenShown(),
    };
    this.#allergyRead = read;
    read.live = liveRefresh(this.callbacks.live(), {
      types: TILL_LIVE_TYPES.allergy!,
      run: () => void this.refresh(),
    });
    void this.refresh();
  }

  #acceptTableAllergy(view: PartyAllergyRead): void {
    if (
      view.partyId !== this.callbacks.orderParty()?.id ||
      (this.tableAllergyView?.partyId === view.partyId &&
        view.snapshot.revision < this.tableAllergyView.snapshot.revision)
    )
      return;
    this.tableAllergyView = view;
    const open = this.allergyDialog;
    if (open?.mode === "edit" && open.current() && !open.busy)
      this.allergyDialog = { ...open, view };
  }

  async refresh(): Promise<void> {
    const read = this.#allergyRead;
    if (!read?.current() || read.controller) return;
    clearTimeout(read.timer);
    const controller = new AbortController();
    read.controller = controller;
    try {
      const view = await this.request(
        (signal) => read.api.readPartyAllergy(read.partyId, { signal }),
        controller.signal,
      );
      if (read.current()) this.#acceptTableAllergy(view);
    } catch {
      // A passive read leaves the last snapshot and any action refusal intact.
    } finally {
      if (read.controller === controller) read.controller = undefined;
      if (read.current())
        read.timer = setTimeout(() => {
          if (!this.callbacks.live()?.up) void this.refresh();
        }, 15_000);
    }
  }

  async edit(returnFocus?: () => void): Promise<void> {
    const read = this.#allergyRead;
    if (!read?.current() || this.allergyDialog) return;
    const generation = ++this.#allergyGeneration;
    const current = () => read.current() && generation === this.#allergyGeneration;
    try {
      const view = await this.request((signal) =>
        read.api.readPartyAllergy(read.partyId, { signal }),
      );
      if (!current() || view.partyId !== read.partyId) return;
      this.#acceptTableAllergy(view);
      this.allergyDialog = {
        key: crypto.randomUUID(),
        view: this.tableAllergyView!,
        mode: "edit",
        busy: false,
        returnFocus,
        current,
        resolve() {},
        review: async () => {
          const latest = await this.request((signal) =>
            read.api.readPartyAllergy(read.partyId, { signal }),
          );
          await this.callbacks.refreshMetadata(latest, read.api, current);
          return latest;
        },
      };
    } catch {
      if (current()) this.callbacks.reportError("table.error");
    }
  }

  async #saveTableAllergyEditor(
    open: TableAllergyDialogState,
    detail: AllergyConfirmDetail,
  ): Promise<void> {
    if (detail.expectedPartyRevision === null) return;
    const fingerprint = JSON.stringify([detail.expectedPartyRevision, detail.patch]);
    const command: AllergyCommand =
      open.command?.fingerprint === fingerprint
        ? open.command.value
        : {
            submissionId: crypto.randomUUID(),
            expectedPartyRevision: detail.expectedPartyRevision,
            allergy: structuredClone(detail.patch),
          };
    const writing = {
      ...open,
      busy: true,
      refusal: "",
      fieldRefusal: undefined,
      command: { fingerprint, value: command },
    };
    this.allergyDialog = writing;
    try {
      const api = this.callbacks.api();
      const view = await this.request((signal) =>
        api.savePartyAllergy(open.view.partyId, command, { signal }),
      );
      if (!open.current() || this.allergyDialog?.key !== open.key) return;
      await this.host.renderRoot.querySelector("till-party-allergy-dialog")?.closeSaved(open.key);
      if (!open.current() || this.allergyDialog?.key !== open.key) return;
      this.close(open.key);
      open.returnFocus?.();
      this.#acceptTableAllergy(view);
      const party = this.callbacks.orderParty();
      if (party?.id === view.partyId && view.snapshot.revision >= party.revision)
        this.callbacks.setOrderParty({ ...party, revision: view.snapshot.revision });
      void this.refresh();
    } catch (error) {
      if (open.current() && this.allergyDialog?.key === open.key) {
        this.allergyDialog = {
          ...writing,
          busy: false,
          refusal: codeMessage(asRefusal(error)?.refused ?? "table.error"),
          fieldRefusal: allergyFieldRefusal(error),
        };
        if (isPartyOutOfDate(error) || asRefusal(error)?.refused === "allergy.out_of_date")
          await this.#reviewTableAllergy(writing);
      }
    }
  }

  async #confirmTableAllergy(
    open: TableAllergyDialogState,
    detail: AllergyConfirmDetail,
  ): Promise<void> {
    const shown = Math.max(
      (this.callbacks.orderParty()?.id === open.view.partyId
        ? this.callbacks.orderParty()?.revision
        : 0) ?? 0,
      this.tableAllergyView?.partyId === open.view.partyId
        ? this.tableAllergyView.snapshot.revision
        : 0,
      open.view.snapshot.revision,
    );
    if ((detail.expectedPartyRevision !== shown || open.needsReview) && open.review) {
      await this.#reviewTableAllergy(open);
      return;
    }
    if (open.mode === "edit") await this.#saveTableAllergyEditor(open, detail);
    else {
      this.allergyDialog = { ...open, busy: true, refusal: "", fieldRefusal: undefined };
      open.resolve({ kind: "ready", patch: detail.patch });
    }
  }

  async #reviewTableAllergy(open: TableAllergyDialogState): Promise<void> {
    if (!open.review) return;
    this.allergyDialog = { ...open, busy: true, refusal: "", fieldRefusal: undefined };
    try {
      const view = await open.review();
      if (!open.current() || this.allergyDialog?.key !== open.key) return;
      if (
        view.partyId !== open.view.partyId ||
        view.snapshot.revision <
          Math.max(
            open.view.snapshot.revision,
            this.tableAllergyView?.partyId === open.view.partyId
              ? this.tableAllergyView.snapshot.revision
              : 0,
            (this.callbacks.orderParty()?.id === open.view.partyId
              ? this.callbacks.orderParty()?.revision
              : 0) ?? 0,
          )
      )
        throw { code: "party.out_of_date" };
      if (open.combined) {
        open.combined.check.allergy = view;
        delete open.combined.check.patch;
      }
      this.host.renderRoot
        .querySelector<TillPartyAllergyDialog>("till-party-allergy-dialog")
        ?.reviewLatest(open.key, view);
      this.allergyDialog = {
        ...open,
        view,
        busy: false,
        needsReview: false,
        refusal: t("allergy.stale"),
        fieldRefusal: undefined,
      };
      if (open.mode === "edit") this.#acceptTableAllergy(view);
    } catch {
      if (open.current() && this.allergyDialog?.key === open.key)
        this.allergyDialog = {
          ...open,
          busy: false,
          needsReview: true,
          refusal: t("allergy.stale"),
        };
    }
  }

  close(key?: string): void {
    const open = this.allergyDialog;
    if (open === null || (key !== undefined && key !== open.key)) return;
    open.resolve({ kind: "cancelled" });
    this.allergyDialog = null;
  }

  /** `answered` is sent again in place of the question while the party's revision and the dishes are
   * as it was given against; otherwise the question is asked afresh, and a manager's PIN dialog
   * waiting on this rerun closes, so no window stays open under it. */
  async prepare(
    partyId: string,
    target: AllergySendTarget,
    live: () => boolean,
    answered?: AnsweredAllergy,
    marked?: { prompt: LateSendPrompt; count: number },
    payment = false,
  ): Promise<PreparedTableAllergy | null> {
    if (this.allergyDialog !== null) return null;
    const generation = ++this.#allergyGeneration;
    const api = this.callbacks.api();
    const session = this.callbacks.operatorSession();
    const visit = this.callbacks.orderVisit();
    const billId = this.callbacks.activeTabId();
    const current = () =>
      this.host.isConnected &&
      generation === this.#allergyGeneration &&
      live() &&
      api === this.callbacks.api() &&
      session === this.callbacks.operatorSession() &&
      (payment ||
        (visit === this.callbacks.orderVisit() &&
          billId === this.callbacks.activeTabId() &&
          this.callbacks.orderParty()?.id === partyId));
    let preview: PartyAllergyRead | undefined;
    const previewApi = {
      previewPartyAllergy: async (id: string, candidate: AllergySendTarget) => {
        let view = await this.request((signal) =>
          api.previewPartyAllergy(id, candidate, { signal }),
        );
        if (
          !payment &&
          current() &&
          view.partyId === partyId &&
          view.snapshot.revision !== this.callbacks.orderParty()?.revision
        ) {
          await this.callbacks.refreshMetadata(view, api, current);
          if (!current()) return view;
          view = await this.request((signal) => api.previewPartyAllergy(id, candidate, { signal }));
          if (current() && view.snapshot.revision !== this.callbacks.orderParty()?.revision)
            throw { code: "party.out_of_date" };
        }
        preview = view;
        return view;
      },
    };
    const key = crypto.randomUUID();
    const ask = (view: PartyAllergyRead, question: boolean, ready?: AllergySendResult) => {
      this.callbacks.closeBusyLateSendApproval();
      const n = String(marked?.count);
      return new Promise<AllergySendResult>((resolve) => {
        this.allergyDialog = {
          key,
          view,
          payment,
          current,
          busy: false,
          resolve: (result) => resolve(result.kind === "ready" && ready ? ready : result),
          review: () => previewApi.previewPartyAllergy(partyId, target),
          ...(marked && {
            combined: {
              prompt: marked.prompt,
              check: {
                scopeKey: key,
                heading:
                  marked.count === 1
                    ? t("counter_check.one")
                    : fill(t("counter_check.many"), { n }),
                action: fill(t("table.foot_send"), { n }),
                closedCount: marked.prompt.count!,
                ...(question && { allergy: view }),
              },
            },
          }),
        };
      });
    };
    let result = await prepareAllergySend(
      previewApi,
      partyId,
      target,
      { key, isCurrent: current },
      (view) => {
        if (
          answered !== undefined &&
          view.snapshot.revision === answered.revision &&
          dishesKey(view) === answered.dishes
        )
          return Promise.resolve({ kind: "ready", patch: answered.patch });
        return ask(view, true);
      },
    );
    if (marked && preview && result.kind === "ready" && !this.open && current())
      result = await ask(preview, false, result);
    if (payment && result.kind === "unread") throw new Error("Allergy preview failed");
    if (result.kind === "unread") this.callbacks.reportError("table.error");
    return result.kind === "ready" && preview !== undefined
      ? { ...result, revision: preview.snapshot.revision, key, current, api, read: () => preview }
      : null;
  }

  /** `sending` is the draft this write sends, held pending while the question is asked again. */
  async write<T>(
    prepared: PreparedTableAllergy,
    write: (command: AllergyCommand, signal: AbortSignal) => Promise<T>,
    lateSend?: LateSend,
    submissionId: string = crypto.randomUUID(),
    sending?: WorkingOrderStore,
  ): Promise<{ value: T } | null> {
    let command: AllergyCommand = {
      submissionId,
      expectedPartyRevision: prepared.revision,
      ...(prepared.patch === undefined ? {} : { allergy: prepared.patch }),
    };
    while (prepared.current()) {
      try {
        const value = await this.request((signal) =>
          this.callbacks.resend((attempt) => write(command, attempt), signal, prepared.current),
        );
        if (!prepared.current()) return null;
        await this.host.renderRoot
          .querySelector("till-party-allergy-dialog")
          ?.closeSaved(prepared.key);
        this.close(prepared.key);
        void this.refresh();
        return { value };
      } catch (error) {
        if (!prepared.current()) {
          this.close(prepared.key);
          return null;
        }
        const open = this.allergyDialog;
        const refusal = asRefusal(error);
        if (
          open?.key !== prepared.key ||
          isVersionRefusal(error) ||
          isGroupGone(error) ||
          (refusal !== undefined &&
            (DRAFT_REFUSALS.has(refusal.refused) ||
              UNSELLABLE_LINE_REFUSALS.has(refusal.refused) ||
              refusal.refused === "station.no_replacement" ||
              refusal.refused === NO_LONGER_APPLIES ||
              refusal.refused === "menu_period.ended" ||
              refusal.refused === "service_zone.closed" ||
              isLateSendManagerRefusal(error) ||
              (lateSend?.override !== undefined && APPROVER_REFUSALS.has(refusal.refused))))
        ) {
          this.close(prepared.key);
          throw error;
        }
        const asking = sending === undefined ? () => {} : this.holdSend(sending);
        let result: AllergySendResult;
        try {
          if (isPartyOutOfDate(error) || refusal?.refused === "allergy.out_of_date")
            await this.#reviewTableAllergy(open);
          if (!prepared.current() || this.allergyDialog?.key !== prepared.key) return null;
          const retained = this.allergyDialog;
          result = await new Promise<AllergySendResult>((resolve) => {
            this.allergyDialog = {
              ...retained,
              unanswered: refusal === undefined,
              busy: false,
              refusal: retained.refusal || codeMessage(refusal?.refused ?? "table.error"),
              resolve,
              fieldRefusal: allergyFieldRefusal(error),
            };
          });
        } finally {
          asking();
        }
        if (result.kind !== "ready" || !prepared.current()) return null;
        const revision = this.allergyDialog?.view.snapshot.revision ?? prepared.revision;
        command = {
          submissionId:
            revision === command.expectedPartyRevision &&
            JSON.stringify(result.patch) === JSON.stringify(command.allergy)
              ? command.submissionId
              : crypto.randomUUID(),
          expectedPartyRevision: revision,
          ...(result.patch === undefined ? {} : { allergy: result.patch }),
        };
      }
    }
    return null;
  }
  render(): TemplateResult | typeof nothing {
    const open = this.allergyDialog;
    if (open === null) return nothing;
    const order = this.host.renderRoot.querySelector("till-table-order-screen");
    if (open.combined) {
      const { check, prompt } = open.combined;
      if (order) check.insets = order.orderSheetInsets;
      return html`<till-late-send-dialog
        .check=${check}
        .busy=${open.busy}
        .unanswered=${open.unanswered ?? false}
        .fieldRefusal=${open.fieldRefusal ?? null}
        .refusal=${open.refusal ?? ""}
        .dishes=${prompt.dishes}
        @wt-late-send-cancelled=${() => this.close(open.key)}
        @wt-late-send-removed=${() => {
          if (!open.current() || this.allergyDialog !== open || open.busy || open.unanswered)
            return;
          prompt.remove();
          this.close(open.key);
        }}
        @wt-late-send-agreed=${() => {
          if (!open.current() || this.allergyDialog !== open || open.busy) return;
          if (!check.allergy) {
            this.allergyDialog = null;
            open.resolve({ kind: "ready" });
            return;
          }
          void this.#confirmTableAllergy(open, {
            scopeKey: open.key,
            expectedPartyRevision: open.view.snapshot.revision,
            patch: check.patch!,
          });
        }}
      ></till-late-send-dialog>`;
    }
    return html`<till-party-allergy-dialog
      .view=${open.view}
      .payment=${!!open.payment}
      .insets=${open.payment ? this.callbacks.payInsets() : undefined}
      .mode=${open.mode ?? "send"}
      .backLabel=${order?.tableHeading ?? ""}
      .scopeKey=${open.key}
      .busy=${open.busy}
      .refusal=${open.refusal ?? ""}
      .fieldRefusal=${open.fieldRefusal ?? null}
      .draftParent=${order ?? this.host}
      @allergy-confirm=${(event: CustomEvent<AllergyConfirmDetail>) => {
        event.stopPropagation();
        if (
          this.allergyDialog !== open ||
          event.detail.scopeKey !== open.key ||
          !open.current() ||
          open.busy
        )
          return;
        void this.#confirmTableAllergy(open, event.detail);
      }}
      @allergy-cancel=${(event: Event) => {
        event.stopPropagation();
        if (this.allergyDialog === open) {
          this.close();
          open.returnFocus?.();
        }
      }}
    ></till-party-allergy-dialog>`;
  }
}
