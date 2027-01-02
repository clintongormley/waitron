import {
  PACK_DOWNLOADED,
  PACK_WARNING,
  PACK_KEY_LABEL,
  SETUP_PACK_LEAD,
} from "@waitron/recovery-pack/src/i18n/pack-words.js";
import type { StringKey } from "../strings.js";

export const catalanBackupRecovery = {
  "action.decrease": "Redueix {label}",
  "action.increase": "Augmenta {label}",
  "problem_report.title": "Informa d’un problema",
  "master_key_dialog.heading": "Vols generar una clau mestra nova?",
  "todo.dismissed": "Recordatori descartat: {name}",
  "todo.title": "Pendent de fer",
  "todo.tills_title": "Caixes",
  "todo.pack":
    "No s’ha descarregat, imprès ni copiat. El necessites per obrir les còpies de seguretat.",
  "todo.pack_action": "Genera el paquet de recuperació",
  "todo.tills": "Encara no s’ha afegit cap caixa.",
  "todo.tills_action": "Afegeix una caixa",
  "todo.cards": "Encara no es pot fer servir cap lector de targetes.",
  "todo.cards_action": "Connecta un proveïdor",
  "todo.stripe": "Els lectors de targetes no funcionen fins que connectis Stripe.",
  "todo.stripe_action": "Connecta Stripe",
  "todo.email": "El servidor no pot enviar tiquets per correu.",
  "todo.email_action": "Configura el correu",
  "todo.email_unprinted":
    "El servidor no pot enviar tiquets per correu i cap caixa té impressora de tiquets.",
  "todo.contact":
    "Els tiquets de {department} no es poden enviar per correu perquè falta el seu correu de contacte.",
  "todo.contact_unprinted":
    "Els tiquets de {department} no es poden enviar per correu perquè falta el seu correu de contacte, i cap caixa té impressora de tiquets.",
  "todo.contact_action": "Afegeix un correu de contacte",
  "todo.backups": "No hi ha còpies de seguretat fora d’aquest servidor.",
  "todo.backups_action": "Configura les còpies",
  "master_key_dialog.taken": "Algú ja ha descarregat, imprès o copiat un paquet de recuperació.",
  "master_key_dialog.text":
    "Fes-ho només si has perdut la clau mestra o si algú que no l’hauria de tenir l’ha pogut veure. Les còpies anteriors encara necessiten la clau antiga. Guarda el paquet antic i tots els anteriors mentre conservis alguna còpia de seguretat que pugui necessitar alguna d’aquestes claus. La clau nova es mostra una sola vegada, en un paquet de recuperació nou.",
  "master_key_dialog.make": "Genera una clau mestra nova",
  "master_key_dialog.stop": "Atura",
  "master_key_shown.heading": "Paquet de recuperació",
  "master_key_shown.lead": SETUP_PACK_LEAD["ca-ES"],
  "master_key_shown.earlier":
    "Si tens un paquet de recuperació anterior, guarda’l: obre les còpies de seguretat anteriors.",
  "master_key_shown.warning": PACK_WARNING["ca-ES"],
  "master_key_shown.downloaded": PACK_DOWNLOADED["ca-ES"],
  "master_key_shown.backup_key_unchanged":
    "El servidor ha adoptat la clau mestra nova, però les còpies encara fan servir la clau de les còpies antiga.",
  "master_key_shown.key_name": PACK_KEY_LABEL["ca-ES"],
  "master_key_shown.download": "Descarrega",
  "master_key_shown.print": "Imprimeix",
  "master_key_shown.copy": "Copia",
  "master_key_shown.copied": "S’ha copiat.",
  "master_key_shown.copy_failed":
    "No s’ha copiat aquesta clau mestra. Selecciona la clau mestra en aquesta pàgina i copia-la manualment.",
  "master_key_shown.print_failed":
    "El navegador ha bloquejat la impressió d’aquest paquet de recuperació. Prem «Descarrega» i imprimeix el fitxer.",
  "master_key_shown.continue": "Continua",
  "backup_check.heading": "Comprova una còpia de seguretat",
  "backup_check.intro": "No es restaura res.",
  "backup_check.submit": "Comprova la còpia",
  "backup_check.working": "S’està comprovant la còpia…",
  "backup_check.success": "La còpia del {date} s’obre amb la clau mestra.",
  "backup_check.no_archive": "Encara no hi ha cap còpia.",
  "backup_check.older_key": "La còpia més recent necessita la clau mestra amb data {keyName}.",
  "backup_check.secrets": "No s’han pogut obrir les dades secretes de la còpia.",
  "backup_check.wrong_key": "La còpia no s’ha obert amb aquesta clau mestra.",
  "backup_check.keys": "Claus",
  "backup_check.last": "Última comprovació",
  "backup_key_dialog.text":
    "Les còpies noves faran servir la clau número {number}, excepte a Waitron Cloud. Els servidors que hagis tret del local no les podran llegir. Les còpies anteriors encara s’obren amb la clau mestra.",
  "backup_key_dialog.done":
    "Ara les còpies noves fan servir la clau número {number}, excepte a Waitron Cloud.",
  "backup_key_dialog.saved_not_loaded":
    "S’han desat els canvis, però el servidor no ha pogut carregar els ajustos nous.",
  "backup_key_dialog.unconfirmed":
    "S’ha desat la clau de les còpies número {number}, però el servidor no ha pogut confirmar que les còpies la facin servir.",
  "master_key_refusal.no_master_key": "Aquest local encara no té cap clau mestra.",
  "recovery_pack_dialog.heading": "Imprimeix el paquet de recuperació",
  "recovery_pack_dialog.make": "Imprimeix el paquet de recuperació",
  "recovery_pack_dialog.limited":
    "Hi ha massa sol·licituds de recuperació en curs o rebudes fa poc.",
  "recovery_pack_dialog.lost_new_key":
    "La clau mestra nova no ha arribat a aquest navegador. El servidor ha conservat la clau actual.",
  "recovery_pack_dialog.not_kept":
    "El servidor no ha adoptat la clau mestra nova i ha conservat l’actual.",
  "recovery_pack_dialog.disk_host_unavailable":
    "El servidor no ha pogut preparar el disc per a aquesta clau mestra perquè el servei del disc no estava disponible. Pot ser que encara calgui qualsevol de les dues claus mestres.",
  "recovery_pack_dialog.disk_host_retry":
    "El servidor no ha pogut preparar el disc per a aquesta clau mestra. Pot ser que encara calgui qualsevol de les dues claus mestres.",
  "recovery_pack_dialog.not_known":
    "Pot ser que el servidor faci servir aquesta clau mestra nova. Aquest navegador no ho ha pogut confirmar.",
  "recovery_pack_dialog.lost":
    "Aquest navegador no ha rebut el paquet de recuperació. Prem Torna-ho a provar per demanar una altra còpia.",
  "recovery_pack_dialog.try_again": "Torna-ho a provar",
  "recovery_pack_dialog.stop": "Atura",
  "backup_evidence.heading": "Què ha registrat el servidor",
  "backup_evidence.happened": "Què ha passat",
  "backup_evidence.no_failures":
    "Des de l’última arrencada del servidor, no s’ha registrat cap error en fer servir els ajustos desats de les còpies.",
  "backup_evidence.again_rewritten":
    "Ha tornat a passar després de tornar a escriure els ajustos ({time}).",
  "backup_evidence.again_changed": "Ha tornat a passar després de canviar els ajustos desats.",
  "backup_evidence.written_then": "Els ajustos que va llegir s’havien escrit ({time}).",
  "backup_evidence.cause.key_version_unknown":
    "Els ajustos desats es van xifrar amb la clau número {n}. Aquest servidor té la clau número {m} i no els pot obrir.",
  "backup_evidence.cause.key_version_unknown_two":
    "Els ajustos desats es van xifrar amb la clau número {n}. Aquest servidor té les claus número {m} i {p} i no els pot obrir.",
  "backup_evidence.cause.decrypt_failed":
    "Els ajustos desats indiquen la clau número {n} d’aquest servidor, però aquesta clau no els obre. La clau es va substituir, el registre desat va canviar o bé prové d’un altre servidor. Waitron no pot distingir-ho.",
  "backup_evidence.cause.decrypt_failed_plain":
    "Els ajustos que va llegir indicaven el número d’una clau que tenia aquest servidor, però la clau d’aquell número no els va obrir. La clau es va substituir, el registre va canviar o bé provenia d’un altre servidor. Waitron no pot distingir-ho.",
  "backup_evidence.cause.malformed":
    "El registre desat s’ha obert, però no conté ajustos de còpies de seguretat.",
  "backup_evidence.cause.settings_invalid":
    "Els ajustos desats s’han obert, però no se n’ha pogut fer servir aquesta part: {part}.",
  "backup_evidence.cause.recovery_key_missing":
    "Els ajustos desats s’han llegit bé, però aquest servidor no té cap clau de xifratge per a les còpies. No es fan còpies sense aquesta clau.",
  "backup_evidence.cause.recovery_key_too_short":
    "Els ajustos desats s’han llegit bé, però la clau de xifratge de les còpies d’aquest servidor té menys de {min} caràcters.",
  "backup_evidence.cause.unknown":
    "El servidor no ha pogut fer servir els ajustos de les còpies ({code}). Waitron no en pot determinar la causa.",
  "backup_evidence.part.not_json": "format",
  "backup_evidence.part.fields": "camps",
  "backup_evidence.part.revision": "revisió",
  "backup_evidence.part.enabled": "activació o desactivació",
  "backup_evidence.part.destinations": "llista de destinacions",
  "backup_evidence.part.destination": "destinació",
  "backup_evidence.part.bucket": "camp «Nom del contenidor»",
  "backup_evidence.part.duplicate_id": "destinacions (dues tenen el mateix identificador)",
  "backup_evidence.part.duplicate_dir": "carpetes (dues són la mateixa)",
  "backup_evidence.part.buckets": "camps «Nom del contenidor»",
  "backup_evidence.part.retention": "conservació de les còpies",
  "backup_evidence.part.destinationTimeoutMs": "temps límit d’una destinació",
  "backup_evidence.part.schedule": "programació",
  "backup_evidence.part.contents": "contingut",
  "backup_evidence.now_heading": "El registre desat actual",
  "backup_evidence.rewritten":
    "S’han tornat a escriure els ajustos desats després de l’últim error. Les dades següents descriuen el registre nou.",
  "backup_evidence.removed":
    "El registre que va fallar s’ha eliminat. El registre desat actual és un altre.",
  "backup_evidence.absent": "Aquest servidor no té cap ajust de còpies de seguretat desat.",
  "backup_evidence.written": "Última escriptura: {time}, xifrada amb la clau número {n}.",
  "backup_evidence.box_keys": "Aquest servidor té la clau número {m}.",
  "backup_evidence.box_keys_two": "Aquest servidor té les claus número {m} i {p}.",
  "backup_evidence.cannot_tell":
    "Waitron no pot determinar quina carpeta o quin emmagatzematge indicaven aquests ajustos.",
  "backup_evidence.folder": "Carpeta",
  "backup_evidence.look.folder": "Existeix i és una carpeta.",
  "backup_evidence.look.missing": "No existeix.",
  "backup_evidence.look.not_a_folder": "Existeix, però no és cap carpeta.",
  "backup_evidence.look.unknown": "No s’ha pogut comprovar.",
  "backup_evidence.address": "Adreça",
  "backup_evidence.region": "Regió",
  "backup_evidence.bucket": "Nom del contenidor",
  "backup_evidence.access_key_id": "Identificador de la clau d’accés",
  "backup_evidence.archive_folder": "Carpeta de les còpies",
  "backup_evidence.key_heading": "Clau de xifratge de les còpies",
  "backup_evidence.key.missing": "Aquest servidor no té cap clau de xifratge per a les còpies.",
  "backup_evidence.key.too_short":
    "La clau de xifratge de les còpies d’aquest servidor és massa curta.",
  "backup_evidence.key.usable":
    "Aquest servidor té una clau de xifratge vàlida per a les còpies, amb l’empremta {fingerprint}.",
  "backup_evidence.key.usable_plain":
    "Aquest servidor té una clau de xifratge vàlida per a les còpies.",
  "backup_evidence.reads_now":
    "Ara es poden llegir els ajustos desats. Les còpies continuen desactivades fins que es tornin a desar els ajustos, es canviï la clau de xifratge de les còpies o es reiniciï el servidor. No s’ha canviat res.",
  "backup_evidence.turn_on":
    "Si tornes a triar les destinacions al formulari de sota i prems «{apply}», se substituirà el registre desat.",
  "backup_evidence.turn_on_new":
    "Si tries les destinacions al formulari de sota i prems «{apply}», es desaran els ajustos nous.",
  "backup_evidence.choices":
    "«{read_again}» torna a llegir aquestes dades sense canviar res ni activar les còpies. «{stop}» tanca aquest tauler sense enviar res.",
  "backup_evidence.failed": "No s’ha pogut carregar el que ha registrat el servidor.",
  "backup_evidence.not_permitted":
    "Aquest compte ja no té permís per gestionar el servidor i les dades no es poden mostrar. Si inicies sessió com a administrador, primer es tancarà la sessió actual.",
  "backup_evidence.read_again": "Torna a llegir",
  "backup_evidence.stop": "Atura",
} satisfies Partial<Record<StringKey, string>>;

