# Impressores

Si una impressora deixa d’imprimir, obri **Impressores** i tria **Mostra només estes**
per veure quines necessiten atenció. Al mòbil, cada fila indica l’estat de la impressora
i què imprimix. A la taula ampla, **Imprimix** indica quins perfils de caixa i quines
estacions de preparació l’usen, i **Tiquets del tauler** o **Factures del tauler** quan és
una [impressora del local](printers.md#venue-printers).
**Tiquets de departament** indica els departaments dels quals imprimix els tiquets. Si hi ha un agent d’impressió, en veuràs el nom
a **Connexió a través de**.

## Afig una impressora {#add-printer}

A **Impressores**, tria **Afig una impressora** al costat del títol. Waitron busca
impressores de xarxa, USB i Bluetooth. Tria **Afig** al costat de la impressora
i posa-li un nom. A **Què imprimirà?**, marca els perfils de dispositiu que l’usaran
per als tiquets i els comprovants de pagament o les estacions de preparació
que hi imprimiran les comandes de cuina. Si és una impressora d’oficina, marca els
perfils que hi imprimiran les factures completes. També pots deixar totes les caselles
en blanc. Tria **Afig la impressora**. Si és una impressora de tiquets nova,
s’obri el calibratge.

Si has afegit una impressora A4 a través del servidor principal i vols canviar d’agent,
tanca la finestra i torna a obrir **Afig una impressora**. Tria **Usa este agent**
al costat de l’agent que es pot connectar a la impressora.

Si és Bluetooth, posa la impressora en mode d’aparellament. Tria **Aparella i afig**
al costat de la impressora, introduïx el PIN i torna a triar **Aparella i afig**.
Quan s’obri la finestra de configuració, tria què imprimirà i afig-la.

Si no hi trobes una impressora de xarxa, obri **Afig-ne una per l’adreça de xarxa**,
escriu l’adreça IP i tria **Connecta**. Quan Waitron la trobe, tria **Afig** si
apareix l’opció o **Tanca** per eixir de la cerca.

Per llevar una impressora de tiquets o d’estació, tria **Elimina** al menú de la fila
o als detalls. La confirmació indica d’on es traurà i quins treballs pendents s’aturaran.
Per tornar-la a usar, tria **Afig una impressora** i després **Afig** al costat
de la impressora. Si Waitron la reconeix, conserva el nom i el calibratge. Abans de
tornar-la a afegir, tria què imprimirà.

Amb **Elimina**, Waitron també demana als servidors que indiquen que tenen la impressora
Bluetooth aparellada que en desfacen l’aparellament. Per recuperar-la, posa-la en mode
d’aparellament i tria **Aparella i afig**. Si Waitron avisa que algun servidor pot
continuar aparellat, comprova que estiga encés i espera que acaben les sol·licituds
Bluetooth. Després afig la impressora i torna a triar **Elimina**.

A **Estacions de preparació**, tria la impressora de cada estació per imprimir-hi les
comandes. La impressora que assignes a totes les estacions imprimirà tota la comanda
per al passe. Per assignar-la a totes alhora, tria **Assigna a totes les estacions…**
al menú de la fila. A **Afig una estació** ja estan marcades les impressores comunes
a totes les estacions. Deixa marcada la del passe i desmarca les que no necessites.

## Calibra una impressora de tiquets {#calibrate}

El calibratge té tres passos. S’obri quan afiges una impressora de tiquets nova.
Per repetir-lo, tria **Calibra la impressora** als detalls.

- Si coneixes l’**Amplària del paper** i la **Resolució d’impressió**, indica-les.
  Si no, obri **No n’estàs segur? Mesura el paper amb una prova d’impressió**
  i tria **Imprimix la prova d’amplària**. Tria l’últim número que es veu sencer
  al regle i mesura el quadrat negre del codi QR sense la vora blanca.
  Waitron emplena els dos camps.
- Tria **Imprimix un tiquet de mostra**. Comprova que el text hi cap i es llig bé.
  Si no, tria **No, torna arrere i mesura el paper** per repetir la mesura.
- Respon a **És portàtil?** Si ho és, tria quins documents imprimirà quan algú
  l’arreplegue. Si és fixa, indica si té un calaix de caixa connectat. Si en té,
  tria **Prova d’obrir el calaix** i indica què ha passat. Si no s’ha obert,
  comprova la presa del cable i el pany. Pots triar **Guarda** igualment.

Si falla una prova, veuràs el motiu damunt dels botons de la part inferior de la finestra.

## Detalls de la impressora {#printer-details}

Tria la fila de la impressora a **Impressores** o el nom a la taula ampla de la
**Cua d’impressió**. Per obrir els detalls en una altra pestanya, mantín premuda
la tecla Ctrl (Cmd al Mac) mentre fas clic a l’enllaç. Fes el mateix amb **Edita…**
al menú de la fila o amb **Edita** als detalls per obrir l’editor en una altra pestanya.
Si és una impressora de tiquets, també ho pots fer amb **Calibra la impressora** als detalls.

A dalt veuràs quan s’ha enviat l’últim treball i si s’ha detectat cap error.
Si hi ha treballs pendents, tria el nombre de treballs per obrir la **Cua d’impressió**
d’esta impressora. A **Imprimix**, busca el tipus de document que necessites.
Obri l’enllaç del perfil, departament o estació per comprovar-ne l’assignació.
A **Connexió**, consulta **Connectada per** per veure l’adreça o l’identificador
guardat de la impressora de tiquets.

Si una impressora de xarxa no respon, comprova que estiga encesa i que el cable
de xarxa estiga connectat. Si és USB o Bluetooth, comprova la connexió amb l’agent.
Si la línia de sota l’estat diu **L’agent d’impressió no respon**, obri **Agents** per veure on
s’executa. Comprova que aquell dispositiu estiga encés i connectat a la xarxa.

Per canviar el nom, l’amplària del paper, la resolució, el calaix o l’ús portàtil
d’una impressora de tiquets, tria **Edita**. Si és de xarxa, també pots canviar
l’adreça i escriure el número de port. Activa **És portàtil?** per triar què
imprimirà quan algú l’arreplegue. Tria **Calibra la impressora** per mesurar el paper
o provar el calaix.

Quan marques una impressora com a portàtil, s’assigna a l’únic dispositiu actiu que l’hereta per a tiquets o justificants de pagament. Si l’hereten diversos dispositius, tria-la en el que vulgues usar.

Al menú de la fila, **Imprimix una pàgina de prova** imprimix un tiquet de mostra
amb la capçalera del local i amb un nom d’empresa i un número fiscal ficticis.
Ix en l’idioma dels tiquets del local i indica que és una prova i que no és una factura.
Si és una impressora A4, tria **Edita** per canviar-li el nom o **Imprimix una pàgina de prova**
per comprovar-la. Si falla la sol·licitud, veuràs el motiu damunt dels botons dels detalls.

Per llevar la impressora A4, tria **Elimina** al menú de la fila. Comprova d’on
es traurà i si s’aturarà algun treball d’impressió pendent. Per recuperar-la,
tria **Afig una impressora**, **Afig** al costat del nom i **Afig** una altra vegada.
Conserva el nom i la configuració. Torna a assignar-li els dispositius i els perfils
de dispositiu.

A **Dispositius**, fes clic a la fila del dispositiu per editar-lo. Tria **Hereta**
per usar l’equipament del perfil o tria un element pel nom per assignar-lo
al dispositiu. Al mòbil, la fila mostra les impressores que usa. A la taula
ampla, una cel·la d’equipament buida per a una funció compatible indica que el
dispositiu seguix el perfil.

Waitron t’avisa si queda poca bateria. Si a **Dispositius** el percentatge ix
en gris o no apareix, comprova la càrrega al dispositiu.

A la taula ampla de **Dispositius**, consulta **Impressora de factures** per veure
quina impressora té assignada el dispositiu. **· A4** o **· Carta** després del nom indica la mida del paper
de la impressora d’oficina.

Si la impressora Bluetooth encara ix a Waitron però ha perdut l’aparellament,
posa-la en mode d’aparellament. Obri **Afig una impressora** i tria **Aparella**
al costat del nom.

Si **Elimina** avisa que el calaix té saldo o un recompte pendent, seguix els passos
de **Tanca’l abans**. A la caixa indicada, tria **Tanca el calaix** i deixa-hi zero
en efectiu. Si no hi ix cap caixa, assigna primer el calaix a **Dispositius**.
Si el calaix està desactivat a la impressora, obri **Edita**. Desactiva **És portàtil?**
si cal i activa **Té un calaix de caixa connectat?** Si tries **Elimina igualment**,
es conserven el saldo i el recompte pendent si més endavant afiges una impressora
a la mateixa adreça i Waitron en recupera el registre.

Si tens activada l’opció **Impressora portàtil**, tria **Etiqueta QR…** al menú
de la fila i enganxa l’etiqueta a la impressora. El personal l’escaneja per arreplegar-la.
Amb Chrome en un mòbil Android, **Etiqueta adhesiva NFC…** grava una etiqueta que
pots tocar amb el mòbil en lloc d’escanejar-la.

Si no es carrega la llista d’impressores, tria **Torna-ho a provar**. També pots
imprimir l’etiqueta des d’este ordinador.

## Després d’importar una configuració {#after-import}

Les impressores USB, Bluetooth i de xarxa conserven la configuració. Algunes necessiten alguna cosa més:

- **Impressores USB:** si és un altre servidor, connecta-les-hi.
- **Impressores Bluetooth:** si és un altre servidor, posa en mode d’aparellament cada impressora que estava aparellada amb l’anterior, perquè l’aparellament s’hi queda. Obri **Afig una impressora**, tria **Aparella** al costat del nom, introduïx el PIN i torna a triar **Aparella**.
- **Agents d’impressió d’altres dispositius:** si en tens, [torna a aparellar-los](printers.md#print-agents).
- **Impressores d’oficina (A4):** torna-les a afegir amb **Afig una impressora**.
- **Impressores del local i dels departaments:** si en alguna havies triat la impressora de demostració, [tria’n una altra](printers.md#venue-printers).

## Impressores del local {#venue-printers}

A dalt de la pestanya **Impressores**, **Impressores del local** fixa on imprimix el tauler la
correcció del pagament d’una reserva, o del pagament d’un comensal amb tiquet o factura propis: un
tiquet a la **Impressora de tiquets** i una factura completa a la **Impressora de factures**.
**Registra un pagament…** proposa les mateixes impressores, i el personal hi pot triar una altra
([Registra el pagament d’una reserva](modules.md#booking-payment-record)). La impressora de factures
pot ser una impressora de tiquets o una A4. Tria una impressora a cada una, o **Cap** per no
imprimir-hi res, i tria **Guarda**. Et cal **Gestiona els dispositius i les impressores**. Si
elimines una impressora del local, esta tria es treu.

Un departament pot tindre la seua pròpia impressora de tiquets. En **Departaments**, obri el departament,
tria la pestanya **Tiquets** i ompli **Impressora de tiquets**. Si no en té cap de pròpia, usa la del local.
Waitron hi imprimix els tiquets del departament quan emet un compte al final de la jornada, o quan
tries **Tanca sense cobrar** o **Dona per pagat** en un dispositiu que no pot imprimir tiquets. **Ajorna el pagament** no usa
esta impressora.

En les comandes en línia per a arreplegar, la impressora de tiquets del departament del taulell imprimix
un resguard per a la bossa quan la comanda passa a cuina.
Si hi ha més d’un punt de recollida, comprova també el departament al resguard.
Si ni el departament ni el local tenen assignada una impressora de tiquets,
Waitron usa la de les caixes del taulell si entre totes en tenen una de sola.
Abans de lliurar-la, comprova el número de comanda,
el nom, l’hora d’arreplega i els plats.

## Cua d’impressió {#print-queue}

Obri la **Cua d’impressió** per saber per què espera un treball. Filtra per impressora
per veure’n tots els treballs junts. Per afegir o llevar un ordinador que imprimix,
consulta [Agents d’impressió](printers.md#print-agents). Si cap agent no detecta una
impressora USB o Bluetooth, comprova la connexió de la impressora i l’agent.
Pots veure un missatge de connexió al costat de l’últim error d’impressió.
Si falla l’enviament, el treball indica el motiu i els intents fallits.
La vista prèvia mostra el mateix motiu.
Abans de tornar a imprimir, comprova l’estat. **Fet** indica que el treball s’ha enviat sense que es detectara cap error, encara que un intent anterior haja fallat.
Un tiquet de cuina pot continuar a la cua després de diversos intents fallits. Waitron ho continua intentant si no es pot connectar a la impressora.

Si les impressions per Bluetooth triguen uns segons a començar, apaga la impressora
i torna-la a encendre.

Busca el treball pel nom a **Document imprés**. Si la comanda ha canviat de taula,
busca el tiquet de cuina a la taula actual. Tria **Mostra el document imprés**
per comprovar el document, la impressora, l’hora i l’estat. La vista prèvia mostra
la taula impresa al tiquet de cuina.

Obri **Mostra el document imprés** en una altra pestanya per a vore la vista prèvia sobre la cua.
Enrere tanca la vista prèvia que has obert des de la cua.
Tria **Treballs d’impressió més antics** si el treball acabat ja no és a la pàgina de l’enllaç.

Usa les fletxes de baix o les tecles de fletxa esquerra i dreta per recórrer
els documents de la pàgina. En una pantalla menuda, desplaça’t de costat per veure
un document ample. Tria **Torna a imprimir** a la vista prèvia o a la cua quan
hi aparega l’opció. Si falla la petició amb la vista prèvia oberta, veuràs el motiu
damunt dels botons. Si no es carrega el document, tria **Torna-ho a provar**.

Si un treball s’encalla o falla, tria **Imprimix en una altra impressora** a la fila
per veure quines l’admeten. Si se n’encallen uns quants a la mateixa impressora,
**Imprimix N en…** damunt de la cua mostra les impressores que els admeten tots.
El missatge indica quants necessiten la seua pròpia impressora. Després de l’enviament,
la cua indica quants s’han traslladat i quants s’han omès.

Si la cua indica que una factura A4 ja s’ha imprés, **Torna a imprimir** envia
una còpia marcada a qualsevol impressora de tiquets o A4. Si la impressió
ha fallat o hi diu **Pot haver-se imprés**, comprova la impressora i torna a enviar
la factura des de **Comandes**.

Mentre l’agent d’impressió envia una factura completa a una impressora de tiquets, no pots tornar a
imprimir-la, reintentar l’enviament ni enviar-la per correu electrònic. Si s’acaba el paper,
posa-hi un rotlle nou i deixa que acabe el treball.

Si un treball A4 està **En espera** perquè falta paper, posa-n’hi i deixa que acabe.
A la taula ampla de la pestanya **Impressores**, consulta **Últim enviament** per
saber quan s’ha enviat l’últim treball. Obri **Personalitza les columnes** per afegir
**Treballs pendents**. Al mòbil, obri els detalls per veure quants treballs esperen.

Les ordres del calaix no es poden reenviar. Si a la caixa hi diu **El calaix no s’ha obert**,
comprova el corrent i la connexió de la impressora. Si encara cal obrir-lo, tria
**Obri el calaix**. Si no has rebut cap resposta, comprova si s’ha obert abans
de tornar-lo a obrir.

Si el tauler ha registrat la devolució en este calaix, el recompte ja la inclou encara que el calaix no s’haja obert. No registres la mateixa retirada dues vegades.

Si has fet un altre moviment d’efectiu a mà, [registra-ho a la caixa](table-service.md#drawer-cash-entry).

Tria **Torna a imprimir** per enviar un tiquet a una altra impressora de tiquets.
Si l’original ja s’ha imprés, obtindràs una còpia marcada. Per obtenir una còpia A4
d’una factura enviada a una impressora de tiquets, ves a **Comandes**.

Pots triar paper més estret per als comprovants de pagament, els tiquets de devolució,
els informes de vendes per categoria, els tiquets i avisos de cuina i els tiquets
d’arreplega. La cua conserva les dades originals i les adapta al nou rotllo.
Si la cua indica que s’ha imprés un tiquet de cuina, la còpia porta la marca de reimpressió
i l’hora en què l’has tornat a imprimir.
Els treballs antics poden oferir menys impressores. La resta de documents només
es poden tornar a imprimir a la impressora original.

Durant set dies pots tornar a imprimir un tiquet de devolució.

Quan trasllades un treball, la cua en cancel·la la impressió a la primera
impressora. Per buscar més enllà dels últims 100 treballs, tria **Treballs d’impressió més antics**.

Si la cua indica que les dades del document han caducat, obri **Comandes** per
imprimir el tiquet o la factura de la venda. Només pots tornar a imprimir els
comprovants, els informes, els documents de cuina i els tiquets d’arreplega
des de la cua mentre conserve les dades del treball.

## Agents d’impressió {#print-agents}

A **Impressores**, obri **Agents** per veure on s’executa cada agent i a quines
impressores arriba. **S’executa a** indica si és en este servidor, al de reserva
o en un altre dispositiu. Comprova **Bluetooth** abans d’aparellar-hi una impressora.

Per canviar el nom d’un agent, tria la fila o **Edita** al menú. Per obrir l’editor
en una altra pestanya, mantín premuda la tecla Ctrl (Cmd al Mac) mentre fas clic
a la fila o a **Edita**.

El servidor principal i el de reserva tenen un agent integrat cadascun. Si connectes una
impressora USB o Bluetooth a un altre dispositiu, tria **Afig un agent** i seguix
els passos de configuració. Al tauler, busca la sol·licitud pel nom i l’hora a
**Agents d’impressió que demanen d’aparellar-se**. Tria **Aparella** a la targeta
i toca el número que veus a la pàgina de configuració de l’agent. Si no es carreguen
els números, tria **Torna-ho a provar**. Si has tancat la finestra abans d’aparellar-lo,
torna-la a obrir i espera un número nou. Després de l’aparellament, torna a buscar
i afegir les impressores A4 de l’agent.

Per llevar un agent, tria **Elimina** al menú. Les impressores que només usen
este agent continuen a la llista però no poden imprimir fins que el tornes a afegir.

Si encara confies en un agent guardat, tria **Afig un agent** i després **Afig**
al costat del nom. Quan torne, es poden imprimir els treballs que encara té a la cua.

Si denegues una sol·licitud, l’agent pot tornar a aparèixer entre les altres
sol·licituds amb la indicació **Denegat anteriorment**. Per aparellar-lo, tria
**Aparella** i toca el número que mostra.

## Lectors de targetes {#card-readers}

Consulta la pàgina [Lectors de targetes](card-readers.md) d’esta guia.
