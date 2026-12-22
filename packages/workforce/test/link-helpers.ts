import { expect, vi } from "vitest";
import { userEvent } from "vitest/browser";

/** `opened` collects the event `el` sends when `link` opens; `block` disables the link. */
export async function expectOpensAsLink(
  el: HTMLElement,
  link: () => HTMLElement | null,
  href: string,
  opened: readonly unknown[],
  block: () => void,
) {
  const clicks: Event[] = [];
  el.addEventListener("click", (event) => clicks.push(event), true);
  const leftToBrowser: boolean[] = [];
  el.addEventListener("click", (event) => {
    leftToBrowser.push(!event.defaultPrevented);
    event.preventDefault();
  });
  expect(link()?.getAttribute("href")).toBe(href);
  link()!.dispatchEvent(
    new MouseEvent("click", { ctrlKey: true, bubbles: true, composed: true, cancelable: true }),
  );
  expect(leftToBrowser).toEqual([true]);
  expect(opened).toHaveLength(0);

  await userEvent.click(link()!);
  expect(opened).toHaveLength(1);
  link()!.focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toHaveLength(2);
  await userEvent.keyboard(" ");
  expect(opened).toHaveLength(3);
  expect(clicks.slice(1).map((event) => event.defaultPrevented)).toEqual([true, true, true]);

  block();
  await vi.waitFor(() => expect(link()!.getAttribute("aria-disabled")).toBe("true"));
  link()!.click();
  link()!.focus();
  await userEvent.keyboard("{Enter}");
  await userEvent.keyboard(" ");
  expect(opened).toHaveLength(3);
  if (link()!.hasAttribute("href")) expect(leftToBrowser.slice(1)).not.toContain(true);
}
