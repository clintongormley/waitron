# Avisos del punt de venda

Quan el servidor necessita atenció, el dispositiu del punt de venda mostra un avís a sobre de la
pantalla de servei. La pantalla del PIN també avisa quan queda poc espai al disc, quan els
cobraments esperen l’hora del servidor i quan el restaurant ja ven en un altre servidor. Després d’iniciar la sessió, pots llegir els avisos a les
pàgines de fitxatge i d’assistència. Torna a la caixa per fer servir **Obre el calaix** o
**Comprova l’hora**.

Si Waitron no pot verificar aquest dispositiu per a una acció, torna a carregar o torna a obrir Waitron en aquest dispositiu i torna-ho a provar.

Al plànol de sala i a la llista del **Taulell**, toca **×** per tancar un missatge vermell.

## Quan la caixa no pot connectar amb el servidor {#cannot-open}

Si l’inici de sessió queda tapat per **No s’ha pogut connectar al servidor**, **Cap servidor no
accepta vendes** o **El servidor s’està iniciant**, deixa la pàgina oberta. La caixa ho torna a
comprovar quan acaba el compte enrere. Per comprovar-ho ara, toca la fletxa circular. L’inici de
sessió torna tan aviat com un servidor accepta vendes.

Si veus **No s’ha pogut connectar al servidor**, comprova que aquest dispositiu estigui connectat
a la wifi del local i que el servidor estigui engegat. Si ho està, pot ser que hagis de
[tornar a instal·lar-ne el certificat](table-service.md#certificate-trust).

Deixa la caixa oberta mentre ho torna a comprovar, o prem **Torna-ho a provar**. A **Comprova les
teves hores**, prem **Torna-ho a provar** si no s’han pogut llegir.

## Interpreta la línia d’avisos {#notice-line}

La línia mostra primer l’avís més greu, amb el text principal i després la indicació, darrere de
« · ». Una línia vermella vol dir que hi ha alguna cosa que no es pot desar. Una línia ambre vol
dir que hi ha alguna cosa que requereix atenció, però encara pots desar la feina. Una línia blava
és informativa.

Quan es mostra més d’un avís, la línia acaba amb un recompte com ara **+1**. Toca el recompte per
obrir la llista dels altres avisos, del més greu al menys greu. La llista apareix a sota de la
línia i desplaça la pantalla cap avall, de manera que mai no tapa la comanda. Mentre és oberta, el
recompte diu **Amaga**: toca’l per tancar la llista.

Els avisos no tenen botó de tancar. En una pantalla d’estació de preparació, mira la línia de
connexió si el servidor deixa de respondre. La llista d’avisos per al personal és als dispositius
del punt de venda.

## Què vol dir cada avís {#notices}

**El calaix no s’ha obert** vol dir que la sol·licitud ha caducat abans que es pogués enviar.
Comprova l’alimentació i la connexió de la impressora i, si encara cal obrir el calaix, fes servir
**Obre el calaix**. Si t’ho demana, tria algú que pugui autoritzar-ne l’obertura i introdueix el
seu PIN.

**Disc ple. Waitron no pot funcionar.** tapa el dispositiu del punt de venda, també la pantalla
del PIN. Segueix **Avisa un responsable** perquè pugui alliberar espai a la [pàgina Estat del
servidor](box-status.md#free-space). Si hi ha un cobrament en curs, comprova primer el resultat.
Segueix les indicacions sobre el cobrament que mostri l’avís i mantén la sessió oberta mentre
s’allibera espai.
A les pàgines de fitxatge i d’assistència, l’avís diu **No es pot desar res perquè no queda espai
al servidor**.

**No es poden registrar vendes perquè l’hora del servidor és incorrecta** és vermell. El rellotge
del servidor està massa endarrerit per registrar una venda per a Hisenda. Fins que no es corregeixi,
el servidor també rebutja els cobraments i les devolucions. Amb **Gestiona els servidors**, pots
ajustar el rellotge des del teu mòbil o ordinador a la [pàgina Estat del
servidor](box-status.md#clock-own-device). Just després que el servidor arrenqui, l’avís pot oferir
**Comprova l’hora**, tal com s’explica més avall.

**Els cobraments estan en pausa. El servidor espera que els dispositius es connectin i confirmin
que tenen la mateixa hora (0 de 2 fins ara) · Comprova l’hora** és vermell. Quan el servidor
arrenca sense l’hora d’internet, els cobraments esperen. Es reprenen sols quan dos dispositius
del punt de venda estan engegats i connectats, fins i tot a la pantalla d’inici de sessió, i
coincideixen amb l’hora del servidor. Si no, fes servir **Comprova l’hora**: conserva l’hora del
servidor si és correcta, o fes servir l’hora d’aquest dispositiu si és aquesta la correcta. Les
pàgines d’inici de sessió, de fitxatge i d’assistència mostren el mateix text, sense **Comprova
l’hora**: passa d’aquestes pàgines per fer-lo servir.

**Els cobraments estan en pausa. L’hora del servidor ha canviat de cop i no es pot comprovar per
internet. Esperant que els dispositius coincideixin amb la seva hora (0 de 2 fins ara) · Comprova
l’hora** és vermell. El rellotge del servidor s’ha mogut més d’un minut mentre no es mantenia en
hora per internet, i per això els cobraments esperen. Es reprenen de les mateixes maneres.

**Hisenda ha rebutjat una venda perquè la data del servidor anava avançada. Els cobraments estan
en pausa fins que es comprovi l’hora. · Comprova l’hora** és vermell. Encara que els dispositius
coincideixin amb el servidor, els cobraments no es reprenen: fes servir **Comprova l’hora**.

**Els cobraments estan en pausa fins que el servidor iniciï una numeració de factures nova, quan
es confirmi la seva hora · Comprova l’hora** és vermell. Encara que els dispositius coincideixin
amb el servidor, els cobraments no es reprenen: fes servir **Comprova l’hora** i cobra quan la
línia hagi desaparegut. Si la línia es manté, un responsable o un administrador pot reiniciar el
servidor a la [pàgina Estat del servidor](box-status.md#restart).

Mentre els cobraments esperen l’hora del servidor, els botons que inicien un cobrament obren
**Els cobraments estan en pausa**. La comanda continua oberta. Fes servir **Comprova l’hora** si
hi apareix, o tria **Tanca** i cobra quan la línia vermella hagi desaparegut.

**Comprova l’hora** al final d’una línia vermella del rellotge vol dir que l’hora del servidor és
dubtosa i que el servidor no l’ha pogut confirmar tot sol. Toca **Comprova l’hora** per obrir-ne la
finestra; si primer es mostra un altre avís, obre la llista i toca-ho allà. Qualsevol persona amb
la sessió oberta a la caixa ho pot fer servir, fora de les pàgines de fitxatge i d’assistència.

La finestra mostra l’hora del servidor i l’hora d’aquesta caixa. Ningú no escriu cap hora: s’envia
l’hora de la mateixa caixa.

- Quan les dues hores es diferencien en més d’un minut, pregunta quina és la correcta. Prem
  **Aquest dispositiu** si l’hora de la caixa és correcta: el rellotge del servidor s’ajusta amb
  aquesta hora. Prem **El servidor** si l’hora del servidor és correcta: quan una línia vermella
  del rellotge diu que els cobraments estan en pausa i no es mostra **No es poden registrar
  vendes**, el servidor conserva la seva hora; si no, la finestra et demana que corregeixis l’hora
  de la caixa, com fa amb **Cap de les dues hores és correcta**. Prem **Cap de les dues hores és
  correcta** si cap no ho és.
- Quan coincideixen, pregunta si l’hora és correcta. Prem **Sí** si ho és. Prem **No** si no ho
  és.

Si la finestra et demana que corregeixis l’hora a la caixa, corregeix-la a la configuració de la
mateixa caixa i torna a obrir **Comprova l’hora**: la finestra torna a llegir l’hora de la caixa
cada vegada que s’obre.

Les persones que tenen **Gestiona les còpies de seguretat, les actualitzacions i els certificats** reben un avís quan s’ajusta el rellotge del servidor des
d’una caixa. Si el servidor ho rebutja, la finestra n’explica el motiu a sobre dels botons i, quan
tornar-ho a provar pot servir, ofereix **Torna a comprovar l’hora**.
Si l’[arrencada](box-status.md#clock-at-start) del servidor acaba mentre la finestra és oberta, i internet ha confirmat l’hora del servidor, un membre del personal ja no pot ajustar el rellotge des d’una caixa:
la finestra ofereix **Inicia la sessió com a administrador**. Tria algú amb **Gestiona els
servidors** i demana-li que introdueixi el seu PIN per ajustar el rellotge des d’aquesta caixa.

**L’hora d’aquest dispositiu és incorrecta** és ambre: el servidor manté l’hora per internet i el
rellotge d’aquesta caixa es diferencia en més d’un minut de l’hora del servidor.

**Queda poc espai al servidor** és ambre. La feina encara es desa, però s’està acabant l’espai.
Allibera espai abans que s’acabi, a la [pàgina Estat del servidor](box-status.md#free-space).

**Aquest restaurant ja ven en un altre servidor** és ambre. El restaurant ha començat a vendre en un
servidor nou, i aquesta caixa continua vinculada al servidor de preparació amb què vas practicar.
Continua cobrant, però només són vendes de pràctica. Per cobrar vendes reals,
[apaga el servidor de preparació](going-live.md#switch-off) i
[vincula aquesta caixa amb el nou](devices.md#add-a-device).

**12 vendes pendents d’enviar a Hisenda · Es torna a provar automàticament** és blau. L’enviament
de vendes a Hisenda ha fallat i el servidor ho continua provant tot sol. Les vendes estan
registrades al servidor, de manera que pots continuar venent. Per als registres apartats, obre
[Enviament fiscal](fiscal-filing.md) al tauler i consulta **Apartats**.

**Bar no té cap impressora ni pantalla d’estació en ús** apareix en ambre si algun plat enviat a aquesta estació en les últimes 24 hores no té el tiquet imprès. L’avís desapareix quan aquesta estació té una impressora activa o una pantalla d’estació. En una caixa, la pantalla d’estació només compta si la caixa s’ha connectat al servidor en les últimes 24 hores. Si afegeixes una impressora, has de tornar a imprimir manualment els tiquets dels plats que ja havies enviat.

**La impressora «Cuina» no imprimeix · des de les 21:16** és ambre. Un tiquet enviat a aquesta
impressora a les 21:16 fa dos minuts o més que espera sense imprimir-se, o el servidor ha deixat
de provar d’enviar-lo. L’avís d’una impressora d’estació es mostra a tots els dispositius del punt
de venda. Per a qualsevol altra impressora, l’avís es mostra als dispositius del punt de venda que
hi imprimeixen els rebuts, els comprovants de pagament o les factures completes. Comprova el
paper, l’alimentació i el cable de la impressora. L’avís desapareix quan la impressora imprimeix
qualsevol cosa que s’hi hagi enviat després d’aquell tiquet. Si el servidor ha deixat de provar
d’enviar un tiquet, aquests dispositius mostren **La impressora «Cuina» no ha pogut imprimir un
tiquet** en ambre fins que se n’imprimeix una reimpressió (un tiquet d’estació des de la taula,
un rebut des de la seva venda) o un reenviament des d’**Impressores**. Un rebut original que no
s’ha imprès també es torna a provar automàticament cada 10 minuts aproximadament durant un dia
després de la venda; per imprimir-lo ara, obre’n la venda a **Comptes** i prem
**Torna a imprimir** o, si no hi surt cap impressora de tiquets, **Torna a provar d’imprimir l’original**.

Si Waitron no es pot connectar a una impressora de cuina, ho continua intentant. Si el compte
continua obert al tancament del dia, el tiquet pendent es queda a la cua.
Quan es recupera la connexió, els tiquets pendents s’imprimeixen sols, del més antic al més recent.

Si ets en una comanda de taula o en la seva carta, **El tiquet de cuina no s’ha imprès** ocupa el
lloc de l’avís d’aquesta impressora. [Reimprimeix el tiquet de
cuina](table-service.md#kitchen-ticket-reprint) des d’allà.

**El servidor necessita atenció** és un avís per al qual aquesta caixa no té text, potser d’una
versió més nova de Waitron al servidor.

Si una acció diu **No s’ha desat perquè el servidor no té espai al disc. Avisa un responsable.**,
avisa un responsable i espera que s’alliberi espai abans de tornar-ho a provar. Si es rebutja la
impressió d’un rebut o d’un comprovant de pagament, o l’obertura del calaix, no es desfà el
cobrament; no el tornis a cobrar. Si el missatge diu que s’ha cobrat una targeta, no la tornis a
cobrar.

## Quan les factures s’aturen després d’un conflicte d’identitat {#invoice-conflict}

Tria **Obre la recuperació** al costat del rebuig per obrir la pàgina de recuperació d’aquest
servidor en una pestanya a part. Mantén disponible la finestra de cobrament. Si diu que s’ha
cobrat la targeta, no la tornis a cobrar. Fes servir la clau mestra actual i segueix [Recupera una
identitat de facturació](box-status.md#invoice-conflict). Pots tancar la finestra de cobrament sense
iniciar cap recuperació. Un canvi completat no modifica els resultats d’enviament ni els casos
existents.

## Quan la caixa espera el servidor principal {#not-main-server}

Quan la caixa diu **Aquest servidor ja no és el principal**, espera que la caixa passi al servidor
principal i torna-ho a provar. Si ja has cobrat una targeta al terminal, primer retorna-hi
l’import.

Si la caixa diu **El servidor comprova si encara és el principal abans d’acceptar vendes** o
**Ara mateix cap servidor no accepta vendes**, deixa-la oberta.

## Conserva un informe d’un problema {#problem-report}

A la pantalla on tries el teu nom, obre **Més** (☰) i tria **Informa d’un problema**. Després
d’iniciar la sessió, obre **Més**, després **Aquest dispositiu** i **Informa d’un problema**. A la
pàgina de fitxatge o d’assistència, fes servir el botó de sobre la pàgina. Obre la caixa per HTTPS
per veure l’opció.

Amb la sessió iniciada i connexió, descriu què ha passat i obre **Detalls tècnics** per
revisar l’informe. Tria **Informa d’un problema** per desar-lo al servidor, on el poden
llegir els responsables i administradors. Enviar-lo a Waitron Cloud és opcional.

Abans de desar, obre **Detalls tècnics** per revisar l’annex per a Cloud si està disponible. Inclou els codis
d’error, la versió de Waitron i dades bàsiques de la instal·lació.
Per enviar el resum després de desar, tria **Envia a Waitron Cloud**. El servidor t’indica si Cloud
l’ha rebut o si ha desat l’informe per tornar-ho a provar més tard. Si hi afegeixes una
descripció, queda al servidor perquè la revisi un administrador. Si ets administrador, pots enviar
directament la teva descripció.

Per conservar tu mateix un fitxer, descriu què ha passat, revisa la previsualització de la
descàrrega i tria **Descarrega l’informe**. El fitxer conté la descripció i l’activitat recent
d’aquest navegador. No incloguis contrasenyes, dades de pagament ni informació personal a la
descripció.
