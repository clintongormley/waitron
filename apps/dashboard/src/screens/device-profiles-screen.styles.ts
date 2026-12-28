import { css } from "lit";

export const deviceProfilesScreenStyles = css`
  .list-heading + [data-first-read-failed] {
    margin-block-end: var(--wt-space-3);
  }
  .editor > [data-first-read-failed] {
    max-inline-size: var(--wt-form-max-width);
  }
  :host {
    display: block;
    container-type: inline-size;
  }
  .title {
    margin: 0 0 var(--wt-space-4);
    color: var(--wt-color-text);
    overflow-wrap: anywhere;
  }
  .parent-link {
    margin-bottom: var(--wt-space-2);
  }
  .parent-link > a {
    min-inline-size: var(--wt-tap-min);
  }
  .list-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: var(--wt-space-3);
    margin-bottom: var(--wt-space-4);
  }
  .list-heading .title {
    margin: 0;
  }
  .capability-columns {
    display: grid;
    grid-template-columns: repeat(
      auto-fit,
      minmax(min(100%, calc(var(--wt-form-max-width) / 2)), 1fr)
    );
    gap: var(--wt-space-5);
    align-items: start;
  }
  .till-capability-columns {
    display: flex;
    flex-wrap: wrap;
    column-gap: calc(2 * var(--wt-space-5));
  }
  .till-capability-columns > div {
    flex: 1 1 280px;
    min-inline-size: 0;
    max-inline-size: 420px;
  }
  .till-capability-columns > div > [role="group"] > .panel-subtitle,
  .profile-section.kitchen > [role="group"] > .panel-subtitle {
    color: var(--wt-color-text-muted);
    text-transform: uppercase;
    font-size: var(--wt-font-size-sm);
  }
  wt-combobox[name="startingScreen"] {
    max-inline-size: min(var(--wt-form-max-width), 420px);
  }
  .field {
    display: block;
    margin-bottom: var(--wt-space-4);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  [role="group"][aria-invalid="true"] > .panel-subtitle {
    color: var(--wt-color-danger);
  }
  .panel-subtitle {
    display: block;
    font-weight: var(--wt-font-weight-bold);
    color: var(--wt-color-text);
    margin-bottom: var(--wt-space-2);
  }
  .hint {
    margin: 0 0 var(--wt-space-2);
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  .toggles {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    align-items: flex-start;
  }
  wt-form-actions {
    margin-top: var(--wt-space-4);
  }
  .kitchen-screen-settings {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    align-self: stretch;
  }
  .kitchen-screen-settings .field {
    margin-bottom: 0;
  }
  .status {
    margin: var(--wt-space-3) 0 0;
    color: var(--wt-color-text);
  }
  .profile-usage-refusal {
    margin: 0;
    overflow-wrap: anywhere;
  }
  @container (width <= 48rem) {
    wt-delete-dialog[data-profile-in-use]:lang(es) {
      --wt-button-padding-inline: var(--wt-space-2);
      --wt-delete-dialog-inline-margin: var(--wt-space-4);
    }
  }
`;
