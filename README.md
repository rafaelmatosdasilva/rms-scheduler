# RMS Scheduler

A tiny, embeddable booking widget for your website. Visitors pick an open time
slot and a real event is created on **your** Google Calendar — with a fully
custom UI you control.

**How availability works:** you keep a dedicated **Availability calendar** and drop
an event on it wherever you're free to take a call. **Each event = one bookable
slot, and its length is the call length** — draw a 30-min event for a 30-min call,
a 45-min one for 45. When a visitor books, the appointment (with their invite) is
written to your **Booking calendar** and the availability event is consumed so it
can't be booked twice. Slots also auto-hide if anything on your *other* calendars
conflicts, so you can't be double-booked. Events shown as **Free** don't count, so you
can keep a co-working day or similar marker over your slots by setting it to Free.

- **Frontend:** one plain HTML/JS snippet (`docs/scheduler.js` + `scheduler.css`), hosted free on **GitHub Pages**.
- **Backend:** a free **Google Apps Script** web app (`apps-script/Code.gs`) that runs *as you* via `CalendarApp` — **no paid host, no service account, no stored credentials.**

```
GitHub Pages (static)                 Google (free, runs as you)
┌──────────────────────────┐  fetch  ┌────────────────────────────┐
│ scheduler.js (widget)    │ ──────▶ │ Apps Script Web App        │
│  • fetch open slots      │         │  doGet  → availability     │
│  • visitor picks + form  │ ◀────── │  doPost → create event     │
└──────────────────────────┘  JSON   └────────────────────────────┘
```

---

## 1. Deploy the backend (Google Apps Script)

1. Go to <https://script.google.com> → **New project**.
2. Open **Project Settings** (gear) → tick **“Show `appsscript.json` manifest file in editor.”**
3. Replace the contents of `Code.gs` with [`apps-script/Code.gs`](apps-script/Code.gs), and
   `appsscript.json` with [`apps-script/appsscript.json`](apps-script/appsscript.json).
4. Create a dedicated **Availability** calendar (Google Calendar → *Other calendars*
   → **＋ → Create new calendar**), then open its **Settings → Integrate calendar**
   and copy its **Calendar ID**.
5. Edit the `CONFIG` block at the top of `Code.gs`:
   - `AVAILABILITY_CALENDAR_ID` — the Calendar ID from the step above (where you mark slots).
   - `BOOKING_CALENDAR_ID` — `'primary'` for your main calendar, or a specific calendar id.
   - `TIMEZONE` — your IANA zone (**must match** `timeZone` in `appsscript.json`).
   - `LOOKAHEAD_DAYS`, `MIN_NOTICE_MINUTES`, `BUFFER_MINUTES`, `CONSUME_SLOT`.
5. **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
   - Click **Deploy**, then **Authorize access** and grant the Calendar permission.
   > Google will warn the app is “unverified” because it’s your own script — click
   > *Advanced → Go to (project)* to continue. It only ever touches your calendar.
6. Copy the **Web app URL** (ends in `/exec`).

**Test the backend directly:** add some events to your Availability calendar, then
paste `<your-exec-url>?action=availability` into a browser. You should see JSON like
`{"ok":true,"slots":[{"start":"2026-07-06T10:00:00+01:00","end":"2026-07-06T10:30:00+01:00"}, ...]}`.

> Re-deploy note: after editing `Code.gs`, use **Deploy → Manage deployments → Edit → Version:
> New version** so the live `/exec` URL picks up your changes (the URL stays the same) —
> or use the one-command `clasp` flow below.

### Deploying backend changes with `clasp` (recommended)

Instead of the editor copy-paste, push + redeploy the live web app from the repo in one command:

```sh
sh deploy-backend.sh
```

This runs `clasp push` (uploads `apps-script/Code.gs` + `appsscript.json`) then
`clasp deploy -i <deployment-id>` to redeploy **the same** `/exec` the widget calls.

**One-time setup:**

```sh
npm i -g @google/clasp@2.4.2   # pin to 2.x — clasp 3.x throws "Request contains an invalid argument"
# Turn ON the Apps Script API for the OWNER account:
open https://script.google.com/home/usersettings
clasp login                    # authorize as the account that OWNS the project
```

Gotchas (learned the hard way):

