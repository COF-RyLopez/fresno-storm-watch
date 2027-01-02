# Staff copy of Command (trial)

A Cloudflare Worker (`services/staff-command`) that shows Command only to people who sign in with an emailed code. It holds **invented
sample data only**. The public site is unchanged.

- Cloudflare Access does the sign-in and keeps the list of allowed addresses. The list lives only in Cloudflare, never in this repository.
- The Worker checks again: if Access did not check a request, every address answers "Sign-in required", even if Access is switched off by mistake.
- Signed-in staff see the live public Command, passed through, plus a **Staff** button. The sign-in cookie is never sent to the public site.
- The practice event record is the one thing it saves (below). Use made-up names until County IT and County OES approve real ones.
- Five tabs, the same for everyone: **Map** (Command), **My work**, **Event record**, **Forms**, and **Plans and contacts**. They replace Command's Work and
  Briefing tabs here, which need the County ArcGIS sign-in. Smaller screens show fewer of them beside the map; the Staff button links to all of them.
- **View as** tries seven roles. The role changes what My work shows first and what the server sends (`access.mjs`): hours, contacts, people and
  most of the timeline are left out before anything reaches the browser, and an outside agency gets only the road plan and its own requests.
  **This is a preview, not a lock:** anyone signed in can pick any role. Before real data, an administrator must set each person's
  role and agency, the Worker must read it from there instead of from the address, and requests must name an agency from a list, not typed text.
  What each role sees, and who may approve, is a first draft for County OES to decide.
- The Staff panel on the map holds a road plan, who to call, pumps and drainage, private creek sensors and a partner briefing. Everything is
  invented except the briefing column marked "real", which is the public NWS forecast.
- **My work** starts with a check-in, then offers a few buttons: log what happened, give a task, ask for something, report damage, record a cost.
  Each opens one short form with the time, name and known places filled in. Equipment brings FEMA's 2025 hourly rate with it, and Finance can
  turn a finished shift into a cost with one button. Staff pay rates are not known here, so a person types those. Operations, Planning and the director
  also see unconfirmed Waze, CHP and Fresno Fire reports from the public site and can put one on the log.
- **Forms**: ICS 201, 202, 203, 208, 209 and 211 (main blocks), 213, 213RR and 214, using the block names in FEMA's NIMS ICS Forms Booklet. They fill
  in from the shift setup, the event record, Weather Service alerts and forecast, and the river center's creek ranges. A saved form can be opened by the next
  person and approved by the director; every version is kept. A signature line fills in only after that person saved or approved the form.
  If a source cannot be read, the form says so instead of looking like all is well.
- **Event record** shows the numbers a report needs, requests with their state, tasks, damage, costs, people and a searchable timeline. It writes a plain
  situation report and downloads the record as a spreadsheet. The director can start a new practice event, which gives everyone an empty record.
- The record is saved in a Cloudflare D1 database (`record.mjs`). The Worker sets the time and the person from the sign-in, and refuses anything the
  role may not add, approve or see. Entries are only added: a correction or "take back" is a new entry, and the database refuses changes and deletions
  (`migrations/0001_record.sql`). Someone who runs the Cloudflare account could still remove the whole database, so this is not yet an official archive.
- Nothing staff enter goes to the public site. Cal EOC360 keeps the official activity logs, shelters, damage estimates and after action
  reports, and requests to the state belong in its Resource Request System. Not here yet: photos and attachments, the 205A phone list, demobilization (221),
  claims and injuries, contracts and purchase orders, mutual aid, and time sheets with a signature.
- **March 2023 storm replay** opens from the Staff button. It uses public records only. See `docs/storm-2023-replay.md`.
- **Copilot** copies text for staff to paste into County Copilot: a task, rules, the active Weather Service alerts and the person's own notes.
  Copilot has web access turned off, so it cannot open Command. This site has no AI key and sends nothing to any AI. A person checks each draft.
- `boot.js` runs first on every page. Command requests its own files without cookies, which here would send them to the sign-in page and
  leave the map blank; it makes requests to this address carry the sign-in and leaves other sites' requests alone.
- Not working on the staff address yet: the 3D views (hidden there) and County ArcGIS sign-in. Both are registered for the public address only.

## Setting up the event record

In `services/staff-command`: `npx wrangler d1 create storm-watch-staff-record`, add the `database_id` it prints to `wrangler.toml`, run
`npx wrangler d1 migrations apply storm-watch-staff-record --remote`, then deploy. A database id is not a secret.

## Setting it up

1. In Cloudflare, open **Zero Trust**, choose a team name and the Free plan. Cloudflare asks for a payment method even on Free (up to 50 users).
2. In `services/staff-command`: `npx wrangler deploy`. Until step 4 it refuses everyone.
3. In Zero Trust, add **One-time PIN** as a login method. It is not on by default.
4. In **Workers & Pages > storm-watch-staff > Access**, protect the Worker (production and previews), with one Allow rule that lists each
   person's email address. Do not allow "everyone" or a whole email domain. Offer only One-time PIN, with a one-day session.

**Add or remove a person:** edit that list. When removing someone, also revoke their session in Zero Trust, or it lasts until it expires.

**Check after any change:** in a private window the address must show the sign-in page, and an address that is not on the list must never
receive a code (Cloudflare shows the same screen either way).

**To stop it:** `npx wrangler delete`. If only the Access rule is removed, the Worker refuses everyone.

## Before any real data goes in

Never put real data in this repository, even for the staff copy: the code is public. It would go in private storage that only the Worker reads.
Needed first:

- County IT: is a Cloudflare account outside the County acceptable, who owns it, and can staff use County accounts instead of emailed codes?
- Each data owner: approval for where it is stored and who sees it. The marked OES briefings need OES's approval.
- A named person who adds and removes staff, and how long sign-in records must be kept. The Free plan keeps standard activity logs for up to 24 hours.
- Anything about people's medical needs should stay out until the County's privacy and legal reviewers approve.
