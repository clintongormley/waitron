import { render } from "lit";
import { afterEach, expect, it, vi } from "vitest";
import { DifferentPeopleAsk, type DifferentPeopleHost } from "./different-people-ask.js";

const containers: HTMLElement[] = [];
afterEach(() => {
  for (const container of containers.splice(0)) container.remove();
});

it("ties the question to the visit on screen when the bill's balance arrives", async () => {
  let visit = 1;
  const host: DifferentPeopleHost = {
    limit: () => "400.00",
    shownBill: () => "w1",
    partyBills: () => [],
    billBalance: () => Promise.resolve({ total: "500.00" }),
    rereadFailed: () => {},
    partyId: () => "p1",
    visit: () => visit,
  };
  const container = document.createElement("div");
  document.body.append(container);
  containers.push(container);
  const ask = new DifferentPeopleAsk(
    { requestUpdate: () => render(ask.render(false), container) } as never,
    host,
  );
  const proceed = vi.fn(async () => {});

  const asked = ask.ask(proceed);
  // The table changes visit in the turn just after the balance arrives.
  queueMicrotask(() => {
    visit = 2;
  });
  expect(await asked).toBe(true);

  const dialog = container.querySelector("[data-confirm-different-people]");
  expect(dialog).not.toBeNull();
  container.querySelector<HTMLElement>("[data-confirm]")!.click();
  await vi.waitFor(() =>
    expect(container.querySelector("[data-confirm-different-people]")).toBeNull(),
  );
  expect(proceed).not.toHaveBeenCalled();
});
