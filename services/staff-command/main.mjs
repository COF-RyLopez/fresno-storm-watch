// What Cloudflare runs: the Worker plus the storm replay's files, which wrangler.toml packs in as text or plain bytes.
import { handle } from './worker.mjs';
import page from './replay/page.html';
import style from './replay/page.css';
import script from './replay/page.js';
import model from './replay/model.js';
import storm from './replay/replay.json';
import rain from './replay/rain.bin.gz';
import forecast from './replay/forecast.bin.gz';

const js = 'text/javascript; charset=utf-8';
const replay = {
  '/staff/replay.html': [page, 'text/html; charset=utf-8'],
  '/staff/replay.css': [style, 'text/css; charset=utf-8'],
  '/staff/replay.js': [script, js],
  '/staff/replay-model.js': [model, js],
  '/staff/replay.json': [storm, 'application/json'],
  // Still compressed; the page unpacks them itself.
  '/staff/replay-rain.bin': [rain, 'application/octet-stream'],
  '/staff/replay-forecast.bin': [forecast, 'application/octet-stream'],
};

export default { fetch: (request, env, ctx) => handle(request, ctx, fetch, env, replay) };
