import { describe, expect, it } from "vitest";
import { boxEmailMessage } from "../box-alert-email.js";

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
  const one = { working: [{ place: "off_box", day: "2026-12-25" }], failing: [] };
  const several = {
    working: [...one.working, { place: "cloud", day: "2026-12-24" }],
    failing: [{ place: "folder" }, { place: "spare" }, { place: "other" }],
  };

  it.each([
    [
      "en",
      [
        "Corner Bistro: a backup has stopped working",
        "Backups are failing:\n\nOff-box storage: last good backup 21 Dec 2026. It refused the box access.\n\nBackup folder: no good backup since at least 22 Dec 2026.\n\nOther backups: Waitron Cloud, last good backup 23 Dec 2026; continuous copy, up to date.",
        "Corner Bistro: backups are working again",
        "Working again: Off-box storage, 25 Dec 2026.",
        "Working again: Off-box storage, 25 Dec 2026; Waitron Cloud, 24 Dec 2026. Still failing: Backup folder, Copy on the spare box, Another backup destination.",
      ],
    ],
    [
      "es",
      [
        "Corner Bistro: una copia de seguridad ha dejado de funcionar",
        "Las copias de seguridad fallan:\n\nAlmacenamiento fuera del servidor: última copia correcta, 21 dic 2026. No permitió el acceso de este servidor.\n\nCarpeta de copias: ninguna copia correcta desde al menos el 22 dic 2026.\n\nOtras copias: Waitron Cloud, última copia correcta, 23 dic 2026; copia continua, al día.",
        "Corner Bistro: las copias de seguridad vuelven a funcionar",
        "Vuelve a funcionar: Almacenamiento fuera del servidor, 25 dic 2026.",
        "Vuelven a funcionar: Almacenamiento fuera del servidor, 25 dic 2026; Waitron Cloud, 24 dic 2026. Siguen fallando: Carpeta de copias, Copia en el servidor de reserva, Otro destino de copias.",
      ],
    ],
    [
      "ca-ES",
      [
        "Corner Bistro: una còpia de seguretat ha deixat de funcionar",
        "Les còpies de seguretat fallen:\n\nEmmagatzematge fora del servidor: última còpia correcta, 21 de des. 2026. No ha permès l’accés d’aquest servidor.\n\nCarpeta de còpies de seguretat: cap còpia correcta com a mínim des del dia 22 de des. 2026.\n\nAltres còpies: Waitron Cloud, última còpia correcta, 23 de des. 2026; còpia contínua, al dia.",
        "Corner Bistro: les còpies de seguretat tornen a funcionar",
        "Torna a funcionar: Emmagatzematge fora del servidor, 25 de des. 2026.",
        "Tornen a funcionar: Emmagatzematge fora del servidor, 25 de des. 2026; Waitron Cloud, 24 de des. 2026. Continuen fallant: Carpeta de còpies de seguretat, Còpia al servidor de reserva, Una altra destinació de còpies.",
      ],
    ],
    [
      "ca-ES-valencia",
      [
        "Corner Bistro: una còpia de seguretat ha deixat de funcionar",
        "Les còpies de seguretat fallen:\n\nEmmagatzematge fora del servidor: última còpia correcta, 21 de des. 2026. No ha permés l’accés d’este servidor.\n\nCarpeta de còpies de seguretat: cap còpia correcta com a mínim des del dia 22 de des. 2026.\n\nAltres còpies: Waitron Cloud, última còpia correcta, 23 de des. 2026; còpia contínua, al dia.",
        "Corner Bistro: les còpies de seguretat tornen a funcionar",
        "Torna a funcionar: Emmagatzematge fora del servidor, 25 de des. 2026.",
        "Tornen a funcionar: Emmagatzematge fora del servidor, 25 de des. 2026; Waitron Cloud, 24 de des. 2026. Continuen fallant: Carpeta de còpies de seguretat, Còpia al servidor de reserva, Una altra destinació de còpies.",
      ],
    ],
  ] as const)("words both emails in %s", (language, expected) => {
    const stopped = boxEmailMessage("backup.overdue", language, "Corner Bistro", overdue);
    const back = boxEmailMessage("backup.resumed", language, "Corner Bistro", one);
    const severalBack = boxEmailMessage("backup.resumed", language, "Corner Bistro", several);
    expect([stopped.subject, stopped.text, back.subject, back.text, severalBack.text]).toEqual(
      expected,
    );
  });

  it("says one place is still failing in the singular", () => {
    const text = boxEmailMessage("backup.resumed", "es", "Corner Bistro", {
      ...one,
      failing: [{ place: "folder" }],
    }).text;
    expect(text).toContain(" Sigue fallando: Carpeta de copias.");
  });
});
