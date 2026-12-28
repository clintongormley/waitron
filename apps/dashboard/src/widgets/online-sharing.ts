import { saveFileUrl } from "@waitron/ui/src/save-file.js";
import { CopyFeedback } from "@waitron/ui/src/copy-feedback.js";
import { printEquipmentLabel } from "@waitron/ui/src/print-label.js";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { css, html, nothing, type LitElement } from "lit";
import { formMessage } from "@waitron/ui";
import { customerMenuLink } from "./customer-menu-link.js";
import { fill, t } from "../i18n/t.js";

export const onlineSharingStyles = css`
  .online-copy-result,
  .online-availability p,
  .online-draft-hint,
  .online-qr p {
    margin: 0;
  }
  .online-copy-result {
    position: absolute;
    clip-path: inset(50%);
  }
  .online-availability,
  .online-draft-hint {
    color: var(--wt-color-text-muted);
  }
  .online-draft-hint {
    font-size: var(--wt-font-size-sm);
  }
  .online-availability {
    --wt-action-native-icon-color: var(--wt-color-text-muted);
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
    gap: var(--wt-space-2);
  }
  .online-availability > wt-button {
    grid-column: 2;
    justify-self: start;
  }
  .online-sharing {
    display: grid;
    --qr-plate-size: calc(var(--wt-share-qr-size) + 2 * (var(--wt-space-3) + 1px));
    grid-template-columns: minmax(0, var(--qr-plate-size)) minmax(max-content, 1fr);
    align-items: center;
    gap: var(--wt-space-4);
  }
  .online-qr {
    overflow: clip;
    display: grid;
    align-items: center;
    aspect-ratio: 1;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-paper);
    color: var(--wt-color-ink);
    font-size: var(--wt-font-size-sm);
  }
  .online-qr img {
    display: block;
    inline-size: 100%;
    scale: 1.0625;
    image-rendering: pixelated;
  }
  .online-share-actions,
  .online-embed {
    display: grid;
    gap: var(--wt-space-2);
  }
  :is(.online-share-actions, .online-embed) wt-button {
    --wt-action-icon-color: var(--wt-color-text-muted);
  }
  :is(.online-share-actions, .online-embed) wt-button[data-copied] {
    --wt-action-icon-color: var(--wt-color-success);
    --wt-action-border-color: var(--wt-color-border);
    --wt-action-hover: var(--wt-color-surface);
  }
  :is(.online-share-actions, .online-embed)
    wt-button:not([data-copied])::part(button):hover:enabled {
    --wt-action-icon-color: var(--wt-color-primary);
    border-color: var(--wt-color-primary);
    color: var(--wt-color-primary-text);
  }
  .online-embed pre {
    margin: 0;
    padding: var(--wt-space-3);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-field-fill);
    font: var(--wt-font-size-sm) var(--wt-font-family-mono);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .online-card wt-disclosure::part(section) {
    padding: 0;
  }
  .online-card wt-disclosure::part(header) {
    grid-template: auto auto / minmax(0, 1fr) auto;
    min-block-size: var(--wt-tap-min);
    align-content: center;
  }
  .online-card wt-disclosure::part(chevron) {
    grid-row: 1 / span 2;
    justify-self: end;
  }
  .online-embed {
    padding-block-start: var(--wt-space-3);
  }
  .online-copy-result + .form-message,
  .online-embed > wt-button {
    justify-self: start;
    scroll-margin-block-end: calc(var(--wt-tap-min) + var(--wt-space-6) + var(--wt-space-1));
  }
  .online-live-link wt-icon {
    margin-inline-start: var(--wt-space-1);
    vertical-align: middle;
    --wt-action-native-icon-color: var(--wt-color-primary);
  }
  .online-settings a,
  a.online-live-link {
    text-underline-offset: calc(var(--wt-space-1) / 2);
    color: var(--wt-color-primary-text);
    overflow-wrap: anywhere;
  }
`;

