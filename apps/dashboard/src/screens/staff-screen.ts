import { StaffContractStep } from "./staff-contract-step.js";
import type { DashboardRequest } from "@waitron/dashboard-kit";
import { divertToPhone } from "@waitron/ui/src/phone-action.js";
import { ListRefusalActions } from "@waitron/ui/src/list-refusal-actions.js";
import { DashboardQueries } from "../api/query-controller.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  formMessage,
  formMessageStyles,
  saveFile,
  baseStyles,
  pressLinkOnSpace,
  pageTitleStyles,
  TableRequestController,
  navigationGuardFor,
  UrlStateController,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-banner.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-input.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { isUnreachableReadError, readFailureText, tableNoMatches } from "@waitron/dashboard-kit";
import { currentLocale, fill, t } from "../i18n/t.js";
import { codeMessage, codeOf } from "../i18n/codes.js";
import "../widgets/staff-list.js";
import type { EditPersonDetail } from "../widgets/staff-list.js";
import "../widgets/person-form.js";
import "../widgets/person-edit.js";
import type { DashboardApi } from "../api/client.js";
import type {
  AccessRole,
  PersonChanges,
  PersonSummary,
  PersonPageQuery,
} from "../api/staff-api.js";

import { titleRowStyles } from "../widgets/title-row.js";
import { dashboardReadNoticeStyles } from "../widgets/dashboard-read-notice.js";
import { dashboardPath } from "../navigation.js";
import { pageToast, pageToastStyles, syncPageToast } from "../widgets/page-toast.js";
import { StaffAddress } from "./staff-address.js";

const rowLabels = {
  "reset-login": "person.reset_login",
  "reset-pin": "person.reset_pin",
  disable: "person.disable",
  reactivate: "person.enable_and_invite",
  "resend-invitation": "person.resend_invitation",
} as const;

