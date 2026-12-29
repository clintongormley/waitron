# Factures

Quan Hisenda et demane les factures del local, mostra-les des de **Factures**, en **Vendes i impostos**.

## Mostra les factures amb el teu compte {#show-invoices}

Inicia la sessió amb el teu compte i obri **Factures**. Necessites un rol d’accés que incloga
**Consulta les factures per a Hisenda**. Al local funciona sense internet.

La llista s’obri amb **Emissió: Este mes**. Obri este filtre per a triar **El mes passat** o
**Des de / Fins a** i indicar les dos dates d’emissió. Amb **Busca** pots trobar una factura
pel número, pel nom del client o pel seu NIF.

Obri **Filtres** per a limitar la llista per **Import**, **Tipus d’IVA**, **Tipus de factura** o
**Operació**. L’import pot coincidir amb el total, la base imposable o la quota d’IVA. Utilitza
**Operació** per a filtrar per la data de la venda. En **Des de / Fins a** pots indicar només una
de les dos dates d’operació. Tria **Qualsevol data** per a llevar este filtre. **Esborra tots els filtres**
esborra les opcions del tauler i conserva les dates d’emissió i la busca.

En la columna **Emissió** veus quan es va emetre la factura segons el fus horari del local, per
exemple **Hui 21:30**. Una factura anul·lada es manté en la llista amb la data d’anul·lació,
per exemple **Ahir**.

Tria la fila d’una factura o la fletxa › per a vore’n les pàgines. Fes clic amb la tecla Ctrl
premuda (Cmd al Mac) per a obrir la previsualització en una pestanya nova. Pots copiar l’adreça
per a tornar a obrir la mateixa factura més tard. Tria **Descarrega el PDF** per a guardar-ne una còpia
o **Imprimix…** si la finestra t’oferix esta opció. Una factura emesa a partir d’un tiquet
en mostra el número. Si al final de la llista hi ha **Mostra més factures**, tria esta opció
per a vore la resta.

Per a entregar totes les factures d’un mes, tria **Descarrega** damunt de la llista. El botó indica
el mes de la primera data de l’interval d’**Emissió**. El servidor prepara un únic fitxer amb una
còpia de cada factura emesa eixe mes i un full de càlcul amb totes les factures del mes. El
fitxer es descarregarà automàticament quan estiga a punt. Mentrestant pots utilitzar altres
pàgines del tauler, però deixa’l obert. Si la descàrrega no comença, un avís te l’oferix.
Aleshores el fitxer es queda en el servidor durant una hora.

Si el servidor no pot preparar el fitxer, veuràs el motiu davall de l’enllaç a la guia de Factures.
Si desplaces la pàgina fins a amagar el motiu o obris una altra pàgina, el veuràs en un avís flotant.

## Dona a l’inspector un compte propi {#inspector-sign-in}

Si has configurat el [correu electrònic](email.md#set-up) del servidor, l’inspector pot tindre un
compte propi, perquè la primera contrasenya li arriba per correu electrònic.

- En **Rols d’accés**, crea un rol amb un sol permís, **Consulta les factures per a Hisenda**.
  Amb este rol i cap altre, l’inspector només veu **Factures** i la seua **Configuració del compte**.
- En **Usuaris**, afig l’inspector amb la seua adreça electrònica i este rol. Waitron li envia
  una invitació per correu. Consulta [Accés al compte](staff.md#account-access).
- Pot iniciar la sessió al local o, si estan activats [Accés remot i Tauler fora del restaurant](servers.md#remote-access), des de fora.
- Pot triar **Descarrega** damunt de la llista per a preparar una còpia de cada factura del mes
  i un full de càlcul amb totes les factures del mes. El fitxer es descarregarà
  automàticament quan estiga a punt.
- Quan acabe la visita, desactiva el seu compte en **Usuaris**.

## Declaració de l’IVA i correccions {#vat-return}

En **Vendes i impostos**, **Declaració de l’IVA (model 303)** prepara el fitxer que puges a l’AEAT
per a un mes o un trimestre. Tria **Exercici**, **Període** i **Tipus de declaració** i després
**Descarrega el fitxer**. Des d’ací no s’envia res a l’AEAT.

La part de vendes del fitxer inclou l’IVA que correspon al període i que es va registrar fins
a l’últim dia del període inclòs. Una rectificació, una anul·lació o un tiquet tardà que es registre
una vegada tancat el període no en canvia les xifres de vendes. Apareix en les correccions del període
en què es va registrar.

Abans de presentar la declaració, tria també **Descarrega les correccions (XLSX)** per al mateix
període i dona els dos fitxers al teu assessor. Els dos primers fulls del llibre de correccions
arrepleguen el que es va registrar durant el període i correspon a períodes anteriors.

- **Resum** mostra la base imposable i l’IVA per període anterior i tipus d’IVA i indica si es
  tracta d’una reducció o d’un augment.
- **Correccions** inclou una fila per factura, tipus de correcció i tipus d’IVA. Hi veus la data
  de la correcció, el tipus (**Rectificatiu**, **Anul·lació**, **Data traslladada (eixida)**,
  **Data traslladada (entrada)** o **Emesa després del període de la seua venda**), el número
  de factura, la factura que corregix i el període al qual correspon.

En el full **Invitacions** veus els plats i els comptes sencers que has oferit debades o amb un
descompte fins a zero en comptes oberts durant el període. Hi ha una fila per plat o compte sencer
amb el **Número de factura**, el **Preu de carta (EUR)** i el **Cost estimat (EUR)**. Només s’hi
compta el que queda en el compte. Si n’has llevat un plat, no hi apareix. El cost estimat és el preu
de carta sense IVA menys el marge estimat del departament. Si el departament no té cap marge
estimat, la casella queda en blanc.

El full **Tipus d’IVA erronis** arreplega les vendes per a emportar cobrades amb un tipus que després
[es va registrar com a erroni](products.md#vat) i indica quant IVA es va pagar de menys o de més
en cada venda.

Per a indicar el marge, obri el departament en **Departaments** i ompli **Marge estimat** en
la pestanya **Detalls**. És el que queda del preu sense IVA després de descomptar els ingredients
i la preparació, inclòs el temps del personal. Servix per a valorar el que oferixes debades.
El llibre utilitza els marges guardats quan el descarregues. Si en canvies un, també canvien
les estimacions de períodes anteriors.
