# Mòduls

## Configura un proveïdor de targetes {#set-up}

Obre **Mòduls** a Sistema per configurar un proveïdor de targetes.

Tria la fila del proveïdor o la fletxa ›. Si la fila té menú, també pots triar **Configura**.
Introdueix les dades d’accés i tria **Desa**. Amb **Cancel·la** descartes els canvis.
Per no perdre el lloc a la llista, obre l’enllaç del proveïdor en una pestanya nova.
També pots copiar l’enllaç de la fila o de l’acció **Configura**.
Consulta l’estat de cada lector a [Lectors de targetes](card-readers.md#offline-unknown).
Per als pagaments pendents, obre **Comprova els pagaments amb targeta** a **Vendes i impostos**.

Els filtres **Activats**, **Desactivats** i **Tots** mostren l’estat del mòdul independentment
de la configuració. **Afegeix un mòdul** mostra els mòduls desactivats a la mateixa llista.
Tria **Totes les categories** per veure tots els mòduls opcionals.

## Ofereix propines {#payment-settings}

Si configures el local des de zero amb Pagaments activat, les propines estan activades.
També a la demostració. Per canviar-ho, obre **Ajustos del local → Local** i busca **Pagaments**.
Ajusta **Oferir propina a la caixa** i tria **Desa**. Amb les propines activades, introdueix
fins a tres percentatges a **Propines suggerides**. Els inicials són 5 %, 10 % i 15 %.
Deixa caselles buides per oferir menys opcions, però introdueix almenys un percentatge.
Els clients també poden triar **Un altre import**. Si desactives les propines, es conserven els percentatges desats.

Després del primer fitxatge, tria **Qui rep les propines** encara que no n’ofereixis a la caixa.
Si tens diversos departaments, obre’ls un per un. Tria **Cada cambrer, les seves** o **Es reparteixen**.
Per repartir-les, tria **Per hores** o **A parts iguals**. En tots dos casos, selecciona **Qui hi
participa**. Mentre no canviïs la llista ni el repartiment, pots corregir només la data d’inici.
Quan canvies la llista o el repartiment, **S’aplica des del** mostra el dia de negoci actual. Pots triar un dia anterior.
Només els canvis s’apliquen des d’aquell dia. Prem **Desa**.

## Desconnecta un proveïdor de targetes {#disconnect-provider}

Per esborrar les dades d’accés desades, tria **Desconnecta** al menú de la fila del proveïdor
a Mòduls i confirma a **Vols desconnectar aquest proveïdor?**. Abans, elimina els lectors a
[Lectors de targetes](card-readers.md#remove). No pots desconnectar un proveïdor amb lectors actius.

## Activa o desactiva un proveïdor de targetes {#provider-state}

Com a administrador, tria **Desactiva** al menú de la fila del proveïdor i confirma.
Abans, elimina els lectors a [Lectors de targetes](card-readers.md#remove). Si encara en queden
d’actius, l’avís indica quins són i inclou l’enllaç a la pàgina. Quan desactives el proveïdor,
les dades d’accés es conserven per als pagaments i les devolucions anteriors.

Per tornar a afegir lectors, tria **Desactivats** o **Tots**, tria **Activa** i confirma.
**Configurat** indica si s’han desat les dades d’accés, independentment de l’estat **Activat**.

## Activa o desactiva Reserves {#bookings-state}

Com a administrador, tria **Desactiva** o **Activa** al menú de la fila de Reserves i confirma.
**Pendent de reinici** indica que s’ha desat el canvi. Obre **Estat del servidor → Servidor** a Sistema
i tria **Reinicia el servidor** quan puguis interrompre el servei. Les caixes es tornen a connectar.
Revisa els enviaments a les estacions que el reinici hagi interromput i torna’ls a enviar.
Les reserves desades es conserven al servidor encara que desactivis Reserves.

Si el servidor principal falla repetidament en arrencar, la seva pàgina pot oferir
**Inicia sense reserves**. Obre la pàgina a l’adreça segura, tria aquesta opció, introdueix la contrasenya
d’un administrador actiu i tria **Desactiva Reserves i torna a iniciar**, o **Atura** per deixar-ho tot igual.
Un administrador sense contrasenya no pot fer servir aquesta opció de recuperació.

## Registra el pagament d’una reserva {#booking-payment-record}

Quan una empresa paga la reserva abans del dia reservat, registra el pagament
a la reserva. Waitron emet el tiquet o la factura completa per a l’empresa al moment i
l’imprimeix o l’envia per correu, segons el que triïs.
El dia de la reserva, el personal afegeix el pagament al compte de la taula per no tornar-lo
a cobrar ([Aplica el pagament d’una reserva a un compte](table-service.md#booking-payment)).
Et cal **Gestiona les reserves**. Els encarregats tenen aquest permís per defecte.

A **Reserves**, busca la reserva i tria **Registra un pagament…** (al mòbil, al menú de la fila).
Pots registrar el pagament mentre la reserva estigui **Reservada**.
Introdueix l’**Import** i, a **Data de cobrament**, la data en què vas rebre els diners.
No pot ser posterior a avui.

A **Mètode de pagament**, tria **Efectiu** i el calaix on vas guardar l’efectiu. Waitron l’obre si has rebut el pagament avui. Per a una transferència o si vas guardar l’efectiu en un altre lloc, tria **Fora de Waitron**. El recompte de caixa no canvia. Pots afegir la referència de la transferència a **Nota**. Els diners cobrats amb un datàfon independent es registren com a **Fora de Waitron**.

Tria **Imprimeix el tiquet** i una **Impressora de tiquets**, o **Envia per correu** i introdueix
l’adreça. La llista s’obre amb la impressora del mateix local, si n’hi ha una triada
([Impressores del local](printers.md#venue-printers)). Per a una factura completa, tria **Fes una
factura completa**, indica el nom, el número d’identificació fiscal, l’adreça i el país de l’empresa
i tria **Imprimeix la factura** o **Envia la factura**. Després tria **Registra el pagament**.

Si el tiquet no es pot imprimir ni enviar per correu, pots registrar el pagament igualment, i el
tauler mostra un avís per al tiquet
([Imprimeix des de Comandes al tauler](table-service.md#dashboard-documents)). **Fes una factura
completa** només apareix quan la factura es pot imprimir o enviar per correu.

El tiquet o la factura porta la data del registre del pagament i una línia amb la data de la
reserva i el nombre de comensals. S’hi aplica el tipus d’IVA del consum al local del dia que van
arribar els diners. Si van arribar un dia anterior, el registre enviat a l’Agència Tributària
indica aquell dia com a data de l’operació. Si després canvies la reserva de dia, la línia conserva
la data que tenia quan vas registrar el pagament. Si l’import supera el límit de la factura
simplificada, es rebutja el tiquet. Mentre el servidor espera que es confirmi l’hora, no es registra res.

La reserva mostra cada **Pagament a compte** amb el número de factura, l’import, el mètode de pagament i la data i, quan ja no
està pendent, què se n’ha fet: es queda al restaurant, s’ha retornat des d’un calaix o fora de Waitron, o s’ha fet servir en
un compte, amb la part retornada des d’allí, per exemple **8,00 € retornats en efectiu** o
**8,00 € retornats fora de Waitron**. Si tens accés a
**Factures**, obre el número per veure el document sobre la llista del dia d’emissió. Pots obrir-lo
en una pestanya nova per no perdre el lloc a **Reserves**.

Tria **Envia per correu** per enviar el tiquet o la factura a l’adreça que indiquis.
Al mòbil, tria el número del document al menú de la fila de la reserva.
Si falta el correu de contacte i pots canviar la configuració del local, tria **Ves a Tiquets** per afegir-lo.

Si la comprovació diària detecta una devolució a la targeta, la reserva la mostra per separat. Només et pots quedar el saldo o retornar-lo. Si ja s’ha retornat tot, pots cancel·lar la reserva o indicar que el client no s’ha presentat sense triar què fer amb el pagament.

En una reserva **Completada**, **Cancel·lada** o **No s’ha presentat**, tria **Emetre tiquet corregit…** o **Emetre factura corregida…** per a un pagament retornat íntegrament a la targeta. Així corregeixes el document sense retornar més diners. Al mòbil, obre el menú de la fila de la reserva. Necessites **Gestiona les reserves** i **Emet rebuts i factures rectificatius**.

Quan encara queden diners per conservar o retornar en una reserva, **No s’ha presentat** i
**Cancel·la** obren cadascun un diàleg que diu quant ha pagat el client. Tria **Quedar-se** l’import
per conservar els diners, o **Retornar…** per triar d’on surten els diners. En tots dos casos, Waitron rectifica a zero el tiquet o la factura del pagament.
**Enrere** al diàleg el tanca i deixa la reserva com estava. Al mòbil, **Cancel·la** és
**Cancel·la la reserva**, al menú de la fila de la reserva.

En aquesta reserva, **No s’ha presentat** i **Cancel·la** necessiten el permís **Emet rebuts i
factures rectificatius** a més de **Gestiona les reserves**. Sense aquests permisos, el diàleg ho
indica i manté les opcions: torna a triar-ne una perquè iniciï la sessió algú que els tingui, i
Waitron aplica aquella opció.

Si una devolució a la targeta indica **Encara sense resposta**, tria **Comprova-ho de nou** en aquest pagament. Si les devolucions en curs cobreixen tot el saldo, **Cancel·la** o **No s’ha presentat** allibera la taula sense repetir la devolució. Si la devolució és parcial, espera la resposta abans de decidir què fer amb el saldo.

Un pagament pendent té **Retornar…**, sigui quin sigui l’estat de la reserva. Al mòbil, és al
menú de la fila de la reserva, per exemple **Retornar el pagament a compte de 40,00 €…**. Obre un diàleg que diu
quant retornar al client. Retornes tot el que queda. Waitron rectifica a zero el tiquet o la factura del pagament. **Retornar…** necessita **Gestiona les reserves** i **Emet rebuts i factures
rectificatius**.

Per a tots dos retorns també necessites **Fes devolucions en efectiu**. Comprova el mètode abans de confirmar.
Tria **Efectiu** i el calaix d’on treus els diners. Si ja els has retornat per un altre mitjà,
tria **Fora de Waitron**. Pots afegir una referència a **Nota**.

Per retornar a la targeta original un pagament cobrat amb el lector de Waitron, tria la targeta. Si hi ha diversos pagaments pendents, fes servir **Retornar…** en cadascun. El tiquet o la factura es rectifica quan el proveïdor de la targeta confirma la devolució. **Comprova-ho de nou** també necessita **Fes devolucions en efectiu**; al mòbil, és al menú de la fila de la reserva.

El tiquet o la factura corregits s’envien per correu a l’adreça on es va enviar l’original. Si
l’original no es va enviar per correu, s’imprimeixen a la impressora de tiquets del local (un tiquet)
o a la de factures (una factura completa) ([Impressores del local](printers.md#venue-printers)). Si no es poden enviar per correu ni
imprimir així, no s’envien: el tauler mostra un avís, i són a **Comptes** a la caixa, on
pots imprimir-los o enviar-los per correu
([Comptes](table-service.md#find-a-bill)).

A **Descarrega per a la gestoria (XLSX)** de **Vendes i cobraments**, la fila de la correcció
mateixa, no la de l’original, mostra els diners que et quedes, sense el seu IVA, a **Retingut com a
indemnització (EUR)**, aquest IVA a **IVA que el client podria reclamar (EUR)**, o els diners que
has retornat a **Retornat al client (EUR)**.

Quan un compte utilitza el pagament d’una reserva **Reservada** o **A taula**, i cap altre pagament
de la reserva no està pendent, la reserva passa sola a **Completada**.

## Activa o desactiva Pagaments o les normes laborals espanyoles {#module-state}

Com a administrador, tria **Desactiva** o **Activa** al menú de la fila del mòdul i confirma.
**Pendent de reinici** indica que s’ha desat la tria. Obre **Estat del servidor → Servidor** a Sistema
i tria **Reinicia el servidor** quan puguis interrompre el servei. Revisa els enviaments a les
estacions que el reinici hagi interromput i torna’ls a enviar.

Abans de desactivar Pagaments, elimina els lectors de cada proveïdor de targetes i desactiva
tots els proveïdors. Després del reinici, encara pots cobrar en efectiu i registrar els pagaments
amb targeta fets en un terminal separat. Continues tenint accés als pagaments, les devolucions
i les comprovacions anteriors. Per tornar a afegir lectors, activa Pagaments, reinicia el servidor
i activa el proveïdor.

Amb les normes laborals espanyoles desactivades, encara pots planificar torns i registrar la jornada.
Les comprovacions de la normativa espanyola i l’exportació del registre horari per a Espanya
no estan disponibles fins que activis el mòdul i reiniciïs el servidor. La descàrrega de dades
personals conserva els fitxatges a `clock-entries.json`. Mentre el mòdul està desactivat,
no inclou els fitxers en format espanyol `time-record.pdf` i `time-record.xlsx`.

## Comprova les devolucions de comandes abandonades {#abandoned-refunds}

Si un client marxa després d’un cobrament de SumUp, obre **Comprova els pagaments amb targeta**
a **Vendes i impostos** i revisa **Devolucions de comandes abandonades**.
Waitron intenta una sola devolució íntegra quan SumUp identifica el pagament com a teu,
l’import coincideix i encara no hi ha cap devolució. Si has cobrat al lector fora de Waitron,
et toca comprovar el pagament.

**Devolució confirmada** indica que SumUp mostra tot l’import retornat. Si no hi ha confirmació,
comprova el pagament a SumUp amb la data del càrrec, la referència i l’import abans de fer-hi
la devolució. Així evitaràs tornar els diners dues vegades.
Revisa la llista encara que a Avisos continuï obert un avís de pagament anterior.

## Resol un pagament amb targeta retingut {#resolve-held-payment}

A **Vendes i impostos**, obre **Comprova els pagaments amb targeta** i busca el pagament a
**Pagaments retinguts per diferència d’import en la liquidació**.
Localitza’l pel número de comanda i el nom del compte. Si ja s’ha lliurat una comanda pagada
o se n’ha eliminat la taula, busca el lloc registrat. Al tauler del proveïdor de targetes,
comprova quant s’ha cobrat al client i quin import encara tens retingut.

- **Retornat.** Torna l’import retingut al tauler del proveïdor i confirma-hi la devolució.
- **Afegit a un compte.** Torna a introduir els plats en un compte nou. Fes servir una caixa amb un perfil que permeti cobrar en un terminal separat. Per registrar el càrrec existent, tria **Targeta** o **Un altre datàfon**. Tria **Cobrat fora de Waitron** si hi surt. Aplica l’import que el proveïdor confirma que encara tens retingut, fins al total pendent. Deixa pendent la resta o cobra-la a part. Si sobren diners, consulta el proveïdor abans de registrar el resultat. No tornis a cobrar la targeta.

Al pagament retingut, tria **Registra el resultat** i indica què has fet. Afegeix una nota
si cal, introdueix el PIN d’encarregat i tria **Registra**.
