import { LitElement, css, html, nothing, type PropertyValues } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import "@waitron/ui/src/components/wt-disclosure.js";
import { repeat } from "lit/directives/repeat.js";
import { keyed } from "lit/directives/keyed.js";
import {
  baseStyles,
  buttonRowStyles,
  fieldFeedbackStyles,
  FormFeedback,
  EMPTY_REQUIRED,
  navigationGuardFor,
  pageTitleStyles,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-combobox.js";
import {
  makeT,
  signInInPlace,
  type DashboardPermissionContinuation,
  type DepartmentPhoneDraft,
  type TableCodesAddress,
  type TableCodesAvailability,
  type TableCodesProvider,
  type TableCodesView,
  type TableCodesZone,
} from "@waitron/dashboard-kit";
import { fill, t } from "../i18n/t.js";
import { leftToBrowser } from "../navigation.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { customerMenuLink } from "../widgets/customer-menu-link.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { switchHintStyles, switchWithHint } from "../widgets/switch-hint.js";
import { PanelRetry } from "./panel-retry.js";
import { centsToDecimal } from "@waitron/shared";
import {
  approvalLimits,
  approvalLimitStyles,
  wholeDishes,
  centsAboveZero,
  canOffer,
  missingPayment,
} from "./table-codes-limits-card.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import { CARRIED_PAPER, type CarriedPaper, type PaperUse } from "./table-codes-paper-dialog.js";

const CLOUD_PATH = "/cloud";

const venueWord = makeT<"venue.by_zone" | "venue.same_as_department">();

const needsPayment = (zone: TableCodesZone, payment?: TableCodesAvailability) =>
  zone.paidBeforeSending && !(zone.phonePayment && payment?.card && payment.email);

const takingOrders = (payment?: TableCodesAvailability) => (zone: TableCodesZone) =>
  zone.mode !== "off" && !needsPayment(zone, payment);

function watchZones(
  provider: TableCodesProvider,
  publish: Parameters<TableCodesProvider["watch"]>[0],
  paymentChanged: (payment: TableCodesAvailability) => void,
  departmentId: string,
) {
  let stopPayment: (() => void) | undefined;
  let latest: TableCodesView | null = null;
  let paymentError: unknown;
  const stop = provider.watch((all, error) => {
    const view = all && {
      ...all,
      zones: all.zones.filter((zone) => zone.departmentId === departmentId),
    };
    latest = view;
    if (!view) {
      stopPayment?.();
      stopPayment = undefined;
      paymentError = undefined;
    } else if (!stopPayment) {
      stopPayment = provider.watchAvailability((settings, failure) => {
        if (!latest) return;
        paymentError = settings ? undefined : failure;
        if (settings) paymentChanged(settings);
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

const needsCloud = (address: TableCodesAddress) =>
  address === "disconnected" || address === "not_ready";

@customElement("dashboard-table-codes-page")
export class TableCodesPage extends LitElement {
  static override styles = [
    baseStyles,
    buttonRowStyles,
    fieldFeedbackStyles,
    switchHintStyles,
    FirstListRead.styles,
    approvalLimitStyles,
    pageTitleStyles,
    dashboardReadNoticeStyles,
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
      .phone-settings,
      .group {
        display: grid;
        gap: var(--wt-space-4);
        grid-template-columns: minmax(0, 1fr);
      }
      .zone-hint {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      .phone-settings h2 {
        margin: var(--wt-space-2) 0 0;
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
        text-transform: uppercase;
      }
      .to-print {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--wt-space-3);
      }
    `,
  ];

  @property({ attribute: false }) provider?: TableCodesProvider;
  @property({ attribute: false }) departmentId?: string;
  @property({ attribute: false }) phoneDraft?: DepartmentPhoneDraft;
  @property({ attribute: false }) permissionContinuation?: DashboardPermissionContinuation;
  lastSavedZoneId: string | null = null;

  @state() private payment?: TableCodesAvailability;
  get #isOn() {
    return takingOrders(this.payment);
  }
  @state() private view: TableCodesView | null = null;
  @state() private readError?: { error: unknown };
  /** The Print or Replace window, and what it opens on. */
  @state() private paper?: CarriedPaper;
  readonly #retry = new PanelRetry(this, ".read-failure", () => this.#watch());
  readonly #loading = new FirstListRead(
    this,
    () => this.departmentId !== undefined && !this.readError && (!this.view || !this.payment),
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
    const departmentId = this.departmentId;
    if (departmentId === undefined) return Promise.resolve();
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
          departmentId,
        );
      this.#stop = () => {
        stop?.();
        settle();
      };
    });
  }

  #addressFocused = false;

  override willUpdate(changed: PropertyValues) {
    this.#addressFocused = !!this.shadowRoot?.activeElement?.matches(".choose-address a");
    const restart = changed.has("provider") || changed.has("departmentId");
    if (changed.has("departmentId") && this.hasUpdated) this.lastSavedZoneId = null;
    if (restart) {
      this.paper = undefined;
      this.#restored = false;
      this.payment = undefined;
      this.view = null;
      this.readError = undefined;
    }
    if (restart || !this.#stop) void this.#watch();
  }

  override updated(changed: PropertyValues<this>) {
    const refusal = this.phoneDraft?.refusal;
    if (
      changed.has("phoneDraft") &&
      refusal?.zoneConflict &&
      changed.get("phoneDraft")?.refusal !== refusal
    ) {
      const control = this.renderRoot.querySelector<LitElement>("[data-zone-conflict]");
      if (control) void control.updateComplete.then(() => control.focus());
    }
    if (this.#addressFocused && !this.renderRoot.querySelector(".choose-address"))
      this.renderRoot.querySelector<HTMLElement>("h2[tabindex]")?.focus();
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
    this.paper = { use: "print", zoneId: this.lastSavedZoneId };
  };

  readonly #openReplace = () => {
    this.paper = { use: "replace", tables: [] };
  };

  #open(path: string) {
    const navigation = navigationGuardFor(window);
    return navigation?.write(new URL(path, navigation.href));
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
      ? html`<wt-button variant="secondary" @click=${this.#openPrint}
          >${t("table_codes.print")}</wt-button
        >`
      : nothing;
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

  #replace() {
    return this.view?.zones.some(this.#isOn) && !this.#needsCloud
      ? html`<div class="foot">
          <wt-button variant="secondary" @click=${this.#openReplace}
            >${t("table_codes.replace")}</wt-button
          >
        </div>`
      : nothing;
  }

  #editPhone(phone: Partial<DepartmentPhoneDraft["phone"]>) {
    this.#change({ phone });
  }

  #editZone(id: string, change: object) {
    this.lastSavedZoneId = id;
    this.#change({ zones: { [id]: change } });
  }

  #change(detail: object) {
    this.dispatchEvent(
      new CustomEvent("department-phone-change", {
        bubbles: true,
        composed: true,
        detail,
      }),
    );
  }

  #phoneSwitch(field: "phoneOrders" | "phonePayment", label: string) {
    const { phone, refusal } = this.phoneDraft!;
    const message = refusal?.field === field && !refusal.zoneId ? refusal.message : "";
    const hint = message && refusal?.zoneConflict;
    const control = html`<wt-switch
      name=${field}
      label=${label}
      ?data-zone-conflict=${hint}
      aria-invalid=${message && !hint ? "true" : nothing}
      .description=${message}
      .checked=${phone[field]}
      @wt-change=${({ detail }: CustomEvent<{ checked: boolean }>) => this.#editPhone({ [field]: detail.checked })}
    ></wt-switch>`;
    if (hint) return switchWithHint(control, message);
    return html`<div>
      ${control} ${message ? html`<p class="error" role="alert">${message}</p>` : nothing}
    </div>`;
  }

  readonly #limitFeedback = new FormFeedback(this);
  #dishes = "";
  #amount = "";

  #limits({ phone, refusal, attempted, zones }: DepartmentPhoneDraft) {
    if (phone.approveEveryOrder && !zones.some((zone) => zone.approveEveryOrder === false))
      return nothing;
    const { approvalDishes, approvalCents } = phone;
    // Keep the text being typed, including a decimal separator before the first cent.
    if ((wholeDishes(this.#dishes) ?? 0) !== approvalDishes) this.#dishes = String(approvalDishes);
    if ((centsAboveZero(this.#amount) ?? 0) !== approvalCents)
      this.#amount = centsToDecimal(approvalCents);
    const errors = {
      ...(!approvalDishes
        ? { dishes: this.#dishes.trim() ? t("backup.retention_invalid") : EMPTY_REQUIRED }
        : {}),
      ...(!approvalCents
        ? { amount: this.#amount.trim() ? t("table_codes.amount_invalid") : EMPTY_REQUIRED }
        : {}),
    };
    const shown = attempted ? errors : this.#limitFeedback.validation(errors);
    return approvalLimits(
      { dishes: this.#dishes, amount: this.#amount },
      {
        busy: false,
        locales: [],
        numberFeedback: this.#limitFeedback,
        error: (key) => {
          const field = key === "dishes" ? "approvalDishes" : "approvalCents";
          return refusal?.field === field
            ? refusal.message
            : (shown[key as keyof typeof errors] ?? "");
        },
      },
      ({ dishes, amount }) => {
        if (dishes !== undefined) {
          this.#dishes = dishes;
          this.#editPhone({ approvalDishes: wholeDishes(dishes) ?? 0 });
        }
        if (amount !== undefined) {
          this.#amount = amount;
          this.#editPhone({ approvalCents: centsAboveZero(amount) ?? 0 });
        }
      },
    );
  }

  #addressReminder() {
    return this.view?.address === "ready" &&
      this.view.publicAddressUrl &&
      this.view.zones.some(this.#isOn)
      ? html`<p class="choose-address">
          ${t("table_codes.choose_address")}
          ${customerMenuLink(this.view.publicAddressUrl, false, t("table_codes.choose_address_link"))}
        </p>`
      : nothing;
  }

  #phoneSettings() {
    if (!this.readError && (!this.view || !this.payment)) return this.#loading.render();
    const paper = html`<div class="to-print">${this.#paper()}${this.#replace()}</div>`;
    if (!this.phoneDraft || !this.view) return paper;
    const { phone, refusal } = this.phoneDraft;
    return html`<div class="phone-settings">
      ${this.#phoneSwitch("phoneOrders", t("table_codes.phone_orders"))}
      ${
        !this.payment
          ? nothing
          : canOffer(this.payment)
            ? this.#phoneSwitch("phonePayment", t("table_codes.phone_payment"))
            : missingPayment(this.payment, this.#openPage)
      }
      ${this.#addressReminder()} ${paper}
      <h2 tabindex="-1">${t("table_codes.approval")}</h2>
      <wt-segmented-control
        name="approveEveryOrder"
        hide-label
        label=${t("table_codes.approval")}
        .options=${[
          { value: "first", label: t("table_codes.first") },
          { value: "every", label: t("table_codes.every") },
        ]}
        .value=${phone.approveEveryOrder ? "every" : "first"}
        .error=${refusal?.field === "approveEveryOrder" && !refusal.zoneId ? refusal.message : ""}
        @wt-change=${({ detail }: CustomEvent<{ value: string }>) => this.#editPhone({ approveEveryOrder: detail.value === "every" })}
      ></wt-segmented-control>
      ${this.#limits(this.phoneDraft)} ${this.#tills()}
      ${
        this.phoneDraft.zones.length
          ? html`<h2>${venueWord("venue.by_zone")}</h2>
              ${repeat(
                this.phoneDraft.zones,
                (zone) => zone.id,
                (zone) => this.#phoneZone(zone),
              )}`
          : nothing
      }
    </div>`;
  }

  #tillNames(ids: string[]) {
    const devices = this.view!.zones.flatMap((zone) => zone.devices);
    return (
      ids
        .map((id) => devices.find((device) => device.id === id)?.name)
        .filter(Boolean)
        .join(", ") || t("table_codes.any_device")
    );
  }

  #phoneZone(zone: DepartmentPhoneDraft["zones"][number]) {
    const { phone, refusal } = this.phoneDraft!;
    const error = refusal?.zoneId === zone.id ? refusal : undefined;
    const fields: { label: string; value: string }[] = [];
    const choice = (
      field: "tableOrdering" | "phonePayment" | "approveEveryOrder",
      label: string,
      follows: boolean,
    ) => {
      const approval = field === "approveEveryOrder";
      const yes = approval ? "every" : "on";
      const no = approval ? "first" : "off";
      const options = approval
        ? [
            { value: no, label: t("table_codes.first") },
            { value: yes, label: t("table_codes.every") },
          ]
        : [
            { value: yes, label: t("table_codes.on") },
            { value: no, label: t("table_codes.off") },
          ];
      const current = zone[field];
      const value = current == null ? "" : current === true || current === "on" ? yes : no;
      const inherited = follows ? yes : no;
      if (value && value !== inherited)
        fields.push({ label, value: options.find((o) => o.value === value)!.label });
      const feedback = error?.field === field ? error : undefined;
      return html`<wt-segmented-control
        name=${field}
        label=${label}
        .options=${[{ value: "", label: t("inherit.label"), inherited: true }, ...options]}
        .value=${value}
        .inheritedValue=${inherited}
        inherited-suffix=${t("inherit.suffix")}
        ?data-zone-conflict=${feedback?.zoneConflict}
        .hint=${feedback?.zoneConflict ? feedback.message : ""}
        .error=${feedback && !feedback.zoneConflict ? feedback.message : ""}
        @wt-change=${({ detail: { value } }: CustomEvent<{ value: string }>) => this.#editZone(zone.id, { [field]: value === "" ? null : field === "tableOrdering" ? value : value === yes })}
      ></wt-segmented-control>`;
    };
    const orders = choice("tableOrdering", t("table_codes.phone_orders"), phone.phoneOrders);
    const payment =
      this.payment && canOffer(this.payment)
        ? choice("phonePayment", t("table_codes.phone_payment"), phone.phonePayment)
        : nothing;
    const approval = choice(
      "approveEveryOrder",
      t("table_codes.approval"),
      phone.approveEveryOrder,
    );
    if (
      zone.orderDeviceIds &&
      (zone.orderDeviceIds.length !== phone.orderDeviceIds.length ||
        zone.orderDeviceIds.some((id) => !phone.orderDeviceIds.includes(id)))
    )
      fields.push({
        label: t("table_codes.accepted_on"),
        value: this.#tillNames(zone.orderDeviceIds),
      });
    const excluded =
      zone.tablePayFirst &&
      phone.phoneOrders &&
      (!(zone.phonePayment ?? phone.phonePayment) || (this.payment && !canOffer(this.payment)));
    return html`<wt-disclosure
      card
      heading=${zone.name}
      .summary=${fields.length ? "" : venueWord("venue.same_as_department")}
      .summaryFields=${fields}
      ?has-error=${!!error}
    >
      <div class="group">
        ${orders}${excluded ? html`<span class="zone-hint">${fill("table_codes.zone_paid_first", { zone: zone.name })}</span>` : nothing}${payment}${approval}${this.#tills(zone)}
      </div>
    </wt-disclosure>`;
  }

  #tills(zone?: DepartmentPhoneDraft["zones"][number]) {
    const { phone, refusal } = this.phoneDraft!;
    const devices = new Map(
      this.view!.zones.filter((row) => !zone || zone.id === row.id).flatMap(({ devices }) =>
        devices.map((device) => [device.id, device] as const),
      ),
    );
    const valueLabel = this.#tillNames(phone.orderDeviceIds.filter((id) => devices.has(id)));
    const any = "any-till";
    return html`<wt-combobox
      name="orderDeviceIds"
      multiple
      ?required=${!zone}
      inherited-suffix=${t("inherit.suffix")}
      show-empty-option
      search="auto"
      label=${t("table_codes.accepted_on")}
      .options=${[
        ...(zone
          ? [
              {
                value: "",
                inherited: true,
                valueLabel,
                label: fill("inherit.value", { value: valueLabel }),
              },
            ]
          : []),
        ...Array.from(devices.values(), ({ id, name, profile }) => ({
          value: id,
          label: name,
          description: profile,
        })),
        {
          value: zone ? any : "",
          label: t("table_codes.any_device"),
          fixed: true,
          exclusive: !!zone,
        },
      ]}
      .values=${!zone ? phone.orderDeviceIds : zone.orderDeviceIds?.length === 0 ? [any] : (zone.orderDeviceIds ?? [])}
      .error=${refusal?.field === "orderDeviceIds" && refusal.zoneId === zone?.id ? refusal.message : ""}
      @wt-change=${({ detail }: CustomEvent<{ values: string[] }>) => {
        const { values } = detail;
        if (!zone) this.#editPhone({ orderDeviceIds: values });
        else
          this.#editZone(zone.id, {
            orderDeviceIds: values.length === 0 ? null : values.includes(any) ? [] : values,
          });
      }}
    ></wt-combobox>`;
  }

  override render() {
    if (this.departmentId === undefined) return nothing;
    return html`${
      this.readError
        ? html`<div class="read-failure">
            ${dashboardReadNotice(this.readError.error, this.#retry.start, t("table_codes.settings_load_failed"), this.#retry.out)}
          </div>`
        : nothing
    }${this.#phoneSettings()}${this.#paperWindow()}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-table-codes-page": TableCodesPage;
  }
}
