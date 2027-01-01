// The shared practice event record: who checked in, what happened, what was asked for, what broke, what it cost, and the forms.
// Entries are only ever added. The person and time come from the sign-in and this Worker, not from the browser.
import { ROLES, seeRecord } from './access.mjs';
import { COST_TYPES, LOG_TYPES, STEPS, WORK } from './choices.mjs';
export const EVENT = 'practice';
const LIMIT = 5000, MONEY = 1e8;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const FORM_NUMBERS = ['201', '202', '203', '208', '209', '211', '213', '213RR', '214'];
// Each kind: the text it takes with the longest length allowed ('more' may be left empty), choices, numbers, and what it points at.
const KINDS = {
  start: { text: { name: 80 }, anytime: true, only: ['director'] },
  in: { text: { name: 80, position: 80, agency: 80, place: 80 }, anytime: true },
  out: { ref: ['in'], own: true, once: true },
  log: { text: { text: 1000 }, more: { place: 120 }, pick: { type: LOG_TYPES }, when: true },
  fix: { text: { text: 1000 }, ref: ['log'], own: true },
  check: { text: { text: 300 }, ref: ['log'], once: true, only: ['director', 'operations', 'planning'] },
  item: { text: { text: 300, owner: 80 }, due: true },
  done: { more: { text: 300 }, ref: ['item'], once: true },
  request: { text: { text: 300, amount: 60, place: 120, owner: 80 }, due: true },
  step: { more: { text: 300 }, pick: { state: STEPS }, ref: ['request'] },
  damage: { text: { text: 500, place: 120 }, pick: { work: Object.keys(WORK) }, count: { amount: false } },
  cost: { text: { text: 300, who: 80, unit: 20 }, more: { place: 120, proof: 120 }, pick: { type: COST_TYPES, work: Object.keys(WORK) }, count: { quantity: true, rate: true }, when: true },
  void: { text: { text: 300 }, ref: ['item', 'request', 'damage', 'cost'], own: true, once: true },
  form: { pick: { number: FORM_NUMBERS }, boxes: true },
  sign: { ref: ['form'], once: true, only: ['director'] },
};
const ADDED = ['log', 'item', 'request', 'damage', 'cost'];
export const APPROVERS = ['director', 'operations', 'logistics'];
export class Refused extends Error {}
const refuse = message => { throw new Refused(message); };

// The event being worked on now: everything since the last 'start'. Earlier practice events stay in the database.
async function entries(db) {
  const { results } = await db.prepare(`SELECT id, kind, at, email, body FROM entries WHERE event = ?
    AND seq >= coalesce((SELECT max(seq) FROM entries WHERE event = ? AND kind = 'start'), 0) ORDER BY seq LIMIT ?`).bind(EVENT, EVENT, LIMIT).all();
  return results.map(row => ({ ...row, body: JSON.parse(row.body) }));
}
// The open check-in of one person, if there is one.
const here = (all, email) => all.findLast(one => one.kind === 'in' && one.email === email && !all.some(other => other.kind === 'out' && other.body.ref === one.id));

// Entries as the pages use them. Addresses stay in the database: staff see the name each person checked in with.
function shape(all, email) {
  // Only the newest copy of each form carries its text. The log is one per person, so everyone's newest is kept.
  const key = one => one.body.number + (one.body.number === '214' ? one.email : ''), newest = new Map(all.filter(one => one.kind === 'form').map(one => [key(one), one.id])), names = {};
  return all.map(one => {
    if (one.kind === 'in') names[one.email] = one.body.name;
    const { boxes, ...body } = one.body;
    return { ...body, ...(one.kind === 'form' && newest.get(key(one)) === one.id ? { boxes } : {}), id: one.id, kind: one.kind, at: one.at, name: one.kind === 'start' ? body.name : names[one.email], mine: one.email === email };
  });
}
export async function readRecord(db, email) {
  const all = await entries(db);
  return { entries: shape(all, email), full: all.length >= LIMIT };
}

export async function addEntry(db, email, input, now = Date.now(), role = 'director') {
  const rule = Object.hasOwn(KINDS, input?.kind ?? '') ? KINDS[input.kind] : refuse('Unknown kind of entry.');
  if (!ID.test(input.id ?? '')) refuse('This entry has no valid id.');
  const all = await entries(db), body = {};
  // Sending the same entry twice, after a lost connection, keeps one copy.
  const twin = all.find(one => one.id === input.id);
  if (twin) return twin.email === email ? twin.id : refuse('This id is taken.');
  if (all.length >= LIMIT && input.kind !== 'start') refuse('The practice record is full.');
  if (rule.only && !rule.only.includes(role)) refuse('Only ' + rule.only.map(key => ROLES[key].label).join(', ') + ' can do that.');
  if (ADDED.includes(input.kind) && !ROLES[role].adds.includes(input.kind)) refuse('This role cannot add that.');
  if (input.kind === 'step' && ['Approved', 'Denied'].includes(input.state) && !APPROVERS.includes(role)) refuse('This role cannot approve requests.');
  for (const [key, most] of Object.entries({ ...rule.text, ...rule.more })) {
    const value = typeof input[key] === 'string' ? input[key].trim() : '';
    if (!value && rule.text?.[key]) refuse('Fill in every box.');
    if (value.length > most) refuse('That is too long. The limit is ' + most + ' letters.');
    if (value) body[key] = value;
  }
  for (const [key, list] of Object.entries(rule.pick ?? {})) body[key] = list.includes(input[key]) ? input[key] : refuse('Pick one from the list.');
  for (const [key, needed] of Object.entries(rule.count ?? {})) {
    if (input[key] == null && !needed) continue;
    if (!Number.isFinite(input[key]) || input[key] < 0 || input[key] > MONEY) refuse('Enter amounts as numbers.');
    body[key] = input[key];
  }
  if (rule.when) {
    if (!Number.isFinite(input.when) || input.when > now + 6e4 || input.when < now - 60 * 864e5) refuse('The time has to be in the last 60 days.');
    body.when = input.when;
  }
  if (rule.due) {
    if (!Number.isFinite(input.due) || Math.abs(input.due - now) > 60 * 864e5) refuse('The due time is not clear.');
    body.due = input.due;
  }
  if (rule.boxes) {
    const boxes = Object.entries(input.boxes && typeof input.boxes === 'object' ? input.boxes : {});
    if (!boxes.length || boxes.some(([key, value]) => !/^[\w. ]{1,40}$/.test(key) || typeof value !== 'string')) refuse('This form could not be read.');
    body.boxes = Object.fromEntries(boxes);
  }
  if (rule.ref) {
    // A person can only act on what their role can see.
    const target = seeRecord({ entries: shape(all, email) }, ROLES[role]).entries.some(one => one.id === input.ref) && all.find(one => one.id === input.ref && rule.ref.includes(one.kind)) || refuse('That entry was not found.');
    if (rule.own && target.email !== email) refuse('Only the person who made that entry can change it.');
    if (rule.once && all.some(one => one.kind === input.kind && one.body.ref === target.id)) refuse('That is already done.');
    if (all.some(one => one.kind === 'void' && one.body.ref === target.id)) refuse('That entry was taken back.');
    body.ref = target.id;
  }
  const open = here(all, email);
  if (input.kind === 'in' && open) refuse('You are already checked in.');
  if (!rule.anytime && !open) refuse('Check in first.');
  await db.prepare('INSERT INTO entries (id, event, kind, at, email, body) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING')
    .bind(input.id, EVENT, input.kind, now, email, JSON.stringify(body)).run();
  return input.id;
}
