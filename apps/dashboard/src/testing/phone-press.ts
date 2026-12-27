import { expect } from "vitest";

export function pressOnBox(button: HTMLElement, destination: string | null = null) {
  const pages: unknown[] = [];
  const handle = (event: Event) => {
    event.preventDefault();
    pages.push((event as CustomEvent).detail);
  };
  document.addEventListener("wt-open-on-phone", handle);
  try {
    button.click();
    expect(pages).toEqual([destination]);
  } finally {
    document.removeEventListener("wt-open-on-phone", handle);
  }
}
