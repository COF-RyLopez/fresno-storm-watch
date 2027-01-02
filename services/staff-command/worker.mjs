// Staff copy of Command. Cloudflare Access signs people in; this Worker refuses anything Access did not check.
// It passes the public site through, so staff always see the current Command, and adds a Staff panel that the
// public site never receives. See docs/staff-command.md.
import { roleOf, seeRecord, seeSamples } from './access.mjs';
import { samples } from './samples.mjs';
import { formsPage, formsScript, formsStyle } from './forms.mjs';
import { Refused, addEntry, readRecord } from './record.mjs';
import { bootScript, panelScript, panelStyle } from './panel.mjs';

const SITE = 'https://cof-rylopez.github.io/fresno-storm-watch';
const COMMAND = '/command/index.html';
// Only these reach the public site. The sign-in cookie and token must never leave this Worker.
const FORWARD = ['accept', 'range', 'if-none-match', 'if-modified-since'];

const guard = headers => {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Robots-Tag', 'noindex');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  return headers;
};
const reply = (body, type, status = 200) =>
  new Response(body, { status, headers: guard(new Headers({ 'Content-Type': type, 'Cache-Control': 'private, no-store' })) });

const json = (value, status) => reply(JSON.stringify(value), 'application/json', status);

async function record(request, ctx, db, origin, role, as) {
  const email = (await ctx.access.getIdentity())?.email?.toLowerCase();
  if (!email) return json({ error: 'Sign-in required.' }, 403);
  if (!db) return json({ on: false });
  if (request.method !== 'POST') return json({ on: true, ...seeRecord(await readRecord(db, email), role) });
  // Only this site's own page may write, never a form or script on another site.
  if (request.headers.get('origin') !== origin || request.headers.get('content-type') !== 'application/json') return json({ error: 'Not allowed.' }, 403);
  const text = await request.text();
  if (text.length > 30000) return json({ error: 'That is too long.' }, 413);
  try {
    return json({ id: await addEntry(db, email, JSON.parse(text), Date.now(), as) }, 201);
  } catch (error) {
    if (error instanceof Refused) return json({ error: error.message }, 400);
    if (error instanceof SyntaxError) return json({ error: 'Not readable.' }, 400);
    throw error;
  }
}

export async function handle(request, ctx, fetcher = fetch, env = {}, replay = {}) {
  // First, for every address: no Access check means no page, even if Access is switched off by mistake.
  if (!ctx.access) return reply('Sign-in required.', 'text/plain; charset=utf-8', 403);
  const { pathname, search, searchParams, origin } = new URL(request.url);
  // Demo only: the browser says which role to show. An unknown role gets nothing.
  const as = searchParams.get('as') ?? 'director', role = roleOf(as);
  if (pathname.startsWith('/staff/') && pathname.endsWith('.json') && !role) return json({ error: 'Unknown role.' }, 400);
  if (pathname === '/staff/record.json' && ['GET', 'POST'].includes(request.method)) return record(request, ctx, env.RECORD, origin, role, as);
  if (!['GET', 'HEAD'].includes(request.method)) return reply('Not allowed.', 'text/plain; charset=utf-8', 405);

  if (pathname === '/' || pathname === '/index.html' || pathname === '/command/') {
    return new Response(null, { status: 302, headers: guard(new Headers({ Location: origin + COMMAND, 'Cache-Control': 'private, no-store' })) });
  }
  if (pathname.startsWith('/staff/')) {
    if (pathname === '/staff/boot.js') return reply(bootScript, 'text/javascript; charset=utf-8');
    if (pathname === '/staff/panel.js') return reply(panelScript, 'text/javascript; charset=utf-8');
    if (pathname === '/staff/panel.css') return reply(panelStyle, 'text/css; charset=utf-8');
    if (pathname === '/staff/forms.html') return reply(formsPage, 'text/html; charset=utf-8');
    if (pathname === '/staff/forms.js') return reply(formsScript, 'text/javascript; charset=utf-8');
    if (pathname === '/staff/forms.css') return reply(formsStyle, 'text/css; charset=utf-8');
    if (pathname === '/staff/data.json') {
      const who = await ctx.access.getIdentity();
      if (!who?.email) return reply('Sign-in required.', 'text/plain; charset=utf-8', 403);
      return reply(JSON.stringify({ email: who.email, ...seeSamples(samples, role) }), 'application/json');
    }
    // The March 2023 storm replay. The public site never receives it.
    if (Object.hasOwn(replay, pathname)) return reply(...replay[pathname]);
    return reply('Not found.', 'text/plain; charset=utf-8', 404);
  }

  const page = pathname.endsWith('.html') || pathname.endsWith('/');
  // The river and lake map files are read in pieces, and the reader gives up if the version tag changes between pieces. The public
  // site's servers tag the same file differently, so these go without tags. Their address already changes with their data.
  const pieces = pathname.endsWith('.pmtiles');
  const headers = new Headers();
  for (const name of FORWARD) {
    const value = request.headers.get(name);
    // Pages are changed on their way through, so their public version tag does not describe them.
    if (value && !(page && name !== 'accept') && !(pieces && name.startsWith('if-'))) headers.set(name, value);
  }
  // GitHub Pages can answer a range with a slice of the compressed file, which no map reader can open. Ask for the plain bytes.
  if (headers.has('range')) headers.set('accept-encoding', 'identity');
  const answer = await fetcher(SITE + pathname + search, { method: page ? 'GET' : request.method, headers, redirect: 'manual' });
  const out = guard(new Headers(answer.headers));
  out.delete('Set-Cookie');
  out.delete('Access-Control-Allow-Origin');
  if (pieces) for (const name of ['ETag', 'Last-Modified']) out.delete(name);
  if (!page || answer.status !== 200) return new Response(answer.body, { status: answer.status, headers: out });

  const html = await answer.text();
  for (const name of ['ETag', 'Last-Modified', 'Content-Length', 'Content-Encoding', 'Expires', 'Accept-Ranges']) out.delete(name);
  out.set('Cache-Control', 'private, no-store');
  // boot.js must run before the page's own scripts: it lets the page's file requests carry the sign-in.
  const ready = html.replace(/<head[^>]*>/i, '$&<script src="/staff/boot.js"></script>');
  return new Response(pathname === COMMAND ? ready.replace('</body>', '<script type="module" src="/staff/panel.js"></script></body>') : ready,
    { status: 200, headers: out });
}
