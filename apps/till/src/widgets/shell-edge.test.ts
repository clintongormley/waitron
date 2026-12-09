import { describe, expect, it } from "vitest";
import { markCounterRise, markOrderEdge } from "./shell-edge.js";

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

describe("markCounterRise", () => {
  /** A shell over a Counter's live ticket, with no header and its drill hidden. */
  function risingShell() {
    const shell = document.createElement("div");
    shell.attachShadow({ mode: "open" }).innerHTML =
      '<div class="shell"><div class="region"><div class="drill" hidden></div></div></div>';
    const counter = document.createElement("till-counter-screen");
    counter.setAttribute("data-live-ticket", "");
    shell.append(counter);
    markOrderEdge(shell, []);
    return { shell, counter };
  }

  it("rises over the Counter's live ticket with no header or drill shown", () => {
    const { shell } = risingShell();
    markCounterRise(shell);
    expect(shell.hasAttribute("data-counter-rises")).toBe(true);
  });

  it.each([
    [
      "over the after-sale receipt or the queue",
      () => {
        const drawn = risingShell();
        drawn.counter.removeAttribute("data-live-ticket");
        return drawn;
      },
    ],
    [
      "under a header",
      () => {
        const drawn = risingShell();
        drawn.shell
          .shadowRoot!.querySelector(".shell")!
          .prepend(Object.assign(document.createElement("header"), { className: "head" }));
        return drawn;
      },
    ],
    [
      "under a drill",
      () => {
        const drawn = risingShell();
        drawn.shell.shadowRoot!.querySelector<HTMLElement>(".drill")!.hidden = false;
        return drawn;
      },
    ],
  ])("stays down %s", (_case, draw) => {
    const { shell } = draw();
    shell.setAttribute("data-counter-rises", "");
    markCounterRise(shell);
    expect(shell.hasAttribute("data-counter-rises")).toBe(false);
  });
});
