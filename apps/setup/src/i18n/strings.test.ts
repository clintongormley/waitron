import { masterKeyFieldWords as sharedKeyWords } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { describe, expect, it } from "vitest";
import { en, es } from "./strings.js";
import { finishEn } from "./strings/finish.js";
import { restoreEn } from "./strings/restore.js";
import { shellEn } from "./strings/shell.js";
import { startEn } from "./strings/start.js";
import { venueEn } from "./strings/venue.js";
import { currentLocale, setLocale, t } from "./t.js";
import { masterKeyFieldWords, wordsLanguage } from "./master-key-words.js";

it("says why an unreadable or unsavable setup cannot continue, in English and Spanish", () => {
  expect(en["shell.first_setup.attempt_invalid"]).toBe(
    "This box couldn't read or save its record of this setup, so this step has stopped. Reload this page. If this message comes back, open this page in a new tab.",
  );
  expect(es["shell.first_setup.attempt_invalid"]).toBe(
    "Este servidor no ha podido leer o guardar su registro de esta configuración, así que este paso se ha detenido. Recarga esta página. Si vuelve a aparecer este mensaje, abre esta página en una pestaña nueva.",
  );
});

it("names the master key in the Galician preview", () => {
  const previous = currentLocale();
  try {
    setLocale("gl-ES");
    expect(masterKeyFieldWords().label).toBe("Chave mestra");
  } finally {
    setLocale(previous);
  }
});

const areas: Record<string, object> = {
  shell: shellEn,
  start: startEn,
  venue: venueEn,
  restore: restoreEn,
  finish: finishEn,
};

const placeholders = (text: string): string[] =>
  [...text.matchAll(/\{\w+\}/g)].map(([p]) => p).sort();

describe("the setup string catalogue", () => {
  it("gives no key to two area files, where the later spread would silently win", () => {
    const owners = new Map<string, string[]>();
    for (const [area, strings] of Object.entries(areas)) {
      for (const key of Object.keys(strings)) owners.set(key, [...(owners.get(key) ?? []), area]);
    }
    expect([...owners].filter(([, areasOwning]) => areasOwning.length > 1)).toEqual([]);
  });

  it("keeps the shell. keys in shell.ts and nowhere else", () => {
    const misplaced = Object.entries(areas).flatMap(([area, strings]) =>
      area === "shell"
        ? Object.keys(strings).filter((key) => !key.startsWith("shell."))
        : Object.keys(strings).filter((key) => key.startsWith("shell.")),
    );
    expect(misplaced).toEqual([]);
  });

  it("fills the same placeholders in Spanish as in English, and leaves no Spanish text empty", () => {
    const mismatched = (Object.keys(en) as (keyof typeof en)[]).filter(
      (key) =>
        es[key].trim() === "" || placeholders(es[key]).join() !== placeholders(en[key]).join(),
    );
    expect(mismatched).toEqual([]);
  });

  it.each([
    ["English", en],
    ["Spanish", es],
  ] as const)(
    "names the reset button by its own %s words when a reset did not run",
    (_language, strings) => {
      expect(strings["shell.reset.resetting"]).toContain(strings["provisioning.reset"]);
      expect(strings["shell.reset.resetting"]).toContain(strings["reset.submit"]);
    },
  );
});

it.each([
  [
    "done.pack.copy_failed",
    "Esta clave maestra no se ha copiado. Selecciona la clave maestra en esta página y cópiala tú.",
  ],
  [
    "done.start_failed",
    "El servidor no ha arrancado. Abre «Servidor» abajo para ver por qué y qué puedes hacer.",
  ],
  [
    "restore_bucket.folder_required",
    "Este servidor no ha podido saber qué copia usar en esta ubicación de la copia de seguridad. Introduce la carpeta exacta de la copia.",
  ],
  [
    "restore.preview_no_master_key",
    "Esta copia de seguridad no incluye ninguna clave maestra, así que no se puede restaurar. Elige otra copia.",
  ],
  [
    "shell.cloud.request_invalid",
    "Este servidor no ha aceptado estos datos. Revísalos y vuelve a intentarlo.",
  ],
  [
    "handover.emergency.passkey_again",
    "Hay que volver a comprobar tu llave de acceso antes de que este servidor pueda continuar. Úsala otra vez o usa tu contraseña.",
  ],
] as const)("explains the Spanish setup failure for %s", (key, message) => {
  expect(es[key]).toBe(message);
});

