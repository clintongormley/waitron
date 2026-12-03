import type { StationInput } from "./routing-client.js";
import { LitElement, html, nothing, type PropertyValues } from "lit";
import { keyed } from "lit/directives/keyed.js";
import { customElement, property, state } from "lit/decorators.js";
import {
  draftScopeFor,
  FormFeedback,
  bottomMessage,
  saveActionState,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-colour-chooser.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { codeOf } from "@waitron/dashboard-kit";
import {
  BUMP_MODES,
  CHANGES_AFTER_SENDING,
  int4InRange,
  isBumpMode,
  isChangesAfterSending,
  isStationColour,
  isTicketGrouping,
  TICKET_GROUPINGS,
  type BumpMode,
  type ChangesAfterSending,
  type StationColour,
  type StationTiming,
  type TicketGrouping,
} from "@waitron/shared";
import { stationColourChoices, type StationColourUser } from "./station-colour-choices.js";
import { format } from "./hours-view.js";
import { CHANGES_LABELS, t } from "./strings.js";
import { stationEditorStyles } from "./station-editor-styles.js";
import {
  renderStationTimings,
  stationTimingStyles,
  stationTimingSummary,
  TIMING_FIELDS,
  type TimingField,
} from "./station-editor-timings.js";

export type StationEditorStation = {
  id: string;
  name: string;
  colour: StationColour;
  active: boolean;
  showsRestOfOrder: boolean;
  printMovedSlips: boolean;
  ticketGrouping: TicketGrouping;
  printHeldWork: boolean;
  waitsForPass: boolean;
  bumpMode: BumpMode;
  changesAfterSending: ChangesAfterSending;
  printerIds: readonly string[];
  isDefault: boolean;
  whenClosedSendsTo: string | null;
} & StationTiming;
export interface StationEditorPrinter {
  id: string;
  name: string;
  active?: boolean;
}
/** Only what changed from the opened values; `printerIds` only when printers may be changed. */
export type StationEditorSave = {
  name?: string;
  colour?: StationColour;
  printerIds?: string[];
  showsRestOfOrder?: boolean;
  printMovedSlips?: boolean;
  ticketGrouping?: TicketGrouping;
  printHeldWork?: boolean;
  waitsForPass?: boolean;
  bumpMode?: BumpMode;
  changesAfterSending?: ChangesAfterSending;
  whenClosedSendsTo?: string | null;
} & Partial<StationTiming>;

export type StationEditorSubmission = StationEditorSave | { create: StationInput };

const isTimingField = (value: unknown): value is TimingField =>
  (TIMING_FIELDS as readonly unknown[]).includes(value);
type Field = "name" | "colour" | "printers" | "whenClosedSendsTo" | TimingField;

type Draft = {
  name: string;
  colour: StationColour;
  printerIds: string[];
  showsRestOfOrder: boolean;
  printMovedSlips: boolean;
  ticketGrouping: TicketGrouping;
  printHeldWork: boolean;
  waitsForPass: boolean;
  bumpMode: BumpMode;
  changesAfterSending: ChangesAfterSending;
  /** "" when not set. */
  whenClosedSendsTo: string;
} & { [K in TimingField]: string };
export type StationRefusal = { code: string; params?: Record<string, unknown> };
type Refusal = StationRefusal;

/** A rejected write as an editor reads it: its code and what the code names. */
export function refusalOf(error: unknown): StationRefusal {
  const params =
    typeof error === "object" && error !== null
      ? (error as { params?: unknown }).params
      : undefined;
  return {
    code: codeOf(error),
    ...(typeof params === "object" && params !== null
      ? { params: params as Record<string, unknown> }
      : {}),
  };
}

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));
const copy = (draft: Draft): Draft => ({ ...draft, printerIds: [...draft.printerIds] });
/** "05" reads as "5"; text that is not a number stays as typed, so it counts as a change. */
const timingText = (value: string) => {
  const text = value.trim();
  return /^\d+$/.test(text) ? String(Number(text)) : text;
};
const equal = (a: Draft, b: Draft) =>
  a.name.trim() === b.name.trim() &&
  a.colour === b.colour &&
  a.showsRestOfOrder === b.showsRestOfOrder &&
  a.printMovedSlips === b.printMovedSlips &&
  a.ticketGrouping === b.ticketGrouping &&
  a.printHeldWork === b.printHeldWork &&
  a.waitsForPass === b.waitsForPass &&
  a.bumpMode === b.bumpMode &&
  a.changesAfterSending === b.changesAfterSending &&
  a.whenClosedSendsTo === b.whenClosedSendsTo &&
  sameSet(a.printerIds, b.printerIds) &&
  TIMING_FIELDS.every((field) => timingText(a[field]) === timingText(b[field]));

