#!/usr/bin/env node
// Checks that visitors can still load open times. Read-only: it never books.
//
//   1. The hosted calendar page loads, and the version it carries is the live one.
//   2. The Google backend it points to answers with a valid list of times,
//      read fresh from the calendar (?refresh=1 skips the backend's cache).
//
// Run daily by .github/workflows/booking-check.yml, or: node scripts/check-booking.mjs
import { appendFileSync } from 'node:fs';

const SITE = process.env.SCHEDULER_URL || 'https://rafaelmatosdasilva.github.io/rms-scheduler/';
const TRIES = 4;
const WAIT_MS = Number(process.env.RETRY_WAIT_MS || 10000);

// Apps Script sometimes answers with a passing error, so one bad reply is not an outage.
async function attempt(what, fn) {
  for (let n = 1; ; n++) {
    try { return await fn(); } catch (err) {
      const why = err.cause?.code || err.message;
      console.log(`${what}: try ${n} of ${TRIES} failed (${why})`);
      if (n === TRIES) throw new Error(`${what} (${why})`);
      await new Promise(r => setTimeout(r, WAIT_MS));
    }
  }
}

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000), cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

const failures = [];
let endpoint = '';
let summary = '';

try {
  endpoint = await attempt('The calendar page did not load', async () => {
    const html = await get(`${SITE}embed.html?_=${Date.now()}`);
    const url = html.match(/data-endpoint="([^"]+)"/)?.[1];
    if (!url) throw new Error('no backend address in the page');
    const stamp = html.match(/scheduler\.js\?v=([A-Za-z0-9]+)/)?.[1];
    const live = JSON.parse(await get(`${SITE}version.json?_=${Date.now()}`)).v;
    if (stamp !== live) throw new Error(`page is version ${stamp}, live version is ${live}`);
    return url;
  });
} catch (err) { failures.push(err.message); }

if (endpoint) {
  try {
    const slots = await attempt('Available times did not load', async () => {
      const text = await get(`${endpoint}?action=availability&refresh=1&_=${Date.now()}`);
      let data;
      try { data = JSON.parse(text); } catch { throw new Error('the reply was not a list of times'); }
      if (!data.ok || !Array.isArray(data.slots)) throw new Error(data.error || 'the reply had no times in it');
      if (data.slots.some(s => Number.isNaN(Date.parse(s.start)))) throw new Error('a time could not be read');
      return data.slots;
    });
    // An empty calendar is a choice, not a fault: say so without failing.
    summary = slots.length ? `Booking works. ${slots.length} open times.` : 'Booking works, but there are no open times.';
    if (!slots.length) console.log('::warning::There are no open times for visitors to book.');
  } catch (err) { failures.push(err.message); }
}

const report = failures.length ? failures.map(f => `- ${f}`).join('\n') : summary;
console.log(report);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `report<<REPORT_END\n${report}\nREPORT_END\n`);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
process.exit(failures.length ? 1 : 0);
