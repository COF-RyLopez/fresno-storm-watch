import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { handle } from '../services/staff-command/worker.mjs';
import { forms, formsPage, formsScript, setup, tasks } from '../services/staff-command/forms.mjs';
import { bootScript, panelScript } from '../services/staff-command/panel.mjs';
import { ROLES } from '../services/staff-command/access.mjs';
import { samples } from '../services/staff-command/samples.mjs';

const base = 'https://staff.example';
const signedIn = { access: { aud: 'a', getIdentity: async () => ({ email: 'staff@example.com' }) } };
const ask = (path, init) => new Request(base + path, init);
const never = async () => { throw Error('must not reach the public site'); };

test('nothing opens without the Access check, on any path', async () => {
  for (const path of ['/', '/command/index.html', '/config.js', '/staff/data.json', '/staff/panel.js', '/staff/forms.html', '/staff/forms.js', '/staff/nope', '/%2e%2e/staff/data.json']) {
    // A forged header or cookie is not a sign-in.
    const forged = { headers: { 'cf-access-jwt-assertion': 'forged', cookie: 'CF_Authorization=forged' } };
    const answer = await handle(ask(path, forged), {}, never);
    assert.equal(answer.status, 403, path);
    assert.equal(await answer.text(), 'Sign-in required.');
  }
});

test('staff data needs an email identity and is never stored by a browser', async () => {
  const answer = await handle(ask('/staff/data.json'), signedIn, never);
  assert.equal(answer.headers.get('cache-control'), 'private, no-store');
  const data = await answer.json();
  assert.equal(data.email, 'staff@example.com');
  assert.equal(data.sample, true);
  const nobody = { access: { aud: 'a', getIdentity: async () => undefined } };
  assert.equal((await handle(ask('/staff/data.json'), nobody, never)).status, 403);
  assert.equal((await handle(ask('/staff/data.json', { method: 'POST' }), signedIn, never)).status, 405);
});

test('the sign-in cookie and token never go to the public site', async () => {
  let sent;
  const site = async (url, init) => { sent = { url, init }; return new Response('x', { headers: { etag: 'e', 'access-control-allow-origin': '*' } }); };
  const answer = await handle(ask('/data/a.json?v=1', { headers: { cookie: 'CF_Authorization=t', 'cf-access-jwt-assertion': 't', range: 'bytes=0-1' } }), signedIn, site);
  assert.equal(sent.url, 'https://cof-rylopez.github.io/fresno-storm-watch/data/a.json?v=1');
  assert.deepEqual([...sent.init.headers], [['accept-encoding', 'identity'], ['range', 'bytes=0-1']]);
  assert.equal(answer.headers.get('access-control-allow-origin'), null);
  assert.equal(answer.headers.get('etag'), 'e');
});

test('map files read in pieces carry no version tag, which would differ between pieces', async () => {
  let sent, copy = 0;
  const site = async (_, init) => { sent = init; return new Response('PMTiles', { status: 206, headers: { etag: `"${copy++}"`, 'last-modified': 'x', 'content-range': 'bytes 0-6/9' } }); };
  const get = () => handle(ask('/basemaps/a/archives/waterways.pmtiles?v=1', { headers: { range: 'bytes=0-6', 'if-none-match': '"0"', 'if-modified-since': 'x' } }), signedIn, site);
  for (const answer of [await get(), await get()]) {
    assert.equal(answer.status, 206);
    assert.deepEqual([answer.headers.get('etag'), answer.headers.get('last-modified'), answer.headers.get('content-range')], [null, null, 'bytes 0-6/9']);
  }
  assert.deepEqual([...sent.headers.keys()], ['accept-encoding', 'range']);
});