const isWholeMinutes = (value: number) => int4InRange(value, 1);

const timingMessage = (field: TimingField) =>
  field === "readyWarningAfterMinutes"
    ? t("prep.ready_warning_invalid")
    : t("prep.threshold_invalid");

/** Each timing's own check, then the order of the three late flags; the ready warning has none. */
function timingErrors(
  draft: Draft,
  checksField: (field: TimingField) => boolean,
): Partial<Record<TimingField, string>> {
  const errors: Partial<Record<TimingField, string>> = {};
  const minutes: Partial<Record<TimingField, number>> = {};
  for (const field of TIMING_FIELDS) {
    const text = draft[field].trim();
    const value = Number(text);
    if (/^\d+$/.test(text) && isWholeMinutes(value)) minutes[field] = value;
    else if (checksField(field)) errors[field] = timingMessage(field);
  }
  const {
    warmAfterMinutes: warm,
    overdueAfterMinutes: overdue,
    forgottenAfterMinutes: forgotten,
  } = minutes;
  if (warm !== undefined && overdue !== undefined && overdue <= warm)
    errors.overdueAfterMinutes = format("prep.threshold_after", {
      flag: t("prep.health.warm"),
      minutes: draft.warmAfterMinutes.trim(),
    });
  if (overdue !== undefined && forgotten !== undefined && forgotten <= overdue)
    errors.forgottenAfterMinutes = format("prep.threshold_after", {
      flag: t("prep.health.overdue"),
      minutes: draft.overdueAfterMinutes.trim(),
    });
  return errors;
}

/** The printers a station may print on: active ones, plus any it already has. */
function stationPrinterOptions(
  printers: readonly StationEditorPrinter[],
  chosen: readonly string[],
) {
  return printers.map((printer) => {
    const disabled = printer.active === false;
    return {
      value: printer.id,
      label: printer.name,
      disabled: disabled && !chosen.includes(printer.id),
      description: disabled ? t("prep.health.disabled") : undefined,
    };
  });
}

/** The chosen printers still in the printer list. */
function listedPrinterIds(ids: readonly string[], printers: readonly { id: string }[]): string[] {
  return ids.filter((id) => printers.some((printer) => printer.id === id));
}

/** Where a station-write refusal belongs: a field it names, or the line above the buttons. */
function stationRefusalField(refusal: Refusal | undefined): Field | undefined {
  if (refusal === undefined) return undefined;
  if (refusal.code === "station.name_taken") return "name";
  if (refusal.code === "management.request_invalid" && refusal.params?.field === "colour")
    return "colour";
  if (
    refusal.code === "station.destination_invalid" ||
    (refusal.code === "management.request_invalid" && refusal.params?.field === "whenClosedSendsTo")
  )
    return "whenClosedSendsTo";
  if (
    (refusal.code === "station.thresholds_invalid" ||
      refusal.code === "management.request_invalid") &&
    isTimingField(refusal.params?.field)
  )
    return refusal.params.field;
  if (
    refusal.code === "printer.not_found" ||
    (refusal.code === "management.request_invalid" && refusal.params?.field === "printerIds") ||
    (refusal.code === "authorization.not_permitted" &&
      refusal.params?.permission === "hardware.manage")
  )
    return "printers";
  return undefined;
}

