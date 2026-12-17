import { searchBy } from "@waitron/shared";
import "@waitron/ui/src/components/wt-form-actions.js";
import "@waitron/ui/src/components/wt-full-screen-panel.js";
import "@waitron/ui/src/components/wt-initials.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import { emptyReadMessage } from "@waitron/ui/src/empty-read-message.js";
import { listReadShapes } from "@waitron/ui/src/first-read-notice.js";
import { css, html, nothing } from "lit";
import type { StaffMember } from "../api/device-session-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { firstReadFailed, type FirstReadView } from "../state/first-read.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";

export const visitPickerStyles = css`
  .find-yourself header,
  .visit-roster {
    background: var(--wt-color-surface);
  }
  .find-yourself :is(wt-input, .first-content-read, .visit-roster) {
    inline-size: min(calc(100% - 2 * var(--wt-space-4)), var(--wt-form-max-width));
    margin: var(--wt-space-3) auto;
  }
  .find-yourself[data-kitchen] {
    background: var(--wt-color-surface);
    --wt-menu-row-label-size: var(--wt-font-size-lg);
  }
  .find-yourself[data-kitchen] h1 {
    margin: 0;
    font-size: var(--wt-font-size-kitchen-dish);
  }
  .find-yourself[data-kitchen] :is(wt-input, .visit-roster) {
    inline-size: 100%;
  }
  .find-yourself[data-kitchen] wt-menu-row::part(label) {
    font-weight: var(--wt-font-weight-bold);
  }
  .visit-roster {
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
  }
  .visit-roster wt-initials,
  .operator-button wt-initials {
    --wt-tap-min: calc(var(--wt-space-6) + var(--wt-space-1));
  }
  .visit-roster wt-menu-row {
    --wt-menu-row-padding-start: var(--wt-space-4);
  }
  .visit-roster .first-read-notice {
    margin: var(--wt-space-3);
  }
  .chooser-screen .operator-button {
    --wt-action-text-align: start;
  }

  .chooser-screen .operator-button::part(button) {
    padding: var(--wt-space-2) var(--wt-space-3);
    font-size: var(--wt-font-size-till-action);
    overflow-wrap: anywhere;
    block-size: 100%;
  }
  [data-paired-till] .heading {
    text-align: center;
    font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1) / 2);
  }
  .status.pin-changed {
    text-align: center;
    margin-block-end: var(--wt-space-3);
  }
  .someone-else {
    --wt-tap-min: var(--wt-menu-row-height);
    --wt-action-text: var(--wt-color-primary-text);
    --wt-action-font-size: var(--wt-font-size-till-action);
    --wt-action-weight: var(--wt-font-weight-bold);
    display: block;
    margin: var(--wt-space-3) auto 0;
    inline-size: fit-content;
  }
`;

export function visitPicker(options: {
  kitchen: boolean;
  staff: StaffMember[] | undefined;
  read: FirstReadView;
  query: string;
  search: (value: string) => void;
  choose: (person: StaffMember) => void;
  back: () => void;
  retry: () => unknown;
}) {
  const search = t("login.search_name");
  const matches =
    options.staff && searchBy(options.query, options.staff, ({ displayName }) => displayName);
  return html`<wt-full-screen-panel
    class="visit-edge find-yourself"
    ?data-kitchen=${options.kitchen}
  >
    <header slot="header">
      ${
        options.kitchen
          ? html`<h1>${t("login.find_yourself")}</h1>`
          : html`<wt-top-bar
              .heading=${t("login.find_yourself")}
              .backLabel=${t("action.back")}
              @wt-back=${options.back}
            ></wt-top-bar>`
      }
      <wt-input
        name="search"
        type="search"
        variant="outlined"
        hide-label
        .label=${search}
        .placeholder=${search}
        clear-label=${t("menu.clear_search")}
        .value=${options.query}
        @wt-change=${(event: CustomEvent<{ value: string }>) => options.search(event.detail.value)}
      ></wt-input>
    </header>
    ${
      !matches && !firstReadFailed(options.read)
        ? loadingRoster(options.read)
        : html`<div class="visit-roster">
            ${
              !matches
                ? firstReadNotice(options.read, options.retry, true)
                : matches.length
                  ? matches.map(
                      (person, index) =>
                        html`<wt-menu-row
                          action
                          chevron
                          ?divider=${index < matches.length - 1}
                          .label=${person.displayName}
                          @click=${() => options.choose(person)}
                          ><wt-initials
                            slot="leading"
                            .name=${person.displayName}
                            .locale=${currentLocale()}
                          ></wt-initials
                        ></wt-menu-row>`,
                    )
                  : emptyReadMessage(
                      t(options.staff?.length ? "form.combobox_no_results" : "login.no_staff"),
                    )
            }
          </div>`
    }
    ${
      options.kitchen
        ? html`<wt-form-actions slot="footer">
            <wt-button slot="cancel" variant="secondary" @click=${options.back}
              >${t("action.cancel")}</wt-button
            >
          </wt-form-actions>`
        : nothing
    }
  </wt-full-screen-panel>`;
}

export const loadingRoster = (read: FirstReadView) =>
  read === "quiet"
    ? nothing
    : html`<div class="first-content-read">${listReadShapes()}${firstReadNotice(read)}</div>`;

export function someoneElseButton(open: () => void) {
  return html`<wt-button class="someone-else" variant="ghost" @click=${open}
    >${t("login.someone_else")}</wt-button
  >`;
}

export function operatorRoster(staff: StaffMember[], choose: (person: StaffMember) => void) {
  return html`
    <div class="roster">
      ${staff.map(
        (person) => html`
          <wt-button
            class="operator-button"
            size="lg"
            align="start"
            data-person=${person.personId}
            @click=${() => choose(person)}
          >
            <wt-initials .name=${person.displayName} .locale=${currentLocale()}></wt-initials>
            ${person.displayName}
          </wt-button>
        `,
      )}
    </div>
  `;
}
