import { createRef, ref } from "lit/directives/ref.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { CloudApi, type CustomerMenuCloudStatus } from "../api/cloud-api.js";
import { OnlineSharing, onlineSharingStyles } from "../widgets/online-sharing.js";
import {
  customerOrderPath,
  formatTimeRange,
  foldForSearch,
  isCustomerMenuAddress,
} from "@waitron/shared";
import {
  onlineAddressStyles,
  onlineAddressInput,
  onlineLinkConfirmation,
} from "../widgets/online-address-input.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { DashboardRequest, CollectionProvider, CollectionView } from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  EMPTY_REQUIRED,
  FormFeedback,
  saveActionState,
  submitOnEnter,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-switch.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import { fill, t } from "../i18n/t.js";

const unavailableMessage = {
  disconnected: "cloud.access_disconnected",
  remote_off: "cloud.outside_unavailable",
  waiting: "table_codes.no_address",
  plan_required: "collection.plan_required",
  unavailable: "customer_menu.not_public",
} as const;

const numbers = ["preparationMinutes", "intervalMinutes", "limit"] as const;
type Draft = Record<(typeof numbers)[number], string> & {
  enabled: boolean;
  zoneId: string;
  address: string;
};
type Change = CustomEvent<{ value: string }>;

type EditorView = CollectionView & { hoursPending?: boolean };

