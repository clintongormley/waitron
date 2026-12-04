import type { StringKey } from "../strings.js";

export const catalanBackupRecovery = {
  "action.decrease": "Redueix {label}",
  "action.increase": "Augmenta {label}",
  "problem_report.title": "Informa d’un problema",
  "master_key_dialog.heading": "Vols crear una clau mestra nova?",
  "master_key_dialog.text":
    "Fes-ho només si has perdut la clau mestra o si algú que no l’hauria de tenir l’ha pogut veure. Les còpies anteriors encara necessiten la clau antiga. Guarda el paquet antic i tots els anteriors mentre conservis alguna còpia de seguretat que pugui necessitar alguna d’aquestes claus. La clau nova es mostra una sola vegada, en un paquet de recuperació nou.",
  "master_key_dialog.make": "Crea una clau mestra nova",
  "master_key_dialog.stop": "Atura",
  "master_key_shown.heading": "Paquet de recuperació",
  "master_key_shown.lead":
    "Descarrega o imprimeix el paquet de recuperació i guarda’l en un lloc segur, lluny d’aquest servidor.",
  "master_key_shown.warning": "La clau mestra només es mostra ara.",
  "master_key_shown.backup_key_unchanged":
    "El servidor ha adoptat la clau mestra nova, però les còpies encara fan servir la clau de les còpies antiga. Quan acabis aquí, tria «Canvia la clau de les còpies» a la targeta «Paquet de recuperació» i escriu la clau mestra nova.",
  "master_key_shown.key_name": "Clau mestra · {name}",
  "master_key_shown.download": "Descarrega",
  "master_key_shown.print": "Imprimeix",
  "master_key_shown.copy": "Copia",
  "master_key_shown.copied": "S’ha copiat.",
  "master_key_shown.copy_failed": "No s’ha pogut copiar. Tria «Descarrega» o «Imprimeix».",
  "master_key_shown.print_failed": "El navegador ha blocat la impressió. Tria «Descarrega».",
  "master_key_shown.continue": "Continua",
  "backup_check.heading": "Comprova una còpia de seguretat",
  "backup_check.intro":
    "Escriu la clau mestra per comprovar la còpia més recent. No es restaura res.",
  "backup_check.submit": "Comprova la còpia",
  "backup_check.working": "S’està comprovant la còpia…",
  "backup_check.success": "La còpia del {date} s’obre amb la clau mestra.",
  "backup_check.no_archive":
    "Encara no hi ha cap còpia. Torna-ho a comprovar després de la primera còpia.",
  "backup_check.older_key":
    "La còpia més recent necessita la clau mestra amb data {keyName}. Escriu aquesta clau o torna-ho a comprovar després de la pròxima còpia.",
  "backup_check.secrets":
    "No s’han pogut obrir les dades secretes de la còpia. Crea una clau mestra nova i torna-ho a comprovar després de la pròxima còpia.",
  "backup_check.wrong_key":
    "La còpia no s’ha obert amb aquesta clau mestra. Comprova-la i torna-la a escriure.",
  "backup_check.last": "Última comprovació amb la clau mestra",
  "backup_key_dialog.text":
    "Les còpies noves faran servir la clau número {number}. Els servidors que hagis tret del local no les podran llegir. Les còpies anteriors encara s’obren amb la clau mestra.",
  "backup_key_dialog.done": "Ara les còpies fan servir la clau número {number}.",
  "backup_key_dialog.saved_not_loaded":
    "S’han desat els canvis, però el servidor no ha pogut carregar els ajustos nous. Torna a carregar la pàgina.",
  "backup_key_dialog.unconfirmed":
    "S’ha desat la clau de les còpies número {number}, però el servidor no ha pogut confirmar que les còpies la facin servir. Torna a carregar la pàgina. Si el missatge torna a sortir, deixa de canviar els ajustos de les còpies aquí.",
  "master_key_refusal.no_master_key":
    "Clau mestra incorrecta. Aquest local encara no té cap clau mestra. Tria «Crea una clau mestra nova» a la targeta «Paquet de recuperació».",
  "recovery_pack_dialog.heading": "Imprimeix el paquet de recuperació",
  "recovery_pack_dialog.intro":
    "Escriu la clau mestra per imprimir una còpia nova del paquet de recuperació.",
  "recovery_pack_dialog.make": "Imprimeix el paquet de recuperació",
  "recovery_pack_dialog.limited":
    "Hi ha massa sol·licituds de recuperació en curs o rebudes fa poc. Espera un minut i torna-ho a provar, o tria «Cancel·la».",
  "recovery_pack_dialog.lost_new_key":
    "La clau mestra nova no ha arribat a aquest navegador. El servidor ha conservat la clau actual.",
  "recovery_pack_dialog.lost_new_key_choices":
    "«Crea una clau mestra nova» ho torna a provar. «Atura» tanca aquesta finestra.",
  "recovery_pack_dialog.not_kept":
    "El servidor no ha adoptat la clau mestra nova i ha conservat l’actual.",
  "recovery_pack_dialog.disk_host_unavailable":
    "El servidor no ha pogut preparar el disc per a aquesta clau mestra. Guarda les dues claus. Comprova que el servidor tingui la versió actual de Waitron i tria «Torna-ho a provar».",
  "recovery_pack_dialog.disk_host_retry":
    "El servidor no ha pogut preparar el disc per a aquesta clau mestra. Guarda les dues claus, espera un moment i tria «Torna-ho a provar».",
  "recovery_pack_dialog.not_known":
    "Pot ser que el servidor faci servir aquesta clau mestra nova. Aquest navegador no ho ha pogut confirmar. Guarda aquest paquet i tria «Torna-ho a provar». «Atura» tanca aquesta finestra.",
  "recovery_pack_dialog.lost":
    "Pot ser que el servidor hagi creat el paquet de recuperació, però no ha arribat a aquest navegador.",
  "recovery_pack_dialog.lost_choices":
    "«Torna-ho a provar» demana un paquet nou al servidor. «Atura» tanca aquesta finestra sense canviar res.",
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
  "backup_evidence.reading": "S’està llegint el registre del servidor…",
  "backup_evidence.failed":
    "Waitron no ha pogut llegir aquestes dades del servidor. «{read_again}» ho torna a provar. No s’ha canviat res.",
  "backup_evidence.not_permitted":
    "Aquest compte ja no té permís per gestionar el servidor. Per veure les dades, inicia sessió com a administrador. Primer es tancarà la sessió actual.",
  "backup_evidence.read_again": "Torna a llegir",
  "backup_evidence.stop": "Atura",
} satisfies Partial<Record<StringKey, string>>;

