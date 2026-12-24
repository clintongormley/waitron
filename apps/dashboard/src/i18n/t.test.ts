import { afterEach, beforeEach, expect, it } from "vitest";
import { currentLocale, fill, setLocale, subscribeLocale, t } from "./t.js";
import { catalogues, en, es } from "./strings.js";
import { codeMessage } from "./codes.js";

let previousLocale: string;
beforeEach(() => {
  previousLocale = currentLocale();
  setLocale("es-ES");
});
afterEach(() => setLocale(previousLocale));

it("resolves an English base key to Spanish", () => {
  expect(t("action.save", "es-ES")).toBe("Guardar");
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia"])(
  "names the view-only choice in kitchen help in %s",
  (locale) => {
    expect(t("device_profiles.kitchen_help", locale)).toContain(
      t("device_profiles.kitchen_choice.pass_monitor", locale),
    );
  },
);

it("falls back to the English base when a locale lacks the key", () => {
  expect(t("action.save", "en")).toBe("Save");
});

it("falls back to the English base for an unknown locale", () => {
  expect(t("action.save", "fr")).toBe("Save");
});

it("names the box address in a Valencian passkey refusal", () => {
  expect(codeMessage("passkey.wrong_address", "ca-ES-valencia", { address: "box.example" })).toBe(
    "Les claus d’accés del servidor en box.example no es poden usar en esta adreça.",
  );
});

it("uses the same Valencian Courses name in navigation and headings", () => {
  expect(t("kitchen.courses_title", "ca-ES-valencia")).toBe(t("nav.courses", "ca-ES-valencia"));
});

it.each(["ca-ES", "ca-ES-valencia"])("uses Comandes for the Orders heading in %s", (locale) => {
  expect(t("orders.title", locale)).toBe("Comandes");
  expect(t("orders.title", locale)).toBe(t("nav.orders", locale));
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "describes the administrator sign-in consequence consistently in %s",
  (locale) => {
    expect(t("invoice_customer.not_permitted", locale)).toMatch(
      /Iniciar la sessió com a administrador tanca la sessió actual\.$/,
    );
  },
);

it.each([
  ["ca-ES", "aquest"],
  ["ca-ES-valencia", "este"],
])("says how many invoices include the identifier in %s", (locale, identifier) => {
  expect(t("invoice_customer.count_one", locale)).toBe(
    `1 factura completa inclou ${identifier} identificador.`,
  );
  expect(t("invoice_customer.count", locale)).toBe(
    `{count} factures completes inclouen ${identifier} identificador.`,
  );
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "matches Products actions to their create dialog headings in %s",
  (locale) => {
    const pairs = [
      ["units.create", "editor.add_unit"],
      ["extras.create", "editor.create_extra_list"],
      ["options.create", "editor.create_option_list"],
    ] as const;
    for (const [heading, action] of pairs) {
      expect(t(heading, locale), heading).toBe(t(action, locale).replace(/…$/, ""));
    }
  },
);

it.each([
  ["ca-ES", "Sense unitat"],
  ["ca-ES-valencia", "Sense unitat"],
  ["es-ES", "Sin unidad"],
])("names the absence of a unit consistently in Products and Units in %s", (locale, words) => {
  expect(t("editor.unit_each", locale)).toBe(words);
  expect(t("editor.unit_chooser_each", locale)).toBe(words);
  expect(t("units.change_unit_each", locale)).toBe(words);
});

it.each([
  ["en-GB", "1 product is sold in this unit.", "2 products are sold in this unit."],
  ["es-ES", "Se vende 1 producto en esta unidad.", "Se venden 2 productos en esta unidad."],
  ["ca-ES", "Es ven 1 producte en aquesta unitat.", "Es venen 2 productes en aquesta unitat."],
  ["ca-ES-valencia", "Es ven 1 producte en esta unitat.", "Es venen 2 productes en esta unitat."],
])("says why a unit cannot be deleted in %s", (locale, singular, plural) => {
  expect(t("units.delete_in_use_one", locale)).toBe(singular);
  expect(t("units.delete_in_use", locale).replace("{count}", "2")).toBe(plural);
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "words the saved timing warning and product counts in %s",
  (locale) => {
    expect(t("courses.warn_after", locale)).toBe(
      "En espera · avisa si no s’envia {n} min després de servir els plats anteriors",
    );
    expect(t("courses.product_count_one", locale)).toBe("{count} producte");
    expect(t("courses.product_count", locale)).toBe("{count} productes");
  },
);

it.each([
  ["ca-ES", "En espera · avisa quan se serveixin els plats anteriors"],
  ["ca-ES-valencia", "En espera · avisa quan se servisquen els plats anteriors"],
])("words the immediate timing warning in %s", (locale, words) => {
  expect(t("courses.warn_at_once", locale)).toBe(words);
});

it.each([
  [
    "en-GB",
    "Built-in units can't be edited or deleted.",
    "Your own units can.",
    "1 product",
    "2 products",
  ],
  [
    "es-ES",
    "Las unidades integradas no se pueden editar ni eliminar.",
    "Las tuyas sí.",
    "1 producto",
    "2 productos",
  ],
  [
    "ca-ES",
    "Les unitats integrades no es poden editar ni eliminar.",
    "Les vostres, sí.",
    "1 producte",
    "2 productes",
  ],
  [
    "ca-ES-valencia",
    "Les unitats integrades no es poden editar ni eliminar.",
    "Les vostres, sí.",
    "1 producte",
    "2 productes",
  ],
  [
    "gl-ES",
    "As unidades integradas non se poden editar nin eliminar.",
    "As túas si.",
    "1 produto",
    "2 produtos",
  ],
])(
  "words the fixed built-in units and the products count in %s",
  (locale, fixed, own, one, many) => {
    expect.soft(codeMessage("unit.built_in", locale)).toBe(fixed);
    expect.soft(t("units.help", locale)).toBe(`${fixed} ${own}`);
    expect.soft(t("units.products_one", locale)).toBe(one);
    expect.soft(t("units.products_many", locale).replace("{count}", "2")).toBe(many);
  },
);

it.each(["ca-ES", "ca-ES-valencia"])(
  "starts with the connection step and calls the till caixa in Card readers in %s",
  (locale) => {
    expect.soft(t("payments.connect_provider_body", locale)).toMatch(/^Connecta /);
    expect.soft(t("payments.prints_own_slip_hint", locale)).toMatch(/\bcaixa\b/);
  },
);

it.each(["ca-ES", "ca-ES-valencia"])("uses the on-screen action labels in help in %s", (locale) => {
  expect(t("courses.timing_help", locale)).toContain(`«${t("courses.fire_now", locale)}»`);
  expect(t("courses.timing_help", locale)).toContain(`«${t("courses.fire_any_time", locale)}»`);
});

it.each(["ca-ES", "ca-ES-valencia"])("explains who can send held dishes in %s", (locale) => {
  expect(t("courses.timing_help", locale)).toMatch(
    /El personal de sala pot tocar «[^»]+» .* enviar els plats en espera\./,
  );
});

it("explains in Valencian why a started VAT change cannot be removed", () => {
  expect(
    codeMessage("product.takeaway_vat_change_gone", "ca-ES-valencia", { reason: "started" }),
  ).toBe("El canvi ja ha començat i no es pot traure.");
});

it.each([
  ["en", "You are not logged in."],
  ["es", "No has iniciado sesión."],
  ["ca-ES", "No has iniciat la sessió."],
  ["ca-ES-valencia", "No has iniciat la sessió."],
  ["gl-ES", "Non iniciaches sesión."],
])("says the person is signed out in %s", (locale, words) => {
  expect(codeMessage("management_session.required", locale)).toBe(words);
});

it("keeps the Valencian wording for a handover after settings changed", () => {
  expect(codeMessage("handover.settings_changed", "ca-ES-valencia")).toBe(
    "Els ajustos d’este servidor han canviat durant el traspàs.",
  );
});

it.each([
  ["devices.returning_hint_profile_deleted", "per a tornar-lo a afegir"],
  ["devices.delete_join_request", "per a tornar-hi"],
  ["devices.err_equipment_held", "{device} l’està usant"],
  ["device_profiles.capability.close-deferred", "per a cobrar-los més avant"],
] as const)("keeps the Valencian wording for %s", (key, wording) => {
  expect(t(key, "ca-ES-valencia")).toContain(wording);
});

it.each([
  ["ca-ES", "La pantalla inicial desada no està disponible."],
  ["ca-ES-valencia", "La pantalla inicial guardada no està disponible."],
] as const)("reports the saved profile's kitchen and opening state in %s", (locale, opening) => {
  expect
    .soft(t("device_profiles.till.stored_pass_actions", locale))
    .toBe("Les accions del passe continuen activades.");
  expect(t("device_profiles.till.stored_opening", locale)).toBe(opening);
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "distinguishes the interactive Pass from its view-only screen in %s",
  (locale) => {
    expect(t("device_profiles.kitchen_screen.pass", locale)).toBe("Passe");
    expect(t("device_profiles.kitchen_screen.pass_monitor", locale)).toBe(
      "Pantalla del passe (només consulta)",
    );
  },
);

it.each([
  ["en", "That number did not match, so the request was refused."],
  ["es", "Ese número no coincide, así que se rechazó la solicitud."],
  ["ca-ES", "El número no coincideix i s’ha rebutjat la sol·licitud."],
  ["ca-ES-valencia", "El número no coincidix i s’ha rebutjat la sol·licitud."],
  ["gl-ES", "O número non coincidiu e rexeitouse a solicitude."],
])("says only what failed after a wrong pairing number in %s", (locale, message) => {
  expect(codeMessage("device.join_mismatch", locale)).toBe(message);
});

it.each([
  ["en", "Tap the number the print agent is showing."],
  ["es", "Pulsa el número que muestra el agente de impresión."],
  ["ca-ES", "Toca el número que es mostra a l’agent d’impressió."],
  ["ca-ES-valencia", "Toca el número que es mostra a l’agent d’impressió."],
  ["gl-ES", "Toca o número que amosa o axente de impresión."],
])("ends the print agent's number prompt with a full stop in %s", (locale, prompt) => {
  expect(t("printers.join_match_prompt", locale)).toBe(prompt);
});

it("calls what the Demo printer printed the same in its failed load as in its button in Galician", () => {
  expect(t("demo_printer.refresh", "gl-ES")).toBe("Actualiza as impresións");
  expect(t("demo_printer.load_failed", "gl-ES")).toBe("Non se puideron cargar as impresións.");
});

it.each([
  ["ca-ES", "El perfil d’aquest dispositiu no permet aquesta acció."],
  ["ca-ES-valencia", "El perfil d’este dispositiu no permet esta acció."],
])("states what the current profile disallows in %s", (locale, message) => {
  expect(codeMessage("device.forbidden_action", locale)).toBe(message);
});

it.each([
  ["ca-ES", "El servidor no ha fet el canvi perquè no confia en l’adreça d’aquesta pàgina."],
  ["ca-ES-valencia", "El servidor no ha fet el canvi perquè no confia en l’adreça d’esta pàgina."],
])("says why the box refused a change from this page in %s", (locale, message) => {
  expect(codeMessage("management.origin_refused", locale)).toBe(message);
});

it.each([
  ["ca-ES", "La llista de servidors d’aquest local és plena (6 servidors)."],
  ["ca-ES-valencia", "La llista de servidors d’este local està plena (6 servidors)."],
] as const)("shows the full Servers list and its limit in %s", (locale, expected) => {
  expect(codeMessage("mirror.membership_full", locale, { limit: 6 })).toBe(expected);
});

it.each([
  ["ca-ES", "Només es poden copiar les dades a un lloc alhora."],
  ["ca-ES-valencia", "Només es poden copiar les dades en un lloc alhora."],
] as const)("names the spare box's copy in %s", (locale, limit) => {
  const message = codeMessage("backup.spare_stream_active", locale);
  expect(message).toContain("un servidor de reserva per a la còpia contínua.");
  expect(message.endsWith(limit)).toBe(true);
});

it.each([
  [
    "ca-ES",
    "El servidor s’ha reiniciat abans que les factures corresponents a {month} estiguessin a punt.",
  ],
  [
    "ca-ES-valencia",
    "El servidor s’ha reiniciat abans que les factures corresponents a {month} estigueren a punt.",
  ],
])(
  "names the failed invoice preparation and unconfirmed menu schedule in the %s notices",
  (locale, restarted) => {
    expect(t("tax_office.notice_failed", locale)).toBe(
      "No s’han pogut preparar les factures corresponents a {month}.",
    );
    expect(t("tax_office.notice_restarted", locale)).toBe(restarted);
    expect(t("menus.schedule_not_saved", locale)).toBe(
      "No s’ha confirmat el canvi de programació de {name}.",
    );
  },
);

it("names an invoice link in Valencian", () => {
  expect(t("tax_office.open_label", "ca-ES-valencia")).toBe("Obri la factura {number}");
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "names the email page in permission help and invitation recovery in %s",
  (locale) => {
    const emailPage = t("nav.email", locale);
    expect(t("permission.node.manage.help", locale)).toContain(emailPage);
    expect(t("staff.invitation_unconfigured", locale)).toContain(emailPage);
    expect(t("staff.invitation_reset_throttled", locale)).toContain(emailPage);
  },
);

it("uses Valencian reset wording after a throttled invitation", () => {
  expect(t("staff.invitation_reset_throttled", "ca-ES-valencia")).toContain(
    "S’ha restablit l’accés",
  );
});

it.each([
  ["person.reset_pin", "Restablix el PIN"],
  ["person.reset_login", "Restablix l’accés"],
  ["person.set_password", "Definix la contrasenya"],
  ["permission.fiscal.remedy", "Corregix els enviaments fiscals"],
  [
    "servers.self_reset_keeps",
    "El servidor conserva el certificat. Es reinicia i obri la configuració inicial.",
  ],
  [
    "servers.self_reset_environment",
    "Ací només es poden restablir servidors en mode Demostració o Preparació.",
  ],
  ["backup_check.success", "La còpia del {date} s’obri amb la clau mestra."],
] as const)("keeps the Valencian wording for %s", (key, label) => {
  expect(t(key, "ca-ES-valencia")).toBe(label);
});

it.each([
  ["ca-ES", "només veuràs"],
  ["ca-ES-valencia", "només voràs"],
])("describes the limited invoice-only view in %s", (locale, restriction) => {
  expect(t("permission.invoice.inspect.help", locale)).toContain(
    `${restriction} ${t("nav.invoices", locale)}`,
  );
});

it("defaults to the module locale when none is passed", () => {
  expect(t("action.save")).toBe("Guardar");
  setLocale("en");
  expect(currentLocale()).toBe("en");
  expect(t("action.save")).toBe("Save");
});

it("notifies subscribers on setLocale and stops after unsubscribe", () => {
  let calls = 0;
  const off = subscribeLocale(() => {
    calls += 1;
  });
  setLocale("en-GB");
  expect(calls).toBe(1);
  off();
  setLocale("es-ES");
  expect(calls).toBe(1);
});

it("titles the Sales tender section by device in English and Spanish", () => {
  expect(t("sales.tender_title", "en")).toBe("Tender by device");
  expect(t("sales.tender_title", "es-ES")).toBe("Cobros por dispositivo");
});

it("names the device kinds in English and Spanish", () => {
  expect(en["device_profiles.kind.pos"]).toBe("Till, phone or tablet");
  expect(es["device_profiles.kind.pos"]).toBe("Caja, teléfono o tableta");
  expect(en["device_profiles.kind.kds"]).toBe("Kitchen screen");
  expect(es["device_profiles.kind.kds"]).toBe("Pantalla de cocina");
});

it("heads the Sales screen's tender column Device, because a sale's origin is a device", () => {
  expect(en["sales.device"]).toBe("Device");
  expect(es["sales.device"]).toBe("Dispositivo");
});

it("calls the Structure tab's picker button Add products in English and Spanish", () => {
  expect(en["sections.add_products"]).toBe("Add products");
  expect(es["sections.add_products"]).toBe("Añadir productos");
});

const VALENCIAN_WORDS: Readonly<Record<string, string>> = {
  "printers.move_stuck_it": "Imprimix en…",
  "printers.move_stuck_all": "Imprimix {count} en…",
};

it.each([
  [
    "orders.detail.corrective_invoice",
    "Invoice correction",
    "Corrección de factura",
    "Correcció de factura",
  ],
  [
    "orders.detail.corrective_receipt",
    "Receipt correction",
    "Corrección de ticket",
    "Correcció de tiquet",
  ],
  [
    "orders.detail.cancellation_invoice",
    "Cancellation invoice",
    "Factura de anulación",
    "Factura d’anul·lació",
  ],
  [
    "orders.detail.cancellation_receipt",
    "Cancellation receipt",
    "Ticket de anulación",
    "Tiquet d’anul·lació",
  ],
  [
    "orders.detail.replacement_receipt",
    "Replacement receipt correction",
    "Corrección de ticket por sustitución",
    "Correcció de tiquet per substitució",
  ],
  [
    "orders.detail.replacement_invoice",
    "Replacement invoice correction",
    "Corrección de factura por sustitución",
    "Correcció de factura per substitució",
  ],
  ["orders.detail.rung_by", "Rung by {name}", "por {name}", "per {name}"],
  ["orders.print_document.receipt", "Receipt", "Ticket", "Tiquet"],
  [
    "printers.job_corrective_invoice",
    "Invoice correction",
    "Corrección de factura",
    "Correcció de factura",
  ],
  [
    "printers.job_corrective_receipt",
    "Receipt correction",
    "Corrección de ticket",
    "Correcció de tiquet",
  ],
  [
    "printers.job_cancellation_invoice",
    "Cancellation invoice",
    "Factura de anulación",
    "Factura d’anul·lació",
  ],
  [
    "printers.job_cancellation_receipt",
    "Cancellation receipt",
    "Ticket de anulación",
    "Tiquet d’anul·lació",
  ],
  [
    "printers.job_replacement_invoice",
    "Replacement invoice correction",
    "Corrección de factura por sustitución",
    "Correcció de factura per substitució",
  ],
  [
    "printers.job_replacement_receipt",
    "Replacement receipt correction",
    "Corrección de ticket por sustitución",
    "Correcció de tiquet per substitució",
  ],
  [
    "printers.move_corrective_invoice_one",
    "invoice correction",
    "corrección de factura atascada",
    "correcció de factura encallada",
  ],
  [
    "printers.move_corrective_invoice_many",
    "invoice corrections",
    "correcciones de factura atascadas",
    "correccions de factura encallades",
  ],
  [
    "printers.move_corrective_receipt_one",
    "receipt correction",
    "corrección de ticket atascada",
    "correcció de tiquet encallada",
  ],
  [
    "printers.move_corrective_receipt_many",
    "receipt corrections",
    "correcciones de ticket atascadas",
    "correccions de tiquet encallades",
  ],
  [
    "printers.move_cancellation_invoice_one",
    "cancellation invoice",
    "factura de anulación atascada",
    "factura d’anul·lació encallada",
  ],
  [
    "printers.move_cancellation_invoice_many",
    "cancellation invoices",
    "facturas de anulación atascadas",
    "factures d’anul·lació encallades",
  ],
  [
    "printers.move_cancellation_receipt_one",
    "cancellation receipt",
    "ticket de anulación atascado",
    "tiquet d’anul·lació encallat",
  ],
  [
    "printers.move_cancellation_receipt_many",
    "cancellation receipts",
    "tickets de anulación atascados",
    "tiquets d’anul·lació encallats",
  ],
  [
    "printers.move_replacement_invoice_one",
    "replacement invoice correction",
    "corrección de factura por sustitución atascada",
    "correcció de factura per substitució encallada",
  ],
  [
    "printers.move_replacement_invoice_many",
    "replacement invoice corrections",
    "correcciones de factura por sustitución atascadas",
    "correccions de factura per substitució encallades",
  ],
  [
    "printers.move_replacement_receipt_one",
    "replacement receipt correction",
    "corrección de ticket por sustitución atascada",
    "correcció de tiquet per substitució encallada",
  ],
  [
    "printers.move_replacement_receipt_many",
    "replacement receipt corrections",
    "correcciones de ticket por sustitución atascadas",
    "correccions de tiquet per substitució encallades",
  ],
  [
    "printers.job_receipt_credit",
    "Credit of a receipt",
    "Abono de un ticket",
    "Abonament d’un tiquet",
  ],
  [
    "printers.move_receipt_credit_one",
    "credit of a receipt",
    "abono de un ticket atascado",
    "abonament d’un tiquet encallat",
  ],
  [
    "printers.move_receipt_credit_many",
    "credits of receipts",
    "abonos de tickets atascados",
    "abonaments de tiquets encallats",
  ],
  ["printers.move_stuck_it", "Print it on…", "Imprimir en…", "Imprimeix a…"],
  [
    "printers.move_stuck_all",
    "Print all {count} on…",
    "Imprimir {count} en…",
    "Imprimeix {count} a…",
  ],
  [
    "returned_invoices.kind_cancellation",
    "Invoice cancelled",
    "Factura anulada",
    "Factura anul·lada",
  ],
  [
    "returned_invoices.kind_correction",
    "Invoice correction",
    "Corrección de factura",
    "Correcció de factura",
  ],
  [
    "returned_invoices.kind_correction_receipt",
    "Receipt correction",
    "Corrección de ticket",
    "Correcció de tiquet",
  ],
  [
    "returned_invoices.kind_cancellation_invoice",
    "Cancellation invoice",
    "Factura de anulación",
    "Factura d’anul·lació",
  ],
  [
    "returned_invoices.kind_cancellation_receipt",
    "Cancellation receipt",
    "Ticket de anulación",
    "Tiquet d’anul·lació",
  ],
  [
    "returned_invoices.kind_replacement_correction_invoice",
    "Replacement invoice correction",
    "Corrección de factura por sustitución",
    "Correcció de factura per substitució",
  ],
  [
    "returned_invoices.kind_replacement_correction_receipt",
    "Replacement receipt correction",
    "Corrección de ticket por sustitución",
    "Correcció de tiquet per substitució",
  ],
  [
    "returned_invoices.kind_receipt_credit",
    "Credit of a receipt",
    "Abono de un ticket",
    "Abonament d’un tiquet",
  ],
  ["returned_invoices.kind_simplified", "Receipt", "Ticket", "Tiquet"],
] as const)(
  "words %s in English, Spanish, Catalan and Valencian",
  (key, english, spanish, catalan) => {
    expect(en[key]).toBe(english);
    expect(es[key]).toBe(spanish);
    if (catalan !== null) {
      expect(t(key, "ca-ES")).toBe(catalan);
      expect(t(key, "ca-ES-valencia")).toBe(VALENCIAN_WORDS[key] ?? catalan);
    }
  },
);

it("registers en-GB as a first-class catalogue entry", () => {
  expect(catalogues["en-GB"]).toBe(en);
});

it("calls restaurant menus cartas in Spanish, keeping the account menu distinct", () => {
  expect(t("menus.menu_prefix", "es-ES")).toBe("Carta: {name}");
  expect(t("menus.include_menu", "es-ES")).toBe("Incluir una carta");
  expect(t("menus.remove_included", "es-ES")).toBe("Quitar de esta carta");
  expect(t("nav.account_menu", "es-ES")).toBe("Menú de cuenta");
});

// Weaker than its name: reads strings.ts's es table and one code message (product.on_live_menu),
// not the rest of codes.ts, alert-messages.ts, domain.ts or any module's catalogue.
it("says menú in Spanish only for an on-screen menu or a set menu, never a restaurant one", () => {
  const menu = /(?<!\p{L})men[úu]s?(?!\p{L})/iu;
  const saysMenu = Object.entries(es)
    .filter(([, text]) => menu.test(text.replace(/\{[^}]*\}/g, "")))
    .map(([key]) => key);
  expect(saysMenu.sort()).toEqual([
    "appearance.colour.surface-raised",
    "content_gaps.kind_set_menu",
    "customer_menu.set_unpublished",
    "kitchen.delete_course_set_menu_lines",
    "kitchen.delete_course_set_menu_lines_one",
    "menus.add_set_menu",
    "menus.choose_set_menu",
    "menus.delete_set_menu_dependant",
    "menus.place_set_menu",
    "menus.set_menu_cannot_add_measured",
    "menus.set_menu_copy_dishes",
    "menus.set_menu_copy_dishes_open",
    "menus.set_menu_delete_product_count",
    "menus.set_menu_delete_product_count_one",
    "menus.set_menu_help",
    "menus.set_menu_help_guide",
    "menus.set_menu_help_label",
    "menus.set_menu_inclusions",
    "menus.set_menu_kind",
    "menus.set_menu_load_error",
    "menus.set_menu_loading",
    "menus.set_menu_name_required",
    "menus.set_menu_name_taken",
    "menus.set_menu_no_copy_source",
    "menus.set_menu_no_dishes",
    "menus.set_menu_no_lines",
    "menus.set_menu_price",
    "menus.set_menu_sources_load_error",
    "menus.set_menu_trail",
    "nav.account_menu",
    "nav.account_menu_person",
    "nav.set_menus",
    "sales.set_menus",
    "set_menus.empty",
    "set_menus.link_unavailable",
    "set_menus.search",
    "set_menus.unavailable",
  ]);
  expect(codeMessage("product.on_live_menu", "es")).not.toMatch(menu);
  expect(es["customer_menu.set_unpublished"]).toContain("carta");
  expect(es["sales.set_menus"]).toBe("Menús");
});

it("names the missing set menu in Spanish", () => {
  expect(t("set_menus.link_unavailable", "es-ES")).toBe("Este menú cerrado ya no está disponible.");
  expect(t("set_menus.variants_unavailable", "es-ES")).toBe(
    "Estas variantes ya no están disponibles.",
  );
});

it.each([
  ["en-GB", "This item is no longer in the live menu."],
  ["es-ES", "Este elemento ya no está en la carta publicada."],
  ["ca-ES", "Aquest element ja no és a la carta publicada."],
  ["ca-ES-valencia", "Este element ja no està en la carta publicada."],
  ["gl-ES", "Este elemento xa non está na carta publicada."],
])("says a live menu item has gone in %s", (locale, sentence) => {
  expect(t("menu_patch.item_unavailable", locale)).toBe(sentence);
});

it.each([
  ["en-GB", "This style is no longer available."],
  ["es-ES", "Este estilo ya no está disponible."],
  ["ca-ES", "Aquest estil ja no està disponible."],
  ["ca-ES-valencia", "Este estil ja no està disponible."],
  ["gl-ES", "Este estilo xa non está dispoñible."],
])("says a customer menu style has gone in %s", (locale, sentence) => {
  expect(t("customer_menu.style.unavailable", locale)).toBe(sentence);
});

it.each([
  ["en-GB", "Search"],
  ["es-ES", "Buscar"],
])("labels the Home preview search simply in %s", (locale, label) => {
  expect(t("home.search", locale)).toBe(label);
});

it("fill inserts each value as written, never reading it as a pattern or a placeholder", () => {
  setLocale("en-GB");
  expect(fill("floor_plan_editor.name_range", { first: "A$&B {last}", last: "$1 $$" })).toBe(
    "A$&B {last} to $1 $$",
  );
  expect(fill("floor_plan_editor.name_range", { first: "X" })).toBe("X to {last}");
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "uses visible Dashboard labels in %s Box status guidance",
  (locale) => {
    const check = t("box_status.clock.admin.open", locale);
    expect(t("box_status.clock.confirm_help", locale)).toContain(`«${check}»`);
    expect(t("box_status.clock.confirm_help_host_silent", locale)).toContain(`«${check}»`);
    expect(t("box_status.sales.clock_waiting", locale)).toContain(
      `«${t("box_status.part.clock", locale)}»`,
    );
    expect(t("box_status.clock.admin.sign_in_hint", locale)).toContain(
      `«${t("permission.node.manage", locale)}»`,
    );
    expect(t("box_status.fillers", locale)).toContain(`«${t("nav.backup", locale)}»`);
    expect(codeMessage("fiscal.awaiting_certificate", locale)).toBe(
      t("box_status.retry_awaiting_certificate", locale),
    );
  },
);

it.each([
  ["ca-ES", "servei d’hora encara corregeixi"],
  ["ca-ES-valencia", "servici d’hora encara corregisca"],
])("explains how the clock can still recover without a manual change in %s", (locale, words) => {
  expect(t("box_status.clock.admin.set.refused.host_unavailable", locale)).toContain(words);
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "ties the continued payments pause to the clocks disagreeing in %s",
  (locale) => {
    expect(t("box_status.clock.confirm_help_host_silent", locale)).toMatch(
      /Si no coincid(?:eix|ix)en, [^.]+, de manera que els cobraments continuen en espera\.$/,
    );
  },
);

it.each([
  ["box_status.clock.admin.sign_in_hint", "Per a confirmar o corregir"],
  ["box_status.clock.admin.set.sign_in_again", "per a continuar"],
  ["box_status.free_nothing", "per a alliberar"],
  ["box_status.clock.confirm_help_host_silent", "per a comparar-les"],
] as const)("uses Valencian purpose wording for %s", (key, words) => {
  expect(t(key, "ca-ES-valencia")).toContain(words);
});

it.each([
  ["box_status.restart.what", "fins que torne a estar en marxa"],
  ["box_status.checks_unavailable", "no mostre tots els problemes"],
  ["box_status.clock.compared_behind", "s retardat"],
] as const)("keeps Valencian Box status wording for %s", (key, words) => {
  expect(t(key, "ca-ES-valencia")).toContain(words);
});

it.each(["ca-ES", "ca-ES-valencia"])(
  "uses the clock alert's terms on Box status in %s",
  (locale) => {
    const producer = t("box_status.clock.waiting_identity_change", locale);
    expect(producer).toContain("productor del programari");
    expect(producer).toContain("Fins aleshores no s’accepten cobraments");
    expect(t("box_status.clock.admin.set.refused.stopped", locale)).toContain(
      "28 d’octubre de 2024",
    );
  },
);

it.each([
  ["ca-ES", "ha canviat de cop"],
  ["ca-ES-valencia", "ha canviat de colp"],
])("gives each waiting reason its own explanation in %s", (locale, jump) => {
  const start = t("box_status.clock.waiting", locale);
  expect(start).toContain("({agreed} de 2 fins ara)");
  expect(start).not.toContain(jump);
  expect(t("box_status.clock.waiting_jumped", locale)).toContain(jump);
  expect(t("box_status.clock.waiting_future_date", locale)).toContain("venda amb data futura");
  expect(t("box_status.clock.waiting_identity_change", locale)).toContain(
    "instal·lació fiscal nova",
  );
});

it("words every part of the Box status page in both languages, with the same placeholders", () => {
  const keys = Object.keys(en).filter((key) => key.startsWith("box_status."));
  const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  expect(keys).toEqual(expect.arrayContaining(["box_status.title", "box_status.read_error"]));
  for (const key of keys as (keyof typeof en)[]) {
    expect(es[key], key).toBeTruthy();
    expect(es[key], key).not.toBe(en[key]);
    expect(placeholders(es[key]), key).toEqual(placeholders(en[key]));
  }
});
