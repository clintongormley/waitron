# Còpies de seguretat

A **Còpies de seguretat**, al tauler, tria on vols desar les còpies i prepara el que necessitaràs si falla el servidor. Guarda’n una fora del servidor. Així, si perds el servidor, encara tindràs una còpia.

## Paquet de recuperació {#recovery-pack}

Si veus un codi a la pantalla del servidor, escaneja’l amb un telèfon connectat a la mateixa xarxa. Inicia la sessió al telèfon. Escanejar el codi no crea cap paquet ni cap clau mestra nova.

Si ningú no va desar el paquet de recuperació, inicia la sessió com a administrador al tauler del restaurant real. A **Visió general**, a **Pendent de fer**, tria **Descarrega un paquet de recuperació nou**. Desa també el paquet anterior si el tens. El necessites per obrir les còpies de seguretat anteriors.

A **Còpies de seguretat**, obre **Paquet de recuperació** i tria **Imprimeix**. Escriu la clau mestra, torna a triar **Imprimeix el paquet de recuperació** i torna a iniciar la sessió si se’t demana. Tria **Descarrega el PDF** o **Obre per imprimir** i imprimeix el paquet dues vegades. Guarda cada un sota clau en un lloc diferent, fora del servidor: si perds el servidor i un dels paquets, l’altre encara obre les teves còpies.

La primera pàgina té la clau mestra, cinc passos breus per a quan el servidor falli o es perdi, i on era cada una de les teves còpies el dia que vas fer el paquet. Si el servidor no va poder llegir o imprimir aquestes ubicacions, la pàgina ho diu. No porta mai la contrasenya ni les claus d’accés del teu emmagatzematge, així que guarda-les també en un lloc segur, lluny del servidor.

El paquet de la primera configuració no pot anomenar cap còpia, perquè les còpies de seguretat es configuren després. Imprimeix un paquet nou quan les tinguis configurades i cada vegada que canviïs on es guarden. Mentre no ho facis, o si la pàgina no ha pogut mostrar aquestes ubicacions, **Paquet de recuperació**, a **Còpies de seguretat**, indica que el paquet no està al dia.

Si has perdut la clau mestra o sospites que l’ha vista algú que no hi hauria de tenir accés, obre **Més** a **Còpies de seguretat**, entra a **Claus i comprovació** i tria **Crea una clau mestra nova**. Descarrega el paquet nou o imprimeix-lo dues vegades i tria **Continua**. Guarda’n un a cada lloc: els paquets anteriors no obren les còpies fetes amb la clau nova. Conserva tots els paquets anteriors mentre tinguis alguna còpia que pugui necessitar una d’aquestes claus.

