// The Staff button and panel, sent only by the staff Worker. Text is set with textContent, never as HTML.
export const panelScript = `
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
document.head.append(Object.assign(el('link'), { rel: 'stylesheet', href: '/staff/panel.css' }));

const opener = className => {
  const button = Object.assign(el('button', 'Staff', className), { type: 'button' });
  button.addEventListener('click', () => { box.showModal(); load(); });
  return button;
};
const box = Object.assign(el('dialog', null, 'staff-panel'), { ariaLabel: 'Staff information' });
// Phones have no room at the top, so there it joins the bottom row.
document.querySelector('#views-menu').before(opener('staff-open'));
document.querySelector('.mobile-panes').append(opener('staff-open-phone'));
document.body.append(box);
// The 3D views and County sign-in are set up only for the public address.
for (const link of document.querySelectorAll('#renderer-toggle, .views-panel a[href*="3d"], .views-panel a[href*="3js"]')) link.hidden = true;

function section(item) {
  const part = el('details');
  part.append(el('summary', item.title));
  if (item.text) part.append(el('p', item.text));
  if (item.rows) {
    const table = el('table');
    const head = el('tr');
    head.append(...item.columns.map(name => Object.assign(el('th', name), { scope: 'col' })));
    table.append(head, ...item.rows.map(cells => {
      const row = el('tr');
      row.append(...cells.map(cell => el('td', cell)));
      return row;
    }));
    part.append(table);
  }
  return part;
}

async function load() {
  const top = el('div', null, 'staff-top');
  const close = Object.assign(el('button', 'Close'), { type: 'button' });
  close.addEventListener('click', () => box.close());
  top.append(el('h2', 'Staff'), close);
  box.replaceChildren(top);
  try {
    const answer = await fetch('/staff/data.json', { cache: 'no-store', redirect: 'error' });
    if (!answer.ok) throw Error(String(answer.status));
    const data = await answer.json();
    if (data.sample) box.append(el('p', 'Sample data only. Nothing here is real.', 'staff-sample'));
    box.append(...data.sections.map(section));
    const out = Object.assign(el('a', 'Sign out'), { href: '/cdn-cgi/access/logout' });
    const who = el('p', 'Signed in as ' + data.email + '. ', 'staff-who');
    who.append(out);
    box.append(who);
  } catch {
    const again = Object.assign(el('a', 'Sign in again'), { href: location.pathname });
    const note = el('p', 'Your sign-in may have ended. ');
    note.append(again);
    box.append(note);
  }
}
`;

export const panelStyle = `
.staff-open { min-height: 44px; padding: 0 14px; border: 1px solid #e0b040; border-radius: 6px; background: transparent; color: #f4d58a; font: inherit; cursor: pointer; }
.mobile-panes .staff-open-phone { color: #f4d58a; }
@media (max-width: 700px), (max-height: 520px) { .staff-open { display: none; } }
.staff-panel { width: min(560px, 100vw - 24px); max-height: calc(100dvh - 24px); overflow: auto; box-sizing: border-box; padding: 16px; border: 1px solid #46505c; border-radius: 8px; background: #171c22; color: #eef2f6; font-size: 16px; }
.staff-panel::backdrop { background: rgb(0 0 0 / 60%); }
.staff-top { display: flex; align-items: center; justify-content: space-between; }
.staff-top h2 { margin: 0; font-size: 20px; }
.staff-top button { min-height: 44px; padding: 0 14px; border: 1px solid #46505c; border-radius: 6px; background: transparent; color: inherit; font: inherit; cursor: pointer; }
.staff-sample { padding: 8px 12px; border-left: 4px solid #e0b040; background: #2a2517; }
.staff-panel details { border-top: 1px solid #36404b; }
.staff-panel summary { padding: 12px 0; cursor: pointer; font-weight: 600; }
.staff-panel table { width: 100%; margin-bottom: 12px; border-collapse: collapse; }
.staff-panel th, .staff-panel td { padding: 6px 8px 6px 0; text-align: left; vertical-align: top; }
.staff-panel td:last-child { white-space: nowrap; }
.staff-panel th { color: #aab6c2; font-weight: 400; }
.staff-who { margin: 0; padding-top: 12px; border-top: 1px solid #36404b; color: #aab6c2; overflow-wrap: anywhere; }
.staff-panel a { color: #8cc8ff; }
`;