it("describes Spanish handover connection refusals in the catalogue", () => {
  expect(es["handover.source"]).toBe(
    "Este servidor no ha recibido una respuesta válida del servidor principal. Asegúrate de que los dos servidores estén conectados y puedan comunicarse. Este traspaso continuará automáticamente.",
  );
  expect(es["handover.emergency.connection"]).toBe(
    "Esta página no usa una conexión segura, así que no se puede cambiar a este servidor desde ella. Abre la página de este servidor en una dirección que empiece por https:// y vuelve a intentarlo.",
  );
});

it.each([
  [
    "shell.document_title",
    "Waitron — configura el teu servidor",
    "Waitron — configura el teu servidor",
  ],
  ["file_input.drop", "Arrossega un fitxer aquí", "Arrossega un fitxer ací"],
  ["connection.heading", "És segura aquesta pàgina?", "És segura esta pàgina?"],
  ["venue.heading", "El teu local", "El teu local"],
  [
    "restore.heading",
    "Restaura des d’una còpia de seguretat",
    "Restaura des d’una còpia de seguretat",
  ],
  ["restore.drive.look_again", "Torna a cercar", "Torna a cercar"],
  [
    "restore.replace_warning",
    "La restauració substitueix la base de dades que ja hi ha al servidor.",
    "La restauració substituïx la base de dades que ja hi ha al servidor.",
  ],
  ["mode_pill.live", "En servei", "En servei"],
  ["handover.heading", "Traspassa el local", "Traspassa el local"],
  ["done.heading", "Configuració completada", "Configuració completada"],
  ["reset.submit", "Restableix aquest servidor", "Restablix este servidor"],
] as const)("looks up the staged setup words for %s", (key, catalan, valencian) => {
  expect(t(key, "ca-ES")).toBe(catalan);
  expect(t(key, "ca-ES-valencia")).toBe(valencian);
});

it.each(["ca-ES", "ca-ES-valencia", "eu-ES"])(
  "names the available reset and restore actions in %s",
  (locale) => {
    expect(t("shell.reset.resetting", locale)).toContain(t("provisioning.reset", locale));
    expect(t("shell.reset.resetting", locale)).toContain(t("reset.submit", locale));
    expect(t("restore.heading", locale)).toBe(t("role.restore.heading", locale));
  },
);

it.each([
  ["en-GB", "this box", "this spare box"],
  ["es-ES", "este servidor", "este servidor de reserva"],
  ["ca-ES", "aquest servidor", "aquest servidor de reserva"],
  ["ca-ES-valencia", "este servidor", "este servidor de reserva"],
  ["gl-ES", "este servidor", "este servidor de reserva"],
] as const)(
  "with no backup file found, names the box whose USB drives were searched and how to search again without mentioning Cloud, in %s",
  (locale, thisBox, thisSpare) => {
    const [box, spare] = (
      ["restore.drive.none_found", "restore.drive.none_found_spare"] as const
    ).map((key) => t(key, locale));
    expect(box!.includes(` ${thisBox}.`)).toBe(true);
    expect(spare!.includes(` ${thisSpare}.`)).toBe(true);
    for (const words of [box, spare]) {
      expect(words).toContain("USB");
      expect(words!.match(/\./g)).toHaveLength(2);
      expect(words).not.toContain("Cloud");
      expect(words).toContain(t("restore.drive.look_again", locale));
    }
  },
);

it.each(["ca-ES", "ca-ES-valencia", "eu-ES"])(
  "names the action to go back when the main box answers in %s",
  (locale) => {
    expect(t("handover.emergency.main_answering_body", locale)).toContain(
      t("handover.emergency.leave", locale),
    );
  },
);

