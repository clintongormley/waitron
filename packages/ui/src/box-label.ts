import { qrPngDataUrl } from "@waitron/shared/src/qr.js";
import { html, nothing, type TemplateResult } from "lit";
import type { EquipmentLabelContent } from "./print-label.js";

export function boxLabelAddress(address: string): { name: string; code: string } {
  const box = new URL(address);
  return { name: box.hostname, code: new URL("/handover/emergency", box).href };
}

export function drawBoxLabelQr(page: string): Promise<string> {
  return qrPngDataUrl(page, 320);
}

export function renderBoxLabel(
  { qr, name, code, note }: EquipmentLabelContent,
  alt: string,
): TemplateResult {
  return html`<figure data-test="label-preview">
    <p class="name" data-test="label-name">${name}</p>
    ${qr === "" ? nothing : html`<img class="qr" data-test="label-qr" src=${qr} alt=${alt} />`}
    <code data-test="label-address">${code}</code>
    <p data-test="label-words">${note}</p>
  </figure>`;
}
