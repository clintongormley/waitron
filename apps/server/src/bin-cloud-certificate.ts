import { runCloudCertificate } from "./cloud-remote.js";

process.exitCode = await runCloudCertificate(process.argv.slice(2), console.error);