it.each([
  ["ca-ES", "Treu del local", "Esborra i treu del local"],
  ["ca-ES-valencia", "Trau del local", "Esborra i trau del local"],
] as const)(
  "names the planned dashboard actions in the completed join and switch wording in %s",
  (locale, remove, wipe) => {
    expect(t("done.joining.ended_status", locale)).toContain(remove);
    expect(t("handover.emergency.done_action", locale)).toBe(wipe);
    expect(t("done.joining.ended_help", locale)).toContain("pàgina Servidors");
    expect(t("handover.emergency.done_servers", locale)).toBe("pàgina Servidors");
    expect(t("done.joining.lost_link", locale)).toBe("pàgina Servidors");
  },
);

it("says in every language that a box with an older version cannot join", () => {
  const told = ["es-ES", "eu-ES", "gl-ES", "ca-ES", "ca-ES-valencia"].map(
    (locale) =>
      `${t("done.joining.older_heading", locale)}. ${t("done.joining.copy_older", locale)} ${t("done.joining.older_guide", locale)}`,
  );
  expect(told).toEqual([
    "Este servidor no se puede unir. Este servidor tiene una versión de Waitron más antigua que la del servidor principal, así que no se puede unir. Instala en este servidor la versión del servidor principal y vuelve a unirlo. Cómo instalar Waitron",
    "Waitron zerbitzari honek ezin du bat egin. Zerbitzari honen Waitron bertsioa zerbitzari nagusiarena baino zaharragoa da, eta ezin du bat egin. Instalatu hemen zerbitzari nagusiaren Waitron bertsioa eta egin bat berriro. Nola instalatu Waitron",
    "Este servidor non se pode incorporar. Este servidor ten unha versión de Waitron máis antiga que a do servidor principal, polo que non se pode incorporar. Instala neste servidor a versión do servidor principal e volve incorporalo. Como instalar Waitron",
    "Aquest servidor no es pot incorporar. Aquest servidor té una versió de Waitron més antiga que la del servidor principal i no es pot incorporar. Instal·la la versió del servidor principal en aquest servidor i torna a incorporar-lo. Com instal·lar Waitron",
    "Este servidor no es pot incorporar. Este servidor té una versió de Waitron més antiga que la del servidor principal i no es pot incorporar. Instal·la la versió del servidor principal en este servidor i torna a incorporar-lo. Com instal·lar Waitron",
  ]);
});

it("previews the Basque key field without changing the pack or declaration language", () => {
  const previous = currentLocale();
  try {
    setLocale("eu-ES");
    const words = masterKeyFieldWords();
    expect(words).toBe(sharedKeyWords("eu-ES"));
    expect(words.label).toBe("Gako nagusia");
    expect(words.wrongKey("2026-12-25")).toContain("2026-12-25");
    expect(words.elsewhere(42)).toContain("42");
    expect(wordsLanguage()).toBe("en");
    setLocale("gl-ES");
    expect(wordsLanguage()).toBe("gl-ES");
  } finally {
    setLocale(previous);
  }
});

it("identifies the Waitron box in the Basque setup heading and reset action", () => {
  expect(t("provisioning.heading", "eu-ES")).toBe("Waitron zerbitzari hau konfiguratzen");
  expect(t("provisioning.reset", "eu-ES")).toBe("Berrezarri Waitron zerbitzari hau");
});

it.each([
  "emergency.source_contact",
  "emergency.source_contact_unknown",
  "emergency.status_source_recent",
  "shell.bucket.state_missing",
] as const)("identifies the previous box in Basque for %s", (key) => {
  expect(t(key, "eu-ES")).toMatch(/aurreko (Waitron )?zerbitzaria/i);
});

it("does not attribute the write to a particular box in Basque", () => {
  expect(t("old_box.wrote_at", "eu-ES")).toContain("Lokal honetako zerbitzari bat");
});

it("distinguishes the replacement box from a spare in Basque restore confirmations", () => {
  for (const key of ["successor.gone", "shell.restore.successor_unconfirmed"] as const) {
    expect(t(key, "eu-ES")).toMatch(/lekua hartu duen Waitron zerbitzaria/i);
  }
  expect(t("mode.join_spare.heading", "eu-ES")).toBe("Egin bat ordezko gisa");
});

