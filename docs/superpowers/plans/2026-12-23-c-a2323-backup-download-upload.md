# A2323: download a backup from the Backups page, upload one on setup's restore page (plan)

**26 December 2026 · A2407 section 1.** The [backup download route](../../../apps/server/src/backup-download-api.ts) now lets a browser request the remaining bytes while the session and file are valid. This replaces the whole-file rule in PR 1 steps 2 and 3 and the download half of “Carrying on a broken upload or download where it stopped” under “Left out, on purpose”. The 4 GB limit and uploads are unchanged.

Changed 23 December with the fresh reader's report (receipts/a2323/plan-read.md), and 24 December with lane P's read of the drawings (receipts/a2323/impeccable-drawing-review-1.md): where an older sentence below says "Make the file", the button is "Prepare the file".
Base: Waitron main `7d30ccc36d`, read 23 December 2026. Two pull requests: PR 1 the download, PR 2 the upload (the owner lands it). Nothing is built or drawn. "Read" means read in the code; "ran" means measured today. File names without a folder are in `apps/server/src/`.

**Outcome.** On any main box an administrator presses one button, waits a few minutes and saves the whole restaurant in one file, on a laptop or a phone. On an empty box that file goes in through the browser, with no USB stick. Both stop at 4 GB; a bigger file still goes in by stick.

## This changes decisions the owner made
- **21 November:** "Restore from a file reads it from a USB stick or drive plugged into the box … the browser upload goes", because "backups can be 10s of GB - nobody is going to upload that" (`~/waitron-campaign/archive/questions-to-2026-11-23.md:547`); "keep usb" on 26 November (`questions-to-2026-12-09.md:352`, same folder). The owner's words of 23 December 16:29 replace them: "We'd need a corresponding upload button", "Both, up to 4 GB (Recommended)". The stick stays; an uploaded file is the first row of the list.
- **21 November, who can take a backup out** (`docs/backlog/box.md:1918-1923`): Cloud's download needs a sign-in, and "Every download is logged and emailed to the owner." The table says nothing of a download from the box itself. Today the box hands one out only inside Shut down this box, and only where backups were never set up. So this is **a new everyday way for all sales and staff data to leave**. Question 1 asks whether it is emailed too.
- **23 December, Restore from backup's help** (A2309 part 4): "download the file to a USB stick first" stops being the only way. PR 2 rewords it.
- **"Administrators only, with the check that guards the recovery page"** (queue). That page asks for a sign-in within the last 15 minutes and for the current master key to be typed, and managers may use it too (`backup-recovery-pack-api.ts:321-333`). The download asks for the same recent sign-in and is for administrators only (`node.manage`). It does not ask for the master key, because the file cannot be opened without it. Question 3 puts this to the owner.

## Reuse search
Searched the server's backup, shutdown, setup and tax-office files, the Backups and restore pages, `packages/ui`, DESIGN.md, the guides, the backlog, pull requests #4654 and #5003.
- **Making the file: used.** `captureBackupDownload` (`backup-sweep.ts`), the same copy, packing and lock as a scheduled backup. It gains one setting, the free space to keep.
- **Shut down this box's download** (`admin-shutdown-backup.ts`, `backup-supervisor.ts`): **extended.** It works only where backups were never set up, and test-restores the file first. Neither fits here. Its way of sending a file (`streamShutdownDownload`) is **extended** to take any file. Its rule that a second request cuts off the first (`admin-shutdown.ts`, `beginDownload`) is not taken over.
- **The Tax agency month** (`tax-office-month-builds.ts`): its shape is **used**: press, made in the background, state kept up to date, file kept an hour, then its save button, which checks the file is still there (`saveTaxOfficeFile`, `saveFileUrl`). Its server code is not shared: it is one file per person, builds a zip, and deletes the file once sent.
- **The check and the record:** `old-box-data-download-api.ts` already has them: administrators only, a recent sign-in, a line in the activity log. **The email:** `bank-account-mail.ts`'s way of queueing, but not its list of people: that one is everybody who may manage the system, managers included. Here only people who hold `node.manage`.
- **Receiving a file** (`receiveSetupArchive`, still used by configuration import): **used**. It writes to disk as bytes arrive and always keeps 256 MiB free. The 12-hour allowance for slow uploads that #5003 deleted (22 lines) **comes back** for one address.
- **The stick's list, review, check page and restore** (`drive-backup-files.ts`, `apps/setup/src/widgets/drive-backups.ts`): **extended** by one more place a file can be. **Not used:** the old upload form, which sent the file two or three times (review, checks, restore).

