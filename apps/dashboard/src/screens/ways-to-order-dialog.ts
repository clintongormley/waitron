import { DashboardQueries } from "../api/query-controller.js";
import type { CustomerMenuCloudStatus } from "../api/cloud-api.js";
import { CustomerMenuSharing, customerMenuLink } from "../widgets/customer-menu-link.js";
import { MenuOnlineSave, menuOnlineStyles } from "../widgets/menu-online-save.js";
import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { type PropertyValues, LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { CollectionProvider, CollectionView } from "@waitron/dashboard-kit";
import {
  baseStyles,
  draftScopeFor,
  FormFeedback,
  formMessageStyles,
  saveActionState,
  submitOnEnter,
  type LeaveReason,
} from "@waitron/ui";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-dialog.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-segmented-control.js";
import "@waitron/ui/src/components/wt-combobox.js";
import "@waitron/ui/src/components/wt-number-stepper.js";
import { codeMessage, codeOf, fieldOf } from "../i18n/codes.js";
import type { DashboardApi } from "../api/client.js";
import { FirstListRead } from "../widgets/first-list-read.js";
import { firstReadNotice } from "@waitron/ui/src/first-read-notice.js";
import { readStateCopy } from "@waitron/ui/src/i18n/read-state-strings.js";
import { currentLocale, fill, t } from "../i18n/t.js";

const numbers = ["preparationMinutes", "intervalMinutes", "limit"] as const;
type Draft = Record<(typeof numbers)[number], string> & { enabled: boolean; zoneId: string };
type Change = CustomEvent<{ value: string }>;

@customElement("dashboard-collection-dialog")
export class CollectionDialog extends LitElement {
  @property({ attribute: false }) sharingApi?: DashboardApi;
  @property() venueName = "";
  @property({ type: Boolean }) canOpenCloud = false;
  static override styles = [
    baseStyles,
    formMessageStyles,
    menuOnlineStyles,
    dashboardReadNoticeStyles,
    css`
      .fields + :not([slot]) {
        margin-block-start: var(--wt-space-4);
      }
      .share {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: var(--wt-space-2);
      }
      .share .online-share-actions {
        display: flex;
        flex-wrap: wrap;
      }
      .checking {
        min-block-size: var(--wt-tap-min);
      }
      .checking wt-placeholder {
        block-size: var(--wt-tap-min);
      }
      .online-live-link {
        overflow-wrap: anywhere;
        margin-inline-end: auto;
      }
      .fields,
      .pair {
        display: grid;
        gap: var(--wt-space-4);
      }
      .pair {
        grid-template-columns: repeat(
          auto-fit,
          minmax(min(100%, calc(var(--wt-tap-min) * 5)), 1fr)
        );
      }
      .pair > * {
        min-width: 0;
      }
      wt-number-stepper {
        --wt-stepper-field-width: 100%;
      }
    `,
  ];
  @property({ attribute: false }) read!: CollectionProvider["read"];
  @property({ attribute: false }) save!: CollectionProvider["save"];
  @state() private draft?: Draft;
  @state() private saving = false;

  @state() private error = "";
  readonly #feedback = new FormFeedback(this);
  #view!: CollectionView;
  #opener!: HTMLElement;
  #leave?: ReturnType<typeof draftScopeFor<Draft>>;

  show(view: CollectionView, opener: HTMLElement) {
    if (this.draft) return;
    this.#feedback.reset();
    this.#view = view;
    this.#opener = opener;
    this.draft = this.#draft(view);
    this.#leave = draftScopeFor(this, {
      id: this,
      current: () => this.draft!,
      snapshot: (d) => d,
      equal: (a, b) =>
        a.enabled === b.enabled && a.zoneId === b.zoneId && numbers.every((k) => a[k] === b[k]),
      restore: (d) => {
        this.draft = d;
        this.error = "";
      },
    });
  }

  #draft(view: CollectionView): Draft {
    const doc = view.doc;
    return {
      enabled: doc.enabled,
      zoneId: view.counters.find((c) => c.id === doc.zoneId)?.id ?? "",
      preparationMinutes: String(doc.preparationMinutes),
      intervalMinutes: String(doc.intervalMinutes),
      limit: String(doc.limit),
    };
  }

  #close() {
    this.#leave?.scope.dispose();
    this.#leave = undefined;
    this.draft = undefined;
    this.error = "";
    this.saving = false;
  }
  override disconnectedCallback() {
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
    this.draft = { ...this.draft, ...patch };
    this.error = "";
    this.#leave?.scope.changed();
  }
  #invalid(d: Draft) {
    const bad = (value: string, max: number) =>
      !/^\d+$/.test(value) || Number(value) < 1 || Number(value) > max;
    return {
      zoneId: (d.enabled || !!d.zoneId) && !this.#view.counters.some((c) => c.id === d.zoneId),
      preparationMinutes: bad(d.preparationMinutes, 1440),
      intervalMinutes: bad(d.intervalMinutes, 1440),
      limit: bad(d.limit, Number.MAX_SAFE_INTEGER),
    };
  }
  async #submit() {
    const d = this.draft;
    const scope = this.#leave?.scope;
    if (!scope || !d || this.saving || saveActionState(scope).unchanged) return;

    this.#feedback.press();
    if (Object.values(this.#invalid(d)).some(Boolean)) {
      await this.#feedback.focus(this.renderRoot);
      return;
    }
    this.saving = true;
    this.error = "";
    try {
      await this.save(
        {
          enabled: d.enabled,
          zoneId: d.zoneId || null,
          preparationMinutes: Number(d.preparationMinutes),
          intervalMinutes: Number(d.intervalMinutes),
          limit: Number(d.limit),
        },
        this.#view.revision,
      );
      if (scope !== this.#leave?.scope) return;
      scope.commit(d);
      this.renderRoot.querySelector("wt-dialog")?.closeAfter("saved");
    } catch (error) {
      if (scope !== this.#leave?.scope) return;
      const code = codeOf(error);
      const stale = code === "settings.out_of_date";
      if (stale || (code === "settings.invalid" && fieldOf(error) === "zoneId")) {
        try {
          const fresh = await this.read();
          if (scope !== this.#leave?.scope) return;
          const before = this.#draft(this.#view);
          this.#view = fresh;
          const base = this.#draft(fresh);
          const merged = { ...base };
          for (const key of ["enabled", "zoneId", ...numbers] as const)
            if (d[key] !== before[key]) Object.assign(merged, { [key]: d[key] });
          if (!fresh.counters.some((c) => c.id === merged.zoneId)) merged.zoneId = "";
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
  @property({ type: Boolean }) savedOn = false;
  @state() private cloud: CustomerMenuCloudStatus | null = null;
  @state() private opener?: HTMLElement;
  readonly #sharing = new CustomerMenuSharing(this);
  readonly #query = new DashboardQueries(
    this,
    () => this.sharingApi!,
    () => void (this.cloud = null),
  );
  #setCloud = (value: CustomerMenuCloudStatus) => void (this.cloud = value);
  readonly #initial = new FirstListRead(
    this,
    () =>
      !!this.draft && this.savedOn && !!this.sharingApi && !this.cloud && !this.#query.anyFailure,
  );
  #watch = () => {
    return this.#query
      .watch("getCustomerMenuCloudStatus", [], this.#setCloud, { passive: true })
      .catch(() => {});
  };
  override willUpdate(changed: PropertyValues) {
    if (changed.has("savedOn") || changed.has("sharingApi")) {
      this.#query.release("getCustomerMenuCloudStatus");
      this.cloud = null;
      if (this.savedOn && this.sharingApi) void this.#watch();
    }
    const url = this.cloud?.status === "ready" ? this.cloud.origin + "/" : undefined;
    this.#sharing.setPublicUrl(url);
    if (!url) this.opener = undefined;
  }
  #share() {
    if (!this.savedOn || !this.sharingApi) return nothing;
    const failure = this.#query.anyFailure;
    if (failure)
      return dashboardReadNotice(failure.error, this.#watch, t("collection.status_failed"));
    if (!this.cloud)
      return html`<div class="checking">
        ${this.#initial.view === "placeholder" ? html`<wt-placeholder></wt-placeholder>` : nothing}
        ${firstReadNotice(this.#initial.view, readStateCopy(currentLocale()), undefined, true)}
      </div>`;
    if (this.cloud.status !== "ready")
      return MenuOnlineSave.availability(
        MenuOnlineSave.cloudNotice(this.cloud, this.canOpenCloud, true),
      );
    const url = this.cloud.origin + "/";
    return html`<div class="share">
        ${customerMenuLink(url)}
        <div class="online-share-actions">
          ${this.#sharing.copyButton(url, "link", url)}
          <wt-button
            variant="secondary"
            @click=${(e: Event) => {
              this.opener = e.currentTarget as HTMLElement;
            }}
            >${t("collection.qr")}</wt-button
          >
        </div>
      </div>
      ${this.#sharing.copyStatus("link")}`;
  }
  #form(d: Draft) {
    const invalid: Partial<Record<keyof Draft, boolean>> = this.#feedback.attempted
      ? this.#invalid(d)
      : {};
    const action = saveActionState(this.#leave?.scope);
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
      <div
        class="fields"
        @keydown=${(event: KeyboardEvent) => submitOnEnter(event, this.renderRoot.querySelector<HTMLElement>("[data-test=save]"))}
      >
        <wt-segmented-control
          name="enabled"
          label=${t("collection.online")}
          .options=${[
            { value: "on", label: t("collection.on") },
            { value: "off", label: t("collection.off") },
          ]}
          .value=${d.enabled ? "on" : "off"}
          ?disabled=${this.saving}
          @wt-change=${(e: Change) => this.#edit({ enabled: e.detail.value === "on" })}
        ></wt-segmented-control>
        <div class="pair">
          <wt-combobox
            name="zoneId"
            label=${t("collection.counter")}
            ?required=${d.enabled}
            ?disabled=${this.saving}
            .options=${this.#view.counters.map((c) => ({ value: c.id, label: c.name, description: c.departmentName }))}
            .value=${d.zoneId}
            ?invalid=${invalid.zoneId}
            .error=${invalid.zoneId ? t("collection.missing") : ""}
            @wt-change=${(e: Change) => this.#edit({ zoneId: e.detail.value })}
          ></wt-combobox>
          ${numbers.map(
            (k) =>
              html`<wt-number-stepper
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
                .error=${invalid[k] ? t(k === "limit" ? "backup.retention_invalid" : "collection.minutes_error") : ""}
                @wt-change=${(e: Change) => this.#edit({ [k]: e.detail.value })}
              ></wt-number-stepper>`,
          )}
        </div>
      </div>
      ${this.#share()}
      <wt-form-actions slot="footer" .error=${this.error}>
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.saving}
          @click=${() => void this.renderRoot.querySelector("wt-dialog")?.requestClose("cancel")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          data-test="save"
          variant=${action.variant}
          ?loading=${this.saving}
          ?disabled=${this.saving || action.unchanged || Object.values(invalid).some(Boolean)}
          @click=${() => void this.#submit()}
          >${t("action.save")}</wt-button
        >
      </wt-form-actions>
    </wt-dialog>`;
  }
  override render() {
    return this.draft ? [this.#form(this.draft), this.#modal()] : nothing;
  }
  #modal() {
    if (!this.opener || this.cloud?.status !== "ready") return nothing;
    return html`<wt-modal
      open
      size="compact"
      heading=${fill("servers.switch_label_title", { name: this.venueName })}
      .opener=${this.opener}
      @wt-close=${() => {
        this.opener = undefined;
      }}
    >
      <div class="online-sharing">
        ${this.#sharing.qrControls(this.cloud.origin + "/", this.venueName)}
      </div>
      <wt-form-actions slot="footer"
        ><wt-button
          slot="cancel"
          @click=${() => this.renderRoot.querySelector("wt-modal")!.requestClose("cancel")}
          >${t("action.close")}</wt-button
        ></wt-form-actions
      >
    </wt-modal>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-collection-dialog": CollectionDialog;
  }
}
