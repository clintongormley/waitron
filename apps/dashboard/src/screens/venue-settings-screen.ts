import {
  dashboardReadNotice,
  dashboardReadNoticeStyles,
} from "../widgets/dashboard-read-notice.js";
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, pageTitleStyles, UrlStateController } from "@waitron/ui";
import type { VenueConnectionFailure } from "@waitron/dashboard-kit";
import "@waitron/ui/src/components/wt-tabs.js";
import { dashboardPath } from "../navigation.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";

/** The page's tabs in the order they show; a module's panel names one of these keys. */
export const VENUE_SETTINGS_TABS = ["business", "venue", "languages"] as const;
export type VenueSettingsTab = (typeof VENUE_SETTINGS_TABS)[number];

export const TAB_LABELS: Record<VenueSettingsTab, StringKey> = {
  business: "venue_settings.card.business",
  venue: "venue_settings.card.venue",
  languages: "venue_languages.title",
};

export function isVenueSettingsTab(value: string | null): value is VenueSettingsTab {
  return (VENUE_SETTINGS_TABS as readonly string[]).includes(value ?? "");
}

/** A panel this session may see. The page owns the h1, so a panel renders none. */
export interface VenueSettingsPanel {
  key: string;
  tab: VenueSettingsTab;
  render(onConnectionFailure?: VenueConnectionFailure): TemplateResult;
}

@customElement("dashboard-venue-settings-screen")
export class VenueSettingsScreen extends LitElement {
  static override styles = [
    baseStyles,
    dashboardReadNoticeStyles,
    pageTitleStyles,
    css`
      .panels[slot="venue"] > [data-first-read-waiting] {
        --dashboard-first-read-notice-inset: calc(var(--wt-space-4) + 1px);
      }
      .panels > [data-first-read-waiting] ~ [data-first-read-waiting] {
        --dashboard-first-read-notice-display: none;
      }
      :host {
        display: block;
        min-width: 0;
      }
      .panels {
        display: grid;
        gap: var(--wt-space-5);
        min-width: 0;
      }
      h1 {
        margin-top: 0;
      }
    `,
  ];

  /** Already filtered to this session and ordered within each tab. */
  @property({ attribute: false }) panels: readonly VenueSettingsPanel[] = [];
  @state() private tab?: VenueSettingsTab;

  readonly #connectionFailures = new Map<string, () => Promise<unknown>>();
  readonly #url = new UrlStateController(this, () => this.#restore(), dashboardPath);

  #tabs(): VenueSettingsTab[] {
    return VENUE_SETTINGS_TABS.filter((tab) => this.panels.some((panel) => panel.tab === tab));
  }

  #restore(): void {
    if (this.#url.read("dashboard") !== "venue-settings") return;
    const requested = this.#url.read("view");
    const tabs = this.#tabs();
    const tab = tabs.find((each) => each === requested) ?? tabs[0];
    const left = this.tab;
    this.tab = tab;
    if (left !== undefined && left !== tab) this.#hidden(left);
    if (tab !== undefined && tab !== requested)
      this.#url.write({ dashboard: "venue-settings", view: tab }, true);
  }

  /** Panels stay mounted across tabs, so the ones left behind are told instead. */
  #hidden(tab: VenueSettingsTab): void {
    const slot = this.shadowRoot?.querySelector(`[slot="${tab}"]`);
    for (const panel of [...(slot?.children ?? [])])
      panel.dispatchEvent(new Event("venue-settings-hidden"));
  }

  override willUpdate(changed: PropertyValues): void {
    if (changed.has("panels") && (this.tab === undefined || !this.#tabs().includes(this.tab)))
      this.#restore();
  }

  #select(event: CustomEvent<{ value: string }>): void {
    // A strip inside a panel sends the same composed event.
    if (event.target !== event.currentTarget) return;
    if (!isVenueSettingsTab(event.detail.value)) return;
    (event.currentTarget as HTMLElementTagNameMap["wt-tabs"]).value = this.tab ?? this.#tabs()[0]!;
    void this.#url.write({ dashboard: "venue-settings", view: event.detail.value });
    this.#restore();
  }

  #reportConnection(key: string): VenueConnectionFailure {
    return (failed, retry) => {
      const changed = this.#connectionFailures.has(key) !== failed;
      if (failed) this.#connectionFailures.set(key, retry);
      else this.#connectionFailures.delete(key);
      if (changed) this.requestUpdate();
    };
  }

  #renderPanels(tab: VenueSettingsTab): TemplateResult {
    const panels = this.panels.filter((panel) => panel.tab === tab);
    const retries = panels.flatMap(({ key }) => this.#connectionFailures.get(key) ?? []);
    return html`<div class="panels" slot=${tab} data-test=${`venue-settings-${tab}`}>
      ${
        retries.length
          ? dashboardReadNotice({ code: "connection.failed" }, () =>
              Promise.all(retries.map((retry) => retry())),
            )
          : nothing
      }
      ${repeat(
        panels,
        (panel) => panel.key,
        (panel) =>
          panel.render(
            tab === "venue" || tab === "business" ? this.#reportConnection(panel.key) : undefined,
          ),
      )}
    </div>`;
  }

  override render(): TemplateResult {
    const tabs = this.#tabs();
    return html`<h1>${t("venue_settings.title")}</h1>
      ${
        tabs.length === 0
          ? nothing
          : html`<wt-tabs
              label=${t("venue_settings.title")}
              .value=${this.tab ?? tabs[0]!}
              .items=${tabs.map((tab) => ({ key: tab, label: t(TAB_LABELS[tab]) }))}
              @wt-tab-change=${(event: CustomEvent<{ value: string }>) => this.#select(event)}
            >
              ${repeat(
                tabs,
                (tab) => tab,
                (tab) => this.#renderPanels(tab),
              )}
            </wt-tabs>`
      }`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "dashboard-venue-settings-screen": VenueSettingsScreen;
  }
}
