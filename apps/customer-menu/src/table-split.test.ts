import { expect, it, onTestFinished, vi } from "vitest";
import { page } from "vitest/browser";
import { button, enterSplit, field, four, none, openSplit, three } from "../test/split-bill.js";

const line = (text: string) => page.getByRole("alert").getByText(text);
const heading = (name: string) => page.getByRole("heading", { name, exact: true });
const pressed = (name: string) => button(name).query()?.getAttribute("aria-pressed") === "true";
const chosen = () => ["No", "5%", "10%", "Other"].filter(pressed);
const email = field("Email, for your receipt");
const onSmallPhone = async (...bill: Parameters<typeof enterSplit>) => {
  const size = [innerWidth, innerHeight] as const;
  await page.viewport(320, 568);
  onTestFinished(() => page.viewport(...size));
  const { customer } = await enterSplit(...bill);
  customer.standalone = true;
  return (part: string) => customer.shadowRoot!.querySelector<HTMLElement>(part)!;
};

it.each([
  [{ guests: 4 }, 4],
  [{ guests: null }, 2],
  [{ guests: 1 }, 2],
  [{ guests: 5, movedAlone: true }, 2],
])("starts the set-up of %j at %i people, never below 2", async (table, people) => {
  const split = await enterSplit({}, table);
  expect(split.people()).toBe(people);
  for (let i = 0; i < 4; i++) await split.step(-1);
  expect(split.people()).toBe(2);
  expect(split.sent).toEqual([]);
});

it("offers no split of less than two cents, and at most one person a cent", async () => {
  const split = await openSplit({ owed: "0.01" });
  await expect.element(button("Another amount")).toBeVisible();
  expect(button("Split equally").query()).toBeNull();
  await split.poll({ owed: "0.03" });
  await button("Split equally").click();
  expect(split.people()).toBe(3);
  await split.step(1);
  expect(split.people()).toBe(3);
  await button("Continue").click();
  await expect.element(button("Try again")).toBeVisible();
  await split.poll({ owed: "0.01" });
  await expect.element(button("Another amount")).toBeVisible();
  expect(page.getByRole("alert").query()).toBeNull();
});

it("works out what each pays, then opens the box's split at one person", async () => {
  const split = await enterSplit({ owed: "100.00" }, { guests: 3 });
  expect(button("10%").query()).toBeNull();
  await button("Tip for the whole table?").click();
  expect(split.customer.shadowRoot!.querySelector(".order-bar .tips")).toBeTruthy();
  await button("10%").click();
  expect(split.sums()).toEqual(["Each share €33.34", "Tip each €3.33", "Each pays €36.67"]);
  split.box.answer = split.reply({ split: four, owed: "120.00" });
  await button("Continue").click();
  await expect.element(page.getByText("4 left to pay · €120.00")).toBeVisible();
  const set = { kind: "start", people: 3, tip: { percent: 10 } };
  const body = { submissionId: expect.any(String), billId: "b2", set };
  expect(split.sent).toEqual([{ url: "/_order/api/split", body }]);
  expect(split.people()).toBe(1);
  await button("Change tip").click();
  expect(split.sums()).toEqual(["Your share €30.01"]);
  await expect.element(field("Pay")).toHaveValue("33.08");
  await expect.element(field("Tip included")).toHaveValue("3.07");
  expect(page.getByRole("alert").query()).toBeNull();
});

it("shares a typed tip for the whole table, and asks for one left empty", async () => {
  const split = await enterSplit({ owed: "100.00" }, { guests: 3 });
  await button("Tip for the whole table?").click();
  await button("Other").click();
  expect(split.sums()).toEqual(["Each share €33.34", "Tip each –", "Each pays –"]);
  await button("Continue").click();
  await expect.element(page.getByText("Amount is required.")).toBeVisible();
  await expect.poll(() => field("Tip").element().matches(":focus")).toBe(true);
  await expect.element(button("Continue")).toBeDisabled();
  expect(split.sent).toEqual([]);
  await field("Tip").fill("10");
  expect(split.sums()).toEqual(["Each share €33.34", "Tip each €3.34", "Each pays €36.68"]);
  split.box.answer = split.reply({ split: three });
  await button("Continue").click();
  await expect.element(button("Change split")).toBeVisible();
  expect(split.sent[0]!.body.set).toEqual({ kind: "start", people: 3, tip: { amount: "10.00" } });
});

