import { html, render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { togglePill, togglePillStyles, type TogglePillOptions } from "./toggle-pill.js";
import { applyTokens } from "./tokens/index.js";

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

function mountPills(pills: TogglePillOptions[], theme?: "light" | "dark", width = 600) {
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  hosts.push(host);
  applyTokens(host);
  if (theme) host.setAttribute("data-theme", theme);
  const root = host.attachShadow({ mode: "open" });
  root.adoptedStyleSheets = [togglePillStyles.styleSheet!];
  const draw = (next: TogglePillOptions[]) =>
    render(
      html`<div class="toggle-pills" role="group" aria-label="Allergens">
        ${next.map((pill) => togglePill(pill))}
      </div>`,
      root,
    );
  draw(pills);
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("button")];
  return { host, root, buttons, draw };
}

/** Resolves a colour expression the way the pill's own styles do, inside the same root. */
function resolved(root: ShadowRoot, property: "color" | "backgroundColor", value: string) {
  const probe = document.createElement("span");
  probe.style[property] = value;
  root.append(probe);
  const out = getComputedStyle(probe)[property];
  probe.remove();
  return out;
}

const pill = (over: Partial<TogglePillOptions> = {}): TogglePillOptions => ({
  label: "Milk",
  pressed: false,
  onClick: () => {},
  ...over,
});

it("draws a native toggle button with its icon and name, and a tick only when on", () => {
  const { buttons } = mountPills([
    pill({ icon: "allergen-milk" }),
    pill({ label: "Eggs", pressed: true, icon: "allergen-eggs" }),
    pill({ label: "Nuts", pressed: true, icon: "allergen-nuts", tickAtEnd: true }),
  ]);
  const [off, on, endTick] = buttons;
  expect(off!.type).toBe("button");
  expect(off!.getAttribute("aria-pressed")).toBe("false");
  expect(on!.getAttribute("aria-pressed")).toBe("true");
  expect(off!.querySelector(".toggle-pill-tick")).toBeNull();
  expect(
    [...on!.querySelectorAll(".toggle-pill-tick, wt-icon")].map(
      (i) => i.getAttribute("name") ?? i.getAttribute("class"),
    ),
  ).toEqual(["toggle-pill-tick", "allergen-eggs"]);
  expect(on!.querySelector(".toggle-pill-tick")!.getAttribute("aria-hidden")).toBe("true");
  expect(on!.textContent!.trim()).toBe("Eggs");
  expect(endTick!.lastElementChild?.classList.contains("toggle-pill-tick")).toBe(true);
});

it.each(["light", "dark"] as const)(
  "draws the tick about as heavy as bold words, in the word colour, on on and derived pills (%s)",
  (theme) => {
    const { buttons } = mountPills(
      [
        pill({ label: "Eggs", pressed: true, icon: "allergen-eggs" }),
        pill({ label: "Vegetarian", pressed: true, derived: true, hint: "· from Vegan" }),
      ],
      theme,
    );
    for (const button of buttons) {
      const tick = button.querySelector<SVGSVGElement>("svg.toggle-pill-tick");
      expect(tick, button.textContent!).not.toBeNull();
      expect(tick!.getAttribute("aria-hidden")).toBe("true");
      expect(button.firstElementChild).toBe(tick);
      const box = tick!.getBoundingClientRect();
      expect(box.width).toBeGreaterThanOrEqual(14);
      expect(box.width).toBeLessThanOrEqual(16);
      expect(box.height).toBeGreaterThanOrEqual(14);
      const line = getComputedStyle(tick!.querySelector("path")!);
      expect(Number.parseFloat(line.strokeWidth)).toBeGreaterThanOrEqual(2);
      expect(Number.parseFloat(line.strokeWidth)).toBeLessThanOrEqual(2.5);
      expect(line.fill).toBe("none");
      expect(line.stroke).toBe(getComputedStyle(button).color);
    }
  },
);

