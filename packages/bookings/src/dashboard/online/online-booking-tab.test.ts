import { afterEach, beforeEach, expect, it } from "vitest";
import { LitElement, html, render } from "lit";
import { LeaveController, NavigationGuard } from "@waitron/ui";
import {
  codeMessage,
  currentLocale,
  setLocale,
  type DashboardRequest,
} from "@waitron/dashboard-kit";
import "./online-booking-tab.js";
import { bookingProfilePath, bookingTabPath } from "./booking-profile-path.js";

const api = "/management-api/bookings/departments/d";
const settings = {
  enabled: true,
  address: "terrace",
  opens: { kind: "daily", days: 60 },
  lastBookingMinutes: 60,
  lastChangeMinutes: 120,
  lateMinutes: 15,
  message: { en: "Welcome", es: "Original" } as Record<string, string>,
};
const quiet = {
  id: "p",
  departmentId: "d",
  name: "Quiet",
  colour: "orange",
  arrivals: { kind: "any", everyMinutes: 15, keptMinutes: 120, guestsPerTime: null },
  largestParty: null,
  zones: null,
  accept: { kind: "never" },
  painted: null,
};
type Write = { method: string; url: string; body?: unknown };
type Answer = (write: Write) => unknown;
type Button = HTMLElementTagNameMap["wt-button"];

