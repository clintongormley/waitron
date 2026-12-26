import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  DialogEntryHistory,
  encodePathSegment,
  ListRefusalActions,
  navigationGuardFor,
  pageTitleStyles,
  type DataTableColumn,
  type UrlStateController,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import { rowLinkColumn } from "@waitron/ui/src/row-activate.js";
import "@waitron/ui/src/components/wt-data-table.js";
import {
  phoneRowJoined,
  phoneRowLabelled,
} from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import {
  makeT,
  panelReadFailure,
  signInInPlace,
  type DashboardPermissionContinuation,
  type TableCodesAddress,
  type TableCodesProvider,
  type TableCodesView,
  type TableCodesZone,
  type TableOrderingMode,
  type VenueConnectionFailure,
} from "@waitron/dashboard-kit";
import { t } from "../i18n/t.js";
import { clearedWay, leftToBrowser } from "../navigation.js";
import {
  dashboardReadError,
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { parentLink, parentLinkStyles } from "../widgets/parent-link.js";
import "../widgets/status-dot.js";
import type { StatusDotTone } from "../widgets/status-dot.js";
import { titleRowStyles } from "../widgets/title-row.js";
import { PanelRetry } from "./panel-retry.js";
import "./table-codes-limits-card.js";
import { CARRIED_PRINT, type CarriedPrint } from "./table-codes-print-dialog.js";
import { CARRIED_REPLACE } from "./table-codes-replace-dialog.js";
import "./table-codes-zone-dialog.js";

const CLOUD_PATH = "/cloud";

/** Venue-service names its own page and an empty list of zones; its words are registered with the provider this page needs. */
const venueWord = makeT<"nav.departments_zones" | "venue.no_department_zones">();

export const isOn = (zone: TableCodesZone) => zone.mode !== "off" && !zone.paidBeforeSending;

export const needsCloud = (address: TableCodesAddress) =>
  address === "disconnected" || address === "not_ready";

const choiceWord = ({ mode }: TableCodesZone) =>
  t(mode === "on_their_own" ? "table_codes.on_their_own" : "table_codes.once_seated");

const acceptedOn = ({ devices, deviceId }: TableCodesZone) =>
  devices.find(({ id }) => id === deviceId)?.name ?? t("table_codes.any_till");

/** A zone that is on keeps its window without planned tables: tables added for today have codes. */
const opensFloorPlan = (zone: TableCodesZone) =>
  zone.mode === "off" && !zone.paidBeforeSending && zone.tableCount === 0;

const zoneHref = (zone: TableCodesZone) =>
  opensFloorPlan(zone)
    ? zone.floorPlanHref
    : `/ways-to-order/way/tables/zone/${encodePathSegment(zone.id)}`;

@customElement("dashboard-table-codes-page")
export class TableCodesPage extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    parentLinkStyles,
    titleRowStyles,
    dashboardReadNoticeStyles,
    ListRefusalActions.styles,
    css`
      :host {
        display: block;
      }
      .read-failure {
        margin-block-end: var(--wt-space-3);
      }
      h2 {
        margin: 0 0 var(--wt-space-3);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      .to-print {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
      }
      wt-data-table::part(choice) {
        padding-inline-start: var(--wt-space-4);
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      dashboard-table-codes-limits-card {
        margin-block-start: var(--wt-space-5);
      }
      .foot {
        display: flex;
        margin-block-start: var(--wt-space-5);
      }
    `,
  ];

  @property({ attribute: false }) provider?: TableCodesProvider;
  @property({ attribute: false }) address?: UrlStateController;
  /** The zone the address names. */
  @property({ attribute: false }) zoneId: string | null = null;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  /** Kept by the shell, so Back still works after the person leaves the page and returns. */
  @property({ attribute: false }) zoneEntry = new DialogEntryHistory(
    () => this.address!,
    "orderingZone",
  );

  /** The zone saved last in this visit: the Print window opens on it. */
  lastSavedZoneId: string | null = null;

  @state() private view: TableCodesView | null = null;
  @state() private readError?: { error: unknown };
  /** Reads the card again. Set only while the card cannot reach the box. */
  @state() private retryCard?: () => Promise<unknown>;
  @state() private limitsUnsaved = false;
  /** The Print window, and what it opens on: null for All zones, without tables for All. */
  @state() private printing?: CarriedPrint;
  @state() private replacing = false;
  @state() private zoneGone = false;
  readonly #zoneNote = new ListRefusalActions(this, "wt-data-table", () => {
    this.zoneGone = false;
  });
  readonly #retry = new PanelRetry(this, "wt-data-table, .read-failure", () =>
    Promise.all([this.readError && this.#watch(), this.retryCard?.()]),
  );
  #replaced = false;
  #stop?: () => void;

  override disconnectedCallback() {
    this.#stop?.();
    this.#stop = undefined;
    super.disconnectedCallback();
  }

  /** Settles at the watch's first answer, or when it stops without one. */
  #watch(): Promise<void> {
    this.#stop?.();
    return new Promise((settle) => {
      const stop = this.provider?.watch((view, error) => {
        if (view) {
          const first = !this.view;
          this.view = view;
          if (first) this.#reopen();
        }
        this.readError = view ? undefined : { error };
        settle();
      });
      this.#stop = () => {
        stop?.();
        settle();
      };
    });
  }

  readonly #cardConnection: VenueConnectionFailure = (failed, retry) => {
    this.retryCard = failed ? retry : undefined;
  };

  /** One panel speaks for the zones and for a card that cannot reach the box. */
  #failure() {
    return panelReadFailure(
      this.readError && dashboardReadError(this.readError.error, t("table_codes.load_failed")),
      this.retryCard && dashboardReadError({ code: "connection.failed" }),
    );
  }

  override willUpdate(changed: PropertyValues) {
    if (changed.has("provider")) {
      this.view = null;
      this.readError = undefined;
    }
    if (changed.has("provider") || !this.#stop) void this.#watch();
  }

  override updated(changed: PropertyValues) {
    const left = changed.get("zoneId") as string | null | undefined;
    if (left && !this.zoneId) this.#focusRow(left);
    if (!this.zoneId || !this.view) return;
    this.zoneGone = !this.view.zones.some(({ id }) => id === this.zoneId);
    if (this.zoneGone) void this.address?.write({ orderingZone: null }, true);
  }

  /** Opens again the window a sign-in took off the page. It waits for the zones, because Print reads
   *  the codes of the zones it has when it opens, and does not read again when more arrive. */
  #reopen() {
    const print = this.permissionContinuation?.takeHandOver(CARRIED_PRINT) as
      CarriedPrint | undefined;
    const on = this.view!.zones.filter(isOn);
    if (print && (print.zoneId === null ? on.length : on.some(({ id }) => id === print.zoneId)))
      this.printing = print;
    if (this.permissionContinuation?.takeHandOver(CARRIED_REPLACE)) this.#openReplace();
  }

  readonly #openPrint = () => {
    this.zoneGone = false;
    this.printing = { zoneId: this.lastSavedZoneId };
  };

  readonly #openReplace = () => {
    this.zoneGone = false;
    this.#replaced = false;
    this.replacing = true;
  };

  #open(path: string) {
    const navigation = navigationGuardFor(window);
    return navigation?.write(new URL(path, navigation.href));
  }

  #openRow(zone: TableCodesZone) {
    this.zoneGone = false;
    return opensFloorPlan(zone) ? this.#open(zone.floorPlanHref) : this.zoneEntry.push(zone.id);
  }

  readonly #openPage = async (event: MouseEvent, path: string, ...permissions: string[]) => {
    if (leftToBrowser(event)) return;
    event.preventDefault();
    const continuation = this.permissionContinuation;
    for (const permission of permissions)
      if (
        continuation &&
        !continuation.snapshot().permissions.includes(permission) &&
        (await signInInPlace(continuation, permission)) !== "signed-in"
      )
        return;
    await this.#open(path);
  };

  #state(zone: TableCodesZone, phone: boolean) {
    const [tone, text]: [StatusDotTone, string] = zone.paidBeforeSending
      ? ["hollow", t("table_codes.paid_first")]
      : isOn(zone)
        ? this.#needsCloud
          ? ["hollow", t("table_codes.needs_cloud")]
          : ["success", phone ? t("table_codes.on") : choiceWord(zone)]
        : zone.tableCount === 0
          ? ["hollow", t("table_codes.no_tables")]
          : ["muted", t("table_codes.off")];
    return html`<dashboard-status-dot tone=${tone}></dashboard-status-dot>${text}`;
  }

  get #needsCloud() {
    return !!this.view && needsCloud(this.view.address);
  }

  #paper() {
    if (this.#needsCloud)
      return html`<div class="to-print">
        <span>${t("table_codes.to_order")}</span>
        <wt-button
          variant="secondary"
          href=${CLOUD_PATH}
          data-own-click
          @click=${(event: MouseEvent) => this.#openPage(event, CLOUD_PATH, "system.manage")}
          >${t(this.view?.address === "disconnected" ? "cloud.connect" : "nav.cloud")}</wt-button
        >
      </div>`;
    return this.view?.zones.some(isOn)
      ? html`<wt-button variant="primary" @click=${this.#openPrint}
          >${t("table_codes.print")}</wt-button
        >`
      : nothing;
  }

  #zones() {
    const { view } = this;
    const columns: DataTableColumn<TableCodesZone>[] = [
      { key: "zone", label: t("table_codes.zone"), cell: ({ name }) => name },
      {
        key: "guests",
        label: t("table_codes.guests"),
        cell: (zone) =>
          html`${this.#state(zone, false)}${
            isOn(zone) && this.#needsCloud
              ? html`<div part="choice">${choiceWord(zone)}</div>`
              : nothing
          }`,
      },
      ...(view?.zones.some(isOn)
        ? [
            {
              key: "accept",
              label: t("table_codes.accept"),
              cell: (zone: TableCodesZone) => (isOn(zone) ? acceptedOn(zone) : "—"),
            },
          ]
        : []),
      rowLinkColumn(t("table_codes.zone")),
    ];
    return html`<wt-data-table
      aria-label=${t("table_codes.title")}
      .emptyMessage=${venueWord("venue.no_department_zones")}
      .rows=${view?.zones ?? []}
      .columns=${columns}
      .loading=${!view && !this.readError}
      .readError=${this.readError && { ...this.#failure()!, retry: this.#retry.start }}
      .rowKey=${({ id }: TableCodesZone) => id}
      .phoneRow=${(zone: TableCodesZone) => ({
        title: zone.name,
        end: this.#state(zone, true),
        detail: isOn(zone)
          ? phoneRowJoined(
              [
                choiceWord(zone),
                phoneRowLabelled(
                  t(
                    zone.mode === "on_their_own"
                      ? "table_codes.first_orders"
                      : "table_codes.large_orders",
                  ),
                  acceptedOn(zone),
                ),
              ],
              " · ",
            )
          : nothing,
      })}
      .rowHref=${zoneHref}
      .rowClick=${(zone: TableCodesZone) => void this.#openRow(zone)}
      .rowClickLabel=${({ name }: TableCodesZone) => name}
      >${
        view?.zones.length === 0
          ? html`<wt-button slot="empty-action" variant="secondary" href="/venue-operations"
              >${venueWord("nav.departments_zones")}</wt-button
            >`
          : nothing
      }${this.#zoneNote.render(
        this.zoneGone ? t("table_codes.link_unavailable") : null,
        t("action.close"),
        "row-refusal",
      )}</wt-data-table
    >`;
  }

  #focusRow(id: string) {
    this.renderRoot
      .querySelector("wt-data-table")
      ?.shadowRoot?.querySelector<HTMLElement>(`tr[data-row-key="${CSS.escape(id)}"] .row-activate`)
      ?.focus();
  }

  #zoneWindow() {
    const zone = this.view?.zones.find(({ id }) => id === this.zoneId);
    if (!zone) return nothing;
    return keyed(
      zone.id,
      html`<dashboard-table-codes-zone-dialog
        .zone=${zone}
        .others=${this.view!.zones.filter((other) => other.id !== zone.id && isOn(other))}
        .save=${async (mode: TableOrderingMode, deviceId?: string | null) => {
          await this.provider!.save(zone.id, mode, deviceId);
          this.lastSavedZoneId = zone.id;
        }}
        .permissionContinuation=${this.permissionContinuation}
        @closed=${() => void this.zoneEntry.close(zone.id)}
      ></dashboard-table-codes-zone-dialog>`,
    );
  }

  #printWindow() {
    return this.printing
      ? html`<dashboard-table-codes-print-dialog
          .zones=${this.view?.zones.filter(isOn) ?? []}
          .zoneId=${this.printing.zoneId}
          .tables=${this.printing.tables}
          .provider=${this.provider}
          .permissionContinuation=${this.permissionContinuation}
          @closed=${() => {
            this.printing = undefined;
          }}
        ></dashboard-table-codes-print-dialog>`
      : nothing;
  }

  #replaceWindow() {
    return this.replacing
      ? html`<dashboard-table-codes-replace-dialog
          .replace=${async () => {
            await this.provider!.replace();
            this.#replaced = true;
          }}
          .permissionContinuation=${this.permissionContinuation}
          @closed=${() => {
            this.replacing = false;
            if (this.#replaced) this.printing = { zoneId: null };
          }}
        ></dashboard-table-codes-replace-dialog>`
      : nothing;
  }

  override render() {
    return html`${parentLink({
        href: "/ways-to-order",
        label: `${t("nav.ways")} ›`,
        landmark: t("nav.ways"),
        back: () => void this.address?.write(clearedWay),
      })}
      <div class="heading">
        <h1>${t("table_codes.title")}</h1>
        ${this.#paper()}
      </div>
      ${this.retryCard && !this.readError ? html`<div class="read-failure">${dashboardReadNotice({ code: "connection.failed" }, this.#retry.start, undefined, this.#retry.out)}</div>` : nothing}
      <h2>${t("table_codes.from_phones")}</h2>
      ${this.#zones()}${
        this.view?.zones.some(isOn) || this.limitsUnsaved
          ? html`<dashboard-table-codes-limits-card
              .provider=${this.provider!}
              .openPage=${this.#openPage}
              .onConnectionFailure=${this.#cardConnection}
              @unsaved-change=${(event: CustomEvent<boolean>) => {
                this.limitsUnsaved = event.detail;
              }}
              .permissionContinuation=${this.permissionContinuation}
            ></dashboard-table-codes-limits-card>`
          : nothing
      }${
        this.view?.zones.some(isOn) && !this.#needsCloud
          ? html`<div class="foot">
              <wt-button variant="secondary" @click=${this.#openReplace}
                >${t("table_codes.replace")}</wt-button
              >
            </div>`
          : nothing
      }${this.#zoneWindow()}${this.#replaceWindow()}${this.#printWindow()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-table-codes-page": TableCodesPage;
  }
}
