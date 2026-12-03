import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { ifDefined } from "lit/directives/if-defined.js";
import { saveFile, baseStyles, pageTitleStyles, TableRequestController } from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import "@waitron/ui/src/components/wt-input.js";
import { tableNoMatches } from "@waitron/dashboard-kit";
import { currentLocale, fill, t } from "../i18n/t.js";
import { accessRoleName, statusName } from "../i18n/domain.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import "../widgets/staff-list.js";
import type { EditPersonDetail } from "../widgets/staff-list.js";
import "../widgets/person-form.js";
import "../widgets/person-edit.js";
import type { DashboardApi } from "../api/client.js";
import type {
  AccessRole,
  PersonEditDetails,
  PersonSummary,
  PersonPageQuery,
} from "../api/staff-api.js";

@customElement("dashboard-staff-screen")
export class StaffScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
      :host {
        display: block;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--wt-space-3);
        margin-bottom: var(--wt-space-4);
      }
      .actions {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
      }
      .title {
        margin: 0;
        color: var(--wt-color-text);
      }
      .error {
        color: var(--wt-color-danger);
        margin-top: var(--wt-space-3);
      }
      .status {
        color: var(--wt-color-text);
        margin-top: var(--wt-space-3);
      }
      .filter-chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
        padding-block: var(--wt-space-2);
      }
      .download-error {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
      }
      .download-error p {
        margin: 0;
      }
    `,
  ];

  @property({ attribute: false }) api!: DashboardApi;
  readonly #queries = new DashboardQueries(
    this,
    () => this.api,
    (error) => this.#showReadError(error),
    () => {
      if (this.#readErrorShown) this.#showError(null);
    },
  );
  @property({ attribute: false }) venueCountry?: string;
  @property({ attribute: false }) currentPersonId: string | null = null;
  @property({ type: Boolean }) canAdminister = false;
  @property({ type: Boolean }) canChangeEmail = false;
  @property({ attribute: false }) viewerPermissions: string[] = [];
  @property({ attribute: false }) viewerRoleIds: string[] = [];
  @state() private accessRoles: AccessRole[] = [];
  @property({ type: Boolean }) canManageSchedule = false;
  @property({ type: Boolean }) canExportPersonalData = false;
  @state() private people: PersonSummary[] = [];
  @state() private paging = { page: 0, pageSize: 50, total: 0 };
  @state() private anyPeople = true;
  #sort?: Pick<PersonPageQuery, "sortKey" | "sortDirection">;
  #shownQuery?: Omit<PersonPageQuery, "page">;
  readonly #pages = new TableRequestController<Omit<PersonPageQuery, "page">>(
    this,
    async (query, page) => {
      try {
        await this.#queries.watch("listStaffPage", [{ ...query, page }], (value) => {
          this.#shownQuery = query;
          this.people = value.rows;
          this.paging = { page: value.page, pageSize: value.pageSize, total: value.total };
          this.anyPeople = value.anyPeople;
          if (this.#pages.query === query) this.#pages.move(value.page);
        });
      } catch {
        if (this.#pages.query === query && this.#shownQuery === query)
          this.#pages.page = this.paging.page;
        /* The query controller owns the read message and its recovery. */
      }
    },
  );
  @state() private formOpen = false;
  @state() private editingPerson: PersonSummary | null = null;
  @state() private editOpener: HTMLElement | null = null;
  @state() private editOpen = false;
  // List refreshes do not advance the form’s committed locale.
  #localeBaseline: string | null = null;
  @state() private errorKey: string | null = null;
  /** The refusal's `params.field`, read by the add and edit forms beside `errorKey`. */
  @state() private errorField: string | null = null;
  /** Whether `errorKey` is a read's failure, the only message the reads' recovery may clear. */
  #readErrorShown = false;
  @state() private invitationStatus:
    "sent" | "captured" | "unconfigured" | "throttled" | "reset_throttled" | null = null;
  @state() private search = "";
  @state() private roleFilter: string[] = [];
  @state() private statusFilter: "current" | "pending" | "active" | "suspended" | "all" = "current";

  @state() private rowAction: {
    person: PersonSummary;
    action: "reset-login" | "reset-pin" | "disable" | "reactivate" | "resend-invitation";
  } | null = null;
  @state() private rowBusy = false;

  @state() private downloadingPerson: PersonSummary | null = null;
  /** Kept apart from `errorKey`, which the edit and create dialogs' feet read. */
  @state() private downloadFailure: { code: string; name: string; reloaded: boolean } | null = null;
  #download = 0;

  async #onDownloadPersonData(event: CustomEvent<{ personId: string }>): Promise<void> {
    event.stopPropagation();
    if (this.downloadingPerson !== null || !this.canExportPersonalData) return;
    const person = this.people.find((person) => person.personId === event.detail.personId);
    if (person === undefined) return;
    const download = ++this.#download;
    this.downloadingPerson = person;
    this.downloadFailure = null;
    try {
      const file = await this.api.downloadPersonalData(person.personId);
      if (this.#download !== download) return;
      saveFile(file.blob, file.fileName ?? "personal-data.zip");
    } catch (error) {
      if (this.#download !== download) return;
      const code = codeOf(error);
      this.downloadFailure = { code, name: person.displayName, reloaded: false };
      if (code === "person.not_found" && (await this.#load()) && this.#download === download)
        this.downloadFailure = { ...this.downloadFailure, reloaded: true };
    } finally {
      if (this.#download === download) this.downloadingPerson = null;
    }
  }

  #renderDownloadLines() {
    if (this.downloadingPerson !== null)
      return html`<p class="status" role="status" data-test="download-data-status">
        ${fill("staff.data_copy_busy", { name: this.downloadingPerson.displayName })}
      </p>`;
    const failure = this.downloadFailure;
    if (failure === null) return nothing;
    // person.not_found: only first setup's import deletes persons, before Users can open.
    const text =
      failure.code === "authorization.not_permitted"
        ? fill("staff.data_copy_not_permitted", { name: failure.name })
        : failure.code === "person.not_found"
          ? fill(
              failure.reloaded
                ? "staff.data_copy_not_found"
                : "staff.data_copy_not_found_unreloaded",
              { name: failure.name },
            )
          : codeMessage(failure.code);
    return html`<div class="error download-error" role="alert" data-test="download-data-error">
      <p data-test="download-data-error-text">${text}</p>
      ${
        failure.code === "authorization.not_permitted"
          ? html`<wt-button
              data-test="admin-sign-in"
              @click=${() =>
                this.dispatchEvent(
                  new CustomEvent("admin-sign-in", { bubbles: true, composed: true }),
                )}
              >${t("staff.sign_in_as_admin")}</wt-button
            >`
          : nothing
      }
    </div>`;
  }

  #showInvitation(
    result: Awaited<ReturnType<DashboardApi["resendInvitation"]>>,
    reset = false,
  ): void {
    this.invitationStatus =
      result.problem === "email.unconfigured"
        ? "unconfigured"
        : result.delivery === "captured"
          ? "captured"
          : result.invitationSent
            ? "sent"
            : reset
              ? "reset_throttled"
              : "throttled";
  }

  #onRowAction(event: CustomEvent<{ personId: string; action: string }>): void {
    event.stopPropagation();
    if (this.rowBusy || !this.canAdminister) return;
    const person = this.people.find((person) => person.personId === event.detail.personId);
    const action = event.detail.action;
    if (
      !person ||
      !["reset-login", "reset-pin", "disable", "reactivate", "resend-invitation"].includes(action)
    )
      return;
    if (action === "disable" && person.personId === this.currentPersonId) return;
    this.#closeEdit();
    this.formOpen = false;
    this.#showError(null);
    this.invitationStatus = null;
    this.rowAction = { person, action: action as NonNullable<typeof this.rowAction>["action"] };
  }

  async #confirmRowAction(): Promise<void> {
    if (this.rowAction === null || this.rowBusy || !this.canAdminister) return;
    const { person, action } = this.rowAction;
    if (action === "disable" && person.personId === this.currentPersonId) return;
    this.rowBusy = true;
    this.#showError(null);
    try {
      const result = await (action === "reset-login"
        ? this.api.resetLogin(person.personId)
        : action === "reset-pin"
          ? this.api.resetPin(person.personId)
          : action === "disable"
            ? this.api.deactivatePerson(person.personId)
            : action === "reactivate"
              ? this.api.reactivatePerson(person.personId)
              : this.api.resendInvitation(person.personId));
      if (result) this.#showInvitation(result, action === "reset-login");
      this.rowAction = null;
      await this.#load();
    } catch (error) {
      this.#fail(error);
    } finally {
      this.rowBusy = false;
    }
  }

  // Set before awaiting so two clicks cannot create two people.
  #creating = false;

  #editing = false;

  #requestPage(): void {
    if (this.#sort === undefined) return;
    this.#pages.setQuery({
      search: this.search,
      roleIds: [...this.roleFilter].sort(),
      status: this.statusFilter,
      ...this.#sort,
      locale: currentLocale(),
    });
  }

  protected override updated(): void {
    this.#requestPage();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#showError(null);
    void this.#load(this.#pages.query !== undefined);
  }

  override disconnectedCallback(): void {
    this.#download++;
    this.downloadingPerson = null;
    super.disconnectedCallback();
  }

  #newestLoad: Promise<boolean> | null = null;

  /** Resolves whether the list now shown was read. The query controller settles a watch a newer
   * one replaced without reading, so a replaced load answers with the newest load's result. */
  #load(refresh = true): Promise<boolean> {
    const load: Promise<boolean> = this.#readList(refresh).then((read) =>
      this.#newestLoad === load ? read : this.#newestLoad!,
    );
    this.#newestLoad = load;
    return load;
  }

  async #readList(refresh: boolean): Promise<boolean> {
    if (this.#readErrorShown) this.#showError(null);
    try {
      await this.#queries.watch("listAccessRoles", [], (value) => {
        this.accessRoles = value;
      });
      if (refresh) await this.#pages.reload();
      return !this.#queries.failing("listStaffPage");
    } catch (error) {
      this.#showReadError(error);
      return false;
    }
  }

  #showError(code: string | null, field: string | null = null, fromRead = false): void {
    this.errorKey = code;
    this.errorField = field;
    this.#readErrorShown = fromRead;
  }

  #fail(error: unknown, fromRead = false): void {
    const field = (error as { params?: { field?: unknown } } | null)?.params?.field;
    this.#showError(codeOf(error), typeof field === "string" ? field : null, fromRead);
  }

  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.errorKey === null || this.#readErrorShown) this.#fail(error, true);
  }

  /** The add button that opened the create form, which the closing dialog hands focus back to. */
  #addOpener: HTMLElement | null = null;

  #openForm(): void {
    if (!this.canAdminister) return;
    this.rowAction = null;
    this.#showError(null);
    this.invitationStatus = null;
    this.#closeEdit(); // the two dialogs are mutually exclusive (both are modal)
    this.formOpen = true;
  }

  /** Clears `editingPerson` too, so a closed dialog leaves no stale target for `#editWith`. */
  #closeEdit(): void {
    this.editOpen = false;
    this.editingPerson = null;
    this.#localeBaseline = null;
  }

  #onEditPerson(event: CustomEvent<EditPersonDetail>): void {
    event.stopPropagation();
    const person = this.people.find((p) => p.personId === event.detail.personId);
    if (person === undefined) return;
    this.rowAction = null;
    this.#showError(null);
    this.invitationStatus = null;
    this.formOpen = false;
    this.editingPerson = person;
    this.editOpener = event.detail.opener ?? null;
    this.#localeBaseline = person.locale ?? null;
    this.editOpen = true;
  }

  async #runEditAction(id: string, action: () => Promise<void>): Promise<void> {
    if (this.#editing) return;
    this.#editing = true;
    this.requestUpdate();
    this.#showError(null);
    try {
      await action();
      await this.#load();
      if (this.editingPerson) {
        const id = this.editingPerson.personId;
        this.editingPerson = this.people.find((p) => p.personId === id) ?? this.editingPerson;
      }
    } catch (error) {
      if (this.editingPerson?.personId === id) this.#fail(error);
    } finally {
      this.#editing = false;
      this.requestUpdate();
    }
  }

  #onSavePerson(event: CustomEvent<PersonEditDetails>): void {
    event.stopPropagation();
    this.#editWith(async (id) => {
      const locale = event.detail.locale === this.#localeBaseline ? undefined : event.detail.locale;
      await this.api.savePerson(id, { ...event.detail, locale });
      if (this.editingPerson?.personId === id) {
        this.#localeBaseline = event.detail.locale;
        this.editingPerson = { ...this.editingPerson, ...event.detail };
        this.shadowRoot!.querySelector("dashboard-person-edit")!.closeSaved(event.detail);
      }
    });
  }

  async #onResendInvitation(event: Event): Promise<void> {
    event.stopPropagation();
    const personId = this.editingPerson?.personId;
    if (personId === undefined || this.#editing) return;
    this.#editing = true;
    this.requestUpdate();
    this.#showError(null);
    this.invitationStatus = null;
    try {
      const result = await this.api.resendInvitation(personId);
      if (this.editingPerson?.personId !== personId) return;
      this.#showInvitation(result);
      this.shadowRoot!.querySelector("dashboard-person-edit")!.closeIfUnchanged();
    } catch (error) {
      if (this.editingPerson?.personId === personId) this.#fail(error);
    } finally {
      this.#editing = false;
      this.requestUpdate();
    }
  }

  #editWith(action: (id: string) => Promise<void>): void {
    const id = this.editingPerson?.personId;
    if (id === undefined) return;
    void this.#runEditAction(id, () => action(id));
  }

  async #onCreatePerson(
    event: CustomEvent<{
      displayName: string;
      firstNames: string;
      lastNames: string;
      telephone: string | null;
      roleIds: string[];
      email: string;
    }>,
  ): Promise<void> {
    event.stopPropagation();
    if (this.#creating) return;
    this.#creating = true;
    this.requestUpdate();
    this.#showError(null);
    try {
      const result = await this.api.createPerson(event.detail);
      this.#showInvitation(result);
      const closed = this.shadowRoot!.querySelector("dashboard-person-form")!.closeSaved(
        event.detail,
      );
      const opener = this.#addOpener;
      if (closed) this.formOpen = false;
      await this.#load();
      await this.updateComplete;
      // The empty table's add button is gone once the person it made is listed.
      if (closed && opener?.isConnected === false)
        this.renderRoot.querySelector<HTMLElement>(".header [data-test=add]")?.focus();
    } catch (error) {
      const code = codeOf(error);
      const email = event.detail.email.trim().toLocaleLowerCase();
      let people = this.people;
      if (code === "person.email_taken") {
        try {
          people = await this.api.listStaff();
        } catch {
          /* Keep the original field refusal. */
        }
      }
      const inactive =
        code === "person.email_taken"
          ? people.find(
              (person) =>
                person.status === "suspended" && person.email?.toLocaleLowerCase() === email,
            )
          : undefined;
      if (inactive) {
        this.formOpen = false;
        this.editingPerson = inactive;
        this.#localeBaseline = inactive.locale ?? null;
        this.editOpen = true;
      } else {
        this.#fail(error);
      }
    } finally {
      this.#creating = false;
      this.requestUpdate();
    }
  }

  #renderAdd(slot?: "empty-action") {
    if (!this.canAdminister) return nothing;
    return html`<wt-button
      variant="primary"
      data-test="add"
      slot=${ifDefined(slot)}
      @click=${(event: Event) => {
        this.#addOpener = event.currentTarget as HTMLElement;
        this.#openForm();
      }}
      >${t("staff.add_user")}</wt-button
    >`;
  }

  #filterChip(key: "roles" | "status", value: string, clear: () => void) {
    const filter = t(key === "roles" ? "staff.filter_role" : "staff.filter_status");
    const text = `${filter}: ${value}`;
    return html`<wt-button
      variant="secondary"
      data-chip=${key}
      aria-label=${`${text}, ${fill("staff.remove_filter", { filter })}`}
      @click=${async () => {
        clear();
        await this.updateComplete;
        const next = this.renderRoot.querySelector<HTMLElement>("[data-chip]");
        if (next) next.focus();
        else
          this.renderRoot
            .querySelector("dashboard-staff-list")
            ?.shadowRoot?.querySelector("wt-data-table")
            ?.shadowRoot?.querySelector<HTMLButtonElement>(".filters-trigger")
            ?.focus();
      }}
      >${text} ×</wt-button
    >`;
  }

  override render() {
    // Adding a missing email needs `person.email`, which the built-in Manager role lacks.
    const emailNeedsAdmin =
      this.rowAction !== null && this.errorKey === "person.email_missing" && !this.canChangeEmail;
    return html`
      <div class="header">
        <h1 class="title">${t("staff.title")}</h1>
        <div class="actions">${this.#renderAdd()}</div>
      </div>
      <dashboard-staff-list
        .accessRoles=${this.accessRoles}
        .people=${this.people}
        .serverPaging=${this.paging}
        .externalFilterCount=${Number(this.roleFilter.length > 0) + Number(this.statusFilter !== "all")}
        @wt-filters-clear=${(event: Event) => {
          event.stopPropagation();
          this.roleFilter = [];
          this.statusFilter = "all";
        }}
        @wt-query-change=${(
          event: CustomEvent<Pick<PersonPageQuery, "sortKey" | "sortDirection">>,
        ) => {
          event.stopPropagation();
          this.#sort = { sortKey: event.detail.sortKey, sortDirection: event.detail.sortDirection };
          this.#requestPage();
        }}
        @wt-page-change=${(event: CustomEvent<{ page: number }>) => {
          event.stopPropagation();
          if (this.#pages.query !== this.#shownQuery) void this.#pages.reload();
          else this.#pages.move(event.detail.page);
        }}
        .searchTerm=${this.search}
        .emptyMessage=${!this.anyPeople ? t("staff.empty") : tableNoMatches()}
        .currentPersonId=${this.currentPersonId}
        .canAdminister=${this.canAdminister}
        .canExportPersonalData=${this.canExportPersonalData}
        .downloadingPersonId=${this.downloadingPerson?.personId ?? null}
        @download-person-data=${(event: CustomEvent<{ personId: string }>) =>
          void this.#onDownloadPersonData(event)}
        @person-action=${(event: CustomEvent<{ personId: string; action: string }>) => this.#onRowAction(event)}
        @edit-person=${(e: CustomEvent<EditPersonDetail>) => this.#onEditPerson(e)}
      >
        <wt-input
          slot="toolbar-search"
          data-test="search"
          name="search"
          type="search"
          variant="outlined"
          label=${t("staff.search")}
          placeholder=${t("staff.search")}
          clear-label=${t("home.clear_search")}
          .value=${this.search}
          @wt-change=${(event: CustomEvent<{ value: string }>) =>
            (this.search = event.detail.value)}
        ></wt-input>
        <wt-combobox
          slot="filters-start"
          data-test="role-filter"
          name="role-filter"
          label=${t("staff.filter_role")}
          search="auto"
          multiple
          placeholder=${t("staff.filter_all_roles")}
          .countLabel=${(count: number) => fill("person.access_roles_selected", { count: String(count) })}
          .options=${[...this.accessRoles].sort((a, b) => accessRoleName(a).localeCompare(accessRoleName(b), currentLocale())).map((role) => ({ value: role.id, label: accessRoleName(role) }))}
          .values=${this.roleFilter}
          @wt-change=${(event: CustomEvent<{ values: string[] }>) => {
            event.stopPropagation();
            this.roleFilter = [...event.detail.values];
          }}
        ></wt-combobox>
        <wt-combobox
          ?preserve-order=${true /* Preserve current/active/pending/suspended/all lifecycle. */}
          slot="filters-start"
          data-test="status-filter"
          name="status-filter"
          label=${t("staff.filter_status")}
          search="auto"
          .options=${[
            { value: "current", label: t("staff.filter_current") },
            { value: "active", label: statusName("active") },
            { value: "pending", label: statusName("pending") },
            { value: "suspended", label: statusName("suspended") },
            { value: "all", label: t("staff.filter_all_statuses") },
          ]}
          .value=${this.statusFilter}
          @wt-change=${(event: CustomEvent<{ value: string }>) =>
            (this.statusFilter = event.detail.value as typeof this.statusFilter)}
        >
          <wt-help-tooltip
            slot="help"
            mode="help-mode"
            data-test="status-filter-help"
            aria-label=${t("staff.filter_current_help_label")}
            >${t("staff.filter_current_help")}</wt-help-tooltip
          >
        </wt-combobox>
        ${
          this.roleFilter.length > 0 || this.statusFilter !== "all"
            ? html`<div slot="toolbar-bottom" class="filter-chips">
                ${
                  this.roleFilter.length > 0
                    ? this.#filterChip(
                        "roles",
                        this.accessRoles
                          .filter((role) => this.roleFilter.includes(role.id))
                          .map((role) => accessRoleName(role))
                          .sort((a, b) => a.localeCompare(b, currentLocale()))
                          .join(", "),
                        () => {
                          this.roleFilter = [];
                        },
                      )
                    : nothing
                }
                ${
                  this.statusFilter !== "all"
                    ? this.#filterChip(
                        "status",
                        this.statusFilter === "current"
                          ? t("staff.filter_current")
                          : statusName(this.statusFilter),
                        () => {
                          this.statusFilter = "all";
                        },
                      )
                    : nothing
                }
              </div>`
            : nothing
        }
        ${!this.anyPeople ? this.#renderAdd("empty-action") : nothing}</dashboard-staff-list
      >
      ${
        this.errorKey && !this.editOpen && !this.formOpen && this.rowAction === null
          ? html`<p class="error" role="alert">${codeMessage(this.errorKey)}</p>`
          : nothing
      }
      ${this.#renderDownloadLines()}
      ${
        this.invitationStatus
          ? html`<p class="status" role="status" data-test="invitation-status">
              ${t(`staff.invitation_${this.invitationStatus}`)}
            </p>`
          : nothing
      }
      <wt-dialog
        heading=${this.rowAction?.person.displayName ?? ""}
        .open=${this.rowAction !== null}
        @wt-close=${() => {
          this.rowAction = null;
        }}
      >
        ${
          this.rowAction
            ? html`<p>
                ${t(
                  this.rowAction.action === "reset-login"
                    ? "person.confirm_reset_login"
                    : this.rowAction.action === "reset-pin"
                      ? "person.confirm_reset_pin"
                      : this.rowAction.action === "disable"
                        ? "person.confirm_disable"
                        : this.rowAction.action === "reactivate"
                          ? "person.confirm_enable"
                          : "person.resend_invitation",
                )}
              </p>`
            : nothing
        }
        ${
          emailNeedsAdmin
            ? html`<wt-button
                data-test="row-admin-sign-in"
                @click=${() =>
                  this.dispatchEvent(
                    new CustomEvent("admin-sign-in", { bubbles: true, composed: true }),
                  )}
                >${t("staff.sign_in_as_admin")}</wt-button
              >`
            : nothing
        }
        <wt-form-actions
          slot="footer"
          .error=${
            this.rowAction && this.errorKey
              ? emailNeedsAdmin
                ? t("staff.email_missing_needs_admin")
                : this.rowAction.action === "reactivate" &&
                    this.errorKey === "person.display_name_taken"
                  ? t("staff.reactivate_name_taken")
                  : codeMessage(this.errorKey)
              : ""
          }
        >
          <wt-button
            slot="cancel"
            ?disabled=${this.rowBusy}
            @click=${() => {
              this.rowAction = null;
            }}
            >${t("action.cancel")}</wt-button
          >
          <wt-button
            data-test="confirm-row-action"
            variant="primary"
            .loading=${this.rowBusy}
            @click=${() => void this.#confirmRowAction()}
            >${t("action.continue")}</wt-button
          >
        </wt-form-actions>
      </wt-dialog>
      <dashboard-person-form
        .venueCountry=${this.venueCountry}
        .accessRoles=${this.accessRoles}
        .viewerPermissions=${this.viewerPermissions}
        .viewerAdmin=${this.accessRoles.some((role) => role.builtInKey === "admin" && this.viewerRoleIds.includes(role.id))}
        .busy=${this.#creating}
        .open=${this.formOpen}
        .error=${this.formOpen ? this.errorKey : null}
        .errorField=${this.errorField}
        @create-person=${(
          e: CustomEvent<{
            displayName: string;
            firstNames: string;
            lastNames: string;
            telephone: string | null;
            roleIds: string[];
            email: string;
          }>,
        ) => void this.#onCreatePerson(e)}
        @wt-close=${() => (this.formOpen = false)}
      ></dashboard-person-form>
      <dashboard-person-edit
        .venueCountry=${this.venueCountry}
        .canChangeEmail=${this.canChangeEmail}
        .viewerPermissions=${this.viewerPermissions}
        .viewerAdmin=${this.accessRoles.some((role) => role.builtInKey === "admin" && this.viewerRoleIds.includes(role.id))}
        @access-roles-saved=${(event: CustomEvent<{ personId: string; roleIds: string[] }>) => {
          const { personId, roleIds } = event.detail;
          this.people = this.people.map((person) =>
            person.personId === personId ? { ...person, roleIds } : person,
          );
          if (this.editingPerson?.personId === personId)
            this.editingPerson = { ...this.editingPerson, roleIds };
          void this.#load();
        }}
        .api=${this.api}
        .canManageSchedule=${this.canManageSchedule}
        .busy=${this.#editing}
        .person=${this.editingPerson}
        .opener=${this.editOpener}
        .currentPersonId=${this.currentPersonId}
        .canAdminister=${this.canAdminister}
        .open=${this.editOpen}
        .error=${this.editOpen ? this.errorKey : null}
        .errorField=${this.errorField}
        @save-person=${(e: CustomEvent<PersonEditDetails>) => this.#onSavePerson(e)}
        @resend-invitation=${(e: Event) => void this.#onResendInvitation(e)}
        @wt-close=${() => this.#closeEdit()}
      ></dashboard-person-edit>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-staff-screen": StaffScreen;
  }
}