it("names a derived pick with its hint, muted beside the name", async () => {
  const { root, buttons } = mountPills([
    pill({ label: "Vegetarian", pressed: true, derived: true, hint: "· from Vegan" }),
  ]);
  const button = buttons[0]!;
  await expect.element(page.elementLocator(button)).toHaveAccessibleName("Vegetarian · from Vegan");
  const hint = button.querySelector<HTMLElement>(".toggle-pill-hint")!;
  expect(hint.textContent!.trim()).toBe("· from Vegan");
  expect(getComputedStyle(hint).color).toBe(resolved(root, "color", "var(--wt-color-text-muted)"));
});

it("hands clicks to onClick and carries the caller's name, data and error link", () => {
  const onClick = vi.fn();
  const { buttons } = mountPills([
    pill({
      onClick,
      name: "allergens",
      data: { choice: "allergen-milk", test: "milk" },
      errorId: "allergens-error",
    }),
    pill({ label: "Eggs" }),
  ]);
  const [milk, eggs] = buttons;
  milk!.click();
  expect(onClick).toHaveBeenCalledOnce();
  expect(milk!.name).toBe("allergens");
  expect(milk!.dataset.choice).toBe("allergen-milk");
  expect(milk!.dataset.test).toBe("milk");
  expect(milk!.getAttribute("aria-invalid")).toBe("true");
  expect(milk!.getAttribute("aria-describedby")).toBe("allergens-error");
  expect(eggs!.hasAttribute("name")).toBe(false);
  expect(eggs!.hasAttribute("aria-invalid")).toBe(false);
  expect(eggs!.hasAttribute("aria-describedby")).toBe(false);
});

it.each(["light", "dark"] as const)(
  "paints off, on, derived and dashed pills from the tokens in the %s theme",
  (theme) => {
    const { root, buttons } = mountPills(
      [
        pill(),
        pill({ label: "Eggs", pressed: true }),
        pill({ label: "No meat", pressed: true, derived: true }),
        pill({ label: "Contains none of the 14", dashed: true }),
      ],
      theme,
    );
    const [off, on, derived, dashed] = buttons.map((b) => getComputedStyle(b));
    const text = resolved(root, "color", "var(--wt-color-text)");
    const surface = resolved(root, "backgroundColor", "var(--wt-color-surface)");
    const border = resolved(root, "color", "var(--wt-color-border)");
    const pale = resolved(root, "backgroundColor", "var(--wt-color-pill-derived)");
    const radius = getComputedStyle(root.host).getPropertyValue("--wt-radius-full").trim();
    const bold = getComputedStyle(root.host).getPropertyValue("--wt-font-weight-bold").trim();

    expect(off!.backgroundColor).toBe(surface);
    expect(off!.color).toBe(text);
    expect(off!.borderTopColor).toBe(border);
    expect(off!.borderTopWidth).toBe("1px");
    expect(off!.borderTopStyle).toBe("solid");
    expect(off!.borderTopLeftRadius).toBe(radius);
    expect(off!.fontWeight).not.toBe(bold);

    expect(on!.backgroundColor).toBe(text);
    expect(on!.borderTopColor).toBe(text);
    expect(on!.color).toBe(resolved(root, "color", "var(--wt-color-surface)"));
    expect(on!.fontWeight).toBe(bold);

    expect(derived!.backgroundColor).toBe(pale);
    expect(derived!.backgroundColor).not.toBe(surface);
    expect(derived!.borderTopColor).toBe("rgba(0, 0, 0, 0)");
    expect(derived!.color).toBe(text);

    expect(dashed!.borderTopStyle).toBe("dashed");
  },
);

