import { isUnreachableReadError } from "@waitron/dashboard-kit";
import { dashboardReadNotice } from "./dashboard-read-notice.js";
import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { invalidFieldsMessage } from "@waitron/dashboard-kit";
import { isValidVenueTelephone } from "@waitron/country-packs";
import { deriveDisplayName, isValidEmail, isSupportedLocale } from "@waitron/shared";
import {
  baseStyles,
  draftScopeFor,
  focusFirstInvalid,
  FormFeedback,
  saveActionState,
  submitOnEnter,
} from "@waitron/ui";
import type { DraftScope, LeaveCoordinator, LeaveReason } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import type { DashboardApi } from "../api/client.js";
import type { JobRole, PersonEditDetails, AccessRole, PersonSummary } from "../api/staff-api.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import { accessRoleName, statusName } from "../i18n/domain.js";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { FirstListRead } from "./first-list-read.js";
import { currentLocale, t } from "../i18n/t.js";
import { refusedField } from "./person-form.js";
import { sameValue } from "./product-editor-model.js";

type EditableField = "displayName" | "firstNames" | "lastNames" | "email" | "locale";
const FIELDS: readonly string[] = [
  "firstNames",
  "lastNames",
  "displayName",
  "email",
  "telephone",
  "locale",
];

@customElement("dashboard-person-edit")
export class PersonEdit extends LitElement {
  static override styles = [
    baseStyles,
    firstReadNoticeStyles,
    css`
      wt-modal {
        --wt-form-max-width: none;
      }
      .lookup {
        display: grid;
      }
      .lookup > * {
        grid-area: 1 / 1;
      }
      .lookup:has(wt-placeholder) wt-combobox {
        visibility: hidden;
      }
      wt-placeholder {
        align-self: end;
        height: var(--wt-field-height);
      }
      .fields {
        display: grid;
        gap: var(--wt-space-4);
      }
      .access-roles {
        margin-block-start: var(--wt-space-4);
      }
      .job-roles {
        padding-top: var(--wt-space-4);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-3);
        padding-top: var(--wt-space-4);
        border-top: 1px solid var(--wt-color-border);
      }
    `,
  ];

  @property({ attribute: false }) venueCountry?: string;
  @property({ attribute: false }) person: PersonSummary | null = null;
  @property({ attribute: false }) opener: HTMLElement | null = null;
  @property({ attribute: false }) currentPersonId: string | null = null;
  @property({ type: Boolean }) canAdminister = false;
  @property({ attribute: false }) viewerPermissions: string[] = [];
  @property({ type: Boolean }) viewerAdmin = false;
  @property({ type: Boolean }) canChangeEmail = false;
  @property({ type: Boolean }) canManageSchedule = false;
  @property({ attribute: false }) api?: DashboardApi;
  @state() private jobRoles: JobRole[] = [];
  @state() private jobRoleIds: string[] = [];
  @state() private jobRolesLoaded = false;
  @state() private jobRolesBusy = false;
  @state() private jobRolesError: { error: unknown } | null = null;
  #expectedJobRoleIds: string[] = [];
  #jobScope?: DraftScope<string[]>;
  readonly #jobScopeId = {};
  #jobRead = 0;
  @state() private accessRoles: AccessRole[] = [];
  @state() private accessRoleIds: string[] = [];
  @state() private accessRolesLoaded = false;
  @state() private accessRolesBusy = false;
  @state() private accessRolesError: { error: unknown } | null = null;
  #expectedAccessRoleIds: string[] = [];
  #accessScope?: DraftScope<string[]>;
  readonly #accessScopeId = {};
  #accessRead = 0;
  @property({ type: Boolean, reflect: true }) open = false;
  @property({ type: Boolean }) busy = false;
  @property() error: string | null = null;
  /** The refused request's `params.field`, when it named one. */
  @property({ attribute: false }) errorField: string | null = null;

  @state() private details: PersonEditDetails = {
    displayName: "",
    firstNames: "",
    lastNames: "",
    telephone: null,
    email: "",
    status: "pending",
    locale: null,
  };
  @state() private locales: Array<{ code: string; label: string }> = [];
  @state() private venueLocale = "en-GB";
  @state() private localesReady = false;
  @state() private localeLoadError: { error: unknown } | null = null;
  #localeGeneration = 0;
  readonly #feedback = new FormFeedback(this);
  #personId: string | null = null;
  #scope?: DraftScope<PersonEditDetails>;
  #leave?: LeaveCoordinator;
  #baseline?: PersonEditDetails;

