import { describe, expect, it } from "vitest";
import { boxEmailMessage } from "../../email.js";

it.each([
  ["ca-ES", "aquest", "servei", "desar"],
  ["ca-ES-valencia", "este", "servici", "guardar"],
] as const)("uses regional alert wording in %s", (locale, article, service, save) => {
  const message = (code: Parameters<typeof boxEmailMessage>[0]) =>
    boxEmailMessage(code, locale, "Bistro");
  expect(message("start.replaced").subject).toBe(
    "Bistro: " + article + " servidor s’ha substituït",
  );
  expect(message("clock.unusable").text).toContain(service + " d’hora");
  expect(message("storage.space_low").text).toContain("no es podrà " + save + " res");
  expect(message("storage.disk_full").subject).toContain("no es pot " + save + " res");
  expect(
    boxEmailMessage("clock.corrected", locale, "Bistro", { person: "Ben", source: "admin" }).text,
  ).toContain("S’ha ajustat el rellotge del servidor amb l’hora del dispositiu de Ben");
  expect(message("backup.archives_deleted").subject).toContain("esborrat");
  if (locale === "ca-ES-valencia") {
    expect(message("clock.unusable").text).toContain("ha arrancat");
    expect(message("start.selling_unconfirmed").subject).toContain("ha arrancat");
  }
  expect(message("backup.run_stopped").text).toContain("Còpia no feta");
  expect(
    boxEmailMessage("backup.archives_deleted", locale, "Bistro", { count: 2, date: "2026-01-21" })
      .text,
  ).toContain("el servidor ha esborrat les 2 còpies més antigues");
});

