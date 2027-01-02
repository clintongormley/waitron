import {
  FormFeedback,
  draftScopeFor,
  saveActionState,
  submitOnEnter,
  type ComboboxOption,
  type DraftScope,
  type LeaveCoordinator,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { css, html, type LitElement, type ReactiveController, type TemplateResult } from "lit";
import type { PersonAbsenceRow } from "../schedule-reads.js";
import { absenceChecks, coverChecks, shiftLabel } from "./schedule-rows.js";
import { hoursText } from "./strings.js";

type Errors = Record<string, string>;
type AbsenceKind = PersonAbsenceRow["kind"];
type CoverDraft = { fromShiftId: string; toPersonId: string; toShiftId: null };
type AbsenceDraft = { kind: AbsenceKind; startsOn: string; endsOn: string; note: string | null };

const ABSENCE_KINDS: readonly AbsenceKind[] = ["holiday", "sick_leave", "leave", "unpaid"];
const NONE: ComboboxOption = { value: "", label: "—" };

export interface ScheduleFormsScreen {
  /** Called on every draw. */
  locale(): string;
  api(): {
    requestSwap(draft: CoverDraft): Promise<unknown>;
    requestAbsence(draft: AbsenceDraft): Promise<unknown>;
  };
  /** `undefined` until read, which keeps the person's choice. */
  shifts(): readonly Parameters<typeof shiftLabel>[0][] | undefined;
  colleagues(): readonly { personId: string; displayName: string }[] | undefined;
  busy(): boolean;
  /** Runs a write. `refused` gets the write's own failure, and only while this visit lasts. */
  act(write: () => Promise<void>, refused: (error: unknown) => void): void;
  /** The request field a refusal names, if any, and its sentence. */
  refusal(error: unknown): { field?: unknown; message: string };
  search(): { placeholder: string; none: string };
}

export const scheduleFormStyles = css`
  .form {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: var(--wt-space-3);
  }

  .form wt-combobox {
    flex: 0 1 calc(var(--wt-space-6) * 7);
    min-width: 0;
  }

  .form wt-combobox[name="cover-shift"] {
    flex-basis: calc(var(--wt-space-6) * 10);
  }
`;

const same = <T extends object>(a: T, b: T) =>
  (Object.keys(a) as (keyof T)[]).every((key) => a[key] === b[key]);
const hasAny = (errors: Errors) => Object.keys(errors).length > 0;

interface RequestForm<T extends object> {
  readonly section: string;
  readonly submitName: string;
  /** The fields drawn, by the names the request sends. */
  readonly fields: readonly (keyof T & string)[];
  readonly feedback: FormFeedback;
  readonly empty: T;
  draft: T;
  refusals: Errors;
  /** Set only while the screen is on the page; each visit has its own. */
  scope?: DraftScope<T>;
  checks(draft: T): Errors;
  send(draft: T): Promise<unknown>;
  afterSending(draft: T): T;
}

/** The two request forms of My schedule, drawn into the screen's own root. */
export class ScheduleForms implements ReactiveController {
  readonly #host: LitElement;
  readonly #screen: ScheduleFormsScreen;
  readonly #cover: RequestForm<CoverDraft>;
  readonly #absence: RequestForm<AbsenceDraft>;
  /** The page's unsaved-changes question, while the screen is on a page that has one. */
  leave?: LeaveCoordinator;

  constructor(host: LitElement, screen: ScheduleFormsScreen) {
    this.#host = host;
    this.#screen = screen;
    const noCover: CoverDraft = { fromShiftId: "", toPersonId: "", toShiftId: null };
    this.#cover = {
      section: "cover",
      submitName: "cover-submit",
      fields: ["fromShiftId", "toPersonId"],
      feedback: new FormFeedback(host),
      empty: noCover,
      draft: noCover,
      refusals: {},
      checks: coverChecks,
      send: (draft) => screen.api().requestSwap(draft),
      afterSending: () => noCover,
    };
    const noAbsence: AbsenceDraft = { kind: "holiday", startsOn: "", endsOn: "", note: null };
    this.#absence = {
      section: "request-absence",
      submitName: "abs-submit",
      fields: ["kind", "startsOn", "endsOn", "note"],
      feedback: new FormFeedback(host),
      empty: noAbsence,
      draft: noAbsence,
      refusals: {},
      checks: (draft) => absenceChecks(draft, screen.locale()),
      send: (draft) => screen.api().requestAbsence(draft),
      afterSending: ({ kind }) => ({ ...noAbsence, kind }),
    };
    host.addController(this);
  }

  hostConnected(): void {
    this.leave = this.#open(this.#cover);
    this.#open(this.#absence);
  }

  hostDisconnected(): void {
    this.leave = undefined;
    this.#close(this.#cover);
    this.#close(this.#absence);
  }

  hostUpdate(): void {
    const { fromShiftId, toPersonId } = this.#cover.draft;
    const shifts = this.#screen.shifts();
    if (fromShiftId && shifts && !this.#toOffer(shifts).some(({ id }) => id === fromShiftId))
      this.#edit(this.#cover, { fromShiftId: "" });
    const colleagues = this.#screen.colleagues();
    if (toPersonId && colleagues && !colleagues.some(({ personId }) => personId === toPersonId))
      this.#edit(this.#cover, { toPersonId: "" });
  }

  #open<T extends object>(form: RequestForm<T>): LeaveCoordinator | undefined {
    const { scope, coordinator } = draftScopeFor<T>(this.#host, {
      id: {},
      parent: this.#host,
      current: () => form.draft,
      snapshot: (draft) => ({ ...draft }),
      equal: same,
      restore: (draft) => {
        form.draft = draft;
        this.#host.requestUpdate();
      },
    });
    form.scope = scope;
    return coordinator;
  }

  #close<T extends object>(form: RequestForm<T>): void {
    form.scope?.dispose();
    form.scope = undefined;
    form.draft = form.empty;
    form.refusals = {};
    form.feedback.reset();
  }

  #edit<T extends object>(form: RequestForm<T>, change: Partial<T>): void {
    form.draft = { ...form.draft, ...change };
    form.scope?.changed();
  }

  #toOffer<T extends { startsAt: string }>(shifts: readonly T[]): T[] {
    const now = Date.now();
    return shifts.filter((shift) => Date.parse(shift.startsAt) > now);
  }

  #focusFirstInvalid(form: { section: string; feedback: FormFeedback }): void {
    const fields = this.#host.renderRoot.querySelector(`.${form.section} .form`);
    if (fields)
      void form.feedback.focus(fields).then(() => fields.scrollIntoView({ block: "nearest" }));
  }

  #submit<T extends object>(form: RequestForm<T>): void {
    const { scope, feedback } = form;
    if (!scope || this.#screen.busy() || saveActionState(scope).unchanged) return;
    feedback.press();
    form.refusals = {};
    const submitted = form.draft;
    if (hasAny(form.checks(submitted))) {
      this.#focusFirstInvalid(form);
      return;
    }
    this.#screen.act(
      async () => {
        await form.send(submitted);
        if (form.scope !== scope) return;
        feedback.reset();
        if (same(form.draft, submitted)) {
          form.draft = form.afterSending(submitted);
          scope.commit(form.draft);
        } else scope.commit(submitted);
      },
      (error) => {
        const { field, message } = this.#screen.refusal(error);
        const marked = form.fields.find((name) => name === field);
        form.refusals = { [marked ?? "request"]: message };
        feedback.newRefusal();
        if (marked) this.#focusFirstInvalid(form);
      },
    );
  }

  cover(): TemplateResult {
    const form = this.#cover;
    const locale = this.#screen.locale();
    return this.#section(
      form,
      hoursText(locale, "schedule.cover_title"),
      hoursText(locale, "schedule.cover_submit"),
      (errors) => html`
        ${this.#picker(form, "fromShiftId", {
          name: "cover-shift",
          label: hoursText(locale, "schedule.cover_shift"),
          error: errors.fromShiftId,
          chronological: true,
          options: [
            NONE,
            ...this.#toOffer(this.#screen.shifts() ?? []).map((shift) => ({
              value: shift.id,
              label: shiftLabel(shift, locale),
            })),
          ],
        })}
        ${this.#picker(form, "toPersonId", {
          name: "cover-colleague",
          label: hoursText(locale, "schedule.cover_colleague"),
          error: errors.toPersonId,
          options: [
            NONE,
            ...(this.#screen.colleagues() ?? []).map((person) => ({
              value: person.personId,
              label: person.displayName,
            })),
          ],
        })}
      `,
    );
  }

  absence(): TemplateResult {
    const form = this.#absence;
    const locale = this.#screen.locale();
    return this.#section(
      form,
      hoursText(locale, "schedule.absence_title"),
      hoursText(locale, "schedule.absence_submit"),
      (errors) => html`
        ${this.#picker(form, "kind", {
          name: "abs-kind",
          label: hoursText(locale, "schedule.absence_kind"),
          error: errors.kind,
          options: ABSENCE_KINDS.map((kind) => ({
            value: kind,
            label: hoursText(locale, `schedule.kind.${kind}`),
          })),
        })}
        ${this.#input("startsOn", "abs-from", hoursText(locale, "schedule.absence_from"), errors)}
        ${this.#input("endsOn", "abs-to", hoursText(locale, "schedule.absence_to"), errors)}
        ${this.#input("note", "abs-note", hoursText(locale, "schedule.absence_note"), errors)}
      `,
    );
  }

  #section<T extends object>(
    form: RequestForm<T>,
    title: string,
    submit: string,
    fields: (errors: Partial<Errors>) => TemplateResult,
  ): TemplateResult {
    const { section, submitName, feedback } = form;
    const save = saveActionState(form.scope);
    const checks = feedback.attempted ? form.checks(form.draft) : {};
    const errors: Errors = { ...feedback.remaining(form.refusals), ...checks };
    const marked = new Set<string>(form.fields.filter((field) => field in errors));
    return html`<section class=${section} aria-labelledby=${`${section}-h`}>
      <h2 id=${`${section}-h`}>${title}</h2>
      <div class="form">
        ${fields(errors)}
        <wt-form-actions .error=${feedback.message(errors, marked)}>
          <wt-button
            class=${submitName}
            data-test=${submitName}
            variant=${save.variant}
            ?disabled=${save.unchanged || this.#screen.busy() || hasAny(checks)}
            @click=${() => this.#submit(form)}
            >${submit}</wt-button
          >
        </wt-form-actions>
      </div>
    </section>`;
  }

  #onChange<T extends object>(form: RequestForm<T>, field: keyof T & string) {
    return (event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      if (!form.scope) return;
      const { value } = event.detail;
      this.#edit(form, { [field]: field === "note" ? value || null : value } as Partial<T>);
      form.feedback.dismiss(field);
    };
  }

  #picker<T extends object>(
    form: RequestForm<T>,
    field: keyof T & string,
    {
      name,
      label,
      error = "",
      options,
      chronological = false,
    }: {
      name: string;
      label: string;
      error?: string;
      options: ComboboxOption[];
      chronological?: boolean;
    },
  ): TemplateResult {
    const required = options[0] === NONE;
    const { placeholder, none } = this.#screen.search();
    return html`<wt-combobox
      name=${name}
      data-test=${name}
      search="auto"
      label=${label}
      placeholder=${required ? NONE.label : ""}
      searchPlaceholder=${placeholder}
      noResultsLabel=${none}
      ?required=${required}
      ?preserve-order=${chronological}
      .error=${error}
      .options=${options}
      .value=${form.draft[field]}
      @wt-change=${this.#onChange(form, field)}
    ></wt-combobox>`;
  }

  #input(
    field: "startsOn" | "endsOn" | "note",
    name: string,
    label: string,
    errors: Partial<Errors>,
  ): TemplateResult {
    const date = field !== "note";
    return html`<wt-input
      class=${name}
      name=${name}
      data-test=${name}
      type=${date ? "date" : "text"}
      .badInputMessage=${date ? hoursText(this.#screen.locale(), "attendance.date_required") : ""}
      ?required=${date}
      .label=${label}
      .error=${errors[field] ?? ""}
      .value=${this.#absence.draft[field] ?? ""}
      @wt-change=${this.#onChange(this.#absence, field)}
      @keydown=${(event: KeyboardEvent) =>
        submitOnEnter(event, this.#host.renderRoot.querySelector<HTMLElement>(".abs-submit"))}
    ></wt-input>`;
  }
}
