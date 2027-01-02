import { css } from "lit";

export const tableTipStyles = css`
  .guest-order .tips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--wt-space-2);
  }
  .tips wt-choice-tile {
    flex: 1 0 auto;
  }
  .tips wt-choice-tile::part(button) {
    padding-inline: var(--wt-space-2);
    text-align: center;
  }
  .tip-choices {
    display: grid;
    gap: var(--wt-space-2);
    margin-block-end: var(--wt-space-1);
  }
  .detail .tip-choices .subheading {
    margin: 0;
  }
  .detail .tip-choices wt-price-input {
    margin-block-start: 0;
  }
  .detail .order-bar[data-keyboard-band] {
    /* With too little height left, the bar scrolls with the page. */
    inset-block-end: min(
      var(--wt-keyboard-inset, 0px),
      calc(
        (
            100dvb - var(--wt-keyboard-top, 0px) - var(--wt-keyboard-inset, 0px) - var(
                --wt-order-bar-sticky-min-height
              )
          ) *
          999
      )
    );
  }
`;