export const valencianBackupRecovery = {
  "action.decrease": "Reduïx {label}",
  "todo.pack":
    "No s’ha descarregat, imprés ni copiat. El necessites per a obrir les còpies de seguretat.",
  "todo.tills_action": "Afig una caixa",
  "todo.cards": "Encara no es pot usar cap lector de targetes.",
  "todo.stripe": "Els lectors de targetes no funcionen fins que connectes Stripe.",
  "todo.contact_action": "Afig un correu de contacte",
  "todo.backups": "No hi ha còpies de seguretat fora d’este servidor.",
  "master_key_dialog.taken": "Algú ja ha descarregat, imprés o copiat un paquet de recuperació.",
  "master_key_dialog.text":
    "Fes-ho només si has perdut la clau mestra o si algú que no l’hauria de tindre l’ha pogut vore. Les còpies anteriors encara necessiten la clau antiga. Guarda el paquet antic i tots els anteriors mentres conserves alguna còpia de seguretat que puga necessitar alguna d’estes claus. La clau nova es mostra una sola vegada, en un paquet de recuperació nou.",
  "master_key_dialog.stop": "Para",
  "master_key_shown.print_failed":
    "El navegador ha bloquejat la impressió d’este paquet de recuperació. Prem «Descarrega» i imprimix el fitxer.",
  "master_key_shown.lead": SETUP_PACK_LEAD["ca-ES-valencia"],
  "master_key_shown.warning": PACK_WARNING["ca-ES-valencia"],
  "master_key_shown.earlier":
    "Si tens un paquet de recuperació anterior, guarda’l: obri les còpies de seguretat anteriors.",
  "master_key_shown.backup_key_unchanged":
    "El servidor ha adoptat la clau mestra nova, però les còpies encara fan servir la clau de les còpies antiga.",
  "master_key_shown.print": "Imprimix",
  "master_key_shown.copy_failed":
    "No s’ha copiat esta clau mestra. Selecciona la clau mestra en esta pàgina i copia-la manualment.",
  "backup_check.intro": "No es restaura res.",
  "backup_check.success": "La còpia del {date} s’obri amb la clau mestra.",
  "backup_check.older_key": "La còpia més recent necessita la clau mestra amb data {keyName}.",
  "backup_check.wrong_key": "La còpia no s’ha obert amb esta clau mestra.",
  "backup_key_dialog.text":
    "Les còpies noves faran servir la clau número {number}, excepte a Waitron Cloud. Els servidors que hages tret del local no les podran llegir. Les còpies anteriors encara s’obrin amb la clau mestra.",
  "backup_key_dialog.saved_not_loaded":
    "S’han guardat els canvis, però el servidor no ha pogut carregar els ajustos nous.",
  "backup_key_dialog.unconfirmed":
    "S’ha guardat la clau de les còpies número {number}, però el servidor no ha pogut confirmar que les còpies la facen servir.",
  "master_key_refusal.no_master_key": "Este local encara no té cap clau mestra.",
  "recovery_pack_dialog.heading": "Imprimix el paquet de recuperació",
  "recovery_pack_dialog.make": "Imprimix el paquet de recuperació",
  "recovery_pack_dialog.lost_new_key":
    "La clau mestra nova no ha arribat a este navegador. El servidor ha conservat la clau actual.",
  "recovery_pack_dialog.disk_host_unavailable":
    "El servidor no ha pogut preparar el disc per a esta clau mestra perquè el servici del disc no estava disponible. Pot ser que encara calga qualsevol de les dos claus mestres.",
  "recovery_pack_dialog.disk_host_retry":
    "El servidor no ha pogut preparar el disc per a esta clau mestra. Pot ser que encara calga qualsevol de les dos claus mestres.",
  "recovery_pack_dialog.not_known":
    "Pot ser que el servidor faça servir esta clau mestra nova. Este navegador no ho ha pogut confirmar.",
  "recovery_pack_dialog.lost":
    "Este navegador no ha rebut el paquet de recuperació. Prem Torna-ho a provar per a demanar una altra còpia.",
  "recovery_pack_dialog.stop": "Para",
  "backup_evidence.no_failures":
    "Des de l’última arrancada del servidor, no s’ha registrat cap error en fer servir els ajustos guardats de les còpies.",
  "backup_evidence.again_changed": "Ha tornat a passar després de canviar els ajustos guardats.",
  "backup_evidence.cause.key_version_unknown":
    "Els ajustos guardats es van xifrar amb la clau número {n}. Este servidor té la clau número {m} i no els pot obrir.",
  "backup_evidence.cause.key_version_unknown_two":
    "Els ajustos guardats es van xifrar amb la clau número {n}. Este servidor té les claus número {m} i {p} i no els pot obrir.",
  "backup_evidence.cause.decrypt_failed":
    "Els ajustos guardats indiquen la clau número {n} d’este servidor, però esta clau no els obri. La clau es va substituir, el registre guardat va canviar o bé prové d’un altre servidor. Waitron no pot distingir-ho.",
  "backup_evidence.cause.decrypt_failed_plain":
    "Els ajustos que va llegir indicaven el número d’una clau que tenia este servidor, però la clau d’aquell número no els va obrir. La clau es va substituir, el registre va canviar o bé provenia d’un altre servidor. Waitron no pot distingir-ho.",
  "backup_evidence.cause.malformed":
    "El registre guardat s’ha obert, però no conté ajustos de còpies de seguretat.",
  "backup_evidence.cause.settings_invalid":
    "Els ajustos guardats s’han obert, però no se n’ha pogut fer servir esta part: {part}.",
  "backup_evidence.cause.recovery_key_missing":
    "Els ajustos guardats s’han llegit bé, però este servidor no té cap clau de xifratge per a les còpies. No es fan còpies sense esta clau.",
  "backup_evidence.cause.recovery_key_too_short":
    "Els ajustos guardats s’han llegit bé, però la clau de xifratge de les còpies d’este servidor té menys de {min} caràcters.",
  "backup_evidence.part.duplicate_id": "destinacions (dos tenen el mateix identificador)",
  "backup_evidence.part.duplicate_dir": "carpetes (dos són la mateixa)",
  "backup_evidence.now_heading": "El registre guardat actual",
  "backup_evidence.rewritten":
    "S’han tornat a escriure els ajustos guardats després de l’últim error. Les dades següents descriuen el registre nou.",
  "backup_evidence.removed":
    "El registre que va fallar s’ha eliminat. El registre guardat actual és un altre.",
  "backup_evidence.absent": "Este servidor no té cap ajust de còpies de seguretat guardat.",
  "backup_evidence.box_keys": "Este servidor té la clau número {m}.",
  "backup_evidence.box_keys_two": "Este servidor té les claus número {m} i {p}.",
  "backup_evidence.cannot_tell":
    "Waitron no pot determinar quina carpeta o quin emmagatzematge indicaven estos ajustos.",
  "backup_evidence.look.folder": "Existix i és una carpeta.",
  "backup_evidence.look.missing": "No existix.",
  "backup_evidence.look.not_a_folder": "Existix, però no és cap carpeta.",
  "backup_evidence.key.missing": "Este servidor no té cap clau de xifratge per a les còpies.",
  "backup_evidence.key.too_short":
    "La clau de xifratge de les còpies d’este servidor és massa curta.",
  "backup_evidence.key.usable":
    "Este servidor té una clau de xifratge vàlida per a les còpies, amb l’empremta {fingerprint}.",
  "backup_evidence.key.usable_plain":
    "Este servidor té una clau de xifratge vàlida per a les còpies.",
  "backup_evidence.reads_now":
    "Ara es poden llegir els ajustos guardats. Les còpies continuen desactivades fins que es tornen a guardar els ajustos, es canvie la clau de xifratge de les còpies o es reinicie el servidor. No s’ha canviat res.",
  "backup_evidence.turn_on":
    "Si tornes a triar les destinacions en el formulari de baix i prems «{apply}», se substituirà el registre guardat.",
  "backup_evidence.turn_on_new":
    "Si tries les destinacions en el formulari de baix i prems «{apply}», es guardaran els ajustos nous.",
  "backup_evidence.choices":
    "«{read_again}» torna a llegir estes dades sense canviar res ni activar les còpies. «{stop}» tanca este tauler sense enviar res.",
  "backup_evidence.failed": "No s’ha pogut carregar el que ha registrat el servidor.",
  "backup_evidence.not_permitted":
    "Este compte ja no té permís per a gestionar el servidor i les dades no es poden mostrar. Si inicies sessió com a administrador, primer es tancarà la sessió actual.",
  "backup_evidence.stop": "Para",
} satisfies Partial<Record<StringKey, string>>;