## Current design, and Pieces used
- **Backups:** no approved frame found; the page on main, one card under another. New: `dl-*`. **Restore from backup:** A1612, owner 13 December 22:32, and A2309's `built-4/nofiles-*` and `help-*`. New: `up-*`.
- **Pieces used:** card, heading, `wt-button`, `wt-form-actions`, the red line, the file list and its rows, `wt-file-input` as a plain button, `formatBytes`. **No new shared piece:** there is no progress bar today, so progress is a line of text with the amounts. A screen reader hears that it started and how it ended, not every amount. **Upload, Look again and Cancel** are 44 px tall.
- **One number: 4 GB = 4,000,000,000 bytes.** The old limit was 4 GiB (4.29 billion bytes), which our own size format would show as "4.3 GB". One constant changes, for this download, the shutdown download and the upload. A restaurant meets it in about its third or fourth year (estimate): one compressed year is about 1.0 GB (`docs/backlog/setup.md:233`) to 1.3 GB (the A1531 design), at 250 bills a day.

## What a sale costs while the file is made
Ran once: a throwaway 3.04 GB database, the box's own copy and packing code, one small save every 20 ms or so.

| | Took | Usual save | 1 in 100 slower than | Slowest |
| --- | --- | --- | --- | --- |
| Nothing else running | 15 s | 0.55 ms | 20 ms | 83 ms |
| Copying the database | 85 s | 0.83 ms | 191 ms | 973 ms |
| Packing and locking it | 252 s | 0.56 ms | 93 ms | 815 ms |

- **No save failed or was refused.** The usual sale does not notice; now and then one waits up to a second. The slow ones are weak evidence: this Mac was very busy (load 45 to 48), so some of that waiting is the Mac's. Its disk is not the box's either. The build repeats this on a box if one is free. An earlier 2.3 GB copy on a Mac took 2.4 s (`conventions-data.md:3746`). **Disk:** 3.82 GB extra at the peak, then 0.83 GB for the finished file.

## PR 1: the download (branch `feat/c-a2323-download`)
1. **A card, "Download a backup",** under Recovery pack, whatever the backup settings. Only administrators see it, and only on the main box; a spare's page already says "Backup settings can only be changed on the main box." The page is told today only whether the person is a manager (`dashboard-app.ts:3904`), so it gains one property.
2. **Press, wait, save.** **Make the file** asks for a recent sign-in, over HTTPS and from the box's own page. The box makes the file in the background; the card follows by itself. **Save the file** works as the Tax agency month's does: the page asks the box whether the file is still ready, then starts the browser's own download. The browser writes straight to disk and never holds 3 GB in the page's memory, which is what makes a phone possible. **What the file's own address checks:** HTTPS, the box's own page, a signed-in administrator, and that this is the main box; not the recent sign-in, since the file waits an hour. A request for the headers only is refused, and neither records nor emails. A request for part of the file gets the whole file. A download already running carries on if the session ends. The open file is closed if the browser goes away.
3. **One file for the box.** A second administrator sees the same one, being made or ready, and two people can save it at once. While a scheduled backup runs, the download waits its turn; two copies are never made at once (read, `backup-staging-turn.ts`). **It lasts** its full hour, however often it is saved. It goes earlier only when somebody presses **Delete the file**, when a new master key is made, or when the box restarts. Being saved does not delete it: sent is not the same as safely saved. A save under way when the hour ends still finishes. A broken one can be started again within the hour, from the beginning.
4. **A new master key** stops a file being made and deletes a ready one the moment the box takes the new key, since that file opens only with the old one. If the box's backups still use the older key (the card above already says so), **Make the file** is refused with those same words. **Changed backup settings** stop a file being made, with the "Settings changed" sentence in the table below; a ready one stays, because it still opens. **Shut down this box** stops a file being made first, then starts its own backup. This has to be written: pausing the box's background jobs waits for them to finish and does not stop them (`job-runner.ts:356-364`). The job is marked `stop` in `job-catalogue.ts`, so it also stops when another box takes over.
5. **A nearly full disk:** before writing anything it needs twice the database plus 2 GiB, the line where the box starts to warn; the shared code keeps 256 MiB, hence the new setting. For 3 GB that is about 8 GB free. Space is checked again before packing, and the file is dropped if the disk falls below 2 GiB while it is packed. It never deletes old backups to make room.
6. **No test restore,** unlike the shutdown download: it needs twice the database again, and nothing is about to be switched off. Scheduled backups are not tested either. Check a backup stays as it is. **No backup key:** the card says so with today's words; **Make a new master key** is in the card above. **Over 4 GB:** known only once packed; it stops there and deletes the file.
7. **The record:** the first time a person saves a file, the box writes who and when in its activity log. **No page shows that log**, and lines go after about 30 days (`housekeeping.ts:136-153`). Such a line can be seen in two places today: that person's own data file (what they did and when, `personal-data-staff-actions.ts`), and the spreadsheet a replaced main box offers. So the email in question 1 is the only way anybody else would notice. With it: one email for each person and file, queued with the record. A box with no email set up sends nothing.
8. **From outside the restaurant:** question 2. The address people use from outside passes everything on Backups through (`cloud-remote.ts:204-229`), so the download works there unless we stop it. A test proves the owner's answer. If it is yes, a 1 GB file is saved once through that address before landing; I found no record of anyone trying that size.
9. The file is the ordinary scheduled kind, same name and key. It does not count as a scheduled backup, so no warning goes quiet because of it. `backup-screen.ts` is 3 lines under its cap, so the card is a new file; `errors.ts` has 15 lines left for both pull requests. Guide `backups.md`, five languages.

