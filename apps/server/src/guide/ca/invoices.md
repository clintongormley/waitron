# Factures

Quan Hisenda et demani les factures del local, mostra-les des de **Factures**, a **Vendes i impostos**.

## Mostra les factures amb el teu compte {#show-invoices}

Inicia la sessió amb el teu compte i obre **Factures**. Necessites un rol d’accés que inclogui
**Consulta les factures per a Hisenda**. Al local funciona sense internet.

La llista s’obre amb **Emissió: Aquest mes**. Obre aquest filtre per triar **El mes passat** o
**Des de / Fins a** i indicar les dues dates d’emissió. Amb **Cerca** pots trobar una factura
pel número, pel nom del client o pel seu NIF.

Obre **Filtres** per limitar la llista per **Import**, **Tipus d’IVA**, **Tipus de factura** o
**Operació**. L’import pot coincidir amb el total, la base imposable o la quota d’IVA. Fes servir
**Operació** per filtrar per la data de la venda. A **Des de / Fins a** pots indicar només una
de les dues dates d’operació. Tria **Qualsevol data** per treure aquest filtre. **Esborra tots els filtres**
esborra les opcions del tauler i conserva les dates d’emissió i la cerca.

A la columna **Emissió** veus quan es va emetre la factura segons el fus horari del local, per
exemple **Avui 21:30**. Una factura anul·lada es manté a la llista amb la data d’anul·lació,
per exemple **Ahir**.

Tria la fila d’una factura o la fletxa › per veure’n les pàgines. Fes clic amb la tecla Ctrl
premuda (Cmd al Mac) per obrir la previsualització en una pestanya nova. Pots copiar l’adreça
per tornar a obrir la mateixa factura més tard. Tria **Descarrega el PDF** per desar-ne una còpia
o **Imprimeix…** si la finestra t’ofereix aquesta opció. Una factura emesa a partir d’un tiquet
en mostra el número. Si al final de la llista hi ha **Mostra més factures**, tria aquesta opció
per veure la resta.

Per lliurar totes les factures d’un mes, tria **Descarrega** a sobre de la llista. El botó indica
el mes de la primera data de l’interval d’**Emissió**. El servidor prepara un únic fitxer amb una
còpia de cada factura emesa aquell mes i un full de càlcul amb totes les factures del mes. El
fitxer es descarregarà automàticament quan estigui a punt. Mentrestant pots fer servir altres
pàgines del tauler, però deixa’l obert. Si la descàrrega no comença, un avís te l’ofereix.
Aleshores el fitxer es queda al servidor durant una hora.

Si el servidor no pot preparar el fitxer, veuràs el motiu sota l’enllaç a la guia de Factures.
Si desplaces la pàgina fins a amagar el motiu o obres una altra pàgina, el veuràs en un avís flotant.

## Dona a l’inspector un compte propi {#inspector-sign-in}

Si has configurat el [correu electrònic](email.md#set-up) del servidor, l’inspector pot tenir un
compte propi, perquè la primera contrasenya li arriba per correu electrònic.

- A **Rols d’accés**, crea un rol amb un sol permís, **Consulta les factures per a Hisenda**.
  Amb aquest rol i cap altre, l’inspector només veu **Factures** i la seva **Configuració del compte**.
- A **Usuaris**, afegeix l’inspector amb la seva adreça electrònica i aquest rol. Waitron li envia
  una invitació per correu. Consulta [Accés al compte](staff.md#account-access).
- Pot iniciar la sessió al local o, si estan activats [Accés remot i Tauler fora del restaurant](servers.md#remote-access), des de fora.
- Pot triar **Descarrega** a sobre de la llista per preparar una còpia de cada factura del mes
  i un full de càlcul amb totes les factures del mes. El fitxer es descarregarà
  automàticament quan estigui a punt.
- Quan acabi la visita, desactiva el seu compte a **Usuaris**.

## Declaració de l’IVA i correccions {#vat-return}

A **Vendes i impostos**, **Declaració de l’IVA (model 303)** prepara el fitxer que puges a l’AEAT
per a un mes o un trimestre. Tria **Exercici**, **Període** i **Tipus de declaració** i després
**Descarrega el fitxer**. Des d’aquí no s’envia res a l’AEAT.

La part de vendes del fitxer inclou l’IVA que correspon al període i que es va registrar fins
a l’últim dia del període inclòs. Una rectificació, una anul·lació o un tiquet tardà que es registri
un cop tancat el període no en canvia les xifres de vendes. Apareix a les correccions del període
en què es va registrar.

Abans de presentar la declaració, tria també **Descarrega les correccions (XLSX)** per al mateix
període i dona els dos fitxers al teu assessor. Els dos primers fulls del llibre de correccions
recullen el que es va registrar durant el període i correspon a períodes anteriors.

- **Resum** mostra la base imposable i l’IVA per període anterior i tipus d’IVA i indica si es
  tracta d’una reducció o d’un augment.
- **Correccions** inclou una fila per factura, tipus de correcció i tipus d’IVA. Hi veus la data
  de la correcció, el tipus (**Rectificatiu**, **Anul·lació**, **Data traslladada (sortida)**,
  **Data traslladada (entrada)** o **Emesa després del període de la seva venda**), el número
  de factura, la factura que corregeix i el període al qual correspon.

Al full **Invitacions** veus els plats i els comptes sencers que has ofert de franc o amb un
descompte fins a zero en comptes oberts durant el període. Hi ha una fila per plat o compte sencer
amb el **Número de factura**, el **Preu de carta (EUR)** i el **Cost estimat (EUR)**. Només s’hi
compta el que queda al compte. Si n’has tret un plat, no hi surt. El cost estimat és el preu
de carta sense IVA menys el marge estimat del departament. Si el departament no té cap marge
estimat, la casella queda en blanc.

El full **Tipus d’IVA erronis** recull les vendes per emportar cobrades amb un tipus que després
[es va registrar com a erroni](products.md#vat) i indica quant IVA es va pagar de menys o de més
en cada venda.

Per indicar el marge, obre el departament a **Departaments** i omple **Marge estimat** a
la pestanya **Detalls**. És el que queda del preu sense IVA després de descomptar els ingredients
i la preparació, inclòs el temps del personal. Serveix per valorar el que ofereixes de franc.
El llibre fa servir els marges desats quan el descarregues. Si en canvies un, també canvien
les estimacions de períodes anteriors.
