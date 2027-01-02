import "@waitron/dashboard-kit/src/testing/page-language.js";
import { tableDefaultWords } from "@waitron/ui/src/i18n/table-strings.js";
import { accessRoleChoices, customPersonalRole } from "../testing/access-role-fixture.js";
import { useLocale } from "../testing/locale-setup.js";
import type { WtCombobox } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { rowBlankSpot } from "@waitron/ui/src/test-helpers.js";
import { roleName, statusName } from "../i18n/domain.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import type { PersonSummary } from "../api/staff-api.js";
import { StaffList } from "./staff-list.js";

useLocale("es-ES");

afterEach(cleanupWidgets);
function forgetStaffView() {
  localStorage.removeItem("waitron.staff.table:columns");
  sessionStorage.removeItem("waitron.staff.table");
}
beforeEach(() => {
  forgetStaffView();
  sessionStorage.setItem("waitron.staff.table", JSON.stringify({ filters: { status: "" } }));
});
beforeEach(async () => {
  const viewport = { width: innerWidth, height: innerHeight };
  onTestFinished(() => page.viewport(viewport.width, viewport.height));
  await page.viewport(1024, 900);
});
afterEach(forgetStaffView);
const people: PersonSummary[] = [
  {
    personId: "p1",
    displayName: "Ada",
    roleIds: ["manager"],
    status: "active",
    hasPassword: true,
    hasTotp: false,
    email: "ada@x.com",
  },
  {
    personId: "p2",
    displayName: "Bea",
    roleIds: ["staff"],
    status: "suspended",
    hasPassword: false,
    hasTotp: false,
    email: null,
  },
];

async function editButton(el: StaffList, personId: string): Promise<HTMLElement> {
  const table = el.shadowRoot!.querySelector("wt-data-table")!;
  await table.updateComplete;
  return table.shadowRoot!.querySelector<HTMLElement>(`[data-test="edit-${personId}"]`)!;
}

