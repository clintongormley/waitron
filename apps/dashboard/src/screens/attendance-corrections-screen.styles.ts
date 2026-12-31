import { ListRefusalActions, periodStepperStyles } from "@waitron/ui";
import { totalsStyles } from "@waitron/dashboard-modules/hours-ui";
import { dashboardReadNoticeStyles } from "../widgets/dashboard-read-notice.js";
import { pageToastStyles } from "../widgets/page-toast.js";
import { css } from "lit";

const screenStyles = css`
  [data-person-totals] .page-toast {
    bottom: calc(2.5 * var(--wt-tap-min) + env(safe-area-inset-bottom));
  }
  .payroll-fields,
  .payroll-duration {
    display: grid;
    gap: var(--wt-space-4);
  }
  .payroll-fields {
    --wt-stepper-field-width: 100%;
  }
  @media (min-width: 641px) {
    .payroll-fields > div:has(> .muted) {
      display: flex;
      justify-content: space-between;
      gap: var(--wt-space-2);
    }
  }
  .payroll-duration {
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  }
  .payroll-fields .muted {
    color: var(--wt-color-text-muted);
  }
  :host {
    display: block;
    color: var(--wt-color-text);
  }
  h1,
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .screen {
    display: grid;
    container: hours / inline-size;
    max-inline-size: 760px;
    gap: var(--wt-space-4);
    grid-template-columns: minmax(0, 1fr);
  }
  .screen:has(> wt-tabs),
  .screen[data-totals] {
    --wt-form-message-margin: 0;
    max-inline-size: none;
  }
  .screen:not([data-totals]) .hours-panel {
    max-inline-size: 760px;
  }
  .hours-panel {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--wt-space-4);
  }
  .screen[inert] {
    visibility: hidden;
  }
  [data-month-close] {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
  }
  [data-month-close] p {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-1);
  }
  [data-month-close] wt-button {
    --wt-action-text: var(--wt-color-primary-text);
    --wt-action-font-size: var(--wt-font-size-sm);
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .selectors {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--wt-space-2);
  }
  @container hours (min-width: 500px) {
    .selectors {
      grid-template-columns: minmax(calc(var(--wt-tap-min) * 3.5), 32%) minmax(0, 1fr);
      gap: var(--wt-space-1) var(--wt-space-4);
      align-items: end;
    }
    .selectors [data-month-close] {
      grid-column: 2;
    }
  }
  .heading {
    min-block-size: var(--wt-tap-min);
    align-items: center;
    justify-content: space-between;
  }
  .period {
    min-block-size: var(--wt-menu-row-height);
    flex-wrap: nowrap;
    align-items: center;
  }
`;

export const attendanceCorrectionsStyles = [
  periodStepperStyles,
  screenStyles,
  dashboardReadNoticeStyles,
  ListRefusalActions.styles,
  pageToastStyles,
  totalsStyles,
];