it.each(["light", "dark"] as const)(
  "draws every icon in its pill's word colour in the %s theme",
  async (theme) => {
    const { buttons } = mountPills(
      [
        pill({ icon: "home" }),
        pill({ label: "Eggs", pressed: true, icon: "pencil" }),
        pill({ label: "No meat", pressed: true, derived: true, icon: "card" }),
      ],
      theme,
    );
    const [, on] = buttons;
    expect(getComputedStyle(on!).color).not.toBe(getComputedStyle(on!).backgroundColor);
    for (const button of buttons) {
      const icons = [...button.querySelectorAll("wt-icon")];
      expect(icons.length, button.textContent!).toBeGreaterThan(0);
      for (const icon of icons) {
        await icon.updateComplete;
        const fill = getComputedStyle(icon.shadowRoot!.querySelector("path")!).fill;
        const name = `${button.textContent!.trim()} ${icon.getAttribute("name")}`;
        expect(fill, name).toBe(getComputedStyle(button).color);
        expect(fill, name).not.toBe(getComputedStyle(button).backgroundColor);
      }
    }
  },
);

it("dims a disabled pick but keeps a disabled derived pick readable", () => {
  const { host, buttons } = mountPills([
    pill({ disabled: true }),
    pill({ label: "No fish", pressed: true, derived: true, disabled: true }),
    pill({ label: "Barley", derived: true, disabled: true }),
  ]);
  host.style.setProperty("--wt-opacity-disabled", "0.23");
  const [dimmed, derived, derivedOff] = buttons;
  expect(dimmed!.disabled).toBe(true);
  expect(getComputedStyle(dimmed!).opacity).toBe("0.23");
  expect(getComputedStyle(dimmed!).cursor).toBe("default");
  expect(derived!.disabled).toBe(true);
  expect(getComputedStyle(derived!).opacity).toBe("1");
  expect(getComputedStyle(derivedOff!).opacity).toBe("1");
});

it("wraps pills a small space apart, each at least a tap target, without overflowing", () => {
  const labels = ["Cereals containing gluten", "Crustaceans", "Eggs", "Fish", "Peanuts", "Milk"];
  const { host, root, buttons } = mountPills(
    labels.map((label, i) => pill({ label, pressed: i === 2 })),
    undefined,
    320,
  );
  const group = root.querySelector<HTMLElement>(".toggle-pills")!;
  const space = parseFloat(getComputedStyle(host).getPropertyValue("--wt-space-2"));
  expect(getComputedStyle(group).columnGap).toBe(`${space}px`);
  expect(getComputedStyle(group).rowGap).toBe(`${space}px`);
  const boxes = buttons.map((b) => b.getBoundingClientRect());
  expect(new Set(boxes.map((r) => Math.round(r.top))).size).toBeGreaterThan(1);
  const tap = parseFloat(getComputedStyle(host).getPropertyValue("--wt-tap-min"));
  for (const [i, r] of boxes.entries()) {
    expect(r.height).toBeGreaterThanOrEqual(tap);
    expect(r.right).toBeLessThanOrEqual(group.getBoundingClientRect().right + 0.5);
    expect(buttons[i]!.scrollWidth).toBeLessThanOrEqual(buttons[i]!.clientWidth + 1);
  }
});

it("rings a keyboard-focused pill with the focus tokens", async () => {
  const { buttons } = mountPills([pill()]);
  await userEvent.tab();
  expect(buttons[0]!.matches(":focus-visible")).toBe(true);
  const style = getComputedStyle(buttons[0]!);
  expect(style.outlineStyle).toBe("solid");
  expect(parseFloat(style.outlineWidth)).toBeGreaterThan(0);
});

it("updates a pill in place when it is drawn again", () => {
  const { root, buttons, draw } = mountPills([pill({ data: { test: "milk" } })]);
  draw([pill({ pressed: true, data: { test: "milk" } })]);
  const again = root.querySelector<HTMLButtonElement>("button")!;
  expect(again).toBe(buttons[0]);
  expect(again.getAttribute("aria-pressed")).toBe("true");
  expect(again.dataset.test).toBe("milk");
  expect(again.querySelector(".toggle-pill-tick")).not.toBeNull();
});
