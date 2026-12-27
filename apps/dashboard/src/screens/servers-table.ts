import { html, nothing } from "lit";
import "@waitron/ui/src/components/wt-lozenge.js";
import type { ServerRow, SpareFollowView } from "../api/servers-api.js";
import { guideHref } from "../help-guide.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { spareDetails, spareLine, spareNeedsAttention } from "./box-status-rows.js";

const STANDING_KEY: Record<ServerRow["standing"], StringKey> = {
  "serving-primary": "servers.standing.primary",
  "serving-secondary": "servers.standing.standby",
  "sell-only": "servers.standing.sell_only",
  evicted: "servers.standing.removed",
};

export function webAddress(contactUrl: string): boolean {
  return /^https?:\/\//i.test(contactUrl) && URL.canParse(contactUrl);
}

export function serverAddress(row: ServerRow): string {
  return row.contactUrl === "" ? t("servers.no_address") : row.contactUrl;
}

function addressCell(row: ServerRow, wrap = false) {
  return webAddress(row.contactUrl)
    ? html`<a
        part="table-text-link"
        data-box-address
        href=${row.contactUrl}
        target="_blank"
        rel="noopener noreferrer"
        ><span part="server-address server-link-address" data-test=${`address-${row.nodeId}`}
          >${
            wrap
              ? row.contactUrl
                  .split(/(?<=[/.-])/)
                  .map((chunk, index) => (index === 0 ? chunk : html`<wbr />${chunk}`))
              : row.contactUrl
          }</span
        ></a
      >`
    : html`<span
        part=${row.contactUrl === "" ? "server-address server-no-address" : "server-address"}
        data-test=${`address-${row.nodeId}`}
        >${serverAddress(row)}</span
      >`;
}

function selfLabel(row: ServerRow) {
  return row.isSelf
    ? html`<wt-lozenge part="server-self" tone="neutral" data-test=${`self-${row.nodeId}`}
        >${t("servers.this_server")}</wt-lozenge
      >`
    : nothing;
}

function standingLabel(row: ServerRow) {
  return html`<span part="server-role" data-test=${`role-${row.nodeId}`}
    >${t(STANDING_KEY[row.standing])}</span
  >`;
}

function followStatus(row: ServerRow, spare: SpareFollowView | null) {
  if (spare?.peerNodeId !== row.nodeId) return nothing;
  const attention = spareNeedsAttention(spare);
  return html`<div
    part="server-progress"
    data-test=${`follow-${row.nodeId}`}
    data-state=${attention ? "attention" : "ok"}
  >
    <span part=${attention ? "server-warning" : "server-current"}>${spareLine(spare)}</span>
    ${spareDetails(spare).map((line) => html`<div part="server-copy-detail">${line}</div>`)}
  </div>`;
}

function serverUpdates(row: ServerRow, spare: SpareFollowView | null) {
  return html`
    ${
      row.returnOutstanding
        ? html`<div part="server-progress server-warning" data-test=${`return-${row.nodeId}`}>
            ${t("servers.return_waiting")}
          </div>`
        : nothing
    }
    ${
      row.standing === "sell-only" && row.returnOutstanding
        ? html`<span part="server-replaced" data-test=${`replaced-note-${row.nodeId}`}
            >${t("servers.replaced_note")}
            <a
              part="table-text-link"
              href=${guideHref("servers.handed-over")}
              target="_blank"
              rel="noopener"
              >${t("help.guide_link")}</a
            ></span
          >`
        : nothing
    }
    ${
      row.reset === "ordered" && row.standing !== "evicted"
        ? html`<div part="server-progress" data-test=${`reset-asked-${row.nodeId}`}>
            ${t("servers.reset_asked")}
          </div>`
        : nothing
    }
    ${followStatus(row, spare)}
  `;
}

export function serverTableCell(row: ServerRow, spare: SpareFollowView | null) {
  return html`<div part="server-cell">
    <div part="server-line">${addressCell(row)}${selfLabel(row)}</div>
    ${standingLabel(row)} ${serverUpdates(row, spare)}
  </div>`;
}

export function serverPhoneRow(row: ServerRow, spare: SpareFollowView | null) {
  return {
    title: addressCell(row, true),
    end: standingLabel(row),
    detail: html`${selfLabel(row)}${serverUpdates(row, spare)}`,
  };
}
