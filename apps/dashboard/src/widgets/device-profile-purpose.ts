import { css, html } from "lit";
import "@waitron/ui/src/components/wt-choice-tile.js";
import { type FormFactor, PROFILE_PURPOSES, type ProfilePurpose } from "../device-profile-types.js";
import { t } from "../i18n/t.js";

export const profilePurposeStyles = css`
  .profile-purpose {
    display: flex;
    flex-direction: column;
    min-block-size: calc(100cqb - 2 * var(--wt-space-4));
  }
  .profile-purpose p,
  .profile-kind p {
    color: var(--wt-color-text-muted);
    margin-block: 0 var(--wt-space-4);
  }
  .profile-purpose p {
    max-inline-size: var(--wt-form-max-width);
  }
  .purpose-options {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
    max-inline-size: calc(2 * 300px + var(--wt-space-4));
    gap: var(--wt-space-4);
    margin-block-end: var(--wt-space-5);
  }
  .purpose-options wt-choice-tile::part(button) {
    align-items: start;
    block-size: 100%;
    min-block-size: 120px;
    padding: var(--wt-space-4) var(--wt-space-5);
    background: var(--wt-color-surface);
    font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
  }
  .purpose-options wt-choice-tile::part(detail) {
    margin-block-start: var(--wt-space-1);
    font-size: var(--wt-font-size-md);
  }
  .profile-purpose wt-form-actions {
    margin-block-start: auto;
  }
  .profile-kind dl {
    margin: 0 0 var(--wt-space-1);
  }
  .profile-kind dd {
    margin: 0;
  }
`;

export function renderProfilePurpose(
  selected: ProfilePurpose,
  select: (purpose: ProfilePurpose) => void,
  next: () => void,
  close: () => void,
  breadcrumb: ReturnType<typeof html>,
) {
  return html`<div class="profile-purpose" data-test="profile-purpose">
    ${breadcrumb}
    <h1 class="title">${t("device_profiles.add_title")}</h1>
    <p id="profile-purpose-lead">${t("device_profiles.purpose_lead")}</p>
    <div class="purpose-options" role="group" aria-labelledby="profile-purpose-lead">
      ${PROFILE_PURPOSES.map(
        (purpose) =>
          html`<wt-choice-tile
            data-test="profile-purpose-${purpose}"
            check-position="hidden"
            .label=${t(`device_profiles.purpose.${purpose}`)}
            .selected=${purpose === selected}
            @click=${() => select(purpose)}
            ><span slot="detail"
              >${t(`device_profiles.purpose_detail.${purpose}`)}</span
            ></wt-choice-tile
          >`,
      )}
    </div>
    <p>${t("device_profiles.purpose_note")}</p>
    <wt-form-actions>
      <wt-button slot="cancel" variant="secondary" data-test="profile-cancel" @click=${close}
        >${t("device_profiles.cancel")}</wt-button
      >
      <wt-button variant="primary" data-test="profile-purpose-next" @click=${next}
        >${t("device_profiles.purpose_next")}</wt-button
      >
    </wt-form-actions>
  </div>`;
}

export function renderProfileKind(kind: FormFactor) {
  return html`<div class="field profile-kind" data-test="profile-form-factor">
    <dl>
      <dt>${t("device_profiles.kind")}</dt>
      <dd>${t(`device_profiles.kind.${kind}`)}</dd>
    </dl>
    <p>${t("device_profiles.kind_fixed")}</p>
  </div>`;
}