@customElement("dashboard-collection-dialog")
export class CollectionDialog extends LitElement {
  static override styles = [
    baseStyles,
    FirstListRead.styles,
    onlineSharingStyles,
    onlineAddressStyles,
    dashboardReadNoticeStyles,
    css`
      .fields,
      .pair {
        display: grid;
        gap: var(--wt-space-4);
      }
      .fields {
        grid-template-columns: minmax(0, 1fr);
      }
      :host(:not([slot="collection"])) .fields {
        margin-block-end: var(--wt-space-6);
      }
      .pair {
        grid-template-columns: repeat(
          auto-fit,
          minmax(min(100%, max(calc(50% - var(--wt-space-2)), calc(var(--wt-space-6) * 5))), 1fr)
        );
      }
      .online-sharing {
        max-inline-size: calc(
          var(--qr-plate-size) + var(--wt-space-4) + 6 * var(--wt-space-6) + var(--wt-space-2)
        );
      }
      .fields strong {
        display: block;
      }
      .schedule span {
        white-space: nowrap;
      }
      .counter-label,
      .schedule,
      h2 {
        color: var(--wt-color-text-muted);
        font-size: var(--wt-font-size-sm);
      }
      h2 {
        margin: var(--wt-space-3) 0 0;
        text-transform: uppercase;
      }
      .pair > * {
        min-width: 0;
      }
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
    `,
  ];
  @property({ attribute: false }) provider?: CollectionProvider;
  @property({ attribute: false }) request?: DashboardRequest;
  readonly #sharing = new OnlineSharing(this);
  @state() private unavailable?: Exclude<CustomerMenuCloudStatus["status"], "ready">;
  @state() private orderPrefix?: string | null;
  #stop?: () => void;
  @state() private failure?: { error: unknown };
  #latest?: EditorView;
  @state() private linkFailure?: { error: unknown };
  async #readLink() {
    this.unavailable = undefined;
    this.orderPrefix = undefined;
    this.linkFailure = undefined;
    const request = this.request;
    if (!request) return;
    const api = new CloudApi((url, method, body) => request(url, method, body, { passive: true }));
    try {
      const [cloud, languages] = await Promise.all([
        api.getCustomerMenuCloudStatus("collection"),
        api.getContentLanguages(),
      ]);
      if (request !== this.request) return;
      if (cloud.status !== "ready") this.unavailable = cloud.status;
      this.orderPrefix =
        cloud.status === "ready"
          ? cloud.origin + customerOrderPath(languages.defaultLanguage) + "/"
          : null;
    } catch (error) {
      if (request === this.request) this.linkFailure = { error };
    }
  }
  override willUpdate(changes: Map<PropertyKey, unknown>) {
    if (changes.has("request")) void this.#readLink();
    if (changes.has("provider")) {
      this.#close();
      this.#latest = undefined;
      this.#watch();
    }
  }
  readonly #initial = new FirstListRead(
    this,
    () => !!this.provider && !this.draft && !this.failure,
  );
  #watch() {
    this.#stop?.();
    this.failure = undefined;
    const provider = this.provider;
    if (!provider) return;
    this.read = provider.read;
    this.save = provider.save;
    this.#stop = provider.watch((view, error) => {
      this.failure = view ? undefined : { error };
      if (!view) return;
      this.#latest = view;
      if (!this.draft) this.show(view, this);
      else if (!this.saving && !this.#leave?.scope.isDirty()) this.#apply(view);
    });
  }
  #apply(view: CollectionView) {
    this.#view = view;
    this.draft = this.#draft(view);
    this.#leave!.scope.commit(this.draft);
    this.#feedback.reset();
    this.error = "";
    this.taken = false;
  }
  @property({ attribute: false }) read!: CollectionProvider["read"];
  @property({ attribute: false }) save!: CollectionProvider["save"];
  @state() private draft?: Draft;
  @state() private saving = false;

  @state() private confirming = false;
  @state() private taken = false;
  @state() private error = "";
  readonly #feedback = new FormFeedback(this);
  #view!: EditorView;
  #opener!: HTMLElement;
  #leave?: ReturnType<typeof draftScopeFor<Draft>>;

  show(view: CollectionView, opener: HTMLElement) {
    if (this.draft) return;
    this.#feedback.reset();
    this.taken = false;
    this.#view = view;
    this.#opener = opener;
    this.draft = this.#draft(view);
    this.#leave = draftScopeFor(this, {
      id: this,
      current: () => this.draft!,
      snapshot: (d) => d,
      equal: (a, b) =>
        (!a.enabled || a.address === b.address) &&
        a.enabled === b.enabled &&
        a.zoneId === b.zoneId &&
        numbers.every((k) => a[k] === b[k]),
      restore: (d) => {
        this.taken = false;
        this.draft = d;
        this.error = "";
      },
    });
  }

  #draft(view: CollectionView): Draft {
    const doc = view.doc;
    return {
      enabled: doc.enabled,
      address:
        doc.address ??
        (doc.enabled
          ? ""
          : foldForSearch(view.counters[0]?.departmentName ?? "")
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-/, "")
              .slice(0, 63)
              .replace(/-$/, "")),
      zoneId:
        view.counters.length === 1
          ? view.counters[0]!.id
          : (view.counters.find((c) => c.id === doc.zoneId)?.id ?? ""),
      preparationMinutes: String(doc.preparationMinutes),
      intervalMinutes: String(doc.intervalMinutes),
      limit: String(doc.limit),
    };
  }

  #close() {
    this.#leave?.scope.dispose();
    this.#leave = undefined;
    this.confirming = false;
    this.draft = undefined;
    this.error = "";
    this.saving = false;
  }
  override disconnectedCallback() {
    this.#stop?.();
    this.#close();
    super.disconnectedCallback();
  }
  readonly #beforeClose = async (reason: LeaveReason) => {
    const leave = this.#leave?.coordinator;
    return (
      !leave || (await leave.request({ scopes: [this], reason, proceed() {} })) === "proceeded"
    );
  };
  #edit(patch: Partial<Draft>) {
    if (!this.draft || this.saving) return;
    if ("address" in patch || "enabled" in patch) this.taken = false;
    this.draft = { ...this.draft, ...patch };
    this.error = "";
    this.#leave?.scope.changed();
  }
  #invalid(d: Draft) {
    const bad = (value: string, max: number) =>
      !/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max;
    return {
      address:
        d.enabled &&
        (this.taken || (!!d.address && !isCustomerMenuAddress(d.address.toLowerCase()))),
      zoneId: (d.enabled || !!d.zoneId) && !this.#view.counters.some((c) => c.id === d.zoneId),
      preparationMinutes: bad(d.preparationMinutes, 1440),
      intervalMinutes: bad(d.intervalMinutes, 1440),
      limit: bad(d.limit, Number.MAX_SAFE_INTEGER),
    };
  }
  async #submit(confirmed = false) {
    const d = this.draft;
    const scope = this.#leave?.scope;
    if (!scope || !d || this.saving || saveActionState(scope).unchanged) return;

    this.#feedback.press();
    if (Object.values(this.#invalid(d)).some(Boolean)) {
      await this.#feedback.focus(this.renderRoot);
      return;
    }
    const saved = this.#view.doc;
    if (
      !confirmed &&
      this.orderPrefix !== null &&
      saved.enabled &&
      saved.address &&
      (!d.enabled || d.address.toLowerCase() !== saved.address)
    ) {
      this.confirming = true;
      return;
    }
    this.saving = true;
    this.error = "";
    try {
      const address = d.enabled ? d.address.toLowerCase() : this.#view.doc.address;
      const doc = {
        ...(address && { address }),
        enabled: d.enabled,
        zoneId: d.zoneId || null,
        preparationMinutes: Number(d.preparationMinutes),
        intervalMinutes: Number(d.intervalMinutes),
        limit: Number(d.limit),
      };
      await this.save(doc, this.#view.revision);
      if (scope !== this.#leave?.scope) return;
      scope.commit(d);
      if (this.provider) {
        this.saving = false;
        if (!this.#latest || this.#latest.revision <= this.#view.revision)
          this.#latest = {
            ...this.#view,
            doc,
            hoursPending: !!this.#view.hoursPending || saved.zoneId !== doc.zoneId,
          };
        this.#apply(this.#latest);
      } else this.renderRoot.querySelector("wt-dialog")?.closeAfter("saved");
    } catch (error) {
      if (scope !== this.#leave?.scope) return;
      const code = codeOf(error);
      const stale = code === "settings.out_of_date";
      if (code === "settings.invalid" && fieldOf(error) === "address") this.taken = true;
      else if (stale || (code === "settings.invalid" && fieldOf(error) === "zoneId")) {
        try {
          const fresh = await this.read();
          if (scope !== this.#leave?.scope) return;
          const before = this.#draft(this.#view);
          this.#view = fresh;
          const base = this.#draft(fresh);
          const merged = { ...base };
          for (const key of ["enabled", "zoneId", "address", ...numbers] as const)
            if (d[key] !== before[key]) Object.assign(merged, { [key]: d[key] });
          if (!fresh.counters.some((c) => c.id === merged.zoneId))
            merged.zoneId = fresh.counters.length === 1 ? base.zoneId : "";
          this.draft = merged;
          scope.commit(base);
          scope.changed();
          this.error = t(stale ? "printers.venue_stale" : "collection.counter_failed");
        } catch (failure) {
          if (scope !== this.#leave?.scope) return;
          this.error = codeMessage(codeOf(failure));
        }
      } else this.error = codeMessage(code);
      this.saving = false;
      await this.#feedback.focus(this.renderRoot);
    }
  }
  #shownErrors(d: Draft) {
    const invalid = this.#invalid(d);
    if (!this.#feedback.attempted) {
      invalid.zoneId = false;
      invalid.address = false;
      for (const key of numbers)
        if (!d[key].trim() || !this.#feedback.checksNumber(key)) invalid[key] = false;
    }
    return invalid;
  }
  @property({ attribute: false }) cancelPage?: () => void;
  readonly #saveButton = createRef<HTMLElementTagNameMap["wt-button"]>();
  protected override updated() {
    if (this.cancelPage)
      this.dispatchEvent(
        new CustomEvent("footer-change", { detail: {}, bubbles: true, composed: true }),
      );
  }
  renderFooter() {
    if (!this.draft) return nothing;
    const invalid = this.#shownErrors(this.draft);
    const action = saveActionState(this.#leave?.scope);
    return html`
      <wt-form-actions slot=${this.provider ? "" : "footer"} .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.saving}
          @click=${this.cancelPage ?? (() => (this.provider ? this.#apply(this.#latest ?? this.#view) : void this.renderRoot.querySelector("wt-dialog")?.requestClose("cancel")))}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          ${ref(this.#saveButton)}
          data-test="save"
          variant=${action.variant}
          ?loading=${this.saving}
          ?disabled=${this.saving || action.unchanged || Object.values(invalid).some(Boolean)}
          @click=${() => void this.#submit()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    `;
  }
  override render() {
    const d = this.draft;
    const notice = this.failure
      ? dashboardReadNotice(this.failure.error, () => this.#watch(), t("collection.read_failed"))
      : nothing;
    if (!d) return this.provider && !this.failure ? this.#initial.render() : notice;
    const invalid = this.#shownErrors(d);
    const saved = this.#view.doc;
    const url =
      d.enabled && saved.enabled && saved.address && this.orderPrefix
        ? this.orderPrefix + saved.address
        : undefined;
    this.#sharing.setPublicUrl(url);
    const hasSchedule = !this.#view.hoursPending && saved.enabled && saved.zoneId === d.zoneId;
    const periods = this.#view.periods;
    const [before, after] = t("collection.as_set").split("{calendar}");
    const ranges = periods.map(
      (p, i) =>
        html`${i ? ", " : ""}${p.period} <span>${formatTimeRange(p.startsAt, p.endsAt)}</span>`,
    );
    const today = ranges.length ? html`${t("hours.today")}: ${ranges}` : t("collection.no_times");
    const fields = html`
      <div
        class="fields"
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.#saveButton.value ?? null)}
      >
        <wt-switch
          name="enabled"
          label=${t("collection.online")}
          .checked=${d.enabled}
          ?disabled=${this.saving}
          @wt-change=${(e: CustomEvent<{ checked: boolean }>) => this.#edit({ enabled: e.detail.checked })}
        ></wt-switch>
        ${
          this.#view.counters.length === 1
            ? html`<div>
                <span class="counter-label">${t("collection.counter")}</span>
                <strong>${this.#view.counters[0]!.name}</strong>
              </div>`
            : html`<wt-combobox
                name="zoneId"
                label=${t("collection.counter")}
                ?required=${d.enabled}
                ?disabled=${this.saving}
                .options=${this.#view.counters.map((c) => ({ value: c.id, label: c.name, description: c.departmentName }))}
                .value=${d.zoneId}
                ?invalid=${invalid.zoneId}
                .error=${invalid.zoneId ? EMPTY_REQUIRED : ""}
                @wt-change=${(e: Change) => this.#edit({ zoneId: e.detail.value })}
              ></wt-combobox>`
        }
        <div class="pair">
          ${numbers.map((k) =>
            k === "intervalMinutes"
              ? html`<wt-combobox
                  required
                  name="intervalMinutes"
                  label=${t("collection.intervalMinutes")}
                  .options=${[...new Set([5, 10, 15, 20, 30, 45, 60, saved.intervalMinutes])]
                    .sort((a, b) => a - b)
                    .map((m) => ({ value: String(m), label: `${m} min` }))}
                  .value=${d.intervalMinutes}
                  ?disabled=${this.saving}
                  @wt-change=${(e: Change) => this.#edit({ intervalMinutes: e.detail.value })}
                ></wt-combobox>`
              : html`<wt-number-stepper
                  required
                  name=${k}
                  label=${t(`collection.${k}`)}
                  .value=${d[k]}
                  .min=${1}
                  .max=${k === "limit" ? null : 1440}
                  unit=${k === "limit" ? "" : "min"}
                  .decreaseLabel=${(label: string) => fill("action.decrease", { label })}
                  .increaseLabel=${(label: string) => fill("action.increase", { label })}
                  ?disabled=${this.saving}
                  ?invalid=${invalid[k]}
                  .error=${invalid[k] ? (!d[k].trim() ? EMPTY_REQUIRED : t(k === "limit" ? "backup.retention_invalid" : "collection.minutes_error")) : ""}
                  @focusout=${() => this.#feedback.leaveNumber(k)}
                  @wt-change=${(e: Change) => {
                    this.#feedback.editNumber(k);
                    this.#edit({ [k]: e.detail.value });
                  }}
                ></wt-number-stepper>`,
          )}
        </div>
        ${
          d.enabled
            ? html`
                <div class="schedule">
                  ${t("collection.paid")} ${hasSchedule ? html`${today}, ${before}` : nothing}<a
                    class="online-live-link"
                    href="/opening-hours"
                    >${t(hasSchedule ? "collection.calendar" : "collection.calendar_times")}</a
                  >${hasSchedule ? after : "."}
                </div>
                <h2>${t("collection.sharing")}</h2>
              `
            : nothing
        }
        ${d.enabled && this.linkFailure ? dashboardReadNotice(this.linkFailure.error, () => this.#readLink()) : nothing}
        ${d.enabled ? onlineAddressInput("address", d.address, false, this.saving, this.taken ? t("collection.address_taken") : invalid.address ? codeMessage("customer_menu.address_invalid") : "", (address) => this.#edit({ address }), this.orderPrefix?.replace(/^https?:\/\//, ""), t("collection.address_example")) : nothing}
        ${
          d.enabled && this.unavailable
            ? html`<div class="online-availability">
                <wt-icon name="info" size="sm"></wt-icon>
                <p>${t(unavailableMessage[this.unavailable])}</p>
              </div>`
            : nothing
        }
        ${url ? this.#sharing.controls(url, this.#view.counters[0]?.departmentName ?? "", d.address !== saved.address, false) : nothing}
      </div>
      ${this.cancelPage ? nothing : this.renderFooter()}
      ${onlineLinkConfirmation(
        this.confirming,
        t(d.enabled ? "collection.change_link" : "collection.turn_off"),
        () => (this.confirming = false),
        () => void this.#submit(true),
        !d.enabled,
      )}
    `;
    if (this.provider) return html`${notice}${fields}`;
    return html`<wt-dialog
      open
      form-width
      heading=${t("collection.title")}
      .opener=${this.#opener}
      .dismissible=${!this.saving}
      .beforeClose=${this.#beforeClose}
      @wt-close=${(event: Event) => {
        event.stopPropagation();
        this.#close();
        this.dispatchEvent(new Event("closed"));
      }}
    >
      ${fields}
    </wt-dialog>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-collection-dialog": CollectionDialog;
  }
}
