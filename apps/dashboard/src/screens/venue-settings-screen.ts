import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import { repeat } from "lit/directives/repeat.js";
import { baseStyles, pageTitleStyles, UrlStateController } from "@waitron/ui";
import "@waitron/ui/src/components/wt-tabs.js";
import { dashboardPath } from "../navigation.js";
import { t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";

/** The page's tabs in the order they show; a module's panel names one of these keys. */
export const VENUE_SETTINGS_TABS = ["venue-details", "kitchen"] as const;
export type VenueSettingsTab = (typeof VENUE_SETTINGS_TABS)[number];

export const TAB_LABELS: Record<VenueSettingsTab, StringKey> = {
  "venue-details": "venue_settings.tab.venue_details",
  kitchen: "venue_settings.tab.kitchen",
};

export function isVenueSettingsTab(value: string | null): value is VenueSettingsTab {
  return (VENUE_SETTINGS_TABS as readonly string[]).includes(value ?? "");
}

/** A panel this session may see. The page owns the h1, so a panel renders none. */
export interface VenueSettingsPanel {
  key: string;
  tab: VenueSettingsTab;
  render(): TemplateResult;
}

@customElement("dashboard-venue-settings-screen")
export class VenueSettingsScreen extends LitElement {
  static override styles = [
    baseStyles,
    pageTitleStyles,
    css`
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
  @state() private card: string | null = null;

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
    this.card = this.#url.read("card");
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

  protected override updated(changed: PropertyValues): void {
    if (changed.has("card") || changed.has("tab")) this.#scrollToLanguages();
  }

  #scrollToLanguages(): void {
    if (this.card !== "languages" || this.tab !== "venue-details") return;
    const panel = this.renderRoot.querySelector("dashboard-venue-languages-panel");
    if (panel?.getClientRects().length) panel.scrollIntoView({ block: "start" });
  }

  #select(event: CustomEvent<{ value: string }>): void {
    // A strip inside a panel sends the same composed event.
    if (event.target !== event.currentTarget) return;
    if (!isVenueSettingsTab(event.detail.value)) return;
    (event.currentTarget as HTMLElementTagNameMap["wt-tabs"]).value = this.tab ?? this.#tabs()[0]!;
    void this.#url.write({ dashboard: "venue-settings", view: event.detail.value, card: null });
    this.#restore();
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
              @venue-languages-ready=${this.#scrollToLanguages}
              @wt-tab-change=${(event: CustomEvent<{ value: string }>) => this.#select(event)}
            >
              ${repeat(
                tabs,
                (tab) => tab,
                (tab) =>
                  html`<div class="panels" slot=${tab} data-test=${`venue-settings-${tab}`}>
                    ${repeat(
                      this.panels.filter((panel) => panel.tab === tab),
                      (panel) => panel.key,
                      (panel) => panel.render(),
                    )}
                  </div>`,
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
