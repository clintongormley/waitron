import { render } from "lit";
import { expect, it, vi } from "vitest";
import { parentLink } from "./parent-link.js";

it("returns to the parent on a plain click and leaves new tabs to the browser", () => {
  const host = document.createElement("div");
  const back = vi.fn();
  render(
    parentLink({ href: "/venue-operations", label: "Departments", landmark: "Venue", back }),
    host,
  );
  const link = host.querySelector<HTMLAnchorElement>('nav[aria-label="Venue"] a')!;
  expect(link.getAttribute("href")).toBe("/venue-operations");
  expect(link.textContent?.trim()).toBe("Departments");
  const prevented: boolean[] = [];
  host.addEventListener("click", (event) => {
    prevented.push(event.defaultPrevented);
    event.preventDefault();
  });
  for (const metaKey of [true, false]) {
    link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, metaKey }));
    expect(back).toHaveBeenCalledTimes(metaKey ? 0 : 1);
  }
  expect(prevented).toEqual([false, true]);
});
