import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { live } from "lit/directives/live.js";
import {
  MediaQueryController,
  baseStyles,
  draftScopeFor,
  fieldStyles,
  focusFirstInvalid,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason, WtDialog } from "@waitron/ui";
import type {
  AllergyDish,
  AllergyGuestInput,
  AllergyLineRef,
  AllergyMoveRead,
  AllergyPatch,
  PartyAllergyRead,
} from "@waitron/module";
import {
  ALLERGEN_CODES,
  allergenKinds,
  type Kind,
  allergenLabel,
  allergenName,
} from "@waitron/shared";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-delete-dialog.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-textarea.js";
import { formMessage, formMessageStyles } from "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-foot-button-bar.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { clockTime, currentLocale, fill, t } from "../i18n/t.js";
import { allergyClashes, allergensWithExtras } from "../state/party-allergy.js";
import "@waitron/ui/src/components/wt-dish-facts.js";
import { PHONE_WIDTH } from "./chooser-styles.js";
import { quantityText } from "./dish-format.js";
import { trackDialog } from "./track-dialog.js";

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
    allergens: Object.fromEntries(
      Object.entries(g.allergens)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([code, v]) => [code, v.kinds ? { kinds: [...v.kinds].sort() } : {}]),
    ),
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
  readonly #phone = new MediaQueryController(this, PHONE_WIDTH);
  static override styles = [
    baseStyles,
    fieldStyles,
    formMessageStyles,

    css`
      :host {
        display: block;
        min-width: 0;
      }
      .content {
        display: grid;
        gap: var(--wt-space-4);
        width: var(--wt-form-max-width);
        max-width: 100%;
      }
      wt-full-screen-panel .content {
        margin: var(--wt-space-4);
        max-width: calc(100% - 2 * var(--wt-space-4));
      }
      .form-message {
        padding-inline: var(--wt-space-4);
      }
      .content[tabindex="-1"]:focus {
        outline: none;
      }
      .guest,
      .dish {
        display: grid;
        gap: var(--wt-space-2);
        padding: var(--wt-space-3);
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        border-radius: var(--wt-radius-md);
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .codes {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--wt-space-2);
      }
      label {
        display: flex;
        align-items: center;
        gap: var(--wt-space-2);
        min-height: var(--wt-tap-min);
        cursor: pointer;
      }
      input[type="checkbox"] {
        accent-color: var(--wt-color-primary);
        flex-shrink: 0;
      }
      fieldset {
        margin: 0;
        padding: var(--wt-space-2);
        border: var(--wt-field-line-width) solid var(--wt-color-border);
        min-width: 0;
      }
      legend {
        font-weight: var(--wt-font-weight-bold);
      }
      .kinds {
        padding-inline-start: var(--wt-space-3);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
      [data-clash] {
        color: var(--wt-color-danger);
      }
      .clash {
        border-color: var(--wt-color-danger);
      }
      [data-extra] {
        padding-inline-start: var(--wt-space-3);
      }
      .muted {
        color: var(--wt-color-text-muted);
      }
      .guest h3 {
        margin: 0;
        font-size: var(--wt-font-size-md);
      }
      p {
        margin: 0;
      }
    `,
  ];
  @property({ attribute: false }) view!:
    AllergyMoveRead | Pick<AllergyMoveRead, "partyId" | "snapshot" | "dishes">;
  @property({ attribute: false }) staged?: AllergyPatch;
  @property() mode: "send" | "edit" | "check" = "send";
  @property() backLabel = "";
  @property({ attribute: false }) panelInset = 0;
  @property() scopeKey = "";
  @property({ attribute: false }) draftParent?: object;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) retryOnly = false;
  @property() refusal = "";
  @property({ attribute: false }) fieldRefusal: AllergyFieldRefusal | null = null;
  @state() private draft: Draft = { answer: null, guests: [], ticks: {} };
  @state() private page: "question" | "guests" | "ticks" | "editor" = "question";
  @state() private active = true;
  @state() private attempted = false;
  @state() private editingGuest: number | null = null;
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
        this.page = this.mode === "edit" ? "editor" : "guests";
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
    scope.commit(this.staged ? this.draft : this.#baseline);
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
    const dialog = this.shadowRoot!.querySelector<WtDialog>("wt-dialog");
    await dialog?.updateComplete;
    await this.#focusPage(true);
  }
  override updated(changed: PropertyValues): void {
    if (changed.has("page") || changed.has("editingGuest"))
      void this.#focusPage(changed.has("scopeKey"));
    if (changed.has("fieldRefusal") && this.fieldRefusal) void focusFirstInvalid(this.shadowRoot!);
  }
  async #focusPage(opening: boolean): Promise<void> {
    const key = this.#opening?.key;
    const page = this.page;
    const index = this.editingGuest;
    const target = this.shadowRoot!.querySelector<HTMLElement>(
      page === "ticks"
        ? "[data-tick], [data-primary]"
        : page === "question"
          ? "[data-none]"
          : index !== null
            ? `[data-guest="${index}"] wt-input`
            : page === "editor" && opening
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
  /** Close the mounted modal so the browser can return focus to its opener. */
  async closeSaved(scopeKey: string): Promise<void> {
    if (!this.active || scopeKey !== this.#opening?.key) return;
    this.commitConfirmed(scopeKey);
    const dialog = this.renderRoot.querySelector("wt-dialog");
    dialog?.closeAfter("saved");
    await dialog?.updateComplete;
  }
  reviewLatest(scopeKey: string, view: PartyAllergyRead | AllergyMoveRead): void {
    if (!this.active || scopeKey !== this.#opening?.key || view.partyId !== this.view.partyId)
      return;
    const local = clone(this.draft);
    const baseline = clone(this.#baseline);
    const previousPage = this.page;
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
    this.page = previousPage;
    const editingIndex = editingKey === null ? -1 : keys.indexOf(editingKey);
    this.editingGuest = editingIndex < 0 ? null : editingIndex;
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
    const invalidKinds = Object.entries(allergens).some(
      ([code, v]) => allergenKinds(code).length > 0 && !v.kinds?.length,
    );
    return {
      who: !who || who.length > 40 ? t("allergy.who_invalid") : "",
      allergens: !Object.keys(allergens).length || invalidKinds ? t("allergy.avoid_invalid") : "",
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
    this.editingGuest = null;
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
    const name = this.draft.guests[index]?.who?.trim() ?? "";
    const staged =
      this.mode === "check"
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
  #patch(): AllergyPatch {
    const draft = normalized(this.draft);
    const baseline = normalized(this.#baseline);
    const partyChanged =
      draft.answer !== baseline.answer ||
      JSON.stringify(draft.guests) !== JSON.stringify(baseline.guests);
    return {
      ...(partyChanged && draft.answer !== null
        ? { party: { answer: draft.answer, guests: draft.guests } }
        : {}),
      ticks: this.#dishes()
        .filter(
          (d) =>
            (draft.ticks[lineKey(d.line)] ?? null) !== (baseline.ticks[lineKey(d.line)] ?? null),
        )
        .map((d) => ({ line: d.line, guestIndex: draft.ticks[lineKey(d.line)] ?? null })),
    };
  }
  async #submit(): Promise<void> {
    if (
      !this.active ||
      !this.isConnected ||
      this.busy ||
      this.confirmation ||
      this.draft.answer === null ||
      (this.mode === "edit" && saveActionState(this.#scope).unchanged)
    )
      return;
    this.attempted = true;
    this.refusal = "";
    this.fieldRefusal = null;
    if (this.#invalid()) {
      this.editingGuest = this.draft.guests.findIndex((_, i) =>
        Object.values(this.#errors(i)).some(Boolean),
      );
      await this.updateComplete;
      await focusFirstInvalid(this.shadowRoot!);
      return;
    }
    if (this.page === "guests" && this.mode !== "edit") {
      this.page = "ticks";
      this.attempted = false;
      return;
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
  #closed(event: Event): void {
    event.stopPropagation();
    if (event.target !== event.currentTarget || !this.active || !this.isConnected) return;
    this.active = false;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#submitted = undefined;
    this.dispatchEvent(
      new CustomEvent("allergy-cancel", {
        detail: { scopeKey: this.#opening?.key },
        bubbles: true,
        composed: true,
      }),
    );
  }
  #guest(guest: AllergyGuestInput, index: number) {
    const editing = this.page === "guests" || this.editingGuest === index;
    const errors = {
      who: this.#error(index, "who"),
      allergens: this.#error(index, "allergens"),
      note: this.#error(index, "note"),
    };
    return html`<section class="guest" data-guest=${index}>
      <h3>${guest.who || t("allergy.who")}</h3>
      ${
        editing
          ? html`
              <wt-input
                name=${`guest-${index}-who`}
                autocomplete="off"
                required
                .label=${t("allergy.who")}
                .value=${live(guest.who)}
                .error=${errors.who}
                ?disabled=${this.busy || this.retryOnly || this.confirmation !== null}
                @wt-change=${(e: CustomEvent<{ value: string }>) => {
                  e.stopPropagation();
                  this.#field(index, "who", e.detail.value);
                }}
              ></wt-input>
              <fieldset
                tabindex="-1"
                ?disabled=${this.busy || this.retryOnly || this.confirmation !== null}
                aria-invalid=${errors.allergens ? "true" : "false"}
                aria-describedby=${errors.allergens ? `guest-${index}-error` : nothing}
              >
                <legend>${t("allergy.avoid")} *</legend>
                <div class="codes">
                  ${ALLERGEN_CODES.map(
                    (code) =>
                      html`<div>
                        <label
                          ><input
                            type="checkbox"
                            name=${`guest-${index}-allergen-${code}`}
                            data-code=${code}
                            .checked=${live(Object.hasOwn(guest.allergens, code))}
                            @change=${(e: Event) => {
                              e.stopPropagation();
                              this.#toggleCode(index, code, (e.target as HTMLInputElement).checked);
                            }}
                          />${allergenName(code, currentLocale())}</label
                        >
                        ${
                          guest.allergens[code] && allergenKinds(code).length
                            ? html`<div class="kinds">
                                ${allergenKinds(code).map(
                                  (kind) =>
                                    html`<label
                                      ><input
                                        type="checkbox"
                                        name=${`guest-${index}-${code}-${kind}`}
                                        data-kind=${kind}
                                        .checked=${live(guest.allergens[code]!.kinds?.includes(kind as Kind) ?? false)}
                                        @change=${(e: Event) => {
                                          e.stopPropagation();
                                          this.#toggleKind(
                                            index,
                                            code,
                                            kind as Kind,
                                            (e.target as HTMLInputElement).checked,
                                          );
                                        }}
                                      />${allergenLabel(code, { kinds: [kind] }, currentLocale())}</label
                                    >`,
                                )}
                              </div>`
                            : nothing
                        }
                      </div>`,
                  )}
                </div>
                ${errors.allergens ? html`<p class="error" id=${`guest-${index}-error`}>${errors.allergens}</p>` : nothing}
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
            `
          : html`<p>
                ${Object.entries(guest.allergens)
                  .map(([code, v]) => allergenLabel(code, v, currentLocale()))
                  .join(", ")}
              </p>
              ${guest.note ? html`<p>${guest.note}</p>` : nothing}`
      }
      <div class="actions">
        ${
          this.mode === "edit"
            ? html`<wt-button
                data-edit=${index}
                variant="secondary"
                ?disabled=${this.busy || this.retryOnly || this.confirmation !== null}
                @click=${() => {
                  this.editingGuest = index;
                }}
                >${t("allergy.edit")}</wt-button
              >`
            : nothing
        }<wt-button
          data-delete=${index}
          variant="danger"
          ?disabled=${this.busy || this.retryOnly || this.confirmation !== null}
          @click=${(event: Event) => this.#delete(index, event.currentTarget as HTMLElement)}
          >${t("allergy.delete")}</wt-button
        >
      </div>
    </section>`;
  }
  #facts(allergens: AllergyDish["allergens"]) {
    if (allergens === null) return html`<span class="muted">${t("allergy.unknown")}</span>`;
    if (!Object.keys(allergens).length) return nothing;
    return html`<wt-dish-facts
      .nutrition=${{
        allergens,
        diets: [],
        locale: currentLocale(),
        contains: t("allergens.contains"),
        dietary: t("product_info.dietary"),
      }}
    ></wt-dish-facts>`;
  }

  #dish(dish: AllergyDish, index: number) {
    const assigned = this.draft.ticks[lineKey(dish.line)] ?? null;
    const guest = assigned === null ? undefined : this.draft.guests[assigned];
    const served = allergensWithExtras(dish.allergens, dish.extras);
    const codes = guest ? allergyClashes(served, guest.allergens) : [];
    return html`<section data-dish=${index} class=${codes.length ? "dish clash" : "dish"}>
      <p>
        <strong>${quantityText(dish.quantity)} × ${dish.name}</strong>
        ${this.#facts(dish.allergens)}
      </p>
      ${dish.sentAt ? html`<p class="muted" data-sent>${t("allergy.sent").replace("{time}", () => clockTime(Date.parse(dish.sentAt!)))}</p>` : nothing}
      ${dish.extras.map((extra, i) => html`<p data-extra=${`${index}:${i}`}>+ ${quantityText(extra.quantity)} × ${extra.name} ${this.#facts(extra.allergens)}</p>`)}
      ${this.draft.guests.map(
        (g, i) =>
          html`<label
            ><input
              type="checkbox"
              name=${`dish-${index}-guest-${i}`}
              data-tick=${`${i}:${index}`}
              .checked=${live(assigned === i)}
              ?disabled=${this.busy || this.retryOnly || this.confirmation !== null}
              @change=${(e: Event) => {
                e.stopPropagation();
                const checked = (e.target as HTMLInputElement).checked;
                this.#change((d) => {
                  d.ticks[lineKey(dish.line)] = checked ? i : null;
                });
              }}
            />${t("allergy.eats").replace("{who}", () => g.who)}</label
          >`,
      )}
      ${codes.length ? html`<p data-clash>${t("allergy.contains").replace(/\{allergens\}|\{who\}/g, (key) => (key === "{who}" ? guest!.who : codes.map((code) => allergenLabel(code, served[code]!, currentLocale()).replace(/^./u, (first) => first.toLocaleLowerCase(currentLocale()))).join(", ")))}</p>` : nothing}
    </section>`;
  }
  override render() {
    if (!this.view || !this.active) return nothing;
    const save = saveActionState(this.#scope);
    const clash = this.#dishes().some((d) => {
      const guest = this.draft.guests[this.draft.ticks[lineKey(d.line)] ?? -1];
      return (
        guest &&
        allergyClashes(allergensWithExtras(d.allergens, d.extras), guest.allergens).length > 0
      );
    });
    const disabled = this.busy || this.retryOnly || this.confirmation !== null;
    const editing = this.mode === "edit";
    const title = this.page === "question" ? t("allergy.question") : t("allergy.title");
    const primaryLabel = editing
      ? t("allergy.save")
      : this.page === "guests"
        ? t("allergy.next")
        : this.mode === "check"
          ? t(clash ? "allergy.continue_anyway" : "bill_pay.continue")
          : t(clash ? "allergy.anyway" : "allergy.send");
    const primary = html`${this.page !== "question" ? html`<wt-button data-primary variant=${this.mode === "edit" ? save.variant : "primary"} ?disabled=${this.busy || this.confirmation !== null || (this.mode === "edit" && save.unchanged) || (this.attempted && this.#invalid())} @click=${() => void this.#submit()}>${primaryLabel}</wt-button>` : nothing}`;
    const content = html`<div
      class="content"
      tabindex=${editing ? "-1" : nothing}
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-primary]"))}
    >
      ${
        this.page === "question"
          ? html`<div class="actions" data-refusal-steps>
              <wt-button
                data-none
                ?disabled=${this.busy || this.confirmation !== null}
                @click=${() => this.#none()}
                >${t("allergy.none")}</wt-button
              ><wt-button
                data-allergies
                ?disabled=${disabled}
                @click=${() => {
                  this.#add();
                  this.page = this.mode === "edit" ? "editor" : "guests";
                }}
                >${t("allergy.title")}</wt-button
              >
            </div>`
          : html`
              ${
                this.page !== "ticks"
                  ? html`${this.draft.guests.map((g, i) => this.#guest(g, i))}${!this.draft.guests.length ? html`<p>${t("allergy.empty")}</p>` : nothing}
                      <div class="actions">
                        <wt-button
                          data-add
                          variant="secondary"
                          ?disabled=${disabled}
                          @click=${() => this.#add()}
                          >${t("allergy.another")}</wt-button
                        ><wt-button
                          data-none
                          variant="secondary"
                          ?disabled=${disabled}
                          @click=${() => this.#none()}
                          >${t(this.mode === "check" ? "allergy.no" : "allergy.none")}</wt-button
                        >
                      </div>`
                  : nothing
              }
              ${this.page === "ticks" || this.page === "editor" ? this.#dishes().map((d, i) => this.#dish(d, i)) : nothing}
            `
      }
      ${
        editing
          ? nothing
          : html`<wt-form-actions
              ?stacked=${this.#phone.matches && this.page === "ticks" && (clash || this.mode !== "check" || !this.view.snapshot?.answer)}
              .error=${this.refusal}
            >
              <wt-button
                slot="cancel"
                data-cancel
                variant="secondary"
                ?disabled=${disabled}
                @click=${() => void this.shadowRoot!.querySelector<WtDialog>("wt-dialog")!.requestClose("cancel")}
                >${t("action.cancel")}</wt-button
              >
              ${
                this.page === "ticks" && !(this.mode === "check" && this.view.snapshot?.answer)
                  ? html`<wt-button
                      slot="secondary"
                      data-back
                      variant="secondary"
                      ?disabled=${disabled}
                      @click=${() => {
                        this.page = "guests";
                      }}
                      >${t("allergy.back")}</wt-button
                    >`
                  : nothing
              }
              ${primary}
            </wt-form-actions>`
      }
    </div>`;
    return html`<wt-dialog
        ${trackDialog()}
        .open=${this.active}
        ?full-screen=${editing}
        .panelInset=${this.panelInset}
        .ariaLabel=${editing ? title : null}
        .heading=${editing ? "" : title}
        .beforeClose=${this.#beforeClose}
        @wt-close=${(e: Event) => this.#closed(e)}
      >
        ${
          editing
            ? html`<wt-full-screen-panel body-label=${title}>
                <wt-top-bar
                  slot="header"
                  .heading=${title}
                  .backLabel=${this.backLabel || t("action.back")}
                  .backDisabled=${disabled}
                  @wt-back=${() => void this.renderRoot.querySelector("wt-dialog")!.requestClose("navigation")}
                ></wt-top-bar>
                ${content}
                <div slot="footer">
                  ${formMessage(this.refusal)}
                  <wt-foot-button-bar>${primary}</wt-foot-button-bar>
                </div>
              </wt-full-screen-panel>`
            : content
        }
      </wt-dialog>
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
