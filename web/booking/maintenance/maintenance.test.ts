/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { renderHeadersFile, SECURITY_HEADERS, securityHeadersPlugin } from '../security-headers';
import { handleMaintenance, PAGE_TITLE, PAGE_TOKENS, PROBLEM_TITLE, type MaintenanceEnv } from './maintenance';

const tokensCss = readFileSync(new URL('../../shared/src/styles/tokens.css', import.meta.url), 'utf8');
const ORIGIN = 'https://bookings.bergerhouseboats.com.au';
const CONTACT = { MAINTENANCE_CONTACT_PHONE: '(07) 5524 3222', MAINTENANCE_CONTACT_EMAIL: 'info@bergerhouseboats.com.au' };
const ON: MaintenanceEnv = { MAINTENANCE_MODE: 'true', ...CONTACT };

async function run(env: MaintenanceEnv, path = '/', init?: RequestInit) {
  const passed = new Response('app', { status: 200 });
  const next = vi.fn(async () => passed);
  const response = await handleMaintenance(new Request(ORIGIN + path, init), env, next);
  return { response, next, passed };
}

async function page(env: MaintenanceEnv) {
  const { response } = await run(env);
  return response.text();
}

function expectMaintenanceHeaders(response: Response) {
  expect(response.status).toBe(503);
  expect(response.headers.get('Retry-After')).toBe('3600');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) expect(response.headers.get(name)).toBe(value);
  expect(response.headers.get('Content-Security-Policy')).toContain(
    'frame-ancestors https://bergerhouseboats.com.au https://www.bergerhouseboats.com.au',
  );
}

describe('maintenance mode off', () => {
  it.each([undefined, '', 'false', '1', 'yes', 'on', ' tru e '])('passes every request through for %j', async (flag) => {
    for (const path of ['/', '/pay/', '/assets/index.js', '/api/boats']) {
      const { response, next, passed } = await run({ ...CONTACT, MAINTENANCE_MODE: flag }, path);
      expect(next).toHaveBeenCalledOnce();
      expect(response).toBe(passed);
    }
  });
});