class Page extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot
      >${this.leave.render({ heading: "", message: "", keepLabel: "", discardLabel: "" })}`;
  }
}
customElements.define("online-booking-test-page", Page);

const originalLocale = currentLocale();
const originalHref = location.href;
let guard: NavigationGuard;
let page: Page;
beforeEach(() => {
  setLocale("en");
  history.replaceState(null, "", bookingTabPath("d"));
  page = document.createElement("online-booking-test-page") as Page;
  guard = new NavigationGuard(window, {
    isDirty: () => false,
    request: async (proceed) => {
      await proceed();
      return "proceeded";
    },
  });
});
afterEach(() => {
  page.remove();
  guard.dispose();
  history.replaceState(null, "", originalHref);
  setLocale(originalLocale);
});

/** A box that keeps what it is sent. `answer` may refuse or hold a request first. */
function box(doc: Partial<typeof settings> = {}, answer: Answer = () => undefined) {
  const state = { doc: { ...settings, ...doc }, profiles: [quiet] };
  const writes: Write[] = [];
  const request = async (url: string, method: string, body?: unknown) => {
    const write = { method, url, body };
    if (method !== "GET") writes.push(write);
    await answer(write);
    if (url === "/management-api/venue-service/opening-hours")
      return {
        businessDayClock: { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
        seasons: [],
        departments: [
          {
            id: "d",
            zones: [{ id: "z", name: "Terrace" }],
            periods: [{ name: "Lunch", colour: "blue" }],
          },
        ],
      };
    if (url === api + "/settings") {
      if (method === "PUT") state.doc = { ...state.doc, ...(body as { doc: object }).doc };
      return { revision: 3, doc: state.doc };
    }
    if (method === "POST")
      state.profiles = [...state.profiles, { ...quiet, ...(body as object), id: "new-id" }];
    if (method === "PUT") state.profiles = [{ ...quiet, ...(body as object) }];
    return { mostGuests: 8, profiles: state.profiles };
  };
  return { writes, request: request as DashboardRequest };
}

async function open(
  request: DashboardRequest,
  props: Partial<HTMLElementTagNameMap["online-booking-tab"]> = {},
) {
  const tab = document.createElement("online-booking-tab");
  const footer = document.createElement("div");
  tab.addEventListener("footer-change", () => render(tab.renderFooter(), footer));
  Object.assign(tab, { departmentId: "d", language: "en", request, ...props });
  page.append(tab, footer);
  document.body.append(page);
  const ready = "wt-disclosure, booking-profile-screen, wt-button";
  await expect.poll(() => tab.shadowRoot?.querySelector(ready)).toBeTruthy();
  await tab.updateComplete;
  const root = tab.shadowRoot!;
  const change = (selector: string, detail: object) =>
    root.querySelector(selector)!.dispatchEvent(new CustomEvent("wt-change", { detail }));
  return {
    tab,
    root,
    change,
    write: (value: string) => change("wt-textarea", { value }),
    message: () => root.querySelector("wt-textarea")!.value,
    enabled: () => root.querySelector("wt-switch")!.checked,
    editor: () => root.querySelector("booking-profile-screen")?.shadowRoot,
    save: () => footer.querySelector<Button>('[data-test="save"]')!,
    cancel: () => footer.querySelector<Button>('[slot="cancel"]')!,
    error: () => footer.querySelector("wt-form-actions")?.error,
  };
}
async function press(button: () => Button) {
  await expect.poll(() => button().disabled).toBe(false);
  button().click();
}
async function nameProfile({ editor }: Awaited<ReturnType<typeof open>>, name: string) {
  await expect.poll(editor).toBeTruthy();
  editor()!
    .querySelector("wt-input")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: name } }));
  await press(() => editor()!.querySelector<Button>("[data-save]")!);
}
const refuse = (code: string) => {
  throw Object.assign(new Error(code), { code });
};

it("lists a profile just added and puts the keyboard back on Add profile", async () => {
  const { request, writes } = box();
  const opened = await open(request);
  const { root, editor } = opened;
  root
    .querySelector<HTMLElement>(".profiles wt-button")!
    .shadowRoot!.querySelector<HTMLElement>("a")!
    .click();
  await expect.poll(() => location.pathname).toBe(bookingProfilePath("d"));
  await expect.poll(editor).toBeTruthy();
  const users = editor()!
    .querySelector("wt-colour-chooser")!
    .choices.flatMap((c) => c.usedBy);
  expect(users.sort()).toEqual(["Lunch", "Quiet"]);
  await nameProfile(opened, "Dinner");
  await expect.poll(() => location.pathname).toBe(bookingTabPath("d"));
  await expect
    .poll(() => [...root.querySelectorAll(".profiles strong")].map((n) => n.textContent))
    .toEqual(["Quiet", "Dinner"]);
  expect(writes).toMatchObject([{ method: "POST", body: { name: "Dinner" } }]);
  await expect.poll(() => root.activeElement?.getAttribute("icon")).toBe("menu-add");
});

it.each([
  [".profiles li > a", "A"],
  [".profiles wt-row-actions a", "WT-ROW-ACTIONS"],
])("shows a renamed profile and returns the keyboard to what opened it: %s", async (link, tag) => {
  const { request, writes } = box();
  const opened = await open(request);
  opened.root.querySelector<HTMLElement>(link)!.click();
  await nameProfile(opened, "Calm");
  await expect.poll(() => location.pathname).toBe(bookingTabPath("d"));
  await expect.poll(() => opened.root.querySelector(".profiles strong")?.textContent).toBe("Calm");
  expect(writes).toMatchObject([{ method: "PUT", url: api + "/profiles/p" }]);
  await expect.poll(() => opened.root.activeElement?.tagName).toBe(tag);
});

it("closes the new profile page to the list when its address was opened directly", async () => {
  await guard.write(bookingProfilePath("d"), true);
  const { editor, root } = await open(box().request);
  editor()!.querySelector<HTMLElement>('wt-button[variant="link"]')!.click();
  await expect.poll(() => location.pathname).toBe(bookingTabPath("d"));
  await expect.poll(() => root.querySelector(".profiles strong")?.textContent).toBe("Quiet");
});

it.each([
  { path: bookingProfilePath("d"), readOnly: true, refused: false },
  { path: bookingProfilePath("d", "gone"), readOnly: false, refused: true },
])("returns $path to the list, naming only a profile that is gone", async (row) => {
  await guard.write(row.path, true);
  const { root } = await open(box().request, { readOnly: row.readOnly });
  await expect.poll(() => location.pathname).toBe(bookingTabPath("d"));
  await expect.poll(() => root.querySelector(".profiles")).not.toBeNull();
  expect(root.querySelector(".list-refusal")?.querySelector("wt-banner")?.message).toBe(
    row.refused ? codeMessage("booking_profile.not_found") : undefined,
  );
  if (!row.refused) return;
  root.querySelector(".list-refusal wt-banner")!.dispatchEvent(new CustomEvent("wt-close"));
  await expect.poll(() => root.querySelector(".list-refusal")).toBeNull();
});

it("keeps online booking on until the person confirms turning it off", async () => {
  const { request, writes } = box();
  let question!: { open: boolean; close(): void; save(): void };
  const confirmOff = (open: boolean, _title: string, close: () => void, save: () => void) => {
    question = { open, close, save };
  };
  const { change, save } = await open(request, { confirmOff });
  change("wt-switch", { checked: false });
  await press(save);
  await expect.poll(() => question.open).toBe(true);
  question.close();
  expect(writes).toEqual([]);
  await press(save);
  await expect.poll(() => question.open).toBe(true);
  question.save();
  await expect.poll(() => writes).toMatchObject([{ body: { doc: { enabled: false } } }]);
});

it("asks for a missing phone, keeps a refusal in that window and turns booking on with the phone", async () => {
  const { request, writes } = box({ enabled: false });
  const phones: (string | undefined)[] = [];
  const { change, save, root, error, enabled, tab } = await open(request, {
    phoneError: (phone) => (phone === "1" ? "Not a phone" : ""),
    ensurePhone: async (phone) => {
      phones.push(phone);
      if (phone === "600000000") refuse("connection.failed");
      return !!phone;
    },
  });
  const phone = () =>
    root.querySelector('wt-input[type="tel"]') as HTMLElementTagNameMap["wt-input"];
  const phoneActions = () => root.querySelector("wt-modal")?.querySelector("wt-form-actions");
  const actions = () => root.querySelector<Button>("wt-modal wt-button:not([slot])")!;
  const ask = async () => {
    await press(save);
    await expect.poll(phone).toBeTruthy();
  };
  const enter = async (value: string) => {
    change('wt-input[type="tel"]', { value });
    await tab.updateComplete;
  };
  change("wt-switch", { checked: true });
  await ask();
  expect(actions().disabled).toBe(true);
  await enter("1");
  expect(phone().error).toBe("");
  await press(actions);
  await expect.poll(() => phone().error).toBe("Not a phone");
  await enter("600000000");
  await press(actions);
  await expect.poll(() => phoneActions()?.error).toBe(codeMessage("connection.failed"));
  expect(error()).toBe("");
  root.querySelector<HTMLElement>('wt-modal wt-button[slot="cancel"]')!.click();
  await expect.poll(phone).toBeNull();
  expect([enabled(), error()]).toEqual([true, ""]);
  await ask();
  await enter(" 911111111 ");
  phone()
    .shadowRoot!.querySelector("input")!
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
  await expect.poll(phone).toBeNull();
  expect(phones).toEqual([undefined, "600000000", undefined, "911111111"]);
  expect(writes).toMatchObject([{ body: { doc: { enabled: true } } }]);
});

it.each([
  ["a refused save", "connection.failed"],
  ["a conflict whose newer settings cannot be read", "settings.out_of_date"],
])("keeps the edit after %s, until Cancel puts the saved settings back", async (_case, code) => {
  let sent = false;
  const { request } = box({}, ({ method }) => {
    if (method === "PUT") sent = true;
    if (sent) refuse(method === "PUT" ? code : "connection.failed");
  });
  const { write, message, save, cancel, error } = await open(request);
  write("Hello");
  await press(save);
  await expect.poll(error).toBe(codeMessage("connection.failed"));
  expect([message(), save().disabled]).toEqual(["Hello", false]);
  await press(cancel);
  await expect.poll(message).toBe("Welcome");
  await expect.poll(() => save().disabled).toBe(true);
  expect(error()).toBe("");
});

it("discards an edit when the person leaves without saving", async () => {
  const { write, message, save } = await open(box().request);
  write("Hello");
  await expect.poll(() => save().disabled).toBe(false);
  const left = page.leave.coordinator.request({
    reason: "navigation",
    scopes: "all",
    proceed: () => undefined,
  });
  await expect.poll(() => page.leave.asking).toBe(true);
  page.renderRoot
    .querySelector("wt-unsaved-changes")!
    .dispatchEvent(new CustomEvent("wt-unsaved-choice", { detail: { decision: "discard" } }));
  await left;
  await expect.poll(message).toBe("Welcome");
});

it.each(["saves", "refuses", "conflicts", "reads again", "checks the phone"])(
  "leaves a reopened tab alone when the save it left behind %s",
  async (outcome) => {
    let settle!: () => void;
    const settled = new Promise<void>((resolve) => (settle = resolve));
    let holding = false;
    const hold = () => {
      holding = true;
      return settled;
    };
    let conflicted = false;
    const { request, writes } = box({ enabled: false }, async ({ method }) => {
      if (method !== "PUT") {
        if (conflicted && !holding) await hold();
        return;
      }
      conflicted = outcome === "reads again";
      if (!conflicted) await hold();
      if (outcome === "refuses") refuse("connection.failed");
      if (outcome !== "saves") refuse("settings.out_of_date");
    });
    const ensurePhone = async () => {
      if (outcome === "checks the phone") await hold();
      return true;
    };
    const { tab, change, enabled, message, save, error } = await open(request, { ensurePhone });
    change("wt-switch", { checked: true });
    await press(save);
    await expect.poll(() => holding).toBe(true);
    page.prepend(tab);
    await expect.poll(() => tab.shadowRoot!.querySelector("wt-switch")?.checked).toBe(false);
    settle();
    await expect.poll(() => tab.shadowRoot!.querySelector("wt-switch")!.disabled).toBe(false);
    expect([enabled(), message(), error()]).toEqual([false, "Welcome", ""]);
    expect(writes).toHaveLength(outcome === "checks the phone" ? 0 : 1);
  },
);

it("shows the settings read last when an earlier read answers after them", async () => {
  let answer!: () => void;
  const late = new Promise<void>((resolve) => (answer = resolve));
  const { request } = box();
  let reads = 0;
  const { tab, message } = await open((async (...args: Parameters<DashboardRequest>) => {
    const read = await request<object>(...args);
    if (!args[0].endsWith("/settings") || ++reads > 1) return read;
    page.prepend(page.querySelector("online-booking-tab")!);
    await late;
    return { ...read, doc: { ...settings, message: { en: "Earlier" } } };
  }) as DashboardRequest);
  expect(message()).toBe("Welcome");
  answer();
  await new Promise((resolve) => setTimeout(resolve));
  await tab.updateComplete;
  expect(message()).toBe("Welcome");
});

it("says the box did not answer, then loads the settings on Try again", async () => {
  let away = true;
  const { request } = box({}, () => away && refuse("connection.failed"));
  const { root, message } = await open(request);
  expect(root.textContent).toContain("Can't reach the box.");
  expect(root.textContent).not.toContain("Online booking could not be loaded.");
  away = false;
  root.querySelector("wt-button")!.click();
  await expect.poll(() => root.querySelector("wt-textarea")).toBeTruthy();
  expect(message()).toBe("Welcome");
});

it.each([
  [
    async (language: string) => "https://venue.example/" + language,
    "https://venue.example/en/terrace",
  ],
  [() => Promise.reject(new Error("offline")), undefined],
])(
  "shares the department's link when its web address can be read, and leaves it out when it cannot",
  async (bookingUrl, url) => {
    const { root } = await open(box().request, { bookingUrl });
    await expect
      .poll(() => root.querySelector("booking-page-share")?.getAttribute("url"))
      .toBe(url);
    expect(root.querySelector("wt-textarea")).not.toBeNull();
  },
);

it("explains a number out of range once the person leaves it, and Save rests once the saved ones are back", async () => {
  const { change, root, tab, save } = await open(box().request);
  const days = root.querySelector(
    'wt-number-stepper[name="days"]',
  ) as HTMLElementTagNameMap["wt-number-stepper"];
  change('[name="days"]', { value: "400" });
  await tab.updateComplete;
  expect(days.error).toBe("");
  days.dispatchEvent(new FocusEvent("focusout"));
  await tab.updateComplete;
  expect(days.error).toContain("1 to 365");
  change('[name="days"]', { value: "60" });
  for (const value of ["20", "15"]) {
    change('[name="lateMinutes"]', { value });
    await expect.poll(() => save().disabled).toBe(value === "15");
  }
});
