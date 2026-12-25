import { expect, it } from "vitest";
import {
  customerCopyReadme,
  invoiceCustomerReadme,
  personalDataReadme,
} from "../personal-data-readme.js";
import { ATTENDANCE_PDF_WORDS } from "./attendance-export-pdf.js";
import { PERSONAL_DATA_README_WORDS } from "./personal-data-readme.js";

function expectNoCatalanOnlyForms(text: string): void {
  for (const catalanOnly of [
    /\btenir\b/u,
    /\bcadascun/u,
    /\bmantenir\b/u,
    /\b(?:afeg|serv|substitu|proteg|ofer|cobr|atribu)eix/u,
    /\btev[ae]s?\b/u,
    /\baquest/u,
    /\bservei\b/u,
    /\bdues\b/u,
    / a [\w-]+\.(json|pdf|xlsx)\b/u,
  ])
    expect(text).not.toMatch(catalanOnly);
}

it("describes signed drawer amounts and the recorded payment outcome time in Spanish", () => {
  const readme = personalDataReadme({
    language: "es",
    venue: "Example Bar",
    person: "Martha",
    date: "2026-11-22",
    files: ["actions.json"],
  });
  expect(readme).toContain("Las salidas de efectivo llevan un signo menos.");
  expect(readme).toContain("lo que se retiró para el banco como un importe positivo o cero.");
  expect(readme).toContain("cuándo consta que se recibió o falló el pago.");
});

it.each([
  [
    "en",
    "today’s menu name",
    "created covers publishing, scheduling and edits to a live menu",
    "the time of the original creation or the cancellation",
    "keeps the original author and time",
    "when you created it",
  ],
  [
    "es",
    "el nombre actual de la carta",
    "created abarca la publicación, la programación y los cambios en una carta publicada",
    "la hora de creación original o la de cancelación",
    "conserva la autoría y la hora originales",
    "cuándo la creaste",
  ],
] as const)(
  "explains menu and booking entries in %s",
  (language, menuName, action, original, replacement, created) => {
    const readme = personalDataReadme({
      language,
      venue: "Example Bar",
      person: "Martha",
      date: "2026-11-22",
      files: ["menu-publications.json", "bookings-created.json"],
    });
    expect(readme).toContain("- menu-publications.json: ");
    expect(readme).toContain(menuName);
    expect(readme).toContain(action);
    expect(readme).toContain(original);
    expect(readme).toContain(replacement);
    expect(readme).toContain("- bookings-created.json: ");
    expect(readme).toContain(created);
  },
);

it.each([
  [
    "en",
    "refunds you authorised or confirmed",
    "dishes credited to you",
    "last parked",
    "can also appear in actions.json",
  ],
  [
    "es",
    "devoluciones que autorizaste o confirmaste",
    "platos que se te atribuyeron",
    "por última vez",
    "también puede aparecer en actions.json",
  ],
] as const)(
  "describes payments, credits and the last park in %s",
  (language, refunds, credits, park, overlap) => {
    const readme = personalDataReadme({
      language,
      venue: "Example Bar",
      person: "Ana",
      date: "2026-12-20",
      files: ["payment-actions.json", "adjustment-credits.json", "service-actions.json"],
    });
    for (const phrase of [refunds, credits, park, "staff-actions.json", overlap])
      expect(readme).toContain(phrase);
  },
);

it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "describes drawer, menu, booking and payment entries in %s in its own words",
  (language) => {
    const files = [
      "actions.json",
      "menu-publications.json",
      "bookings-created.json",
      "payment-actions.json",
      "adjustment-credits.json",
      "service-actions.json",
    ];
    const readme = personalDataReadme({
      language,
      venue: "Example Bar",
      person: "Ana",
      date: "2026-12-20",
      files,
    });
    for (const name of files) {
      const words = PERSONAL_DATA_README_WORDS[language].files[name]!;
      expect(readme).toContain(`- ${name}: ${words.holds} ${words.use}`);
      for (const other of ["en", "es"] as const)
        expect(words.holds, `${name} against ${other}`).not.toBe(
          PERSONAL_DATA_README_WORDS[other].files[name]!.holds,
        );
    }
    expect(PERSONAL_DATA_README_WORDS[language].files["menu-publications.json"]!.holds).toContain(
      "created",
    );
  },
);

it.each([
  [
    "en",
    "A manager or admin can download a configuration export that holds, under your name, the editions you published that are on sale and those you scheduled that are still waiting, including after you leave.",
  ],
  [
    "es",
    "Un encargado o un administrador puede descargar una exportación de la configuración que contiene, a tu nombre, las ediciones que publicaste y siguen a la venta y las que programaste y siguen pendientes, también después de que te vayas.",
  ],
  [
    "ca-ES",
    "Un encarregat o un administrador pot descarregar una exportació de la configuració que conté, al teu nom, les edicions que vas publicar i continuen a la venda i les que vas programar i continuen pendents, també després que te’n vagis.",
  ],
  [
    "ca-ES-valencia",
    "Un encarregat o un administrador pot descarregar una exportació de la configuració que conté, al teu nom, les edicions que vas publicar i continuen a la venda i les que vas programar i continuen pendents, també després que te’n vages.",
  ],
  [
    "gl-ES",
    "Un responsable ou administrador pode descargar unha exportación da configuración coas edicións ao teu nome que seguen á venda ou programadas, mesmo despois de que deixes de traballar no local.",
  ],
] as const)(
  "says in %s that a configuration export holds the person's editions",
  (language, line) => {
    const readme = personalDataReadme({
      language,
      venue: "Example Bar",
      person: "Ana",
      date: "2026-12-25",
      files: ["menu-publications.json"],
    });
    expect(readme.split("\n")).toContain(`- ${line}`);
  },
);

