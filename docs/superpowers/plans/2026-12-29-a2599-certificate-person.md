**Reuse search** — A2599. Searching for `describeCertificate` and `serialNumber` found one reader for setup and Dashboard and A795’s rule protecting representatives.
Extend `makeAuthority` with optional synthetic [citizen](https://www.sede.fnmt.gob.es/documents/10445900/10575386/perfiles_certificados_ac_usuarios.pdf#page=6) and [representative](https://www.sede.fnmt.gob.es/documents/10445900/10575386/perfiles_certificados_ac_representacion.pdf#page=8) fields. Keep bare fixtures unchanged.
First fail `certificate-file.test.ts` on personal details. Test full and partial companies, repeated names and CN or serial alone.
**Current design** — Existing certificate and venue forms on main. Review stays as drawn in A2158 (DESIGN.md, 20 December approval).
**Pieces used** — Keep cert-screen.ts, venue-screen.ts and review-screen.ts and their existing fields. Reuse Spain’s taxIdentifier.validate.
Watcher clearance with Lane L, 29 December 07:29. Only when both company fields are absent, read single SN, GN and IDCES- serial fields.
Suggest both in setup for a valid personal ID, including NIE. Keep SN before GN ([AEAT](https://sede.agenciatributaria.gob.es/Sede/ayuda/consultas-informaticas/presentacion-declaraciones-ayuda-tecnica/mensajes-especificos-error.html) “primer apellido, segundo apellido, nombre”).
Suggest the pair only when both fields are empty. Keep both editable. Check edits in the claim, import and replacement in setup-app-first-fiscal and inspection in setup-certificate.
Keep company ID locking. Test that Dashboard reaches the live check, honours 4112 and stores no adviser details. No new refusal.
Update five guides and add a dated A795 pointer. Lane L reads the finished difference.

Land-check:
product: 10-60
tests: 35-150
files:
- packages/fiscal-verifactu/src/certificate-file*.ts
- packages/fiscal-verifactu/src/setup-certificate.test.ts
- packages/fiscal-verifactu/test/certificate-fixtures.ts
- apps/server/src/guide/*/aeat-certificate.md
- docs/superpowers/specs/2026-10-18-a795-aeat-certificate-after-setup-design.md
- docs/superpowers/plans/2026-12-29-a2599-certificate-person.md
- packages/fiscal-verifactu/src/provisioning-secret.ts
- packages/fiscal-verifactu/src/certificate-install.test.ts
- packages/fiscal/src/contribution.ts
- apps/setup/src/api/client.ts
- apps/setup/src/screens/cert-screen.ts
- apps/setup/src/setup-app*.ts
- apps/server/src/setup-certificate.test.ts
