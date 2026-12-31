import { html, nothing } from "lit";
import { QueryController, readFailure } from "@waitron/dashboard-kit";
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

  constructor(
    private readonly host: StaffScreen,
    url: UrlStateController,
  ) {
    this.address = new ItemAddress(url, "staff", "contract");
    this.queries = new QueryController(
      host,
      () => host.api.liveData,
      () => host.requestUpdate(),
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

  async open(id: string) {
    if (!this.allowed || !this.address.onList) return;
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
        if (this.host.isConnected && !this.person)
          this.host.shadowRoot?.querySelector<HTMLElement>("[data-test=add]")?.focus();
      });
  }

  private async load(id: string) {
    await this.queries
      .watch(
        "contract",
        {
          key: "workforce:contract:" + id,
          dependencies: [],
          read: () =>
            this.host.request<NonNullable<typeof this.data>>(
              "/management-api/contracts/" + encodeURIComponent(id),
              "GET",
              undefined,
              { passive: true },
            ),
        },
        (data) => {
          this.data = data;
          this.host.requestUpdate();
        },
      )
      .catch(() => undefined);
  }

  private readonly close = async () => {
    if (this.person) await this.address.close(this.person);
    this.restore();
  };

  render() {
    const failure = this.queries.failure("contract");
    const id = this.person;
    if (!this.allowed || !id) return nothing;
    if (failure) {
      const error = readFailure(failure.error);
      return firstReadNotice(
        error.unreachable ? "unreachable" : { failed: error.message },
        readStateCopy(currentLocale()),
        () => this.load(id),
        true,
      );
    }
    return this.data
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