it("shows a guest's part of the table's tip without asking, and pays the box's sums for two people", async () => {
  const split = await enterSplit({ split: four });
  expect(split.sums()).toEqual(["Your share €30.01", "Tip €3.07"]);
  await split.step(1);
  expect(split.sums()).toEqual(["Your shares €60.01", "Tip €6.12"]);
  await expect.element(button("Pay €66.13")).toBeVisible();
  expect(heading("Leave a tip?").query()).toBeNull();
  expect(field("Pay").query()).toBeNull();
  await button("Change tip").click();
  await expect.poll(() => field("Tip included").element().matches(":focus")).toBe(true);
  expect(split.sums()).toEqual(["Your shares €60.01"]);
  await split.step(-1);
  await field("Pay").fill("50");
  await split.step(1);
  expect(split.sums()).toEqual(["Your shares €60.01"]);
  await expect.element(field("Pay")).toHaveValue("66.13");
  await expect.element(field("Tip included")).toHaveValue("6.12");
  await button("Pay €66.13").click();
  await expect.poll(() => split.sent).toHaveLength(1);
  expect(split.sent[0]).toMatchObject({
    url: "/_order/api/payments",
    body: {
      table: {
        billId: "b2",
        what: { kind: "share", people: 2 },
        toBill: "60.01",
        tip: "6.12",
        receipt: { kind: "none" },
      },
    },
  });
});

it.each([
  [null, "", "30.00", { toBill: "30.00", tip: "0.00" }],
  ["No", "", "30.00", { toBill: "30.00", tip: "0.00" }],
  ["10%", "", "33.00", { toBill: "30.00", tip: "3.00" }],
  ["Other", "then Pay 20", "20.00", { toBill: "20.00", tip: "0.00" }],
  ["10%", "then two people", "66.00", { toBill: "60.00", tip: "6.00" }],
])("asks each guest when the table chose no tip: %s %s", async (pill, then, pay, sent) => {
  const split = await enterSplit({ owed: "90.00", split: none });
  expect(button("10%").query()).toBeNull();
  if (pill) {
    await button("Leave a tip?").click();
    await expect.element(heading("Leave a tip?")).toBeVisible();
    await expect.poll(() => button("No").element().matches(":focus")).toBe(true);
    expect(split.customer.shadowRoot!.querySelector(".order-bar .tips")).toBeTruthy();
  }
  expect(chosen()).toEqual([]);
  if (pill) await button(pill).click();
  expect(chosen()).toEqual(pill ? [pill] : []);
  expect(split.sums()).toEqual(["Your share €30.00"]);
  if (then) await (then === "then Pay 20" ? field("Pay").fill("20") : split.step(1));
  await button(`Pay €${pay}`).click();
  await expect.poll(() => split.sent[0]?.body.table).toMatchObject(sent);
});

it("opens Pay and an empty Tip included for a guest who chooses Other", async () => {
  const split = await enterSplit({ owed: "90.00", split: none });
  await button("Leave a tip?").click();
  await button("Other").click();
  await expect.poll(() => field("Tip included").element().matches(":focus")).toBe(true);
  await expect.element(field("Tip included")).toHaveValue("");
  await expect.element(field("Pay")).toHaveValue("30.00");
  await field("Pay").fill("50");
  await expect.element(field("Tip included")).toHaveValue("20.00");
  await split.step(1);
  await expect.element(field("Tip included")).toHaveValue("");
  await expect.element(field("Pay")).toHaveValue("60.00");
  await field("Tip included").fill("0");
  await button("Change split").click();
  await button("Tip for the whole table?").click();
  await button("10%").click();
  split.box.answer = split.reply({ split: three });
  await button("Save").click();
  await expect.element(field("Tip included")).toHaveValue("");
  await expect.element(field("Pay")).toHaveValue("30.00");
});

it("brings the empty box of Other above the Pay bar on a small phone", async () => {
  const find = await onSmallPhone({ owed: "90.00", split: none });
  await button("Leave a tip?").click();
  await button("Other").click();
  await expect.poll(() => field("Tip included").element().matches(":focus")).toBe(true);
  const at = (part: string) => find(part).getBoundingClientRect();
  expect(find(".order-bar").contains(find("[data-tip]"))).toBe(true);
  await expect
    .poll(() => at("[data-tip]").bottom - at(".order-bar wt-button[variant=primary]").top)
    .toBeLessThanOrEqual(0);
});

