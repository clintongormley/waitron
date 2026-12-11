import { css } from "lit";

export const tablePinningStyles = css`
  :host([report]) [data-scroll-cue] {
    container-type: inline-size;
  }

  [data-scroll-cue][data-more-columns] {
    mask: linear-gradient(
        var(--fade-towards, to right),
        var(--wt-color-bg) calc(100% - var(--wt-space-3)),
        transparent
      )
      no-clip;
  }

  [data-scroll-cue]:dir(rtl) {
    --fade-towards: to left;
  }

  /* The opaque cell covers columns and raised controls as they scroll behind it. */
  :is([data-pinned="end"], [data-pinned="start"]:where(:not([colspan]))) {
    position: sticky;
    z-index: 2;
    background: var(--wt-table-row-background, var(--wt-color-surface));
  }

  [data-pinned="start"]:not([colspan]) {
    inset-inline-start: 0;
  }

  :host([report]) [data-scroll-cue] [part~="pinned-label"] {
    --pinned-label-room: max(40cqi, 100cqi - 12rem);
  }

  [data-scroll-cue] [part~="pinned-label"] {
    display: block;
    max-inline-size: var(--pinned-label-room, none);
    overflow-wrap: anywhere;
  }

  @media (width <= 768px) {
    :host([report]) [data-scroll-cue] {
      --pinned-label-padding: calc(2 * var(--wt-table-cell-padding-inline, var(--wt-space-3)));
    }

    [data-scroll-cue] [part~="pinned-label"] {
      max-inline-size: min(
        var(--pinned-label-room, 100vw),
        calc(
          max(calc(3 * var(--wt-tap-min)), calc(30vw - var(--wt-tap-min))) - var(
              --pinned-label-padding,
              0px
            )
        )
      );
    }
  }

  [data-pinned="end"] {
    inset-inline-end: 0;
  }

  [data-actions][data-pinned="end"],
  [data-pinned="end"]:last-child {
    width: 0;
  }

  /* Collapsed borders stay in the unscrolled position, so draw the divider on the pinned cell.
     Extend it slightly into the previous row to cover fractional gaps at its edge. */
  :is([data-pinned="end"], [data-pinned="start"]:where(:not([colspan])))::before {
    content: "";
    position: absolute;
    inset-block: calc(var(--wt-space-1) / -2) 0;
  }

  [data-pinned="start"]:not([colspan])::before {
    inset-inline-end: 0;
    border-inline-end: 1px solid var(--wt-color-border);
  }

  [data-scroll-cue]:not([data-overflowing]) [data-pinned="start"]::before {
    border-inline-end-width: 0;
  }

  [data-pinned="end"]::before {
    inset-inline-start: 0;
    border-inline-start: 1px solid var(--wt-color-border);
  }

  tbody tr:hover td[data-pinned="end"],
  tbody tr:hover :is(th, td)[data-pinned="start"]:where(:not([colspan])) {
    background: var(--wt-color-surface-raised);
  }
`;