function refusalText(refusal: Refusal): string {
  const field = stationRefusalField(refusal);
  switch (field) {
    case "name":
      return t("prep.name_taken");
    case "colour":
      return t("prep.colour_invalid");
    case "whenClosedSendsTo":
      return t("prep.when_closed_invalid");
    case "printers":
      return refusal.code === "authorization.not_permitted"
        ? t("prep.printers_not_permitted")
        : t("prep.printers_refused");
    case undefined:
      return refusal.code === "station.not_found"
        ? `${t("prep.save_error")} ${t("prep.station_not_found")}`
        : t("prep.save_error");
    default:
      return timingMessage(field);
  }
}

function expandedSummary(summary: string) {
  return html`<p class="expanded-summary" data-test="expanded-summary">${summary}</p>`;
}

function groupingOptions() {
  return TICKET_GROUPINGS.map((value) => ({ value, label: t(`prep.ticket_grouping.${value}`) }));
}

function bumpOptions() {
  return BUMP_MODES.map((value) => ({ value, label: t(`prep.bump_mode.${value}`) }));
}

function changesOptions() {
  return CHANGES_AFTER_SENDING.map((value) => ({ value, label: t(CHANGES_LABELS[value]) }));
}

/** Every other active station, plus a chosen one that is no longer active. */
function whenClosedOptions(
  stations: readonly StationColourUser[],
  stationId: string,
  chosen: string,
) {
  const others = stations.filter((station) => station.id !== stationId);
  return [
    { value: "", label: t("prep.when_closed_not_set") },
    ...others.map((station) => ({ value: station.id, label: station.name })),
    ...(chosen !== "" && !others.some((station) => station.id === chosen)
      ? [{ value: chosen, label: t("prep.when_closed_unavailable"), disabled: true, fixed: true }]
      : []),
  ];
}

function timingDraft(station: StationTiming) {
  return Object.fromEntries(TIMING_FIELDS.map((field) => [field, String(station[field])])) as {
    [K in TimingField]: string;
  };
}

@customElement("prep-station-editor")
export class StationEditor extends LitElement {
  static override styles = [stationEditorStyles, stationTimingStyles];

  @property({ type: Boolean }) open = false;
  @property({ type: Boolean }) busy = false;
  @property({ type: Boolean }) adding = false;
  @property({ type: Boolean }) inheritedPrinters = false;
  @property({ attribute: false }) station?: StationEditorStation;
  @property({ attribute: false }) printers: readonly StationEditorPrinter[] = [];
  /** The active stations, whose names the colour picker shows; the edited one is left out. */
  @property({ attribute: false }) stations: readonly StationColourUser[] = [];
  /** Whether the person holds `hardware.manage`; without it the printers are a read-out. */
  @property({ type: Boolean }) canManagePrinters = false;
  @property({ attribute: false }) refusal?: Refusal;

  @state() private draft: Draft = {
    name: "",
    colour: "red",
    printerIds: [],
    showsRestOfOrder: false,
    printMovedSlips: true,
    ticketGrouping: "combined",
    printHeldWork: false,
    waitsForPass: false,
    bumpMode: "line",
    changesAfterSending: "held-or-waiting",
    whenClosedSendsTo: "",
    warmAfterMinutes: "",
    overdueAfterMinutes: "",
    forgottenAfterMinutes: "",
    readyWarningAfterMinutes: "",
  };
  private readonly feedback = new FormFeedback(this);
  /** A chosen printer left the printer list, so the draft lost it. */
  @state() private printerDropped = false;
  private scope?: DraftScope<Draft>;
  private leave?: LeaveCoordinator;
  private identity?: object;
  private baseline?: Draft;
  private submitted?: Draft;
  private generation = {};
  private readonly colourUsedByLabel = (colour: string, stations: string) =>
    format("prep.colour_used_by", { colour, stations });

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