it("keeps Pay above the keyboard while the last guest types their email", async () => {
  const find = await onSmallPhone({ owed: "30.00", split: { ...three, left: 1 } });
  await email.fill("a@example.org");
  const viewport = window.visualViewport!;
  vi.spyOn(viewport, "height", "get").mockReturnValue(340);
  viewport.dispatchEvent(new Event("resize"));
  const inset = () => find("article").style.getPropertyValue("--wt-keyboard-inset");
  await expect.poll(inset).toBe("228px");
  const pay = button("Pay €33.00").element();
  await expect.poll(() => pay.getBoundingClientRect().bottom).toBeLessThanOrEqual(340);
});

it.each([
  ["Leave a tip?", none, { split: three }, button("Change tip"), true],
  ["5%", none, { split: three }, button("Change tip"), true],
  ["Change split", none, { split: three }, button("Change tip"), false],
  ["5%", null, { split: three }, button("Change tip"), false],
  ["Change tip", three, { split: none }, button("Leave a tip?"), true],
  ["Other", null, { split: null, tips: null }, button("Continue"), true],
  ["5%", none, { tips: null }, field("Pay"), true],
  ["5%", none, {}, button("5%"), true],
])("moves only a focus the tip's redraw lost: %s (row %$)", async (on, before, next, to, has) => {
  const split = await enterSplit({ owed: "90.00", split: before });
  await expect.poll(() => heading("Split equally").element().matches(":focus")).toBe(true);
  if (on === "Other" || on === "5%")
    await button(before ? "Leave a tip?" : "Tip for the whole table?").click();
  await (on === "Other" ? button(on).click() : (button(on).element() as HTMLElement).focus());
  await split.poll(next);
  for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  expect(to.element().matches(":focus")).toBe(has);
});

it.each([
  ["No", "Pay €30.00", "Pay €45.00"],
  ["10%", "Pay €33.00", "Pay €49.50"],
])("keeps the guest's own answer when the table chooses a tip (%s)", async (pill, pay, more) => {
  const split = await enterSplit({ owed: "90.00", split: none });
  await button("Leave a tip?").click();
  await button(pill).click();
  await split.poll({ split: { ...three, tips: ["1.50", "1.50", "1.50"], tip: { percent: 5 } } });
  await expect.element(button(pay)).toBeVisible();
  expect(page.getByRole("alert").query()).toBeNull();
  await button("Change split").click();
  await button("Save").click();
  await expect.element(button(pill)).toHaveAttribute("aria-pressed", "true");
  await button("Change split").click();
  await button("10%").click();
  split.box.answer = split.reply({ split: three });
  await button("Save").click();
  await expect.element(button(pay)).toBeVisible();
  await expect.element(button(pill)).toHaveAttribute("aria-pressed", "true");
  await split.poll({ split: { ...three, left: 2, shares: ["45.00", "45.00"] } });
  await expect.element(line("The amount due has changed.")).toBeVisible();
  await expect.element(button(more)).toBeVisible();
  await button("Back to Pay").click();
  await button("Split equally").click();
  expect(split.sums()).toEqual(["Your share €45.00", "Tip €3.00"]);
});

it.each(["0", "", "abc"])("takes '%s' for the tip as No only if 0 or empty", async (typed) => {
  const no = typed === "abc" ? [] : ["No"];
  const split = await enterSplit({ owed: "90.00", split: three });
  await button("Change tip").click();
  await field("Tip included").fill(typed);
  await button("Change split").click();
  await split.step(1);
  split.box.answer = split.reply({ split: three });
  await button("Save").click();
  await expect.element(button(no.length ? "Pay €30.00" : "Pay €33.00")).toBeVisible();
  expect(chosen()).toEqual(no);
  await split.poll({ split: null });
  await button("Split equally").click();
  await split.poll({ split: none });
  await split.poll({ split: three });
  await expect.element(line("The amount due has changed.")).toBeVisible();
  expect(split.sums()).toEqual(["Your share €30.00", "Tip €3.00"]);
  expect(heading("Leave a tip?").query()).toBeNull();
});

it.each([
  ["Pay", "50", "Tip included", "20.00", { toBill: "30.00", tip: "20.00" }],
  ["Pay", "20", "Tip included", "0.00", { toBill: "20.00", tip: "0.00" }],
  ["Tip included", "5", "Pay", "35.00", { toBill: "30.00", tip: "5.00" }],
  ["Tip included", "", "Pay", "30.00", { toBill: "30.00", tip: "0.00" }],
])("typing %s %s makes %s %s", async (typed, value, other, shown, sent) => {
  const split = await enterSplit({ owed: "90.00", split: three });
  await button("Change tip").click();
  await field(typed).fill(value);
  await expect.element(field(other)).toHaveValue(shown);
  await page.getByRole("button", { name: /^Pay €/ }).click();
  await expect.poll(() => split.sent[0]?.body.table).toMatchObject(sent);
});

