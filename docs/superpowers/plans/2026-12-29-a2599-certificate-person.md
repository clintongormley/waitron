**Reuse search** — A2599. Searching for `describeCertificate` and `serialNumber` found A795’s company privacy rule and one reader for setup and Dashboard. Extend it with `first` and `normaliseTaxId`. Lane L reads before build.
Test first in `certificate-file.test.ts`. Extend `makeAuthority` with synthetic [citizen](https://www.sede.fnmt.gob.es/documents/10445900/10575386/perfiles_certificados_ac_usuarios.pdf#page=6) and [representative](https://www.sede.fnmt.gob.es/documents/10445900/10575386/perfiles_certificados_ac_representacion.pdf#page=8) subjects. Prove personal defaults, company precedence even with either company field missing, and no disclosure from CN or serial alone.
Only without O and organizationIdentifier, use complete SN then GN ([AEAT](https://sede.agenciatributaria.gob.es/Sede/ayuda/consultas-informaticas/presentacion-declaraciones-ayuda-tecnica/mensajes-especificos-error.html) “primer apellido, segundo apellido, nombre”) and the NIF from subject IDCES- serialNumber together. Rerun reader, setup-certificate, certificate-install, certificate-diagnosis-child and setup-app-first-fiscal tests. Keep name edits, ID correction by replacing the certificate and mismatch checks. No screen change.
Land-check:
product: 10-60
tests: 35-150
files:
- packages/fiscal-verifactu/src/certificate-file*.ts
- packages/fiscal-verifactu/test/certificate-fixtures.ts
- docs/superpowers/plans/2026-12-29-a2599-certificate-person.md