  protected override willUpdate(changed: PropertyValues<this>) {
    const station = this.station;
    if (!this.open || station === undefined) {
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.identity = undefined;
      this.baseline = undefined;
      this.generation = {};
      return;
    }
    if (!this.identity) {
      this.scope?.dispose();
      this.scope = undefined;
      this.leave = undefined;
      this.identity = {};
      this.generation = {};
      this.draft = {
        name: station.name,
        colour: station.colour,
        printerIds: [...station.printerIds],
        showsRestOfOrder: station.showsRestOfOrder,
        printMovedSlips: station.printMovedSlips,
        ticketGrouping: station.ticketGrouping,
        printHeldWork: station.printHeldWork,
        waitsForPass: station.waitsForPass,
        bumpMode: station.bumpMode,
        changesAfterSending: station.changesAfterSending,
        whenClosedSendsTo: station.whenClosedSendsTo ?? "",
        ...timingDraft(station),
      };
      this.baseline = copy(this.draft);
      this.feedback.reset();
      this.printerDropped = false;
      this.refusal = undefined;
    }
    if (this.isConnected && !this.scope) {
      const { coordinator, scope } = draftScopeFor(this, {
        id: this.identity,
        current: () => this.draft,
        snapshot: copy,
        equal,
        restore: (value) => {
          this.draft = copy(value);
          this.feedback.reset();
        },
      });
      this.scope = scope;
      this.leave = coordinator;
      scope.commit(this.baseline!);
    }
    if (changed.has("printers")) this.dropUnlistedPrinters();
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (!this.adding || !this.open || !changed.has("open")) return;
    const name = this.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>(
      'wt-input[name="stationName"]',
    );
    void name?.updateComplete.then(() => {
      if (name.isConnected && this.adding && this.open) name.focus({ preventScroll: true });
    });
  }

  private dropUnlistedPrinters(): void {
    const baseline = this.baseline!;
    const draft = listedPrinterIds(this.draft.printerIds, this.printers);
    const base = listedPrinterIds(baseline.printerIds, this.printers);
    if (base.length < baseline.printerIds.length) {
      this.baseline = { ...baseline, printerIds: base };
      this.scope?.commit(this.baseline);
    }
    if (draft.length < this.draft.printerIds.length) {
      this.changed({ ...this.draft, printerIds: draft }, "printers");
      this.printerDropped = true;
    }
  }

  get dirty(): boolean {
    return this.baseline !== undefined && !equal(this.draft, this.baseline);
  }

  /**
   * The host calls this once the last save is written: those values become the opened ones, and the
   * editor closes unless it was changed again meanwhile. Answers whether it closed.
   */
  saved(): boolean {
    if (this.submitted === undefined) return false;
    this.baseline = copy(this.submitted);
    this.submitted = undefined;
    this.scope?.commit(this.baseline);
    this.requestUpdate();
    if (this.dirty) return false;
    this.shadowRoot?.querySelector("wt-modal")?.closeAfter("saved");
    this.open = false;
    return true;
  }

  private get printersEditable(): boolean {
    return this.canManagePrinters && this.station?.active === true;
  }

  private fieldErrors(includeIncomplete = true): Partial<Record<"name" | TimingField, string>> {
    return {
      ...(includeIncomplete && this.draft.name.trim() === ""
        ? { name: t("prep.name_required") }
        : {}),
      ...timingErrors(
        this.draft,
        (field) => includeIncomplete || this.feedback.checksNumber(field),
      ),
    };
  }

  private changed(
    draft: Draft,
    field:
      | Field
      | "rest"
      | "printMovedSlips"
      | "ticketGrouping"
      | "printHeldWork"
      | "waitsForPass"
      | "bumpMode"
      | "changesAfterSending"
      | "whenClosedSendsTo",
  ) {
    this.draft = draft;
    this.printerDropped = false;
    if (stationRefusalField(this.refusal) === field) this.refusal = undefined;
    this.scope?.changed();
  }

