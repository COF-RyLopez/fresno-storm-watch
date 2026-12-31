// The shared practice event record: who checked in, what they logged, and what is still open.
// Entries are only ever added. The name and time come from the sign-in and this Worker, not from the browser.
export const EVENT = 'practice';
const LIMIT = 5000;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// Each kind: the text it takes with the longest length allowed, and what it points at.
const KINDS = {
  in: { text: { name: 80, position: 80, agency: 80, place: 80 } },
  out: { text: {}, ref: 'in' },
  log: { text: { text: 1000 }, when: true },
  fix: { text: { text: 1000 }, ref: 'log' },
  item: { text: { text: 300, owner: 80 }, due: true },
  done: { text: { text: 300 }, ref: 'item' },
};
export class Refused extends Error {}
const refuse = message => { throw new Refused(message); };

async function entries(db) {
  const { results } = await db.prepare('SELECT id, kind, at, email, body FROM entries WHERE event = ? ORDER BY seq LIMIT ?').bind(EVENT, LIMIT).all();
  return results.map(row => ({ ...row, body: JSON.parse(row.body) }));
}
// The open check-in of one person, if there is one.
const here = (all, email) => all.findLast(one => one.kind === 'in' && one.email === email && !all.some(other => other.kind === 'out' && other.body.ref === one.id));

export async function readRecord(db, email) {
  const all = await entries(db), names = {};
  // Addresses stay in the database. Staff see the name each person checked in with.
  return { entries: all.map(one => {
    if (one.kind === 'in') names[one.email] = one.body.name;
    return { id: one.id, kind: one.kind, at: one.at, name: names[one.email], mine: one.email === email, ...one.body };
  }), full: all.length >= LIMIT };
}

export async function addEntry(db, email, input, now = Date.now()) {
  const rule = Object.hasOwn(KINDS, input?.kind ?? '') ? KINDS[input.kind] : refuse('Unknown kind of entry.');
  if (!ID.test(input.id ?? '')) refuse('This entry has no valid id.');
  const all = await entries(db), body = {};
  // Sending the same entry twice, after a lost connection, keeps one copy.
  const twin = all.find(one => one.id === input.id);
  if (twin) return twin.email === email ? twin.id : refuse('This id is taken.');
  if (all.length >= LIMIT) refuse('The practice record is full.');
  for (const [key, most] of Object.entries(rule.text)) {
    const value = typeof input[key] === 'string' ? input[key].trim() : '';
    if (!value && input.kind !== 'done') refuse('Fill in every box.');
    if (value.length > most) refuse('That is too long. The limit is ' + most + ' letters.');
    body[key] = value;
  }
  if (rule.when) {
    if (!Number.isFinite(input.when) || input.when > now + 6e4 || input.when < now - 7 * 864e5) refuse('The time has to be in the last 7 days.');
    body.when = input.when;
  }
  if (rule.due) {
    if (!Number.isFinite(input.due) || Math.abs(input.due - now) > 60 * 864e5) refuse('The due time is not clear.');
    body.due = input.due;
  }
  if (rule.ref) {
    const target = all.find(one => one.id === input.ref && one.kind === rule.ref) ?? refuse('That entry was not found.');
    if (rule.ref !== 'item' && target.email !== email) refuse('Only the person who made that entry can change it.');
    if (rule.ref !== 'log' && all.some(one => one.kind === input.kind && one.body.ref === target.id)) refuse('That is already closed.');
    body.ref = target.id;
  }
  const open = here(all, email);
  if (input.kind === 'in' && open) refuse('You are already checked in.');
  if (input.kind !== 'in' && !open) refuse('Check in first.');
  await db.prepare('INSERT INTO entries (id, event, kind, at, email, body) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING')
    .bind(input.id, EVENT, input.kind, now, email, JSON.stringify(body)).run();
  return input.id;
}
