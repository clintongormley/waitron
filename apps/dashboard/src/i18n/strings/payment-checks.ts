import type { StringKey } from "../strings.js";

export const catalanPaymentChecks = {
  "payments.checks_title": "Comprova els pagaments amb targeta",
  "payments.reader_col_status": "Estat",
  "payments.abandoned.title": "Devolucions de comandes abandonades",
  "payments.abandoned.confirmed": "Devolució confirmada",
  "payments.abandoned.unconfirmed":
    "Devolució sense confirmar. Comprova-ho a SumUp abans de retornar els diners.",
  "payments.refunds.title": "Comparació de devolucions",
  "payments.refunds.matches": "Devolucions amb coincidència confirmada",
  "payments.refunds.agreements": "Coincidències sense verificar",
  "payments.refunds.exceptions": "Devolucions per comprovar",
  "payments.refunds.outside": "Registrades fora d’aquesta comparació",
  "payments.refunds.incomplete":
    "Les dades de les devolucions són incompletes. Comprova els motius i les hores de consulta al proveïdor.",
  "payments.refunds.checked": "Comprovat amb el proveïdor",
  "payments.refunds.charge": "Cobrament original",
  "payments.refunds.local": "Registre de Waitron",
  "payments.refunds.provider": "Registre de SumUp",
  "payments.refunds.confirmed": "Coincideixen la devolució i l’import",
  "payments.refunds.amount_agreement":
    "L’import coincideix, però no s’ha verificat que sigui la mateixa devolució",
  "payments.refunds.amount": "Els imports de la devolució no coincideixen",
  "payments.refunds.ambiguous": "Diverses devolucions poden coincidir",
  "payments.refunds.missing_local": "Cap devolució registrada coincideix",
  "payments.refunds.unknown_date": "Data desconeguda",
  "payments.refunds.not_checked": "Devolució encara sense comprovar amb SumUp",
  "payments.refunds.missing_provider": "Cap devolució de SumUp coincideix",
  "payments.refunds.void": "Anul·lació registrada. Comprova quin resultat consta a SumUp.",
  "payments.refunds.read_failed":
    "Ha fallat la consulta al proveïdor. Hi ha una altra comprovació programada.",
  "payments.refunds.not_found": "No s’han trobat les dades del proveïdor",
  "payments.refunds.missing_events": "Falten els moviments de devolució del proveïdor",
  "payments.refunds.missing_reference":
    "Falta la referència. Comprova-ho a SumUp. Els registres poden correspondre a la mateixa devolució.",
  "payments.refunds.invalid":
    "Les dades de la devolució del proveïdor no són vàlides o es contradiuen",
  "payments.refunds.pending":
    "Devolució pendent al proveïdor. Hi ha una altra comprovació programada.",
  "payments.backup.title": "Comparació de SumUp",
  "payments.backup.day": "Dia natural del local",
  "payments.backup.incomplete":
    "Comparació incompleta. Encara falten una o dues comprovacions diàries. L’última està prevista a la 01:00 UTC del dia següent.",
  "payments.backup.matched": "Pagaments de terminals independents que coincideixen",
  "payments.backup.recorded_unmatched": "Cap cobrament de SumUp coincideix, comprova-ho a SumUp",
  "payments.backup.exceptions": "Pagaments de terminals independents per comprovar",
  "payments.backup.ambiguous": "Diverses coincidències possibles, comprova-ho a SumUp",
  "payments.backup.unmatched": "Cap registre coincideix, comprova-ho a SumUp",
  "payments.backup.empty": "No hi ha pagaments en aquesta comparació.",
  "payments.backup.load_failed": "No s’ha pogut carregar la comparació de SumUp.",
  "payments.backup.retry": "Actualitza la comparació",
  "payments.backup.recorded": "Pagament registrat",
  "payments.backup.order": "Comanda",
  "payments.backup.machine": "Terminal",
  "payments.backup.operation": "Número d’operació",
  "payments.backup.note":
    "Els pagaments de terminals independents coincideixen si tenen el mateix import, amb la propina inclosa, i es van fer amb un màxim de 30 minuts de diferència. La comparació no modifica els pagaments ni envia devolucions.",
  "payments.paired.title": "Lectors de targetes vinculats",
  "payments.paired.time": "Hora",
  "payments.paired.bill_number": "compte {number}",
  "payments.paired.reader": "Lector",
  "payments.paired.totals": "{matched} amb coincidència · {toCheck} per comprovar",
  "payments.paired.incomplete":
    "Comprovació incompleta. No s’han pogut comprovar alguns pagaments d’aquest dia.",
  "payments.paired.empty": "Cap pagament de lectors vinculats té aquest estat.",
  "payments.paired.problem": "Per comprovar",
  "payments.paired.matched": "Coincident",
  "payments.paired.resolved": "Resolt",
  "payments.paired.all": "Tots els estats",
  "payments.paired.refunded_before_check": "Retornat abans de comprovar",
  "payments.paired.partly_refunded_before_check": "Retornat en part abans de comprovar",
  "payments.paired.refunded_at_sumup": "Retornat només a SumUp",
  "payments.paired.not_checked": "Sense comprovar",
  "payments.paired.missing_local": "Falta el cobrament a Waitron",
  "payments.paired.drift": "L’import no coincideix",
  "payments.paired.orphan": "Pagament pendent de conciliació",
  "payments.paired.unsettled": "SumUp no ha confirmat el cobrament",
  "payments.paired.lost_settlement":
    "Cobrament trobat després que Waitron el marqués com a impagat",
  "payments.stuck.order": "Comanda {number}",
  "payments.stuck.device": "Dispositiu",
  "payments.stuck.provider": "Proveïdor",
  "payments.stuck.amount": "Import",
  "payments.stuck.started": "Inici",
  "payments.stuck.provider_disconnected": "Aquest proveïdor de targetes ja no està connectat.",
  "payments.partial.retain_unconfirmed":
    "El proveïdor no ha pogut confirmar l’assignació. Els diners continuen retinguts.",
  "payments.partial.retain": "Conserva l’import en aquest compte",
  "payments.partial.retain_instructions":
    "Assigna {applied} a aquest compte i conserva {tip} de propina. El personal cobrarà els {outstanding} pendents. En confirmar, Waitron consulta el proveïdor una vegada i registra l’assignació. No envia cap cobrament ni devolució.",
  "payments.partial.retained":
    "L’import restant s’ha registrat al compte. Cobra només el que queda pendent.",
  "payments.partial.failed_link": "Aquest pagament del compte ja ha fallat.",
  "payments.partial.amounts":
    "Cobrat {captured} · Retornat {refunded} · Encara retingut {remaining}",
  "payments.partial.confirm": "Confirma la devolució íntegra",
  "payments.partial.instructions":
    "Retorna els {remaining} pendents a {provider} i confirma-ho aquí. Waitron consulta el registre del proveïdor i allibera el pagament només quan s’ha retornat tot l’import cobrat. Això no envia cap devolució ni registra cap venda.",
  "payments.partial.reference_missing":
    "Waitron ha registrat una devolució sense el número de devolució del proveïdor. El pagament no es pot alliberar des d’aquí.",
  "payments.partial.released":
    "Pagament retornat íntegrament. La comanda queda pendent dels altres pagaments.",
  "payments.partial.unconfirmed":
    "El proveïdor no ha pogut confirmar la devolució íntegra. El pagament continua retingut.",
  "payments.partial.failed": "Waitron no ha pogut confirmar l’acció.",
  "payments.tender.heading": "Devolucions després de facturar",
  "payments.tender.completed": "Devolució completada. La factura original no canvia.",
  "payments.tender.failed": "No s’ha fet la devolució. La factura original no canvia.",
  "payments.tender.check_heading": "Vols comprovar aquesta devolució amb el proveïdor?",
  "payments.tender.check_body":
    "Waitron consultarà {order} amb el proveïdor de targetes i només en registrarà el resultat si es confirma. Si el resultat és incert, la devolució continua pendent, els diners queden reservats i la factura original no canvia.",
  "payments.tender.sale": "Factura {id}",
  "payments.tender.attempt": "Intent de devolució",
  "payments.tender.reference": "Referència del pagament al proveïdor",
  "payments.tender.intro": "Això retorna diners. La factura original no canvia.",
  "payments.bill.heading": "Pagaments i devolucions de comptes pendents del proveïdor",
  "payments.bill.intro": "Consulta el proveïdor de targetes abans de registrar un resultat.",
  "payments.bill.payments": "Pagaments de comptes",
  "payments.bill.refunds": "Devolucions",
  "payments.bill.no_payments": "No hi ha pagaments de comptes per comprovar.",
  "payments.bill.no_refunds": "No hi ha devolucions de comptes per comprovar.",
  "payments.bill.payments_load_failed": "No s’han pogut carregar els pagaments de comptes.",
  "payments.bill.refunds_load_failed": "No s’han pogut carregar les devolucions de comptes.",
  "payments.tender.load_failed": "No s’han pogut carregar les devolucions després de facturar.",
  "payments.held.load_failed": "No s’han pogut carregar els pagaments retinguts.",
  "payments.abandoned.load_failed":
    "No s’han pogut carregar les devolucions de comandes abandonades.",
  "payments.bill.refresh": "Actualitza la llista",
  "payments.held.heading": "Pagaments retinguts per diferència d’import en la liquidació",
  "payments.held.intro": "Revisa aquests pagaments i registra com has resolt cadascun.",
  "payments.held.amounts": "Cobrat {amount} · Liquidat per {provider}: {providerAmount}",
  "payments.held.record": "Registra el resultat",
  "payments.held.dialog_heading": "Registra què s’ha fet",
  "payments.held.charged_here": "Cobrat aquí",
  "payments.held.provider_paid": "Liquidat per {provider}",
  "payments.held.outcome": "Resultat",
  "payments.held.refunded_option": "Retornat",
  "payments.held.put_on_bill_option": "Afegit a un compte",
  "payments.held.refunded_instruction":
    "Retornat. Fes la devolució des del tauler del proveïdor de targetes.",
  "payments.held.put_on_bill_instruction":
    "Afegit a un compte. Torna a afegir els plats i registra el cobrament existent com a pagament en un altre terminal.",
  "payments.held.guide": "Com resoldre un pagament amb targeta retingut",
  "payments.held.note": "Nota",
  "payments.held.confirm": "Registra",
  "payments.held.outcome_required": "Tria què s’ha fet.",
  "payments.held.recorded": "Resultat registrat. El pagament ja no està pendent de comprovació.",
  "payments.bill.provider_unknown": "Proveïdor sense registrar",
  "payments.bill.provider_state": "Registre del pagament",
  "payments.bill.state_attempting": "El lector encara el processa",
  "payments.bill.state_failed": "Marcat com a fallit, confirma-ho amb el proveïdor",
  "payments.bill.state_charged": "Cobrament registrat",
  "payments.bill.state_started": "Iniciat",
  "payments.bill.state_missing": "Cap registre del proveïdor",
  "payments.bill.refund_reason": "Motiu",
  "payments.bill.sent_at": "Enviat al proveïdor",
  "payments.bill.not_sent": "Sense enviar",
  "payments.bill.send_count": "Intents d’enviament",
  "payments.bill.payment_attempting": "El lector encara processa aquest pagament.",
  "payments.bill.payment_unreachable":
    "Waitron no ha pogut contactar amb el proveïdor de targetes. El compte continua bloquejat.",
  "payments.bill.payment_ambiguous":
    "La resposta del proveïdor no aclareix el resultat del pagament.",
  "payments.bill.payment_copied":
    "Aquest servidor no té cap registre del proveïdor per a aquest pagament. El compte és anterior a un canvi d’emergència o a una restauració. És possible que s’hagi cobrat a la targeta.",
  "payments.bill.refund_pending":
    "El proveïdor encara no ha completat la devolució. El compte continua bloquejat.",
  "payments.bill.refund_not_found":
    "El proveïdor no ha trobat la devolució. El resultat continua sent incert.",
  "payments.bill.refund_ambiguous": "El proveïdor mostra més d’una devolució possible.",
  "payments.bill.refund_unreachable":
    "Waitron no ha pogut consultar aquesta devolució amb el proveïdor. El compte continua bloquejat.",
  "payments.bill.check": "Comprova amb el proveïdor",
  "payments.bill.check_heading": "Vols comprovar aquesta operació del compte amb el proveïdor?",
  "payments.bill.check_body":
    "Waitron consultarà {order} amb el proveïdor de targetes i només en registrarà el resultat si el pot confirmar. Si el resultat és incert, el compte continua bloquejat.",
  "payments.bill.check_failed": "Waitron no ha pogut interpretar la resposta del proveïdor.",
  "payments.bill.attest": "Registra el resultat confirmat",
  "payments.bill.attest_heading": "Registra el resultat confirmat pel proveïdor",
  "payments.bill.attest_body":
    "Comprova {order} al tauler del proveïdor o consulta el seu servei d’assistència. Un tauler buit o un total que no ha canviat no confirmen cap resultat. Registra només el que confirmi el proveïdor. La nota i el PIN d’encarregat es desen al registre d’auditoria.",
  "payments.bill.outcome": "Resultat confirmat",
  "payments.bill.choose_outcome": "Tria un resultat",
  "payments.bill.received_option": "Pagament rebut",
  "payments.bill.completed_option": "Devolució completada",
  "payments.bill.failed_payment_option": "Pagament no cobrat",
  "payments.bill.failed_refund_option": "Devolució no feta",
  "payments.bill.note": "Nota sobre la confirmació del proveïdor",
  "payments.bill.pin": "PIN d’encarregat",
  "payments.bill.show_manager_pin": "Mostra el PIN d’encarregat",
  "payments.bill.hide_manager_pin": "Amaga el PIN d’encarregat",
  "payments.bill.outcome_required": "Tria el resultat que ha confirmat el proveïdor.",
  "payments.bill.note_required": "Escriu què ha confirmat el proveïdor.",
  "payments.bill.pin_required": "Introdueix el teu PIN d’encarregat.",
  "payments.bill.received": "Pagament rebut. S’ha actualitzat el compte.",
  "payments.bill.not_charged": "Pagament no cobrat. S’ha actualitzat el compte.",
  "payments.bill.completed": "Devolució completada. S’ha actualitzat el compte.",
  "payments.bill.failed": "No s’ha fet la devolució. S’ha actualitzat el compte.",
} satisfies Partial<Record<StringKey, string>>;