  private sendable(): StationEditorSave {
    const base = this.baseline!;
    const draft = this.draft;
    return {
      ...(draft.name.trim() !== base.name.trim() ? { name: draft.name.trim() } : {}),
      ...(draft.colour !== base.colour ? { colour: draft.colour } : {}),
      ...(this.printersEditable && !sameSet(draft.printerIds, base.printerIds)
        ? { printerIds: [...draft.printerIds] }
        : {}),
      ...(draft.showsRestOfOrder !== base.showsRestOfOrder
        ? { showsRestOfOrder: draft.showsRestOfOrder }
        : {}),
      ...(draft.printMovedSlips !== base.printMovedSlips
        ? { printMovedSlips: draft.printMovedSlips }
        : {}),
      ...(draft.ticketGrouping !== base.ticketGrouping
        ? { ticketGrouping: draft.ticketGrouping }
        : {}),
      ...(draft.printHeldWork !== base.printHeldWork ? { printHeldWork: draft.printHeldWork } : {}),
      ...(draft.waitsForPass !== base.waitsForPass ? { waitsForPass: draft.waitsForPass } : {}),
      ...(draft.bumpMode !== base.bumpMode ? { bumpMode: draft.bumpMode } : {}),
      ...(draft.changesAfterSending !== base.changesAfterSending
        ? { changesAfterSending: draft.changesAfterSending }
        : {}),
      ...(draft.whenClosedSendsTo !== base.whenClosedSendsTo
        ? { whenClosedSendsTo: draft.whenClosedSendsTo || null }
        : {}),
      ...Object.fromEntries(
        TIMING_FIELDS.filter((field) => timingText(draft[field]) !== timingText(base[field])).map(
          (field) => [field, Number(draft[field].trim())],
        ),
      ),
    };
  }

  private get nothingToSend(): boolean {
    return this.baseline !== undefined && Object.keys(this.sendable()).length === 0;
  }

  private save() {
    if (
      !this.open ||
      !this.isConnected ||
      this.busy ||
      saveActionState(this.scope).unchanged ||
      this.nothingToSend
    )
      return;
    this.feedback.press();
    this.refusal = undefined;
    this.printerDropped = false;
    if (Object.keys(this.fieldErrors()).length > 0) {
      void this.feedback.focus(this.shadowRoot!);
      return;
    }
    const detail = this.sendable();
    this.submitted = copy(this.draft);
    if (!this.adding)
      this.submitted.printerIds = [...(detail.printerIds ?? this.baseline!.printerIds)];
    const submission = this.adding ? { create: this.createInput() } : detail;
    this.dispatchEvent(
      new CustomEvent("station-save", {
        detail: submission,
        bubbles: true,
        composed: true,
      }),
    );
  }

  private createInput(): StationInput {
    const { name, printerIds, whenClosedSendsTo, ...draft } = this.draft;
    return {
      ...draft,
      name: name.trim(),
      warmAfterMinutes: Number(draft.warmAfterMinutes),
      overdueAfterMinutes: Number(draft.overdueAfterMinutes),
      forgottenAfterMinutes: Number(draft.forgottenAfterMinutes),
      readyWarningAfterMinutes: Number(draft.readyWarningAfterMinutes),
      whenClosedSendsTo: whenClosedSendsTo || null,
      ...(printerIds.length > 0 ? { printerIds: [...printerIds] } : {}),
    };
  }

  private readonly beforeClose = async (reason: LeaveReason): Promise<boolean> => {
    if (!this.isConnected || this.busy) return false;
    if (!this.scope || !this.leave) return true;
    const generation = this.generation;
    const outcome = await this.leave.request({ scopes: [this.scope.id], reason, proceed() {} });
    return this.isConnected && generation === this.generation && outcome === "proceeded";
  };

  private printerNames(printerIds: readonly string[]): string {
    return (
      printerIds
        .map((id) => this.printers.find((printer) => printer.id === id)?.name ?? id)
        .join(", ") || t("prep.none")
    );
  }

