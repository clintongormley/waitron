import type { StringKey } from "../strings.js";

export const basquePaymentChecks = {
  "payments.checks_title": "Egiaztatu txartel bidezko ordainketak",
  "payments.abandoned.title": "Utzitako eskaeren itzulketak",
  "payments.abandoned.confirmed": "Itzulketa berretsita",
  "payments.abandoned.unconfirmed":
    "Itzulketa berretsi gabe dago. Dirua itzuli aurretik SumUpen egiaztatu behar da.",
  "payments.refunds.title": "Itzulketen alderaketa",
  "payments.refunds.matches": "Bat datozen itzulketa berretsiak",
  "payments.refunds.agreements": "Egiaztatu gabeko bat-etortzeak",
  "payments.refunds.exceptions": "Egiaztatu beharreko itzulketak",
  "payments.refunds.outside": "Alderaketa honetatik kanpo erregistratuta",
  "payments.refunds.incomplete":
    "Itzulketen datuak osatu gabe daude. Behean ageri dira arrazoiak eta hornitzaileari kontsulta egin zaion orduak.",
  "payments.refunds.checked": "Hornitzaileari egindako kontsulta",
  "payments.refunds.charge": "Jatorrizko kobrantza",
  "payments.refunds.local": "Tokiko erregistroa",
  "payments.refunds.provider": "SumUpeko erregistroa",
  "payments.refunds.confirmed": "Itzulketa eta zenbatekoa berberak dira",
  "payments.refunds.amount_agreement":
    "Zenbatekoa bat dator, baina ez da egiaztatu itzulketa bera den",
  "payments.refunds.amount": "Itzulketen zenbatekoak desberdinak dira",
  "payments.refunds.ambiguous": "Hainbat itzulketa bat etor daitezke",
  "payments.refunds.missing_local": "Ez dago bat datorren itzulketarik erregistratuta",
  "payments.refunds.unknown_date": "Data ezezaguna",
  "payments.refunds.not_checked": "Itzulketa ez da oraindik SumUpekin egiaztatu",
  "payments.refunds.missing_provider": "Ez dago bat datorren itzulketarik SumUpen",
  "payments.refunds.void":
    "Baliogabetzea erregistratuta dago. Emaitza SumUpen egiaztatu gabe dago.",
  "payments.refunds.read_failed":
    "Ezin izan dira hornitzailearen datuak irakurri. Beste egiaztapen bat programatu da.",
  "payments.refunds.not_found": "Ez da xehetasunik aurkitu hornitzailearen erregistroan",
  "payments.refunds.missing_events": "Hornitzailearen itzulketa-gertaerak falta dira",
  "payments.refunds.missing_reference":
    "Erreferentziarik ez. Baliteke sarrerak itzulketa berari buruzkoak izatea.",
  "payments.refunds.invalid":
    "Hornitzailearen itzulketa-datuek formatu okerra dute edo kontraesankorrak dira",
  "payments.refunds.pending":
    "Hornitzaileak itzulketa egiteke du. Beste egiaztapen bat programatu da.",
  "payments.backup.title": "SumUpekiko alderaketa",
  "payments.backup.day": "Lokaleko egun naturala",
  "payments.backup.incomplete":
    "Alderaketa osatu gabe dago. Eguneko egiaztapen bat edo biak falta dira oraindik. Azken egiaztapena eguna amaitu ondoren egingo da, 01:00etan (UTC).",
  "payments.backup.matched": "Bat datozen beste datafonoetako ordainketak",
  "payments.backup.recorded_unmatched": "Ez dago bat datorren kobrantzarik SumUpen",
  "payments.backup.exceptions": "Egiaztatu beharreko beste datafonoetako ordainketak",
  "payments.backup.ambiguous": "Hainbat erregistro bat etor daitezke",
  "payments.backup.unmatched": "Ez dago bat datorren sarrerarik Waitronen",
  "payments.backup.empty": "Ez dago ordainketarik alderaketa honetan.",
  "payments.backup.load_failed": "Ezin izan da SumUpekiko alderaketa kargatu.",
  "payments.backup.retry": "Freskatu alderaketa",
  "payments.backup.recorded": "Erregistratutako ordainketa",
  "payments.backup.order": "Eskaera",
  "payments.backup.machine": "Datafonoa",
  "payments.backup.operation": "Eragiketa-zenbakia",
  "payments.backup.note":
    "Beste datafonoetako ordainketak bat datoz zenbatekoa bera bada, eskupekoak barne, eta bien artean gehienez 30 minutu igaro badira. Alderaketak ez du ordainketarik aldatzen eta ez du itzulketarik bidaltzen.",
  "payments.paired.title": "Parekatutako irakurgailuak",
  "payments.paired.time": "Ordua",
  "payments.paired.bill_number": "{number}. kontua",
  "payments.paired.reader": "Irakurgailua",
  "payments.paired.totals": "{matched} bat datoz · {toCheck} egiaztatzeko",
  "payments.paired.incomplete":
    "Egiaztapena osatu gabe dago. Ezin izan dira egun honetako ordainketa batzuk egiaztatu.",
  "payments.paired.empty": "Ez dago egoera hori duen ordainketarik parekatutako irakurgailuetan.",
  "payments.paired.problem": "Egiaztatzeko",
  "payments.paired.matched": "Bat dator",
  "payments.paired.resolved": "Ebatzita",
  "payments.paired.all": "Egoera guztiak",
  "payments.paired.refunded_before_check": "Egiaztatu aurretik itzulita",
  "payments.paired.partly_refunded_before_check": "Egiaztatu aurretik zati bat itzulita",
  "payments.paired.refunded_at_sumup": "SumUpen bakarrik itzulita",
  "payments.paired.not_checked": "Egiaztatu gabe",
  "payments.paired.missing_local": "Kobrantza falta da Waitronen",
  "payments.paired.drift": "Zenbatekoa ez dator bat",
  "payments.paired.orphan": "Ordainketa bateratu behar da",
  "payments.paired.unsettled": "SumUpek ez du kobrantza berretsi",
  "payments.paired.lost_settlement":
    "Waitronek ordaindu gabe zegoela adierazi ondoren aurkitu da kobrantza",
  "payments.stuck.order": "{number}. eskaera",
  "payments.stuck.device": "Gailua",
  "payments.stuck.provider": "Hornitzailea",
  "payments.stuck.amount": "Zenbatekoa",
  "payments.stuck.started": "Hasiera",
  "payments.stuck.provider_disconnected":
    "Txartel bidezko ordainketen hornitzaile hau jada ez dago konektatuta.",
  "payments.partial.retain_unconfirmed":
    "Hornitzaileak ezin izan du banaketa hau berretsi. Diruak atxikita jarraitzen du.",
  "payments.partial.retain": "Mantendu kontu honetan",
  "payments.partial.retain_instructions":
    "Aplikatu {applied} kontu honi eta gorde {tip} eskupeko gisa. Ondoren, langileek {outstanding} kobratuko dute. Berrestean, hornitzaileari behin kontsultatu eta banaketa erregistratuko da. Ez da kobrantzarik edo itzulketarik bidaliko.",
  "payments.partial.retained":
    "Gainerako dirua kontuan erregistratu da. Kobratu zor dena bakarrik.",
  "payments.partial.failed_link": "Kontu honetako ordainketak huts egin du jada.",
  "payments.partial.amounts":
    "Kobratuta: {captured} · Itzulita: {refunded} · Oraindik atxikita: {remaining}",
  "payments.partial.confirm": "Berretsi itzulketa osoa",
  "payments.partial.instructions":
    "Lehenik, itzuli geratzen den zenbatekoa ({remaining}) hornitzailearen panelean: {provider}. Ondoren, berretsi hemen. Waitronek hornitzailearen erregistroa egiaztatuko du eta kobratutako guztia itzulitakoan bakarrik askatuko du ordainketa. Ez da itzulketarik bidaliko, ezta salmentarik erregistratuko ere.",
  "payments.partial.reference_missing":
    "Waitronek itzulketa bat erregistratu du hornitzailearen itzulketa-zenbakirik gabe. Ordainketa hau ezin da hemen askatu.",
  "payments.partial.released":
    "Ordainketa osoa itzuli da. Gainerako ordainketak ebatzitakoan jarrai dezakezu eskaerarekin.",
  "payments.partial.unconfirmed":
    "Hornitzaileak ezin izan du itzulketa osoa berretsi. Ordainketak atxikita jarraitzen du.",
  "payments.partial.failed": "Waitronek ezin izan du ekintza hau berretsi.",
  "payments.tender.heading": "Fakturatu ondorengo itzulketak",
  "payments.tender.completed": "Itzulketa eginda. Jatorrizko faktura ez da aldatu.",
  "payments.tender.failed": "Ez da itzulketarik egin. Jatorrizko faktura ez da aldatu.",
  "payments.tender.check_heading": "Itzulketa hau hornitzailearekin egiaztatu?",
  "payments.tender.check_body":
    "Waitronek txartel bidezko ordainketen hornitzaileari kontsultatuko dio ({order}) eta berretsitako emaitza bakarrik erregistratuko du. Emaitza argi ez badago, itzulketak zain jarraituko du eta diruak erreserbatuta. Jatorrizko faktura ez da aldatuko.",
  "payments.tender.sale": "Faktura: {id}",
  "payments.tender.attempt": "Itzulketa-saiakera",
  "payments.tender.reference": "Hornitzailearen ordainketa-erreferentzia",
  "payments.tender.intro": "Dirua itzuliko da. Jatorrizko faktura ez da aldatuko.",
  "payments.bill.heading":
    "Txartel bidezko ordainketen hornitzailearen zain dauden kontuetako ordainketak eta itzulketak",
  "payments.bill.intro":
    "Emaitza erregistratu aurretik, egiaztatu txartel bidezko ordainketen hornitzailearekin.",
  "payments.bill.payments": "Kontuetako ordainketak",
  "payments.bill.refunds": "Itzulketak",
  "payments.bill.no_payments": "Ez dago arreta behar duen kontuko ordainketarik.",
  "payments.bill.no_refunds": "Ez dago arreta behar duen kontuko itzulketarik.",
  "payments.bill.payments_load_failed": "Ezin izan dira kontuetako ordainketak kargatu.",
  "payments.bill.refunds_load_failed": "Ezin izan dira kontuetako itzulketak kargatu.",
  "payments.tender.load_failed": "Ezin izan dira fakturatu ondorengo itzulketak kargatu.",
  "payments.held.load_failed": "Ezin izan dira atxikitako ordainketak kargatu.",
  "payments.abandoned.load_failed": "Ezin izan dira utzitako eskaeren itzulketak kargatu.",
  "payments.bill.refresh": "Freskatu zerrenda",
  "payments.held.heading": "Atxikita: hornitzaileak beste zenbateko bat ordaindu du",
  "payments.held.amounts":
    "Kobratuta: {amount} · {provider} hornitzaileak ordainduta: {providerAmount}",
  "payments.held.record": "Erregistratu emaitza",
  "payments.held.dialog_heading": "Erregistratu zer egin den",
  "payments.held.charged_here": "Hemen kobratuta",
  "payments.held.provider_paid": "{provider} hornitzaileak ordainduta",
  "payments.held.outcome": "Emaitza",
  "payments.held.refunded_option": "Itzulita",
  "payments.held.put_on_bill_option": "Kontu batean sartuta",
  "payments.held.refunded_instruction":
    "Itzulita. Itzuli ordainketa txartel bidezko ordainketen hornitzailearen panelean.",
  "payments.held.put_on_bill_instruction":
    "Kontu batean sartuta. Sartu platerak berriro eta erregistratu lehengo kobrantza beste datafono batean kobratutako ordainketa gisa.",
  "payments.held.guide": "Nola ebatzi atxikitako txartel bidezko ordainketa bat",
  "payments.held.note": "Oharra",
  "payments.held.confirm": "Erregistratu",
  "payments.held.outcome_required": "Aukeratu zer egin den.",
  "payments.held.recorded": "Emaitza erregistratu da. Ordainketa hori ez da berriro egiaztatuko.",
  "payments.bill.provider_unknown": "Hornitzailea erregistratu gabe",
  "payments.bill.provider_state": "Ordainketaren erregistroa",
  "payments.bill.state_attempting": "Irakurgailua ordainketa prozesatzen ari da oraindik",
  "payments.bill.state_failed": "Huts egin duela adierazi da. Hornitzailearen berrespena falta da.",
  "payments.bill.state_charged": "Kobrantza erregistratuta",
  "payments.bill.state_started": "Hasita",
  "payments.bill.state_missing": "Ez dago hornitzailearen erregistrorik",
  "payments.bill.sent_at": "Hornitzaileari bidalita",
  "payments.bill.not_sent": "Bidali gabe",
  "payments.bill.send_count": "Bidaltzeko saiakerak",
  "payments.bill.payment_attempting": "Irakurgailua ordainketa hau prozesatzen ari da oraindik.",
  "payments.bill.payment_unreachable":
    "Waitronek ezin izan du txartel bidezko ordainketen hornitzailearekin konektatu. Kontuak blokeatuta jarraitzen du.",
  "payments.bill.payment_ambiguous":
    "Hornitzailearen erantzunak ez du ordainketa honen emaitza argitzen.",
  "payments.bill.payment_copied":
    "Waitron zerbitzari honek ez du ordainketa honi buruzko hornitzailearen erregistrorik. Kontua larrialdiko aldaketa edo leheneratzea baino lehenagokoa da. Baliteke txartelean kobratu izana.",
  "payments.bill.refund_pending":
    "Hornitzaileak ez du itzulketa hau amaitu. Kontuak blokeatuta jarraitzen du.",
  "payments.bill.refund_not_found":
    "Hornitzaileak ez du itzulketa hau aurkitu. Emaitza ez dago argi oraindik.",
  "payments.bill.refund_ambiguous":
    "Hornitzaileak bat etor daitezkeen hainbat itzulketa erakusten ditu.",
  "payments.bill.refund_unreachable":
    "Waitronek ezin izan du hornitzailearekin konektatu itzulketa hau egiaztatzeko. Kontuak blokeatuta jarraitzen du.",
  "payments.bill.check": "Egiaztatu hornitzailearekin",
  "payments.bill.check_heading": "Kontuko eragiketa hau hornitzailearekin egiaztatu?",
  "payments.bill.check_body":
    "Waitronek txartel bidezko ordainketen hornitzaileari kontsultatuko dio ({order}). Emaitza berretsi ahal badu bakarrik erregistratuko du. Emaitza argi ez badago, kontuak blokeatuta jarraituko du.",
  "payments.bill.check_failed": "Waitronek ezin izan du hornitzailearen erantzuna irakurri.",
  "payments.bill.attest": "Erregistratu berretsitako emaitza",
  "payments.bill.attest_heading": "Erregistratu hornitzaileak berretsitako emaitza",
  "payments.bill.attest_body":
    "Egiaztatu hornitzailearen panelean ({order}) edo galdetu haren laguntza-zerbitzuari. Panel hutsak edo aldatu gabeko guztizkoak ez du emaitzarik berresten. Erregistratu hornitzaileak berresten duena bakarrik. Zure oharra eta arduradunaren PINa auditoretza-erregistroan gordeko dira.",
  "payments.bill.outcome": "Berretsitako emaitza",
  "payments.bill.choose_outcome": "Aukeratu emaitza",
  "payments.bill.received_option": "Ordainketa jaso da",
  "payments.bill.completed_option": "Itzulketa egin da",
  "payments.bill.failed_payment_option": "Ez da ordainketa kobratu",
  "payments.bill.failed_refund_option": "Ez da itzulketa egin",
  "payments.bill.note": "Hornitzailearen berrespen-oharra",
  "payments.bill.pin": "Arduradunaren PINa",
  "payments.bill.show_manager_pin": "Erakutsi arduradunaren PINa",
  "payments.bill.hide_manager_pin": "Ezkutatu arduradunaren PINa",
  "payments.bill.outcome_required": "Aukeratu hornitzaileak berretsitako emaitza.",
  "payments.bill.note_required": "Idatzi hornitzaileak zer berretsi duen.",
  "payments.bill.pin_required": "Sartu arduradunaren PINa.",
  "payments.bill.received": "Ordainketa jaso da. Kontua eguneratu da.",
  "payments.bill.not_charged": "Ez da ordainketa kobratu. Kontua eguneratu da.",
  "payments.bill.completed": "Itzulketa egin da. Kontua eguneratu da.",
  "payments.bill.failed": "Ez da itzulketa egin. Kontua eguneratu da.",
} satisfies Partial<Record<StringKey, string>>;