export const valencianBackupRecovery = {
  "action.decrease": "Reduïx {label}",
  "master_key_dialog.text":
    "Fes-ho només si has perdut la clau mestra o si algú que no l’hauria de tindre l’ha pogut vore. Les còpies anteriors encara necessiten la clau antiga. Guarda el paquet antic i tots els anteriors mentres conserves alguna còpia de seguretat que puga necessitar alguna d’estes claus. La clau nova es mostra una sola vegada, en un paquet de recuperació nou.",
  "master_key_dialog.stop": "Para",
  "master_key_shown.lead":
    "Descarrega o imprimix el paquet de recuperació i guarda’l en un lloc segur, lluny d’este servidor.",
  "master_key_shown.backup_key_unchanged":
    "El servidor ha adoptat la clau mestra nova, però les còpies encara fan servir la clau de les còpies antiga. Quan acabes ací, tria «Canvia la clau de les còpies» en la targeta «Paquet de recuperació» i escriu la clau mestra nova.",
  "master_key_shown.print": "Imprimix",
  "master_key_shown.copy_failed": "No s’ha pogut copiar. Tria «Descarrega» o «Imprimix».",
  "backup_check.intro":
    "Escriu la clau mestra per a comprovar la còpia més recent. No es restaura res.",
  "backup_check.success": "La còpia del {date} s’obri amb la clau mestra.",
  "backup_check.older_key":
    "La còpia més recent necessita la clau mestra amb data {keyName}. Escriu esta clau o torna-ho a comprovar després de la pròxima còpia.",
  "backup_check.wrong_key":
    "La còpia no s’ha obert amb esta clau mestra. Comprova-la i torna-la a escriure.",
  "backup_key_dialog.text":
    "Les còpies noves faran servir la clau número {number}. Els servidors que hages tret del local no les podran llegir. Les còpies anteriors encara s’obrin amb la clau mestra.",
  "backup_key_dialog.saved_not_loaded":
    "S’han guardat els canvis, però el servidor no ha pogut carregar els ajustos nous. Torna a carregar la pàgina.",
  "backup_key_dialog.unconfirmed":
    "S’ha guardat la clau de les còpies número {number}, però el servidor no ha pogut confirmar que les còpies la facen servir. Torna a carregar la pàgina. Si el missatge torna a eixir, deixa de canviar els ajustos de les còpies ací.",
  "master_key_refusal.no_master_key":
    "Clau mestra incorrecta. Este local encara no té cap clau mestra. Tria «Crea una clau mestra nova» en la targeta «Paquet de recuperació».",
  "recovery_pack_dialog.heading": "Imprimix el paquet de recuperació",
  "recovery_pack_dialog.intro":
    "Escriu la clau mestra per a imprimir una còpia nova del paquet de recuperació.",
  "recovery_pack_dialog.make": "Imprimix el paquet de recuperació",
  "recovery_pack_dialog.lost_new_key":
    "La clau mestra nova no ha arribat a este navegador. El servidor ha conservat la clau actual.",
  "recovery_pack_dialog.lost_new_key_choices":
    "«Crea una clau mestra nova» ho torna a provar. «Para» tanca esta finestra.",
  "recovery_pack_dialog.disk_host_unavailable":
    "El servidor no ha pogut preparar el disc per a esta clau mestra. Guarda les dos claus. Comprova que el servidor tinga la versió actual de Waitron i tria «Torna-ho a provar».",
  "recovery_pack_dialog.disk_host_retry":
    "El servidor no ha pogut preparar el disc per a esta clau mestra. Guarda les dos claus, espera un moment i tria «Torna-ho a provar».",
  "recovery_pack_dialog.not_known":
    "Pot ser que el servidor faça servir esta clau mestra nova. Este navegador no ho ha pogut confirmar. Guarda este paquet i tria «Torna-ho a provar». «Para» tanca esta finestra.",
  "recovery_pack_dialog.lost":
    "Pot ser que el servidor haja creat el paquet de recuperació, però no ha arribat a este navegador.",
  "recovery_pack_dialog.lost_choices":
    "«Torna-ho a provar» demana un paquet nou al servidor. «Para» tanca esta finestra sense canviar res.",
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
  "backup_evidence.failed":
    "Waitron no ha pogut llegir estes dades del servidor. «{read_again}» ho torna a provar. No s’ha canviat res.",
  "backup_evidence.not_permitted":
    "Este compte ja no té permís per a gestionar el servidor. Per a vore les dades, inicia sessió com a administrador. Primer es tancarà la sessió actual.",
  "backup_evidence.stop": "Para",
} satisfies Partial<Record<StringKey, string>>;