  private printersField(current: () => boolean, error: string) {
    if (!this.printersEditable)
      return html`<dl class="readout" data-test="station-printers">
        <dt>${t("prep.printers")}</dt>
        <dd>${this.printerNames(this.station!.printerIds)}</dd>
      </dl>`;
    return html`<wt-combobox
      name="printerIds"
      label=${t("prep.printers")}
      multiple
      ?disabled=${this.adding && this.busy}
      .values=${this.draft.printerIds}
      .options=${stationPrinterOptions(this.printers, this.draft.printerIds)}
      .error=${error}
      .countLabel=${() => this.printerNames(this.draft.printerIds)}
      .searchPlaceholder=${t("prep.printers")}
      .noResultsLabel=${t("venue.combobox_no_results")}
      @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
        event.stopPropagation();
        if (current())
          this.changed({ ...this.draft, printerIds: [...event.detail.values] }, "printers");
      }}
    ></wt-combobox>`;
  }

  override render(): unknown {
    if (!this.open || this.station === undefined) return nothing;
    const s = saveActionState(this.scope);
    const errors = this.fieldErrors(this.feedback.attempted);
    const invalid = Object.keys(errors).length > 0;
    const nameError = errors.name ?? "";
    const refusal = this.refusal;
    const refusedField = stationRefusalField(refusal);
    const fieldMessage = refusal && refusedField ? refusalText(refusal) : "";
    const marked = invalid || refusedField !== undefined;
    const unplaced = refusal && !refusedField ? refusalText(refusal) : "";
    const generation = this.generation;
    // Fields stay editable while a save is sent: a newer edit stays as the draft once it is written.
    const current = () => generation === this.generation && this.isConnected && this.open;
    const restHint = t("prep.shows_rest_of_order_hint");
    const heldHint = t("prep.print_held_work_hint");
    const passHint = t("prep.waits_for_pass_hint");
    const draft = this.draft;
    const closedOptions = whenClosedOptions(
      this.stations,
      this.station.id,
      draft.whenClosedSendsTo,
    );
    const ticketsSummary = [
      t(draft.printMovedSlips ? "prep.summary.moved_print" : "prep.summary.moved_skip"),
      t(draft.ticketGrouping === "combined" ? "prep.summary.combined" : "prep.summary.separate"),
      draft.printHeldWork ? t("prep.summary.held_print") : "",
      format("prep.summary.changes", {
        choice: t(CHANGES_LABELS[draft.changesAfterSending]).toLowerCase(),
      }),
    ]
      .filter(Boolean)
      .join(" · ");
    const closedSummary = closedOptions.find(
      ({ value }) => value === draft.whenClosedSendsTo,
    )!.label;
    const screenSummary = stationTimingSummary(
      draft,
      t(`prep.bump_mode.${draft.bumpMode}`).toLowerCase(),
      draft.showsRestOfOrder,
    );
    return keyed(
      generation,
      html`<wt-modal
        open
        fixed-heading
        size="compact"
        data-test="station-editor"
        heading=${t(this.adding ? "prep.new_station" : "prep.edit_station")}
        .dismissible=${!this.busy}
        .beforeClose=${this.beforeClose}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          if (generation !== this.generation || !this.isConnected) return;
          this.open = false;
          this.dispatchEvent(new CustomEvent("station-close", { bubbles: true, composed: true }));
        }}
      >
        <div class="form">
          <wt-input
            name="stationName"
            label=${t("prep.name")}
            required
            .value=${this.draft.name}
            .error=${nameError || (refusedField === "name" ? fieldMessage : "")}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              if (current()) this.changed({ ...this.draft, name: event.detail.value }, "name");
            }}
            @keydown=${(event: KeyboardEvent) =>
              submitOnEnter(event, this.shadowRoot!.querySelector("[data-test=save-station-edit]"))}
          ></wt-input>
          <wt-colour-chooser
            name="colour"
            label=${t("prep.colour")}
            required
            ?disabled=${this.adding && this.busy}
            .value=${this.draft.colour}
            .choices=${stationColourChoices(this.stations, this.station!.id)}
            .usedByLabel=${this.colourUsedByLabel}
            .error=${refusedField === "colour" ? fieldMessage : ""}
            @wt-change=${(event: CustomEvent<{ value: string }>) => {
              event.stopPropagation();
              if (current() && isStationColour(event.detail.value))
                this.changed({ ...this.draft, colour: event.detail.value }, "colour");
            }}
          ></wt-colour-chooser>
          ${this.printersField(current, refusedField === "printers" ? fieldMessage : "")}
          ${
            this.adding && this.inheritedPrinters
              ? html`<p class="note">${t("prep.printers_every_station")}</p>`
              : nothing
          }
          ${
            this.canManagePrinters && !this.station.active
              ? html`<p class="note">${t("prep.printers_need_active")}</p>`
              : nothing
          }
          <div class="switch-setting">
            <wt-switch
              name="waitsForPass"
              label=${t("prep.waits_for_pass")}
              .description=${passHint}
              .checked=${this.draft.waitsForPass}
              @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                event.stopPropagation();
                if (current())
                  this.changed(
                    { ...this.draft, waitsForPass: event.detail.checked },
                    "waitsForPass",
                  );
              }}
            ></wt-switch>
            <span class="note" data-test="waits-for-pass-hint" aria-hidden="true">${passHint}</span>
          </div>
          <div class="folds">
            <wt-disclosure
              card
              data-test="tickets"
              heading=${t("prep.section.tickets")}
              .summary=${ticketsSummary}
            >
              ${expandedSummary(ticketsSummary)}
              <section>
                <div class="switch-setting">
                  <wt-switch
                    name="printMovedSlips"
                    label=${t("prep.moved_slips")}
                    .checked=${this.draft.printMovedSlips}
                    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                      event.stopPropagation();
                      if (current())
                        this.changed(
                          { ...this.draft, printMovedSlips: event.detail.checked },
                          "printMovedSlips",
                        );
                    }}
                  ></wt-switch>
                </div>
                <wt-segmented-control
                  name="ticketGrouping"
                  label=${t("prep.ticket_grouping")}
                  hint=${t("prep.ticket_grouping_hint")}
                  .value=${this.draft.ticketGrouping}
                  .options=${groupingOptions()}
                  @wt-change=${(event: CustomEvent<{ value: string }>) => {
                    event.stopPropagation();
                    const value = event.detail.value;
                    if (current() && isTicketGrouping(value))
                      this.changed({ ...this.draft, ticketGrouping: value }, "ticketGrouping");
                  }}
                ></wt-segmented-control>
                <div class="switch-setting">
                  <wt-switch
                    name="printHeldWork"
                    label=${t("prep.print_held_work")}
                    .description=${heldHint}
                    .checked=${this.draft.printHeldWork}
                    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                      event.stopPropagation();
                      if (current())
                        this.changed(
                          { ...this.draft, printHeldWork: event.detail.checked },
                          "printHeldWork",
                        );
                    }}
                  ></wt-switch>
                  <span class="note" data-test="held-work-hint" aria-hidden="true"
                    >${heldHint}</span
                  >
                </div>
                <wt-segmented-control
                  name="changesAfterSending"
                  label=${t("prep.changes_after_sending")}
                  .value=${this.draft.changesAfterSending}
                  .options=${changesOptions()}
                  @wt-change=${(event: CustomEvent<{ value: string }>) => {
                    event.stopPropagation();
                    const value = event.detail.value;
                    if (current() && isChangesAfterSending(value))
                      this.changed(
                        { ...this.draft, changesAfterSending: value },
                        "changesAfterSending",
                      );
                  }}
                ></wt-segmented-control>
              </section>
            </wt-disclosure>
            ${
              this.station.isDefault
                ? nothing
                : html`<wt-disclosure
                    card
                    data-test="when-closed"
                    heading=${t("prep.section.closed")}
                    summary=${closedSummary}
                    ?has-error=${refusedField === "whenClosedSendsTo"}
                    >${expandedSummary(closedSummary)}
                    <section>
                      <wt-combobox
                        name="whenClosedSendsTo"
                        label=${t("prep.when_closed_sends_to")}
                        show-empty-option
                        search="auto"
                        .value=${this.draft.whenClosedSendsTo}
                        .options=${closedOptions}
                        .error=${refusedField === "whenClosedSendsTo" ? fieldMessage : ""}
                        .searchPlaceholder=${t("prep.when_closed_sends_to")}
                        .noResultsLabel=${t("venue.combobox_no_results")}
                        @wt-change=${(event: CustomEvent<{ value: string }>) => {
                          event.stopPropagation();
                          if (current())
                            this.changed(
                              { ...this.draft, whenClosedSendsTo: event.detail.value },
                              "whenClosedSendsTo",
                            );
                        }}
                        ><wt-help-tooltip
                          slot="help"
                          mode="help-mode"
                          aria-label=${t("prep.when_closed_sends_to")}
                          >${t("prep.when_closed_sends_to_hint")}</wt-help-tooltip
                        ></wt-combobox
                      >
                    </section></wt-disclosure
                  >`
            }
            <wt-disclosure
              card
              data-test="station-screen"
              heading=${t("prep.section.screen")}
              .summary=${screenSummary}
              ?has-error=${TIMING_FIELDS.some((field) => errors[field] || refusedField === field)}
              >${expandedSummary(screenSummary)}
              <section>
                ${renderStationTimings(
                  draft,
                  (field) => errors[field] || (refusedField === field ? fieldMessage : ""),
                  (field, value) => {
                    if (!current()) return;
                    this.feedback.editNumber(field);
                    this.changed({ ...this.draft, [field]: value }, field);
                  },
                  (field) => {
                    if (current()) this.feedback.leaveNumber(field);
                  },
                  (event) =>
                    submitOnEnter(
                      event,
                      this.shadowRoot!.querySelector("[data-test=save-station-edit]"),
                    ),
                )}
                <wt-segmented-control
                  name="bumpMode"
                  label=${t("prep.bump_mode")}
                  .value=${this.draft.bumpMode}
                  .options=${bumpOptions()}
                  @wt-change=${(event: CustomEvent<{ value: string }>) => {
                    event.stopPropagation();
                    const value = event.detail.value;
                    if (current() && isBumpMode(value))
                      this.changed({ ...this.draft, bumpMode: value }, "bumpMode");
                  }}
                ></wt-segmented-control>
                <div class="switch-setting">
                  <wt-switch
                    name="showsRestOfOrder"
                    label=${t("prep.shows_rest_of_order")}
                    .description=${restHint}
                    .checked=${this.draft.showsRestOfOrder}
                    @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                      event.stopPropagation();
                      if (current())
                        this.changed(
                          { ...this.draft, showsRestOfOrder: event.detail.checked },
                          "rest",
                        );
                    }}
                  ></wt-switch>
                  <span class="note" data-test="rest-of-order-hint" aria-hidden="true"
                    >${restHint}</span
                  >
                </div>
              </section></wt-disclosure
            >
          </div>
        </div>
        <wt-form-actions
          slot="footer"
          .error=${bottomMessage(
            unplaced,
            marked ? t("prep.fix_fields") : "",
            this.printerDropped ? t("prep.printer_deleted") : "",
          )}
        >
          <wt-button
            slot="cancel"
            data-test="cancel-station-edit"
            variant="secondary"
            ?disabled=${this.busy}
            @click=${() => {
              if (current() && !this.busy)
                void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
            }}
            >${t("prep.cancel")}</wt-button
          >
          <wt-button
            data-test="save-station-edit"
            variant=${invalid || this.nothingToSend ? "secondary" : s.variant}
            ?disabled=${s.unchanged || this.nothingToSend || this.busy || invalid}
            ?loading=${this.busy}
            @click=${() => {
              if (current()) this.save();
            }}
            >${t("prep.save")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>`,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "prep-station-editor": StationEditor;
  }
}
