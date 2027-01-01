# Burn scar email alerts

A small Cloudflare Worker (`services/scar-alerts`) that emails one person. It is a test: Ryan (2026-12-30) wants to watch it work before
anyone else is added. It is an extra copy, never a replacement for NWS or County alerting, and every email says so.

| Email | When |
|---|---|
| Official warning | A Flash Flood Warning, Flash Flood Statement or Debris Flow Warning covers a rated drainage. Again if its end time or damage threat changes. One without a map outline is sent if it names Fresno County, and says it could not be placed. |
| Our estimate rose | A scar's level for today or the next two days is higher than any already emailed for that day. |
| Still running | Each morning after 7 AM Pacific while any scar needs watching, or our estimate is missing. |
| Cannot check | NWS checks have failed for ten minutes, and again when they work. |
| Driver reports | Waze reports that no public record shows, or near a scar or rising creek. Rules: [unheard-reports.md](unheard-reports.md#emails). |
| Hello | Once, on the first run. |

It checks every two minutes. The official part comes first; our estimate is labeled as ours.

**Staying inside the free plan.** Cloudflare's free plan allows 10 milliseconds of computing per run and stops a Worker that keeps going
over. So the heavy work happens ahead of time, in `scripts/build-scar-estimate.mjs`: each site update writes `burn-scar-estimate.json`
with the same code as Command (`site/lib/burn-scar-watch.js`), and `services/scar-alerts/scars.json` holds only the shapes a warning is
checked against. A test keeps the Worker's answer to "does this warning cover this scar?" the same as Command's.

**What can still go wrong.** If the Worker itself stops, nothing is sent: a missing morning note during a storm is the only sign. Mail can be
late or land in spam. Nobody watches it around the clock.

## Setting it up

1. Make a free account at resend.com with the address that should get the alerts, and create an API key. Without a verified domain, Resend
   delivers only to that account's own address, which is the limit we want for the test.
2. In `services/scar-alerts`: `npx wrangler kv namespace create STATE`, and put its id in `wrangler.toml`.
3. `npx wrangler secret put RESEND_KEY`, then `npx wrangler secret put ALERT_TO` (the same address). Never commit either.
4. `npx wrangler deploy`. The hello email should arrive within a few minutes.

To stop it: `npx wrangler delete`. When `site/data/burn-scars.json` or the road notes in `burn-scar-watch.js` change, run
`node scripts/build-scar-estimate.mjs --shapes` and deploy the Worker again.

Before adding anyone else: verify a sending domain, and agree with the County who runs it and what it may be relied on for.
