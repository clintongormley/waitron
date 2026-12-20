import { baseStyles, fieldFeedbackStyles, ListRefusalActions, pageTitleStyles } from "@waitron/ui";
import { imageReadFeedbackStyles } from "./image-read-feedback.js";
import { css } from "lit";

const libraryStyles = css`
  :host {
    display: block;
    position: relative;
    min-height: 100%;
    container-type: inline-size;
  }
  .library-subtitle,
  .header-actions p {
    margin: 0;
    color: var(--wt-color-text-muted);
  }
  .header-actions > div {
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
  }
  .upload-status {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .upload-results {
    margin-block-start: var(--wt-space-4);
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
    background: var(--wt-color-surface);
  }
  .upload-results-heading,
  .upload-result-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--wt-space-3);
    overflow-wrap: anywhere;
    padding-inline: calc(var(--wt-space-4) + var(--wt-space-1));
  }
  .upload-results-heading {
    padding-block: var(--wt-space-3);
  }
  .upload-results-summary {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--wt-space-1) var(--wt-space-3);
  }
  .upload-results-heading wt-button {
    flex-shrink: 0;
    --wt-action-text: var(--wt-color-primary-text);
  }
  .upload-result-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .upload-result-row {
    border-block-start: 1px solid var(--wt-color-border);
    padding-block: var(--wt-space-2);
  }
  .upload-result-row > div {
    flex: 1;
    min-width: 0;
  }
  .upload-result-thumb {
    width: var(--wt-tap-min);
    height: var(--wt-tap-min);
    border-radius: var(--wt-radius-sm);
    background: var(--wt-color-field-fill);
    object-fit: cover;
  }
  .upload-result-note {
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .upload-result-note[data-kind="warning"] {
    color: var(--wt-color-warning);
  }
  .upload-result-note[data-kind="error"] {
    color: var(--wt-color-danger);
  }
  .upload-result-note wt-icon {
    vertical-align: middle;
  }
  .drop-overlay {
    position: absolute;
    inset: 0;
    z-index: 1;
    border: 1px dashed var(--wt-color-primary);
    border-radius: var(--wt-radius-md);
    display: grid;
    place-items: center;
    padding: var(--wt-space-4);
    pointer-events: none;
    color: var(--wt-color-primary-text);
    font-weight: var(--wt-font-weight-bold);
  }
  .drop-overlay::before {
    content: "";
    position: absolute;
    inset: 0;
    background: var(--wt-color-surface-lifted);
    opacity: 0.85;
  }
  .drop-overlay span {
    position: relative;
    background: var(--wt-color-surface);
    border-radius: var(--wt-radius-md);
    padding: var(--wt-space-5);
  }
  [data-new] {
    position: absolute;
    inset-block-start: var(--wt-space-2);
    inset-inline-start: var(--wt-space-2);
    padding: var(--wt-space-1) var(--wt-space-2);
    background: var(--wt-color-primary);
    color: var(--wt-color-on-primary);
    border-radius: var(--wt-radius-sm);
  }

  header,
  .header-actions,
  .filters,
  .actions,
  nav {
    display: flex;
    align-items: center;
    gap: var(--wt-space-3);
    flex-wrap: wrap;
  }
  header {
    justify-content: space-between;
  }
  .header-actions {
    align-items: end;
    flex-direction: column;
    font-size: var(--wt-font-size-sm);
  }
  .header-actions.empty-library {
    box-sizing: border-box;
    width: 100%;
    min-height: calc(var(--wt-tap-min) * 10);
    padding: var(--wt-space-6);
    align-items: center;
    justify-content: center;
    border: 2px dashed var(--wt-color-border);
    border-radius: var(--wt-radius-lg);
    background: var(--wt-color-surface);
    text-align: center;
  }
  .empty-library wt-icon {
    width: calc(var(--wt-space-6) + var(--wt-space-5));
    height: calc(var(--wt-space-6) + var(--wt-space-5));
    --wt-action-native-icon-color: var(--wt-color-text-muted);
  }
  .empty-library h2 {
    margin: 0;
    font-size: var(--wt-font-size-lg);
  }
  .empty-library-help {
    max-inline-size: 52ch;
    font-size: var(--wt-font-size-md);
  }
  .picker-header {
    justify-content: end;
  }
  .filters {
    margin-block: var(--wt-space-4);
    align-items: end;
  }
  .filters wt-input {
    flex: 1 1 calc(var(--wt-tap-min) * 8);
    min-width: 0;
  }
  .filters wt-combobox {
    min-width: calc(var(--wt-space-6) * 7);
  }
  .library-filters {
    display: grid;
    grid-template-columns: minmax(0, 1fr) repeat(2, minmax(0, calc(var(--wt-tap-min) * 5)));
  }
  .library-filters wt-combobox {
    min-width: 0;
  }
  .library-filters wt-input {
    max-width: none;
    --wt-field-max-width: none;
  }
  label {
    display: grid;
    gap: var(--wt-space-2);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--wt-tap-min) * 6)), 1fr));
    gap: var(--wt-space-4);
  }
  .library-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  @container (width < 900px) {
    .library-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  @container (width >= 1400px) {
    .library-grid {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }
  @media (max-width: 48rem) {
    :host(:not([picker])) {
      padding-inline: var(--wt-space-1);
    }
    .library-header {
      align-items: stretch;
      flex-direction: column;
    }
    .library-header .header-actions:not(.empty-library) {
      align-items: start;
    }
    .library-header .upload-actions:has([data-test="take-photo"]) {
      display: grid;
      width: 100%;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .library-header .upload-actions:has([data-test="take-photo"]) wt-button[slot="trigger"] {
      width: 100%;
    }
    .library-header .upload-actions:has([data-test="take-photo"]) wt-help-tooltip {
      grid-column: 2;
      justify-self: end;
    }
    .upload-result-row {
      display: grid;
      grid-template-columns: var(--wt-tap-min) minmax(0, 1fr);
      align-items: start;
      row-gap: var(--wt-space-1);
    }
    .upload-result-row > wt-button {
      grid-column: 2;
      justify-self: start;
    }
    .library-subtitle,
    .library-drop-hint {
      display: none;
    }
    .library-filters {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .library-filters wt-input {
      grid-column: 1 / -1;
    }
    .library-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: var(--wt-space-3);
    }
    .unused-count,
    .pager-total {
      display: none;
    }
  }
  article {
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
    padding: var(--wt-space-3);
  }
  .library-grid article {
    background: var(--wt-color-surface);
    border-radius: var(--wt-radius-lg);
    padding: 0;
  }
  .library-grid .thumb,
  .library-grid .thumb img {
    border-radius: var(--wt-radius-lg) var(--wt-radius-lg) 0 0;
  }
  .library-grid .tile-title {
    padding-inline: var(--wt-space-3);
  }
  .library-grid .tile-title h2 {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
  }
  .actions {
    justify-content: space-between;
  }
  .actions .use {
    flex-basis: 100%;
  }
  article img {
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    background: var(--wt-color-surface);
  }
  .thumbnail {
    position: relative;
  }
  .thumb {
    position: relative;
    display: block;
    width: 100%;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--wt-radius-md);
    background: none;
    color: inherit;
    font: inherit;
    cursor: zoom-in;
  }
  .thumb img {
    display: block;
    border-radius: var(--wt-radius-md);
  }
  .thumb:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  .thumb:hover {
    border-color: var(--wt-color-primary);
  }
  .tile-title {
    display: flex;
    align-items: start;
    justify-content: space-between;
    gap: var(--wt-space-2);
    margin-block: var(--wt-space-2);
  }
  .tile-details {
    min-width: 0;
  }
  .photo-use,
  .photo-warning,
  .photo-count {
    display: flex;
    align-items: center;
    gap: var(--wt-space-1);
    margin: 0;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .photo-warning {
    color: var(--wt-color-warning);
    font-weight: var(--wt-font-weight-bold);
  }
  .page-tools {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .tile-title h2 {
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .tile-title wt-row-actions {
    flex: none;
  }
  .tile-title wt-row-actions::part(trigger) {
    border: 1px solid var(--wt-color-border);
  }
  .use {
    width: 100%;
    margin-block-start: var(--wt-space-3);
  }
  /* Side by side wherever the dialog has room for 12 × --wt-tap-min plus the gap; one above
     the other where it has not. Driven by the dialog's width, not the viewport's. */
  .viewer {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-4);
    align-items: flex-start;
    /* The photo's width at the height cap. Invalid while --photo-ratio is absent (before the
       photo loads, after it fails), so each reader below takes its fallback. */
    --photo-cap: calc(60dvh * var(--photo-ratio));
    container-type: inline-size;
  }
  .viewer img {
    flex: 3 1 calc(var(--wt-tap-min) * 7);
    min-width: 0;
    margin-inline: auto;
    height: auto;
    max-height: 60dvh;
    max-width: var(--photo-cap, none);
    object-fit: contain;
    background: var(--wt-color-surface);
    border-radius: var(--wt-radius-md);
  }
  /* Flex wraps on each item's basis clamped by its max-width (pinned by the wrap-point tests in
     image-library.narrow.test.ts), so the list's basis takes on what the photo's cap takes off
     its own, keeping the wrap point where the photo's and the list's original bases
     (12 × --wt-tap-min) put it. */
  .uses {
    flex: 2 1
      calc(
        var(--wt-tap-min) * 5 +
          max(0px, var(--wt-tap-min) * 7 - var(--photo-cap, var(--wt-tap-min) * 7))
      );
    min-width: 0;
  }
  /* 12 × --wt-tap-min + --wt-space-4, where the photo stops sitting beside the list; a container
     query cannot read a custom property. The wrap-point tests pin the two together. */
  @container (width < 544px) {
    .viewer > * {
      --photo-cap: calc(40dvh * var(--photo-ratio));
    }
    .viewer img {
      max-height: 40dvh;
    }
  }
  .uses h3 {
    margin: 0 0 var(--wt-space-2);
    font-size: var(--wt-font-size-md);
  }
  .uses ul {
    margin: 0;
    padding-inline-start: var(--wt-space-5);
  }
  .uses a {
    display: inline-flex;
    align-items: center;
    min-height: var(--wt-tap-min);
  }
  .uses p {
    margin: 0;
  }
  h2 {
    font-size: var(--wt-font-size-md);
  }
  .fields {
    display: grid;
    gap: var(--wt-space-3);
  }
  .photo-editor[size="compact"] {
    --wt-modal-compact-width: 760px;
  }
  .photo-editor[full-screen]::part(body) {
    padding: var(--wt-space-5);
    overflow: auto;
  }
  .edit-photo {
    display: grid;
    grid-template-columns: minmax(0, 300px) minmax(0, 1fr);
    gap: var(--wt-space-6);
    align-items: start;
  }
  @media (max-width: 48rem) {
    .edit-photo {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--wt-space-4);
    }
  }
  .photo-summary {
    display: grid;
    gap: var(--wt-space-3);
    min-width: 0;
  }
  .photo-summary > img,
  .photo-summary > media-photo-preview {
    width: 100%;
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: var(--wt-radius-md);
  }
  .photo-details,
  .photo-use-list span {
    color: var(--wt-color-text-muted);
    font-size: var(--wt-font-size-sm);
    overflow-wrap: anywhere;
  }
  .photo-details p,
  .photo-group {
    margin: 0;
  }
  .photo-group {
    font-size: var(--wt-font-size-sm);
    text-transform: uppercase;
    letter-spacing: var(--wt-letter-spacing-caps);
    color: var(--wt-color-text-muted);
  }
  .photo-links {
    --wt-button-padding-inline: var(--wt-space-2);
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .photo-links > * {
    flex: 1 1 max-content;
    min-width: 0;
  }
  .photo-links wt-button {
    width: 100%;
  }
  .delete-thumbnail {
    width: calc(var(--wt-space-6) * 2 + var(--wt-space-2));
    aspect-ratio: 1;
    object-fit: cover;
    border-radius: var(--wt-radius-md);
  }
  .delete-uses p {
    margin: 0;
  }
  .photo-status:not(:empty) {
    margin-block: var(--wt-space-3);
  }
  .photo-use-list {
    padding: 0;
    margin: var(--wt-space-2) 0 0;
    border: 1px solid var(--wt-color-border);
    border-radius: var(--wt-radius-md);
  }
  .photo-use-list li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--wt-space-3);
    min-height: var(--wt-tap-min);
    padding-inline: var(--wt-space-3);
  }
  .photo-use-list li + li {
    border-top: 1px solid var(--wt-color-border);
  }
  .photo-use-list a {
    display: inline-flex;
    align-items: center;
    min-height: var(--wt-tap-min);
  }
  nav {
    justify-content: end;
    margin-block: var(--wt-space-4);
  }
  .page-tools nav {
    margin-inline-start: auto;
  }
  a {
    color: var(--wt-color-primary-text);
    overflow-wrap: anywhere;
  }
`;

export const imageLibraryStyles = [
  baseStyles,
  fieldFeedbackStyles,
  ListRefusalActions.styles,
  pageTitleStyles,
  libraryStyles,
  imageReadFeedbackStyles,
];
