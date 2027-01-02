# Impressores

Si una impressora deixa d’imprimir, obre **Impressores** i tria **Mostra només aquestes**
per veure quines necessiten atenció. Al mòbil, cada fila indica l’estat de la impressora
i què imprimeix. A la taula ampla, **Imprimeix** indica quins perfils de caixa i quines
estacions de preparació la fan servir, i **Tiquets del tauler** o **Factures del tauler** quan és
una [impressora del local](printers.md#venue-printers).
**Tiquets de departament** indica els departaments dels quals imprimeix els tiquets. Si hi ha un agent d’impressió, en veuràs el nom
a **Connexió a través de**.

## Afegeix una impressora {#add-printer}

A **Impressores**, tria **Afegeix una impressora** al costat del títol. Waitron busca
impressores de xarxa, USB i Bluetooth. Tria **Afegeix** al costat de la impressora
i posa-li un nom. A **Què imprimirà?**, marca els perfils de dispositiu que la faran
servir per als tiquets i els comprovants de pagament o les estacions de preparació
que hi imprimiran les comandes de cuina. Si és una impressora d’oficina, marca els
perfils que hi imprimiran les factures completes. També pots deixar totes les caselles
en blanc. Tria **Afegeix la impressora**. Si és una impressora de tiquets nova,
s’obre el calibratge.

Si has afegit una impressora A4 a través del servidor principal i vols canviar d’agent,
tanca la finestra i torna a obrir **Afegeix una impressora**. Tria **Fes servir aquest agent**
al costat de l’agent que es pot connectar a la impressora.

Si és Bluetooth, posa la impressora en mode d’aparellament. Tria **Aparella i afegeix**
al costat de la impressora, introdueix el PIN i torna a triar **Aparella i afegeix**.
Quan s’obri la finestra de configuració, tria què imprimirà i afegeix-la.

Si no hi trobes una impressora de xarxa, obre **Afegeix-ne una per l’adreça de xarxa**,
escriu l’adreça IP i tria **Connecta**. Quan Waitron la trobi, tria **Afegeix** si
apareix l’opció o **Tanca** per sortir de la cerca.

Per treure una impressora de tiquets o d’estació, tria **Elimina** al menú de la fila
o als detalls. La confirmació indica d’on es traurà i quins treballs pendents s’aturaran.
Per tornar-la a fer servir, tria **Afegeix una impressora** i després **Afegeix** al costat
de la impressora. Si Waitron la reconeix, conserva el nom i el calibratge. Abans de
tornar-la a afegir, tria què imprimirà.

Amb **Elimina**, Waitron també demana als servidors que indiquen que tenen la impressora
Bluetooth aparellada que en desfacin l’aparellament. Per recuperar-la, posa-la en mode
d’aparellament i tria **Aparella i afegeix**. Si Waitron avisa que algun servidor pot
continuar aparellat, comprova que estigui encès i espera que acabin les sol·licituds
Bluetooth. Després afegeix la impressora i torna a triar **Elimina**.

A **Estacions de preparació**, tria la impressora de cada estació per imprimir-hi les
comandes. La impressora que assignis a totes les estacions imprimirà tota la comanda
per al passe. Per assignar-la a totes alhora, tria **Assigna a totes les estacions…**
al menú de la fila. A **Afegeix una estació** ja estan marcades les impressores comunes
a totes les estacions. Deixa marcada la del passe i desmarca les que no necessitis.

## Calibra una impressora de tiquets {#calibrate}

El calibratge té tres passos. S’obre quan afegeixes una impressora de tiquets nova.
Per repetir-lo, tria **Calibra la impressora** als detalls.

- Si coneixes l’**Amplada del paper** i la **Resolució d’impressió**, indica-les.
  Si no, obre **No n’estàs segur? Mesura el paper amb una prova d’impressió**
  i tria **Imprimeix la prova d’amplada**. Tria l’últim número que es veu sencer
  al regle i mesura el quadrat negre del codi QR sense la vora blanca.
  Waitron emplena els dos camps.
- Tria **Imprimeix un tiquet de mostra**. Comprova que el text hi cap i es llegeix bé.
  Si no, tria **No, torna enrere i mesura el paper** per repetir la mesura.
- Respon a **És portàtil?** Si ho és, tria quins documents imprimirà quan algú
  la reculli. Si és fixa, indica si té un calaix de caixa connectat. Si en té,
  tria **Prova d’obrir el calaix** i indica què ha passat. Si no s’ha obert,
  comprova la presa del cable i el pany. Pots triar **Desa** igualment.

Si falla una prova, veuràs el motiu damunt dels botons de la part inferior de la finestra.

## Detalls de la impressora {#printer-details}

Tria la fila de la impressora a **Impressores** o el nom a la taula ampla de la
**Cua d’impressió**. Per obrir els detalls en una altra pestanya, mantén premuda
la tecla Ctrl (Cmd al Mac) mentre fas clic a l’enllaç. Fes el mateix amb **Edita…**
al menú de la fila o amb **Edita** als detalls per obrir l’editor en una altra pestanya.
Si és una impressora de tiquets, també ho pots fer amb **Calibra la impressora** als detalls.

A dalt veuràs quan s’ha enviat l’últim treball i si s’ha detectat cap error.
Si hi ha treballs pendents, tria el nombre de treballs per obrir la **Cua d’impressió**
d’aquesta impressora. A **Imprimeix**, busca el tipus de document que necessites.
Obre l’enllaç del perfil, departament o estació per comprovar-ne l’assignació.
A **Connexió**, consulta **Connectada per** per veure l’adreça o l’identificador
desat de la impressora de tiquets.

Si una impressora de xarxa no respon, comprova que estigui encesa i que el cable
de xarxa estigui connectat. Si és USB o Bluetooth, comprova la connexió amb l’agent.
Si la línia de sota l’estat diu **L’agent d’impressió no respon**, obre **Agents** per veure on
s’executa. Comprova que aquell dispositiu estigui encès i connectat a la xarxa.

Per canviar el nom, l’amplada del paper, la resolució, el calaix o l’ús portàtil
d’una impressora de tiquets, tria **Edita**. Si és de xarxa, també pots canviar
l’adreça i escriure el número de port. Activa **És portàtil?** per triar què
imprimirà quan algú la reculli. Tria **Calibra la impressora** per mesurar el paper
o provar el calaix.

Quan marques una impressora com a portàtil, s’assigna a l’únic dispositiu actiu que l’hereta per a tiquets o justificants de pagament. Si l’hereten diversos dispositius, tria-la al que vulguis fer servir.

Al menú de la fila, **Imprimeix una pàgina de prova** imprimeix un tiquet de mostra
amb la capçalera del local i amb un nom d’empresa i un número fiscal ficticis.
Surt en l’idioma dels tiquets del local i indica que és una prova i que no és una factura.
Si és una impressora A4, tria **Edita** per canviar-li el nom o **Imprimeix una pàgina de prova**
per comprovar-la. Si falla la sol·licitud, veuràs el motiu damunt dels botons dels detalls.

Per treure la impressora A4, tria **Elimina** al menú de la fila. Comprova d’on
es traurà i si s’aturarà algun treball d’impressió pendent. Per recuperar-la,
tria **Afegeix una impressora**, **Afegeix** al costat del nom i **Afegeix** un altre cop.
Conserva el nom i la configuració. Torna a assignar-li els dispositius i els perfils
de dispositiu.

A **Dispositius**, fes clic a la fila del dispositiu per editar-lo. Tria **Hereta**
per fer servir l’equipament del perfil o tria un element pel nom per assignar-lo
al dispositiu. Al mòbil, la fila mostra les impressores que fa servir. A la taula
ampla, una cel·la d’equipament buida per a una funció compatible indica que el
dispositiu segueix el perfil.

Waitron t’avisa si queda poca bateria. Si a **Dispositius** el percentatge surt
en gris o no apareix, comprova la càrrega al dispositiu.

A la taula ampla de **Dispositius**, consulta **Impressora de factures** per veure
quina impressora té assignada el dispositiu. **· A4** o **· Carta** després del nom indica la mida del paper
de la impressora d’oficina.

Si la impressora Bluetooth encara surt a Waitron però ha perdut l’aparellament,
posa-la en mode d’aparellament. Obre **Afegeix una impressora** i tria **Aparella**
al costat del nom.

Si **Elimina** avisa que el calaix té saldo o un recompte pendent, segueix els passos
de **Tanca’l abans**. A la caixa indicada, tria **Tanca el calaix** i deixa-hi zero
en efectiu. Si no hi surt cap caixa, assigna primer el calaix a **Dispositius**.
Si el calaix està desactivat a la impressora, obre **Edita**. Desactiva **És portàtil?**
si cal i activa **Té un calaix de caixa connectat?** Si tries **Elimina igualment**,
es conserven el saldo i el recompte pendent si més endavant afegeixes una impressora
a la mateixa adreça i Waitron en recupera el registre.

Si tens activada l’opció **Impressora portàtil**, tria **Etiqueta QR…** al menú
de la fila i enganxa l’etiqueta a la impressora. El personal l’escaneja per recollir-la.
Amb Chrome en un mòbil Android, **Etiqueta adhesiva NFC…** grava una etiqueta que
pots tocar amb el mòbil en lloc d’escanejar-la.

Si no es carrega la llista d’impressores, tria **Torna-ho a provar**. També pots
imprimir l’etiqueta des d’aquest ordinador.

## Després d’importar una configuració {#after-import}

Les impressores USB, Bluetooth i de xarxa conserven la configuració. Algunes necessiten alguna cosa més:

- **Impressores USB:** si és un altre servidor, connecta-les-hi.
- **Impressores Bluetooth:** si és un altre servidor, posa en mode d’aparellament cada impressora que estava aparellada amb l’anterior, perquè l’aparellament s’hi queda. Obre **Afegeix una impressora**, tria **Aparella** al costat del nom, introdueix el PIN i torna a triar **Aparella**.
- **Agents d’impressió d’altres dispositius:** si en tens, [torna’ls a aparellar](printers.md#print-agents).
- **Impressores d’oficina (A4):** torna-les a afegir amb **Afegeix una impressora**.
- **Impressores del local i dels departaments:** si en alguna havies triat la impressora de demostració, [tria’n una altra](printers.md#venue-printers).

## Impressores del local {#venue-printers}

A dalt de la pestanya **Impressores**, **Impressores del local** fixa on imprimeix el tauler la
correcció del pagament d’una reserva, o del pagament d’un comensal amb tiquet o factura propis: un
tiquet a la **Impressora de tiquets** i una factura completa a la **Impressora de factures**.
**Registra un pagament…** proposa les mateixes impressores, i el personal hi pot triar una altra
([Registra el pagament d’una reserva](modules.md#booking-payment-record)). La impressora de factures
pot ser una impressora de tiquets o una A4. Tria una impressora a cada una, o **Cap** per no
imprimir-hi res, i tria **Desa**. Et cal **Gestiona els dispositius i les impressores**. Si elimines
una impressora del local, aquesta tria es treu.

Un departament pot tenir la seva pròpia impressora de tiquets. A **Departaments**, obre el departament,
tria la pestanya **Tiquets** i omple **Impressora de tiquets**. Si no en té cap de pròpia, fa servir la del local.
Waitron hi imprimeix els tiquets del departament quan emet un compte al final de la jornada, o quan
tries **Tanca sense cobrar** o **Dona per pagat** en un dispositiu que no pot imprimir tiquets. **Ajorna el pagament** no fa servir
aquesta impressora.

En les comandes en línia per recollir, la impressora de tiquets del departament del taulell imprimeix
un resguard per a la bossa quan la comanda passa a cuina.
Si hi ha més d’un punt de recollida, comprova també el departament al resguard.
Si ni el departament ni el local tenen assignada una impressora de tiquets,
Waitron fa servir la de les caixes del taulell si entre totes en tenen una de sola.
Abans de lliurar-la, comprova el número de comanda,
el nom, l’hora de recollida i els plats.

## Cua d’impressió {#print-queue}

Obre la **Cua d’impressió** per saber per què espera un treball. Filtra per impressora
per veure’n tots els treballs junts. Per afegir o treure un ordinador que imprimeix,
consulta [Agents d’impressió](printers.md#print-agents). Si cap agent no detecta una
impressora USB o Bluetooth, comprova la connexió de la impressora i l’agent.
Pots veure un missatge de connexió al costat de l’últim error d’impressió.
Si falla l’enviament, el treball indica el motiu i els intents fallits.
La vista prèvia mostra el mateix motiu.
Abans de tornar a imprimir, comprova l’estat. **Fet** indica que el treball s’ha enviat sense que es detectés cap error, encara que un intent anterior hagi fallat.
Un tiquet de cuina pot continuar a la cua després de diversos intents fallits. Waitron ho continua intentant si no es pot connectar a la impressora.

Si les impressions per Bluetooth triguen uns segons a començar, apaga la impressora
i torna-la a encendre.

Busca el treball pel nom a **Document imprès**. Si la comanda ha canviat de taula,
busca el tiquet de cuina a la taula actual. Tria **Mostra el document imprès**
per comprovar el document, la impressora, l’hora i l’estat. La vista prèvia mostra
la taula impresa al tiquet de cuina.

Obre **Mostra el document imprès** en una altra pestanya per veure la vista prèvia sobre la cua.
Enrere tanca la vista prèvia que has obert des de la cua.
Tria **Treballs d’impressió més antics** si el treball acabat ja no és a la pàgina de l’enllaç.

Fes servir les fletxes de baix o les tecles de fletxa esquerra i dreta per recórrer
els documents de la pàgina. En una pantalla petita, desplaça’t de costat per veure
un document ample. Tria **Torna a imprimir** a la vista prèvia o a la cua quan
hi surti l’opció. Si falla la petició amb la vista prèvia oberta, veuràs el motiu
damunt dels botons. Si no es carrega el document, tria **Torna-ho a provar**.

Si un treball s’encalla o falla, tria **Imprimeix en una altra impressora** a la fila
per veure quines l’admeten. Si se n’encallen uns quants a la mateixa impressora,
**Imprimeix N a…** damunt de la cua mostra les impressores que els admeten tots.
El missatge indica quants necessiten la seva pròpia impressora. Després de l’enviament,
la cua indica quants s’han traslladat i quants s’han omès.

Si la cua indica que una factura A4 ja s’ha imprès, **Torna a imprimir** envia
una còpia marcada a qualsevol impressora de tiquets o A4. Si la impressió
ha fallat o hi diu **Pot haver-se imprès**, comprova la impressora i torna a enviar
la factura des de **Comandes**.

Mentre l’agent d’impressió envia una factura completa a una impressora de tiquets, no pots tornar a
imprimir-la, reintentar l’enviament ni enviar-la per correu electrònic. Si s’acaba el paper,
posa-hi un rotlle nou i deixa que acabi el treball.

Si un treball A4 està **En espera** perquè falta paper, posa-n’hi i deixa que acabi.
A la taula ampla de la pestanya **Impressores**, consulta **Últim enviament** per
saber quan s’ha enviat l’últim treball. Obre **Personalitza les columnes** per afegir
**Treballs pendents**. Al mòbil, obre els detalls per veure quants treballs esperen.

Les ordres del calaix no es poden reenviar. Si a la caixa hi diu **El calaix no s’ha obert**,
comprova el corrent i la connexió de la impressora. Si encara cal obrir-lo, tria
**Obre el calaix**. Si no has rebut cap resposta, comprova si s’ha obert abans
de tornar-lo a obrir.

Si el tauler ha registrat la devolució en aquest calaix, el recompte ja la inclou encara que el calaix no s’hagi obert. No registris la mateixa retirada dues vegades.

Si has fet un altre moviment d’efectiu a mà, [registra-ho a la caixa](table-service.md#drawer-cash-entry).

Tria **Torna a imprimir** per enviar un tiquet a una altra impressora de tiquets.
Si l’original ja s’ha imprès, obtindràs una còpia marcada. Per obtenir una còpia A4
d’una factura enviada a una impressora de tiquets, ves a **Comandes**.

Pots triar paper més estret per als comprovants de pagament, els tiquets de devolució,
els informes de vendes per categoria, els tiquets i avisos de cuina i els tiquets
de recollida. La cua conserva les dades originals i les adapta al nou rotlle.
Si la cua indica que s’ha imprès un tiquet de cuina, la còpia porta la marca de reimpressió
i l’hora en què l’has tornat a imprimir.
Els treballs antics poden oferir menys impressores. La resta de documents només
es poden tornar a imprimir a la impressora original.

Durant set dies pots tornar a imprimir un tiquet de devolució.

Quan trasllades un treball, la cua en cancel·la la impressió a la primera
impressora. Per buscar més enllà dels últims 100 treballs, tria **Treballs d’impressió més antics**.

Si la cua indica que les dades del document han caducat, obre **Comandes** per
imprimir el tiquet o la factura de la venda. Només pots tornar a imprimir els
comprovants, els informes, els documents de cuina i els tiquets de recollida
des de la cua mentre conservi les dades del treball.

## Agents d’impressió {#print-agents}

A **Impressores**, obre **Agents** per veure on s’executa cada agent i a quines
impressores arriba. **S’executa a** indica si és en aquest servidor, al de reserva
o en un altre dispositiu. Comprova **Bluetooth** abans d’aparellar-hi una impressora.

Per canviar el nom d’un agent, tria la fila o **Edita** al menú. Per obrir l’editor
en una altra pestanya, mantén premuda la tecla Ctrl (Cmd al Mac) mentre fas clic
a la fila o a **Edita**.

El servidor principal i el de reserva tenen un agent integrat cadascun. Si connectes una
impressora USB o Bluetooth a un altre dispositiu, tria **Afegeix un agent** i segueix
els passos de configuració. Al tauler, busca la sol·licitud pel nom i l’hora a
**Agents d’impressió que demanen d’aparellar-se**. Tria **Aparella** a la targeta
i toca el número que veus a la pàgina de configuració de l’agent. Si no es carreguen
els números, tria **Torna-ho a provar**. Si has tancat la finestra abans d’aparellar-lo,
torna-la a obrir i espera un número nou. Després de l’aparellament, torna a buscar
i afegir les impressores A4 de l’agent.

Per treure un agent, tria **Elimina** al menú. Les impressores que només fan servir
aquest agent continuen a la llista però no poden imprimir fins que el tornis a afegir.

Si encara confies en un agent desat, tria **Afegeix un agent** i després **Afegeix**
al costat del nom. Quan torni, es poden imprimir els treballs que encara té a la cua.

Si denegues una sol·licitud, l’agent pot tornar a aparèixer entre les altres
sol·licituds amb la indicació **Denegat anteriorment**. Per aparellar-lo, tria
**Aparella** i toca el número que mostra.

## Lectors de targetes {#card-readers}

Consulta la pàgina [Lectors de targetes](card-readers.md) d’aquesta guia.
