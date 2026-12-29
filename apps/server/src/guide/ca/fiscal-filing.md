# Enviament fiscal

A **Enviament fiscal** veuràs com s’envien els registres de facturació d’aquest servidor a l’AEAT,
l’Agència Tributària, quins necessiten una decisió i quins tenen un avís. Un administrador pot
enviar una esmena des d’un cas que ofereixi aquesta opció.

## Obre la pàgina {#open}

Obre **Vendes i impostos → Enviament fiscal**. Hi tenen accés els encarregats i els administradors.

Quan obres la pàgina, es llegeixen les dades del servidor. Per posar les xifres al dia, tria
**Actualitza**. Si l’actualització falla, continues veient les xifres anteriors. Abans de
comparar-les, mira **Última lectura**. Hi veuràs el dia i l’hora, per exemple **Avui 13:09**.

## Conflicte d’identitat {#conflict}

Si el servidor ha deixat d’emetre factures per un conflicte d’identitat, un requadre vermell a
la part superior t’ho indica i mostra cada factura afectada amb les dades que en té l’AEAT.
Tria un número de factura amb enllaç per obrir el cas d’enviament. A **Detalls tècnics** trobaràs
el text de l’AEAT, la seva empremta i el nom de la instal·lació. Tria **Obre la recuperació del conflicte**
i segueix els passos de [Resol un conflicte d’identitat de facturació](box-status.md#invoice-conflict).
Necessites la clau mestra.

## Estat dels enviaments {#progress}

A **Estat dels enviaments** veuràs quants registres del servidor hi ha en cada estat. Poden estar
pendents, en curs, acceptats, acceptats amb errors, rebutjats o apartats.
**Pendent més antic** i **Últim acceptat** t’indiquen si es continuen enviant registres.
**Rebutjats** no inclou les factures ja corregides o tornades a enviar.
Per tornar a enviar els pendents sense esperar que acabi la pausa del servidor, tria
**Torna-ho a provar ara** a [Estat del servidor](box-status.md#retry-now).

En Demostració i Preparació, les vendes de pràctica no s’envien mai a l’Agència Tributària. L’informe les compta com a acceptades i **Últim acceptat** mostra l’hora del registre més recent. Una factura amb un avís pot dir **Pràctica: es mostra com a acceptat.**

Si la pàgina indica que no es pot enviar res fins que s’instal·li el certificat de l’AEAT,
instal·la’l a **Ajustos del local → Negoci**.

## Casos d’enviament {#cases}

Cada fila correspon a un registre que encara necessita una decisió. **Motiu** explica per què. Tria
la fila o la fletxa del final per veure el registre, l’estat, la resposta de l’AEAT en castellà i
**Què passa ara**. Per obrir el cas en una pestanya nova, fes clic a la fila amb Ctrl o Cmd o
utilitza el menú de l’enllaç del navegador. A **Detalls tècnics** trobaràs els codis i les empremtes
que et pot demanar l’assessor fiscal.

Si un missatge de la finestra emergent, de la campana d’avisos o de les pestanyes **Oberts**
o **Resolts** d’**Avisos** enllaça amb un cas, tria **cas** per obrir-lo aquí.
A [Estat del servidor](box-status.md#rows) veuràs el mateix enllaç quan el resum o el motiu
correspongui a un sol cas obert. El pots obrir en una pestanya nova amb Ctrl i clic, Cmd i clic
o el menú de l’enllaç del navegador. El missatge emergent obre la campana.
Quan el missatge o el motiu afecta diversos registres, **Ves a Enviament fiscal** obre la llista
des de la campana, la pàgina **Avisos** o Estat del servidor.

Si l’AEAT ha rebutjat un registre per la descripció de l’operació, veuràs el missatge de l’AEAT
al costat de la descripció. Corregeix-la allà mateix i tria **Envia l’esmena**.
Si l’AEAT ha rebutjat una factura simplificada o completa perquè tenia una data futura, indica
el dia real de la venda i tria **Envia el tiquet rectificatiu** o **Envia la factura rectificativa**.
Waitron emet amb data d’avui un tiquet rectificatiu que substitueix l’anterior o, si era una
factura completa, una factura rectificativa que la substitueix a nom del mateix client.
Només un administrador pot enviar l’esmena o el document rectificatiu. Si no ho ets, pots iniciar
la sessió com a administrador des del cas. El servidor envia el document rectificatiu per correu
electrònic o l’imprimeix automàticament. A **Avisos** veuràs si no s’ha pogut enviar, si ha fallat
el correu o la impressió o si espera que s’engegui una impressora apagada. Per imprimir-lo o
enviar-lo per correu electrònic des d’una caixa, obre’l a **Comptes**. Si és una
factura completa, també la pots enviar a la impressora d’oficina.

Si l’AEAT ha rebutjat una rectificació perquè tenia una data futura, el cas no demana cap dia.
**Envia el tiquet rectificatiu** o, si corregeix una factura completa, **Envia la factura rectificativa**
torna a emetre la rectificació, amb data d’avui.

Quan l’hora del servidor és correcta i l’AEAT té la factura original, Waitron ho fa automàticament i
ho indica a la pàgina **Avisos**. Si el compte s’ha reobert, espera que es torni a tancar. Waitron
espera que ho facis tu si l’AEAT també rebutja la nova o si, després que s’emetés la rectificació
rebutjada, aquest servidor s’ha restaurat des d’una còpia de seguretat o ha substituït un altre
servidor.

Si la factura simplificada rebutjada és l’abonament que es va emetre en convertir un tiquet en
factura completa, Enviament fiscal només permet substituir l’abonament quan l’AEAT ja té el
tiquet i la factura completa. Si l’AEAT també ha rebutjat la factura completa, primer cal
corregir-la. Si Waitron no la pot corregir, l’assessor fiscal decideix què cal emetre.

Si l’AEAT ha rebutjat una factura o una rectificació per qualsevol altre motiu, el cas mostra el
missatge de l’AEAT i un sol botó, **Torna a enviar**. Quan un administrador el prem, el servidor
torna a enviar la mateixa factura, amb el mateix número, la mateixa data i els mateixos imports. El
cas es tanca de seguida. Si l’AEAT torna a rebutjar la factura, s’obre un cas nou. Si el missatge
diu que un NIF «no está identificado en el censo», tornar a enviar només serveix quan l’AEAT ja té
aquest número. Si el NIF del client és incorrecte, l’AEAT torna a rebutjar la factura. Fes servir
**Canvia el client** a la caixa.

Si l’AEAT respon amb un error tècnic propi, no s’obre cap cas i no cal fer res: el servidor torna a
enviar el registre per si sol.

Quan l’AEAT rebutja tot el que envia el servidor per qualsevol altre motiu, a la pàgina **Avisos**
normalment veuràs el codi i el missatge de l’AEAT. Les vendes continuen i el servidor ho torna a
provar com a mínim cada hora. La solució depèn de la causa:

- **L’AEAT no reconeix el NIF (4104 o 4107):** comprova **Nom o raó social** a **Ajustos del local →
  Negoci**. Si no és el nom que té l’AEAT, tria **Canvia** al costat i corregeix-lo. Si ho és, només
  l’AEAT ho pot resoldre.
- **El certificat no permet enviar en nom d’aquest negoci (4112):** instal·la’n un altre a **Ajustos
  del local → Negoci** o registra a l’AEAT l’apoderament del titular.
- **L’AEAT ha suspès l’accés del negoci (4141):** només l’AEAT ho pot resoldre.
  Escriu a l’adreça de correu que apareix al seu missatge.
- **Qualsevol altre codi:** normalment ningú del local no ho pot resoldre. Ho ha de corregir Waitron.
  Fes servir **Informa d’un problema** i després **Envia a Waitron Cloud** per avisar Waitron.

Després, els registres surten en l’intent següent, o abans amb **Torna-ho a provar ara** a
[Estat del servidor](box-status.md#retry-now).

Quan dues factures o més que ofereixen **Torna a enviar** s’han rebutjat amb el mateix codi, una
línia damunt de la llista diu quantes són, amb un sol botó, per exemple **Torna a enviar-ne 200**. Un
administrador el prem, i un altre cop a la finestra, per enviar-les totes.

Si l’AEAT rebutja un tiquet ja anul·lat a Waitron, el cas queda obert al costat d’un cas
d’**Anul·lació apartada**. Enviament fiscal no ofereix cap correcció per a cap dels dos casos.

La taula mostra els 200 casos més recents. Si n’hi ha més, indica quants n’hi ha.
Exporta’ls per veure’ls tots.

## Avisos {#warnings}

L’apartat **Avisos** mostra els avisos oberts sobre registres que convé revisar.
Res del que facis en aquest apartat modifica els registres.

- **Respostes de l’AEAT que no coincideixen amb l’enviament**. L’AEAT ha respost a un grup de
  registres amb un nombre de línies diferent. Waitron no ha aplicat cap línia de la resposta. Ha
  tornat a deixar pendents d’enviament tots els registres. A **Detalls tècnics** veuràs cada
  registre enviat, l’estat actual i les línies de l’AEAT.
- A **Factures amb un avís de la comprovació de Waitron** veuràs els problemes que l’AEAT pot
  assenyalar i els totals que no quadren amb les línies d’impostos. Si se sap l’estat de
  l’enviament, apareix sota l’avís. A **Detalls tècnics** veuràs els camps i els codis de
  comprovació. Si l’avís és sobre els totals, comprova els preus de la venda.

Quan marques un avís com a resolt a la campana o a la pàgina **Avisos**, desapareix de la llista.
L’exportació inclou tots els avisos oberts, fins i tot els que no veus a la pantalla.

## Exporta els casos {#export}

En una exportació de pràctica, els totals compten els registres com a acceptats. Cada cas i avís conserva l’estat d’enviament desat.

**Exporta els casos per a l’assessor fiscal** torna a llegir les dades del servidor i descarrega
un sol fitxer amb tots els casos oberts, fins i tot els que no surten entre els 200 de la pantalla,
i la resta del contingut de la pàgina.

## Possibles buits a l’historial {#missing-history}

A **Possibles buits a l’historial** veuràs quan l’AEAT podria tenir factures que no té aquest
servidor. Cap de les dues llistes confirma que falti cap factura.

- **Factures que té l’AEAT i que aquest servidor no ha emès**.
- **Canvis d’identitat sense traspàs**, per exemple després d’una restauració. Cada canvi mostra
  l’última factura que el servidor conserva amb la identitat anterior, si en conserva cap.

Si hi ha alguna fila en qualsevol de les dues llistes, tria **Exporta els casos per a l’assessor fiscal**.
El fitxer inclou totes dues llistes.

La comprovació amb l’AEAT comença pel mes més antic del qual el servidor conserva factures.
Abans de donar per bones les dades dels mesos anteriors, demana a l’assessor fiscal que en
comprovi els registres a l’AEAT.