it("keeps wiping the old box optional after an emergency switch", () => {
  expect(t("handover.emergency.done_afterwards", "eu-ES")).toContain("aukera dezakezu");
});

it.each([
  ["en-GB", "Live backup"],
  ["es-ES", "Copia en directo"],
  ["ca-ES", "Còpia en directe"],
  ["ca-ES-valencia", "Còpia en directe"],
  ["gl-ES", "Copia en directo"],
  ["eu-ES", "Zuzeneko kopia"],
])("names the live backup in %s", (locale, name) => {
  expect(t("restore.facts.live_backup", locale)).toBe(name);
});

it.each([
  [
    "en-GB",
    "Practice sales are never sent to the tax agency.",
    "Nothing is sent to the tax agency",
  ],
  ["es-ES", "Las ventas de práctica nunca se envían a la AEAT.", "No se envía nada a la AEAT"],
  [
    "ca-ES",
    "Les vendes de pràctica no s’envien mai a l’Agència Tributària.",
    "No s’envia res a l’Agència Tributària",
  ],
  [
    "ca-ES-valencia",
    "Les vendes de pràctica no s’envien mai a l’Agència Tributària.",
    "No s’envia res a l’Agència Tributària",
  ],
  ["gl-ES", "As vendas de práctica nunca se envían á AEAT.", "Non se envía nada á AEAT"],
  [
    "eu-ES",
    "Praktikako salmentak ez zaizkio inoiz bidaltzen Zerga Agentziari.",
    "Ez zaio ezer bidaltzen Zerga Agentziari",
  ],
])(
  "says in %s that practice sales are never sent, and in Demo that nothing is",
  (locale, practice, nothing) => {
    expect(t("mode.prepare.copy", locale).endsWith(` ${practice}`)).toBe(true);
    expect(t("mode.demo.copy", locale)).toContain(nothing);
  },
);

it.each([
  ["shell.venue_error.other", "acceptat estes dades"],
  ["admin.cloud_expired", "Este servidor"],
  ["venue.error.registered_same_refused", "Introduïx"],
  ["venue.address_lookup.unavailable", "emplenar esta adreça"],
  ["shell.first_setup.attempt_invalid", "guardar"],
  ["shell.first_setup.attempt_invalid", "carregar esta pàgina"],
] as const)("uses Valencian wording for %s including %s", (key, words) => {
  expect(t(key, "ca-ES-valencia")).toContain(words);
});

it.each([
  ["ca-ES", "a partir de les {retryAt}", "posteriors al {time}"],
  ["ca-ES-valencia", "a partir de les {retryAt}", "posteriors al {time}"],
  ["gl-ES", "despois das {retryAt}", "posteriores ao {time}"],
])(
  "uses the time for join limits and the full date for missing sales in %s",
  (locale, retry, loss) => {
    expect(t("connect.refusal.join_full", locale)).toContain(retry);
    expect(t("restore.facts.missing", locale)).toContain(loss);
  },
);

it.each([
  ["ca-ES", "no es podria reiniciar", "i torna-ho a provar, o tria"],
  ["ca-ES-valencia", "no es podria reiniciar", "i torna-ho a provar, o tria"],
  ["gl-ES", "non podería reiniciarse", "e téntao de novo, ou escolle"],
  ["eu-ES", "ezin izango litzatekeelako berrabiarazi", "eta saiatu berriro, edo aukeratu"],
])(
  "distinguishes a restart check from a retry after installing Waitron in %s",
  (locale, check, retry) => {
    expect(t("shell.adopt.setting_unusable", locale)).toContain(check);
    for (const source of ["restore", "bucket", "cloud"] as const) {
      expect(t(`shell.${source}.other_version`, locale)).toContain(retry);
    }
  },
);

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "names the review action after the 11-minute wait in %s",
  (locale) => {
    const warning = t("cloud_restore.recent", locale);
    expect(warning).toContain("11");
    expect(warning).toContain(t("restore.preview_action", locale));
  },
);

it("uses the Spanish backup location name for an incompatible backup", () => {
  expect(t("shell.bucket.other_version", "es-ES")).toContain("ubicación de la copia de seguridad");
});
