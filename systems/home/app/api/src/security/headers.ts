// En-têtes de sécurité de toutes les réponses. La CSP ne vise que les pages du site : GraphiQL
// (GET /graphql) charge ses scripts depuis un CDN et garde ses propres règles.

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // React et MapLibre posent des styles en attribut.
  "style-src 'self' 'unsafe-inline'",
  // Fond de carte, glyphes et sprites d'OpenFreeMap ; MapLibre décode les tuiles dans des workers blob:.
  "img-src 'self' data: blob: https://tiles.openfreemap.org",
  "connect-src 'self' https://tiles.openfreemap.org",
  "worker-src 'self' blob:",
  "child-src blob:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export const securityHeaders: Record<string, string> = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  // « Autour de moi » demande la position : seulement depuis le site lui-même.
  "permissions-policy": "geolocation=(self), camera=(), microphone=(), payment=(), usb=()",
  "cross-origin-opener-policy": "same-origin",
};

export function headersFor(url: string): Record<string, string> {
  return url.startsWith("/graphql")
    ? securityHeaders
    : { ...securityHeaders, "content-security-policy": CSP };
}
