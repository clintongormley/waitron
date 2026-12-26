# Correu electrònic

Abans de confiar en el servidor de correu, envia una prova amb la configuració del proveïdor.
Des del tauler, la prova s’envia a l’adreça del teu compte. Durant la configuració inicial,
s’envia a l’adreça de l’administrador que has introduït.

Abans de desar o treure un servidor de correu, confirma l’inici de sessió a la finestra compartida si se’t demana.
[La confirmació](staff.md#account-access) dura 15 minuts o fins que s’acaba la sessió.

## Configura un servidor de correu {#set-up}

Fora de la demostració, obre **Sistema → Correu electrònic**. Amb **Gestiona els servidors**
(els administradors tenen aquest permís per defecte), tria **Configura el servidor de correu**
o **Canvia el servidor de correu**, introdueix la configuració del proveïdor i envia una prova
abans de desar. Si canvies un servidor de correu amb autenticació, torna a introduir les dades
d’accés. Waitron no mostra mai la contrasenya desada. Per obrir **Correu electrònic** et cal
**Gestiona les dades del personal**. Per a la secció **Servidor de correu** també et cal **Gestiona el sistema**.

Els missatges enviats pel servidor de correu desat i la prova d’aquesta pàgina mostren el nom del
local al costat de l’adreça del remitent. Si la pàgina indica que l’adreça desada no és vàlida,
tria **Canvia el servidor de correu** i corregeix **Adreça del remitent** abans de repetir la prova.

Si tries **Prepara el teu restaurant** o **Inicia un restaurant nou**, introdueix la configuració
del servidor de correu i envia una prova a l’adreça de l’administrador. La configuració inicial
només prova servidors de correu que permeten iniciar sessió amb usuari i contrasenya.
Si el teu accepta correu sense iniciar sessió, configura primer un servidor amb inici de sessió
i després canvia’l pel teu a **Sistema → Correu electrònic**, on pots deixar desactivada l’opció
**Fes servir l’autenticació**. Pots ometre el servidor de correu en desenvolupament o si
[tries Cloud per al correu del personal durant la configuració de prova](email.md#cloud-staff-email).
Si deses un servidor de correu propi, les invitacions i els missatges per restablir la contrasenya
s’envien a bústies reals. Consulta **Sistema → Correu electrònic** per veure com s’envien les factures.
En un servidor de prova, Cloud envia les factures si has activat el correu de pagament a Waitron Cloud
i has deixat el servidor de correu en blanc. Si en deses un de propi, té preferència.
Els servidors de desenvolupament conserven els correus de factures localment.

A la demostració, obre **Safata d’entrada** a la barra superior. Inicia sessió com a encarregat
o administrador per obrir els missatges capturats.

## Fes servir una contrasenya d’aplicació de Google Workspace {#google-workspace}

Al compte de Google que fas servir per enviar correu, activa la **Verificació en dos passos**.
Obre `https://myaccount.google.com/apppasswords` i crea una contrasenya d’aplicació.
A **Sistema → Correu electrònic** de Waitron, activa **Fes servir l’autenticació**.
Escriu l’adreça electrònica completa de Google Workspace a **Usuari**, enganxa la contrasenya
d’aplicació a **Contrasenya** i envia una prova.

Si Google no ofereix contrasenyes d’aplicació, revisa la política d’inici de sessió de
l’organització. Per exemple, si només admet claus de seguretat, pot bloquejar aquestes contrasenyes.

## Escriu els correus de recollida {#guest-emails}

Si fas servir el teu servidor de correu, obre **Sistema → Correu electrònic → Correus als clients**.
A **Comanda a punt**, indica on cal recollir la comanda. Posa el cursor on vulguis
que surti el número i tria **Número de comanda**. Waitron l’omple per a cada comanda.

A **Tiquet de recollida**, pots afegir un missatge damunt de l’enllaç a la comanda.
Deixa un idioma en blanc per fer servir l’avís habitual o enviar el tiquet sense cap
missatge addicional. Desa els dos correus alhora.

## Envia l’informe diari de vendes per correu {#daily-report}

A **Sistema → Correu electrònic**, activa **Envia l’informe diari per correu**, tria els destinataris
i desa. Cada destinatari ha de tenir una adreça electrònica al compte i accés a **Vendes i cobraments**.
Configura un servidor de correu a la mateixa pàgina o fes servir el correu de pagament en un servidor
aparellat amb Cloud de prova.

Després del tancament automàtic, el missatge mostra els totals de l’última jornada comercial tancada.
Si un compte no es pot tancar, el missatge surt igualment, més o menys una hora després del final
de la jornada. Pot ser que els totals no incloguin una part d’aquest compte o el compte sencer.
**Avisos** indica el compte fins que es tanca, i el missatge no es torna a enviar.
Obre l’enllaç i tria **Descarrega l’informe diari** per desar l’informe complet del servidor.
També pots rebre aquest missatge després d’un reinici del servidor.

Per consultar un dia anterior, obre **Vendes i cobraments** i tria el dia. Tria una impressora
i **Imprimeix les vendes per categoria** o, si pots exportar informes, tria **Descarrega per a la gestoria (XLSX)**.

## Tria el correu del personal durant la configuració de prova {#cloud-staff-email}

A **Prepara el teu restaurant**, inicia sessió a Waitron Cloud. Si el pas del correu ofereix **Envia el
correu del personal a través de Waitron Cloud**, marca aquesta opció, deixa el servidor de correu en
blanc i continua. Quan el servidor es reiniciï i
es connecti, Cloud podrà enviar invitacions al personal, missatges per restablir la contrasenya i
codis per canviar l’adreça electrònica.
L’última pàgina de la configuració diu si el servidor s’ha connectat.

Si el servidor no ha pogut comprovar el correu del personal a Cloud, tria **Torna-ho a provar**.
Si et demana que tornis a iniciar sessió, tria **Inicia sessió a Waitron Cloud** i continua des de
les dades del local. També pots introduir i provar la configuració del servidor de correu al pas del correu.

Si tries Cloud i deixes el servidor de correu en blanc, Cloud també envia els avisos de seguretat
del compte, els de canvi de rol i l’avís a l’adreça anterior d’un membre del personal quan una
altra persona li canvia l’adreça a **Usuaris**. Els encarregats amb adreça electrònica també poden
rebre avisos del servidor sobre manca d’espai, còpies de seguretat,
actualitzacions revertides i correccions del rellotge. Els administradors amb adreça
electrònica també poden rebre un avís quan algú
[descarrega una còpia de seguretat](backups.md#download). Si afegeixes un servidor de correu
propi, Waitron l’usa per a aquests missatges. Per al correu de factures, consulta **Servidor de correu**
a **Sistema → Correu electrònic**. Hi veuràs si Cloud està configurat per enviar factures.

Si ja has configurat i aparellat un servidor en mode de preparació, obre **Sistema → Correu electrònic**
i tria **Activa el correu del personal a Cloud**. Inicia sessió i aprova la sol·licitud a Cloud.
Torna al servidor i tria **Comprova el correu del personal a Cloud**. Si la configuració inicial
no ha pogut confirmar el correu del personal a Cloud, obre **Sistema → Correu electrònic** des de
la pantalla final. Si l’aprovació de Cloud no està disponible, tria **Configura el servidor de correu**.
Si la pàgina ofereix **Inicia sessió com a administrador**, tria aquesta opció primer.

## Correu del compte a través de Cloud de prova {#cloud-account-email}

Les invitacions, els missatges per restablir la contrasenya i els codis de canvi d’adreça s’envien
pel servidor de correu desat. Si el deixes en blanc i actives el correu a través de Cloud de prova,
els envia Cloud. Si **Sistema → Correu electrònic** indica que Waitron Cloud envia les invitacions
i els missatges per restablir la contrasenya, pots enviar-los sense omplir el servidor de correu.
En una demostració fora de desenvolupament, activa el correu de Cloud per enviar missatges a la
bústia real del destinatari. Altrament, obre **Safata d’entrada** a la demostració.

En un servidor configurat per a enviaments fiscals de prova, els encarregats amb adreça electrònica
poden rebre recordatoris de caducitat del certificat a través de Cloud de prova si el correu de Cloud
està activat i no hi ha cap servidor de correu configurat.

Quan iniciïs sessió al tauler, escriu a **Contrasenya** la contrasenya temporal de la invitació.
Obre el tauler des d’una xarxa que tingui accés al servidor. Si el teu nom apareix a la llista
d’inici de sessió d’una caixa aparellada, tria’l i introdueix les sis xifres de la invitació per
definir el PIN. La invitació de Cloud omet els rols i l’enllaç opcional de privacitat del local.
Si demanes una altra contrasenya temporal, fes servir el missatge més recent. Un missatge anterior
pot arribar més tard.

Si depens del correu de Cloud i deixa d’estar disponible, restableix Cloud. Fora de la demostració,
també pots afegir un servidor de correu a **Sistema → Correu electrònic**. Si la configuració desada
no funciona, les invitacions, els missatges per restablir la contrasenya i els codis de canvi d’adreça
que ja són a la cua hi esperen fins que hi hagi una configuració vàlida. Corregeix-la i envia una
altra prova abans de demanar una contrasenya temporal nova.

## Comprova els errors de lliurament {#delivery-failures}

Si hi ha correus que ja haurien d’haver sortit i que fa més d’una hora que esperen, **Avisos** ho
indica. El botó **Ves a Correu electrònic** de l’avís obre **Sistema → Correu electrònic**.

Amb **Gestiona els permisos del personal**, obre **Sistema → Correu electrònic** i consulta
**No s’ha pogut lliurar** mentre el correu de pagament de Cloud estigui activat. Per a cada error
dels últims 31 dies veuràs l’adreça, el missatge, la data i l’hora en el fus horari del dispositiu i el motiu.

Pots tornar a enviar una factura, un informe diari de vendes, un avís del servidor, una consulta
de fitxatge o un recordatori mensual d’hores. **Torna a enviar el correu** apareix mentre el servidor
pugui recrear el missatge per a la mateixa adreça. Per a les consultes de fitxatge, primer acaba
de processar els canvis del dia.

Si l’adreça ja funciona, tria **Torna a enviar el correu**, escriu l’adreça completa que veus
i tria **Torna a enviar**. Cloud t’indica si ha posat el missatge a la cua, si l’adreça continua
bloquejada o si t’has d’esperar. Si cal esperar, torna-ho a provar a partir de la data i l’hora
indicades. Si Cloud no pot confirmar el reenviament, torna a triar **Torna a enviar el correu**,
escriu l’adreça i tria **Comprova i envia**. Waitron comprova primer l’intent anterior. Si encara
no pot confirmar què ha passat, només pot enviar una altra còpia quan hagin passat 24 hores des de l’intent anterior.

Si Waitron Cloud posa en pausa el correu de pagament, revisa **No s’ha pogut lliurar** i tria
**Reprèn l’enviament** quan aparegui. Si només Waitron pot reprendre els enviaments, l’avís ho indica.

## Comprova el resultat de la prova {#test-results}

Una prova acceptada indica que el servidor de correu ha acceptat el missatge. Revisa la safata
d’entrada i el correu brossa. Si no hi és, comprova l’adreça del destinatari i les dades de
lliurament del proveïdor de correu.

Si no s’ha trobat el nom del servidor de correu, comprova com l’has escrit. Si s’ha rebutjat
el certificat, fes servir el nom del servidor de correu del proveïdor i un certificat de confiança.
Si Waitron marca **Port**, comprova el port a la configuració del proveïdor. La configuració inicial
prova servidors de correu que admeten usuari i contrasenya. Si el teu accepta correu sense iniciar
sessió, consulta [Configura un servidor de correu](email.md#set-up).

Si el servidor de correu rebutja el xifratge, compara **Xifratge** i **Port** amb la configuració
del proveïdor abans d’enviar una altra prova. Canviar el xifratge conserva el port introduït.

Si el servidor de correu rebutja l’usuari o la contrasenya, comprova’ls abans de repetir la prova.
Si no respon a temps, comprova el port i el xifratge abans d’enviar una altra prova.

La prova pot acabar sense confirmar que el servidor de correu hagi acceptat el missatge.
Encara pot arribar. Revisa la safata d’entrada. Durant la configuració inicial, envia una altra prova
per confirmar la configuració.

Si la configuració inicial et demana una prova de correu, repeteix-la després de canviar la configuració
o l’adreça de l’administrador. Pots continuar quan el servidor de correu accepti una prova amb
aquesta configuració per a aquesta adreça.

## Treu un servidor de correu {#remove}

Amb **Gestiona els servidors** (els administradors tenen aquest permís per defecte), tria
**Treu el servidor de correu**, llegeix la confirmació i tria **Treu**. **Cancel·la** conserva
la configuració. Si treus el servidor de correu, també s’esborren les dades d’accés desades.
Si el tornes a configurar, introdueix-les de nou.

En un servidor de producció, mantén un servidor de correu per enviar tiquets,
avisos de comandes a punt per recollir, l’informe diari
i els recordatoris mensuals d’Hores. Tria **Canvia el servidor de correu** per substituir-lo.
Si has activat el correu de Cloud de prova, Cloud pot enviar el [correu del compte](email.md#cloud-account-email).
Les vendes continuen. En un servidor de desenvolupament sense correu de Cloud, revisa la safata
de prova. Si no es torna a carregar la configuració després de treure el servidor de correu,
torna a provar de carregar-la. El servidor de correu ja s’ha tret.
