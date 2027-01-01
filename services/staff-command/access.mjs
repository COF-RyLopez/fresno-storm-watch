// What each role may see. The Worker applies this before anything is sent, so a hidden thing never reaches the browser.
// In this demo the person picks the role ("View as"). With real data an administrator must set it, never the person signing in.
// See docs/staff-command.md. `types` limits the timeline: null means all of it. `items` is 'all' or only those owned by the person or agency.
const everything = { plans: ['road', 'contacts', 'pumps', 'sensors', 'briefing'], people: true, hours: true, costs: true, damage: true, forms: true, items: 'all', types: null };
export const ROLES = {
  director: { label: 'EOC director', who: ['Sample Person E', 'EOC Director', 'Sample County OES'], first: ['late', 'approvals', 'outside'], adds: ['log', 'item', 'request', 'damage', 'cost'], forms: ['202', '209'], sees: everything },
  operations: { label: 'Operations', who: ['Sample Person A', 'Operations Section Chief', 'Sample County Roads'], first: ['outside', 'field', 'open'], adds: ['log', 'damage', 'request', 'item', 'cost'], forms: ['214', '213RR', '213'], sees: { ...everything, hours: false, costs: false } },
  planning: { label: 'Planning', who: ['Sample Person F', 'Planning Section Chief', 'Sample County Public Works'], first: ['needs', 'outside', 'late'], adds: ['log', 'item', 'request', 'damage', 'cost'], forms: ['201', '202', '203', '209', '214'], sees: { ...everything, hours: false, costs: false } },
  logistics: { label: 'Logistics', who: ['Sample Person C', 'Logistics Section Chief', 'Sample County Public Works'], first: ['requests', 'pumps'], adds: ['log', 'request', 'item', 'cost', 'damage'], forms: ['213RR', '211', '214'],
    sees: { plans: ['contacts', 'pumps'], people: true, hours: false, costs: false, damage: true, forms: true, items: 'all', types: ['Pump'] } },
  information: { label: 'Public information', who: ['Sample Person D', 'Public Information Officer', 'Sample County OES'], first: ['checked'], adds: ['log', 'item', 'request'], forms: ['213', '214'],
    sees: { plans: ['road', 'briefing'], people: false, hours: false, costs: false, damage: false, forms: true, items: 'own', types: ['Verified'] } },
  finance: { label: 'Finance', who: ['Sample Person H', 'Finance Section Chief', 'Sample County Finance'], first: ['costs', 'damage', 'people'], adds: ['cost', 'log', 'item', 'request'], forms: ['214', '211'],
    sees: { plans: [], people: true, hours: true, costs: true, damage: true, forms: true, items: 'all', types: null } },
  agency: { label: 'Outside agency', who: ['Sample Person J', 'Agency Representative', 'Sample Highway Agency'], first: [], adds: ['log', 'request', 'damage'], forms: ['213', '214'],
    sees: { plans: ['road'], people: false, hours: false, costs: false, damage: false, forms: false, items: 'own', types: [] } },
};
export const roleOf = name => (Object.hasOwn(ROLES, name) ? ROLES[name] : null);

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const owns = (role, owner) => same(owner, role.who[0]) || same(owner, role.who[2]);
const typed = (role, type) => !role.sees.types || role.sees.types.includes(type);

export function seeSamples({ record, ...plans }, role) {
  const { sees } = role, shown = Object.fromEntries(sees.plans.map(key => [key, plans[key]]));
  // The road plan is shared widely, but its phone list goes only to roles that get the contacts.
  if (shown.road && !shown.contacts) shown.road = { ...shown.road, call: [] };
  return {
    sample: true, ...shown,
    record: {
      people: sees.people ? record.people.map(([name, position, agency, at]) => [name, position, agency, sees.hours ? at : null]) : [],
      events: record.events.filter(one => typed(role, one[1])),
      items: record.items.filter(one => sees.items === 'all' || owns(role, one[1])),
      requests: record.requests.filter(one => sees.items === 'all' || owns(role, one[3])),
      damage: sees.damage ? record.damage : [],
      costs: sees.costs ? record.costs : [],
    },
  };
}

export function seeRecord({ entries, ...rest }, role) {
  const { sees } = role, byId = new Map(entries.map(one => [one.id, one])), checked = new Set(entries.filter(one => one.kind === 'check').map(one => one.ref));
  // People always see what they entered themselves. A correction or closing follows the entry it belongs to.
  // Someone checked in under their own name also sees what is waiting on that name or agency.
  const mine = entries.findLast(one => one.kind === 'in' && one.mine);
  const own = one => sees.items === 'all' || owns(role, one.owner) || (mine && (same(one.owner, mine.name) || same(one.owner, mine.agency)));
  const may = one => one.mine || ({
    start: () => true, in: () => sees.people, out: () => sees.people, log: () => typed(role, one.type) || (checked.has(one.id) && typed(role, 'Verified')),
    item: () => own(one), request: () => own(one), damage: () => sees.damage, cost: () => sees.costs, form: () => sees.forms,
  }[one.kind]?.() ?? (byId.has(one.ref) && may(byId.get(one.ref))));
  const timed = one => sees.hours || one.mine || !['in', 'out'].includes(one.kind);
  return { ...rest, entries: entries.filter(may).map(one => (timed(one) ? one : { ...one, at: null })) };
}
