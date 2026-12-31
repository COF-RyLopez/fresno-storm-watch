// Practice ICS forms. Block names and numbers follow FEMA's NIMS ICS Forms Booklet (FEMA 502-2). The 209 keeps only its main
// blocks, so it is titled as adapted, which the booklet asks for. Nothing typed here is sent or saved.
// Each block: [number and name, kind, what fills it]. Kinds: line, text, day, sign.
const period = [['Operational period: from', 'day', 'from'], ['Operational period: to', 'day', 'to']];
export const forms = {
  201: { title: 'Incident Briefing', by: 'First incident commander', blocks: [
    ['1. Incident name', 'line', 'name'], ['2. Incident number', 'line'], ['3. Date and time initiated', 'day'],
    ['4. Map or sketch', 'text', 'map'], ['5. Situation summary and health and safety briefing', 'text', 'situation'],
    ['6. Prepared by', 'sign'], ['7. Current and planned objectives', 'text'], ['8. Current and planned actions, strategies and tactics', 'text'],
    ['9. Current organization', 'text'], ['10. Resource summary', 'text']] },
  202: { title: 'Incident Objectives', by: 'Planning Section Chief', blocks: [
    ['1. Incident name', 'line', 'name'], ...period.map(([a, b, c]) => ['2. ' + a, b, c]), ['3. Objectives', 'text'],
    ['4. Operational period command emphasis', 'text'], ['General situational awareness', 'text', 'situation'],
    ['5. Site safety plan required? Where is it?', 'line'], ['6. Forms and attachments in this action plan', 'text'],
    ['7. Prepared by', 'sign'], ['8. Approved by', 'sign']] },
  208: { title: 'Safety Message/Plan', by: 'Safety Officer', blocks: [
    ['1. Incident name', 'line', 'name'], ...period.map(([a, b, c]) => ['2. ' + a, b, c]),
    ['3. Safety message', 'text', 'safety'], ['4. Site safety plan required? Where is it?', 'line'], ['5. Prepared by', 'sign']] },
  209: { title: 'Incident Status Summary, adapted: main blocks only', by: 'Situation Unit Leader', blocks: [
    ['1. Incident name', 'line', 'name'], ['3. Report version', 'line'], ['4. Incident commander and agency', 'line'], ['6. Incident start', 'day'],
    ['11. For time period: from', 'day', 'from'], ['11. For time period: to', 'day', 'to'], ['16 and 17. State and county', 'line', 'county'],
    ['25. Areas affected', 'text', 'areas'], ['28. Significant events for the time period', 'text'], ['30. Damage assessment', 'text'],
    ['35. Weather concerns', 'text', 'situation'], ['36. Projected activity in the next 12, 24, 48 and 72 hours', 'text'],
    ['37. Strategic objectives', 'text'], ['12. Prepared by', 'sign'], ['14. Approved by', 'sign']] },
  213: { title: 'General Message', by: 'Anyone', blocks: [
    ['1. Incident name (optional)', 'line', 'name'], ['2. To (name and position)', 'line'], ['3. From (name and position)', 'line'],
    ['4. Subject', 'line'], ['5 and 6. Date and time', 'day', 'now'], ['7. Message', 'text'], ['8. Approved by', 'sign'],
    ['9. Reply', 'text'], ['10. Replied by', 'sign']] },
};

