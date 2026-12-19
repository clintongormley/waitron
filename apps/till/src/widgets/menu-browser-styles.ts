import { css } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";

export const menuBrowserStyles = css`
  :host {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
  }

  /* The menu sheet's own side margin takes a count's overhang, so it sets this to 0px. */
  .grid {
    padding-inline-end: var(--menu-grid-end-room, calc(var(--count-outside) + var(--count-ring)));
  }

  :host([pinned-head]) [data-menu-head] {
    position: sticky;
    top: 0;
    z-index: 3;
    background: var(--wt-color-bg);
  }

  /* The picker takes a line of its own, but a wrapping row still sums the two for its natural
     width, so a screen sizing the menu from that width gives it room for both side by side. */
  .menu-tools {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }

  ::slotted([slot="menu-picker"]) {
    flex: 1 0 100%;
  }

  [data-region="search"] {
    display: flex;
    flex: 1 1 auto;
    gap: var(--wt-space-2);
    align-items: center;
    min-inline-size: 0;
  }

  [data-menu-content] {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--wt-space-4);
  }

  [data-menu-head] + [data-menu-content] {
    margin-block-start: var(--wt-space-4);
  }

  [data-menu-content]:has(> [data-region="results"]:first-child > .empty-read-message) {
    margin-block-start: 0;
  }

  [data-region="search"][inert],
  [data-menu-content][inert] {
    opacity: var(--wt-opacity-disabled);
  }

  [data-region="search"] wt-input {
    flex: 1;
    min-width: 0;
    max-width: none;
  }

  section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--wt-space-2);
  }

  .section-jumps {
    display: flex;
    gap: var(--wt-space-2);
    overflow-x: auto;
  }

  [data-section-jump] {
    flex: none;
    height: 36px;
    box-sizing: border-box;
    padding-inline: 14px;
    background: var(--wt-color-surface);
    color: var(--wt-color-text);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-full);
    font: inherit;
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
  }

  [data-region="section"] h3 {
    margin: 6px 0 0;
    color: var(--wt-color-text-muted);
    font-size: 13px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  [data-region="results"] h2 {
    ${visuallyHiddenStyles}
  }

  [data-region="results"] h3 {
    margin: 0;
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }

  [data-region="results"] > section + section {
    padding-block-start: var(--wt-space-2);
    border-block-start: 1px solid var(--wt-color-border);
  }

  [data-region="results"] > section > .empty-read-message {
    padding-block: 0;
    text-align: start;
  }

  .weigh {
    position: sticky;
    bottom: 0;
    z-index: 2;
    background: var(--wt-color-bg);
  }
`;
