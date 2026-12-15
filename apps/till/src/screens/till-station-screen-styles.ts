import { css } from "lit";

export const tillStationScreenStyles = css`
  /* Leave room for the localized Counter label when the station name fills the middle. */
  wt-top-bar[data-counter-back]::part(heading) {
    max-inline-size: calc(
      100cqi - 2 * (var(--wt-tap-min) + 2 * var(--wt-space-6) + var(--wt-space-5))
    );
  }

  .title {
    margin: 0;
    font-size: var(--wt-font-size-xl);
    font-weight: var(--wt-font-weight-bold);
  }

  /* A sibling of the header, never inside it, so the out-of-date banner survives when an embedded
     card host drops the header. */
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--wt-space-2);
  }

  .picker {
    max-width: none;
  }

  .stale {
    margin: 0;
  }

  .printer-down {
    margin: 0;
  }

  .stale[data-stale],
  .printer-down {
    flex-basis: 100%;
    padding: var(--wt-space-2) var(--wt-space-3);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-warning);
    color: var(--wt-color-on-warning);
    font-weight: var(--wt-font-weight-bold);
  }

  .device-station,
  .station-controls {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-3);
  }

  [slot="status"] :is(.stale[data-stale], .printer-down, .unavailable, .error),
  .printer-down[slot="status"] {
    margin-block-end: var(--wt-space-2);
  }

  .station-name {
    margin: 0;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }

  .choose-again {
    margin: 0;
  }

  .empty {
    margin: 0;
    padding: var(--wt-space-4);
    color: var(--wt-color-text-muted);
    text-align: center;
  }

  /* The reprint error banner — the same danger-on-surface pairing the app + lock screen use (a11y-safe
     in both themes), never behind muted text. */
  .error {
    margin: 0;
    padding: var(--wt-space-2) var(--wt-space-3);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-danger);
    color: var(--wt-color-on-danger);
    font-weight: var(--wt-font-weight-bold);
  }
`;
