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
