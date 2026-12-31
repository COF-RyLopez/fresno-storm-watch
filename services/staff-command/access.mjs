// What each role may see. The Worker applies this before anything is sent, so a hidden thing never reaches the browser.
// In this demo the person picks the role ("View as"). With real data an administrator must set it, never the person signing in.
// See docs/staff-command.md. `types` limits the timeline: null means all of it. `items` is 'all' or only those owned by the person or agency.
const everything = { plans: ['road', 'contacts', 'pumps', 'sensors', 'briefing'], people: true, hours: true, items: 'all', types: null };
export const ROLES = {
  director: { label: 'EOC director', who: ['Sample Person E', 'EOC Director', 'Sample County OES'], first: ['late', 'approvals'], forms: ['202', '209'], sees: everything },
  operations: { label: 'Operations', who: ['Sample Person A', 'Operations Section Chief', 'Sample County Roads'], first: ['field', 'open'], forms: ['214', '213'], sees: { ...everything, hours: false } },
  planning: { label: 'Planning', who: ['Sample Person F', 'Planning Section Chief', 'Sample County Public Works'], first: ['needs', 'late'], forms: ['201', '202', '209', '214'], sees: { ...everything, hours: false } },
  logistics: { label: 'Logistics', who: ['Sample Person C', 'Logistics Section Chief', 'Sample County Public Works'], first: ['open', 'pumps'], forms: ['211', '213', '214'],
    sees: { plans: ['contacts', 'pumps'], people: true, hours: false, items: 'all', types: ['Pump'] } },
  information: { label: 'Public information', who: ['Sample Person D', 'Public Information Officer', 'Sample County OES'], first: ['checked'], forms: ['213', '214'],
    sees: { plans: ['road', 'briefing'], people: false, hours: false, items: 'own', types: ['Verified'] } },
  finance: { label: 'Finance', who: ['Sample Person H', 'Finance Section Chief', 'Sample County Finance'], first: ['people'], forms: ['214'],
    sees: { plans: [], people: true, hours: true, items: 'all', types: null } },
  agency: { label: 'Outside agency', who: ['Sample Person J', 'Agency Representative', 'Sample Highway Agency'], first: ['theirs'], forms: ['213', '214'],
    sees: { plans: ['road'], people: false, hours: false, items: 'own', types: [] } },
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
    },
  };
}

export function seeRecord({ entries, ...rest }, role) {
  const { sees } = role, byId = new Map(entries.map(one => [one.id, one]));
  // People always see what they entered themselves. A correction or closing follows the entry it belongs to.
  const may = one => one.mine || ({
    in: () => sees.people, out: () => sees.people, log: () => typed(role, 'Log'), item: () => sees.items === 'all' || owns(role, one.owner),
  }[one.kind]?.() ?? (byId.has(one.ref) && may(byId.get(one.ref))));
  const timed = one => sees.hours || one.mine || !['in', 'out'].includes(one.kind);
  return { ...rest, entries: entries.filter(may).map(one => (timed(one) ? one : { ...one, at: null })) };
}