- **Account matters.** The project is owned by **hello@rafaelmatosdasilva.com**. `clasp login`
  must be that account, and the Apps Script API must be enabled for *that same* account.
  With multiple Google accounts signed in, this is the usual failure (`Could not find script`).
- **`scriptId`** lives in [`.clasp.json`](.clasp.json); the deployment id is hard-coded in
  [`deploy-backend.sh`](deploy-backend.sh). Get the exact `scriptId` from the editor's
  **Project Settings → IDs → Script ID** (ambiguous `l`/`I`/`1` are easy to mistype).
- **Manifest = advanced services.** `appsscript.json` declares the advanced **Google Calendar
  API** service; a push would strip it (breaking Meet links) if it were missing, so keep it.

---

## 2. Publish the frontend (GitHub Pages)

1. Push this repo to GitHub.
2. **Settings → Pages → Build and deployment → Source:** *Deploy from a branch*,
   **Branch:** `main` / **folder:** `/docs`.
3. Your widget will be live at `https://YOUR-USERNAME.github.io/rms-scheduler/scheduler.js`.
4. Edit `docs/index.html` and set `data-endpoint` to your `/exec` URL to see the live demo.

**Cache-busting is automatic.** A git **pre-commit hook** runs
[`scripts/stamp-version.mjs`](scripts/stamp-version.mjs), which hashes `scheduler.js` +
`scheduler.css` and stamps the hash onto `embed.html`’s `scheduler.js?v=<hash>` (the CSS reuses
the same version). So a push with changed assets always busts the browser cache — no hard-refresh
needed. If you clone fresh, re-install the hook: `cp` the two lines below into
`.git/hooks/pre-commit` and `chmod +x` it.

**… including `embed.html` itself.** The stamp can’t bust the file that *carries* the
stamp, and GitHub Pages serves everything with a fixed `max-age=600` that it gives you
no way to change. That left a 10-minute window after each deploy where a returning
visitor still got the previous widget. So the stamper also writes
[`docs/version.json`](docs/version.json), and `embed.html` renders immediately from
cache, then asks that file what the current stamp is. If it’s behind, it reloads **once**
at a URL the cache has never seen (`?_v=<hash>`, theme params preserved), which pulls a
fresh `embed.html` and with it the new `scheduler.js`. Costs one ~30-byte request per
load; reloads only while actually stale, and never twice for the same version.

```sh
node scripts/stamp-version.mjs || exit 1
git add docs/embed.html docs/version.json
```

---

### Automation (GitHub Actions)

| Workflow | What it does |
|----------|--------------|
| **Daily booking check** | Loads the live calendar and its open times once a day, without booking. If that fails it opens an issue assigned to the repo owner (GitHub emails them) and closes it once booking works again. |
| **Update calendar version** | Runs `stamp-version.mjs` on every push to `main` that touches `docs/`, so the version is right even without the local pre-commit hook. |
| **Update Google script** | Runs `deploy-backend.sh` when `apps-script/` changes on `main`, then checks that booking works. Does nothing until the secret below exists. |

**Turning on Google updates (once):** run `clasp login` as the account that owns the project,
then save the whole contents of `~/.clasprc.json` as a repository secret named `CLASPRC_JSON`
(*Settings → Secrets and variables → Actions*). That file can change every Apps Script project
on the account, so never commit it. To revoke it, remove clasp from the Google account's
third-party access. The repo becomes the source of truth: edits made only in the Google editor
are replaced on the next update.

GitHub pauses scheduled workflows in public repos after 60 days without a commit and emails you
first; re-enable it from the Actions tab.

---

## 3. Embed on your website

```html
<div id="rms-scheduler"></div>
<script
  src="https://YOUR-USERNAME.github.io/rms-scheduler/scheduler.js"
  data-endpoint="https://script.google.com/macros/s/XXXX/exec"
  data-title="Book a time with me"></script>
```

**Optional `<script>` attributes:** `data-mount` (CSS selector, default `#rms-scheduler`),
`data-title`, `data-css` (override stylesheet URL), `data-timezone` (force a display
timezone, e.g. `Europe/Lisbon`; by default each visitor sees slots in **their own**
auto-detected timezone), and theming — `data-accent`, `data-accent-contrast` (text on
accent), `data-dot` (time-slot dot color).

```html
<script src=".../scheduler.js" data-endpoint="..."
        data-accent="#ff5c00" data-accent-contrast="#ffffff"></script>
```

