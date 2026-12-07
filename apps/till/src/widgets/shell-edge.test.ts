import { describe, expect, it } from "vitest";
import { markOrderEdge } from "./shell-edge.js";

/** A shell holding the Counter as its body, as the till draws it under an open drill. */
function shellOverCounter(): { shell: HTMLElement; drill: Element } {
  const shell = document.createElement("div");
  shell.append(document.createElement("till-counter-screen"));
  const drill = document.createElement("till-find-bill-screen");
  drill.slot = "drill";
  shell.append(drill);
  return { shell, drill };
}

describe("markOrderEdge", () => {
  it("marks the drill when its screen reaches the window's edges, over the Counter", () => {
    const { shell, drill } = shellOverCounter();
    markOrderEdge(shell, [drill], true);
    expect(shell.getAttribute("data-order-edge")).toBe("drill");
  });

  it("leaves the Counter's mark when the drill's screen keeps the page's padding", () => {
    const { shell, drill } = shellOverCounter();
    markOrderEdge(shell, [drill], false);
    expect(shell.getAttribute("data-order-edge")).toBe("counter");
    markOrderEdge(shell, [drill]);
    expect(shell.getAttribute("data-order-edge")).toBe("counter");
  });
});
