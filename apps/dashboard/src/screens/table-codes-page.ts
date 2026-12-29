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
import { phoneRowLabelled } from "@waitron/ui/src/components/wt-data-table-phone-row.js";
import {
  makeT,
  panelReadFailure,
  signInInPlace,
  type DashboardPermissionContinuation,
  type TableCodesAddress,
  type TableCodesPayment,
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
import { customerMenuLink } from "../widgets/customer-menu-link.js";
import { parentLink, parentLinkStyles } from "../widgets/parent-link.js";
import "../widgets/status-dot.js";
import type { StatusDotTone } from "../widgets/status-dot.js";
import { titleRowStyles } from "../widgets/title-row.js";
import { PanelRetry } from "./panel-retry.js";
import { canOffer } from "./table-codes-limits-card.js";
import { CARRIED_PAPER, type CarriedPaper, type PaperUse } from "./table-codes-paper-dialog.js";
import "./table-codes-zone-dialog.js";

const CLOUD_PATH = "/cloud";

/** Venue-service names its own page and an empty list of zones; its words are registered with the provider this page needs. */
const venueWord = makeT<"nav.departments_zones" | "venue.no_department_zones">();

const needsPayment = (zone: TableCodesZone, payment?: TableCodesPayment) =>
  zone.paidBeforeSending && !(payment?.phonePayment && canOffer(payment));

export const takingOrders = (payment?: TableCodesPayment) => (zone: TableCodesZone) =>
  zone.mode !== "off" && !needsPayment(zone, payment);

export function watchZones(
  provider: TableCodesProvider,
  publish: Parameters<TableCodesProvider["watch"]>[0],
  paymentChanged: (payment: TableCodesPayment) => void,
  showCard = false,
) {
  let stopPayment: (() => void) | undefined;
  let latest: TableCodesView | null = null;
  let paymentError: unknown;
  const stop = provider.watch((view, error) => {
    latest = view;
    // The card owns the settings subscription while visible so retry can release the failed read.
    if (
      !view?.zones.some((zone) => zone.paidBeforeSending) ||
      (showCard && view.zones.some((zone) => zone.mode !== "off"))
    ) {
      stopPayment?.();
      stopPayment = undefined;
      paymentError = undefined;
    } else if (!stopPayment) {
      stopPayment = provider.watchSettings((settings, failure) => {
        if (!latest) return;
        paymentError = settings ? undefined : failure;
        if (settings) paymentChanged(settings.payment);
        publish(latest, paymentError);
      });
    }
    publish(view, error ?? paymentError);
  });
  return () => {
    stopPayment?.();
    stop();
  };
}

export const needsCloud = (address: TableCodesAddress) =>
  address === "disconnected" || address === "not_ready";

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
      wt-data-table[phone-rows]::part(phone-row-end) {
        flex: none;
        max-inline-size: 55%;
        text-align: end;
        text-wrap: wrap;
      }
      .read-failure {
        margin-block-end: var(--wt-space-3);
      }
      h2 {
        margin: 0 0 var(--wt-space-3);
        font-size: var(--wt-font-size-lg);
        font-weight: var(--wt-font-weight-bold);
      }
      .choose-address {
        margin: 0 0 var(--wt-space-4);
      }
      .choose-address a {
        display: inline-flex;
        align-items: center;
        gap: var(--wt-space-1);
        min-height: var(--wt-tap-min);
        color: var(--wt-color-primary-text);
      }
      .to-print {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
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

  @state() private payment?: TableCodesPayment;
  get #isOn() {
    return takingOrders(this.payment);
  }
  @state() private view: TableCodesView | null = null;
  @state() private readError?: { error: unknown };
  /** Reads the card again. Set only while the card cannot reach the box. */
  @state() private retryCard?: () => Promise<unknown>;
  @state() private limitsUnsaved = false;
  /** The Print or Replace window, and what it opens on. */
  @state() private paper?: CarriedPaper;
  @state() private zoneGone = false;
  readonly #zoneNote = new ListRefusalActions(this, "wt-data-table", () => {
    this.zoneGone = false;
  });
  readonly #retry = new PanelRetry(this, "wt-data-table, .read-failure", () =>
    Promise.all([this.readError && this.#watch(), this.retryCard?.()]),
  );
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
      const stop =
        this.provider &&
        watchZones(
          this.provider,
          (view, error) => {
            if (view) this.view = view;
            this.readError = view && !error ? undefined : { error };
            this.#reopen();
            settle();
          },
          (payment) => {
            this.payment = payment;
          },
          true,
        );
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

  #addressFocused = false;

  override willUpdate(changed: PropertyValues) {
    this.#addressFocused = !!this.shadowRoot?.activeElement?.matches(".choose-address a");
    if (changed.has("provider")) {
      this.#restored = false;
      this.payment = undefined;
      this.view = null;
      this.readError = undefined;
    }
    if (changed.has("provider") || !this.#stop) void this.#watch();
  }

  override updated(changed: PropertyValues) {
    if (this.#addressFocused && !this.renderRoot.querySelector(".choose-address"))
      this.renderRoot.querySelector<HTMLElement>("h1")?.focus();
    const left = changed.get("zoneId") as string | null | undefined;
    if (left && !this.zoneId) this.#focusRow(left);
    if (!this.zoneId || !this.view) return;
    this.zoneGone = !this.view.zones.some(({ id }) => id === this.zoneId);
    if (this.zoneGone) void this.address?.write({ orderingZone: null }, true);
  }

  #restored = false;

  /** Print needs the zones and payment together because taking the saved selection consumes it. */
  #reopen() {
    if (
      this.#restored ||
      !this.view ||
      (!this.payment && this.view.zones.some((zone) => zone.paidBeforeSending))
    )
      return;
    this.#restored = true;
    const paper = this.permissionContinuation?.takeHandOver(CARRIED_PAPER) as
      CarriedPaper | undefined;
    if (paper) this.#openPaper(paper);
  }

  #offered(use: PaperUse) {
    const zones = this.view?.zones ?? [];
    return use === "print" ? zones.filter(this.#isOn) : zones;
  }

  /** Opens the window on a choice made before, unless its zone is no longer offered. */
  #openPaper(paper: CarriedPaper) {
    const offered = this.#offered(paper.use);
    if (paper.zoneId === null ? offered.length : offered.some(({ id }) => id === paper.zoneId))
      this.paper = paper;
  }

  readonly #openPrint = () => {
    this.zoneGone = false;
    this.paper = { use: "print", zoneId: this.lastSavedZoneId };
  };

  readonly #openReplace = () => {
    this.zoneGone = false;
    this.paper = { use: "replace", tables: [] };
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
        (await signInInPlace(continuation, permission, "permission_sign_in.open_page")) !==
          "signed-in"
      )
        return;
    await this.#open(path);
  };

  #state(zone: TableCodesZone) {
    if (zone.paidBeforeSending && !this.payment) return "—";
    const [tone, text]: [StatusDotTone, string] = needsPayment(zone, this.payment)
      ? ["hollow", t("table_codes.needs_payment")]
      : this.#isOn(zone)
        ? this.#needsCloud
          ? ["hollow", t("table_codes.needs_cloud")]
          : ["success", t("table_codes.on")]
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
    return this.view?.zones.some(this.#isOn)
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
        cell: (zone) => this.#state(zone),
      },
      ...(view?.zones.some(this.#isOn)
        ? [
            {
              key: "accept",
              label: t("table_codes.accept"),
              cell: (zone: TableCodesZone) => (this.#isOn(zone) ? acceptedOn(zone) : "—"),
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
        end: this.#state(zone),
        detail: this.#isOn(zone)
          ? phoneRowLabelled(t("table_codes.first_orders"), acceptedOn(zone))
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
    if (!zone || (zone.paidBeforeSending && !this.payment)) return nothing;
    return keyed(
      zone.id,
      html`<dashboard-table-codes-zone-dialog
        .zone=${zone}
        .payment=${this.payment}
        .openPage=${this.#openPage}
        .enablePayment=${async (revision: number) => {
          const saved = await this.provider!.savePayment({ phonePayment: true, revision });
          this.payment = saved;
        }}
        .others=${this.view!.zones.filter((other) => other.id !== zone.id && this.#isOn(other))}
        .save=${async (mode: TableOrderingMode, deviceId?: string | null) => {
          await this.provider!.save(zone.id, mode, deviceId);
          this.lastSavedZoneId = zone.id;
        }}
        .permissionContinuation=${this.permissionContinuation}
        @closed=${() => void this.zoneEntry.close(zone.id)}
      ></dashboard-table-codes-zone-dialog>`,
    );
  }

  #paperWindow() {
    const { paper } = this;
    if (!paper) return nothing;
    return keyed(
      paper.use,
      html`<dashboard-table-codes-paper-dialog
        .use=${paper.use}
        .zones=${this.#offered(paper.use)}
        .zoneId=${paper.zoneId}
        .tables=${paper.tables}
        .provider=${this.provider}
        .permissionContinuation=${this.permissionContinuation}
        @closed=${({ detail }: CustomEvent<CarriedPaper | null>) => {
          this.paper = undefined;
          if (detail) this.#openPaper({ ...detail, use: "print" });
        }}
      ></dashboard-table-codes-paper-dialog>`,
    );
  }

  override render() {
    return html`${parentLink({
        href: "/ways-to-order",
        label: `${t("nav.ways")} ›`,
        landmark: t("nav.ways"),
        back: () => void this.address?.write(clearedWay),
      })}
      <div class="heading">
        <h1 tabindex="-1">${t("table_codes.title")}</h1>
        ${this.#paper()}
      </div>
      ${
        this.view?.address === "ready" &&
        this.view.publicAddressUrl &&
        this.view.zones.some(this.#isOn)
          ? html`<p class="choose-address">
              ${t("table_codes.choose_address")}
              ${customerMenuLink(this.view.publicAddressUrl, false, t("table_codes.choose_address_link"))}
            </p>`
          : nothing
      }
      ${this.retryCard && !this.readError ? html`<div class="read-failure">${dashboardReadNotice({ code: "connection.failed" }, this.#retry.start, undefined, this.#retry.out)}</div>` : nothing}
      <h2>${t("table_codes.from_phones")}</h2>
      ${this.#zones()}${
        this.view?.zones.some((zone) => zone.mode !== "off") || this.limitsUnsaved
          ? html`<dashboard-table-codes-limits-card
              .provider=${this.provider!}
              .onPayment=${(payment: TableCodesPayment) => {
                this.payment = payment;
                this.#reopen();
              }}
              .payFirstZones=${this.view?.zones.filter((zone) => zone.paidBeforeSending && zone.mode !== "off").map((zone) => zone.name) ?? []}
              .openPage=${this.#openPage}
              .onConnectionFailure=${this.#cardConnection}
              @unsaved-change=${(event: CustomEvent<boolean>) => {
                this.limitsUnsaved = event.detail;
              }}
              .permissionContinuation=${this.permissionContinuation}
            ></dashboard-table-codes-limits-card>`
          : nothing
      }${
        this.view?.zones.some(this.#isOn) && !this.#needsCloud
          ? html`<div class="foot">
              <wt-button variant="secondary" @click=${this.#openReplace}
                >${t("table_codes.replace")}</wt-button
              >
            </div>`
          : nothing
      }${this.#zoneWindow()}${this.#paperWindow()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-table-codes-page": TableCodesPage;
  }
}