**Theming the Figma iframe (`embed.html`)** via URL query params —
`accent`, `contrast`, `dot`, `title`, `tz` (URL-encode the `#` as `%23`):

```
https://YOU.github.io/rms-scheduler/embed.html?accent=%23ff5c00&contrast=%23ffffff
```

**Figma Sites (fixed-size embed):** `embed.html` **fills 100% of the iframe box by default** —
so the widget is a **constant size across every step** (picker, form, confirmation). Just size
the frame in Figma to control its footprint; content taller than the box scrolls inside:

```
https://YOU.github.io/rms-scheduler/embed.html?accent=%23ff5c00
```

**Opt out with `?fill=0`** if you'd rather the widget **grow to fit its content** and drive an
auto-resizing iframe via the listener above (e.g. a normal web page, not Figma Sites).

Any theme token can also still be overridden with plain CSS on `#rms-scheduler`
(`--rmssch-accent`, `--rmssch-accent-contrast`, `--rmssch-avail-dot`, …).

**Re-theme** by overriding the CSS variables on the container:

```css
#rms-scheduler {
  --rmssch-accent: #e5484d;
  --rmssch-radius: 16px;
  --rmssch-font: "Inter", sans-serif;
}
```

---

**Messages to the page around the iframe.** `embed.html` posts two messages to its parent:

| `type` | Data | Use |
|--------|------|-----|
| `rmssch:height` | `height` in px | Resize the iframe (with `?fill=0`) |
| `rmssch:step` | `step` (`time_selected`, `back`, `booked`, `load_failed`) and `session` (`online`, `inperson`, `other`) | Count bookings, keep the calendar in view |

They never include a name, email, notes or the chosen time. Check `event.origin` before using them.
With `scheduler.js` directly on a page, listen for the `rmssch:step` DOM event on the container.

---

## How it works / notes

- **The timezone is on screen:** every step shows the zone the times are drawn in and its
  GMT offset (e.g. *Lisbon (Europe) · GMT+0*), so a visitor can confirm that 10:00 means
  what they think it means before they book. It follows the visitor's own auto-detected
  zone unless `data-timezone` forces one. Display only — slots are sent and stored as
  absolute instants, so the label never changes which moment gets booked.

- **No credentials to leak:** the widget calls your Apps Script URL, which runs with *your*
  Google permissions. Nothing secret ships to the browser.
- **CORS:** Apps Script web apps can’t answer preflight requests. The widget deliberately uses
  only “simple” requests — a **GET** for availability and a **POST with `text/plain`** body for
  booking — so no preflight is triggered. **Don’t change the frontend to send
  `application/json`**; it would break cross-origin booking.
- **Double-booking:** at booking time the backend re-confirms the availability event still
  exists and that nothing on your other calendars conflicts, then consumes the slot
  (`CONSUME_SLOT`) so it can't be booked again.
- **Spam:** a hidden honeypot field plus server-side validation (email format, future-only,
  within lookahead). Apps Script’s free quotas comfortably cover personal-site traffic.
- **Guest invites:** the visitor is added as a guest with `sendInvites: true`, so they receive a
  Google Calendar invite. If invite emails ever prove unreliable on a personal account, the
  fallback is an OAuth-refresh-token backend — but that reintroduces credential storage, which is
  exactly what this design avoids.

## Files

| Path | Purpose |
|------|---------|
| `apps-script/Code.gs` | Backend: availability + booking, all config at the top |
| `apps-script/appsscript.json` | Apps Script manifest (timezone, Calendar scope, web-app config) |
| `docs/scheduler.js` | The embeddable widget |
| `docs/scheduler.css` | Widget styles (prefixed `.rmssch-*`, CSS-variable themed) |
| `docs/index.html` | Live demo + copy-paste embed snippet |
| `docs/embed.html` | Iframe-ready page (Figma Sites etc.); carries the stamped `scheduler.js?v=` |
| `.clasp.json` | clasp config: `scriptId` + `rootDir: apps-script` |
| `deploy-backend.sh` | `clasp push` + redeploy the live web app in one command |
| `scripts/stamp-version.mjs` | Content-hash asset cache-buster (run by the pre-commit hook) |
| `docs/version.json` | The current stamp, so a cached `embed.html` can tell it’s stale |
