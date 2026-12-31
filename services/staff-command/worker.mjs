// Staff copy of Command. Cloudflare Access signs people in; this Worker refuses anything Access did not check.
// It passes the public site through, so staff always see the current Command, and adds a Staff panel that the
// public site never receives. See docs/staff-command.md.
import { samples } from './samples.mjs';
import { formsPage, formsScript, formsStyle } from './forms.mjs';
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

export async function handle(request, ctx, fetcher = fetch) {
  // First, for every address: no Access check means no page, even if Access is switched off by mistake.
  if (!ctx.access) return reply('Sign-in required.', 'text/plain; charset=utf-8', 403);
  if (!['GET', 'HEAD'].includes(request.method)) return reply('Not allowed.', 'text/plain; charset=utf-8', 405);

  const { pathname, search, origin } = new URL(request.url);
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
      return reply(JSON.stringify({ email: who.email, ...samples }), 'application/json');
    }
    return reply('Not found.', 'text/plain; charset=utf-8', 404);
  }

  const page = pathname.endsWith('.html') || pathname.endsWith('/');
  const headers = new Headers();
  for (const name of FORWARD) {
    const value = request.headers.get(name);
    // Pages are changed on their way through, so their public version tag does not describe them.
    if (value && !(page && name !== 'accept')) headers.set(name, value);
  }
  const answer = await fetcher(SITE + pathname + search, { method: page ? 'GET' : request.method, headers, redirect: 'manual' });
  const out = guard(new Headers(answer.headers));
  out.delete('Set-Cookie');
  out.delete('Access-Control-Allow-Origin');
  if (!page || answer.status !== 200) return new Response(answer.body, { status: answer.status, headers: out });

  const html = await answer.text();
  for (const name of ['ETag', 'Last-Modified', 'Content-Length', 'Content-Encoding', 'Expires', 'Accept-Ranges']) out.delete(name);
  out.set('Cache-Control', 'private, no-store');
  // boot.js must run before the page's own scripts: it lets the page's file requests carry the sign-in.
  const ready = html.replace(/<head[^>]*>/i, '$&<script src="/staff/boot.js"></script>');
  return new Response(pathname === COMMAND ? ready.replace('</body>', '<script type="module" src="/staff/panel.js"></script></body>') : ready,
    { status: 200, headers: out });
}

export default { fetch: (request, env, ctx) => handle(request, ctx) };
