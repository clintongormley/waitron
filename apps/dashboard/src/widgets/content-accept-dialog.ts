import { contentLanguageDisplayName, numberFormat } from "@waitron/shared";
import { installedContentLanguagePresentation } from "@waitron/country-packs";
import { baseStyles } from "@waitron/ui";
import { currentLocale, fill, t } from "../i18n/t.js";
import { LocaleChangeController } from "../state/locale-controller.js";
import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import type { TranslationCellEdit } from "@waitron/menu/src/content-translation-types.js";
import "@waitron/ui/src/components/wt-modal.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-switch.js";

@customElement("dashboard-content-accept-dialog")
export class ContentAcceptDialog extends LitElement {
  @property() main = "";
  @property({ attribute: false }) blanks: TranslationCellEdit[] = [];
  @property({ attribute: false }) replacements: TranslationCellEdit[] = [];
  @property({ attribute: false }) corrections: TranslationCellEdit[] = [];
  @property({ attribute: false }) opener: HTMLElement | null = null;
  @property({ type: Boolean }) busy = false;
  @state() private replace = false;
  @state() private correct = false;

  constructor() {
    super();
    new LocaleChangeController(this);
  }

  static override styles = [
    baseStyles,
    css`
      ul {
        margin: 0;
        padding-inline-start: var(--wt-space-6);
      }
      wt-switch {
        display: block;
        margin-block-start: var(--wt-space-2);
      }
    `,
  ];

  close() {
    this.shadowRoot!.querySelector("wt-modal")!.open = false;
  }

  override render() {
    const counts = new Map<string, number>();
    for (const { language } of this.blanks) counts.set(language, (counts.get(language) ?? 0) + 1);
    const locale = currentLocale();
    const name = (code: string, standalone = true) =>
      contentLanguageDisplayName(code, locale, installedContentLanguagePresentation(), standalone);
    const { format } = numberFormat(locale, {});
    const selected = [
      ...this.blanks,
      ...(this.replace ? this.replacements : []),
      ...(this.correct ? this.corrections : []),
    ];
    return html`<wt-modal
      open
      size="compact"
      .opener=${this.opener}
      .dismissible=${!this.busy}
      heading=${t("suggestions.accept_question")}
      @wt-close=${() => {
        this.replace = false;
        this.correct = false;
      }}
    >
      ${
        counts.size
          ? html`<ul>
              ${[...counts].sort(([a], [b]) => name(a).localeCompare(name(b), locale)).map(([code, count]) => html`<li>${fill(count === 1 ? "suggestions.name_one" : "suggestions.names", { language: name(code), count: format(count) })}</li>`)}
            </ul>`
          : nothing
      }
      ${
        this.replacements.length
          ? html`<wt-switch
              name="replace"
              .checked=${this.replace}
              ?disabled=${this.busy}
              label=${fill("suggestions.replace", { count: format(this.replacements.length) })}
              @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                this.replace = event.detail.checked;
              }}
            ></wt-switch>`
          : nothing
      }
      ${
        this.corrections.length
          ? html`<wt-switch
              name="correct"
              .checked=${this.correct}
              ?disabled=${this.busy}
              label=${fill("suggestions.correct", { language: name(this.main, false), count: format(this.corrections.length) })}
              @wt-change=${(event: CustomEvent<{ checked: boolean }>) => {
                this.correct = event.detail.checked;
              }}
            ></wt-switch>`
          : nothing
      }
      <wt-form-actions slot="footer">
        <wt-button
          slot="cancel"
          variant="secondary"
          ?disabled=${this.busy}
          @click=${() => void this.shadowRoot!.querySelector("wt-modal")!.requestClose("navigation")}
          >${t("action.cancel")}</wt-button
        >
        <wt-button
          variant=${selected.length ? "primary" : "secondary"}
          ?loading=${this.busy}
          ?disabled=${!selected.length}
          @click=${() => this.dispatchEvent(new CustomEvent("accept-names", { detail: selected }))}
          >${t("suggestions.accept")}</wt-button
        >
      </wt-form-actions>
    </wt-modal>`;
  }
}
declare global {
  interface HTMLElementTagNameMap {
    "dashboard-content-accept-dialog": ContentAcceptDialog;
  }
}
