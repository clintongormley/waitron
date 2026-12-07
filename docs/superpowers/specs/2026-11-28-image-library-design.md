# The Image library shows where each photo is used, uploads in one place and warns about poor photos

Status: approved by the owner on 2026-11-28, from the mock-ups below. Backlog entry A1655.

## 1. Why

An Impeccable critique of the dashboard's Image library on 2026-11-28 scored it 23 out of 40
(`.impeccable/critique/2026-11-28T18-02-24Z__packages-media-src-dashboard-image-library-ts.md` in
the main checkout, not committed). Two reviewers ran the screen on Claude's copy of the demo venue
in a headless browser, at 1440×900 in light and dark and at 390×844. What they found:

- **Whether a photo is used is hidden until you try to delete it.** The list answer already carries
  `usageCount` for each photo (`packages/media/src/dashboard/client.ts`, `LibraryImage`); the
  screen never shows it. Each tile's second line is the upload date instead, and every one of the
  24 photos on the demo's first page read 28/11/2026.
- **The in-use delete window asks "Delete this image?" and offers only Close**
  (`image-library.ts`, the `wt-modal` in `render`: one heading, `image.confirm`, for both cases).
- **The confirming Delete is a plain grey button beside "Close"**, with no thumbnail. It is a
  `wt-button` with no variant; Products uses `wt-delete-dialog`, whose Delete is red.
- **Two upload controls.** "Choose photos" (the batch `wt-file-input`, drawn 56px tall like a field
  with a dashed bottom edge) and "Upload photos" (44px, opening a window titled "Upload photo" that
  takes one file). The empty library offers three ways to upload at once.
- **Edit photo leads with the stored file name**, a 64-character code (`cd62e699…d1.webp`).
  "Replace photo" is the same field-like `wt-file-input` and, at phone width, shows as an empty
  outline.
- **Photos that will look bad are accepted silently**: a 120×90 photo became a blurry 317px tile, a
  4:1 photo was cropped to a square without a word.
- **The framing window's only preview is captioned "Lists"**, and Reset sits where Cancel belongs.
- **At 390px wide the first photo starts at y=450 of 844**, each photo then fills the screen, and
  the page buttons sit at the end of about 11,600px of scrolling.
- Smaller: a corrupt JPEG is reported as "That image type isn't supported"; a failed file has no
  retry and a batch cannot be stopped; the batch list never clears; a search with no results has no
  way to clear it and still draws a "0–0 / 0" page bar; the full-size viewer has only Close; help
  mode shows no bubble on this screen.

What the reviewers measured as sound, and must stay so: every library control is at least 44×44px,
no text is under 12px or below its contrast in either theme, nothing scrolls sideways at 390px, and
axe reports no violation on the library.

## 2. Decisions (owner, 2026-11-28)

1. **It stays a photo library** with better details, not a "dishes without a photo" view.
2. **Every finding is fixed**, the priority issues and the minor ones.
3. **Each tile shows whether the photo is used** ("Used in 2" / "Not used") in place of the upload
   date.
4. **A Show menu filters the library**: All photos, Not used, Low resolution.
5. **One upload button, "Upload photos"**, taking one or many photos. The one-photo upload window
   goes; names are corrected afterwards in Edit, as batch uploads already are.
6. **On a phone, a separate "Take photo" button opens the camera** (owner: "y"). Upload photos on a
   phone still offers the photo library and, where the phone adds it, the camera.
7. **"Low resolution" means under 800 pixels on the photo's shorter side** (owner: "ok"). This is a
   chosen number, not a measurement: at that size a photo starts to look soft on the dish's page on
   a modern phone.
8. **A very wide photo is flagged only in the upload results**, not on its tile, because once framed
   it looks fine.
9. **The framing window previews the two shapes customers see**: the square in the menu list and
   the 4:3 picture on the dish's page. Both shapes on the customer menu then follow the framing
   (§4.7), so the previews tell the truth.
10. **Delete goes through `wt-delete-dialog`**, the house window, with the photo's thumbnail.

The owner approved the look from the frames below.

## 3. The frames

