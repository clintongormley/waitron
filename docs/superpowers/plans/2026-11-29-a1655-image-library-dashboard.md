# A1655 Image library dashboard

Managers can filter photos by use or quality, follow use links, and edit, frame or safely delete a photo. One Upload photos button handles one or many files. Take photo opens the phone camera, and the results card shows what needs attention. Use the [design](../specs/2026-11-28-image-library-design.md) §§4.1–4.6 and 4.8, its tokens and English and Spanish copy. Bulk delete and the separate guest-menu build sit outside this slice.

Start on main with #4616 and #4632. Two PRs keep each build within the three-hour budget. Start the second from main after the first lands. For each changed behaviour, watch the focused test fail before implementing it and pass afterwards.

## 1. Find, upload, edit and delete

- Use `ImageQuery.show`, `unusedTotal`, `usageCount` and `isLowResolution` in media’s `dashboard/image-library.ts` and `strings.ts`. Follow the responsive grid, pager and empty states. Use one Sort by field for Newest, Oldest, A–Z, Z–A and Relevance. Keep passive reads, server-filtered pages and page correction. Distinguish an empty library from zero matches. In the dashboard library, save validated search, Show, sort and page on its URL with the existing navigation guard’s `rewrite` before following a use link. Restore those values before the first read on Back. The embedded picker keeps its own state.
- Send Upload photos and page drops to the existing batch. Remove the one-photo editor path and its duplicate banner. Use Edit for names, source facts, links and replacement, including from the viewer. Use `wt-delete-dialog` with the thumbnail and shared use list. If a delete finds new uses, update the heading and Close-only state together. Announce a successful delete before refreshing.
- Add an opt-in `trigger` slot on `wt-file-input` for a slotted `wt-button` to open the native chooser synchronously and emit the existing `wt-change`. §4.8’s hidden file control belongs in the primitive under the repository’s native-field rule. Keep labelled compact fields intact. The embedded picker gains Used and Upload photos and keeps Use image. Use `image-write-state` to hold the picker open through its batch and keep selection from closing it mid-write.
- In the media library and picker browser tests, check used, unused and low-resolution tiles, Show’s query and page reset, Back from a use link, delete refusal and success, and draft behaviour. Run dashboard’s three `image-upload` suites, including an attempted picker close during a held batch. Add token-painting and both-theme axe cases to the two UI file-input suites.
- Add the `help-mode` tooltip beside Show with `#find`, and beside Upload photos with `#upload`. Move the existing CSS block to `image-library-styles.ts` to stay below the 1,500-line cap. Estimate +705/−480 product lines including about 285 moved each way, and +175/−60 test lines.

## 2. Camera, results and framing

- Enable Take photo at the phone breakpoint or for a coarse pointer. Put `capture="environment"` in `wt-file-input` for this caller and use the same JPEG/PNG/WebP accept list. Upload photos alone selects multiple files. Use the default content language and its local date and time for the camera name. Keep the camera and page-wide drop controls on the library page.
- In `image-library.ts`, keep one request at a time, append while running, and let Stop finish the current request and count unsent files. Keep Edit and Delete usable for other photos through their write gates. In `image-upload-results.ts`, render §4.2’s six cases and actions, one polite completion announcement and Dismiss. Keep New on the tiles and separate successful uploads from refresh failures. Check actual refusals in `routes.test.ts` before mapping copy.
- In `photo-framing-dialog.ts`, use the same draft in the square and 4:3 previews, with Reset, Cancel and Done. Both `PhotoPreview` and #4640’s guest rendition call `rasterCrop`. Land this PR after #4640 so both previews describe what customers see.
- Extend the library batch, files and narrow suites for append, Stop, all results, one announcement, retry, Dismiss and camera presence and absence. Extend the framing tests for both crops, Reset, Cancel and outer Save. Run those, the related axe suites and the native chooser tests. Estimate +385/−255 product and +210/−105 test lines, including the moved results markup.

## Before landing

Update the English and Spanish `content-and-images.md` guides, the design system and A1655’s backlog entry in each PR. Run the guide-content, guide-links, native-field and size checks. Use finish-branch with two Claude run-it reads per PR and current-head CI. Compare each PR’s frames at 1440 and 390 in both themes, post pictures, then obtain Lane P’s review and the owner’s visual approval. PR 1’s phone comparison records Take photo as due in PR 2.

With PR 2 open, ask through the watcher for a physical iPhone and Android camera check. Record each file type and upload outcome. If a device sends a refused format, add and test server conversion for that format and repeat the device check before landing.
