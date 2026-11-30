// Maintenance mode for the booking app (§11.3). Kept outside functions/ so Pages never routes it and it can be tested in
// Node; functions/_middleware.ts only calls handleMaintenance. While MAINTENANCE_MODE is on, every request to the booking
// project gets a 503: /api/* as ProblemDetails (the API proxy is never called), everything else as the maintenance page.

import { SECURITY_HEADERS } from '../security-headers';

export interface MaintenanceEnv {
  MAINTENANCE_MODE?: string;
  MAINTENANCE_CONTACT_PHONE?: string;
  MAINTENANCE_CONTACT_EMAIL?: string;
}

export const RETRY_AFTER_SECONDS = '3600';
export const PAGE_TITLE = 'Online bookings unavailable';
export const PROBLEM_TITLE = 'Online bookings are temporarily unavailable for maintenance.';

/** Values copied from shared/src/styles/tokens.css (the Functions bundler can't import CSS); a test keeps them equal. */
export const PAGE_TOKENS = {
  '--font-sans': "'Noto Sans', 'Segoe UI', system-ui, -apple-system, Roboto, 'Helvetica Neue', Arial, sans-serif",
  '--c-brand': '#284863',
  '--c-brand-hover': '#1e3a52',
  '--c-accent': '#d9a92b',
  '--c-bg': '#f5f6f8',
  '--c-surface': '#ffffff',
  '--c-border': '#d8dde3',
  '--c-text': '#1b2230',
  '--c-text-muted': '#5f6b7a',
  '--c-focus': '#2f6fb0',
  '--radius-lg': '10px',
  '--shadow-card': '0 1px 2px rgba(16, 24, 40, 0.06), 0 1px 3px rgba(16, 24, 40, 0.08)',
} as const;

/** On only when the value, trimmed, is `true` in any letter case. */
export function isMaintenanceOn(flag: string | undefined): boolean {
  return (flag ?? '').trim().toLowerCase() === 'true';
}

/** Passes the request on when maintenance mode is off; otherwise answers it with the maintenance 503. */
export async function handleMaintenance(
  request: Request,
  env: MaintenanceEnv,
  next: () => Promise<Response>,
): Promise<Response> {
  if (!isMaintenanceOn(env.MAINTENANCE_MODE)) return next();
  return maintenanceResponse(request, env);
}

export function maintenanceResponse(request: Request, env: MaintenanceEnv): Response {
  const { pathname } = new URL(request.url);
  const isApi = pathname === '/api' || pathname.startsWith('/api/');
  const headers = new Headers(SECURITY_HEADERS);
  headers.set('Retry-After', RETRY_AFTER_SECONDS);
  headers.set('Cache-Control', 'no-store');

  let body: string;
  if (isApi) {
    headers.set('Content-Type', 'application/problem+json');
    body = JSON.stringify({ type: 'about:blank', title: PROBLEM_TITLE, status: 503 });
  } else {
    headers.set('Content-Type', 'text/html; charset=utf-8');
    body = renderMaintenancePage(env.MAINTENANCE_CONTACT_PHONE, env.MAINTENANCE_CONTACT_EMAIL);
  }
  return new Response(request.method === 'HEAD' ? null : body, { status: 503, headers });
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** `tel:` href keeping only the digits and a leading `+`. */
export function telHref(phone: string): string {
  const trimmed = phone.trim();
  return `tel:${trimmed.startsWith('+') ? '+' : ''}${trimmed.replace(/\D/g, '')}`;
}

function present(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function contactSentence(phoneValue: string | undefined, emailValue: string | undefined): string {
  const phone = present(phoneValue);
  const email = present(emailValue);
  const phoneLink = phone && `<a href="${escapeHtml(telHref(phone))}">${escapeHtml(phone)}</a>`;
  const emailLink = email && `<a href="${escapeHtml(`mailto:${email}`)}">${escapeHtml(email)}</a>`;
  if (phoneLink && emailLink) return `To book, please call ${phoneLink} or email ${emailLink}. We&#39;ll be back shortly.`;
  if (phoneLink) return `To book, please call ${phoneLink}. We&#39;ll be back shortly.`;
  if (emailLink) return `To book, please email ${emailLink}. We&#39;ll be back shortly.`;
  return 'Please try again later.';
}

export function renderMaintenancePage(phone: string | undefined, email: string | undefined): string {
  const tokens = Object.entries(PAGE_TOKENS)
    .map(([name, value]) => `${name}: ${value};`)
    .join(' ');
  return `<!doctype html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${PAGE_TITLE}</title>
<style>
:root { ${tokens} }
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; }
body { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px 16px; background: var(--c-bg); color: var(--c-text); font-family: var(--font-sans); font-size: 16px; line-height: 1.55; }
main { width: 100%; max-width: 520px; padding: 32px 24px; background: var(--c-surface); border: 1px solid var(--c-border); border-top: 4px solid var(--c-brand); border-radius: var(--radius-lg); box-shadow: var(--shadow-card); text-align: center; }
h1 { margin: 0 0 12px; color: var(--c-brand); font-size: 1.375rem; line-height: 1.3; }
p { margin: 0 0 8px; }
p.muted { color: var(--c-text-muted); }
a { color: var(--c-brand); font-weight: 600; text-decoration: underline; text-decoration-color: var(--c-accent); text-underline-offset: 3px; overflow-wrap: anywhere; }
a:hover { color: var(--c-brand-hover); }
a:focus-visible { outline: 2px solid var(--c-focus); outline-offset: 2px; border-radius: 2px; }
</style>
</head>
<body>
<main>
<h1>${PAGE_TITLE}</h1>
<p>Online bookings are temporarily unavailable while we carry out maintenance.</p>
<p class="muted">${contactSentence(phone, email)}</p>
</main>
</body>
</html>
`;
}
