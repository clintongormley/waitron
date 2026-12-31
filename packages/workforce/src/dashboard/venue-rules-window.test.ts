import { userEvent } from "vitest/browser";
import { frames } from "@waitron/ui/src/test-helpers.js";
import { expect, it, vi } from "vitest";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { showVenue } from "../../test/venue-rules.js";

it("explains which months change and sends zero minutes and fractional hours with the revision", async () => {
  const { el, type, save, request } = await showVenue();
  expect(el.shadowRoot!.querySelector("wt-price-input")).toBeNull();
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
    "Not saved. Someone changed these settings while you were editing. Your changes are kept until you reload.",
  );
  expect(number("minutes").value).toBe("30");
  await save();
  expect(request).toHaveBeenCalledTimes(2);
});

it("reloads the venue revision and its figures after a refusal", async () => {
  const { el, type, number, save, request, button } = await showVenue();
  request
    .mockRejectedValueOnce({ code: "rule_profile.changed" })
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({
      venue: { revision: 7, break: { minutes: 25, overMinutes: 330, counts: true } },
    });
  await type("minutes", "30");
  await save();
  const root = el.shadowRoot!;
  const reload = root.querySelector<HTMLElement>("[data-reload]")!;
  reload.click();
  await el.updateComplete;
  expect(button.loading).toBe(false);
  await expect.poll(() => root.querySelector(".first-read-notice")).toBeTruthy();
  expect(root.querySelector(".first-read-notice")!.textContent).toContain(
    "These settings could not be loaded.",
  );
  expect(root.querySelector("wt-form-actions")!.error).toContain("until you reload");
  expect(number("minutes").value).toBe("30");
  reload.click();
  await expect.poll(() => number("minutes").value).toBe("25");
  expect(root.querySelector(".first-read-notice")).toBeNull();
  expect(root.querySelector("wt-modal")!.shadowRoot!.activeElement?.localName).toBe("h2");
  expect(button.disabled).toBe(true);
  await type("hours", "7");
  await save();
  expect(request).toHaveBeenLastCalledWith("/management-api/rule-profiles/venue-rules", "PUT", {
    revision: 7,
    break: { minutes: 25, overMinutes: 420, counts: true },
  });
});

it("offers no reload on a network failure and clears that refusal on editing", async () => {
  const { el, type, save, request } = await showVenue();
  request.mockRejectedValueOnce(new Error());
  await type("minutes", "30");
  await save();
  const root = el.shadowRoot!;
  expect(root.querySelector("wt-form-actions")!.error).toBe(
    "Request unsuccessful, please try again.",
  );
  expect(root.querySelector("[data-reload]")).toBeNull();
  await type("minutes", "25");
  expect(root.querySelector("wt-form-actions")!.error).toBe("");
});

it("checks a wrong value on leaving but waits for Save before marking a blank", async () => {
  const { el, type, number, button, save } = await showVenue();
  const leave = async (value: string) => {
    await type("minutes", value);
    number("minutes").dispatchEvent(new FocusEvent("focusout"));
    await el.updateComplete;
  };
  await leave("121");
  expect(number("minutes").error).toContain("120");
  expect(button.disabled).toBe(true);
  await leave("");
  expect(number("minutes").error).toBe("");
  expect(button.disabled).toBe(false);
  await save();
  expect(number("minutes").error).toBe(EMPTY_REQUIRED);
  expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
});

it("shows a minute threshold to two decimal places and keeps it through a later edit", async () => {
  const { type, number, save, request } = await showVenue();
  await type("hours", "6.33");
  await save();
  expect(number("hours").value).toBe("6.33");
  await type("minutes", "10");
  await save();
  expect(request).toHaveBeenLastCalledWith("/management-api/rule-profiles/venue-rules", "PUT", {
    revision: 5,
    break: { minutes: 10, overMinutes: 380, counts: false },
  });
});

it.each(["save", "reload"])("retains keyboard focus after a failed %s", async (action) => {
  const { el, type, save, request } = await showVenue();
  await type("minutes", "30");
  if (action === "reload") {
    request.mockRejectedValueOnce({ code: "rule_profile.changed" });
    await save();
    await type("minutes", "25");
  }
  const root = el.shadowRoot!;
  const control = root.querySelector("[data-" + action + "]")!;
  const button = control.shadowRoot!.querySelector("button")!;
  button.focus();
  expect(root.activeElement).toBe(control);
  let fail!: () => void;
  request.mockReturnValueOnce(
    new Promise((_, reject) => {
      fail = () => reject(new Error());
    }),
  );
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => button.getAttribute("aria-busy")).toBe("true");
  await frames(2);
  expect(button.matches(":focus")).toBe(true);
  fail();
  await expect.poll(() => button.getAttribute("aria-busy")).not.toBe("true");
  expect(root.activeElement).toBe(control);
});

it("requires the venue percentage and sends hundredths of a percent, including zero", async () => {
  const { el, save, request, button } = await showVenue("light", undefined, 3223);
  const rate = el.shadowRoot!.querySelector("wt-price-input");
  expect(rate?.value).toBe("32.23");
  expect(el.shadowRoot!.textContent).toContain(
    "A new percentage also changes the cost of past weeks.",
  );
  const type = async (value: string) => {
    const input = rate!.shadowRoot!.querySelector("input")!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    await el.updateComplete;
  };
  await type("");
  await save();
  expect(rate!.error).toBe(EMPTY_REQUIRED);
  expect(request).not.toHaveBeenCalled();
  await type("100.01");
  rate!.dispatchEvent(new FocusEvent("focusout"));
  await el.updateComplete;
  expect(button.disabled).toBe(true);
  expect(rate!.error).toContain("100");
  await type("0");
  await save();
  expect(request).toHaveBeenLastCalledWith("/management-api/rule-profiles/venue-rules", "PUT", {
    revision: 4,
    break: el.venue.break,
    socialSecurityBasisPoints: 0,
  });
  await type("029,85");
  await save();
  expect(request).toHaveBeenLastCalledWith("/management-api/rule-profiles/venue-rules", "PUT", {
    revision: 5,
    break: el.venue.break,
    socialSecurityBasisPoints: 2985,
  });
});
it("keeps the country percentage when only the break changes", async () => {
  const { el, type, save, request } = await showVenue("light", undefined, 3223);
  await type("minutes", "11");
  await save();
  expect(request).toHaveBeenCalledWith(expect.anything(), "PUT", {
    revision: 4,
    break: { ...el.venue.break, minutes: 11 },
  });
  expect(el.shadowRoot!.querySelector("wt-price-input")?.value).toBe("32.23");
});