it("keeps what was typed when the share changes", async () => {
  const split = await enterSplit({ owed: "120.00", split: { ...three, left: 4 } });
  await button("Change tip").click();
  await field("Pay").fill("50");
  await split.poll({ owed: "90.00", split: { ...three, tips: ["1.00", "1.00", "1.00"] } });
  await expect.element(field("Pay")).toHaveValue("50");
  expect(page.getByRole("alert").query()).toBeNull();
  await split.poll({ split: { ...three, shares: ["33.33", "33.33", "33.33"] } });
  await expect.element(line("The amount due has changed.")).toBeVisible();
  await expect.element(field("Pay")).toHaveValue("50");
  await expect.element(field("Tip included")).toHaveValue("16.67");
  await field("Tip included").fill("1");
  expect(page.getByRole("alert").query()).toBeNull();
});

it("needs an email only for the payment that covers the bill", async () => {
  const split = await enterSplit({ owed: "90.00", split: three });
  const none = page.getByRole("radio", { name: "No receipt" });
  await split.step(1);
  await expect.element(none).toBeInTheDocument();
  await split.step(1);
  await expect.element(email).toBeVisible();
  expect(none.query()).toBeNull();
  await button("Pay €99.00").click();
  await expect.element(page.getByText("Email is required.")).toBeVisible();
  await button("Change tip").click();
  await field("Pay").fill("80");
  await expect.element(none).toBeInTheDocument();
  await field("Pay").fill("95");
  await email.fill("a@example.org");
  await button("Pay €95.00").click();
  await expect
    .poll(() => split.sent[0]?.body.table)
    .toMatchObject({ toBill: "90.00", tip: "5.00", receipt: { email: "a@example.org" } });
});

it("forgets a typed tip once the venue takes none", async () => {
  const split = await enterSplit({ owed: "90.00", split: three });
  await button("Change tip").click();
  await field("Tip included").fill("5");
  await split.poll({ tips: null, split: { ...three, tips: ["0.00", "0.00", "0.00"], tip: null } });
  await expect.element(button("Pay €30.00")).toBeVisible();
  await expect.poll(() => field("Pay").element().matches(":focus")).toBe(true);
  await split.poll({ tips: { percents: [10], showTipsImmediately: false }, split: three });
  await expect.element(field("Tip included")).toHaveValue("3.00");
});

it.each([
  ["the table's tip", three, null, "33.00", true],
  ["a typed tip", none, "5", "35.00", true],
  ["a typed 0", three, "0", "30.00", false],
])("says so only if Pay changes when tips go off, over %s", async (_, before, typed, pay, said) => {
  const split = await enterSplit({ owed: "90.00", split: before });
  if (typed) {
    if (!before.tip) await button("Leave a tip?").click();
    await button(before.tip ? "Change tip" : "Other").click();
    await field("Tip included").fill(typed);
  }
  await expect.element(button(`Pay €${pay}`)).toBeVisible();
  await split.poll({ tips: null, split: none });
  await expect.element(button("Pay €30.00")).toBeVisible();
  expect(line("The amount due has changed.").query() !== null).toBe(said);
});

it("forgets a guest's own answer once the venue takes no tips", async () => {
  const split = await enterSplit({ owed: "90.00", split: none });
  await button("Leave a tip?").click();
  await button("10%").click();
  await split.poll({ tips: null });
  await expect.element(button("Pay €30.00")).toBeVisible();
  expect(heading("Leave a tip?").query()).toBeNull();
  await split.poll({ tips: { percents: [10], showTipsImmediately: false } });
  await expect.element(button("10%")).toHaveAttribute("aria-pressed", "false");
  await split.poll({ tips: null });
  await field("Pay").fill("20");
  await split.poll({ tips: { percents: [10], showTipsImmediately: false } });
  await expect.element(field("Pay")).toHaveValue("20");
});

