// Scripts and styles sent only by the staff Worker. Text is set with textContent, never as HTML.

// Command asks for its own files without cookies. On the public site that is harmless; here the sign-in is a cookie, so
// those requests would be sent to the sign-in page and the map would be blank. Only this site's own files are changed.
export const bootScript = `
(() => {
  const plain = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const own = new URL(input instanceof Request ? input.url : input, location.href).origin === location.origin;
    return plain(input, own ? { ...init, credentials: 'same-origin' } : init);
  };
})();
`;

export const panelScript = `
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const button = (text, act, className) => {
  const node = Object.assign(el('button', text, className), { type: 'button' });
  node.addEventListener('click', act);
  return node;
};
document.head.append(Object.assign(el('link'), { rel: 'stylesheet', href: '/staff/panel.css' }));

// Command keeps its map to itself, so note it the next time it is used.
const maps = import('/vendor/maplibre-6.15.0/maplibre-gl.mjs').then(ml => {
  const proto = ml.Map.prototype, kept = {};
  let found;
  const map = new Promise(done => { found = done; });
  for (const name of ['getSource', 'getLayer', 'getZoom', 'resize', 'triggerRepaint']) {
    kept[name] = proto[name];
    proto[name] = function (...args) {
      Object.assign(proto, kept);
      found(this);
      return kept[name].apply(this, args);
    };
  }
  return { ml, map };
});
maps.catch(() => {});

const box = Object.assign(el('dialog', null, 'staff-panel'), { ariaLabel: 'Staff information' });
const show = () => { box.showModal(); load(); };
// Phones have no room at the top, so there it joins the bottom row.
document.querySelector('#views-menu').before(button('Staff', show, 'staff-open'));
document.querySelector('.mobile-panes').append(button('Staff', show, 'staff-open-phone'));
document.body.append(box);
// The 3D views are set up only for the public address.
for (const link of document.querySelectorAll('#renderer-toggle, .views-panel a[href*="3d"], .views-panel a[href*="3js"]')) link.hidden = true;

function table(columns, rows) {
  const node = el('table');
  const head = el('tr');
  if (columns) head.append(...columns.map(name => Object.assign(el('th', name), { scope: 'col' })));
  node.append(...(columns ? [head] : []), ...rows.map(cells => {
    const row = el('tr');
    row.append(...cells.map(cell => { const td = el('td'); td.append(cell); return td; }));
    return row;
  }));
  return node;
}
function part(title, ...nodes) {
  const node = el('details');
  node.append(el('summary', title), ...nodes);
  return node;
}
const tone = status => ({ Ready: 'good', 'Needs fuel': 'bad', Rising: 'bad' })[status] ?? 'unknown';
const badge = status => el('span', status, 'staff-badge staff-' + tone(status));

let pins = [];
const strip = el('div', null, 'staff-strip');
strip.hidden = true;
strip.append(el('span', 'Sample pins. Not real.'), button('Hide', () => { pins.forEach(pin => pin.remove()); pins = []; strip.hidden = true; }));
document.querySelector('.map-viewport').append(strip);

async function pin(places, note) {
  try {
    const { ml, map } = await maps;
    const chart = await Promise.race([map, new Promise((_, no) => setTimeout(() => no(Error('no map')), 4000))]);
    box.close();
    document.querySelector('[data-pane="map"]').click();
    pins.forEach(one => one.remove());
    pins = places.map(place => {
      const label = el('div', null, 'staff-pin staff-' + tone(place.status));
      label.append(el('b', place.name), el('span', place.status));
      return new ml.Marker({ element: label, anchor: 'bottom' }).setLngLat(place.at).addTo(chart);
    });
    strip.hidden = false;
    const area = new ml.LngLatBounds();
    places.forEach(place => area.extend(place.at));
    // Keep the pins clear of the headline card on a computer, and of the map buttons and this strip on a phone.
    const wide = chart.getContainer().clientWidth > 900;
    chart.fitBounds(area, { padding: wide ? { top: 90, bottom: 90, left: 570, right: 140 } : { top: 106, bottom: 70, left: 64, right: 64 }, maxZoom: 9.5, pitch: 0 });
  } catch {
    note.textContent = 'The map is not ready yet. Try again in a moment.';
  }
}

// The next 24 hours of the public NWS forecast. An amount that runs past either end counts only for its share inside.
const hours = text => { const [, d, h] = /^P(?:(\\d+)D)?(?:T(?:(\\d+)H)?)?/.exec(text); return Number(d || 0) * 24 + Number(h || 0); };
function next24(series) {
  const from = Date.now(), to = from + 864e5;
  return series.values.flatMap(({ validTime, value }) => {
    const [start, length] = validTime.split('/');
    const a = Date.parse(start), b = a + hours(length) * 36e5;
    const share = (Math.min(b, to) - Math.max(a, from)) / (b - a);
    return share > 0 && value != null ? [{ value, share }] : [];
  });
}
async function live(url) {
  const answer = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!answer.ok) throw Error(String(answer.status));
  const { quantitativePrecipitation: rain, windGust: gust, snowLevel: snow } = (await answer.json()).properties;
  const value = (list, sum) => (list.length ? sum(list) : 'Not available');
  return {
    rain: value(next24(rain), list => (list.reduce((sum, one) => sum + one.value * one.share, 0) / 25.4).toFixed(1) + ' in'),
    gust: value(next24(gust), list => Math.round(Math.max(...list.map(one => one.value)) / 1.609) + ' mph'),
    snow: value(next24(snow), list => (Math.round(Math.min(...list.map(one => one.value)) * 3.281 / 100) * 100).toLocaleString('en-US') + ' ft'),
  };
}
function briefing(data) {
  const now = { rain: el('span', 'Checking'), gust: el('span', 'Checking'), snow: el('span', 'Checking') };
  live(data.forecast)
    .then(found => { for (const key in now) now[key].textContent = found[key]; })
    .catch(() => { for (const key in now) now[key].textContent = 'Not available'; });
  const rows = [['Rain and melted snow', 'rain'], ['Top gust', 'gust'], ['Lowest snow level', 'snow']];
  return part('Partner briefing',
    el('p', 'Next 24 hours at ' + data.place),
    table(['', 'Briefing (made up)', 'NWS forecast now (real)'], rows.map(([name, key]) => [name, data.rows[key], now[key]])));
}

// Notes stay in this page's memory: nothing is sent or saved, so reloading brings back the samples.
let notes;
function log(email) {
  const list = el('ul', null, 'staff-notes');
  const draw = () => list.replaceChildren(...notes.map(note => {
    const row = el('li', null, note.done ? 'staff-done' : '');
    const words = el('div');
    words.append(el('p', note.text), el('small', note.time + ', ' + note.who));
    row.append(words, button(note.done ? 'Reopen' : 'Mark handled', () => { note.done = !note.done; draw(); }));
    return row;
  }));
  const form = el('form');
  const field = Object.assign(el('input'), { type: 'text', maxLength: 200, required: true, ariaLabel: 'Practice note', placeholder: 'Type a practice note', autocomplete: 'off' });
  form.append(field, Object.assign(el('button', 'Add'), { type: 'submit' }));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const text = field.value.trim();
    if (!text) return;
    const time = new Date().toLocaleTimeString('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit' });
    notes.unshift({ time, who: email, text, done: false });
    field.value = '';
    draw();
  });
  draw();
  return part('Shared notes', el('p', 'Practice only. Your notes stay on this screen and clear when you reload.'), form, list);
}

function roadPlan(road) {
  const state = el('p', null, 'staff-state');
  state.append(el('b', road.status), el('span', 'Checked ' + road.checked));
  return part('Road plan', el('h3', road.name), state, table(null, road.plan),
    el('h3', 'Call in this order'), table(null, road.call), el('h3', 'Who gets the same update'), el('p', road.told));
}

async function load() {
  const top = el('div', null, 'staff-top');
  top.append(el('h2', 'Staff'), button('Close', () => box.close()));
  box.replaceChildren(top);
  try {
    const answer = await fetch('/staff/data.json', { cache: 'no-store', redirect: 'error' });
    if (!answer.ok) throw Error(String(answer.status));
    const data = await answer.json();
    notes ??= data.notes;
    const say = el('p', '', 'staff-say');
    say.setAttribute('role', 'status');
    box.replaceChildren(top,
      el('p', 'Demo with made-up data. Only Weather Service information is real.', 'staff-sample'),
      part('ICS forms', el('p', 'Check in, keep an activity log, or fill in a practice briefing, objectives, safety, status or message form. Weather Service alerts are filled in for you.'),
        Object.assign(el('a', 'Open the forms', 'staff-link'), { href: '/staff/forms.html' }), ' ',
        Object.assign(el('a', 'See the event record', 'staff-link'), { href: '/staff/forms.html#record' })),
      part('Copilot', el('p', 'Your County Copilot cannot see Command. This copies the storm facts, a task and the rules for you to paste in.'),
        Object.assign(el('a', 'Choose a task', 'staff-link'), { href: '/staff/forms.html#copilot' })),
      roadPlan(data.road),
      part('Who to call', table(['For', 'Who', 'Phone'], data.contacts)),
      part('Pumps and drainage',
        table(['Pump', 'Status', 'Last checked'], data.pumps.map(one => [one.name, badge(one.status), one.checked])),
        button('Show on map', () => pin(data.pumps, say), 'staff-map')),
      part('Private creek sensors',
        table(['Sensor', 'Status', 'Level'], data.sensors.map(one => [one.name, badge(one.status), one.reading])),
        button('Show on map', () => pin(data.sensors, say), 'staff-map')),
      briefing(data.briefing),
      log(data.email),
      say);
    const who = el('p', 'Signed in as ' + data.email + '. ', 'staff-who');
    who.append(Object.assign(el('a', 'Sign out'), { href: '/cdn-cgi/access/logout' }));
    box.append(who);
  } catch {
    const note = el('p', 'Your sign-in may have ended. ');
    note.append(Object.assign(el('a', 'Sign in again'), { href: location.pathname }));
    box.replaceChildren(top, note);
  }
}
`;

