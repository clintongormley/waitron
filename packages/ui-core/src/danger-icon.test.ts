import { render } from "lit";
import { afterEach, expect, it } from "vitest";
import { dangerIcon } from "./danger-icon.js";
import { DANGER_ICON_PATHS } from "./danger-icon-paths.js";

let host: HTMLElement | undefined;
afterEach(() => {
  host?.remove();
  host = undefined;
});

it.each(["warning", "no-wifi"] as const)(
  "draws the %s sign as a hidden stroked icon in the text colour",
  (name) => {
    host = document.createElement("div");
    document.body.append(host);
    render(dangerIcon(name), host);
    const icon = host.querySelector("svg[data-danger-icon]")!;
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(icon.getAttribute("stroke")).toBe("currentColor");
    expect(icon.getAttribute("viewBox")).toBe("0 0 24 24");
    expect(icon.querySelector("path")!.getAttribute("d")).toBe(DANGER_ICON_PATHS[name]);
    expect(host.textContent).toBe("");
  },
);

it("keeps the warning triangle's outline, stroke and dot", () => {
  expect(DANGER_ICON_PATHS.warning).toBe("M12 3 2 21h20L12 3ZM12 9v5m0 3h.01");
});