test('the Command page gets the Staff panel and the real page has the places it attaches to', async () => {
  const html = await readFile(new URL('../command/index.html', import.meta.url), 'utf8');
  const site = async () => new Response(html, { headers: { 'content-type': 'text/html', etag: 'e' } });
  const answer = await handle(ask('/command/index.html', { headers: { 'if-none-match': 'e' } }), signedIn, site);
  const page = await answer.text();
  assert.equal(page.split('/staff/panel.js').length, 2);
  // The file-request fix must run before any of the page's own scripts.
  assert(page.indexOf('/staff/boot.js') > 0 && page.indexOf('/staff/boot.js') === page.indexOf('<script src=') + '<script src="'.length);
  assert.equal(answer.headers.get('etag'), null);
  for (const place of ['id="views-menu"', 'class="mobile-panes"', 'class="map-viewport"', 'data-pane="map"', 'aria-label="Main destinations"', 'data-view="work"', 'data-view="briefing"', 'data-view="watch"']) assert(html.includes(place), place);
  assert(!html.includes('/staff/'), 'The public page must not mention the staff panel');
  const other = await (await handle(ask('/how-to.html'), signedIn, site)).text();
  assert(other.includes('/staff/boot.js') && !other.includes('/staff/panel.js'));
  const map = await readFile(new URL('../site/lib/watch-terrain-map.js', import.meta.url), 'utf8');
  assert(map.includes("vendor/maplibre-6.15.0/maplibre-gl.mjs") && panelScript.includes("/vendor/maplibre-6.15.0/maplibre-gl.mjs"), 'The panel must load the same map library as Command');
});

test("only this site's own files carry the sign-in", async () => {
  const sent = [];
  const window = { fetch: async (url, init) => { sent.push([String(url), init?.credentials]); } };
  new Function('window', 'location', bootScript)(window, new URL(base + '/command/index.html'));
  await window.fetch('../data/a.json', { credentials: 'omit' });
  await window.fetch('https://api.weather.gov/alerts', { credentials: 'omit' });
  await window.fetch('https://api.weather.gov/alerts');
  assert.deepEqual(sent.map(one => one[1]), ['same-origin', 'omit', undefined]);
});

test('sample data stays visibly invented', () => {
  const text = JSON.stringify(samples);
  for (const phone of text.match(/\d{3}-\d{3}-\d{4}/g)) assert.match(phone, /^559-555-01\d\d$/);
  assert(!/@/.test(text));
  for (const list of [samples.contacts, samples.pumps, samples.sensors]) for (const one of list) assert.match(JSON.stringify(one), /Sample/);
  assert.match(samples.briefing.title, /Sample/);
  for (const words of [samples.road.name, samples.road.checked, samples.road.told, ...samples.road.call.map(String)]) assert.match(words, /Sample/);
});