it("writes the Valencian README in Valencian forms throughout", () => {
  const files = Object.keys(PERSONAL_DATA_README_WORDS["ca-ES-valencia"].files);
  const readme = personalDataReadme({
    language: "ca-ES-valencia",
    venue: "Example Bar",
    person: "Ana",
    date: "2026-12-20",
    files,
  });
  for (const phrase of [
    "que van tindre un ajust",
    "Un plat també pot aparéixer en staff-actions.json.",
    "també pot aparéixer en actions.json.",
    "quantes n’hi ha de cada tipus; de cada una, el número de factura",
    "un descompte d’un import); de cada un, quan va passar",
    "si es va mantindre el cobrament",
    "una correcció s’afig com a entrada nova.",
    "L’edició que la substituïx té un número nou",
    "les teues accions en comandes",
  ])
    expect(readme).toContain(phrase);
  expectNoCatalanOnlyForms(readme);
});

it("writes the invoice customer's Valencian README in Valencian forms throughout", () => {
  expectNoCatalanOnlyForms(
    invoiceCustomerReadme({
      language: "ca-ES-valencia",
      venue: "Example Bar",
      customer: "Ana",
      date: "2026-12-20",
      privacyNoticeUrl: "https://example.test/privacy",
      anyTaxRecord: true,
      anyEmail: true,
    }),
  );
});

const copyInput = {
  venue: "Example Bar",
  customer: "Ana",
  date: "2026-12-25",
  files: ["customer.json", "invoices.json", "invoices/F-1.pdf", "receipts/S-1.pdf"],
  anyStaffNotes: true,
  anyTaxRecord: true,
  anyEmail: true,
  leftOut: true,
};

it("writes the Valencian README of a customer's copy in Valencian forms throughout", () => {
  expectNoCatalanOnlyForms(customerCopyReadme({ ...copyInput, language: "ca-ES-valencia" }));
});

it.each([
  ["en", "somebody else"],
  ["es", "otra persona"],
  ["ca-ES", "una altra persona"],
  ["ca-ES-valencia", "una altra persona"],
  ["gl-ES", "outra persoa"],
] as const)("describes in %s only what a customer's copy holds", (language, somebodyElse) => {
  const whole = customerCopyReadme({ ...copyInput, language });
  const parts = ["- receipts/: ", "- invoices.json: ", "- invoices/: ", "taxRecord", "staffNotes"];
  for (const part of ["- customer.json: ", ...parts, somebodyElse]) expect(whole).toContain(part);
  const least = customerCopyReadme({
    ...copyInput,
    language,
    files: ["customer.json"],
    anyStaffNotes: false,
    anyTaxRecord: false,
    anyEmail: false,
    leftOut: false,
  });
  expect(least).toContain("- customer.json: ");
  for (const part of [...parts, somebodyElse]) expect(least).not.toContain(part);
});

it("writes the working-time PDF's Valencian words in Valencian forms throughout", () => {
  const words = ATTENDANCE_PDF_WORDS["ca-ES-valencia"];
  expectNoCatalanOnlyForms(
    [
      words.title,
      words.period("2026-12-01", "2027-01-01"),
      words.continued("Fitxatges"),
      words.unavailableCharacters,
      words.page(2, 3),
    ].join("\n"),
  );
});

it.each([
  ["en", "reopened bills", "one entry per role", "master key"],
  ["es", "cuentas reabiertas", "una entrada por cada papel", "clave maestra"],
  ["ca-ES", "comptes reoberts", "una entrada per cada paper", "clau mestra"],
  ["ca-ES-valencia", "comptes reoberts", "una entrada per cada paper", "clau mestra"],
  ["gl-ES", "contas reabertas", "unha entrada por cada papel", "chave mestra"],
] as const)("explains bill roles and key creation in %s", (language, bills, roles, key) => {
  const read = (file: string) =>
    personalDataReadme({
      language,
      venue: "Example Bar",
      person: "Ana",
      date: "2026-12-20",
      files: [file],
    });
  expect.soft(read("service-actions.json")).toContain(bills);
  expect.soft(read("service-actions.json")).toContain(roles);
  expect.soft(read("staff-actions.json")).toContain(key);
});

it.each([
  ["en", "you requested", "emergency"],
  ["es", "solicitaste", "emergencia"],
  ["ca-ES", "vas demanar", "emergència"],
  ["ca-ES-valencia", "vas demanar", "emergència"],
  ["gl-ES", "solicitaches", "emerxencia"],
] as const)("explains sent transfers and handovers in %s", (language, sent, emergency) => {
  const files = PERSONAL_DATA_README_WORDS[language].files;
  expect(files["department-transfers.json"]!.holds).toContain(sent);
  expect(files["handover-activations.json"]!.holds).toContain(emergency);
});