it("takes no more than the share while the venue takes no tips", async () => {
  const split = await enterSplit({
    owed: "90.00",
    tips: null,
    split: { ...three, tips: ["0.00", "0.00", "0.00"], tip: null },
  });
  expect(field("Tip included").query()).toBeNull();
  await field("Pay").fill("50");
  await page.getByRole("button", { name: /^Pay €/ }).click();
  await expect.element(page.getByText("Tips aren’t available.")).toBeVisible();
  expect(split.sent).toEqual([]);
  await button("Change split").click();
  expect(page.getByText("Tip for the whole table?").query()).toBeNull();
  expect(split.sums()).toEqual(["Each share €30.00"]);
  await split.poll({ split: null });
  await button("Split equally").click();
  expect(split.sums()).toEqual(["Each share €22.50"]);
});

it("takes the tips paid in the split off a typed one on Change split, as the box does", async () => {
  const split = await enterSplit({ owed: "90.00", split: { ...three, tipsPaid: "3.00" } });
  await button("Change split").click();
  await button("Other").click();
  await field("Tip").fill("12");
  expect(split.sums()).toEqual(["Each share €30.00", "Tip each €3.00", "Each pays €33.00"]);
  await field("Tip").fill("2");
  expect(split.sums()).toEqual(["Each share €30.00", "Tip each €0.00", "Each pays €30.00"]);
  await field("Tip").fill("12");
  const after = { ...three, tip: { amount: "12.00" }, tipsPaid: "3.00" };
  split.box.answer = split.reply({ split: after });
  await button("Save").click();
  await button("Change tip").click();
  await expect.element(field("Tip included")).toHaveValue("3.00");
  await expect.element(field("Pay")).toHaveValue("33.00");
});

it("shows only the share while the split has no tip, and divides a typed one by all", async () => {
  const split = await enterSplit({ owed: "90.00", split: none });
  await button("Change split").click();
  expect(split.sums()).toEqual(["Each share €30.00"]);
  await button("Tip for the whole table?").click();
  await button("Other").click();
  await field("Tip").fill("10");
  expect(split.sums()).toEqual(["Each share €30.00", "Tip each €2.50", "Each pays €32.50"]);
});

it("opens the split another guest started first, saying nothing, from a press or a read", async () => {
  const split = await enterSplit({}, { guests: 2 });
  split.box.answer = split.refuse("split.exists");
  await button("Continue").click();
  await expect.poll(() => split.reload).toHaveBeenCalledOnce();
  expect(page.getByRole("alert").query()).toBeNull();
  await split.poll({ split: four });
  await button("Change tip").click();
  expect(split.sums()).toEqual(["Your share €30.01"]);
  await expect.element(field("Tip included")).toHaveValue("3.07");
  expect(page.getByRole("alert").query()).toBeNull();
  await field("Tip included").fill("0");
  await button("Back to Pay").click();
  await button("Split equally").click();
  await expect.element(button("Change tip")).toBeVisible();
  await split.poll({ split: null });
  await button("Split equally").click();
  await split.poll({ split: four });
  await button("Change tip").click();
  expect(split.sums()).toEqual(["Your share €30.01"]);
  expect(split.people()).toBe(1);
  expect(page.getByRole("alert").query()).toBeNull();
  expect(split.sent).toHaveLength(1);
  await split.poll({ split: null });
  await button("Split equally").click();
  await button("Tip for the whole table?").click();
  await button("5%").click();
  split.box.answer = split.refuse("split.exists", {}, { split: four });
  await button("Continue").click();
  await button("Change split").click();
  expect(split.people()).toBe(4);
  await button("Save").click();
  await expect.element(button("Change split")).toBeVisible();
  expect(split.sent).toHaveLength(2);
});

it.each(["press", "read", "Change", "Save"])("ends a split that is gone (%s)", async (how) => {
  const split = await enterSplit({ split: four });
  if (how === "Change" || how === "Save") await button("Change split").click();
  split.box.answer = split.refuse("split.none");
  if (how === "press") await button("Pay €33.08").click();
  else if (how === "Save") {
    await split.step(1);
    await button("Save").click();
  } else await split.poll({ split: null });
  const gone = page.getByRole("status").getByText("The bill is no longer split.");
  await expect.element(gone).toBeVisible();
  expect(gone.element().nextElementSibling).toHaveAttribute("data-choice", "everything");
  expect(page.getByRole("alert").query()).toBeNull();
  await expect.element(heading("Pay")).toBeVisible();
  await expect.element(button("Another amount")).toBeVisible();
});

