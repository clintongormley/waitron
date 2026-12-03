// Both certificate pages must render before the browser trusts the box and can load app assets.
export const BOX_PAGE_DISCLOSURE_STYLE = `
details > summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--wt-space-3, 12px);
  min-block-size: var(--wt-tap-min, 44px);
  margin-inline: calc(-1 * var(--wt-disclosure-inset, 16px));
  padding-inline: var(--wt-disclosure-inset, 16px);
  border-radius: var(--wt-radius-md, 8px);
  cursor: pointer;
  font-weight: 600;
  list-style: none;
}
details > summary::-webkit-details-marker { display: none; }
details > summary:is(:hover, :focus-visible) {
  background: light-dark(#f2fbfe, #1e3d46);
}
details > summary::after {
  content: "";
  flex: none;
  inline-size: 13px;
  block-size: 13px;
  background: light-dark(#626366, #a1a7b3);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M2 4L8 10L14 4L14 6.8L8 12.8L2 6.8Z'/%3E%3C/svg%3E") center / contain no-repeat;
  rotate: 0deg;
}
details[open] > summary::after { rotate: 180deg; }
@media (prefers-reduced-motion: no-preference) {
  details > summary::after { transition: rotate 150ms ease; }
  @supports (interpolate-size: allow-keywords) and selector(::details-content) {
    details::details-content {
      interpolate-size: allow-keywords;
      block-size: 0;
      overflow: clip;
      transition: block-size 900ms ease, content-visibility 900ms allow-discrete;
    }
    details[open]::details-content { block-size: auto; }
  }
}
`;
