/**
 * Emails one person about the county's burn scars: when an official NWS warning covers one, and when our own estimate rises.
 * Also about storm trouble drivers report that no public record shows (docs/unheard-reports.md, "Emails"), always last, so it can never hold up a warning.
 * An extra copy, never the only one: NWS and County alerting come first. What it sends and why: docs/burn-scar-alerts.md.
 *
 * Secrets: RESEND_KEY (sending) and ALERT_TO (the one address it may write to). This repository is public, so the address is never in it.
 * Storage: the KV namespace STATE remembers what was already sent.
 * Cloudflare's free plan allows 10 ms of computing per run, so the site build works out our estimate and which reports matter, this only reads them, and the
 * scar shapes come ready to use (both from scripts/build-scar-estimate.mjs). Keep heavy imports out of this file.
 */
import scars from './scars.json' with { type: 'json' };
import { bounds, overlaps, pointInRings, powerScope } from '../../site/lib/power-geometry.js';

const APP = 'https://cof-rylopez.github.io/fresno-storm-watch/', DATA = `${APP}data/`;
const NWS = `https://api.weather.gov/alerts/active?area=CA&event=${encodeURIComponent('Flash Flood Warning,Flash Flood Statement,Debris Flow Warning')}`;
const MINUTE = 60000, FAILING = 10 * MINUTE, MORNING = 7;
/** Reports wait from 10 PM until 6 AM, unless one is near a burn scar or a creek forecast to rise. */
const QUIET_FROM = 22, QUIET_TO = 6, REPORTS_OLD = 60 * MINUTE;
const LEVEL = ['Low', 'Raised', 'High'];
const pacific = options => new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', ...options });
const clock = pacific({ weekday: 'short', hour: 'numeric', minute: '2-digit' });
const dateHour = pacific({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
const pacificNow = ms => { const part = Object.fromEntries(dateHour.formatToParts(ms).map(p => [p.type, p.value])); return { today: `${part.year}-${part.month}-${part.day}`, hour: Number(part.hour) }; };
const dayName = date => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
const FOOT = 'This is an extra copy from Storm Watch. NWS and County alerts come first. No email from us does not mean no warning.';
const OURS = 'Our estimate is our own check of NOAA forecasts. It is not an official forecast or a warning.';

/** The event itself, so an update to a warning is not a new one unless its end time or damage threat changed. */
function eventKey({ parameters, id, ends, expires }) {
  const vtec = /\.(\w{4}\.\w{2}\.\w\.\d{4})\.\d{6}T/.exec(parameters?.VTEC?.[0] ?? '')?.[1];
  return `${vtec ?? id}|${ends ?? expires}|${parameters?.flashFloodDamageThreat?.[0] ?? ''}`;
}
/** Rings of a warning's map shape, or null when it has none we can read. */
function warningRings(geometry) {
  const rings = geometry?.type === 'Polygon' ? geometry.coordinates : geometry?.type === 'MultiPolygon' ? geometry.coordinates.flat() : null;
  try { return rings && powerScope({ rings }) && rings; } catch { return null; }
}
/** NWS alerts, kept short. One without a usable map shape cannot be placed, so it is kept apart, never dropped. */
export function readWarnings(body) {
  if (!Array.isArray(body?.features)) throw Error('NWS alerts answer has no list');
  return body.features.filter(f => f.properties?.status === 'Actual' && f.properties.messageType !== 'Cancel').map(({ properties: p, geometry }) => ({
    name: p.event, key: eventKey(p), sender: p.senderName, sent: p.sent, url: p['@id'] ?? p.id, inCounty: (p.geocode?.SAME ?? []).includes('006019'),
    threat: p.parameters?.flashFloodDamageThreat?.[0] ?? null, end: p.ends ?? p.expires, rings: warningRings(geometry) }));
}
/** The scars a warning covers: any part of the burned area, or a rated drainage just outside its edge. The same answer as warningFor() in Command. */
export function scarsCovered(rings) {
  const box = bounds(rings.flat());
  let scope;
  return scars.filter(scar => overlaps(box, scar.box) &&
    (scar.points.some(p => pointInRings(p, rings)) || (scope ??= powerScope({ rings })).intersects({ rings: scar.rings })));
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

/** @param {any} warning @param {any} scar null when the NWS sent no shape to place it with */
export function warningEmail(warning, scar, link) {
  const until = `${warning.name} until ${clock.format(Date.parse(warning.end))}.`;
  return { subject: scar ? `${warning.name} covers the ${scar.name}` : `${warning.name} in Fresno County: check the burn scars`,
    lines: [`OFFICIAL, ${warning.sender}`, until, `Issued ${clock.format(Date.parse(warning.sent))}.`, ...(warning.threat ? [`Damage threat: ${warning.threat.toLowerCase()}.`] : []),
      ...(scar ? [] : ['It came without a map outline, so we could not tell which burn scars it covers.']), '',
      ...(scar?.roads.length ? ['BELOW THIS SCAR', ...scar.roads.map(l => `- ${l}`), ''] : []), `NWS warning: ${warning.url}`, `Storm Watch: ${link}`] };
}

/** Our estimate as the site build wrote it, from today on. null when it is missing or old. */
export function readEstimate(file, now, today) {
  const made = Date.parse(file?.generatedAt);
  if (file?.schemaVersion !== 1 || !(made <= now + 2 * MINUTE && now - made <= 6 * 60 * MINUTE)) return null;
  return file.scars.map(scar => ({ scar, days: scar.days.filter(d => d.date >= today) }));
}
/** Days that are higher than any level already emailed for that same day, so a forecast that wavers does not keep writing. */
export function rises(current, told) {
  return current.map(({ scar, days }) => ({ scar, days: days.filter(d => d.level > (told[`${scar.id}|${d.date}`] ?? 0)) })).filter(r => r.days.length);
}
const dayLines = days => days.map(d => `- ${dayName(d.date)}: ${d.level === null ? 'not checked' : LEVEL[d.level]}`);

/** Reports to send now, or none when the comparison is old: what it says may no longer hold. @param {any} file @param {Record<string, number>} sent */
export function dueReports(file, sent, now, hour) {
  const made = Date.parse(file?.generatedAt), night = hour >= QUIET_FROM || hour < QUIET_TO;
  if (file?.schemaVersion !== 1 || !(made <= now + 2 * MINUTE && now - made <= REPORTS_OLD)) return [];
  return file.reports.filter(r => !sent[`report|${r.id}${r.urgent ? '|urgent' : ''}`] && !sent[`report|${r.id}|urgent`] && (r.urgent || !night));
}
/** One email for everything new, so a wet morning is not ten emails. */
export function reportsEmail(reports, creekError) {
  const first = reports.find(r => r.urgent) ?? reports[0], more = reports.length - 1;
  return { key: `reports|${reports.map(r => r.id.slice(0, 8) + Number(r.urgent)).join('|')}`, subject: `Reported, not confirmed: ${first.name}${more ? ` and ${more} more` : ''}`,
    lines: ['REPORTED BY DRIVERS ON WAZE, NOT CONFIRMED', 'Someone may already know. Sheriff, city police and County Roads calls are not public.', '',
      ...[first, ...reports.filter(r => r !== first)].flatMap(r => [r.name.toUpperCase(), ...r.why.map(w => `- ${w}`), ...r.lines, r.link, '']),
      ...(creekError ? ['Creek forecasts could not be checked, so a report near a rising creek may not say so.', ''] : []), 'Data provided by Waze App. Learn more at Waze.com.'] };
}

/** One pass. Each email is saved as sent before the next, so a failure part way repeats nothing. */
export async function check(env, now = Date.now(), fetchImpl = fetch) {
  if (!env.RESEND_KEY || !env.ALERT_TO) throw Error('RESEND_KEY and ALERT_TO are not set');
  const state = { sent: {}, told: {}, hello: false, morning: '', failingSince: 0, failNoted: false, ...await env.STATE.get('state', 'json') };
  const before = JSON.stringify(state), save = () => env.STATE.put('state', JSON.stringify(state));
  const deliver = async (email, note) => { await send(env, email, fetchImpl); note(); await save(); };
  const { today, hour } = pacificNow(now);
  for (const [key, at] of Object.entries(state.sent)) if (now - at > 7 * 24 * 60 * MINUTE) delete state.sent[key];
  for (const key of Object.keys(state.told)) if (key.split('|')[1] < today) delete state.told[key];

  if (!state.hello) await deliver({ key: 'hello|1', subject: 'Storm Watch burn scar alerts are on', lines: ['You will get an email when a Flash Flood Warning covers the Garnet, Basin or Salt burn scar, and when our own estimate for one rises.',
    'While any scar needs watching, you will also get a short note each morning, so you know this is still running.'] }, () => { state.hello = true; });

  const official = getJson(NWS, fetchImpl);
  official.catch(() => {}); // Handled below, once the estimate is in.
  // A file that is missing or changed shape must not stop an official warning.
  let current = null;
  try { current = readEstimate(await getJson(`${DATA}burn-scar-estimate.json`, fetchImpl), now, today); }
  catch (error) { console.error('Our estimate was skipped:', error.message); }
  const link = scar => scar ? current?.find(c => c.scar.id === scar.id)?.scar.link ?? `${APP}command/index.html#/watch?${new URLSearchParams({ place: scar.id })}` : APP;

  let warnings = [];
  try {
    warnings = readWarnings(await official);
    if (state.failNoted) await deliver({ key: `back|${state.failingSince}`, subject: 'Storm Watch can check NWS warnings again', lines: [`Checks work again as of ${clock.format(now)}.`] }, () => { state.failNoted = false; });
    state.failingSince = 0;
  } catch (error) {
    if (/Email not accepted/.test(error.message)) throw error;
    state.failingSince ||= now;
    if (!state.failNoted && now - state.failingSince >= FAILING) await deliver({ key: `failing|${state.failingSince}`, subject: 'Storm Watch cannot check NWS warnings',
      lines: [`Checks have failed since ${clock.format(state.failingSince)}. Watch weather.gov/hnx and your other alerts until we write again.`, `Reason: ${error.message}`] }, () => { state.failNoted = true; });
  }
  const covered = new Set();
  for (const warning of warnings) {
    if (Date.parse(warning.end) <= now) continue;
    for (const scar of warning.rings ? scarsCovered(warning.rings) : warning.inCounty ? [null] : []) {
      const key = `warning|${warning.key}|${scar?.id ?? 'county'}`;
      if (scar) covered.add(scar.id);
      if (!state.sent[key]) await deliver({ key, ...warningEmail(warning, scar, link(scar)) }, () => { state.sent[key] = now; });
    }
  }

  const up = current ? rises(current, state.told) : [];
  if (up.length) {
    await deliver({ key: `rise|${up.flatMap(r => r.days.map(d => `${r.scar.id.slice(10, 14)}${d.date}${d.level}`)).join('|')}`,
    subject: `Our mudslide estimate rose: ${up.map(r => r.scar.name).join(', ')}`,
    lines: [...up.flatMap(({ scar }) => [scar.name.toUpperCase(), ...dayLines(current.find(c => c.scar === scar).days), scar.headline, scar.link, '']),
      'High: forecast rain reaches the USGS limit in at least 5% of the scar.', 'Raised: an inch or more of rain in a day on soaked ground.', OURS] },
  () => { for (const { scar, days } of up) for (const d of days) state.told[`${scar.id}|${d.date}`] = d.level; });
  }

  const watching = scars.filter(s => covered.has(s.id) || current?.find(c => c.scar.id === s.id)?.scar.watch);
  if (hour >= MORNING && state.morning !== today && (watching.length || !current)) await deliver({ key: `morning|${today}`,
    subject: `Storm Watch is running: ${watching.length ? `watching ${watching.map(s => s.name).join(', ')}` : 'our estimate is missing'}`,
    lines: [state.failingSince ? 'NWS warnings could not be checked just now.' : `NWS warnings checked at ${clock.format(now)}. ${covered.size ? 'A warning covers a burn scar now.' : 'None covers a burn scar now.'}`, '',
      ...(current ? current.flatMap(({ scar, days }) => [scar.name, ...dayLines(days), '']) : ['Our own estimate could not be updated in the last six hours.', '']), OURS, APP] }, () => { state.morning = today; });
  try {
    const file = await getJson(`${DATA}report-alerts.json`, fetchImpl), due = dueReports(file, state.sent, now, hour);
    if (due.length) await deliver(reportsEmail(due, file.creekError), () => { for (const r of due) state.sent[`report|${r.id}${r.urgent ? '|urgent' : ''}`] = now; });
  } catch (error) { console.error('Driver reports were skipped:', error.message); }
  if (JSON.stringify(state) !== before) await save();
}

export default {
  // A thrown error marks the run as failed in Cloudflare's log, and the next run tries again.
  async scheduled(event, env, ctx) { ctx.waitUntil(check(env)); },
};
