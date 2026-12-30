/**
 * Emails one person about the county's burn scars: when an official NWS warning covers one, and when our own estimate rises.
 * An extra copy, never the only one: NWS and County alerting come first. What it sends and why: docs/burn-scar-alerts.md.
 *
 * Secrets: RESEND_KEY (sending) and ALERT_TO (the one address it may write to). This repository is public, so the address is never in it.
 * Storage: the KV namespace STATE remembers what was already sent.
 */
import reference from '../../site/data/burn-scars.json' with { type: 'json' };
import contacts from '../../site/data/water-contacts.json' with { type: 'json' };
import { burnScarAreas, dayLevels, scarRecordId, warningFor } from '../../site/lib/burn-scar-watch.js';

const APP = 'https://cof-rylopez.github.io/fresno-storm-watch/', DATA = `${APP}data/`;
const NWS = `https://api.weather.gov/alerts/active?area=CA&event=${encodeURIComponent('Flash Flood Warning,Flash Flood Statement,Debris Flow Warning')}`;
const MINUTE = 60000, DAYS = 3, FAILING = 10 * MINUTE, MORNING = 7;
const LEVEL = ['Low', 'Raised', 'High'];
const pacific = options => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', ...options });
const clock = pacific({ weekday: 'short', hour: 'numeric', minute: '2-digit' }), hourNow = pacific({ hour: 'numeric', hourCycle: 'h23' });
const dateOf = ms => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
const datesAhead = now => { const noon = Date.parse(`${dateOf(now)}T12:00:00Z`); return Array.from({ length: DAYS }, (_, i) => new Date(noon + i * 24 * 60 * MINUTE).toISOString().slice(0, 10)); };
const dayName = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
const FOOT = 'This is an extra copy from Storm Watch. NWS and County alerts come first. No email from us does not mean no warning.';
const OURS = 'Our estimate is our own check of NOAA forecasts. It is not an official forecast or a warning.';

