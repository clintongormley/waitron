export function calendarRadios(screen: HTMLElement, test: "view-switch" | "calendar-switch") {
  return screen.shadowRoot!.querySelector(`wt-segmented-control[data-test="${test}"]`)!.shadowRoot!;
}

export function spanOption(screen: HTMLElement, span: string) {
  return calendarRadios(screen, "view-switch").querySelector<HTMLButtonElement>(
    `button[value="${span}"]`,
  )!;
}

export function choiceButton(tile: Element) {
  return tile.shadowRoot!.querySelector<HTMLButtonElement>("button")!;
}