  get roleWriteInProgress(): boolean {
    return this.jobRolesBusy || this.accessRolesBusy;
  }

  readonly #beforeClose = async (reason: LeaveReason): Promise<boolean> =>
    !this.busy &&
    !this.roleWriteInProgress &&
    (await this.#leave!.request({
      scopes: [this, this.#jobScopeId, this.#accessScopeId],
      reason,
      proceed() {},
    })) === "proceeded";

  override connectedCallback(): void {
    super.connectedCallback();
    this.requestUpdate();
  }

  override disconnectedCallback(): void {
    this.#localeGeneration++;
    this.#scope?.dispose();
    this.#scope = undefined;
    this.#leave = undefined;
    this.#disposeJobRoles();
    this.#disposeAccessRoles();
    super.disconnectedCallback();
  }

  override willUpdate(changed: PropertyValues<this>): void {
    const personChanged = changed.has("person") && this.person?.personId !== this.#personId;
    if (personChanged) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#disposeJobRoles();
      this.#disposeAccessRoles();
      this.jobRoles = [];
      this.jobRoleIds = [];
      this.accessRoles = [];
      this.accessRoleIds = [];
      this.locales = [];
      this.venueLocale = "";
      this.#loadPerson();
    }
    if (!this.open || !this.person) {
      this.#localeGeneration++;
      this.localesReady = false;
      this.localeLoadError = null;
    } else if (this.api && (personChanged || changed.has("open") || changed.has("api")))
      void this.#loadLocales();
    if (!this.open || !this.person || !this.canManageSchedule) this.#disposeJobRoles();
    else if (
      this.api &&
      (personChanged ||
        changed.has("open") ||
        changed.has("api") ||
        changed.has("canManageSchedule"))
    )
      void this.#loadJobRoles();
    if (!this.open || !this.person || !this.canAdminister) this.#disposeAccessRoles();
    else if (
      this.api &&
      (personChanged || changed.has("open") || changed.has("api") || changed.has("canAdminister"))
    )
      void this.#loadAccessRoles();
    if (changed.has("error")) this.#feedback.newRefusal();
    if (changed.has("open") && this.open) {
      this.#feedback.reset();
    }
    if (!this.open || !this.person) {
      this.#scope?.dispose();
      this.#scope = undefined;
      this.#leave = undefined;
      this.#baseline = undefined;
    } else if (this.isConnected && !this.#scope) {
      this.#baseline ??= this.#submissionValue();
      const { coordinator, scope } = draftScopeFor<PersonEditDetails>(this, {
        id: this,
        current: () => this.#submissionValue(),
        snapshot: (value) => ({ ...value }),
        equal: sameValue,
        restore: (value) => {
          this.details = { ...value };
        },
      });
      this.#leave = coordinator;
      this.#scope = scope;
      scope.commit(this.#baseline);
    }
  }

  override updated(changed: PropertyValues<this>): void {
    if (changed.has("error") && this.#refusedField() !== undefined)
      void focusFirstInvalid(this.shadowRoot!);
  }

  #refusedField(): string | undefined {
    return this.error === "locale.unsupported" || this.errorField === "locale"
      ? "locale"
      : refusedField(this.error, this.errorField);
  }

  readonly #languages = new FirstListRead(
    this,
    () => !!this.api && this.open && !!this.person && !this.localesReady && !this.localeLoadError,
  );
  readonly #jobs = new FirstListRead(
    this,
    () =>
      !!this.api &&
      this.open &&
      !!this.person &&
      this.canManageSchedule &&
      !this.jobRolesLoaded &&
      !this.jobRolesError,
  );
  readonly #access = new FirstListRead(
    this,
    () =>
      !!this.api &&
      this.open &&
      !!this.person &&
      this.canAdminister &&
      !this.accessRolesLoaded &&
      !this.accessRolesError,
  );

  #readNotice(
    read: FirstListRead,
    failure: { error: unknown } | null,
    retry: () => Promise<void>,
    subject: string,
  ) {
    if (failure) {
      if (!isUnreachableReadError(failure.error))
        return dashboardReadNotice(failure.error, retry, subject);
      const languages = isUnreachableReadError(this.localeLoadError?.error);
      const jobs =
        this.canManageSchedule &&
        !this.jobRolesLoaded &&
        isUnreachableReadError(this.jobRolesError?.error);
      const access =
        this.canAdminister &&
        !this.accessRolesLoaded &&
        isUnreachableReadError(this.accessRolesError?.error);
      if (read !== (languages ? this.#languages : jobs ? this.#jobs : this.#access)) return nothing;
      return dashboardReadNotice(failure.error, () =>
        Promise.all([
          languages && this.#loadLocales(),
          jobs && this.#loadJobRoles(),
          access && this.#loadAccessRoles(true),
        ]),
      );
    }
    return [this.#languages, this.#jobs, this.#access].find(
      (candidate) => candidate.view === "waiting",
    ) === read
      ? firstReadNotice("waiting", readStateCopy(currentLocale()), undefined, true)
      : nothing;
  }

  async #loadLocales(): Promise<void> {
    const generation = ++this.#localeGeneration;
    this.localesReady = false;
    this.localeLoadError = null;
    try {
      const value = await (this.api!.background ?? this.api!).getLocales();
      if (generation !== this.#localeGeneration || !this.isConnected || !this.open) return;
      this.locales = value.locales;
      this.venueLocale = value.venueDefault;
      this.localesReady = true;
    } catch (error) {
      if (generation === this.#localeGeneration && this.isConnected && this.open)
        this.localeLoadError = { error };
    }
  }

  #refused(): Record<string, string> {
    if (!this.error) return {};
    const refused = {
      [this.#refusedField() ?? "_form"]: codeMessage(this.error),
    };
    return this.#feedback.remaining(refused);
  }

  #errors(): Record<string, string> {
    return { ...this.#refused(), ...(this.#feedback.attempted ? this.#validate() : {}) };
  }

  #loadPerson(): void {
    const person = this.person;
    this.#personId = person?.personId ?? null;
    this.#baseline = undefined;
    this.details = {
      displayName: person?.displayName ?? "",
      firstNames: person?.firstNames ?? "",
      lastNames: person?.lastNames ?? "",
      telephone: person?.telephone ?? null,
      email: person?.email ?? "",
      status: person?.status ?? "pending",
      locale: person?.locale ?? null,
    };
    this.#feedback.reset();
  }

  #change(field: EditableField | "telephone", event: CustomEvent<{ value: string }>): void {
    event.stopPropagation();
    const value = event.detail.value;
    const prevDisplayName = this.details.displayName;
    if (field === "firstNames" || field === "lastNames") {
      const next = { ...this.details, [field]: value };
      // Auto-fill the display name only while it still matches the generated form, so it resumes
      // generating after the field is cleared.
      next.displayName = deriveDisplayName(
        this.details.displayName,
        this.details.firstNames,
        this.details.lastNames,
        next.firstNames,
        next.lastNames,
      );
      this.details = next;
    } else {
      this.details = { ...this.details, [field]: field === "telephone" ? value || null : value };
    }
    this.#feedback.dismiss(
      field,
      ...(this.details.displayName !== prevDisplayName ? ["displayName"] : []),
    );
    this.#scope?.changed();
  }

  #validate(): Partial<Record<EditableField | "telephone", string>> {
    const errors: Partial<Record<EditableField | "telephone", string>> = {};
    if (this.details.firstNames.trim() === "") errors.firstNames = t("form.first_names_required");
    if (this.details.lastNames.trim() === "") errors.lastNames = t("form.last_names_required");
    if (this.details.displayName.trim() === "") {
      errors.displayName = t("form.display_name_required");
    }
    if (this.details.email.trim() === "") errors.email = t("form.email_required");
    else if (!isValidEmail(this.details.email.trim())) {
      errors.email = codeMessage("person.email_invalid");
    }
    if (this.details.locale !== null && !isSupportedLocale(this.details.locale))
      errors.locale = codeMessage("locale.unsupported");
    const tel = this.details.telephone?.trim() ?? "";
    if (tel && tel !== this.#baseline?.telephone && !isValidVenueTelephone(tel, this.venueCountry))
      errors.telephone = codeMessage("person.telephone_invalid");
    return errors;
  }

  #save(event: Event): void {
    event.stopPropagation();
    if (this.busy || saveActionState(this.#scope).unchanged) return;
    this.#feedback.press("_form");
    if (Object.keys(this.#validate()).length > 0) {
      void this.#feedback.focus(this.shadowRoot!);
      return;
    }
    this.#emit("save-person", { ...this.#submissionValue() });
  }

  #submissionValue(): PersonEditDetails {
    return {
      displayName: this.details.displayName.trim(),
      firstNames: this.details.firstNames.trim(),
      lastNames: this.details.lastNames.trim(),
      telephone: this.details.telephone?.trim() || null,
      email: this.details.email.trim(),
      status: this.details.status,
      locale: this.details.locale,
    };
  }

  closeSaved(submitted: PersonEditDetails): boolean {
    this.#baseline = { ...submitted };
    this.#scope?.commit(submitted);
    return this.closeIfUnchanged();
  }

  closeIfUnchanged(): boolean {
    if (this.#scope?.isDirty() || this.#jobScope?.isDirty() || this.#accessScope?.isDirty())
      return false;
    this.shadowRoot!.querySelector("wt-modal")!.closeAfter("saved");
    this.#reportClose();
    return true;
  }

  #cancel(event: Event): void {
    event.stopPropagation();
    if (this.busy || !this.open) return;
    if (this.#leave) void this.shadowRoot!.querySelector("wt-modal")!.requestClose("cancel");
    else this.#reportClose();
  }

  #reportClose(): void {
    if (!this.open) return;
    this.open = false;
    this.#loadPerson();
    this.#emit("wt-close");
  }

  #emit(type: string, detail: Record<string, unknown> = {}): void {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  #disposeJobRoles(): void {
    this.#jobRead++;
    this.#jobScope?.dispose();
    this.#jobScope = undefined;
    this.jobRolesLoaded = false;
  }

  async #loadJobRoles(): Promise<void> {
    const read = ++this.#jobRead;
    this.jobRolesLoaded = false;
    this.jobRolesError = null;
    try {
      const roles = await this.api!.listJobRoles();
      if (read !== this.#jobRead) return;
      this.jobRoles = roles;
      this.jobRoleIds = roles
        .filter((r) => r.holderIds.includes(this.person!.personId))
        .map((r) => r.id)
        .sort();
      this.#expectedJobRoleIds = [...this.jobRoleIds];
      this.#jobScope?.dispose();
      const { scope } = draftScopeFor<string[]>(this, {
        id: this.#jobScopeId,
        current: () => this.jobRoleIds,
        snapshot: (value) => [...value],
        equal: (a, b) => sameValue([...a].sort(), [...b].sort()),
        restore: (value) => {
          this.jobRoleIds = [...value];
        },
      });
      this.#jobScope = scope;
      scope.commit(this.jobRoleIds);
      this.jobRolesLoaded = true;
    } catch (error) {
      if (read === this.#jobRead) this.jobRolesError = { error };
    }
  }

  async #saveJobRoles(event: Event): Promise<void> {
    event.stopPropagation();
    if (
      !this.jobRolesLoaded ||
      this.jobRolesBusy ||
      this.busy ||
      saveActionState(this.#jobScope).unchanged
    )
      return;
    const submitted = [...this.jobRoleIds];
    this.jobRolesBusy = true;
    this.jobRolesError = null;
    try {
      const { staffRoleIds } = await this.api!.setPersonJobRoles(
        this.person!.personId,
        submitted,
        this.#expectedJobRoleIds,
      );
      this.#expectedJobRoleIds = [...staffRoleIds];
      this.jobRoleIds = [...staffRoleIds];
      this.#jobScope?.commit(staffRoleIds);
    } catch (error) {
      this.jobRolesError = { error };
    } finally {
      this.jobRolesBusy = false;
    }
  }

  #jobRolesEditor() {
    if (!this.canManageSchedule) return nothing;
    const save = saveActionState(this.#jobScope);
    return html`<section
      class="fields job-roles"
      data-test="job-roles"
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save-job-roles]"))}
    >
      <div class="lookup">
        <wt-combobox
          multiple
          name="jobRoles"
          label=${t("person.job_roles")}
          hint=${t("person.job_roles_hint")}
          .values=${this.jobRoleIds}
          .options=${this.jobRoles.map((r) => ({ value: r.id, label: r.name }))}
          ?disabled=${!this.jobRolesLoaded || this.busy || this.jobRolesBusy}
          @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
            event.stopPropagation();
            this.jobRoleIds = [...event.detail.values].sort();
            this.#jobScope?.changed();
          }}
        ></wt-combobox>
        ${this.#jobs.view !== "quiet" ? html`<wt-placeholder></wt-placeholder>` : nothing}
      </div>
      ${this.jobRolesLoaded ? nothing : this.#readNotice(this.#jobs, this.jobRolesError, () => this.#loadJobRoles(), t("device_profiles.roles_load_failed"))}
      <wt-form-actions
        data-test="job-role-actions"
        .error=${this.jobRolesLoaded && this.jobRolesError ? codeMessage(codeOf(this.jobRolesError.error)) : ""}
      >
        ${this.jobRolesLoaded && this.jobRolesError ? html`<wt-button slot="cancel" data-test="reload-job-roles" variant="secondary" ?disabled=${this.jobRolesBusy} @click=${() => void this.#loadJobRoles()}>${t("person.reload_job_roles")}</wt-button>` : nothing}
        <wt-button
          data-test="save-job-roles"
          variant=${save.variant}
          ?disabled=${!this.jobRolesLoaded || save.unchanged || this.busy || this.jobRolesBusy}
          @click=${(event: Event) => void this.#saveJobRoles(event)}
          >${t("person.save_job_roles")}</wt-button
        >
      </wt-form-actions>
    </section>`;
  }

  #canGrant(role: AccessRole): boolean {
    return (
      this.viewerAdmin ||
      (role.builtInKey !== "admin" &&
        role.permissions.every((permission) => this.viewerPermissions.includes(permission)))
    );
  }

  #disposeAccessRoles(): void {
    this.#accessRead++;
    this.#accessScope?.dispose();
    this.#accessScope = undefined;
    this.accessRolesLoaded = false;
  }

  async #loadAccessRoles(reload = false): Promise<void> {
    const read = ++this.#accessRead;
    this.accessRolesLoaded = false;
    this.accessRolesError = null;
    try {
      const [roles, people] = await Promise.all([
        this.api!.listAccessRoles(),
        reload ? this.api!.listStaff() : Promise.resolve(null),
      ]);
      if (read !== this.#accessRead) return;
      this.accessRoles = roles;
      this.accessRoleIds = [
        ...(people?.find((p) => p.personId === this.person!.personId)?.roleIds ??
          this.person!.roleIds),
      ].sort();
      this.#expectedAccessRoleIds = [...this.accessRoleIds];
      this.#accessScope?.dispose();
      const { scope } = draftScopeFor<string[]>(this, {
        id: this.#accessScopeId,
        current: () => this.accessRoleIds,
        snapshot: (value) => [...value],
        equal: (a, b) => sameValue([...a].sort(), [...b].sort()),
        restore: (value) => {
          this.accessRoleIds = [...value];
        },
      });
      this.#accessScope = scope;
      scope.commit(this.accessRoleIds);
      this.accessRolesLoaded = true;
    } catch (error) {
      if (read === this.#accessRead) this.accessRolesError = { error };
    }
  }

  async #saveAccessRoles(event: Event): Promise<void> {
    event.stopPropagation();
    if (
      !this.accessRolesLoaded ||
      this.accessRolesBusy ||
      this.busy ||
      saveActionState(this.#accessScope).unchanged
    )
      return;
    const submitted = [...this.accessRoleIds];
    this.accessRolesBusy = true;
    this.accessRolesError = null;
    try {
      const { roleIds } = await this.api!.setPersonAccessRoles(
        this.person!.personId,
        submitted,
        this.#expectedAccessRoleIds,
      );
      this.#expectedAccessRoleIds = [...roleIds];
      if (sameValue(this.accessRoleIds, submitted)) this.accessRoleIds = [...roleIds];
      this.#accessScope?.commit(roleIds);
      this.person = { ...this.person!, roleIds: [...roleIds] };
      this.#emit("access-roles-saved", { personId: this.person.personId, roleIds: [...roleIds] });
    } catch (error) {
      this.accessRolesError = { error };
    } finally {
      this.accessRolesBusy = false;
    }
  }

  #accessRolesEditor() {
    if (!this.canAdminister) return nothing;
    const save = saveActionState(this.#accessScope);
    const changeable = this.accessRoles.filter((role) => this.#canGrant(role));
    const locked = this.accessRoleIds.filter((id) => !changeable.some((role) => role.id === id));
    return html`<section
      class="fields access-roles"
      data-test="access-roles"
      @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save-access-roles]"))}
    >
      <div class="lookup">
        <wt-combobox
          multiple
          name="accessRoles"
          label=${t("person.access_roles")}
          placeholder=${this.accessRolesLoaded ? t("person.no_access_role") : ""}
          searchPlaceholder=${t("categories.combobox_search")}
          noResultsLabel=${t("categories.combobox_no_results")}
          .values=${this.accessRoleIds}
          .options=${[
            ...changeable.map((role) => ({
              value: role.id,
              label: accessRoleName(role, this.accessRoles),
            })),
            ...locked.map((id) => {
              const role = this.accessRoles.find((entry) => entry.id === id);
              return {
                value: id,
                label: role ? accessRoleName(role, this.accessRoles) : id,
                disabled: true,
              };
            }),
          ]}
          ?disabled=${!this.accessRolesLoaded || this.busy || this.accessRolesBusy}
          @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
            event.stopPropagation();
            this.accessRoleIds = [...new Set([...locked, ...event.detail.values])].sort();
            this.#accessScope?.changed();
          }}
        ></wt-combobox>
        ${this.#access.view !== "quiet" ? html`<wt-placeholder></wt-placeholder>` : nothing}
      </div>
      ${this.accessRolesLoaded ? nothing : this.#readNotice(this.#access, this.accessRolesError, () => this.#loadAccessRoles(true), t("access_roles.load_error"))}
      <wt-form-actions
        data-test="access-role-actions"
        .error=${this.accessRolesLoaded && this.accessRolesError ? codeMessage(codeOf(this.accessRolesError.error)) : ""}
      >
        ${this.accessRolesLoaded && this.accessRolesError ? html`<wt-button slot="cancel" data-test="reload-access-roles" variant="secondary" ?disabled=${this.accessRolesBusy} @click=${() => void this.#loadAccessRoles(true)}>${t("person.reload_access_roles")}</wt-button>` : nothing}
        <wt-button
          data-test="save-access-roles"
          variant=${save.variant}
          ?disabled=${!this.accessRolesLoaded || save.unchanged || this.busy || this.accessRolesBusy}
          @click=${(event: Event) => void this.#saveAccessRoles(event)}
          >${t("person.save_access_roles")}</wt-button
        >
      </wt-form-actions>
    </section>`;
  }

  #statusOptions(person: PersonSummary): PersonSummary["status"][] {
    return person.status === "suspended" ? ["suspended"] : [person.status, "suspended"];
  }

  #input(
    testId: string,
    name: string,
    label: string,
    field: EditableField | "telephone",
    errors: Record<string, string>,
  ) {
    const value = this.details[field] ?? "";
    return html`
      <wt-input
        data-test=${testId}
        name=${name}
        autocomplete=${name === "telephone" ? "tel" : name}
        ?required=${field !== "telephone"}
        type=${field === "email" ? "email" : field === "telephone" ? "tel" : "text"}
        label=${label}
        .value=${value}
        error=${errors[field] ?? ""}
        ?disabled=${this.busy}
        ?readonly=${field === "email" && !this.canChangeEmail && this.person?.personId !== this.currentPersonId}
        @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change(field, event)}
      ></wt-input>
    `;
  }

  override render() {
    const person = this.person;
    const errors = this.#errors();
    const s = saveActionState(this.#scope);
    const fieldKeys = new Set(FIELDS.filter((key) => Boolean(errors[key])));
    const bottom = this.#feedback.message(errors, fieldKeys, invalidFieldsMessage);
    return html`
      <wt-modal
        size="standard"
        heading=${person ? `${t("action.edit")} ${person.displayName}` : t("person.edit")}
        .open=${this.open}
        .opener=${this.opener}
        .dismissible=${!this.busy && !this.roleWriteInProgress}
        .beforeClose=${this.#leave ? this.#beforeClose : undefined}
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.shadowRoot!.querySelector<HTMLElement>("[data-test=save]"))}
        @wt-close=${(event: Event) => {
          event.stopPropagation();
          this.#reportClose();
        }}
      >
        ${
          person
            ? html`
                <div class="fields">
                  ${this.#input(
                    "edit-first-names",
                    "given-name",
                    t("person.first_names"),
                    "firstNames",
                    errors,
                  )}
                  ${this.#input(
                    "edit-last-names",
                    "family-name",
                    t("person.last_names"),
                    "lastNames",
                    errors,
                  )}
                  ${this.#input(
                    "edit-display-name",
                    "nickname",
                    t("person.display_name"),
                    "displayName",
                    errors,
                  )}
                  ${this.#input("edit-email", "email", t("person.email"), "email", errors)}
                  ${this.#input("edit-telephone", "telephone", t("person.telephone"), "telephone", errors)}
                  <div class="lookup">
                    <wt-combobox
                      name="locale"
                      label=${t("profile.language")}
                      required
                      ?disabled=${this.busy || !this.localesReady}
                      search="auto"
                      searchPlaceholder=${t("categories.combobox_search")}
                      noResultsLabel=${t("categories.combobox_no_results")}
                      .options=${this.locales.map((locale) => ({ value: locale.code, label: locale.label }))}
                      .value=${this.details.locale ?? this.venueLocale}
                      error=${errors.locale ?? ""}
                      @wt-change=${(event: CustomEvent<{ value: string }>) => this.#change("locale", event)}
                    ></wt-combobox>
                    ${this.#languages.view !== "quiet" ? html`<wt-placeholder></wt-placeholder>` : nothing}
                  </div>
                  ${this.localesReady ? nothing : this.#readNotice(this.#languages, this.localeLoadError, () => this.#loadLocales(), t("content_languages.load_error"))}

                  <wt-combobox
                    ?preserve-order=${true /* Preserve account lifecycle. */}
                    data-test="edit-status"
                    name="status"
                    label=${t("person.status_label")}
                    required
                    search="auto"
                    searchPlaceholder=${t("categories.combobox_search")}
                    noResultsLabel=${t("categories.combobox_no_results")}
                    ?disabled=${this.busy || !this.canAdminister || person.personId === this.currentPersonId}
                    .options=${this.#statusOptions(person).map((status) => ({
                      value: status,
                      label: statusName(status),
                    }))}
                    .value=${this.details.status}
                    @wt-change=${(event: CustomEvent<{ value: string }>) => {
                      event.stopPropagation();
                      this.details = {
                        ...this.details,
                        status: event.detail.value as PersonEditDetails["status"],
                      };
                      this.#scope?.changed();
                    }}
                  ></wt-combobox>
                </div>
                ${this.#accessRolesEditor()} ${this.#jobRolesEditor()}
                ${
                  person.status === "pending" && this.canAdminister
                    ? html`<div class="actions">
                        <wt-button
                          data-test="resend-invitation"
                          variant="secondary"
                          ?disabled=${this.busy}
                          @click=${() => this.#emit("resend-invitation")}
                          >${t("person.resend_invitation")}</wt-button
                        >
                      </div>`
                    : nothing
                }
              `
            : nothing
        }
        <wt-form-actions slot="footer" .error=${person ? bottom : ""}>
          <wt-button
            slot="cancel"
            data-test="cancel"
            variant="secondary"
            ?disabled=${this.busy}
            @click=${(event: Event) => this.#cancel(event)}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            data-test="save"
            variant=${s.variant}
            ?disabled=${
              s.unchanged ||
              this.busy ||
              (this.#feedback.attempted && Object.keys(this.#validate()).length > 0)
            }
            @click=${(event: Event) => this.#save(event)}
            >${t("action.save")}</wt-button
          >
        </wt-form-actions>
      </wt-modal>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-person-edit": PersonEdit;
  }
}
