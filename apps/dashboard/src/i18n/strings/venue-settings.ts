import type { StringKey } from "../strings.js";

export const catalanVenueSettings = {
  "venue.time_zone_wait": "S’estan iniciant les vendes.",
  "venue.time_zone_confirm":
    "Les vendes estan aturades fins que es confirmi la zona horària del local.",
  "venue.time_zone_restart":
    "S’ha desat la zona horària. Torna a carregar la pàgina després del reinici.",
  "business_day.title": "Inici de la jornada",
  "business_day.starts_at": "Comença a les",
  "business_day.starts_at_help":
    "Tria una hora en què el local estigui tancat. Els comptes de taula que encara estiguin oberts en aquell moment tindran un rebut.",
  "business_day.new_start": "Nou inici",
  "business_day.new_start_value": "{time}, a partir de {when}",
  "business_day.day_length": "La jornada del {day} dura {duration}.",
  "business_day.changed": "L’hora d’inici de la jornada ha canviat.",
  "business_day.takes_effect": "El canvi s’aplica al següent canvi de jornada: {when}.",
  "business_day.today_runs": "La jornada d’avui ({day}) va de {start} a {end} i dura {duration}.",
  "business_day.day_runs": "La jornada del {day} va de {start} a {end} i dura {duration}.",
  "business_day.history": "Els informes anteriors conserven les seves jornades.",
  "business_day.conflicts": "Horaris d’obertura incompatibles amb el nou inici:",
  "business_day.conflicts_more": "i {count} més",
  "business_day.conflicts_block_save":
    "Els horaris d’obertura no són compatibles amb el nou inici de jornada.",
  "business_day.conflict_range": "Travessa el nou inici de jornada",
  "business_day.conflict_overlap": "Franja no vàlida o solapada",
  "business_day.conflict_endpoint": "Passa a un altre dia",
  "business_day.conflict_all_day": "La franja de tot el dia és incompatible",
  "business_day.conflict_strip": "L’horari se solapa amb el nou inici",
  "business_day.conflict_in_season": "{season}: {line}",
  "business_day.conflict_on_special_day": "{name}: {line}",
  "business_day.open_hours": "Revisa els horaris d’obertura",
  "business_day.changeover_passed": "El canvi de jornada ja ha passat.",
  "business_day.clock_transition":
    "Hi ha un canvi d’hora el {date}. El nou inici es pot desar a partir de {when}.",
  "business_day.change": "Canvia l’inici",
  "editor.rate_percent": "{rate} %",
  "menu_settings.default_takeaway_vat": "IVA per emportar",
  "menu_settings.takeaway_invalid":
    "El tipus d’IVA per emportar per als productes nous no és vàlid.",
  "venue_details.name": "Nom del local",
  "venue_details.addressLine1": "Carrer i número",
  "venue_details.addressLine2": "Línia 2 de l’adreça",
  "venue_details.address_lookup.unavailable": "No s’ha pogut emplenar l’adreça.",
  "venue_details.address_lookup.other_country": "L’adreça no és a {country}.",
  "venue_details.address_lookup.other_province":
    "L’adreça és en una altra província i la província no es pot canviar aquí.",
  "venue_details.postalCode": "Codi postal",
  "venue_details.city": "Municipi",
  "venue_details.province": "Província",
  "venue_details.timeZone": "Fus horari",
  "venue_details.dayCutover": "La jornada comença a les",
  "venue_details.address": "Adreça",
  "venue_details.legal_name": "Nom o raó social",
  "venue_details.change_tax_id": "Canvia el NIF",
  "venue_details.tax_id_both":
    "En desar, es desconnecta el proveïdor de targetes i es treu el compte bancari.",
  "venue_details.tax_id_provider": "En desar, es desconnecta el proveïdor de targetes.",
  "venue_details.tax_id_bank": "En desar, es treu el compte bancari.",
  "venue_details.tax_id_invalid": "Aquest NIF no és vàlid.",
  "venue_details.tax_id_unchanged": "El NIF ja és aquest.",
  "venue_details.tax_id_changed": "El NIF ha canviat en una altra sessió.",
  "venue_details.tax_id_not_saved": "No s’ha pogut confirmar el canvi de NIF.",
  "venue_details.tax_id_spare": "El NIF no s’ha canviat. Aquest restaurant té un altre servidor.",
  "venue_details.tax_id_live": "El NIF no es pot canviar en un restaurant En servei.",
  "venue_details.tax_id_busy": "El NIF no s’ha canviat. El servidor està acabant un altre canvi.",
  "venue_details.tax_id_clock": "El NIF no s’ha canviat. El servidor no ha pogut comprovar l’hora.",
  "venue_details.tax_id_sign_in": "Inicia la sessió com a responsable per desar aquest canvi",
  "venue_details.tax_id_reader":
    "El NIF no es pot canviar mentre hi hagi un lector de targetes configurat.",
  "venue_details.tax_id": "NIF",
  "venue_details.country": "País",
  "venue_details.change_legal_name": "Canvia el nom o la raó social",
  "venue_details.legal_name_note":
    "Registra el nou nom a l’Agència Tributària abans de canviar-lo. Els registres fiscals ja emesos conserven el nom anterior.",
  "venue_details.legal_name_unchanged": "El nom o la raó social ja és aquest.",
  "venue_details.legal_name_format":
    "El nom admet fins a 120 caràcters i no admet caràcters de control.",
  "venue_details.legal_name_not_saved": "No s’ha pogut confirmar el canvi del nom o la raó social.",
  "venue_details.legal_name_changed": "El nom o la raó social ha canviat en una altra sessió.",
  "venue_details.taxpayer_domicile": "Domicili fiscal",
  "venue_details.change_taxpayer_domicile": "Canvia el domicili fiscal",
  "venue_details.registered_province": "Província (opcional)",
  "venue_details.registered_same": "Fes servir l’adreça del local",
  "venue_details.registered_same_hint":
    "En desar, es copia l’adreça del local. Els canvis posteriors a l’adreça del local no modifiquen el domicili fiscal.",
  "venue_details.registered_same_unusable":
    "L’adreça del local no es pot fer servir com a domicili fiscal.",
  "venue_details.registered_postal_code": "El codi postal no és vàlid.",
  "venue_details.registered_province_mismatch":
    "El codi postal no correspon a la província indicada.",
  "venue_details.registered_city_comma": "El nom del municipi no admet comes.",
  "venue_details.taxpayer_domicile_incomplete":
    "El carrer, el codi postal i el municipi són obligatoris.",
  "venue_details.taxpayer_domicile_postcode":
    "El codi postal no correspon a la província indicada.",
  "venue_details.taxpayer_domicile_note":
    "Les factures completes que s’emetin a partir d’ara portaran la nova adreça. Les ja emeses conservaran la seva.",
  "venue_details.taxpayer_domicile_unchanged": "El domicili fiscal ja és aquest.",
  "venue_details.taxpayer_domicile_not_saved":
    "No s’ha pogut confirmar el canvi de domicili fiscal.",
  "venue_details.taxpayer_domicile_changed": "El domicili fiscal ha canviat en una altra sessió.",
  "venue_details.bank_account": "Compte bancari",
  "venue_details.change_bank_account": "Canvia el compte bancari",
  "venue_details.iban": "IBAN",
  "venue_details.bank_name": "Entitat bancària (opcional)",
  "venue_details.bank_account_note":
    "S’imprimeix a les factures dels comptes tancats amb pagament ajornat. Quan el correu està configurat, cada canvi es comunica als administradors que tenen una adreça electrònica.",
  "venue_details.iban_format":
    "L’IBAN ha de començar pel codi del país, com ara ES, i tenir la longitud i els caràcters que corresponen al país.",
  "venue_details.iban_checksum": "Els dígits de control de l’IBAN no coincideixen.",
  "venue_details.bank_iban_required": "L’IBAN és obligatori si hi ha una entitat bancària.",
  "venue_details.bank_name_length": "El nom de l’entitat bancària admet fins a {max} caràcters.",
  "venue_details.bank_account_unchanged": "El compte bancari ja és aquest.",
  "venue_details.bank_account_not_saved": "No s’ha pogut confirmar el canvi de compte bancari.",
  "venue_details.bank_account_changed": "El compte bancari ha canviat en una altra sessió.",
  "venue_details.unset": "Sense configurar",
  "venue_details.required": "Aquest camp és obligatori.",
  "venue_details.length": "Aquest camp admet fins a 200 caràcters.",
  "venue_details.postcode_invalid": "Aquest codi postal no és vàlid.",
  "venue_details.postcode_province": "Aquest codi postal és en una altra província.",
  "venue_details.province_help": "La província no es pot canviar aquí.",
  "venue_details.preview_failed": "No s’ha pogut carregar la previsualització del rellotge.",
  "venue_details.geography_context": "La ubicació no es pot canviar aquí.",
  "venue_details.changed": "Aquest valor ha canviat en una altra sessió.",
  "venue_details.invalid": "El valor no és vàlid.",
  "venue_details.read_only": "Aquest valor és només de lectura.",
  "venue_details.business_help":
    "Canvia el nom o la raó social només després de registrar el nou nom a l’Agència Tributària. Les factures ja emeses conserven les seves dades.",
  "venue_details.business_guide": "Dades del negoci a les factures",
  "venue_privacy.notice_url": "Pàgina de l’avís de privacitat",
  "venue_privacy.notice_url_placeholder": "p. ex., https://example.com/privacy",
  "venue_privacy.email": "Correu electrònic de privacitat",
  "venue_privacy.email_placeholder": "p. ex., privacy@example.com",
  "venue_privacy.web_address_invalid":
    "L’adreça web ha de començar per https:// o http://, sense espais, nom d’usuari ni contrasenya, com ara https://example.com/privacy.",
  "venue_privacy.email_invalid":
    "L’adreça de correu ha de tenir un format com privacy@example.com.",
  "venue_privacy.too_long": "El camp admet fins a {max} caràcters.",
  "venue_privacy.notice_url_help":
    "La pàgina del teu web on publiques l’avís de privacitat complet. La guia inclou una llista de comprovació i plantilles per als avisos breus que hi enllacen.",
  "venue_privacy.notice_url_help_label": "Per a què serveix aquesta pàgina",
  "venue_privacy.notice_url_help_guide": "Plantilles d’avisos de privacitat",
  "venue_settings.title": "Ajustos del local",
  "venue_settings.card.business": "Negoci",
  "venue_settings.card.venue": "Local",
  "venue_settings.card.business_day": "Jornada",
  "venue_settings.card.defaults": "Productes nous",
  "venue_settings.card.privacy": "Privacitat",
  "venue_settings.card.payments": "Pagaments",
  "venue_settings.tip_own": "Cada cambrer, les seves",
  "venue_settings.tip_shared": "Es reparteixen",
  "venue_settings.tip_shares": "Repartiment",
  "venue_settings.tip_hours": "Per hores",
  "venue_settings.tip_equal": "A parts iguals",
  "venue_settings.tip_people": "Qui hi participa",
  "venue_settings.tip_nobody": "Ningú encara",
  "venue_settings.tip_from": "S’aplica des del",
  "venue_settings.tip_future": "La data no pot ser posterior a avui.",
  "venue_settings.tip_unset": "Sense triar",
  "venue_settings.tip_department": "Qui rep les propines: {department}",
  "venue_settings.tip_one": "1 persona",
  "venue_settings.tip_count": "{n} persones",
  "venue_settings.tip_sharing": "Qui rep les propines",
  "venue_settings.no_clock_in": "Encara no ha fitxat ningú.",
  "venue_settings.tips_label": "Oferir propina a la caixa",
  "venue_settings.tip_rates_label": "Propines suggerides",
  "venue_settings.tip_rate": "Propina suggerida {number}",
  "venue_settings.tip_rate_invalid":
    "Una propina suggerida ha de ser un nombre amb dos decimals com a màxim.",
  "venue_settings.tip_rates_hint":
    "Fins a tres. Deixa una casella buida per oferir-ne menys. Els clients sempre poden triar Un altre import.",
  "venue_settings.payments_refreshed": "Els ajustos de pagament han canviat mentre els editaves.",
  "venue_settings.takeaway_vat_note": "Aquest és el tipus inicial de cada producte nou.",
  "venue_settings.invalid":
    "La descripció no és vàlida. Admet fins a 500 caràcters i no admet caràcters de control.",
  "venue_settings.fix_on_details":
    "Falta la descripció de l’operació de la factura o no és vàlida.",
} satisfies Partial<Record<StringKey, string>>;

