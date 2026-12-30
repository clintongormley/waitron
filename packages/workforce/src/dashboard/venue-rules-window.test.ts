import { expect, it, vi } from "vitest";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { showVenue } from "../../test/venue-rules.js";

it("explains which months change and sends zero minutes and fractional hours with the revision", async () => {
  const { el, type, save, request } = await showVenue();
  expect(el.shadowRoot?.textContent).toContain(
    "A new break also changes the hours already worked in months you have not closed.",
  );
  const saved = vi.fn();
  el.addEventListener("venue-rules-saved", saved);
  await type("minutes", "0");
  await type("hours", "6,25");
  el.shadowRoot!.querySelector("wt-switch")!.shadowRoot!.querySelector("input")!.click();
  await save();
  expect(request).toHaveBeenCalledWith("/management-api/rule-profiles/venue-rules", "PUT", {
    revision: 4,
    break: { minutes: 0, overMinutes: 375, counts: true },
  });
  expect(saved).toHaveBeenCalledOnce();
});

it.each(["minutes", "hours"] as const)(
  "marks missing %s instead of saving it as zero",
  async (field) => {
    const { type, number, save, request } = await showVenue();
    await type(field, "");
    await save();
    expect(number(field).error).toBe(EMPTY_REQUIRED);
    expect(request).not.toHaveBeenCalled();
  },
);

it("keeps the typed break when another manager has changed it", async () => {
  const { el, type, number, save, request } = await showVenue();
  request.mockRejectedValueOnce({ code: "rule_profile.changed" });
  await type("minutes", "30");
  await save();
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
    "Someone else changed these settings.",
  );
  expect(number("minutes").value).toBe("30");
  await save();
  expect(request).toHaveBeenCalledTimes(2);
});

it("reloads the venue revision and its figures after a refusal", async () => {
  const { el, type, number, save, request, button } = await showVenue();
  request.mockRejectedValueOnce(new Error()).mockResolvedValueOnce({
    venue: { revision: 7, break: { minutes: 25, overMinutes: 330, counts: true } },
  });
  await type("minutes", "30");
  await save();
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
    "Request unsuccessful, please try again.",
  );
  el.shadowRoot!.querySelector<HTMLElement>("[data-reload]")!.click();
  await expect.poll(() => number("minutes").value).toBe("25");
  expect(button.disabled).toBe(true);
  await type("hours", "7");
  await save();
  expect(request).toHaveBeenLastCalledWith("/management-api/rule-profiles/venue-rules", "PUT", {
    revision: 7,
    break: { minutes: 25, overMinutes: 420, counts: true },
  });
});
