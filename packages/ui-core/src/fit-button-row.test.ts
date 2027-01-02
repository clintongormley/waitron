import { html, render } from "lit";
import { expect, it, onTestFinished, vi } from "vitest";
import { buttonRowStyles, fitButtonRow } from "./button-row-style.js";

function mount(content: ReturnType<typeof html>) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = host.attachShadow({ mode: "open" });
  onTestFinished(() => {
    render(null, root);
    host.remove();
  });
  render(
    html`<style>
        ${buttonRowStyles.cssText}</style
      >${content}`,
    root,
  );
  return root.querySelector("div")!;
}

it("groups answers at the right from 600px and splits a pair below that row width", async () => {
  const row = mount(
    html`<div class="button-row" style="width: 600px; --wt-space-2: 8px" ${fitButtonRow()}>
      <button>Decline</button><button>Approve</button>
    </div>`,
  );
  const first = () => row.firstElementChild!.getBoundingClientRect();
  const last = () => row.lastElementChild!.getBoundingClientRect();
  await vi.waitFor(() => expect(last().left - first().right).toBe(8));
  expect(last().right).toBe(row.getBoundingClientRect().right);
  row.style.width = "599px";
  await vi.waitFor(() => expect(first().left).toBe(row.getBoundingClientRect().left));
  expect(last().right).toBe(row.getBoundingClientRect().right);
});

it("remeasures tools after a label or loading state changes, leaving a plain link at its own width", async () => {
  const row = mount(
    html`<div class="button-row tools" style="width: 220px; --wt-space-2: 8px" ${fitButtonRow()}>
      <button style="min-width:60px">Restart</button
      ><a class="button" style="font:16px monospace" href="/check">Check the backup</a>
      <a href="/servers">Hand over to the spare box</a>
    </div>`,
  );
  const button = row.querySelector("button")!;
  const link = row.querySelector("a")!;
  await vi.waitFor(() => expect(button.offsetWidth).toBe(220));
  expect(link.offsetWidth).toBe(220);
  expect(row.lastElementChild!.getBoundingClientRect().width).toBeLessThan(220);
  link.firstChild!.textContent = "Check";
  await vi.waitFor(() =>
    expect(link.getBoundingClientRect().left - button.getBoundingClientRect().right).toBe(8),
  );
  const style = row.parentNode!.appendChild(document.createElement("style"));
  style.textContent = "button[loading] { padding-inline: 90px }";
  button.setAttribute("loading", "");
  await vi.waitFor(() => expect(button.offsetWidth).toBe(220));
  button.removeAttribute("loading");
  await vi.waitFor(() => expect(button.offsetWidth).toBeLessThan(220));
});

it("keeps the way out and a secondary delete together while the main answer takes the far edge", async () => {
  const row = mount(
    html`<div class="button-row" style="width: 650px; --wt-space-2: 8px" ${fitButtonRow()}>
      <button data-exit>Back</button><button variant="danger">Delete</button><button>Save</button>
    </div>`,
  );
  const first = row.firstElementChild!;
  await vi.waitFor(() => expect(row.hasAttribute("data-grouped")).toBe(true));
  expect(first.getBoundingClientRect().left).toBe(row.getBoundingClientRect().left);
  expect(
    first.nextElementSibling!.getBoundingClientRect().left - first.getBoundingClientRect().right,
  ).toBe(8);
  expect(row.lastElementChild!.getBoundingClientRect().right).toBe(
    row.getBoundingClientRect().right,
  );
});

it("keeps three answers together at the right on a phone when they fit", async () => {
  const row = mount(
    html`<div class="button-row" style="width: 390px; --wt-space-2: 8px" ${fitButtonRow()}>
      <button>Decline</button><button>Change</button><button>Approve</button>
    </div>`,
  );
  const first = row.firstElementChild!;
  await vi.waitFor(() =>
    expect(first.getBoundingClientRect().left).toBeGreaterThan(row.getBoundingClientRect().left),
  );
  expect(row.lastElementChild!.getBoundingClientRect().right).toBe(
    row.getBoundingClientRect().right,
  );
});

it("stacks buttons with help at full width and groups them again when space returns", async () => {
  const listen = vi.fn();
  window.addEventListener("error", listen);
  onTestFinished(() => window.removeEventListener("error", listen));
  const row = mount(
    html`<div class="button-row tools" style="width: 180px; --wt-space-2: 8px" ${fitButtonRow()}>
      <span style="display:flex"
        ><button>Check with this device</button><span hidden>Help</span></span
      >
      <button>Confirm the time</button>
    </div>`,
  );
  const first = row.querySelector("button")!;
  const last = row.lastElementChild!;
  await vi.waitFor(() => expect(first.offsetWidth).toBe(180));
  expect(last.getBoundingClientRect().width).toBe(180);
  row.style.width = "480px";
  await vi.waitFor(() =>
    expect(last.getBoundingClientRect().left - first.getBoundingClientRect().right).toBe(8),
  );
  expect(listen).not.toHaveBeenCalled();
});