| | English | Spanish |
| --- | --- | --- |
| Heading | Download a backup | Descargar una copia de seguridad |
| Line | The file opens only with your master key. | El archivo solo se abre con tu clave maestra. |
| Button, outlined | Prepare the file | Preparar el archivo |
| Being prepared: a line | You can leave this page: a notice appears when it is ready. | Puedes salir de esta página: aparecerá un aviso cuando esté listo. |
| Being prepared: the button, with its spinner; Cancel at the left | Preparing the file… | Preparando el archivo… |
| Ready | The file is ready to save until 23:41. | El archivo se puede guardar hasta las 23:41. |
| The notice, on any Dashboard page, with Save the file | The backup file is ready to save until 23:41. | El archivo de la copia de seguridad se puede guardar hasta las 23:41. |
| The same notice, when preparing fails, without a button | The card's own sentence for that refusal | La misma frase de la tarjeta |
| The box restarted while preparing: notice and card | The box restarted before the backup file was ready. | El servidor se reinició antes de que el archivo de la copia de seguridad estuviera listo. |
| Delete the file asks first | Delete the file? | ¿Eliminar el archivo? |
| Ready, two buttons | Save the file (1.0 GB) · Delete the file | Guardar el archivo (1,0 GB) · Eliminar el archivo |
| Over the limit, and no button | The backup is over 4 GB, the most you can download. | La copia supera los 4 GB, el máximo que se puede descargar. |
| Gone (exists) | This file is no longer on the box. | Este archivo ya no está en el servidor. |
| No room (exists) | The box needs more free disk space for the backup. | El servidor necesita más espacio libre en disco para la copia de seguridad. |
| No key (exists) | This box holds no backup key. | Este servidor no tiene clave de las copias. |
| Older key (exists) | The box's backups still use the backup key from before the last change, because the box could not load the new settings. | Las copias del servidor siguen usando la clave de las copias anterior al último cambio, porque el servidor no pudo cargar los ajustes nuevos. |
| Settings changed | The file was not prepared because the backup settings changed. | El archivo no se ha preparado porque han cambiado los ajustes de las copias. |
| Email, if question 1 is yes | {name} downloaded a backup on {date}. It holds your sales and staff data. | {name} ha descargado una copia de seguridad el {date}. Contiene los datos de ventas y personal. |
| From outside, if question 2 is no | Backups can only be downloaded at the restaurant. | Las copias solo se pueden descargar en el restaurante. |

