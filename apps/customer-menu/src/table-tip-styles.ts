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
  @container (width < 640px) {
    .detail .order-bar[data-keyboard-band] {
      --wt-foot-content-max-width: 100%;
    }
  }
`;
