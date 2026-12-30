import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import { addDay, outputLanguage } from "@waitron/shared";
import type {
  AttendanceExportOptions,
  AttendanceExportSelection,
} from "@waitron/dashboard-modules";
import {
  saveFile,
  baseStyles,
  bottomMessage,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  submitOnEnter,
  type DraftScope,
  type LeaveCoordinator,
  type LeaveReason,
  type WtDialog,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import { dashboardReadNotice, dashboardReadNoticeStyles } from "./dashboard-read-notice.js";
import { AttendanceExportApi } from "../api/attendance-export.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { currentLocale, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";

interface Draft {
  from: string;
  to: string;
  personId: string;
  audience: "standard" | "representatives";
  format: AttendanceExportSelection["format"];
}
function validDate(value: string): boolean {
  const instant = Date.parse(`${value}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/u.test(value) &&
    Number.isFinite(instant) &&
    new Date(instant).toISOString().slice(0, 10) === value
  );
}
@customElement("dashboard-attendance-export-dialog")
export class AttendanceExportDialog extends LitElement {
  constructor() {
    super();
    new LocaleChangeController(this, () => {
      this.#invalidate();
      this.requestUpdate();
    });
  }
  static override styles = [
    baseStyles,
    dashboardReadNoticeStyles,
    css`
      :host {
        display: contents;
      }
      .fields > [data-first-read-failed] {
        margin-bottom: var(--wt-space-1);
      }
      .fields {
        display: grid;
        gap: var(--wt-space-3);
        width: var(--wt-form-max-width);
        max-width: 100%;
      }
      p {
        margin: 0;
        overflow-wrap: anywhere;
      }
    `,
  ];
  @property({ type: Boolean }) open = false;
  @property({ attribute: false }) request!: DashboardRequest;
  @property() scopeKey = "";
  @property() mode: "own" | "manager" = "own";
  @property({ attribute: false }) period = { start: "", end: "" };
  @property({ attribute: false }) people: readonly { personId: string; displayName: string }[] = [];
  @property() personId?: string;
  @state() private draft: Draft = {
    from: "",
    to: "",
    personId: "",
    audience: "standard",
    format: "pdf",
  };
  @state() private options: AttendanceExportOptions | null = null;
  @state() private busy = false;
  readonly #feedback = new FormFeedback(this);
  @state() private readError?: { error: unknown };
  @state() private actionError = "";
  @state() private refusals: Record<string, string> = {};
  #opened = false;
  #identity = "";
  #request?: DashboardRequest;
  #period = "";
  #generation = 0;
  #readGeneration = 0;
  #scope?: DraftScope<Draft>;
  #leave?: LeaveCoordinator;
  #binding() {
    return JSON.stringify([
      this.scopeKey,
      this.mode,
      this.personId ?? "",
      this.period.start,
      this.period.end,
      currentLocale(),
    ]);
  }
  #invalidate() {
    this.#generation++;
    this.busy = false;
  }
  #release() {
    this.#invalidate();
    this.#readGeneration++;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#opened = false;
    this.options = null;
    this.draft = { from: "", to: "", personId: "", audience: "standard", format: "pdf" };
    this.refusals = {};
    this.actionError = "";
    this.readError = undefined;
    this.#feedback.reset();
  }
  override disconnectedCallback(): void {
    this.#release();
    this.open = false;
    super.disconnectedCallback();
  }
  override willUpdate(changed: PropertyValues): void {
    if (!this.isConnected) return;
    if (!this.open) {
      if (this.#opened) this.#release();
      return;
    }
    const identity = JSON.stringify([this.scopeKey, this.mode, this.personId ?? ""]);
    if (this.#opened && (identity !== this.#identity || this.request !== this.#request))
      this.#release();
    if (!this.#opened) {
      this.#opened = true;
      this.#identity = identity;
      this.#request = this.request;
      this.#period = JSON.stringify(this.period);
      this.draft = {
        from: this.period.start,
        to: this.period.end && addDay(this.period.end, -1),
        personId: this.personId ?? "",
        audience: "standard",
        format: "pdf",
      };
      const { coordinator, scope } = draftScopeFor<Draft>(this, {
        id: this,
        current: () => this.draft,
        snapshot: (v) => ({ ...v }),
        equal: (a, b) =>
          a.from === b.from &&
          a.to === b.to &&
          a.personId === b.personId &&
          a.audience === b.audience &&
          a.format === b.format,
        restore: (value) => {
          this.#invalidate();
          this.draft = { ...value };
        },
      });
      this.#scope = scope;
      this.#leave = coordinator;
      scope.commit({ ...this.draft });
      void this.#loadOptions();
    } else if (JSON.stringify(this.period) !== this.#period) {
      this.#period = JSON.stringify(this.period);
      this.#invalidate();
    }
    if (
      changed.has("people") &&
      this.mode === "manager" &&
      this.draft.personId &&
      !this.people.some((person) => person.personId === this.draft.personId)
    )
      this.#invalidate();
  }
  async #loadOptions() {
    if (!this.scopeKey || typeof this.request !== "function") return;
    const generation = ++this.#readGeneration,
      request = this.request;
    this.readError = undefined;
    try {
      const options = await new AttendanceExportApi(request).options();
      if (
        !this.isConnected ||
        !this.open ||
        generation !== this.#readGeneration ||
        request !== this.request
      )
        return;
      this.options = options;
      this.readError = undefined;
    } catch (error) {
      if (this.isConnected && this.open && generation === this.#readGeneration)
        this.readError = { error };
    }
  }
  #errors(): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const key of ["from", "to"] as const) {
      const value = this.draft[key];
      if (!validDate(value) || (key === "to" && (value < "0100-01-01" || value === "9999-12-31")))
        errors[key] = value ? t("attendance_export.invalid_date") : EMPTY_REQUIRED;
    }
    if (!errors.from && !errors.to && this.draft.from > this.draft.to)
      errors.to = t("attendance_export.invalid_range");
    if (
      this.mode === "manager" &&
      this.draft.personId &&
      !this.people.some((p) => p.personId === this.draft.personId)
    )
      errors.personId = t("attendance_export.invalid_person");
    if (this.draft.audience !== "standard" && this.draft.audience !== "representatives")
      errors.audience = t("attendance_export.invalid_choice");
    if (this.draft.format !== "pdf" && this.draft.format !== "xlsx")
      errors.format = t("attendance_export.invalid_choice");
    return errors;
  }
  #change(event: CustomEvent<{ value: string }>, key: keyof Draft) {
    event.stopPropagation();
    this.#invalidate();
    this.draft = { ...this.draft, [key]: event.detail.value };
    const refusals = { ...this.refusals };
    delete refusals[key];
    this.refusals = refusals;
    this.actionError = "";
    this.#scope?.changed();
  }
  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.#leave ||
    (await this.#leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded";
  #close() {
    this.#release();
    this.open = false;
    this.dispatchEvent(new CustomEvent("export-close", { bubbles: true, composed: true }));
  }
  async #download() {
    if (divertToPhone()) return;
    if (
      !this.open ||
      !this.isConnected ||
      this.busy ||
      !this.options?.available ||
      (this.mode === "manager" && !this.options.canExportAll)
    )
      return;
    this.#feedback.press();
    this.refusals = {};
    this.actionError = "";
    if (Object.keys(this.#errors()).length) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    const sent = { ...this.draft };
    const selection: AttendanceExportSelection = {
      from: sent.from,
      before: addDay(sent.to, 1),
      format: sent.format,
      audience: sent.audience,
      locale: outputLanguage(currentLocale()),
    };
    const generation = ++this.#generation,
      binding = this.#binding(),
      request = this.request;
    const current = () =>
      this.isConnected &&
      this.open &&
      generation === this.#generation &&
      binding === this.#binding() &&
      request === this.request &&
      Object.keys(this.#errors()).length === 0;
    this.busy = true;
    try {
      const api = new AttendanceExportApi(request);
      const file = await (this.mode === "own"
        ? api.own(selection)
        : api.manager({ ...selection, ...(sent.personId ? { personId: sent.personId } : {}) }));
      if (!current()) return;
      saveFile(
        file,
        `time-record-${selection.from}-${sent.to}-${selection.audience}.${selection.format}`,
      );
      if (current()) this.#scope?.commit(sent);
    } catch (error) {
      if (!current()) return;
      const refused = (error as { params?: { field?: string } } | null)?.params?.field;
      const field = refused === "before" ? "to" : refused;
      if (field && ["from", "to", "personId", "audience", "format"].includes(field))
        this.refusals = { [field]: codeMessage(codeOf(error)) };
      else this.actionError = codeMessage(codeOf(error));
    } finally {
      if (current()) this.busy = false;
    }
  }
  override render() {
    const ownErrors = this.#feedback.attempted ? this.#errors() : {};
    const errors = { ...ownErrors, ...this.refusals };
    const ready =
      !!this.scopeKey &&
      !!this.request &&
      this.options?.available &&
      (this.mode === "own" || this.options.canExportAll);
    const bottom = bottomMessage(
      this.actionError,
      this.options && !this.options.available ? t("attendance_export.unavailable") : "",
    );
    const dialog = () => this.shadowRoot!.querySelector<WtDialog>("wt-dialog");
    return html`<wt-dialog
      .open=${this.open}
      heading=${t("attendance_export.heading")}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#close();
      }}
    >
      ${
        this.open
          ? html`<div
              class="fields"
              @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=export-download]"))}
            >
              ${this.readError ? dashboardReadNotice(this.readError.error, () => this.#loadOptions(), t("attendance_export.options_load_failed")) : nothing}
              <wt-input
                name="exportFrom"
                type="date"
                .badInputMessage=${t("attendance_export.invalid_date")}
                required
                label=${t("attendance_export.from")}
                .value=${this.draft.from}
                .error=${errors.from ?? ""}
                ?disabled=${this.busy}
                @wt-change=${(e: CustomEvent<{ value: string }>) => this.#change(e, "from")}
              ></wt-input>
              <wt-input
                name="exportTo"
                type="date"
                .badInputMessage=${t("attendance_export.invalid_date")}
                required
                label=${t("attendance_export.to")}
                .value=${this.draft.to}
                .error=${errors.to ?? ""}
                ?disabled=${this.busy}
                @wt-change=${(e: CustomEvent<{ value: string }>) => this.#change(e, "to")}
              ></wt-input>
              ${this.mode === "manager" ? html`<wt-combobox name="exportPerson" show-empty-option label=${t("attendance_export.person")} .value=${this.draft.personId} .options=${[{ value: "", label: t("attendance_export.everyone") }, ...this.people.map((p) => ({ value: p.personId, label: p.displayName }))]} .error=${errors.personId ?? ""} ?disabled=${this.busy} @wt-change=${(e: CustomEvent<{ value: string }>) => this.#change(e, "personId")}></wt-combobox>` : nothing}
              <wt-combobox
                name="exportAudience"
                required
                label=${t("attendance_export.audience")}
                .value=${this.draft.audience}
                .options=${[
                  { value: "standard", label: t("attendance_export.standard") },
                  { value: "representatives", label: t("attendance_export.representatives") },
                ]}
                .error=${errors.audience ?? ""}
                ?disabled=${this.busy}
                @wt-change=${(e: CustomEvent<{ value: string }>) => this.#change(e, "audience")}
              ></wt-combobox>
              ${this.draft.audience === "representatives" ? html`<p>${t("attendance_export.representatives_note")}</p>` : nothing}
              <wt-combobox
                name="exportFormat"
                required
                label=${t("attendance_export.format")}
                .value=${this.draft.format}
                .options=${[
                  { value: "pdf", label: "PDF" },
                  { value: "xlsx", label: "Excel (XLSX)" },
                ]}
                .error=${errors.format ?? ""}
                ?disabled=${this.busy}
                @wt-change=${(e: CustomEvent<{ value: string }>) => this.#change(e, "format")}
              ></wt-combobox>
            </div>`
          : nothing
      }
      <wt-form-actions slot="footer" .error=${bottom}>
        <wt-button
          slot="cancel"
          variant="secondary"
          data-test="export-cancel"
          @click=${() => void dialog()?.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="export-download"
          variant=${ready ? "primary" : "secondary"}
          ?loading=${this.busy}
          ?disabled=${!ready || Object.keys(ownErrors).length > 0}
          @click=${() => void this.#download()}
          >${t("attendance_export.download")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
}