- The one grey line stays because it prevents a mistake: saving the file, losing the key and never being able to open it. **The notice reuses** the Tax agency month's, in `dashboard-app.ts` (lane P's change 3); only the administrator who pressed sees it. **It closes** with the ✕, by pressing its sentence, by saving the file from it, or when the file goes (the hour ends, Delete, a new master key, a restart). A failure notice needs an exception in DESIGN.md's rule that a notice is never an error; the watcher agreed, 24 December 00:29. Galician for the restart: «O servidor reiniciouse antes de que o ficheiro da copia de seguridade estivese listo.» **A number and its unit stay on one line** (the shared size format does not do it yet). Any other failure: "Request unsuccessful, please try again."
- **To draw:** `dl-idle`, `dl-making`, `dl-ready` (Save and Delete), `dl-over`, `dl-space`, `dl-nokey`, `dl-oldkey`, `dl-stopped`, `dl-gone`, `dl-email`, `dl-outside` (question 2, if no), `dl-delete`, `dl-signin`, `dl-notice`, and `dl-page` (the whole page, to judge its place). Not drawn: the notice of a file that could not be prepared; it goes in the built pictures for lane P.
- **Proofs, each failing with its part removed:** a manager, an old sign-in, plain HTTP and another site are refused; works with backups on, off and never set up; a sale is saved while the copy runs; a disk one byte short is refused with nothing written and no old backup deleted; two presses make one file; one pressed during a scheduled run waits; two saves at once both finish and the file is still there; nothing is left after the hour, Cancel, Delete or a restart; a person who left the page sees the notice when preparing fails or the box restarts, and nobody else does; after a new master key the ready file is gone and the next one opens with the new key; Shut down stops a file being made and its own backup then runs; a headers-only request leaves no record; one record for each person and file; the file restores with the master key and not with another; the shutdown download's own tests pass unedited, except the limit's number.
- **`Design rule change:`** Backups gets a Download a backup card.

**25 December 2026, watcher:** PR 1 is split. 1a is the box's part: the file, the routes, the record and the email. 1b is the card, the notice and the guide, once the Backups layout (A2372) is chosen.
**25 December 2026, 11:15:** the owner chose Layout 1 of A2372: Download is the second button beside Back up now, not a card of its own as "PR 1" item 1 says. The proof "a sale is saved while the copy runs" is `packages/store/src/archive-worker.test.ts`, whose copy the download uses. The `Design rule change:` line and PR 1b's "card" mean that button too. A Cancel pressed just as the file becomes ready answers `backup.download_missing`: the page reads the state again instead of showing that sentence.

### PR 1a: the box's part

Land-check:
product: 450-700
tests: 600-1000
files:
- apps/dashboard/src/i18n/alert-messages.ts
- apps/dashboard/src/i18n/codes*.ts
- apps/server/src/admin-shutdown-d*.ts
- apps/server/src/adopt.test.ts
- apps/server/src/backup-download*.ts
- apps/server/src/backup-master-key-check.route.test.ts
- apps/server/src/backup-recovery-pack-api*.ts
- apps/server/src/backup-supervisor*.ts
- apps/server/src/backup-sweep.ts
- apps/server/src/bank-account-mail.test.ts
- apps/server/src/boot-backup-download.ts
- apps/server/src/boot.backup-download.test.ts
- apps/server/src/boot.ts
- apps/server/src/box-alert-*.ts
- apps/server/src/cloud-email*.ts
- apps/server/src/errors.ts
- apps/server/src/i18n/box-emails.ts
- apps/server/src/job-catalogue*.ts
- apps/server/src/live-resources.ts
- apps/server/src/manager-email-recipients.ts
- apps/server/src/setup-archive-upload*.ts
- packages/db/src/activity-kinds.ts
- packages/handover/src/manifest.ts
- packages/store/src/state-layout.ts
- docs/backlog/box.md
- docs/developers/conventions-data.md
- docs/superpowers/plans/2026-12-23-c-a2323-backup-download-upload.md

### PR 1b: the card, the notice and the guide

**25 December 2026, as built:** Download is the second button beside **Back up now**, or alone where that button is not shown, not a card. One press is enough: the button becomes "Preparing the file…", the file downloads by itself, and for the hour the box keeps it the button reads "Download (1.2 GB)". While the box has no backup key it can use, the page shows the reason from the start and no button. After lane P's read of the drawings, the refusals for no room, no key and an older key name the file, so they differ from the table under "PR 1"; an administrator who did not press sees no Cancel; and every refusal's notice has "Go to Backups", except on Backups itself. The watcher allowed up to 820 product and 1,100 test lines (25 December, 19:55), in place of the numbers below. The owner approved the drawings that day at 19:24: "Yes, land it when ready (Recommended)".

