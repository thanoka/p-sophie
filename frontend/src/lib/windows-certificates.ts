import * as tls from "node:tls";

export function trustWindowsCertificates() {
  if (process.platform !== "win32" || !tls.getCACertificates || !tls.setDefaultCACertificates) return;

  // Honor Windows' trusted roots in addition to the roots already configured for Node.
  const certificates = new Set([...tls.getCACertificates("default"), ...tls.getCACertificates("system")]);
  tls.setDefaultCACertificates([...certificates]);
}