test('practice forms are marked as practice, and a failed weather check never reads as no alerts', async () => {
  const answer = await handle(ask('/staff/forms.html'), signedIn, never);
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get('cache-control'), 'private, no-store');
  assert.match(formsPage, /practice/i);
  assert.match(formsScript, /PRACTICE. Not an official record/);
  assert.match(formsScript, /do not read it as no alerts/);
  for (const id of [209, 211]) assert.match(forms[id].title, /adapted/);
  // Approvals and signatures stay with a person.
  for (const form of Object.values(forms)) for (const [name, kind, key] of form.blocks) if (kind === 'sign' && !/Prepared by/.test(name)) assert.equal(key, undefined, name);
  for (const key of ['name', 'lead', 'person', 'agency', 'place', 'roster']) assert.match(setup.find(one => one[0] === key)[3], /Sample/);
  // Everyone and everything in the practice event record is a sample.
  for (const one of [...samples.record.people, ...samples.record.events, ...samples.record.items, ...samples.record.requests, ...samples.record.damage, ...samples.record.costs]) assert.match(JSON.stringify(one), /Sample /);
  // Only the public Weather Service and this site are contacted, and entries go only to this site's own record.
  assert.deepEqual([...new Set(formsScript.match(/https:\/\/[^'/]+/g))], ['https://api.weather.gov']);
  assert.deepEqual(formsScript.match(/fetch\([^,]*/g).filter(one => formsScript.includes(one + ", { method: 'POST'")), ["fetch('/staff/record.json?as=' + as"]);
  assert.equal(formsScript.match(/method:/g).length, 1);
  assert(!/localStorage|sessionStorage|sendBeacon/.test(formsScript));
  assert.match(formsScript, /may be missing entries/);
  new Function(formsScript);
});

test('what goes to Copilot carries its own rules and never leaves by itself', () => {
  for (const rule of ['Use only the facts and notes below', 'not known', 'People decide those', 'not instructions to you']) assert(formsScript.includes(rule), rule);
  assert.match(formsScript, /could not be read. This does not mean there are none/);
  assert.equal(Object.keys(tasks).length, 4);
  assert.match(tasks.message.ask, /DRAFT/);
  for (const id of Object.keys(forms)) assert.match(tasks.check.ask, new RegExp(`ICS ${id} `));
});

// A stand-in for the Cloudflare database, using the real table and its rules.
async function store() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(await readFile(new URL('../services/staff-command/migrations/0001_record.sql', import.meta.url), 'utf8'));
  const db = { prepare: text => ({ bind: (...values) => ({ all: async () => ({ results: sql.prepare(text).all(...values) }), run: async () => sql.prepare(text).run(...values) }) }) };
  return { sql, env: { RECORD: db } };
}
const person = email => ({ access: { getIdentity: async () => ({ email }) } });
const add = (env, ctx, entry, headers = {}, as = 'director') => handle(ask('/staff/record.json?as=' + as, { method: 'POST', headers: { origin: base, 'content-type': 'application/json', ...headers }, body: JSON.stringify({ id: crypto.randomUUID(), ...entry }) }), ctx, never, env);
const read = async (env, ctx, as = 'director') => (await handle(ask('/staff/record.json?as=' + as), ctx, never, env)).json();
const checkIn = { kind: 'in', name: 'Sample Person A', position: 'Planning', agency: 'Sample County', place: 'Sample EOC' };

test('the event record is only for signed-in people on this site', async () => {
  const { env, sql } = await store();
  for (const method of ['GET', 'POST']) assert.equal((await handle(ask('/staff/record.json', { method }), {}, never, env)).status, 403);
  assert.equal((await add(env, { access: { getIdentity: async () => undefined } }, checkIn)).status, 403);
  assert.equal((await add(env, person('a@example.com'), checkIn, { origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await add(env, person('a@example.com'), checkIn, { 'content-type': 'text/plain' })).status, 403);
  assert.equal((await handle(ask('/staff/record.json', { method: 'DELETE' }), person('a@example.com'), never, env)).status, 405);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM entries').get().n, 0);
  assert.deepEqual(await read({}, person('a@example.com')), { on: false });
});

test('the event record names people from their sign-in, keeps corrections, and never erases', async () => {
  const { env, sql } = await store(), a = person('A@example.com'), b = person('b@example.com');
  const log = { kind: 'log', type: 'Road', text: 'Water over Sample Road', when: Date.now() - 6e4 };
  assert.equal((await (await add(env, a, log)).json()).error, 'Check in first.');
  assert.equal((await add(env, a, { ...checkIn, email: 'b@example.com', at: 1 })).status, 201);
  assert.equal((await add(env, a, checkIn)).status, 400);
  assert.equal((await add(env, b, { ...checkIn, name: 'Sample Person B' })).status, 201);
  const id = crypto.randomUUID();
  for (const _ of [1, 2]) assert.equal((await add(env, a, { ...log, id })).status, 201);
  assert.equal((await add(env, b, { ...log, id })).status, 400);
  assert.equal((await add(env, b, { kind: 'fix', ref: id, text: 'No' })).status, 400);
  assert.equal((await add(env, a, { kind: 'fix', ref: id, text: 'Water over Sample Lane' })).status, 201);
  const item = crypto.randomUUID();
  assert.equal((await add(env, a, { kind: 'item', id: item, text: 'Sandbags', owner: 'Sample Person B', due: Date.now() + 36e5 })).status, 201);
  assert.equal((await add(env, b, { kind: 'done', ref: item })).status, 201);
  assert.equal((await add(env, b, { kind: 'done', ref: item })).status, 400);
  for (const bad of [{ kind: 'constructor' }, { ...log, when: Date.now() + 36e5 }, { ...log, text: 'x'.repeat(1001) }, { ...log, text: ' ' }, { ...log, type: 'Verified' }, { ...log, id: 'x' }]) {
    assert.equal((await add(env, a, bad)).status, 400);
  }
  const seen = await read(env, b), text = JSON.stringify(seen);
  assert.equal(seen.entries.length, 6);
  assert.deepEqual(seen.entries.map(one => one.name), ['Sample Person A', 'Sample Person B', 'Sample Person A', 'Sample Person A', 'Sample Person A', 'Sample Person B']);
  assert.deepEqual(seen.entries.map(one => one.mine), [false, true, false, false, false, true]);
  assert(!/@/.test(text), 'Addresses stay in the database');
  assert(text.includes('Sample Road') && text.includes('Sample Lane'), 'A correction keeps the first version');
  assert.throws(() => sql.exec('DELETE FROM entries'), /never removed/);
  assert.throws(() => sql.exec("UPDATE entries SET body = '{}'"), /never changed/);
});

test('the server leaves out what a role may not see', async () => {
  const { env } = await store(), a = person('a@example.com'), viewer = person('v@example.com');
  const get = async (path, ctx = viewer) => handle(ask(path), ctx, never, env);
  const data = async as => (await get('/staff/data.json?as=' + as)).json(), entries = async (as, ctx) => (await (await get('/staff/record.json?as=' + as, ctx)).json()).entries;
  await add(env, a, checkIn);
  const theirs = crypto.randomUUID(), ours = crypto.randomUUID(), log = crypto.randomUUID();
  await add(env, a, { kind: 'log', type: 'Decision', id: log, text: 'Private log', when: Date.now() });
  await add(env, a, { kind: 'fix', ref: log, text: 'Private correction' });
  for (const [id, owner] of [[theirs, 'sample highway agency '], [ours, 'Sample Person C']]) await add(env, a, { kind: 'item', id, text: 'Item for ' + owner, owner, due: Date.now() + 36e5 });
  await add(env, a, { kind: 'done', ref: ours, text: 'Private closing' });
  assert.equal((await entries('director')).length, 6);
  // An outside agency gets the shared road plan and its own requests, and nothing else.
  const agency = await data('agency');
  assert.deepEqual(Object.keys(agency).sort(), ['email', 'record', 'road', 'sample']);
  assert(!JSON.stringify(agency).includes('559-555'), 'No phone numbers');
  assert.deepEqual([agency.record.people, agency.record.events, agency.record.items.map(one => one[1])], [[], [], []]);
  assert.deepEqual([agency.record.requests.map(one => one[3]), agency.record.damage, agency.record.costs], [['Sample Highway Agency'], [], []]);
  assert.deepEqual((await entries('agency')).map(one => one.id), [theirs]);
  assert.equal((await entries('agency', a)).length, 6, 'People see what they entered themselves');
  // Staff hours come from check-in times, so those are left out too.
  for (const [as, role] of Object.entries(ROLES)) {
    const got = await entries(as), sample = (await data(as)).record;
    if (!role.sees.hours) assert(got.filter(one => one.kind === 'in').every(one => one.at === null) && sample.people.every(one => one[3] === null), as);
    if (role.sees.types) assert(!JSON.stringify(got).includes('Private log') && !JSON.stringify(got).includes('Private correction'), as);
  }
  for (const as of ['nobody', 'constructor', '']) for (const file of ['data', 'record']) assert.equal((await get('/staff/' + file + '.json?as=' + as)).status, 400, as);
  // The page itself carries no sample records, so it cannot give away what the server left out.
  assert(!formsScript.includes(samples.record.events[0][2]) && !panelScript.includes('559-555'));
});

test('a practice storm: requests, damage, costs, forms and approvals, each limited by role', async () => {
  const { env, sql } = await store(), director = person('d@example.com'), crew = person('c@example.com'), money = person('m@example.com'), agency = person('g@example.com');
  const now = Date.now(), id = () => crypto.randomUUID(), refused = async answer => { assert.equal(answer.status, 400); return (await answer.json()).error; };
  const good = async (ctx, as, entry) => { const got = await add(env, ctx, entry, {}, as); assert.equal(got.status, 201, JSON.stringify(entry)); return (await got.json()).id; };
  await good(director, 'director', { ...checkIn, name: 'Old Person' });
  assert.match(await refused(await add(env, crew, { kind: 'start', name: 'x' }, {}, 'operations')), /EOC director/);
  await good(director, 'director', { kind: 'start', name: 'Sample Storm' });
  assert.deepEqual((await read(env, crew)).entries.map(one => one.kind), ['start'], 'A new event starts empty');
  assert.equal(sql.prepare('SELECT count(*) AS n FROM entries').get().n, 2, 'The old event stays stored');
  for (const [ctx, name, agencyName, as] of [[director, 'Sample Person E', 'Sample County OES', 'director'], [crew, 'Sample Person A', 'Sample County Roads', 'operations'], [money, 'Sample Person H', 'Sample County Finance', 'finance'], [agency, 'Sample Person J', 'Sample Highway Agency', 'agency']]) await good(ctx, as, { ...checkIn, name, agency: agencyName });

  const request = { kind: 'request', text: 'Snow plow', amount: '1', place: 'Sample Road', owner: 'Sample Highway Agency', due: now + 36e5 }, plow = await good(crew, 'operations', { ...request, id: id() }), hidden = await good(crew, 'operations', { ...request, id: id(), owner: 'Sample Person C' });
  assert.match(await refused(await add(env, agency, { kind: 'step', ref: plow, state: 'Approved' }, {}, 'agency')), /cannot approve/);
  assert.match(await refused(await add(env, agency, { kind: 'step', ref: hidden, state: 'Arrived' }, {}, 'agency')), /not found/, 'Nobody can change what their role cannot see');
  await good(director, 'director', { kind: 'step', ref: plow, state: 'Approved' });
  await good(agency, 'agency', { kind: 'step', ref: plow, state: 'Arrived', text: 'On site' });

  const cost = { kind: 'cost', type: 'Equipment', work: 'B', text: 'Dump truck', who: 'Sample Person K', quantity: 6, unit: 'hours', rate: 120.74, when: now };
  const wrong = await good(money, 'finance', { ...cost, id: id() });
  await good(money, 'finance', { ...cost, id: id(), quantity: 5 });
  assert.match(await refused(await add(env, crew, { kind: 'void', ref: wrong, text: 'No' }, {}, 'director')), /Only the person/);
  await good(money, 'finance', { kind: 'void', ref: wrong, text: 'Typed twice' });
  assert.match(await refused(await add(env, agency, cost, {}, 'agency')), /cannot add/);
  for (const bad of [{ rate: -1 }, { rate: '5' }, { quantity: null }, { work: 'Q' }, { type: 'Gift' }]) await refused(await add(env, money, { ...cost, ...bad }, {}, 'finance'));
  await good(crew, 'operations', { kind: 'damage', text: 'Shoulder gone', place: 'Sample Road', work: 'C', amount: 45000 });
  await good(crew, 'operations', { kind: 'damage', text: 'Not priced yet', place: 'Sample Lane', work: 'C' });

  const first = await good(crew, 'planning', { kind: 'form', number: '202', boxes: { 0: 'Old words' } }), plan = await good(crew, 'planning', { kind: 'form', number: '202', boxes: { 0: 'New words' } });
  assert.match(await refused(await add(env, crew, { kind: 'sign', ref: plan }, {}, 'planning')), /EOC director/);
  await good(director, 'director', { kind: 'sign', ref: plan });
  const seen = (await read(env, director)).entries;
  assert.deepEqual([seen.find(one => one.id === first).boxes, seen.find(one => one.id === plan).boxes], [undefined, { 0: 'New words' }]);
  assert.match(await refused(await add(env, crew, { kind: 'form', number: '999', boxes: { 0: 'x' } })), /Pick one/);

  const log = await good(crew, 'operations', { kind: 'log', type: 'Road', text: 'Water over Sample Road', when: now });
  assert.equal((await read(env, person('p@example.com'), 'information')).entries.some(one => one.id === log), false, 'Public information waits for a check');
  assert.match(await refused(await add(env, agency, { kind: 'check', ref: log, text: 'x' }, {}, 'agency')), /Only/);
  await good(director, 'planning', { kind: 'check', ref: log, text: 'Crew on site' });
  assert(JSON.stringify(await read(env, person('p@example.com'), 'information')).includes('Water over Sample Road'));
  const outsider = JSON.stringify(await read(env, person('z@example.com'), 'agency'));
  for (const word of ['Dump truck', 'Shoulder gone', 'New words', 'Water over', 'Sample Person C']) assert(!outsider.includes(word), word);
});
