import { render } from "lit";
import { expect, it, vi } from "vitest";
import { itemEditLink } from "./item-edit-link.js";

it("runs Edit for a plain click and leaves new-tab gestures to the browser", () => {
  const host = document.createElement("div");
  const open = vi.fn();
  render(
    itemEditLink({ test: "edit", href: "/items/starter", disabled: false, content: "Edit", open }),
    host,
  );
  const link = host.querySelector<HTMLAnchorElement>("a[href]")!;
  expect(link.getAttribute("href")).toBe("/items/starter");
  expect(link.dispatchEvent(new MouseEvent("click", { cancelable: true }))).toBe(false);
  expect(open).toHaveBeenCalledExactlyOnceWith(link);
  for (const modifiers of [{ ctrlKey: true }, { metaKey: true }]) {
    let leftToBrowser = false;
    host.addEventListener(
      "click",
      (event) => {
        leftToBrowser = !event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    link.dispatchEvent(new MouseEvent("click", { ...modifiers, bubbles: true, cancelable: true }));
    expect(leftToBrowser).toBe(true);
  }
  expect(open).toHaveBeenCalledTimes(1);
});

it("blocks Edit while busy, including middle-click on a busy swatch", () => {
  const host = document.createElement("div");
  const open = vi.fn();
  render(
    itemEditLink({
      test: "edit",
      href: "/items/starter",
      disabled: true,
      content: "Edit",
      swatchLabel: "Edit colour",
      open,
    }),
    host,
  );
  const link = host.querySelector<HTMLAnchorElement>("a[href]")!;
  expect(link.getAttribute("aria-disabled")).toBe("true");
  expect(link.dispatchEvent(new MouseEvent("click", { cancelable: true }))).toBe(false);
  expect(link.dispatchEvent(new MouseEvent("auxclick", { button: 1, cancelable: true }))).toBe(
    false,
  );
  expect(open).not.toHaveBeenCalled();
});

it("keeps the card styling and targeting attributes on the link", () => {
  const host = document.createElement("div");
  render(
    itemEditLink({
      test: "edit",
      href: "/items/1",
      disabled: false,
      content: "Edit",
      className: "card",
      data: { shift: "one", kind: "over" },
      open: vi.fn(),
    }),
    host,
  );
  expect(host.querySelector('a.card[data-shift="one"][data-kind="over"]')).toBeTruthy();
});

it("writes `data-target` and `data-style`", () => {
  const host = document.createElement("div");
  render(
    itemEditLink({
      test: "edit",
      href: "/items/1",
      disabled: false,
      content: "Edit",
      data: { target: "station:bar", style: "set" },
      open: vi.fn(),
    }),
    host,
  );
  expect({ ...host.querySelector("a")!.dataset }).toMatchObject({
    target: "station:bar",
    style: "set",
  });
});

it("names and titles a plain icon link without swatch styling", () => {
  const host = document.createElement("div");
  render(
    itemEditLink({
      test: "edit",
      href: "/items/1",
      disabled: false,
      content: "Edit",
      label: "Edit lunch",
      title: "Lunch",
      open: vi.fn(),
    }),
    host,
  );
  const link = host.querySelector("a")!;
  expect(link.getAttribute("aria-label")).toBe("Edit lunch");
  expect(link.title).toBe("Lunch");
  expect(link.hasAttribute("part")).toBe(false);
});
