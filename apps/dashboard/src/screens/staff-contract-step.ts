import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { contractQuery, contractTitle, contractUnavailable } from "@waitron/dashboard-modules";
import type { PersonSummary } from "../api/staff-api.js";
import { html, nothing } from "lit";
import { QueryController, isUnreachableReadError, codeOf } from "@waitron/dashboard-kit";
import { ItemAddress } from "@waitron/ui/src/item-address.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import type { UrlStateController } from "@waitron/ui";
import { currentLocale, t } from "../i18n/t.js";
import type { StaffScreen } from "./staff-screen.js";

export class StaffContractStep {
  private readonly address: ItemAddress;
  private readonly queries: QueryController;
  private person: string | null = null;
  private data?: HTMLElementTagNameMap["wt-contract-window"]["data"];

  private readonly pending: FirstListRead;
  private added?: { id: string; name: string };

  constructor(
    private readonly host: StaffScreen,
    url: UrlStateController,
    private readonly missing: () => void,
  ) {
    this.address = new ItemAddress(url, "staff", "contract");
    this.queries = new QueryController(
      host,
      () => host.api.liveData,
      () => {},
    );
    this.pending = new FirstListRead(
      host,
      () => !!this.person && !this.data && !this.queries.failing("contract"),
      { locale: currentLocale },
    );
    host.addController({
      hostUpdate: () => this.restore(),
      hostDisconnected: () => {
        this.person = null;
        this.data = undefined;
      },
    });
  }

  get allowed() {
    return this.host.canManageSchedule && this.host.enabledModules.includes("workforce");
  }

  async open(id: string, name: string) {
    if (!this.allowed || !this.address.onList) return;
    this.added = { id, name };
    await this.address.open(id);
    this.restore();
  }

  restore() {
    const id = this.allowed ? this.address.id : null;
    if (id === this.person) return;
    const closing = this.person && !id;
    this.person = id;
    this.data = undefined;
    this.queries.release("contract");
    this.host.requestUpdate();
    if (id) void this.load(id);
    if (closing)
      void this.host.updateComplete.then(() => {
        const root = this.host.shadowRoot;
        if (!this.host.isConnected || this.person) return;
        (root?.querySelector<HTMLElement>("[data-test=add]") ?? root?.querySelector("h1"))?.focus();
      });
  }

  async drop() {
    if (!this.person || this.data) return;
    const id = this.person;
    this.queries.release("contract");
    this.person = null;
    await this.address.clear(id);
    this.host.requestUpdate();
    this.restore();
  }

  private async load(id: string) {
    try {
      await this.queries.watch("contract", contractQuery(this.host.request, id), (data) => {
        this.data = data;
        this.host.requestUpdate();
      });
    } catch (error) {
      if (this.person === id && codeOf(error) === "person.not_found") {
        await this.drop();
        this.missing();
      }
    }
  }

  private readonly close = async () => {
    if (this.person) await this.address.close(this.person);
    this.restore();
  };

  get offline() {
    return isUnreachableReadError(this.queries.failure("contract")?.error);
  }

  notice(people: readonly PersonSummary[], retryList?: () => unknown) {
    const id = this.person;
    if (!this.allowed || !id || this.data) return nothing;
    const name =
      this.added?.id === id ? this.added.name : people.find((p) => p.personId === id)?.displayName;
    const view = this.queries.failing("contract")
      ? this.offline
        ? "unreachable"
        : { failed: contractUnavailable() }
      : this.pending.view;
    if (view === "quiet" || view === "placeholder") return nothing;
    return html`<div slot="toolbar-bottom">
      <div class="actions">
        <strong>${contractTitle(name)}</strong>
        <wt-button variant="secondary" @click=${this.close}
          >${t("live_declarations.not_now")}</wt-button
        >
      </div>
      ${firstReadNotice(view, readStateCopy(currentLocale()), () => Promise.all([this.load(id), retryList?.()]), true)}
    </div>`;
  }

  render() {
    return this.allowed && this.data
      ? html`<wt-contract-window
          .data=${this.data}
          .request=${this.host.request}
          not-now=${t("live_declarations.not_now")}
          @wt-close=${this.close}
          @contract-saved=${this.close}
        ></wt-contract-window>`
      : nothing;
  }
}
