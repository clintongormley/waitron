import { css } from "lit";

export const productBrowserStyles = css`
  :host {
    display: block;
    min-width: 0;
    container-type: inline-size;
  }
  dashboard-product-list[hidden] {
    display: none;
  }
  .operation-footer {
    width: 100%;
  }
`;
