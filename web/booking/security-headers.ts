// The booking app's security headers (§11.1, §11.3): the single source for both the static site's `dist/_headers`
// (written by the Vite build through securityHeadersPlugin) and the maintenance mode responses, which Pages `_headers`
// rules don't reach because they come from a Function. There is no hand-written `_headers` file for the booking app.

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://js.stripe.com https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://bergerhouseboats.com.au https://www.bergerhouseboats.com.au https://*.stripe.com",
  "connect-src 'self' https://api.stripe.com https://checkout.stripe.com https://merchant-ui-api.stripe.com https://challenges.cloudflare.com",
  'frame-src https://js.stripe.com https://checkout.stripe.com https://hooks.stripe.com https://challenges.cloudflare.com',
  "font-src 'self' data:",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  'frame-ancestors https://bergerhouseboats.com.au https://www.bergerhouseboats.com.au',
].join('; ');

export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'payment=(self "https://js.stripe.com" "https://checkout.stripe.com"), camera=(), microphone=(), geolocation=()',
});

/** The Pages `_headers` file applying SECURITY_HEADERS to every path. */
export function renderHeadersFile(): string {
  const lines = Object.entries(SECURITY_HEADERS).map(([name, value]) => `  ${name}: ${value}`);
  return ['/*', ...lines, ''].join('\n');
}

interface EmitAssetContext {
  emitFile(file: { type: 'asset'; fileName: string; source: string }): string;
}

/** Vite plugin that writes `dist/_headers` from SECURITY_HEADERS. Typed structurally so this file needs no Vite types
 *  (it is also bundled into the Pages Function). */
export function securityHeadersPlugin() {
  return {
    name: 'bh-security-headers',
    apply: 'build' as const,
    generateBundle(this: EmitAssetContext) {
      this.emitFile({ type: 'asset', fileName: '_headers', source: renderHeadersFile() });
    },
  };
}
