import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import "@waitron/ui/src/components/wt-help-tooltip.js";
import { guideHref } from "./help-guide.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  QueryController,
  codeOf,
  currentLocale,
  readFailure,
  type DashboardRequest,
  type LiveData,
} from "@waitron/dashboard-kit";
import {
  baseStyles,
  pageTitleStyles,
  settingsCardStyles,
  ListRefusalActions,
  DialogEntryHistory,
  UrlStateController,
} from "@waitron/ui";
import { firstReadNotice, firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { RuleFigures } from "@waitron/country";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { contractsList, type ContractsData } from "./contracts-list.js";
import { addProfileAction, ruleProfilesTab } from "./rule-profiles-tab.js";
import { pageText as t } from "./i18n/strings/contracts-page.js";
import { contractsText } from "./i18n/strings/contracts.js";
import type { ContractData } from "./contract-window.js";
import type { Profile } from "./rule-profile-window.js";
import type { VenueRulesWindow } from "./venue-rules-window.js";
import "./contract-window.js";
import "./rule-profile-window.js";
import "./venue-rules-window.js";

interface ProfilesData {
  today: string;
  venue: VenueRulesWindow["venue"];
  start: RuleFigures;
  profiles: (Profile & { versions: (Profile["versions"][number] & { id: string })[] })[];
}

@customElement("dashboard-contracts-screen")
export class ContractsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    settingsCardStyles,
    ListRefusalActions.styles,
    firstReadNoticeStyles,
    FirstListRead.styles,
    css`
      .first-read-notice.inline {
        margin-block-end: var(--wt-space-3);
      }
      .settings-card + wt-data-table {
        margin-block-start: var(--wt-space-5);
      }
      wt-data-table::part(note) {
        font-size: var(--wt-font-size-sm);
        display: block;
      }
      wt-data-table::part(note),
      wt-data-table::part(muted) {
        color: var(--wt-color-text-muted);
      }
    `,
  ];
  @property({ attribute: false }) request!: DashboardRequest;
  @property({ attribute: false }) liveData?: LiveData;
  @state() private list?: ContractsData;
  @state() private rules?: ProfilesData;
  @state() private contract?: ContractData;
  @state() private editing?: "add" | "venue";
  @state() private notice = "";
  private readonly refusals = new ListRefusalActions(this, "wt-data-table", () => {
    this.notice = "";
  });
  private profile?: Profile;
  private person: string | null = null;
  private active?: "contracts" | "rule-profiles";
  private readonly queries = new QueryController(
    this,
    () => this.liveData,
    () => this.requestUpdate(),
  );
  private opener?: HTMLElement;
  private readonly pending = new FirstListRead(
    this,
    () =>
      this.active === "rule-profiles"
        ? !this.rules && !this.queries.failing("list")
        : !!this.person && !this.contract && !this.queries.failing("person"),
    { locale: currentLocale },
  );
  private readonly url = new UrlStateController(this, () => this.restore(), {
    basePath: "",
    primary: "page",
    children: { contracts: { view: "view", person: "person", profile: "profile" } },
  });
  private readonly people = new DialogEntryHistory(this.url, "person");

  private readonly profiles = new DialogEntryHistory(this.url, "profile");

  private async closePerson() {
    if (this.person) await this.people.close(this.person);
    this.restore();
  }

  private async closeProfile() {
    this.editing = undefined;
    const id = this.url.read("profile");
    if (id) await this.profiles.close(id);
    this.restore();
  }

  override disconnectedCallback() {
    super.disconnectedCallback();
    this.active = undefined;
    this.profile = undefined;
    this.person = null;
    this.contract = undefined;
  }

  private restore() {
    if (this.url.read("page") !== "contracts") return;
    const active = this.url.read("view") === "profiles" ? "rule-profiles" : "contracts";
    if (this.active !== active) {
      this.notice = "";
      this.editing = undefined;
      this.active = active;
      this.rules = undefined;
      this.queries.release("list");
      void this.load();
    }
    this.restoreProfile();
    const id = active === "contracts" ? this.url.read("person") : null;
    if (id !== this.person) {
      const closing = this.contract && !id && active === "contracts";
      this.contract = undefined;
      if (closing) {
        const opener = this.opener;
        void this.updateComplete.then(() => {
          if (this.isConnected && !this.person)
            (opener?.isConnected ? opener : this.shadowRoot?.querySelector("h1"))?.focus();
        });
      }
      if (!id) this.opener = undefined;
      this.person = id;
      this.queries.release("person");
      if (id) {
        this.notice = "";
        void this.open(id);
      }
    }
    this.requestUpdate();
  }

  private restoreProfile() {
    const id = this.active === "rule-profiles" ? this.url.read("profile") : null;
    if (!id) {
      this.profile = undefined;
      return;
    }
    if (!this.rules || this.profile?.id === id) return;
    this.profile = this.rules.profiles.find((row) => row.id === id);
    if (this.profile) this.notice = "";
    else {
      this.notice = t("profileUnavailable");
      void this.url.write({ profile: null }, true);
    }
  }

  private async open(id: string) {
    try {
      await this.queries.watch<ContractData>(
        "person",
        {
          key: "workforce:contract:" + id,
          dependencies: [],
          read: () =>
            this.request<ContractData>(
              "/management-api/contracts/" + encodeURIComponent(id),
              "GET",
              undefined,
              { passive: true },
            ),
        },
        (data) => {
          this.contract = data;
        },
      );
    } catch (error) {
      if (codeOf(error) === "person.not_found" && this.person === id) {
        this.notice = t("unavailable");
        await this.closePerson();
      }
    }
  }

  private async load() {
    const name = this.active!;
    try {
      await this.queries.watch<ContractsData | ProfilesData>(
        "list",
        {
          key: "workforce:" + name,
          dependencies: QUERY_DEPENDENCIES[name].map((type) => ({ type })),
          read: () =>
            this.request<ContractsData | ProfilesData>(
              "/management-api/" + name,
              "GET",
              undefined,
              { passive: true },
            ),
        },
        (data) => {
          if ("people" in data) this.list = data;
          else {
            this.rules = data;
            this.restoreProfile();
          }
        },
      );
    } catch {
      /* QueryController exposes the failure to render. */
    }
  }

  override render() {
    const profiles = this.active === "rule-profiles";
    const copy = readStateCopy(currentLocale());
    const detail = this.queries.failure("person");
    const error = this.queries.failure("list");
    const failure = error && {
      ...readFailure(error.error, t(profiles ? "profilesFailed" : "listFailed")),
      retry: () => this.load(),
    };
    const alert = failure
      ? firstReadNotice(
          failure.unreachable ? "unreachable" : { failed: failure.message },
          copy,
          failure.retry,
          true,
        )
      : nothing;
    const profile = this.profile;
    return html`<h1 tabindex="-1">
        ${t("contracts")}
        <wt-help-tooltip
          mode="help-mode"
          placement="inline"
          aria-label=${t("contracts")}
          guide-href=${guideHref("contracts")}
          guide-label=${t("contracts")}
          >${t("help")}</wt-help-tooltip
        >
      </h1>
      ${this.refusals.render(this.notice, contractsText("close"))}
      <wt-tabs
        .items=${[
          { key: "contracts", label: t("contracts") },
          { key: "profiles", label: contractsText("profiles") },
        ]}
        .value=${profiles ? "profiles" : "contracts"}
        label=${t("contracts")}
        @wt-tab-change=${async (e: CustomEvent<{ value: string }>) => {
          if (e.target !== e.currentTarget) return;
          await this.url.write({
            view: e.detail.value === "profiles" ? "profiles" : null,
            person: null,
            profile: null,
          });
          this.restore();
        }}
      >
        ${
          profiles && this.rules
            ? addProfileAction(() => {
                this.editing = "add";
              })
            : nothing
        }
        <div slot="contracts">
          ${!profiles && this.list ? alert : nothing}
          ${
            detail
              ? firstReadNotice(
                  readFailure(detail.error).unreachable
                    ? "unreachable"
                    : { failed: t("unavailable") },
                  copy,
                  () => this.open(this.person!),
                  true,
                )
              : this.person && !this.contract
                ? firstReadNotice(this.pending.view, copy, undefined, true)
                : nothing
          }
          ${
            !profiles
              ? contractsList(
                  this.list,
                  async (id, opener) => {
                    this.opener = opener;
                    await this.people.push(id);
                    this.restore();
                  },
                  this.list ? undefined : failure,
                )
              : nothing
          }
        </div>
        <div slot="profiles">
          ${profiles ? alert : nothing}
          ${
            this.rules
              ? ruleProfilesTab(
                  this.rules,
                  () => {
                    this.editing = "venue";
                  },
                  async (id) => {
                    await this.profiles.push(id);
                    this.restore();
                  },
                )
              : profiles && !failure
                ? this.pending.render()
                : nothing
          }
        </div>
      </wt-tabs>
      ${
        this.contract
          ? html`<wt-contract-window
              .data=${this.contract}
              .request=${this.request}
              @wt-close=${this.closePerson}
              @contract-saved=${this.closePerson}
            ></wt-contract-window>`
          : nothing
      }
      ${
        this.rules && (profile || this.editing === "add")
          ? html`<wt-rule-profile-window
              .request=${this.request}
              .today=${this.rules.today}
              .start=${this.rules.start}
              .profile=${profile}
              @wt-close=${this.closeProfile}
              @rule-profile-saved=${this.closeProfile}
            ></wt-rule-profile-window>`
          : nothing
      }
      ${
        this.rules && this.editing === "venue"
          ? html`<wt-venue-rules-window
              .request=${this.request}
              .venue=${this.rules.venue}
              @wt-close=${this.closeProfile}
              @venue-rules-saved=${this.closeProfile}
            ></wt-venue-rules-window>`
          : nothing
      }`;
  }
}
