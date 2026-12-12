import { foldForSearch } from "@waitron/shared";
import "@waitron/ui/src/components/wt-initials.js";
import "@waitron/ui/src/components/wt-input.js";
import "@waitron/ui/src/components/wt-top-bar.js";
import { css, html } from "lit";
import type { StaffMember } from "../api/device-session-api.js";
import { currentLocale, t } from "../i18n/t.js";
import { firstReadNotice } from "../widgets/first-read-notice.js";

export const visitPickerStyles = css`
  .find-yourself {
    display: grid;
    gap: var(--wt-space-3);
  }

  .visit-roster {
    display: grid;
    border: var(--wt-field-line-width) solid var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
  }

  .visit-roster wt-button:not(:last-child) {
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
  }

  .visit-roster wt-button::part(button) {
    inline-size: 100%;
  }

  .visit-roster wt-icon {
    margin-inline-start: auto;
  }

  .someone-else {
    display: block;
    margin: var(--wt-space-3) auto 0;
    inline-size: fit-content;
  }
`;

export function visitPicker(options: {
  staff: StaffMember[] | undefined;
  failed: boolean;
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
  return html`<div class="find-yourself">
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
      .clearLabel=${t("menu.clear_search")}
      .value=${options.query}
      @wt-change=${(event: CustomEvent<{ value: string }>) => options.search(event.detail.value)}
    ></wt-input>
    ${
      options.failed
        ? firstReadNotice({ failed: "login.load_failed" }, options.retry)
        : matches?.length
          ? html`<div class="visit-roster">
              ${matches.map(
                (person) =>
                  html`<wt-button
                    variant="ghost"
                    size="lg"
                    align="start"
                    @click=${() => options.choose(person)}
                    ><wt-initials
                      .name=${person.displayName}
                      .locale=${currentLocale()}
                    ></wt-initials>
                    ${person.displayName}<wt-icon name="chevron-right"></wt-icon>
                  </wt-button>`,
              )}
            </div>`
          : html`<p class="status" role="status">
              ${t(matches === undefined ? "login.loading" : "form.combobox_no_results")}
            </p>`
    }
  </div>`;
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
            data-person=${person.personId}
            @click=${() => choose(person)}
          >
            ${person.displayName}
          </wt-button>
        `,
      )}
    </div>
  `;
}