describe("boxEmailMessage for backups that stopped and came back", () => {
  const overdue = {
    failing: [
      { place: "off_box", lastGood: "2026-12-21", refused: true },
      { place: "folder", failingSince: "2026-12-22" },
    ],
    others: [
      { place: "cloud", lastGood: "2026-12-23" },
      { place: "stream", upToDate: true },
    ],
  };
  const oneFailing = {
    failing: [{ place: "folder", failingSince: "2026-12-22" }],
    others: [{ place: "spare", upToDate: true }],
  };
  const one = { working: [{ place: "off_box", day: "2026-12-25" }], failing: [] };
  const several = {
    working: [...one.working, { place: "cloud", day: "2026-12-24" }],
    failing: [{ place: "folder" }, { place: "spare" }],
  };

  it.each([
    [
      "en",
      [
        "Corner Bistro: a backup has stopped working",
        "Not working:\n\nOff-box storage: last good backup 21 Dec 2026. Access was refused.\n\nBackup folder: failing since at least 22 Dec 2026.\n\nOther backups: Waitron Cloud, last good backup 23 Dec 2026; Live backup, up to date.",
        "Corner Bistro: a backup is working again",
        "Working again: Off-box storage, last good backup 25 Dec 2026.",
        "Working again: Off-box storage, last good backup 25 Dec 2026; Waitron Cloud, last good backup 24 Dec 2026. Still failing: Backup folder, Copy on the spare box.",
        "Not working:\n\nBackup folder: failing since at least 22 Dec 2026.\n\nOther backups: Copy on the spare box, up to date.",
        "Working again: Off-box storage, last good backup 25 Dec 2026. Still failing: Backup folder.",
      ],
    ],
    [
      "es",
      [
        "Corner Bistro: una copia de seguridad ha dejado de funcionar",
        "No funcionan:\n\nAlmacenamiento fuera del servidor: última copia correcta el 21 dic 2026. Se rechazó el acceso.\n\nCarpeta de copias: falla al menos desde el 22 dic 2026.\n\nOtras copias: Waitron Cloud, última copia correcta el 23 dic 2026; Copia en directo, al día.",
        "Corner Bistro: una copia de seguridad vuelve a funcionar",
        "Vuelve a funcionar: Almacenamiento fuera del servidor, última copia correcta el 25 dic 2026.",
        "Vuelven a funcionar: Almacenamiento fuera del servidor, última copia correcta el 25 dic 2026; Waitron Cloud, última copia correcta el 24 dic 2026. Siguen fallando: Carpeta de copias, Copia en el servidor de reserva.",
        "No funciona:\n\nCarpeta de copias: falla al menos desde el 22 dic 2026.\n\nOtras copias: Copia en el servidor de reserva, al día.",
        "Vuelve a funcionar: Almacenamiento fuera del servidor, última copia correcta el 25 dic 2026. Sigue fallando: Carpeta de copias.",
      ],
    ],
    [
      "ca-ES",
      [
        "Corner Bistro: una còpia de seguretat ha deixat de funcionar",
        "No funcionen:\n\nEmmagatzematge fora del servidor: última còpia correcta el dia 21 de des. 2026. S’ha denegat l’accés.\n\nCarpeta de còpies de seguretat: falla com a mínim des del dia 22 de des. 2026.\n\nAltres còpies: Waitron Cloud, última còpia correcta el dia 23 de des. 2026; Còpia en directe, al dia.",
        "Corner Bistro: una còpia de seguretat torna a funcionar",
        "Torna a funcionar: Emmagatzematge fora del servidor, última còpia correcta el dia 25 de des. 2026.",
        "Tornen a funcionar: Emmagatzematge fora del servidor, última còpia correcta el dia 25 de des. 2026; Waitron Cloud, última còpia correcta el dia 24 de des. 2026. Continuen fallant: Carpeta de còpies de seguretat, Còpia al servidor de reserva.",
        "No funciona:\n\nCarpeta de còpies de seguretat: falla com a mínim des del dia 22 de des. 2026.\n\nAltres còpies: Còpia al servidor de reserva, al dia.",
        "Torna a funcionar: Emmagatzematge fora del servidor, última còpia correcta el dia 25 de des. 2026. Continua fallant: Carpeta de còpies de seguretat.",
      ],
    ],
    [
      "ca-ES-valencia",
      [
        "Corner Bistro: una còpia de seguretat ha deixat de funcionar",
        "No funcionen:\n\nEmmagatzematge fora del servidor: última còpia correcta el dia 21 de des. 2026. S’ha denegat l’accés.\n\nCarpeta de còpies de seguretat: falla com a mínim des del dia 22 de des. 2026.\n\nAltres còpies: Waitron Cloud, última còpia correcta el dia 23 de des. 2026; Còpia en directe, al dia.",
        "Corner Bistro: una còpia de seguretat torna a funcionar",
        "Torna a funcionar: Emmagatzematge fora del servidor, última còpia correcta el dia 25 de des. 2026.",
        "Tornen a funcionar: Emmagatzematge fora del servidor, última còpia correcta el dia 25 de des. 2026; Waitron Cloud, última còpia correcta el dia 24 de des. 2026. Continuen fallant: Carpeta de còpies de seguretat, Còpia al servidor de reserva.",
        "No funciona:\n\nCarpeta de còpies de seguretat: falla com a mínim des del dia 22 de des. 2026.\n\nAltres còpies: Còpia al servidor de reserva, al dia.",
        "Torna a funcionar: Emmagatzematge fora del servidor, última còpia correcta el dia 25 de des. 2026. Continua fallant: Carpeta de còpies de seguretat.",
      ],
    ],
  ] as const)("words both emails in %s", (language, expected) => {
    const words = (code: "backup.overdue" | "backup.resumed", facts: object) =>
      boxEmailMessage(code, language, "Corner Bistro", { ...facts });
    const stopped = words("backup.overdue", overdue);
    const back = words("backup.resumed", one);
    expect([
      stopped.subject,
      stopped.text,
      back.subject,
      back.text,
      words("backup.resumed", several).text,
      words("backup.overdue", oneFailing).text,
      words("backup.resumed", { ...one, failing: [{ place: "folder" }] }).text,
    ]).toEqual(expected);
  });
});