describe("staff-list", () => {
  it("links to contracts under Edit only for current users when allowed", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      people: [...people, { ...people[0]!, personId: "p/3", displayName: "Cy", status: "pending" }],
      canAdminister: true,
      canOpenContracts: true,
    });
    const afterEdit = async (id: string) =>
      (await editButton(el, id)).nextElementSibling?.getAttribute("href");
    expect(await afterEdit("p1")).toBe("/contracts/person/p1");
    expect(await afterEdit("p/3")).toBe("/contracts/person/p%2F3");
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    const links = () => table.shadowRoot!.querySelectorAll('a[href^="/contracts/"]');
    expect(links()).toHaveLength(2);
    el.canOpenContracts = false;
    await el.updateComplete;
    await table.updateComplete;
    expect(links()).toHaveLength(0);
  });

  it("opens a row menu with edit, reset login, reset PIN and Disable", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const menu = table.shadowRoot!.querySelector("wt-row-actions")!;
    expect(menu).not.toBeNull();
    await menu.updateComplete;
    menu.shadowRoot!.querySelector("button")!.click();
    expect(menu.shadowRoot!.querySelector("[popover]")!.matches(":popover-open")).toBe(true);
    expect(
      [...menu.querySelectorAll("a, wt-button")].map((button) => button.getAttribute("data-test")),
    ).toEqual(["edit-p1", "reset-login-p1", "reset-pin-p1", "disable-p1"]);
    const events: CustomEvent[] = [];
    el.addEventListener("person-action", (event) => events.push(event as CustomEvent));
    menu.querySelector<HTMLElement>("[data-test=reset-pin-p1]")!.click();
    expect(events[0]!.detail).toEqual({ personId: "p1", action: "reset-pin" });
  });

  it.each([
    ["en-GB", "Disable", "Enable and send invitation", "Disabled"],
    ["es-ES", "Deshabilitar", "Habilitar y enviar invitación", "Deshabilitado"],
  ])(
    "in %s, offers Disable on a current user and Enable on a disabled one",
    async (locale, disable, enable, status) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
          accessRoles: accessRoleChoices,
          canAdminister: true,
          people,
        });
        const table = el.shadowRoot!.querySelector("wt-data-table")!;
        await table.updateComplete;
        const label = (test: string) =>
          table.shadowRoot!.querySelector<HTMLElement>(`[data-test=${test}]`)!.textContent!.trim();
        expect(label("disable-p1")).toBe(disable + "…");
        expect(label("reactivate-p2")).toBe(enable + "…");
        expect(table.shadowRoot!.querySelectorAll("tbody tr")[1]!.textContent).toContain(status);
      } finally {
        setLocale(before);
      }
    },
  );

  it("redraws its columns when the signed-in person or the language changes after it is drawn", async () => {
    const before = currentLocale();
    setLocale("en-GB");
    try {
      const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
        accessRoles: accessRoleChoices,
        canAdminister: true,
        people,
      });
      const table = el.shadowRoot!.querySelector("wt-data-table")!;
      await table.updateComplete;
      const disable = () =>
        table.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
          "[data-test=disable-p1]",
        )!;
      expect(disable().disabled).toBe(false);
      el.currentPersonId = "p1";
      await el.updateComplete;
      await table.updateComplete;
      expect(disable().disabled).toBe(true);
      setLocale("es-ES");
      el.requestUpdate();
      await el.updateComplete;
      await table.updateComplete;
      expect(disable().textContent!.trim()).toBe("Deshabilitar…");
      expect(
        table.shadowRoot!.querySelector('thead th button[data-sort="displayName"]')!.textContent,
      ).toContain(t("staff.field_display_name"));
      expect(t("staff.field_display_name")).not.toBe("Display name");
    } finally {
      setLocale(before);
    }
  });

  it("renders one row per person with role and status", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const rows = table.shadowRoot!.querySelectorAll("tbody tr");
    expect(rows.length).toBe(2);
    expect(rows[0]!.textContent).toContain("Ada");
    // Role and status render through the i18n layer as localised display names, never the raw token.
    expect(rows[0]!.textContent).toContain(roleName("manager", "es-ES"));
    expect(rows[0]!.textContent).not.toContain("manager");
    expect(rows[1]!.textContent).toContain(statusName("suspended", "es-ES"));
    expect(rows[1]!.textContent).not.toContain("suspended");
    expect(
      [...rows].map((row) => row.querySelector("dashboard-status-dot")?.getAttribute("tone")),
    ).toEqual(["success", "muted"]);
  });

  it("distinguishes the access roles in both user rows and the role filter", async () => {
    setLocale("ca-ES");
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: [...accessRoleChoices, customPersonalRole],
      people: [{ ...people[0]!, roleIds: ["custom-personal"] }, people[1]!],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector('[data-row-key="p2"]')?.textContent).toContain(
      "Personal (integrat)",
    );
    expect(table.columns.find(({ key }) => key === "role")?.filter?.options).toEqual(
      expect.arrayContaining([
        { value: "staff", label: "Personal (integrat)" },
        { value: "custom-personal", label: "Personal" },
      ]),
    );
  });

  it("shows Catalan search and empty wording in the Users role filter", async () => {
    setLocale("ca-ES");
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: [
        ...accessRoleChoices,
        customPersonalRole,
        { ...customPersonalRole, id: "custom-host", name: "Host" },
        { ...customPersonalRole, id: "custom-runner", name: "Runner" },
      ],
      people,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    await userEvent.click(table.shadowRoot!.querySelector<HTMLButtonElement>(".filters-trigger")!);
    const filter = table.shadowRoot!.querySelector<WtCombobox>('wt-combobox[name="role-filter"]')!;
    await userEvent.click(filter.shadowRoot!.querySelector<HTMLButtonElement>(".trigger")!);
    const search = filter.shadowRoot!.querySelector<HTMLInputElement>(".search")!;
    await userEvent.type(search, "zzz");
    await filter.updateComplete;
    expect([
      search.placeholder,
      filter.shadowRoot!.querySelector(".empty")?.textContent?.trim(),
    ]).toEqual(["Cerca", "Cap resultat"]);
  });

  it("shows the person's email, and an em-dash when there is none", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const rows = table.shadowRoot!.querySelectorAll("tbody tr");
    expect(rows[0]!.textContent).toContain("ada@x.com");
    expect(rows[1]!.textContent).toContain("—");
    expect(rows[1]!.textContent).not.toContain("null");
  });

  it("summarises the user's role and email with no separator when either is missing", async () => {
    await page.viewport(390, 844);
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      people: [
        { ...people[0]!, roleIds: ["supervisor"] },
        people[1]!,
        { ...people[0]!, personId: "p3", displayName: "Cy", roleIds: [], email: "cy@x.com" },
        { ...people[1]!, personId: "p4", displayName: "Dee", roleIds: [], status: "pending" },
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const values = (part: string) =>
      [...table.shadowRoot!.querySelectorAll(`[part="phone-row-${part}"]`)].map((element) =>
        element.textContent!.trim(),
      );
    expect(values("title")).toEqual(["Ada", "Bea", "Cy", "Dee"]);
    expect(values("end")).toEqual([
      "Activo",
      "Deshabilitado",
      "Activo",
      statusName("pending", "es-ES"),
    ]);
    expect(values("detail")).toEqual([
      "Supervisor\u00a0· ada@x.com",
      roleName("staff", "es-ES"),
      "cy@x.com",
    ]);
    expect(
      [...table.shadowRoot!.querySelectorAll('[part="phone-row-end"] dashboard-status-dot')].map(
        (dot) => dot.getAttribute("tone"),
      ),
    ).toEqual(["success", "muted", "success", "warning"]);
  });

  it("emits edit-person when a row's edit control is clicked", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people,
    });
    const detail = new Promise<{ personId: string }>((resolve) =>
      el.addEventListener("edit-person", (e) => resolve((e as CustomEvent).detail)),
    );
    (await editButton(el, "p1")).click();
    expect((await detail).personId).toBe("p1");
  });

  it("emits edit-person once, with the row's link as opener, from a click on a later cell's blank space", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const seen: { personId: string; opener?: HTMLElement }[] = [];
    el.addEventListener("edit-person", (e) => seen.push((e as CustomEvent).detail));
    const { button, click } = await rowBlankSpot(
      table.shadowRoot!.querySelector('tbody tr[data-row-key="p2"] td:nth-child(2)')!,
    );
    expect(button.getAttribute("aria-label")).toBe(`${t("action.edit")}: Bea`);
    expect(button).toBeInstanceOf(HTMLAnchorElement);
    expect(button.getAttribute("href")).toBe("/staff/person/p2");
    await click();
    expect(seen).toEqual([{ personId: "p2", opener: button }]);

    seen.length = 0;
    const edit = await editButton(el, "p1");
    expect(edit).toBeInstanceOf(HTMLAnchorElement);
    expect(edit.getAttribute("href")).toBe("/staff/person/p1");
    edit.click();
    expect(seen).toEqual([{ personId: "p1", opener: edit.closest("wt-row-actions") }]);
  });

  it("emits edit-person as a bubbling, composed event", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people,
    });
    const seen = new Promise<Event>((resolve) => el.addEventListener("edit-person", resolve));
    (await editButton(el, "p2")).click();
    const event = await seen;
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
  });

  it("names staff roles even without an access role and shows a dash for none", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      staffingEnabled: true,
      people: [
        { ...people[0]!, roleIds: [], staffRoleNames: ["Bar", "Host"] },
        { ...people[1]!, staffRoleNames: [] },
      ],
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const keys = table.columns.map((c) => c.key);
    expect(keys[keys.indexOf("role") + 1]).toBe("staffRoles");
    const rows = table.shadowRoot!.querySelectorAll("tbody tr");
    expect(rows[0]!.textContent).toContain("Bar, Host");
    expect(rows[1]!.querySelectorAll("td, th")[2]!.textContent!.trim()).toBe("—");
    await page.viewport(390, 844);
    await expect
      .poll(() =>
        table
          .shadowRoot!.querySelector('[part="phone-row-detail"]')
          ?.textContent?.trim()
          .replaceAll("\u00a0", " "),
      )
      .toBe(t("person.job_roles") + ": Bar, Host · ada@x.com");
    el.staffingEnabled = false;
    await el.updateComplete;
    expect(table.columns.some((c) => c.key === "staffRoles")).toBe(false);
  });

  it("keeps a saved choice to show surnames and hide phone numbers", async () => {
    localStorage.setItem(
      "waitron.staff.table:columns",
      JSON.stringify({ legalName: true, telephone: false }),
    );
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", { people });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const checked = (key: string) =>
      table.shadowRoot!.querySelector<HTMLInputElement>(`input[data-column="${key}"]`)!.checked;
    expect(checked("legalName")).toBe(true);
    expect(checked("telephone")).toBe(false);
  });

  it("shows legal names and phone in the administrative columns", async () => {
    const detailed: PersonSummary[] = [
      {
        ...people[0]!,
        firstNames: "Ada Augusta",
        lastNames: "Lovelace",
        telephone: "+44 20 1234",
      },
    ];
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people: detailed,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector("tbody tr")!.textContent).not.toContain("Lovelace");
    table.shadowRoot!.querySelector<HTMLInputElement>('input[data-column="legalName"]')!.click();
    await table.updateComplete;
    const text = table.shadowRoot!.querySelector("tbody tr")!.textContent!;
    expect(text).toContain("Lovelace, Ada Augusta");
    expect(text).toContain("+44 20 1234");
  });

  it("offers every column but the display name and the actions in a translated column chooser, and remembers a hidden one", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    const root = table.shadowRoot!;
    expect(root.querySelector(".columns-trigger")?.getAttribute("aria-label")).toBe(
      tableDefaultWords(currentLocale()).customiseColumns,
    );
    expect(
      [...root.querySelectorAll<HTMLInputElement>("input[data-column]")].map((box) => [
        box.dataset.column,
        box.checked,
      ]),
    ).toEqual([
      ["legalName", false],
      ["role", true],
      ["email", true],
      ["telephone", true],
      ["status", true],
    ]);
    const headerLabels = () =>
      [...root.querySelectorAll("thead th")].map((th) =>
        th.textContent!.replace(/[▲▼]/g, "").trim(),
      );
    const before = headerLabels();
    expect(before).toContain(t("staff.field_email"));
    const box = root.querySelector<HTMLInputElement>('input[data-column="email"]')!;
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    await table.updateComplete;
    expect(headerLabels()).toEqual(before.filter((text) => text !== t("staff.field_email")));
    expect(JSON.parse(localStorage.getItem("waitron.staff.table:columns")!)).toEqual({
      email: false,
    });
  });

  it("renders no rows for an empty people list", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people: [],
    });
    expect(
      el.shadowRoot!.querySelector("wt-data-table")!.shadowRoot!.querySelectorAll("tbody tr"),
    ).toHaveLength(0);
  });
});