export const panelStyle = `
.staff-open, .staff-panel button, .staff-strip button { min-height: 44px; padding: 0 14px; border: 1px solid #46505c; border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.staff-open { border-color: #e0b040; color: #f4d58a; }
.mobile-panes .staff-open-phone { color: #f4d58a; }
@media (max-width: 700px), (max-height: 520px) { .staff-open { display: none; } }
.staff-panel { width: min(600px, 100vw - 24px); max-height: calc(100dvh - 24px); overflow: auto; box-sizing: border-box; padding: 16px; border: 1px solid #46505c; border-radius: 8px; background: #171c22; color: #eef2f6; font-size: 16px; }
.staff-panel::backdrop { background: rgb(0 0 0 / 60%); }
.staff-top { display: flex; align-items: center; justify-content: space-between; }
.staff-top h2 { margin: 0; font-size: 20px; }
.staff-sample { padding: 8px 12px; border-left: 4px solid #e0b040; background: #2a2517; }
.staff-panel details { padding-bottom: 4px; border-top: 1px solid #36404b; }
.staff-panel details[open] { padding-bottom: 16px; }
.staff-panel summary { padding: 12px 0; cursor: pointer; font-weight: 600; }
.staff-panel details > p { margin: 0 0 8px; color: #aab6c2; }
.staff-panel h3 { margin: 12px 0 4px; font-size: 16px; }
.staff-panel .staff-state { display: grid; padding: 8px 12px; border-left: 4px solid #7fd6a2; color: inherit; }
.staff-panel table { width: 100%; border-collapse: collapse; }
.staff-panel th, .staff-panel td { padding: 6px 8px 6px 0; text-align: left; vertical-align: top; }
.staff-panel th { color: #aab6c2; font-weight: 400; }
.staff-panel .staff-map { margin-top: 8px; }
.staff-badge { white-space: nowrap; }
.staff-badge::before { content: ''; display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 50%; background: currentColor; }
.staff-badge.staff-good { color: #7fd6a2; }
.staff-badge.staff-bad { color: #ffb454; }
.staff-badge.staff-unknown { color: #b9c3cd; }
.staff-panel form { display: flex; gap: 8px; }
.staff-panel input { flex: 1; min-width: 0; min-height: 44px; box-sizing: border-box; padding: 0 12px; border: 1px solid #46505c; border-radius: 6px; background: #0f1317; color: inherit; font: inherit; }
.staff-notes { margin: 8px 0 0; padding: 0; list-style: none; }
.staff-notes li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 0; }
.staff-notes p { margin: 0; overflow-wrap: anywhere; }
.staff-notes small { color: #aab6c2; font-size: 14px; }
.staff-notes button { flex: none; }
.staff-done p { color: #aab6c2; text-decoration: line-through; }
.staff-say:empty { display: none; }
.staff-who { margin: 0; padding-top: 12px; border-top: 1px solid #36404b; color: #aab6c2; overflow-wrap: anywhere; }
.staff-panel a { color: #8cc8ff; }
.staff-panel .staff-link { display: inline-block; padding: 10px 0; }
.staff-pin { display: grid; padding: 6px 10px; border: 2px solid; border-radius: 6px; background: #171c22; font-size: 14px; line-height: 1.3; }
.staff-pin b { color: #eef2f6; }
@media (max-width: 700px) { .staff-pin { padding: 3px 6px; font-size: 13px; } }
.staff-pin.staff-good { border-color: #7fd6a2; color: #7fd6a2; }
.staff-pin.staff-bad { border-color: #ffb454; color: #ffb454; }
.staff-pin.staff-unknown { border-color: #b9c3cd; color: #b9c3cd; border-style: dashed; }
.staff-strip { position: absolute; z-index: 6; bottom: 12px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 12px; padding: 4px 4px 4px 14px; border: 1px solid #e0b040; border-radius: 6px; background: #2a2517; color: #eef2f6; font-size: 14px; white-space: nowrap; }
@media (max-width: 700px) { .staff-strip { top: 6px; bottom: auto; left: 6px; transform: none; gap: 6px; padding-left: 8px; font-size: 13px; } }
.staff-strip[hidden] { display: none; }
`;
