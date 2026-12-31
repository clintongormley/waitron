import { formMessage, formMessageStyles } from "@waitron/ui";
import type { FloorBookingChoice } from "@waitron/module";
import { formatMoney, searchBy } from "@waitron/shared";
import { emptyReadMessage, emptyReadMessageStyles } from "@waitron/ui/src/empty-read-message.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { css, html } from "lit";
import { currentLocale, fill, t } from "../i18n/t.js";
import { trackDialog } from "./track-dialog.js";

export const bookingPickerStyles = [
  formMessageStyles,
  emptyReadMessageStyles,
  css`
    .booking-search,
    .booking-rows {
      inline-size: min(var(--wt-form-max-width), 100%);
      margin-inline: auto;
      box-sizing: border-box;
    }
    .booking-search {
      padding: var(--wt-space-3) var(--wt-space-4);
    }
    .booking-search + :is(.first-content-read, .first-read-notice) {
      box-sizing: border-box;
      inline-size: min(calc(100% - 2 * var(--wt-space-4)), var(--wt-form-max-width));
      margin-inline: auto;
    }
    .booking-rows + .booking-search {
      padding-block-start: 0;
    }
    .booking-rows {
      background: var(--wt-color-surface);
      border-block-start: var(--wt-field-line-width) solid var(--wt-color-border);
    }
    @media (min-width: 40.01rem) {
      .booking-search {
        padding-inline: 0;
      }
      .booking-rows {
        border-inline: var(--wt-field-line-width) solid var(--wt-color-border);
      }
    }
  `,
];

export function bookingPicker(
  choices: FloorBookingChoice[],
  table: string,
  query: string,
  search: (value?: string) => void,
  choose: (booking: FloorBookingChoice) => void,
  extra?: {
    retryId?: string | undefined;
    current?: string | undefined;
    clear?: unknown;
    notice: unknown;
    refusal: string;
    busy: boolean;
  },
) {
  const found = searchBy(query, choices, (b) => [b.name, b.phone, b.tableLabel, b.time].join(" "));
  const title = t("seat.which");
  return html`<wt-dialog
    ${trackDialog()}
    full-screen
    open
    aria-label=${title}
    @wt-close=${() => search()}
  >
    <wt-full-screen-panel body-label=${title}>
      <wt-top-bar
        slot="header"
        .heading=${title}
        .subtitle=${table}
        .backLabel=${t("action.back")}
        @wt-back=${() => search()}
      ></wt-top-bar>
      <div class="booking-search">
        <wt-input
          type="search"
          variant="outlined"
          hide-label
          label=${t("seat.search")}
          placeholder=${t("seat.search")}
          clear-label=${t("menu.clear_search")}
          .value=${query}
          @wt-change=${(e: CustomEvent<{ value: string }>) => search(e.detail.value)}
        ></wt-input>
      </div>
      ${
        extra?.notice ??
        (found.length || extra?.clear
          ? html`<div class="booking-rows">
              ${extra?.clear}
              ${found.map(
                (b) =>
                  html`<wt-answer-row
                    ?current=${b.id === extra?.current}
                    ?disabled=${extra?.busy || (extra?.retryId !== undefined && (b.id !== extra.retryId || b.id === extra.current))}
                    .label=${b.name}
                    .description=${[b.time, fill(t(b.partySize === 1 ? "seat.booking_guests_one" : "seat.booking_guests_many"), { n: String(b.partySize) }), b.tableLabel ?? t("department_transfer.no_table")].join(" · ")}
                    .amount=${b.paid ? fill(t("table.split_bill_part_paid"), { amount: formatMoney(b.paid, currentLocale()) }) : ""}
                    @click=${() => choose(b)}
                  ></wt-answer-row>`,
              )}
            </div>`
          : emptyReadMessage(t(choices.length ? "find_page.none" : "seat.empty")))
      }
      ${extra?.refusal ? html`<div class="booking-search">${formMessage(extra.refusal)}</div>` : null}
    </wt-full-screen-panel>
  </wt-dialog>`;
}
