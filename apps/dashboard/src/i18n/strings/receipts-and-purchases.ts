import type { StringKey } from "../strings.js";
import { catalanSignInAndShell } from "./sign-in-shell.js";

export const catalanReceiptsAndPurchases = {
  "receipts.subtitle": "Subtítol",
  "receipts.print_trading_name": "Imprimeix el nom comercial damunt de la raó social",
  "receipts.header_subtitle_hint": "P. ex., un lema",
  "receipts.print_address": "Imprimeix l’adreça del local",
  "receipts.no_address":
    "Aquest local no té cap adreça desada. S’indica durant la configuració inicial.",
  "receipts.venue_logo":
    "Com que aquí no has triat cap logotip, els tiquets s’imprimeixen amb el logotip del local del tema en ús.",
  "receipts.phone": "Telèfon",
  "receipts.phone_hint": "P. ex., +34 912 345 678",
  "receipts.email": "Correu electrònic",
  "receipts.email_hint": "P. ex., hola@exemple.cat",
  "receipts.invalid_phone":
    "El número de telèfon no és vàlid. Els números estrangers han de començar per + i el prefix del país.",
  "receipts.invalid_logo": "La imatge ha de ser de la biblioteca.",
  "receipts.logo_not_found": "Aquesta imatge ja no és a la biblioteca.",
  "receipts.printer_help":
    "Per a comptes tancats sense cobrar al final del dia o en un dispositiu sense impressora.",
  "receipts.footer_message_hint": "S’imprimeix al peu. P. ex., un agraïment o l’horari",
  "receipts.preview": "Vista prèvia",
  "receipts.preview_language": "Idioma de la vista prèvia",
  "receipts.translation_warning": "Falta part del text del tiquet en aquest idioma.",
  "receipts.trim_too_long": "El límit és de {max} caràcters.",
  "receipt.header_subtitle": "Eslògan",
  "receipt.footer_message": "Missatge al peu",
  "purchase.title": catalanSignInAndShell["nav.purchases"],
  "purchase.actions": "Accions de la factura",
  "purchase.add": "Afegeix una factura",
  "purchase.empty": "Encara no hi ha factures de compra.",
  "purchase.forbidden": "No tens permís per veure les factures de compra.",
  "purchase.load_error": "No s’han pogut carregar les factures de compra.",
  "purchase.delete_question": "Vols eliminar la factura {number}?",
  "purchase.delete_text": "De {supplier}.",
  "purchase.new": "Afegeix una factura",
  "purchase.edit": "Edita la factura",
  "purchase.supplier_tax_id": "NIF del proveïdor",
  "purchase.supplier_name": "Proveïdor",
  "purchase.supplier_invoice_number": "Número de factura",
  "purchase.number_used_in_year": "Aquest proveïdor ja va fer servir aquest número l’any {year}.",
  "purchase.issued_on": "Data d’emissió",
  "purchase.received_on": "Data de recepció",
  "purchase.total": "Total",
  "purchase.regime": "Règim d’IVA",
  "purchase.deductible_proportion": "Proporció deduïble",
  "purchase.note": "Nota",
  "purchase.lines": "Desglossament de l’IVA",
  "purchase.line_rate": "Tipus d’IVA",
  "purchase.line_base": "Base",
  "purchase.line_tax": "Quota d’IVA",
  "purchase.line_kind": "Classe",
  "purchase.add_line": "Afegeix una línia",
  "purchase.remove_line": "Elimina la línia",
  "purchase.supplier_tax_id_required": "Falta el NIF del proveïdor.",
  "purchase.supplier_name_required": "Falta el nom del proveïdor.",
  "purchase.supplier_invoice_number_required": "Falta el número de factura.",
  "purchase.issued_on_required": "Falta la data d’emissió de la factura.",
  "purchase.received_on_required": "Falta la data de recepció de la factura.",
  "purchase.amount_invalid":
    "L’import ha de ser igual o superior a 0, amb un màxim de dos decimals i sense zeros sobrers al principi.",
  "purchase.percentage_invalid":
    "El percentatge ha d’estar entre 0 i 100, sense zeros sobrers al principi.",
} satisfies Partial<Record<StringKey, string>>;

export const valencianReceiptsAndPurchases = {
  "receipts.print_trading_name": "Imprimix el nom comercial damunt de la raó social",
  "receipts.print_address": "Imprimix l’adreça del local",
  "receipts.no_address":
    "Este local no té cap adreça guardada. S’indica durant la configuració inicial.",
  "receipts.venue_logo":
    "Com que ací no has triat cap logotip, els tiquets s’imprimixen amb el logotip del local del tema en ús.",
  "receipts.logo_not_found": "Esta imatge ja no està en la biblioteca.",
  "receipts.footer_message_hint": "S’imprimix al peu. P. ex., un agraïment o l’horari",
  "receipts.translation_warning": "Falta part del text del tiquet en este idioma.",
  "purchase.forbidden": "No tens permís per a vore les factures de compra.",
  "purchase.add": "Afig una factura",
  "purchase.new": "Afig una factura",
  "purchase.number_used_in_year": "Este proveïdor ja va utilitzar este número l’any {year}.",
  "purchase.add_line": "Afig una línia",
} satisfies Partial<Record<keyof typeof catalanReceiptsAndPurchases, string>>;