describe("staff-list sorting", () => {
  // Raw row order is Dora, Eva, Carl, and every column's order differs from it and from the
  // display-name order, so each case fails if its column's sort value stops varying or reads the
  // display name. Three rows cannot give seven distinct orders: role and status share one, as do
  // legal name, email and telephone, so a swap between two columns in the same group goes unseen.
  const roster: PersonSummary[] = [
    {
      personId: "a",
      displayName: "Dora",
      firstNames: "Dorotea",
      lastNames: "Abad",
      telephone: "+34 600",
      roleIds: ["manager"],
      status: "pending",
      hasPassword: false,
      hasTotp: false,
      email: "dora@x.com",
    },
    {
      personId: "b",
      displayName: "Eva",
      firstNames: "Eva Marie",
      telephone: null,
      roleIds: ["staff"],
      status: "suspended",
      hasPassword: false,
      hasTotp: false,
      email: null,
    },
    {
      personId: "c",
      displayName: "Carl",
      lastNames: "Abad",
      telephone: "+34 500",
      roleIds: ["admin"],
      status: "active",
      hasPassword: true,
      hasTotp: false,
      email: "carl@x.com",
    },
  ];

  async function sortedBy(key: string): Promise<string[]> {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people: roster,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    if (key === "legalName") {
      table.shadowRoot!.querySelector<HTMLInputElement>('input[data-column="legalName"]')!.click();
      await table.updateComplete;
    }
    table.shadowRoot!.querySelector<HTMLButtonElement>(`button[data-sort=${key}]`)!.click();
    await table.updateComplete;
    return [...table.shadowRoot!.querySelectorAll("tbody tr")].map((row) =>
      row.querySelector("td, th")!.textContent!.trim(),
    );
  }

  it("sorts by display name", async () => {
    expect(await sortedBy("displayName")).toEqual(["Carl", "Dora", "Eva"]);
  });

  it("sorts by legal name, treating a missing surname or given name as empty", async () => {
    expect(await sortedBy("legalName")).toEqual(["Eva", "Carl", "Dora"]);
  });

  // The localised role names order differently from the raw tokens (admin, manager, staff).
  it("sorts by the localised role name, not the raw role", async () => {
    expect(await sortedBy("role")).toEqual(["Carl", "Eva", "Dora"]);
  });

  it.each(["email", "telephone"])("sorts a missing %s first as empty text", async (key) => {
    expect(await sortedBy(key)).toEqual(["Eva", "Carl", "Dora"]);
  });

  // The localised status names order differently from the raw tokens (active, pending, suspended).
  it("sorts by the localised status name, not the raw status", async () => {
    expect(await sortedBy("status")).toEqual(["Carl", "Eva", "Dora"]);
  });

  it("offers Resend invitation only to a pending person and emits it for that person", async () => {
    const { el } = await mountWidget<StaffList>("dashboard-staff-list", {
      accessRoles: accessRoleChoices,
      canAdminister: true,
      people: roster,
    });
    const table = el.shadowRoot!.querySelector("wt-data-table")!;
    await table.updateComplete;
    expect(table.shadowRoot!.querySelector("[data-test=resend-invitation-b]")).toBeNull();
    expect(table.shadowRoot!.querySelector("[data-test=resend-invitation-c]")).toBeNull();
    const events: CustomEvent[] = [];
    el.addEventListener("person-action", (event) => events.push(event as CustomEvent));
    table.shadowRoot!.querySelector<HTMLElement>("[data-test=resend-invitation-a]")!.click();
    expect(events.map((event) => event.detail)).toEqual([
      { personId: "a", action: "resend-invitation" },
    ]);
  });
});