export const formsPage = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ICS practice forms</title><link rel="stylesheet" href="/staff/forms.css"></head>
<body><header><a href="/command/index.html">Back to Command</a><h1>ICS practice forms</h1>
<p class="warn">Practice only. Nothing here is saved or sent. Print it or save it as a PDF to keep it.</p>
<nav aria-label="Forms"></nav></header><main></main><script type="module" src="/staff/forms.js"></script></body></html>`;

export const formsScript = `
const forms = ${JSON.stringify(forms)};
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const zone = { timeZone: 'America/Los_Angeles' };
const time = ms => new Date(ms).toLocaleString('en-US', { ...zone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
// ICS forms use month/day/year and the 24-hour clock.
const stamp = ms => new Date(ms).toLocaleString('en-US', { ...zone, month: '2-digit', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

// The words come from the Weather Service alert itself, joined into plain lines.
const part = (text, name) => (new RegExp('\\\\* ' + name + '\\\\.\\\\.\\\\.([\\\\s\\\\S]*?)(?=\\\\n\\\\s*\\\\n\\\\* |$)').exec(text || '')?.[1] || '').replace(/\\s+/g, ' ').trim();
// Two alerts for neighboring areas often use the same words.
const once = lines => [...new Set(lines)];
async function weather() {
  const answer = await fetch('https://api.weather.gov/alerts/active?zone=CAC019', { signal: AbortSignal.timeout(15000) });
  if (!answer.ok) throw Error(String(answer.status));
  const now = Date.now();
  const rank = { Extreme: 0, Severe: 1, Moderate: 2 };
  const alerts = (await answer.json()).features.map(one => one.properties)
    .filter(one => one.status === 'Actual' && one.messageType !== 'Cancel' && Date.parse(one.ends || one.expires) > now)
    .sort((a, b) => (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3));
  const checked = 'National Weather Service alerts for Fresno County, checked ' + time(now) + '.';
  if (!alerts.length) return { situation: 'No active alerts. ' + checked, safety: '', areas: '' };
  const line = (one, name) => one.event + ' until ' + time(Date.parse(one.ends || one.expires)) + '. ' + (part(one.description, name) || one.headline || '');
  return {
    situation: once(alerts.map(one => line(one, 'WHAT'))).join('\\n\\n') + '\\n\\n' + checked,
    safety: once(alerts.map(one => [one.event + ': ' + part(one.description, 'IMPACTS'), (one.instruction || '').replace(/\\s+/g, ' ').trim()].filter(Boolean).join(' '))).join('\\n\\n') + '\\n\\n' + checked,
    areas: once(alerts.map(one => one.event + ': ' + part(one.description, 'WHERE'))).join('\\n\\n') + '\\n\\nThese areas can reach past Fresno County. ' + checked,
  };
}

const grow = box => { box.style.height = 'auto'; box.style.height = box.scrollHeight + 2 + 'px'; };
// What someone typed stays with its form until the page is closed.
const typed = {};
let found, failed = false, shown;
function filled(key) {
  const now = Date.now();
  if (key === 'name') return 'Sample Storm';
  if (key === 'now' || key === 'from') return stamp(now);
  if (key === 'to') return stamp(now + 432e5);
  if (key === 'county') return 'California, Fresno County';
  if (key === 'map') return 'Attach the map printed from Command.';
  if (!key) return '';
  return found ? found[key] : failed ? '' : 'Checking the Weather Service';
}
const FROM_NWS = ['situation', 'safety', 'areas'];
function draw(number) {
  shown = number;
  const form = forms[number], sheet = el('article');
  typed[number] ??= {};
  for (const button of document.querySelectorAll('nav button')) button.setAttribute('aria-pressed', String(button.dataset.form === number));
  sheet.append(el('p', 'PRACTICE. Not an official record.', 'mark'), el('h2', 'ICS ' + number + ': ' + form.title), el('p', 'Usually prepared by: ' + form.by, 'by'));
  form.blocks.forEach(([name, kind, key], index) => {
    const row = el('div', null, 'block ' + kind);
    if (kind === 'sign') {
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', name);
      row.append(el('b', name));
      for (const what of ['Name', 'Position', 'Signature', 'Date and time']) field(row, what, 'line', '', index + what);
    } else {
      field(row, name, kind, filled(key), index);
      if (FROM_NWS.includes(key)) row.append(el('small', failed ? 'Could not reach the Weather Service. Type this in, and do not read it as no alerts.' : 'Filled in from the Weather Service. Check it before you use it.', failed ? 'bad' : ''));
    }
    sheet.append(row);
  });
  function field(row, name, kind, value, id) {
    const label = el('label'), box = el(kind === 'text' ? 'textarea' : 'input');
    label.append(el('span', name), box);
    box.autocomplete = 'off';
    box.value = typed[number][id] ?? value;
    box.addEventListener('input', () => { typed[number][id] = box.value; if (kind === 'text') grow(box); });
    row.append(label);
  }
  const print = Object.assign(el('button', 'Print or save as PDF', 'print'), { type: 'button' });
  print.addEventListener('click', () => window.print());
  sheet.append(print);
  document.querySelector('main').replaceChildren(sheet);
  sheet.querySelectorAll('textarea').forEach(grow);
}
for (const [number, form] of Object.entries(forms)) {
  const button = Object.assign(el('button'), { type: 'button' });
  button.dataset.form = number;
  button.append(el('b', 'ICS ' + number), el('span', form.title.split(',')[0]));
  button.addEventListener('click', () => draw(number));
  document.querySelector('nav').append(button);
}
// Paper is narrower or wider than the screen, so the boxes are measured again for it.
const again = () => document.querySelectorAll('textarea').forEach(grow);
addEventListener('beforeprint', again);
addEventListener('afterprint', again);
addEventListener('resize', again);
draw('201');
weather().then(got => { found = got; }, () => { failed = true; }).then(() => draw(shown));
`;

export const formsStyle = `
* { box-sizing: border-box; }
body { margin: 0 auto; padding: 16px; max-width: 900px; background: #171c22; color: #eef2f6; font: 16px/1.4 Inter, system-ui, sans-serif; }
a { display: inline-block; padding: 10px 0; color: #8cc8ff; }
h1 { margin: 0; font-size: 22px; }
h2 { margin: 0; font-size: 20px; }
button { min-height: 44px; padding: 6px 12px; border: 1px solid #46505c; border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
nav { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; }
nav button { display: grid; text-align: left; }
nav span { font-size: 14px; color: #aab6c2; }
nav [aria-pressed="true"] { border-color: #e0b040; background: #2a2517; }
.warn { padding: 8px 12px; border-left: 4px solid #e0b040; background: #2a2517; }
article { margin-top: 16px; padding: 20px; border-radius: 6px; background: #fff; color: #14181d; }
.by { margin: 2px 0 12px; color: #4a545f; }
.block { padding: 8px; border: 1px solid #6b7580; margin-top: -1px; }
.block.sign { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px; }
.sign b { grid-column: 1 / -1; }
label { display: grid; gap: 4px; }
label span { font-weight: 600; font-size: 14px; }
.sign label span { font-weight: 400; }
input, textarea { width: 100%; min-height: 44px; padding: 8px; border: 1px solid #b9c3cd; border-radius: 4px; background: #f7f9fb; color: inherit; font: inherit; }
textarea { min-height: 88px; resize: none; overflow: hidden; }
small { display: block; margin-top: 4px; font-size: 14px; color: #4a545f; }
small.bad { color: #a11212; font-weight: 600; }
.mark { margin: 0 0 8px; font-weight: 600; }
.print { margin-top: 16px; }
.print { background: #14181d; color: #fff; }
@media print {
  body { padding: 0; max-width: none; background: #fff; font-size: 11pt; }
  header, .print { display: none; }
  article { margin: 0; padding: 0; }
  .block { break-inside: avoid; padding: 4px 6px; }
  input, textarea { min-height: 24px; padding: 2px 0; border: 0; background: none; }
  textarea { min-height: 60px; }
}
`;