export const valencianPaymentChecks = {
  "payments.refunds.confirmed": "Coincidixen la devolució i l’import",
  "payments.refunds.amount": "Els imports de la devolució no coincidixen",
  "payments.backup.matched": "Pagaments de terminals independents que coincidixen",
  "payments.backup.note":
    "Els pagaments de terminals independents coincidixen si tenen el mateix import, amb la propina inclosa, i es van fer amb un màxim de 30 minuts de diferència. La comparació no modifica els pagaments ni envia devolucions.",
  "payments.bill.payment_ambiguous":
    "La resposta del proveïdor no aclarix el resultat del pagament.",
  "payments.refunds.outside": "Registrades fora d’esta comparació",
  "payments.refunds.amount_agreement":
    "L’import coincidix, però no s’ha verificat que siga la mateixa devolució",
  "payments.refunds.missing_local": "Cap devolució registrada coincidix",
  "payments.refunds.missing_provider": "Cap devolució de SumUp coincidix",
  "payments.backup.recorded_unmatched": "Cap cobrament de SumUp coincidix, comprova-ho a SumUp",
  "payments.backup.unmatched": "Cap registre coincidix, comprova-ho a SumUp",
  "payments.backup.empty": "No hi ha pagaments en esta comparació.",
  "payments.paired.incomplete":
    "Comprovació incompleta. No s’han pogut comprovar alguns pagaments d’este dia.",
  "payments.paired.empty": "Cap pagament de lectors vinculats té este estat.",
  "payments.paired.drift": "L’import no coincidix",
  "payments.paired.lost_settlement":
    "Cobrament trobat després que Waitron el marcara com a impagat",
  "payments.stuck.provider_disconnected": "Este proveïdor de targetes ja no està connectat.",
  "payments.partial.retain": "Conserva l’import en este compte",
  "payments.partial.retain_instructions":
    "Assigna {applied} a este compte i conserva {tip} de propina. El personal cobrarà els {outstanding} pendents. En confirmar, Waitron consulta el proveïdor una vegada i registra l’assignació. No envia cap cobrament ni devolució.",
  "payments.partial.failed_link": "Este pagament del compte ja ha fallat.",
  "payments.partial.instructions":
    "Retorna els {remaining} pendents a {provider} i confirma-ho ací. Waitron consulta el registre del proveïdor i allibera el pagament només quan s’ha retornat tot l’import cobrat. Això no envia cap devolució ni registra cap venda.",
  "payments.partial.reference_missing":
    "Waitron ha registrat una devolució sense el número de devolució del proveïdor. El pagament no es pot alliberar des d’ací.",
  "payments.tender.check_heading": "Vols comprovar esta devolució amb el proveïdor?",
  "payments.held.intro": "Revisa estos pagaments i registra com has resolt cadascun.",
  "payments.held.charged_here": "Cobrat ací",
  "payments.bill.payment_attempting": "El lector encara processa este pagament.",
  "payments.bill.payment_copied":
    "Este servidor no té cap registre del proveïdor per a este pagament. El compte és anterior a un canvi d’emergència o a una restauració. És possible que s’haja cobrat a la targeta.",
  "payments.bill.refund_unreachable":
    "Waitron no ha pogut consultar esta devolució amb el proveïdor. El compte continua bloquejat.",
  "payments.bill.check_heading": "Vols comprovar esta operació del compte amb el proveïdor?",
  "payments.bill.attest_body":
    "Comprova {order} en el tauler del proveïdor o consulta el seu servici d’assistència. Un tauler buit o un total que no ha canviat no confirmen cap resultat. Registra només el que confirme el proveïdor. La nota i el PIN d’encarregat es guarden en el registre d’auditoria.",
  "payments.bill.pin_required": "Introduïx el teu PIN d’encarregat.",
} satisfies Partial<Record<keyof typeof catalanPaymentChecks, string>>;