Revisa **Paquet de recuperació** a **Còpies de seguretat** després de canviar on es guarden les teves còpies, d’obrir l’inici d’emergència a Cloud o de crear una clau mestra nova. Imprimeix un paquet nou si el teu no està al dia. Conserva els paquets que obren les còpies anteriors. Si has perdut el paquet o algú l’ha pogut veure sense permís, consulta [Pèrdues habituals](data-protection.md#breach-losses). Per a l’inici d’emergència, consulta [Comprova l’inici d’emergència a Cloud](servers.md#cloud-emergency).

## Comprova una còpia de seguretat {#check-a-backup}

Abans que falli el servidor, comprova que tens la clau que necessites. A **Còpies de seguretat**, obre **Més** i entra a **Claus i comprovació**. Tria **Comprova una còpia de seguretat**, escriu la clau mestra i tria **Comprova la còpia**. El servidor comprova la còpia programada més recent de la carpeta o de l’emmagatzematge fora del servidor que has configurat. La pàgina mostra la data de l’última comprovació satisfactòria si s’ha fet amb la clau mestra actual en els últims 30 dies.

Si la còpia necessita una clau anterior, fes servir el paquet amb la clau que indica el missatge. Si no s’han pogut desxifrar els secrets de la còpia, tria **Crea una clau mestra nova** i repeteix la comprovació després de la pròxima còpia, o tria **Informa d’un problema**.

## Exporta la configuració {#configuration-export}

Per aprofitar la configuració en un local nou, obre **Més** a **Còpies de seguretat** i entra a **Exportació de la configuració**. Escriu i confirma una contrasenya d’exportació de 12 caràcters com a mínim. Tria **Descarrega la configuració**. Guarda el fitxer i la contrasenya en un lloc segur. Per recuperar aquest local a partir d’una còpia, segueix els passos de [Recupera el local des d’una còpia de seguretat](backup-recovery.md#source).

Si no tens permís per veure els salaris, l’exportació de la configuració no els inclou.

Quan importes la configuració, la vista prèvia mostra les estacions que queden sense impressora ni pantalla i les impressores que tenien.

Si fas servir el mode de preparació amb una connexió activa a Cloud, només pots exportar la configuració si cada carta publicada coincideix amb l’esborrany. Obre **Revisa i publica** per veure els canvis. Pots publicar-los o modificar l’esborrany perquè coincideixi amb la carta publicada.

Per obrir el restaurant de debò amb la configuració amb què has practicat, segueix [Passa a vendes reals](going-live.md).

## Còpies de seguretat programades {#archives}

A **Còpies de seguretat**, obre la pàgina **Còpia programada** per triar on i quan es fan les còpies. En un servidor nou, la pàgina proposa **Una carpeta d’aquest servidor** amb `/var/lib/waitron/backups`, la carpeta de còpies del mateix servidor. Per fer servir una altra carpeta, escriu-ne el camí complet. Si falla el disc del servidor, també perdràs la còpia. Tria l’emmagatzematge fora del servidor o Waitron Cloud per tenir una còpia en un altre lloc.

Per a **Emmagatzematge compatible amb S3**, omple «Nom del contenidor», «Regió», «Identificador de la clau d’accés» i «Clau d’accés secreta» amb les dades del proveïdor. Si cal, omple **Adreça (en blanc per a Amazon S3)** o **Carpeta (opcional)**. Pots triar només l’emmagatzematge o combinar-lo amb la carpeta del servidor.

Tria els dies i l’hora, quantes còpies vols conservar i quina antiguitat màxima poden tenir. Si prefereixes que el servidor triï l’hora, mantén l’opció **Després del tancament**, que fa la còpia després del tancament i dels informes del dia. Després tria **Activa les còpies**.

Si el missatge de sobre dels botons indica que el servidor no ha pogut carregar els ajustos nous i pots triar **Activa les còpies**, torna a triar aquesta opció per tornar-ho a provar.

Si pots triar **Waitron Cloud**, les còpies fan servir la connexió del servidor a Cloud. Waitron Cloud pot llegir les vendes, les dades del personal i dels clients, les reserves i les notes d’al·lèrgies d’aquestes còpies, perquè conserva la clau de la base de dades. A **Dies**, tria **Cada dia** per activar les còpies a Cloud, encara que Cloud en rebi una per setmana. Waitron Cloud decideix quan caduquen les còpies antigues que conserva.

Si veus **Waitron Cloud · setmanal**, Waitron tria el dia de la còpia a Cloud. Consulta cada destinació per separat. La primera data indica quan va rebre l’última còpia i **Pròxima còpia** indica quan està prevista la següent. Si perds el servidor i també el de reserva, si en tens, i has de restaurar la còpia setmanal, pots perdre les vendes d’una setmana o més si han fallat els enviaments.

Un cop activades les còpies, canvia el que et calgui a la pàgina **Còpia programada** i tria **Desa els canvis**, o tria **Cancel·la** per tornar als ajustos desats. La part superior de la pàgina mostra quan es va desar l’última còpia a cada destinació i, a sota, qualsevol error i el motiu. A **Còpies de seguretat**, comprova la primera línia de cada part i l’hora de cada fila, i resol els errors que hi apareguin.

Si Cloud deixa d’estar disponible i no està desactivat en mode segur, obre la pàgina **Còpia programada** a **Còpies de seguretat** i tria **Treu Waitron Cloud**. Mantén seleccionada una carpeta o l’opció d’emmagatzematge fora del servidor i desa els canvis.

## Descarrega una còpia de seguretat {#download}

Un administrador pot descarregar una còpia completa del restaurant en un sol fitxer de fins a 4 GB, encara que les còpies programades estiguin desactivades. Ho pot fer al tauler del servidor principal, també des de fora del local si estan activats [Accés remot i Tauler fora del restaurant](servers.md#remote-access).

A **Còpies de seguretat**, tria **Descarrega** i torna a iniciar la sessió si se’t demana. El fitxer es descarregarà automàticament quan estigui a punt. Mentrestant pots fer servir altres pàgines del tauler, però deixa’l obert. Si la descàrrega no comença, un avís te l’ofereix.

El servidor conserva el fitxer durant una hora. En aquesta hora, el botó mostra la mida del fitxer i, si el prems, torna a descarregar el mateix. Per crear-ne un de nou, tria abans **Elimina el fitxer de la còpia**.

El fitxer conté les dades de vendes i personal i només s’obre amb la teva clau mestra. Per això, conserva el [paquet de recuperació](backups.md#recovery-pack) que la conté. Quan algú descarrega un fitxer, el servidor envia un correu amb el nom d’aquesta persona a tots els administradors que tinguin adreça electrònica, si pot enviar correus.

## Conserva les claus {#keys}

La clau mestra de la primera pàgina del paquet de recuperació obre els fitxers de còpia de seguretat i les còpies en directe i n’autoritza la restauració. També la necessites per restaurar una còpia de Waitron Cloud. Per a cada còpia, conserva el paquet que conté la clau mestra que necessita.

Per canviar la clau de les còpies, obre **Més** a **Còpies de seguretat** i entra a **Claus i comprovació**. Tria **Canvia la clau de les còpies** i escriu la clau mestra. Les còpies noves, excepte les de Waitron Cloud, faran servir la clau de les còpies següent, que un servidor que hagis eliminat no pot llegir.

Conserva les claus i els paquets anteriors de les còpies que encara tens. Consulta [Demostra que tens accés a la còpia triada](backup-recovery.md#proof) per saber què necessites per restaurar-la.

## Còpia en directe a la teva ubicació de la còpia de seguretat {#bucket-copy}

La demostració no ofereix aquesta còpia.

A **Còpies de seguretat**, tria **Configura** sota **Còpia en directe sense configurar** i escriu les dades de connexió de la ubicació de la còpia de seguretat. Tria **Prova** i després **Desa i activa**. Consulta **Última còpia confirmada** i **Canvis pendents de copiar** per saber fins a quin punt està al dia la còpia. Si perds el servidor, perds les vendes posteriors a aquesta còpia. **Última còpia confirmada** indica quant de temps fa que es va fer.

Tria **Canvia la ubicació** per actualitzar la connexió. Per restaurar la còpia en un altre servidor, consulta [Tria la còpia](backup-recovery.md#source).

Si la còpia s’atura, llegeix el motiu a la primera part de **Còpies de seguretat**. Si veus **Torna a iniciar la còpia**, tria aquesta opció per tornar-ho a provar amb la configuració desada. Si la carpeta conté una còpia que Waitron no pot fer servir, tria una carpeta sense utilitzar a **Canvia la ubicació**.

Si la ubicació de la còpia de seguretat indica que un altre servidor podria estar escrivint la còpia, fes servir **Canvia la ubicació** només si saps del cert que aquest servidor dona servei al local. Si indica que un altre servidor podria haver assumit la còpia, reiniciar aquest servidor no farà que es reprengui. Tria una carpeta nova només si saps del cert que aquest servidor dona servei al local. Apaga aquest servidor si un altre ja l’ha substituït.