describe('maintenance mode on', () => {
  it.each(['true', ' TRUE ', 'True'])('turns on for %j', async (flag) => {
    const { response, next } = await run({ ...CONTACT, MAINTENANCE_MODE: flag });
    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(503);
  });

  it.each(['/', '/pay/', '/pay/?ref=SMITH-270115&t=abc', '/assets/index-abc123.js', '/favicon.svg'])(
    'answers %s with the maintenance page',
    async (path) => {
      const { response, next } = await run(ON, path);
      expect(next).not.toHaveBeenCalled();
      expectMaintenanceHeaders(response);
      expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
      const html = await response.text();
      expect(html).toContain(`<title>${PAGE_TITLE}</title>`);
      expect(html).toContain('Online bookings are temporarily unavailable while we carry out maintenance.');
    },
  );

  it.each(['/api', '/api/boats', '/api/bookings/drafts'])('answers %s with a ProblemDetails 503 and never calls the proxy', async (path) => {
    const { response, next } = await run(ON, path);
    expect(next).not.toHaveBeenCalled();
    expectMaintenanceHeaders(response);
    expect(response.headers.get('Content-Type')).toBe('application/problem+json');
    expect(await response.json()).toEqual({ type: 'about:blank', title: PROBLEM_TITLE, status: 503 });
  });

  it('gives a POST the same 503', async () => {
    const api = await run(ON, '/api/bookings', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
    expectMaintenanceHeaders(api.response);
    expect(api.response.headers.get('Content-Type')).toBe('application/problem+json');
    expect(api.next).not.toHaveBeenCalled();

    const html = await run(ON, '/', { method: 'POST', body: 'x' });
    expectMaintenanceHeaders(html.response);
    expect(html.response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
  });

  it.each(['/', '/api/boats'])('gives a HEAD to %s the headers with no body', async (path) => {
    const { response } = await run(ON, path, { method: 'HEAD' });
    expectMaintenanceHeaders(response);
    expect(response.headers.get('Content-Type')).not.toBeNull();
    expect(response.body).toBeNull();
    expect(await response.text()).toBe('');
  });
});

describe('maintenance page', () => {
  it('shows the full sentence with a tel: link (digits only) and a mailto: link', async () => {
    const html = await page(ON);
    expect(html).toContain(
      'To book, please call <a href="tel:0755243222">(07) 5524 3222</a> or email ' +
        '<a href="mailto:info@bergerhouseboats.com.au">info@bergerhouseboats.com.au</a>. We&#39;ll be back shortly.',
    );
  });

  it('keeps a leading + in the tel: href', async () => {
    const html = await page({ ...ON, MAINTENANCE_CONTACT_PHONE: ' +61 7 5524 3222 ' });
    expect(html).toContain('<a href="tel:+61755243222">+61 7 5524 3222</a>');
  });

  it('HTML-escapes the phone and email wherever they appear', async () => {
    const html = await page({
      MAINTENANCE_MODE: 'true',
      MAINTENANCE_CONTACT_PHONE: '07 <b>5524</b> & "3222"',
      MAINTENANCE_CONTACT_EMAIL: 'a"><script>alert(1)</script>@x.au',
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>');
    expect(html).toContain('<a href="tel:0755243222">07 &lt;b&gt;5524&lt;/b&gt; &amp; &quot;3222&quot;</a>');
    expect(html).toContain(
      '<a href="mailto:a&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;@x.au">a&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;@x.au</a>',
    );
  });

  it.each([undefined, '', '   '])('hides the phone half when the phone is %j', async (phone) => {
    const html = await page({ ...ON, MAINTENANCE_CONTACT_PHONE: phone });
    expect(html).not.toContain('tel:');
    expect(html).toContain(
      'To book, please email <a href="mailto:info@bergerhouseboats.com.au">info@bergerhouseboats.com.au</a>. We&#39;ll be back shortly.',
    );
  });

  it.each([undefined, '', '   '])('hides the email half when the email is %j', async (email) => {
    const html = await page({ ...ON, MAINTENANCE_CONTACT_EMAIL: email });
    expect(html).not.toContain('mailto:');
    expect(html).toContain('To book, please call <a href="tel:0755243222">(07) 5524 3222</a>. We&#39;ll be back shortly.');
  });

  it('asks customers to try again later when both are missing', async () => {
    const html = await page({ MAINTENANCE_MODE: 'true', MAINTENANCE_CONTACT_PHONE: ' ', MAINTENANCE_CONTACT_EMAIL: '' });
    expect(html).not.toContain('To book');
    expect(html).not.toContain('<a ');
    expect(html).toContain('Online bookings are temporarily unavailable while we carry out maintenance.');
    expect(html).toContain('Please try again later.');
  });

  it('is self-contained: no scripts and no external or same-origin requests', async () => {
    const html = await page(ON);
    expect(html).not.toMatch(/<script|<link|<img|<iframe|src=|url\(|@import/i);
  });

  it('copies its token values from shared/styles/tokens.css', () => {
    for (const [name, value] of Object.entries(PAGE_TOKENS)) {
      const match = new RegExp(`${name}:\\s*([^;]+);`).exec(tokensCss);
      expect(match, `${name} in tokens.css`).not.toBeNull();
      expect(value, name).toBe(match![1].trim());
    }
  });
});

describe('security headers', () => {
  it('writes dist/_headers holding exactly the security headers constant', () => {
    const emitted: { type: string; fileName: string; source: string }[] = [];
    securityHeadersPlugin().generateBundle.call({ emitFile: (file) => (emitted.push(file), file.fileName) });

    expect(emitted).toHaveLength(1);
    expect(emitted[0].fileName).toBe('_headers');
    expect(emitted[0].source).toBe(renderHeadersFile());

    const [path, ...lines] = emitted[0].source.trimEnd().split('\n');
    expect(path).toBe('/*');
    const parsed = Object.fromEntries(
      lines.map((line) => {
        const [, name, value] = /^ {2}([^:]+): (.*)$/.exec(line)!;
        return [name, value];
      }),
    );
    expect(parsed).toEqual(SECURITY_HEADERS);
  });
});
