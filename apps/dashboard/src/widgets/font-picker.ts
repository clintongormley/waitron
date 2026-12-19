import { CUSTOMER_MENU_FONT_MAX_BYTES, formatBytes, isCustomerMenuFontFile } from "@waitron/shared";
import "@waitron/ui/src/components/wt-file-input.js";
import { html } from "lit";
import { currentLocale, fill, t } from "../i18n/t.js";

function fontLimit(): string {
  return formatBytes(CUSTOMER_MENU_FONT_MAX_BYTES, currentLocale());
}

export async function readFont(
  file: File,
  family: (hash: string) => string,
): Promise<{ error: string } | { hash: string; base64: string; face: FontFace }> {
  if (file.size > CUSTOMER_MENU_FONT_MAX_BYTES)
    return { error: fill("customer_menu.style.font_too_large", { size: fontLimit() }) };
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!isCustomerMenuFontFile(bytes)) return { error: t("customer_menu.style.font_invalid") };
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
    const hash = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    const face = await new FontFace(family(hash), buffer).load();
    const base64 = btoa(bytes.reduce((text, byte) => text + String.fromCharCode(byte), ""));
    return { hash, base64, face };
  } catch {
    return { error: t("customer_menu.style.font_unreadable") };
  }
}

export function fontPicker({
  name,
  label,
  hasFont,
  file,
  error,
  disabled,
  onPick,
}: {
  name: string;
  label: string;
  hasFont: boolean;
  file: File | undefined;
  error: string;
  disabled: boolean;
  onPick: (file: File | undefined) => void;
}) {
  return html`<wt-file-input
    compact
    name=${name}
    label=${label}
    accept=".woff2,font/woff2"
    .locale=${currentLocale()}
    .copy=${{
      drop: t("customer_menu.style.font_drop"),
      choose: t(hasFont ? "customer_menu.style.font_replace" : "customer_menu.style.font_choose"),
      replace: t("customer_menu.style.font_replace"),
      previewAlt: "",
    }}
    .hint=${fill("customer_menu.style.font_format", { size: fontLimit() })}
    .error=${error}
    .files=${file ? [file] : []}
    ?disabled=${disabled}
    @wt-change=${(event: CustomEvent<{ files: File[] }>) => {
      event.stopPropagation();
      onPick(event.detail.files[0]);
    }}
  ></wt-file-input>`;
}
