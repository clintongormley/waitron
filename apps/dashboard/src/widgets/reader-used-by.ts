import { css, html, nothing, type TemplateResult } from "lit";
import "@waitron/ui/src/components/wt-button.js";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import type { ReaderRow } from "../api/payments-api.js";
import { conjunctionList } from "../i18n/list.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";

const DEVICE_PROFILES_PATH = "/device-profiles";

export const readerUsedByStyles = css`
  ${emptyReadMessageStyles}
  .reader-used-by {
    display: grid;
    gap: var(--wt-space-1);
    margin-block-start: var(--wt-space-5);
  }
  .reader-used-by h3 {
    margin: 0 0 var(--wt-space-1);
    font-size: var(--wt-font-size-md);
    font-weight: var(--wt-font-weight-bold);
  }
  .reader-used-by p {
    margin: 0;
  }
  .reader-used-by .muted {
    color: var(--wt-color-text-muted);
  }
  .reader-used-by wt-button {
    justify-self: start;
    margin-block-start: var(--wt-space-2);
  }
`;

function line(
  names: readonly string[],
  kind: StringKey,
  test: string,
): TemplateResult | typeof nothing {
  if (names.length === 0) return nothing;
  return html`<p data-test=${test}>
    ${conjunctionList(names)} <span class="muted">· ${t(kind)}</span>
  </p>`;
}

export function readerUsedBy(reader: ReaderRow, canChangeProfiles: boolean): TemplateResult {
  const devices = reader.usedBy.filter((user) => !user.fromProfile).map((user) => user.name);
  const empty = devices.length === 0 && reader.profiles.length === 0;
  return html`<section
    class="reader-used-by"
    data-test="reader-used-by"
    aria-labelledby="reader-used-by-title"
  >
    <h3 id="reader-used-by-title">${t("payments.reader_col_used_by")}</h3>
    ${line(devices, "payments.reader_used_by_on_device", "reader-used-by-devices")}
    ${line(reader.profiles, "payments.reader_used_by_profiles", "reader-used-by-profiles")}
    ${
      empty
        ? html`<div class="muted" data-test="reader-used-by-none">
            ${emptyReadMessage(t("payments.reader_used_by_none"))}
          </div>`
        : nothing
    }
    ${
      canChangeProfiles
        ? html`<wt-button
            variant="link"
            data-test="reader-device-profiles"
            href=${DEVICE_PROFILES_PATH}
            >${t("payments.change_in_device_profiles")}</wt-button
          >`
        : nothing
    }
  </section>`;
}
