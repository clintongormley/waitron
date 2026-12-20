export function eventElement<K extends keyof HTMLElementTagNameMap>(event: Event, tag: K) {
  return event
    .composedPath()
    .find(
      (node): node is HTMLElementTagNameMap[K] =>
        node instanceof HTMLElement && node.localName === tag,
    );
}
