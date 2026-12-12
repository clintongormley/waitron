import { foldForSearch } from "@waitron/shared";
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
import type { FailedReadView } from "../state/first-read.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";

export const visitPickerStyles = css`
  .find-yourself header,
  .visit-roster {
    background: var(--wt-color-surface);
  }
  .find-yourself wt-input,
  .visit-roster {
    inline-size: min(calc(100% - 2 * var(--wt-space-4)), var(--wt-form-max-width));
    margin: var(--wt-space-3) auto;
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
  .chooser-screen:has(.someone-else) .heading {
    text-align: center;
    font-size: calc(var(--wt-font-size-xl) + var(--wt-space-1));
  }
  .someone-else {
    --wt-tap-min: var(--wt-menu-row-height);
    --wt-action-text: var(--wt-color-primary-text);
    --wt-action-font-size: var(--wt-menu-row-label-size);
    --wt-action-weight: var(--wt-font-weight-bold);
    display: block;
    margin: var(--wt-space-3) auto 0;
    inline-size: fit-content;
  }
`;

export function visitPicker(options: {
  staff: StaffMember[] | undefined;
  failed: FailedReadView | undefined;
  query: string;
  search: (value: string) => void;
  choose: (person: StaffMember) => void;
  back: () => void;
  retry: () => void;
}) {
  const search = t("login.search_name");
  const query = foldForSearch(options.query.trim());
  const matches = options.staff?.filter(({ displayName }) =>
    foldForSearch(displayName).includes(query),
  );
  return html`<wt-full-screen-panel class="visit-edge find-yourself">
    <header slot="header">
      <wt-top-bar
        .heading=${t("login.find_yourself")}
        .backLabel=${t("action.back")}
        @wt-back=${options.back}
      ></wt-top-bar>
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
    <div class="visit-roster" aria-busy=${!options.failed && !matches ? "true" : nothing}>
      ${
        options.failed
          ? firstReadNotice(options.failed, options.retry, true)
          : !matches
            ? listReadShapes()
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
    </div>
  </wt-full-screen-panel>`;
}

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
