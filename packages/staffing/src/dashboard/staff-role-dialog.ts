import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-colour-chooser.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { conjunctionList } from "@waitron/shared";
import { areaKey, roleWorksIn } from "../slots.js";
import type { StaffRoleAreasInUse } from "../errors.js";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import {
  codeMessage,
  codeOf,
  currentLocale,
  readFailure,
  panelReadFailure,
} from "@waitron/dashboard-kit";
import {
  firstUnusedCalendarColour,
  NO_COLOUR_USERS,
  rememberedColourChoices,
  type ColourUser,
} from "@waitron/venue-service/dashboard/calendar-colours";
import type {
  AreaRef,
  CalendarColour,
  StaffPerson,
  StaffRole,
  StaffingApi,
  StaffingArea,
} from "./client.js";
import { colourName, t, tf } from "./strings.js";

type Draft = {
  name: string;
  colour: CalendarColour;
  holderIds: string[];
  worksIn: AreaRef[] | null;
};
type Refusal = { code: string; params?: Record<string, unknown> };
type Field = "name" | "colour" | "people" | "worksIn";
type RoleColour = Pick<StaffRole, "id" | "name" | "colour">;

const sorted = (ids: readonly string[]) => [...ids].sort();
const copy = (draft: Draft): Draft => ({
  ...draft,
  holderIds: sorted(draft.holderIds),
  worksIn: draft.worksIn === null ? null : [...draft.worksIn],
});
const sameHolders = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && sorted(a).every((id, index) => id === sorted(b)[index]);
const sameAreas = (a: Draft["worksIn"], b: Draft["worksIn"]) =>
  a === null || b === null ? a === b : sameHolders(a.map(areaKey), b.map(areaKey));
const sameDetails = (a: Draft, b: Draft) =>
  a.name.trim() === b.name.trim() && a.colour === b.colour && sameAreas(a.worksIn, b.worksIn);
const same = (a: Draft, b: Draft) => sameDetails(a, b) && sameHolders(a.holderIds, b.holderIds);
const draftOf = (staffRole: StaffRole | undefined, others: readonly ColourUser[]): Draft =>
  staffRole
    ? {
        name: staffRole.name,
        colour: staffRole.colour,
        holderIds: sorted(staffRole.holderIds),
        worksIn: staffRole.worksIn,
      }
    : { name: "", colour: firstUnusedCalendarColour(others), holderIds: [], worksIn: null };

/**
 * Adds or edits one staff role and who holds it. A new staff role is created first and its people
 * set after; when only that second write fails, the dialog stays open on the created staff role,
 * says so above the buttons, and Save sends only the people again.
 */
