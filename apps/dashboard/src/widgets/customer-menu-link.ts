import { customerMenuPath } from "@waitron/shared";
import { html, nothing } from "lit";
import type { CustomerMenuCloudStatus } from "../api/cloud-api.js";
import { fill } from "../i18n/t.js";

export function customerMenuPublicUrl(
  cloud: CustomerMenuCloudStatus | null,
  address: string | null | undefined,
  defaultLanguage = "en",
): string | undefined {
  if (cloud?.status === "ready" && address)
    return cloud.origin + customerMenuPath(defaultLanguage, address);
}

export function customerMenuLink(url: string | undefined, pathOnly = false, label?: string) {
  if (!url) return nothing;
  const address = label ?? (pathOnly ? new URL(url).pathname : url);
  return html`<a
    class=${pathOnly || label ? nothing : "online-live-link"}
    part="online-link"
    href=${url}
    target="_blank"
    rel="noopener"
    aria-label=${fill("customer_menu.link_new_tab", { label: address })}
    >${address}${pathOnly ? nothing : html`<wt-icon name="open-in-new" size="sm"></wt-icon>`}</a
  >`;
}