type CopyTarget = "link" | "embed";
export class OnlineSharing {
  #publicUrl: string | undefined;
  #qr?: string | null;
  readonly #copies: CopyFeedback;
  constructor(private readonly host: LitElement) {
    this.#copies = new CopyFeedback(host);
  }
  setPublicUrl(url: string | undefined): void {
    if (url === this.#publicUrl) return;
    this.#publicUrl = url;
    this.#qr = undefined;
    this.#copies.clear();
    if (url) {
      const setQr = (value: string | null) => {
        if (url !== this.#publicUrl) return;
        this.#qr = value;
        this.host.requestUpdate();
      };
      void qrPngDataUrl(url, 512).then(setQr, () => setQr(null));
    }
  }

  async #copy(target: CopyTarget, text: string): Promise<void> {
    if ((await this.#copies.copy(text, target)) !== false) return;
    await this.host.updateComplete;
    this.host.shadowRoot
      ?.querySelector(".online-copy-result + .form-message")
      ?.scrollIntoView({ block: "nearest" });
  }

  #copyButton(target: CopyTarget, text: string) {
    const copied = this.#copies.copied(target) === true;
    return html`<wt-button
      variant="secondary"
      align="start"
      icon=${copied ? "check" : "copy"}
      ?data-copied=${copied}
      @click=${() => void this.#copy(target, text)}
      >${t(copied ? "customer_menu.copied_button" : target === "link" ? "customer_menu.copy_link" : "customer_menu.copy_embed")}</wt-button
    >`;
  }

  #copyStatus(target: CopyTarget) {
    const copied = this.#copies.copied(target);
    return html`<p class="online-copy-result" role="status">
        ${copied ? t("customer_menu.copied") : ""}
      </p>
      ${formMessage(copied === false ? t("customer_menu.copy_failed") : "")}`;
  }

  controls(url: string, menuName: string, addressChanged: boolean, allowEmbed: boolean) {
    const qr = this.#qr;
    const embed = `<iframe src="${url}" title="${t("menus.tab_customer_menu")}" loading="lazy"></iframe>`;
    return html`${
        addressChanged
          ? html`<p class="online-draft-hint">${t("customer_menu.share_on_save")}</p>`
          : nothing
      }
      ${customerMenuLink(url)} ${this.#copyStatus("link")}
      <div class="online-sharing">
        <div class="online-qr">
          ${
            qr
              ? html`<img alt=${fill("customer_menu.qr_for", { address: url })} src=${qr} />`
              : html`<p role="status">
                  ${t(qr === null ? "customer_menu.qr_failed" : "customer_menu.qr_loading")}
                </p>`
          }
        </div>
        <div class="online-share-actions">
          ${this.#copyButton("link", url)}
          <wt-button
            variant="secondary"
            align="start"
            icon="download"
            aria-label=${t("customer_menu.download_qr")}
            .disabled=${!qr}
            @click=${() => {
              if (qr) saveFileUrl(qr, `${new URL(url).pathname.split("/").at(-1)}-qr.png`);
            }}
            >${t("action.download")}</wt-button
          >
          <wt-button
            variant="secondary"
            align="start"
            icon="print"
            aria-label=${t("customer_menu.print_qr")}
            .disabled=${!qr}
            @click=${() => qr && printEquipmentLabel({ qr, code: url, name: menuName })}
            >${t("equipment.print")}</wt-button
          >
        </div>
      </div>
      ${
        allowEmbed
          ? html`<hr class="online-divider" />
              <wt-disclosure
                @wt-toggle=${async (event: CustomEvent<{ open: boolean }>) => {
                  if (!event.detail.open) return;
                  const disclosure = event.currentTarget as HTMLElementTagNameMap["wt-disclosure"];
                  await disclosure.updateComplete;
                  await new Promise(requestAnimationFrame);
                  await Promise.allSettled(
                    disclosure.shadowRoot!.getAnimations().map((effect) => effect.finished),
                  );
                  if (disclosure.open)
                    disclosure.querySelector("wt-button")?.scrollIntoView({ block: "nearest" });
                }}
                heading=${t("customer_menu.embed")}
                summary=${t("customer_menu.embed_summary")}
              >
                <div class="online-embed">
                  <pre><code>${embed}</code></pre>
                  ${this.#copyButton("embed", embed)} ${this.#copyStatus("embed")}
                </div>
              </wt-disclosure>`
          : nothing
      }`;
  }
}