export const valencianVenueSettings = {
  "venue_details.tax_id_both":
    "En guardar, es desconnecta el proveïdor de targetes i es lleva el compte bancari.",
  "venue_details.tax_id_provider": "En guardar, es desconnecta el proveïdor de targetes.",
  "venue_details.tax_id_bank": "En guardar, es lleva el compte bancari.",
  "venue_details.tax_id_invalid": "Este NIF no és vàlid.",
  "venue_details.tax_id_unchanged": "El NIF ja és este.",
  "venue_details.tax_id_spare": "El NIF no s’ha canviat. Este restaurant té un altre servidor.",
  "venue_details.tax_id_sign_in": "Inicia la sessió com a responsable per a guardar este canvi",
  "venue_details.tax_id_reader":
    "El NIF no es pot canviar mentre hi haja un lector de targetes configurat.",
  "venue_settings.tip_future": "La data no pot ser posterior a hui.",
  "venue_settings.tip_own": "Cada cambrer, les seues",
  "venue_settings.tip_shared": "Es repartixen",
  "venue.time_zone_confirm":
    "Les vendes estan aturades fins que es confirme la zona horària del local.",
  "venue.time_zone_restart":
    "S’ha guardat la zona horària. Torna a carregar la pàgina després del reinici.",
  "business_day.starts_at_help":
    "Tria una hora en què el local estiga tancat. Els comptes de taula que encara estiguen oberts en aquell moment tindran un rebut.",
  "business_day.today_runs": "La jornada de hui ({day}) va de {start} a {end} i dura {duration}.",
  "business_day.history": "Els informes anteriors conserven les seues jornades.",
  "business_day.clock_transition":
    "Hi ha un canvi d’hora el {date}. El nou inici es pot guardar a partir de {when}.",
  "menu_settings.default_takeaway_vat": "IVA per a emportar",
  "menu_settings.takeaway_invalid":
    "El tipus d’IVA per a emportar per als productes nous no és vàlid.",
  "venue_details.address_lookup.unavailable": "No s’ha pogut omplir l’adreça.",
  "venue_details.address_lookup.other_province":
    "L’adreça és en una altra província i la província no es pot canviar ací.",
  "venue_details.legal_name_note":
    "Registra el nou nom en l’Agència Tributària abans de canviar-lo. Els registres fiscals ja emesos conserven el nom anterior.",
  "venue_details.legal_name_unchanged": "El nom o la raó social ja és este.",
  "venue_details.registered_same_hint":
    "En guardar, es copia l’adreça del local. Els canvis posteriors a l’adreça del local no modifiquen el domicili fiscal.",
  "venue_details.registered_same_unusable":
    "L’adreça del local no es pot usar com a domicili fiscal.",
  "venue_details.taxpayer_domicile_note":
    "Les factures completes que s’emeten a partir d’ara portaran la nova adreça. Les ja emeses conservaran la seua.",
  "venue_details.taxpayer_domicile_unchanged": "El domicili fiscal ja és este.",
  "venue_details.bank_account_note":
    "S’imprimix en les factures dels comptes tancats amb pagament ajornat. Quan el correu està configurat, cada canvi es comunica als administradors que tenen una adreça electrònica.",
  "venue_details.bank_account_unchanged": "El compte bancari ja és este.",
  "venue_details.required": "Este camp és obligatori.",
  "venue_details.length": "Este camp admet fins a 200 caràcters.",
  "venue_details.postcode_invalid": "Este codi postal no és vàlid.",
  "venue_details.postcode_province": "Este codi postal és en una altra província.",
  "venue_details.province_help": "La província no es pot canviar ací.",
  "venue_details.geography_context": "La ubicació no es pot canviar ací.",
  "venue_details.changed": "Este valor ha canviat en una altra sessió.",
  "venue_details.read_only": "Este valor és només de lectura.",
  "venue_details.business_help":
    "Canvia el nom o la raó social només després de registrar el nou nom en l’Agència Tributària. Les factures ja emeses conserven les seues dades.",
  "venue_details.business_guide": "Dades del negoci en les factures",
  "venue_privacy.notice_url_help_label": "Per a què servix esta pàgina",
  "venue_settings.tip_rates_hint":
    "Fins a tres. Deixa una casella buida per a oferir-ne menys. Els clients sempre poden triar Un altre import.",
  "venue_settings.takeaway_vat_note": "Este és el tipus inicial de cada producte nou.",
} satisfies Partial<Record<keyof typeof catalanVenueSettings, string>>;