it("comes down to the people who are left, and sends nothing by itself", async () => {
  const split = await enterSplit({ split: four });
  for (let i = 0; i < 3; i++) await split.step(1);
  await button("Change tip").click();
  await field("Pay").fill("200");
  await email.fill("a@example.org");
  split.box.answer = split.refuse("split.too_many", { left: 3 });
  await button("Pay €200.00").click();
  await expect.element(line("Only 3 people are left to pay.")).toBeVisible();
  expect(split.people()).toBe(3);
  await split.poll({ owed: "90.00", split: three });
  await expect.element(line("Only 3 people are left to pay.")).toBeVisible();
  await expect.element(field("Pay")).toHaveValue("99.00");
  await expect.element(email).toHaveValue("a@example.org");
  await split.poll({ owed: "30.00", split: { ...three, left: 1 } });
  await expect.element(line("Only 1 person is left to pay.")).toBeVisible();
  expect(split.people()).toBe(1);
  expect(split.sent).toHaveLength(1);
});

it.each([
  ["split.too_many", { left: 2 }, "alert", "Only 2 people are left to pay."],
  ["split.none", {}, "status", "The bill is no longer split."],
])("says after a reload why a share was refused (%s)", async (code, params, role, words) => {
  const split = await enterSplit({ split: four });
  await button("Pay €33.08").click();
  split.box.answer = split.refuse(code, params);
  await split.restart();
  await expect.element(page.getByRole(role).getByText(words)).toBeVisible();
});

it("changes who is left and the table's tip, and saves nothing unchanged", async () => {
  const split = await enterSplit({ owed: "90.00", split: three });
  await split.step(1);
  await button("Change split").click();
  await expect.element(heading("People left to pay")).toBeVisible();
  expect(split.people()).toBe(3);
  expect(split.sums()).toEqual(["Each share €30.00", "Tip each €3.00", "Each pays €33.00"]);
  await expect.element(button("10%")).toHaveAttribute("aria-pressed", "true");
  await button("Save").click();
  await expect.element(button("Change split")).toBeVisible();
  expect([split.people(), split.sent]).toEqual([2, []]);
  await button("Change split").click();
  await split.step(-1);
  expect(split.sums()).toEqual(["Each share €45.00", "Tip each €4.50", "Each pays €49.50"]);
  await split.poll({ owed: "120.00", split: { ...three, left: 5, paid: 1 } });
  expect(split.people()).toBe(3);
  expect(split.sums()).toEqual(["Each share €40.00", "Tip each €4.00", "Each pays €44.00"]);
  await button("Other").click();
  await field("Tip").fill("10");
  const tip = { amount: "10.00" };
  const paidMeanwhile = { owed: "90.00", split: { ...three, left: 4, paid: 2 } };
  split.box.answer = split.refuse("bill.tip_not_allowed", {}, paidMeanwhile);
  await button("Save").click();
  await expect.element(line("Tips aren’t available.")).toBeVisible();
  expect(split.people()).toBe(2);
  split.box.answer = split.reply({ split: { ...three, tip } });
  await button("Save").click();
  await expect.element(button("Change split")).toBeVisible();
  expect(split.sent[0]!.body.set).toEqual({ kind: "change", people: 3, paid: 1, tip });
  expect(split.sent[1]!.body.set).toEqual({ kind: "change", people: 2, paid: 2, tip });
  expect(split.people()).toBe(1);
  expect(page.getByRole("alert").query()).toBeNull();
  await button("Change split").click();
  await expect.element(field("Tip")).toHaveValue("10.00");
  await field("Tip").fill("10");
  await button("Save").click();
  expect(split.sent).toHaveLength(2);
  await button("Change split").click();
  await split.step(-1);
  await button("Split equally").click();
  expect([split.people(), split.sent.length]).toEqual([1, 2]);
});

it("sends an unanswered start again under the same id, and never as a second one", async () => {
  const split = await enterSplit();
  let answer: (response: Response) => void = () => {};
  split.box.answer = () => new Promise((done) => (answer = done));
  await button("Continue").click();
  expect(button("10%").query()).toBeNull();
  await split.step(1);
  expect(split.people()).toBe(4);
  answer(new Response(null, { status: 503 }));
  await expect.element(line("Request unsuccessful, please try again.")).toBeVisible();
  expect(button("10%").query()).toBeNull();
  // The box kept the split, though its answer was lost.
  await split.poll({ split: four });
  await expect.element(heading("How many people?")).toBeVisible();
  await button("Try again").click();
  await expect.poll(() => split.sent).toHaveLength(2);
  await split.poll({ owed: "90.00", split: three });
  answer(split.reply({ split: four })());
  await expect.element(button("Change split")).toBeVisible();
  expect(split.sent[1]).toEqual(split.sent[0]);
  expect(split.reload).toHaveBeenCalledTimes(3);
  await button("Change split").click();
  await split.step(1);
  await button("Save").click();
  await expect.poll(() => split.sent).toHaveLength(3);
  expect(split.sent[2]!.body.submissionId).not.toBe(split.sent[0]!.body.submissionId);
});

