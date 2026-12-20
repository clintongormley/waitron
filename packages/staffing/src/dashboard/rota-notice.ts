export function placeRotaNotice(notice: HTMLElement, heading: Element | null | undefined) {
  const offset = heading
    ? heading.getBoundingClientRect().bottom - notice.getBoundingClientRect().top
    : 0;
  notice.style.setProperty("--wt-floating-refusal-offset", `${Math.max(0, offset)}px`);
}
