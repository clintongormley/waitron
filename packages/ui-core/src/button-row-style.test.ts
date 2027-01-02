import { expect, it } from "vitest";
import { BUTTON_ROW_STYLE } from "./button-row-style.js";

it("keeps a single action at the start and the last of a group at the end, even after wrapping", () => {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${BUTTON_ROW_STYLE}</style>
    <div class="button-row" style="width: 300px; --wt-space-2: 8px"><button>Back</button></div>`;
  document.body.append(host);
  try {
    const row = root.querySelector("div")!;
    const bounds = () => row.getBoundingClientRect();
    const back = row.querySelector("button")!;
    expect(back.getBoundingClientRect().left).toBe(bounds().left);
    const save = document.createElement("button");
    save.textContent = "Save changes";
    row.append(save);
    expect(save.getBoundingClientRect().right).toBe(bounds().right);
    const remove = document.createElement("button");
    remove.textContent = "Delete";
    row.insertBefore(remove, save);
    expect(remove.getBoundingClientRect().left).toBe(back.getBoundingClientRect().right + 8);
    expect(save.getBoundingClientRect().right).toBe(bounds().right);
    row.style.width = "150px";
    expect(save.getBoundingClientRect().top).toBeGreaterThan(back.getBoundingClientRect().top);
    expect(save.getBoundingClientRect().right).toBe(bounds().right);
    expect(row.scrollWidth).toBe(row.clientWidth);
  } finally {
    host.remove();
  }
});

it("groups actions beside the heading and fills the line below it when they wrap", () => {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${BUTTON_ROW_STYLE}</style>
    <div class="with-button-row" style="width: 600px; --wt-space-2: 8px; --wt-space-3: 12px">
      <span style="width: 200px">Heading</span>
      <div class="button-row"><button>Dismiss</button><button>Check</button></div>
    </div>`;
  document.body.append(host);
  try {
    const card = root.querySelector("div")!;
    const first = () => root.querySelector("button")!.getBoundingClientRect();
    const last = () => root.querySelector("button:last-child")!.getBoundingClientRect();
    expect(last().left - first().right).toBeCloseTo(8, 0);
    expect(last().right).toBe(card.getBoundingClientRect().right);
    card.style.width = "250px";
    expect(first().left).toBe(card.getBoundingClientRect().left);
    expect(last().right).toBe(card.getBoundingClientRect().right);
  } finally {
    host.remove();
  }
});
