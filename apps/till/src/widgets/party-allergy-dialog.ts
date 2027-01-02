import { GuestAllergenGrid } from "@waitron/ui/src/guest-allergen-grid.js";
import { guestAllergyQuestion } from "@waitron/ui/src/guest-allergy-question.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ref } from "lit/directives/ref.js";
import { live } from "lit/directives/live.js";
import { styleMap } from "lit/directives/style-map.js";
import {
  EMPTY_REQUIRED,
  allergenGridStyles,
  baseStyles,
  draftScopeFor,
  fieldStyles,
  focusFirstInvalid,
  saveActionState,
  submitOnEnter,
  togglePillStyles,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import type {
  AllergyDish,
  AllergyGuestInput,
  AllergyLineRef,
  AllergyMoveRead,
  AllergyPatch,
  PartyAllergyRead,
} from "@waitron/module";
import { allergyGuestName, canonicalAllergens, allergenKinds, type Kind } from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import { type WtStepSheetDismissReason } from "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-step-sheet.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-textarea.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import { dangerIcon } from "@waitron/ui/src/danger-panel.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { dishAllergyClash } from "../state/party-allergy.js";
import { trackDialog } from "./track-dialog.js";
import {
  OrderColumnPlace,
  orderSheetPlacement,
  type OrderSheetInsets,
} from "../screens/table-action-panel-placement.js";
import {
  allergenList,
  allergyAlert,
  allergyDishChoice,
  allergyStepStyles,
} from "./party-allergy-steps.js";

export interface AllergyConfirmDetail {
  scopeKey: string;
  expectedPartyRevision: number | null;
  patch: AllergyPatch;
}
export interface AllergyFieldRefusal {
  guestIndex: number;
  field: "who" | "allergens" | "note";
  message: string;
}
interface Draft {
  answer: "none" | "allergies" | null;
  guests: AllergyGuestInput[];
  ticks: Record<string, number | null>;
}
const lineKey = (line: AllergyLineRef): string =>
  line.kind === "submitted"
    ? `submitted:${line.groupIndex}:${line.lineIndex}`
    : `${line.kind}:${line.id}`;
const printable = (value: string): string =>
  // eslint-disable-next-line no-control-regex -- kitchen fields use the seat's printable spelling
  value.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim();
function normalizedGuest(g: AllergyGuestInput): AllergyGuestInput {
  return {
    ...(g.id === undefined ? {} : { id: g.id }),
    who: printable(g.who),
    allergens: canonicalAllergens([g.allergens]),
    note: printable(g.note ?? "") || null,
  };
}
function normalized(draft: Draft): Draft {
  return {
    answer: draft.answer,
    guests: draft.guests.map(normalizedGuest),
    ticks: Object.fromEntries(Object.entries(draft.ticks).sort(([a], [b]) => a.localeCompare(b))),
  };
}
const equal = (a: Draft, b: Draft): boolean =>
  JSON.stringify(normalized(a)) === JSON.stringify(normalized(b));
const clone = (draft: Draft): Draft => JSON.parse(JSON.stringify(draft)) as Draft;

@customElement("till-party-allergy-dialog")
export class TillPartyAllergyDialog extends LitElement {
  readonly #allergens = new GuestAllergenGrid(this, currentLocale);
  // Growing the buttons after flex has broken the line leaves the wrap decision unchanged.
  readonly #alertSize = new ResizeObserver(([entry]) => {
    const bar = entry!.target;
    const [back, proceed] = bar.children;
    bar.toggleAttribute(
      "data-stacked",
      !!back &&
        !!proceed &&
        back.getBoundingClientRect().top !== proceed.getBoundingClientRect().top,
    );
  });
  readonly #watchAlert = (bar?: Element) => {
    this.#alertSize.disconnect();
    if (bar) this.#alertSize.observe(bar);
  };
  readonly #place = new OrderColumnPlace(this);
  static override styles = [
    emptyReadMessageStyles,
    baseStyles,
    fieldStyles,
    togglePillStyles,
    allergenGridStyles,
    allergyStepStyles,
  ];
  @property({ attribute: false }) view!:
    AllergyMoveRead | Pick<AllergyMoveRead, "partyId" | "snapshot" | "dishes">;
  @property({ attribute: false }) staged?: AllergyPatch;
  @property({ type: Boolean }) payment = false;
  @property() mode: "send" | "edit" | "check" = "send";
  @property({ attribute: false }) checkHeading?: string;
  @property({ attribute: false }) insets?: OrderSheetInsets;
  @property() backLabel = "";
  @property() scopeKey = "";
  @property({ attribute: false }) draftParent?: object;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) retryOnly = false;
  @property() refusal = "";
  @property({ attribute: false }) fieldRefusal: AllergyFieldRefusal | null = null;
  @state() private draft: Draft = { answer: null, guests: [], ticks: {} };
  @state() private page: "question" | "guests" | "ticks" | "editor" | "alert" = "question";
  @state() private active = true;
  @state() private attempted = false;
  @state() private editingGuest: number | null = null;
  @state() private dishGuest = 0;
  @state() private confirmation:
    { kind: "delete"; index: number; opener: HTMLElement } | { kind: "none" } | null = null;
  #opening?: { key: string; partyId: string | null; revision: number | null };
  #baseline!: Draft;
  #submitted?: Draft;
  #handledFieldRefusal?: AllergyFieldRefusal;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (this.busy || this.retryOnly || this.confirmation) return false;
    if (!this.#leave) return true;
    const key = this.#opening?.key;
    return (
      (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded" &&
      this.active &&
      this.isConnected &&
      key === this.#opening?.key
    );
  };
  override willUpdate(changed: PropertyValues<this>): void {
    if (!this.view) return;
    if (this.checkHeading !== undefined) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#opening = undefined;
      this.active = true;
      return;
    }
    if (
      !this.#opening ||
      this.#opening.key !== this.scopeKey ||
      this.#opening.partyId !== this.view.partyId
    )
      this.#open();
    else if (changed.has("view") && !this.#scope?.isDirty() && !this.busy && !this.#submitted)
      this.#load();
    if (
      changed.has("fieldRefusal") &&
      this.fieldRefusal &&
      this.draft.guests[this.fieldRefusal.guestIndex]
    ) {
      // A parent render may repeat a refusal object after its field was corrected.
      if (this.fieldRefusal === this.#handledFieldRefusal) this.fieldRefusal = null;
      else {
        this.#handledFieldRefusal = this.fieldRefusal;
        this.editingGuest = this.fieldRefusal.guestIndex;
        this.page = "guests";
      }
    }
  }
  #load(): void {
    const snapshot = this.view.snapshot;
    this.draft = {
      answer: snapshot?.answer ?? null,
      guests:
        snapshot?.guests.map(({ id, who, allergens, note }) => ({
          id,
          who,
          allergens: JSON.parse(JSON.stringify(allergens)),
          note,
        })) ?? [],
      ticks: {},
    };
    for (const tick of snapshot?.ticks ?? []) {
      const index = snapshot!.guests.findIndex((g) => g.id === tick.guestId);
      this.draft.ticks[
        `${tick.draftLineId === null ? "working" : "draft"}:${tick.draftLineId ?? tick.workingLineId}`
      ] = index;
    }
    this.#opening!.revision = snapshot?.revision ?? null;
    this.#baseline = clone(this.draft);
    this.#scope?.commit(this.#baseline);
    this.dishGuest = 0;
    this.page =
      this.mode === "edit" ? "editor" : this.draft.answer === "allergies" ? "ticks" : "question";
  }
  #open(): void {
    this.#scope?.dispose();
    this.#opening = { key: this.scopeKey, partyId: this.view.partyId, revision: null };
    this.#submitted = undefined;
    this.#handledFieldRefusal = undefined;
    this.active = true;
    this.attempted = false;
    this.confirmation = null;
    this.editingGuest = null;
    this.#load();
    if (this.mode === "check" && this.page === "question") {
      if (this.staged?.party?.answer === "allergies") {
        this.draft = clone({
          ...this.staged.party,
          ticks: Object.fromEntries(
            this.staged.ticks.map(({ line, guestIndex }) => [lineKey(line), guestIndex]),
          ),
        });
        this.page = "ticks";
      } else {
        this.#add();
        this.page = "guests";
      }
    }
    const { scope, coordinator } = draftScopeFor<Draft>(this, {
      id: this,
      parent: this.draftParent,
      current: () => this.draft,
      snapshot: clone,
      equal,
      restore: (value) => {
        this.draft = value;
      },
    });
    this.#scope = scope;
    this.#leave = coordinator;
    scope.commit(this.mode === "check" ? this.draft : this.#baseline);
  }
  override disconnectedCallback(): void {
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#submitted = undefined;
    this.#opening = undefined;
    this.active = false;
    this.draft = { answer: null, guests: [], ticks: {} };
    super.disconnectedCallback();
  }
  override async firstUpdated(): Promise<void> {
    const dialog = this.shadowRoot!.querySelector("wt-step-sheet");
    await dialog?.updateComplete;
    await this.#focusPage(true);
  }
  override updated(changed: PropertyValues): void {
    if (this.checkHeading !== undefined) return;
    if (
      changed.has("checkHeading") ||
      changed.has("page") ||
      changed.has("editingGuest") ||
      changed.has("dishGuest")
    )
      void this.#focusPage(changed.has("scopeKey"));
    if (changed.has("fieldRefusal") && this.fieldRefusal) void focusFirstInvalid(this.shadowRoot!);
  }
  async #focusPage(opening: boolean): Promise<void> {
    const key = this.#opening?.key;
    const page = this.page;
    const index = this.editingGuest;
    const target = this.shadowRoot!.querySelector<HTMLElement>(
      page === "ticks"
        ? "[data-tick]:not([disabled]), [data-primary]"
        : page === "question"
          ? "[data-none]"
          : index !== null
            ? `[data-guest="${index}"] wt-input`
            : (page === "editor" && opening) || page === "alert"
              ? ".content"
              : "wt-input, [data-edit], [data-none]",
    );
    if (target && "updateComplete" in target) await target.updateComplete;
    if (
      this.isConnected &&
      this.active &&
      key === this.#opening?.key &&
      page === this.page &&
      index === this.editingGuest &&
      target?.isConnected
    )
      target.focus();
  }
  commitConfirmed(scopeKey: string): void {
    if (!this.isConnected || !this.active || scopeKey !== this.#opening?.key || !this.#submitted)
      return;
    this.#baseline = clone(this.#submitted);
    this.#scope?.commit(this.#submitted);
    this.#submitted = undefined;
  }
  async closeSaved(scopeKey: string): Promise<void> {
    if (!this.active || scopeKey !== this.#opening?.key) return;
    this.commitConfirmed(scopeKey);
    await this.#close(false);
  }
  reviewLatest(scopeKey: string, view: PartyAllergyRead | AllergyMoveRead): void {
    if (!this.active || scopeKey !== this.#opening?.key || view.partyId !== this.view.partyId)
      return;
    const local = clone(this.draft);
    const baseline = clone(this.#baseline);
    const previousPage = this.page;
    const previousDishGuest = this.dishGuest;
    this.view = view;
    this.#submitted = undefined;
    this.#load();
    const remote = clone(this.draft);
    const guestKey = (guest: AllergyGuestInput, index: number) => guest.id ?? `new:${index}`;
    const editingKey =
      this.editingGuest === null || local.guests[this.editingGuest] === undefined
        ? null
        : guestKey(local.guests[this.editingGuest]!, this.editingGuest);
    const guests: AllergyGuestInput[] = [];
    const keys: string[] = [];
    for (const guest of remote.guests) {
      const old = baseline.guests.find((g) => g.id === guest.id);
      const changed = local.guests.find((g) => g.id === guest.id);
      if (old && !changed) continue;
      const merged = { ...guest };
      if (old && changed) {
        const localValue = normalizedGuest(changed);
        const oldValue = normalizedGuest(old);
        if (localValue.who !== oldValue.who) merged.who = changed.who;
        if (localValue.note !== oldValue.note) merged.note = changed.note;
        if (JSON.stringify(localValue.allergens) !== JSON.stringify(oldValue.allergens))
          merged.allergens = changed.allergens;
      }
      guests.push(merged);
      keys.push(guest.id!);
    }
    local.guests.forEach((guest, index) => {
      if (guest.id && remote.guests.some((g) => g.id === guest.id)) return;
      const old = baseline.guests.find((g) => g.id !== undefined && g.id === guest.id);
      if (old && JSON.stringify(normalizedGuest(guest)) === JSON.stringify(normalizedGuest(old)))
        return;
      guests.push({ who: guest.who, allergens: guest.allergens, note: guest.note });
      keys.push(guestKey(guest, index));
    });
    const assignment = (draft: Draft, key: string): string | null => {
      const index = draft.ticks[key];
      const guest = index === null || index === undefined ? undefined : draft.guests[index];
      return guest === undefined ? null : guestKey(guest, index!);
    };
    const ticks: Draft["ticks"] = {};
    for (const dish of view.dishes) {
      const key = lineKey(dish.line);
      const before = assignment(baseline, key);
      const edited = assignment(local, key);
      const chosen = before === edited ? assignment(remote, key) : edited;
      const index = chosen === null ? -1 : keys.indexOf(chosen);
      ticks[key] = index < 0 ? null : index;
    }
    const answer = local.answer === baseline.answer ? remote.answer : local.answer;
    this.draft = {
      answer,
      guests: answer === "none" ? [] : guests,
      ticks:
        answer === "none"
          ? Object.fromEntries(Object.keys(ticks).map((key) => [key, null]))
          : ticks,
    };
    this.page = previousPage === "alert" ? "ticks" : previousPage;
    const editingIndex = editingKey === null ? -1 : keys.indexOf(editingKey);
    this.editingGuest = editingIndex < 0 ? null : editingIndex;
    const dishGuest = local.guests[previousDishGuest];
    const dishIndex = dishGuest ? keys.indexOf(guestKey(dishGuest, previousDishGuest)) : -1;
    this.dishGuest = Math.max(0, dishIndex);
    if (this.page === "guests" && this.editingGuest === null)
      this.page = this.mode === "edit" ? "editor" : guests.length ? "ticks" : "question";
    this.busy = false;
    this.refusal = t("allergy.stale");
    this.#scope?.changed();
  }
  #change(change: (draft: Draft) => void): void {
    if (!this.isConnected || !this.active || this.busy || this.retryOnly || this.confirmation)
      return;
    const next = clone(this.draft);
    change(next);
    this.draft = next;
    this.#scope?.changed();
  }
  #field(index: number, field: AllergyFieldRefusal["field"], value: string): void {
    this.#change((d) => {
      if (field === "who") d.guests[index]!.who = value;
      else if (field === "note") d.guests[index]!.note = value;
    });
    if (this.fieldRefusal?.guestIndex === index && this.fieldRefusal.field === field)
      this.fieldRefusal = null;
  }
  #toggleCode(index: number, code: string, checked: boolean): void {
    this.#change((d) => {
      if (checked)
        d.guests[index]!.allergens[code] = allergenKinds(code).length ? { kinds: [] } : {};
      else delete d.guests[index]!.allergens[code];
    });
    if (this.fieldRefusal?.guestIndex === index && this.fieldRefusal.field === "allergens")
      this.fieldRefusal = null;
  }
  #toggleKind(index: number, code: string, kind: Kind, checked: boolean): void {
    this.#change((d) => {
      const kinds = d.guests[index]!.allergens[code]!.kinds!;
      d.guests[index]!.allergens[code] = {
        kinds: checked ? [...kinds, kind] : kinds.filter((k) => k !== kind),
      };
    });
    if (this.fieldRefusal?.guestIndex === index && this.fieldRefusal.field === "allergens")
      this.fieldRefusal = null;
  }
  #errors(index: number): Record<AllergyFieldRefusal["field"], string> {
    const guest = this.draft.guests[index]!;
    const who = printable(guest.who);
    const allergens = guest.allergens;
    const missingKind = Object.entries(allergens).some(
      ([code, v]) => allergenKinds(code).length > 0 && !v.kinds?.length,
    );
    return {
      who: !who ? EMPTY_REQUIRED : who.length > 40 ? t("table.name_too_long") : "",
      allergens: missingKind || !Object.keys(allergens).length ? EMPTY_REQUIRED : "",
      note: printable(guest.note ?? "").length > 2000 ? t("allergy.note_invalid") : "",
    };
  }
  #invalid(): boolean {
    return this.draft.guests.some((_, i) => Object.values(this.#errors(i)).some(Boolean));
  }
  #error(index: number, field: AllergyFieldRefusal["field"]): string {
    return (
      (this.attempted ? this.#errors(index)[field] : "") ||
      (this.fieldRefusal?.guestIndex === index && this.fieldRefusal.field === field
        ? this.fieldRefusal.message
        : "")
    );
  }
  #add(): void {
    this.#change((d) => {
      d.answer = "allergies";
      d.guests.push({ who: "", allergens: {}, note: null });
    });
    this.editingGuest = this.draft.guests.length - 1;
  }
  #none(): void {
    if (this.busy || this.confirmation) return;
    if (this.retryOnly) {
      void this.#submit();
      return;
    }
    if (Object.values(this.draft.ticks).some((v) => v !== null)) {
      this.confirmation = { kind: "none" };
      return;
    }
    this.#setNone();
  }
  #setNone(): void {
    this.#change((d) => {
      d.answer = "none";
      d.guests = [];
      for (const k of Object.keys(d.ticks)) d.ticks[k] = null;
    });
    if (this.mode !== "edit") void this.#submit();
  }
  #delete(index: number, opener: HTMLElement): void {
    if (this.busy || this.retryOnly || this.confirmation) return;
    this.confirmation = { kind: "delete", index, opener };
  }
  #remove(index: number): void {
    this.#change((d) => {
      d.guests.splice(index, 1);
      for (const [k, v] of Object.entries(d.ticks))
        d.ticks[k] = v === index ? null : v !== null && v > index ? v - 1 : v;
    });
    this.editingGuest =
      this.mode === "edit" || !this.draft.guests.length
        ? null
        : Math.min(index, this.draft.guests.length - 1);
    this.fieldRefusal = null;
  }
  #confirm(): void {
    if (this.busy) return;
    const action = this.confirmation;
    this.confirmation = null;
    if (action?.kind === "delete") this.#remove(action.index);
    else if (action) this.#setNone();
  }
  #deleteQuestion(index: number, opener: HTMLElement) {
    const name = allergyGuestName(this.draft.guests[index]?.who?.trim() ?? "", currentLocale());
    const staged =
      this.mode === "check" || this.payment
        ? ""
        : t(this.mode === "edit" ? "allergy.delete_on_save" : "allergy.delete_on_send");
    const assigned = Object.values(this.draft.ticks).includes(index);
    return html`<wt-delete-dialog
      ${trackDialog()}
      .open=${true}
      .opener=${opener}
      .confirmDisabled=${this.busy}
      .impact=${{ target: { id: String(index), name }, ends: [], removes: [], refusals: [] }}
      .copy=${{
        heading:
          name === "" ? t("allergy.delete_title") : fill(t("allergy.delete_named"), { name }),
        summary: () => ({
          sentence: t(assigned ? "allergy.delete_message" : "allergy.delete_no_assignments"),
          ends: [],
          note: staged,
        }),
        ends: "",
        refusals: "",
        cancel: t("action.cancel"),
        confirm: t("allergy.delete"),
        retry: "",
        loading: "",
        refusal: () => "",
      }}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) this.confirmation = null;
      }}
      @wt-delete-confirm=${() => this.#confirm()}
    ></wt-delete-dialog>`;
  }
  #dishes(): AllergyDish[] {
    return this.view.dishes.filter((d) => this.mode === "edit" || !d.offeredBefore);
  }
  get #continuesToDishes(): boolean {
    return this.page === "guests" && this.draft.guests.length > 0 && this.#dishes().length > 0;
  }
  #clashes() {
    return this.#dishes().flatMap((dish) => {
      const owner = this.draft.guests[this.draft.ticks[lineKey(dish.line)] ?? -1];
      return dishAllergyClash(dish, this.draft.guests, owner);
    });
  }
  #patch(): AllergyPatch {
    const draft = normalized(this.draft);
    const baseline = normalized(this.#baseline);
    const accepted = new Map(
      this.page === "alert"
        ? this.#clashes()
            .filter((c) => c.owner)
            .map((c) => [lineKey(c.dish.line), c.matches[0]!.overlap])
        : [],
    );
    const partyChanged =
      draft.answer !== baseline.answer ||
      JSON.stringify(draft.guests) !== JSON.stringify(baseline.guests);
    return {
      ...(partyChanged && draft.answer !== null
        ? { party: { answer: draft.answer, guests: draft.guests } }
        : {}),
      ticks: this.#dishes().flatMap(({ line }) => {
        const key = lineKey(line);
        const guestIndex = draft.ticks[key] ?? null;
        const acceptedClashes = accepted.get(key);
        if (!acceptedClashes && guestIndex === (baseline.ticks[key] ?? null)) return [];
        return [{ line, guestIndex, ...(acceptedClashes && { acceptedClashes }) }];
      }),
    };
  }
  async #submit(): Promise<void> {
    if (
      !this.active ||
      !this.isConnected ||
      this.busy ||
      this.confirmation ||
      this.draft.answer === null ||
      (this.mode === "edit" && !this.#continuesToDishes && saveActionState(this.#scope).unchanged)
    )
      return;
    this.attempted = true;
    this.refusal = "";
    this.fieldRefusal = null;
    if (await this.#focusInvalid()) return;
    if (this.#continuesToDishes) {
      this.dishGuest = this.mode === "edit" ? (this.editingGuest ?? 0) : 0;
      this.page = "ticks";
      this.attempted = false;
      return;
    }
    if (this.page === "ticks" && this.mode !== "edit") {
      if (this.dishGuest + 1 < this.draft.guests.length) {
        this.dishGuest++;
        return;
      }
      if (this.#clashes().length) {
        this.page = "alert";
        return;
      }
    }
    this.#submitted = clone(this.draft);
    this.dispatchEvent(
      new CustomEvent<AllergyConfirmDetail>("allergy-confirm", {
        detail: {
          scopeKey: this.#opening!.key,
          expectedPartyRevision: this.#opening!.revision,
          patch: this.#patch(),
        },
        bubbles: true,
        composed: true,
      }),
    );
  }
  async #focusInvalid(): Promise<boolean> {
    const index = this.draft.guests.findIndex((_, i) =>
      Object.values(this.#errors(i)).some(Boolean),
    );
    if (index < 0) return false;
    this.page = "guests";
    this.editingGuest = index;
    this.attempted = true;
    await this.updateComplete;
    const field = await focusFirstInvalid(this.shadowRoot!);
    field?.querySelector("button")?.focus();
    return true;
  }
  #back(): void {
    if (this.page === "alert") this.page = "ticks";
    else if (this.page === "ticks" && this.mode !== "edit" && this.dishGuest > 0) this.dishGuest--;
    else if (this.page === "ticks") {
      this.editingGuest = this.mode === "edit" ? this.dishGuest : this.draft.guests.length - 1;
      this.page = "guests";
    } else if (this.mode === "edit" && this.page === "guests") {
      this.page = "editor";
      this.editingGuest = null;
    } else if (this.page === "guests" && this.editingGuest !== null && this.editingGuest > 0)
      this.editingGuest--;
    else if (this.page === "guests" && this.mode === "send") this.page = "question";
    else void this.#dismiss("navigation");
  }
  async #dismiss(reason: WtStepSheetDismissReason | "cancel"): Promise<void> {
    const leaveReason = reason === "swipe" ? "backdrop" : reason === "close" ? "cancel" : reason;
    if (await this.#beforeClose(leaveReason)) await this.#close(true);
  }
  async #close(cancelled: boolean): Promise<void> {
    if (!this.active || !this.isConnected) return;
    const key = this.#opening?.key;
    const sheet = this.renderRoot.querySelector("wt-step-sheet");
    if (this.mode !== "check") this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#submitted = undefined;
    if (sheet && this.mode !== "check") {
      await this.updateComplete;
      await sheet.updateComplete;
    }
    if (!cancelled || !this.isConnected || key !== this.#opening?.key) return;
    this.dispatchEvent(
      new CustomEvent("allergy-cancel", {
        detail: { scopeKey: this.#opening?.key },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #guest(guest: AllergyGuestInput, index: number) {
    const saved = this.#baseline.guests.find((g) => g.id !== undefined && g.id === guest.id)?.who;
    const label = saved && allergyGuestName(saved, currentLocale());
    const errors = {
      who: this.#error(index, "who"),
      allergens: this.#error(index, "allergens"),
      note: this.#error(index, "note"),
    };
    const required = errors.allergens === EMPTY_REQUIRED;
    const message = required ? "" : errors.allergens;
    const invalid = required ? !Object.keys(guest.allergens).length : !!message;
    return html`<section class="guest" data-guest=${index}>
      <wt-input
        name=${`guest-${index}-who`}
        autocomplete="off"
        required
        .label=${t("allergy.who")}
        .value=${live(saved && guest.who === saved ? label! : guest.who)}
        .error=${errors.who}
        ?disabled=${this.busy || this.retryOnly || this.confirmation !== null}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          const value = e.detail.value;
          this.#field(index, "who", saved && value === label ? saved : value);
        }}
      ></wt-input>
      <fieldset
        class="allergen-fieldset"
        tabindex="-1"
        ?disabled=${this.busy || this.retryOnly || this.confirmation !== null}
        aria-invalid=${invalid ? "true" : "false"}
        aria-describedby=${message ? `guest-${index}-error` : "allergy-required"}
      >
        <legend>
          ${t("allergy.allergic_to")}<span class="required" aria-hidden="true">*</span>
        </legend>
        <span hidden id="allergy-required">${t("form.required")}</span>
        <div class="allergen-grid" ?data-single-column=${this.#allergens.columns === 1}>
          ${this.#allergens.choices(
            guest,
            index,
            required,
            (code, pressed) => this.#toggleCode(index, code, pressed),
            (code, kind, pressed) => this.#toggleKind(index, code, kind, pressed),
          )}
        </div>
        ${message ? html`<p class="error" id=${`guest-${index}-error`}>${message}</p>` : nothing}
      </fieldset>
      <wt-textarea
        name=${`guest-${index}-note`}
        autocomplete="off"
        .label=${t("allergy.note")}
        .value=${live(guest.note ?? "")}
        .error=${errors.note}
        ?disabled=${this.busy || this.retryOnly || this.confirmation !== null}
        @wt-change=${(e: CustomEvent<{ value: string }>) => {
          e.stopPropagation();
          this.#field(index, "note", e.detail.value);
        }}
      ></wt-textarea>
      ${
        this.mode !== "edit" && this.draft.guests.length > 1
          ? this.#deleteButton(index, this.busy || this.retryOnly || this.confirmation !== null)
          : nothing
      }
    </section>`;
  }
  #deleteButton(index: number, disabled: boolean) {
    return html`<wt-button
      data-delete=${index}
      variant="danger"
      ?disabled=${disabled}
      @click=${(event: Event) => this.#delete(index, event.currentTarget as HTMLElement)}
      >${t("allergy.delete")}</wt-button
    >`;
  }
  #guestList(disabled: boolean) {
    return this.draft.guests.map(
      (guest, index) => html`
        <section>
          <p class="muted">${this.#guestLine(guest)}</p>
          <div class="button-row">
            ${this.#deleteButton(index, disabled)}
            <wt-button
              data-edit=${index}
              variant="link"
              ?disabled=${disabled}
              @click=${() => {
                this.editingGuest = index;
                this.page = "guests";
              }}
              >${t("allergy.edit")}</wt-button
            >
          </div>
        </section>
      `,
    );
  }
  #guestLine(guest: AllergyGuestInput) {
    return fill(t("allergy.guest_line"), {
      who: allergyGuestName(guest.who, currentLocale()),
      list: allergenList(guest.allergens),
    });
  }
  #dishChoices(disabled: boolean) {
    return this.#dishes().map((dish, index) => {
      const key = lineKey(dish.line);
      const assigned = this.draft.ticks[key];
      const selected = assigned === this.dishGuest;
      const owner = this.draft.guests[assigned ?? -1];
      const takenBy = selected ? undefined : owner;
      const canChoose = this.draft.guests[this.dishGuest] !== undefined && !takenBy;
      return allergyDishChoice(
        dish,
        index,
        this.dishGuest,
        selected,
        takenBy,
        disabled || !canChoose,
        () => {
          if (!canChoose) return;
          this.#change((draft) => {
            draft.ticks[key] = selected ? null : this.dishGuest;
          });
        },
        this.mode === "edit" ? owner : undefined,
      );
    });
  }
  override render() {
    if (!this.view || (!this.active && this.mode === "check")) return nothing;
    const editing = this.mode === "edit";
    const checking = this.mode === "check";
    const disabled = this.busy || this.retryOnly || this.confirmation !== null;
    const save = saveActionState(this.#scope);
    const question = this.page === "question";
    const guests = this.page === "guests";
    const alert = this.page === "alert";
    const picking = this.page === "ticks";
    const hasNext = picking && !editing && this.dishGuest + 1 < this.draft.guests.length;
    const guest = this.draft.guests[this.editingGuest ?? -1];
    const dishGuest = this.draft.guests[this.dishGuest];
    const title = question
      ? t("allergy.question")
      : alert
        ? t("allergy.alert")
        : picking && dishGuest
          ? fill(t("allergy.whose"), { who: allergyGuestName(dishGuest.who, currentLocale()) })
          : t("allergy.title");
    const back =
      guests || (picking && (!checking || this.dishGuest > 0 || !this.#baseline?.guests.length));
    const backLabel = back
      ? t("allergy.back")
      : this.page === "editor"
        ? this.backLabel || t("action.back")
        : "";
    const saving = editing && !this.#continuesToDishes;
    const primaryLabel =
      this.#continuesToDishes || hasNext
        ? t("allergy.next")
        : editing
          ? t("allergy.save")
          : checking || this.payment
            ? t(alert ? "allergy.continue_anyway" : "bill_pay.continue")
            : t(alert ? "allergy.anyway" : "allergy.send");
    const cancel = () => void this.#dismiss("cancel");
    const add = async () => {
      if (guest && (await this.#focusInvalid())) return;
      this.#add();
      this.attempted = false;
      this.page = "guests";
    };
    const guestActions = html`<div class="button-row">
      <wt-button data-add variant="link" ?disabled=${disabled} @click=${add}
        >+ ${t("allergy.another")}</wt-button
      >
      ${
        this.page === "editor" || !guest
          ? html`<wt-button data-none variant="link" ?disabled=${disabled} @click=${this.#none}
              >${t(checking ? "allergy.no" : "allergy.none")}</wt-button
            >`
          : nothing
      }
    </div>`;
    const content = html`<div
      class="content"
      tabindex=${editing || alert ? "-1" : nothing}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-primary]"))}
    >
      ${
        question
          ? guestAllergyQuestion({
              standalone: true,
              none: t("allergy.none"),
              allergies: t("allergy.title"),
              disableNone: this.busy || this.confirmation !== null,
              disableAllergies: disabled,
              no: this.#none,
              yes: () => {
                if (this.draft.guests.length) {
                  this.editingGuest = 0;
                  this.page = "guests";
                } else void add();
              },
            })
          : nothing
      }
      ${this.page === "editor" ? html`${this.draft.guests.length ? this.#guestList(disabled) : emptyReadMessage(t("allergy.empty"))}${guestActions}` : nothing}
      ${
        guests
          ? html`
              ${this.draft.guests.map((entry, index) =>
                index !== this.editingGuest && entry.who
                  ? html`<p class="muted">${this.#guestLine(entry)}</p>`
                  : nothing,
              )}
              ${guest ? html`${this.#allergens.measure()}${this.#guest(guest, this.editingGuest!)}` : nothing}
              ${guestActions}
            `
          : nothing
      }
      ${picking ? this.#dishChoices(disabled) : nothing}
      ${alert ? allergyAlert(this.#clashes(), checking) : nothing}
    </div>`;
    const cancelButton = html`<wt-button
      slot=${question ? "link" : nothing}
      data-cancel
      variant=${question ? "link" : "secondary"}
      ?disabled=${disabled}
      @click=${alert ? this.#back : cancel}
      ?data-back=${alert}
      >${t(alert ? "allergy.back" : "action.cancel")}</wt-button
    >`;
    const primaryButton = question
      ? nothing
      : html`<wt-button
          data-primary
          variant=${saving ? save.variant : "primary"}
          ?disabled=${this.busy || this.confirmation !== null || (saving && save.unchanged) || (this.attempted && this.#invalid())}
          @click=${() => void this.#submit()}
          >${primaryLabel}</wt-button
        >`;
    const actions = html`<wt-form-actions slot="footer" .error=${this.refusal}>
      <wt-foot-button-bar
        ${ref(alert ? this.#watchAlert : undefined)}
        slot="above"
        layout="row"
        ?data-alert=${alert}
        >${cancelButton}${primaryButton}</wt-foot-button-bar
      >
    </wt-form-actions>`;
    const alertHeading = alert
      ? html`<h2 class="alert-title" slot="heading">${dangerIcon("warning")}${title}</h2>`
      : nothing;
    const pay = this.checkHeading !== undefined;
    const editor = html`<wt-step-sheet
      ${trackDialog()}
      modal
      heading-back
      .open=${this.active}
      .busy=${this.busy}
      .heading=${pay || alert ? "" : title}
      .ariaLabel=${this.checkHeading ?? title}
      .backLabel=${pay ? this.backLabel : backLabel}
      .backDisabled=${disabled}
      style=${styleMap(this.insets ? orderSheetPlacement(this.insets) : this.#place.style)}
      @wt-step-sheet-back=${pay ? () => this.dispatchEvent(new CustomEvent("check-back")) : this.#back}
      @wt-step-sheet-dismiss=${(event: CustomEvent<{ reason: WtStepSheetDismissReason }>) => {
        event.stopPropagation();
        if (pay) this.dispatchEvent(new CustomEvent("check-cancel"));
        else void this.#dismiss(event.detail.reason);
      }}
      >${pay ? html`<slot slot="heading" name="heading"></slot><slot></slot>` : html`${alertHeading}${content}${actions}`}</wt-step-sheet
    >`;
    return html`${editor}
    ${
      this.confirmation?.kind === "delete"
        ? this.#deleteQuestion(this.confirmation.index, this.confirmation.opener)
        : nothing
    }
    ${
      this.confirmation?.kind === "none"
        ? html`<wt-dialog
            ${trackDialog()}
            .open=${true}
            .heading=${t("allergy.none_title")}
            @wt-close=${(e: Event) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) this.confirmation = null;
            }}
            ><p>${t("allergy.none_message")}</p>
            <wt-form-actions
              ><wt-button
                slot="cancel"
                data-confirm-cancel
                variant="secondary"
                @click=${() => {
                  this.confirmation = null;
                }}
                >${t("action.cancel")}</wt-button
              ><wt-button
                data-confirm-delete
                variant="danger"
                ?disabled=${this.busy}
                @click=${() => this.#confirm()}
                >${t("allergy.none")}</wt-button
              ></wt-form-actions
            ></wt-dialog
          >`
        : nothing
    }`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "till-party-allergy-dialog": TillPartyAllergyDialog;
  }
}