Rough HTML mock-ups, not the built screen. They are in
`~/waitron-campaign-shared/mockups/2026-11-28-image-library/` (never committed): `image-library.html`
and one PNG per frame, with the demo's own photos in `photos/`.

| Frame | What it shows |
| --- | --- |
| `f1.png` | The library, desktop, light |
| `f2.png` | The upload results after a batch of 10 |
| `f3.png` | Edit photo, desktop |
| `f4.png` | Delete a photo nothing uses |
| `f5.png` | Delete a photo that is in use |
| `f6.png` | Adjust framing |
| `f7.png` | The empty library |
| `f11.png` | A search with no results |
| `f8.png` | The library at 390px, light |
| `f9.png` | The library at 390px, dark |
| `f10.png` | Edit photo at 390px |

Where this text and a frame disagree, the text wins. The frames draw icons by hand; §4 names the
real ones.

## 4. How it looks, screen by screen

Colours, spacing, radii and type come from the `--wt-*` tokens and the field and button primitives
(design-system.md); nothing below asks for a new colour.

### 4.1 The library page (`f1`, `f8`, `f9`)

**Head.** The heading "Image library" with one line under it in muted text: "Photos for your
products, menus and receipts." At the right, on desktop, one `wt-button` `variant="primary"` with
the Material Symbols `upload` icon before the words "Upload photos". Under it, right-aligned, in
muted 13px text: "JPEG, PNG or WebP, up to 20 MB. Or drop photos anywhere here." The header
`wt-file-input` ("Choose photos") goes. Dropping photos anywhere on the page still uploads them, as
today.

