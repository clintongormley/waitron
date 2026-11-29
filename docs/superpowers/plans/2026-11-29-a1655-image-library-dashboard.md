# A1655 Image library dashboard

Managers can find photos by use or quality, check where they are used, and safely edit, frame or delete them. One upload action handles one or many photos, and Take photo opens the phone camera. Follow the [design](../specs/2026-11-28-image-library-design.md) §§4.1–4.6 and 4.8, with its English and Spanish copy, tokens and frames.

Start on main with #4616 and #4632. The existing `PhotoPreview` accepts an aspect ratio and uses the crop calculation already used for stored renditions. #4640 handles guest-menu rendering separately. Two PRs keep each build within the three-hour budget. Start the second from main after the first lands. Write each changed behaviour’s test first, watch it fail, then run it again after the change.

## 1. Find, edit, frame and delete

- In `packages/media/src/dashboard/image-library.ts` and `strings.ts`, use `ImageQuery.show`, `unusedTotal`, `usageCount` and `isLowResolution`. Keep passive reads through `QueryController` and correct the last page after a deletion. Build the responsive tools, counts, tiles, pagers and empty or no-match states from §§4.1 and 4.6. Use the existing `usageHref` links. Restore search, Show, sort and page when Back remounts the dashboard library, before the first read. Keep the product picker’s Use image action and current upload until PR 2.
- Follow §§4.3–4.5 for Edit, viewer actions and the two live framing previews in `photo-framing-dialog.ts`. Keep the editor’s draft and Save behaviour, and share the linked use list between Edit and Delete. Use the existing `wt-delete-dialog` media, target detail and Close-only controls. A delete-time refusal with new uses switches the open dialog to Close-only. Announce success before refreshing the list.
- Give `packages/ui/src/components/wt-file-input.ts` an opt-in button trigger for Replace, then reuse it in PR 2. Keep the native input inside the primitive and its existing change event. Certificate diagnosis uses compact as a labelled field. Keep its behaviour and the native-field guard.
- Extend the media `image-library`, `photo-framing-dialog` and `image-picker` browser tests for use counts, 799/800 px in both orientations, search plus Show and paging, Back, delete refusal and success, both moving crops, Reset, Cancel and outer Save. Run those suites and the UI `wt-file-input` tests, including token painting and axe in both themes.
- Estimate +420/−190 product and +170/−45 test lines. Move page styles to `image-library-styles.ts` if needed to stay under the 1,500-line cap. Include moved lines in the count.

## 2. Upload and take photos

- Reuse `ImageApi.uploadImage` for Upload photos, drop and phone camera. Use the approved JPEG/PNG/WebP accept list, multiple selection for Upload and `capture="environment"` for Take photo. Use the dated name for camera uploads. Append to the existing sequential queue while it runs. Stop lets the in-flight request finish and counts files left unsent. Edit and Delete stay available for other photos.
- In `image-library.ts` and `strings.ts`, implement all six results and actions in §4.2, one polite completion announcement and Dismiss. Keep New on the tiles. Check actual upload refusals in `routes.test.ts` before mapping copy. Keep successful uploads distinct from list refresh failures.
- Extend `image-library.batch.test.ts` and its axe suite for all results, append, Stop, retry, announcement and Dismiss. Check the visible buttons and native file attributes in `image-library.files.test.ts` and `image-library.narrow.test.ts`. Run these and the picker, dashboard `image-upload.unsaved` and UI file-input suites. Estimate +350/−205 product and +200/−105 test lines.

## Before landing each PR

Update help links, the English and Spanish `content-and-images.md` guides, `docs/developers/design-system.md` and A1655 in `docs/backlog.md` for what ships. Run the guide-content, guide-links, native-field and size checks. Use finish-branch with two Claude run-it reads and current-head CI. Compare applicable frames at 1440 and 390 in both themes, post pictures in the PR and obtain Lane P’s review and the owner’s visual approval.

With PR 2 open, ask through the watcher for a physical iPhone and Android camera check. Record each file type and upload outcome. If a device sends a refused format, test server conversion for that format and repeat the device check before landing.
