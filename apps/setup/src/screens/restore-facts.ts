import { type CSSResultGroup, type TemplateResult, css, html, nothing } from "lit";
import { countryNameFor } from "@waitron/country-packs";
import { classifySavedTimeZone, formatZoneName, shortNodeId } from "@waitron/shared";
import { detailListStyles, detailRow } from "@waitron/ui";
import "@waitron/ui/src/components/wt-disclosure.js";
import type { RecoveryBackupPreview } from "../api/client.js";
import { currentLocale, localTime, t } from "../i18n/t.js";
import { modePill } from "../mode-pill.js";

export function restoreFacts(
  preview: RecoveryBackupPreview,
  options: {
    lossLine: boolean;
    /** When the file's own backup location was last written, if the box reports it as newer. */
    liveBackupAt?: string;
    /**
     * A backup location's copy, with the old box's last write as the box gave it when it refused.
     * Its `createdAt` can be older than the last sale, so it never stands in for the last write.
     */
    location?: { lastWriteAt?: string };
  },
): TemplateResult {
  const made =
    preview.locationWrittenAt ||
    (options.location === undefined ? preview.createdAt : options.location.lastWriteAt);
  const madeShown = made ? localTime(made, "absolute") : null;
  const live = preview.environment === "production";
  const [before, after] = t("restore.facts.missing").split("{time}");
  const loss = (sentence: TemplateResult | string) =>
    options.lossLine
      ? html`<strong class="loss">${sentence}</strong>${
            live ? html`<span class="loss">${t("restore.facts.keep")}</span>` : nothing
          }`
      : nothing;
  return html`<dl class="details">
    ${detailRow(t("restore.preview_venue"), html`<strong>${preview.venueName}</strong>`)}
    ${detailRow(
      t("restore.preview_business"),
      `${preview.taxpayer.legalName} (${preview.taxpayer.taxId})`,
    )}
    ${detailRow(
      t("restore.preview_date"),
      madeShown === null
        ? made ||
            (options.location === undefined
              ? "—"
              : html`${t("restore.facts.date_unknown")}${loss(t("restore.facts.may_be_missing"))}`)
        : html`<time datetime=${made}>${madeShown}</time>${loss(
              html`${before}<time datetime=${made}>${madeShown}</time>${after}`,
            )}`,
    )}
    ${
      options.liveBackupAt === undefined
        ? nothing
        : detailRow(
            t("restore.facts.live_backup"),
            html`<time class="whole" datetime=${options.liveBackupAt}
              >${localTime(options.liveBackupAt, "absolute") ?? options.liveBackupAt}</time
            >`,
          )
    }
    ${detailRow(t("restore.facts.mode"), modePill(live ? "live" : "not-live", "mode"))}
  </dl>`;
}

/** The facts few people need, folded away, with the page's own evidence last. */
export function restoreMore(
  preview: RecoveryBackupPreview,
  evidence: HTMLElement | null,
): TemplateResult {
  const selection = preview.fiscalSelection;
  const zone = classifySavedTimeZone(selection?.timeZone);
  return html`<wt-disclosure heading=${t("restore.facts.more")}>
    <dl class="details">
      ${
        preview.nodeRecoveryKeyName
          ? detailRow(
              t("restore.preview_node_key"),
              html`${preview.nodeRecoveryKeyName}<span class="sub"
                  >${t("restore.facts.key_note")}</span
                >`,
            )
          : nothing
      }
      ${
        selection === undefined
          ? nothing
          : html`${detailRow(
              t("restore.facts.country"),
              countryNameFor(selection.country, currentLocale()),
            )}
            ${detailRow(t("restore.facts.time_zone"), zone.kind === "valid" ? formatZoneName(Date.now(), currentLocale(), zone.timeZone, "longGeneric") : "—")}`
      }
      ${detailRow(t("restore.preview_node"), shortNodeId(preview.nodeId))}
    </dl>
    ${evidence ?? nothing}
  </wt-disclosure>`;
}

export const restoreFactsStyles: CSSResultGroup = [
  detailListStyles,
  css`
    dl.details {
      align-items: baseline;
    }
    .loss {
      display: block;
      margin-top: var(--wt-space-1);
    }
    .loss time,
    .whole {
      white-space: nowrap;
    }
    .sub {
      display: block;
      color: var(--wt-color-text-muted);
      font-size: var(--wt-font-size-sm);
      margin-top: var(--wt-space-1);
    }
    wt-disclosure {
      margin-block-start: 0;
      margin-inline: calc(-1 * var(--wt-space-4));
    }
  `,
];
