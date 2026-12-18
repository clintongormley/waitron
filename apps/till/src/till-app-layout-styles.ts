import { css, unsafeCSS } from "lit";
import { signInClockLayout } from "./screens/till-clock-in-screen.js";
import { PHONE_WIDTH } from "./widgets/chooser-styles.js";
import { WINDOW_BUTTON_FONT_SIZE, WINDOW_BUTTON_HEIGHT } from "./window-button-size.js";

export const tillAppLayoutStyles = css`
  :host {
    display: block;
    height: 100%;
    /* The page behind the app paints this (index.html). */
    --wt-menu-row-label-size: var(--wt-font-size-md);
    --wt-font-size-till-action: ${unsafeCSS(WINDOW_BUTTON_FONT_SIZE)};
    --wt-danger-title-size: var(--wt-font-size-till-action);
    --wt-form-actions-surface: var(--wt-color-bg);
    --wt-form-actions-button-height: ${unsafeCSS(WINDOW_BUTTON_HEIGHT)};
    --wt-form-actions-button-font-size: ${unsafeCSS(WINDOW_BUTTON_FONT_SIZE)};
  }

  /* A notice above the shell takes its height from the shell, never adds it to the page. */
  .app {
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  ${signInClockLayout}

  .app > wt-banner {
    flex: none;
  }

  .kitchen-screen {
    display: flex;
    flex-direction: column;
    gap: var(--wt-space-2);
    padding: var(--wt-space-6);
    font-family: var(--wt-font-family);
    font-size: var(--wt-font-size-lg);
    color: var(--wt-color-text);
  }
  .kitchen-screen p {
    margin: 0;
  }
  .switched {
    margin: var(--wt-space-4) var(--wt-space-4) 0;
    padding: var(--wt-space-3);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    background: var(--wt-color-surface-raised);
    color: var(--wt-color-text);
    font-family: var(--wt-font-family);
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }

  till-shell {
    min-height: 0;
  }

  till-lock-screen,
  till-enrol-screen {
    flex: 1 0 auto;
  }

  @media ${unsafeCSS(PHONE_WIDTH)} {
    till-lock-screen {
      flex-shrink: 1;
      min-height: 0;
    }
  }
`;