it.each([
  ["en", "Open Backups: "],
  ["es", "Abre Copias de seguridad: "],
  ["ca-ES", "Obre Còpies de seguretat: "],
  ["ca-ES-valencia", "Obri Còpies de seguretat: "],
] as const)("ends both backup emails in %s with the link to Backups", (language, link) => {
  const backupsUrl = "https://box.example.test/backup";
  for (const [code, facts] of [
    ["backup.overdue", { failing: [{ place: "cloud", lastGood: "2026-12-21" }], others: [] }],
    ["backup.resumed", { working: [{ place: "cloud", day: "2026-12-25" }], failing: [] }],
  ] as const) {
    const { text } = boxEmailMessage(code, language, "Corner Bistro", facts);
    expect(boxEmailMessage(code, language, "Corner Bistro", { ...facts, backupsUrl }).text).toBe(
      `${text}\n\n${link}${backupsUrl}`,
    );
  }
});

it.each([
  ["en", "25 Sep 2026"],
  ["es", "25 sep 2026"],
] as const)("shortens September to three letters in the %s backup emails", (language, date) => {
  const day = "2026-09-25";
  for (const [code, facts] of [
    ["backup.overdue", { failing: [{ place: "cloud", lastGood: day }], others: [] }],
    ["backup.resumed", { working: [{ place: "cloud", day }], failing: [] }],
    ["backup.archives_deleted", { count: 1, date: day, lastDate: day }],
  ] as const)
    expect(boxEmailMessage(code, language, "Corner Bistro", facts).text).toContain(date);
});

it("keeps the recorded offset in Galician stop notices", () => {
  const message = boxEmailMessage("start.unplanned_stop", "gl-ES", "Bistro", {
    lastRunningAt: "2026-12-27T23:15:00Z",
    lastRunningOffsetMinutes: 60,
  });
  expect(message.subject).toBe("Bistro: o servidor detívose sen aviso");
  expect(message.text).toContain("28/12/2026 00:15");
});

it.each([
  ["start.shutdown_paused", "shutdown paused"],
  ["start.shutdown_upload_stalled", "backup upload stalled"],
  ["fiscal.filing_warning", "tax agency may not have some invoices"],
] as const)("names the reason for %s in the subject", (code, reason) => {
  expect(boxEmailMessage(code, "en", "Bar").subject).toContain(reason);
});

it.each([
  [
    { source: "staff", device: "West", direction: "forward" },
    "till West, confirmed by Ana, a staff member: moved forward",
  ],
  [{ source: "staff", direction: "back" }, "a till, confirmed by Ana, a staff member: moved back"],
  [{ source: "setup", person: "  " }, "setup or restore page:"],
  [{ source: "setup" }, "setup or restore page, by Ana"],
  [{ source: "setup", person: undefined }, "setup or restore page:"],
  [{ source: "staff", unverified: true }, "could not confirm the change"],
] as const)("describes the clock correction from %j", (params, phrase) => {
  expect(
    boxEmailMessage("clock.corrected", "en", "Bar", { person: "Ana", ...params }).text,
  ).toContain(phrase);
});

it.each([
  ["en", "set from a device:", "till West, confirmed by a staff member:"],
  ["es", "de un dispositivo:", "la caja West, confirmada por un miembro del personal:"],
  ["ca-ES", "d’un dispositiu.", "la caixa West, confirmada per un membre del personal."],
  ["ca-ES-valencia", "d’un dispositiu.", "la caixa West, confirmada per un membre del personal."],
  ["gl-ES", "dun dispositivo.", "do punto de venda West, confirmada por un membro do persoal."],
] as const)("describes an unnamed clock correction in %s", (language, admin, staff) => {
  expect(boxEmailMessage("clock.corrected", language, "Bar", { source: "admin" }).text).toContain(
    admin,
  );
  expect(
    boxEmailMessage("clock.corrected", language, "Bar", {
      source: "staff",
      device: "West",
      person: "  ",
    }).text,
  ).toContain(staff);
});

