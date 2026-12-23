import { css, html, nothing } from "lit";
import "@waitron/ui/src/components/wt-banner.js";
import type { CloudConnectionStatus } from "../api/cloud-api.js";
import { fill } from "../i18n/t.js";

export const cloudEndingMenusStyles = css`
  .ending-menus {
    display: grid;
    gap: var(--wt-space-2);
    margin-block: var(--wt-space-4);
  }
  .ending-menus wt-banner {
    border-radius: var(--wt-radius-md);
    /* An address may be 63 characters with nowhere to break. */
    overflow-wrap: anywhere;
  }
  .ending-menus [slot="message"] {
    font-weight: var(--wt-font-weight-normal);
  }
`;

/** On the main box, one warning for each menu whose printed address stops working on connecting. */
export function cloudEndingMenus(s: CloudConnectionStatus) {
  if (!s.isPrimary || !s.endingMenus?.length) return nothing;
  return html`<div class="ending-menus">
    ${s.endingMenus.map(
      (menu) =>
        html`<wt-banner tone="warning"
          ><span slot="message">${fill("cloud.menu_links_end", menu)}</span></wt-banner
        >`,
    )}
  </div>`;
}
