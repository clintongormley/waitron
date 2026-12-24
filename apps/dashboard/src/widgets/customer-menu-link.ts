import { printEquipmentLabel } from "@waitron/ui/src/print-label.js";
import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { formMessage } from "@waitron/ui";
import { html, nothing, type LitElement, type TemplateResult } from "lit";
import type { CustomerMenuCloudStatus } from "../api/cloud-api.js";
import { fill, t } from "../i18n/t.js";

export function customerMenuPublicUrl(
  cloud: CustomerMenuCloudStatus | null,
  address: string | null | undefined,
): string | undefined {
  if (cloud?.status === "ready" && address) return `${cloud.origin}/${address}`;
}

export function customerMenuLink(url: string | undefined, pathOnly = false) {
  if (!url) return nothing;
  const parsed = new URL(url);
  const address = pathOnly ? parsed.pathname : parsed.pathname === "/" ? parsed.host : url;
  return html`<a
    class=${pathOnly ? nothing : "online-live-link"}
    part="online-link"
    href=${url}
    target="_blank"
    rel="noopener"
    aria-label=${fill("customer_menu.link_new_tab", { label: address })}
    >${address}${pathOnly ? nothing : html`<wt-icon name="open-in-new" size="sm"></wt-icon>`}</a
  >`;
}

type CopyTarget = "link" | "embed";
export class CustomerMenuSharing {
  #generation = 0;
  #publicUrl: string | undefined;
  #qr?: string | null;
  #copyFeedback?: { target: CopyTarget; copied: boolean };
  #copyTimer?: number;

  constructor(private readonly host: LitElement) {}

  setPublicUrl(url: string | undefined): void {
    if (url === this.#publicUrl) return;
    this.#generation++;
    this.#publicUrl = url;
    this.#qr = undefined;
    this.#copyFeedback = undefined;
    window.clearTimeout(this.#copyTimer);
    if (url) {
      const setQr = (value: string | null) => {
        if (url !== this.#publicUrl) return;
        this.#qr = value;
        this.host.requestUpdate();
      };
      void qrPngDataUrl(url, 512).then(setQr, () => setQr(null));
    }
  }

  async #copy(url: string, target: CopyTarget, text: string): Promise<void> {
    const generation = this.#generation;
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      copied = false;
    }
    if (url !== this.#publicUrl || generation !== this.#generation) return;
    window.clearTimeout(this.#copyTimer);
    this.#copyFeedback = { target, copied };
    this.host.requestUpdate();
    if (!copied) {
      await this.host.updateComplete;
      this.host.shadowRoot
        ?.querySelector(".online-copy-result + .form-message")
        ?.scrollIntoView({ block: "nearest" });
    }
    if (copied)
      this.#copyTimer = window.setTimeout(() => {
        this.#copyFeedback = undefined;
        this.host.requestUpdate();
      }, 2000);
  }

  copyButton(url: string, target: CopyTarget, text: string) {
    const copied = this.#copyFeedback?.target === target && this.#copyFeedback.copied;
    const label = t(target === "link" ? "customer_menu.copy_link" : "customer_menu.copy_embed");
    const done = t("customer_menu.copied_button");
    return html`<wt-button
      variant="secondary"
      align="start"
      icon=${copied ? "check" : "copy"}
      ?data-copied=${copied}
      @click=${() => void this.#copy(url, target, text)}
      ><span class="copy-label"
        ><span>${copied ? done : label}</span
        ><span aria-hidden="true">${copied ? label : done}</span></span
      ></wt-button
    >`;
  }

  copyStatus(target: CopyTarget) {
    const feedback = this.#copyFeedback?.target === target ? this.#copyFeedback : undefined;
    return html`<p class="online-copy-result" role="status">
        ${feedback?.copied ? t("customer_menu.copied") : ""}
      </p>
      ${formMessage(feedback?.copied === false ? t("customer_menu.copy_failed") : "")}`;
  }

  qrControls(url: string, name: string, copyLink?: TemplateResult) {
    const qr = this.#qr;
    return html`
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
        ${copyLink}
        <wt-button
          variant="secondary"
          align="start"
          icon="download"
          aria-label=${t("customer_menu.download_qr")}
          .disabled=${!qr}
          @click=${() => {
            if (qr)
              Object.assign(document.createElement("a"), {
                href: qr,
                download: `${new URL(url).pathname.slice(1) || name}-qr.png`,
              }).click();
          }}
          >${t("action.download")}</wt-button
        >
        <wt-button
          variant="secondary"
          align="start"
          icon="print"
          aria-label=${t("customer_menu.print_qr")}
          .disabled=${!qr}
          @click=${() => qr && printEquipmentLabel({ qr, code: url, name: name })}
          >${t("equipment.print")}</wt-button
        >
      </div>
    `;
  }
}