it.each([0, 1])("sends nothing more after the guest leaves with %i sent", async (sent) => {
  const split = await enterSplit();
  split.box.answer = () => new Response(null, { status: 429, headers: { "Retry-After": "1" } });
  (button("Continue").element() as HTMLElement).click();
  if (sent) await expect.poll(() => split.sent).toHaveLength(1);
  await split.poll({ owed: "0.00" });
  await new Promise((done) => setTimeout(done, 1200));
  expect(split.sent).toHaveLength(sent);
});

it("goes back to Our order when the bill can no longer be split", async () => {
  const split = await enterSplit();
  split.box.answer = split.refuse("bill.closed");
  await button("Continue").click();
  await expect.element(line("This bill is closed.")).toBeVisible();
  expect(button("Continue").query()).toBeNull();
  expect(split.reload).toHaveBeenCalledOnce();
});

it("shows the tip and the people left once paid, and Back to our order", async () => {
  const split = await enterSplit({ owed: "90.00", split: three });
  await button("Change tip").click();
  await field("Pay").fill("50");
  const payment = { paymentId: "p1", state: "paid" as const, declined: false, payUrl: null };
  split.box.answer = () => Response.json({ payment });
  await button("Pay €50.00").click();
  await expect.element(heading("Paid €50.00")).toBeVisible();
  await expect.element(page.getByText("including a €20.00 tip")).toBeVisible();
  // The last read is older than the payment.
  expect(split.sums()).toEqual([]);
  await split.poll({ owed: "60.00", split: { ...three, left: 2 }, payments: [payment] });
  expect(split.sums()).toEqual(["Still to pay at Table 7 €60.00", "People left to pay 2"]);
  await split.poll({ split: null });
  expect(split.sums()).toEqual(["Still to pay at Table 7 €60.00"]);
});

it("offers tips above Pay without changing the whole bill until a rate is chosen", async () => {
  const { customer } = await openSplit();
  await button("Everything €120.00").click();
  const bar = customer.shadowRoot!.querySelector(".order-bar")!;
  expect(button("10%").query()).toBeNull();
  const ask = button("Leave a tip?");
  expect(ask.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    bar.getBoundingClientRect().top,
  );
  (ask.element() as HTMLElement).click();
  await customer.updateComplete;
  const rate = button("10%").element();
  expect(getComputedStyle(rate).pointerEvents).toBe("none");
  await expect.poll(() => getComputedStyle(rate).pointerEvents).toBe("auto");
  await expect.poll(() => button("No").element().matches(":focus")).toBe(true);
  expect(chosen()).toEqual(["No"]);
  expect(bar.querySelector(".tips")).toBeTruthy();
  await expect.element(button("Pay €120.00")).toBeEnabled();
  await button("10%").click();
  await expect.element(button("Pay €132.00")).toBeEnabled();
});

it.each([
  [360, 640],
  [390, 664],
])("keeps all five tips level above Pay at %i × %i", async (width, height) => {
  const size = [innerWidth, innerHeight] as const;
  await page.viewport(width, height);
  onTestFinished(() => page.viewport(...size));
  const { customer } = await openSplit({
    tips: { percents: [5, 10, 15], showTipsImmediately: false },
  });
  customer.standalone = true;
  await button("Everything €120.00").click();
  await button("Leave a tip?").click();
  const bounds = (name: string) => button(name).element().getBoundingClientRect();
  const pay = bounds("Pay €120.00");
  const no = bounds("No");
  expect(pay.left).toBe(16);
  expect(no.left).toBe(pay.left);
  expect(bounds("Other").right).toBe(pay.right);
  expect(bounds("Other").top).toBe(no.top);
  const words = document.createRange();
  words.selectNodeContents(button("Other").element().querySelector('[part="label"]')!);
  const label = words.getBoundingClientRect();
  const other = bounds("Other");
  expect(Math.abs(label.left + label.right - other.left - other.right)).toBeLessThan(2);
  await button("Other").click();
  const tip = field("Tip");
  await expect.poll(() => tip.element().matches(":focus")).toBe(true);
  await tip.fill("2");
  expect(tip.element().getBoundingClientRect().top - bounds("Other").bottom).toBeLessThanOrEqual(8);
  const viewport = window.visualViewport!;
  vi.spyOn(viewport, "height", "get").mockReturnValue(height - 336);
  viewport.dispatchEvent(new Event("resize"));
  await expect.poll(() => bounds("Pay €122.00").bottom).toBeLessThanOrEqual(height - 336);
  expect(bounds("No").top).toBeGreaterThanOrEqual(0);
  expect(tip.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    bounds("Pay €122.00").top,
  );
});

