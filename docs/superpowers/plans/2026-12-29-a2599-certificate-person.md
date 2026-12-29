**Reuse search** — A2599. Searching for `describeCertificate` and `serialNumber` found one reader for setup and Dashboard and A795’s rule protecting representatives.
Extend `makeAuthority` with optional synthetic [citizen](https://www.sede.fnmt.gob.es/documents/10445900/10575386/perfiles_certificados_ac_usuarios.pdf#page=6) and [representative](https://www.sede.fnmt.gob.es/documents/10445900/10575386/perfiles_certificados_ac_representacion.pdf#page=8) fields. Keep bare fixtures unchanged.
First fail `certificate-file.test.ts` on personal details. Test full and partial companies, repeated names and CN or serial alone.
In `setup-certificate.test.ts` name the bare case precisely and prove inspection fills both fields and validation refuses a different taxpayer.
Extend `describeCertificate` only when both O and organizationIdentifier are absent. Keep `first` for companies and reuse `normaliseTaxId`.
Require one nonblank SN and GN each and one IDCES- subject serial with a NIF together. Use intact SN then GN ([AEAT](https://sede.agenciatributaria.gob.es/Sede/ayuda/consultas-informaticas/presentacion-declaraciones-ayuda-tecnica/mensajes-especificos-error.html) “primer apellido, segundo apellido, nombre”).
Pending watcher and lane L, setup lets you edit the name but now locks this ID until you change certificates. No new screen.
Setup, replacement and diagnosis now refuse a different personal ID locally. Newly recorded certificates store the taxpayer’s name and ID for the Dashboard card.
Explain the personal taxpayer exception in the reader and a dated A795 pointer. Update all five guides to check the filled name.
Rerun both suites, certificate-install, certificate-diagnosis-child, setup-app-first-fiscal and guide-content. Verify a replacement and a corrected name.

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