@customElement("dashboard-staff-screen")
export class StaffScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageToastStyles,
    pageTitleStyles,
    titleRowStyles,
    dashboardReadNoticeStyles,
    ListRefusalActions.styles,
    formMessageStyles,
    css`
      :host {
        display: block;
      }
      .download-refusal {
        --wt-form-message-margin: var(--wt-space-1) 0 var(--wt-space-3);
        padding-block-end: var(--wt-space-3);
      }
      .actions {
        display: flex;
        align-items: center;
        gap: var(--wt-space-3);
      }
      [slot="toolbar-bottom"] .actions,
      [slot="toolbar-bottom"] .first-read-notice[data-stage="waiting"] {
        margin-block-end: var(--wt-space-3);
      }
      wt-banner {
        margin-bottom: var(--wt-space-4);
        border-radius: var(--wt-radius-md);
        overflow-wrap: anywhere;
      }
      wt-banner [slot="message"] {
        font-weight: var(--wt-font-weight-normal);
      }
      .status {
        color: var(--wt-color-text);
        margin-top: var(--wt-space-3);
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
  @property({ type: Boolean }) canReadPerson = true;
  @property({ type: Boolean }) canChangeEmail = false;
  @property({ attribute: false }) viewerPermissions: string[] = [];
  @property({ attribute: false }) viewerRoleIds: string[] = [];
  @state() private accessRoles: AccessRole[] = [];
  @state() private reusedEmail = false;
  @property({ attribute: false }) enabledModules: readonly string[] = [];
  @property({ type: Boolean }) canManageSchedule = false;
  @property({ type: Boolean }) canExportPersonalData = false;
  @state() private people: PersonSummary[] = [];
  @state() private paging = { page: 0, pageSize: 50, total: 0 };
  @state() private anyPeople = true;
  #tableQuery?: Pick<PersonPageQuery, "sortKey" | "sortDirection" | "roleIds" | "status">;
  @state() private rolesSettled = false;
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
        /* Keep the requested page for Retry. The pager displays the last answer. */
      }
    },
  );
  @state() private formOpen = false;
  @state() private editingPerson: PersonSummary | null = null;
  @state() private editOpener: HTMLElement | null = null;
  @state() private editOpen = false;
  @state() private addressFailure: {
    code: string;
    retryId?: string;
    unreachable?: boolean;
  } | null = null;
  readonly #listRefusals = new ListRefusalActions(
    this,
    "dashboard-staff-list",
    () => {
      this.downloadFailure = null;
      if (!this.#readErrorShown && !this.editOpen && !this.formOpen && !this.rowAction)
        this.#showError(null);
      if (this.addressFailure?.retryId === undefined) this.addressFailure = null;
    },
    // The table reports queries on setup and when columns arrive, even without user input.
    (event) => event.type === "wt-query-change",
  );
  #addressId: string | null = null;
  #addressRead?: object;
  #opening?: { person: PersonSummary; opener: HTMLElement | null };
  readonly #url = new UrlStateController(this, () => this.#restoreAddress(), dashboardPath);
  @property({ attribute: false }) request!: DashboardRequest;
  readonly #contract = new StaffContractStep(this, this.#url, () => {
    this.addressFailure = { code: "person.not_found" };
  });
  @property({ attribute: false }) address = new StaffAddress(this.#url);
  // List refreshes do not advance the form’s committed locale.
  #localeBaseline: string | null = null;
  @state() private errorKey: string | null = null;
  /** The refusal's `params.field`, read by the add and edit forms beside `errorKey`. */
  @state() private errorField: string | null = null;
  /** Whether `errorKey` is a read's failure, the only message the reads' recovery may clear. */
  #readErrorShown = false;
  @state() private readUnreachable = false;
  @state() private invitationStatus:
    "sent" | "captured" | "unconfigured" | "throttled" | "reset_throttled" | null = null;
  @state() private search = "";

  @state() private rowAction: {
    person: PersonSummary;
    action: keyof typeof rowLabels;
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
    if (divertToPhone()) return;
    const download = ++this.#download;
    this.downloadingPerson = person;
    this.#listRefusals.clear();
    try {
      const file = await this.api.downloadPersonalData(person.personId);
      if (this.#download !== download) return;
      saveFile(file.blob, file.fileName ?? "personal-data.zip");
    } catch (error) {
      if (this.#download !== download) return;
      const code = codeOf(error);
      const reloaded = code === "person.not_found" && (await this.#load());
      if (this.#download === download)
        this.downloadFailure = { code, name: person.displayName, reloaded };
    } finally {
      if (this.#download === download) this.downloadingPerson = null;
    }
  }

  #downloadMessage() {
    const failure = this.downloadFailure;
    if (failure === null) return "";
    // person.not_found: only first setup's import deletes persons, before Users can open.
    return failure.code === "authorization.not_permitted"
      ? fill("staff.data_copy_not_permitted", { name: failure.name })
      : failure.code === "person.not_found"
        ? fill(
            failure.reloaded ? "staff.data_copy_not_found" : "staff.data_copy_not_found_unreloaded",
            { name: failure.name },
          )
        : codeMessage(failure.code);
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
    if (this.invitationStatus !== "sent")
      void this.updateComplete.then(() =>
        this.renderRoot.querySelector(".heading")?.scrollIntoView({ block: "start" }),
      );
  }

  #onRowAction(event: CustomEvent<{ personId: string; action: string }>): void {
    event.stopPropagation();
    if (this.rowBusy || !this.canAdminister) return;
    const person = this.people.find((person) => person.personId === event.detail.personId);
    const action = event.detail.action;
    if (!person || !Object.hasOwn(rowLabels, action)) return;
    if (action === "disable" && person.personId === this.currentPersonId) return;
    void this.#contract.drop();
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
  #pendingSave?: Promise<void>;

  blocksNavigation(): true | Promise<void> | undefined {
    if (this.#pendingSave) return this.#pendingSave;
    if (this.#editing) return true;
  }

  #requestPage(): void {
    if (this.#tableQuery === undefined) return;
    this.#pages.setQuery({ ...this.#tableQuery, search: this.search, locale: currentLocale() });
  }

  protected override updated(): void {
    syncPageToast(this.renderRoot.querySelector("wt-toast"));
    this.#requestPage();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this.#showError(null);
    void this.#load(this.#pages.query !== undefined);
  }

  override disconnectedCallback(): void {
    this.#download++;
    this.#addressRead = undefined;
    this.#addressId = null;
    this.downloadingPerson = null;
    super.disconnectedCallback();
  }

  #newestLoad: Promise<boolean> | null = null;

  /** Resolves whether the list now shown was read. The query controller settles a watch a newer
   * one replaced without reading, so a replaced load answers with the newest load's result. */
  #load(refresh = true, retryPage = false): Promise<boolean> {
    const load: Promise<boolean> = this.#readList(refresh, retryPage).then((read) =>
      this.#newestLoad === load ? read : this.#newestLoad!,
    );
    this.#newestLoad = load;
    return load;
  }

  #pendingRetry?: Promise<void>;

  #retryPage(): Promise<void> {
    return (this.#pendingRetry ??= this.#pages.reload().finally(() => {
      this.#pendingRetry = undefined;
    }));
  }

  async #readList(refresh: boolean, retryPage: boolean): Promise<boolean> {
    if (
      refresh &&
      !retryPage &&
      this.#pages.query === this.#shownQuery &&
      this.#queries.failing("listStaffPage")
    )
      this.#pages.page = this.paging.page;
    if (this.#readErrorShown) this.#showError(null);
    try {
      await this.#queries.watch("listAccessRoles", [], (value) => {
        this.accessRoles = value;
        this.rolesSettled = true;
      });
      if (refresh) await this.#pages.reload();
      return !this.#queries.failing("listStaffPage");
    } catch (error) {
      this.rolesSettled = true;
      this.#showReadError(error);
      return false;
    }
  }

  #showError(code: string | null, field: string | null = null, fromRead = false): void {
    this.errorKey = code;
    this.errorField = field;
    this.#readErrorShown = fromRead;
    if (!fromRead) this.readUnreachable = false;
  }

  #fail(error: unknown, fromRead = false): void {
    const field = (error as { params?: { field?: unknown } } | null)?.params?.field;
    this.#showError(codeOf(error), typeof field === "string" ? field : null, fromRead);
  }

  /** A read's failure never replaces an action's message. */
  #showReadError(error: unknown): void {
    if (this.errorKey === null || this.#readErrorShown) {
      this.readUnreachable = isUnreachableReadError(error);
      this.#fail(error, true);
    }
  }

  /** The add button that opened the create form, which the closing dialog hands focus back to. */
  #addOpener: HTMLElement | null = null;

  #tipRead?: ReturnType<DashboardApi["tipSharing"]>;
  @state() private tips: Awaited<ReturnType<DashboardApi["tipSharing"]>> = null;

  async #openForm(): Promise<void> {
    if (!this.canAdminister) return;
    this.rowAction = null;
    this.#showError(null);
    this.invitationStatus = null;
    this.#closeEdit(); // the two dialogs are mutually exclusive (both are modal)
    void this.#contract.drop();
    this.tips = null;
    this.formOpen = true;
    const read = this.viewerPermissions.includes("venue.configure")
      ? this.api.tipSharing()
      : undefined;
    this.#tipRead = read;
    if (!read) return;
    try {
      const tips = await read;
      if (this.formOpen && this.#tipRead === read) this.tips = tips;
    } catch (error) {
      if (this.formOpen && this.#tipRead === read) this.#fail(error);
    }
  }

  #clearEditor(): void {
    if (!this.editOpen) return;
    const opener = this.editOpener;
    this.editOpen = false;
    this.editingPerson = null;
    this.#localeBaseline = null;
    void this.updateComplete.then(async () => {
      const editor = this.renderRoot.querySelector("dashboard-person-edit");
      await editor?.updateComplete;
      await editor?.shadowRoot?.querySelector("wt-modal")?.updateComplete;
      if (!this.isConnected || this.editOpen || this.formOpen || this.rowAction) return;
      if (!opener?.isConnected) this.renderRoot.querySelector("h1")?.focus();
    });
  }

  #closeEdit(): void {
    const id = this.address.id;
    this.#addressRead = undefined;
    this.addressFailure = null;
    this.#clearEditor();
    if (id !== null && !navigationGuardFor(window)?.hasPendingNavigation)
      void Promise.resolve(this.address.close(id)).then(() => this.#restoreAddress());
  }

  #showEditor(person: PersonSummary, opener: HTMLElement | null): void {
    this.rowAction = null;
    this.#showError(null);
    this.invitationStatus = null;
    this.formOpen = false;
    this.reusedEmail = false;
    this.editingPerson = person;
    this.editOpener = opener;
    this.#localeBaseline = person.locale ?? null;
    this.editOpen = true;
  }

  #restoreAddress(): void {
    this.#contract.restore();
    const id = this.address.id;
    if (id === this.#addressId) return;
    this.#addressId = id;
    this.#addressRead = undefined;
    if (id === null) {
      if (this.addressFailure?.retryId !== undefined) this.addressFailure = null;
      this.#clearEditor();
      return;
    }
    this.addressFailure = null;
    const opening = this.#opening;
    if (opening?.person.personId === id) this.#showEditor(opening.person, opening.opener);
    else {
      this.#clearEditor();
      void this.#readAddress(id);
    }
  }

  async #readAddress(id: string): Promise<void> {
    const read = {};
    this.#addressRead = read;
    this.addressFailure = null;
    let person: PersonSummary | undefined;
    let error = "person.not_found";
    let unreachable = false;
    try {
      person = (await this.api.listStaff()).find((person) => person.personId === id);
    } catch (failure) {
      error = codeOf(failure);
      unreachable = isUnreachableReadError(failure);
    }
    if (this.#addressRead !== read) return;
    if (!this.canReadPerson) error = "authorization.not_permitted";
    else if (person) {
      this.#showEditor(person, null);
      return;
    }
    if (error === "person.not_found" || error === "authorization.not_permitted") {
      this.addressFailure = { code: error };
      await this.address.clear(id);
      this.#restoreAddress();
    } else {
      this.addressFailure = { code: error, retryId: id, unreachable };
    }
  }

  async #openPerson(person: PersonSummary, opener: HTMLElement | null): Promise<void> {
    if (this.#url.read("contract")) await this.#contract.drop();
    if (!this.address.onList || this.address.id === person.personId) {
      this.#addressRead = undefined;
      this.addressFailure = null;
      this.#showEditor(person, opener);
      return;
    }
    const opening = { person, opener };
    this.#opening = opening;
    await this.address.open(person.personId);
    if (this.#opening === opening) {
      this.#restoreAddress();
      this.#opening = undefined;
    }
  }

  #onEditPerson(event: CustomEvent<EditPersonDetail>): void {
    event.stopPropagation();
    const person = this.people.find((p) => p.personId === event.detail.personId);
    if (person) void this.#openPerson(person, event.detail.opener ?? null);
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

  #onSavePerson(event: CustomEvent<PersonChanges>): void {
    event.stopPropagation();
    const id = this.editingPerson?.personId;
    if (id === undefined || this.#editing) return;
    const save = this.#runEditAction(id, async () => {
      const changes = { ...event.detail };
      if (changes.locale === this.#localeBaseline) delete changes.locale;
      await this.api.savePerson(id, changes);
      if (this.editingPerson?.personId === id) {
        if (event.detail.locale !== undefined) this.#localeBaseline = event.detail.locale;
        this.editingPerson = {
          ...this.editingPerson,
          ...event.detail,
          roleIds: event.detail.accessRoles?.roleIds ?? this.editingPerson.roleIds,
        };
        this.shadowRoot!.querySelector("dashboard-person-edit")!.closeSaved(event.detail);
      }
    });
    this.#pendingSave = save;
    void save.then(() => {
      if (this.#pendingSave === save) this.#pendingSave = undefined;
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
    } catch (error) {
      if (this.editingPerson?.personId === personId) this.#fail(error);
      return;
    } finally {
      this.#editing = false;
      this.requestUpdate();
    }
    this.shadowRoot!.querySelector("dashboard-person-edit")!.closeIfUnchanged();
  }

  async #onCreatePerson(
    event: CustomEvent<Parameters<DashboardApi["createPerson"]>[0]>,
  ): Promise<void> {
    event.stopPropagation();
    if (this.#creating) return;
    this.#creating = true;
    this.requestUpdate();
    this.#showError(null);
    try {
      const result = await this.api.createPerson(event.detail);
      this.#showInvitation(result);
      const form = this.shadowRoot!.querySelector("dashboard-person-form")!;
      if (form.closeSaved(event.detail)) {
        this.formOpen = false;
        // Navigation checks the draft until the closed form releases it.
        await form.updateComplete;
        void this.#contract.open(result.id, event.detail.displayName);
      }
      await this.#load();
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
        await this.updateComplete;
        await this.#openPerson(inactive, this.#addOpener);
        this.reusedEmail = this.editingPerson?.personId === inactive.personId;
      } else {
        this.#fail(error);
      }
    } finally {
      this.#creating = false;
      this.requestUpdate();
    }
  }

  #renderAdd() {
    if (!this.canAdminister) return nothing;
    return html`<wt-button
      variant="primary"
      data-test="add"
      @click=${(event: Event) => {
        this.#listRefusals.clear();
        this.#addOpener = event.currentTarget as HTMLElement;
        void this.#openForm();
      }}
      >${t("staff.add_user")}</wt-button
    >`;
  }

  override render() {
    const listFailed = this.#queries.failing("listStaffPage");
    const rolesFailed = this.#queries.failing("listAccessRoles");
    const readError = this.#readErrorShown ? this.errorKey : null;
    const firstLoad = this.#shownQuery === undefined;
    // Adding a missing email needs `person.email`, which the built-in Manager role lacks.
    const emailNeedsAdmin =
      this.rowAction !== null && this.errorKey === "person.email_missing" && !this.canChangeEmail;
    const addressFailure = this.addressFailure;
    const retryAddressId = addressFailure?.retryId;
    const sameReadFailure =
      readError === addressFailure?.code &&
      this.readUnreachable === (addressFailure.unreachable ?? false);
    const retryList = () => (rolesFailed ? this.#load(listFailed, true) : this.#retryPage());
    const retryAddress =
      retryAddressId === undefined
        ? undefined
        : () => Promise.all([sameReadFailure && retryList(), this.#readAddress(retryAddressId)]);
    const readCopy = readStateCopy(currentLocale());
    const invitation = this.invitationStatus;
    const captured = invitation === "captured";
    const emailAction = captured || invitation === "unconfigured";
    const showPageError = !this.editOpen && !this.formOpen && this.rowAction === null;
    const denied = this.downloadFailure?.code === "authorization.not_permitted";
    const tableReadError = listFailed && (this.#shownQuery === undefined || showPageError);
    const sharedFailure = this.readUnreachable && this.#contract.offline;
    const inlineReadError =
      !sharedFailure &&
      readError !== null &&
      !tableReadError &&
      !(sameReadFailure && retryAddress) &&
      showPageError;
    return html`
      <div class="heading">
        <h1 tabindex="-1">${t("staff.title")}</h1>
        <div class="actions">${this.#renderAdd()}</div>
      </div>
      ${
        invitation && invitation !== "sent"
          ? html`<wt-banner
              data-test="invitation-status"
              tone="warning"
              action-variant="secondary"
              .actionLabel=${emailAction ? t(captured ? "nav.email_inbox" : "staff.email_settings") : ""}
              .actionHref=${emailAction ? "/email" : undefined}
              @keydown=${pressLinkOnSpace}
              ><span slot="message">${t(`staff.invitation_${invitation}`)}</span></wt-banner
            >`
          : nothing
      }
      <dashboard-staff-list
        .canOpenContracts=${this.#contract.allowed}
        .staffingEnabled=${this.enabledModules.includes("staffing")}
        .loading=${firstLoad && (!this.#readErrorShown || sharedFailure)}
        @click=${(event: Event) => {
          if (event.target === event.currentTarget) void this.#contract.drop();
        }}
        .readError=${
          sharedFailure || !tableReadError || readError === null
            ? undefined
            : {
                message: firstLoad
                  ? readFailureText(readError, t("staff.load_error"), "")
                  : readFailureText(readError, undefined, codeMessage(readError)),
                unreachable: this.readUnreachable,
                retry: (sameReadFailure && retryAddress) || retryList,
              }
        }
        .accessRoles=${this.accessRoles}
        .people=${this.people}
        .serverPaging=${this.rolesSettled ? this.paging : undefined}
        @wt-query-change=${(
          event: CustomEvent<
            Pick<PersonPageQuery, "sortKey" | "sortDirection"> & {
              filters: { role?: string[]; status?: PersonPageQuery["status"] };
            }
          >,
        ) => {
          event.stopPropagation();
          const { sortKey, sortDirection, filters } = event.detail;
          const { role, status } = filters;
          this.#tableQuery = {
            sortKey,
            sortDirection,
            roleIds: [...(role ?? [])].sort(),
            status: status ?? "all",
          };
          this.#requestPage();
        }}
        @wt-page-change=${(event: CustomEvent<{ page: number }>) => {
          event.stopPropagation();
          this.#listRefusals.clear();
          if (this.#pages.query === this.#shownQuery && event.detail.page !== this.#pages.page)
            this.#pages.move(event.detail.page);
          else if (listFailed) void this.#retryPage();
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
          clear-label=${t("search.clear")}
          .value=${this.search}
          @wt-change=${(event: CustomEvent<{ value: string }>) => {
            this.#listRefusals.clear();
            void this.#contract.drop();
            this.search = event.detail.value;
          }}
        ></wt-input>
        ${this.#contract.notice(this.people, sharedFailure ? retryList : undefined)}
        ${
          addressFailure && retryAddress && (!sameReadFailure || !tableReadError)
            ? html`<div slot="toolbar-bottom">
                ${firstReadNotice(
                  addressFailure.unreachable
                    ? "unreachable"
                    : { failed: codeMessage(addressFailure.code) },
                  readCopy,
                  retryAddress,
                  true,
                )}
              </div>`
            : nothing
        }
        ${
          denied
            ? html`<div
                slot="toolbar-bottom"
                class="download-refusal"
                data-test="download-data-error"
              >
                ${formMessage(this.#downloadMessage())}
                <wt-button
                  data-test="admin-sign-in"
                  @click=${() =>
                    this.dispatchEvent(
                      new CustomEvent("admin-sign-in", { bubbles: true, composed: true }),
                    )}
                  >${t("staff.sign_in_as_admin")}</wt-button
                >
              </div>`
            : nothing
        }
        ${this.#listRefusals.render(
          addressFailure && !retryAddress && !sameReadFailure
            ? addressFailure.code === "person.not_found"
              ? t("staff.address_unavailable")
              : codeMessage(addressFailure.code)
            : this.errorKey && !this.#readErrorShown && showPageError
              ? codeMessage(this.errorKey)
              : denied
                ? null
                : this.#downloadMessage(),
          t("action.close"),
          "row-refusal",
        )}
        ${
          inlineReadError
            ? html`<div slot="toolbar-bottom">
                ${firstReadNotice(
                  this.readUnreachable
                    ? "unreachable"
                    : { failed: readFailureText(readError, undefined, codeMessage(readError)) },
                  readCopy,
                  retryList,
                  true,
                )}
              </div>`
            : nothing
        }
      </dashboard-staff-list>
      ${
        this.downloadingPerson
          ? html`<p class="status" role="status" data-test="download-data-status">
              ${fill("staff.data_copy_busy", { name: this.downloadingPerson.displayName })}
            </p>`
          : nothing
      }
      ${pageToast(
        invitation === "sent",
        invitation === "sent" ? t("staff.invitation_sent") : "",
        () => {
          this.invitationStatus = null;
        },
      )}
      <wt-dialog
        heading=${this.rowAction ? fill(`person.question_${this.rowAction.action}`, { name: this.rowAction.person.displayName }) : ""}
        .open=${this.rowAction !== null}
        @wt-close=${() => {
          this.rowAction = null;
        }}
      >
        ${
          this.rowAction && this.rowAction.action !== "resend-invitation"
            ? html`<p>
                ${t(
                  this.rowAction.action === "reset-login"
                    ? "person.confirm_reset_login"
                    : this.rowAction.action === "reset-pin"
                      ? "person.confirm_reset_pin"
                      : this.rowAction.action === "disable"
                        ? "person.confirm_disable"
                        : "person.confirm_enable",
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
            >${this.rowAction ? t(rowLabels[this.rowAction.action]) : ""}</wt-button
          >
        </wt-form-actions>
      </wt-dialog>
      ${this.#contract.render()}
      <dashboard-person-form
        .scheduleApi=${this.canManageSchedule ? this.api : undefined}
        .tips=${this.tips}
        .venueCountry=${this.venueCountry}
        .accessRoles=${this.accessRoles}
        .viewerPermissions=${this.viewerPermissions}
        .viewerAdmin=${this.accessRoles.some((role) => role.builtInKey === "admin" && this.viewerRoleIds.includes(role.id))}
        .busy=${this.#creating}
        .open=${this.formOpen}
        .error=${this.formOpen ? this.errorKey : null}
        .errorField=${this.errorField}
        @create-person=${(e: CustomEvent<Parameters<DashboardApi["createPerson"]>[0]>) =>
          void this.#onCreatePerson(e)}
        @wt-close=${() => (this.formOpen = false)}
      ></dashboard-person-form>
      <dashboard-person-edit
        .reusedEmail=${this.reusedEmail}
        .venueCountry=${this.venueCountry}
        .canChangeEmail=${this.canChangeEmail}
        .viewerPermissions=${this.viewerPermissions}
        .viewerAdmin=${this.accessRoles.some((role) => role.builtInKey === "admin" && this.viewerRoleIds.includes(role.id))}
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
        @save-person=${(e: CustomEvent<PersonChanges>) => this.#onSavePerson(e)}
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