it("uses the pay-first order's own rates and remaining amount", async () => {
  const { customer } = await openSplit(
    { tips: null },
    { tips: { percents: [15], showTipsImmediately: false } },
  );
  await button("Our order").click();
  customer.checkout!.payOrder("meal", { total: "24.00", owed: "20.00" }, () => {});
  await expect.element(button("Pay €20.00")).toBeEnabled();
  expect(button("15%").query()).toBeNull();
  await button("Leave a tip?").click();
  await button("15%").click();
  await expect.element(button("Pay €23.00")).toBeEnabled();
});

it("puts the tip question before the amount warning so the warning stays beside Pay", async () => {
  const split = await openSplit();
  await button("Everything €120.00").click();
  await split.poll({ owed: "115.00" });
  const warning = line("The amount due has changed.").element().getBoundingClientRect();
  expect(button("Leave a tip?").element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
    warning.top,
  );
  expect(warning.bottom).toBeLessThanOrEqual(
    button("Pay €115.00").element().getBoundingClientRect().top,
  );
});

it("aligns the order and checkout actions with the phone page", async () => {
  const size = [innerWidth, innerHeight] as const;
  await page.viewport(390, 664);
  onTestFinished(() => page.viewport(...size));
  const { customer } = await openSplit();
  customer.standalone = true;
  await button("Our order").click();
  expect(button("Pay €120.00").element().getBoundingClientRect().left).toBe(16);
});

it("keeps No selected and focused when removing the table's tip in Change split", async () => {
  await enterSplit({ owed: "90.00", split: three });
  await button("Change split").click();
  await button("No").click();
  expect(chosen()).toEqual(["No"]);
  expect(button("No").element().matches(":focus")).toBe(true);
});

it.each([
  [360, 640, 336, 200],
  [844, 390, 210],
  [640, 360, 200],
])(
  "keeps the receipt email clear of tips with a short visible area at %i × %i",
  async (w, h, keyboard, scale = 100) => {
    const original = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = scale + "%";
    onTestFinished(() => {
      document.documentElement.style.fontSize = original;
    });
    const size = [innerWidth, innerHeight] as const;
    await page.viewport(w, h);
    onTestFinished(() => page.viewport(...size));
    const { customer } = await openSplit({
      tips: { percents: [5, 10, 15], showTipsImmediately: false },
    });
    customer.standalone = true;
    await button("Everything €120.00").click();
    await button("Leave a tip?").click();
    await email.fill("a@");
    const viewport = window.visualViewport!;
    vi.spyOn(viewport, "height", "get").mockReturnValue(h - keyboard);
    viewport.dispatchEvent(new Event("resize"));
    const bar = customer.shadowRoot!.querySelector(".order-bar")!;
    await expect
      .poll(() => {
        const box = email.element().getBoundingClientRect();
        if (
          getComputedStyle(bar).getPropertyValue("--wt-keyboard-inset").trim() !==
          keyboard + "px"
        )
          return false;
        return (
          box.top >= 0 && box.bottom <= Math.min(h - keyboard, bar.getBoundingClientRect().top)
        );
      })
      .toBe(true);
    window.scrollTo(0, document.documentElement.scrollHeight);
    expect(button("Pay €120.00").element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      h - keyboard,
    );
    if (w === 844) {
      vi.spyOn(viewport, "offsetTop", "get").mockReturnValue(keyboard);
      viewport.dispatchEvent(new Event("scroll"));
      window.scrollTo(0, 0);
      const box = email.element().getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(keyboard);
      expect(box.bottom).toBeLessThanOrEqual(bar.getBoundingClientRect().top);
    }
  },
);

it("asks again on Everything after leaving a split with choices open", async () => {
  const split = await enterSplit({ owed: "90.00", split: none });
  await button("Leave a tip?").click();
  await split.poll({ split: null });
  await button("Everything €90.00").click();
  expect(button("Leave a tip?").query()).toBeTruthy();
});