/** The event itself, so an update to a warning is not a new one unless its end time or damage threat changed. */
function eventKey({ parameters, id, ends, expires }) {
  const vtec = /\.(\w{4}\.\w{2}\.\w\.\d{4})\.\d{6}T/.exec(parameters?.VTEC?.[0] ?? '')?.[1];
  return `${vtec ?? id}|${ends ?? expires}|${parameters?.flashFloodDamageThreat?.[0] ?? ''}`;
}
/** NWS alerts in the shape warningFor() reads. One without a map shape cannot be placed, so it is kept apart, never dropped. */
export function readWarnings(body) {
  if (!Array.isArray(body?.features)) throw Error('NWS alerts answer has no list');
  return body.features.filter(f => f.properties?.status === 'Actual' && f.properties.messageType !== 'Cancel').map(({ properties: p, geometry }) => ({
    kind: 'alert', name: p.event, key: eventKey(p), sender: p.senderName, sent: p.sent, url: p['@id'] ?? p.id, inCounty: (p.geocode?.SAME ?? []).includes('006019'),
    threat: p.parameters?.flashFloodDamageThreat?.[0] ?? null, alertTiming: { end: p.ends ?? p.expires }, geometry, features: geometry ? [{ geometry }] : [] }));
}
async function getJson(url, fetchImpl) {
  const response = await fetchImpl(url, { headers: { 'user-agent': 'fresno-storm-watch-alerts', accept: 'application/geo+json, application/json' }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error(`${new URL(url).host} answered ${response.status}`);
  return response.json();
}
/** Same key, same email: the sender drops a repeat if we could not save that it went out. */
async function send(env, { key, subject, lines }, fetchImpl) {
  const response = await fetchImpl('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { authorization: `Bearer ${env.RESEND_KEY}`, 'content-type': 'application/json', 'idempotency-key': key.slice(0, 256) },
    body: JSON.stringify({ from: 'Storm Watch <onboarding@resend.dev>', to: [env.ALERT_TO], subject, text: [...lines, '', FOOT].join('\n') }) });
  if (!response.ok) throw Error(`Email not accepted: ${response.status} ${(await response.text()).slice(0, 200)}`);
}

const roads = area => area?.folds?.find(f => f.title === 'Roads and crossings below')?.lines ?? [];
/** @param {any} warning @param {any} scar null when the NWS sent no shape to place it with */
export function warningEmail(warning, scar, area, link) {
  const until = `${warning.name} until ${clock.format(Date.parse(warning.alertTiming.end))}.`;
  return { subject: scar ? `${warning.name} covers the ${scar.name}` : `${warning.name} in Fresno County: check the burn scars`,
    lines: [`OFFICIAL, ${warning.sender}`, until, `Issued ${clock.format(Date.parse(warning.sent))}.`, ...(warning.threat ? [`Damage threat: ${warning.threat.toLowerCase()}.`] : []),
      ...(scar ? [] : ['It came without a map outline, so we could not tell which burn scars it covers.']), '',
      ...(roads(area).length ? ['BELOW THIS SCAR', ...roads(area).map(l => `- ${l}`), ''] : []), `NWS warning: ${warning.url}`, `Storm Watch: ${link}`] };
}

/** What each scar's days look like now. null when the forecast is missing or old. */
export function estimate(forecast, now) {
  const made = Date.parse(forecast?.generatedAt);
  if (forecast?.schemaVersion !== 1 || !(made <= now + 2 * MINUTE && now - made <= 6 * 60 * MINUTE)) return null;
  const dates = datesAhead(now);
  return reference.scars.map(scar => {
    const rain = forecast.scars.find(s => s.id === scar.id && s.drainages === scar.drainages.length) ?? null;
    return { scar, days: dayLevels(rain, forecast.hourEnds, scar.drainages.length, now, DAYS).map((level, i) => ({ date: dates[i], level })) };
  });
}
/** Days that are higher than any level already emailed for that same day, so a forecast that wavers does not keep writing. */
export function rises(current, told) {
  return current.map(({ scar, days }) => ({ scar, days: days.filter(d => d.level > (told[`${scar.id}|${d.date}`] ?? 0)) })).filter(r => r.days.length);
}
const dayLines = days => days.map(d => `- ${dayName(d.date)}: ${d.level === null ? 'not checked' : LEVEL[d.level]}`);

/** One pass. Each email is saved as sent before the next, so a failure part way repeats nothing. */
export async function check(env, now = Date.now(), fetchImpl = fetch) {
  if (!env.RESEND_KEY || !env.ALERT_TO) throw Error('RESEND_KEY and ALERT_TO are not set');
  const state = { sent: {}, told: {}, hello: false, morning: '', failingSince: 0, failNoted: false, ...await env.STATE.get('state', 'json') };
  const before = JSON.stringify(state), save = () => env.STATE.put('state', JSON.stringify(state));
  const deliver = async (email, note) => { await send(env, email, fetchImpl); note(); await save(); };
  for (const [key, at] of Object.entries(state.sent)) if (now - at > 7 * 24 * 60 * MINUTE) delete state.sent[key];
  for (const key of Object.keys(state.told)) if (key.split('|')[1] < dateOf(now)) delete state.told[key];

  if (!state.hello) await deliver({ key: 'hello|1', subject: 'Storm Watch burn scar alerts are on', lines: ['You will get an email when a Flash Flood Warning covers the Garnet, Basin or Salt burn scar, and when our own estimate for one rises.',
    'While any scar needs watching, you will also get a short note each morning, so you know this is still running.'] }, () => { state.hello = true; });

  const [forecast, briefing] = await Promise.all(['burn-scars-latest.json', 'hanford-briefing.json'].map(file => getJson(DATA + file, fetchImpl).catch(() => null)));
  // The fire records are a large file, so they are read only when an email needs a link.
  let context;
  const link = async scar => {
    context ??= getJson(`${DATA}command-context.json`, fetchImpl).catch(() => null);
    const fires = await context;
    return scar && fires ? `${APP}#/watch?${new URLSearchParams({ place: scarRecordId(scar, fires) })}` : APP;
  };

  let warnings = [];
  try {
    warnings = readWarnings(await getJson(NWS, fetchImpl));
    if (state.failNoted) await deliver({ key: `back|${state.failingSince}`, subject: 'Storm Watch can check NWS warnings again', lines: [`Checks work again as of ${clock.format(now)}.`] }, () => { state.failNoted = false; });
    state.failingSince = 0;
  } catch (error) {
    if (/Email not accepted/.test(error.message)) throw error;
    state.failingSince ||= now;
    if (!state.failNoted && now - state.failingSince >= FAILING) await deliver({ key: `failing|${state.failingSince}`, subject: 'Storm Watch cannot check NWS warnings',
      lines: [`Checks have failed since ${clock.format(state.failingSince)}. Watch weather.gov/hnx and your other alerts until we write again.`, `Reason: ${error.message}`] }, () => { state.failNoted = true; });
  }
  // A forecast file that changed shape must not stop an official warning.
  let areas = [], current = null;
  try { current = estimate(forecast, now); areas = burnScarAreas({ reference, forecast: current && forecast, briefing, contacts, alerts: warnings }, now); }
  catch (error) { console.error('Our estimate was skipped:', error.message); current = null; }
  const areaOf = scar => areas.find(a => a.key === scar.id);
  for (const warning of warnings) {
    const covered = warning.geometry ? reference.scars.filter(scar => warningFor(scar, [warning], now)) : warning.inCounty ? [null] : [];
    for (const scar of covered) {
      const key = `warning|${warning.key}|${scar?.id ?? 'county'}`;
      if (!state.sent[key]) await deliver({ key, ...warningEmail(warning, scar, scar && areaOf(scar), await link(scar)) }, () => { state.sent[key] = now; });
    }
  }

  const up = current ? rises(current, state.told) : [];
  if (up.length) {
    const links = await Promise.all(up.map(r => link(r.scar)));
    await deliver({ key: `rise|${up.flatMap(r => r.days.map(d => `${r.scar.id.slice(10, 14)}${d.date}${d.level}`)).join('|')}`,
    subject: `Our mudslide estimate rose: ${up.map(r => r.scar.name).join(', ')}`,
    lines: [...up.flatMap(({ scar }, i) => [scar.name.toUpperCase(), ...dayLines(current.find(c => c.scar === scar).days), areaOf(scar)?.headline ?? '', links[i], '']),
      'High: forecast rain reaches the USGS limit in at least 5% of the scar.', 'Raised: an inch or more of rain in a day on soaked ground.', OURS] },
  () => { for (const { scar, days } of up) for (const d of days) state.told[`${scar.id}|${d.date}`] = d.level; });
  }

  const today = dateOf(now);
  if (Number(hourNow.format(now)) >= MORNING && state.morning !== today && (areas.length || !current)) await deliver({ key: `morning|${today}`,
    subject: `Storm Watch is running: ${areas.length ? `watching ${areas.map(a => a.name).join(', ')}` : 'our estimate is missing'}`,
    lines: [state.failingSince ? 'NWS warnings could not be checked just now.' : `NWS warnings checked at ${clock.format(now)}. ${warnings.some(w => reference.scars.some(s => warningFor(s, [w], now))) ? 'A warning covers a burn scar now.' : 'None covers a burn scar now.'}`, '',
      ...(current ? current.flatMap(({ scar, days }) => [scar.name, ...dayLines(days), '']) : ['Our own estimate could not be updated in the last six hours.', '']), OURS, APP] }, () => { state.morning = today; });
  if (JSON.stringify(state) !== before) await save();
}

export default {
  // A thrown error marks the run as failed in Cloudflare's log, and the next run tries again.
  async scheduled(event, env, ctx) { ctx.waitUntil(check(env)); },
};