it("names the person who set the clock during setup in both regional versions", () => {
  for (const language of ["ca-ES", "ca-ES-valencia"] as const)
    expect(
      boxEmailMessage("clock.corrected", language, "Bar", { source: "setup", person: "Ana" }).text,
    ).toContain("per part d’Ana");
});

it("distinguishes the failed upgrade from the version running again", () => {
  expect(
    boxEmailMessage("upgrade.rolled_back", "en", "Bar", { fromVersion: "1.2", toVersion: "1.3" })
      .text,
  ).toContain("upgrade to 1.3 did not complete. The box is back on 1.2");
});

it("names the person who downloaded a backup", () => {
  expect(boxEmailMessage("backup.downloaded", "en", "Bar", { editorName: "Ann" }).text).toContain(
    "Ann downloaded a backup",
  );
});

it.each([
  ["storage.disk_full", "es", "su botón Liberar"],
  ["venue.bank_account_changed", "gl-ES", "Axustes do local → Negocio"],
  ["start.shutdown_upload_stalled", "gl-ES", "enviar a última copia"],
  ["start.selling_unconfirmed", "gl-ES", "seguía a ser o servidor principal"],
  ["clock.corrected", "gl-ES", "coa hora dun punto de venda, confirmada por Ana"],
] as const)("uses the dashboard wording for %s in %s", (code, language, phrase) => {
  expect(boxEmailMessage(code, language, "Bar", { source: "staff", person: "Ana" }).text).toContain(
    phrase,
  );
});

it("explains a backup shortfall when both amounts round to 2 GB", () => {
  for (const [language, phrase] of [
    ["en", "less free space"],
    ["es", "menos espacio libre del que necesita la copia (alrededor de"],
    ["ca-ES", "menys espai lliure del que necessita la còpia (al voltant de"],
    ["ca-ES-valencia", "menys espai lliure del que necessita la còpia (al voltant de"],
    ["gl-ES", "menos espazo libre do que precisa a copia de seguridade (arredor de"],
  ] as const) {
    const message = (availableBytes: number) =>
      boxEmailMessage("backup.run_stopped", language, "Bistro", {
        neededBytes: 2_000_000_000,
        availableBytes,
      }).text;
    const rounded = message(1_960_000_000);
    expect(rounded).toContain(phrase);
    expect(rounded.match(/2/g)).toHaveLength(1);
    expect(message(1_000_000_000)).toMatch(/2.*1/);
  }
});

it.each([
  [{ count: 1, date: "2026-10-12" }, "oldest backup (12 Oct 2026)."],
  [{ count: 3, date: "2026-10-12" }, "3 oldest backups (12 Oct 2026)."],
  [
    { count: 3, date: "2026-09-05", lastDate: "2026-10-12", severalDays: true },
    "3 oldest backups (5 Sep 2026 to 12 Oct 2026).",
  ],
])("says which backups were deleted for %j", (params, deleted) => {
  expect(boxEmailMessage("backup.archives_deleted", "en", "Bistro", params).text).toBe(
    "Low disk space: the box deleted its " + deleted,
  );
});

it("says how far the clock moved when the direction is unknown", () => {
  const params = { person: "Ana", source: "admin", stepMs: 300_000 };
  expect(boxEmailMessage("clock.corrected", "en", "Bar", params).text).toContain(
    "from Ana's device: moved 5 minutes, from",
  );
});

it("keeps the Spanish article before a date on the 11th", () => {
  const params = { changedAt: "2026-10-11T12:00:00Z", changedAtOffset: 120 };
  expect(boxEmailMessage("venue.bank_account_changed", "es", "Bar", params).text).toContain(
    "pago aplazado el 11/10/2026 14:00.",
  );
});