@customElement("staff-role-dialog")
export class StaffRoleDialog extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    css`
      :host {
        display: block;
      }
      wt-placeholder {
        block-size: var(--wt-tap-min);
      }
      .form {
        display: grid;
        gap: var(--wt-space-4);
        padding-block-start: var(--wt-space-3);
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) api!: StaffingApi;
  /** The staff role being edited; absent for a new one. */
  @property({ attribute: false }) staffRole?: StaffRole;
  /** The venue's staff roles, in list order, whose colours the chooser marks as used. */
  @property({ attribute: false }) staffRoles: readonly RoleColour[] = [];
  @property() createLabel = "";
  @property({ attribute: false }) paintArea?: AreaRef;
  @state() private draft: Draft = draftOf(undefined, NO_COLOUR_USERS);
  readonly #feedback = new FormFeedback(this);
  @state() private busy = false;
  #pendingSave?: Promise<void>;
  @state() private refusal?: Refusal;
  /** Set when a write of the details succeeded and the holders' write after it did not. */
  @state() private holdersRefusal?: Refusal;
  @state() private people?: StaffPerson[];
  @property({ attribute: false }) parentError?: ReturnType<typeof readFailure> & {
    saved?: boolean;
    retry: () => Promise<unknown>;
  };
  @state() private peopleError?: ReturnType<typeof readFailure>;
  @state() private areas?: StaffingArea[];
  @state() private areasError?: ReturnType<typeof readFailure>;
  /** Whether any write succeeded since the dialog opened, so the host knows to read again. */
  private wrote = false;
  /** The id written to: the edited staff role, or the one this dialog has created. */
  @state() private savedId?: string;
  private scope?: DraftScope<Draft>;
  private leave?: LeaveCoordinator;
  private identity?: object;
  private openedFor?: string;
  private baseline?: Draft;
  private generation = {};

  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.scope?.dispose();
    this.scope = undefined;
    this.leave = undefined;
    this.generation = {};
    super.disconnectedCallback();
  }
  protected override willUpdate() {
    if (!this.open) {
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.identity = undefined;
      this.baseline = undefined;
      this.generation = {};
      return;
    }
    if (!this.identity || this.openedFor !== this.staffRole?.id) {
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.identity = {};
      this.generation = {};
      this.openedFor = this.staffRole?.id;
      this.savedId = this.staffRole?.id;
      this.wrote = false;
      this.draft = draftOf(this.staffRole, this.others());
      this.baseline = copy(this.draft);
      this.#feedback.reset();
      if (this.draft.worksIn?.length === 0) this.#feedback.press();
      this.busy = false;
      this.refusal = undefined;
      this.holdersRefusal = undefined;
      this.people = undefined;
      this.peopleError = undefined;
      this.areas = undefined;
      this.areasError = undefined;
    }
    if (this.isConnected && !this.scope) {
      const { scope, coordinator } = draftScopeFor(this, {
        id: this.identity,
        current: () => copy(this.draft),
        snapshot: copy,
        equal: same,
        restore: (value) => {
          this.draft = copy(value);
        },
      });
      this.scope = scope;
      this.leave = coordinator;
      scope.commit(this.baseline!);
      // A read started before a disconnect is dropped with its generation, so it starts again here.
      if (this.people === undefined && this.peopleError === undefined) this.loadPeople();
      if (this.draft.worksIn !== null && this.areas === undefined) this.loadAreas();
    }
  }
  private othersFor?: {
    roles: readonly RoleColour[];
    ownIds: readonly (string | undefined)[];
    users: readonly ColourUser[];
  };
  private others(): readonly ColourUser[] {
    const ownIds = [this.staffRole?.id, this.savedId];
    const known = this.othersFor;
    if (
      known?.roles !== this.staffRoles ||
      known.ownIds.some((id, index) => id !== ownIds[index])
    ) {
      const users = this.staffRoles
        .filter((role) => !ownIds.includes(role.id))
        .map(({ name, colour }) => ({ name, colour }));
      this.othersFor = {
        roles: this.staffRoles,
        ownIds,
        users: users.length ? users : NO_COLOUR_USERS,
      };
    }
    return this.othersFor!.users;
  }
  private readonly colourChoices = rememberedColourChoices(colourName);
  private readonly usedByLabel = (colour: string, names: string) =>
    tf("staffing.role.colour_used_by", { colour, names });
  private loadPeople() {
    const generation = this.generation;
    this.peopleError = undefined;
    return this.api.listPeople().then(
      (people) => {
        if (generation === this.generation) this.people = people;
      },
      (error: unknown) => {
        if (generation === this.generation)
          this.peopleError = readFailure(error, t("staffing.role.people_error"));
      },
    );
  }
  private loadAreas() {
    const generation = this.generation;
    this.areasError = undefined;
    return this.api.listAreas().then(
      (areas) => {
        if (generation === this.generation) this.areas = areas;
      },
      (error: unknown) => {
        if (generation === this.generation)
          this.areasError = readFailure(error, t("staffing.role.areas_error"));
      },
    );
  }

  private unavailablePlaces(): AreaRef[] {
    if (!this.areas) return [];
    const available = new Set(this.areas.map(({ area }) => areaKey(area)));
    return (this.draft.worksIn ?? []).filter((area) => !available.has(areaKey(area)));
  }

  private unavailablePlaceName(area: AreaRef): string {
    return t(`staffing.role.unavailable_${area.kind}`);
  }

  /** The shown field a refusal names, and what to say under it; `undefined` for any other refusal. */
  private refused(refusal: Refusal | undefined): { field: Field; message: string } | undefined {
    if (refusal?.code === "staff_role.name_taken")
      return { field: "name", message: codeMessage(refusal.code) };
    if (refusal?.code === "staff_role.places_required")
      return { field: "worksIn", message: codeMessage(refusal.code) };
    if (refusal?.code === "staff_role.areas_in_use") {
      const { role, places } = refusal.params as StaffRoleAreasInUse;
      const labels = places.map(({ areaLabel: name, kind }) => {
        const sharedName = this.areas?.some(
          (other) => other.name === name && other.area.kind !== kind,
        );
        return sharedName ? tf(`staffing.role.place_${kind}`, { name }) : name;
      });
      return {
        field: "worksIn",
        message: tf("staffing.role.areas_in_use", {
          role,
          places: conjunctionList(labels, currentLocale()),
        }),
      };
    }
    if (refusal?.code !== "staffing.invalid") return undefined;
    if (
      typeof refusal.params?.field === "string" &&
      /^worksIn(?:\.|$)/.test(refusal.params.field)
    ) {
      const missing = this.unavailablePlaces().map((area) =>
        tf("staffing.role.unavailable_place_reference", { name: this.unavailablePlaceName(area) }),
      );
      return {
        field: "worksIn",
        message: missing.length
          ? tf(
              missing.length === 1
                ? "staffing.role.places_unavailable_one"
                : "staffing.role.places_unavailable_other",
              { places: conjunctionList(missing, currentLocale()) },
            )
          : t("staffing.role.areas_invalid"),
      };
    }
    switch (refusal.params?.field) {
      case "name":
        return { field: "name", message: t("staffing.role.name_required") };
      case "colour":
        return { field: "colour", message: t("staffing.role.colour_invalid") };
      case "personIds":
        return { field: "people", message: t("staffing.role.people_invalid") };
      default:
        return undefined;
    }
  }
  private fieldError(field: Field): string {
    for (const refusal of [this.refusal, this.holdersRefusal]) {
      const named = this.refused(refusal);
      if (named?.field === field) return named.message;
    }
    if (field === "name" && this.#feedback.attempted && this.draft.name.trim() === "")
      return t("staffing.role.name_required");
    if (field === "worksIn" && this.#feedback.attempted && this.draft.worksIn?.length === 0)
      return codeMessage("staff_role.places_required");
    return "";
  }
  private get failsOwnChecks(): boolean {
    return this.draft.name.trim() === "" || this.draft.worksIn?.length === 0;
  }
  private bottomMessage(): string {
    const messages: string[] = [];
    if (this.holdersRefusal && !this.refused(this.holdersRefusal))
      messages.push(
        tf("staffing.role.people_not_saved", { reason: codeMessage(this.holdersRefusal.code) }),
      );
    if (this.refusal && !this.refused(this.refusal)) messages.push(codeMessage(this.refusal.code));
    if (messages.length < 2) return messages.join("");
    return messages.map((message) => (/[.!?]$/.test(message) ? message : `${message}.`)).join(" ");
  }
  private change(next: Draft, field: Field) {
    if (this.refused(this.refusal)?.field === field) this.refusal = undefined;
    if (this.refused(this.holdersRefusal)?.field === field) this.holdersRefusal = undefined;
    this.draft = next;
    this.scope?.changed();
  }
  private emit(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }
  get pendingSave(): Promise<void> | undefined {
    return this.busy ? this.#pendingSave : undefined;
  }

  private async save() {
    if (
      !this.open ||
      !this.isConnected ||
      this.busy ||
      this.waitingForAreas ||
      saveActionState(this.scope).unchanged
    )
      return;
    this.#feedback.press();
    this.refusal = undefined;
    this.holdersRefusal = undefined;
    if (this.failsOwnChecks) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    const pending = this.#writeDraft();
    this.#pendingSave = pending;
    try {
      await pending;
    } finally {
      if (this.#pendingSave === pending) this.#pendingSave = undefined;
    }
  }

  async #writeDraft() {
    const generation = this.generation;
    const identity = this.identity;
    // A save whose dialog was taken out since is dropped; while the same editing session is still
    // open, Save stays busy until it answers, so a put-back dialog cannot create a second role.
    const dropped = () => {
      if (generation === this.generation) return false;
      if (identity === this.identity) this.busy = false;
      return true;
    };
    const submitted = copy({ ...this.draft, name: this.draft.name.trim() });
    const details = { name: submitted.name, colour: submitted.colour, worksIn: submitted.worksIn };
    const baseline = this.baseline!;
    this.busy = true;
    let saved: StaffRole | undefined;
    try {
      if (this.savedId === undefined) saved = await this.api.createStaffRole(details);
      else if (!sameDetails(submitted, baseline))
        saved = await this.api.updateStaffRole(this.savedId, details);
    } catch (error) {
      if (dropped()) return;
      this.busy = false;
      const { params } = error as { params?: Record<string, unknown> };
      this.refusal = { code: codeOf(error), params };
      return;
    }
    // Taken out of the page and put back still open on the same subject, the dialog keeps the
    // created id, or its next Save would create a second staff role.
    if (saved && this.open && identity === this.identity) {
      this.savedId = saved.id;
      this.wrote = true;
    }
    if (dropped()) return;
    if (saved) {
      this.baseline = {
        ...baseline,
        name: saved.name,
        colour: saved.colour,
        worksIn: saved.worksIn,
      };
      this.scope?.commit(this.baseline);
    }
    if (!sameHolders(submitted.holderIds, this.baseline!.holderIds)) {
      try {
        saved = await this.api.setHolders(this.savedId!, submitted.holderIds);
        this.wrote = true;
      } catch (error) {
        if (dropped()) return;
        this.busy = false;
        const { params } = error as { params?: Record<string, unknown> };
        this.holdersRefusal = { code: codeOf(error), params };
        return;
      }
      if (dropped()) return;
    }
    this.busy = false;
    this.baseline = submitted;
    this.scope?.commit(submitted);
    this.emit("staff-role-saved", saved);
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
  }
  private readonly beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.isConnected || this.busy) return false;
    if (!this.scope || !this.leave) return true;
    const generation = this.generation;
    const outcome = await this.leave.request({ scopes: [this.scope.id], reason, proceed() {} });
    return this.isConnected && generation === this.generation && outcome === "proceeded";
  };
  private peopleOptions() {
    const offered = (this.people ?? []).filter(
      (person) => person.status !== "suspended" || this.draft.holderIds.includes(person.personId),
    );
    return offered.map((person) => ({ value: person.personId, label: person.displayName }));
  }
  private get waitingForAreas(): boolean {
    return (
      this.draft.worksIn !== null &&
      this.areas === undefined &&
      !sameAreas(this.draft.worksIn, this.baseline!.worksIn)
    );
  }
  private worksInField() {
    const { worksIn } = this.draft;
    const restricted = worksIn !== null;
    const values = worksIn?.map(areaKey) ?? [];
    const options = (this.areas ?? []).map(({ area, name }) => ({
      value: areaKey(area),
      label: name,
      group: t(
        area.kind === "department" ? "staffing.painter.departments" : "staffing.painter.stations",
      ),
    }));
    const missing = this.unavailablePlaces();
    return html`<wt-segmented-control
        name="worksIn"
        equal-width
        label=${t("staffing.role.works_in")}
        .options=${[
          { value: "everywhere", label: t("staffing.role.everywhere") },
          { value: "restricted", label: t("staffing.role.restricted") },
        ]}
        .value=${restricted ? "restricted" : "everywhere"}
        ?disabled=${this.busy}
        @wt-change=${(event: CustomEvent<{ value: string }>) => {
          event.stopPropagation();
          const worksIn =
            event.detail.value === "everywhere" ? null : (this.baseline?.worksIn ?? []);
          this.change({ ...this.draft, worksIn }, "worksIn");
          if (worksIn !== null && this.areas === undefined) this.loadAreas();
        }}
      ></wt-segmented-control>
      ${
        restricted
          ? html`<wt-combobox
              name="places"
              required
              label=${t("staffing.role.places")}
              multiple
              preserve-order
              placeholder=${
                this.areas === undefined && values.length > 0
                  ? tf("staffing.role.places_selected", { count: String(values.length) })
                  : t("staffing.role.places_placeholder")
              }
              .values=${values}
              .options=${[
                ...options,
                ...missing.map((area) => ({
                  value: areaKey(area),
                  label: this.unavailablePlaceName(area),
                  group: t("staffing.role.no_longer_available"),
                  muted: true,
                })),
              ]}
              searchPlaceholder=${t("staffing.role.search")}
              noResultsLabel=${t("staffing.role.no_results")}
              .error=${this.fieldError("worksIn")}
              ?disabled=${this.busy || this.areas === undefined}
              @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
                event.stopPropagation();
                const worksIn = [
                  ...this.areas!.map(({ area }) => area),
                  ...this.unavailablePlaces(),
                ].filter((area) => event.detail.values.includes(areaKey(area)));
                this.change({ ...this.draft, worksIn }, "worksIn");
              }}
            ></wt-combobox>`
          : nothing
      }`;
  }
  private saveLabel(): string {
    if (this.savedId || this.createLabel === "") return t("staffing.role.save");
    return this.paintArea && !roleWorksIn(this.draft.worksIn, this.paintArea)
      ? t("staffing.role.new")
      : this.createLabel;
  }
  private readonly peopleRead = new FirstListRead(
    this,
    () => this.open && !this.people && !this.peopleError,
    { locale: currentLocale },
  );
  private readonly placesRead = new FirstListRead(
    this,
    () => this.open && this.draft.worksIn !== null && !this.areas && !this.areasError,
    { locale: currentLocale },
  );

  private failurePanel() {
    const areas = this.draft.worksIn === null ? undefined : this.areasError;
    const failure = panelReadFailure(this.parentError, this.peopleError, areas);
    if (!failure)
      return this.peopleRead.view === "waiting" || this.placesRead.view === "waiting"
        ? firstReadNotice("waiting", readStateCopy(currentLocale()), undefined, true)
        : nothing;
    return firstReadNotice(
      failure.unreachable ? "unreachable" : { failed: failure.message },
      {
        ...readStateCopy(currentLocale()),
        ...(this.parentError?.saved ? { connectionDetail: t("staffing.painter.saved") } : {}),
      },
      () =>
        Promise.all([
          this.parentError?.retry(),
          this.peopleError && this.loadPeople(),
          areas && this.loadAreas(),
        ]),
      true,
    );
  }
  private form() {
    const action = saveActionState(this.scope);
    return html`<div class="form">
        ${this.failurePanel()}
        <wt-input
          name="name"
          label=${t("staffing.role.name")}
          required
          .value=${this.draft.name}
          .error=${this.fieldError("name")}
          ?disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            event.stopPropagation();
            this.change({ ...this.draft, name: event.detail.value }, "name");
          }}
        ></wt-input>
        <wt-colour-chooser
          name="colour"
          label=${t("staffing.role.colour")}
          required
          .value=${this.draft.colour}
          .choices=${this.colourChoices(this.others())}
          .usedByLabel=${this.usedByLabel}
          .error=${this.fieldError("colour")}
          ?disabled=${this.busy}
          @wt-change=${(event: CustomEvent<{ value: CalendarColour }>) => {
            event.stopPropagation();
            this.change({ ...this.draft, colour: event.detail.value }, "colour");
          }}
        ></wt-colour-chooser>
        ${this.worksInField()}
        ${this.placesRead.view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
        <wt-combobox
          name="people"
          label=${t("staffing.role.people")}
          multiple
          placeholder=${t("staffing.role.people_placeholder")}
          searchPlaceholder=${t("staffing.role.search")}
          noResultsLabel=${t("staffing.role.no_results")}
          .values=${this.draft.holderIds}
          .options=${this.peopleOptions()}
          .error=${this.fieldError("people")}
          ?disabled=${this.busy || this.people === undefined}
          @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
            event.stopPropagation();
            this.change({ ...this.draft, holderIds: sorted(event.detail.values) }, "people");
          }}
        ></wt-combobox>
        ${this.peopleRead.view === "quiet" ? nothing : html`<wt-placeholder></wt-placeholder>`}
      </div>
      <wt-form-actions slot="footer" .error=${this.bottomMessage()}>
        <wt-button
          slot="cancel"
          data-test="cancel-staff-role"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel")}
          >${t("staffing.role.cancel")}</wt-button
        >
        <wt-button
          data-test="save-staff-role"
          variant=${action.variant}
          ?disabled=${action.unchanged || this.busy || this.waitingForAreas || (this.#feedback.attempted && this.failsOwnChecks)}
          ?loading=${this.busy}
          @click=${() => void this.save()}
          >${this.saveLabel()}</wt-button
        >
      </wt-form-actions>`;
  }
  override render(): unknown {
    if (!this.open) return nothing;
    const generation = this.generation;
    const current = () => this.isConnected && this.open && generation === this.generation;
    return keyed(
      generation,
      html`<wt-modal
        open
        size="compact"
        heading=${t(this.savedId ? "staffing.role.heading_edit" : "staffing.role.heading_new")}
        .dismissible=${!this.busy}
        .beforeClose=${this.beforeClose}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (current()) {
            this.open = false;
            this.emit("staff-role-close", { wrote: this.wrote });
          }
        }}
        @keydown=${(event: KeyboardEvent) =>
          submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=save-staff-role]"))}
      >
        ${this.form()}
      </wt-modal>`,
    );
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "staff-role-dialog": StaffRoleDialog;
  }
}