Land-check:
product: 150-350
tests: 150-350
files:
- apps/dashboard/src/*
- apps/server/src/guide/*
- apps/server/src/backup-download*
- apps/server/src/backup-api.ts
- apps/server/src/boot.ts
- apps/server/src/boot-backup-download.ts
- apps/server/src/boot.backup-download.test.ts
- apps/server/src/box-alert-mail*.ts
- apps/server/src/cloud-email*.ts
- scripts/*.test.ts
- docs/*

## PR 2: the upload (branch `feat/c-a2323-upload`; the owner lands it, and its description says so)

**26 December 2026, as built:** the page sends the file as a raw body to `POST /setup-api/recovery/upload?name=…`, and `GET` on the same address says which file the box holds. The 120 seconds in point 6 count as silent when under 65,536 more bytes arrive. Before sending, the page asks the same address with `?size=…` whether the box would take a file of that size. The numbers under "Land-check" below were raised by the watcher on 26 December.

1. **"Upload a file"** sits beside **Look again**, under the stick's list. The page checks the size and the first five bytes before sending anything; the box checks both again by itself.
2. **Sent once, then a row in the list,** marked "Uploaded". From there **nothing differs from a stick**: the master key, the check page, the old box, a newer live backup, the identity. All of those read the opened file (read).
3. **It does not depend on the stick.** The list today comes only from the box's USB reader, and when that fails the page shows only its refusal (`setup-drive-routes.ts:35-47`). The uploaded file has its own source: it is shown and can be restored whatever the USB reader answers. It becomes the chosen row when it arrives, even if a stick's file was chosen, and **Look again** does not drop it. **The emergency switch** uses the same list, so the button is off there: it keeps the stick only.
4. **Where it sits, and what stops two things colliding.** Setup does one request at a time (`setup-api.ts:91-133`), so an upload waiting in that queue would freeze every other step for as long as it ran.
   - The upload has its own address, which skips the queue as the stick's list already does. It does not mark setup as busy, so another page's Review, Restore and joining another box carry on beside it. On the page that is sending, Review backup cannot be pressed until the file has arrived or Cancel is pressed, because leaving the page stops the upload.
   - It is refused while a new restaurant is being set up (`assertOtherAllowed`), checked at the start and again when the whole file is in; refused then, it is deleted. It has its own check for one upload at a time. A second one is refused before its bytes are read.
   - Each upload is written in a folder of its own and never over another. The finished one becomes the uploaded file and the earlier one is deleted. Review, the check page and Restore each work on their own second name for the file (a hard link: the same bytes, no extra space). So a newer upload can finish while one of them is reading, and what it reads does not change. The next step that asks for the replaced file is refused: "The backup file changed after you reviewed it." An accepted Restore or a new restaurant restarts the box, which cuts off an upload still running.
5. **Progress and Cancel.** The master key can be typed meanwhile. Leaving the page or losing the connection stops it and deletes what arrived; the person starts again from the beginning. A locked phone may do that too (a guess). Showing the amount sent needs the browser's older way of sending (`XMLHttpRequest`), which no page of ours uses today. **A phone** opens its own file chooser. No file-type filter, since phones may not know ".enc" (a guess).
6. **Slow Wi-Fi:** setup cuts any request at 300 seconds, so 1 GB would need 27 Mbit/s without a break. This one address gets 12 hours, but is cut after 120 seconds with almost nothing arriving. Node's own limit goes up to 12 hours for everything, and our timer keeps 300 seconds for every other address, as before #5003.
7. **Space:** the box checks before the upload starts and at every piece, and never goes under 256 MiB free. Opening the file needs more (twice the database, as from a stick), refused at Review with today's sentence. **The file goes** when a new one replaces it, or when the box restarts, which an accepted Restore does. A refused or failed Restore leaves it whole, because Restore moves only its own second name (`restore-request.ts:382`), so nobody uploads twice.
8. **A renamed file is accepted.** A backup is known by how it starts, `WBK1` and then a 2, not by its name. The first four letters are not enough: a configuration export starts with them too, followed by a 1 (`configuration-transfer.ts:566`), and no master key opens it (`backup-file-key.ts:14-19`). The box stores the file under a name of its own. The row shows the name it came with, and the date in that name when it can be read, otherwise no date; "Backup made" comes from inside the file. On a stick the name still decides, as today. Cloud's portal gives the same kind of file in lane B's A2322 plan.
9. **A stranger on the network:** an unclaimed setup box already lets anybody there use its pages. The upload needs HTTPS and the box's own page. A stranger could replace the file or keep the upload busy, using at most three files of 4 GB (one kept, one arriving, one still being read) and never the last 256 MiB. They cannot open it or make another step wait, though a file arriving can leave too little free space for a Review. The stick still works.
10. Guide `backup-recovery.md`, five languages; `docs/developers/conventions-data.md:5858-5870`; `box.md`. The recovery page's "Download the newest file to a USB stick" stays true, so it stays.

| | English | Spanish |
| --- | --- | --- |
| Button | Upload a file | Subir un archivo |
| Sending, with Cancel | Uploading… 340 MB of 1.0 GB. Keep this page open. | Subiendo… 340 MB de 1,0 GB. No cierres esta página. |
| Third line of the row (second without a date) | Uploaded | Subido |
| Too big | The file is over 4 GB. | El archivo supera los 4 GB. |
| Another kind of file | The file is not a Waitron backup. | El archivo no es una copia de seguridad de Waitron. |
| No room | The box does not have enough free space for this file. | El servidor no tiene espacio libre suficiente para este archivo. |
| Another one arriving | The box is already receiving a file. | El servidor ya está recibiendo un archivo. |
| Dropped (exists) | The connection to the box dropped before it finished. | Se ha perdido la conexión con el servidor antes de terminar. |
| Replaced (exists) | The backup file changed after you reviewed it. | El archivo de copia ha cambiado después de revisarlo. |
| Help, first sentence | The list shows the backup files on USB sticks or drives plugged into this box, and the file you upload. | La lista muestra los archivos de copia de seguridad de las memorias USB o discos conectados a este servidor, y el archivo que subas. |
| Help, last sentences | If the backup is in off-box storage, download the file first. A file over 4 GB needs a USB stick. | Si la copia está en el almacenamiento fuera del servidor, descarga antes el archivo. Un archivo de más de 4 GB necesita una memoria USB. |

- **To draw:** `up-none` (no stick), `up-list` (stick files too), `up-nousb` (the USB reader refuses, the uploaded file is listed), `up-sending`, `up-done`, `up-nodate` (a renamed file), `up-toobig`, `up-notbackup`, `up-space`, `up-busy`, `up-dropped`, `up-replaced`, `up-help`. **Both pull requests:** English, Spanish and Galician at 390 light, Spanish at 390 dark and 1024 light.
- **Proofs:** while an upload runs, Review of a file on a stick is answered at once; an upload that finishes during a Review or Restore leaves it reading the file it began with; nothing is sent for a file one byte over or of another kind, a configuration export included, and the box refuses both by itself too; a stream that lies about its size is cut; a full disk leaves nothing behind; a slow upload passes 300 seconds and a silent one is cut; every other setup request is still cut at 300; a second upload replaces the first and one beside it is refused; one is refused while a new restaurant is being set up; with the USB reader refusing, an uploaded file is still listed and restored; every question of the check page is asked for an uploaded file as for the same file on a stick; a Restore made to fail after it took its file leaves the upload whole; renamed files from Chrome, Safari and Firefox go in; the switch refuses an uploaded file; another site and plain HTTP are refused.
- **Changed test checks, expected:** `setup-api.upload-refused.test.ts` stays, since the three old addresses still refuse a file; the receive-limit tests gain one address; tests that pin the help. **`Design rule change:`** Restore from backup can take an uploaded file, and progress is a line of text.

Land-check:
product: 450-880
tests: 550-1150
files:
- apps/server/src/setup-*.ts
- apps/server/src/boot-setup.ts
- apps/server/src/cloud-email.ts
- apps/server/src/testing/setup-archive-upload.ts
- apps/server/src/guide/*/servers.md
- apps/server/src/drive-backup-files*.ts
- apps/server/src/request-receive-limits*.ts
- apps/server/src/boot.ts
- apps/server/src/errors.ts
- apps/server/src/*.test.ts
- apps/server/src/guide/*/backup-recovery.md
- apps/setup/src/*
- packages/db/src/english-only-setup-keeps.ts
- packages/store/src/state-layout.ts
- packages/diagnostics/src/path-patterns.ts
- scripts/*.test.ts
- docs/*

## The proof the item asks for, before PR 2 goes to the owner
1. `wa-wt demo` as the practice box, `wa-wt onboarding` as the empty one, over HTTPS. Download, upload, restore, sign in, make a sale. Once in Chromium at laptop size, once at 390 in Chromium and WebKit, once with a slowed connection over 300 seconds.
2. **A real phone, for both halves: a step for the owner,** told with the drawings. Once both halves work and before PR 2 lands, the owner saves a backup on their phone and uploads it to the empty practice box. A phone-sized browser on a Mac does not prove a phone's Downloads folder or its certificate warning.
3. **Over 4 GB:** a practice database filled with random data, so it does not shrink. The dashboard refuses the download; the restore page refuses the file unsent; the same file restores from the stick folder (`WAITRON_DEV_DRIVES_DIR`). One just under 4 GB goes both ways.

## Left out, on purpose
- **A2319's five sentences** (its rows 12 to 14, 32 and 33): they go into A2309 part 5's work instead. The upload needs none of them.
- **Carrying on a broken upload or download where it stopped:** much more code; start again instead. **An Activity page, a list of past downloads, a choice of what to include:** nobody asked. **A file over 4 GB by browser:** the owner's number.

## Questions for the owner
**24 December 00:29, watcher:** 1 and 3 are settled from the owner's earlier words, and the owner is told so: every administrator is emailed, with the person's name; the recent sign-in is enough. Question 2 and the drawings are on the owner's desk. Lane P's texts for DESIGN.md: `receipts/a2323/impeccable-drawing-review-2.md`, section D.
1. **Shall the box email the administrators each time somebody downloads a backup, with that person's name?** Recommended: yes. You decided that for downloads from Cloud, and this file holds the same sales and staff data. The box also keeps a line about it for about a month, but no page shows it. Without the email, nobody would notice. A box with no email set up cannot send it.
2. **If remote access is on, may an administrator also download the backup from outside the restaurant?** Recommended: yes, with the email from question 1. From outside, people can already print the recovery page, make a new master key, change where backups are sent and save the configuration file, with the same sign-ins as inside. Only a few things, such as adding or removing a box, must be done at the restaurant. So blocking this one download would protect little, and saving a copy at home is a good use of it.
3. **To make the file, is it enough to have signed in as an administrator in the last 15 minutes, without typing the master key?** Recommended: yes. Printing the recovery page does ask for the master key, but that page shows the key. This file never shows it, and nobody can open the file without it.

## Signing: settled (watcher, 23 December 23:20)
Lane A's D763 puts a mark in every backup file, this download included, and every restore requires it. The download uses the same function that writes the nightly file, so it needs nothing more. Files made before D763 stop restoring, which is fine before go-live.

## The standing questions, for this plan
- **Should it exist?** The owner asked for both. One card, one button and no new file format is the simplest thing that meets the words. The one extra is the administrators' email, asked above. Still missing after it: files over 4 GB by browser, and an upload on the emergency switch.
- **True size,** a guess from sibling files: 950 to 1,600 product lines and 1,100 to 1,850 test lines, words in five languages included; no generated files. **Shared pieces:** all existing, none new. **Scratch:** `mktemp -d` only, deleted. **Who approved it?** The owner approved the two buttons and 4 GB (`~/waitron-campaign-shared/desk/done/20261223-1619-b-download-a-backup.md`, and the queue). Nobody has approved the screens, the words or this plan.

## Decided by the owner, 24 December 13:40 (questions.md)

- "Yes, build it (Recommended)": without the small grey sentence; an email to every administrator; a sign-in within 15 minutes.
- "Yes, from anywhere (Recommended)": the download works from outside the restaurant too. `dl-outside` and its sentence are not built.
- The whole Backups page is redrawn as a separate item, A2372.
