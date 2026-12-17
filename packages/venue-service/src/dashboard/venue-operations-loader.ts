import { focusAsHeading } from "@waitron/ui/src/heading-focus.js";
import { composedContains, deepActiveElement } from "@waitron/ui/src/tabbable.js";
import type { DashboardPanelRenderer } from "@waitron/dashboard-kit";
import { LitElement, css, html, nothing } from "lit";
import { property, state } from "lit/decorators.js";
import { currentLocale, QueryController, type LiveData } from "@waitron/dashboard-kit";
import { baseStyles } from "@waitron/ui";
import { FirstListRead } from "@waitron/ui/src/first-list-read.js";
import { firstReadNoticeStyles } from "@waitron/ui/src/first-read-notice.js";
import type { VenueServiceApi, VenueServiceView } from "./client.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";
import { t } from "./strings.js";
import { venueReadPanel } from "./venue-departments-shell.js";

type OperationSnapshot = { model?: VenueServiceView };
// A shared query keeps its first observer's reader, so action snapshots share its freshness fence.
const operationSnapshots = new WeakMap<LiveData, OperationSnapshot>();

export class VenueOperationsLoader extends LitElement {
  static override styles = [
    baseStyles,
    FirstListRead.styles,
    firstReadNoticeStyles,
    css`
      :host {
        display: block;
        min-width: 0;
      }
      h2 {
        margin: 0 0 var(--wt-space-4);
      }
    `,
  ];
  @property({ attribute: false }) renderPanel?: DashboardPanelRenderer;
  @property({ attribute: false }) api!: VenueServiceApi;
  @state() private model?: VenueServiceView;
  @state() private loadError: { error: unknown } | null = null;
  readonly #firstRead = new FirstListRead(
    this,
    () => !!this.api && !this.model && !this.loadError,
    { locale: currentLocale },
  );
  #loaded = false;
  #snapshot: OperationSnapshot = {};
  #watchingApi?: VenueServiceApi;
  readonly #queries = new QueryController(
    this,
    () => this.api.liveData,
    (error) => {
      this.loadError = { error };
    },
  );
  override connectedCallback() {
    super.connectedCallback();
    this.requestUpdate();
  }
  override disconnectedCallback() {
    this.#watchingApi = undefined;
    super.disconnectedCallback();
  }
  protected override willUpdate() {
    if (this.isConnected && this.api && this.api !== this.#watchingApi) {
      this.#watchingApi = this.api;
      void this.#load();
    }
  }
  readonly #retry = async (event: Event) => {
    const focused = composedContains(event.currentTarget as Element, deepActiveElement());
    await this.#load(true);
    if (!focused || this.loadError) return;
    // The title lives inside the newly rendered list, outside the panel's heading search.
    await this.updateComplete;
    const shell = this.renderRoot.querySelector("venue-departments-shell");
    await shell?.updateComplete;
    const list = shell?.shadowRoot?.querySelector("departments-list");
    await list?.updateComplete;
    const heading = list?.shadowRoot?.querySelector("h2");
    if (heading && document.activeElement === document.body) focusAsHeading(heading);
  };
  async #load(retry = false) {
    const data = this.api.liveData;
    const snapshot = data ? (operationSnapshots.get(data) ?? {}) : {};
    if (data) operationSnapshots.set(data, snapshot);
    this.#snapshot = snapshot;
    let initial = retry || !this.#loaded;
    this.#loaded = true;
    await this.#queries
      .watch(
        "venue",
        {
          key: "venue-service:operations",
          dependencies: QUERY_DEPENDENCIES.operations.map((type) => ({ type })),
          refreshMs: 60_000,
          read: async () => {
            const api = initial ? this.api : this.api.background;
            initial = false;
            const before = snapshot.model;
            try {
              const model = await api.load();
              if (snapshot.model && snapshot.model !== before) return snapshot.model;
              snapshot.model = model;
              return model;
            } catch (error) {
              if (snapshot.model && snapshot.model !== before) return snapshot.model;
              throw error;
            }
          },
        },
        (model) => {
          this.model = snapshot.model ?? model;
          this.loadError = null;
        },
      )
      .catch(() => {});
  }
  #modelChange(event: CustomEvent<{ model: VenueServiceView }>) {
    event.stopPropagation();
    this.#snapshot.model = event.detail.model;
    this.model = event.detail.model;
    this.loadError = null;
    this.api.liveData?.invalidate(QUERY_DEPENDENCIES.operations.map((type) => ({ type })));
  }
  navigationScopes(destination: URL): readonly object[] | undefined {
    return this.shadowRoot?.querySelector("venue-departments-shell")?.navigationScopes(destination);
  }
  override render() {
    return html`
      ${this.model ? nothing : html`<h2>${t("nav.departments_zones")}</h2>`}
      ${
        this.model
          ? html`<venue-departments-shell
              .renderPanel=${this.renderPanel}
              .api=${this.api}
              .readFailure=${this.loadError}
              .retry=${this.#retry}
              .model=${this.model}
              @model-change=${this.#modelChange}
            ></venue-departments-shell>`
          : this.loadError
            ? venueReadPanel(this.loadError, this.#retry)
            : this.#firstRead.render()
      }
    `;
  }
}