**At phone width** (below the dashboard's phone breakpoint) the head stacks: heading, then a row of
two equal-width buttons: **Take photo** (`variant="secondary"`, `photo_camera` icon) and **Upload
photos** (primary, `upload` icon). Under them, the hint without the drop sentence: "JPEG, PNG or
WebP, up to 20 MB." The subtitle line is not shown at phone width.

**Tools row.** A search field (the existing one, with a leading `search` icon and its placeholder
left-aligned) takes the remaining width; then **Show** (`wt-combobox`, like Sort, about 220px) with All photos,
Not used, Low resolution; then **Sort by** (about 200px), as today. At phone width the search field
takes the whole row and Show and Sort share the next row half and half; Sort's choices shorten to
"Newest", "Oldest", "A–Z", "Z–A", "Relevance" where needed to fit.

**Count and page row**, between the tools and the grid. At the left, muted: "59 photos · 6 not used"
(at phone width only "59 photos"). With a filter on, it counts what the filter shows: "6 photos not
used", "2 photos with low resolution". At the right, the pager: a 44×44 previous button
(`chevron_left`), the range "1–24 of 59" (phone: "1–24"), a 44×44 next button (`chevron_right`).
The same pager stays at the bottom of the grid as well. A disabled page button keeps its outline and
greys its icon. No pager at all when everything fits on one page.

**Grid.** Four columns at the desktop width in `f1` (a content area about 1,090px wide), five where
the content area is 1,400px or wider, three below 900px, two at phone width. Gap
`--wt-space-4` on desktop, `--wt-space-3` on phones.

**Tile.** A `--wt-color-surface` card with a 1px `--wt-color-border` edge and `--wt-radius-lg`
corners; the photo fills the top as a square (the framed square rendition, as today), its top corners
following the card's. Below the photo, a row: on the left the name in bold, 15px (14px on phones),
up to two lines then an ellipsis; under it, in muted 13px:

- "Used in 2" with the Material Symbols `link` icon (14px) before it, when `usageCount` > 0;
- "Not used", with no icon, when it is 0.

When the photo is low-resolution (§5.2), a third line in `--wt-color-warning`, bold 13px, with the
`warning` icon before it: "Low resolution". At the row's right, the existing 44×44 ⋮ menu button,
aligned to the name's first line. The upload date leaves the tile; it moves to Edit photo (§4.3).

The ⋮ menu holds **Edit**, **Adjust framing** and **Delete…**, in that order. A New badge stays as
today on photos added in this visit. Clicking the photo opens the full-size viewer as today; the
viewer gains **Edit** beside **Close**.

### 4.2 Upload results (`f2`)

After a batch starts, a card sits between the head and the tools row: `--wt-color-surface`, 1px
border, `--wt-radius-lg`. Its header row: bold "7 of 10 photos uploaded", then in muted text "2 to
check · 3 not uploaded" (each part only when non-zero), and at the right a ghost button.

- **While the batch runs** the header reads "2 of 10 photos uploaded…" and the button is **Stop**:
  files not yet sent are not sent, the one being sent finishes. A stopped batch's header reads
  "4 of 10 photos uploaded · 6 not sent" and its button is **Dismiss**.
- **When it finishes** the button is **Dismiss**, which removes the card.

The card lists **only the files that need the owner**; files that went up fine show only as New
tiles in the grid. Each listed row: a 44px thumbnail (an empty `--wt-color-field-fill` square when
there is no photo), the name in bold (the photo's name, or the file name for a file that did not
upload), and under it one line in 13px with an icon:

| Case | Line (warning colour, `warning` icon, or danger colour, `error` icon) | Button at the row's right |
| --- | --- | --- |
| Low resolution | "Low resolution (120 × 90 px). It will look blurry on the customer menu." | **Replace photo** |
| Very wide (longer side more than twice the shorter) | "Very wide photo. Check what shows in the square." | **Adjust framing** |
| Too large | "Too large (24 MB). Export a smaller copy, up to 20 MB." | none |
| Not a photo it can read | "This file couldn't be read as a photo. Use a JPEG, PNG or WebP photo." | none |
| The request failed (network, server) | "Not uploaded: the connection dropped." (or the server's own reason) | **Try again** |
| Reused an existing photo | "Already in the library, so the existing photo was used." (muted, no icon) | **Edit photo** |

Since 7 Dec 2026 (A1918) the Too large line reads "Too large (24 MB). The limit is 20 MB." ("Demasiado grande (24 MB). El límite es de 20 MB."): a refusal names no next step.

The two warning rows are uploaded photos; the button opens that photo's Edit (Replace) or the
framing window. Failure messages are announced once, as one polite status update at the end of the
batch (`role="status"`), not as several `role="alert"`s at once. The duplicate notice that today
sits on its own outside any container goes into this card as its own row.

While a batch runs, Upload photos stays enabled (another batch joins the queue); Edit and Delete on
tiles stay enabled except for a photo still uploading.

### 4.3 Edit photo (`f3`, `f10`)

A `wt-modal` about 760px wide. Desktop: two columns.

- **Left, 300px:** the photo as its framed square, 300×300, `--wt-radius-md`. Under it two
  equal-width `wt-button variant="secondary"`s side by side: **Adjust framing** and **Replace
  photo** (Replace opens the file chooser; it is a button, not a field; see §4.8). Under those, in
  muted 13px, two lines: "1600 × 1200 px · from patatas-bravas.jpg" (the original's pixel size and
  `originalFilename`; the "from …" part only when there is one) and "Uploaded 28/11/2026".
- **Right:** the group label "NAME" (house group label: small, bold, uppercase, muted), then one
  `wt-input` per language as today, the main language first and marked required. Then the group
  label "USED IN 2 PLACES" (or "NOT USED" with the line "Nothing uses this photo yet." under it) and
  the list of uses: a bordered list, one 48px row per use, the use's name as a link at the left and
  its kind in muted text at the right ("Product", "Published menu", "Scheduled menu", "Receipt logo",
  "Theme logo", …: the kinds `ImageUsage` already names).

The stored file name (the hash) is not shown anywhere. The footer is the usual `wt-form-actions`:
Cancel at the left, Save (primary, quiet until the draft changes) at the right.

At phone width the window is full screen and one column: photo full width, the two buttons, the
facts line, names, uses; the footer stays pinned at the bottom.

### 4.4 Delete (`f4`, `f5`)

Delete… opens `wt-delete-dialog`, given the photo's thumbnail (72×72, `--wt-radius-md`) beside the
photo's name. If `wt-delete-dialog` has no place for a picture, add an optional `media` slot to it
there, for every screen (with the primitive's tests), rather than drawing a dialog here.

- **Nothing uses it** (`f4`): heading "Delete this photo?"; beside the thumbnail, the name in bold
  and "Not used anywhere" muted; then "Deleting it can't be undone." Footer: **Cancel** at the
  left, **Delete photo** at the right in the dialog's red (`variant="danger"`), showing it is
  working while the request runs. After a delete, a short notice "Photo deleted" appears in the
  page's live region and the grid refreshes.
- **Something uses it** (`f5`): heading "This photo can't be deleted yet"; beside the thumbnail,
  the name and "Used in 2 places"; then "Take it off each of these first, then delete it." and the
  same bordered uses list as Edit (§4.3). Footer: only **Close**, at the right. A use's link goes to
  the place where it is removed; coming back with the browser's Back returns to the library with
  the same search, filter, sort and page.

### 4.5 Adjust framing (`f6`)

A `wt-modal` about 820px wide. Left: the drag area as today, 420×420, with its 2px focus-coloured
edge. Right: the instruction line in muted text ("Drag the photo to choose what shows. Arrow keys
move it 1%; Shift and an arrow, 10%."), the Zoom slider, then the group label "HOW CUSTOMERS SEE
IT" and two previews side by side, aligned at their bottoms:

- an 84×84 square captioned **In the menu list**;
- a 220×165 4:3 picture captioned **On the dish's page**.

Both follow the framing as it is dragged. Footer: **Cancel** at the left (closes without keeping
the change); at the right **Reset** (ghost) then **Done** (primary). Today's "Lists" caption goes.

At phone width the window is full screen, the drag area full width, and the two previews sit under
the slider.

### 4.6 Empty library and no results (`f7`, `f11`)

**Empty:** the head without its button and hint. Under it one large drop area: dashed 2px
`--wt-color-border` edge, `--wt-radius-lg`, about 440px tall, centred contents: the Material
Symbols `image` icon (56px, muted), "No photos yet" (20px bold), "Add photos of your dishes and
drinks. You can then give them to products, menus and the customer menu." (muted, at most about 52
characters wide), the primary **Upload photos** button, and the hint "JPEG, PNG or WebP, up to
20 MB. Or drop photos here." On a phone the Take photo button sits beside Upload photos here too.
No search, Show, Sort or pager while the library is empty.

**No results:** the tools row stays; in place of the grid, centred: "No photos match "fried
octopus"." (with a filter on: "No unused photos match …", "No low-resolution photos match …"; with
no search but a filter: "No photos are unused.", "No photos have low resolution.") and a secondary
**Clear search and filter** button (or "Clear search" / "Clear filter" when only one is set). No
pager.

### 4.7 The customer menu follows the framing

Today the customer menu's "large photos" setting sends the whole, uncropped photo
(`apps/server/src/customer-menu-public-view.ts` picks the `display` rendition for `large`) and the
page crops it from the centre with CSS (`apps/customer-menu/src/customer-menu-page-styles.ts`, the
`img` rule: `aspect-ratio: 1; object-fit: cover`), so a framed photo shows unframed. Only "small
photos" uses the framed `square`.

With this work the menu list uses the framed square rendition in both sizes, and the dish's page
uses a framed 4:3 rendition. The `till` 4:3 rendition (480×360) is too small for a dish page up to
320px tall on a 3× screen; add a larger framed 4:3 shape (about 1200×900) for the dish page, or
enlarge `till` if nothing else reads it. Check the dashboard's online preview
(`apps/dashboard/src/widgets/menu-online-preview.ts`, which asks for `display`) moves the same way.
Receipt logos keep `display`.

### 4.8 The shared file chooser

`wt-file-input` with `compact` currently draws as a 56px field-like box with a dashed bottom edge
beside 44px buttons ("Choose photos", "Replace photo"). This screen stops using it for buttons:
Upload photos, Take photo and Replace photo are `wt-button`s that open a hidden native file input. If
another screen uses `wt-file-input`'s compact form as a button, fix the compact form in
`packages/ui` to draw as a 44px secondary button instead, so every screen gets it.

## 5. What changes behind the screen

### 5.1 Uses before paging

The list route counts uses across the library and applies `show: "all" | "unused" |
"low_resolution"` before `offset` and `limit`. `total` counts photos after search and Show.
`unusedTotal` counts unused photos that match the search. The route reads each kind of use once
per request. Each default date-list request reads all filenames for the library totals and asks
SQLite for just the rows on the requested page.

### 5.2 Each photo's pixel size

`media_images` keeps `width` and `height` for the original upload, with its rotation flag applied.
`prepare.ts` reads them from sharp's metadata before resizing. Replacing a photo updates the two
values. They travel in configuration transfer with the row and `LibraryImage` returns them. The
server filter and the screen use the same rule, `min(width, height) < 800`. This schema change
rebuilds the core starting migration (CLAUDE.md §3). Reseeding the demo fills in the sizes for its
photos.

### 5.3 Taking a photo

**Take photo** uses a hidden `<input type="file" accept="image/jpeg,image/png,image/webp"
capture="environment">`, the same types the library takes today. The library stores only JPEG, PNG
and WebP (`media_blobs_format_ck`). What a phone's camera hands over under that `accept` has not
been checked: try it on a real iPhone and a real Android phone and say in the PR what each sent; if
a phone sends a type the library refuses, convert it on the server before storing rather than
refusing the owner's photo. A taken photo goes through the same batch upload and results card,
named "Photo 28/11/2026 21:14" until renamed. Show Take photo only at the dashboard's phone
breakpoint or where `pointer: coarse` matches; never on desktop.

### 5.4 Error wording

"That image type isn't supported" for a file the server cannot decode becomes §4.2's "couldn't be
read" line. The server's refusal codes do not change; only which code maps to which words. Check
which codes the upload route returns for "decodable but not JPEG/PNG/WebP" against "not decodable"
before mapping.

## 6. Words

English, then Spanish. Existing keys change in place; the builder names new keys.

| Where | English | Spanish |
| --- | --- | --- |
| Subtitle | Photos for your products, menus and receipts. | Fotos para tus productos, cartas y tickets. |
| Upload button | Upload photos | Subir fotos |
| Camera button | Take photo | Hacer foto |
| Hint (desktop) | JPEG, PNG or WebP, up to 20 MB. Or drop photos anywhere here. | JPEG, PNG o WebP, hasta 20 MB. O suelta las fotos en cualquier parte. |
| Show | Show · All photos · Not used · Low resolution | Mostrar · Todas las fotos · Sin usar · Baja resolución |
| Count | 59 photos · 6 not used | 59 fotos · 6 sin usar |
| Tile | Used in 2 · Not used · Low resolution | Usada en 2 · Sin usar · Baja resolución |
| Results header | 7 of 10 photos uploaded · 2 to check · 3 not uploaded | 7 de 10 fotos subidas · 2 por revisar · 3 sin subir |
| Results buttons | Stop · Dismiss · Replace photo · Adjust framing · Try again | Detener · Descartar · Reemplazar foto · Ajustar encuadre · Reintentar |
| Low resolution | Low resolution (120 × 90 px). It will look blurry on the customer menu. | Baja resolución (120 × 90 px). Se verá borrosa en la carta para clientes. |
| Very wide | Very wide photo. Check what shows in the square. | Foto muy ancha. Comprueba qué se ve en el cuadrado. |
| Too large | Too large (24 MB). Export a smaller copy, up to 20 MB. | Demasiado grande (24 MB). Exporta una copia más pequeña, de hasta 20 MB. |
| Unreadable | This file couldn't be read as a photo. Use a JPEG, PNG or WebP photo. | No se ha podido leer este archivo como foto. Usa una foto JPEG, PNG o WebP. |
| Network | Not uploaded: the connection dropped. | No se ha subido: se ha cortado la conexión. |
| Reused | Already in the library, so the existing photo was used. | Ya estaba en la biblioteca, así que se ha usado esa foto. |
| Edit facts | 1600 × 1200 px · from patatas-bravas.jpg · Uploaded 28/11/2026 | 1600 × 1200 px · de patatas-bravas.jpg · Subida el 28/11/2026 |
| Edit uses | USED IN 2 PLACES · NOT USED · Nothing uses this photo yet. | SE USA EN 2 SITIOS · SIN USAR · Esta foto aún no se usa en ningún sitio. |
| Delete, unused | Delete this photo? · Not used anywhere · Deleting it can't be undone. · Cancel · Delete photo · Photo deleted | ¿Eliminar esta foto? · No se usa en ningún sitio · No se puede deshacer. · Cancelar · Eliminar foto · Foto eliminada |
| Delete, in use | This photo can't be deleted yet · Used in 2 places · Take it off each of these first, then delete it. · Close | Esta foto aún no se puede eliminar · Se usa en 2 sitios · Quítala primero de cada uno de estos sitios y después elimínala. · Cerrar |
| Framing | HOW CUSTOMERS SEE IT · In the menu list · On the dish's page · Cancel · Reset · Done | ASÍ LA VEN LOS CLIENTES · En la lista de la carta · En la página del plato · Cancelar · Restablecer · Hecho |
| Empty | No photos yet · Add photos of your dishes and drinks. You can then give them to products, menus and the customer menu. · JPEG, PNG or WebP, up to 20 MB. Or drop photos here. | Aún no hay fotos · Añade fotos de tus platos y bebidas. Después podrás asignarlas a productos, cartas y a la carta para clientes. · JPEG, PNG o WebP, hasta 20 MB. O suelta las fotos aquí. |
| No results | No photos match "…". · Clear search and filter | Ninguna foto coincide con «…». · Borrar búsqueda y filtro |
| Taken photo name | Photo 28/11/2026 21:14 | Foto 28/11/2026 21:14 |

Since 7 Dec 2026 (A1918) the Too large line reads "Too large (24 MB). The limit is 20 MB." ("Demasiado grande (24 MB). El límite es de 20 MB."): a refusal names no next step.

Photo ("foto") is feminine in Spanish: "Usada", "Subida", "eliminada". Plurals follow the
dashboard's existing plural keys (`_one`).

## 7. Help and the guide

- A `wt-help-tooltip mode="help-mode"` beside the Show menu: "Not used shows photos you can delete.
  Low resolution shows photos that will look blurry on the customer menu." with a link to the guide's
  `#find` section. A second beside Upload photos, linking `#upload`.
- Update `apps/server/src/guide/en/content-and-images.md` and its Spanish twin, keeping their
  `{#id}`s: `#upload` (one button, Take photo on a phone, the results card and its warnings),
  `#find` (Show, the tile's Used in line), `#framing` (the two previews), `#delete` (the two windows).
  Cut the delete section's paragraphs about menu-version corner cases the code handles by itself
  (CLAUDE.md §3, "a guide sentence earns its place").

## 8. Checks the build adds

- Tile: a photo with `usageCount` 0 reads "Not used", 2 reads "Used in 2"; the date is not on the
  tile. Low resolution appears for 799 on the shorter side and not for 800, in both orientations.
- Show: "Not used" returns only unused photos **across pages** (a library where the unused photos
  are beyond the first page of the unfiltered sort), and `unusedTotal` is right.
- Delete: in-use heading and no Delete button; unused heading, thumbnail, red Delete; "Photo
  deleted" announced.
- Upload results: one row per case in §4.2; Stop sends no further file; Dismiss removes the card;
  successes are not listed; one status announcement.
- Framing: both previews move with the drag; Cancel discards, Reset recentres.
- Customer menu: with a framed photo, the list square and the dish-page picture both show the framed
  area, in "small" and "large" photo sizes (a test that fails if `display` comes back).
- Take photo: present at phone width, absent on desktop.
- Each changed or new `wt-*` primitive (`wt-delete-dialog`'s slot, any `wt-file-input` change) gets
  its token-painting and axe tests in both themes.
- Docs: update `docs/developers/design-system.md` where it describes this screen (the ⋮ menu's
  items, `wt-file-input`'s `compact` use) in the same change.
- Look: the built screen beside each frame at 1440 and 390, light and dark, posted in the PR, and
  the Impeccable finish reviewer's pass against the frames before landing.

## 9. Not in this work

- A "dishes without a photo" view (decision 1).
- Deleting several photos at once.
- Keyboard shortcuts on the library.
- Any change to the picker opened from a product beyond what follows from the shared pieces (the
  picker embeds this component with `picker` set; it gains the tile's Used line and the new upload
  button, and keeps "Use image").
